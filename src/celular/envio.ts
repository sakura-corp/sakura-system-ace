import { useSyncExternalStore } from "react";
import { mensagemDeErro } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import type { AvisoDoTopo } from "./pecas";

/**
 * O envio adiado do celular (#1341). Toda gravação do app passa por aqui e
 * mostra se salvou: "Enviando", "Salvo" ou "Não salvou". Na tela:
 *
 *   const { envios, aviso } = useEnvios();
 *   <Tela aviso={aviso}>…</Tela>
 *   filaDeEnvios.por({ grupo: os.id, texto: "Pastilha na OS 12", enviar, jaGravou });
 *
 * **O total da OS sai só da lista que veio do banco**, nunca de `envios`: o que
 * está aqui ainda não salvou. O `aoSalvar` é a hora de buscar a lista de novo.
 */
export const TEMPO_DE_DESFAZER_MS = 5_000;
/** O "Salvo" (e o Desfazer pela volta) fica à vista este tempo e sai da fila. */
export const TEMPO_DO_SALVO_MS = 5_000;
/** Sem resposta até aqui, a tela para de dizer "Enviando" e a fila anda. */
export const TEMPO_SEM_RESPOSTA_MS = 20_000;
/**
 * Depois de uma queda, o pedido ainda pode estar chegando ao banco (ou parado
 * na trava da OS): um "não entrou" antes disto não vale.
 */
export const TEMPO_PRA_CONFERIR_MS = 3_000;

export interface PedidoDeEnvio<Antes = unknown> {
  /**
   * De quem é o envio (o id da OS). Dentro do grupo a ordem é garantida: com um
   * "Não salvou" pendente, os seguintes não vão, nem o "Serviço pronto" sem a
   * peça, nem o km novo pra depois ser coberto pelo velho.
   */
  grupo: string;
  /**
   * O que está indo, sem dizer que já foi: "Pastilha de freio na OS 12". Fica
   * guardado no celular até salvar: **sem nome de cliente e sem preço**.
   */
  texto: string;
  /**
   * A foto do banco logo antes de enviar (os ids dos itens da OS), pra o
   * `jaGravou` comparar. Não tire a foto na tela: o envio anterior pode ainda
   * não ter entrado, e o item dele passaria por este.
   */
  antes?: () => Promise<Antes>;
  /**
   * Repasse o sinal ao Supabase (`.abortSignal(sinal)`): gravação não tem tempo
   * limite, e é por ele que a fila solta um pedido pendurado. Sem isso, a OS
   * fica presa até o navegador desistir.
   */
  enviar: (sinal: AbortSignal) => Promise<unknown>;
  /**
   * Pergunta ao banco se ESTE envio já está lá. Só é chamada quando a resposta
   * se perdeu: sem ela, "Tentar de novo" poria a peça duas vezes, porque o
   * `adicionar_itens_ordem` não reconhece um item repetido.
   */
  jaGravou(antes: Antes): Promise<boolean>;
  aoSalvar?: () => void;
  /** Envia na hora, sem os 5 s (km, status, permissão). */
  semEspera?: boolean;
  /** Depois de salvo, o "Desfazer" faz isto: a volta do "Serviço pronto". */
  voltar?: Omit<PedidoDeEnvio, "voltar" | "semEspera">;
  /** O botão que tira um envio que não salvou. Padrão: "Desfazer". */
  rotuloTirar?: string;
}

export type EstadoDoEnvio = "esperando" | "enviando" | "salvo" | "nao_salvou";

export interface Envio {
  readonly id: string;
  readonly pedido: PedidoDeEnvio;
  /** "esperando" são os 5 s: na tela também é "Enviando", com o Desfazer. */
  readonly estado: EstadoDoEnvio;
  /** Por que não salvou, em frase. */
  readonly erro?: string;
  /** A resposta se perdeu: pode ter salvado. */
  readonly incerto?: boolean;
  readonly avisoFechado?: boolean;
}

/** O app fechou antes de confirmar: na abertura seguinte, avisa. */
export interface EnvioInterrompido {
  readonly id: string;
  readonly texto: string;
}

export interface EstadoDaFila {
  readonly envios: readonly Envio[];
  readonly interrompidos: readonly EnvioInterrompido[];
}

/** O selo de cada estado: `<SeloMovel {...SELO_DO_ENVIO[envio.estado]} />`. */
export const SELO_DO_ENVIO = {
  esperando: { tipo: "info", palavra: "Enviando" },
  enviando: { tipo: "info", palavra: "Enviando" },
  salvo: { tipo: "ok", palavra: "Salvo" },
  nao_salvou: { tipo: "perigo", palavra: "Não salvou" },
} as const;

const SEM_RESPOSTA = "A resposta não chegou, então pode ter salvado. Toque em Tentar de novo pra conferir.";
const ANTERIOR_PENDENTE = "O envio anterior não salvou. Resolva ele primeiro.";
const PREFIXO = "sakura.celular.envio.";

type Guarda = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/**
 * Só um código do banco prova que nada foi gravado. Queda de rede, erro 502 ou
 * frase sem código podem ter gravado antes de a resposta se perder.
 */
function bancoRecusou(erro: unknown): boolean {
  const codigo = (erro as { code?: unknown } | null)?.code;
  return typeof codigo === "string" && /^(PGRST\w+|(?!08)(?=.*\d)[0-9A-Z]{5})$/.test(codigo);
}

/** Leitura que não responde não pode deixar a tela presa em "Conferindo". */
function comLimite<T>(leitura: Promise<T>, frase: string): Promise<T> {
  let relogio: ReturnType<typeof setTimeout>;
  const limite = new Promise<never>((_, desistir) => {
    relogio = setTimeout(() => desistir(new Error(frase)), TEMPO_SEM_RESPOSTA_MS);
  });
  return Promise.race([leitura, limite]).finally(() => clearTimeout(relogio));
}

export function criarFilaDeEnvios(guarda: Guarda | null) {
  let estado: EstadoDaFila = { envios: [], interrompidos: lerInterrompidos() };
  const ouvintes = new Set<() => void>();
  const relogios = new Map<string, ReturnType<typeof setTimeout>>();
  /** Os que ainda têm pedido na rua, mesmo depois do tempo sem resposta. */
  const naRua = new Map<string, AbortController>();
  const conferindo = new Set<string>();
  const fotos = new Map<string, unknown>();
  const caiuEm = new Map<string, number>();
  let ultimoEnvio: Promise<void> = Promise.resolve();
  let contador = 0;

  // Uma chave por envio: duas abas abertas não apagam o registro uma da outra.
  function lerInterrompidos(): EnvioInterrompido[] {
    const achados: EnvioInterrompido[] = [];
    try {
      for (let i = 0; guarda && i < guarda.length; i++) {
        const chave = guarda.key(i);
        if (!chave?.startsWith(PREFIXO)) continue;
        achados.push({ id: chave.slice(PREFIXO.length), texto: guarda.getItem(chave) ?? "" });
      }
    } catch {
      // Celular que não deixa ler: não há o que avisar.
    }
    return achados.sort((a, b) => a.id.localeCompare(b.id));
  }

  function guardar(id: string, texto: string) {
    try {
      guarda?.setItem(PREFIXO + id, texto);
    } catch {
      // Sem guardar, o envio segue; só não avisa se o app fechar no meio.
    }
  }

  function esquecerGuardado(id: string) {
    try {
      guarda?.removeItem(PREFIXO + id);
    } catch {
      // Sem guardar, também não há o que limpar.
    }
  }

  function publicar(novo: Partial<EstadoDaFila>) {
    estado = { ...estado, ...novo };
    for (const ouvinte of [...ouvintes]) ouvinte();
  }

  const achar = (id: string) => estado.envios.find((e) => e.id === id);

  function mudar(id: string, mudanca: Partial<Envio>) {
    publicar({ envios: estado.envios.map((e) => (e.id === id ? { ...e, ...mudanca } : e)) });
  }

  function pararRelogio(id: string) {
    clearTimeout(relogios.get(id));
    relogios.delete(id);
  }

  function remover(id: string) {
    pararRelogio(id);
    fotos.delete(id);
    caiuEm.delete(id);
    esquecerGuardado(id);
    publicar({ envios: estado.envios.filter((e) => e.id !== id) });
  }

  function dispensarInterrompido(id: string) {
    esquecerGuardado(id);
    publicar({ interrompidos: estado.interrompidos.filter((i) => i.id !== id) });
  }

  function salvou(id: string) {
    const envio = achar(id);
    // Saiu da fila com o pedido na rua (troca de operador) e entrou mesmo assim.
    if (!envio) return dispensarInterrompido(id);
    if (envio.estado === "salvo") return;
    pararRelogio(id);
    esquecerGuardado(id);
    mudar(id, { estado: "salvo", erro: undefined, incerto: false });
    relogios.set(id, setTimeout(() => remover(id), TEMPO_DO_SALVO_MS));
    try {
      envio.pedido.aoSalvar?.();
    } catch (erro) {
      // Já gravou: um defeito na tela não pode virar "Não salvou".
      console.error("O aoSalvar do envio falhou:", erro);
    }
  }

  function naoSalvou(id: string, erro: string, incerto: boolean) {
    const envio = achar(id);
    // Já conferido no banco: a resposta perdida que chega depois não desmente.
    if (!envio || envio.estado === "salvo") return;
    pararRelogio(id);
    // Reabre o aviso: falha nunca fica escondida.
    mudar(id, { estado: "nao_salvou", erro, incerto, avisoFechado: false });
  }

  /** Vai pra rede. Termina quando responde OU quando passa do tempo. */
  async function mandar(id: string): Promise<void> {
    const envio = achar(id);
    // Pode ter saído da fila (troca de operador) enquanto esperava a vez.
    if (!envio) return;
    // Qualquer estado: o anterior pode ter voltado pro fim da fila no "Tentar de novo".
    const anteriores = estado.envios.slice(0, estado.envios.indexOf(envio));
    if (anteriores.some((e) => e.estado !== "salvo" && e.pedido.grupo === envio.pedido.grupo)) {
      return naoSalvou(id, ANTERIOR_PENDENTE, false);
    }
    if (envio.pedido.antes && !fotos.has(id)) {
      try {
        fotos.set(id, await comLimite(envio.pedido.antes(), "A internet não respondeu. Nada foi enviado."));
      } catch (erro) {
        return naoSalvou(id, mensagemDeErro(erro), false);
      }
      if (!achar(id)) return;
    }
    const controle = new AbortController();
    naRua.set(id, controle);
    const resposta = Promise.resolve()
      .then(() => envio.pedido.enviar(controle.signal))
      .then(
        () => {
          naRua.delete(id);
          salvou(id);
        },
        (erro: unknown) => {
          naRua.delete(id);
          caiuEm.set(id, Date.now());
          const recusado = bancoRecusou(erro);
          // Certeza de que não entrou: a próxima tentativa tira foto nova. Na
          // dúvida fica a antiga, porque a nova já poderia ter o próprio item.
          if (recusado) fotos.delete(id);
          naoSalvou(id, controle.signal.aborted ? SEM_RESPOSTA : mensagemDeErro(erro), !recusado);
        },
      );
    return new Promise((seguir) => {
      relogios.set(
        id,
        setTimeout(() => {
          naoSalvou(id, SEM_RESPOSTA, true);
          seguir();
        }, TEMPO_SEM_RESPOSTA_MS),
      );
      void resposta.then(seguir);
    });
  }

  /** Um de cada vez, na ordem em que a pessoa tocou. */
  function entrarNaVez(id: string) {
    pararRelogio(id);
    mudar(id, { estado: "enviando", erro: undefined });
    ultimoEnvio = ultimoEnvio.then(() => mandar(id));
  }

  /** Manda agora tudo que ainda estava nos 5 s. */
  function enviarJa() {
    for (const e of estado.envios) if (e.estado === "esperando") entrarNaVez(e.id);
  }

  /**
   * Sem outro envio da OS na frente, a foto já vale nos 5 s. Assim, fechar o app
   * nesse meio grava: não há tempo de ler e depois enviar. Chegou depois da
   * vez, não serve: poderia já ter o próprio item.
   */
  function adiantarFoto(id: string) {
    void achar(id)
      ?.pedido.antes?.()
      .then((foto) => {
        if (achar(id)?.estado === "esperando") fotos.set(id, foto);
      })
      .catch(() => {
        // Na vez dele, tenta de novo e aí avisa.
      });
  }

  function por<Antes>(pedido: PedidoDeEnvio<Antes>): string {
    // A segunda ação começou: a primeira vai agora.
    enviarJa();
    const id = `${Date.now().toString(36)}-${(contador++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const sozinho = !estado.envios.some((e) => e.estado !== "salvo" && e.pedido.grupo === pedido.grupo);
    guardar(id, pedido.texto);
    publicar({ envios: [...estado.envios, { id, pedido: pedido as PedidoDeEnvio, estado: "esperando" }] });
    if (pedido.semEspera) entrarNaVez(id);
    else {
      relogios.set(id, setTimeout(() => entrarNaVez(id), TEMPO_DE_DESFAZER_MS));
      if (sozinho) adiantarFoto(id);
    }
    return id;
  }

  /**
   * Pergunta ao banco se o envio incerto entrou. `false` só quando é certeza de
   * que não: sem resposta, ou com o pedido ainda na rua, fica como está.
   */
  async function entrouNoBanco(envio: Envio): Promise<boolean | "nao_sei"> {
    if (!envio.incerto) return false;
    // Lido ANTES de perguntar: se o pedido terminar durante a pergunta, o "não"
    // é de antes de ele entrar.
    const estavaNaRua = naRua.has(envio.id);
    const falta = (caiuEm.get(envio.id) ?? 0) + TEMPO_PRA_CONFERIR_MS - Date.now();
    if (!estavaNaRua && falta > 0) await new Promise((pronto) => setTimeout(pronto, falta));
    try {
      if (await comLimite(envio.pedido.jaGravou(fotos.get(envio.id)), SEM_RESPOSTA)) return true;
    } catch (erro) {
      naoSalvou(envio.id, mensagemDeErro(erro), true);
      return "nao_sei";
    }
    if (!estavaNaRua) return false;
    // Pendurado: solta. Soltar não prova que não gravou, então o próximo toque
    // espera assentar e confere de novo.
    naRua.get(envio.id)?.abort();
    naoSalvou(envio.id, SEM_RESPOSTA, true);
    return "nao_sei";
  }

  async function resolver(id: string, seNaoEntrou: () => void) {
    const envio = achar(id);
    if (envio?.estado !== "nao_salvou" || conferindo.has(id)) return;
    if (!envio.incerto) return seNaoEntrou();
    conferindo.add(id);
    mudar(id, { erro: "Conferindo se salvou..." });
    const entrou = await entrouNoBanco(envio);
    conferindo.delete(id);
    // A resposta atrasada pode ter chegado durante a conferência.
    if (achar(id)?.estado !== "nao_salvou") return;
    if (entrou === true) salvou(id);
    else if (entrou === false) seNaoEntrou();
  }

  return {
    assinar(ouvinte: () => void) {
      ouvintes.add(ouvinte);
      return () => {
        ouvintes.delete(ouvinte);
      };
    },
    ler: () => estado,
    por,
    enviarJa,

    /** Salva uma vez só: na dúvida, confere no banco antes de mandar de novo. */
    tentarDeNovo: (id: string) => resolver(id, () => entrarNaVez(id)),

    /**
     * Nos 5 s, cancela sem nada sair do celular. Se não salvou, tira. Depois de
     * salvo, só desfaz quem tem `voltar`. Com o pedido a caminho, não faz nada.
     */
    async desfazer(id: string) {
      const envio = achar(id);
      if (envio?.estado === "esperando") remover(id);
      else if (envio?.estado === "nao_salvou") await resolver(id, () => remover(id));
      else if (envio?.estado === "salvo" && envio.pedido.voltar) {
        remover(id);
        por({ ...envio.pedido.voltar, semEspera: true });
      }
    },

    fecharAviso: (id: string) => mudar(id, { avisoFechado: true }),

    dispensarInterrompido,

    /**
     * Saiu da conta: nada do operador anterior é mandado com o login do
     * próximo. O que não salvou vira aviso, como se o app tivesse fechado.
     */
    trocarDeOperador() {
      const semSalvar = estado.envios.filter((e) => e.estado !== "salvo");
      for (const e of estado.envios) pararRelogio(e.id);
      // Um pedido preso do operador anterior não segura a fila do próximo.
      ultimoEnvio = Promise.resolve();
      publicar({
        envios: [],
        interrompidos: [...estado.interrompidos, ...semSalvar.map((e) => ({ id: e.id, texto: e.pedido.texto }))],
      });
    },
  };
}

export type FilaDeEnvios = ReturnType<typeof criarFilaDeEnvios>;

/**
 * Fechar o app ou trocar de app manda na hora o que estava nos 5 s. No celular
 * o `visibilitychange` é o último sinal garantido; o `pagehide` cobre o resto.
 */
export function enviarAoFechar(fila: FilaDeEnvios): () => void {
  const aoEsconder = () => {
    if (document.visibilityState === "hidden") fila.enviarJa();
  };
  document.addEventListener("visibilitychange", aoEsconder);
  window.addEventListener("pagehide", fila.enviarJa);
  return () => {
    document.removeEventListener("visibilitychange", aoEsconder);
    window.removeEventListener("pagehide", fila.enviarJa);
  };
}

/**
 * O aviso do topo, um por vez. Primeiro o que ainda dá pra desfazer (tem hora
 * pra acabar), depois o que não salvou, o que está indo, o que o app fechou no
 * meio e, por último, o que salvou.
 */
export function avisoDaFila(fila: FilaDeEnvios, { envios, interrompidos }: EstadoDaFila): AvisoDoTopo | null {
  const ultimo = (estado: EstadoDoEnvio) => envios.filter((e) => e.estado === estado && !e.avisoFechado).at(-1);
  // Dos que não salvaram, o primeiro: é ele que segura os outros da mesma OS.
  const envio = ultimo("esperando") ?? envios.find((e) => e.estado === "nao_salvou") ?? ultimo("enviando");
  if (!envio && interrompidos.length > 0) {
    const [{ id, texto }] = interrompidos;
    return {
      estado: "confira",
      texto,
      detalhe: "O app fechou antes de confirmar. Confira se ficou salvo.",
      aoFechar: () => fila.dispensarInterrompido(id),
    };
  }
  const mostrado = envio ?? ultimo("salvo");
  if (!mostrado) return null;
  const { id, pedido, estado, erro } = mostrado;
  if (estado === "nao_salvou") {
    // Sem o X: some quando salvar ou quando a pessoa tirar.
    return {
      estado,
      texto: pedido.texto,
      detalhe: erro,
      aoTentarDeNovo: () => void fila.tentarDeNovo(id),
      aoDesfazer: () => void fila.desfazer(id),
      rotuloDesfazer: pedido.rotuloTirar,
    };
  }
  const daPraDesfazer = estado === "esperando" || (estado === "salvo" && pedido.voltar);
  return {
    estado: estado === "salvo" ? "salvo" : "enviando",
    texto: pedido.texto,
    aoDesfazer: daPraDesfazer ? () => void fila.desfazer(id) : undefined,
    aoFechar: () => fila.fecharAviso(id),
  };
}

function guardaDoCelular(): Guarda | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A fila do app: uma só, viva enquanto ele estiver aberto, em qualquer tela. */
export const filaDeEnvios = criarFilaDeEnvios(typeof window === "undefined" ? null : guardaDoCelular());

if (typeof window !== "undefined") {
  enviarAoFechar(filaDeEnvios);
  supabase.auth.onAuthStateChange((evento) => {
    if (evento === "SIGNED_OUT") filaDeEnvios.trocarDeOperador();
  });
}

export function useEnvios(fila: FilaDeEnvios = filaDeEnvios) {
  const estado = useSyncExternalStore(fila.assinar, fila.ler);
  return { ...estado, aviso: avisoDaFila(fila, estado) };
}

import { diaBrasileiro, diaLocal, diasEntre } from "@/lib/datas";
import { clientesSumidos, resumirPorCliente, type ResumoDoCliente } from "./clientesSumidos";
import {
  listaDeRetornos,
  quandoVenceORetorno,
  referenciaDoRetorno,
  retornosPrevistos,
  type OrdemParaRetorno,
  type RetornoPrevisto,
  type ServicoComIntervalo,
} from "./retornos";
import { telefoneParaWhatsapp } from "./whatsapp";

/**
 * O cartão "Clientes pra chamar" do Início (#1473): junta as duas listas que
 * já moram em Clientes, "Retornos" (#381) e "Sumiram" (#455), e mostra quem
 * vale a pena chamar hoje.
 *
 * Nenhuma conta nova: quem está atrasado e quem sumiu saem das mesmas funções
 * das duas listas. Aqui só se decide quem cabe no cartão e quem já foi chamado.
 */

/** Sem vir há mais de tantos meses, o cliente "sumiu": o padrão do filtro "Sumiram" de Clientes (decisão da dona, 17/10/2026, #455). */
export const MESES_SEM_VIR = 6;
export const MAXIMO_NO_CARTAO = 5;
/** Dos lugares do cartão, quantos são dos retornos; o que sobra de um lado vai pro outro. */
export const VAGAS_DE_RETORNO = 3;
/**
 * Chamado por um motivo, o cliente descansa do OUTRO (outro serviço, ou "sumiu")
 * por tantos dias. Pelo mesmo motivo, só volta depois de uma visita nova.
 * Sem isto, quem tem dois serviços vencidos voltaria pra lista logo depois do
 * clique, e receberia duas mensagens seguidas.
 */
export const DIAS_DE_DESCANSO = 30;

interface ClienteDoCartao {
  id: string;
  nome: string;
  telefone: string | null;
  nao_avisar?: boolean | null;
}

export type PessoaPraChamar<C> =
  | { motivo: "retorno"; cliente: C; retorno: RetornoPrevisto }
  | { motivo: "sumiu"; cliente: C; resumo: ResumoDoCliente };

export interface EntradaClientesPraChamar<C> {
  /** As OS faturadas da empresa toda (o carro pode ter voltado em outra loja). */
  ordens: readonly OrdemParaRetorno[];
  servicos: readonly ServicoComIntervalo[];
  /** O dono de hoje de cada carro. */
  donos: ReadonlyMap<string, string>;
  clientes: readonly C[];
  /** Última conversa aberta de cada retorno (`referenciaDoRetorno`) nesta loja. */
  avisosDeRetorno: ReadonlyMap<string, string>;
  /** Última conversa aberta com cada cliente que sumiu, pelo id dele, nesta loja. */
  chamadosDeSumido: ReadonlyMap<string, string>;
  lojaId: string;
  /** "AAAA-MM-DD", o dia da loja (`hojeLocal()`). */
  hoje: string;
}

export interface ClientesPraChamar<C> {
  pessoas: PessoaPraChamar<C>[];
  /** Quantas pessoas ficaram de fora por falta de lugar. */
  maisN: number;
  /** Quem entraria, mas não tem telefone que o WhatsApp aceite. */
  semTelefone: number;
  temRetorno: boolean;
  temSumido: boolean;
}

export function montarClientesPraChamar<C extends ClienteDoCartao>(
  e: EntradaClientesPraChamar<C>,
): ClientesPraChamar<C> {
  const previstos = retornosPrevistos(e.ordens, e.servicos, e.hoje, e.donos);

  const descansando = new Set<string>();
  const anotarDescanso = (clienteId: string, quando: string | undefined) => {
    if (quando && diasEntre(diaLocal(quando), e.hoje) < DIAS_DE_DESCANSO) descansando.add(clienteId);
  };
  for (const r of previstos) anotarDescanso(r.clienteId, e.avisosDeRetorno.get(referenciaDoRetorno(r)));
  for (const [clienteId, quando] of e.chamadosDeSumido) anotarDescanso(clienteId, quando);

  // Chamado depois da última vez que veio: já foi. O chamado de antes disso era de outra volta.
  const jaFoi = (quando: string | undefined, ultimaVez: string) => quando !== undefined && diaLocal(quando) >= ultimaVez;

  // Cada loja só chama quem foi atendido por último nela: as conversas abertas são
  // de cada loja, e sem isto o cliente receberia mensagem de duas. Nos retornos
  // Clientes já é assim; em "Sumiram" ele aparece em todas as lojas.
  const daLoja = new Set(e.ordens.filter((o) => o.loja_id === e.lojaId).map((o) => o.id));
  const { atrasados, estaSemana } = listaDeRetornos(
    previstos.filter((r) => daLoja.has(r.ordemId)),
    e.clientes,
    e.hoje,
  );

  const ultimaVisita = new Map<string, OrdemParaRetorno>();
  const quandoVeio = (o: OrdemParaRetorno) => Date.parse(o.data_fechamento ?? o.data_abertura);
  for (const o of e.ordens) {
    if (o.status !== "faturada") continue;
    const atual = ultimaVisita.get(o.cliente_id);
    if (!atual || quandoVeio(o) > quandoVeio(atual)) ultimaVisita.set(o.cliente_id, o);
  }

  const vistos = new Set<string>();
  const semTelefone = new Set<string>();
  const entra = (cliente: C) => {
    if (vistos.has(cliente.id) || descansando.has(cliente.id)) return false;
    if (telefoneParaWhatsapp(cliente.telefone) === null) {
      semTelefone.add(cliente.id);
      return false;
    }
    vistos.add(cliente.id);
    return true;
  };

  const retornos = [...atrasados, ...estaSemana].flatMap(({ retorno, cliente }): PessoaPraChamar<C>[] =>
    !jaFoi(e.avisosDeRetorno.get(referenciaDoRetorno(retorno)), retorno.ultimoDia) && entra(cliente)
      ? [{ motivo: "retorno", cliente, retorno }]
      : [],
  );
  const sumidos = clientesSumidos(e.clientes, resumirPorCliente(e.ordens), e.hoje, MESES_SEM_VIR).flatMap(
    ({ cliente, resumo }): PessoaPraChamar<C>[] =>
      ultimaVisita.get(cliente.id)?.loja_id === e.lojaId &&
      !jaFoi(e.chamadosDeSumido.get(cliente.id), resumo.ultimaVisita) &&
      entra(cliente)
        ? [{ motivo: "sumiu", cliente, resumo }]
        : [],
  );

  const vagasDeRetorno = Math.max(VAGAS_DE_RETORNO, MAXIMO_NO_CARTAO - sumidos.length);
  const comRetorno = retornos.slice(0, vagasDeRetorno);
  const pessoas = [...comRetorno, ...sumidos.slice(0, MAXIMO_NO_CARTAO - comRetorno.length)];
  return {
    pessoas,
    maisN: retornos.length + sumidos.length - pessoas.length,
    semTelefone: semTelefone.size,
    temRetorno: retornos.length > 0,
    temSumido: sumidos.length > 0,
  };
}

/** A linha cinza. Nunca diz quanto o cliente gastou: o Início é visto por quem não vê valores. */
export function detalheDaPessoa(pessoa: PessoaPraChamar<unknown>): string {
  if (pessoa.motivo === "retorno") {
    const { servico, veiculo, diasDeAtraso } = pessoa.retorno;
    return [servico, veiculo, quandoVenceORetorno(diasDeAtraso)].join(" · ");
  }
  const { ultimaVisita, ultimoServico } = pessoa.resumo;
  return [`Última visita em ${diaBrasileiro(ultimaVisita)}`, ultimoServico].filter(Boolean).join(" · ");
}

/** O pé do cartão: "e mais 3 · 2 sem telefone que sirva pro WhatsApp". */
export function textoDoRestante({ maisN, semTelefone }: { maisN: number; semTelefone: number }): string {
  return [
    maisN > 0 ? `e mais ${maisN}` : null,
    semTelefone > 0 ? `${semTelefone} sem telefone que sirva pro WhatsApp` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** O pedido que o cartão manda pra tela de Clientes: abrir já numa das duas listas. */
export interface PedidoVerClientes {
  verClientes: "retornos" | "sumiram";
}

export function lerPedidoVerClientes(state: unknown): PedidoVerClientes["verClientes"] | null {
  const valor = (state as { verClientes?: unknown } | null | undefined)?.verClientes;
  return valor === "retornos" || valor === "sumiram" ? valor : null;
}

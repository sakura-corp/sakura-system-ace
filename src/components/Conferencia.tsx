import { Check, ChevronRight, CircleAlert, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { mensagemDeErro } from "@/lib/errors";
import {
  ehBloqueioDoBanco,
  ehTravaDoBanco,
  ocorrenciaLiberada,
  type IdBloqueio,
  type IdRegra,
  type Ocorrencia,
  type ResultadoConferencia,
} from "@/schemas/conferencia";
import type { LiberacaoDaOrdem } from "@/types/os";
import { AvisoDeErro } from "./Aviso";
import { Botao } from "./Botao";
import { LiberarMesmoAssim } from "./LiberarMesmoAssim";
import { Modal } from "./Modal";

/**
 * A lista "Precisa / Vale conferir" (#1107): tudo o que falta antes de
 * encerrar, de uma vez, no passo "conferir" do fechamento (#1088).
 *
 * Quem decide o que entra é a tabela de conferências (`conferir()`, #1105);
 * esta peça só mostra. Cada item tem uma linha forte (o que é) e uma de
 * detalhe (o porquê, a frase da regra). Quando a tela sabe consertar ali
 * mesmo (um campo só, como a km), ela manda o campo por `consertoNaLinha`;
 * senão a linha inteira é um botão que leva ao campo (`onIrAte`).
 *
 * Nada aqui grava nem apaga: "Voltar" (e o Esc) só fecha a janela, e quem
 * grava é o "Salvar e continuar" de quem chamou. A exceção é o que vem de
 * `liberacao` (#1108): o "Liberar mesmo assim" e o "Pedir liberação" gravam
 * pelas funções que quem chamou manda.
 */

/** A linha forte de cada regra: o que é, curto. O porquê é a frase da regra. */
const O_QUE_E: Record<IdRegra, string> = {
  // A frase destas duas já começa dizendo o que falta: a linha forte diz o campo.
  km_faltando: "KM de entrada",
  os_sem_veiculo: "Veículo",
  falta_preco: "Falta preço",
  item_zerado: "Item por R$ 0,00",
  dado_fiscal_nota: "Falta dado pra nota fiscal",
  garantia_sem_prazo: "Item sem prazo de garantia",
  abaixo_do_custo: "Abaixo do custo",
  km_menor: "Quilometragem menor que a anterior",
  peca_sem_custo: "Peça sem custo cadastrado",
  estoque_negativo: "Estoque fica negativo",
};

/** "2 precisam, 1 vale conferir, 1 liberado"; sem nada, "Tudo certo ✓". */
function resumoDaConferencia(precisa: number, resultado: ResultadoConferencia, liberadas: number): string {
  const vale = resultado.valeConferir.length + resultado.maisValeConferir;
  const partes: string[] = [];
  if (precisa > 0) partes.push(`${precisa} ${precisa === 1 ? "precisa" : "precisam"}`);
  if (vale > 0) partes.push(`${vale} ${vale === 1 ? "vale" : "valem"} conferir`);
  if (liberadas > 0) partes.push(`${liberadas} ${liberadas === 1 ? "liberado" : "liberados"}`);
  return partes.length > 0 ? partes.join(", ") : "Tudo certo ✓";
}

/**
 * O "liberar mesmo assim" da lista (#1108). Sem isto, a lista é a de antes:
 * quem trava (ou não) é o `travarComPrecisa`.
 *
 * Com isto, só trava o que o banco também trava (`TRAVAS_DO_BANCO`) e
 * ainda não foi liberado nesta OS; o resto de "Precisa" avisa e deixa seguir
 * (item 33 de `docs/licoes.md`: validação sem saída é tranca). O que já foi
 * liberado sai de "Precisa" e vai pra "Liberado", com o motivo.
 */
export interface LiberacaoDaConferencia {
  /** O que já foi liberado nesta OS. */
  liberadas: readonly LiberacaoDaOrdem[];
  /** Os itens da OS, pra saber o que a liberação de "item por R$ 0,00" cobre (#1322). */
  itens?: Parameters<typeof ocorrenciaLiberada>[2];
  /** Quem está logado tem `liberar_conferencia`: vê o link; senão, o "Pedir liberação". */
  podeLiberar: boolean;
  /** Grava a liberação (com o motivo) e recarrega o que já foi liberado. Lança com a frase do erro. */
  aoLiberar: (regras: IdBloqueio[], motivo: string) => Promise<void>;
  /** Marca a OS como "esperando liberação". Lança com a frase do erro. */
  aoPedir: () => Promise<void>;
  /**
   * Busca de novo o que foi liberado (revisão da #1108): quem pediu espera a
   * liberação chegar de OUTRO computador, e sem isto só saindo da tela.
   */
  aoConferirDeNovo: () => Promise<void>;
  /** A OS já tinha o pedido (feito antes, nesta ou noutra tela): abre como "Pedido enviado". */
  jaPedida?: boolean;
}

function chaveDa(oc: Ocorrencia): string {
  return `${oc.regra}:${oc.itemId ?? ""}`;
}

interface ConferenciaProps {
  resultado: ResultadoConferencia;
  titulo?: string;
  /**
   * "Precisa" desliga o "Salvar e continuar" até resolver. Desligada, a lista
   * mostra o "Precisa" do mesmo jeito, mas deixa seguir (é o caso do banco que
   * ainda não tem a trava da #1108: validação sem saída é tranca, item 33).
   * Ignorada quando vem `liberacao`: aí só trava o bloqueio do banco.
   */
  travarComPrecisa?: boolean;
  liberacao?: LiberacaoDaConferencia;
  /** Gravando e encerrando: o botão fica ocupado e a janela não fecha. */
  continuando?: boolean;
  erro?: string | null;
  /** O campo de conserto na própria linha, ou null pra linha levar ao campo. */
  consertoNaLinha?: (oc: Ocorrencia) => ReactNode;
  onIrAte: (oc: Ocorrencia) => void;
  onVoltar: () => void;
  onContinuar: () => void;
}

export function Conferencia({
  resultado,
  titulo = "Conferir antes de encerrar",
  travarComPrecisa = true,
  liberacao,
  continuando = false,
  erro = null,
  consertoNaLinha,
  onIrAte,
  onVoltar,
  onContinuar,
}: ConferenciaProps) {
  const listaRef = useRef<HTMLDivElement>(null);
  const [pedido, setPedido] = useState<"nao" | "enviando" | "feito">(liberacao?.jaPedida ? "feito" : "nao");
  const [erroDoPedido, setErroDoPedido] = useState<string | null>(null);
  const [conferindoDeNovo, setConferindoDeNovo] = useState(false);

  async function conferirDeNovo() {
    if (!liberacao) return;
    setErroDoPedido(null);
    setConferindoDeNovo(true);
    try {
      await liberacao.aoConferirDeNovo();
    } catch (err) {
      setErroDoPedido(mensagemDeErro(err));
    } finally {
      setConferindoDeNovo(false);
    }
  }

  // O que já foi liberado sai de "Precisa". "Item por R$ 0,00" vale só pros
  // itens que a liberação cobriu (#1322); km e veículo, pra OS.
  const liberadaPorRegra = new Map(liberacao?.liberadas.map((l) => [l.regra as string, l]));
  const estaLiberada = (oc: Ocorrencia) =>
    ocorrenciaLiberada(oc, liberacao?.liberadas ?? [], liberacao?.itens);
  const precisaAberta = liberacao ? resultado.precisa.filter((oc) => !estaLiberada(oc)) : resultado.precisa;
  const regrasLiberadas = [
    ...new Set(resultado.precisa.filter(estaLiberada).map((oc) => oc.regra as IdBloqueio)),
  ];
  const bloqueiosAbertos = [
    ...new Set(precisaAberta.filter((oc) => ehBloqueioDoBanco(oc.regra)).map((oc) => oc.regra as IdBloqueio)),
  ];

  const resumo = resumoDaConferencia(precisaAberta.length, resultado, regrasLiberadas.length);
  const temPrecisa = precisaAberta.length > 0;
  const tudoCerto =
    !temPrecisa &&
    regrasLiberadas.length === 0 &&
    resultado.valeConferir.length === 0 &&
    resultado.maisValeConferir === 0;
  // "Falta preço" trava e não se libera (#1322): some do "Liberar", mas segura o botão.
  const travado = liberacao
    ? precisaAberta.some((oc) => ehTravaDoBanco(oc.regra))
    : travarComPrecisa && temPrecisa;

  async function pedirLiberacao() {
    if (!liberacao) return;
    setErroDoPedido(null);
    setPedido("enviando");
    try {
      await liberacao.aoPedir();
      setPedido("feito");
    } catch (err) {
      setErroDoPedido(mensagemDeErro(err));
      setPedido("nao");
    }
  }

  // O foco: no primeiro item de "Precisa" (ou do "Vale conferir"; sem nada, no
  // "Salvar e continuar"). Ao abrir, e de novo quando um conserto na linha tira
  // o item em que se estava (o foco iria parar no fundo da página). O
  // `setTimeout` é porque o Modal, que roda o efeito dele DEPOIS deste (é o
  // pai), põe o foco no ✕ ao abrir.
  const chaves = [...precisaAberta, ...resultado.valeConferir].map(chaveDa).join("|");
  useEffect(() => {
    const timer = setTimeout(() => {
      const raiz = listaRef.current?.closest('[role="dialog"]');
      if (!raiz) return;
      const ativo = document.activeElement;
      const focoNaLista = ativo instanceof HTMLElement && listaRef.current?.contains(ativo);
      const focoNoBotao = ativo instanceof HTMLElement && ativo.dataset.continuarConferencia !== undefined;
      if (focoNaLista || (focoNoBotao && !tudoCerto)) return;
      const alvo =
        raiz.querySelector<HTMLElement>("[data-item-da-conferencia] :is(input, button, select, textarea)") ??
        raiz.querySelector<HTMLElement>("[data-continuar-conferencia]:not([disabled])");
      alvo?.focus();
    }, 0);
    return () => clearTimeout(timer);
    // `tudoCerto` sai de `chaves`; o efeito roda quando a lista muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaves]);

  return (
    <Modal
      titulo={titulo}
      // Sem pendência, o "Tudo certo ✓" grande já diz tudo (e é ele que fala).
      descricao={tudoCerto ? undefined : resumo}
      onFechar={() => {
        if (!continuando) onVoltar();
      }}
      notaDoRodape={
        travado
          ? liberacao && bloqueiosAbertos.length > 0
            ? 'Resolva ou libere o que está em "Precisa" pra continuar.'
            : 'Resolva o que está em "Precisa" pra continuar.'
          : undefined
      }
      rodape={
        <>
          <Botao variante="secundario" onClick={onVoltar} disabled={continuando}>
            Voltar
          </Botao>
          <Botao
            variante="principal"
            onClick={onContinuar}
            disabled={travado}
            ocupado={continuando}
            data-continuar-conferencia=""
          >
            {continuando ? "Salvando..." : "Salvar e continuar"}
          </Botao>
        </>
      }
    >
      <div ref={listaRef} className="space-y-5">
        {/* O resumo falado de novo quando muda (um conserto tira um item). */}
        {!tudoCerto && (
          <p role="status" className="sr-only">
            {resumo}
          </p>
        )}
        {erro && <AvisoDeErro className="text-corpo">{erro}</AvisoDeErro>}
        {tudoCerto ? (
          <p role="status" className="py-6 text-center text-subtitulo font-semibold text-ok">
            Tudo certo ✓
          </p>
        ) : (
          <>
            {temPrecisa && (
              <Grupo titulo={`Precisa (${precisaAberta.length})`} tom="perigo">
                {!travado && (
                  <p className="text-rotulo text-texto-2">
                    {liberacao
                      ? "Dá pra seguir mesmo assim, mas confira antes."
                      : "Por enquanto dá pra seguir mesmo assim, mas confira antes."}
                  </p>
                )}
                <ul className="space-y-2">
                  {precisaAberta.map((oc) => (
                    <ItemDaLista key={chaveDa(oc)} oc={oc} conserto={consertoNaLinha?.(oc)} onIrAte={onIrAte} />
                  ))}
                </ul>
                {liberacao && bloqueiosAbertos.length > 0 && (
                  <div className="space-y-2">
                    {liberacao.podeLiberar ? (
                      <LiberarMesmoAssim
                        itens={[...new Set(bloqueiosAbertos.map((regra) => O_QUE_E[regra]))]}
                        aoLiberar={(motivo) => liberacao.aoLiberar(bloqueiosAbertos, motivo)}
                      />
                    ) : pedido === "feito" ? (
                      <div className="space-y-2">
                        <p role="status" className="text-rotulo text-texto-2">
                          Pedido enviado. Quem tem a permissão libera desta OS, de outro computador.
                        </p>
                        <Botao
                          variante="secundario"
                          tamanho="pequeno"
                          onClick={() => void conferirDeNovo()}
                          ocupado={conferindoDeNovo}
                        >
                          Conferir de novo
                        </Botao>
                        {erroDoPedido && <AvisoDeErro className="text-rotulo">{erroDoPedido}</AvisoDeErro>}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-rotulo text-texto-2">
                          Você não tem a permissão de liberar. Peça a quem tem.
                        </p>
                        <Botao
                          grava
                          variante="secundario"
                          tamanho="pequeno"
                          onClick={() => void pedirLiberacao()}
                          ocupado={pedido === "enviando"}
                        >
                          Pedir liberação
                        </Botao>
                        {erroDoPedido && <AvisoDeErro className="text-rotulo">{erroDoPedido}</AvisoDeErro>}
                      </div>
                    )}
                  </div>
                )}
              </Grupo>
            )}
            {regrasLiberadas.length > 0 && (
              <Grupo titulo={`Liberado (${regrasLiberadas.length})`} tom="ok">
                <ul className="space-y-2">
                  {regrasLiberadas.map((regra) => {
                    const lib = liberadaPorRegra.get(regra);
                    return (
                      <li key={regra} className="rounded-xl border border-linha px-3 py-2">
                        <span className="block text-corpo font-semibold text-texto">{O_QUE_E[regra]}</span>
                        <span className="block break-words text-rotulo text-texto-2">
                          Liberado: {lib?.motivo}
                          {lib?.operador_nome ? `, por ${lib.operador_nome}` : ""}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </Grupo>
            )}
            {resultado.valeConferir.length > 0 && (
              <Grupo
                titulo={`Vale conferir (${resultado.valeConferir.length + resultado.maisValeConferir})`}
                tom="atencao"
              >
                <ul className="space-y-2">
                  {resultado.valeConferir.map((oc) => (
                    <ItemDaLista key={chaveDa(oc)} oc={oc} conserto={consertoNaLinha?.(oc)} onIrAte={onIrAte} />
                  ))}
                </ul>
                {resultado.maisValeConferir > 0 && (
                  <p className="px-3 text-rotulo font-semibold text-texto-2">+{resultado.maisValeConferir}</p>
                )}
              </Grupo>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Grupo({
  titulo,
  tom,
  children,
}: {
  titulo: string;
  tom: "perigo" | "atencao" | "ok";
  children: ReactNode;
}) {
  const id = useId();
  // Ícone e palavra junto da cor (regra 4 do visual novo, #990): a forma também
  // separa os três, como no `Aviso` (triângulo é perigo, círculo é atenção, visto é certo).
  const Icone = tom === "perigo" ? TriangleAlert : tom === "ok" ? Check : CircleAlert;
  const cor = tom === "perigo" ? "text-perigo" : tom === "ok" ? "text-ok" : "text-atencao";
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h3
        id={id}
        className={`flex items-center gap-1.5 text-corpo font-semibold ${cor}`}
      >
        <Icone aria-hidden="true" className="size-4 shrink-0" strokeWidth={2.25} />
        {titulo}
      </h3>
      {children}
    </section>
  );
}

function ItemDaLista({
  oc,
  conserto,
  onIrAte,
}: {
  oc: Ocorrencia;
  conserto: ReactNode;
  onIrAte: (oc: Ocorrencia) => void;
}) {
  const textos = (
    <span className="min-w-0 flex-1">
      <span className="block text-corpo font-semibold text-texto">{O_QUE_E[oc.regra]}</span>
      <span className="block break-words text-rotulo text-texto-2">{oc.frase}</span>
    </span>
  );
  if (conserto) {
    return (
      <li data-item-da-conferencia="" className="space-y-2 rounded-xl border border-linha px-3 py-2">
        <span className="flex">{textos}</span>
        {conserto}
      </li>
    );
  }
  return (
    <li data-item-da-conferencia="">
      <button
        type="button"
        onClick={() => onIrAte(oc)}
        className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-linha px-3 py-2 text-left transition-colors hover:bg-passar/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acao-clara"
      >
        {textos}
        <span className="flex shrink-0 items-center gap-1 text-rotulo text-texto-2">
          Ir até
          <ChevronRight aria-hidden="true" className="size-4" />
        </span>
      </button>
    </li>
  );
}

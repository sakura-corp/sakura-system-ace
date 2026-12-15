import { ChevronRight, CircleAlert, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import type { IdRegra, Ocorrencia, ResultadoConferencia } from "@/schemas/conferencia";
import { AvisoDeErro } from "./Aviso";
import { Botao } from "./Botao";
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
 * grava é o "Salvar e continuar" de quem chamou.
 */

/** A linha forte de cada regra: o que é, curto. O porquê é a frase da regra. */
const O_QUE_E: Record<IdRegra, string> = {
  // A frase destas duas já começa dizendo o que falta: a linha forte diz o campo.
  km_faltando: "KM de entrada",
  os_sem_veiculo: "Veículo",
  item_zerado: "Item por R$ 0,00",
  dado_fiscal_nota: "Falta dado pra nota fiscal",
  garantia_sem_prazo: "Item sem prazo de garantia",
  abaixo_do_custo: "Abaixo do custo",
  km_menor: "Quilometragem menor que a anterior",
  peca_sem_custo: "Peça sem custo cadastrado",
  estoque_negativo: "Estoque fica negativo",
};

/** "2 precisam, 1 vale conferir"; sem nada, "Tudo certo ✓". */
function resumoDaConferencia(resultado: ResultadoConferencia): string {
  const precisa = resultado.precisa.length;
  const vale = resultado.valeConferir.length + resultado.maisValeConferir;
  const partes: string[] = [];
  if (precisa > 0) partes.push(`${precisa} ${precisa === 1 ? "precisa" : "precisam"}`);
  if (vale > 0) partes.push(`${vale} ${vale === 1 ? "vale" : "valem"} conferir`);
  return partes.length > 0 ? partes.join(", ") : "Tudo certo ✓";
}

function chaveDa(oc: Ocorrencia): string {
  return `${oc.regra}:${oc.itemId ?? ""}`;
}

interface ConferenciaProps {
  resultado: ResultadoConferencia;
  titulo?: string;
  /**
   * "Precisa" desliga o "Salvar e continuar" até resolver. Desligada, a lista
   * mostra o "Precisa" do mesmo jeito, mas deixa seguir (enquanto não existe
   * o "liberar mesmo assim", #1108: validação sem saída é tranca, item 33).
   */
  travarComPrecisa?: boolean;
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
  continuando = false,
  erro = null,
  consertoNaLinha,
  onIrAte,
  onVoltar,
  onContinuar,
}: ConferenciaProps) {
  const listaRef = useRef<HTMLDivElement>(null);
  const resumo = resumoDaConferencia(resultado);
  const temPrecisa = resultado.precisa.length > 0;
  const tudoCerto = !temPrecisa && resultado.valeConferir.length === 0 && resultado.maisValeConferir === 0;
  const travado = travarComPrecisa && temPrecisa;

  // O foco: no primeiro item de "Precisa" (ou do "Vale conferir"; sem nada, no
  // "Salvar e continuar"). Ao abrir, e de novo quando um conserto na linha tira
  // o item em que se estava (o foco iria parar no fundo da página). O
  // `setTimeout` é porque o Modal, que roda o efeito dele DEPOIS deste (é o
  // pai), põe o foco no ✕ ao abrir.
  const chaves = [...resultado.precisa, ...resultado.valeConferir].map(chaveDa).join("|");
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
      notaDoRodape={travado ? 'Resolva o que está em "Precisa" pra continuar.' : undefined}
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
              <Grupo titulo={`Precisa (${resultado.precisa.length})`} tom="perigo">
                {!travarComPrecisa && (
                  <p className="text-rotulo text-texto-2">
                    Por enquanto dá pra seguir mesmo assim, mas confira antes.
                  </p>
                )}
                <ul className="space-y-2">
                  {resultado.precisa.map((oc) => (
                    <ItemDaLista key={chaveDa(oc)} oc={oc} conserto={consertoNaLinha?.(oc)} onIrAte={onIrAte} />
                  ))}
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
  tom: "perigo" | "atencao";
  children: ReactNode;
}) {
  const id = useId();
  // Ícone e palavra junto da cor (regra 4 do visual novo, #990): a forma também
  // separa os dois, como no `Aviso` (triângulo é perigo, círculo é atenção).
  const Icone = tom === "perigo" ? TriangleAlert : CircleAlert;
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h3
        id={id}
        className={`flex items-center gap-1.5 text-corpo font-semibold ${tom === "perigo" ? "text-perigo" : "text-atencao"}`}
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

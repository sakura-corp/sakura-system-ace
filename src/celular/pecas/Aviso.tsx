import { CircleCheck, RefreshCw, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { Botao } from "@/components/Botao";

/**
 * Os três estados que todo envio mostra (a dona, 11/12), e o "Confira" do que
 * ficou sem resposta quando o app fechou: pode ter salvado.
 */
export type EstadoDoAviso = "enviando" | "salvo" | "nao_salvou" | "confira";

export interface AvisoDoTopo {
  texto: string;
  /** O estado do envio, com ícone e palavra. Sem ele, é uma confirmação comum. */
  estado?: EstadoDoAviso;
  /** O porquê, embaixo do texto: "Sem conexão...". */
  detalhe?: string;
  /** Com ele, aparece o "Tentar de novo". */
  aoTentarDeNovo?: () => void;
  /** Com ele, aparece o "Desfazer". */
  aoDesfazer?: () => void;
  /** Outra palavra no lugar de "Desfazer": "Tirar da OS". */
  rotuloDesfazer?: string;
  /** Sem ele não há X: o que não salvou não se esconde. */
  aoFechar?: () => void;
}

const APARENCIA: Record<EstadoDoAviso, { palavra: string; icone: LucideIcon; cor: string }> = {
  enviando: { palavra: "Enviando", icone: RefreshCw, cor: "text-info" },
  salvo: { palavra: "Salvo", icone: CircleCheck, cor: "text-ok" },
  nao_salvou: { palavra: "Não salvou", icone: TriangleAlert, cor: "text-perigo" },
  confira: { palavra: "Confira", icone: TriangleAlert, cor: "text-atencao" },
};

/**
 * A confirmação no topo da tela, com "Desfazer": longe da barra de baixo e do
 * dedo. Ocupa o lugar dela entre o cabeçalho e a lista, em vez de flutuar: não
 * cobre o cabeçalho nem a placa (a dona, 11/12). Já vem na `Tela` (`aviso`).
 *
 * Um por vez: aviso novo entra no lugar do antigo. O tempo (os 5 s de desfazer)
 * é da fila de `src/celular/envio.ts`, que entrega este aviso pronto (#1341).
 *
 * Fica sempre montado, mesmo vazio: o leitor de tela só anuncia o que ENTRA
 * numa região que ele já conhecia.
 */
export function AvisoNoTopo({ aviso }: { aviso: AvisoDoTopo | null }) {
  const estado = aviso?.estado && APARENCIA[aviso.estado];
  const { icone: Icone, cor } = estado || APARENCIA.salvo;
  return (
    <div
      data-aviso-no-topo={aviso ? "" : undefined}
      data-estado-do-envio={aviso?.estado}
      className={
        aviso
          ? "flex flex-none flex-wrap items-center gap-x-2 border-b border-linha-forte bg-passar py-1.5 pl-4 pr-1.5"
          : "flex-none"
      }
    >
      {aviso && <Icone aria-hidden="true" className={`size-5 shrink-0 ${cor}`} />}
      <div role="status" className="min-w-0 flex-[1_1_9rem] break-words text-corpo font-medium text-texto">
        {estado && <p className={`text-rotulo font-semibold ${cor}`}>{estado.palavra}</p>}
        {aviso && <p>{aviso.texto}</p>}
        {aviso?.detalhe && <p className="text-rotulo font-normal text-texto-2">{aviso.detalhe}</p>}
      </div>
      {aviso && (
        // Juntos: com a letra grande, os botões descem pra linha de baixo.
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {aviso.aoTentarDeNovo && (
            <Botao tamanho="grande" onClick={aviso.aoTentarDeNovo} className="h-11! px-3">
              Tentar de novo
            </Botao>
          )}
          {aviso.aoDesfazer && (
            <Botao tamanho="grande" onClick={aviso.aoDesfazer} className="h-11! px-3">
              {aviso.rotuloDesfazer ?? "Desfazer"}
            </Botao>
          )}
          {aviso.aoFechar && (
            <button
              type="button"
              onClick={aviso.aoFechar}
              aria-label="Fechar o aviso"
              className="grid size-11 shrink-0 place-items-center rounded-xl text-texto-2"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

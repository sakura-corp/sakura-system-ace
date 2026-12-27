import { CircleCheck, X } from "lucide-react";
import { createPortal } from "react-dom";
import { Botao } from "@/components/Botao";

export interface AvisoDoTopo {
  texto: string;
  /** Com ele, aparece o "Desfazer". */
  aoDesfazer?: () => void;
}

/**
 * A confirmação no topo da tela, com "Desfazer": longe da barra de baixo e do
 * dedo. Um por vez: aviso novo entra no lugar do antigo. O tempo (os 5 s de
 * desfazer) é de quem chama, porque é ele que segura o envio (#1341).
 *
 * Fica sempre montado, mesmo vazio: o leitor de tela só anuncia o que ENTRA
 * numa região que ele já conhecia. Com uma `Folha` aberta ele fica atrás dela:
 * feche a folha antes de avisar.
 */
export function AvisoNoTopo({ aviso, aoFechar }: { aviso: AvisoDoTopo | null; aoFechar: () => void }) {
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] px-3 pt-[calc(0.5rem+env(safe-area-inset-top))]">
      <div
        data-aviso-no-topo={aviso ? "" : undefined}
        className={
          aviso
            ? "pointer-events-auto mx-auto flex max-w-lg flex-wrap items-center gap-x-2 rounded-2xl border border-linha-forte bg-passar py-1.5 pl-3.5 pr-1.5 shadow-[0_18px_40px_var(--sombra-forte)]"
            : ""
        }
      >
        {aviso && <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-ok" />}
        <p role="status" className="min-w-0 flex-[1_1_9rem] break-words text-corpo font-medium text-texto">
          {aviso?.texto}
        </p>
        {aviso && (
          // Juntos: com a letra grande, os dois descem pra linha de baixo.
          <div className="ml-auto flex items-center gap-1">
            {aviso.aoDesfazer && (
              <Botao tamanho="grande" onClick={aviso.aoDesfazer} className="h-11! px-3">
                Desfazer
              </Botao>
            )}
            <button
              type="button"
              onClick={aoFechar}
              aria-label="Fechar o aviso"
              className="grid size-11 shrink-0 place-items-center rounded-xl text-texto-2"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

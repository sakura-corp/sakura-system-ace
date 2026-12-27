import { CircleCheck, X } from "lucide-react";
import { Botao } from "@/components/Botao";

export interface AvisoDoTopo {
  texto: string;
  /** Com ele, aparece o "Desfazer". */
  aoDesfazer?: () => void;
  aoFechar: () => void;
}

/**
 * A confirmação no topo da tela, com "Desfazer": longe da barra de baixo e do
 * dedo. Ocupa o lugar dela entre o cabeçalho e a lista, em vez de flutuar: não
 * cobre o cabeçalho nem a placa (a dona, 11/12). Já vem na `Tela` (`aviso`).
 *
 * Um por vez: aviso novo entra no lugar do antigo. O tempo (os 5 s de desfazer)
 * é de quem chama, porque é ele que segura o envio (#1341).
 *
 * Fica sempre montado, mesmo vazio: o leitor de tela só anuncia o que ENTRA
 * numa região que ele já conhecia.
 */
export function AvisoNoTopo({ aviso }: { aviso: AvisoDoTopo | null }) {
  return (
    <div
      data-aviso-no-topo={aviso ? "" : undefined}
      className={
        aviso
          ? "flex flex-none flex-wrap items-center gap-x-2 border-b border-linha-forte bg-passar py-1.5 pl-4 pr-1.5"
          : "flex-none"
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
            onClick={aviso.aoFechar}
            aria-label="Fechar o aviso"
            className="grid size-11 shrink-0 place-items-center rounded-xl text-texto-2"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
      )}
    </div>
  );
}

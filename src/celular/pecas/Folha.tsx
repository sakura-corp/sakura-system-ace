import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { BarraDeAcao, type Acao } from "./BarraDeAcao";

/**
 * A folha que sobe de baixo: o lugar do `Modal` no celular. Montada = aberta;
 * quem chama tira da tela no `aoFechar`.
 *
 * É um `<dialog>` de verdade: o navegador prende o foco, deixa mudo o que está
 * atrás e fecha com o Esc e com o voltar do Android, sem a pessoa sair da tela.
 * O foco começa no X, como no `Modal`: um toque no automático nunca confirma.
 */
export function Folha({
  titulo,
  descricao,
  acao,
  outra,
  aoFechar,
  children,
}: {
  titulo: string;
  descricao?: string;
  acao?: Acao;
  outra?: Acao;
  aoFechar: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const descricaoId = useId();
  const aoFecharRef = useRef(aoFechar);
  aoFecharRef.current = aoFechar;

  // `Layout`, e não `useEffect`: a limpeza tem que fechar a folha ANTES de ela
  // sair da página, senão o navegador não devolve o foco.
  useLayoutEffect(() => {
    const folha = ref.current;
    if (!folha) return;
    folha.showModal();
    // O evento chega atrasado: no modo estrito do React a folha fecha e abre de
    // novo, e o aviso do primeiro fechar não pode derrubar a que está aberta.
    const aoFecharSozinha = () => {
      if (!folha.open) aoFecharRef.current();
    };
    folha.addEventListener("close", aoFecharSozinha);
    return () => {
      folha.removeEventListener("close", aoFecharSozinha);
      folha.close(); // devolve o foco pra quem abriu
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={tituloId}
      aria-describedby={descricao ? descricaoId : undefined}
      // O miolo cobre a folha inteira: toque no próprio <dialog> é toque no fundo.
      onClick={(e) => e.target === e.currentTarget && aoFechar()}
      className="mx-auto mb-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-hidden rounded-t-[1.375rem] border border-b-0 border-linha-forte bg-janela p-0 text-texto backdrop:bg-(--fundo-atras-da-janela) open:flex"
    >
      <div className="flex min-h-0 w-full flex-col">
        <div className="flex flex-none items-start gap-2 border-b border-linha py-2 pl-4 pr-2">
          <div className="min-w-0 flex-1 py-2">
            <h2 id={tituloId} className="break-words text-subtitulo font-bold text-texto">
              {titulo}
            </h2>
            {descricao && (
              <p id={descricaoId} className="mt-0.5 break-words text-corpo text-texto-2">
                {descricao}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={aoFechar}
            aria-label="Fechar"
            className="grid size-11 flex-none place-items-center rounded-xl text-texto-2"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
        {acao && <BarraDeAcao acao={acao} outra={outra} />}
        <div aria-hidden="true" className={`h-[env(safe-area-inset-bottom)] flex-none ${acao ? "bg-painel" : ""}`} />
      </div>
    </dialog>
  );
}

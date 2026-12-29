import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { enquantoSeMexe } from "../navegacao";
import { BarraDeAcao, type Acao } from "./BarraDeAcao";

/**
 * A folha descendo. Quem chama já a tirou da tela; aqui o mesmo elemento (com o
 * que a pessoa digitou) volta só como imagem, até a animação acabar.
 */
function descer(folha: HTMLDialogElement, rolado: number) {
  // Depois que o React terminar de tirar. No modo estrito ele não tira: abre de novo.
  queueMicrotask(() => {
    if (folha.isConnected) return;
    const saindo = document.createElement("div");
    saindo.dataset.folhaSaindo = "";
    folha.setAttribute("open", "");
    // Com o mesmo nome, a escolha marcada aqui desmarcaria a da folha que abriu no lugar.
    for (const opcao of folha.querySelectorAll("input[type=radio]")) opcao.removeAttribute("name");
    saindo.append(folha);
    enquantoSeMexe(saindo);
    folha.querySelector("[data-miolo]")!.scrollTop = rolado;
  });
}

/**
 * A folha que sobe de baixo: o lugar do `Modal` no celular. Montada = aberta;
 * quem chama tira da tela no `aoFechar`.
 *
 * É um `<dialog>` de verdade: o navegador prende o foco, deixa mudo o que está
 * atrás e fecha com o Esc (e, no Chrome novo, com o voltar do Android).
 * O foco começa no X, como no `Modal`, mesmo com `autoFocus` num campo.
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
    let relogio: ReturnType<typeof setTimeout>;
    folha.showModal();

    // O Esc e o voltar do Android pedem antes de fechar. Quem decide é quem
    // chama: ele pode estar salvando, ou querer perguntar.
    const aoPedir = (evento: Event) => {
      if (evento.target !== folha) return; // o "cancelar" de um campo de arquivo sobe até aqui
      evento.preventDefault();
      aoFecharRef.current();
    };
    // Num segundo pedido seguido o navegador fecha sem perguntar. Se quem chama
    // manteve a folha, ela volta: montada = aberta. O `open` descarta o evento
    // atrasado do modo estrito do React, que fecha e abre de novo.
    const aoFecharSozinha = () => {
      if (folha.open) return;
      aoFecharRef.current();
      relogio = setTimeout(() => {
        if (folha.isConnected && !folha.open) folha.showModal();
      }, 50);
    };
    folha.addEventListener("cancel", aoPedir);
    folha.addEventListener("close", aoFecharSozinha);

    // No Android, o teclado encolhe só a área visível, e o pé da folha ficaria
    // atrás dele. Com zoom de pinça a conta não vale.
    const area = window.visualViewport;
    const subirComOTeclado = () => {
      const teclado = area && area.scale === 1 ? Math.max(0, window.innerHeight - area.height - area.offsetTop) : 0;
      folha.style.marginBottom = `${teclado}px`;
      folha.style.maxHeight = area && teclado > 0 ? `${area.height}px` : "";
    };
    subirComOTeclado();
    area?.addEventListener("resize", subirComOTeclado);
    area?.addEventListener("scroll", subirComOTeclado);

    return () => {
      clearTimeout(relogio);
      folha.removeEventListener("cancel", aoPedir);
      folha.removeEventListener("close", aoFecharSozinha);
      area?.removeEventListener("resize", subirComOTeclado);
      area?.removeEventListener("scroll", subirComOTeclado);
      const rolado = folha.querySelector("[data-miolo]")!.scrollTop; // fechar zera a rolagem
      folha.close(); // devolve o foco pra quem abriu
      descer(folha, rolado);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      data-folha
      aria-labelledby={tituloId}
      aria-describedby={descricao ? descricaoId : undefined}
      // O miolo cobre a folha inteira: toque no próprio <dialog> é toque no fundo.
      onClick={(e) => e.target === e.currentTarget && aoFechar()}
      className="mx-auto mt-auto max-h-[90dvh] w-full max-w-lg overflow-hidden rounded-t-[1.375rem] border border-b-0 border-linha-forte bg-janela p-0 text-texto backdrop:bg-(--fundo-atras-da-janela) open:flex"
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
        <div data-miolo className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
        {acao && <BarraDeAcao acao={acao} outra={outra} />}
        <div aria-hidden="true" className={`h-[env(safe-area-inset-bottom)] flex-none ${acao ? "bg-painel" : ""}`} />
      </div>
    </dialog>
  );
}

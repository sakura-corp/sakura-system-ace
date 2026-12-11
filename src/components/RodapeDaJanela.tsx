import { useContext, useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { RodapeDaJanelaContext } from "./rodapeDaJanelaContexto";

interface RodapeDaJanelaProps {
  /** As ações, o botão principal por último. */
  children: ReactNode;
  /** Um texto à esquerda das ações: o erro ao salvar, a conta final. */
  nota?: ReactNode;
}

/**
 * Os botões de um formulário que pode abrir numa janela (#1125).
 *
 * Dentro de um `Modal`, vão pro rodapé fixo dele, fora da parte que rola: numa
 * tela de notebook com zoom de 125%, a janela fica mais alta que a tela e o
 * botão principal só aparecia rolando. Fora de uma janela (o mesmo formulário
 * aberto como página), ficam onde estão, numa linha à direita.
 *
 * O botão de enviar sai de dentro do `<form>` no HTML: ele precisa do
 * `form={id do formulário}`, senão o clique não envia nada.
 */
export function RodapeDaJanela({ children, nota }: RodapeDaJanelaProps) {
  const lugar = useContext(RodapeDaJanelaContext);
  const registrar = lugar?.registrar;

  // Antes de pintar: a janela abre já com os botões embaixo, sem piscar.
  useLayoutEffect(() => registrar?.(), [registrar]);

  if (!lugar) {
    return (
      <div className="space-y-3">
        {nota}
        <div className="flex flex-wrap justify-end gap-3">{children}</div>
      </div>
    );
  }

  // Até o Modal desenhar a faixa de baixo (um instante, logo ao abrir), não
  // aparece em lugar nenhum: nunca no corpo, pra não pular de lugar.
  return (
    <>
      {nota && lugar.nota && createPortal(nota, lugar.nota)}
      {lugar.acoes && createPortal(children, lugar.acoes)}
    </>
  );
}

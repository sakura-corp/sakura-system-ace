import type { ReactNode } from "react";
import { Botao, type VarianteDoBotao } from "@/components/Botao";

export interface Acao {
  rotulo: string;
  aoTocar?: () => void;
  /** O `id` do formulário que o botão envia (ele mora fora do `<form>`). */
  formulario?: string;
  icone?: ReactNode;
  ocupada?: boolean;
  desligada?: boolean;
  /** Como no `Botao`: desligado pra quem é "Só consulta". Com `formulario` já vem ligado. */
  grava?: boolean;
}

// O `!` vence a altura fixa e o "não quebra linha" do botão do PC: com o texto
// "Maior", o rótulo quebra em vez de sair da tela.
const DE_TOQUE = "h-auto! min-h-12 min-w-0 flex-[1_1_9rem] shrink! whitespace-normal! py-2 text-center";

function BotaoDaBarra({ acao, variante }: { acao: Acao; variante: VarianteDoBotao }) {
  return (
    <Botao
      variante={variante}
      tamanho="grande"
      type={acao.formulario ? "submit" : "button"}
      form={acao.formulario}
      icone={acao.icone}
      ocupado={acao.ocupada}
      disabled={acao.desligada}
      grava={acao.grava}
      onClick={acao.aoTocar}
      className={DE_TOQUE}
    >
      {acao.rotulo}
    </Botao>
  );
}

/**
 * As ações no pé da tela ou da folha. Só cabe UMA principal (a laranja), e no
 * máximo uma outra ao lado: é a regra "uma ação principal por tela".
 */
export function BarraDeAcao({ acao, outra }: { acao: Acao; outra?: Acao }) {
  return (
    <div data-barra-de-acao className="flex flex-none flex-wrap gap-2 border-t border-linha bg-painel px-4 py-3">
      {outra && <BotaoDaBarra acao={outra} variante="secundario" />}
      <BotaoDaBarra acao={acao} variante="principal" />
    </div>
  );
}

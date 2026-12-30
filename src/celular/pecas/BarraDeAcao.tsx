import type { ReactNode } from "react";
import { Botao, type VarianteDoBotao } from "@/components/Botao";
import { useConexao } from "@/hooks/useConexao";
import { usePodeGravar } from "@/hooks/usePodeGravar";
import { TEXTO_SO_CONSULTA } from "@/types/operador";
import { TEXTO_NAO_MUDA } from "./semConexao";

export interface Acao {
  rotulo: string;
  aoTocar?: () => void;
  /** O `id` do formulário que o botão envia (ele mora fora do `<form>`). */
  formulario?: string;
  icone?: ReactNode;
  ocupada?: boolean;
  desligada?: boolean;
  /**
   * Como no `Botao`: desligado pra quem é "Só consulta", e pra todos sem conexão.
   * Com `formulario` já vem ligado.
   */
  grava?: boolean;
}

// O `!` vence a altura fixa e o "não quebra linha" do botão do PC: com o texto
// "Maior", o rótulo quebra em vez de sair da tela.
const DE_TOQUE = "h-auto! min-h-12 min-w-0 flex-[1_1_9rem] shrink! whitespace-normal! py-2 text-center";

const grava = (acao?: Acao) => acao !== undefined && (acao.grava ?? acao.formulario !== undefined);

function BotaoDaBarra({ acao, variante }: { acao: Acao; variante: VarianteDoBotao }) {
  const { semConexao } = useConexao();
  const parado = semConexao && grava(acao);
  return (
    <Botao
      variante={variante}
      tamanho="grande"
      type={acao.formulario ? "submit" : "button"}
      form={acao.formulario}
      icone={acao.icone}
      ocupado={acao.ocupada}
      disabled={acao.desligada || parado}
      // Parado pela conexão, a dica "Só consulta" do botão seria mentira.
      grava={parado ? false : acao.grava}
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
  const podeGravar = usePodeGravar();
  const { semConexao } = useConexao();
  return (
    <div data-barra-de-acao className="flex flex-none flex-wrap gap-2 border-t border-linha bg-painel px-4 py-3">
      {/* Por escrito: a dica do botão desligado só aparece com o mouse. */}
      {(semConexao || !podeGravar) && (grava(acao) || grava(outra)) && (
        <p className="w-full text-rotulo text-texto-2">{semConexao ? TEXTO_NAO_MUDA : TEXTO_SO_CONSULTA}</p>
      )}
      {outra && <BotaoDaBarra acao={outra} variante="secundario" />}
      <BotaoDaBarra acao={acao} variante="principal" />
    </div>
  );
}

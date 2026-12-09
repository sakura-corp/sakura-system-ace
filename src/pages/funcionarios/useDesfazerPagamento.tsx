import { useState } from "react";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { desfazerComissaoPaga } from "@/lib/comissoesFechamentos";
import { diaBrasileiro as dataBr } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { formatarMoeda } from "@/schemas/dinheiro";
import type { ComissaoFechamento } from "@/types/comissaoFechamento";

/**
 * O "Desfazer" de um pagamento registrado, com a janela do programa (#1099;
 * antes era o quadro de confirmar do navegador). A pergunta diz de quem, o período e
 * o valor; o foco começa no "Cancelar".
 */
export function useDesfazerPagamento(onDesfeito: () => Promise<void>) {
  const { confirmar, janela } = useConfirmar();
  const [erro, setErro] = useState<string | null>(null);

  async function desfazer(p: ComissaoFechamento) {
    const sim = await confirmar({
      acao: "Desfazer o pagamento de",
      item: `${p.funcionario_nome} (${dataBr(p.periodo_inicio)} a ${dataBr(p.periodo_fim)}, ${formatarMoeda(p.valor_pago)})`,
      explicacao:
        "Isso só apaga o registro: não mexe no dinheiro. Fica gravado na Auditoria quem desfez.",
      botao: "Desfazer pagamento",
    });
    if (!sim) return;
    setErro(null);
    try {
      await desfazerComissaoPaga(p.id);
      await onDesfeito();
    } catch (err) {
      console.error("Erro ao desfazer pagamento de comissão:", err);
      setErro(mensagemDeErro(err));
    }
  }

  return { desfazer, janela, erro };
}

// O registro de um pagamento de comissão (#1099): o mesmo pra janela com
// valor e data ("Registrar pagamento") e pro "Pagar comissão" do perfil.
import type { ComissaoFuncionario } from "@/schemas/comissoes";
import { retratoDaLinha } from "@/schemas/comissoesPagas";
import type { NovoComissaoFechamento } from "@/types/comissaoFechamento";

/**
 * O registro de um pagamento de comissão, igual venha ele da janela com valor e
 * data ("Registrar pagamento") ou do "Pagar comissão" do perfil (#1099): o
 * retrato das OS é sempre o da linha que a tela mostrou.
 */
export function montarPagamento({
  lojaId,
  linha,
  de,
  ate,
  valorPago,
  dataPagamento,
  observacao,
}: {
  lojaId: string;
  linha: ComissaoFuncionario;
  de: string;
  ate: string;
  valorPago: number;
  dataPagamento: string;
  observacao: string | null;
}): NovoComissaoFechamento {
  return {
    loja_id: lojaId,
    funcionario_id: linha.funcionarioId,
    funcionario_nome: linha.nome,
    periodo_inicio: de,
    periodo_fim: ate,
    percentual: linha.percentual,
    valor_calculado: linha.comissaoTotal,
    valor_pago: valorPago,
    data_pagamento: dataPagamento,
    observacao,
    snapshot: retratoDaLinha(linha),
    custo_conferido: true,
  };
}

/** O valor que o pagamento sugere: a comissão do período, nunca negativa. */
export function valorSugeridoDoPagamento(linha: ComissaoFuncionario): number {
  return Math.max(0, linha.comissaoTotal);
}

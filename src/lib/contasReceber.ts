import { supabase } from "./supabase";
import { buscarTudoEmPaginas } from "./paginacao";
import type { ContaReceber, NovaContaReceber } from "@/types/contaReceber";

const SELECT_CONTA = "*, cliente:clientes_janela(nome)";

export async function listarContasReceber(lojaId: string): Promise<ContaReceber[]> {
  // Por páginas: o Supabase corta em 1.000 linhas. `id` desempata a ordem.
  const data = await buscarTudoEmPaginas((de, ate) =>
    supabase
      .from("contas_receber")
      .select(SELECT_CONTA)
      .eq("loja_id", lojaId)
      .order("vencimento", { ascending: true })
      .order("id", { ascending: true })
      .range(de, ate),
  );
  return data as unknown as ContaReceber[];
}

export async function criarContaReceber(
  conta: NovaContaReceber,
  lojaId: string,
): Promise<void> {
  const { error } = await supabase
    .from("contas_receber")
    .insert({ ...conta, loja_id: lojaId });
  if (error) throw error;
}

interface ReceberContaParams {
  conta: ContaReceber;
  valorRecebido: number;
  formaPagamento: string;
  operadorId: string;
}

// Recebe a conta numa chamada só ao banco (`receber_conta_receber`, migration
// 0098, #1195): ele trava a conta, confere que ainda está pendente e com o
// valor que a tela MOSTROU, lança a Entrada no Caixa (ligada à correção da
// OS, se a conta veio de uma) e marca a conta recebida, tudo ou nada. Se uma
// correção da OS mudou ou zerou a conta no meio, o banco recusa (SKMUD) com a
// frase pedindo pra atualizar a tela, e nada é lançado. Antes eram dois
// passos aqui (lançar, depois marcar), sem conferir nada.
export async function receberConta({
  conta,
  valorRecebido,
  formaPagamento,
  operadorId,
}: ReceberContaParams): Promise<void> {
  const { error } = await supabase.rpc("receber_conta_receber", {
    p_conta: conta.id,
    // Sem arredondar: o banco compara com a folga de meio centavo (0086).
    p_valor_esperado: conta.valor,
    p_valor_recebido: valorRecebido,
    p_forma_pagamento: formaPagamento || null,
    p_operador: operadorId,
  });
  if (error) throw error;
}

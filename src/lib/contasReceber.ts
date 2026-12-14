import { supabase } from "./supabase";
import { buscarTudoEmPaginas } from "./paginacao";
import { TaxasDoFaturamento } from "./taxasMaquininha";
import type { DiferencaDoRecebimento } from "@/schemas/contas";
import { deCentavos, paraCentavos } from "@/schemas/dinheiro";
import { formaECartao } from "@/schemas/taxaMaquininha";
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

export type { DiferencaDoRecebimento };

interface ReceberContaParams {
  conta: ContaReceber;
  valorRecebido: number;
  formaPagamento: string;
  /** Só quando o recebido é diferente da conta. */
  diferenca?: DiferencaDoRecebimento | null;
}

// Recebe a conta numa chamada só ao banco (`receber_conta_receber`, migration
// 0099, #1195): ele trava a conta, confere que ainda está pendente e com o
// valor que a tela MOSTROU, lança a Entrada no Caixa (ligada à correção da
// OS, se a conta veio de uma) e marca a conta recebida, tudo ou nada. Se uma
// correção da OS mudou ou zerou a conta no meio, o banco recusa (SKMUD) com a
// frase pedindo pra atualizar a tela, e nada é lançado. Quem recebeu vem do
// login, no banco. Recebido a menos: o restante fica pendente na própria
// conta, ou é abatido com registro; a mais: só confirmado.
//
// No cartão, a taxa da maquininha é gravada depois, pendurada na Entrada,
// como no faturamento (#387). A taxa é informação: se falhar, a conta
// continua recebida e volta `avisoTaxa` pra tela mostrar.
export async function receberConta({
  conta,
  valorRecebido,
  formaPagamento,
  diferenca = null,
}: ReceberContaParams): Promise<{ avisoTaxa: string | null }> {
  const { data: movimentoId, error } = await supabase.rpc("receber_conta_receber", {
    p_conta: conta.id,
    // Sem arredondar: o banco compara com a folga de meio centavo (0086).
    p_valor_esperado: conta.valor,
    p_valor_recebido: valorRecebido,
    p_forma_pagamento: formaPagamento || null,
    p_diferenca: diferenca,
  });
  if (error) throw error;

  if (!formaECartao(formaPagamento)) return { avisoTaxa: null };
  const taxas = new TaxasDoFaturamento(conta.loja_id, "A conta foi recebida");
  try {
    if (typeof movimentoId !== "string" || !movimentoId) {
      throw new Error("o lançamento do recebimento não foi encontrado");
    }
    // O banco grava o recebido em centavos; a taxa tem que bater com a Entrada.
    const valor = deCentavos(paraCentavos(valorRecebido));
    // A janela não pergunta parcelas: o crédito no Receber é à vista (1x).
    await taxas.gravar(movimentoId, { formaPagamento, valor }, 1);
  } catch (erro) {
    taxas.anotar(erro);
  }
  return { avisoTaxa: taxas.aviso() };
}

import { supabase } from "./supabase";
import {
  montarPassos,
  type LinhaPassoAtivacao,
  type PassoAtivacao,
  type PassoAtivacaoFormulario,
} from "@/schemas/ativacaoFiscal";

/**
 * A ativação fiscal da loja (#376): a situação de cada passo
 * (`ativacao_fiscal_passos`, uma linha por loja e passo) e a contagem de peças
 * sem dados fiscais. A lista dos passos mora em
 * `src/schemas/ativacaoFiscal.ts`. Nada aqui trava o programa.
 *
 * Os erros do Supabase sobem como vieram; quem mostra pra pessoa passa por
 * `mensagemDeErro()`.
 */

const TABELA = "ativacao_fiscal_passos";

/** Os 13 passos da loja; o que não tem linha no banco aparece na situação inicial. */
export async function buscarPassosAtivacao(lojaId: string): Promise<PassoAtivacao[]> {
  // No máximo 13 linhas por loja: cabe numa resposta, sem paginar.
  const { data, error } = await supabase
    .from(TABELA)
    .select("loja_id, passo, situacao, responsavel, observacao, mudado_em, mudado_por, operador:operadores(nome)")
    .eq("loja_id", lojaId);
  if (error) throw error;
  const linhas: LinhaPassoAtivacao[] = ((data ?? []) as unknown as Record<string, unknown>[]).map((l) => {
    const operador = l.operador as { nome?: string | null } | null;
    return {
      passo: String(l.passo),
      situacao: String(l.situacao),
      responsavel: (l.responsavel as string | null) ?? null,
      observacao: (l.observacao as string | null) ?? null,
      mudado_em: (l.mudado_em as string | null) ?? null,
      mudadoPorNome: operador?.nome ?? null,
    };
  });
  return montarPassos(linhas);
}

/**
 * Grava a situação de um passo. Não manda `mudado_em` nem `mudado_por`: o
 * gatilho do banco carimba os dois (o programa não finge quem mudou).
 */
export async function salvarPassoAtivacao(
  lojaId: string,
  chave: string,
  dados: PassoAtivacaoFormulario,
): Promise<void> {
  const { error } = await supabase.from(TABELA).upsert(
    {
      loja_id: lojaId,
      passo: chave,
      situacao: dados.situacao,
      responsavel: dados.responsavel,
      observacao: dados.observacao,
    },
    { onConflict: "loja_id,passo" },
  );
  if (error) throw error;
}

/**
 * Quantas peças ATIVAS estão sem NCM, CFOP ou CST/CSOSN. Peça é da empresa
 * (não tem loja), então a conta é a mesma pra todas as lojas dela.
 */
export async function contarPecasSemDadosFiscais(): Promise<number> {
  const { count, error } = await supabase
    .from("pecas")
    .select("id", { count: "exact", head: true })
    .eq("ativo", true)
    .or("ncm.is.null,ncm.eq.,cfop_padrao.is.null,cfop_padrao.eq.,cst_ou_csosn.is.null,cst_ou_csosn.eq.");
  if (error) throw error;
  return count ?? 0;
}

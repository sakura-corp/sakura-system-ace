import { supabase } from "./supabase";
import { apagarCustoSeVazio, COLUNAS_DE_SERVICOS, lerCustosDoCadastro } from "./custoDoCadastro";
import { buscarTudoEmPaginas } from "./paginacao";
import type { NovoServico, Servico } from "@/types/servico";

export async function listarServicos(): Promise<Servico[]> {
  // Por páginas: o Supabase corta em 1.000 linhas. `id` desempata a ordem.
  // O custo vem à parte, só pra quem tem "Ver custo e lucro" (#1328).
  const [data, custos] = await Promise.all([
    buscarTudoEmPaginas((de, ate) =>
      supabase
        .from("servicos")
        .select(COLUNAS_DE_SERVICOS)
        .order("descricao", { ascending: true })
        .order("id", { ascending: true })
        .range(de, ate),
    ),
    lerCustosDoCadastro("servicos"),
  ]);
  return (data as unknown as Omit<Servico, "custo">[]).map((servico) => ({
    ...servico,
    custo: custos.get(servico.id) ?? null,
  }));
}

export async function criarServico(servico: NovoServico): Promise<void> {
  const { error } = await supabase.from("servicos").insert(servico);
  if (error) throw error;
}

/** Campo que não vem em `servico` fica como está. */
export async function atualizarServico(id: string, servico: Partial<NovoServico>): Promise<void> {
  const { error } = await supabase.from("servicos").update(servico).eq("id", id);
  if (error) throw error;
  await apagarCustoSeVazio("servicos", id, servico);
}

export async function excluirServico(id: string): Promise<void> {
  const { error } = await supabase.from("servicos").delete().eq("id", id);
  if (error) throw error;
}

export async function atualizarStatusServico(id: string, ativo: boolean): Promise<void> {
  const { error } = await supabase.from("servicos").update({ ativo }).eq("id", id);
  if (error) throw error;
}

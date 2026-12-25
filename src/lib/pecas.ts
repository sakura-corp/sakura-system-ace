import { supabase } from "./supabase";
import { apagarCustoSeVazio, COLUNAS_DE_PECAS, lerCustosDoCadastro } from "./custoDoCadastro";
import { buscarPorIdsEmBlocos, buscarTudoEmPaginas } from "./paginacao";
import type { NovaPeca, Peca, PecaDadosFiscais, PecaJanela } from "@/types/peca";
import { lerResumo, type CampoJuntavel, type PecaVista, type ResumoPecaJuntar } from "@/schemas/juntarPecas";

// O custo vem à parte (#1328): quem não tem "Ver custo e lucro" recebe a peça
// com `preco_custo` nulo, e a tela confere `podeVerCusto` antes de dizer "sem custo".
function comCusto(pecas: unknown[], custos: Map<string, number>): Peca[] {
  return (pecas as Omit<Peca, "preco_custo">[]).map((peca) => ({
    ...peca,
    preco_custo: custos.get(peca.id) ?? null,
  }));
}

export async function listarPecas(): Promise<Peca[]> {
  // Por páginas: o Supabase corta em 1.000 linhas. `id` desempata a ordem.
  const [data, custos] = await Promise.all([
    buscarTudoEmPaginas((de, ate) =>
      supabase
        .from("pecas")
        .select(COLUNAS_DE_PECAS)
        .order("descricao", { ascending: true })
        .order("id", { ascending: true })
        .range(de, ate),
    ),
    lerCustosDoCadastro("pecas"),
  ]);
  return comCusto(data, custos);
}

// Lista de peças pra quem vende, orça e emite nota: lê a janela
// (`pecas_janela`, migration 0073), que não traz custo e funciona sem o
// módulo Estoque. Vale pra todo mundo, inclusive admin (#366).
export async function listarPecasJanela(): Promise<PecaJanela[]> {
  const data = await buscarTudoEmPaginas((de, ate) =>
    supabase
      .from("pecas_janela")
      .select("*")
      .order("descricao", { ascending: true })
      .order("id", { ascending: true })
      .range(de, ate),
  );
  return data as PecaJanela[];
}

// Dados fiscais (NCM, CFOP, CSOSN...) de algumas peças, sem o custo.
export async function buscarDadosFiscaisDasPecas(ids: string[]): Promise<PecaDadosFiscais[]> {
  const resultado: PecaDadosFiscais[] = [];
  // Em levas de 500 ids: a lista de uma loja grande não cabe numa chamada só.
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await supabase.rpc("dados_fiscais_das_pecas", {
      p_pecas: ids.slice(i, i + 500),
    });
    if (error) throw error;
    resultado.push(...((data ?? []) as PecaDadosFiscais[]));
  }
  return resultado;
}

// Cadastro rápido de peça (peça avulsa que vira cadastro, importação de XML):
// quem não tem o módulo Estoque não pode gravar em `pecas` direto, então o
// banco faz por esta função e devolve só o id. Quem chama monta a peça de
// volta com o id (`{ ...peca, id, criado_em: "" }`).
export async function cadastrarPecaRapida(peca: NovaPeca): Promise<string> {
  const { data, error } = await supabase.rpc("cadastrar_peca_rapida", { p_peca: peca });
  if (error) throw error;
  return data as string;
}

// Em blocos e por páginas (#498), pra quem chamar com uma lista grande.
export async function buscarPecasPorIds(ids: string[]): Promise<Peca[]> {
  const [data, custos] = await Promise.all([
    buscarPorIdsEmBlocos(ids, (bloco, de, ate) =>
      supabase.from("pecas").select(COLUNAS_DE_PECAS).in("id", bloco).order("id").range(de, ate),
    ),
    lerCustosDoCadastro("pecas", ids),
  ]);
  return comCusto(data, custos);
}

// Só o id volta: a linha voltaria com o custo vazio (0120).
export async function criarPeca(peca: NovaPeca): Promise<Pick<Peca, "id">> {
  const { data, error } = await supabase
    .from("pecas")
    .insert(peca)
    .select("id")
    .single();

  if (error) throw error;
  return data as Pick<Peca, "id">;
}

/** Campo que não vem em `peca` fica como está (é como o custo que não se vê não é apagado). */
export async function atualizarPeca(id: string, peca: Partial<NovaPeca>): Promise<void> {
  // O `single` acusa a peça que sumiu (ou que a permissão não alcança).
  const { error } = await supabase
    .from("pecas")
    .update(peca)
    .eq("id", id)
    .select("id")
    .single();

  if (error) throw error;
  await apagarCustoSeVazio("pecas", id, peca);
}

export async function excluirPeca(id: string): Promise<void> {
  const { error } = await supabase.from("pecas").delete().eq("id", id);
  if (error) throw error;
}

export async function atualizarStatusPeca(id: string, ativo: boolean): Promise<void> {
  const { error } = await supabase.from("pecas").update({ ativo }).eq("id", id);
  if (error) throw error;
}

// "Juntar peças repetidas" (#656). Quem conta e quem junta é o banco, numa
// transação só; a prévia e as escolhas campo a campo estão em
// `schemas/juntarPecas.ts`. Só admin das lojas onde a peça aparece: quem
// confere é o banco (`lojas_sem_acesso` > 0 no resumo, ou erro ao juntar).

// O que a peça tem em cada loja e em quantas OS, compras, contagens e
// cotações ela aparece. Base da prévia antes de juntar.
export async function resumoPecaParaJuntar(id: string): Promise<ResumoPecaJuntar> {
  const { data, error } = await supabase.rpc("resumo_peca_para_juntar", { p_peca: id });
  if (error) throw error;
  return lerResumo(data);
}

// Junta a peça `saiId` na `ficaId`: tudo da que sai passa pra que fica, os
// campos listados em `campos` são copiados da que sai, e a que sai deixa de
// existir. `esperado` são os resumos que a prévia mostrou e os campos das duas
// peças como a tela mostrou (`peca`): se o banco já estiver diferente (alguém
// mexeu nas peças nesse meio-tempo), ele recusa em vez de juntar com números
// ou valores que a pessoa não viu. O resumo que o banco devolve não é lido
// (#721): ninguém o conferia, e ler um formato inesperado daria erro na tela
// depois de a junção já ter entrado.
export async function juntarPecas(
  ficaId: string,
  saiId: string,
  campos: CampoJuntavel[],
  esperado: {
    fica: ResumoPecaJuntar & { peca: PecaVista };
    sai: ResumoPecaJuntar & { peca: PecaVista };
  },
): Promise<void> {
  const { error } = await supabase.rpc("juntar_pecas", {
    p_fica: ficaId,
    p_sai: saiId,
    p_campos_da_que_sai: campos,
    p_esperado: esperado,
  });
  if (error) throw error;
}

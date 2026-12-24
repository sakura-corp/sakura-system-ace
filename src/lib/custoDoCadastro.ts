import { ehObjetoQueFaltaNoBanco } from "./errors";
import { buscarPorIdsEmBlocos, buscarTudoEmPaginas } from "./paginacao";
import { supabase } from "./supabase";

// Desde a 0121 (#1328) o custo não vem na leitura de `pecas` nem de `servicos`:
// vem destas funções, que só respondem a quem tem "Ver custo e lucro". O
// programa também roda em banco que ainda não as tem (elas esperam na fila atrás
// de migrations que esperam os computadores): aí vale a coluna, como antes.
const ORIGEM = {
  pecas: { funcao: "custo_das_pecas", coluna: "preco_custo" },
  servicos: { funcao: "custo_dos_servicos", coluna: "custo" },
} as const;

type Tabela = keyof typeof ORIGEM;
type LinhaDeCusto = { id: string; custo: number | string | null };

// As colunas do cadastro, sem o custo: `select("*")` passa a ser recusado pelo
// banco. Coluna nova que a tela usa entra aqui.
export const COLUNAS_DE_PECAS =
  "id, codigo_interno, codigo_barras, descricao, marca, modelo, aplicacao, unidade, preco_venda, ncm, cest, " +
  "cfop_padrao, origem, cst_ou_csosn, aliquota_icms, categoria_id, prazo_garantia_dias, estoque_minimo, " +
  "medida, indice_carga_velocidade, dot, ativo, criado_em";
export const COLUNAS_DE_SERVICOS =
  "id, codigo_interno, descricao, preco_padrao, categoria_id, intervalo_dias, intervalo_km, ativo, criado_em";

async function lerDaFuncao(tabela: Tabela, ids?: string[]): Promise<LinhaDeCusto[]> {
  return buscarTudoEmPaginas<LinhaDeCusto>((de, ate) =>
    supabase
      .rpc(ORIGEM[tabela].funcao, ids ? { p_pecas: ids } : {})
      .order("id", { ascending: true })
      .range(de, ate),
  );
}

async function lerDaColuna(tabela: Tabela, ids?: string[]): Promise<LinhaDeCusto[]> {
  const colunas = `id, custo:${ORIGEM[tabela].coluna}`;
  const linhas = ids
    ? await buscarPorIdsEmBlocos(ids, (bloco, de, ate) =>
        supabase.from(tabela).select(colunas).in("id", bloco).order("id").range(de, ate),
      )
    : await buscarTudoEmPaginas((de, ate) =>
        supabase.from(tabela).select(colunas).order("id", { ascending: true }).range(de, ate),
      );
  return linhas as unknown as LinhaDeCusto[];
}

/**
 * O custo de cada linha do cadastro (id -> custo). Quem não pode ver recebe o
 * mapa vazio; qualquer outra falha sobe, porque custo que não carregou não pode
 * virar "sem custo" (o lucro sairia maior).
 */
export async function lerCustosDoCadastro(tabela: Tabela, ids?: string[]): Promise<Map<string, number>> {
  let linhas: LinhaDeCusto[];
  try {
    linhas = await lerDaFuncao(tabela, ids);
  } catch (erro) {
    if ((erro as { code?: string }).code === "42501") return new Map();
    if (!ehObjetoQueFaltaNoBanco(erro)) throw erro;
    linhas = await lerDaColuna(tabela, ids);
  }
  return new Map(linhas.flatMap((l) => (l.custo == null ? [] : [[l.id, Number(l.custo)] as const])));
}

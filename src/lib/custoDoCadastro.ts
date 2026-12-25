import { ehObjetoQueFaltaNoBanco } from "./errors";
import { buscarPorIdsEmBlocos, buscarTudoEmPaginas } from "./paginacao";
import { supabase } from "./supabase";

// Desde a 0120 (#1328) a coluna do custo de `pecas` e de `servicos` vem sempre
// vazia: o valor vem destas funções, que só respondem a quem tem "Ver custo e
// lucro". Em banco que ainda não as tem, vale a coluna, como antes.
const ORIGEM = {
  pecas: { funcao: "custo_das_pecas", coluna: "preco_custo", limpar: "limpar_custo_da_peca", parametro: "p_peca" },
  servicos: { funcao: "custo_dos_servicos", coluna: "custo", limpar: "limpar_custo_do_servico", parametro: "p_servico" },
} as const;

type Tabela = keyof typeof ORIGEM;
type LinhaDeCusto = { id: string; custo: number | string | null };

// As colunas do cadastro, sem o custo, que na linha vem vazio e enganaria quem
// lesse. Coluna nova que a tela usa entra aqui.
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

/**
 * Depois da 0120, custo vazio gravado quer dizer "não mexa" (é o que o programa
 * que não vê o custo manda). Apagar o custo é este pedido à parte, só quando quem
 * salvou vê o campo e o deixou em branco. Sem a função (banco antigo), o vazio
 * que já foi gravado na coluna apagou.
 */
export async function apagarCustoSeVazio(tabela: Tabela, id: string, gravado: object): Promise<void> {
  const { coluna, limpar, parametro } = ORIGEM[tabela];
  if ((gravado as Record<string, unknown>)[coluna] !== null) return;
  const { error } = await supabase.rpc(limpar, { [parametro]: id });
  if (error && !ehObjetoQueFaltaNoBanco(error)) throw error;
}

import { buscarTudoEmPaginas } from "./paginacao";
import { supabase } from "./supabase";
import type {
  CamposDaConfiguracao,
  ConfiguracaoEstoqueLoja,
  ReposicaoDaPeca,
} from "@/types/configuracaoEstoque";

// A leitura e a gravação dos ajustes do estoquista (#1111): os números da
// loja (`estoque_config_loja`) e o ajuste de cada peça numa loja
// (`pecas_reposicao_loja`). A conta mora em src/schemas/estoque.ts
// (`regrasDaLoja`, `montarSugestaoCompra`); aqui só se lê e se grava.
// Erro do Supabase sobe como veio: a tela mostra com `mensagemDeErro()`.

const COLUNAS_DA_CONFIGURACAO =
  "loja_id, prazo_padrao_dias, dias_entre_compras, folga_a, folga_b, folga_c, " +
  "semanas_historico, dias_parado, meses_sobrando, alta_preco_percentual";

const COLUNAS_DA_REPOSICAO = "peca_id, loja_id, multiplo, nao_repor, maximo, minimo";

/** Número do banco (numeric chega como texto) ou `null`. */
function numeroOuNulo(valor: unknown): number | null {
  return valor === null || valor === undefined ? null : Number(valor);
}

function lerConfiguracao(linha: Record<string, unknown>): ConfiguracaoEstoqueLoja {
  return {
    loja_id: String(linha.loja_id),
    prazo_padrao_dias: numeroOuNulo(linha.prazo_padrao_dias),
    dias_entre_compras: numeroOuNulo(linha.dias_entre_compras),
    folga_a: numeroOuNulo(linha.folga_a),
    folga_b: numeroOuNulo(linha.folga_b),
    folga_c: numeroOuNulo(linha.folga_c),
    semanas_historico: numeroOuNulo(linha.semanas_historico),
    dias_parado: numeroOuNulo(linha.dias_parado),
    meses_sobrando: numeroOuNulo(linha.meses_sobrando),
    alta_preco_percentual: numeroOuNulo(linha.alta_preco_percentual),
  };
}

function lerReposicao(linha: Record<string, unknown>): ReposicaoDaPeca {
  return {
    peca_id: String(linha.peca_id),
    loja_id: String(linha.loja_id),
    multiplo: numeroOuNulo(linha.multiplo),
    nao_repor: linha.nao_repor === true,
    maximo: numeroOuNulo(linha.maximo),
    minimo: numeroOuNulo(linha.minimo),
  };
}

/** Os números da loja; `null` quando ela nunca mexeu (vale o padrão). */
export async function carregarConfiguracaoDaLoja(lojaId: string): Promise<ConfiguracaoEstoqueLoja | null> {
  const { data, error } = await supabase
    .from("estoque_config_loja")
    .select(COLUNAS_DA_CONFIGURACAO)
    .eq("loja_id", lojaId)
    .maybeSingle();
  if (error) throw error;
  return data ? lerConfiguracao(data as unknown as Record<string, unknown>) : null;
}

/** Grava os números da loja (cria a linha na primeira vez). Campo `null` = volta ao padrão. */
export async function salvarConfiguracaoDaLoja(lojaId: string, campos: CamposDaConfiguracao): Promise<void> {
  const { error } = await supabase
    .from("estoque_config_loja")
    .upsert(
      { ...campos, loja_id: lojaId, atualizado_em: new Date().toISOString() },
      { onConflict: "loja_id" },
    );
  if (error) throw error;
}

/** Os ajustes de todas as peças da loja, por `peca_id` (por páginas: o Supabase corta em 1.000). */
export async function carregarReposicoesDaLoja(lojaId: string): Promise<Map<string, ReposicaoDaPeca>> {
  const linhas = await buscarTudoEmPaginas((de, ate) =>
    supabase
      .from("pecas_reposicao_loja")
      .select(COLUNAS_DA_REPOSICAO)
      .eq("loja_id", lojaId)
      // Com a loja fixa, `peca_id` é único (a chave é peça + loja): ordem total.
      .order("peca_id", { ascending: true })
      .range(de, ate),
  );
  return new Map(
    (linhas as unknown as Record<string, unknown>[]).map((linha) => {
      const reposicao = lerReposicao(linha);
      return [reposicao.peca_id, reposicao];
    }),
  );
}

/** O ajuste de uma peça numa loja; `null` quando não tem. */
export async function carregarReposicaoDaPeca(pecaId: string, lojaId: string): Promise<ReposicaoDaPeca | null> {
  const { data, error } = await supabase
    .from("pecas_reposicao_loja")
    .select(COLUNAS_DA_REPOSICAO)
    .eq("peca_id", pecaId)
    .eq("loja_id", lojaId)
    .maybeSingle();
  if (error) throw error;
  return data ? lerReposicao(data as unknown as Record<string, unknown>) : null;
}

/** Grava o ajuste de uma peça numa loja (cria na primeira vez). */
export async function salvarReposicaoDaPeca(reposicao: ReposicaoDaPeca): Promise<void> {
  const { error } = await supabase
    .from("pecas_reposicao_loja")
    .upsert(
      {
        peca_id: reposicao.peca_id,
        loja_id: reposicao.loja_id,
        multiplo: reposicao.multiplo,
        nao_repor: reposicao.nao_repor,
        maximo: reposicao.maximo,
        minimo: reposicao.minimo,
        atualizado_em: new Date().toISOString(),
      },
      { onConflict: "peca_id,loja_id" },
    );
  if (error) throw error;
}

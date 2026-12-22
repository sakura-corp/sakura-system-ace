// Os ajustes do estoquista por loja e por peça × loja (#1111, "Estoquista 6").
// Coluna `null` = vale o padrão (REGRAS_PADRAO_DA_LOJA, em src/schemas/estoque.ts).

/** Uma linha de `estoque_config_loja`: os 7 números da engrenagem do Comprar. */
export interface ConfiguracaoEstoqueLoja {
  loja_id: string;
  /** Dias de entrega quando o fornecedor não tem prazo medido nem digitado (padrão 7). */
  prazo_padrao_dias: number | null;
  /** De quantos em quantos dias a loja compra: a cobertura depois da entrega (padrão 15). */
  dias_entre_compras: number | null;
  /** Dias a mais de estoque pela letra ABC (padrão A 5, B 3, C 0). */
  folga_a: number | null;
  folga_b: number | null;
  folga_c: number | null;
  /** Quantas semanas de venda o ritmo olha (padrão 12). */
  semanas_historico: number | null;
  /** Sem saída há mais disto, a peça está "parada" (padrão 90 dias). */
  dias_parado: number | null;
  /** Estoque pra mais disto pelo ritmo é "sobrando" (padrão 6 meses; dias = meses × 30). */
  meses_sobrando: number | null;
  /** A partir de quanto a cotação nova conta como "subiu de preço" (padrão 10%). */
  alta_preco_percentual: number | null;
}

/** O que a engrenagem grava (tudo menos a loja, que vai à parte). */
export type CamposDaConfiguracao = Omit<ConfiguracaoEstoqueLoja, "loja_id">;

/** Uma linha de `pecas_reposicao_loja`: o ajuste de UMA peça numa loja. */
export interface ReposicaoDaPeca {
  peca_id: string;
  loja_id: string;
  /** A embalagem: a compra vem em múltiplos disto (caixa com 12). `null` = sem. */
  multiplo: number | null;
  /** Sai da sugestão de compra (continua vendendo). */
  nao_repor: boolean;
  /** O teto do estoque nesta loja. `null` = sem teto. */
  maximo: number | null;
  /** O mínimo desta loja. `null` = vale o `estoque_minimo` da peça. */
  minimo: number | null;
}

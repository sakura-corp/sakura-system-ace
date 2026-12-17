export type StatusContaReceber = "pendente" | "recebido";

export interface ContaReceber {
  id: string;
  loja_id: string;
  cliente_id: string;
  ordem_servico_id: string | null;
  descricao: string;
  valor: number;
  vencimento: string;
  status: StatusContaReceber;
  data_recebimento: string | null;
  caixa_movimento_id: string | null;
  /**
   * De onde veio a conta (migration 0092, #1182): o faturamento da OS, ou a
   * diferença de uma correção que ficou a receber. Ausente = faturamento.
   * "recebimento_parcial" (0099, #1195): a parte recebida de uma conta que
   * continuou pendente com o saldo (`parcial_de_id` aponta ela).
   */
  origem?: "faturamento" | "correcao" | "recebimento_parcial";
  parcial_de_id?: string | null;
  /** Recebida a menos com o restante abatido (0099): quanto, quem e quando. */
  valor_abatido?: number | null;
  abatido_por_id?: string | null;
  abatido_em?: string | null;
  /** Recebida a mais, com o valor a mais confirmado (0099). */
  valor_excedente?: number | null;
  operador_id: string | null;
  criado_em: string;
  cliente?: { nome: string } | null;
}

export type NovaContaReceber = Pick<
  ContaReceber,
  "cliente_id" | "ordem_servico_id" | "descricao" | "valor" | "vencimento"
>;

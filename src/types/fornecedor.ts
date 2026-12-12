export interface Fornecedor {
  id: string;
  nome: string;
  cnpj: string | null;
  telefone: string | null;
  email: string | null;
  cep: string | null;
  rua: string | null;
  numero: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  ativo: boolean;
  criado_em: string;
  /** Prazo de entrega digitado (#1111). `null` = vale o medido nos pedidos (ou o padrão da loja). */
  prazo_entrega_dias: number | null;
  /** Pedido mínimo em R$ (#1111). `null` = sem mínimo. */
  pedido_minimo: number | null;
}

/**
 * O que se grava ao criar ou editar. O prazo e o pedido mínimo (#1111) são
 * opcionais: quem não manda (a importação da nota, um formulário antigo) não
 * apaga o que estava gravado.
 */
export type NovoFornecedor = Omit<Fornecedor, "id" | "criado_em" | "prazo_entrega_dias" | "pedido_minimo"> &
  Partial<Pick<Fornecedor, "prazo_entrega_dias" | "pedido_minimo">>;

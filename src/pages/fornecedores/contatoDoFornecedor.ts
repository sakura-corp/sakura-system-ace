import type { Fornecedor } from "@/types/fornecedor";

/** "Matão/SP", ou só a cidade, ou nada. */
export function cidadeEUf(fornecedor: Pick<Fornecedor, "cidade" | "uf">): string | null {
  if (!fornecedor.cidade) return null;
  return fornecedor.uf ? `${fornecedor.cidade}/${fornecedor.uf}` : fornecedor.cidade;
}

/** O endereço numa linha só ("Rua A, 10 · Centro · Matão/SP · CEP 15990-000"), ou null sem nada preenchido. */
export function enderecoDoFornecedor(f: Fornecedor): string | null {
  const ruaENumero = [f.rua, f.numero].filter(Boolean).join(", ");
  const partes = [ruaENumero, f.bairro, cidadeEUf(f), f.cep ? `CEP ${f.cep}` : null].filter(
    (parte): parte is string => !!parte,
  );
  return partes.length > 0 ? partes.join(" · ") : null;
}

/** A frase de quando o banco não deixa excluir o fornecedor (o erro cita a tabela `pedidos_compra`). */
export function frasePorQueNaoExcluiu(mensagem: string): string {
  return mensagem.includes("pedidos_compra")
    ? "Não é possível excluir esse fornecedor porque ele já tem Pedidos de Compra vinculados."
    : mensagem;
}

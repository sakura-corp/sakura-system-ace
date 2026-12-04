import { z } from "zod";
import type { Fornecedor, NovoFornecedor } from "@/types/fornecedor";

const lerNumero = (valor: string): number => Number(valor.trim().replace(",", "."));
const prazoValido = (valor: string) => {
  if (valor.trim() === "") return true;
  const n = lerNumero(valor);
  return Number.isInteger(n) && n >= 0 && n <= 365;
};
// O banco guarda `numeric(12,2)`: a terceira casa seria arredondada calada.
const ateDuasCasas = (valor: string) => !/[.,]\d{3,}$/.test(valor.trim());
const minimoValido = (valor: string) => {
  if (valor.trim() === "") return true;
  const n = lerNumero(valor);
  return Number.isFinite(n) && n > 0;
};

export const fornecedorFormSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório."),
  cnpj: z.string(),
  telefone: z.string(),
  email: z.string(),
  cep: z.string(),
  rua: z.string(),
  numero: z.string(),
  bairro: z.string(),
  cidade: z.string(),
  uf: z.string(),
  // Opcionais (#1111): vazio = sem ajuste. Texto no formulário, número na gravação.
  prazo_entrega_dias: z.string().refine(prazoValido, "Informe um número inteiro de 0 a 365."),
  pedido_minimo: z
    .string()
    .refine(minimoValido, "Informe um valor maior que zero.")
    .refine(ateDuasCasas, "Use no máximo 2 casas depois da vírgula."),
});

export type FornecedorFormValues = z.infer<typeof fornecedorFormSchema>;

export function paraValoresFormulario(fornecedor?: Fornecedor): FornecedorFormValues {
  return {
    nome: fornecedor?.nome ?? "",
    cnpj: fornecedor?.cnpj ?? "",
    telefone: fornecedor?.telefone ?? "",
    email: fornecedor?.email ?? "",
    cep: fornecedor?.cep ?? "",
    rua: fornecedor?.rua ?? "",
    numero: fornecedor?.numero ?? "",
    bairro: fornecedor?.bairro ?? "",
    cidade: fornecedor?.cidade ?? "",
    uf: fornecedor?.uf ?? "",
    prazo_entrega_dias: fornecedor?.prazo_entrega_dias?.toString() ?? "",
    pedido_minimo: fornecedor?.pedido_minimo?.toString() ?? "",
  };
}

const paraNumeroOuNulo = (valor: string) => (valor.trim() === "" ? null : lerNumero(valor));
const paraTextoOuNulo = (valor: string) => (valor.trim() === "" ? null : valor.trim());

/**
 * O que o formulário grava: tudo do cadastro, MENOS o `ativo`. Quem liga e
 * desliga é o Inativar/Reativar; mandar `ativo: true` aqui reativava, sem
 * ninguém pedir, o fornecedor inativo que só teve o telefone corrigido
 * (revisão do #1228). O novo nasce ativo pelo padrão do banco (`default true`).
 */
export type DadosDoFornecedor = Omit<NovoFornecedor, "ativo">;

export function paraNovoFornecedor(valores: FornecedorFormValues): DadosDoFornecedor {
  return {
    nome: valores.nome.trim(),
    cnpj: paraTextoOuNulo(valores.cnpj),
    telefone: paraTextoOuNulo(valores.telefone),
    email: paraTextoOuNulo(valores.email),
    cep: paraTextoOuNulo(valores.cep),
    rua: paraTextoOuNulo(valores.rua),
    numero: paraTextoOuNulo(valores.numero),
    bairro: paraTextoOuNulo(valores.bairro),
    cidade: paraTextoOuNulo(valores.cidade),
    uf: paraTextoOuNulo(valores.uf),
    prazo_entrega_dias: paraNumeroOuNulo(valores.prazo_entrega_dias),
    pedido_minimo: paraNumeroOuNulo(valores.pedido_minimo),
  };
}

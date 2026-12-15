import { cnpjValido, cpfValido } from "./pix";
import type { TipoPessoa } from "@/types/cliente";

/**
 * O CPF/CNPJ do cadastro do cliente, lido do jeito que a nota precisa (#1296).
 *
 * Quem decide se é CPF ou CNPJ é o **tamanho**, depois de tirar a máscara
 * (11 números = CPF, 14 = CNPJ), e o dígito verificador tem que bater. O
 * "Pessoa física / jurídica" do cadastro não decide: em 12/2026 um cliente
 * cadastrado como pessoa física com 23 números no campo fez a NFS-e Nacional
 * mandar os 23 no `toma/CPF`, e a Focus recusou com o texto cru do XSD.
 *
 * A máscara (ponto, traço, barra, espaço ou qualquer outro símbolo) não
 * conta. Letra só no CNPJ do formato novo da Receita (desde 07/2026: 12
 * letras ou números e 2 dígitos no fim, com o dígito verificador próprio),
 * que o cadastro já aceita desde a trava da 0060 (`docs/banco.md`, item d).
 * Ele volta como `cnpj_alfanumerico`, porque a nota ainda não sabe mandá-lo
 * (#962).
 */
export type DocumentoCliente =
  | { tipo: "vazio" }
  | { tipo: "cpf"; numero: string }
  | { tipo: "cnpj"; numero: string }
  | { tipo: "cnpj_alfanumerico"; numero: string }
  | { tipo: "invalido"; motivo: "tamanho" | "digito" | "caractere"; numeros: number };

export function lerDocumentoCliente(texto: string | null | undefined): DocumentoCliente {
  // Tira todo símbolo, como a trava 0060 do banco faz (traço comprido de PDF,
  // vírgula e sublinhado também são máscara); letra fica.
  const limpo = (texto ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (limpo === "") return { tipo: "vazio" };

  if (!/^\d+$/.test(limpo)) {
    if (/^[0-9A-Z]{12}\d{2}$/.test(limpo)) {
      return cnpjAlfanumericoValido(limpo)
        ? { tipo: "cnpj_alfanumerico", numero: limpo }
        : { tipo: "invalido", motivo: "digito", numeros: 14 };
    }
    return { tipo: "invalido", motivo: "caractere", numeros: limpo.replace(/\D/g, "").length };
  }

  if (limpo.length === 11) {
    return cpfValido(limpo)
      ? { tipo: "cpf", numero: limpo }
      : { tipo: "invalido", motivo: "digito", numeros: 11 };
  }
  if (limpo.length === 14) {
    return cnpjValido(limpo)
      ? { tipo: "cnpj", numero: limpo }
      : { tipo: "invalido", motivo: "digito", numeros: 14 };
  }
  return { tipo: "invalido", motivo: "tamanho", numeros: limpo.length };
}

/**
 * Dígito verificador do CNPJ com letras (IN RFB 2.229/2024): o mesmo cálculo
 * do CNPJ de números, com cada caractere valendo o código dele menos 48
 * ("0" = 0, "A" = 17). Os dois últimos são sempre números.
 */
function cnpjAlfanumericoValido(cnpj: string): boolean {
  let atual = cnpj.slice(0, 12);
  for (const tamanho of [12, 13]) {
    let soma = 0;
    for (let i = 0; i < tamanho; i++) {
      soma += (atual.charCodeAt(i) - 48) * (((tamanho - 1 - i) % 8) + 2);
    }
    const resto = soma % 11;
    atual += String(resto < 2 ? 0 : 11 - resto);
  }
  return atual === cnpj;
}

/** O porquê, em português, de um documento que não serve. */
export function motivoDocumentoInvalido(
  documento: Extract<DocumentoCliente, { tipo: "invalido" }>,
): string {
  switch (documento.motivo) {
    case "caractere":
      return "tem letras fora do lugar (CPF é só número; CNPJ com letras tem 14 caracteres, os 2 últimos números)";
    case "digito":
      return `não confere: o dígito verificador do ${documento.numeros === 11 ? "CPF" : "CNPJ"} não bate (algum número foi digitado errado)`;
    case "tamanho":
      return `está com tamanho errado: tem ${documento.numeros} ${documento.numeros === 1 ? "número" : "números"}, e o CPF tem 11 e o CNPJ tem 14`;
  }
}

/**
 * O erro do campo CPF/CNPJ no cadastro do cliente, ou `null` se está certo
 * (ou vazio, que continua permitido). Além do tamanho e do dígito, confere se
 * bate com o tipo marcado: CNPJ com "Pessoa física" (ou o contrário) é o que
 * levaria a nota pro campo errado.
 */
export function erroDocumentoNoCadastro(texto: string, tipoPessoa: TipoPessoa): string | null {
  const documento = lerDocumentoCliente(texto);
  if (documento.tipo === "vazio") return null;
  if (documento.tipo === "invalido") {
    const motivo = motivoDocumentoInvalido(documento);
    return `O CPF/CNPJ ${motivo}.`;
  }
  // "Pessoa jurídica" no cadastro completo, "Empresa" no rápido da venda.
  if ((documento.tipo === "cnpj" || documento.tipo === "cnpj_alfanumerico") && tipoPessoa === "fisica") {
    return "Isto é um CNPJ (14 caracteres): marque empresa (pessoa jurídica) ou digite o CPF.";
  }
  if (documento.tipo === "cpf" && tipoPessoa === "juridica") {
    return "Isto é um CPF (11 números): marque pessoa física ou digite o CNPJ.";
  }
  return null;
}

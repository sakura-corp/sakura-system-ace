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
 * O campo aceita só números e a máscara de sempre (ponto, traço, barra,
 * espaço). Letra não passa: o CNPJ com letras (07/2026) ainda não é aceito
 * em lugar nenhum do programa (#992).
 */
export type DocumentoCliente =
  | { tipo: "vazio" }
  | { tipo: "cpf"; numero: string }
  | { tipo: "cnpj"; numero: string }
  | { tipo: "invalido"; motivo: "tamanho" | "digito" | "caractere"; numeros: number };

export function lerDocumentoCliente(texto: string | null | undefined): DocumentoCliente {
  const limpo = (texto ?? "").trim();
  if (limpo === "") return { tipo: "vazio" };

  const numero = limpo.replace(/\D/g, "");
  if (/[^\d.\-/\s]/.test(limpo)) return { tipo: "invalido", motivo: "caractere", numeros: numero.length };
  if (numero === "") return { tipo: "vazio" };

  if (numero.length === 11) {
    return cpfValido(numero)
      ? { tipo: "cpf", numero }
      : { tipo: "invalido", motivo: "digito", numeros: 11 };
  }
  if (numero.length === 14) {
    return cnpjValido(numero)
      ? { tipo: "cnpj", numero }
      : { tipo: "invalido", motivo: "digito", numeros: 14 };
  }
  return { tipo: "invalido", motivo: "tamanho", numeros: numero.length };
}

/** O porquê, em português, de um documento que não serve. */
export function motivoDocumentoInvalido(
  documento: Extract<DocumentoCliente, { tipo: "invalido" }>,
): string {
  switch (documento.motivo) {
    case "caractere":
      return "tem letras ou símbolos (só vale número, com ou sem ponto, traço e barra)";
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
  if (documento.tipo === "cnpj" && tipoPessoa === "fisica") {
    return "Isto é um CNPJ (14 números): marque \"Pessoa jurídica\" ou digite o CPF.";
  }
  if (documento.tipo === "cpf" && tipoPessoa === "juridica") {
    return "Isto é um CPF (11 números): marque \"Pessoa física\" ou digite o CNPJ.";
  }
  return null;
}

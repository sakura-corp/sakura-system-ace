import { describe, expect, it } from "vitest";
import { erroDocumentoNoCadastro, lerDocumentoCliente } from "./documentoCliente";
import { clienteFormSchema, paraValoresFormulario } from "./cliente";

// Números de exemplo, gerados (não são de ninguém).
const CPF = "123.456.789-09";
const CNPJ = "66.217.744/0001-70";

describe("lerDocumentoCliente (#1296)", () => {
  it.each([
    [CPF, { tipo: "cpf", numero: "12345678909" }],
    ["12345678909", { tipo: "cpf", numero: "12345678909" }],
    [" 123 456 789 09 ", { tipo: "cpf", numero: "12345678909" }],
    [CNPJ, { tipo: "cnpj", numero: "66217744000170" }],
    ["66217744000170", { tipo: "cnpj", numero: "66217744000170" }],
    ["66 217 744 / 0001 - 70", { tipo: "cnpj", numero: "66217744000170" }],
  ])("%s é válido", (texto, esperado) => {
    expect(lerDocumentoCliente(texto)).toEqual(esperado);
  });

  it.each([null, undefined, "", "   ", "..-/"])("%j é vazio", (texto) => {
    expect(lerDocumentoCliente(texto)).toEqual({ tipo: "vazio" });
  });

  it.each([
    [`${CNPJ} 123456789`, "tamanho", 23],
    ["1234567890", "tamanho", 10],
    ["123456789012", "tamanho", 12],
    ["6621774400017", "tamanho", 13],
    ["123456789091", "tamanho", 12],
    ["1", "tamanho", 1],
    ["123.456.789-00", "digito", 11],
    ["111.111.111-11", "digito", 11],
    ["66.217.744/0001-71", "digito", 14],
    ["00.000.000/0000-00", "digito", 14],
    ["123.456.789-0X", "caractere", 10],
    ["CPF 123.456.789-09", "caractere", 11],
  ] as const)("%s é inválido (%s)", (texto, motivo, numeros) => {
    expect(lerDocumentoCliente(texto)).toEqual({ tipo: "invalido", motivo, numeros });
  });
});

describe("erroDocumentoNoCadastro (#1296)", () => {
  it("vazio pode, nos dois tipos", () => {
    expect(erroDocumentoNoCadastro("", "fisica")).toBeNull();
    expect(erroDocumentoNoCadastro("", "juridica")).toBeNull();
  });

  it("CPF com pessoa física e CNPJ com pessoa jurídica passam", () => {
    expect(erroDocumentoNoCadastro(CPF, "fisica")).toBeNull();
    expect(erroDocumentoNoCadastro(CNPJ, "juridica")).toBeNull();
  });

  it("tipo trocado é recusado, dizendo o que fazer", () => {
    expect(erroDocumentoNoCadastro(CNPJ, "fisica")).toMatch(/é um CNPJ.*Pessoa jurídica/);
    expect(erroDocumentoNoCadastro(CPF, "juridica")).toMatch(/é um CPF.*Pessoa física/);
  });

  it("tamanho e dígito errados são recusados em português", () => {
    expect(erroDocumentoNoCadastro(`${CNPJ} 123456789`, "juridica")).toMatch(
      /tamanho errado: tem 23 números, e o CPF tem 11 e o CNPJ tem 14/,
    );
    expect(erroDocumentoNoCadastro("66.217.744/0001-71", "juridica")).toMatch(/dígito verificador do CNPJ/);
  });
});

describe("clienteFormSchema confere o CPF/CNPJ ao salvar (#1296)", () => {
  const valores = (cpf_cnpj: string, tipo_pessoa: "fisica" | "juridica" = "fisica") => ({
    ...paraValoresFormulario(),
    nome: "Cliente Exemplo",
    tipo_pessoa,
    cpf_cnpj,
  });

  it("aceita vazio, CPF e CNPJ válidos", () => {
    expect(clienteFormSchema.safeParse(valores("")).success).toBe(true);
    expect(clienteFormSchema.safeParse(valores(CPF)).success).toBe(true);
    expect(clienteFormSchema.safeParse(valores(CNPJ, "juridica")).success).toBe(true);
  });

  it("recusa o documento de 23 números no campo cpf_cnpj", () => {
    const resultado = clienteFormSchema.safeParse(valores(`${CNPJ} 123456789`, "juridica"));
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues).toEqual([
      expect.objectContaining({ path: ["cpf_cnpj"], message: expect.stringMatching(/tamanho errado/) }),
    ]);
  });

  it("recusa CNPJ marcado como pessoa física", () => {
    const resultado = clienteFormSchema.safeParse(valores(CNPJ, "fisica"));
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]?.path).toEqual(["cpf_cnpj"]);
  });
});

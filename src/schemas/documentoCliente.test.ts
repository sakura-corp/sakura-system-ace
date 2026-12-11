import { describe, expect, it } from "vitest";
import { erroDocumentoNoCadastro, lerDocumentoCliente } from "./documentoCliente";
import {
  avisoDocumentoSalvo,
  clienteFormSchema,
  criarClienteFormSchema,
  paraValoresFormulario,
} from "./cliente";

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
    // Traço comprido (copiado de PDF), vírgula e sublinhado: máscara, como no banco (0060).
    ["123.456.789–09", { tipo: "cpf", numero: "12345678909" }],
    ["123,456,789_09", { tipo: "cpf", numero: "12345678909" }],
  ])("%s é válido", (texto, esperado) => {
    expect(lerDocumentoCliente(texto)).toEqual(esperado);
  });

  // O exemplo oficial da Receita do CNPJ com letras (IN RFB 2.229/2024).
  it.each(["12ABC34501DE35", "12.ABC.345/01DE-35", "12.abc.345/01de-35"])(
    "%s é CNPJ com letras, válido",
    (texto) => {
      expect(lerDocumentoCliente(texto)).toEqual({ tipo: "cnpj_alfanumerico", numero: "12ABC34501DE35" });
    },
  );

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
    ["CPF 123.456.789-0", "caractere", 10],
    ["12ABC34501DE36", "digito", 14],
    ["12ABC34501DEXY", "caractere", 7],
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

  it("CNPJ com letras passa como pessoa jurídica (o cadastro já aceitava, 0060)", () => {
    expect(erroDocumentoNoCadastro("12.ABC.345/01DE-35", "juridica")).toBeNull();
  });

  it("tipo trocado é recusado, dizendo o que fazer", () => {
    expect(erroDocumentoNoCadastro(CNPJ, "fisica")).toMatch(/é um CNPJ.*empresa \(pessoa jurídica\)/);
    expect(erroDocumentoNoCadastro("12ABC34501DE35", "fisica")).toMatch(/é um CNPJ/);
    expect(erroDocumentoNoCadastro(CPF, "juridica")).toMatch(/é um CPF.*pessoa física/);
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

describe("cliente antigo com documento errado (#1296)", () => {
  const salvo = { cpf_cnpj: "123.456.789-00", tipo_pessoa: "fisica" as const };
  const valores = (mudar: Partial<ReturnType<typeof paraValoresFormulario>> = {}) => ({
    ...paraValoresFormulario(),
    nome: "Cliente Exemplo",
    ...salvo,
    telefone: "(16) 99999-0000",
    ...mudar,
  });

  it("cliente antigo com documento errado: trava o salvar mesmo sem mexer, e avisa", () => {
    // Barrada no cadastro (11/12/2026): documento preenchido e inválido não
    // salva mais, nem o que já veio errado do banco.
    expect(criarClienteFormSchema().safeParse(valores()).success).toBe(false);
    expect(avisoDocumentoSalvo(valores(), salvo)).toMatch(/dígito verificador.*nota fiscal deste cliente não sai/);
  });

  it("documento vazio não trava: só avisa na tela", () => {
    expect(criarClienteFormSchema().safeParse(valores({ cpf_cnpj: "" })).success).toBe(true);
    expect(clienteFormSchema.safeParse(valores({ cpf_cnpj: "" })).success).toBe(true);
  });

  it("trava se mexeu no documento e ele continua errado", () => {
    const resultado = criarClienteFormSchema().safeParse(valores({ cpf_cnpj: "123.456.789-01" }));
    expect(resultado.success).toBe(false);
    expect(avisoDocumentoSalvo(valores({ cpf_cnpj: "123.456.789-01" }), salvo)).toBeNull();
  });

  it("trava se mexeu no tipo e ele não bate com o documento", () => {
    expect(
      criarClienteFormSchema().safeParse(valores({ cpf_cnpj: CNPJ, tipo_pessoa: "fisica" })).success,
    ).toBe(false);
  });

  it("tipo trocado com documento válido avisa sem dizer que a nota para (a NFS-e vai pelo tamanho)", () => {
    const trocado = { cpf_cnpj: CNPJ, tipo_pessoa: "fisica" as const };
    const aviso = avisoDocumentoSalvo(valores(trocado), trocado);
    expect(aviso).toMatch(/é um CNPJ/);
    expect(aviso).not.toMatch(/não sai/);
  });

  it("CNPJ com letras já salvo avisa que a NFS-e ainda não sai", () => {
    const letras = { cpf_cnpj: "12.ABC.345/01DE-35", tipo_pessoa: "juridica" as const };
    expect(avisoDocumentoSalvo(valores(letras), letras)).toMatch(/com letras.*ainda não sai/);
  });

  it("documento certo não avisa nada", () => {
    const certo = { cpf_cnpj: CPF, tipo_pessoa: "fisica" as const };
    expect(avisoDocumentoSalvo(valores(certo), certo)).toBeNull();
  });

  it("cliente novo (sem nada salvo) não avisa: o erro é de travar", () => {
    expect(avisoDocumentoSalvo(valores(), undefined)).toBeNull();
  });
});

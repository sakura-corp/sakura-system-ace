// @vitest-environment jsdom
/**
 * Ativação fiscal da loja (#376): a lista dos passos, os avisos do topo, salvar
 * um passo e a troca de loja (a resposta atrasada da loja anterior não aparece).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { montarPassos } from "@/schemas/ativacaoFiscal";
import { renderizar, screen, waitFor, within } from "@/testes/tela";

const m = vi.hoisted(() => ({
  buscarPassosAtivacao: vi.fn(),
  salvarPassoAtivacao: vi.fn(),
  contarPecasSemDadosFiscais: vi.fn(),
  buscarConfiguracaoFiscal: vi.fn(),
  lojaTemTokenFocusNfe: vi.fn(),
}));
vi.mock("@/lib/ativacaoFiscal", () => ({
  buscarPassosAtivacao: m.buscarPassosAtivacao,
  salvarPassoAtivacao: m.salvarPassoAtivacao,
  contarPecasSemDadosFiscais: m.contarPecasSemDadosFiscais,
}));
vi.mock("@/lib/configuracoes", () => ({
  buscarConfiguracaoFiscal: m.buscarConfiguracaoFiscal,
  lojaTemTokenFocusNfe: m.lojaTemTokenFocusNfe,
}));

const { AtivacaoFiscalSection } = await import("./AtivacaoFiscalSection");

function adiada<T>() {
  let resolver!: (v: T) => void;
  let rejeitar!: (e: unknown) => void;
  const promessa = new Promise<T>((res, rej) => {
    resolver = res;
    rejeitar = rej;
  });
  return { promessa, resolver, rejeitar };
}

const fiscalCompleto = {
  cnpj: "1",
  inscricao_estadual: "1",
  inscricao_municipal: "1",
  regime_tributario: "simples",
  cep: "1",
  rua: "a",
  numero: "1",
  bairro: "b",
  cidade: "c",
  uf: "SP",
  codigo_cnae: "1",
  codigo_municipio: "1",
  item_lista_servico: "1",
  aliquota_iss: 2,
};

function linha(passo: string, extra: Record<string, unknown> = {}) {
  return {
    passo,
    situacao: "feito",
    responsavel: null,
    observacao: null,
    mudado_em: null,
    mudadoPorNome: null,
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.buscarPassosAtivacao.mockResolvedValue(montarPassos([]));
  m.salvarPassoAtivacao.mockResolvedValue(undefined);
  m.contarPecasSemDadosFiscais.mockResolvedValue(0);
  m.buscarConfiguracaoFiscal.mockResolvedValue(fiscalCompleto);
  m.lojaTemTokenFocusNfe.mockResolvedValue(true);
});

describe("Ativação fiscal da loja", () => {
  it("loja nova: mostra os passos, o 9 em grupo, e o resumo '0 de 11 feitos'", async () => {
    renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    expect(await screen.findByText(/^0 de 11 feitos/)).toBeInTheDocument();
    expect(screen.getByText("Documentos habilitados no painel do emissor")).toBeInTheDocument();
    expect(screen.getByText("Primeira nota de verdade autorizada")).toBeInTheDocument();
    for (const t of [
      "Acesso ao portal da prefeitura",
      "Numeração de RPS conferida",
      "Alíquota do mês cadastrada no portal",
    ]) {
      expect(screen.getByText(t)).toBeInTheDocument();
    }
    expect(screen.getAllByRole("combobox", { name: /^Situação:/ })).toHaveLength(13);
    expect(screen.getByRole("combobox", { name: "Situação: Acesso ao portal da prefeitura" })).toHaveValue(
      "nao_se_aplica",
    );
    expect(
      screen.getByRole("combobox", { name: "Situação: Certificado digital emitido e vinculado" }),
    ).toHaveValue("nao_comecado");
  });

  it("mostra os avisos automáticos: sem CNAE, sem token, peças incompletas", async () => {
    m.buscarConfiguracaoFiscal.mockResolvedValue({ ...fiscalCompleto, codigo_cnae: "" });
    m.lojaTemTokenFocusNfe.mockResolvedValue(false);
    m.contarPecasSemDadosFiscais.mockResolvedValue(3);
    renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    expect(await screen.findByText("Falta o CNAE nos dados fiscais.")).toBeInTheDocument();
    expect(screen.getByText("O token do emissor de notas ainda não foi informado.")).toBeInTheDocument();
    expect(screen.getByText("3 peças sem NCM, CFOP ou CST/CSOSN.")).toBeInTheDocument();
  });

  it("sem nada a avisar, a caixa de avisos não aparece", async () => {
    renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    await screen.findByText(/^0 de 11 feitos/);
    expect(screen.queryByText(/Falta /)).not.toBeInTheDocument();
    expect(screen.queryByText(/ainda não foi informado/)).not.toBeInTheDocument();
    expect(screen.queryByText(/sem NCM/)).not.toBeInTheDocument();
  });

  it("salvar um passo manda a situação, o responsável e a observação, e recarrega a lista", async () => {
    const { user } = renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    await screen.findByText(/^0 de 11 feitos/);
    const titulo = "Certificado digital emitido e vinculado";
    await user.selectOptions(screen.getByRole("combobox", { name: `Situação: ${titulo}` }), "feito");
    await user.selectOptions(screen.getByRole("combobox", { name: `Responsável: ${titulo}` }), "contabilidade");
    await user.type(screen.getByRole("textbox", { name: `Observação: ${titulo}` }), "Vence em 2027");
    await user.click(screen.getByRole("button", { name: `Salvar: ${titulo}` }));

    await waitFor(() =>
      expect(m.salvarPassoAtivacao).toHaveBeenCalledWith("loja-a", "certificado_digital", {
        situacao: "feito",
        responsavel: "contabilidade",
        observacao: "Vence em 2027",
      }),
    );
    await waitFor(() => expect(m.buscarPassosAtivacao).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Passo salvo.")).toBeInTheDocument();
  });

  it("observação grande demais mostra o erro e não salva; o aviso de segredo está na tela", async () => {
    const { user } = renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    await screen.findByText(/^0 de 11 feitos/);
    expect(screen.getAllByText("Não escreva senha, token nem CSC aqui.").length).toBeGreaterThan(0);
    const titulo = "Documentos habilitados no painel do emissor";
    await user.click(screen.getByRole("textbox", { name: `Observação: ${titulo}` }));
    await user.paste("a".repeat(501));
    await user.click(screen.getByRole("button", { name: `Salvar: ${titulo}` }));
    expect(await screen.findByText(/no máximo 500/)).toBeInTheDocument();
    expect(m.salvarPassoAtivacao).not.toHaveBeenCalled();
  });

  it("erro ao salvar aparece na tela, sem o 'salvo'", async () => {
    m.salvarPassoAtivacao.mockRejectedValue(new Error("Falhou de propósito"));
    const { user } = renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    await screen.findByText(/^0 de 11 feitos/);
    const botao = screen.getByRole("button", { name: "Salvar: Documentos habilitados no painel do emissor" });
    await user.click(botao);
    // O erro aparece na própria linha (o topo pode estar fora da tela).
    const linha = botao.closest("form") as HTMLElement;
    expect(await within(linha).findByText(/Falhou de propósito/)).toBeInTheDocument();
    expect(screen.queryByText("Passo salvo.")).not.toBeInTheDocument();
  });

  it("erro ao carregar aparece na tela e não mostra a lista", async () => {
    m.buscarPassosAtivacao.mockRejectedValue(new Error("Falha ao carregar"));
    renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    expect(await screen.findByText(/Falha ao carregar/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Salvar:/ })).not.toBeInTheDocument();
  });

  it("mostra 'mudou em <data> por <nome>' e a observação de quem já tem linha", async () => {
    m.buscarPassosAtivacao.mockResolvedValue(
      montarPassos([
        linha("csc_token", {
          situacao: "em_andamento",
          responsavel: "loja",
          observacao: "Esperando o contador",
          mudado_em: "2026-12-01T15:00:00Z",
          mudadoPorNome: "Maria",
        }),
      ]),
    );
    renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    const item = (await screen.findByText("CSC e ID do token informados")).closest("li")!;
    expect(within(item).getByText(/Mudou em 01\/12\/2026 por Maria/)).toBeInTheDocument();
    expect(within(item).getByRole("textbox", { name: /^Observação:/ })).toHaveValue("Esperando o contador");
  });

  it("troca de loja: a resposta atrasada da loja A não aparece na tela da B", async () => {
    const a = adiada<ReturnType<typeof montarPassos>>();
    const b = adiada<ReturnType<typeof montarPassos>>();
    m.buscarPassosAtivacao.mockImplementation((id: string) => (id === "loja-a" ? a.promessa : b.promessa));
    const { rerender } = renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    await waitFor(() => expect(m.buscarPassosAtivacao).toHaveBeenCalledWith("loja-a"));
    rerender(<AtivacaoFiscalSection lojaId="loja-b" />);
    await waitFor(() => expect(m.buscarPassosAtivacao).toHaveBeenCalledWith("loja-b"));

    b.resolver(montarPassos([linha("certificado_digital", { observacao: "da loja B" })]));
    expect(await screen.findByDisplayValue("da loja B")).toBeInTheDocument();

    a.resolver(montarPassos([linha("certificado_digital", { observacao: "da loja A" })]));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByDisplayValue("da loja B")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("da loja A")).not.toBeInTheDocument();
  });

  it("o erro atrasado da loja A não aparece na tela da B", async () => {
    const a = adiada<ReturnType<typeof montarPassos>>();
    m.buscarPassosAtivacao.mockImplementation((id: string) =>
      id === "loja-a" ? a.promessa : Promise.resolve(montarPassos([])),
    );
    const { rerender } = renderizar(<AtivacaoFiscalSection lojaId="loja-a" />);
    rerender(<AtivacaoFiscalSection lojaId="loja-b" />);
    await screen.findByText(/^0 de 11 feitos/);
    a.rejeitar(new Error("Falha da loja A"));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(/Falha da loja A/)).not.toBeInTheDocument();
  });
});

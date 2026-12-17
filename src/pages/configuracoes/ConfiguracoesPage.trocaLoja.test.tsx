// @vitest-environment jsdom
/**
 * Tarefa #967: trocar de loja enquanto os dados da loja anterior ainda carregam.
 * A resposta atrasada da loja velha não pode encher a tela da loja nova (nem os
 * dados, nem o erro, nem o fim do "Carregando..."): quem salvasse em seguida
 * gravaria o dado de uma loja na outra.
 */
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { montarPassos } from "@/schemas/ativacaoFiscal";
import { renderizar, screen, waitFor } from "@/testes/tela";

const lojaA = { id: "loja-a", nome: "Loja A", cidade: "Cidade Teste" };
const lojaB = { id: "loja-b", nome: "Loja B", cidade: "Cidade Teste" };
const operador = { id: "op-1", nome: "Admin Teste", usuario: "admin", admin: true, ativo: true, permissoes: [] };
const auth = vi.hoisted(() => ({ lojaAtual: null as unknown, operador: null as unknown }));
auth.operador = operador;

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador: auth.operador, lojaAtual: auth.lojaAtual }),
}));

const m = vi.hoisted(() => ({
  buscarConfiguracaoFiscal: vi.fn(),
  buscarTextoGarantia: vi.fn(),
  salvarTextoGarantia: vi.fn(),
  buscarPassosAtivacao: vi.fn(),
}));

vi.mock("@/lib/configuracoes", async (original) => ({
  ...(await original<object>()),
  listarJurosParcelas: vi.fn().mockResolvedValue([]),
  buscarConfiguracaoPainelInicio: vi.fn().mockResolvedValue([]),
  buscarConfiguracaoPix: vi.fn().mockResolvedValue(null),
  buscarLinkAvaliacao: vi.fn().mockResolvedValue(null),
  buscarConfiguracaoFiscal: m.buscarConfiguracaoFiscal,
  buscarTextoGarantia: m.buscarTextoGarantia,
  salvarTextoGarantia: m.salvarTextoGarantia,
}));
vi.mock("@/lib/ativacaoFiscal", () => ({
  buscarPassosAtivacao: m.buscarPassosAtivacao,
  salvarPassoAtivacao: vi.fn(),
  contarPecasSemDadosFiscais: vi.fn().mockResolvedValue(0),
}));
vi.mock("@/lib/taxasMaquininha", async (original) => ({
  ...(await original<object>()),
  listarTaxasMaquininha: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/operadores", async (original) => ({
  ...(await original<object>()),
  listarOperadores: vi.fn().mockResolvedValue([operador]),
}));
vi.mock("@/lib/lojas", async (original) => ({
  ...(await original<object>()),
  listarLojas: vi.fn().mockResolvedValue([lojaA, lojaB]),
  listarLojasDoOperador: vi.fn().mockResolvedValue([lojaA, lojaB]),
}));
vi.mock("@/lib/depositos", async (original) => ({
  ...(await original<object>()),
  listarDepositos: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/categorias", async (original) => ({
  ...(await original<object>()),
  listarCategorias: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/categoriasCaixa", async (original) => ({
  ...(await original<object>()),
  listarCategoriasCaixa: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/categoriasServico", async (original) => ({
  ...(await original<object>()),
  listarCategoriasServico: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/modelosWhatsapp", async (original) => ({
  ...(await original<object>()),
  listarModelosWhatsapp: vi.fn().mockResolvedValue({}),
}));
vi.mock("@/lib/computadores", async (original) => ({
  ...(await original<object>()),
  listarComputadores: vi.fn().mockResolvedValue([]),
}));

const { ConfiguracoesPage } = await import("./ConfiguracoesPage");

/** Uma resposta que só chega quando o teste mandar. */
function adiada<T>() {
  let resolver!: (v: T) => void;
  let rejeitar!: (e: unknown) => void;
  const promessa = new Promise<T>((res, rej) => {
    resolver = res;
    rejeitar = rej;
  });
  return { promessa, resolver, rejeitar };
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.lojaAtual = lojaA;
  auth.operador = operador;
  m.buscarConfiguracaoFiscal.mockResolvedValue(null);
  m.buscarPassosAtivacao.mockResolvedValue(montarPassos([]));
});

/** O texto de garantia de cada loja chega quando o teste mandar. */
function prepararRespostas() {
  const a = adiada<string>();
  const b = adiada<string>();
  m.buscarTextoGarantia.mockImplementation((lojaId: string) =>
    lojaId === "loja-a" ? a.promessa : b.promessa,
  );
  return { a, b };
}

async function trocarPraLojaB(rerender: (ui: ReactElement) => void) {
  auth.lojaAtual = lojaB;
  rerender(<ConfiguracoesPage />);
  await waitFor(() => expect(m.buscarTextoGarantia).toHaveBeenCalledWith("loja-b"));
}

describe("Configurações: troca de loja no meio da carga", () => {
  it("a loja A chega depois da B: a tela mostra só os dados da B", async () => {
    const { a, b } = prepararRespostas();
    const { user, rerender } = renderizar(<ConfiguracoesPage />);
    await waitFor(() => expect(m.buscarTextoGarantia).toHaveBeenCalledWith("loja-a"));
    await trocarPraLojaB(rerender);

    b.resolver("Garantia da loja B");
    await user.click(await screen.findByText("Texto de garantia"));
    expect(await screen.findByDisplayValue("Garantia da loja B")).toBeInTheDocument();

    // A resposta atrasada da loja A chega por último.
    a.resolver("Garantia da loja A");
    await new Promise((r) => setTimeout(r, 30));
    // Fechar e abrir a seção: o formulário lê de novo o que a página guardou.
    await user.click(screen.getByText("Texto de garantia"));
    await user.click(screen.getByText("Texto de garantia"));
    expect(await screen.findByDisplayValue("Garantia da loja B")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Garantia da loja A")).not.toBeInTheDocument();
  });

  it("a loja A termina antes da B: a tela continua em 'Carregando...' até a B chegar", async () => {
    const { a, b } = prepararRespostas();
    const { rerender } = renderizar(<ConfiguracoesPage />);
    await waitFor(() => expect(m.buscarTextoGarantia).toHaveBeenCalledWith("loja-a"));
    await trocarPraLojaB(rerender);

    a.resolver("Garantia da loja A");
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByText("Carregando...")).toBeInTheDocument();
    expect(screen.queryByText("Texto de garantia")).not.toBeInTheDocument();

    b.resolver("Garantia da loja B");
    expect(await screen.findByText("Texto de garantia")).toBeInTheDocument();
  });

  it("o erro atrasado da loja A não aparece na tela da loja B", async () => {
    const { a, b } = prepararRespostas();
    const { rerender } = renderizar(<ConfiguracoesPage />);
    await waitFor(() => expect(m.buscarTextoGarantia).toHaveBeenCalledWith("loja-a"));
    await trocarPraLojaB(rerender);

    b.resolver("Garantia da loja B");
    expect(await screen.findByText("Texto de garantia")).toBeInTheDocument();

    vi.spyOn(console, "error").mockImplementation(() => {});
    a.rejeitar(new Error("Falha da loja A"));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(/Falha da loja A/)).not.toBeInTheDocument();
    expect(screen.getByText("Texto de garantia")).toBeInTheDocument();
  });

  // #927: a carga da loja B dá erro depois de a A ter carregado. A página
  // ainda guarda os dados da A; se as seções aparecessem, com o `lojaId` da B,
  // quem salvasse gravaria o dado da loja A na loja B.
  it("a loja A carregou e a carga da B dá erro: aparece o erro e nenhuma seção com os dados da A", async () => {
    const { a, b } = prepararRespostas();
    const { user, rerender } = renderizar(<ConfiguracoesPage />);
    a.resolver("Garantia da loja A");
    await user.click(await screen.findByText("Texto de garantia"));
    await screen.findByDisplayValue("Garantia da loja A");

    await trocarPraLojaB(rerender);
    vi.spyOn(console, "error").mockImplementation(() => {});
    b.rejeitar(new Error("Falha da loja B"));

    expect(await screen.findByText(/Falha da loja B/)).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Garantia da loja A")).not.toBeInTheDocument();
    for (const secao of [
      "Lojas",
      "Juros de parcelamento",
      "Depósitos",
      "Texto de garantia",
      "Mensagens de WhatsApp",
      "Pix (cobrança e faturamento)",
      "Dados fiscais da loja",
      "Cartões do Início",
    ]) {
      expect(screen.queryByText(secao)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "Salvar texto" })).not.toBeInTheDocument();
  });

  it("recarregar a mesma loja que dá erro continua mostrando os dados dela", async () => {
    const { a } = prepararRespostas();
    const salvar = adiada<void>();
    m.salvarTextoGarantia.mockReturnValue(salvar.promessa);
    const { user } = renderizar(<ConfiguracoesPage />);
    a.resolver("Garantia da loja A");
    await user.click(await screen.findByText("Texto de garantia"));
    await screen.findByDisplayValue("Garantia da loja A");

    // O recarregar depois de salvar dá erro, na mesma loja.
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.buscarTextoGarantia.mockRejectedValue(new Error("Falha ao recarregar"));
    await user.click(screen.getByRole("button", { name: "Salvar texto" }));
    salvar.resolver();

    expect(await screen.findByText(/Falha ao recarregar/)).toBeInTheDocument();
    expect(screen.getByText("Texto de garantia")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Garantia da loja A")).toBeInTheDocument();
  });

  it("um salvar lento da loja A que termina depois da troca não recarrega a loja A", async () => {
    const { a, b } = prepararRespostas();
    const salvar = adiada<void>();
    m.salvarTextoGarantia.mockReturnValue(salvar.promessa);
    const { user, rerender } = renderizar(<ConfiguracoesPage />);
    a.resolver("Garantia da loja A");
    await user.click(await screen.findByText("Texto de garantia"));
    await screen.findByDisplayValue("Garantia da loja A");
    await user.click(screen.getByRole("button", { name: "Salvar texto" }));
    expect(m.salvarTextoGarantia).toHaveBeenCalledWith("loja-a", "Garantia da loja A");

    await trocarPraLojaB(rerender);
    b.resolver("Garantia da loja B");
    expect(await screen.findByText("Texto de garantia")).toBeInTheDocument();

    // O salvar da loja A termina agora: o recarregar dele não pode virar a
    // carga mais nova e trazer os dados da loja A pra tela da loja B.
    salvar.resolver();
    await new Promise((r) => setTimeout(r, 30));
    expect(m.buscarTextoGarantia.mock.calls.filter(([id]) => id === "loja-a")).toHaveLength(1);
  });

  // #376: a ativação fiscal é só do administrador.
  it("administrador vê a seção 'Ativação fiscal desta loja'; quem não é administrador, não", async () => {
    m.buscarTextoGarantia.mockResolvedValue("x");
    const { unmount } = renderizar(<ConfiguracoesPage />);
    expect(await screen.findByText("Ativação fiscal desta loja")).toBeInTheDocument();
    unmount();

    auth.operador = { ...operador, admin: false };
    renderizar(<ConfiguracoesPage />);
    expect(await screen.findByText("Texto de garantia")).toBeInTheDocument();
    expect(screen.queryByText("Ativação fiscal desta loja")).not.toBeInTheDocument();
  });

  it("ativação fiscal: trocar de loja mostra a lista da outra, e a resposta atrasada da loja A não aparece", async () => {
    m.buscarTextoGarantia.mockResolvedValue("x");
    const a = adiada<ReturnType<typeof montarPassos>>();
    const b = adiada<ReturnType<typeof montarPassos>>();
    m.buscarPassosAtivacao.mockImplementation((id: string) => (id === "loja-a" ? a.promessa : b.promessa));
    const { user, rerender } = renderizar(<ConfiguracoesPage />);
    await user.click(await screen.findByText("Ativação fiscal desta loja"));
    await waitFor(() => expect(m.buscarPassosAtivacao).toHaveBeenCalledWith("loja-a"));

    auth.lojaAtual = lojaB;
    rerender(<ConfiguracoesPage />);
    // A página some e volta com a loja B: a seção volta fechada, e abre de novo.
    await user.click(await screen.findByText("Ativação fiscal desta loja"));
    await waitFor(() => expect(m.buscarPassosAtivacao).toHaveBeenCalledWith("loja-b"));

    const linha = (passo: string, obs: string) => ({
      passo, situacao: "feito", responsavel: null, observacao: obs, mudado_em: null, mudadoPorNome: null,
    });
    b.resolver(montarPassos([linha("certificado_digital", "da loja B")]));
    expect(await screen.findByDisplayValue("da loja B")).toBeInTheDocument();
    a.resolver(montarPassos([linha("certificado_digital", "da loja A")]));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByDisplayValue("da loja B")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("da loja A")).not.toBeInTheDocument();
  });
});

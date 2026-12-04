// @vitest-environment jsdom
/**
 * Tarefa #1244: um administrador ficou sem nenhuma loja e Configurações dizia
 * "Nenhum operador cadastrado ainda." (a lista some porque o login não tem
 * loja). A tela agora diz o que houve. E, se não deu pra ler as lojas de um
 * operador, o formulário não abre (abrir com a lista vazia era o caminho pra
 * salvar o operador sem loja).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";

const loja = { id: "loja-a", nome: "Loja Teste", cidade: "Cidade Teste" };
const operador = { id: "op-1", nome: "Admin Teste", usuario: "admin", admin: true, ativo: true, permissoes: [] };
const auth = vi.hoisted(() => ({ lojaAtual: null as unknown }));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: auth.lojaAtual }),
}));

const m = vi.hoisted(() => ({
  buscarConfiguracaoFiscal: vi.fn(),
  buscarTextoGarantia: vi.fn(),
  salvarConfiguracaoFiscal: vi.fn(),
  salvarTextoGarantia: vi.fn(),
  listarTaxasMaquininha: vi.fn(),
  salvarTaxasMaquininha: vi.fn(),
  listarLojasDoOperador: vi.fn(),
}));

vi.mock("@/lib/configuracoes", async (original) => ({
  ...(await original<object>()),
  listarJurosParcelas: vi.fn().mockResolvedValue([]),
  buscarConfiguracaoPainelInicio: vi.fn().mockResolvedValue([]),
  buscarConfiguracaoPix: vi.fn().mockResolvedValue(null),
  buscarLinkAvaliacao: vi.fn().mockResolvedValue(null),
  buscarConfiguracaoFiscal: m.buscarConfiguracaoFiscal,
  buscarTextoGarantia: m.buscarTextoGarantia,
  salvarConfiguracaoFiscal: m.salvarConfiguracaoFiscal,
  salvarTextoGarantia: m.salvarTextoGarantia,
}));
vi.mock("@/lib/taxasMaquininha", async (original) => ({
  ...(await original<object>()),
  listarTaxasMaquininha: m.listarTaxasMaquininha,
  salvarTaxasMaquininha: m.salvarTaxasMaquininha,
}));
vi.mock("@/lib/operadores", async (original) => ({
  ...(await original<object>()),
  listarOperadores: vi.fn().mockResolvedValue([operador]),
}));
vi.mock("@/lib/lojas", async (original) => ({
  ...(await original<object>()),
  listarLojas: vi.fn().mockResolvedValue([loja]),
  listarLojasDoOperador: m.listarLojasDoOperador,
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

beforeEach(() => {
  vi.clearAllMocks();
  m.buscarConfiguracaoFiscal.mockResolvedValue(null);
  m.buscarTextoGarantia.mockResolvedValue("");
  m.listarTaxasMaquininha.mockResolvedValue([]);
  m.listarLojasDoOperador.mockResolvedValue([loja]);
});

describe("Configurações: operador sem loja", () => {
  it("quem está logado sem nenhuma loja vê o aviso, e não 'Nenhum operador cadastrado'", async () => {
    auth.lojaAtual = null;
    renderizar(<ConfiguracoesPage />);
    expect(await screen.findByText(/seu login está sem nenhuma loja/i)).toBeInTheDocument();
    expect(screen.queryByText("Nenhum operador cadastrado ainda.")).not.toBeInTheDocument();
    // Cadastrar daqui não funciona (o banco pede um admin com loja): o botão some.
    expect(screen.queryByRole("button", { name: "+ Novo operador" })).not.toBeInTheDocument();
  });

  it("se não deu pra ler as lojas do operador, o formulário de editar não abre", async () => {
    auth.lojaAtual = loja;
    m.listarLojasDoOperador.mockRejectedValue(new Error("sem rede"));
    const { user } = renderizar(<ConfiguracoesPage />);
    await screen.findByText("@admin");
    await user.click(screen.getByRole("button", { name: "Editar o operador Admin Teste" }));
    expect(await screen.findByText(/sem rede/)).toBeInTheDocument();
    expect(screen.queryByText("Editar operador")).not.toBeInTheDocument();
  });
});

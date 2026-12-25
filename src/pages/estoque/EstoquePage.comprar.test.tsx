// @vitest-environment jsdom
/**
 * Teste de TELA: o "Comprar" do Estoque (#1104). A Sugestão de compra mora
 * aqui; o botão abre a vista (com "Voltar" pra lista) só pra quem tem
 * Fornecedores (cotação e pedido de compra pedem esse módulo pela RLS).
 */
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/testes/tela";

const auth = vi.hoisted(() => ({
  operador: { id: "op", admin: false, permissoes: ["estoque", "fornecedores"] } as {
    id: string;
    admin: boolean;
    permissoes: string[];
  },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ lojaAtual: { id: "l1", nome: "Matriz" }, operador: auth.operador }),
}));
vi.mock("@/lib/pecas", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pecas")>()),
  listarPecas: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/estoque", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/estoque")>()),
  listarMovimentos: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/categorias", () => ({ listarCategorias: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/depositos", () => ({ listarDepositos: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/configuracoes", () => ({ buscarConfiguracaoFiscal: vi.fn().mockResolvedValue(null) }));
vi.mock("./ComprarSection", () => ({
  ComprarSection: ({ lojaId }: { lojaId: string }) => <p>tela Comprar da loja {lojaId}</p>,
}));
vi.mock("@/components/BotaoVoltar", () => ({
  BotaoVoltar: ({ onClick }: { onClick?: () => void }) => (onClick ? <button onClick={onClick}>Voltar</button> : null),
}));

const { EstoquePage } = await import("./EstoquePage");

function montar(state?: unknown) {
  return {
    user: userEvent.setup(),
    ...render(<EstoquePage />, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[{ pathname: "/estoque", state }]}>{children}</MemoryRouter>
      ),
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  auth.operador = { id: "op", admin: false, permissoes: ["estoque", "fornecedores"] };
});

describe("EstoquePage — Comprar (#1104)", () => {
  it("o botão \"Comprar\" abre a tela da sugestão, e o Voltar leva à lista", async () => {
    const { user } = montar();
    const nav = await screen.findByRole("navigation", { name: "Partes do estoque" });
    await user.click(within(nav).getByRole("button", { name: "Comprar" }));
    expect(await screen.findByText("tela Comprar da loja l1")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Sugestão de compra" })).toBeInTheDocument();
    expect(screen.getByText("Quanto comprar e de quem")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.queryByText("tela Comprar da loja l1")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Estoque" })).toBeInTheDocument();
  });

  it("sem permissão de Fornecedores, o botão \"Comprar\" não aparece", async () => {
    auth.operador = { id: "op", admin: false, permissoes: ["estoque"] };
    montar();
    const nav = await screen.findByRole("navigation", { name: "Partes do estoque" });
    expect(within(nav).getByRole("button", { name: "Movimentações" })).toBeInTheDocument();
    expect(within(nav).queryByRole("button", { name: "Comprar" })).toBeNull();
  });

  it("aberto com state.vista = comprar (o link de Fornecedores), já mostra a tela Comprar", async () => {
    montar({ vista: "comprar" });
    expect(await screen.findByText("tela Comprar da loja l1")).toBeInTheDocument();
  });

  it("state.vista = comprar SEM Fornecedores não abre a tela", async () => {
    auth.operador = { id: "op", admin: false, permissoes: ["estoque"] };
    montar({ vista: "comprar" });
    await screen.findByRole("navigation", { name: "Partes do estoque" });
    expect(screen.queryByText("tela Comprar da loja l1")).toBeNull();
  });
});


// #1328: se a ligação com a permissão se perder, o custo volta a aparecer (os
// componentes nascem com `verCusto = true`).
describe("EstoquePage — ver custo (#1328)", () => {
  it.each([
    [[] as string[], false],
    [["ver_custo"], true],
  ])("com as permissões finas %j, a margem na lista aparece = %s", async (finas, aparece) => {
    const { listarPecas } = await import("@/lib/pecas");
    vi.mocked(listarPecas).mockResolvedValueOnce([
      { id: "p1", descricao: "Filtro", ativo: true, preco_custo: 20, preco_venda: 40, criado_em: "2026-01-01T00:00:00Z" },
    ] as never);
    auth.operador = { id: "op", admin: false, permissoes: ["estoque"], permissoes_finas: finas } as typeof auth.operador;
    montar();
    expect((await screen.findAllByText("Filtro")).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/margem 50%/).length > 0).toBe(aparece);
  });
});

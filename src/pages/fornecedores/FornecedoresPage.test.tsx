// @vitest-environment jsdom
/**
 * Teste de TELA da página de Fornecedores: a Sugestão de compra saiu daqui pro
 * Estoque (#1104; fica o link e o redirecionamento da Central do dia), e o
 * perfil do fornecedor (#1098).
 */
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor } from "@/testes/tela";
import type { Operador } from "@/types/operador";

let operador: Partial<Operador> | null = null;
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ lojaAtual: { id: "loja-1" }, operador }),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
const listarFornecedores = vi.fn();
vi.mock("@/lib/fornecedores", () => ({ listarFornecedores: (...a: unknown[]) => listarFornecedores(...a) }));
const listarContasPagarPendentes = vi.fn();
vi.mock("@/lib/contasPagar", () => ({ listarContasPagarPendentes: (...a: unknown[]) => listarContasPagarPendentes(...a) }));
vi.mock("@/lib/pecas", () => ({ listarPecasJanela: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/depositos", () => ({ listarDepositos: vi.fn().mockResolvedValue([]) }));
const listarPedidos = vi.fn().mockResolvedValue([]);
vi.mock("@/lib/pedidosCompra", () => ({ listarPedidos: (...a: unknown[]) => listarPedidos(...a) }));
const navegou = vi.fn();
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => navegou,
}));

const { FornecedoresPage } = await import("./FornecedoresPage");

function montar(state?: unknown) {
  return {
    user: userEvent.setup(),
    ...render(<FornecedoresPage />, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[{ pathname: "/fornecedores", state }]}>{children}</MemoryRouter>
      ),
    }),
  };
}

beforeEach(() => {
  navegou.mockClear();
  listarPedidos.mockClear();
  listarFornecedores.mockReset().mockResolvedValue([]);
  listarContasPagarPendentes.mockReset().mockResolvedValue([]);
  operador = { id: "op-1", admin: false, permissoes: ["fornecedores", "estoque"] };
});

describe("FornecedoresPage — a Sugestão de compra mudou pro Estoque (#1104)", () => {
  it("não há mais a aba; com Estoque, há o link que abre o Estoque na tela Comprar", async () => {
    const { user } = montar();
    await screen.findByRole("tab", { name: "Pedidos de compra" });
    expect(screen.queryByRole("tab", { name: "Sugestão de compra" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Abrir a sugestão de compra" }));
    expect(navegou).toHaveBeenCalledWith("/estoque", { state: { vista: "comprar" } });
  });

  it("sem Estoque, o link não aparece", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["fornecedores"] };
    montar();
    await screen.findByRole("tab", { name: "Pedidos de compra" });
    expect(screen.queryByRole("button", { name: "Abrir a sugestão de compra" })).toBeNull();
  });

  it("vindo da Central do dia (state.aba = sugestao), vai direto pra tela Comprar do Estoque", async () => {
    montar({ aba: "sugestao" });
    await waitFor(() =>
      expect(navegou).toHaveBeenCalledWith("/estoque", { replace: true, state: { vista: "comprar" } }),
    );
  });

  it("vindo da Central do dia SEM Estoque, fica em Fornecedores (não redireciona)", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["fornecedores"] };
    montar({ aba: "sugestao" });
    await screen.findByRole("tab", { name: "Cadastro" });
    expect(navegou).not.toHaveBeenCalled();
  });

  it("vindo da tela Comprar (\"Cotar em Fornecedores\", state.aba = pedidos), abre a aba Pedidos de compra", async () => {
    montar({ aba: "pedidos" });
    const aba = await screen.findByRole("tab", { name: "Pedidos de compra" });
    expect(aba).toHaveAttribute("aria-selected", "true");
  });
});

const PIRELLI = {
  id: "f-1",
  nome: "Pirelli",
  cnpj: null,
  telefone: null,
  email: null,
  cep: null,
  rua: null,
  numero: null,
  bairro: null,
  cidade: null,
  uf: null,
  ativo: true,
  criado_em: "2026-01-01T00:00:00.000Z",
};
const CONTA_DA_PIRELLI = {
  id: "c-1",
  descricao: "NF 10 — Pirelli (1/1)",
  valor: 321.5,
  vencimento: "2099-01-01",
  status: "pendente",
};

describe("FornecedoresPage — perfil do fornecedor (#1098)", () => {
  it("clicar no nome abre o perfil, com o quanto a loja deve, e voltar leva à lista", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["fornecedores", "contas_pagar"] };
    listarFornecedores.mockResolvedValue([PIRELLI]);
    listarContasPagarPendentes.mockResolvedValue([CONTA_DA_PIRELLI]);
    const { user } = montar();

    await user.click(await screen.findByRole("button", { name: /^Pirelli/ }));
    const deve = await screen.findByRole("group", { name: "Quanto a loja deve" });
    expect(deve).toHaveTextContent(/321,50/);
    expect(listarContasPagarPendentes).toHaveBeenCalledWith("loja-1");
    // O perfil toma o lugar das abas.
    expect(screen.queryByRole("tab", { name: "Cadastro" })).toBeNull();

    await user.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(await screen.findByRole("tab", { name: "Cadastro" })).toBeInTheDocument();
  });

  it("sem Contas a Pagar, as contas nem são buscadas e o perfil mostra o total comprado", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["fornecedores"] };
    listarFornecedores.mockResolvedValue([PIRELLI]);
    const { user } = montar();

    await user.click(await screen.findByRole("button", { name: /^Pirelli/ }));
    expect(await screen.findByRole("group", { name: "Total comprado" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Quanto a loja deve" })).toBeNull();
    expect(listarContasPagarPendentes).not.toHaveBeenCalled();
  });

  it("buscar, abrir o perfil e voltar: a busca continua lá (revisão do #1228)", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["fornecedores"] };
    listarFornecedores.mockResolvedValue([PIRELLI, { ...PIRELLI, id: "f-2", nome: "Michelin" }]);
    const { user } = montar();

    await user.type(await screen.findByRole("searchbox"), "pire");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Michelin/ })).toBeNull());
    await user.click(screen.getByRole("button", { name: /^Pirelli/ }));
    await user.click(await screen.findByRole("button", { name: /Voltar/ }));

    expect(await screen.findByRole("searchbox")).toHaveValue("pire");
    expect(screen.queryByRole("button", { name: /^Michelin/ })).toBeNull();
  });

  it("as contas falhando não derrubam a lista, e o perfil avisa em vez de dizer que não deve nada", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["fornecedores", "contas_pagar"] };
    listarFornecedores.mockResolvedValue([PIRELLI]);
    listarContasPagarPendentes.mockRejectedValue(new Error("sem rede"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = montar();

    await user.click(await screen.findByRole("button", { name: /^Pirelli/ }));
    expect(await screen.findByText(/Não deu pra carregar as contas a pagar/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Quanto a loja deve" })).toBeNull();
  });
});

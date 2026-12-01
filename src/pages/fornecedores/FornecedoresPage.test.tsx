// @vitest-environment jsdom
/**
 * Teste de TELA da página de Fornecedores (#382): a aba "Sugestão de compra"
 * só existe pra quem tem o módulo Estoque (nunca uma lista vazia no lugar), e
 * a Central do dia abre direto nela.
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
vi.mock("./SugestaoCompraSection", () => ({
  SugestaoCompraSection: ({ onPedidosCriados }: { onPedidosCriados: () => void }) => (
    <div>
      <p>tela da sugestão</p>
      <button onClick={onPedidosCriados}>simular pedido criado</button>
    </div>
  ),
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
  listarPedidos.mockClear();
  listarFornecedores.mockReset().mockResolvedValue([]);
  listarContasPagarPendentes.mockReset().mockResolvedValue([]);
  operador = { id: "op-1", admin: false, permissoes: ["fornecedores", "estoque"] };
});

describe("FornecedoresPage — aba Sugestão de compra", () => {
  it("com Estoque, mostra a aba e abre a tela da sugestão ao clicar", async () => {
    const { user } = montar();
    await user.click(await screen.findByRole("tab", { name: "Sugestão de compra" }));
    expect(await screen.findByText("tela da sugestão")).toBeInTheDocument();
  });

  it("pedido criado recarrega os pedidos sem tirar a sugestão da tela", async () => {
    const { user } = montar({ aba: "sugestao" });
    await screen.findByText("tela da sugestão");
    // A segunda leitura fica pendurada: é DURANTE ela que a sugestão (com o
    // resultado do "Gerar pedidos") não pode virar "Carregando...".
    let soltar: (v: unknown[]) => void = () => {};
    listarPedidos.mockReturnValueOnce(new Promise((r) => (soltar = r)));
    await user.click(screen.getByRole("button", { name: "simular pedido criado" }));
    await waitFor(() => expect(listarPedidos).toHaveBeenCalledTimes(2));
    expect(screen.getByText("tela da sugestão")).toBeInTheDocument();
    expect(screen.queryByText("Carregando...")).toBeNull();
    soltar([]);
    await waitFor(() => expect(screen.getByText("tela da sugestão")).toBeInTheDocument());
  });

  it("sem Estoque, a aba não aparece", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["fornecedores"] };
    montar();
    await screen.findByRole("tab", { name: "Pedidos de compra" });
    expect(screen.queryByRole("tab", { name: "Sugestão de compra" })).toBeNull();
  });

  it("vindo da Central do dia (state.aba), abre direto na sugestão", async () => {
    montar({ aba: "sugestao" });
    expect(await screen.findByText("tela da sugestão")).toBeInTheDocument();
  });

  it("vindo da Central do dia SEM Estoque, não abre a sugestão", async () => {
    operador = { id: "op-1", admin: false, permissoes: ["fornecedores"] };
    montar({ aba: "sugestao" });
    await screen.findByRole("tab", { name: "Cadastro" });
    expect(screen.queryByText("tela da sugestão")).toBeNull();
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

// @vitest-environment jsdom
/**
 * O "Pagar" da Central do dia abre a janela de pagar DAQUELA conta (#856): a
 * Central manda `{ pagarContaId }` no `state` da navegação. A conta já paga
 * (ou sumida) cai na lista normal com um aviso, e o pedido vale uma vez só:
 * voltar pra tela não reabre a janela.
 */
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor } from "@/testes/tela";
import { avisosAtuais, limparAvisos } from "@/lib/avisoQueSome";
import type { ContaPagar } from "@/types/contaPagar";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    operador: { id: "op", admin: true, permissoes: [] },
    lojaAtual: { id: "loja", nome: "Loja" },
  }),
}));
const listarContasPagar = vi.hoisted(() => vi.fn());
vi.mock("@/lib/contasPagar", () => ({
  listarContasPagar,
  criarContaPagar: vi.fn(),
  desfazerPagamento: vi.fn(),
  excluirContaPagar: vi.fn(),
  pagarConta: vi.fn(),
}));
vi.mock("@/lib/categoriasCaixa", () => ({ listarCategoriasCaixa: async () => [] }));

const { ContasPagarPage } = await import("./ContasPagarPage");

function conta(id: string, descricao: string, status: ContaPagar["status"] = "pendente"): ContaPagar {
  return {
    id, loja_id: "loja", descricao, valor: 100, vencimento: "2026-11-30", categoria_id: null,
    recorrente: false, recorrente_ate: null, status, data_pagamento: null,
    caixa_movimento_id: null, operador_id: null, fornecedor_id: null, criado_em: "2026-11-01T00:00:00Z",
  };
}

/** Um menu de mentira: ir pra outra tela e voltar pra Contas a pagar. */
function Menu() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate("/outra")}>ir pra outra tela</button>
      <button onClick={() => navigate("/contas-pagar")}>voltar pelo menu</button>
      <button onClick={() => navigate(-1)}>voltar do navegador</button>
    </>
  );
}

function montar(state: unknown) {
  render(
    <MemoryRouter initialEntries={["/", { pathname: "/contas-pagar", state }]} initialIndex={1}>
      <Menu />
      <Routes>
        <Route path="/contas-pagar" element={<ContasPagarPage />} />
        <Route path="*" element={<p>outra tela</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // Novembro: as contas (vencendo dia 30) estão no mês que a lista abre.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 20, 10, 0));
  limparAvisos();
  listarContasPagar.mockResolvedValue([conta("a", "Serviço da frota"), conta("b", "TESTE 856")]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Contas a pagar: o pedido da Central (#856)", () => {
  it("abre a janela de Pagar da conta pedida (e não de outra)", async () => {
    montar({ pagarContaId: "b" });
    const janela = await screen.findByRole("dialog", { name: "Pagar conta" });
    expect(janela).toHaveTextContent("TESTE 856");
    expect(janela).not.toHaveTextContent("Serviço da frota");
  });

  it("conta já paga: lista normal, sem janela, com o aviso", async () => {
    listarContasPagar.mockResolvedValue([conta("a", "Serviço da frota"), conta("b", "TESTE 856", "paga")]);
    montar({ pagarContaId: "b" });
    await screen.findByRole("button", { name: "Pagar — a conta Serviço da frota" });
    await waitFor(() => expect(avisosAtuais().map((a) => a.texto)).toContain("Essa conta já foi paga."));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("conta que não existe mais: lista normal com o aviso", async () => {
    montar({ pagarContaId: "sumiu" });
    await screen.findByRole("button", { name: "Pagar — a conta Serviço da frota" });
    await waitFor(() =>
      expect(avisosAtuais().map((a) => a.texto)).toContain("Não achei essa conta: ela pode ter sido excluída."),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a carga falhou: o pedido é esquecido (o Tentar de novo não abre a janela de surpresa)", async () => {
    listarContasPagar.mockRejectedValueOnce(new Error("sem rede"));
    montar({ pagarContaId: "b" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    await screen.findByRole("button", { name: "Pagar — a conta Serviço da frota" });
    // A janela, se viesse, viria uns renders depois da lista aparecer.
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sem pedido, nenhuma janela abre", async () => {
    montar(null);
    await screen.findByRole("button", { name: "Pagar — a conta Serviço da frota" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("voltar pra tela não reabre a janela (nem pelo menu, nem pelo voltar)", async () => {
    montar({ pagarContaId: "b" });
    const user = userEvent.setup();
    await screen.findByRole("dialog", { name: "Pagar conta" });
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "ir pra outra tela" }));
    await screen.findByText("outra tela");
    await user.click(screen.getByRole("button", { name: "voltar do navegador" }));
    await screen.findByRole("button", { name: "Pagar — a conta Serviço da frota" });
    await waitFor(() => expect(listarContasPagar).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "voltar pelo menu" }));
    await screen.findByRole("button", { name: "Pagar — a conta Serviço da frota" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

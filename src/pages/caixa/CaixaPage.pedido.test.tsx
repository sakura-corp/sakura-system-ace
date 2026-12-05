// @vitest-environment jsdom
/**
 * O "Fechar o caixa" da Central do dia abre o Fechamento NO DIA que ficou
 * aberto (#856): a Central manda `{ fecharCaixaDia }` no `state` da
 * navegação. Dia já fechado (outra pessoa fechou) cai no caixa normal com um
 * aviso, e o pedido vale uma vez só: voltar pra tela não reabre a janela.
 */
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor } from "@/testes/tela";
import { avisosAtuais, limparAvisos } from "@/lib/avisoQueSome";
import type { MovimentoCaixa } from "@/types/caixa";
import type { FechamentoCaixa } from "@/types/fechamentoCaixa";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    operador: { id: "op", admin: true, permissoes: [] },
    lojaAtual: { id: "l", nome: "Loja" },
  }),
}));
const dados = vi.hoisted(() => ({
  movimentos: [] as unknown[],
  fechamentos: [] as unknown[],
  listarMovimentosCaixa: vi.fn(),
}));
vi.mock("@/lib/caixa", () => ({
  listarMovimentosCaixa: dados.listarMovimentosCaixa,
  buscarCustoDasOrdens: async () => new Map(),
  criarMovimentoCaixa: vi.fn(),
}));
vi.mock("@/lib/categoriasCaixa", () => ({ listarCategoriasCaixa: async () => [] }));
vi.mock("@/lib/fechamentoCaixa", () => ({ listarFechamentosCaixa: async () => dados.fechamentos }));
vi.mock("./FechamentoSection", () => ({
  FechamentoSection: ({ diaInicial }: { diaInicial?: string }) => <p>fechamento no dia {diaInicial ?? "de hoje"}</p>,
}));
vi.mock("./CartaoAReceberSection", () => ({ CartaoAReceberSection: () => null }));

const { CaixaPage } = await import("./CaixaPage");

function mov(id: string, data: Date): MovimentoCaixa {
  return {
    id, loja_id: "l", data: data.toISOString(), ordem_servico_id: null, tipo: "entrada",
    forma_pagamento: "dinheiro", valor: 30, descricao: "Venda", categoria_id: null,
  };
}

function fechamento(data: string): FechamentoCaixa {
  return {
    id: "f", loja_id: "l", data, fundo_troco: 0, saldo_sistema: 0, valor_contado: 0, diferenca: 0,
    totais_por_forma: {}, observacao: null, caixa_movimento_id: null, operador_id: null,
    criado_em: "2026-11-19T21:00:00Z",
  };
}

function Menu() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate("/outra")}>ir pra outra tela</button>
      <button onClick={() => navigate(-1)}>voltar do navegador</button>
    </>
  );
}

function montar(state: unknown) {
  render(
    <MemoryRouter initialEntries={["/", { pathname: "/caixa", state }]} initialIndex={1}>
      <Menu />
      <Routes>
        <Route path="/caixa" element={<CaixaPage />} />
        <Route path="*" element={<p>outra tela</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  limparAvisos();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 20, 10, 0));
  dados.movimentos = [mov("m1", new Date(2026, 10, 19, 15, 0))];
  dados.fechamentos = [];
  dados.listarMovimentosCaixa.mockImplementation(async () => dados.movimentos);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Caixa: o pedido da Central (#856)", () => {
  it("abre a janela do Fechamento no dia pedido, e a página mostra esse dia", async () => {
    montar({ fecharCaixaDia: "2026-11-19" });
    const janela = await screen.findByRole("dialog", { name: "Fechamento do caixa" });
    expect(janela).toHaveTextContent("fechamento no dia 2026-11-19");
    expect(screen.getAllByLabelText("Dia")[0]).toHaveValue("2026-11-19");
  });

  it("dia já fechado: caixa normal, sem janela, com o aviso", async () => {
    dados.fechamentos = [fechamento("2026-11-19")];
    montar({ fecharCaixaDia: "2026-11-19" });
    await screen.findByRole("region", { name: "Saldo do dia" });
    await waitFor(() =>
      expect(avisosAtuais().map((a) => a.texto)).toContain("O caixa de 19/11/2026 já foi fechado."),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Dia")).toHaveValue("2026-11-20");
  });

  it("o botão de sempre (hoje) continua abrindo no dia de hoje", async () => {
    dados.movimentos = [];
    montar(null);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Fechar o caixa de hoje" }));
    expect(await screen.findByRole("dialog", { name: "Fechamento do caixa" })).toHaveTextContent(
      "fechamento no dia de hoje",
    );
  });

  it("depois de fechar a janela do pedido, o \"Ver fechamentos\" abre em hoje (não herda o dia)", async () => {
    montar({ fecharCaixaDia: "2026-11-19" });
    const user = userEvent.setup();
    await screen.findByRole("dialog", { name: "Fechamento do caixa" });
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Ver fechamentos" }));
    expect(await screen.findByRole("dialog", { name: "Fechamento do caixa" })).toHaveTextContent(
      "fechamento no dia de hoje",
    );
  });

  it("a carga falhou: o pedido é esquecido (o Tentar de novo não abre a janela de surpresa)", async () => {
    dados.listarMovimentosCaixa.mockRejectedValueOnce(new Error("sem rede"));
    montar({ fecharCaixaDia: "2026-11-19" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    await screen.findByRole("region", { name: "Saldo do dia" });
    // A janela, se viesse, viria uns renders depois do caixa aparecer.
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("voltar pra tela não reabre a janela", async () => {
    montar({ fecharCaixaDia: "2026-11-19" });
    const user = userEvent.setup();
    await screen.findByRole("dialog", { name: "Fechamento do caixa" });
    await user.click(screen.getByRole("button", { name: "ir pra outra tela" }));
    await screen.findByText("outra tela");
    await user.click(screen.getByRole("button", { name: "voltar do navegador" }));
    await screen.findByRole("region", { name: "Saldo do dia" });
    await waitFor(() => expect(dados.listarMovimentosCaixa).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

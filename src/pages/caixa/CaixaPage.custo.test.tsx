// @vitest-environment jsdom
/**
 * #1327: sem "Ver custo e lucro" o Caixa mostra o dinheiro, mas não o "Ganho do
 * dia" nem a coluna "Sobra", e nem pede o custo ao banco (que recusaria e
 * derrubaria a tela).
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@/testes/tela";
import type { Operador } from "@/types/operador";

let operador: Partial<Operador> = {};
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: { id: "l", nome: "Loja" } }),
}));
const buscarCustoDasOrdens = vi.fn(async () => new Map());
vi.mock("@/lib/caixa", () => ({
  listarMovimentosCaixa: async () => [
    {
      id: "m1", loja_id: "l", data: new Date().toISOString(), ordem_servico_id: null, tipo: "entrada",
      forma_pagamento: "dinheiro", valor: 30, descricao: "Venda", categoria_id: null,
    },
  ],
  buscarCustoDasOrdens,
  criarMovimentoCaixa: vi.fn(),
}));
vi.mock("@/lib/categoriasCaixa", () => ({ listarCategoriasCaixa: async () => [] }));
vi.mock("@/lib/fechamentoCaixa", () => ({ listarFechamentosCaixa: async () => [] }));
vi.mock("./FechamentoSection", () => ({ FechamentoSection: () => null }));
vi.mock("./CartaoAReceberSection", () => ({ CartaoAReceberSection: () => null }));

const { CaixaPage } = await import("./CaixaPage");

const montar = () =>
  render(
    <MemoryRouter>
      <CaixaPage />
    </MemoryRouter>,
  );

beforeEach(() => buscarCustoDasOrdens.mockClear());

describe("CaixaPage — custo e ganho (#1327)", () => {
  it("sem a permissão: sem 'Ganho do dia' e sem 'Sobra', com a frase, e sem pedir o custo", async () => {
    operador = { id: "op", admin: false, permissoes: ["caixa"] };
    montar();
    await screen.findByRole("table");
    expect(screen.queryByText("Ganho do dia")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Sobra" })).toBeNull();
    expect(screen.getByText('O ganho e a sobra aparecem só pra quem tem "Ver custo e lucro".')).toBeTruthy();
    expect(buscarCustoDasOrdens).not.toHaveBeenCalled();
  });

  it("com a permissão: tem os dois", async () => {
    operador = { id: "op", admin: false, permissoes: ["caixa"], permissoes_finas: ["ver_custo"] };
    montar();
    await screen.findByRole("table");
    expect(screen.getAllByText("Ganho do dia").length).toBeGreaterThan(0);
    expect(screen.getByRole("columnheader", { name: "Sobra" })).toBeTruthy();
    expect(buscarCustoDasOrdens).toHaveBeenCalled();
  });
});

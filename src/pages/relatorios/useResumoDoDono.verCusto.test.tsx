// @vitest-environment jsdom
/**
 * #1327: o "Resumo pro dono" de quem não tem "Ver custo e lucro" não busca o
 * custo e não manda o ganho (sem o custo ele sairia inflado).
 */
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const buscarCustoDasOrdens = vi.fn(async () => new Map([["o1", { custo: 40, completo: true }]]));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ lojaAtual: { id: "l", nome: "Loja" } }) }));
vi.mock("@/lib/caixa", () => ({
  buscarCustoDasOrdens: () => buscarCustoDasOrdens(),
  listarMovimentosCaixa: async () => [
    { id: "m", tipo: "entrada", valor: 100, data: new Date().toISOString(), ordem_servico_id: "o1", descricao: "Faturamento", forma_pagamento: "pix" },
  ],
}));
vi.mock("@/lib/contasPagar", () => ({ listarContasPagar: async () => [] }));
vi.mock("@/lib/ordensServico", () => ({ listarOrdens: async () => [] }));

const { useResumoDoDono } = await import("./useResumoDoDono");

it.each([
  [false, 0],
  [true, 1],
])("ver custo = %s: busca o custo %i vez(es), e o ganho segue a permissão", async (verCusto, buscas) => {
  buscarCustoDasOrdens.mockClear();
  const { result } = renderHook(() => useResumoDoDono());
  const texto = await result.current[0].montarTexto({
    modelo: Promise.resolve("Ganho: {lucro}\n"), loja: "Loja", podeVer: () => true, verCusto,
  });
  expect(buscarCustoDasOrdens).toHaveBeenCalledTimes(buscas);
  expect(/ganho|lucro/i.test(texto)).toBe(verCusto);
});

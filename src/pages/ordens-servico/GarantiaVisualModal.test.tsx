// @vitest-environment jsdom
/** O valor cobrado da garantia é o pago já descontada a devolução da correção (#1195). */
import { describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import type { OrdemServico } from "@/types/os";

const listarPagamentosEDevolucoesDaOrdem = vi.hoisted(() => vi.fn());
vi.mock("@/lib/caixa", () => ({
  listarMovimentosCaixaPorOrdem: vi.fn(async () => {
    throw new Error("não devia usar só as entradas");
  }),
  listarPagamentosEDevolucoesDaOrdem,
}));
vi.mock("@/lib/configuracoes", () => ({ buscarConfiguracaoFiscal: async () => null }));
vi.mock("@/lib/clientes", () => ({
  buscarClienteEVeiculoDaOrdem: async () => ({ cliente: null, veiculo: null }),
}));
const montarHtmlGarantiaOS = vi.hoisted(() => vi.fn(() => "<p>garantia</p>"));
vi.mock("@/lib/garantiaDocumento", () => ({ montarHtmlGarantiaOS }));

const { GarantiaVisualModal } = await import("./GarantiaVisualModal");

const ordem = { id: "os1", loja_id: "loja", numero: 30, status: "faturada", tipo: "os" } as unknown as OrdemServico;

describe("GarantiaVisualModal", () => {
  it("mostra o pago menos a devolução da correção", async () => {
    listarPagamentosEDevolucoesDaOrdem.mockResolvedValue([
      { tipo: "entrada", valor: 500 },
      { tipo: "saida", valor: 120.5 },
    ]);
    renderizar(<GarantiaVisualModal ordem={ordem} textoGarantia="t" onFechar={() => {}} />);
    await vi.waitFor(() => expect(montarHtmlGarantiaOS).toHaveBeenCalled());
    expect(montarHtmlGarantiaOS).toHaveBeenCalledWith(expect.objectContaining({ valorCobrado: 379.5 }));
    expect(screen.queryByText(/Erro/)).toBeNull();
  });
});

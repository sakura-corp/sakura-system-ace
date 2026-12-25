// @vitest-environment jsdom
/**
 * #1326: a resposta da venda se perdeu e a pessoa confirma de novo. A tela manda
 * a MESMA chave (o banco recusa a segunda) e, com a recusa, fecha o formulário
 * e diz que a venda já está lá: nada de deixar registrar outra. A regra de não
 * duplicar é do banco (supabase/scripts/testar-criar-ordem.sql).
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { screen } from "@/testes/tela";

const registrarVendaBalcao = vi.fn();
class OrdemJaGravadaError extends Error {}
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: async () => [],
  registrarVendaBalcao: (...a: unknown[]) => registrarVendaBalcao(...a),
  adicionarItensOrdem: vi.fn(),
  atualizarOrdem: vi.fn(),
  concluirOrdem: vi.fn(),
  listarLiberacoes: async () => [],
  criarOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  faturarOrdem: vi.fn(),
  listarTrocasDaOrdem: async () => [],
  buscarSituacaoDaCorrecao: vi.fn(),
  OrdemJaGravadaError,
  VendaSemFaturamentoError: class extends Error {},
}));
vi.mock("./VendaBalcaoForm", () => ({
  VendaBalcaoForm: (props: { onRegistrar: (v: unknown, i: unknown[], p: unknown) => Promise<void> }) => (
    <button type="button" onClick={() => void props.onRegistrar({}, [], {}).catch(() => {})}>
      confirmar de mentira
    </button>
  ),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {}, aoMudarARede: () => () => {} }));
vi.mock("@/lib/clientes", () => ({
  listarClientesParaEscolha: async () => [],
  cadastrarClienteRapido: vi.fn(),
  cadastrarVeiculoRapido: vi.fn(),
}));
vi.mock("@/lib/pecas", () => ({ listarPecasJanela: async () => [] }));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens: async () => new Map() }));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/funcionarios", () => ({ listarFuncionariosPublico: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({ listarJurosParcelas: async () => [], buscarLinkAvaliacao: async () => null }));
vi.mock("@/lib/notasFiscais", () => ({ listarArquivosDasOrdens: async () => [] }));
vi.mock("@/lib/estoque", () => ({ listarSaldos: async () => new Map() }));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: async () => ({}),
  textoDoModelo: () => "",
  registrarMensagemAberta: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador: { id: "op", admin: true, permissoes: [] }, lojaAtual: { id: "loja-a", nome: "Loja A" } }),
}));

const { OrdensServicoPage } = await import("./OrdensServicoPage");

describe("OrdensServicoPage — venda repetida depois de resposta perdida (#1326)", () => {
  it("manda a mesma chave e, recusada, fecha o formulário com o aviso", async () => {
    registrarVendaBalcao
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new OrdemJaGravadaError("A Venda 8 já tinha sido gravada."));
    render(
      <MemoryRouter initialEntries={["/ordens-servico"]}>
        <OrdensServicoPage />
      </MemoryRouter>,
    );
    await userEvent.click((await screen.findAllByRole("button", { name: /Venda de balcão/ }))[0]);
    await userEvent.click(await screen.findByRole("button", { name: "confirmar de mentira" }));
    await userEvent.click(await screen.findByRole("button", { name: "confirmar de mentira" }));

    const chaves = registrarVendaBalcao.mock.calls.map((c) => c[5]);
    expect(chaves).toHaveLength(2);
    expect(chaves[0]).toBeTruthy();
    expect(chaves[1]).toBe(chaves[0]);
    expect(await screen.findByText(/A Venda 8 já tinha sido gravada/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "confirmar de mentira" })).not.toBeInTheDocument();
  });
});

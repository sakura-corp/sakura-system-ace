// @vitest-environment jsdom
/**
 * #1108: a lista de OS mostra o selo de baixo do status: "esperando liberação"
 * (alguém pediu e ninguém liberou) e "liberada" (com o motivo ao passar o
 * mouse). As liberações vêm numa consulta só (`listarLiberacoes`), junto com o
 * resto da carga. Se ela falhar (ou o banco não tiver a tabela, que a lib
 * resolve devolvendo vazio), a lista abre igual, só sem os selos.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@/testes/tela";
import { hojeLocal } from "@/lib/datas";
import type { LiberacaoDaOrdem, OrdemServico } from "@/types/os";

const listarOrdens = vi.fn();
const listarLiberacoes = vi.fn();
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: (...a: unknown[]) => listarOrdens(...a),
  listarLiberacoes: (...a: unknown[]) => listarLiberacoes(...a),
  liberarConferencia: vi.fn(),
  pedirLiberacao: vi.fn(),
  adicionarItensOrdem: vi.fn(),
  atualizarOrdem: vi.fn(),
  concluirOrdem: vi.fn(),
  criarOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  faturarOrdem: vi.fn(),
  registrarVendaBalcao: vi.fn(),
  VendaSemFaturamentoError: class extends Error {},
}));
vi.mock("@/lib/supabase", () => ({ supabase: {}, aoMudarARede: () => () => {} }));
vi.mock("@/lib/clientes", () => ({
  listarClientesParaEscolha: async () => [{ id: "c1", nome: "Maria", telefone: null, veiculos: [] }],
  cadastrarClienteRapido: vi.fn(),
  cadastrarVeiculoRapido: vi.fn(),
}));
vi.mock("@/lib/pecas", () => ({ listarPecasJanela: async () => [] }));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens: async () => new Map() }));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/funcionarios", () => ({ listarFuncionariosPublico: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({ listarJurosParcelas: async () => [] }));
vi.mock("@/lib/notasFiscais", () => ({ listarArquivosDasOrdens: async () => [] }));
vi.mock("@/lib/estoque", () => ({ listarSaldos: async () => new Map() }));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: async () => ({}),
  textoDoModelo: () => "",
  registrarMensagemAberta: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    operador: { id: "op", admin: true, permissoes: [] },
    lojaAtual: { id: "loja-a", nome: "Loja Centro" },
  }),
}));

const { OrdensServicoPage } = await import("./OrdensServicoPage");

const base = {
  loja_id: "loja-a",
  cliente_id: "c1",
  veiculo_id: null,
  data_abertura: `${hojeLocal()}T15:00:00.000Z`,
  status: "em_andamento",
  itens: [],
};
const ordens = [
  {
    ...base, id: "a", numero: 50, cliente: { nome: "Cliente que pediu" },
    liberacao_pedida_em: "2026-12-01T10:00:00.000Z",
  },
  { ...base, id: "b", numero: 51, cliente: { nome: "Cliente liberado" }, liberacao_pedida_em: null },
  { ...base, id: "c", numero: 52, cliente: { nome: "Cliente comum" }, liberacao_pedida_em: null },
] as unknown as OrdemServico[];

const liberacaoDaB: LiberacaoDaOrdem = {
  id: "l1", ordem_id: "b", regra: "km_faltando", motivo: "odômetro quebrado",
  operador_id: "op-2", operador_nome: "Ana", criado_em: "2026-12-02T10:00:00.000Z",
};

function abrirPagina() {
  return render(
    <MemoryRouter>
      <OrdensServicoPage />
    </MemoryRouter>,
  );
}
const linha = async (nome: string) => (await screen.findByText(nome)).closest("li") as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  listarOrdens.mockReset().mockResolvedValue(ordens);
  listarLiberacoes.mockReset().mockResolvedValue(new Map([["b", [liberacaoDaB]]]));
});

describe("OrdensServicoPage — selos de liberação (#1108)", () => {
  it("o selo certo em cada OS, e nenhum na que não tem nada", async () => {
    abrirPagina();
    const pediu = await linha("Cliente que pediu");
    expect(within(pediu).getByText("esperando liberação")).toBeInTheDocument();
    expect(within(pediu).queryByText("liberada")).toBeNull();

    const liberada = await linha("Cliente liberado");
    expect(within(liberada).getByText("liberada")).toBeInTheDocument();
    // O motivo e quem liberou, no texto da linha (a dica do mouse repete isto).
    expect(within(liberada).getByText(/KM de entrada: odômetro quebrado \(por Ana\)/)).toBeInTheDocument();

    const comum = await linha("Cliente comum");
    expect(within(comum).queryByText("liberada")).toBeNull();
    expect(within(comum).queryByText("esperando liberação")).toBeNull();
  });

  it("busca as liberações uma vez só, pra todas as OS mostradas", async () => {
    abrirPagina();
    await linha("Cliente comum");
    expect(listarLiberacoes).toHaveBeenCalledTimes(1);
    expect(listarLiberacoes).toHaveBeenCalledWith(["a", "b", "c"]);
  });

  it("se as liberações não carregarem, a lista abre igual, sem os selos de baixo", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listarLiberacoes.mockRejectedValue(new Error("sem rede"));
    abrirPagina();
    const liberada = await linha("Cliente liberado");
    expect(within(liberada).getByText("Em andamento")).toBeInTheDocument();
    expect(within(liberada).queryByText("liberada")).toBeNull();
  });
});

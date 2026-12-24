// @vitest-environment jsdom
/**
 * #655: peça digitada sem cadastro e sem custo não tem lucro que se possa
 * calcular — a coluna Lucro diz "custo não informado" em vez de inventar
 * um número.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@/testes/tela";
import { TEXTO_CUSTO_NAO_INFORMADO } from "@/schemas/orcamento";
import { hojeLocal } from "@/lib/datas";
import type { OrdemServico } from "@/types/os";

const listarOrdens = vi.fn();
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: (...a: unknown[]) => listarOrdens(...a),
  adicionarItensOrdem: vi.fn(),
  atualizarOrdem: vi.fn(),
  concluirOrdem: vi.fn(),
  criarOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  faturarOrdem: vi.fn(),
  registrarVendaBalcao: vi.fn(),
  VendaSemFaturamentoError: class extends Error {},
}));
// A tela ouve a rede pelo `useConexao` (#1017): o banco de mentira avisa nada.
vi.mock("@/lib/supabase", () => ({ supabase: {}, aoMudarARede: () => () => {} }));
vi.mock("@/lib/clientes", () => ({
  listarClientesParaEscolha: async () => [{ id: "c1", nome: "Maria", telefone: null, veiculos: [] }],
  cadastrarClienteRapido: vi.fn(),
  cadastrarVeiculoRapido: vi.fn(),
}));
vi.mock("@/lib/pecas", () => ({ listarPecasJanela: async () => [] }));
// O custo de cada OS vem pronto do banco (`custo_das_ordens`, #366): a "a" tem
// peça avulsa sem custo (incompleto); a "b" custou 30.
const buscarCustoDasOrdens = vi.fn();
let operador: Record<string, unknown> = {};
vi.mock("@/lib/caixa", () => ({
  buscarCustoDasOrdens: (...a: unknown[]) => buscarCustoDasOrdens(...a),
}));
const custos = () =>
    new Map([
      ["a", { custo: 0, completo: false }],
      ["b", { custo: 30, completo: true }],
    ]);
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/funcionarios", () => ({ listarFuncionariosPublico: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({ listarJurosParcelas: async () => [] }));
vi.mock("@/lib/notasFiscais", () => ({ listarArquivosDasOrdens: async () => [] }));
vi.mock("@/lib/estoque", () => ({
  listarSaldos: async () => new Map(),
}));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: async () => ({}),
  textoDoModelo: () => "",
  registrarMensagemAberta: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    operador,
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
};
const avulsaSemCusto = { id: "i1", tipo: "peca", peca_id: null, descricao: "Palheta", quantidade: 1, preco_unitario: 100, desconto: 0, custo_unitario: null };
const ordens = [
  { ...base, id: "a", numero: 50, cliente: { nome: "Cliente sem custo" }, itens: [avulsaSemCusto] },
  { ...base, id: "b", numero: 51, cliente: { nome: "Cliente com custo" }, itens: [{ ...avulsaSemCusto, id: "i2", custo_unitario: 30 }] },
] as unknown as OrdemServico[];

beforeEach(() => {
  localStorage.clear();
  listarOrdens.mockResolvedValue(ordens);
  buscarCustoDasOrdens.mockReset().mockImplementation(async () => custos());
  operador = { id: "op", admin: true, permissoes: [] };
});

describe("OrdensServicoPage — lucro com custo não informado", () => {
  it("peça avulsa sem custo mostra o texto no lugar do lucro; com custo, o número", async () => {
    render(
      <MemoryRouter>
        <OrdensServicoPage />
      </MemoryRouter>,
    );

    const linhaSemCusto = (await screen.findByText("Cliente sem custo")).closest("li") as HTMLElement;
    expect(within(linhaSemCusto).getByText(TEXTO_CUSTO_NAO_INFORMADO)).toBeInTheDocument();

    const linhaComCusto = screen.getByText("Cliente com custo").closest("li") as HTMLElement;
    expect(within(linhaComCusto).queryByText(TEXTO_CUSTO_NAO_INFORMADO)).not.toBeInTheDocument();
    // 100 de venda − 30 de custo.
    expect(within(linhaComCusto).getAllByText(/70,00/)).toHaveLength(1);
  });
});

// #1327: sem "Ver custo e lucro" a sobra some (com uma frase), e o custo nem é pedido.
describe("OrdensServicoPage — quem não vê custo (#1327)", () => {
  it("não mostra sobra nem 'custo não informado', diz por quê e não pede o custo", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    render(
      <MemoryRouter>
        <OrdensServicoPage />
      </MemoryRouter>,
    );
    const linha = (await screen.findByText("Cliente com custo")).closest("li") as HTMLElement;
    expect(within(linha).queryByText(/sobra/i)).not.toBeInTheDocument();
    expect(within(linha).queryByText(/70,00/)).not.toBeInTheDocument();
    expect(screen.queryByText(TEXTO_CUSTO_NAO_INFORMADO)).not.toBeInTheDocument();
    expect(screen.getByText('A sobra aparece só pra quem tem "Ver custo e lucro".')).toBeInTheDocument();
    expect(buscarCustoDasOrdens).not.toHaveBeenCalled();
  });
});

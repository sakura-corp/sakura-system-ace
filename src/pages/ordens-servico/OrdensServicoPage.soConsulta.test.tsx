// @vitest-environment jsdom
/**
 * "Só consulta" (#1329) na tela das Ordens de Serviço: a lista e a OS continuam
 * à vista; o que grava aparece desligado, com a frase.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import { PodeGravarContext } from "@/hooks/usePodeGravar";
import { TEXTO_SO_CONSULTA, type Operador } from "@/types/operador";

const ORDEM = {
  id: "os-1",
  numero: 148,
  tipo: "ordem_servico",
  status: "em_andamento",
  loja_id: "loja-a",
  cliente_id: "cli-1",
  veiculo_id: null,
  cliente: { nome: "Cliente Exemplo" },
  veiculo: null,
  km_entrada: null,
  observacoes: null,
  vendedor_id: null,
  data_abertura: new Date().toISOString(),
  data_fechamento: null,
  itens: [],
};

vi.mock("@/lib/clientes", () => ({
  listarClientesParaEscolha: async () => [{ id: "cli-1", nome: "Cliente Exemplo", veiculos: [] }],
  cadastrarClienteRapido: vi.fn(),
  cadastrarVeiculoRapido: vi.fn(),
}));
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: async () => [ORDEM],
  adicionarItensOrdem: vi.fn(),
  atualizarOrdem: vi.fn(),
  concluirOrdem: vi.fn(),
  criarOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  faturarOrdem: vi.fn(),
  registrarVendaBalcao: vi.fn(),
  listarOrdensDoVeiculo: async () => [],
  listarLiberacoes: async () => new Map(),
  VendaSemFaturamentoError: class extends Error {},
}));
vi.mock("@/lib/supabase", () => ({ supabase: {}, aoMudarARede: () => () => {} }));
vi.mock("@/lib/pecas", () => ({ listarPecasJanela: async () => [] }));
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

const operador: Partial<Operador> = { id: "op", admin: false, permissoes: ["ordens_servico", "os_faturar"] };
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: { id: "loja-a", nome: "Loja Centro" } }),
}));

const { OrdensServicoPage } = await import("./OrdensServicoPage");

function montar() {
  return renderizar(
    <PodeGravarContext.Provider value={false}>
      <OrdensServicoPage />
    </PodeGravarContext.Provider>,
  ).user;
}

beforeEach(() => localStorage.clear());

describe("OrdensServicoPage — Só consulta", () => {
  it("mostra a lista, com os botões de criar e faturar desligados", async () => {
    montar();
    expect(await screen.findByText("Cliente Exemplo")).toBeInTheDocument();
    for (const nome of [/nova ordem de serviço/i, /venda de balcão/i, /^faturar —/i]) {
      const botao = screen.getByRole("button", { name: nome });
      expect(botao).toBeDisabled();
      expect(botao).toHaveAttribute("title", TEXTO_SO_CONSULTA);
    }
  });

  it("abre a OS pra ver, e o salvar fica desligado", async () => {
    const user = montar();
    await user.click(await screen.findByRole("button", { name: /Cliente Exemplo/ }));
    await user.type(await screen.findByLabelText(/km de entrada/i), "1000");
    const salvar = screen.getByRole("button", { name: "Salvar alterações" });
    expect(salvar).toBeDisabled();
    expect(salvar).toHaveAttribute("title", TEXTO_SO_CONSULTA);
  });
});

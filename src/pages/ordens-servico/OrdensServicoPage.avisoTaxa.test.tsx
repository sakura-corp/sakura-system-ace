// @vitest-environment jsdom
/**
 * #1195 (achado 1 da revisão do zero; decisão da dona em 04/12; parecer de
 * 14/12): a correção paga agora no cartão grava a taxa da maquininha. Se
 * gravar a taxa falhar, a correção continua feita, e a TELA mostra o aviso
 * que `corrigirOrdemFaturada` devolve. Antes ele ficava mudo.
 *
 * O formulário da OS é trocado por um botão que chama a correção direto: o
 * que se testa aqui é só a tela de OS mostrando o aviso.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { screen } from "@/testes/tela";
import { hojeLocal } from "@/lib/datas";
import type { OrdemServico } from "@/types/os";

const listarOrdens = vi.fn();
const corrigirOrdemFaturada = vi.fn();
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: (...a: unknown[]) => listarOrdens(...a),
  corrigirOrdemFaturada: (...a: unknown[]) => corrigirOrdemFaturada(...a),
  adicionarItensOrdem: vi.fn(),
  atualizarOrdem: vi.fn(),
  concluirOrdem: vi.fn(),
  criarOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  faturarOrdem: vi.fn(),
  registrarVendaBalcao: vi.fn(),
  listarTrocasDaOrdem: async () => [],
  buscarSituacaoDaCorrecao: vi.fn(),
  VendaSemFaturamentoError: class extends Error {},
}));
vi.mock("./OrdemServicoForm", () => ({
  OrdemServicoForm: (props: {
    ordemExistente?: OrdemServico;
    onTrocarItensFaturada?: (o: OrdemServico, c: unknown) => Promise<void>;
  }) => (
    <button
      type="button"
      onClick={() =>
        props.onTrocarItensFaturada?.(props.ordemExistente as OrdemServico, {
          acerto: "pago_agora",
          formaPagamento: "cartao_credito",
        })
      }
    >
      corrigir de mentira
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

const faturada = {
  id: "os-1",
  numero: 30,
  loja_id: "loja-a",
  cliente_id: "c1",
  veiculo_id: null,
  data_abertura: `${hojeLocal()}T15:00:00.000Z`,
  data_fechamento: `${hojeLocal()}T16:00:00.000Z`,
  status: "faturada",
  cliente: { nome: "Cliente Exemplo" },
  itens: [],
} as unknown as OrdemServico;

describe("OrdensServicoPage — aviso da taxa na correção (#1195)", () => {
  it("a taxa do cartão não foi guardada: a tela avisa, e a correção continua feita", async () => {
    listarOrdens.mockResolvedValue([faturada]);
    corrigirOrdemFaturada.mockResolvedValue({
      avisoTaxa: "A OS foi corrigida, mas a taxa da maquininha não foi guardada: sem permissão",
    });
    render(
      <MemoryRouter initialEntries={[{ pathname: "/ordens-servico", state: { abrirOrdemId: "os-1" } }]}>
        <OrdensServicoPage />
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "corrigir de mentira" }));

    expect(corrigirOrdemFaturada).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/A OS foi corrigida, mas a taxa da maquininha não foi guardada/),
    ).toBeInTheDocument();
  });
});

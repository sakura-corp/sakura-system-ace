// @vitest-environment jsdom
/**
 * Teste de TELA dos ajustes do Comprar (#1111): a engrenagem que abre os 7
 * números da loja, e o bloco do fornecedor com o prazo cadastrado e o pedido
 * mínimo. As contas são de src/schemas/estoque.ts (testadas lá); aqui se prova
 * o que a pessoa vê.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hojeLocal } from "@/lib/datas";
import { renderizar, screen, waitFor, within } from "@/testes/tela";

const carregarDadosDaSugestao = vi.fn();
vi.mock("@/lib/sugestaoCompra", () => ({
  carregarDadosDaSugestao: (...a: unknown[]) => carregarDadosDaSugestao(...a),
  gerarPedidosDaSugestao: vi.fn(),
}));
const carregarConfiguracaoDaLoja = vi.fn();
const salvarConfiguracaoDaLoja = vi.fn();
vi.mock("@/lib/configuracaoEstoque", () => ({
  carregarConfiguracaoDaLoja: (...a: unknown[]) => carregarConfiguracaoDaLoja(...a),
  salvarConfiguracaoDaLoja: (...a: unknown[]) => salvarConfiguracaoDaLoja(...a),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const { ComprarSection } = await import("./ComprarSection");

const CADASTRO_ANTIGO = "2026-01-01T12:00:00Z";
function diasAtras(n: number): string {
  const [ano, mes, dia] = hojeLocal().split("-").map(Number);
  return new Date(ano, mes - 1, dia - n, 12, 0, 0).toISOString();
}
const venda = (pecaId: string, n: number) => ({
  peca_id: pecaId,
  tipo: "saida",
  motivo: "venda",
  quantidade: 1,
  criado_em: diasAtras(n),
  referencia: null,
});
const peca = (id: string, descricao: string) => ({
  id,
  descricao,
  unidade: "UN",
  estoque_minimo: null,
  ativo: true,
  preco_venda: 100,
  criado_em: CADASTRO_ANTIGO,
});
const cotacao = (pecaId: string) => ({
  peca_id: pecaId,
  fornecedor_id: "f1",
  fornecedor_nome: "Fornecedor A",
  preco: 50,
  criado_em: "2026-11-01T10:00:00Z",
});

// p1 vende todo dia e está quase zerada: entra na sugestão. p2 também vende
// todo dia, tem 18 no saldo: abaixo do quanto ter, mas longe de acabar.
// 90 dias de venda: cobrem as 12 semanas e o mês anterior inteiro em qualquer
// dia do ano. Com 40, a partir de meados do mês o mês anterior ficava com
// dias sem venda, o ritmo caía e o "adiantar" esvaziava conforme a data.
const DIAS_DE_VENDA = 90;
const DADOS = {
  pecas: [peca("p1", "Pastilha"), peca("p2", "Disco de freio")],
  saldos: new Map([["p1", 2], ["p2", 18]]),
  movimentos: [
    ...Array.from({ length: DIAS_DE_VENDA }, (_, i) => venda("p1", i + 1)),
    ...Array.from({ length: DIAS_DE_VENDA }, (_, i) => venda("p2", i + 1)),
  ],
  cotacoes: [cotacao("p1"), cotacao("p2")],
  pedidos: [],
  pedidosParaPrazo: [],
  entradasDePedido: [],
};

function montar() {
  return renderizar(<ComprarSection lojaId="loja-1" operadorId="op-1" onPedidosCriados={vi.fn()} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  carregarDadosDaSugestao.mockResolvedValue(DADOS);
  carregarConfiguracaoDaLoja.mockResolvedValue(null);
  salvarConfiguracaoDaLoja.mockResolvedValue(undefined);
});

describe("ComprarSection — engrenagem", () => {
  it("a engrenagem abre os ajustes e salvar recarrega as quantidades", async () => {
    const { user } = montar();
    await screen.findByRole("region", { name: "Fornecedor A" });
    await user.click(screen.getByRole("button", { name: "Ajustes do Comprar" }));
    const janela = await screen.findByRole("dialog", { name: /ajustes do comprar/i });
    expect(await within(janela).findByLabelText(/^compra a cada/i)).toHaveAttribute("placeholder", "15");
    await user.type(within(janela).getByLabelText(/^compra a cada/i), "30");
    await user.click(within(janela).getByRole("button", { name: /^salvar$/i }));
    await waitFor(() => expect(salvarConfiguracaoDaLoja).toHaveBeenCalledWith("loja-1", expect.objectContaining({ dias_entre_compras: 30 })));
    // Carregou de novo (as quantidades mudam com o número novo) e a janela fechou.
    await waitFor(() => expect(carregarDadosDaSugestao).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("ComprarSection — fornecedor com prazo e pedido mínimo", () => {
  it("prazo digitado no fornecedor: \"entrega em 2 dias\"", async () => {
    carregarDadosDaSugestao.mockResolvedValue({
      ...DADOS,
      fornecedores: new Map([["f1", { prazo_entrega_dias: 2, pedido_minimo: null }]]),
    });
    montar();
    const bloco = await screen.findByRole("region", { name: "Fornecedor A" });
    expect(within(bloco).getByText(/entrega em 2 dias \(do cadastro\)/)).toBeInTheDocument();
    expect(within(bloco).queryByText(/pro pedido mínimo/)).toBeNull();
  });

  it("pedido mínimo maior que o total do bloco: \"faltam R$ … pro pedido mínimo\" e o que dá pra adiantar", async () => {
    carregarDadosDaSugestao.mockResolvedValue({
      ...DADOS,
      fornecedores: new Map([["f1", { prazo_entrega_dias: 2, pedido_minimo: 1500 }]]),
    });
    montar();
    const bloco = await screen.findByRole("region", { name: "Fornecedor A" });
    expect(within(bloco).getByText(/Faltam R\$\s*\d[\d.]*,\d\d pro pedido mínimo/)).toBeInTheDocument();
    expect(within(bloco).getByText(/Dá pra adiantar:.*Disco de freio/)).toBeInTheDocument();
  });

  it("pedido mínimo já atingido: sem aviso", async () => {
    carregarDadosDaSugestao.mockResolvedValue({
      ...DADOS,
      fornecedores: new Map([["f1", { prazo_entrega_dias: null, pedido_minimo: 10 }]]),
    });
    montar();
    const bloco = await screen.findByRole("region", { name: "Fornecedor A" });
    expect(within(bloco).queryByText(/pro pedido mínimo/)).toBeNull();
  });
});

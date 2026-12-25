// @vitest-environment jsdom
/**
 * Teste de TELA do "Dinheiro parado" e do "arrumar antes de confiar" na tela
 * Comprar (#1109). A conta é de src/schemas/estoque.ts (testada lá); aqui se
 * prova o que a pessoa vê: as duas abas, os dois grupos, o "sem custo", o
 * estado vazio, a faixa do cadastro a arrumar e o link pra peça.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hojeLocal } from "@/lib/datas";
import { renderizar, screen, within } from "@/testes/tela";

const carregarDadosDaSugestao = vi.fn();
vi.mock("@/lib/sugestaoCompra", () => ({
  carregarDadosDaSugestao: (...a: unknown[]) => carregarDadosDaSugestao(...a),
  gerarPedidosDaSugestao: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const { ComprarSection } = await import("./ComprarSection");

const CADASTRO_ANTIGO = "2026-01-01T12:00:00Z";
const peca = (id: string, descricao: string) => ({
  id,
  descricao,
  unidade: "UN",
  estoque_minimo: null,
  ativo: true,
  preco_venda: 100,
  criado_em: CADASTRO_ANTIGO,
});

function diaAtras(n: number): string {
  const [ano, mes, dia] = hojeLocal().split("-").map(Number);
  const d = new Date(ano, mes - 1, dia - n, 12, 0, 0);
  const dois = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}
function vendaHa(pecaId: string, n: number) {
  const [a, m, d] = diaAtras(n).split("-").map(Number);
  return { peca_id: pecaId, tipo: "saida", motivo: "venda", quantidade: 1, criado_em: new Date(a, m - 1, d, 12).toISOString(), referencia: null };
}
const cotacao = (pecaId: string) => ({
  peca_id: pecaId,
  fornecedor_id: "f1",
  fornecedor_nome: "Fornecedor A",
  preco: 10,
  criado_em: "2026-11-01T10:00:00Z",
});

// A: parada (100 dias sem sair). B: parada e sem custo. C: sai todo dia e tem
// estoque pra anos (sobrando). D: saldo negativo.
const DADOS = {
  pecas: [peca("pA", "Pneu parado"), peca("pB", "Cabo sem custo"), peca("pC", "Filtro sobrando"), peca("pD", "Peça negativa")],
  saldos: new Map([["pA", 4], ["pB", 3], ["pC", 500], ["pD", -1]]),
  movimentos: Array.from({ length: 40 }, (_, i) => vendaHa("pC", i + 1)),
  cotacoes: [cotacao("pA"), cotacao("pC"), cotacao("pD")],
  pedidos: [],
  pedidosParaPrazo: [],
  entradasDePedido: [],
};
const CUSTOS = new Map<string, number | null>([["pA", 10], ["pB", null], ["pC", 2], ["pD", 5]]);
const ULTIMA_SAIDA = new Map([["pA", diaAtras(100)], ["pC", diaAtras(1)]]);

function montar(extra: Partial<Parameters<typeof ComprarSection>[0]> = {}) {
  return renderizar(
    <ComprarSection lojaId="loja-1" operadorId="op-1" custos={CUSTOS} ultimaSaida={ULTIMA_SAIDA} {...extra} />,
  );
}
const abaParado = () => screen.findByRole("tab", { name: "Dinheiro parado" });

beforeEach(() => {
  vi.clearAllMocks();
  carregarDadosDaSugestao.mockResolvedValue(DADOS);
});

describe("Comprar — aba Dinheiro parado", () => {
  it("a) mostra o total em reais e cada peça no seu grupo", async () => {
    const { user } = montar();
    await user.click(await abaParado());
    expect(screen.getByText("Dinheiro parado", { selector: "p" })).toBeInTheDocument();
    // A (4 x 10 = 40) + C (500 x 2 = 1.000), em 2 peças; a B sem custo fica de fora.
    expect(screen.getByText(/R\$\s*1\.040,00/)).toBeInTheDocument();
    expect(screen.getByText(/em 2 peças/)).toBeInTheDocument();
    expect(screen.getByText("1 peça sem custo não entra no total.")).toBeInTheDocument();

    const parado = screen.getByRole("region", { name: /Sem venda há mais de 90 dias/ });
    expect(within(parado).getByText("Pneu parado")).toBeInTheDocument();
    expect(within(parado).queryByText("Filtro sobrando")).toBeNull();
    expect(within(parado).getByText(/R\$\s*40,00/)).toBeInTheDocument();
    expect(within(parado).getByText(/\d\d\/\d\d\/\d{4}/)).toBeInTheDocument();

    const sobrando = screen.getByRole("region", { name: /Estoque pra mais de 6 meses/ });
    expect(within(sobrando).getByText("Filtro sobrando")).toBeInTheDocument();
    expect(within(sobrando).queryByText("Pneu parado")).toBeNull();
    expect(screen.getByText(/Ideias: não recomprar/)).toBeInTheDocument();
  });

  it("b) a peça sem custo mostra \"sem custo\" no lugar do valor", async () => {
    const { user } = montar();
    await user.click(await abaParado());
    const parado = screen.getByRole("region", { name: /Sem venda há mais de 90 dias/ });
    const linha = within(parado).getByText("Cabo sem custo").closest("tr") as HTMLElement;
    expect(within(linha).getByText("sem custo")).toBeInTheDocument();
    expect(within(linha).getByText("nunca")).toBeInTheDocument();
  });

  it("c) sem nada parado, diz que tudo vendeu", async () => {
    carregarDadosDaSugestao.mockResolvedValue({
      ...DADOS,
      pecas: [peca("pE", "Peça que gira")],
      saldos: new Map([["pE", 5]]),
      movimentos: [],
      cotacoes: [cotacao("pE")],
    });
    const { user } = montar({ custos: new Map([["pE", 3]]), ultimaSaida: new Map([["pE", diaAtras(2)]]) });
    await user.click(await abaParado());
    expect(screen.getByText(/Nenhum dinheiro parado: tudo vendeu nos últimos 90 dias/)).toBeInTheDocument();
  });

  it("e) com abaInicial=\"parado\" abre direto na aba", async () => {
    montar({ abaInicial: "parado" });
    expect(await screen.findByRole("region", { name: /Sem venda há mais de 90 dias/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Dinheiro parado" })).toHaveAttribute("aria-selected", "true");
  });

  it("sem o custo e as vendas da página (carga do Estoque falhou), diz que não sabe em vez de inventar", async () => {
    montar({ abaInicial: "parado", custos: undefined, ultimaSaida: undefined });
    expect(await screen.findByText(/Não deu pra ler o custo e as vendas das peças/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Sem venda há mais de 90 dias/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /com cadastro a arrumar/ })).not.toBeInTheDocument();
  });

  it("a aba Sugestão segue como era e Gerar todos some na outra aba", async () => {
    const { user } = montar();
    expect(await screen.findByRole("tab", { name: "Sugestão" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Nenhuma peça precisa de compra agora.")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Dinheiro parado" }));
    expect(screen.queryByText("Nenhuma peça precisa de compra agora.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Gerar todos" })).toBeNull();
  });
});

describe("Comprar — cadastro a arrumar", () => {
  it("d) a faixa conta as peças, abre a lista e o nome leva ao cadastro", async () => {
    const onAbrirPeca = vi.fn();
    const { user } = montar({ onAbrirPeca });
    // pD (saldo negativo), pB (sem custo e sem cotação): 2 peças distintas.
    const faixa = await screen.findByRole("button", { name: "2 peças com cadastro a arrumar" });
    expect(faixa).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Saldo negativo")).toBeNull();

    await user.click(faixa);
    expect(faixa).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Saldo negativo")).toBeInTheDocument();
    expect(screen.getByText("Sem custo")).toBeInTheDocument();
    expect(screen.getByText("Sem nenhuma cotação")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Peça negativa" }));
    expect(onAbrirPeca).toHaveBeenCalledWith("pD");
  });

  it('sem "Ver custo e lucro": segue o saldo negativo e a cotação, sem dizer "Sem custo" (#1328)', async () => {
    const { user } = montar({ custos: undefined, verCusto: false });
    await user.click(await screen.findByRole("button", { name: "2 peças com cadastro a arrumar" }));
    expect(screen.getByText("Saldo negativo")).toBeInTheDocument();
    expect(screen.getByText("Sem nenhuma cotação")).toBeInTheDocument();
    expect(screen.queryByText("Sem custo")).toBeNull();
    await user.click(await abaParado());
    expect(screen.getByText(/O dinheiro parado aparece só com "Ver custo e lucro"/)).toBeInTheDocument();
  });

  it("a faixa aparece também na aba Dinheiro parado", async () => {
    const { user } = montar();
    await user.click(await abaParado());
    expect(screen.getByRole("button", { name: /com cadastro a arrumar/ })).toBeInTheDocument();
  });

  it("sem nada a arrumar, a faixa não aparece", async () => {
    carregarDadosDaSugestao.mockResolvedValue({
      ...DADOS,
      pecas: [peca("pE", "Peça em dia")],
      saldos: new Map([["pE", 5]]),
      movimentos: [],
      cotacoes: [cotacao("pE")],
    });
    montar({ custos: new Map([["pE", 3]]) });
    await screen.findByRole("tab", { name: "Sugestão" });
    expect(screen.queryByRole("button", { name: /com cadastro a arrumar/ })).toBeNull();
  });
});

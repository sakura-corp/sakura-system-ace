// @vitest-environment jsdom
/**
 * Teste de TELA da tela "Comprar" do Estoque (#1104): as peças em blocos por
 * fornecedor, o "Gerar pedido" de cada bloco (com confirmação), o "Gerar
 * todos", os chips, o "Por quê?" com teclado, a quantidade editada e o erro
 * de leitura. Ficam também os testes que valiam na antiga Sugestão de compra
 * de Fornecedores (#382, #989): troca de loja no meio da carga, erro no meio
 * do gerar, recarga que falha, quantidade inválida.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hojeLocal } from "@/lib/datas";
import { renderizar, screen, waitFor, within } from "@/testes/tela";

const carregarDadosDaSugestao = vi.fn();
const gerarPedidosDaSugestao = vi.fn();
vi.mock("@/lib/sugestaoCompra", () => ({
  carregarDadosDaSugestao: (...a: unknown[]) => carregarDadosDaSugestao(...a),
  gerarPedidosDaSugestao: (...a: unknown[]) => gerarPedidosDaSugestao(...a),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const { ComprarSection } = await import("./ComprarSection");

const CADASTRO_ANTIGO = "2026-01-01T12:00:00Z";
const DADOS = {
  pecas: [
    { id: "p1", descricao: "Pneu 175/70", unidade: "UN", estoque_minimo: 5, ativo: true, preco_venda: 200, criado_em: CADASTRO_ANTIGO },
    { id: "p2", descricao: "Filtro de óleo", unidade: "UN", estoque_minimo: 3, ativo: true, preco_venda: 40, criado_em: CADASTRO_ANTIGO },
    { id: "p3", descricao: "Peça sem cotação", unidade: "UN", estoque_minimo: 2, ativo: true, preco_venda: null, criado_em: CADASTRO_ANTIGO },
  ],
  saldos: new Map([["p1", 1], ["p2", 0], ["p3", 0]]),
  movimentos: [],
  cotacoes: [
    { peca_id: "p1", fornecedor_id: "f1", fornecedor_nome: "Fornecedor A", preco: 100, criado_em: "2026-11-01T10:00:00Z" },
    { peca_id: "p2", fornecedor_id: "f2", fornecedor_nome: "Fornecedor B", preco: 20, criado_em: "2026-11-01T10:00:00Z" },
  ],
  pedidos: [],
  pedidosParaPrazo: [],
  entradasDePedido: [],
};

function diasAtras(n: number): string {
  const [ano, mes, dia] = hojeLocal().split("-").map(Number);
  return new Date(ano, mes - 1, dia - n, 12, 0, 0).toISOString();
}
function saida(pecaId: string, n: number, quantidade = 1) {
  return { peca_id: pecaId, tipo: "saida", motivo: "venda", quantidade, criado_em: diasAtras(n), referencia: null };
}
// p4 vende todo dia (não é pouco histórico), saldo 2, do Fornecedor A.
const PECA_REGULAR = { id: "p4", descricao: "Pastilha regular", unidade: "UN", estoque_minimo: null, ativo: true, preco_venda: 150, criado_em: CADASTRO_ANTIGO };
const DADOS_COM_VENDA = {
  ...DADOS,
  pecas: [...DADOS.pecas, PECA_REGULAR],
  saldos: new Map([...DADOS.saldos, ["p4", 2]]),
  movimentos: Array.from({ length: 40 }, (_, i) => saida("p4", i + 1)),
  cotacoes: [
    ...DADOS.cotacoes,
    { peca_id: "p4", fornecedor_id: "f1", fornecedor_nome: "Fornecedor A", preco: 50, criado_em: "2026-11-01T10:00:00Z" },
  ],
};

const CRIADO = {
  criados: [{ fornecedorNome: "Fornecedor A", numero: 12 }],
  comFalha: null,
  naoTentados: [],
  erro: null,
};

function montar(onPedidosCriados = vi.fn()) {
  return {
    onPedidosCriados,
    ...renderizar(<ComprarSection lojaId="loja-1" operadorId="op-1" onPedidosCriados={onPedidosCriados} />),
  };
}
const bloco = (nome: string) => screen.getByRole("region", { name: nome });

beforeEach(() => {
  vi.clearAllMocks();
  carregarDadosDaSugestao.mockResolvedValue(DADOS);
});

describe("ComprarSection — blocos por fornecedor", () => {
  it("a) as peças aparecem agrupadas por fornecedor, com o total de cada bloco", async () => {
    montar();
    const a = await screen.findByRole("region", { name: "Fornecedor A" });
    expect(within(a).getByText("Pneu 175/70")).toBeInTheDocument();
    expect(within(a).queryByText("Filtro de óleo")).toBeNull();
    // O total do BLOCO fica no cabeçalho dele (a linha da peça tem o seu).
    expect(within(a).getByText(/R\$\s*400,00/, { selector: "header p" })).toBeInTheDocument();
    const b = bloco("Fornecedor B");
    expect(within(b).getByText("Filtro de óleo")).toBeInTheDocument();
    expect(within(b).getByText(/R\$\s*60,00/, { selector: "header p" })).toBeInTheDocument();
    // A peça sem cotação fica no bloco do fim, sem botão de pedido.
    const sem = bloco("Sem fornecedor cotado");
    expect(within(sem).getByText("Peça sem cotação")).toBeInTheDocument();
    expect(within(sem).queryByRole("button", { name: "Gerar pedido" })).toBeNull();
    expect(within(sem).getByRole("button", { name: /Cotar em Fornecedores/ })).toBeInTheDocument();
    // Ordem: A, B, e o sem fornecedor por último.
    const nomes = screen.getAllByRole("region").map((r) => r.querySelector("h2")?.textContent);
    expect(nomes).toEqual(["Fornecedor A", "Fornecedor B", "Sem fornecedor cotado"]);
  });

  it("mostra a data da conta, o prazo e os números do topo", async () => {
    montar();
    await screen.findByRole("region", { name: "Fornecedor A" });
    expect(screen.getByText(/Quem decide é você/)).toBeInTheDocument();
    expect(screen.getByText(/Conta de \d\d\/\d\d\/\d{4}/)).toBeInTheDocument();
    expect(within(bloco("Fornecedor A")).getByText(/entrega em \d+ dias? \(padrão\)/)).toBeInTheDocument();
    expect(screen.getByText("A comprar")).toBeInTheDocument();
    expect(screen.getByText("Zerados que vendem")).toBeInTheDocument();
  });

  it("b) \"Gerar pedido\" de um bloco cria SÓ o pedido daquele fornecedor, depois da confirmação", async () => {
    gerarPedidosDaSugestao.mockResolvedValue(CRIADO);
    const { user, onPedidosCriados } = montar();
    await user.click(
      within(await screen.findByRole("region", { name: "Fornecedor A" })).getByRole("button", { name: "Gerar pedido" }),
    );
    // Nada foi criado ainda: primeiro a pergunta, com o fornecedor e o total.
    expect(gerarPedidosDaSugestao).not.toHaveBeenCalled();
    const janela = await screen.findByRole("dialog");
    expect(janela).toHaveTextContent("Gerar o pedido de Fornecedor A?");
    expect(janela).toHaveTextContent(/1 item/);
    expect(janela).toHaveTextContent(/400,00/);
    await user.click(within(janela).getByRole("button", { name: "Gerar pedido" }));

    await waitFor(() => expect(gerarPedidosDaSugestao).toHaveBeenCalledTimes(1));
    const [grupos, lojaId, operadorId] = gerarPedidosDaSugestao.mock.calls[0];
    expect(grupos).toHaveLength(1);
    expect(grupos[0].fornecedor.nome).toBe("Fornecedor A");
    expect(grupos[0].itens).toEqual([{ peca_id: "p1", descricao: "Pneu 175/70", quantidade: 4, preco: 100, total: 400 }]);
    expect(lojaId).toBe("loja-1");
    expect(operadorId).toBe("op-1");
    expect(await screen.findByText(/Pedido 12 — Fornecedor A/)).toBeInTheDocument();
    expect(onPedidosCriados).toHaveBeenCalled();
    // Recarregou a lista depois de criar.
    expect(carregarDadosDaSugestao).toHaveBeenCalledTimes(2);
  });

  it("b) cancelar a confirmação não cria pedido nenhum", async () => {
    const { user } = montar();
    await user.click(
      within(await screen.findByRole("region", { name: "Fornecedor A" })).getByRole("button", { name: "Gerar pedido" }),
    );
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(gerarPedidosDaSugestao).not.toHaveBeenCalled();
  });

  it("g) \"Gerar todos\" confirma com quantos pedidos e o total, e manda um grupo por fornecedor", async () => {
    gerarPedidosDaSugestao.mockResolvedValue(CRIADO);
    const { user } = montar();
    await user.click(await screen.findByRole("button", { name: "Gerar todos" }));
    const janela = await screen.findByRole("dialog");
    expect(janela).toHaveTextContent(/2 pedidos/);
    expect(janela).toHaveTextContent(/460,00/);
    expect(gerarPedidosDaSugestao).not.toHaveBeenCalled();
    await user.click(within(janela).getByRole("button", { name: /Gerar 2 pedidos/ }));
    await waitFor(() => expect(gerarPedidosDaSugestao).toHaveBeenCalledTimes(1));
    const [grupos] = gerarPedidosDaSugestao.mock.calls[0];
    expect(grupos.map((g: { fornecedor: { nome: string } }) => g.fornecedor.nome)).toEqual([
      "Fornecedor A",
      "Fornecedor B",
    ]);
  });
});

describe("ComprarSection — \"Por quê?\" e quantidade editada", () => {
  it("c) \"Por quê?\" abre com o teclado (Tab até o botão e Enter) e mostra a frase", async () => {
    const { montarSugestaoCompra } = await vi.importActual<typeof import("@/schemas/estoque")>("@/schemas/estoque");
    const linhas = montarSugestaoCompra({ ...DADOS, hoje: hojeLocal() } as never);
    const frase = linhas.find((l) => l.peca_id === "p1")!.explicacao.frase;
    const { user } = montar();
    const botao = await within(await screen.findByRole("region", { name: "Fornecedor A" })).findByRole("button", {
      name: /Por quê\?/,
    });
    expect(botao).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(frase)).toBeNull();
    for (let i = 0; i < 40 && document.activeElement !== botao; i++) await user.tab();
    expect(botao).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(botao).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(frase)).toBeVisible();
    expect(document.getElementById(botao.getAttribute("aria-controls") as string)).toHaveTextContent(frase);
    // O mini gráfico dos últimos 3 meses vem junto, com o resumo em texto.
    expect(screen.getByRole("img", { name: /dias zerado/ })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(botao).toHaveAttribute("aria-expanded", "false");
  });

  it("d) quantidade editada mostra \"você mudou de N pra M\" e vai pro pedido", async () => {
    gerarPedidosDaSugestao.mockResolvedValue(CRIADO);
    const { user } = montar();
    const campo = await screen.findByLabelText("Quantidade de Pneu 175/70");
    expect(screen.queryByText(/você mudou/)).toBeNull();
    await user.clear(campo);
    await user.type(campo, "9");
    expect(screen.getByText("você mudou de 4 pra 9")).toBeInTheDocument();
    const a = bloco("Fornecedor A");
    expect(within(a).getByText(/R\$\s*900,00/, { selector: "header p" })).toBeInTheDocument();
    await user.click(within(a).getByRole("button", { name: "Gerar pedido" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Gerar pedido" }));
    await waitFor(() => expect(gerarPedidosDaSugestao).toHaveBeenCalledTimes(1));
    expect(gerarPedidosDaSugestao.mock.calls[0][0][0].itens).toEqual([
      { peca_id: "p1", descricao: "Pneu 175/70", quantidade: 9, preco: 100, total: 900 },
    ]);
  });

  it("quantidade inválida marca o campo e trava o gerar; 2,5 (litro) vale", async () => {
    const { user } = montar();
    const campo = await screen.findByLabelText("Quantidade de Filtro de óleo");
    await user.clear(campo);
    await user.type(campo, "-1");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/quantidade que não dá pra pedir/i)).toBeInTheDocument();
    expect(within(bloco("Fornecedor B")).getByRole("button", { name: "Gerar pedido" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Gerar todos" })).toBeDisabled();
    await user.clear(campo);
    await user.type(campo, "2,5");
    expect(campo).toHaveAttribute("aria-invalid", "false");
    expect(within(bloco("Fornecedor B")).getByRole("button", { name: "Gerar pedido" })).toBeEnabled();
    expect(bloco("Fornecedor B")).toHaveTextContent(/50,00/);
  });
});

describe("ComprarSection — estados e chips", () => {
  it("e) erro de leitura mostra SÓ o erro: nenhum bloco, chip nem botão de gerar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    carregarDadosDaSugestao.mockRejectedValue(new Error("internet caiu"));
    montar();
    expect(await screen.findByText(/internet caiu/)).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.queryByRole("button", { name: /Gerar/ })).toBeNull();
    expect(screen.queryByText("A comprar")).toBeNull();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });

  it("f) o chip \"Zerados\" mostra só as zeradas; \"Pouco histórico\" só as de pouco histórico", async () => {
    carregarDadosDaSugestao.mockResolvedValue(DADOS_COM_VENDA);
    const { user } = montar();
    await screen.findByText("Pastilha regular");
    expect(screen.getByText("Pneu 175/70")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Zerados/ }));
    expect(screen.getByText("Filtro de óleo")).toBeInTheDocument();
    expect(screen.getByText("Peça sem cotação")).toBeInTheDocument();
    expect(screen.queryByText("Pneu 175/70")).toBeNull();
    expect(screen.queryByText("Pastilha regular")).toBeNull();

    await user.click(screen.getByRole("button", { name: /^Pouco histórico/ }));
    expect(screen.getByText("Pneu 175/70")).toBeInTheDocument();
    expect(screen.queryByText("Pastilha regular")).toBeNull();

    await user.click(screen.getByRole("button", { name: /^Todos/ }));
    expect(screen.getByText("Pastilha regular")).toBeInTheDocument();
  });

  it("lista vazia diz que nenhuma peça precisa de compra", async () => {
    carregarDadosDaSugestao.mockResolvedValue({ ...DADOS, pecas: [] });
    montar();
    expect(await screen.findByText("Nenhuma peça precisa de compra agora.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gerar todos" })).toBeNull();
  });

  it("enquanto carrega, mostra o esqueleto (aria-busy)", () => {
    carregarDadosDaSugestao.mockReturnValue(new Promise(() => {}));
    const { container } = montar();
    expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
  });

  it("\"Zerado e vendendo\" ganha o selo com a palavra, e vem primeiro no bloco", async () => {
    carregarDadosDaSugestao.mockResolvedValue({
      ...DADOS_COM_VENDA,
      saldos: new Map([["p1", 1], ["p2", 0], ["p3", 0], ["p4", 0]]),
    });
    montar();
    const a = await screen.findByRole("region", { name: "Fornecedor A" });
    const selo = within(a).getByText("Zerado");
    expect(selo.closest("[data-selo]")).not.toBeNull();
    const linhas = within(a).getAllByRole("row");
    expect(linhas[1]).toHaveTextContent("Pastilha regular");
  });

  it("peça NOVA que vendeu e está zerada também ganha o selo, conta no topo e vem primeiro (revisão final)", async () => {
    // Cadastrada há 10 dias: pouco histórico, então o ritmo da conta é 0 —
    // mas ela vendeu e está zerada, e a conta a põe no grupo das zeradas.
    const NOVA = { id: "p5", descricao: "Peça nova zerada", unidade: "UN", estoque_minimo: 4, ativo: true, preco_venda: 10, criado_em: diasAtras(10) };
    carregarDadosDaSugestao.mockResolvedValue({
      ...DADOS,
      pecas: [...DADOS.pecas, NOVA],
      saldos: new Map([...DADOS.saldos, ["p5", 0]]),
      movimentos: [saida("p5", 3, 2)],
      cotacoes: [
        ...DADOS.cotacoes,
        { peca_id: "p5", fornecedor_id: "f1", fornecedor_nome: "Fornecedor A", preco: 5, criado_em: "2026-11-01T10:00:00Z" },
      ],
    });
    montar();
    const a = await screen.findByRole("region", { name: "Fornecedor A" });
    expect(within(a).getByText("Zerado")).toBeInTheDocument();
    expect(within(a).getAllByRole("row")[1]).toHaveTextContent("Peça nova zerada");
    expect(screen.getByText("Zerados que vendem").parentElement?.parentElement).toHaveTextContent(/Zerados que vendem\s*1/);
  });
});

describe("ComprarSection — o gerar com erro e a troca de loja (#382, #989)", () => {
  it("se um pedido falhar, mostra os criados, o que falhou e os não tentados, e recarrega sem duplicar", async () => {
    gerarPedidosDaSugestao.mockResolvedValue({
      criados: [{ fornecedorNome: "Fornecedor A", numero: 12 }],
      comFalha: { fornecedorNome: "Fornecedor B" },
      naoTentados: [{ fornecedorNome: "Fornecedor C" }],
      erro: "rede caiu",
    });
    const { user, onPedidosCriados } = montar();
    await user.click(await screen.findByRole("button", { name: "Gerar todos" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /Gerar 2 pedidos/ }));
    expect(await screen.findByText(/Pedido 12 — Fornecedor A/)).toBeInTheDocument();
    expect(screen.getByText(/Fornecedor B: deu erro, e o pedido pode ter ficado gravado/)).toBeInTheDocument();
    expect(screen.getByText(/Não foram tentados: Fornecedor C/)).toBeInTheDocument();
    expect(screen.getByText(/rede caiu/)).toBeInTheDocument();
    expect(onPedidosCriados).toHaveBeenCalled();
    await waitFor(() => expect(carregarDadosDaSugestao).toHaveBeenCalledTimes(2));
  });

  it("enquanto recarrega depois de criar, não há botão de gerar pra clicar de novo (senão cria em dobro)", async () => {
    gerarPedidosDaSugestao.mockResolvedValue(CRIADO);
    const { user } = montar();
    const gerar = within(await screen.findByRole("region", { name: "Fornecedor A" })).getByRole("button", {
      name: "Gerar pedido",
    });
    let soltar: (v: unknown) => void = () => {};
    carregarDadosDaSugestao.mockReturnValueOnce(new Promise((r) => (soltar = r)));
    await user.click(gerar);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Gerar pedido" }));
    await waitFor(() => expect(carregarDadosDaSugestao).toHaveBeenCalledTimes(2));
    // Ou some (esqueleto) ou fica desligado: nunca clicável durante a recarga.
    for (const b of screen.queryAllByRole("button", { name: /^Gerar/ })) expect(b).toBeDisabled();
    soltar(DADOS);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Gerar pedido" })[0]).toBeEnabled());
    expect(gerarPedidosDaSugestao).toHaveBeenCalledTimes(1);
  });

  it("se a recarga depois do gerar falhar, a lista velha sai da tela e há \"Tentar de novo\"", async () => {
    gerarPedidosDaSugestao.mockResolvedValue(CRIADO);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = montar();
    await user.click(
      within(await screen.findByRole("region", { name: "Fornecedor A" })).getByRole("button", { name: "Gerar pedido" }),
    );
    carregarDadosDaSugestao.mockRejectedValueOnce(new Error("internet caiu"));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Gerar pedido" }));
    expect(await screen.findByText(/Pedido 12 — Fornecedor A/)).toBeInTheDocument();
    expect(screen.getByText(/internet caiu/)).toBeInTheDocument();
    expect(screen.queryByText("Pneu 175/70")).toBeNull();
    expect(screen.queryByRole("button", { name: /Gerar/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Pneu 175/70")).toBeInTheDocument();
    expect(within(bloco("Fornecedor A")).getByRole("button", { name: "Gerar pedido" })).toBeEnabled();
  });

  it("trocar de loja no meio da carga: a resposta da loja antiga não toma o lugar da nova", async () => {
    let soltarAntiga: (v: unknown) => void = () => {};
    carregarDadosDaSugestao
      .mockReturnValueOnce(new Promise((r) => (soltarAntiga = r)))
      .mockResolvedValueOnce({ ...DADOS, pecas: [DADOS.pecas[1]] });
    const { rerender } = montar();
    rerender(<ComprarSection lojaId="loja-2" operadorId="op-1" onPedidosCriados={vi.fn()} />);
    expect(await screen.findByText("Filtro de óleo")).toBeInTheDocument();
    soltarAntiga(DADOS);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Pneu 175/70")).toBeNull();
  });

  it("trocar de loja durante o gerar fecha a confirmação e não mostra o resultado da loja antiga", async () => {
    let soltar: (v: unknown) => void = () => {};
    gerarPedidosDaSugestao.mockReturnValueOnce(new Promise((r) => (soltar = r)));
    const { user, rerender } = montar();
    await user.click(
      within(await screen.findByRole("region", { name: "Fornecedor A" })).getByRole("button", { name: "Gerar pedido" }),
    );
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Gerar pedido" }));
    rerender(<ComprarSection lojaId="loja-2" operadorId="op-1" onPedidosCriados={vi.fn()} />);
    expect(await screen.findByText("Pneu 175/70")).toBeInTheDocument();
    soltar(CRIADO);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/Pedido 12/)).toBeNull();
  });
});

// ---------------------------------------------------------------- #1110
// As abas Sugestão e Preços, o terceiro número da faixa e o chip "Pneus por medida".
// A conta está em src/schemas/estoque.ts (testada lá); aqui se confere o que a tela mostra.
const peca = (id: string, descricao: string, extra: Record<string, unknown> = {}) => ({
  id,
  descricao,
  unidade: "UN",
  estoque_minimo: null,
  ativo: true,
  preco_venda: 100,
  criado_em: CADASTRO_ANTIGO,
  ...extra,
});
const cotacao = (peca_id: string, fornecedor_id: string, nome: string, preco: number, criado_em: string) => ({
  peca_id,
  fornecedor_id,
  fornecedor_nome: nome,
  preco,
  criado_em,
  fornecedor_ativo: true,
});

const DADOS_PRECOS = {
  ...DADOS,
  pecas: [
    peca("a1", "Pneu subiu 20", { preco_venda: 200 }),
    peca("a2", "Filtro subiu 9", { preco_venda: 100 }),
    peca("m1", "Pastilha margem baixa", { preco_venda: 100 }),
    peca("m2", "Peça no prejuízo", { preco_venda: 50 }),
  ],
  saldos: new Map([["a1", 10], ["a2", 10], ["m1", 10], ["m2", 10]]),
  cotacoes: [
    cotacao("a1", "f1", "Fornecedor A", 100, "2026-10-01T10:00:00Z"),
    cotacao("a1", "f1", "Fornecedor A", 120, "2026-11-01T10:00:00Z"),
    cotacao("a1", "f2", "Fornecedor B", 110, "2026-11-02T10:00:00Z"),
    cotacao("a2", "f2", "Fornecedor B", 20, "2026-10-01T10:00:00Z"),
    cotacao("a2", "f2", "Fornecedor B", 21.8, "2026-11-01T10:00:00Z"),
    cotacao("m1", "f1", "Fornecedor A", 95, "2026-11-01T10:00:00Z"),
    cotacao("m2", "f2", "Fornecedor B", 60, "2026-11-01T10:00:00Z"),
  ],
};

describe("ComprarSection — as abas Sugestão e Preços (#1110)", () => {
  it("abre na aba Sugestão, com o painel ligado à aba", async () => {
    montar();
    const sugestao = await screen.findByRole("tab", { name: "Sugestão" });
    expect(sugestao).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Preços" })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", sugestao.id);
    expect(screen.queryByRole("heading", { name: "Subiu de preço" })).toBeNull();
  });

  it("as setas do teclado trocam de aba", async () => {
    const { user } = montar();
    const sugestao = await screen.findByRole("tab", { name: "Sugestão" });
    sugestao.focus();
    await user.keyboard("{ArrowRight}");
    const precos = screen.getByRole("tab", { name: "Preços" });
    expect(precos).toHaveAttribute("aria-selected", "true");
    expect(precos).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Subiu de preço" })).toBeInTheDocument();
    expect(screen.queryByText("A comprar")).toBeNull();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Sugestão" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("A comprar")).toBeInTheDocument();
  });

  it("Preços: a peça com cotação 20% acima aparece em \"Subiu de preço\" com antes, agora e diferença; 9% não", async () => {
    carregarDadosDaSugestao.mockResolvedValue(DADOS_PRECOS);
    const { user } = montar();
    await user.click(await screen.findByRole("tab", { name: "Preços" }));
    const grupo = screen.getByRole("region", { name: "Subiu de preço" });
    const linha = within(grupo).getByText("Pneu subiu 20").closest("tr")!;
    expect(linha).toHaveTextContent("Fornecedor A");
    expect(linha).toHaveTextContent(/R\$\s*100,00/);
    expect(linha).toHaveTextContent(/R\$\s*120,00/);
    expect(linha).toHaveTextContent(/\+R\$\s*20,00 \(\+20,0%\)/);
    // O mais barato de outro fornecedor vem numa linha pequena embaixo.
    expect(linha).toHaveTextContent(/Fornecedor B cobra R\$\s*110,00/);
    expect(within(grupo).queryByText("Filtro subiu 9")).toBeNull();
    expect(screen.getByText(/Só aviso: nenhum preço muda sozinho/)).toBeInTheDocument();
    // Nesta aba não há botão de pedido.
    expect(screen.queryByRole("button", { name: /Gerar/ })).toBeNull();
  });

  it("Preços: margem negativa leva o selo \"Negativa\"; margem baixa mas positiva, não", async () => {
    carregarDadosDaSugestao.mockResolvedValue(DADOS_PRECOS);
    const { user } = montar();
    await user.click(await screen.findByRole("tab", { name: "Preços" }));
    const grupo = screen.getByRole("region", { name: "Margem baixa" });
    const negativa = within(grupo).getByText("Peça no prejuízo").closest("tr")!;
    expect(within(negativa as HTMLElement).getByText("Negativa").closest("[data-selo]")).not.toBeNull();
    expect(negativa).toHaveTextContent(/-20,0%/);
    const baixa = within(grupo).getByText("Pastilha margem baixa").closest("tr")!;
    expect(baixa).toHaveTextContent(/5,0%/);
    expect(within(baixa as HTMLElement).queryByText("Negativa")).toBeNull();
    // A que tem margem boa fica de fora.
    expect(within(grupo).queryByText("Pneu subiu 20")).toBeNull();
  });

  it("Preços: grupo vazio diz em uma frase que nada passou do limite", async () => {
    carregarDadosDaSugestao.mockResolvedValue(DADOS);
    const { user } = montar();
    await user.click(await screen.findByRole("tab", { name: "Preços" }));
    expect(screen.getByText("Nenhuma peça subiu 10% ou mais na última cotação.")).toBeInTheDocument();
    expect(screen.getByText("Nenhuma peça com margem abaixo de 10%.")).toBeInTheDocument();
  });
});

describe("ComprarSection — a venda perdida na faixa (#1110)", () => {
  // Hoje fixo em 15/12/2026: o mês passado é novembro. A peça vendeu 1 por dia
  // de 1 a 10/11 e está zerada desde então: 20 dias zerada em novembro.
  const VENDEU_E_ZEROU = {
    ...DADOS,
    pecas: [peca("z1", "Pneu que acabou", { preco_venda: 300 })],
    saldos: new Map([["z1", 0]]),
    movimentos: Array.from({ length: 10 }, (_, i) => ({
      peca_id: "z1",
      tipo: "saida",
      motivo: "venda",
      quantidade: 1,
      criado_em: `2026-11-${String(i + 1).padStart(2, "0")}T15:00:00Z`,
      referencia: null,
    })),
    cotacoes: [cotacao("z1", "f1", "Fornecedor A", 200, "2026-10-01T10:00:00Z")],
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T15:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("a faixa mostra a venda perdida somada, o mês e quantas peças; o \"Por quê?\" diz \"estimo\"", async () => {
    const { montarSugestaoCompra, somarVendaPerdida } = await vi.importActual<typeof import("@/schemas/estoque")>(
      "@/schemas/estoque",
    );
    const soma = somarVendaPerdida(montarSugestaoCompra({ ...VENDEU_E_ZEROU, hoje: hojeLocal() } as never));
    expect(soma.valor).toBeGreaterThan(0);
    carregarDadosDaSugestao.mockResolvedValue(VENDEU_E_ZEROU);
    const { user } = montar();
    const titulo = await screen.findByText("Venda perdida (estimo)");
    const cartao = titulo.closest("[data-cartao-numero]") as HTMLElement;
    // O espaço do "R$ 2.000,00" é o inseparável: troca pelo comum dos dois lados.
    expect(cartao.textContent?.replace(/\s/g, " ")).toContain(
      soma.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " "),
    );
    expect(cartao).toHaveTextContent(/1 peça em novembro/);
    await user.click(screen.getByRole("button", { name: "Por quê? Pneu que acabou" }));
    expect(screen.getByText(/e estimo 20 vendas perdidas/)).toBeInTheDocument();
  });

  it("peça sem custo entra só na quantidade: a faixa avisa \"sem custo\"", async () => {
    carregarDadosDaSugestao.mockResolvedValue({ ...VENDEU_E_ZEROU, cotacoes: [] });
    montar();
    const cartao = (await screen.findByText("Venda perdida (estimo)")).closest("[data-cartao-numero]");
    // Sem custo o R$ fica zero: a quantidade tem que aparecer, senão "R$ 0,00" lê como "não perdeu nada".
    expect(cartao).toHaveTextContent(/estimo 20 vendas/);
    expect(cartao).toHaveTextContent(/1 sem custo, fora do R\$/);
  });

  it("sem venda perdida, a faixa mostra R$ 0,00", async () => {
    montar();
    const cartao = (await screen.findByText("Venda perdida (estimo)")).closest("[data-cartao-numero]");
    expect(cartao).toHaveTextContent(/R\$\s*0,00/);
    expect(cartao).not.toHaveTextContent(/sem custo/);
  });
});

describe("ComprarSection — o chip \"Pneus por medida\" (#1110)", () => {
  const DADOS_MEDIDA = {
    ...DADOS,
    pecas: [
      peca("n1", "Pneu 205/55 R16 Marca X", { medida: "205/55 R16", marca: "Marca X", estoque_minimo: 10 }),
      peca("n2", "Pneu 205/55 R16 Marca Y", { medida: "205/55R16", marca: "Marca Y" }),
      peca("n3", "Pneu 175/70 R14", { medida: "175/70 R14", marca: "Marca Z" }),
      peca("n4", "Filtro sem medida"),
    ],
    saldos: new Map([["n1", 3], ["n2", 5], ["n3", 1], ["n4", 1]]),
    cotacoes: [cotacao("n1", "f1", "Fornecedor A", 100, "2026-11-01T10:00:00Z")],
  };

  it("sem peça com medida, o chip não aparece", async () => {
    montar();
    await screen.findByRole("region", { name: "Fornecedor A" });
    expect(screen.queryByRole("button", { name: /Pneus por medida/ })).toBeNull();
  });

  it("duas marcas da mesma medida ficam juntas, com o total que tem; a Sugestão por fornecedor sai", async () => {
    carregarDadosDaSugestao.mockResolvedValue(DADOS_MEDIDA);
    const { user } = montar();
    await user.click(await screen.findByRole("button", { name: "Pneus por medida (1)" }));
    const grupo = screen.getByRole("region", { name: "205/55 R16" });
    expect(within(grupo).getByText("Marca X")).toBeInTheDocument();
    expect(within(grupo).getByText("Marca Y")).toBeInTheDocument();
    expect(within(grupo).queryByText(/Marca Z/)).toBeNull();
    expect(grupo.querySelector("header")).toHaveTextContent(/tem 8/);
    expect(grupo.querySelector("header")).toHaveTextContent(/por semana/);
    // Medida parada e sem compra (a 175/70) não diz nada: fica de fora.
    expect(screen.queryByRole("region", { name: "175/70 R14" })).toBeNull();
    // Comprar é o que a Sugestão tem pra Marca X (estoque 3, mínimo 10): só leitura.
    expect(within(grupo).getByText("Marca X").closest("tr")).toHaveTextContent(/Pneu 205\/55 R16 Marca X\s*3\s*[\d,]+\s*7$/);
    expect(screen.queryByRole("region", { name: "Fornecedor A" })).toBeNull();
    // Só leitura: o gerar pedido continua nos blocos por fornecedor.
    expect(within(grupo).queryByRole("textbox")).toBeNull();
    expect(within(grupo).queryByRole("button", { name: /Gerar/ })).toBeNull();
    // Voltando pra outro chip, voltam os blocos por fornecedor.
    await user.click(screen.getByRole("button", { name: /^Todos/ }));
    expect(screen.getByRole("region", { name: "Fornecedor A" })).toBeInTheDocument();
  });
});

// @vitest-environment jsdom
/**
 * Teste de TELA da Sugestão de compra (#382, FN-07): a tabela, a quantidade
 * editável (o total da linha acompanha), o aviso de peça sem fornecedor e o
 * "Gerar pedidos" com confirmação na tela (sem window.confirm).
 * Na #1102: a frase de cada linha (texto à vista, nunca dica de passar o
 * mouse), a marca "Pouco histórico" e o aviso de venda grande.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hojeLocal } from "@/lib/datas";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { LinhaSugestaoCompra } from "@/schemas/estoque";

const carregarDadosDaSugestao = vi.fn();
const gerarPedidosDaSugestao = vi.fn();
vi.mock("@/lib/sugestaoCompra", () => ({
  carregarDadosDaSugestao: (...a: unknown[]) => carregarDadosDaSugestao(...a),
  gerarPedidosDaSugestao: (...a: unknown[]) => gerarPedidosDaSugestao(...a),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

// A conta real roda em quase todos os testes. Nos de "o que a tela desenha"
// dá pra trocar o resultado por linhas fixas (`linhasFalsas`), pra o teste não
// depender das palavras nem dos números que a conta escolhe.
const linhasFalsas = vi.hoisted(() => ({ valor: null as unknown[] | null }));
vi.mock("@/schemas/estoque", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/schemas/estoque")>();
  return {
    ...real,
    montarSugestaoCompra: (...a: Parameters<typeof real.montarSugestaoCompra>) =>
      linhasFalsas.valor ?? real.montarSugestaoCompra(...a),
  };
});

const { SugestaoCompraSection } = await import("./SugestaoCompraSection");

// Sem movimento: as três entram só pelo mínimo (e valem como "pouco histórico",
// já que não saiu nada nas 12 semanas). Quantidade = mínimo - saldo.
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

/** O meio-dia de `n` dias atrás, em ISO (meio-dia: longe da virada do dia em qualquer fuso). */
function diasAtras(n: number): string {
  const [ano, mes, dia] = hojeLocal().split("-").map(Number);
  return new Date(ano, mes - 1, dia - n, 12, 0, 0).toISOString();
}
function saida(pecaId: string, n: number, quantidade = 1) {
  return { peca_id: pecaId, tipo: "saida", motivo: "venda", quantidade, criado_em: diasAtras(n), referencia: null };
}

// Peças que vendem de verdade, pra a conta real ter o que explicar.
const PECA_REGULAR = { id: "p4", descricao: "Pastilha regular", unidade: "UN", estoque_minimo: null, ativo: true, preco_venda: 150, criado_em: CADASTRO_ANTIGO };
const PECA_GRANDE = { id: "p5", descricao: "Correia com venda grande", unidade: "UN", estoque_minimo: null, ativo: true, preco_venda: 160, criado_em: CADASTRO_ANTIGO };
// p4: 1 por dia nos últimos 40 dias, saldo 2. p5: 1 por semana e 12 de uma vez há 20 dias, saldo 1.
const DADOS_COM_VENDA = {
  ...DADOS,
  pecas: [...DADOS.pecas, PECA_REGULAR, PECA_GRANDE],
  saldos: new Map([...DADOS.saldos, ["p4", 2], ["p5", 1]]),
  movimentos: [
    ...Array.from({ length: 40 }, (_, i) => saida("p4", i + 1)),
    ...Array.from({ length: 12 }, (_, i) => saida("p5", 3 + 7 * i)),
    saida("p5", 20, 12),
  ],
};

function montar(onPedidosCriados = vi.fn()) {
  return {
    onPedidosCriados,
    ...renderizar(
      <SugestaoCompraSection lojaId="loja-1" operadorId="op-1" onPedidosCriados={onPedidosCriados} />,
    ),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  linhasFalsas.valor = null;
  carregarDadosDaSugestao.mockResolvedValue(DADOS);
});

describe("SugestaoCompraSection", () => {
  it("mostra o critério com o N dos dias e uma linha por peça", async () => {
    montar();
    expect(await screen.findByText("Pneu 175/70")).toBeInTheDocument();
    // O parágrafo do topo explica a regra nova (#1102): as 12 semanas e o mês
    // passado, só os dias com estoque, o prazo do fornecedor, e que é sugestão.
    const topo = screen.getByText(/ritmo de venda é o maior entre o mês passado e as últimas 12 semanas/i);
    expect(topo.textContent).toMatch(/só os dias em que a peça tinha estoque/);
    expect(topo.textContent).toMatch(/prazo do fornecedor mais 15 dias de cobertura/);
    expect(topo.textContent).toMatch(/quem decide é você/);
    expect(screen.getByText("Filtro de óleo")).toBeInTheDocument();
    expect(screen.getAllByText("Sem cotação").length).toBe(1);
    expect(screen.getByLabelText("Quantidade de Pneu 175/70")).toHaveValue("4");
  });

  it("editar a quantidade recalcula o total da linha", async () => {
    const { user } = montar();
    const campo = await screen.findByLabelText("Quantidade de Pneu 175/70");
    const linha = screen.getByText("Pneu 175/70").closest("tr") as HTMLElement;
    expect(linha.textContent).toContain("400,00");
    await user.clear(campo);
    await user.type(campo, "7");
    expect(within(linha).getByText(/700,00/)).toBeInTheDocument();
  });

  it("lista vazia diz que nenhuma peça precisa de compra", async () => {
    carregarDadosDaSugestao.mockResolvedValue({ ...DADOS, pecas: [] });
    montar();
    expect(await screen.findByText("Nenhuma peça precisa de compra agora.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gerar pedidos" })).toBeDisabled();
  });

  it("avisa das peças que ficam de fora por falta de fornecedor", async () => {
    montar();
    expect(await screen.findByText(/1 peça fica fora dos pedidos/i)).toBeInTheDocument();
  });

  it("Gerar pedidos pede confirmação e cria um pedido por fornecedor, sem a peça sem fornecedor", async () => {
    gerarPedidosDaSugestao.mockResolvedValue({
      criados: [
        { fornecedorNome: "Fornecedor A", numero: 12 },
        { fornecedorNome: "Fornecedor B", numero: 13 },
      ],
      comFalha: null,
      naoTentados: [],
      erro: null,
    });
    const confirmar = vi.spyOn(window, "confirm");
    const { user, onPedidosCriados } = montar();
    await user.click(await screen.findByRole("button", { name: "Gerar pedidos" }));

    // Nada foi criado ainda: primeiro a pergunta, na própria tela.
    expect(gerarPedidosDaSugestao).not.toHaveBeenCalled();
    const dialogo = await screen.findByRole("dialog");
    expect(dialogo.textContent).toContain("Vai criar 2 pedidos");
    expect(dialogo.textContent).toContain("Fornecedor A (1 item, R$");
    await user.click(within(dialogo).getByRole("button", { name: "Criar" }));

    await waitFor(() => expect(gerarPedidosDaSugestao).toHaveBeenCalledTimes(1));
    const [grupos, lojaId, operadorId] = gerarPedidosDaSugestao.mock.calls[0];
    expect(grupos.map((g: { fornecedor: { nome: string } }) => g.fornecedor.nome)).toEqual([
      "Fornecedor A",
      "Fornecedor B",
    ]);
    expect(grupos[0].itens).toEqual([
      { peca_id: "p1", descricao: "Pneu 175/70", quantidade: 4, preco: 100, total: 400 },
    ]);
    expect(lojaId).toBe("loja-1");
    expect(operadorId).toBe("op-1");
    expect(await screen.findByText(/Pedido 12 — Fornecedor A/)).toBeInTheDocument();
    expect(onPedidosCriados).toHaveBeenCalled();
    expect(confirmar).not.toHaveBeenCalled();
    // Recarregou a sugestão depois de criar.
    expect(carregarDadosDaSugestao).toHaveBeenCalledTimes(2);
  });

  it("se um pedido falhar, mostra os criados, o que falhou (pode ter ficado gravado) e os não tentados", async () => {
    gerarPedidosDaSugestao.mockResolvedValue({
      criados: [{ fornecedorNome: "Fornecedor A", numero: 12 }],
      comFalha: { fornecedorNome: "Fornecedor B" },
      naoTentados: [{ fornecedorNome: "Fornecedor C" }],
      erro: "rede caiu",
    });
    const { user } = montar();
    await user.click(await screen.findByRole("button", { name: "Gerar pedidos" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Criar" }));
    expect(await screen.findByText(/Pedido 12 — Fornecedor A/)).toBeInTheDocument();
    expect(screen.getByText(/Fornecedor B: deu erro, e o pedido pode ter ficado gravado/)).toBeInTheDocument();
    expect(screen.getByText(/Não foram tentados: Fornecedor C/)).toBeInTheDocument();
    expect(screen.getByText(/rede caiu/)).toBeInTheDocument();
  });

  it("falha sem nenhum criado também recarrega a sugestão e a aba de pedidos (o pedido pode ter sido gravado)", async () => {
    gerarPedidosDaSugestao.mockResolvedValue({
      criados: [],
      comFalha: { fornecedorNome: "Fornecedor A" },
      naoTentados: [],
      erro: "rede caiu",
    });
    const { user, onPedidosCriados } = montar();
    await user.click(await screen.findByRole("button", { name: "Gerar pedidos" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Criar" }));
    await waitFor(() => expect(carregarDadosDaSugestao).toHaveBeenCalledTimes(2));
    expect(onPedidosCriados).toHaveBeenCalled();
  });

  it("enquanto recarrega depois de criar, o \"Gerar pedidos\" fica travado (senão cria de novo)", async () => {
    gerarPedidosDaSugestao.mockResolvedValue({
      criados: [{ fornecedorNome: "Fornecedor A", numero: 12 }],
      comFalha: null,
      naoTentados: [],
      erro: null,
    });
    const { user } = montar();
    const gerar = await screen.findByRole("button", { name: "Gerar pedidos" });
    let soltar: (v: unknown) => void = () => {};
    carregarDadosDaSugestao.mockReturnValueOnce(new Promise((r) => (soltar = r)));
    await user.click(gerar);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Criar" }));
    await waitFor(() => expect(carregarDadosDaSugestao).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Gerar pedidos" })).toBeDisabled();
    soltar(DADOS);
    await waitFor(() => expect(screen.getByRole("button", { name: "Gerar pedidos" })).toBeEnabled());
  });

  it("quantidade inválida marca o campo e trava o Gerar pedidos; 2,5 (litro) vale", async () => {
    const { user } = montar();
    const campo = await screen.findByLabelText("Quantidade de Filtro de óleo");
    await user.clear(campo);
    await user.type(campo, "-1");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/quantidade que não dá pra pedir/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gerar pedidos" })).toBeDisabled();
    await user.clear(campo);
    await user.type(campo, "2,5");
    expect(campo).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByRole("button", { name: "Gerar pedidos" })).toBeEnabled();
    const linha = screen.getByText("Filtro de óleo").closest("tr") as HTMLElement;
    expect(within(linha).getByText(/50,00/)).toBeInTheDocument();
  });

  it("trocar de loja no meio da carga: a resposta da loja antiga não toma o lugar da nova", async () => {
    let soltarAntiga: (v: unknown) => void = () => {};
    carregarDadosDaSugestao
      .mockReturnValueOnce(new Promise((r) => (soltarAntiga = r)))
      .mockResolvedValueOnce({ ...DADOS, pecas: [DADOS.pecas[1]] });
    const { rerender } = montar();
    rerender(<SugestaoCompraSection lojaId="loja-2" operadorId="op-1" onPedidosCriados={vi.fn()} />);
    expect(await screen.findByText("Filtro de óleo")).toBeInTheDocument();
    soltarAntiga(DADOS);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Pneu 175/70")).toBeNull();
  });
});

describe("SugestaoCompraSection — a frase e as marcas (#1102)", () => {
  const FRASE_FALSA = "Vendeu 12 em outubro (0,4 por dia) e 30 nas últimas 12 semanas; recomendo comprar 7.";
  function linhaFalsa(extra: Partial<LinhaSugestaoCompra["explicacao"]> = {}): LinhaSugestaoCompra {
    return {
      peca_id: "px",
      descricao: "Peça da frase",
      unidade: "UN",
      saldo: 3,
      estoque_minimo: null,
      consumoPorDia: 0.4,
      diasRestantes: 7,
      jaPedido: 0,
      quantidadeSugerida: 7,
      fornecedor: { id: "f1", nome: "Fornecedor A" },
      preco: 10,
      total: 70,
      letra: "A",
      explicacao: {
        ritmoPorDia: 0.4,
        fonteDoRitmo: "mes_passado",
        mesPassado: { nome: "outubro", vendido: 12, diasComEstoque: 30, diasNoMes: 31, porDia: 0.4 },
        dozeSemanas: { vendido: 30, diasComEstoque: 80, dias: 84, diasComSaida: 20, porDia: 0.375 },
        diasZeradoNoPeriodo: 0,
        poucoHistorico: null,
        vendasGrandes: [],
        mediaSemanal: 2.5,
        prazo: { dias: 9, medido: true, pedidosMedidos: 5 },
        letra: "A",
        folga: 5,
        cobertura: 15,
        pontoDePedido: 12,
        alvo: 10,
        alvoDoMinimo: false,
        frase: FRASE_FALSA,
        ...extra,
      },
    };
  }

  it("a frase aparece como texto embaixo da linha da peça (não é dica de passar o mouse)", async () => {
    linhasFalsas.valor = [linhaFalsa()];
    montar();
    const frase = await screen.findByText(FRASE_FALSA);
    expect(frase).toBeVisible();
    // Está na linha logo abaixo da linha da peça, ocupando a largura da tabela.
    const linhaDaPeca = screen.getByText("Peça da frase").closest("tr") as HTMLElement;
    const linhaDaFrase = frase.closest("tr") as HTMLElement;
    expect(linhaDaPeca.nextElementSibling).toBe(linhaDaFrase);
    expect(frase.closest("td")).toHaveAttribute("colspan", "10");
    // Nenhuma dica (title) carrega a explicação.
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("o campo da quantidade aponta pra frase (leitor de tela lê a explicação junto)", async () => {
    linhasFalsas.valor = [linhaFalsa()];
    montar();
    const campo = await screen.findByLabelText("Quantidade de Peça da frase");
    const id = campo.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(document.getElementById(id as string)).toHaveTextContent(FRASE_FALSA);
  });

  it("peça com pouco histórico ganha a marca \"Pouco histórico\"; peça normal não", async () => {
    linhasFalsas.valor = [
      linhaFalsa({
        poucoHistorico: { motivo: "poucas_saidas", diasComSaida: 2, diasDeCadastro: 200, usou: "ter_um" },
        frase: "Vende de vez em quando: melhor ter 1 e repor quando sair.",
      }),
      { ...linhaFalsa(), peca_id: "py", descricao: "Peça normal" },
    ];
    montar();
    const marcas = await screen.findAllByText("Pouco histórico");
    expect(marcas).toHaveLength(1);
    const linhaDaFrase = screen.getByText(/Vende de vez em quando/).closest("tr") as HTMLElement;
    expect(within(linhaDaFrase).getByText("Pouco histórico")).toBeInTheDocument();
    // A marca é um Selo (palavra + ícone), não só cor.
    expect(marcas[0].closest("[data-selo]")).not.toBeNull();
  });

  it("venda grande aparece à vista, com o aviso na frase", async () => {
    linhasFalsas.valor = [
      linhaFalsa({
        vendasGrandes: [{ dia: "2026-10-12", quantidade: 12 }],
        frase: `${FRASE_FALSA} Atenção: em 12/10 saíram 12 de uma vez; continua na conta.`,
      }),
    ];
    montar();
    expect(await screen.findByText("Venda grande")).toBeInTheDocument();
    expect(screen.getByText(/Atenção: em 12\/10 saíram 12 de uma vez/)).toBeVisible();
  });

  it("com a conta de verdade: a tela mostra a frase que a conta escreveu, uma por peça da lista", async () => {
    carregarDadosDaSugestao.mockResolvedValue(DADOS_COM_VENDA);
    const { montarSugestaoCompra } = await vi.importActual<typeof import("@/schemas/estoque")>("@/schemas/estoque");
    const linhas = montarSugestaoCompra({ ...DADOS_COM_VENDA, hoje: hojeLocal() } as never);
    expect(linhas.length).toBeGreaterThanOrEqual(5);
    montar();
    await screen.findByText("Pastilha regular");
    for (const l of linhas) {
      expect(l.explicacao.frase).not.toBe("");
      expect(document.getElementById(`frase-sugestao-${l.peca_id}`)).toHaveTextContent(l.explicacao.frase);
    }
    // As 3 sem venda são "pouco histórico"; a que vende todo dia, não; a da venda grande, avisa.
    expect(screen.getAllByText("Pouco histórico")).toHaveLength(3);
    expect(screen.getAllByText("Venda grande")).toHaveLength(1);
    const frasePeca4 = document.getElementById("frase-sugestao-p4") as HTMLElement;
    expect(frasePeca4.textContent).toMatch(/recomendo comprar/);
    expect(within(frasePeca4.closest("tr") as HTMLElement).queryByText("Pouco histórico")).toBeNull();
  });

  it("mudar a quantidade e Gerar pedidos manda a quantidade mudada (a frase não trava a edição)", async () => {
    gerarPedidosDaSugestao.mockResolvedValue({
      criados: [{ fornecedorNome: "Fornecedor A", numero: 12 }],
      comFalha: null,
      naoTentados: [],
      erro: null,
    });
    const { user } = montar();
    const campo = await screen.findByLabelText("Quantidade de Pneu 175/70");
    await user.clear(campo);
    await user.type(campo, "9");
    await user.click(screen.getByRole("button", { name: "Gerar pedidos" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Criar" }));
    await waitFor(() => expect(gerarPedidosDaSugestao).toHaveBeenCalledTimes(1));
    const [grupos] = gerarPedidosDaSugestao.mock.calls[0];
    expect(grupos[0].itens).toEqual([
      { peca_id: "p1", descricao: "Pneu 175/70", quantidade: 9, preco: 100, total: 900 },
    ]);
  });
});

describe("SugestaoCompraSection — revisão do #989", () => {
  const CRIADO = {
    criados: [{ fornecedorNome: "Fornecedor A", numero: 12 }],
    comFalha: null,
    naoTentados: [],
    erro: null,
  };

  it("se a recarga depois do Criar falhar, a lista velha sai da tela (sem \"Gerar pedidos\") e há \"Tentar de novo\"", async () => {
    gerarPedidosDaSugestao.mockResolvedValue(CRIADO);
    const { user } = montar();
    await user.click(await screen.findByRole("button", { name: "Gerar pedidos" }));
    carregarDadosDaSugestao.mockRejectedValueOnce(new Error("internet caiu"));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Criar" }));

    // Os criados continuam avisados; a lista antiga (com o "Já pedido" zerado) não.
    expect(await screen.findByText(/Pedido 12 — Fornecedor A/)).toBeInTheDocument();
    expect(screen.getByText(/internet caiu/)).toBeInTheDocument();
    expect(screen.queryByText("Pneu 175/70")).toBeNull();
    expect(screen.queryByRole("button", { name: "Gerar pedidos" })).toBeNull();
    expect(screen.queryByText(/já foi atualizada/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Pneu 175/70")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gerar pedidos" })).toBeEnabled();
  });

  it("trocar de loja durante o Criar fecha a confirmação (não fica aberta com os grupos da loja nova)", async () => {
    let soltar: (v: unknown) => void = () => {};
    gerarPedidosDaSugestao.mockReturnValueOnce(new Promise((r) => (soltar = r)));
    const { user, rerender } = montar();
    await user.click(await screen.findByRole("button", { name: "Gerar pedidos" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Criar" }));
    rerender(<SugestaoCompraSection lojaId="loja-2" operadorId="op-1" onPedidosCriados={vi.fn()} />);
    // Espera a lista da loja nova chegar: é com ela na tela que a confirmação
    // (montada com os grupos da loja nova) não pode estar aberta.
    expect(await screen.findByText("Pneu 175/70")).toBeInTheDocument();
    soltar(CRIADO);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("o aviso de \"sem fornecedor\" não conta linha com quantidade 0", async () => {
    carregarDadosDaSugestao.mockResolvedValue({
      ...DADOS,
      // p3 sem cotação e com tudo já pedido: fica na lista com 0, mas não "fica fora" de nada.
      pedidos: [{ status: "pendente", itens: [{ peca_id: "p3", quantidade_pedida: 2, quantidade_recebida: 0 }] }],
    });
    montar();
    expect(await screen.findByText("Peça sem cotação")).toBeInTheDocument();
    expect(screen.queryByText(/fica fora dos pedidos/)).toBeNull();
  });
});

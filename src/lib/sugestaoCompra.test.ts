/**
 * Testes da leitura e do "Gerar pedidos" da Sugestão de compra (#382, FN-07).
 * Portas: `gerarPedidosDaSugestao` (um pedido por fornecedor; para no primeiro
 * erro, sem repetir) e `carregarDadosDaSugestao` (as consultas que vão ao banco).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GrupoPorFornecedor } from "@/schemas/estoque";

const criarPedido = vi.fn();
vi.mock("./pedidosCompra", () => ({ criarPedido: (...a: unknown[]) => criarPedido(...a) }));

// Banco de mentira: cada `from(tabela)` devolve um construtor que anota as
// chamadas e, no `.range()`, responde as linhas daquela tabela.
const chamadas: { tabela: string; metodo: string; args: unknown[] }[] = [];
const linhasPorTabela: Record<string, unknown[]> = {};
vi.mock("./supabase", () => ({
  supabase: {
    from(tabela: string) {
      const construtor: Record<string, unknown> = {};
      // A consulta com `.like()` é a das entradas "Pedido N" e a com
      // `.eq("status", "recebido")` é a dos pedidos que medem o prazo:
      // respondem as linhas de "<tabela>:like" e "<tabela>:recebido".
      let sufixo = "";
      for (const metodo of ["select", "eq", "in", "gte", "order", "like"]) {
        construtor[metodo] = (...args: unknown[]) => {
          if (metodo === "like") sufixo = ":like";
          if (metodo === "eq" && args[0] === "status" && args[1] === "recebido") sufixo = ":recebido";
          chamadas.push({ tabela, metodo, args });
          return construtor;
        };
      }
      construtor.range = (...args: unknown[]) => {
        chamadas.push({ tabela, metodo: "range", args });
        const chave = `${tabela}${sufixo}`;
        return Promise.resolve({ data: linhasPorTabela[chave] ?? [], error: null });
      };
      return construtor;
    },
  },
}));
const listarPecas = vi.fn();
vi.mock("./pecas", () => ({ listarPecas: () => listarPecas() }));
const listarSaldos = vi.fn();
vi.mock("./estoque", () => ({ listarSaldos: (...a: unknown[]) => listarSaldos(...a) }));
// Os ajustes da #1111 têm a leitura deles (testada em configuracaoEstoque.test.ts).
const carregarConfiguracaoDaLoja = vi.fn();
const carregarReposicoesDaLoja = vi.fn();
vi.mock("./configuracaoEstoque", () => ({
  carregarConfiguracaoDaLoja: (...a: unknown[]) => carregarConfiguracaoDaLoja(...a),
  carregarReposicoesDaLoja: (...a: unknown[]) => carregarReposicoesDaLoja(...a),
}));

const { gerarPedidosDaSugestao, carregarDadosDaSugestao } = await import("./sugestaoCompra");

const GRUPOS: GrupoPorFornecedor[] = [
  {
    fornecedor: { id: "f1", nome: "Fornecedor A" },
    itens: [
      { peca_id: "p1", descricao: "Pneu", quantidade: 5, preco: 100, total: 500 },
      { peca_id: "p2", descricao: "Filtro", quantidade: 2, preco: 30, total: 60 },
    ],
    total: 560,
  },
  {
    fornecedor: { id: "f2", nome: "Fornecedor B" },
    itens: [{ peca_id: "p3", descricao: "Pastilha", quantidade: 1, preco: 80, total: 80 }],
    total: 80,
  },
  {
    fornecedor: { id: "f3", nome: "Fornecedor C" },
    itens: [{ peca_id: "p4", descricao: "Bateria", quantidade: 3, preco: 300, total: 900 }],
    total: 900,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  chamadas.length = 0;
  for (const k of Object.keys(linhasPorTabela)) delete linhasPorTabela[k];
  carregarConfiguracaoDaLoja.mockResolvedValue(null);
  carregarReposicoesDaLoja.mockResolvedValue(new Map());
  listarPecas.mockResolvedValue([]);
  listarSaldos.mockResolvedValue(new Map());
});

describe("gerarPedidosDaSugestao", () => {
  it("cria um pedido por fornecedor, com os itens e preços do grupo", async () => {
    criarPedido
      .mockResolvedValueOnce({ numero: 12 })
      .mockResolvedValueOnce({ numero: 13 })
      .mockResolvedValueOnce({ numero: 14 });

    const r = await gerarPedidosDaSugestao(GRUPOS, "loja-1", "op-1");

    expect(r).toEqual({
      criados: [
        { fornecedorNome: "Fornecedor A", numero: 12 },
        { fornecedorNome: "Fornecedor B", numero: 13 },
        { fornecedorNome: "Fornecedor C", numero: 14 },
      ],
      comFalha: null,
      naoTentados: [],
      erro: null,
    });
    expect(criarPedido).toHaveBeenCalledTimes(3);
    const [pedido, itens, lojaId, operadorId] = criarPedido.mock.calls[0];
    expect(pedido.fornecedor_id).toBe("f1");
    expect(pedido.observacao).toBe("Gerado pela Sugestão de compra");
    expect(pedido.data_pedido).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(itens).toEqual([
      { peca_id: "p1", quantidade_pedida: 5, preco_unitario: 100 },
      { peca_id: "p2", quantidade_pedida: 2, preco_unitario: 30 },
    ]);
    expect(lojaId).toBe("loja-1");
    expect(operadorId).toBe("op-1");
    expect(criarPedido.mock.calls[1][0].fornecedor_id).toBe("f2");
  });

  it("se o 2º falhar: o 1º fica criado, o 2º pode ter ficado gravado, o 3º nem foi tentado, e ninguém é repetido", async () => {
    criarPedido
      .mockResolvedValueOnce({ numero: 12 })
      .mockRejectedValueOnce(new Error("rede caiu"));

    const r = await gerarPedidosDaSugestao(GRUPOS, "loja-1", null);

    expect(r.criados).toEqual([{ fornecedorNome: "Fornecedor A", numero: 12 }]);
    // O criarPedido() grava em partes (pedido, itens, cotações): o que falhou
    // pode ter ficado gravado pela metade, e a tela manda conferir.
    expect(r.comFalha).toEqual({ fornecedorNome: "Fornecedor B" });
    expect(r.naoTentados).toEqual([{ fornecedorNome: "Fornecedor C" }]);
    expect(r.erro).toBeTruthy();
    expect(criarPedido).toHaveBeenCalledTimes(2);
  });
});

describe("carregarDadosDaSugestao", () => {
  it("lê todos os movimentos das 12 semanas, as entradas \"Pedido N\" e os pedidos recebidos do ano, e junta o resto", async () => {
    listarPecas.mockResolvedValue([
      {
        id: "p1",
        descricao: "Pneu",
        unidade: "UN",
        estoque_minimo: 4,
        ativo: true,
        custo: 1,
        preco_venda: "350.00",
        criado_em: "2026-01-05T10:00:00Z",
        medida: "205/55 R16",
        marca: "Pirelli",
      },
      { id: "p2", descricao: "Sem preço", unidade: null, estoque_minimo: null, ativo: true, preco_venda: null, criado_em: "2026-01-05T10:00:00Z" },
    ]);
    listarSaldos.mockResolvedValue(new Map([["p1", 2]]));
    linhasPorTabela.estoque_movimentos = [
      { peca_id: "p1", tipo: "saida", motivo: "venda", quantidade: 3, criado_em: "2026-11-01T10:00:00-03:00", referencia: "Venda 1" },
      { peca_id: "p1", tipo: "entrada", motivo: "ajuste", quantidade: 1, criado_em: "2026-11-02T10:00:00-03:00", referencia: "OS 7 (correção de item)" },
    ];
    linhasPorTabela["estoque_movimentos:like"] = [
      { peca_id: "p1", tipo: "entrada", motivo: "compra", quantidade: 5, criado_em: "2026-06-10T10:00:00-03:00", referencia: "Pedido 3" },
    ];
    linhasPorTabela.cotacoes_pecas = [
      { peca_id: "p1", fornecedor_id: "f1", preco: 10, criado_em: "2026-11-01T10:00:00Z", fornecedor: { nome: "A", ativo: true } },
      { peca_id: "p1", fornecedor_id: "f2", preco: 8, criado_em: "2026-11-01T10:00:00Z", fornecedor: { nome: "B", ativo: false } },
      { peca_id: "p1", fornecedor_id: "f3", preco: 7, criado_em: "2026-11-01T10:00:00Z", fornecedor: null },
    ];
    linhasPorTabela.pedidos_compra = [
      { status: "pendente", itens: [{ peca_id: "p1", quantidade_pedida: 5, quantidade_recebida: 0 }] },
    ];
    linhasPorTabela["pedidos_compra:recebido"] = [
      { fornecedor_id: "f1", numero: 3, data_pedido: "2026-06-01", status: "recebido", observacao: "Importado da NF-e" },
    ];

    const d = await carregarDadosDaSugestao("loja-1", "2026-11-10");

    // O preço de venda chega como texto do banco (numeric) e vira número; sem preço, null.
    // A medida e a marca vão junto (#1110: o "Pneus por medida"); sem elas, null.
    expect(d.pecas).toEqual([
      { id: "p1", descricao: "Pneu", unidade: "UN", estoque_minimo: 4, ativo: true, preco_venda: 350, criado_em: "2026-01-05T10:00:00Z", medida: "205/55 R16", marca: "Pirelli" },
      { id: "p2", descricao: "Sem preço", unidade: null, estoque_minimo: null, ativo: true, preco_venda: null, criado_em: "2026-01-05T10:00:00Z", medida: null, marca: null },
    ]);
    expect(d.saldos.get("p1")).toBe(2);
    expect(d.movimentos).toHaveLength(2);
    expect(d.movimentos[1]).toMatchObject({ tipo: "entrada", referencia: "OS 7 (correção de item)" });
    expect(d.entradasDePedido).toEqual([expect.objectContaining({ referencia: "Pedido 3" })]);
    expect(d.pedidosParaPrazo).toEqual([
      { fornecedor_id: "f1", numero: 3, data_pedido: "2026-06-01", status: "recebido", observacao: "Importado da NF-e" },
    ]);
    // Fornecedor inativo entra marcado (#1110: conta como custo da última compra,
    // a conta é que não sugere comprar dele); a cotação sem fornecedor fica fora.
    expect(d.cotacoes).toEqual([
      { peca_id: "p1", fornecedor_id: "f1", fornecedor_nome: "A", preco: 10, criado_em: "2026-11-01T10:00:00Z", fornecedor_ativo: true },
      { peca_id: "p1", fornecedor_id: "f2", fornecedor_nome: "B", preco: 8, criado_em: "2026-11-01T10:00:00Z", fornecedor_ativo: false },
    ]);
    expect(d.pedidos).toHaveLength(1);

    const mov = chamadas.filter((c) => c.tabela === "estoque_movimentos");
    // As duas leituras de movimento são da loja; nenhuma filtra o motivo com `in`
    // (a das 12 semanas precisa de TODOS os motivos pra reconstruir o saldo do dia).
    expect(mov.filter((c) => c.metodo === "eq" && c.args[0] === "loja_id").map((c) => c.args[1])).toEqual([
      "loja-1",
      "loja-1",
    ]);
    expect(mov.find((c) => c.metodo === "in")).toBeUndefined();
    const gtes = mov.filter((c) => c.metodo === "gte").map((c) => c.args as string[]);
    expect(gtes).toHaveLength(2);
    // 10/11 menos 83 dias = 19/08 (12 semanas contando hoje), desde a meia-noite local.
    expect(gtes[0][0]).toBe("criado_em");
    expect(gtes[0][1]).toMatch(/^2026-08-19T00:00:00[+-]\d{2}:\d{2}$/);
    // As entradas de pedido começam no MESMO dia dos pedidos (10/11/2025, meia-noite local):
    // pedido de hoje − 365 entregue no mesmo dia precisa ter a entrada lida.
    expect(gtes[1][1]).toMatch(/^2025-11-10T00:00:00[+-]\d{2}:\d{2}$/);
    const eqs = mov.filter((c) => c.metodo === "eq").map((c) => c.args);
    expect(eqs).toContainEqual(["tipo", "entrada"]);
    expect(eqs).toContainEqual(["motivo", "compra"]);
    expect(chamadas.find((c) => c.tabela === "estoque_movimentos" && c.metodo === "like")?.args).toEqual([
      "referencia",
      "Pedido %",
    ]);

    const ped = chamadas.filter((c) => c.tabela === "pedidos_compra");
    expect(ped.find((c) => c.metodo === "in")?.args).toEqual(["status", ["pendente", "parcial"]]);
    expect(ped.filter((c) => c.metodo === "eq" && c.args[0] === "loja_id")).toHaveLength(2);
    expect(ped.find((c) => c.metodo === "eq" && c.args[0] === "status")?.args).toEqual(["status", "recebido"]);
    expect(ped.find((c) => c.metodo === "gte")?.args).toEqual(["data_pedido", "2025-11-10"]);
    // O prazo precisa da observação (pedido de nota importada por XML não mede prazo).
    const selecaoRecebidos = ped.filter((c) => c.metodo === "select").map((c) => c.args[0] as string);
    expect(selecaoRecebidos.some((t) => t.includes("observacao"))).toBe(true);
  });
});

describe("carregarDadosDaSugestao — os ajustes da loja (#1111)", () => {
  const SEM_CONFIG = {
    prazo_padrao_dias: null,
    dias_entre_compras: null,
    folga_a: null,
    folga_b: null,
    folga_c: null,
    semanas_historico: null,
    dias_parado: null,
    meses_sobrando: null,
    alta_preco_percentual: null,
  };
  const gteDosMovimentos = () =>
    chamadas
      .filter((c) => c.tabela === "estoque_movimentos" && c.metodo === "gte")
      .map((c) => (c.args as string[])[1]);

  it("sem configuração: as regras padrão, nenhum ajuste, e a janela de 12 semanas de sempre", async () => {
    const d = await carregarDadosDaSugestao("loja-1", "2026-11-10");
    expect(carregarConfiguracaoDaLoja).toHaveBeenCalledWith("loja-1");
    expect(carregarReposicoesDaLoja).toHaveBeenCalledWith("loja-1");
    expect(d.regras).toEqual({
      prazoPadraoEmDias: 7,
      diasDeCobertura: 15,
      folgaPorLetra: { A: 5, B: 3, C: 0 },
      semanasDoRitmo: 12,
      diasSemSaida: 90,
      diasDeSobra: 180,
      altaMinimaEmPorcento: 10,
    });
    expect(d.ajustes).toEqual(new Map());
    expect(gteDosMovimentos()[0]).toMatch(/^2026-08-19T00:00:00/);
  });

  it("16 semanas de histórico: lê 112 dias (desde 22/07)", async () => {
    carregarConfiguracaoDaLoja.mockResolvedValue({ loja_id: "loja-1", ...SEM_CONFIG, semanas_historico: 16 });
    const d = await carregarDadosDaSugestao("loja-1", "2026-11-10");
    expect(d.regras.semanasDoRitmo).toBe(16);
    expect(gteDosMovimentos()[0]).toMatch(/^2026-07-22T00:00:00/);
  });

  it("4 semanas de histórico: lê desde o dia 1º do mês passado (a conta compara com o mês inteiro)", async () => {
    carregarConfiguracaoDaLoja.mockResolvedValue({ loja_id: "loja-1", ...SEM_CONFIG, semanas_historico: 4 });
    await carregarDadosDaSugestao("loja-1", "2026-11-10");
    expect(gteDosMovimentos()[0]).toMatch(/^2026-10-01T00:00:00/);
  });

  it("devolve os ajustes da loja e o prazo/pedido mínimo de cada fornecedor das cotações (numeric vira número)", async () => {
    const ajuste = { peca_id: "p1", loja_id: "loja-1", multiplo: 12, nao_repor: false, maximo: null, minimo: 3 };
    carregarReposicoesDaLoja.mockResolvedValue(new Map([["p1", ajuste]]));
    linhasPorTabela.cotacoes_pecas = [
      {
        peca_id: "p1",
        fornecedor_id: "f1",
        preco: 10,
        criado_em: "2026-11-01T10:00:00Z",
        fornecedor: { nome: "A", ativo: true, prazo_entrega_dias: 2, pedido_minimo: "500.00" },
      },
      {
        peca_id: "p2",
        fornecedor_id: "f1",
        preco: 5,
        criado_em: "2026-11-01T10:00:00Z",
        fornecedor: { nome: "A", ativo: true, prazo_entrega_dias: 2, pedido_minimo: "500.00" },
      },
      {
        peca_id: "p1",
        fornecedor_id: "f2",
        preco: 8,
        criado_em: "2026-11-01T10:00:00Z",
        fornecedor: { nome: "B", ativo: true, prazo_entrega_dias: null, pedido_minimo: null },
      },
    ];
    const d = await carregarDadosDaSugestao("loja-1", "2026-11-10");
    expect(d.ajustes.get("p1")).toEqual({ multiplo: 12, nao_repor: false, maximo: null, minimo: 3 });
    expect(d.fornecedores).toEqual(
      new Map([
        ["f1", { prazo_entrega_dias: 2, pedido_minimo: 500 }],
        ["f2", { prazo_entrega_dias: null, pedido_minimo: null }],
      ]),
    );
    // A cotação continua só com o que a conta usa.
    expect(d.cotacoes[0]).toEqual({
      peca_id: "p1",
      fornecedor_id: "f1",
      fornecedor_nome: "A",
      preco: 10,
      criado_em: "2026-11-01T10:00:00Z",
      fornecedor_ativo: true,
    });
    const selecao = chamadas.find((c) => c.tabela === "cotacoes_pecas" && c.metodo === "select")?.args[0] as string;
    expect(selecao).toContain("prazo_entrega_dias");
    expect(selecao).toContain("pedido_minimo");
  });
});

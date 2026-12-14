import { describe, expect, it } from "vitest";
import type {
  CotacaoParaSugestao,
  MovimentoParaConsumo,
  PecaParaSugestao,
  PedidoParaPrazo,
  PedidoParaSugestao,
  PecaParaDinheiroParado,
} from "./estoque";
import type { ExplicacaoDaSugestao } from "./estoque";
import {
  acharPorCodigoExato,
  agruparPorFornecedor,
  ehPedidoDeNotaImportada,
  fraseDaSugestao,
  lerQuantidadeDigitada,
  lerSaldo,
  montarSugestaoCompra,
  movimentoDeEstoqueInicial,
  pecaCasaComBusca,
  precisaComprar,
  totalDaLinha,
  diasDoGraficoDaPeca,
  altasDePreco,
  margensBaixas,
  somarVendaPerdida,
  agruparPorMedida,
  ultimoCustoPorPeca,
  margemEmTexto,
  contarCadastroAArrumar,
  montarDinheiroParado,
  ultimaVendaPorPeca,
  regrasDaLoja,
  REGRAS_PADRAO_DA_LOJA,
  faltaProPedidoMinimo,
  itensParaAdiantar,
} from "./estoque";
import type { AjusteDaReposicao, RegrasDaLoja } from "./estoque";

describe("lerSaldo", () => {
  it("trata saldo negativo como erro de lançamento, não como pouco estoque", () => {
    expect(lerSaldo(-3, null).situacao).toBe("negativo");
    // Nem mesmo com mínimo cadastrado o negativo vira "abaixo do mínimo":
    // comprar não conserta um lançamento errado.
    expect(lerSaldo(-3, 10).situacao).toBe("negativo");
    expect(lerSaldo(-3, 10).faltam).toBeNull();
  });

  it("mostra saldo zerado mesmo sem mínimo cadastrado", () => {
    expect(lerSaldo(0, null).situacao).toBe("zerado");
    expect(lerSaldo(0, null).faltam).toBeNull();
  });

  it("com mínimo cadastrado, o zerado já diz quanto comprar", () => {
    expect(lerSaldo(0, 4)).toEqual({ situacao: "zerado", faltam: 4 });
  });

  it("saldo IGUAL ao mínimo já avisa — o mínimo é o ponto de comprar", () => {
    expect(lerSaldo(2, 2)).toEqual({ situacao: "abaixo_do_minimo", faltam: 0 });
  });

  it("abaixo do mínimo diz quantas faltam pra voltar ao mínimo", () => {
    expect(lerSaldo(1, 5)).toEqual({ situacao: "abaixo_do_minimo", faltam: 4 });
  });

  it("acima do mínimo é normal", () => {
    expect(lerSaldo(10, 5)).toEqual({ situacao: "normal", faltam: null });
  });

  it("peça SEM mínimo cadastrado nunca vira aviso", () => {
    // O catálogo inteiro nasce sem mínimo (migration 0051 não faz backfill).
    // Se `null` virasse zero, todo produto com saldo 1 acusaria alarme no dia
    // em que a coluna nascesse.
    expect(lerSaldo(1, null).situacao).toBe("normal");
    expect(lerSaldo(9999, null).situacao).toBe("normal");
  });

  it("mínimo ZERO é um mínimo de verdade, diferente de não ter mínimo", () => {
    // "não pode faltar nenhuma": com saldo 1 está acima de zero, tudo bem.
    expect(lerSaldo(1, 0).situacao).toBe("normal");
    // mas o zerado com mínimo zero continua sendo zerado, sem "faltam".
    expect(lerSaldo(0, 0)).toEqual({ situacao: "zerado", faltam: null });
  });

  it("aceita quantidade fracionada (a coluna é numeric(12,2))", () => {
    expect(lerSaldo(1.5, 2)).toEqual({ situacao: "abaixo_do_minimo", faltam: 0.5 });
  });
});

describe("precisaComprar", () => {
  it("pega abaixo do mínimo e zerado COM mínimo", () => {
    expect(precisaComprar(1, 5)).toBe(true);
    expect(precisaComprar(0, 5)).toBe(true);
  });

  it("não pega o que está normal, nem o zerado sem mínimo, nem o negativo", () => {
    expect(precisaComprar(10, 5)).toBe(false);
    expect(precisaComprar(0, null)).toBe(false);
    expect(precisaComprar(-2, 5)).toBe(false);
  });
});

describe("pecaCasaComBusca", () => {
  const peca = {
    descricao: "PNEU ARO 14 SUSPENSÃO",
    codigo_interno: "REF-77",
    codigo_barras: "7891234567890",
    marca: "Pirelli",
    modelo: "P400",
    medida: "175/70 R14",
  };

  it("acha por descrição, referência, código de barras, marca e modelo", () => {
    for (const termo of ["pneu", "REF-77", "789123", "pirelli", "p400"]) {
      expect(pecaCasaComBusca(peca, termo)).toBe(true);
    }
  });

  it("acha pela medida do pneu — a pergunta do balcão", () => {
    expect(pecaCasaComBusca(peca, "175/70")).toBe(true);
    expect(pecaCasaComBusca(peca, "175/70 R14")).toBe(true);
  });

  it("ignora acento e maiúscula", () => {
    expect(pecaCasaComBusca(peca, "suspensao")).toBe(true);
    expect(pecaCasaComBusca(peca, "SuSpEnSÃo")).toBe(true);
  });

  describe("medida escrita de qualquer jeito (#1180)", () => {
    const base = { codigo_interno: null, codigo_barras: null, marca: null, modelo: null };
    const pelaDescricao = { ...base, descricao: "Pneu 175/75 R13 Exemplo", medida: null };
    const pelaMedida = { ...base, descricao: "Pneu Exemplo Direction", medida: "175/75 R13" };

    it.each(["1757513", "175 75 13", "175/75r13", "17575R13", "175-75.13"])(
      "'%s' acha o pneu pelo nome e pela medida",
      (termo) => {
        expect(pecaCasaComBusca(pelaDescricao, termo)).toBe(true);
        expect(pecaCasaComBusca(pelaMedida, termo)).toBe(true);
      },
    );

    it("medida diferente não acha", () => {
      expect(pecaCasaComBusca(pelaDescricao, "1757514")).toBe(false);
      expect(pecaCasaComBusca(pelaMedida, "1757514")).toBe(false);
    });

    it("número curto (menos de 5 dígitos) não usa o jeito 'só números'", () => {
      // dígitos do nome juntos: "12314"; o termo "2314" só apareceria assim
      const outra = { ...base, descricao: "Pneu 12/3 R14", medida: null };
      expect(pecaCasaComBusca(outra, "2314")).toBe(false);
      expect(pecaCasaComBusca(outra, "12314")).toBe(true); // 5 dígitos: entra
      // dígitos soltos "1" e "3" juntam "13", mas 2 dígitos não bastam pro jeito 3
      expect(pecaCasaComBusca({ ...base, descricao: "Pneu 1 R3", medida: null }, "13")).toBe(false);
    });
  });

  it("busca vazia deixa tudo passar", () => {
    expect(pecaCasaComBusca(peca, "   ")).toBe(true);
  });

  it("não casa com o que não está lá", () => {
    expect(pecaCasaComBusca(peca, "amortecedor")).toBe(false);
  });

  it("aguenta peça com todos os campos opcionais vazios", () => {
    const vazia = {
      descricao: "X",
      codigo_interno: null,
      codigo_barras: null,
      marca: null,
      modelo: null,
      medida: null,
    };
    expect(pecaCasaComBusca(vazia, "x")).toBe(true);
    expect(pecaCasaComBusca(vazia, "y")).toBe(false);
  });
});

describe("acharPorCodigoExato", () => {
  const base = { descricao: "", marca: null, modelo: null, medida: null };
  const pecas = [
    { ...base, id: "a", codigo_barras: "7891234567890", codigo_interno: "REF-1" },
    { ...base, id: "b", codigo_barras: "7899999999999", codigo_interno: "REF-2" },
    { ...base, id: "c", codigo_barras: "7899999999999", codigo_interno: "REF-3" },
  ];

  it("acha pelo código de barras exato (o que o leitor digita)", () => {
    expect(acharPorCodigoExato(pecas, "7891234567890")?.id).toBe("a");
  });

  it("acha também pela referência", () => {
    expect(acharPorCodigoExato(pecas, "ref-1")?.id).toBe("a");
  });

  it("não abre nada com correspondência só parcial", () => {
    // Abrir a peça errada é pior que não abrir nada.
    expect(acharPorCodigoExato(pecas, "789123")).toBeNull();
  });

  it("não escolhe sozinho quando duas peças têm o mesmo código", () => {
    expect(acharPorCodigoExato(pecas, "7899999999999")).toBeNull();
  });

  it("termo vazio não abre nada", () => {
    expect(acharPorCodigoExato(pecas, "")).toBeNull();
  });
});

describe("dado vindo de uma versão anterior à migration 0051", () => {
  it("trata coluna ausente (undefined) como 'sem mínimo', não como mínimo zero", () => {
    // Um app atualizado falando com um banco que ainda não rodou a 0051
    // recebe a peça SEM a chave `estoque_minimo`. `undefined !== null` é
    // verdadeiro, então uma comparação desatenta acusaria alarme em tudo.
    expect(lerSaldo(1, undefined).situacao).toBe("normal");
    expect(lerSaldo(0, undefined)).toEqual({ situacao: "zerado", faltam: null });
    expect(precisaComprar(0, undefined)).toBe(false);
  });
});

describe("movimentoDeEstoqueInicial (#720)", () => {
  it("com quantidade, é uma entrada de ajuste com a referência do cadastro", () => {
    expect(movimentoDeEstoqueInicial("p-1", 4)).toEqual({
      peca_id: "p-1",
      tipo: "entrada",
      quantidade: 4,
      motivo: "ajuste",
      referencia: "Estoque inicial (cadastro do produto)",
    });
  });

  it("vazio, zero ou negativo: não lança nada", () => {
    expect(movimentoDeEstoqueInicial("p-1", null)).toBeNull();
    expect(movimentoDeEstoqueInicial("p-1", 0)).toBeNull();
    expect(movimentoDeEstoqueInicial("p-1", -2)).toBeNull();
  });
});

// --- Sugestão de compra (#382, FN-07) --------------------------------------

// Meio-dia em São Paulo é o mesmo dia em UTC: o teste passa nos dois fusos
// (`npm run test:fusos`) sem depender de onde roda.
const meioDia = (dia: string) => `${dia}T12:00:00-03:00`;
const HOJE = "2026-11-10";

function peca(id: string, extra: Partial<PecaParaSugestao> = {}): PecaParaSugestao {
  return {
    id,
    descricao: `Peça ${id}`,
    unidade: "un",
    estoque_minimo: null,
    ativo: true,
    preco_venda: null,
    criado_em: meioDia("2025-01-01"),
    ...extra,
  };
}

function sugestao(dados: {
  pecas: PecaParaSugestao[];
  saldos?: Record<string, number>;
  movimentos?: MovimentoParaConsumo[];
  cotacoes?: CotacaoParaSugestao[];
  pedidos?: PedidoParaSugestao[];
  pedidosParaPrazo?: PedidoParaPrazo[];
  entradasDePedido?: MovimentoParaConsumo[];
  hoje?: string;
  /** Os ajustes da #1111: ausentes = a conta de antes, com os padrões. */
  regras?: RegrasDaLoja;
  ajustes?: Record<string, Partial<AjusteDaReposicao>>;
  fornecedores?: Record<string, { prazo_entrega_dias?: number | null; pedido_minimo?: number | null }>;
}) {
  return montarSugestaoCompra({
    pecas: dados.pecas,
    saldos: new Map(Object.entries(dados.saldos ?? {})),
    movimentos: dados.movimentos ?? [],
    cotacoes: dados.cotacoes ?? [],
    pedidos: dados.pedidos ?? [],
    pedidosParaPrazo: dados.pedidosParaPrazo ?? [],
    entradasDePedido: dados.entradasDePedido ?? [],
    hoje: dados.hoje ?? HOJE,
    ...(dados.regras ? { regras: dados.regras } : {}),
    ...(dados.ajustes
      ? {
          ajustes: new Map(
            Object.entries(dados.ajustes).map(([id, a]) => [
              id,
              { multiplo: null, nao_repor: false, maximo: null, minimo: null, ...a },
            ]),
          ),
        }
      : {}),
    ...(dados.fornecedores
      ? {
          fornecedores: new Map(
            Object.entries(dados.fornecedores).map(([id, f]) => [
              id,
              { prazo_entrega_dias: null, pedido_minimo: null, ...f },
            ]),
          ),
        }
      : {}),
  });
}

// --- Ajudantes dos testes da conta nova (#1102) ---------------------------

/** Os dias de `inicio` até `fim`, os dois inclusive ("AAAA-MM-DD"). */
function diasDe(inicio: string, fim: string): string[] {
  const [a, m, d] = inicio.split("-").map(Number);
  const dias: string[] = [];
  for (let i = 0; ; i++) {
    const data = new Date(Date.UTC(a, m - 1, d + i));
    const dia = [
      data.getUTCFullYear(),
      String(data.getUTCMonth() + 1).padStart(2, "0"),
      String(data.getUTCDate()).padStart(2, "0"),
    ].join("-");
    if (dia > fim) return dias;
    dias.push(dia);
  }
}

function saida(
  pecaId: string,
  dia: string,
  quantidade: number,
  motivo: MovimentoParaConsumo["motivo"] = "venda",
): MovimentoParaConsumo {
  return { peca_id: pecaId, tipo: "saida", motivo, quantidade, criado_em: meioDia(dia) };
}

function entrada(
  pecaId: string,
  dia: string,
  quantidade: number,
  motivo: MovimentoParaConsumo["motivo"] = "compra",
  referencia: string | null = null,
): MovimentoParaConsumo {
  return { peca_id: pecaId, tipo: "entrada", motivo, quantidade, criado_em: meioDia(dia), referencia };
}

/** Uma venda de `quantidade` em cada dia de `inicio` a `fim`. */
function vendaTodoDia(pecaId: string, inicio: string, fim: string, quantidade: number) {
  return diasDe(inicio, fim).map((dia) => saida(pecaId, dia, quantidade));
}

/** A explicação da linha de uma peça (falha o teste se a peça não entrou). */
function explicacaoDe(linhas: ReturnType<typeof sugestao>, pecaId: string) {
  const linha = linhas.find((l) => l.peca_id === pecaId);
  if (!linha) throw new Error(`a peça ${pecaId} não entrou na sugestão`);
  return linha.explicacao;
}

// HOJE é 10/11/2026: as 12 semanas vão de 19/08 a 10/11 (84 dias contando
// hoje) e o mês passado é outubro (31 dias). Sem preço de venda, toda peça é
// letra C (folga 0) e, sem cotação, o prazo é o padrão de 7 dias.

describe("montarSugestaoCompra — ritmo: o maior entre o mês passado e as 12 semanas (#1102)", () => {
  it("ganha o mês passado quando outubro vendeu mais por dia", () => {
    // Outubro: 2 por dia, 31 dias = 62. Nas 12 semanas, os mesmos 62 em 84
    // dias com estoque (o saldo nunca zerou) = 0,738 por dia. Usa o 2.
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 10 },
      movimentos: vendaTodoDia("p1", "2026-10-01", "2026-10-31", 2),
    });
    const explicacao = explicacaoDe(linhas, "p1");
    expect(explicacao.mesPassado).toEqual({
      nome: "outubro",
      vendido: 62,
      diasComEstoque: 31,
      diasNoMes: 31,
      porDia: 2,
    });
    expect(explicacao.dozeSemanas).toMatchObject({ vendido: 62, diasComEstoque: 84, dias: 84, diasComSaida: 31 });
    expect(explicacao.dozeSemanas.porDia).toBeCloseTo(62 / 84, 10);
    expect(explicacao.fonteDoRitmo).toBe("mes_passado");
    expect(explicacao.ritmoPorDia).toBe(2);
    expect(linhas[0].consumoPorDia).toBe(2);
    expect(linhas[0].diasRestantes).toBe(5); // 10 / 2
  });

  it("ganham as 12 semanas quando o mês passado foi fraco", () => {
    // Outubro: 3 em 31 dias = 0,097. Doze semanas: 3 + 2×10 (1 a 10/11) =
    // 23 em 84 dias = 0,274. Usa o 0,274.
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 2 },
      movimentos: [
        saida("p1", "2026-10-05", 1),
        saida("p1", "2026-10-15", 1),
        saida("p1", "2026-10-25", 1),
        ...vendaTodoDia("p1", "2026-11-01", "2026-11-10", 2),
      ],
    });
    const explicacao = explicacaoDe(linhas, "p1");
    expect(explicacao.mesPassado.porDia).toBeCloseTo(3 / 31, 10);
    expect(explicacao.dozeSemanas.vendido).toBe(23);
    expect(explicacao.fonteDoRitmo).toBe("doze_semanas");
    expect(explicacao.ritmoPorDia).toBeCloseTo(23 / 84, 10);
    expect(linhas[0].consumoPorDia).toBeCloseTo(23 / 84, 10);
  });
});

describe("montarSugestaoCompra — dias sem estoque não contam (#1102)", () => {
  // Vendeu 1 por dia de 1 a 15/10 e acabou; ficou zerada de 16 a 31/10 (16
  // dias) e só chegou compra em 1º/11. Hoje tem 10.
  const movimentos = [
    ...vendaTodoDia("p1", "2026-10-01", "2026-10-15", 1),
    entrada("p1", "2026-11-01", 10),
  ];

  it("peça zerada metade do mês não tem o ritmo cortado pela metade", () => {
    const linhas = sugestao({ pecas: [peca("p1")], saldos: { p1: 10 }, movimentos });
    const explicacao = explicacaoDe(linhas, "p1");
    // 15 vendidos em 15 dias com estoque = 1 por dia (e não 15 / 31 = 0,48).
    expect(explicacao.mesPassado).toEqual({
      nome: "outubro",
      vendido: 15,
      diasComEstoque: 15,
      diasNoMes: 31,
      porDia: 1,
    });
    expect(explicacao.ritmoPorDia).toBe(1);
    expect(explicacao.fonteDoRitmo).toBe("mes_passado");
    expect(explicacao.diasZeradoNoPeriodo).toBe(16);
    // Nas 12 semanas ficam fora os 16 dias de outubro e o 1º/11 (começou
    // zerado e a compra que chegou não foi vendida nele).
    expect(explicacao.dozeSemanas).toMatchObject({ vendido: 15, diasComEstoque: 67 });
  });

  it("dia que começou zerado mas vendeu conta como dia com estoque (se vendeu, tinha)", () => {
    // Saldo sempre zero no começo do dia; em 3 dias de outubro chegaram 2 e
    // saíram 2 no mesmo dia. São 3 dias com estoque: 6 / 3 = 2 por dia.
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: ["2026-10-05", "2026-10-15", "2026-10-25"].flatMap((dia) => [
        entrada("p1", dia, 2),
        saida("p1", dia, 2),
      ]),
    });
    const explicacao = explicacaoDe(linhas, "p1");
    expect(explicacao.mesPassado).toMatchObject({ vendido: 6, diasComEstoque: 3, porDia: 2 });
    expect(explicacao.ritmoPorDia).toBe(2);
  });
});

describe("montarSugestaoCompra — o que conta como venda nas 12 semanas (#1102)", () => {
  it("a janela de 84 dias conta hoje: 19/08 entra, 18/08 não; dia depois de hoje fica fora", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 1 },
      movimentos: [
        saida("p1", "2026-08-18", 100),
        saida("p1", "2026-08-19", 5),
        saida("p1", "2026-10-01", 1),
        saida("p1", "2026-10-02", 1),
        saida("p1", "2026-11-11", 50), // relógio errado de algum computador
      ],
    });
    expect(explicacaoDe(linhas, "p1").dozeSemanas).toMatchObject({ vendido: 7, diasComSaida: 3 });
  });

  it("ajuste e compra não são venda", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [
        saida("p1", "2026-10-01", 1),
        saida("p1", "2026-10-02", 1),
        saida("p1", "2026-10-03", 1, "uso_em_os"),
        saida("p1", "2026-10-04", 50, "ajuste"),
        entrada("p1", "2026-10-04", 50, "compra"),
      ],
    });
    expect(explicacaoDe(linhas, "p1").dozeSemanas).toMatchObject({ vendido: 3, diasComSaida: 3 });
  });

  it("a peça que volta pela correção de um item de OS abate a venda; o ajuste da Contagem não", () => {
    // OS lançou 4 e foi corrigida pra 2 (a 0071 grava a volta assim).
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [
        saida("p1", "2026-10-10", 4, "uso_em_os"),
        entrada("p1", "2026-10-10", 2, "ajuste", "OS 12 (correção de item)"),
        entrada("p1", "2026-10-11", 3, "ajuste", "Ajuste por contagem de estoque"),
        entrada("p1", "2026-10-12", 1, "ajuste", null),
        saida("p1", "2026-10-20", 1),
        saida("p1", "2026-10-21", 1),
      ],
    });
    expect(explicacaoDe(linhas, "p1").dozeSemanas.vendido).toBe(4); // 4 − 2 + 1 + 1
  });

  it("correção fora da janela de 12 semanas não abate", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [
        entrada("p1", "2026-08-18", 2, "ajuste", "OS 12 (correção de item)"),
        saida("p1", "2026-10-20", 1),
        saida("p1", "2026-10-21", 1),
        saida("p1", "2026-10-22", 1),
      ],
    });
    expect(explicacaoDe(linhas, "p1").dozeSemanas.vendido).toBe(3);
  });

  it("a correção nunca deixa a venda negativa (a saída original ficou fora da janela)", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { estoque_minimo: 1 })],
      saldos: { p1: 0 },
      movimentos: [entrada("p1", "2026-10-10", 2, "ajuste", "OS 12 (correção de item)")],
    });
    const explicacao = explicacaoDe(linhas, "p1");
    expect(explicacao.dozeSemanas.vendido).toBe(0);
    expect(explicacao.mesPassado.vendido).toBe(0);
    expect(explicacao.ritmoPorDia).toBe(0);
  });
});

describe("montarSugestaoCompra — pouco histórico não gera média (#1102)", () => {
  it("vende de vez em quando (2 dias com saída em 12 semanas), sem mínimo: ter 1 e repor quando sair", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [saida("p1", "2026-10-20", 1), saida("p1", "2026-10-21", 1)],
    });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ consumoPorDia: 0, diasRestantes: null, quantidadeSugerida: 1 });
    expect(linhas[0].explicacao).toMatchObject({
      ritmoPorDia: 0,
      alvo: 1,
      pontoDePedido: 0,
      poucoHistorico: { motivo: "poucas_saidas", diasComSaida: 2, usou: "ter_um" },
    });
  });

  it("com 1 na prateleira, a que vende de vez em quando não entra (nem com pedido a caminho)", () => {
    expect(
      sugestao({
        pecas: [peca("p1")],
        saldos: { p1: 1 },
        movimentos: [saida("p1", "2026-10-20", 1), saida("p1", "2026-10-21", 1)],
        pedidos: [{ status: "pendente", itens: [{ peca_id: "p1", quantidade_pedida: 1, quantidade_recebida: 0 }] }],
      }),
    ).toEqual([]);
  });

  it("peça que nunca vendeu, sem mínimo, fica fora (nem a nova)", () => {
    expect(
      sugestao({
        pecas: [peca("velha"), peca("nova", { criado_em: meioDia("2026-11-01") })],
        saldos: { velha: 0, nova: 0 },
      }),
    ).toEqual([]);
  });

  it("peça nova (cadastrada há menos de 30 dias) não tira média, mesmo vendendo todo dia", () => {
    // Cadastrada em 29/10 (há 12 dias), vendeu 1 por dia desde então.
    const linhas = sugestao({
      pecas: [peca("p1", { criado_em: meioDia("2026-10-29") })],
      saldos: { p1: 0 },
      movimentos: [
        entrada("p1", "2026-10-29", 13, "ajuste", "Estoque inicial (cadastro do produto)"),
        ...vendaTodoDia("p1", "2026-10-29", "2026-11-10", 1),
      ],
    });
    expect(linhas[0]).toMatchObject({ consumoPorDia: 0, diasRestantes: null, quantidadeSugerida: 1 });
    expect(linhas[0].explicacao.poucoHistorico).toEqual({
      motivo: "peca_nova",
      diasComSaida: 13,
      diasDeCadastro: 12,
      usou: "ter_um",
    });
  });

  it("cadastrada há 30 dias já não é peça nova: tira a média", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { criado_em: meioDia("2026-10-11") })],
      saldos: { p1: 0 },
      // O estoque inicial entra no dia do cadastro: antes dele não havia peça.
      movimentos: [
        entrada("p1", "2026-10-11", 31, "ajuste", "Estoque inicial (cadastro do produto)"),
        ...vendaTodoDia("p1", "2026-10-11", "2026-11-10", 1),
      ],
    });
    expect(linhas[0].explicacao.poucoHistorico).toBeNull();
    expect(linhas[0].consumoPorDia).toBe(1);
  });

  it("com mínimo cadastrado, usa o mínimo", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { estoque_minimo: 4 })],
      saldos: { p1: 2 },
      movimentos: [saida("p1", "2026-10-20", 1), saida("p1", "2026-10-21", 1)],
    });
    expect(linhas[0]).toMatchObject({ consumoPorDia: 0, diasRestantes: null, quantidadeSugerida: 2 });
    expect(linhas[0].explicacao).toMatchObject({
      alvo: 4,
      alvoDoMinimo: true,
      poucoHistorico: { motivo: "poucas_saidas", diasComSaida: 2, usou: "minimo" },
    });
  });
});

describe("montarSugestaoCompra — prazo medido do fornecedor (#1102)", () => {
  const pedido = (
    numero: number,
    dataPedido: string,
    status: PedidoParaPrazo["status"] = "recebido",
    fornecedor = "f1",
  ): PedidoParaPrazo => ({ fornecedor_id: fornecedor, numero, data_pedido: dataPedido, status });
  // A entrada que o recebimento grava; a peça pode ser qualquer uma do pedido.
  const chegou = (numero: number, dia: string) => entrada("outra", dia, 1, "compra", `Pedido ${numero}`);

  function prazoDa(dados: { pedidosParaPrazo: PedidoParaPrazo[]; entradasDePedido: MovimentoParaConsumo[] }) {
    const linhas = sugestao({
      pecas: [peca("p1", { estoque_minimo: 1 })],
      saldos: { p1: 0 },
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 10, "2026-11-01")],
      ...dados,
    });
    return explicacaoDe(linhas, "p1").prazo;
  }

  it("mediana dos últimos 5 recebidos; parcial, cancelado, outro fornecedor e outro número não contam", () => {
    const prazo = prazoDa({
      pedidosParaPrazo: [
        pedido(1, "2026-09-01"), // 20 dias, mas é o 6º mais recente: fora
        pedido(2, "2026-09-10"), // 4
        pedido(3, "2026-09-20"), // 9
        pedido(4, "2026-10-01"), // chegou em 2 vezes: vale a última (10/10 → 10 dias)
        pedido(5, "2026-10-10"), // 8
        pedido(6, "2026-10-20"), // 6
        pedido(7, "2026-10-25", "parcial"), // 15: não conta
        pedido(8, "2026-10-28", "cancelado"), // 11: não conta
        pedido(9, "2026-10-05", "recebido", "f2"), // 30: é de outro fornecedor
      ],
      entradasDePedido: [
        chegou(1, "2026-09-21"),
        chegou(2, "2026-09-14"),
        chegou(3, "2026-09-29"),
        chegou(4, "2026-10-02"),
        chegou(4, "2026-10-11"),
        chegou(5, "2026-10-18"),
        chegou(6, "2026-10-26"),
        chegou(66, "2026-11-09"), // "Pedido 66" não é o pedido 6
        chegou(7, "2026-11-09"),
        chegou(8, "2026-11-08"),
        chegou(9, "2026-11-04"),
      ],
    });
    // 4, 6, 8, 9, 10 → a do meio é 8.
    expect(prazo).toEqual({ dias: 8, medido: true, pedidosMedidos: 5, digitado: false });
  });

  it("mediana com número par de pedidos arredonda pra cima; sem entrada achada ou com data trocada fica fora", () => {
    const prazo = prazoDa({
      pedidosParaPrazo: [
        pedido(1, "2026-10-01"), // 4
        pedido(2, "2026-10-05"), // 5
        pedido(3, "2026-10-10"), // 6
        pedido(4, "2026-10-15"), // 9
        pedido(5, "2026-10-20"), // recebido sem entrada achada: fora
        pedido(6, "2026-10-25"), // entrada antes do pedido (−5): fora
      ],
      entradasDePedido: [
        chegou(1, "2026-10-05"),
        chegou(2, "2026-10-10"),
        chegou(3, "2026-10-16"),
        chegou(4, "2026-10-24"),
        chegou(6, "2026-10-20"),
      ],
    });
    // 4, 5, 6, 9 → (5 + 6) / 2 = 5,5 → 6 dias.
    expect(prazo).toEqual({ dias: 6, medido: true, pedidosMedidos: 4, digitado: false });
  });

  it("com menos de 3 pedidos medidos, usa 7 dias", () => {
    const prazo = prazoDa({
      pedidosParaPrazo: [pedido(1, "2026-10-01"), pedido(2, "2026-10-10")],
      entradasDePedido: [chegou(1, "2026-10-03"), chegou(2, "2026-10-12")],
    });
    expect(prazo).toEqual({ dias: 7, medido: false, pedidosMedidos: 2, digitado: false });
  });

  it("sem fornecedor com cotação, usa 7 dias", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { estoque_minimo: 1 })],
      saldos: { p1: 0 },
      pedidosParaPrazo: [pedido(1, "2026-10-01"), pedido(2, "2026-10-05"), pedido(3, "2026-10-10")],
      entradasDePedido: [chegou(1, "2026-10-02"), chegou(2, "2026-10-06"), chegou(3, "2026-10-11")],
    });
    expect(explicacaoDe(linhas, "p1").prazo).toEqual({ dias: 7, medido: false, pedidosMedidos: 0, digitado: false });
  });
});

describe("montarSugestaoCompra — letra ABC da reposição (#1102)", () => {
  it("pela venda das 12 semanas × preço de venda, cortes 80/95; sem preço vai pro C; inativa não pesa", () => {
    const linhas = sugestao({
      pecas: [
        peca("x", { preco_venda: 300 }), // 3 × 300 = 900 (90% do total)
        peca("y", { preco_venda: 20 }), //  4 × 20 = 80 (antes dela: 90% → B)
        peca("z", { preco_venda: 5 }), //   4 × 5 = 20 (antes dela: 98% → C)
        peca("sem-preco", { preco_venda: null }),
        peca("inativa", { preco_venda: 10000, ativo: false }),
      ],
      saldos: { x: 0, y: 0, z: 0, "sem-preco": 0, inativa: 0 },
      movimentos: [
        ...vendaTodoDia("x", "2026-11-01", "2026-11-03", 1),
        ...vendaTodoDia("y", "2026-11-01", "2026-11-04", 1),
        ...vendaTodoDia("z", "2026-11-01", "2026-11-04", 1),
        ...vendaTodoDia("sem-preco", "2026-11-01", "2026-11-05", 1),
        ...vendaTodoDia("inativa", "2026-11-01", "2026-11-05", 1),
      ],
    });
    const letraEFolga = (id: string) => {
      const linha = linhas.find((l) => l.peca_id === id);
      return [linha?.letra, linha?.explicacao.letra, linha?.explicacao.folga];
    };
    expect(letraEFolga("x")).toEqual(["A", "A", 5]);
    expect(letraEFolga("y")).toEqual(["B", "B", 3]);
    expect(letraEFolga("z")).toEqual(["C", "C", 0]);
    expect(letraEFolga("sem-preco")).toEqual(["C", "C", 0]);
  });
});

describe("montarSugestaoCompra — ponto de pedido e quanto ter (#1102)", () => {
  // 1 por dia nas 12 semanas (e em outubro): ritmo 1.
  const umPorDia = (id: string) => vendaTodoDia(id, "2026-08-19", "2026-11-10", 1);
  // Fornecedor que leva 12 dias, medido em 3 pedidos.
  const prazo12 = {
    cotacoes: [cotacao("p1", "f1", "Ana Pneus", 10, "2026-11-01")],
    pedidosParaPrazo: [1, 2, 3].map((numero) => ({
      fornecedor_id: "f1",
      numero,
      data_pedido: `2026-10-0${numero}`,
      status: "recebido" as const,
    })),
    entradasDePedido: [1, 2, 3].map((numero) =>
      entrada("outra", `2026-10-1${numero + 2}`, 1, "compra", `Pedido ${numero}`),
    ),
  };

  it("letra A com prazo de 12 dias: entra com 17 (ritmo × (12 + 5)) e quer ter 32 (ritmo × (12 + 15 + 5))", () => {
    const [linha] = sugestao({
      pecas: [peca("p1", { preco_venda: 100 })],
      saldos: { p1: 17 },
      movimentos: umPorDia("p1"),
      ...prazo12,
    });
    expect(linha.explicacao).toMatchObject({
      prazo: { dias: 12, medido: true },
      letra: "A",
      folga: 5,
      cobertura: 15,
      pontoDePedido: 17,
      alvo: 32,
      alvoDoMinimo: false,
    });
    expect(linha).toMatchObject({ diasRestantes: 17, quantidadeSugerida: 15 });
  });

  it("com 18 (acima do ponto de pedido de 17) não entra", () => {
    expect(
      sugestao({
        pecas: [peca("p1", { preco_venda: 100 })],
        saldos: { p1: 18 },
        movimentos: umPorDia("p1"),
        ...prazo12,
      }),
    ).toEqual([]);
  });

  it("nunca avisa mais tarde que a regra antiga: com prazo 7 e letra C, o ponto de pedido ainda é 15 dias", () => {
    const linhas = sugestao({
      pecas: [peca("entra"), peca("fica")],
      saldos: { entra: 15, fica: 16 },
      movimentos: [...umPorDia("entra"), ...umPorDia("fica")],
    });
    expect(linhas.map((l) => l.peca_id)).toEqual(["entra"]);
    // quanto ter = 1 × (7 + 15 + 0) = 22; tem 15 → comprar 7
    expect(linhas[0]).toMatchObject({ quantidadeSugerida: 7 });
    expect(linhas[0].explicacao).toMatchObject({ pontoDePedido: 15, alvo: 22 });
  });

  it("quanto ter nunca fica abaixo do mínimo (e não soma o mínimo à venda)", () => {
    const linhas = sugestao({
      pecas: [peca("minimo-alto", { estoque_minimo: 40 }), peca("minimo-baixo", { estoque_minimo: 5 })],
      saldos: { "minimo-alto": 10, "minimo-baixo": 10 },
      movimentos: [...umPorDia("minimo-alto"), ...umPorDia("minimo-baixo")],
    });
    const alto = linhas.find((l) => l.peca_id === "minimo-alto");
    const baixo = linhas.find((l) => l.peca_id === "minimo-baixo");
    expect(alto).toMatchObject({ quantidadeSugerida: 30 }); // max(40, 22) − 10
    expect(alto?.explicacao).toMatchObject({ alvo: 40, alvoDoMinimo: true });
    expect(baixo).toMatchObject({ quantidadeSugerida: 12 }); // max(5, 22) − 10
    expect(baixo?.explicacao).toMatchObject({ alvo: 22, alvoDoMinimo: false });
  });
});

describe("montarSugestaoCompra — venda grande (#1102)", () => {
  it("aparece no aviso e continua na conta", () => {
    // 1 por dia nas 12 semanas (84) e mais 30 de uma vez em 12/10: 114.
    // Média da semana = 114 / 12 = 9,5; 3 × 9,5 = 28,5. Em 12/10 saíram 31.
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [...vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1), saida("p1", "2026-10-12", 30)],
    });
    const explicacao = explicacaoDe(linhas, "p1");
    expect(explicacao.vendasGrandes).toEqual([{ dia: "2026-10-12", quantidade: 31 }]);
    expect(explicacao.mediaSemanal).toBe(9.5);
    // Continua na conta: outubro vendeu 31 + 30 = 61 em 31 dias.
    expect(explicacao.dozeSemanas.vendido).toBe(114);
    expect(explicacao.ritmoPorDia).toBe(61 / 31);
  });

  it("venda de todo dia não é venda grande", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1),
    });
    expect(explicacaoDe(linhas, "p1")).toMatchObject({ vendasGrandes: [], mediaSemanal: 7 });
  });

  it("no pouco histórico não há média, então não há venda grande pra avisar", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [saida("p1", "2026-10-20", 5), saida("p1", "2026-10-21", 1)],
    });
    expect(explicacaoDe(linhas, "p1").vendasGrandes).toEqual([]);
  });
});

describe("montarSugestaoCompra — virada de mês no fuso da loja (#1102)", () => {
  // O horário é montado no fuso do processo (`new Date(ano, mês, dia, h, m)`),
  // que é o fuso da loja pro `diaLocal`: passa igual em TZ=UTC e em São Paulo.
  const vendaAs = (quantidade: number, ...quando: [number, number, number, number, number]) => ({
    peca_id: "p1",
    tipo: "saida" as const,
    motivo: "venda" as const,
    quantidade,
    criado_em: new Date(...quando).toISOString(),
  });

  it("23h50 do último dia é do mês passado; 00h10 do dia 1º já não é (1º de março: fevereiro com 28)", () => {
    const linhas = sugestao({
      hoje: "2026-03-01",
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [
        vendaAs(3, 2026, 0, 31, 23, 50), // 31/01 23h50: janeiro
        vendaAs(2, 2026, 1, 1, 0, 10), //   01/02 00h10: fevereiro
        vendaAs(5, 2026, 1, 28, 23, 50), // 28/02 23h50: fevereiro
        vendaAs(7, 2026, 2, 1, 0, 10), //   01/03 00h10: hoje, não é o mês passado
      ],
    });
    const explicacao = explicacaoDe(linhas, "p1");
    expect(explicacao.mesPassado).toMatchObject({ nome: "fevereiro", vendido: 7, diasNoMes: 28 });
    expect(explicacao.dozeSemanas).toMatchObject({ vendido: 17, diasComSaida: 4 });
  });

  it("em ano bissexto, fevereiro tem 29 dias e o dia 29 às 23h50 conta", () => {
    const linhas = sugestao({
      hoje: "2028-03-01",
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [
        vendaAs(1, 2028, 1, 10, 12, 0),
        vendaAs(1, 2028, 1, 20, 12, 0),
        vendaAs(4, 2028, 1, 29, 23, 50),
        vendaAs(9, 2028, 2, 1, 0, 10),
      ],
    });
    expect(explicacaoDe(linhas, "p1").mesPassado).toMatchObject({
      nome: "fevereiro",
      vendido: 6,
      diasNoMes: 29,
    });
  });

  it("em janeiro, o mês passado é dezembro do ano anterior", () => {
    const linhas = sugestao({
      hoje: "2027-01-15",
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [
        vendaAs(1, 2026, 11, 5, 12, 0),
        vendaAs(2, 2026, 11, 31, 23, 50),
        vendaAs(8, 2027, 0, 1, 0, 10),
      ],
    });
    expect(explicacaoDe(linhas, "p1").mesPassado).toMatchObject({
      nome: "dezembro",
      vendido: 3,
      diasNoMes: 31,
    });
  });
});

describe("montarSugestaoCompra — a frase de cada linha (#1102)", () => {
  it("tem os números certos (caso montado à mão)", () => {
    // Pneu de R$ 300, a única peça com venda: letra A, folga 5.
    // Vendeu 1 por dia de 1 a 20/10 e zerou de 21 a 31/10 (11 dias); chegaram
    // 12 em 1º/11 e vendeu 1 por dia de 1 a 10/11. Tem 2 hoje.
    //  - outubro: 20 em 20 dias com estoque = 1 por dia
    //  - 12 semanas: 30 em 84 − 11 = 73 dias com estoque = 0,41 → "0,4"
    //  - usa o maior: 1 por dia (outubro), que ficou 11 dias zerado
    // Fornecedor: 5 pedidos recebidos que levaram 7, 8, 9, 10 e 12 dias →
    // mediana 9. Quanto ter = 1 × (9 + 15 + 5) = 29. Tem 2, já pediu 4:
    // 29 − 2 − 4 = 23.
    const recebido = (numero: number, dataPedido: string): PedidoParaPrazo => ({
      fornecedor_id: "f1",
      numero,
      data_pedido: dataPedido,
      status: "recebido",
    });
    const chegou = (numero: number, dia: string) => entrada("pneu", dia, 1, "compra", `Pedido ${numero}`);
    const [linha] = sugestao({
      pecas: [peca("pneu", { descricao: "Pneu 175/70 R14", preco_venda: 300 })],
      saldos: { pneu: 2 },
      movimentos: [
        ...vendaTodoDia("pneu", "2026-10-01", "2026-10-20", 1),
        entrada("pneu", "2026-11-01", 12),
        ...vendaTodoDia("pneu", "2026-11-01", "2026-11-10", 1),
      ],
      cotacoes: [cotacao("pneu", "f1", "Ana Pneus", 250, "2026-11-01")],
      pedidos: [{ status: "pendente", itens: [{ peca_id: "pneu", quantidade_pedida: 4, quantidade_recebida: 0 }] }],
      pedidosParaPrazo: [
        recebido(1, "2026-08-01"),
        recebido(2, "2026-08-20"),
        recebido(3, "2026-09-05"),
        recebido(4, "2026-09-20"),
        recebido(5, "2026-10-01"),
      ],
      entradasDePedido: [
        chegou(1, "2026-08-08"), // 7
        chegou(2, "2026-08-28"), // 8
        chegou(3, "2026-09-14"), // 9
        chegou(4, "2026-09-30"), // 10
        chegou(5, "2026-10-13"), // 12
      ],
    });
    expect(linha).toMatchObject({ saldo: 2, jaPedido: 4, quantidadeSugerida: 23 });
    // Venda perdida (#1110): 11 dias zerado × 1 por dia = 11; 11 × (300 − 250) = R$ 550,00.
    expect(linha.explicacao.frase.replace(/\u00a0/g, " ")).toBe(
      "Vendeu 20 em outubro (1 por dia) e 30 nas últimas 12 semanas (0,4 por dia), " +
        "contando só os dias com estoque; usei o maior. " +
        "Ficou 11 dias zerado em outubro; contei só os dias com estoque e estimo 11 vendas perdidas " +
        "(R$ 550,00 que deixou de ganhar). " +
        "O fornecedor leva 9 dias (medido nos últimos 5 pedidos). " +
        "O ideal é ter 29 (1 por dia × 29 dias: 9 de prazo, 15 de cobertura e 5 de folga da letra A). " +
        "Tem 2 e já pediu 4: recomendo comprar 23.",
    );
  });

  it("a peça zerada metade do mês diz quantos dias ficou zerada", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 10 },
      movimentos: [...vendaTodoDia("p1", "2026-10-01", "2026-10-15", 1), entrada("p1", "2026-11-01", 10)],
    });
    expect(explicacaoDe(linhas, "p1").frase).toContain(
      "Ficou 16 dias zerado em outubro; contei só os dias com estoque e estimo 16 vendas perdidas " +
        "(sem custo de compra, não dá pra dizer em R$).",
    );
  });

  it("venda grande: o aviso vai no fim", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [...vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1), saida("p1", "2026-10-12", 30)],
    });
    expect(explicacaoDe(linhas, "p1").frase).toMatch(
      / Atenção: em 12\/10 saíram 31 de uma vez \(mais de 3 vezes a média da semana\); continua na conta\.$/,
    );
  });

  it("pouco histórico: vende de vez em quando → ter 1 e repor quando sair", () => {
    const linhas = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [saida("p1", "2026-10-20", 1), saida("p1", "2026-10-21", 1)],
    });
    expect(explicacaoDe(linhas, "p1").frase).toBe(
      "Vende de vez em quando (2 dias com saída nas últimas 12 semanas): não dá pra tirar média. " +
        "Melhor ter 1 e repor quando sair: recomendo comprar 1.",
    );
  });

  it("pouco histórico: peça nova", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { criado_em: meioDia("2026-10-29") })],
      saldos: { p1: 0 },
      movimentos: [entrada("p1", "2026-10-29", 3, "ajuste"), ...vendaTodoDia("p1", "2026-10-29", "2026-10-31", 1)],
    });
    expect(explicacaoDe(linhas, "p1").frase).toBe(
      "Peça nova (cadastrada há 12 dias): ainda não dá pra tirar média. " +
        "Melhor ter 1 e repor quando sair: recomendo comprar 1.",
    );
  });

  it("pouco histórico com mínimo: usa o mínimo; sem venda nenhuma, diz que não vendeu", () => {
    const linhas = sugestao({
      pecas: [peca("raro", { estoque_minimo: 4 }), peca("parado", { estoque_minimo: 4 })],
      saldos: { raro: 2, parado: 1 },
      movimentos: [saida("raro", "2026-10-20", 1)],
    });
    expect(explicacaoDe(linhas, "raro").frase).toBe(
      "Vende de vez em quando (1 dia com saída nas últimas 12 semanas): não dá pra tirar média. " +
        "Usei o mínimo cadastrado (4): recomendo comprar 2.",
    );
    expect(explicacaoDe(linhas, "parado").frase).toBe(
      "Não vendeu nas últimas 12 semanas: não dá pra tirar média. " +
        "Usei o mínimo cadastrado (4): recomendo comprar 3.",
    );
  });

  it("pouco histórico com o pedido a caminho cobrindo tudo", () => {
    const [linha] = sugestao({
      pecas: [peca("p1", { estoque_minimo: 10 })],
      saldos: { p1: 2 },
      pedidos: [{ status: "pendente", itens: [{ peca_id: "p1", quantidade_pedida: 12, quantidade_recebida: 0 }] }],
    });
    expect(linha.explicacao.frase).toBe(
      "Não vendeu nas últimas 12 semanas: não dá pra tirar média. " +
        "Usei o mínimo cadastrado (10). " +
        "Tem 2 e já pediu 12: o que já foi pedido cobre, não precisa comprar agora.",
    );
  });
});

describe("fraseDaSugestao — as variações (#1102)", () => {
  const base: Omit<ExplicacaoDaSugestao, "frase"> = {
    ritmoPorDia: 0.5,
    fonteDoRitmo: "doze_semanas",
    mesPassado: { nome: "outubro", vendido: 6, diasComEstoque: 31, diasNoMes: 31, porDia: 6 / 31 },
    dozeSemanas: { vendido: 42, diasComEstoque: 84, dias: 84, diasComSaida: 30, porDia: 0.5 },
    diasZeradoNoPeriodo: 0,
    poucoHistorico: null,
    vendasGrandes: [],
    mediaSemanal: 3.5,
    prazo: { dias: 7, medido: false, pedidosMedidos: 1, digitado: false },
    letra: "C",
    folga: 0,
    cobertura: 15,
    pontoDePedido: 7.5,
    alvo: 11,
    alvoDoMinimo: false,
    ajuste: null,
    vendaPerdida: null,
  };
  const comFornecedor = { fornecedor: { id: "f1", nome: "Ana Pneus" }, estoque_minimo: null };

  it("o que já foi pedido cobre: não precisa comprar; prazo padrão com menos de 3 pedidos", () => {
    expect(fraseDaSugestao(base, { ...comFornecedor, saldo: 3, jaPedido: 9, quantidadeSugerida: 0 })).toBe(
      "Vendeu 6 em outubro (0,2 por dia) e 42 nas últimas 12 semanas (0,5 por dia), " +
        "contando só os dias com estoque; usei o maior. " +
        "O fornecedor leva 7 dias (padrão: menos de 3 pedidos recebidos). " +
        "O ideal é ter 11 (0,5 por dia × 22 dias: 7 de prazo, 15 de cobertura e 0 de folga da letra C). " +
        "Tem 3 e já pediu 9: o que já foi pedido cobre, não precisa comprar agora.",
    );
  });

  it("quanto ter veio do mínimo; sem fornecedor com cotação; nada pedido", () => {
    const frase = fraseDaSugestao(
      { ...base, alvo: 12, alvoDoMinimo: true },
      { fornecedor: null, estoque_minimo: 12, saldo: 3, jaPedido: 0, quantidadeSugerida: 9 },
    );
    expect(frase).toContain(" Sem fornecedor com cotação: contei 7 dias de entrega. ");
    expect(frase).toMatch(/ O ideal é ter 12 \(o mínimo cadastrado\)\. Tem 3: recomendo comprar 9\.$/);
  });

  it("quanto ter da venda aparece arredondado pra cima, como a compra, e com a conta", () => {
    // 0,52 × 22 = 11,44 → "o ideal é ter 12".
    const frase = fraseDaSugestao(
      { ...base, ritmoPorDia: 0.52, alvo: 11.44 },
      { ...comFornecedor, saldo: 3, jaPedido: 0, quantidadeSugerida: 9 },
    );
    expect(frase).toContain(
      " O ideal é ter 12 (0,52 por dia × 22 dias: 7 de prazo, 15 de cobertura e 0 de folga da letra C). " +
        "Tem 3: recomendo comprar 9.",
    );
  });

  it("a conta do ideal fecha de cabeça: ritmo com 2 casas", () => {
    // 0,712 × 30 = 21,36 → 22. Mostrado: 0,71 × 30 = 21,3 → 22 também.
    const frase = fraseDaSugestao(
      { ...base, ritmoPorDia: 0.712, prazo: { dias: 10, medido: true, pedidosMedidos: 3, digitado: false }, letra: "A", folga: 5, alvo: 21.36 },
      { ...comFornecedor, saldo: 0, jaPedido: 0, quantidadeSugerida: 22 },
    );
    expect(frase).toContain(
      " O ideal é ter 22 (0,71 por dia × 30 dias: 10 de prazo, 15 de cobertura e 5 de folga da letra A). ",
    );
  });

  it("quando 2 casas não fecham a conta, mostra as casas que fecham", () => {
    // 0,7004 × 30 = 21,012 → 22; mas 0,70 × 30 = 21 daria 21. Com 4 casas fecha.
    const frase = fraseDaSugestao(
      { ...base, ritmoPorDia: 0.7004, prazo: { dias: 10, medido: true, pedidosMedidos: 3, digitado: false }, letra: "A", folga: 5, alvo: 21.012 },
      { ...comFornecedor, saldo: 0, jaPedido: 0, quantidadeSugerida: 22 },
    );
    expect(frase).toContain(" O ideal é ter 22 (0,7004 por dia × 30 dias: ");
  });

  it("dias zerado: nas 12 semanas, e no singular", () => {
    expect(
      fraseDaSugestao(
        { ...base, diasZeradoNoPeriodo: 5 },
        { ...comFornecedor, saldo: 3, jaPedido: 0, quantidadeSugerida: 8 },
      ),
    ).toContain(" Ficou 5 dias zerado nas últimas 12 semanas; contei só os dias com estoque. ");
    expect(
      fraseDaSugestao(
        { ...base, fonteDoRitmo: "mes_passado", diasZeradoNoPeriodo: 1 },
        { ...comFornecedor, saldo: 3, jaPedido: 0, quantidadeSugerida: 8 },
      ),
    ).toContain(" Ficou 1 dia zerado em outubro; contei só os dias com estoque. ");
  });

  it("mês sem estoque nenhum e ritmo pequeno não viram \"0 por dia\"", () => {
    const frase = fraseDaSugestao(
      {
        ...base,
        mesPassado: { ...base.mesPassado, vendido: 0, diasComEstoque: 0, porDia: null },
        dozeSemanas: { ...base.dozeSemanas, vendido: 3, porDia: 3 / 84 },
      },
      { ...comFornecedor, saldo: 0, jaPedido: 0, quantidadeSugerida: 1 },
    );
    expect(frase).toMatch(
      /^Vendeu 0 em outubro \(sem estoque o mês todo\) e 3 nas últimas 12 semanas \(0,04 por dia\),/,
    );
  });

  it("duas vendas grandes", () => {
    const frase = fraseDaSugestao(
      {
        ...base,
        vendasGrandes: [
          { dia: "2026-10-12", quantidade: 31 },
          { dia: "2026-10-20", quantidade: 15 },
        ],
      },
      { ...comFornecedor, saldo: 0, jaPedido: 0, quantidadeSugerida: 11 },
    );
    const aviso =
      " Atenção: em 12/10 saíram 31 e em 20/10 saíram 15 de uma vez " +
      "(mais de 3 vezes a média da semana); continua na conta.";
    expect(frase.slice(-aviso.length)).toBe(aviso);
  });
});

describe("montarSugestaoCompra — revisão final (#1102)", () => {
  it("reconhece o pedido que veio de nota importada pelo XML (o texto de observacaoDaImportacao)", () => {
    const chave = "35261012345678000190550010000012341000012345";
    expect(ehPedidoDeNotaImportada(`Importado da NFe nº 1234 (chave ${chave})`)).toBe(true);
    expect(ehPedidoDeNotaImportada(`Importado de nota fiscal XML (chave ${chave})`)).toBe(true);
    expect(ehPedidoDeNotaImportada("Importado da NFe nº 1234")).toBe(true); // de antes da #1020, sem chave
    expect(ehPedidoDeNotaImportada("Importado de nota fiscal XML")).toBe(true);
    expect(ehPedidoDeNotaImportada(`Pedido por telefone; nota com chave ${chave}`)).toBe(true);
    expect(ehPedidoDeNotaImportada("Entregar na terça")).toBe(false);
    expect(ehPedidoDeNotaImportada("")).toBe(false);
    expect(ehPedidoDeNotaImportada(null)).toBe(false);
    expect(ehPedidoDeNotaImportada(undefined)).toBe(false);
  });

  describe("pedido de nota importada não mede prazo (nasce recebido no mesmo dia: daria 0)", () => {
    const nota = (numero: number, dia: string): PedidoParaPrazo => ({
      fornecedor_id: "f1",
      numero,
      data_pedido: dia,
      status: "recebido",
      observacao: `Importado da NFe nº ${numero}00 (chave 3526101234567800019055001000001234100001234${numero})`,
    });
    const real = (numero: number, dia: string): PedidoParaPrazo => ({
      fornecedor_id: "f1",
      numero,
      data_pedido: dia,
      status: "recebido",
      observacao: null,
    });
    const chegou = (numero: number, dia: string) => entrada("outra", dia, 1, "compra", `Pedido ${numero}`);
    const prazoDa = (pedidosParaPrazo: PedidoParaPrazo[], entradasDePedido: MovimentoParaConsumo[]) =>
      explicacaoDe(
        sugestao({
          pecas: [peca("p1", { estoque_minimo: 1 })],
          saldos: { p1: 0 },
          cotacoes: [cotacao("p1", "f1", "Ana Pneus", 10, "2026-11-01")],
          pedidosParaPrazo,
          entradasDePedido,
        }),
        "p1",
      ).prazo;

    it("5 notas importadas: prazo padrão de 7 dias, não 0", () => {
      const dias = ["2026-10-01", "2026-10-08", "2026-10-15", "2026-10-22", "2026-10-29"];
      expect(
        prazoDa(
          dias.map((dia, i) => nota(i + 1, dia)),
          dias.map((dia, i) => chegou(i + 1, dia)),
        ),
      ).toEqual({ dias: 7, medido: false, pedidosMedidos: 0, digitado: false });
    });

    it("3 notas + 3 pedidos de verdade: mede só os de verdade", () => {
      expect(
        prazoDa(
          [
            real(1, "2026-09-01"), // 10
            real(2, "2026-09-10"), // 12
            real(3, "2026-09-20"), // 14
            nota(4, "2026-10-20"),
            nota(5, "2026-10-25"),
            nota(6, "2026-10-30"),
          ],
          [
            chegou(1, "2026-09-11"),
            chegou(2, "2026-09-22"),
            chegou(3, "2026-10-04"),
            chegou(4, "2026-10-20"),
            chegou(5, "2026-10-25"),
            chegou(6, "2026-10-30"),
          ],
        ),
      ).toEqual({ dias: 12, medido: true, pedidosMedidos: 3, digitado: false });
    });
  });

  describe("mês passado com poucos dias de estoque não entra na comparação", () => {
    it("zerada o mês todo, chegaram 4 e saíram 4 no dia 30: não vira 4 por dia", () => {
      // Setembro: 1 por dia de 1 a 10 e zerou. Outubro: só o dia 30 (4 e 4).
      // 12 semanas: 14 vendidos em 13 (19 a 31/08) + 10 + 1 = 24 dias com
      // estoque = 0,583 por dia. Outubro (4 em 1 dia) teria dado 4 por dia e
      // quanto ter 4 × 22 = 88; com as 12 semanas, 0,583 × 22 = 12,8 → 13.
      const linhas = sugestao({
        pecas: [peca("p1")],
        saldos: { p1: 0 },
        movimentos: [
          ...vendaTodoDia("p1", "2026-09-01", "2026-09-10", 1),
          entrada("p1", "2026-10-30", 4),
          saida("p1", "2026-10-30", 4),
        ],
      });
      const explicacao = explicacaoDe(linhas, "p1");
      expect(explicacao.mesPassado).toMatchObject({ vendido: 4, diasComEstoque: 1, porDia: 4 });
      expect(explicacao.fonteDoRitmo).toBe("doze_semanas");
      expect(explicacao.ritmoPorDia).toBeCloseTo(14 / 24, 10);
      expect(linhas[0].quantidadeSugerida).toBe(13);
      expect(explicacao.frase).toMatch(
        /^Vendeu 4 em outubro \(só 1 dia com estoque: pouco pra valer\) e 14 nas últimas 12 semanas \(0,6 por dia\), contando só os dias com estoque; usei as 12 semanas\. /,
      );
    });

    it("com 7 dias de estoque no mês, o mês passado vale; com 6, não", () => {
      const comDias = (dias: number) =>
        explicacaoDe(
          sugestao({
            pecas: [peca("p1")],
            saldos: { p1: 0 },
            movimentos: vendaTodoDia("p1", "2026-10-01", `2026-10-0${dias}`, 2),
          }),
          "p1",
        );
      expect(comDias(7)).toMatchObject({ fonteDoRitmo: "mes_passado", ritmoPorDia: 2 });
      expect(comDias(6).fonteDoRitmo).toBe("doze_semanas");
    });
  });

  describe("dias antes de a peça existir não contam (nem com estoque, nem zerado)", () => {
    it("criada em 22/10 e nunca zerou: não diz que ficou 43 dias zerada", () => {
      const linhas = sugestao({
        hoje: "2026-12-01",
        pecas: [peca("p1", { criado_em: meioDia("2026-10-22") })],
        saldos: { p1: 9 },
        movimentos: [
          entrada("p1", "2026-10-22", 50, "ajuste", "Estoque inicial (cadastro do produto)"),
          ...vendaTodoDia("p1", "2026-10-22", "2026-12-01", 1),
        ],
      });
      const explicacao = explicacaoDe(linhas, "p1");
      expect(explicacao.dozeSemanas).toMatchObject({ vendido: 41, diasComEstoque: 41 });
      expect(explicacao.diasZeradoNoPeriodo).toBe(0);
      expect(explicacao.frase).not.toContain("zerado");
    });

    it("sem a entrada do estoque inicial, os dias antes do cadastro também não viram dia com estoque", () => {
      // Cadastrada em 05/11 com saldo lançado de outro jeito: o saldo
      // reconstruído "existiria" antes do cadastro. Novembro: 52 vendidos em
      // 26 dias (5 a 30/11) = 2 por dia, e não 52 / 30.
      const linhas = sugestao({
        hoje: "2026-12-10",
        pecas: [peca("p1", { criado_em: meioDia("2026-11-05") })],
        saldos: { p1: 5 },
        movimentos: [
          ...vendaTodoDia("p1", "2026-11-05", "2026-11-30", 2),
          ...vendaTodoDia("p1", "2026-12-01", "2026-12-10", 1),
        ],
      });
      const explicacao = explicacaoDe(linhas, "p1");
      expect(explicacao.mesPassado).toMatchObject({ vendido: 52, diasComEstoque: 26, porDia: 2 });
      expect(explicacao.dozeSemanas.diasComEstoque).toBe(36);
      expect(explicacao.diasZeradoNoPeriodo).toBe(0);
    });
  });
});

describe("montarSugestaoCompra — quem entra e quanto", () => {
  it("peça sem histórico de saída entra pelo mínimo, sem ritmo e sem dias restantes", () => {
    const [linha, ...resto] = sugestao({
      pecas: [peca("p1", { estoque_minimo: 4 }), peca("p2")],
      saldos: { p1: 1, p2: 0 },
    });
    // p2: zerada, mas sem mínimo e sem saída nenhuma — nada diz que falta.
    expect(resto).toEqual([]);
    expect(linha).toMatchObject({
      peca_id: "p1",
      saldo: 1,
      estoque_minimo: 4,
      consumoPorDia: 0,
      diasRestantes: null,
      jaPedido: 0,
      quantidadeSugerida: 3,
    });
  });

  it("saldo negativo fica fora, mesmo com mínimo e com venda de todo dia", () => {
    expect(
      sugestao({
        pecas: [peca("p1", { estoque_minimo: 4 }), peca("p2")],
        saldos: { p1: -2, p2: -2 },
        movimentos: [
          ...vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1),
          ...vendaTodoDia("p2", "2026-08-19", "2026-11-10", 1),
        ],
      }),
    ).toEqual([]);
  });

  it("peça inativa fica fora", () => {
    expect(
      sugestao({ pecas: [peca("p1", { estoque_minimo: 4, ativo: false })], saldos: { p1: 0 } }),
    ).toEqual([]);
  });

  it("peça que não está no mapa de saldos conta como saldo zero", () => {
    const [linha] = sugestao({ pecas: [peca("p1", { estoque_minimo: 2 })] });
    expect(linha).toMatchObject({ saldo: 0, quantidadeSugerida: 2 });
  });

  it("cauda de ponto flutuante não vira uma unidade a mais", () => {
    // Vendeu 25 em 11 dias de outubro e zerou até hoje: ritmo 25 / 11.
    // Quanto ter = 25 / 11 × 22 = 50 na conta, mas 50.00000000000001 no
    // computador: sem o arredondamento antes do ceil, sugeriria 51.
    const [linha] = sugestao({
      pecas: [peca("p1")],
      saldos: { p1: 0 },
      movimentos: [
        saida("p1", "2026-10-01", 3),
        ...vendaTodoDia("p1", "2026-10-02", "2026-10-10", 2),
        saida("p1", "2026-10-11", 4),
      ],
    });
    expect(linha.explicacao.ritmoPorDia).toBe(25 / 11);
    expect(linha.quantidadeSugerida).toBe(50);
  });
});

describe("montarSugestaoCompra — o que já está pedido", () => {
  const item = (pedida: number, recebida: number) => ({
    peca_id: "p1",
    quantidade_pedida: pedida,
    quantidade_recebida: recebida,
  });

  it("pedido pendente e parcial descontam o que falta chegar", () => {
    const [linha] = sugestao({
      pecas: [peca("p1", { estoque_minimo: 10 })],
      saldos: { p1: 0 },
      pedidos: [
        { status: "pendente", itens: [item(3, 0)] }, // faltam 3
        { status: "parcial", itens: [item(5, 2)] }, // faltam 3
      ],
    });
    expect(linha).toMatchObject({ jaPedido: 6, quantidadeSugerida: 4 });
  });

  it("recebido e cancelado não descontam", () => {
    const [linha] = sugestao({
      pecas: [peca("p1", { estoque_minimo: 10 })],
      saldos: { p1: 0 },
      pedidos: [
        { status: "recebido", itens: [item(10, 4)] }, // fechado com falta: não vem mais
        { status: "cancelado", itens: [item(7, 0)] },
      ],
    });
    expect(linha).toMatchObject({ jaPedido: 0, quantidadeSugerida: 10 });
  });

  it("item que chegou a mais não vira desconto negativo", () => {
    const [linha] = sugestao({
      pecas: [peca("p1", { estoque_minimo: 10 })],
      saldos: { p1: 0 },
      pedidos: [{ status: "parcial", itens: [item(2, 5), item(4, 1)] }],
    });
    expect(linha.jaPedido).toBe(3);
  });

  it("item de outra peça no mesmo pedido não desconta", () => {
    const [linha] = sugestao({
      pecas: [peca("p1", { estoque_minimo: 10 })],
      saldos: { p1: 0 },
      pedidos: [
        { status: "pendente", itens: [{ peca_id: "p2", quantidade_pedida: 8, quantidade_recebida: 0 }] },
      ],
    });
    expect(linha.jaPedido).toBe(0);
  });

  it("com tudo já pedido, a peça continua na lista com sugestão zero", () => {
    const [linha] = sugestao({
      pecas: [peca("p1", { estoque_minimo: 10 })],
      saldos: { p1: 2 },
      pedidos: [{ status: "pendente", itens: [item(12, 0)] }],
    });
    expect(linha).toMatchObject({ jaPedido: 12, quantidadeSugerida: 0 });
  });
});

function cotacao(
  pecaId: string,
  fornecedorId: string,
  nome: string,
  preco: number,
  dia: string,
): CotacaoParaSugestao {
  return { peca_id: pecaId, fornecedor_id: fornecedorId, fornecedor_nome: nome, preco, criado_em: meioDia(dia) };
}

describe("totalDaLinha", () => {
  it("fecha no centavo", () => {
    expect(totalDaLinha(3, 0.1)).toBe(0.3); // 0.30000000000000004 sem arredondar
    expect(totalDaLinha(3, 33.335)).toBe(100.01);
  });
});

describe("montarSugestaoCompra — fornecedor e preço", () => {
  const p1 = peca("p1", { estoque_minimo: 3 });

  it("peça sem cotação fica sem fornecedor, sem preço e sem total", () => {
    const [linha] = sugestao({
      pecas: [p1],
      saldos: { p1: 0 },
      cotacoes: [cotacao("outra", "f1", "Ana Pneus", 10, "2026-11-01")],
    });
    expect(linha).toMatchObject({ fornecedor: null, preco: null, total: null });
  });

  it("escolhe o mais barato e calcula o total", () => {
    const [linha] = sugestao({
      pecas: [p1],
      saldos: { p1: 0 },
      cotacoes: [
        cotacao("p1", "f1", "Ana Pneus", 120.5, "2026-11-01"),
        cotacao("p1", "f2", "Bruno Peças", 99.9, "2026-11-01"),
      ],
    });
    expect(linha).toMatchObject({
      fornecedor: { id: "f2", nome: "Bruno Peças" },
      preco: 99.9,
      total: 299.7,
    });
  });

  it("dois fornecedores com o mesmo preço: desempata pelo nome", () => {
    const [linha] = sugestao({
      pecas: [p1],
      saldos: { p1: 0 },
      cotacoes: [
        // o id "a" viria primeiro; o nome "Zeca" vem depois de "Ágata"
        cotacao("p1", "a", "Zeca Pneus", 50, "2026-11-01"),
        cotacao("p1", "b", "Ágata Distribuidora", 50, "2026-11-01"),
      ],
    });
    expect(linha.fornecedor).toEqual({ id: "b", nome: "Ágata Distribuidora" });
  });

  it("vale a última cotação de cada fornecedor, mesmo mais cara que uma antiga", () => {
    const [linha] = sugestao({
      pecas: [p1],
      saldos: { p1: 0 },
      cotacoes: [
        cotacao("p1", "f1", "Ana Pneus", 40, "2026-09-01"), // antiga, não vale mais
        cotacao("p1", "f1", "Ana Pneus", 80, "2026-11-01"),
        cotacao("p1", "f2", "Bruno Peças", 70, "2026-10-01"),
      ],
    });
    expect(linha).toMatchObject({ fornecedor: { id: "f2", nome: "Bruno Peças" }, preco: 70, total: 210 });
  });
});

describe("montarSugestaoCompra — ordem (#1102)", () => {
  it("zerado e vendendo → abaixo do ponto de pedido → letra → dias que dura → descrição", () => {
    const todoDia = (id: string, quantidade: number) => vendaTodoDia(id, "2026-08-19", "2026-11-10", quantidade);
    const linhas = sugestao({
      pecas: [
        peca("min-b", { descricao: "Óleo", estoque_minimo: 5 }),
        peca("min-a", { descricao: "Água de bateria", estoque_minimo: 5 }),
        peca("pos-c", { descricao: "Bico", preco_venda: 1 }),
        peca("pos-a", { descricao: "Amortecedor", preco_venda: 100 }),
        peca("pos-a2", { descricao: "Pneu", preco_venda: 100 }),
        peca("raro", { descricao: "Anel" }),
        peca("zero-c", { descricao: "Válvula", preco_venda: 1 }),
      ],
      saldos: { "min-b": 3, "min-a": 1, "pos-c": 2, "pos-a": 100, "pos-a2": 50, raro: 0, "zero-c": 0 },
      movimentos: [
        ...todoDia("zero-c", 1), //  C, zerada e vendendo
        ...todoDia("pos-a", 10), //  A, dura 10 dias
        ...todoDia("pos-a2", 10), // A, dura 5 dias
        ...todoDia("pos-c", 1), //   C, dura 2 dias
        saida("raro", "2026-10-20", 1), // pouco histórico, zerada: também é "zerado e vendendo"
        saida("raro", "2026-10-21", 1),
      ],
    });
    expect(linhas.map((l) => l.peca_id)).toEqual([
      "zero-c", // zerado e vendendo, dura 0 dias
      "raro", //   zerado e vendendo, sem ritmo (dias que dura vazio vai por último no grupo)
      "pos-a2", // abaixo do ponto de pedido, A, 5 dias
      "pos-a", //  abaixo do ponto de pedido, A, 10 dias
      "pos-c", //  abaixo do ponto de pedido, C, 2 dias (a letra vem antes dos dias)
      "min-a", //  pelo mínimo, sem venda: pela descrição
      "min-b",
    ]);
  });
});

describe("agruparPorFornecedor", () => {
  const bruno = { id: "f2", nome: "Bruno Peças" };
  const ana = { id: "f1", nome: "Ana Pneus" };

  it("um grupo por fornecedor, em ordem de nome, itens na ordem de entrada", () => {
    const grupos = agruparPorFornecedor([
      { peca_id: "p1", descricao: "Pneu", quantidade: 4, fornecedor: bruno, preco: 300 },
      { peca_id: "p2", descricao: "Válvula", quantidade: 10, fornecedor: ana, preco: 2.5 },
      { peca_id: "p3", descricao: "Bico", quantidade: 3, fornecedor: bruno, preco: 0.1 },
    ]);
    expect(grupos).toEqual([
      {
        fornecedor: ana,
        itens: [{ peca_id: "p2", descricao: "Válvula", quantidade: 10, preco: 2.5, total: 25 }],
        total: 25,
      },
      {
        fornecedor: bruno,
        itens: [
          { peca_id: "p1", descricao: "Pneu", quantidade: 4, preco: 300, total: 1200 },
          { peca_id: "p3", descricao: "Bico", quantidade: 3, preco: 0.1, total: 0.3 },
        ],
        total: 1200.3,
      },
    ]);
  });

  it("deixa de fora item sem fornecedor, sem preço ou com quantidade zero", () => {
    const grupos = agruparPorFornecedor([
      { peca_id: "p1", descricao: "Sem fornecedor", quantidade: 4, fornecedor: null, preco: 10 },
      { peca_id: "p2", descricao: "Sem preço", quantidade: 4, fornecedor: ana, preco: null },
      { peca_id: "p3", descricao: "Já pedido", quantidade: 0, fornecedor: ana, preco: 10 },
      { peca_id: "p4", descricao: "Negativo", quantidade: -1, fornecedor: ana, preco: 10 },
      { peca_id: "p5", descricao: "Vai", quantidade: 1, fornecedor: ana, preco: 10 },
    ]);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].itens.map((i) => i.peca_id)).toEqual(["p5"]);
    expect(grupos[0].total).toBe(10);
  });

  it("o total do grupo fecha no centavo", () => {
    const [grupo] = agruparPorFornecedor([
      { peca_id: "p1", descricao: "A", quantidade: 1, fornecedor: ana, preco: 0.1 },
      { peca_id: "p2", descricao: "B", quantidade: 1, fornecedor: ana, preco: 0.2 },
    ]);
    expect(grupo.total).toBe(0.3); // 0.30000000000000004 numa soma direta
  });

  it("sem nada pra comprar, nenhum grupo", () => {
    expect(agruparPorFornecedor([])).toEqual([]);
  });
});

describe("lerQuantidadeDigitada (a caixa \"Comprar\" da Sugestão de compra)", () => {
  it("aceita inteiro e até 2 casas, com vírgula ou ponto (litro de óleo)", () => {
    expect(lerQuantidadeDigitada("7")).toBe(7);
    expect(lerQuantidadeDigitada("2,5")).toBe(2.5);
    expect(lerQuantidadeDigitada("2.25")).toBe(2.25);
    expect(lerQuantidadeDigitada(" 3 ")).toBe(3);
  });

  it("vazio vale 0: a pessoa apagou, a peça sai do pedido", () => {
    expect(lerQuantidadeDigitada("")).toBe(0);
  });

  it("negativo, 3 casas, texto e número que não cabe no banco são inválidos (null), nunca 0 calado", () => {
    expect(lerQuantidadeDigitada("-1")).toBeNull();
    expect(lerQuantidadeDigitada("1,234")).toBeNull();
    expect(lerQuantidadeDigitada("abc")).toBeNull();
    expect(lerQuantidadeDigitada("1e3")).toBeNull();
    expect(lerQuantidadeDigitada("10000000000")).toBeNull();
  });
});

describe("montarSugestaoCompra — sugestão 0 sem nada pedido sai da lista (revisão do #989)", () => {
  it("peça no mínimo sem venda (mínimo 4, saldo 4) não aparece com \"Comprar 0\"", () => {
    const linhas = montarSugestaoCompra({
      pecas: [peca("p1", { estoque_minimo: 4 })],
      saldos: new Map([["p1", 4]]),
      movimentos: [],
      cotacoes: [],
      pedidos: [],
      pedidosParaPrazo: [],
      entradasDePedido: [],
      hoje: HOJE,
    });
    expect(linhas).toEqual([]);
  });

  it("com pedido pendente cobrindo tudo, continua na lista (mostra o \"Já pedido\")", () => {
    const linhas = montarSugestaoCompra({
      pecas: [peca("p1", { estoque_minimo: 4 })],
      saldos: new Map([["p1", 2]]),
      movimentos: [],
      cotacoes: [],
      pedidos: [{ status: "pendente", itens: [{ peca_id: "p1", quantidade_pedida: 2, quantidade_recebida: 0 }] }],
      pedidosParaPrazo: [],
      entradasDePedido: [],
      hoje: HOJE,
    });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ quantidadeSugerida: 0, jaPedido: 2 });
  });
});

// --- O mini gráfico do "Por quê?" da tela Comprar (#1104) -----------------

describe("diasDoGraficoDaPeca — venda por dia e os dias zerados (#1104)", () => {
  it("devolve as 12 semanas, do mais velho pra hoje, com a venda de cada dia", () => {
    const dias = diasDoGraficoDaPeca({
      movimentos: [saida("p1", "2026-11-09", 2), saida("p1", "2026-11-10", 1), saida("p2", "2026-11-10", 9)],
      pecaId: "p1",
      saldoHoje: 5,
      criadaEm: meioDia("2025-01-01"),
      hoje: HOJE,
    });
    expect(dias).toHaveLength(84);
    expect(dias[0].dia).toBe("2026-08-19");
    expect(dias[83]).toEqual({ dia: "2026-11-10", vendido: 1, zerado: false, antesDoCadastro: false });
    expect(dias[82]).toEqual({ dia: "2026-11-09", vendido: 2, zerado: false, antesDoCadastro: false });
  });

  it("marca zerado o dia que começou sem saldo e não vendeu, igual à conta do ritmo", () => {
    // Hoje tem 3; entraram 3 no dia 05/11. Antes disso, o saldo era 0.
    const movimentos = [entrada("p1", "2026-11-05", 3)];
    const dias = diasDoGraficoDaPeca({
      movimentos,
      pecaId: "p1",
      saldoHoje: 3,
      criadaEm: meioDia("2025-01-01"),
      hoje: HOJE,
    });
    const zerados = dias.filter((d) => d.zerado).length;
    // Do dia 19/08 ao 05/11 (o dia em que começou sem nada) = 79 dias zerados.
    expect(zerados).toBe(79);
    expect(dias.find((d) => d.dia === "2026-11-06")?.zerado).toBe(false);
    // O mesmo número que a explicação usa (12 semanas menos os dias com estoque).
    const explicacao = explicacaoDe(
      sugestao({ pecas: [peca("p1", { estoque_minimo: 10 })], saldos: { p1: 3 }, movimentos }),
      "p1",
    );
    expect(explicacao.dozeSemanas.dias - explicacao.dozeSemanas.diasComEstoque).toBe(zerados);
  });

  it("dia antes do cadastro não é zerado nem venda", () => {
    const dias = diasDoGraficoDaPeca({
      movimentos: [],
      pecaId: "p1",
      saldoHoje: 0,
      criadaEm: meioDia("2026-11-08"),
      hoje: HOJE,
    });
    expect(dias.find((d) => d.dia === "2026-11-07")).toEqual({
      dia: "2026-11-07",
      vendido: 0,
      zerado: false,
      antesDoCadastro: true,
    });
    expect(dias.filter((d) => d.zerado).map((d) => d.dia)).toEqual(["2026-11-08", "2026-11-09", "2026-11-10"]);
  });
});

// --- Preços e margem (#1110) ----------------------------------------------

/** Cotação de fornecedor inativo (ainda conta como custo da última compra). */
function inativa(c: CotacaoParaSugestao): CotacaoParaSugestao {
  return { ...c, fornecedor_ativo: false };
}

describe("ultimoCustoPorPeca — o custo da última compra (#1110)", () => {
  it("é a cotação mais recente da peça, de qualquer fornecedor, até de inativo", () => {
    const custos = ultimoCustoPorPeca([
      cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01"),
      inativa(cotacao("p1", "f2", "Bruno Peças", 120, "2026-11-01")),
      cotacao("p1", "f3", "Caio", 90, "2026-09-01"),
      cotacao("p2", "f1", "Ana Pneus", 30, "2026-08-01"),
    ]);
    expect(custos.get("p1")).toEqual({
      preco: 120,
      fornecedor: { id: "f2", nome: "Bruno Peças" },
      criado_em: meioDia("2026-11-01"),
    });
    expect(custos.get("p2")?.preco).toBe(30);
    expect(custos.has("p3")).toBe(false);
  });

  it("duas cotações no mesmo instante: vale o preço maior (conservador)", () => {
    const custos = ultimoCustoPorPeca([
      cotacao("p1", "f1", "Ana Pneus", 100, "2026-11-01"),
      cotacao("p1", "f2", "Bruno Peças", 110, "2026-11-01"),
      cotacao("p1", "f3", "Caio", 105, "2026-11-01"),
    ]);
    expect(custos.get("p1")?.preco).toBe(110);
    expect(custos.get("p1")?.fornecedor.id).toBe("f2");
  });
});

describe("altasDePreco — \"Subiu de preço\" (#1110)", () => {
  const pneu = peca("p1", { descricao: "Pneu 175/70 R14" });

  it("10% exato acima da anterior do mesmo fornecedor entra (100 → 110)", () => {
    const altas = altasDePreco({
      pecas: [pneu],
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01"), cotacao("p1", "f1", "Ana Pneus", 110, "2026-11-01")],
    });
    expect(altas).toEqual([
      {
        peca_id: "p1",
        descricao: "Pneu 175/70 R14",
        fornecedor: { id: "f1", nome: "Ana Pneus" },
        antes: 100,
        agora: 110,
        diferenca: 10,
        percentual: 0.1,
        quando: meioDia("2026-11-01"),
        maisBarato: null,
      },
    ]);
  });

  it("a mesma compra gravada duas vezes no preço novo (pedido e depois o XML) não apaga a alta", () => {
    // 100 → 120 no pedido, e o XML da mesma compra grava 120 de novo: a
    // anterior que vale é a de preço DIFERENTE (100), senão a alta some.
    const altas = altasDePreco({
      pecas: [pneu],
      cotacoes: [
        cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01"),
        cotacao("p1", "f1", "Ana Pneus", 120, "2026-11-01"),
        cotacao("p1", "f1", "Ana Pneus", 120, "2026-11-04"),
      ],
    });
    expect(altas.map((a) => [a.antes, a.agora, a.quando])).toEqual([[100, 120, meioDia("2026-11-04")]]);
  });

  it("10% exato com centavos entra (19,90 → 21,89), mesmo com a conta de ponto flutuante", () => {
    // 19,90 × 1,1 = 21,890000000000004 no computador: comparar em reais deixaria de fora.
    const altas = altasDePreco({
      pecas: [pneu],
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 19.9, "2026-10-01"), cotacao("p1", "f1", "Ana Pneus", 21.89, "2026-11-01")],
    });
    expect(altas).toHaveLength(1);
    expect(altas[0]).toMatchObject({ antes: 19.9, agora: 21.89, diferenca: 1.99, percentual: 0.1 });
  });

  it("9% não entra (100 → 109), nem 21,88 (um centavo abaixo dos 10%)", () => {
    expect(
      altasDePreco({
        pecas: [pneu],
        cotacoes: [cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01"), cotacao("p1", "f1", "Ana Pneus", 109, "2026-11-01")],
      }),
    ).toEqual([]);
    expect(
      altasDePreco({
        pecas: [pneu],
        cotacoes: [cotacao("p1", "f1", "Ana Pneus", 19.9, "2026-10-01"), cotacao("p1", "f1", "Ana Pneus", 21.88, "2026-11-01")],
      }),
    ).toEqual([]);
  });

  it("compara com a ANTERIOR do mesmo fornecedor, não com a de outro nem com a mais antiga", () => {
    const altas = altasDePreco({
      pecas: [pneu],
      cotacoes: [
        cotacao("p1", "f1", "Ana Pneus", 50, "2026-08-01"), // a mais antiga: não é a anterior
        cotacao("p1", "f1", "Ana Pneus", 105, "2026-10-01"),
        cotacao("p1", "f2", "Bruno Peças", 80, "2026-10-15"), // outro fornecedor: não conta como "anterior"
        cotacao("p1", "f1", "Ana Pneus", 110, "2026-11-01"), // 105 → 110 = 4,8%: não é alta
      ],
    });
    expect(altas).toEqual([]);
  });

  it("fornecedor inativo e peça inativa não entram", () => {
    const cotacoes = [
      inativa(cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01")),
      inativa(cotacao("p1", "f1", "Ana Pneus", 150, "2026-11-01")),
      cotacao("p2", "f2", "Bruno Peças", 100, "2026-10-01"),
      cotacao("p2", "f2", "Bruno Peças", 150, "2026-11-01"),
    ];
    expect(altasDePreco({ pecas: [pneu, peca("p2", { ativo: false })], cotacoes })).toEqual([]);
  });

  it("anterior zero não vira alta (não dá pra dizer quanto subiu)", () => {
    expect(
      altasDePreco({
        pecas: [pneu],
        cotacoes: [cotacao("p1", "f1", "Ana Pneus", 0, "2026-10-01"), cotacao("p1", "f1", "Ana Pneus", 50, "2026-11-01")],
      }),
    ).toEqual([]);
  });

  it("mostra o outro fornecedor ATIVO mais barato, pela última cotação dele", () => {
    const altas = altasDePreco({
      pecas: [pneu],
      cotacoes: [
        cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01"),
        cotacao("p1", "f1", "Ana Pneus", 120, "2026-11-01"),
        cotacao("p1", "f2", "Bruno Peças", 90, "2026-08-01"), // antiga: a última do Bruno é 115
        cotacao("p1", "f2", "Bruno Peças", 115, "2026-10-20"),
        cotacao("p1", "f3", "Zeca", 105, "2026-10-10"),
        cotacao("p1", "f4", "Ágata", 105, "2026-10-12"), // empata com Zeca: o nome desempata
        inativa(cotacao("p1", "f5", "Inativo", 60, "2026-10-30")), // mais barato, mas inativo
      ],
    });
    expect(altas[0].maisBarato).toEqual({ fornecedor: { id: "f4", nome: "Ágata" }, preco: 105 });
  });

  it("o outro fornecedor só aparece se for mais barato que o preço novo", () => {
    const altas = altasDePreco({
      pecas: [pneu],
      cotacoes: [
        cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01"),
        cotacao("p1", "f1", "Ana Pneus", 120, "2026-11-01"),
        cotacao("p1", "f2", "Bruno Peças", 120, "2026-10-20"), // igual: não é mais barato
      ],
    });
    expect(altas[0].maisBarato).toBeNull();
  });

  it("ordem: a que mais subiu em porcentagem, depois em reais, depois a descrição", () => {
    const sobe = (id: string, antes: number, agora: number) => [
      cotacao(id, "f1", "Ana Pneus", antes, "2026-10-01"),
      cotacao(id, "f1", "Ana Pneus", agora, "2026-11-01"),
    ];
    const altas = altasDePreco({
      pecas: [
        peca("a", { descricao: "Bico" }),
        peca("b", { descricao: "Amortecedor" }),
        peca("c", { descricao: "Calota" }),
        peca("d", { descricao: "Disco" }),
      ],
      cotacoes: [...sobe("a", 10, 12), ...sobe("b", 10, 12), ...sobe("c", 100, 150), ...sobe("d", 100, 120)],
    });
    // c 50%; d 20% (R$ 20); a e b 20% (R$ 2), desempate pela descrição.
    expect(altas.map((a) => a.peca_id)).toEqual(["c", "d", "b", "a"]);
  });
});

describe("margensBaixas — \"Margem baixa\" (#1110)", () => {
  it("margem negativa entra marcada; abaixo de 10% entra sem marca", () => {
    const margens = margensBaixas({
      pecas: [
        peca("neg", { descricao: "Pneu caro", preco_venda: 100 }),
        peca("baixa", { descricao: "Bico", preco_venda: 50 }),
      ],
      cotacoes: [
        cotacao("neg", "f1", "Ana Pneus", 120, "2026-11-01"),
        cotacao("baixa", "f2", "Bruno Peças", 46, "2026-11-01"), // margem 8%
      ],
    });
    expect(margens).toEqual([
      {
        peca_id: "neg",
        descricao: "Pneu caro",
        fornecedor: { id: "f1", nome: "Ana Pneus" },
        custo: 120,
        venda: 100,
        diferenca: -20,
        margem: -0.2,
        negativa: true,
      },
      {
        peca_id: "baixa",
        descricao: "Bico",
        fornecedor: { id: "f2", nome: "Bruno Peças" },
        custo: 46,
        venda: 50,
        diferenca: 4,
        margem: 0.08,
        negativa: false,
      },
    ]);
  });

  it("margem de 10% exata não entra (nem com centavos: venda 19,90 e custo 17,91)", () => {
    const margens = margensBaixas({
      pecas: [peca("a", { preco_venda: 100 }), peca("b", { preco_venda: 19.9 })],
      cotacoes: [cotacao("a", "f1", "Ana Pneus", 90, "2026-11-01"), cotacao("b", "f1", "Ana Pneus", 17.91, "2026-11-01")],
    });
    // b: (19,90 − 17,91) / 19,90 = 10% exatos (0,1 em reais daria 0,09999…).
    expect(margens).toEqual([]);
  });

  it("um centavo abaixo dos 10% já entra", () => {
    const margens = margensBaixas({
      pecas: [peca("a", { preco_venda: 100 })],
      cotacoes: [cotacao("a", "f1", "Ana Pneus", 90.01, "2026-11-01")],
    });
    expect(margens.map((m) => m.peca_id)).toEqual(["a"]);
    expect(margens[0]).toMatchObject({ diferenca: 9.99, negativa: false });
  });

  it("margem zero entra, sem ser negativa", () => {
    const [margem] = margensBaixas({
      pecas: [peca("a", { preco_venda: 80 })],
      cotacoes: [cotacao("a", "f1", "Ana Pneus", 80, "2026-11-01")],
    });
    expect(margem).toMatchObject({ margem: 0, diferenca: 0, negativa: false });
  });

  it("peça sem custo, sem preço de venda ou inativa não entra", () => {
    const margens = margensBaixas({
      pecas: [
        peca("semCusto", { preco_venda: 50 }),
        peca("semPreco", { preco_venda: null }),
        peca("precoZero", { preco_venda: 0 }),
        peca("inativa", { preco_venda: 50, ativo: false }),
      ],
      cotacoes: [
        cotacao("semPreco", "f1", "Ana Pneus", 40, "2026-11-01"),
        cotacao("precoZero", "f1", "Ana Pneus", 40, "2026-11-01"),
        cotacao("inativa", "f1", "Ana Pneus", 60, "2026-11-01"),
      ],
    });
    expect(margens).toEqual([]);
  });

  it("o custo é o da ÚLTIMA compra, mesmo de fornecedor inativo (e não o mais barato)", () => {
    const margens = margensBaixas({
      pecas: [peca("a", { preco_venda: 100 })],
      cotacoes: [
        cotacao("a", "f1", "Ana Pneus", 50, "2026-10-01"),
        inativa(cotacao("a", "f2", "Bruno Peças", 95, "2026-11-01")),
      ],
    });
    expect(margens).toHaveLength(1);
    expect(margens[0]).toMatchObject({ custo: 95, fornecedor: { id: "f2", nome: "Bruno Peças" } });
  });

  it("ordem: a mais negativa primeiro, depois a descrição", () => {
    const margens = margensBaixas({
      pecas: [
        peca("a", { descricao: "Calota", preco_venda: 100 }),
        peca("b", { descricao: "Bico", preco_venda: 100 }),
        peca("c", { descricao: "Amortecedor", preco_venda: 100 }),
      ],
      cotacoes: [
        cotacao("a", "f1", "Ana Pneus", 95, "2026-11-01"),
        cotacao("b", "f1", "Ana Pneus", 95, "2026-11-01"),
        cotacao("c", "f1", "Ana Pneus", 130, "2026-11-01"),
      ],
    });
    expect(margens.map((m) => m.peca_id)).toEqual(["c", "b", "a"]);
  });
});

/** A frase com o espaço do "R$" normal (o `toLocaleString` põe um espaço que não quebra). */
function fraseDe(linhas: ReturnType<typeof sugestao>, pecaId: string): string {
  return explicacaoDe(linhas, pecaId).frase.replace(/\u00a0/g, " ");
}

describe("montarSugestaoCompra — venda perdida no mês passado (#1110)", () => {
  // Vendeu 1 por dia de 1 a 15/10 e acabou; ficou zerada de 16 a 31/10 (16
  // dias); chegaram 10 em 1º/11. O ritmo é o de outubro: 1 por dia.
  const zeradaMetadeDeOutubro = [
    ...vendaTodoDia("p1", "2026-10-01", "2026-10-15", 1),
    entrada("p1", "2026-11-01", 10),
  ];

  it("venda perdida = dias zerado × ritmo; o valor é o lucro de cada uma (venda − custo da última compra)", () => {
    // 16 dias × 1 por dia = 16 vendas; 16 × (300 − 250) = R$ 800,00.
    const linhas = sugestao({
      pecas: [peca("p1", { preco_venda: 300 })],
      saldos: { p1: 10 },
      movimentos: zeradaMetadeDeOutubro,
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 250, "2026-11-01")],
    });
    expect(explicacaoDe(linhas, "p1").vendaPerdida).toEqual({
      diasZerado: 16,
      quantidade: 16,
      valor: 800,
      semValor: null,
    });
    expect(fraseDe(linhas, "p1")).toContain(
      " Ficou 16 dias zerado em outubro; contei só os dias com estoque e estimo 16 vendas perdidas " +
        "(R$ 800,00 que deixou de ganhar). ",
    );
  });

  it("peça sem custo mostra só a quantidade (valor null) e a frase diz \"estimo\"", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { preco_venda: 300 })],
      saldos: { p1: 10 },
      movimentos: zeradaMetadeDeOutubro,
    });
    expect(explicacaoDe(linhas, "p1").vendaPerdida).toEqual({
      diasZerado: 16,
      quantidade: 16,
      valor: null,
      semValor: "sem_custo",
    });
    expect(fraseDe(linhas, "p1")).toContain(
      "contei só os dias com estoque e estimo 16 vendas perdidas (sem custo de compra, não dá pra dizer em R$).",
    );
  });

  it("peça com custo e sem preço de venda: só a quantidade, e a frase diz o que faltou", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { preco_venda: null })],
      saldos: { p1: 10 },
      movimentos: zeradaMetadeDeOutubro,
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 250, "2026-11-01")],
    });
    expect(explicacaoDe(linhas, "p1").vendaPerdida).toMatchObject({ valor: null, semValor: "sem_preco_de_venda" });
    expect(fraseDe(linhas, "p1")).toContain("estimo 16 vendas perdidas (sem preço de venda, não dá pra dizer em R$).");
  });

  it("peça vendida no prejuízo: o lucro perdido é zero, não negativo", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { preco_venda: 200 })],
      saldos: { p1: 10 },
      movimentos: zeradaMetadeDeOutubro,
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 250, "2026-11-01")],
    });
    expect(explicacaoDe(linhas, "p1").vendaPerdida).toMatchObject({ quantidade: 16, valor: 0, semValor: null });
  });

  it("ritmo das 12 semanas: a frase dos dias zerados e, depois, a da venda perdida em outubro", () => {
    // Vendeu 2 por dia de 19/08 a 25/09 (38 dias, 76) e zerou; de 26/09 a
    // 21/10 sem nada (5 dias de setembro e 21 de outubro); chegaram 6 em 21/10
    // (o dia começou zerado e não vendeu: não conta) e vendeu 1 em 25/10. Tem 5.
    //  - outubro: 1 em 10 dias com estoque (22 a 31) = 0,1 por dia
    //  - 12 semanas: 77 em 38 + 20 = 58 dias = 1,3276 por dia → ganham as 12 semanas
    //  - zerada em outubro: 31 − 10 = 21 dias → 21 × 77/58 = 27,879 vendas ("27,9")
    //  - valor: 27,879… × (300 − 250) = 1.393,9655… → R$ 1.393,97
    const linhas = sugestao({
      pecas: [peca("p1", { preco_venda: 300 })],
      saldos: { p1: 5 },
      movimentos: [
        ...vendaTodoDia("p1", "2026-08-19", "2026-09-25", 2),
        entrada("p1", "2026-10-21", 6),
        saida("p1", "2026-10-25", 1),
      ],
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 250, "2026-11-01")],
    });
    const explicacao = explicacaoDe(linhas, "p1");
    expect(explicacao.fonteDoRitmo).toBe("doze_semanas");
    expect(explicacao.diasZeradoNoPeriodo).toBe(26);
    expect(explicacao.vendaPerdida?.diasZerado).toBe(21);
    expect(explicacao.vendaPerdida?.quantidade).toBeCloseTo(1617 / 58, 6);
    expect(explicacao.vendaPerdida?.valor).toBe(1393.97);
    expect(fraseDe(linhas, "p1")).toContain(
      " Ficou 26 dias zerado nas últimas 12 semanas; contei só os dias com estoque. " +
        "Em outubro ficou 21 dias zerado: estimo 27,9 vendas perdidas (R$ 1.393,97 que deixou de ganhar). ",
    );
  });

  it("sem dia zerado no mês passado, ou no pouco histórico, não há venda perdida", () => {
    const linhas = sugestao({
      pecas: [peca("cheia"), peca("raro")],
      saldos: { cheia: 10, raro: 0 },
      movimentos: [
        ...vendaTodoDia("cheia", "2026-10-01", "2026-10-31", 2), // teve estoque o mês todo
        saida("raro", "2026-10-20", 1), // vende de vez em quando: sem ritmo
        saida("raro", "2026-10-21", 1),
      ],
    });
    expect(explicacaoDe(linhas, "cheia").vendaPerdida).toBeNull();
    expect(explicacaoDe(linhas, "raro").vendaPerdida).toBeNull();
    expect(explicacaoDe(linhas, "raro").frase).not.toContain("estimo");
  });
});

describe("fraseDaSugestao — a venda perdida (#1110)", () => {
  const base: Omit<ExplicacaoDaSugestao, "frase"> = {
    ritmoPorDia: 0.5,
    fonteDoRitmo: "doze_semanas",
    mesPassado: { nome: "outubro", vendido: 6, diasComEstoque: 29, diasNoMes: 31, porDia: 6 / 29 },
    dozeSemanas: { vendido: 42, diasComEstoque: 84, dias: 84, diasComSaida: 30, porDia: 0.5 },
    diasZeradoNoPeriodo: 0,
    poucoHistorico: null,
    vendasGrandes: [],
    mediaSemanal: 3.5,
    prazo: { dias: 7, medido: false, pedidosMedidos: 1, digitado: false },
    letra: "C",
    folga: 0,
    cobertura: 15,
    pontoDePedido: 7.5,
    alvo: 11,
    alvoDoMinimo: false,
    ajuste: null,
    vendaPerdida: { diasZerado: 2, quantidade: 1, valor: 50, semValor: null },
  };
  const linha = { fornecedor: { id: "f1", nome: "Ana Pneus" }, estoque_minimo: null, saldo: 3, jaPedido: 0, quantidadeSugerida: 8 };

  it("ritmo das 12 semanas sem dia zerado nelas: só a frase de outubro, no singular", () => {
    const frase = fraseDaSugestao(base, linha).replace(/\u00a0/g, " ");
    expect(frase).toContain(
      "usei o maior. Em outubro ficou 2 dias zerado: estimo 1 venda perdida (R$ 50,00 que deixou de ganhar). " +
        "O fornecedor leva",
    );
    expect(frase).not.toContain("Ficou");
  });

  it("um dia zerado, e a quantidade com 1 casa", () => {
    const frase = fraseDaSugestao(
      { ...base, vendaPerdida: { diasZerado: 1, quantidade: 0.71, valor: null, semValor: "sem_custo" } },
      linha,
    );
    expect(frase).toContain(
      " Em outubro ficou 1 dia zerado: estimo 0,7 vendas perdidas (sem custo de compra, não dá pra dizer em R$). ",
    );
  });
});

describe("montarSugestaoCompra — fornecedor inativo (#1110)", () => {
  it("a cotação de fornecedor inativo não vira sugestão, mesmo mais barata", () => {
    const [linha] = sugestao({
      pecas: [peca("p1", { estoque_minimo: 3 })],
      saldos: { p1: 0 },
      cotacoes: [
        cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01"),
        inativa(cotacao("p1", "f2", "Bruno Peças", 60, "2026-11-01")),
      ],
    });
    expect(linha).toMatchObject({ fornecedor: { id: "f1", nome: "Ana Pneus" }, preco: 100 });
  });

  it("mas conta como o custo da última compra na venda perdida", () => {
    const linhas = sugestao({
      pecas: [peca("p1", { preco_venda: 300 })],
      saldos: { p1: 10 },
      movimentos: [...vendaTodoDia("p1", "2026-10-01", "2026-10-15", 1), entrada("p1", "2026-11-01", 10)],
      cotacoes: [
        cotacao("p1", "f1", "Ana Pneus", 200, "2026-10-01"),
        inativa(cotacao("p1", "f2", "Bruno Peças", 280, "2026-11-01")),
      ],
    });
    // 16 × (300 − 280) = R$ 320,00 (com a Ana, que é a sugerida, seria 1.600).
    expect(explicacaoDe(linhas, "p1").vendaPerdida?.valor).toBe(320);
  });
});

describe("somarVendaPerdida — o 3º número da faixa (#1110)", () => {
  /** Uma linha de mentira só com a venda perdida (o resto não entra na soma). */
  function linhaCom(vendaPerdida: ExplicacaoDaSugestao["vendaPerdida"]) {
    const [linha] = sugestao({ pecas: [peca("x", { estoque_minimo: 1 })], saldos: { x: 0 } });
    return { ...linha, explicacao: { ...linha.explicacao, vendaPerdida } };
  }

  it("soma os valores no centavo, conta as peças e as sem custo", () => {
    const soma = somarVendaPerdida([
      linhaCom({ diasZerado: 3, quantidade: 0.1, valor: 0.1, semValor: null }),
      linhaCom({ diasZerado: 3, quantidade: 0.2, valor: 0.2, semValor: null }),
      linhaCom({ diasZerado: 5, quantidade: 4.5, valor: null, semValor: "sem_custo" }),
      linhaCom({ diasZerado: 2, quantidade: 1, valor: null, semValor: "sem_preco_de_venda" }),
      linhaCom(null),
    ]);
    // 0,1 + 0,2 = 0,30000000000000004 sem arredondar.
    expect(soma).toEqual({ valor: 0.3, pecas: 4, semCusto: 2, quantidade: 5.8 });
  });

  it("sem nenhuma linha com venda perdida, tudo zero", () => {
    expect(somarVendaPerdida([linhaCom(null)])).toEqual({ valor: 0, pecas: 0, semCusto: 0, quantidade: 0 });
  });
});

describe("agruparPorMedida — \"Pneus por medida\" (#1110)", () => {
  /** Os grupos com a sugestão montada dos mesmos dados (como a tela faz). */
  function grupos(dados: { pecas: PecaParaSugestao[]; saldos: Record<string, number>; movimentos?: MovimentoParaConsumo[] }) {
    const linhas = sugestao(dados);
    return agruparPorMedida({
      pecas: dados.pecas,
      saldos: new Map(Object.entries(dados.saldos)),
      movimentos: dados.movimentos ?? [],
      linhas,
      hoje: HOJE,
    });
  }

  it("junta marcas diferentes da mesma medida, escrita de jeitos diferentes", () => {
    // Pirelli vendeu 1 por dia nas 12 semanas (ritmo 1) e tem 5: a sugestão
    // pede 1 × (7 + 15 + 0) − 5 = 17. A Michelin tem 3 e não vendeu.
    const resultado = grupos({
      pecas: [
        peca("pir", { descricao: "Pneu Pirelli 205/55R16", medida: "205/55R16", marca: "Pirelli" }),
        peca("mic", { descricao: "Pneu Michelin 205/55 r16", medida: " 205/55 r16 ", marca: "Michelin" }),
        peca("parado", { descricao: "Pneu 175/70 R14", medida: "175/70 R14" }), // não vendeu nem está na sugestão
        peca("velho", { descricao: "Pneu velho 205/55R16", medida: "205/55R16", ativo: false }),
        peca("bico", { descricao: "Bico", medida: null }),
        peca("vazio", { descricao: "Calota", medida: "  " }),
      ],
      saldos: { pir: 5, mic: 3, parado: 4, velho: 9, bico: 0, vazio: 0 },
      movimentos: [...vendaTodoDia("pir", "2026-08-19", "2026-11-10", 1), ...vendaTodoDia("bico", "2026-08-19", "2026-11-10", 1)],
    });
    expect(resultado).toEqual([
      {
        chave: "20555R16",
        medida: "205/55 r16", // a escrita da Michelin, que vem primeiro pela descrição
        saldo: 8,
        ritmoPorDia: 1,
        comprar: 17,
        pecas: [
          { peca_id: "pir", descricao: "Pneu Pirelli 205/55R16", marca: "Pirelli", saldo: 5, ritmoPorDia: 1, comprar: 17, naSugestao: true },
          { peca_id: "mic", descricao: "Pneu Michelin 205/55 r16", marca: "Michelin", saldo: 3, ritmoPorDia: 0, comprar: 0, naSugestao: false },
        ],
      },
    ]);
  });

  it("entra a medida que está na sugestão mesmo sem venda (pelo mínimo)", () => {
    const resultado = grupos({
      pecas: [peca("m", { descricao: "Pneu 175/70 R13", medida: "175/70 R13", estoque_minimo: 4 })],
      saldos: { m: 1 },
    });
    expect(resultado).toHaveLength(1);
    expect(resultado[0]).toMatchObject({ chave: "17570R13", saldo: 1, ritmoPorDia: 0, comprar: 3 });
    expect(resultado[0].pecas[0]).toMatchObject({ comprar: 3, naSugestao: true });
  });

  it("ordem: com compra primeiro, depois quem vende mais, depois a medida", () => {
    const resultado = grupos({
      pecas: [
        peca("muito", { medida: "185/65 R15" }), // vende 2 por dia, tem de sobra: não compra
        peca("pouco", { medida: "195/55 R15" }), // vende 1 por dia, tem de sobra
        peca("pouco2", { medida: "175/65 R14" }), // vende 1 por dia, tem de sobra: empata com o de cima
        peca("falta", { medida: "205/55 R16" }), // vende 1 por dia e está acabando: compra
        peca("minimo", { medida: "165/70 R13", estoque_minimo: 4 }), // sem venda, compra pelo mínimo
      ],
      saldos: { muito: 1000, pouco: 1000, pouco2: 1000, falta: 2, minimo: 1 },
      movimentos: [
        ...vendaTodoDia("muito", "2026-08-19", "2026-11-10", 2),
        ...vendaTodoDia("pouco", "2026-08-19", "2026-11-10", 1),
        ...vendaTodoDia("pouco2", "2026-08-19", "2026-11-10", 1),
        ...vendaTodoDia("falta", "2026-08-19", "2026-11-10", 1),
      ],
    });
    expect(resultado.map((g) => g.medida)).toEqual(["205/55 R16", "165/70 R13", "185/65 R15", "175/65 R14", "195/55 R15"]);
  });

  it("dentro do grupo: quem vende mais primeiro, depois a descrição", () => {
    const [grupo] = grupos({
      pecas: [
        peca("b", { descricao: "Pneu B", medida: "175/70 R14" }),
        peca("a", { descricao: "Pneu A", medida: "175/70 R14" }),
        peca("c", { descricao: "Pneu C", medida: "175/70 R14" }),
      ],
      saldos: { a: 100, b: 100, c: 100 },
      movimentos: vendaTodoDia("c", "2026-08-19", "2026-11-10", 1),
    });
    expect(grupo.pecas.map((p) => p.peca_id)).toEqual(["c", "a", "b"]);
  });

  it("o ritmo da peça nova conta só do dia do cadastro em diante (o mesmo da Sugestão)", () => {
    // Cadastrada em 31/10 com 30 (sem movimento de entrada), vendeu 1 por dia
    // de 01/11 a 10/11: tinha estoque nos 11 dias desde o cadastro. Ritmo
    // 10 / 11. Contar as 12 semanas inteiras daria 10 / 84.
    const resultado = grupos({
      pecas: [peca("nova", { medida: "185/65R15", criado_em: meioDia("2026-10-31") })],
      saldos: { nova: 20 },
      movimentos: vendaTodoDia("nova", "2026-11-01", "2026-11-10", 1),
    });
    expect(resultado).toHaveLength(1);
    expect(resultado[0].pecas[0].ritmoPorDia).toBeCloseTo(10 / 11, 6);
  });
});

// --- Dinheiro parado e "arrumar antes de confiar" (#1109) -----------------

describe("ultimaVendaPorPeca — a última saída de verdade, do histórico inteiro (#1109)", () => {
  it("pega a venda ou o uso em OS mais novo de cada peça, como dia local", () => {
    const ultima = ultimaVendaPorPeca([
      saida("p1", "2026-03-02", 1),
      saida("p1", "2026-05-20", 2, "uso_em_os"),
      saida("p1", "2026-04-11", 1),
      saida("p2", "2025-12-31", 1),
    ]);
    expect(ultima).toEqual(
      new Map([
        ["p1", "2026-05-20"],
        ["p2", "2025-12-31"],
      ]),
    );
  });

  it("ajuste de contagem e entrada não são venda", () => {
    const ultima = ultimaVendaPorPeca([
      saida("p1", "2026-03-02", 1),
      // Ajuste da Contagem tirando peça: corrige número, não é a peça indo embora.
      saida("p1", "2026-09-15", 3, "ajuste"),
      entrada("p1", "2026-10-01", 5),
      entrada("p1", "2026-10-02", 1, "ajuste", "OS 12 (correção de item)"),
      // Peça que só teve entrada e ajuste nunca saiu.
      entrada("p2", "2026-10-01", 5),
      saida("p2", "2026-10-03", 1, "ajuste"),
    ]);
    expect(ultima).toEqual(new Map([["p1", "2026-03-02"]]));
  });
});

function pecaComCusto(id: string, extra: Partial<PecaParaDinheiroParado> = {}): PecaParaDinheiroParado {
  return { ...peca(id), preco_custo: 10, ...extra };
}

function dinheiroParado(dados: {
  pecas: PecaParaDinheiroParado[];
  saldos?: Record<string, number>;
  movimentos?: MovimentoParaConsumo[];
  ultimaSaida?: Record<string, string>;
  hoje?: string;
}) {
  return montarDinheiroParado({
    pecas: dados.pecas,
    saldos: new Map(Object.entries(dados.saldos ?? {})),
    movimentos: dados.movimentos ?? [],
    ultimaSaida: new Map(Object.entries(dados.ultimaSaida ?? {})),
    hoje: dados.hoje ?? HOJE,
  });
}

// HOJE é 10/11/2026: 91 dias antes é 11/08, 90 é 12/08 e 89 é 13/08.
describe("montarDinheiroParado — parado: sem saída há MAIS de 90 dias (#1109)", () => {
  it("91 dias sem saída entra; 90 e 89 não", () => {
    const resultado = dinheiroParado({
      pecas: [pecaComCusto("d91"), pecaComCusto("d90"), pecaComCusto("d89")],
      saldos: { d91: 2, d90: 2, d89: 2 },
      ultimaSaida: { d91: "2026-08-11", d90: "2026-08-12", d89: "2026-08-13" },
    });
    expect(resultado.parado.map((l) => l.peca_id)).toEqual(["d91"]);
    expect(resultado.parado[0]).toEqual({
      peca_id: "d91",
      descricao: "Peça d91",
      unidade: "un",
      saldo: 2,
      ultimaSaida: "2026-08-11",
      valor: 20,
      diasDeEstoque: null,
    });
  });

  it("peça que nunca saiu conta do dia do cadastro: a recém-chegada não é parada", () => {
    const resultado = dinheiroParado({
      pecas: [
        pecaComCusto("antiga", { criado_em: meioDia("2026-08-11") }),
        pecaComCusto("nova", { criado_em: meioDia("2026-08-13") }),
      ],
      saldos: { antiga: 1, nova: 1 },
    });
    expect(resultado.parado.map((l) => l.peca_id)).toEqual(["antiga"]);
    expect(resultado.parado[0].ultimaSaida).toBeNull();
  });

  it("sem saldo, saldo negativo e peça inativa ficam fora", () => {
    const resultado = dinheiroParado({
      pecas: [pecaComCusto("zerada"), pecaComCusto("negativa"), pecaComCusto("inativa", { ativo: false })],
      saldos: { zerada: 0, negativa: -2, inativa: 5 },
    });
    expect(resultado.parado).toEqual([]);
    expect(resultado.sobrando).toEqual([]);
  });
});

// Uma venda por semana nas 12 semanas (23/08 a 08/11): 12 em 84 dias, 1/7 por
// dia. Outubro teve só 4 (4/31 é menos que 1/7), então o ritmo é 1/7.
function vendaPorSemana(pecaId: string) {
  return [
    "2026-08-23", "2026-08-30", "2026-09-06", "2026-09-13", "2026-09-20", "2026-09-27",
    "2026-10-04", "2026-10-11", "2026-10-18", "2026-10-25", "2026-11-01", "2026-11-08",
  ].map((dia) => saida(pecaId, dia, 1));
}

describe("montarDinheiroParado — sobrando: estoque pra mais de 6 meses pelo ritmo (#1109)", () => {
  it("estoque pra 7 meses entra; pra 5 meses, não", () => {
    // 1/7 por dia: 30 dão 210 dias (7 meses); 21 dão 147 (5 meses).
    const movimentos = [...vendaPorSemana("sete"), ...vendaPorSemana("cinco")];
    const resultado = dinheiroParado({
      pecas: [pecaComCusto("sete"), pecaComCusto("cinco")],
      saldos: { sete: 30, cinco: 21 },
      movimentos,
      ultimaSaida: Object.fromEntries(ultimaVendaPorPeca(movimentos)),
    });
    expect(resultado.parado).toEqual([]);
    expect(resultado.sobrando.map((l) => l.peca_id)).toEqual(["sete"]);
    expect(resultado.sobrando[0]).toMatchObject({ saldo: 30, ultimaSaida: "2026-11-08", valor: 300 });
    expect(resultado.sobrando[0].diasDeEstoque).toBeCloseTo(210, 6);
  });

  it("exatamente 180 dias não entra; 181, sim", () => {
    // 1 por dia nas 12 semanas e em outubro: ritmo 1.
    const movimentos = [
      ...vendaTodoDia("d180", "2026-08-19", "2026-11-10", 1),
      ...vendaTodoDia("d181", "2026-08-19", "2026-11-10", 1),
    ];
    const resultado = dinheiroParado({
      pecas: [pecaComCusto("d180"), pecaComCusto("d181")],
      saldos: { d180: 180, d181: 181 },
      movimentos,
      ultimaSaida: Object.fromEntries(ultimaVendaPorPeca(movimentos)),
    });
    expect(resultado.sobrando.map((l) => l.peca_id)).toEqual(["d181"]);
  });

  it("pouco histórico não tem ritmo: nem com saldo enorme entra", () => {
    const movimentos = [
      // Só 2 dias com saída nas 12 semanas.
      saida("poucas", "2026-10-20", 1),
      saida("poucas", "2026-10-21", 1),
      // Peça nova (cadastrada há 12 dias), vendendo todo dia.
      ...vendaTodoDia("nova", "2026-10-29", "2026-11-10", 1),
    ];
    const resultado = dinheiroParado({
      pecas: [pecaComCusto("poucas"), pecaComCusto("nova", { criado_em: meioDia("2026-10-29") })],
      saldos: { poucas: 1000, nova: 1000 },
      movimentos,
      ultimaSaida: Object.fromEntries(ultimaVendaPorPeca(movimentos)),
    });
    expect(resultado.sobrando).toEqual([]);
    expect(resultado.parado).toEqual([]);
  });
});

describe("montarDinheiroParado — valor, total e ordem (#1109)", () => {
  // Todas paradas (cadastro antigo, nunca saíram), menos "f" e "g", que sobram.
  const movimentos = [...vendaPorSemana("f"), ...vendaPorSemana("g")];
  const resultado = dinheiroParado({
    pecas: [
      pecaComCusto("a", { preco_custo: 12.5 }),
      pecaComCusto("b", { preco_custo: 100.333 }),
      pecaComCusto("c", { descricao: "Zeta", preco_custo: null }),
      pecaComCusto("d", { descricao: "Beta", preco_custo: 0 }),
      pecaComCusto("e", { descricao: "Alfa", preco_custo: 37.5 }),
      pecaComCusto("x2", { descricao: "Mesma", preco_custo: 5 }),
      pecaComCusto("x1", { descricao: "Mesma", preco_custo: 5 }),
      pecaComCusto("f", { preco_custo: 0.1 }),
      pecaComCusto("g", { preco_custo: null }),
    ],
    saldos: { a: 3, b: 1, c: 2, d: 1, e: 1, x2: 1, x1: 1, f: 30, g: 40 },
    movimentos,
    ultimaSaida: Object.fromEntries(ultimaVendaPorPeca(movimentos)),
  });

  it("valor é saldo × custo, fechado no centavo; sem custo (vazio ou zero) fica null", () => {
    const valor = (id: string) =>
      [...resultado.parado, ...resultado.sobrando].find((l) => l.peca_id === id)?.valor;
    expect(valor("a")).toBe(37.5);
    expect(valor("b")).toBe(100.33);
    expect(valor("f")).toBe(3);
    expect(valor("c")).toBeNull();
    expect(valor("d")).toBeNull();
    expect(valor("g")).toBeNull();
  });

  it("o total soma só as com custo, das duas listas; as sem custo aparecem e são contadas à parte", () => {
    // 100,33 + 37,50 + 37,50 + 5 + 5 (paradas) + 3 (sobrando).
    expect(resultado.total).toBe(188.33);
    expect(resultado.pecasNoTotal).toBe(6);
    expect(resultado.semCusto).toBe(3);
  });

  it("ordem: maior valor primeiro, sem custo no fim, empate pela descrição e depois pelo id", () => {
    expect(resultado.parado.map((l) => l.peca_id)).toEqual(["b", "e", "a", "x1", "x2", "d", "c"]);
    expect(resultado.sobrando.map((l) => l.peca_id)).toEqual(["f", "g"]);
  });
});

describe("contarCadastroAArrumar — o que arrumar antes de confiar nos números (#1109)", () => {
  const pecas = [
    { id: "n1", descricao: "Óleo", ativo: true, preco_custo: 10 },
    // Cai nas três listas: conta 1 só no total.
    { id: "n2", descricao: "Bucha", ativo: true, preco_custo: null },
    { id: "s1", descricao: "Pneu", ativo: true, preco_custo: 0 },
    { id: "c1", descricao: "Amortecedor", ativo: true, preco_custo: 20 },
    { id: "ok", descricao: "Filtro", ativo: true, preco_custo: 15 },
    // Sem saldo nenhum lançado: saldo 0, não é negativo.
    { id: "zero", descricao: "Correia", ativo: true, preco_custo: 8 },
    // Inativa fica fora, mesmo errada em tudo.
    { id: "velha", descricao: "Velha", ativo: false, preco_custo: null },
  ];
  const resultado = contarCadastroAArrumar({
    pecas,
    saldos: new Map([
      ["n1", -2],
      ["n2", -1],
      ["s1", 5],
      ["c1", 3],
      ["ok", 2],
      ["velha", -5],
    ]),
    cotacoes: [{ peca_id: "n1" }, { peca_id: "s1" }, { peca_id: "ok" }, { peca_id: "zero" }, { peca_id: "ok" }],
  });

  it("saldo negativo, sem custo (vazio ou zero) e sem cotação, cada lista pela descrição", () => {
    expect(resultado.saldoNegativo).toEqual([
      { peca_id: "n2", descricao: "Bucha" },
      { peca_id: "n1", descricao: "Óleo" },
    ]);
    expect(resultado.semCusto).toEqual([
      { peca_id: "n2", descricao: "Bucha" },
      { peca_id: "s1", descricao: "Pneu" },
    ]);
    expect(resultado.semCotacao).toEqual([
      { peca_id: "c1", descricao: "Amortecedor" },
      { peca_id: "n2", descricao: "Bucha" },
    ]);
  });

  it("o total conta peças distintas: a que está em duas ou três listas conta 1", () => {
    expect(resultado.total).toBe(4);
  });

  it("cotação só de fornecedor inativo não conta: a peça continua \"sem cotação\" (junção com a #1110)", () => {
    // Desde a #1110 a leitura traz também as cotações de fornecedor inativo,
    // marcadas `fornecedor_ativo: false` (pro custo da última compra).
    const { semCotacao } = contarCadastroAArrumar({
      pecas: [{ id: "c1", descricao: "Amortecedor", ativo: true, preco_custo: 20 }],
      saldos: new Map([["c1", 3]]),
      cotacoes: [{ peca_id: "c1", fornecedor_ativo: false }],
    });
    expect(semCotacao).toEqual([{ peca_id: "c1", descricao: "Amortecedor" }]);
  });
});

describe("margemEmTexto — a margem da aba Preços, com 1 casa (#1110)", () => {
  it("arredonda pra baixo: 9,99% não vira \"10,0%\" (está na lista por ser menor que 10%)", () => {
    expect(margemEmTexto(0.0999)).toBe("9,9%");
  });
  it("tira a cauda do ponto flutuante: 0,07 é \"7,0%\", não \"6,9%\"", () => {
    expect(margemEmTexto(0.07)).toBe("7,0%");
  });
  it("negativa por 1 centavo nunca mostra \"-0,0%\"", () => {
    // Venda 100,00 e custo 100,01: margem −0,0001.
    expect(margemEmTexto(-0.0001)).toBe("-0,1%");
  });
});

// --- Os ajustes por loja e por peça × loja (#1111, "Estoquista 6") ---------

describe("regrasDaLoja — os números da loja, com o padrão onde ela não mexeu (#1111)", () => {
  it("o padrão são os números decididos em 17/11", () => {
    expect(REGRAS_PADRAO_DA_LOJA).toEqual({
      prazoPadraoEmDias: 7,
      diasDeCobertura: 15,
      folgaPorLetra: { A: 5, B: 3, C: 0 },
      semanasDoRitmo: 12,
      diasSemSaida: 90,
      diasDeSobra: 180,
      altaMinimaEmPorcento: 10,
    });
  });

  it("sem configuração (null, undefined ou tudo vazio), vale o padrão", () => {
    const vazia = {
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
    expect(regrasDaLoja(null)).toEqual(REGRAS_PADRAO_DA_LOJA);
    expect(regrasDaLoja(undefined)).toEqual(REGRAS_PADRAO_DA_LOJA);
    expect(regrasDaLoja(vazia)).toEqual(REGRAS_PADRAO_DA_LOJA);
  });

  it("o que a loja preencheu vale no lugar do padrão (meses de sobra viram dias × 30); o resto fica no padrão", () => {
    expect(
      regrasDaLoja({
        prazo_padrao_dias: 3,
        dias_entre_compras: 30,
        folga_a: 8,
        folga_b: null,
        folga_c: 1,
        semanas_historico: 8,
        dias_parado: 60,
        meses_sobrando: 4,
        alta_preco_percentual: 15,
      }),
    ).toEqual({
      prazoPadraoEmDias: 3,
      diasDeCobertura: 30,
      folgaPorLetra: { A: 8, B: 3, C: 1 },
      semanasDoRitmo: 8,
      diasSemSaida: 60,
      diasDeSobra: 120,
      altaMinimaEmPorcento: 15,
    });
  });

  it("zero é número de verdade (prazo 0, folga 0), diferente de vazio", () => {
    const regras = regrasDaLoja({
      prazo_padrao_dias: 0,
      dias_entre_compras: null,
      folga_a: 0,
      folga_b: null,
      folga_c: null,
      semanas_historico: null,
      dias_parado: null,
      meses_sobrando: null,
      alta_preco_percentual: null,
    });
    expect(regras.prazoPadraoEmDias).toBe(0);
    expect(regras.folgaPorLetra.A).toBe(0);
  });
});

describe("montarSugestaoCompra — sem configuração, a conta é a mesma de antes (#1111)", () => {
  // O caso montado à mão da frase da #1102 (pneu letra A, fornecedor medido
  // em 9 dias, zerado 11 dias em outubro, 4 já pedidos): o resultado com as
  // regras padrão passadas, sem ajuste e com o fornecedor sem prazo nem
  // mínimo tem de ser IGUAL, campo por campo, ao de quem não passa nada.
  const recebido = (numero: number, dataPedido: string): PedidoParaPrazo => ({
    fornecedor_id: "f1",
    numero,
    data_pedido: dataPedido,
    status: "recebido",
  });
  const chegou = (numero: number, dia: string) => entrada("pneu", dia, 1, "compra", `Pedido ${numero}`);
  const caso = {
    pecas: [
      peca("pneu", { descricao: "Pneu 175/70 R14", preco_venda: 300 }),
      peca("raro", { estoque_minimo: 4 }),
      peca("filtro", { preco_venda: 20 }),
    ],
    saldos: { pneu: 2, raro: 1, filtro: 3 },
    movimentos: [
      ...vendaTodoDia("pneu", "2026-10-01", "2026-10-20", 1),
      entrada("pneu", "2026-11-01", 12),
      ...vendaTodoDia("pneu", "2026-11-01", "2026-11-10", 1),
      saida("raro", "2026-10-20", 1),
      ...vendaTodoDia("filtro", "2026-08-19", "2026-11-10", 0.5),
    ],
    cotacoes: [cotacao("pneu", "f1", "Ana Pneus", 250, "2026-11-01"), cotacao("filtro", "f1", "Ana Pneus", 8, "2026-11-01")],
    pedidos: [{ status: "pendente" as const, itens: [{ peca_id: "pneu", quantidade_pedida: 4, quantidade_recebida: 0 }] }],
    pedidosParaPrazo: [
      recebido(1, "2026-08-01"),
      recebido(2, "2026-08-20"),
      recebido(3, "2026-09-05"),
      recebido(4, "2026-09-20"),
      recebido(5, "2026-10-01"),
    ],
    entradasDePedido: [
      chegou(1, "2026-08-08"),
      chegou(2, "2026-08-28"),
      chegou(3, "2026-09-14"),
      chegou(4, "2026-09-30"),
      chegou(5, "2026-10-13"),
    ],
  };

  it("regrasDaLoja(null), ajustes vazios e fornecedor sem prazo nem mínimo: tudo igual", () => {
    const antes = sugestao(caso);
    expect(antes.map((l) => l.peca_id).sort()).toEqual(["filtro", "pneu", "raro"]);
    // O número de antes, escrito à mão (o mesmo da frase da #1102).
    expect(antes.find((l) => l.peca_id === "pneu")?.quantidadeSugerida).toBe(23);
    expect(
      sugestao({ ...caso, regras: regrasDaLoja(null), ajustes: {}, fornecedores: { f1: {} } }),
    ).toEqual(antes);
    expect(sugestao({ ...caso, regras: REGRAS_PADRAO_DA_LOJA })).toEqual(antes);
    // Ajuste da peça sem nada preenchido também não muda nada.
    expect(sugestao({ ...caso, ajustes: { pneu: {}, raro: {}, filtro: {} } })).toEqual(antes);
  });
});

describe("montarSugestaoCompra — os números da loja (#1111)", () => {
  // 1 por dia nas 12 semanas: ritmo 1, letra C (sem preço), sem cotação.
  const umPorDia = (id: string) => vendaTodoDia(id, "2026-08-19", "2026-11-10", 1);
  const base = { pecas: [peca("p1")], saldos: { p1: 0 }, movimentos: umPorDia("p1") };
  const regras = (extra: Partial<RegrasDaLoja>): RegrasDaLoja => ({ ...REGRAS_PADRAO_DA_LOJA, ...extra });

  it("compra a cada 30 dias em vez de 15: quanto ter sobe de 22 pra 37", () => {
    const [padrao] = sugestao(base);
    expect(padrao.quantidadeSugerida).toBe(22); // 1 × (7 + 15 + 0)
    const [trinta] = sugestao({ ...base, regras: regras({ diasDeCobertura: 30 }) });
    expect(trinta.quantidadeSugerida).toBe(37); // 1 × (7 + 30 + 0)
    expect(trinta.explicacao).toMatchObject({ cobertura: 30, alvo: 37 });
    // O ponto de pedido também olha a cobertura (nunca menos que ela).
    expect(trinta.explicacao.pontoDePedido).toBe(30);
    expect(trinta.explicacao.frase).toContain("1 por dia × 37 dias: 7 de prazo, 30 de cobertura e 0 de folga da letra C");
  });

  it("folga por letra da loja: a letra C com 4 dias de folga quer ter 26", () => {
    const [linha] = sugestao({ ...base, regras: regras({ folgaPorLetra: { A: 5, B: 3, C: 4 } }) });
    expect(linha.explicacao).toMatchObject({ letra: "C", folga: 4, alvo: 26 });
    expect(linha.quantidadeSugerida).toBe(26); // 1 × (7 + 15 + 4)
  });

  it("prazo padrão da loja (3 dias) vale quando não há prazo medido, com e sem fornecedor", () => {
    const [semFornecedor] = sugestao({ ...base, regras: regras({ prazoPadraoEmDias: 3 }) });
    expect(semFornecedor.explicacao.prazo).toMatchObject({ dias: 3, medido: false });
    expect(semFornecedor.quantidadeSugerida).toBe(18); // 1 × (3 + 15 + 0)
    expect(semFornecedor.explicacao.frase).toContain("Sem fornecedor com cotação: contei 3 dias de entrega.");
    const [comFornecedor] = sugestao({
      ...base,
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 10, "2026-11-01")],
      regras: regras({ prazoPadraoEmDias: 3 }),
    });
    expect(comFornecedor.explicacao.prazo).toMatchObject({ dias: 3, medido: false });
    expect(comFornecedor.explicacao.frase).toContain("O fornecedor leva 3 dias (padrão: menos de 3 pedidos recebidos).");
  });

  it("histórico de 4 semanas: o ritmo olha só os últimos 28 dias, e a frase fala em 4 semanas", () => {
    // 1 por dia de 19/08 a 12/10 e 3 por dia de 14/10 a 10/11 (28 dias).
    // 12 semanas: 55 + 84 = 139 em 84 dias; outubro: 12 + 3×18 = 66 em 31.
    // 4 semanas (14/10 a 10/11): 84 em 28 dias = 3 por dia, e é o maior.
    const movimentos = [
      ...vendaTodoDia("p1", "2026-08-19", "2026-10-12", 1),
      ...vendaTodoDia("p1", "2026-10-14", "2026-11-10", 3),
    ];
    const [quatro] = sugestao({ ...base, movimentos, regras: regras({ semanasDoRitmo: 4 }) });
    expect(quatro.explicacao.dozeSemanas).toMatchObject({ vendido: 84, dias: 28, diasComEstoque: 28 });
    expect(quatro.explicacao.fonteDoRitmo).toBe("doze_semanas");
    expect(quatro.explicacao.ritmoPorDia).toBe(3);
    expect(quatro.explicacao.mediaSemanal).toBe(21); // 84 / 4
    // O mês passado continua inteiro, mesmo começando antes da janela de 4 semanas.
    expect(quatro.explicacao.mesPassado).toMatchObject({ nome: "outubro", vendido: 66, diasComEstoque: 31 });
    expect(quatro.explicacao.frase).toContain("e 84 nas últimas 4 semanas (3 por dia)");
    const [doze] = sugestao({ ...base, movimentos });
    expect(doze.explicacao.dozeSemanas).toMatchObject({ vendido: 139, dias: 84 });
  });
});

describe("dinheiro parado, alta de preço, medida e gráfico leem os números da loja (#1111)", () => {
  const regras = (extra: Partial<RegrasDaLoja>): RegrasDaLoja => ({ ...REGRAS_PADRAO_DA_LOJA, ...extra });

  it("parado com 60 dias: 61 dias sem saída já entra (no padrão, só com mais de 90)", () => {
    const dados = {
      pecas: [pecaComCusto("d61"), pecaComCusto("d60")],
      saldos: new Map([["d61", 2], ["d60", 2]]),
      movimentos: [],
      // 10/11 menos 61 dias = 10/09; menos 60 = 11/09.
      ultimaSaida: new Map([["d61", "2026-09-10"], ["d60", "2026-09-11"]]),
      hoje: HOJE,
    };
    expect(montarDinheiroParado(dados).parado).toEqual([]);
    const comRegras = montarDinheiroParado({ ...dados, regras: regras({ diasSemSaida: 60 }) });
    expect(comRegras.parado.map((l) => l.peca_id)).toEqual(["d61"]);
  });

  it("sobrando com 4 meses (120 dias): 121 dias de estoque entra; no padrão (180) não", () => {
    const movimentos = vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1); // ritmo 1
    const dados = {
      pecas: [pecaComCusto("p1")],
      saldos: new Map([["p1", 121]]),
      movimentos,
      ultimaSaida: ultimaVendaPorPeca(movimentos),
      hoje: HOJE,
    };
    expect(montarDinheiroParado(dados).sobrando).toEqual([]);
    const comRegras = montarDinheiroParado({ ...dados, regras: regrasDaLoja({ ...semConfig(), meses_sobrando: 4 }) });
    expect(comRegras.sobrando.map((l) => l.peca_id)).toEqual(["p1"]);
  });

  it("sobrando usa o ritmo das semanas da loja (4 semanas: 3 por dia, não o das 12)", () => {
    // 12 semanas: 1 por dia até 12/10 e 3 por dia de 14/10 a 10/11 (ritmo
    // 12 semanas = 139/84 ≈ 1,65; outubro 66/31 ≈ 2,13). Com 4 semanas, 3 por dia.
    // Saldo 400: 400/2,13 ≈ 188 dias (sobra no padrão); 400/3 ≈ 133 (não sobra).
    const movimentos = [
      ...vendaTodoDia("p1", "2026-08-19", "2026-10-12", 1),
      ...vendaTodoDia("p1", "2026-10-14", "2026-11-10", 3),
    ];
    const dados = {
      pecas: [pecaComCusto("p1")],
      saldos: new Map([["p1", 400]]),
      movimentos,
      ultimaSaida: ultimaVendaPorPeca(movimentos),
      hoje: HOJE,
    };
    expect(montarDinheiroParado(dados).sobrando.map((l) => l.peca_id)).toEqual(["p1"]);
    expect(montarDinheiroParado({ ...dados, regras: regras({ semanasDoRitmo: 4 }) }).sobrando).toEqual([]);
  });

  it("alta de preço com 15%: 100 → 110 não entra mais; 100 → 115 entra", () => {
    const pecas = [peca("p1"), peca("p2")];
    const cotacoes = [
      cotacao("p1", "f1", "Ana Pneus", 100, "2026-10-01"),
      cotacao("p1", "f1", "Ana Pneus", 110, "2026-11-01"),
      cotacao("p2", "f1", "Ana Pneus", 100, "2026-10-01"),
      cotacao("p2", "f1", "Ana Pneus", 115, "2026-11-01"),
    ];
    expect(altasDePreco({ pecas, cotacoes }).map((a) => a.peca_id).sort()).toEqual(["p1", "p2"]);
    expect(altasDePreco({ pecas, cotacoes, regras: regras({ altaMinimaEmPorcento: 15 }) }).map((a) => a.peca_id)).toEqual([
      "p2",
    ]);
  });

  it("pneus por medida e o gráfico do \"Por quê?\" usam a mesma janela da loja", () => {
    const pecas = [peca("p1", { medida: "205/55 R16" })];
    const movimentos = vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1);
    const r = regras({ semanasDoRitmo: 4 });
    const linhas = sugestao({ pecas, saldos: { p1: 0 }, movimentos, regras: r });
    const [grupo] = agruparPorMedida({ pecas, saldos: new Map([["p1", 0]]), movimentos, linhas, hoje: HOJE, regras: r });
    expect(grupo.ritmoPorDia).toBe(1);
    const dias = diasDoGraficoDaPeca({
      movimentos,
      pecaId: "p1",
      saldoHoje: 0,
      criadaEm: meioDia("2025-01-01"),
      hoje: HOJE,
      regras: r,
    });
    expect(dias).toHaveLength(28);
    expect(dias[0].dia).toBe("2026-10-14");
    expect(diasDoGraficoDaPeca({ movimentos, pecaId: "p1", saldoHoje: 0, criadaEm: meioDia("2025-01-01"), hoje: HOJE })).toHaveLength(84);
  });
});

function semConfig() {
  return {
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
}

describe("montarSugestaoCompra — o ajuste da peça nesta loja (#1111)", () => {
  // Pouco histórico com mínimo: a quantidade é mínimo − saldo, fácil de montar.
  const comMinimo = (minimo: number, extra: Partial<PecaParaSugestao> = {}) => ({
    pecas: [peca("p1", { estoque_minimo: minimo, ...extra })],
    saldos: { p1: 0 },
  });
  // Ritmo 1, letra C, prazo 7: quer ter 22.
  const umPorDia = { pecas: [peca("p1")], saldos: { p1: 0 }, movimentos: vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1) };

  it("\"não repor\" tira a peça da sugestão (e só ela)", () => {
    const dados = {
      pecas: [peca("p1", { estoque_minimo: 4 }), peca("p2", { estoque_minimo: 4 })],
      saldos: { p1: 0, p2: 0 },
    };
    expect(sugestao(dados).map((l) => l.peca_id).sort()).toEqual(["p1", "p2"]);
    expect(sugestao({ ...dados, ajustes: { p1: { nao_repor: true } } }).map((l) => l.peca_id)).toEqual(["p2"]);
  });

  it("\"não repor\" não muda a letra das outras: a venda dela continua pesando na curva", () => {
    // x vende 900 em dinheiro e y 80: sem x na conta, y viraria A.
    const dados = {
      pecas: [peca("x", { preco_venda: 300 }), peca("y", { preco_venda: 20 })],
      saldos: { x: 0, y: 0 },
      movimentos: [...vendaTodoDia("x", "2026-11-01", "2026-11-03", 1), ...vendaTodoDia("y", "2026-11-01", "2026-11-04", 1)],
    };
    const [y] = sugestao({ ...dados, ajustes: { x: { nao_repor: true } } });
    expect(y).toMatchObject({ peca_id: "y", letra: "B" });
  });

  it("mínimo da loja vale no lugar do mínimo da peça (pouco histórico)", () => {
    const [linha] = sugestao({ ...comMinimo(4), ajustes: { p1: { minimo: 10 } } });
    expect(linha).toMatchObject({ quantidadeSugerida: 10, estoque_minimo: 10 });
    expect(linha.explicacao).toMatchObject({ alvo: 10, alvoDoMinimo: true, poucoHistorico: { usou: "minimo" } });
    expect(linha.explicacao.frase).toContain("Usei o mínimo desta loja (10): recomendo comprar 10.");
  });

  it("mínimo da loja numa peça sem mínimo cadastrado também faz ela entrar", () => {
    expect(sugestao({ pecas: [peca("p1")], saldos: { p1: 1 } })).toEqual([]);
    const [linha] = sugestao({ pecas: [peca("p1")], saldos: { p1: 1 }, ajustes: { p1: { minimo: 3 } } });
    expect(linha).toMatchObject({ quantidadeSugerida: 2, estoque_minimo: 3 });
  });

  it("mínimo da loja menor que o da peça: vale o da loja (a peça não entra com saldo acima dele)", () => {
    expect(sugestao({ ...comMinimo(10), saldos: { p1: 5 }, ajustes: { p1: { minimo: 2 } } })).toEqual([]);
  });

  it("mínimo da loja acima da conta pela venda vira o \"quanto ter\" (entra pelo mínimo)", () => {
    // Pela venda quer 22; com saldo 30 não entraria. Mínimo da loja 40: entra e compra 10.
    const [linha] = sugestao({ ...umPorDia, saldos: { p1: 30 }, ajustes: { p1: { minimo: 40 } } });
    expect(linha).toMatchObject({ quantidadeSugerida: 10, estoque_minimo: 40 });
    expect(linha.explicacao).toMatchObject({ alvo: 40, alvoDoMinimo: true });
    expect(linha.explicacao.frase).toContain("O ideal é ter 40 (o mínimo desta loja).");
  });
});

describe("montarSugestaoCompra — embalagem (múltiplo) e máximo da loja (#1111)", () => {
  // Pouco histórico com mínimo: a falta é mínimo − saldo, escrita à mão.
  const falta = (minimo: number, extra: Partial<PecaParaSugestao> = {}) => ({
    pecas: [peca("p1", { estoque_minimo: minimo, ...extra })],
    saldos: { p1: 0 },
  });

  it("caixa com 12 e a conta pede 7: compra 12, e a frase diz por quê", () => {
    const [linha] = sugestao({ ...falta(7), ajustes: { p1: { multiplo: 12 } } });
    expect(linha.quantidadeSugerida).toBe(12);
    expect(linha.explicacao.ajuste).toEqual({ minimoDaLoja: false, semAjuste: 7, multiplo: 12, maximo: null });
    expect(linha.explicacao.frase).toContain("Arredondei de 7 pra 12: vem em caixa com 12.");
    expect(linha.explicacao.frase).toMatch(/recomendo comprar 12\.$/);
  });

  it("caixa com 12 e a conta pede 12: compra 12, não 24 (e a frase não fala de arredondar)", () => {
    const [linha] = sugestao({ ...falta(12), ajustes: { p1: { multiplo: 12 } } });
    expect(linha.quantidadeSugerida).toBe(12);
    expect(linha.explicacao.ajuste).toBeNull();
    expect(linha.explicacao.frase).not.toContain("Arredondei");
  });

  it("caixa com 12 e a conta pede 13: duas caixas (24)", () => {
    const [linha] = sugestao({ ...falta(13), ajustes: { p1: { multiplo: 12 } } });
    expect(linha.quantidadeSugerida).toBe(24);
  });

  it("caixa com 3 (inteiro) e a conta pede 7: compra 9 (três caixas), e a frase diz por quê", () => {
    const [linha] = sugestao({ ...falta(7), ajustes: { p1: { multiplo: 3 } } });
    expect(linha.quantidadeSugerida).toBe(9);
    expect(linha.explicacao.ajuste).toEqual({ minimoDaLoja: false, semAjuste: 7, multiplo: 3, maximo: null });
    expect(linha.explicacao.frase).toContain("Arredondei de 7 pra 9: vem em caixa com 3.");
  });

  it("caixa com 3 e a conta pede 6: compra 6, sem arredondar", () => {
    const [linha] = sugestao({ ...falta(6), ajustes: { p1: { multiplo: 3 } } });
    expect(linha.quantidadeSugerida).toBe(6);
    expect(linha.explicacao.ajuste).toBeNull();
  });

  it("fração respeitada: óleo em litro, frasco de 0,5 e falta de 6,2 → 6,5 (sem cauda do ponto flutuante)", () => {
    const [linha] = sugestao({ ...falta(6.2, { unidade: "L" }), ajustes: { p1: { multiplo: 0.5 } } });
    expect(linha.quantidadeSugerida).toBe(6.5);
    expect(linha.explicacao.frase).toContain("Arredondei de 6,2 pra 6,5: vem em caixa com 0,5.");
  });

  it("fração sem cauda: falta 2,1 com múltiplo 0,3 dá 2,1 (2,1 / 0,3 é 7,000000000000001 no computador)", () => {
    const [linha] = sugestao({ ...falta(2.1, { unidade: "L" }), ajustes: { p1: { multiplo: 0.3 } } });
    expect(linha.quantidadeSugerida).toBe(2.1);
    expect(linha.explicacao.ajuste).toBeNull();
  });

  it("frasco que passaria do máximo arredonda pra baixo, em fração: teto 1,25 com frasco 0,5 dá 1", () => {
    const [linha] = sugestao({ ...falta(2, { unidade: "L" }), ajustes: { p1: { multiplo: 0.5, maximo: 1.25 } } });
    expect(linha.quantidadeSugerida).toBe(1);
  });

  it("sem embalagem, a compra continua em número inteiro (6,2 → 7, como antes)", () => {
    const [linha] = sugestao(falta(6.2, { unidade: "L" }));
    expect(linha.quantidadeSugerida).toBe(7);
  });

  it("máximo limita: teto = máximo − saldo − já pedido", () => {
    // Ritmo 1, quer ter 22; tem 2, já pediu 3 → pediria 17. Máximo 10: 10 − 2 − 3 = 5.
    const dados = {
      pecas: [peca("p1")],
      saldos: { p1: 2 },
      movimentos: vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1),
      pedidos: [{ status: "pendente" as const, itens: [{ peca_id: "p1", quantidade_pedida: 3, quantidade_recebida: 0 }] }],
    };
    expect(sugestao(dados)[0].quantidadeSugerida).toBe(17);
    const [linha] = sugestao({ ...dados, ajustes: { p1: { maximo: 10 } } });
    expect(linha.quantidadeSugerida).toBe(5);
    expect(linha.explicacao.ajuste).toEqual({ minimoDaLoja: false, semAjuste: 17, multiplo: null, maximo: 10 });
    // A frase diz quanto ficou a compra (5), e que o 10 é o teto do ESTOQUE, não da compra.
    expect(linha.explicacao.frase).toContain(
      "A conta pedia 17; ficou em 5 pro estoque não passar de 10, o máximo desta loja.",
    );
    expect(linha.explicacao.frase).not.toContain("limitei a 10");
  });

  it("máximo acima da conta não muda nada", () => {
    const [linha] = sugestao({ ...falta(7), ajustes: { p1: { maximo: 50 } } });
    expect(linha.quantidadeSugerida).toBe(7);
    expect(linha.explicacao.ajuste).toBeNull();
  });

  it("saldo + já pedido já no máximo (ou acima): o teto é 0, nunca negativo, e a peça sai da lista", () => {
    const dados = { pecas: [peca("p1", { estoque_minimo: 10 })], saldos: { p1: 6 } };
    expect(sugestao(dados)[0].quantidadeSugerida).toBe(4);
    expect(sugestao({ ...dados, ajustes: { p1: { maximo: 6 } } })).toEqual([]);
    expect(sugestao({ ...dados, ajustes: { p1: { maximo: 4 } } })).toEqual([]);
  });

  it("máximo fracionado sem embalagem: limita em número inteiro, pra baixo (teto 3,5 → 3)", () => {
    const [linha] = sugestao({ ...falta(7), saldos: { p1: 0 }, ajustes: { p1: { maximo: 3.5 } } });
    expect(linha.quantidadeSugerida).toBe(3);
  });

  it("máximo e embalagem: limita no teto e arredonda pra baixo à caixa (pede 30, teto 20, caixa 12 → 12)", () => {
    const [linha] = sugestao({ ...falta(30), ajustes: { p1: { multiplo: 12, maximo: 20 } } });
    expect(linha.quantidadeSugerida).toBe(12);
    expect(linha.explicacao.ajuste).toEqual({ minimoDaLoja: false, semAjuste: 30, multiplo: 12, maximo: 20 });
    expect(linha.explicacao.frase).toContain(
      "A conta pedia 30; ficou em 12 pro estoque não passar de 20, o máximo desta loja: vem em caixa com 12.",
    );
  });

  it("caixa que passaria do máximo: arredonda pra baixo, e se não cabe uma caixa, não compra", () => {
    // pede 7, caixa 12 → 12, mas teto 10: uma caixa não cabe → 0, e a peça sai.
    expect(sugestao({ ...falta(7), ajustes: { p1: { multiplo: 12, maximo: 10 } } })).toEqual([]);
    // pede 15, caixa 12 → 24, teto 20 → 12.
    const [linha] = sugestao({ ...falta(15), ajustes: { p1: { multiplo: 12, maximo: 20 } } });
    expect(linha.quantidadeSugerida).toBe(12);
    expect(linha.explicacao.frase).toContain(
      "A conta pedia 15; ficou em 12 pro estoque não passar de 20, o máximo desta loja: vem em caixa com 12.",
    );
  });

  it("o total da linha usa a quantidade ajustada", () => {
    const [linha] = sugestao({
      ...falta(7),
      cotacoes: [cotacao("p1", "f1", "Ana Pneus", 2.5, "2026-11-01")],
      ajustes: { p1: { multiplo: 12 } },
    });
    expect(linha).toMatchObject({ quantidadeSugerida: 12, preco: 2.5, total: 30 });
  });
});

describe("montarSugestaoCompra — prazo e pedido mínimo cadastrados no fornecedor (#1111)", () => {
  // Ritmo 1, letra C. Fornecedor f1 medido em 12 dias (3 pedidos).
  const medido12 = {
    pecas: [peca("p1")],
    saldos: { p1: 0 },
    movimentos: vendaTodoDia("p1", "2026-08-19", "2026-11-10", 1),
    cotacoes: [cotacao("p1", "f1", "Ana Pneus", 10, "2026-11-01")],
    pedidosParaPrazo: [1, 2, 3].map((numero) => ({
      fornecedor_id: "f1",
      numero,
      data_pedido: `2026-10-0${numero}`,
      status: "recebido" as const,
    })),
    entradasDePedido: [1, 2, 3].map((numero) => entrada("outra", `2026-10-1${numero + 2}`, 1, "compra", `Pedido ${numero}`)),
  };

  it("prazo digitado (2 dias) vale no lugar do medido (12): quanto ter cai de 27 pra 17", () => {
    const [medido] = sugestao(medido12);
    expect(medido.explicacao.prazo).toEqual({ dias: 12, medido: true, pedidosMedidos: 3, digitado: false });
    expect(medido.quantidadeSugerida).toBe(27); // 1 × (12 + 15 + 0)
    const [digitado] = sugestao({ ...medido12, fornecedores: { f1: { prazo_entrega_dias: 2 } } });
    expect(digitado.explicacao.prazo).toEqual({ dias: 2, medido: false, pedidosMedidos: 3, digitado: true });
    expect(digitado.quantidadeSugerida).toBe(17); // 1 × (2 + 15 + 0)
    expect(digitado.explicacao.frase).toContain("O fornecedor leva 2 dias (prazo cadastrado no fornecedor).");
    expect(digitado.explicacao.frase).toContain("1 por dia × 17 dias: 2 de prazo, 15 de cobertura e 0 de folga da letra C");
  });

  it("prazo digitado 0 (entrega no mesmo dia) é prazo de verdade", () => {
    const [linha] = sugestao({ ...medido12, fornecedores: { f1: { prazo_entrega_dias: 0 } } });
    expect(linha.explicacao.prazo).toMatchObject({ dias: 0, digitado: true });
  });

  it("prazo vazio volta pro medido; sem medido, pro padrão da loja", () => {
    const [medido] = sugestao({ ...medido12, fornecedores: { f1: { prazo_entrega_dias: null } } });
    expect(medido.explicacao.prazo).toMatchObject({ dias: 12, medido: true, digitado: false });
    const [padrao] = sugestao({
      ...medido12,
      pedidosParaPrazo: [],
      entradasDePedido: [],
      fornecedores: { f1: { prazo_entrega_dias: null } },
      regras: { ...REGRAS_PADRAO_DA_LOJA, prazoPadraoEmDias: 4 },
    });
    expect(padrao.explicacao.prazo).toEqual({ dias: 4, medido: false, pedidosMedidos: 0, digitado: false });
  });

  it("o prazo digitado é só do fornecedor dele: outra peça, de outro fornecedor, segue o medido/padrão", () => {
    const linhas = sugestao({
      ...medido12,
      pecas: [peca("p1"), peca("p2")],
      saldos: { p1: 0, p2: 0 },
      movimentos: [...medido12.movimentos, ...vendaTodoDia("p2", "2026-08-19", "2026-11-10", 1)],
      cotacoes: [...medido12.cotacoes, cotacao("p2", "f2", "Bia Peças", 10, "2026-11-01")],
      fornecedores: { f1: { prazo_entrega_dias: 2 } },
    });
    expect(explicacaoDe(linhas, "p1").prazo).toMatchObject({ dias: 2, digitado: true });
    expect(explicacaoDe(linhas, "p2").prazo).toEqual({ dias: 7, medido: false, pedidosMedidos: 0, digitado: false });
  });
});

describe("faltaProPedidoMinimo — quanto falta pro pedido mínimo do fornecedor (#1111)", () => {
  it("total abaixo do mínimo: a diferença, no centavo", () => {
    expect(faltaProPedidoMinimo(450, 500)).toBe(50);
    expect(faltaProPedidoMinimo(499.99, 500)).toBe(0.01);
    // 0,1 + 0,2 = 0,30000000000000004: a diferença sai fechada no centavo.
    expect(faltaProPedidoMinimo(0.1 + 0.2, 1)).toBe(0.7);
  });

  it("chegou ou passou do mínimo: falta 0", () => {
    expect(faltaProPedidoMinimo(500, 500)).toBe(0);
    expect(faltaProPedidoMinimo(612.4, 500)).toBe(0);
  });

  it("fornecedor sem pedido mínimo: null (não há o que avisar)", () => {
    expect(faltaProPedidoMinimo(100, null)).toBeNull();
    expect(faltaProPedidoMinimo(100, undefined)).toBeNull();
  });
});

describe("itensParaAdiantar — o que dá pra adiantar pra chegar no pedido mínimo (#1111)", () => {
  // Todas vendem 1 por dia (letra C, prazo padrão 7): ponto de pedido 15, quanto ter 22.
  const umPorDia = (id: string) => vendaTodoDia(id, "2026-08-19", "2026-11-10", 1);
  const dados = (extra: Parameters<typeof sugestao>[0] extends infer T ? Partial<T> : never = {}) => ({
    pecas: [
      peca("na-lista"), // saldo 10: já está na sugestão
      peca("logo"), // saldo 18: acima do ponto (15), abaixo do quanto ter (22)
      peca("longe"), // saldo 30: acima do quanto ter, não precisa
      peca("outro-forn"), // saldo 18, mas é de outro fornecedor
      peca("nao-repor"), // saldo 18, "não repor"
      peca("rara", { estoque_minimo: 2 }), // pouco histórico: sem ritmo não dá pra dizer quando acaba
    ],
    saldos: { "na-lista": 10, logo: 18, longe: 30, "outro-forn": 18, "nao-repor": 18, rara: 5 },
    movimentos: [
      ...umPorDia("na-lista"),
      ...umPorDia("logo"),
      ...umPorDia("longe"),
      ...umPorDia("outro-forn"),
      ...umPorDia("nao-repor"),
      saida("rara", "2026-10-20", 1),
    ],
    cotacoes: [
      cotacao("na-lista", "f1", "Ana Pneus", 10, "2026-11-01"),
      cotacao("logo", "f1", "Ana Pneus", 7.5, "2026-11-01"),
      cotacao("longe", "f1", "Ana Pneus", 10, "2026-11-01"),
      cotacao("outro-forn", "f2", "Bia Peças", 10, "2026-11-01"),
      cotacao("nao-repor", "f1", "Ana Pneus", 10, "2026-11-01"),
      cotacao("rara", "f1", "Ana Pneus", 10, "2026-11-01"),
    ],
    ajustes: { "nao-repor": { nao_repor: true } },
    fornecedores: { f1: { pedido_minimo: 500 }, f2: { pedido_minimo: 500 } },
    ...extra,
  });
  /** Monta como a tela: as mesmas entradas de `sugestao`, mais as linhas. */
  function adiantar(d: ReturnType<typeof dados>) {
    const linhas = sugestao(d);
    const entrada = {
      pecas: d.pecas,
      saldos: new Map(Object.entries(d.saldos)),
      movimentos: d.movimentos,
      cotacoes: d.cotacoes,
      pedidos: (d as { pedidos?: PedidoParaSugestao[] }).pedidos ?? [],
      pedidosParaPrazo: [],
      entradasDePedido: [],
      hoje: HOJE,
      regras: (d as { regras?: RegrasDaLoja }).regras,
      ajustes: new Map(
        Object.entries(d.ajustes).map(([id, a]) => [id, { multiplo: null, nao_repor: false, maximo: null, minimo: null, ...a }]),
      ),
      fornecedores: new Map(
        Object.entries(d.fornecedores).map(([id, f]) => [id, { prazo_entrega_dias: null, pedido_minimo: null, ...f }]),
      ),
    };
    return { linhas, porFornecedor: itensParaAdiantar({ ...entrada, linhas }) };
  }

  it("a peça do fornecedor que entra na sugestão antes da próxima compra, com a quantidade pela conta do quanto ter", () => {
    const { linhas, porFornecedor } = adiantar(dados());
    expect(linhas.map((l) => l.peca_id)).toEqual(["na-lista"]);
    expect(porFornecedor.get("f1")).toEqual([
      {
        peca_id: "logo",
        descricao: "Peça logo",
        unidade: "un",
        saldo: 18,
        diasRestantes: 18,
        quantidade: 4, // quanto ter 22 − 18
        fornecedor: { id: "f1", nome: "Ana Pneus" },
        preco: 7.5,
        total: 30,
      },
    ]);
    // f2 também tem mínimo e a "outro-forn" é dele.
    expect(porFornecedor.get("f2")?.map((i) => i.peca_id)).toEqual(["outro-forn"]);
  });

  it("fornecedor sem pedido mínimo não ganha lista", () => {
    const { porFornecedor } = adiantar(dados({ fornecedores: { f1: { pedido_minimo: 500 } } }));
    expect(porFornecedor.has("f2")).toBe(false);
  });

  it("o já pedido desconta, e a embalagem e o máximo valem como na sugestão", () => {
    const { porFornecedor } = adiantar(
      dados({
        ajustes: { "nao-repor": { nao_repor: true }, logo: { multiplo: 6 } },
      }),
    );
    expect(porFornecedor.get("f1")?.[0]).toMatchObject({ peca_id: "logo", quantidade: 6 });
    const comPedido = adiantar(
      dados({
        pedidos: [{ status: "pendente", itens: [{ peca_id: "logo", quantidade_pedida: 4, quantidade_recebida: 0 }] }],
      } as never),
    );
    expect(comPedido.porFornecedor.get("f1")).toEqual([]);
  });

  it("compra a cada 30 dias: o quanto ter sobe (37) e a \"longe\" também dá pra adiantar", () => {
    const { porFornecedor } = adiantar(dados({ regras: { ...REGRAS_PADRAO_DA_LOJA, diasDeCobertura: 30 } } as never));
    // ponto de pedido 30: a "logo" (18) e a "na-lista" (10) já entram na sugestão; "longe" (30) também.
    expect(porFornecedor.get("f1")).toEqual([]);
    const maisLonge = adiantar(
      dados({ regras: { ...REGRAS_PADRAO_DA_LOJA, diasDeCobertura: 30 }, saldos: { "na-lista": 10, logo: 18, longe: 33, "outro-forn": 18, "nao-repor": 18, rara: 5 } } as never),
    );
    expect(maisLonge.porFornecedor.get("f1")).toMatchObject([{ peca_id: "longe", quantidade: 4 }]); // 37 − 33
  });
});

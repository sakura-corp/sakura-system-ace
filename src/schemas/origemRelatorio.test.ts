import { describe, expect, it } from "vitest";
import { origemPorPeriodo, type ClienteDaOrigem } from "./origemRelatorio";
import { resumoDoPeriodo } from "./relacoes";
import { ROTULO_SEM_ORIGEM } from "./origemCliente";
import { CLIENTE_CONSUMIDOR_ID } from "@/types/cliente";
import type { ItemOS, OrdemServico } from "@/types/os";

// #1022: a aba "De onde vieram" de Relações. Conta pela origem DA OS, com a
// mesma regra de venda do resto de Relações (o Vendido do Resumo).

function item(parcial: Partial<ItemOS> = {}): ItemOS {
  return {
    id: "i",
    ordem_servico_id: "os",
    tipo: "peca",
    peca_id: "pneu",
    servico_id: null,
    tecnico_id: null,
    descricao: "Pneu",
    quantidade: 1,
    preco_unitario: 100,
    desconto: 0,
    ...parcial,
  };
}

// Meio-dia em UTC: cai no mesmo dia em São Paulo e em UTC (test:fusos).
let seq = 0;
function ordem(parcial: Partial<OrdemServico> & { dia?: string; valor?: number }): OrdemServico {
  const { dia, valor, ...resto } = parcial;
  seq += 1;
  return {
    id: `os-${seq}`,
    numero: seq,
    loja_id: "loja",
    cliente_id: "cli",
    veiculo_id: null,
    status: "faturada",
    km_entrada: null,
    descricao_problema: null,
    forma_pagamento: null,
    parcelas: 1,
    data_abertura: `${dia ?? "2026-11-10"}T12:00:00.000Z`,
    data_fechamento: null,
    vendedor_id: null,
    criado_por_id: null,
    atualizado_por_id: null,
    itens: [item({ preco_unitario: valor ?? 100 })],
    origem: null,
    origem_detalhe: null,
    ...resto,
  };
}

function cliente(parcial: Partial<ClienteDaOrigem> & { dia?: string }): ClienteDaOrigem {
  const { dia, ...resto } = parcial;
  seq += 1;
  return {
    id: `cli-${seq}`,
    criado_em: `${dia ?? "2026-11-10"}T12:00:00.000Z`,
    origem: null,
    origem_detalhe: null,
    ...resto,
  };
}

const periodo = { de: "2026-11-01", ate: "2026-11-30" };

function linha(resultado: ReturnType<typeof origemPorPeriodo>, rotulo: string) {
  return resultado.linhas.find((l) => l.rotulo === rotulo);
}

describe("origemPorPeriodo — vendas por origem", () => {
  it("3 vendas do Google e 1 sem origem: Google com 3 e o total; Não informado com 1; orçamento aberto não é venda", () => {
    const ordens = [
      ordem({ origem: "google", valor: 100 }),
      ordem({ origem: "google", valor: 250.5 }),
      ordem({ origem: "google", valor: 49.5, tipo: "venda_balcao" }),
      ordem({ origem: null, valor: 80 }),
      ordem({ origem: "google", valor: 999, status: "orcamento", numero: null, numero_orcamento: 7 }),
      ordem({ origem: "google", valor: 999, status: "recusado", numero: null, numero_orcamento: 8 }),
    ];
    const r = origemPorPeriodo({ ordens, clientes: [], periodo });

    const google = linha(r, "Google");
    expect(google?.vendas).toBe(3);
    expect(google?.totalVendido).toBe(400);
    expect(google?.ticketMedio).toBeCloseTo(133.33, 2);
    const semOrigem = linha(r, ROTULO_SEM_ORIGEM);
    expect(semOrigem?.vendas).toBe(1);
    expect(semOrigem?.totalVendido).toBe(80);
    expect(r.totalVendido).toBe(480);
    expect(r.ticketMedio).toBe(120);
    expect(google?.percentualDoTotal).toBeCloseTo((400 / 480) * 100, 5);
  });

  it("fora do período não entra", () => {
    const r = origemPorPeriodo({
      ordens: [ordem({ origem: "google", dia: "2026-10-31" }), ordem({ origem: "google", dia: "2026-12-01" })],
      clientes: [],
      periodo,
    });
    expect(linha(r, "Google")).toBeUndefined();
    expect(r.totalVendido).toBe(0);
  });

  it("Não informado aparece sempre, mesmo sem nada, e vem por último", () => {
    const vazio = origemPorPeriodo({ ordens: [], clientes: [], periodo });
    expect(vazio.linhas.map((l) => l.rotulo)).toEqual([ROTULO_SEM_ORIGEM]);
    expect(vazio.linhas[0].vendas).toBe(0);
    expect(vazio.linhas[0].ticketMedio).toBe(0);
    expect(vazio.linhas[0].percentualDoTotal).toBe(0);

    const r = origemPorPeriodo({
      ordens: [ordem({ origem: null, valor: 900 }), ordem({ origem: "indicacao", valor: 10 })],
      clientes: [],
      periodo,
    });
    expect(r.linhas.map((l) => l.rotulo)).toEqual(["Indicação", ROTULO_SEM_ORIGEM]);
  });

  it("as origens vêm da que vendeu mais pra que vendeu menos", () => {
    const r = origemPorPeriodo({
      ordens: [ordem({ origem: "indicacao", valor: 10 }), ordem({ origem: "google", valor: 300 })],
      clientes: [],
      periodo,
    });
    expect(r.linhas.map((l) => l.rotulo)).toEqual(["Google", "Indicação", ROTULO_SEM_ORIGEM]);
  });

  it("a soma das linhas é o Vendido do Resumo (a mesma conta das outras abas)", () => {
    const ordens = [
      ordem({ origem: "google", valor: 100.1 }),
      ordem({ origem: "google", valor: 0.2, itens: [item({ preco_unitario: 0.1, quantidade: 3, desconto: 0.05 })] }),
      ordem({ origem: "indicacao", valor: 33.33, status: "em_andamento" }),
      ordem({ origem: "anuncio_redes", valor: 77.77, status: "concluida" }),
      ordem({ origem: null, valor: 12.34, tipo: "venda_balcao", cliente_id: CLIENTE_CONSUMIDOR_ID }),
      ordem({ origem: "google", valor: 500, status: "orcamento", numero: null }),
      ordem({ origem: "google", valor: 500, dia: "2026-10-15" }),
    ];
    const r = origemPorPeriodo({ ordens, clientes: [], periodo });
    const resumo = resumoDoPeriodo({
      ordens,
      movimentos: [],
      custoPeca: new Map(),
      custoServico: new Map(),
      periodo,
    });
    const somaDasLinhas = r.linhas.reduce((s, l) => s + Math.round(l.totalVendido * 100), 0) / 100;
    expect(somaDasLinhas).toBe(resumo.vendido);
    expect(r.totalVendido).toBe(resumo.vendido);
    const somaDasVendas = r.linhas.reduce((s, l) => s + l.vendas, 0);
    expect(somaDasVendas).toBe(5);
  });
});

describe("origemPorPeriodo — centavos quebrados (revisão do PR)", () => {
  it("quantidade quebrada: arredonda uma vez só, como o Resumo, e as linhas e os detalhes fecham no total", () => {
    // 1,5 × 33,33 = 49,995 por OS: arredondando OS por OS daria 150,00; o Resumo dá 149,99.
    const quebrada = (origem: OrdemServico["origem"], detalhe: string) =>
      ordem({ origem, origem_detalhe: detalhe, itens: [item({ quantidade: 1.5, preco_unitario: 33.33 })] });
    const ordens = [quebrada("google", "A"), quebrada("google", "B"), quebrada("indicacao", "C")];
    const r = origemPorPeriodo({ ordens, clientes: [], periodo });
    const resumo = resumoDoPeriodo({ ordens, movimentos: [], custoPeca: new Map(), custoServico: new Map(), periodo });

    expect(r.totalVendido).toBe(resumo.vendido);
    const centavos = (v: number) => Math.round(v * 100);
    expect(r.linhas.reduce((s, l) => s + centavos(l.totalVendido), 0)).toBe(centavos(resumo.vendido));
    for (const l of r.linhas) {
      expect(l.detalhes.reduce((s, d) => s + centavos(d.totalVendido), 0)).toBe(centavos(l.totalVendido));
    }
  });
});

describe("origemPorPeriodo — detalhe (qual anúncio ou quem indicou)", () => {
  it("junta maiúscula/minúscula e espaços; sem texto vira 'Sem detalhe'", () => {
    const r = origemPorPeriodo({
      ordens: [
        ordem({ origem: "indicacao", origem_detalhe: "Seu João", valor: 10 }),
        ordem({ origem: "indicacao", origem_detalhe: "  seu   JOÃO ", valor: 20 }),
        ordem({ origem: "indicacao", origem_detalhe: "Maria", valor: 5 }),
        ordem({ origem: "indicacao", origem_detalhe: "   ", valor: 1 }),
        ordem({ origem: "indicacao", valor: 1 }),
      ],
      clientes: [cliente({ origem: "indicacao", origem_detalhe: "SEU JOÃO" })],
      periodo,
    });
    const ind = linha(r, "Indicação");
    expect(ind?.detalhes.map((d) => [d.rotulo, d.vendas, d.totalVendido, d.clientesNovos])).toEqual([
      ["Seu João", 2, 30, 1],
      ["Maria", 1, 5, 0],
      ["Sem detalhe", 2, 2, 0],
    ]);
  });
});

describe("origemPorPeriodo — clientes novos", () => {
  it("conta os clientes cadastrados no período pela origem do cliente; o Consumidor não conta", () => {
    const r = origemPorPeriodo({
      ordens: [],
      clientes: [
        cliente({ origem: "google" }),
        cliente({ origem: "google", dia: "2026-11-30" }),
        cliente({ origem: "google", dia: "2026-10-31" }),
        cliente({ origem: null }),
        cliente({ id: CLIENTE_CONSUMIDOR_ID, origem: null }),
      ],
      periodo,
    });
    expect(linha(r, "Google")?.clientesNovos).toBe(2);
    expect(linha(r, "Google")?.vendas).toBe(0);
    expect(linha(r, ROTULO_SEM_ORIGEM)?.clientesNovos).toBe(1);
    expect(r.clientesNovos).toBe(3);
  });

  it("sem acesso aos clientes (null): clientes novos fica nulo, sem fingir zero", () => {
    const r = origemPorPeriodo({ ordens: [ordem({ origem: "google" })], clientes: null, periodo });
    expect(linha(r, "Google")?.clientesNovos).toBeNull();
    expect(r.clientesNovos).toBeNull();
  });
});

describe("origemPorPeriodo — orçamentos", () => {
  it("conta os feitos no período e os aprovados, pela data em que foi orçado", () => {
    const r = origemPorPeriodo({
      ordens: [
        // aberto, feito no período
        ordem({ origem: "google", status: "orcamento", numero: null, numero_orcamento: 1 }),
        // recusado
        ordem({ origem: "google", status: "recusado", numero: null, numero_orcamento: 2 }),
        // aprovado: orçado em novembro, aprovado em dezembro (data_abertura vira a da aprovação)
        ordem({
          origem: "google",
          status: "em_andamento",
          numero_orcamento: 3,
          orcado_em: "2026-11-20T12:00:00.000Z",
          dia: "2026-12-02",
        }),
        // aprovado, mas orçado em outubro: fora
        ordem({
          origem: "google",
          status: "faturada",
          numero_orcamento: 4,
          orcado_em: "2026-10-20T12:00:00.000Z",
          dia: "2026-11-05",
        }),
        // OS que nunca foi orçamento: não entra
        ordem({ origem: "google" }),
        ordem({ origem: null, status: "orcamento", numero: null, numero_orcamento: 5 }),
      ],
      clientes: [],
      periodo,
    });
    expect(r.orcamentos.map((o) => [o.rotulo, o.feitos, o.aprovados])).toEqual([
      ["Google", 3, 1],
      [ROTULO_SEM_ORIGEM, 1, 0],
    ]);
    expect(r.orcamentos[0].percentualAprovados).toBeCloseTo(100 / 3, 5);
    expect(r.orcamentos[1].percentualAprovados).toBe(0);
  });
});

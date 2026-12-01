import { describe, expect, it } from "vitest";
import {
  contasVencendoAte,
  hojeAteAgora,
  diasDesde,
  janelaDoMesAteODia,
  mesmaJanelaNoMesAnterior,
  metricasDoPeriodo,
  mostraBlocosDeOS,
  moduloQueFaltaAoCartao,
  movimentosDaJanela,
  rotuloDeIdade,
  valoresPorCartao,
  variacaoPercentual,
  variacoesPorCartao,
} from "./painelInicio";
import type { ContaPagar } from "@/types/contaPagar";
import type { MovimentoCaixa } from "@/types/caixa";
import type { OrdemDasRelacoes } from "./relacoes";

function conta(vencimento: string, valor: number, status: ContaPagar["status"] = "pendente") {
  return { vencimento, valor, status } as ContaPagar;
}

function entrada(data: Date, valor: number, ordemId?: string) {
  return {
    id: `mov-${data.getTime()}-${valor}`,
    data: data.toISOString(),
    tipo: "entrada",
    valor,
    ordem_servico_id: ordemId ?? null,
    ordem_servico: ordemId ? { id: ordemId, itens: [] } : null,
  } as unknown as MovimentoCaixa;
}

describe("contasVencendoAte", () => {
  // O bug que este cartão tinha: no dia 31 ele mostrava R$ 0,00 porque só
  // somava o mês corrente, com uma conta vencendo no dia seguinte.
  const hoje31DeJaneiro = new Date(2026, 0, 31);

  it("enxerga a conta que vence já no mês que vem", () => {
    const total = contasVencendoAte(
      [conta("2026-02-01", 3200), conta("2026-02-05", 890)],
      hoje31DeJaneiro,
    );
    expect(total).toBe(4090);
  });

  it("inclui conta já vencida, que é a mais urgente de todas", () => {
    expect(contasVencendoAte([conta("2025-12-10", 500)], hoje31DeJaneiro)).toBe(500);
  });

  it("ignora conta já paga", () => {
    expect(contasVencendoAte([conta("2026-02-01", 3200, "paga")], hoje31DeJaneiro)).toBe(0);
  });

  it("para no limite da janela", () => {
    // 31/01 + 15 dias = 15/02. A do dia 16 fica de fora.
    const contas = [conta("2026-02-15", 100), conta("2026-02-16", 999)];
    expect(contasVencendoAte(contas, hoje31DeJaneiro)).toBe(100);
  });
});

describe("janelas de comparação", () => {
  it("vai do dia 1º até o fim do dia de hoje", () => {
    const janela = janelaDoMesAteODia(new Date(2026, 8, 9, 14, 30));
    expect(janela.inicio).toEqual(new Date(2026, 8, 1));
    expect(janela.fim).toEqual(new Date(2026, 8, 9, 23, 59, 59, 999));
  });

  it("compara com a mesma fatia do mês anterior, não com o mês inteiro", () => {
    const janela = mesmaJanelaNoMesAnterior(new Date(2026, 8, 9));
    expect(janela.inicio).toEqual(new Date(2026, 7, 1));
    expect(janela.fim).toEqual(new Date(2026, 7, 9, 23, 59, 59, 999));
  });

  it("segura o dia no último do mês em vez de transbordar", () => {
    // 31 de março olhando pra fevereiro: 28, nunca "31 de fevereiro" (que o
    // JavaScript viraria em 3 de março, calado).
    const janela = mesmaJanelaNoMesAnterior(new Date(2026, 2, 31));
    expect(janela.fim.getMonth()).toBe(1);
    expect(janela.fim.getDate()).toBe(28);
  });

  it("segura no 29 em ano bissexto", () => {
    const janela = mesmaJanelaNoMesAnterior(new Date(2024, 2, 31));
    expect(janela.fim.getDate()).toBe(29);
  });

  it("atravessa a virada do ano", () => {
    const janela = mesmaJanelaNoMesAnterior(new Date(2026, 0, 10));
    expect(janela.inicio).toEqual(new Date(2025, 11, 1));
    expect(janela.fim.getFullYear()).toBe(2025);
    expect(janela.fim.getMonth()).toBe(11);
  });
});

describe("movimentosDaJanela e metricasDoPeriodo", () => {
  const janela = janelaDoMesAteODia(new Date(2026, 8, 9));

  it("deixa de fora o que está antes e depois da janela", () => {
    const dentro = entrada(new Date(2026, 8, 5, 10), 100);
    const antes = entrada(new Date(2026, 7, 31, 10), 999);
    const depois = entrada(new Date(2026, 8, 10, 10), 999);
    const filtrados = movimentosDaJanela([dentro, antes, depois], janela);
    expect(filtrados).toEqual([dentro]);
  });

  it("pega lançamento feito no fim da noite do último dia", () => {
    // O horário é de propósito: 22h no Brasil já é o dia seguinte em UTC, e
    // foi exatamente assim que uma OS sumiu da lista (seção 6, item 34).
    const tarde = entrada(new Date(2026, 8, 9, 22, 49), 100);
    expect(movimentosDaJanela([tarde], janela)).toHaveLength(1);
  });

  it("conta a OS uma vez só quando o pagamento foi dividido", () => {
    const metricas = metricasDoPeriodo(
      [
        entrada(new Date(2026, 8, 5, 10), 600, "os-1"),
        entrada(new Date(2026, 8, 5, 10, 1), 400, "os-1"),
      ],
      janela,
      () => 0,
    );
    expect(metricas.vendas).toBe(1000);
    expect(metricas.ticketMedio).toBe(1000);
  });
});

describe("variacaoPercentual", () => {
  it("mede a diferença contra o período anterior", () => {
    expect(variacaoPercentual(1200, 1000)).toBeCloseTo(20);
    expect(variacaoPercentual(800, 1000)).toBeCloseTo(-20);
  });

  it("não inventa porcentagem quando não havia nada antes", () => {
    expect(variacaoPercentual(1000, 0)).toBeNull();
    expect(variacaoPercentual(0, 0)).toBeNull();
  });

  it("com base negativa, subir continua sendo subir", () => {
    // Mês passado deu prejuízo de 100, este mês deu lucro de 50: é melhora.
    expect(variacaoPercentual(50, -100)).toBeGreaterThan(0);
  });
});

describe("valoresPorCartao e variacoesPorCartao", () => {
  const metricas = { vendas: 1000, custos: 400, lucro: 600, ticketMedio: 250 };

  it("monta o valor de cada cartão", () => {
    const valores = valoresPorCartao(metricas, 3200);
    expect(valores.vendas_mes).toBe(1000);
    expect(valores.lucro_mes).toBe(600);
    expect(valores.contas_pagar_vencendo).toBe(3200);
  });

  it("não compara 'contas a pagar vencendo' com mês nenhum", () => {
    const variacoes = variacoesPorCartao(metricas, metricas);
    expect(variacoes.contas_pagar_vencendo).toBeNull();
    expect(variacoes.vendas_mes).toBe(0);
  });
});

describe("idade de uma OS", () => {
  const hoje = new Date(2026, 8, 9, 15, 0);

  it("conta dia de calendário, não hora corrida", () => {
    // Aberta às 23h de ontem: é 1 dia, mesmo tendo menos de 24 horas.
    expect(diasDesde(new Date(2026, 8, 8, 23, 0).toISOString(), hoje)).toBe(1);
  });

  it("conta zero pra hoje de manhã", () => {
    expect(diasDesde(new Date(2026, 8, 9, 8, 0).toISOString(), hoje)).toBe(0);
  });

  it("atravessa o mês", () => {
    expect(diasDesde(new Date(2026, 7, 30, 9, 0).toISOString(), hoje)).toBe(10);
  });

  it("escreve do jeito que alguém fala", () => {
    expect(rotuloDeIdade(0)).toBe("hoje");
    expect(rotuloDeIdade(1)).toBe("ontem");
    expect(rotuloDeIdade(3)).toBe("há 3 dias");
  });
});

// TR-04.1 (migrations 0061 e 0062): sem o módulo, o banco devolve zero
// linha, e zero linha somada seria um "R$ 0,00" com cara de verdade. O cartão
// tem que saber que falta o módulo — e só aquele cartão.
describe("moduloQueFaltaAoCartao", () => {
  const so = (...modulos: string[]) => (m: string) => modulos.includes(m);
  const tudo = () => true;
  const DE_DINHEIRO = ["vendas_mes", "custos_mes", "lucro_mes", "ticket_medio_mes"] as const;

  it("contas a pagar vencendo pede o módulo Contas a Pagar", () => {
    expect(moduloQueFaltaAoCartao("contas_pagar_vencendo", so("painel", "caixa"))).toBe("contas_pagar");
    expect(moduloQueFaltaAoCartao("contas_pagar_vencendo", so("painel", "contas_pagar"))).toBeNull();
  });

  it("os quatro cartões de dinheiro pedem o Caixa — sem ele, citam o Caixa", () => {
    for (const cartao of DE_DINHEIRO) {
      expect(moduloQueFaltaAoCartao(cartao, so("painel", "ordens_servico"))).toBe("caixa");
    }
  });

  it("Relações também abre os cartões de dinheiro (ele lê o Caixa inteiro)", () => {
    for (const cartao of DE_DINHEIRO) {
      expect(moduloQueFaltaAoCartao(cartao, so("painel", "relatorios"))).toBeNull();
      expect(moduloQueFaltaAoCartao(cartao, so("painel", "caixa"))).toBeNull();
    }
  });

  it("quem só tem OS ou contas NÃO abre os cartões de dinheiro", () => {
    // O banco mostra a eles só um PEDAÇO do Caixa (os lançamentos de OS, ou o
    // da própria conta). Somar um pedaço daria Vendas errada com cara de
    // certa — é exatamente o que o "—" existe pra evitar.
    for (const cartao of DE_DINHEIRO) {
      expect(moduloQueFaltaAoCartao(cartao, so("ordens_servico", "contas_pagar", "contas_receber"))).toBe("caixa");
    }
  });

  it("com todos os módulos (admin), não falta nada", () => {
    for (const cartao of [...DE_DINHEIRO, "contas_pagar_vencendo"] as const) {
      expect(moduloQueFaltaAoCartao(cartao, tudo)).toBeNull();
    }
  });
});

// #367: a OS só responde a quem tem o módulo Ordens de Serviço, então o Início
// nem pede as OS e os blocos "OS abertas" e "Veículos no pátio" somem.
describe("mostraBlocosDeOS", () => {
  it("só com o módulo ordens_servico", () => {
    expect(mostraBlocosDeOS((m) => m === "ordens_servico")).toBe(true);
  });

  it("quem tem outros módulos mas não o de OS não vê os blocos", () => {
    const todosMenosOS = (m: string) => m !== "ordens_servico";
    expect(mostraBlocosDeOS(todosMenosOS)).toBe(false);
    expect(mostraBlocosDeOS(() => false)).toBe(false);
  });
});

// #1101: o cartão "Hoje até agora" — o vendido de hoje contra um dia comum igual.
// 24/11/2026 é uma terça; 28/11/2026, um sábado.
describe("hojeAteAgora", () => {
  let proximoId = 0;
  // O "agora" no fim do dia (23h59, hora local): compara com os dias inteiros.
  function fimDoDia(dia: string): Date {
    const [a, m, d] = dia.split("-").map(Number);
    return new Date(a, m - 1, d, 23, 59, 59);
  }
  /** Um momento na hora LOCAL de quem usa (passa nos dois fusos do test:fusos). */
  function as(dia: string, hora: number, minuto = 0): Date {
    const [a, m, d] = dia.split("-").map(Number);
    return new Date(a, m - 1, d, hora, minuto);
  }
  function osAs(dia: string, hora: number, valor: number): OrdemDasRelacoes {
    proximoId += 1;
    return {
      id: `os-h-${proximoId}`,
      status: "faturada",
      data_abertura: as(dia, hora).toISOString(),
      itens: [{ quantidade: 1, preco_unitario: valor, desconto: 0 }],
    };
  }

  describe("até a mesma hora (decisão da Sofia, 01/12, opção A)", () => {
    it("às 8h, sem venda hoje e com as terças anteriores vendendo só às 9h: nada de −100%", () => {
      const r = hojeAteAgora(
        [osAs("2026-11-17", 9, 200), osAs("2026-11-10", 9, 300)],
        as("2026-11-24", 8),
      );
      expect(r).toEqual({
        vendidoHoje: 0,
        media: 0,
        diferencaPercentual: null,
        direcao: null,
        frase: "Até esta hora, uma terça comum ainda não tinha vendido",
      });
    });

    it("uma OS aberta depois do horário, numa terça anterior, não entra na média", () => {
      const r = hojeAteAgora(
        [osAs("2026-11-24", 9, 110), osAs("2026-11-17", 9, 100), osAs("2026-11-17", 15, 500)],
        as("2026-11-24", 10),
      );
      expect(r.media).toBe(100);
      expect(r.frase).toBe("10% acima de uma terça comum");
    });

    it("um dia que vendeu só à tarde ainda conta como dia aberto (vale 0 até a hora)", () => {
      const r = hojeAteAgora(
        [osAs("2026-11-17", 9, 200), osAs("2026-11-10", 15, 400)],
        as("2026-11-24", 10),
      );
      expect(r.media).toBe(100); // (200 + 0) / 2
    });

    it("o corte é na hora local: 10h30 de uma terça anterior fica fora quando agora é 10h", () => {
      const r = hojeAteAgora(
        [osAs("2026-11-24", 9, 50), osAs("2026-11-17", 9, 100), {
          ...osAs("2026-11-17", 10, 999),
          data_abertura: as("2026-11-17", 10, 30).toISOString(),
        }],
        as("2026-11-24", 10),
      );
      expect(r.media).toBe(100);
      expect(r.frase).toBe("50% abaixo de uma terça comum");
    });
  });
  // Meio-dia em UTC: cai no mesmo dia em São Paulo e em UTC (test:fusos).
  function os(dia: string, valor: number, status: OrdemDasRelacoes["status"] = "faturada"): OrdemDasRelacoes {
    proximoId += 1;
    return {
      id: `os-${proximoId}`,
      status,
      data_abertura: `${dia}T12:00:00.000Z`,
      itens: [{ quantidade: 1, preco_unitario: valor, desconto: 0 }],
    };
  }

  it("sem nenhuma terça vendida antes: só o vendido de hoje, sem média nem frase", () => {
    const r = hojeAteAgora([os("2026-11-24", 150.5), os("2026-11-24", 49.5)], fimDoDia("2026-11-24"));
    expect(r).toEqual({
      vendidoHoje: 200,
      media: null,
      diferencaPercentual: null,
      direcao: null,
      frase: null,
    });
  });

  it("a média é das 4 terças anteriores; a segunda de ontem e a 5ª terça atrás não entram", () => {
    const r = hojeAteAgora(
      [
        os("2026-11-24", 300),
        os("2026-11-23", 5000), // ontem, segunda: outro dia da semana
        os("2026-11-17", 60),
        os("2026-11-17", 40), // duas OS na mesma terça somam 100
        os("2026-11-10", 200),
        os("2026-11-03", 300),
        os("2026-10-27", 400),
        os("2026-10-20", 10000), // a 5ª terça atrás: fora
      ],
      fimDoDia("2026-11-24"),
    );
    expect(r.vendidoHoje).toBe(300);
    expect(r.media).toBe(250); // (100 + 200 + 300 + 400) / 4
  });

  it("terça sem venda (feriado, loja fechada) não puxa a média pra baixo", () => {
    const r = hojeAteAgora(
      [os("2026-11-24", 100), os("2026-11-17", 300), os("2026-11-03", 100)],
      fimDoDia("2026-11-24"),
    );
    expect(r.media).toBe(200); // (300 + 100) / 2: 10/11 e 27/10 não venderam
  });

  // As 4 terças anteriores venderam 200, 250, 250 e 300: média 250.
  const tercasAnteriores = () => [
    os("2026-11-17", 200),
    os("2026-11-10", 250),
    os("2026-11-03", 250),
    os("2026-10-27", 300),
  ];

  it("acima: 280 contra 250 é 12% acima de uma terça comum", () => {
    const r = hojeAteAgora([os("2026-11-24", 280), ...tercasAnteriores()], fimDoDia("2026-11-24"));
    expect(r).toEqual({
      vendidoHoje: 280,
      media: 250,
      diferencaPercentual: 12,
      direcao: "acima",
      frase: "12% acima de uma terça comum",
    });
  });

  it("abaixo, num sábado: 230 contra 250 é 8% abaixo de UM sábado comum", () => {
    const sabados = [
      os("2026-11-28", 230),
      os("2026-11-21", 200),
      os("2026-11-14", 250),
      os("2026-11-07", 250),
      os("2026-10-31", 300),
    ];
    expect(hojeAteAgora(sabados, fimDoDia("2026-11-28"))).toEqual({
      vendidoHoje: 230,
      media: 250,
      diferencaPercentual: -8,
      direcao: "abaixo",
      frase: "8% abaixo de um sábado comum",
    });
  });

  it("meio ponto arredonda igual dos dois lados (12,5% acima e abaixo viram 13%)", () => {
    // A média das terças anteriores é 250: 281,25 é +12,5% e 218,75 é −12,5%.
    expect(hojeAteAgora([os("2026-11-24", 281.25), ...tercasAnteriores()], fimDoDia("2026-11-24")).frase).toBe(
      "13% acima de uma terça comum",
    );
    expect(hojeAteAgora([os("2026-11-24", 218.75), ...tercasAnteriores()], fimDoDia("2026-11-24")).frase).toBe(
      "13% abaixo de uma terça comum",
    );
  });

  it("diferença que arredonda pra 0% é igual a uma terça comum (dos dois lados)", () => {
    const igual = {
      media: 250,
      diferencaPercentual: 0,
      direcao: "igual",
      frase: "igual a uma terça comum",
    };
    // 251 é 0,4% acima; 249 é 0,4% abaixo: os dois arredondam pra 0%.
    expect(hojeAteAgora([os("2026-11-24", 251), ...tercasAnteriores()], fimDoDia("2026-11-24"))).toEqual({
      vendidoHoje: 251,
      ...igual,
    });
    const abaixoQuaseNada = hojeAteAgora([os("2026-11-24", 249), ...tercasAnteriores()], fimDoDia("2026-11-24"));
    expect(abaixoQuaseNada).toEqual({ vendidoHoje: 249, ...igual });
    expect(Object.is(abaixoQuaseNada.diferencaPercentual, 0)).toBe(true); // nunca "-0"
  });

  it("orçamento e recusado não contam, nem hoje nem na média", () => {
    const r = hojeAteAgora(
      [
        os("2026-11-24", 100),
        os("2026-11-24", 900, "orcamento"),
        os("2026-11-24", 500, "recusado"),
        os("2026-11-17", 1000, "orcamento"), // essa terça fica sem venda
        os("2026-11-10", 200),
      ],
      fimDoDia("2026-11-24"),
    );
    expect(r.vendidoHoje).toBe(100);
    expect(r.media).toBe(200);
    expect(r.frase).toBe("50% abaixo de uma terça comum");
  });

  it("OS aberta às 23h30 de segunda conta na segunda, mesmo já sendo terça em UTC", () => {
    // Montada no fuso de quem roda: no Brasil vira "2026-11-24T02:30:00.000Z".
    const tardeDaNoite = new Date(2026, 10, 23, 23, 30).toISOString();
    if (process.env.TZ === "America/Sao_Paulo") {
      expect(tardeDaNoite).toBe("2026-11-24T02:30:00.000Z");
    }
    const ordens: OrdemDasRelacoes[] = [
      {
        id: "os-noite",
        status: "faturada",
        data_abertura: tardeDaNoite,
        itens: [{ quantidade: 1, preco_unitario: 400, desconto: 0 }],
      },
    ];
    expect(hojeAteAgora(ordens, fimDoDia("2026-11-23")).vendidoHoje).toBe(400);
    expect(hojeAteAgora(ordens, fimDoDia("2026-11-24")).vendidoHoje).toBe(0);
    // Na segunda seguinte, ela entra na média de "uma segunda comum".
    expect(hojeAteAgora(ordens, fimDoDia("2026-11-30")).media).toBe(400);
  });
});

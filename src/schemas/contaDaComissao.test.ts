import { describe, expect, it } from "vitest";
import type { ComissaoFuncionario, OrdemDaComissao, ResumoPapel } from "./comissoes";
import type { ComissaoFechamento } from "@/types/comissaoFechamento";
import { contaDaComissao } from "./contaDaComissao";

function ordem(parcial: Partial<OrdemDaComissao> & { ordemId: string }): OrdemDaComissao {
  return {
    numero: 1,
    data: "2026-12-01",
    cliente: "Cliente",
    vendido: 0,
    custo: 0,
    lucro: 0,
    comissao: 0,
    aReceber: false,
    comissaoAReceber: 0,
    itensSemCusto: 0,
    ...parcial,
  };
}

function papel(ordens: OrdemDaComissao[], extra: Partial<ResumoPapel> = {}): ResumoPapel {
  return {
    vendido: 0,
    custo: 0,
    lucro: 0,
    comissao: 0,
    comissaoAReceber: 0,
    itensSemCusto: 0,
    ordens,
    ...extra,
  };
}

function linha(parcial: Partial<ComissaoFuncionario> = {}): ComissaoFuncionario {
  return {
    funcionarioId: "ana",
    nome: "Ana",
    percentual: 5,
    comoVendedor: papel([]),
    comoTecnico: papel([]),
    comissaoTotal: 0,
    vendidoTotal: 0,
    lucroTotal: 0,
    ...parcial,
  };
}

function pagamento(valorPago: number): ComissaoFechamento {
  return {
    id: "p",
    loja_id: "l",
    funcionario_id: "ana",
    funcionario_nome: "Ana",
    periodo_inicio: "2026-12-01",
    periodo_fim: "2026-12-31",
    percentual: 5,
    valor_calculado: valorPago,
    valor_pago: valorPago,
    data_pagamento: "2026-12-31",
    observacao: null,
    snapshot: [],
    operador_id: null,
    criado_em: "2026-12-31T12:00:00Z",
  };
}

describe("contaDaComissao — as 3 linhas do perfil", () => {
  it("usa os MESMOS valores da tabela: lucro gerado, comissão e o pagamento do período", () => {
    const conta = contaDaComissao(
      linha({ lucroTotal: 1000, comissaoTotal: 50, percentual: 5 }),
      pagamento(20),
    );
    expect(conta).toMatchObject({ lucro: 1000, percentual: 5, comissao: 50, jaPago: 20, aPagar: 30, pago: true });
  });

  it("sem pagamento no período: já pago é zero e a pagar é a comissão inteira", () => {
    const conta = contaDaComissao(linha({ lucroTotal: 333.33, comissaoTotal: 16.67 }), null);
    expect(conta).toMatchObject({ jaPago: 0, aPagar: 16.67, pago: false });
  });

  it("subtrai em centavos (sem 0,1 + 0,2 = 0,30000000000000004)", () => {
    const conta = contaDaComissao(linha({ comissaoTotal: 0.3 }), pagamento(0.1));
    expect(conta.aPagar).toBe(0.2);
  });

  it("pagou mais do que deu: a pagar fica negativo (a tela mostra com o sinal)", () => {
    const conta = contaDaComissao(linha({ comissaoTotal: 40 }), pagamento(50));
    expect(conta.aPagar).toBe(-10);
  });

  it("sem OS no período (sem linha): tudo zero, e a % vem do cadastro", () => {
    expect(contaDaComissao(undefined, null, 7)).toEqual({
      lucro: 0,
      percentual: 7,
      comissao: 0,
      jaPago: 0,
      aPagar: 0,
      pago: false,
      comissaoAReceber: 0,
      temItemSemCusto: false,
      osNosDoisPapeis: 0,
    });
  });

  it("conta as OS em que a pessoa vendeu E fez o serviço (ganha pelos dois papéis)", () => {
    const conta = contaDaComissao(
      linha({
        comoVendedor: papel([ordem({ ordemId: "a" }), ordem({ ordemId: "b" })]),
        comoTecnico: papel([ordem({ ordemId: "b" }), ordem({ ordemId: "c" })]),
      }),
      null,
    );
    expect(conta.osNosDoisPapeis).toBe(1);
  });

  it("comissão a receber soma os dois papéis; item sem custo em qualquer papel liga o aviso", () => {
    const conta = contaDaComissao(
      linha({
        comoVendedor: papel([ordem({ ordemId: "a" })], { comissaoAReceber: 2.5 }),
        comoTecnico: papel([ordem({ ordemId: "c", itensSemCusto: 1 })], { comissaoAReceber: 1.25 }),
      }),
      null,
    );
    expect(conta.comissaoAReceber).toBe(3.75);
    expect(conta.temItemSemCusto).toBe(true);
  });
});

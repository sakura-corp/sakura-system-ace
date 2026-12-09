/**
 * A forma de pagamento sem padrão (#1106): o Receber deixa de vir com "Pix"
 * marcado. Começa sem forma, e a última forma do cliente vira uma sugestão de
 * um clique. Faturar sem escolher a forma não passa.
 */
import { describe, expect, it } from "vitest";
import { CLIENTE_CONSUMIDOR_ID } from "@/types/cliente";
import {
  faturamentoFormSchema,
  faturamentoFormVazio,
  MENSAGEM_ESCOLHA_A_FORMA,
  ultimaFormaDoCliente,
  type OrdemParaFormaSugerida,
} from "./faturamento";

function ordem(parcial: Partial<OrdemParaFormaSugerida>): OrdemParaFormaSugerida {
  return {
    cliente_id: "cli-1",
    status: "faturada",
    forma_pagamento: "Pix",
    data_abertura: "2026-11-01T10:00:00",
    data_fechamento: "2026-11-01T12:00:00",
    ...parcial,
  };
}

describe("o Receber começa sem forma de pagamento", () => {
  it("o formulário vazio não marca forma nenhuma", () => {
    expect(faturamentoFormVazio(500).formaPagamento).toBe("");
  });

  it("à vista sem forma escolhida, o formulário recusa com a frase certa", () => {
    const resultado = faturamentoFormSchema.safeParse(faturamentoFormVazio(500));
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]).toMatchObject({
      path: ["formaPagamento"],
      message: MENSAGEM_ESCOLHA_A_FORMA,
    });
  });

  it("com a forma escolhida, passa", () => {
    const valores = { ...faturamentoFormVazio(500), formaPagamento: "dinheiro" };
    expect(faturamentoFormSchema.safeParse(valores).success).toBe(true);
  });

  it("dividido e recebido agora, a forma única não importa (cada linha tem a sua)", () => {
    const valores = { ...faturamentoFormVazio(500), dividirPagamento: true };
    expect(faturamentoFormSchema.safeParse(valores).success).toBe(true);
  });
});

describe("ultimaFormaDoCliente", () => {
  it("devolve a chave da forma da última OS faturada do cliente", () => {
    const ordens = [
      ordem({ forma_pagamento: "Dinheiro", data_fechamento: "2026-10-01T12:00:00" }),
      ordem({ forma_pagamento: "Cartão de crédito", data_fechamento: "2026-11-20T12:00:00" }),
      ordem({ forma_pagamento: "Pix", data_fechamento: "2026-11-05T12:00:00" }),
    ];
    expect(ultimaFormaDoCliente(ordens, "cli-1")).toBe("cartao_credito");
  });

  it("aceita a chave gravada do jeito antigo ('pix')", () => {
    expect(ultimaFormaDoCliente([ordem({ forma_pagamento: "pix" })], "cli-1")).toBe("pix");
  });

  it("ignora OS de outro cliente, sem forma, e orçamento", () => {
    const ordens = [
      ordem({ cliente_id: "cli-2", forma_pagamento: "Dinheiro", data_fechamento: "2026-12-01T12:00:00" }),
      ordem({ forma_pagamento: null, data_fechamento: "2026-11-30T12:00:00" }),
      ordem({ status: "orcamento", forma_pagamento: "Dinheiro", data_fechamento: "2026-11-29T12:00:00" }),
      ordem({ forma_pagamento: "Pix", data_fechamento: "2026-11-01T12:00:00" }),
    ];
    expect(ultimaFormaDoCliente(ordens, "cli-1")).toBe("pix");
  });

  it("pagamento dividido não vira sugestão (não dá pra dizer qual das formas)", () => {
    expect(ultimaFormaDoCliente([ordem({ forma_pagamento: "Pix + Dinheiro" })], "cli-1")).toBeNull();
  });

  it("Consumidor e cliente sem histórico não têm sugestão", () => {
    const ordens = [ordem({ cliente_id: CLIENTE_CONSUMIDOR_ID })];
    expect(ultimaFormaDoCliente(ordens, CLIENTE_CONSUMIDOR_ID)).toBeNull();
    expect(ultimaFormaDoCliente(ordens, "cli-sem-nada")).toBeNull();
  });
});

/**
 * #1177: o campo "Quanto tenho hoje". O esperado é escrito à mão.
 */
import { describe, expect, it } from "vitest";
import {
  lerValorInformado,
  paraValorInformado,
  saldoInformadoFormSchema,
  saldoInformadoVazio,
  textoDoAtualizado,
} from "./saldoInformado";

function erroDe(valor: string): string | undefined {
  const r = saldoInformadoFormSchema.safeParse({ valor });
  return r.success ? undefined : r.error.issues[0]?.message;
}

describe("lerValorInformado", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["1234,5", 1234.5],
    ["1234.56", 1234.56],
    ["-300,00", -300],
    ["−300", -300],
    ["R$ 2.500,00", 2500],
    ["0", 0],
    // Sem vírgula, ponto com exatamente 3 dígitos depois é milhar (do jeito
    // que se escreve no Brasil), não decimal: "1.500" é mil e quinhentos.
    ["1.500", 1500],
    ["25.000", 25000],
    ["1.500.000", 1500000],
    ["-1.500", -1500],
    ["R$ 1.500", 1500],
    // Ponto com 1 ou 2 dígitos depois continua decimal.
    ["1500.5", 1500.5],
    ["0.75", 0.75],
    // Grupo que começa em 0 não é milhar: "0.500" é meio real (revisão da Bibi).
    ["0.500", 0.5],
    ["0.125", 0.125],
    ["-0.250", -0.25],
  ])("%s → %s", (texto, esperado) => {
    expect(lerValorInformado(texto)).toBe(esperado);
  });

  it.each(["", "  ", "abc", "12,3,4", "1-2"])("%j não é número", (texto) => {
    expect(lerValorInformado(texto)).toBeNull();
  });
});

describe("saldoInformadoFormSchema", () => {
  it("aceita positivo, zero e negativo", () => {
    expect(erroDe("1500")).toBeUndefined();
    expect(erroDe("0")).toBeUndefined();
    expect(erroDe("-2500.5")).toBeUndefined();
    expect(erroDe("999999999.99")).toBeUndefined();
    expect(erroDe("-999999999.99")).toBeUndefined();
  });

  it("recusa vazio, letra e o que passa da faixa da coluna", () => {
    expect(erroDe("")).toMatch(/Diga quanto a loja tem hoje/);
    expect(erroDe("abc")).toMatch(/Digite só o número/);
    expect(erroDe("1000000000")).toMatch(/entre -999\.999\.999,99 e 999\.999\.999,99/);
    expect(erroDe("-1000000000")).toMatch(/entre/);
  });

  // Dinheiro não muda em silêncio (revisão do #1279, 14/12): mais de 2 casas
  // é recusado, em vez de arredondado pro centavo sem aviso.
  it.each(["1,234", "1.234,567", "0.125", "-0.255", "10,001"])("recusa %j (mais de 2 casas)", (texto) => {
    expect(erroDe(texto)).toMatch(/no máximo 2 casas depois da vírgula/);
  });

  it.each(["1,23", "1,20", "1,2", "1.234", "0.5"])("aceita %j", (texto) => {
    expect(erroDe(texto)).toBeUndefined();
  });
});

describe("mapeamento", () => {
  it("abre com o valor de agora, ou vazio", () => {
    expect(saldoInformadoVazio(null)).toEqual({ valor: "" });
    expect(saldoInformadoVazio({ valor: -320.5 })).toEqual({ valor: "-320,50" });
    expect(saldoInformadoVazio({ valor: 1500 })).toEqual({ valor: "1500,00" });
  });

  it("devolve o valor em reais, fechado no centavo", () => {
    expect(paraValorInformado({ valor: "1.234,56" })).toBe(1234.56);
    expect(paraValorInformado({ valor: "-80,1" })).toBe(-80.1);
  });
});

describe("textoDoAtualizado", () => {
  it("hoje, outro dia do ano, outro ano", () => {
    expect(textoDoAtualizado("2026-11-17", "2026-11-17")).toBe("atualizado hoje");
    expect(textoDoAtualizado("2026-11-17", "2026-12-03")).toBe("atualizado em 17/11");
    expect(textoDoAtualizado("2025-12-30", "2026-01-02")).toBe("atualizado em 30/12/2025");
  });
});

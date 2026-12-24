// Riscos de recusa da NFC-e do emissor próprio. Dados inventados; nenhuma rede.

import { afterEach, describe, expect, it, vi } from "vitest";
import { montarNfceXml } from "./emissorProprio";
import { montarCorpoNFCe, type DadosEmissaoNFCe } from "./focusNfe";
// @ts-expect-error — .mjs standalone, sem tipos
import { validarNfce } from "../../scripts/validar-xml-emissor-proprio.mjs";

const loja = (mais: Record<string, unknown> = {}) =>
  ({
    uf: "SP",
    cnpj: "12345678000195",
    razao_social: "Autocenter Exemplo (TESTE)",
    inscricao_estadual: "123456789012",
    codigo_municipio: "3503208",
    cidade: "Araraquara",
    rua: "Rua Exemplo",
    numero: "100",
    bairro: "Centro",
    cep: "14800-000",
    regime_tributario: "simples_nacional",
    ...mais,
  }) as unknown as DadosEmissaoNFCe["configuracaoFiscal"];

const peca = (mais: Record<string, unknown> = {}) =>
  ({
    id: "p1",
    codigo_interno: "P1",
    descricao: "Peça de exemplo",
    ncm: "87089990",
    cfop_padrao: "5102",
    cst_ou_csosn: "102",
    origem: "0",
    unidade: "UN",
    aliquota_icms: null,
    ...mais,
  }) as unknown as DadosEmissaoNFCe["itens"][number]["peca"];

function corpoDe(
  itens: { preco: number; peca?: Record<string, unknown> }[] = [{ preco: 10 }],
  formas?: string[],
) {
  const total = itens.reduce((s, i) => s + i.preco, 0);
  return montarCorpoNFCe({
    ordem: {} as never,
    cliente: null,
    configuracaoFiscal: loja(),
    itens: itens.map((i) => ({ peca: peca(i.peca), quantidade: 1, precoUnitario: i.preco, desconto: 0 })),
    pagamentos: (formas ?? ["dinheiro"]).map((f, n) => ({ formaPagamento: f, valor: n === 0 ? total : 0 })),
  });
}
const montar = (corpo = corpoDe(), cfg = loja(), numero = 123) =>
  montarNfceXml(corpo, cfg, { serie: 1, numero });
const tag = (xml: string, nome: string) => xml.match(new RegExp(`<${nome}>([^<]*)</${nome}>`))?.[1];

afterEach(() => vi.useRealTimers());

describe("cNF: aleatório, nunca o próprio número da nota", () => {
  it("não repete o nNF quando o nono dígito do relógio é zero", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_798_000_012_345);
    const numero = Number(String(Date.now()).slice(-9));
    const xml = montar(corpoDe(), loja(), numero);
    expect(Number(tag(xml, "cNF"))).not.toBe(numero);
  });

  it("muda entre duas notas no mesmo instante", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_798_000_012_345);
    expect(new Set([1, 2, 3].map(() => tag(montar(), "cNF"))).size).toBeGreaterThan(1);
  });
});

describe("total do IBS/CBS (IBSCBSTot)", () => {
  // Valores que, somados em ponto flutuante, sobram casas: 0,03 + 0,07 + 0,01.
  const corpo = () => corpoDe([{ preco: 30 }, { preco: 70 }, { preco: 10.5 }]);

  it("vai depois do ICMSTot com a soma exata dos itens", () => {
    const xml = montar(corpo());
    expect(xml).toContain(
      "</ICMSTot><IBSCBSTot><vBCIBSCBS>110.50</vBCIBSCBS>" +
        "<gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>0.11</vIBSUF></gIBSUF>" +
        "<gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun>" +
        "<vIBS>0.11</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS>" +
        "<gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>0.99</vCBS>" +
        "<vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot></total>",
    );
    expect(validarNfce(xml)).toEqual([]);
  });

  it("o validador cobra o grupo quando há IBS/CBS com valor, e a soma", () => {
    const xml = montar(corpo());
    expect(validarNfce(xml.replace(/<IBSCBSTot>.*<\/IBSCBSTot>/, "")).join()).toMatch(/falta <IBSCBSTot>/);
    expect(validarNfce(xml.replace("<vCBS>0.99</vCBS>", "<vCBS>1.00</vCBS>")).join()).toMatch(/IBSCBSTot.*vCBS/);
    expect(validarNfce(xml.replace("<vBCIBSCBS>110.50", "<vBCIBSCBS>100.00")).join()).toMatch(/vBCIBSCBS/);
  });
});

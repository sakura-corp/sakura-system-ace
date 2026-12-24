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

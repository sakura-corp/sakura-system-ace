// Texto do cadastro na DPS: tem que caber nos tipos do XSD. Dados inventados.

import { describe, expect, it } from "vitest";
import { montarDpsXml } from "./emissorProprio";
import { montarCorpoNFSeNacional } from "./focusNfe";

const configuracaoFiscal = {
  cnpj: "12345678000195",
  codigo_municipio: "3503208",
  regime_tributario: "simples_nacional",
  item_lista_servico: "14.01",
  percentual_tributos_simples: 6,
} as never;

function dps(cliente: Record<string, unknown> = {}, municipio = "3503208", discriminacao = "Troca de óleo") {
  return montarDpsXml(
    montarCorpoNFSeNacional(
      {
        ordem: { numero: 18 } as never,
        discriminacao,
        valorServicos: 150,
        codigoMunicipioCliente: municipio,
        configuracaoFiscal,
        cliente: {
          id: "c1",
          nome: "Cliente Exemplo",
          tipo_pessoa: "fisica",
          cpf_cnpj: "12345678909",
          email: "teste@exemplo.com.br",
          cep: "14800-000",
          rua: "Rua Exemplo",
          numero: "100",
          bairro: "Centro",
          ...cliente,
        } as never,
      },
      { agora: new Date("2026-12-24T10:00:00-03:00"), numeroDps: 1798000000000 },
    ),
  );
}
const tag = (xml: string, nome: string) => xml.match(new RegExp(`<${nome}>([^<]*)</${nome}>`))?.[1];

describe("DPS com texto sujo do cadastro", () => {
  it("rua, número e bairro saem sem ponta, quebra de linha ou símbolo fora do tipo", () => {
    const xml = dps({ rua: "  Av. Exemplo – 1\r\nfundos ", numero: "   ", bairro: "Vila D’Exemplo 🚗" });
    expect(tag(xml, "xLgr")).toBe("Av. Exemplo - 1 fundos");
    expect(tag(xml, "nro")).toBe("S/N");
    expect(tag(xml, "xBairro")).toBe("Vila D'Exemplo");
  });

  it("corta no tamanho de cada tipo", () => {
    const xml = dps({ rua: "r".repeat(300), numero: "1".repeat(70), bairro: "b".repeat(70), nome: "n".repeat(400) });
    expect(tag(xml, "xLgr")).toHaveLength(255);
    expect(tag(xml, "nro")).toHaveLength(60);
    expect(tag(xml, "xBairro")).toHaveLength(60);
    expect(tag(xml, "xNome")).toHaveLength(300);
  });

  it("nome: sem ponta nem quebra de linha; o tipo dele aceita o resto", () => {
    expect(tag(dps({ nome: "  Oficina Exemplo\r\nLtda 🚗  " }), "xNome")).toBe("Oficina Exemplo Ltda 🚗");
    expect(() => dps({ nome: "   " })).toThrow(/nome do cliente/i);
  });

  it("endereço cadastrado mas impossível recusa com frase, não some da nota", () => {
    expect(() => dps({ cep: "1480-000" })).toThrow(/endereço do cliente/i);
    expect(() => dps({}, "350320")).toThrow(/endereço do cliente/i);
    expect(() => dps({}, "")).toThrow(/endereço do cliente/i);
    expect(() => dps({ rua: "🚗" })).toThrow(/endereço do cliente/i);
  });

  it("cliente sem endereço continua sem o grupo", () => {
    expect(dps({ rua: null, cep: null, bairro: null })).not.toContain("<end>");
  });

  it("e-mail que não cabe no tipo recusa em vez de ser cortado", () => {
    expect(() => dps({ email: `${"a".repeat(80)}@exemplo.com` })).toThrow(/e-mail do cliente/i);
    expect(() => dps({ email: "jo🚗@exemplo.com" })).toThrow(/e-mail do cliente/i);
    expect(tag(dps({ email: " teste@exemplo.com.br " }), "email")).toBe("teste@exemplo.com.br");
  });

  it("descrição guarda quebra de linha e emoji, só sem o \\r", () => {
    const xml = dps({}, "3503208", "linha 1\r\nlinha 2 – 🚗\rfim");
    expect(xml).toContain("linha 1\nlinha 2 – 🚗\nfim");
    expect(xml).not.toContain("\r");
  });

  it("nome e descrição saem sem caractere de controle, que o XML não aceita", () => {
    const xml = dps({ nome: "Cliente\u0001 Exemplo\uFFFE" }, "3503208", "Troca\u000B de óleo\u0000\tok");
    expect(tag(xml, "xNome")).toBe("Cliente Exemplo");
    expect(tag(xml, "xDescServ")?.split("\n")[0]).toBe("Troca de óleo\tok");
  });
});

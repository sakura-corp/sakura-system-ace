// Casos de peça (P1–P6, NFC-e): só dry-run por padrão. Dados inventados; nenhuma rede.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CENARIOS_DE_PECA, comMarcadores, xmlDoPrograma, xmlDoSimples } from "./cenarios-de-peca.test-dados";
// @ts-expect-error — .mjs standalone, sem tipos
import { comAssinaturaDeMentira, interpretarRespostaEventoNfce, lerOpcaoPecas, lerOpcaoSimples, motivoDePular, prepararXml, rodarDryRun } from "./rodar-homologacao-emissor-proprio.mjs";
// @ts-expect-error — .mjs standalone, sem tipos
import { validarNfce } from "./validar-xml-emissor-proprio.mjs";

interface Caso { id: string; acao: string; xml: string; so_pecas?: boolean; depende_de?: string }
const CASOS = JSON.parse(fs.readFileSync(path.join(__dirname, "casos-homologacao-emissor-proprio.json"), "utf8"));
const caso = (id: string): Caso => CASOS.casos.find((c: Caso) => c.id === id);
const preparar = (id: string, mexer: (xml: string) => string = (x) => x): string =>
  prepararXml(mexer(caso(id).xml), { cnpj: "12345678000195", cLocEmi: "3503208", ie: "123456789012", agora: 1798000000000 });
// Quebra o XML de propósito; reclama se o trecho não existir (teste que não quebra nada não prova nada).
const reprova = (id: string, de: string, para: string) => {
  expect(caso(id).xml).toContain(de);
  return validarNfce(preparar(id, (x) => x.replace(de, para))).join(" | ");
};

describe("casos de peça P1–P4", () => {
  const ids = Object.keys(CENARIOS_DE_PECA) as (keyof typeof CENARIOS_DE_PECA)[];

  it("vêm depois do H7, sem mexer na ordem dos H, e todos marcados so_pecas", () => {
    expect(CASOS.casos.map((c: Caso) => c.id)).toEqual(["H1", "H2", "H3", "H4", "H5", "H6", "H7", "P1", "P2", "P3", "P4", "P5", "P6", "S1", "S2"]);
    expect(CASOS.casos.filter((c: Caso) => c.so_pecas).map((c: Caso) => c.id)).toEqual(["P1", "P2", "P3", "P4", "P5", "P6"]);
    expect([caso("P5").depende_de, caso("P6").depende_de]).toEqual(["P1", "P1"]);
  });

  it.each(ids)("%s é o XML que o montador do programa escreve", (id) => {
    expect(caso(id).xml).toBe(comMarcadores(xmlDoPrograma(id)));
  });

  it.each(ids)("%s passa no validador", (id) => {
    expect(validarNfce(preparar(id))).toEqual([]);
  });

  it("cobrem o que prometem: CSOSN 102 e 500, desconto, dois pagamentos e CPF", () => {
    expect(caso("P1").xml).toContain("<CSOSN>102</CSOSN>");
    expect(caso("P1").xml).toContain("<CSOSN>500</CSOSN>");
    expect(caso("P2").xml).toContain("<vProd>90.00</vProd>");
    expect(caso("P3").xml.match(/<detPag>/g)).toHaveLength(2);
    expect(caso("P4").xml).toContain("<dest><CPF>12345678909</CPF>");
  });

  it("total que não fecha reprova", () => {
    expect(reprova("P1", "<vProd>100.00</vProd>", "<vProd>101.00</vProd>")).toMatch(/total vProd/);
    expect(reprova("P1", "<vNF>100.00</vNF>", "<vNF>99.00</vNF>")).toMatch(/vNF diferente/);
  });

  it("desconto errado reprova", () => {
    expect(reprova("P2", "<vDesc>0.00</vDesc>", "<vDesc>10.00</vDesc>")).toMatch(/vDesc/);
    // Unitário sem o desconto abatido: a linha não fecha.
    expect(reprova("P2", "<vUnCom>45.0000000000</vUnCom>", "<vUnCom>50.0000000000</vUnCom>")).toMatch(/quantidade × valor unitário/);
  });

  it("pagamento diferente do total reprova", () => {
    expect(reprova("P3", "<vPag>60.00</vPag>", "<vPag>59.00</vPag>")).toMatch(/pagamentos diferente/);
    expect(reprova("P3", "<tPag>17</tPag>", "<tPag>99</tPag>")).toMatch(/436/);
  });

  it("grupo de ICMS trocado reprova", () => {
    expect(reprova("P1", "<ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102>", "<ICMSSN500><orig>0</orig><CSOSN>102</CSOSN></ICMSSN500>")).toMatch(/grupo de ICMS/);
  });

  it("erros de leiaute que o montador tinha reprovam", () => {
    expect(reprova("P4", "<CPF>12345678909</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome>",
      "<xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><CPF>12345678909</CPF>")).toMatch(/dest: <CPF> fora de ordem/);
    expect(reprova("P4", "<xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome>", "<xNome>Cliente Exemplo</xNome>")).toMatch(/598/);
    expect(reprova("P1", "<vFCPST>0.00</vFCPST>", "")).toMatch(/falta <vFCPST>/);
    expect(reprova("P1", "<xProd>NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xProd>", "<xProd>Peça</xProd>")).toMatch(/373/);
    expect(reprova("P1", "<vCBS>0.27</vCBS>", "<vCBS>0.30</vCBS>")).toMatch(/vCBS/);
  });

  it("vTotTrib dos itens tem que somar o do total", () => {
    expect(reprova("P1", "</vNF>", "</vNF><vTotTrib>6.00</vTotTrib>")).toMatch(/685/);
  });
});

describe("conferência contra o XSD oficial (--xsd-nfce=)", () => {
  it("a assinatura de mentira entra depois do infNFe e aponta pro Id dele", () => {
    const xml = comAssinaturaDeMentira(preparar("P1"));
    const id = xml.match(/<infNFe Id="(NFe\d{44})"/)?.[1];
    expect(xml).toContain(`</infNFe><Signature xmlns="http://www.w3.org/2000/09/xmldsig#">`);
    expect(xml).toContain(`<Reference URI="#${id}">`);
  });
});

describe("opção --com-casos-de-pecas", () => {
  it("sem a opção, desligado; com ela, recusa caso fora de tpAmb 2", () => {
    expect(lerOpcaoPecas([], CASOS)).toEqual({ ligado: false });
    expect(lerOpcaoPecas(["--com-casos-de-pecas"], CASOS)).toEqual({ ligado: true });
    const prod = JSON.parse(JSON.stringify(CASOS));
    prod.casos.find((c: Caso) => c.id === "P3").xml = caso("P3").xml.replace("<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>");
    expect(() => lerOpcaoPecas(["--com-casos-de-pecas"], prod)).toThrow(/P3.*tpAmb 2/);
  });
});

describe("cancelamento da NFC-e: o cStat que vale é o do evento, não o do lote", () => {
  const retorno = (cStatEvento: string) =>
    `<retEnvEvento><idLote>1</idLote><cStat>128</cStat><xMotivo>Lote de evento processado</xMotivo>` +
    `<retEvento versao="1.00"><infEvento><cStat>${cStatEvento}</cStat><xMotivo>motivo do evento</xMotivo>` +
    `<chNFe>35261212345678000195650010000001231000001230</chNFe></infEvento></retEvento></retEnvEvento>`;

  it("135 dentro do retEvento é cancelado", () => {
    expect(interpretarRespostaEventoNfce(retorno("135"), 200)).toMatchObject({ ok: true, cancelado: true });
  });

  it("recusa do evento traz o número do evento", () => {
    const r = interpretarRespostaEventoNfce(retorno("501"), 200);
    expect(r.ok).toBe(false);
    expect(r.erro).toContain("501");
  });
});

// O H1 é o controle: este texto exato foi autorizado pela SEFAZ-SP em homologação
// (cStat 100, 11/12/2026). Se um P cair e o H1 passar, a causa está na diferença
// entre eles. Mudar o H1 apaga essa referência.
describe("H1 é o controle da homologação", () => {
  it("o XML do H1 não muda", () => {
    expect(createHash("sha256").update(caso("H1").xml).digest("hex")).toBe(
      "9396eb6293d06f55a487c8efbfd1cfe3379119d97baaae18e119a8496ef404d3",
    );
  });

  it("continua passando no validador, mesmo sem IBSCBSTot (valores de IBS/CBS zerados)", () => {
    expect(validarNfce(preparar("H1"))).toEqual([]);
  });
});

describe("AAMM da chave do roteiro: o mesmo relógio do dhEmi (Brasília)", () => {
  it("31/12/2026 22:00 em Brasília ainda é 2612", () => {
    const xml = prepararXml(caso("H1").xml, { cnpj: "12345678000195", agora: Date.parse("2026-12-31T22:00:00-03:00") });
    expect(xml).toContain("<dhEmi>2026-12-31T22:00:00-03:00</dhEmi>");
    expect(xml.match(/Id="NFe(\d{44})"/)?.[1].slice(2, 6)).toBe("2612");
  });
});

describe("casos do Simples (NT 2026.005): só com opção explícita", () => {
  const RODADA = { cnpj: "12345678000195", cLocEmi: "3503208", ie: "123456789012", agora: 1798000000000 };
  const arg = (ibs: string, cbs: string) => ["--com-casos-simples", `--aliquota-ibs-sn=${ibs}`, `--aliquota-cbs-sn=${cbs}`];

  it("S1 e S2 são o XML do montador, e o S1 só tem marcador no lugar da alíquota", () => {
    for (const [ibs, cbs] of [[1.2345, 2.5], [0.05, 0]]) {
      const doCaso = prepararXml(caso("S1").xml, { ...RODADA, aliquotasSn: { ibs, cbs } });
      const doPrograma = prepararXml(comMarcadores(xmlDoSimples("S1", { ibs, cbs })), RODADA);
      const semSorteio = (x: string) => x.replace(/Id="NFe\d{44}"|<cNF>\d+<\/cNF>|<cDV>\d<\/cDV>/g, "");
      expect(semSorteio(doCaso)).toBe(semSorteio(doPrograma));
    }
    expect(caso("S2").xml).toBe(comMarcadores(xmlDoSimples("S2")));
    expect(caso("S2").xml).not.toContain("IBSCBS");
  });

  it("o dry-run valida os dois com alíquota de mentira", () => {
    const resultados = rodarDryRun(CASOS).filter((r: { casoId: string }) => /^S/.test(r.casoId));
    expect(resultados.map((r: { status: string }) => r.status)).toEqual(["validado", "validado"]);
  });

  it("sem a opção não vão; com ela, as duas alíquotas são obrigatórias", () => {
    expect(motivoDePular(caso("S1"), { simples: false }, {})).toMatch(/--com-casos-simples/);
    expect(motivoDePular(caso("S1"), { simples: true }, {})).toBeNull();
    expect(lerOpcaoSimples([], CASOS)).toEqual({ ligado: false });
    expect(lerOpcaoSimples(arg("0.5", "1.25"), CASOS)).toEqual({ ligado: true, aliquotas: { ibs: 0.5, cbs: 1.25 } });
    for (const ruim of [["--com-casos-simples"], arg("", "1"), arg("1", "x"), arg("1.23456", "1"), arg("-1", "1")]) {
      expect(() => lerOpcaoSimples(ruim, CASOS)).toThrow(/TRAVADO.*contabilidade/);
    }
  });
});

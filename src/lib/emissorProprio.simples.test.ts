// Grupo do Simples (NT 2026.005), atrás de trava. Dados e alíquotas FICTÍCIOS.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CAMPOS_NT009_SIMPLES_PADRAO,
  FIN_NFSE_EM_PRODUCAO_PADRAO,
  GRUPO_SIMPLES_NT2026005_PADRAO,
  montarNfceXml,
  type OpcoesNfceXml,
} from "./emissorProprio";
import { corpoSimples, lojaSimples } from "./emissorProprio.simples.fixtures";
// @ts-expect-error — .mjs standalone, sem tipos
import { validarNfce } from "../../scripts/validar-xml-emissor-proprio.mjs";

/** Relógio e sorteio parados: o XML sai sempre igual. */
function parar() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-24T15:30:00.000Z"));
  vi.spyOn(crypto, "getRandomValues").mockImplementation((v) => {
    (v as Uint32Array)[0] = 87_654_301;
    return v;
  });
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("trava desligada", () => {
  it("a saída é byte a byte a de antes do grupo do Simples", () => {
    parar();
    // O fuso do dhEmi é o da máquina: fica fora da fotografia.
    const xml = montarNfceXml(corpoSimples(), lojaSimples(), { serie: 1, numero: 123 });
    expect(xml.replace(/<dhEmi>[^<]*/, "<dhEmi>")).toMatchInlineSnapshot(`"<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe35261212345678000195650010000001231876543013" versao="4.00"><ide><cUF>35</cUF><cNF>87654301</cNF><natOp>VENDA AO CONSUMIDOR</natOp><mod>65</mod><serie>1</serie><nNF>123</nNF><dhEmi></dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3503208</cMunFG><tpImp>4</tpImp><tpEmis>1</tpEmis><cDV>3</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SSACE</verProc></ide><emit><CNPJ>12345678000195</CNPJ><xNome>Autocenter Exemplo (TESTE)</xNome><enderEmit><xLgr>Rua Exemplo</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>3503208</cMun><xMun>Araraquara</xMun><UF>SP</UF><CEP>14800000</CEP><cPais>1058</cPais></enderEmit><IE>123456789012</IE><CRT>1</CRT></emit><det nItem="1"><prod><cProd>P0</cProd><cEAN>SEM GTIN</cEAN><xProd>NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xProd><NCM>87089990</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>30.0000000000</vUnCom><vProd>30.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>30.0000000000</vUnTrib><indTot>1</indTot></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>99</CST><vBC>0.00</vBC><pPIS>0.00</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>99</CST><vBC>0.00</vBC><pCOFINS>0.00</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>30.00</vBC><gIBSUF><pIBSUF>0.10</pIBSUF><vIBSUF>0.03</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.00</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.03</vIBS><gCBS><pCBS>0.90</pCBS><vCBS>0.27</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><det nItem="2"><prod><cProd>P1</cProd><cEAN>SEM GTIN</cEAN><xProd>Peça de exemplo</xProd><NCM>40111000</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>70.5000000000</vUnCom><vProd>70.50</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>70.5000000000</vUnTrib><indTot>1</indTot></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>99</CST><vBC>0.00</vBC><pPIS>0.00</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>99</CST><vBC>0.00</vBC><pCOFINS>0.00</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>70.50</vBC><gIBSUF><pIBSUF>0.10</pIBSUF><vIBSUF>0.07</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.00</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.07</vIBS><gCBS><pCBS>0.90</pCBS><vCBS>0.63</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>100.50</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>100.50</vNF></ICMSTot><IBSCBSTot><vBCIBSCBS>100.50</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>0.10</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.10</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS><gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>0.90</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>100.50</vPag></detPag></pag></infNFe></NFe>"`);
  });
});

// Alíquotas inventadas: as de verdade a contabilidade informa.
const FICTICIAS = { ibs: 1.2345, cbs: 2.5 };
const montar = (mais: Partial<OpcoesNfceXml> = {}) =>
  montarNfceXml(corpoSimples(), lojaSimples(), {
    serie: 1,
    numero: 123,
    grupoSimples: true,
    aliquotasSimples: FICTICIAS,
    ...mais,
  });

describe("trava desligada, com alíquotas na mão", () => {
  it("nada muda", () => {
    parar();
    const semNada = montarNfceXml(corpoSimples(), lojaSimples(), { serie: 1, numero: 123 });
    expect(montar({ grupoSimples: undefined })).toBe(semNada);
    expect(montar({ grupoSimples: false })).toBe(semNada);
  });
});

describe("trava ligada", () => {
  it("sem alíquota (ou com valor impossível) recusa, sem assumir nenhuma", () => {
    for (const aliquotasSimples of [
      undefined,
      { ibs: 1 } as never,
      { ibs: Number.NaN, cbs: 1 },
      { ibs: 1, cbs: -1 },
      { ibs: 101, cbs: 1 },
      { ibs: 1.23456, cbs: 1 },
    ]) {
      expect(() => montar({ aliquotasSimples })).toThrow(/contabilidade informa/);
    }
  });

  it("o item leva cAtivSN e gTribSN, sem gIBSCBS", () => {
    const xml = montar();
    expect(xml).not.toContain("<gIBSCBS>");
    expect(xml).toContain("<indTot>1</indTot><cAtivSN>01</cAtivSN></prod>");
    expect(xml).toContain(
      "<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gTribSN>" +
        "<gIBSSN><pIBSSN>1.2345</pIBSSN><vIBSSN>0.37</vIBSSN></gIBSSN>" +
        "<gCBSSN><pCBSSN>2.5000</pCBSSN><vCBSSN>0.75</vCBSSN></gCBSSN></gTribSN></IBSCBS>",
    );
    expect(xml).toContain("<vIBSSN>0.87</vIBSSN>");
    expect(xml).toContain("<vCBSSN>1.76</vCBSSN>");
  });

  it("o total leva só a base e o gTribSN, com a soma dos itens (W59h a W59j)", () => {
    const xml = montar();
    expect(xml).toContain(
      "</ICMSTot><IBSCBSTot><vBCIBSCBS>0.00</vBCIBSCBS>" +
        "<gTribSN><vIBSSN>1.24</vIBSSN><vCBSSN>2.51</vCBSSN></gTribSN></IBSCBSTot></total>",
    );
    expect(validarNfce(xml)).toEqual([]);
  });

  it("o validador cobra o total do Simples e a soma", () => {
    const xml = montar();
    const sem = (de: string | RegExp, para: string) => validarNfce(xml.replace(de, para)).join();
    expect(sem(/<IBSCBSTot>.*<\/IBSCBSTot>/, "")).toMatch(/1119/);
    expect(sem(/<gTribSN><vIBSSN>1\.24.*<\/gTribSN>(?=<\/IBSCBSTot>)/, "")).toMatch(/1275/);
    expect(sem(/<gTribSN><gIBSSN>.*?<\/gTribSN>/g, "")).toMatch(/1276/);
    expect(sem("<vIBSSN>1.24</vIBSSN>", "<vIBSSN>1.25</vIBSSN>")).toMatch(/1277/);
    expect(sem("<vCBSSN>2.51</vCBSSN>", "<vCBSSN>2.50</vCBSSN>")).toMatch(/1284/);
  });

  it("meio centavo arredonda pra cima, sem erro de ponto flutuante", () => {
    const xml = montar({ aliquotasSimples: { ibs: 0.05, cbs: 0 } });
    // 30,00 × 0,05% = 0,015; 70,50 × 0,05% = 0,03525.
    expect(xml).toContain("<pIBSSN>0.0500</pIBSSN><vIBSSN>0.02</vIBSSN>");
    expect(xml).toContain("<pIBSSN>0.0500</pIBSSN><vIBSSN>0.04</vIBSSN>");
  });
});

// As três travas de campo novo nascem desligadas, e o programa não tem por onde
// ligar: só o roteiro de homologação, que não vai no instalador.
describe("nada no programa liga os campos novos", () => {
  it("as três travas estão desligadas", () => {
    expect([GRUPO_SIMPLES_NT2026005_PADRAO, CAMPOS_NT009_SIMPLES_PADRAO, FIN_NFSE_EM_PRODUCAO_PADRAO]).toEqual([false, false, false]);
  });

  it("só o montador conhece as opções que ligam; nenhuma tela nem outra função passa", () => {
    const fontes = import.meta.glob<string>(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true });
    expect(Object.keys(fontes).length).toBeGreaterThan(200);
    const quemCita = Object.entries(fontes)
      .filter(([, texto]) => /grupoSimples|aliquotasSimples|campos_nt009_simples|fin_nfse_em_producao|cAtivSN|gTribSN/.test(texto))
      .map(([arquivo]) => arquivo);
    expect(quemCita).toEqual(["/src/lib/emissorProprio.ts"]);
    // E, dentro dele, quem emite chama o montador só com série e número.
    expect(fontes["/src/lib/emissorProprio.ts"]).toContain(
      "montarNfceXml(corpo, configuracaoFiscal, { serie: 1, numero: numeroNota })",
    );
  });
});

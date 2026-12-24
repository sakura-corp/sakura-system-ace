// Grupo do Simples (NT 2026.005), atrás de trava. Dados e alíquotas FICTÍCIOS.

import { afterEach, describe, expect, it, vi } from "vitest";
import { montarNfceXml } from "./emissorProprio";
import { corpoSimples, lojaSimples } from "./emissorProprio.simples.fixtures";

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
    expect(montarNfceXml(corpoSimples(), lojaSimples(), { serie: 1, numero: 123 })).toMatchInlineSnapshot(`"<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe35261212345678000195650010000001231876543013" versao="4.00"><ide><cUF>35</cUF><cNF>87654301</cNF><natOp>VENDA AO CONSUMIDOR</natOp><mod>65</mod><serie>1</serie><nNF>123</nNF><dhEmi>2026-12-24T15:30:00+00:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3503208</cMunFG><tpImp>4</tpImp><tpEmis>1</tpEmis><cDV>3</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SSACE</verProc></ide><emit><CNPJ>12345678000195</CNPJ><xNome>Autocenter Exemplo (TESTE)</xNome><enderEmit><xLgr>Rua Exemplo</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>3503208</cMun><xMun>Araraquara</xMun><UF>SP</UF><CEP>14800000</CEP><cPais>1058</cPais></enderEmit><IE>123456789012</IE><CRT>1</CRT></emit><det nItem="1"><prod><cProd>P0</cProd><cEAN>SEM GTIN</cEAN><xProd>NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xProd><NCM>87089990</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>30.0000000000</vUnCom><vProd>30.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>30.0000000000</vUnTrib><indTot>1</indTot></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>99</CST><vBC>0.00</vBC><pPIS>0.00</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>99</CST><vBC>0.00</vBC><pCOFINS>0.00</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>30.00</vBC><gIBSUF><pIBSUF>0.10</pIBSUF><vIBSUF>0.03</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.00</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.03</vIBS><gCBS><pCBS>0.90</pCBS><vCBS>0.27</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><det nItem="2"><prod><cProd>P1</cProd><cEAN>SEM GTIN</cEAN><xProd>Peça de exemplo</xProd><NCM>40111000</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>70.5000000000</vUnCom><vProd>70.50</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>70.5000000000</vUnTrib><indTot>1</indTot></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>99</CST><vBC>0.00</vBC><pPIS>0.00</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>99</CST><vBC>0.00</vBC><pCOFINS>0.00</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>70.50</vBC><gIBSUF><pIBSUF>0.10</pIBSUF><vIBSUF>0.07</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.00</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.07</vIBS><gCBS><pCBS>0.90</pCBS><vCBS>0.63</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>100.50</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>100.50</vNF></ICMSTot><IBSCBSTot><vBCIBSCBS>100.50</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>0.10</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.10</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS><gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>0.90</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>100.50</vPag></detPag></pag></infNFe></NFe>"`);
  });
});

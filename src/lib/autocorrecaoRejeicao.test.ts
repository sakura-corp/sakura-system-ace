// Testes da autocorreção segura de rejeições (Vitest, sem rede, sem SEFAZ).
// Provam a política do meio-termo: só erro mecânico auto-conserta;
// classificação fiscal nunca é tocada; código desconhecido não retenta;
// limite de 3 tentativas; kill-switch; nunca inventa dado.
// Dados fictícios de teste (CNPJs de teste já usados no repo).

import { describe, expect, it } from "vitest";
import {
  DECLARACAO_XML_UTF8,
  MAX_TENTATIVAS_AUTOCORRECAO,
  adicionarDeclaracaoUtf8,
  autocorrecaoAtivada,
  classificarRejeicao,
  consertarFormatoCep,
  consertarFormatoData,
  consertarFormatoNumero,
  consertarVersaoDps,
  criarSessaoAutocorrecao,
  decidirProximaAcao,
  extrairCodigoRejeicao,
  reordenarInfDps,
} from "./autocorrecaoRejeicao";

// DPS mínima no leiaute 1.02 da main (CST 410, sem cIndOp — o que está
// mesclado; o CST 000 do PR aberto não entra aqui). CNPJ do prestador é o
// de teste do repo (12.345.678/0001-95); tomador é CPF de teste.
function dpsTeste(opcoes: { versao?: string; declaracao?: boolean; ordemTrocada?: boolean; cep?: string; dCompet?: string; vServ?: string } = {}): string {
  const versao = opcoes.versao ?? "1.02";
  const declaracao = opcoes.declaracao === false ? "" : DECLARACAO_XML_UTF8;
  const cep = opcoes.cep ?? "14800000";
  const dCompet = opcoes.dCompet ?? "2026-12-10";
  const vServ = opcoes.vServ ?? "100.00";
  const prest = `<prest><CNPJ>12345678000195</CNPJ><regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib></prest>`;
  const serv = `<serv><cServ><cTribNac>140101</cTribNac><cNBS>120013110</cNBS><xDescServ>Revisão de veículo</xDescServ></cServ></serv>`;
  // Ordem canônica: tpAmb, dhEmi, verAplic, serie, nDPS, dCompet, tpEmit,
  // finNFSe, cLocEmi, prest, toma, indDest, serv, valores, IBSCBS.
  // Com ordemTrocada, o serv vai antes do prest (fora do esquema).
  const filhosOrdenados = [
    "<tpAmb>2</tpAmb>",
    "<dhEmi>2026-12-10T14:22:58-03:00</dhEmi>",
    "<verAplic>SSACE</verAplic>",
    "<serie>1</serie>",
    "<nDPS>1765381378000</nDPS>",
    `<dCompet>${dCompet}</dCompet>`,
    "<tpEmit>1</tpEmit>",
    "<finNFSe>0</finNFSe>",
    "<cLocEmi>3503208</cLocEmi>",
    prest,
    `<toma><CPF>12345678909</CPF><xNome>Cliente Exemplo (TESTE)</xNome><end><endNac><CEP>${cep}</CEP></endNac></end></toma>`,
    "<indDest>0</indDest>",
    serv,
    `<valores><vServ>${vServ}</vServ></valores>`,
    "<IBSCBS><valores><trib><CST>410</CST><cClassTrib>410001</cClassTrib></trib></valores></IBSCBS>",
  ];
  const filhos = opcoes.ordemTrocada
    ? [
        ...filhosOrdenados.slice(0, 9),
        serv,
        prest,
        ...filhosOrdenados.slice(11),
      ]
    : filhosOrdenados;
  return (
    `${declaracao}<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${versao}">` +
    `<infDPS Id="DPS35032082123456780001510000000000000000001">${filhos.join("")}</infDPS></DPS>`
  );
}

describe("extrairCodigoRejeicao", () => {
  it("extrai E1235 do detalhe", () => {
    expect(extrairCodigoRejeicao("E1235: Falha no esquema XML do DF-e.")).toBe("E1235");
  });
  it("devolve null sem código", () => {
    expect(extrairCodigoRejeicao("A SEFAZ não respondeu em 30 segundos.")).toBeNull();
  });
});

describe("consertarVersaoDps — versão 1.00/1.01 vira 1.02", () => {
  it("1.00 → 1.02 só na tag DPS", () => {
    const xml = dpsTeste({ versao: "1.00" });
    const consertado = consertarVersaoDps(xml);
    expect(consertado).toContain('versao="1.02"');
    expect(consertado).not.toContain('versao="1.00"');
  });
  it("1.01 → 1.02", () => {
    expect(consertarVersaoDps(dpsTeste({ versao: "1.01" }))).toContain('versao="1.02"');
  });
  it("1.02 não muda", () => {
    const xml = dpsTeste();
    expect(consertarVersaoDps(xml)).toBe(xml);
  });
});

describe("adicionarDeclaracaoUtf8 — E1229", () => {
  it("adiciona a declaração quando falta", () => {
    const xml = dpsTeste({ declaracao: false });
    expect(adicionarDeclaracaoUtf8(xml)).toBe(DECLARACAO_XML_UTF8 + xml);
  });
  it("não duplica quando já existe", () => {
    const xml = dpsTeste();
    expect(adicionarDeclaracaoUtf8(xml)).toBe(xml);
  });
});

describe("reordenarInfDps — ordem fora do esquema", () => {
  it("reordena serv antes de prest para a ordem canônica", () => {
    const xml = dpsTeste({ ordemTrocada: true });
    const consertado = reordenarInfDps(xml);
    expect(consertado).not.toBe(xml);
    expect(consertado.indexOf("<prest>")).toBeLessThan(consertado.indexOf("<serv>"));
    expect(consertado.indexOf("<serv>")).toBeLessThan(consertado.indexOf("<valores>"));
  });
  it("não muda quando a ordem já está certa", () => {
    const xml = dpsTeste();
    expect(reordenarInfDps(xml)).toBe(xml);
  });
  it("não toca em filho desconhecido", () => {
    const xml = dpsTeste().replace("</infDPS>", "<campoNovo>1</campoNovo></infDPS>");
    expect(reordenarInfDps(xml)).toBe(xml);
  });
});

describe("consertarFormatoCep / Data / Numero — só o formato, nunca o valor", () => {
  it("CEP com hífen vira só dígitos", () => {
    expect(consertarFormatoCep(dpsTeste({ cep: "14800-000" }))).toContain("<CEP>14800000</CEP>");
  });
  it("CEP já certo não muda", () => {
    const xml = dpsTeste();
    expect(consertarFormatoCep(xml)).toBe(xml);
  });
  it("data brasileira vira AAAA-MM-DD", () => {
    expect(consertarFormatoData(dpsTeste({ dCompet: "10/12/2026" }))).toContain("<dCompet>2026-12-10</dCompet>");
  });
  it("data inválida não muda", () => {
    const xml = dpsTeste({ dCompet: "40/13/2026" });
    expect(consertarFormatoData(xml)).toBe(xml);
  });
  it("número brasileiro vira ponto decimal, mesmo valor", () => {
    expect(consertarFormatoNumero(dpsTeste({ vServ: "1.234,56" }))).toContain("<vServ>1234.56</vServ>");
  });
  it("número já certo não muda", () => {
    const xml = dpsTeste();
    expect(consertarFormatoNumero(xml)).toBe(xml);
  });
});

describe("classificarRejeicao — mecânico auto-conserta", () => {
  it("E1235 de versão (TVerNFSe) é mecânico e conserta 1.00 → 1.02", () => {
    const xml = dpsTeste({ versao: "1.00" });
    const c = classificarRejeicao({
      detalhe: 'E1235: Falha no esquema XML do DF-e. The Pattern constraint failed. The element has an invalid value according to its data type TVerNFSe.',
      xml,
    });
    expect(c.tipo).toBe("mecanico");
    expect(c.codigo).toBe("E1235");
    expect(c.conserto?.id).toBe("versao-dps-1.00-para-1.02");
    expect(c.conserto?.aplicarXml(xml)).toContain('versao="1.02"');
  });

  it("motivo versao_dps do porteiro é mecânico", () => {
    const c = classificarRejeicao({
      motivo: "versao_dps",
      detalhe: "A DPS precisa estar na versão 1.02 do leiaute.",
      xml: dpsTeste({ versao: "1.00" }),
    });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto?.id).toBe("versao-dps-1.00-para-1.02");
  });

  it("E1229 de encoding é mecânico e adiciona a declaração", () => {
    const xml = dpsTeste({ declaracao: false });
    const c = classificarRejeicao({ detalhe: "E1229: Falha na declaração XML. encoding UTF-8 obrigatório.", xml });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto?.id).toBe("declaracao-utf8");
    expect(c.conserto?.aplicarXml(xml).startsWith(DECLARACAO_XML_UTF8)).toBe(true);
  });

  it("E1235 de elemento fora de ordem é mecânico quando a reordenação muda o XML", () => {
    const xml = dpsTeste({ ordemTrocada: true });
    const c = classificarRejeicao({
      detalhe: "E1235: Falha no esquema XML do DF-e. The element 'serv' has invalid child element 'prest'.",
      xml,
    });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto?.id).toBe("ordem-infdps");
  });

  it("E1235 de CEP é mecânico quando o CEP tem formatação", () => {
    const xml = dpsTeste({ cep: "14800-000" });
    const c = classificarRejeicao({ detalhe: "E1235: Falha no esquema XML. O campo CEP está inválido.", xml });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto?.id).toBe("formato-cep");
  });

  it("erro transitório de transporte é mecânico e só reenvia", () => {
    const c = classificarRejeicao({ detalhe: "A SEFAZ não respondeu em 30 segundos." });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto?.id).toBe("reenvio-transporte");
    const xml = dpsTeste();
    expect(c.conserto?.aplicarXml(xml)).toBe(xml);
  });
});

describe("classificarRejeicao — fiscal NUNCA auto-conserta", () => {
  it("E0860 (cIndOp obrigatório) é fiscal, sem conserto", () => {
    const c = classificarRejeicao({
      detalhe: "E0860: É obrigatório informar cIndOp quando houver indicação de tributação IBS/CBS.",
      xml: dpsTeste(),
    });
    expect(c.tipo).toBe("fiscal");
    expect(c.conserto).toBeNull();
    expect(c.sugestao).toMatch(/cIndOp/);
  });

  it("E0239 (tomador precisa de endereço) é fiscal e não inventa endereço", () => {
    const c = classificarRejeicao({
      detalhe: "E0239: O tomador identificado por CPF/CNPJ precisa ter endereço nacional.",
      xml: dpsTeste(),
    });
    expect(c.tipo).toBe("fiscal");
    expect(c.conserto).toBeNull();
    expect(c.sugestao).toMatch(/NUNCA inventar/);
  });

  it("E0187 (grupo do tomador obrigatório) é fiscal", () => {
    const c = classificarRejeicao({
      detalhe: "E0187: O grupo do tomador é obrigatório para o indicador de operação informado.",
      xml: dpsTeste(),
    });
    expect(c.tipo).toBe("fiscal");
    expect(c.conserto).toBeNull();
  });

  it("E0244/E0245 (tomador) são fiscais", () => {
    for (const codigo of ["E0244", "E0245"]) {
      const c = classificarRejeicao({ detalhe: `${codigo}: Tomador inválido.`, xml: dpsTeste() });
      expect(c.tipo).toBe("fiscal");
      expect(c.conserto).toBeNull();
    }
  });

  it("E1235 de grupo de valores no gIBSCBS é fiscal, não ordem", () => {
    const xml = dpsTeste().replace(
      "<IBSCBS><valores>",
      "<IBSCBS><valores><gIBSCBS><vBC>100.00</vBC></gIBSCBS>",
    );
    const c = classificarRejeicao({
      detalhe: "E1235: Falha no esquema XML do DF-e. The element 'valores' has invalid child element 'gIBSCBS'.",
      xml,
    });
    expect(c.tipo).toBe("fiscal");
    expect(c.conserto).toBeNull();
    expect(c.sugestao).toMatch(/não envia valores/);
  });

  it("E1235 de ordem com ordem já certa é fiscal (problema de estrutura)", () => {
    const c = classificarRejeicao({
      detalhe: "E1235: Falha no esquema XML do DF-e. The element 'serv' has invalid child element 'prest'.",
      xml: dpsTeste(),
    });
    expect(c.tipo).toBe("fiscal");
    expect(c.conserto).toBeNull();
  });
});

describe("classificarRejeicao — desconhecido não retenta", () => {
  it("código desconhecido é desconhecido, sem conserto", () => {
    const c = classificarRejeicao({ detalhe: "E9999: Erro que nunca vimos.", xml: dpsTeste() });
    expect(c.tipo).toBe("desconhecido");
    expect(c.codigo).toBe("E9999");
    expect(c.conserto).toBeNull();
    expect(c.sugestao).toMatch(/não retentar/);
  });
});

describe("decidirProximaAcao — limite, kill-switch e auditoria", () => {
  it("retenta até 3 vezes e para na 4ª (limite)", () => {
    const sessao = criarSessaoAutocorrecao();
    let xml = dpsTeste({ versao: "1.00" });
    // As 3 tentativas: cada rejeição de versão conserta e retenta. Na
    // prática o XML consertado não volta a falhar por versão — o teste
    // força a rejeição repetida para provar o limite.
    for (let i = 1; i <= 3; i++) {
      const c = classificarRejeicao({ detalhe: "E1235: TVerNFSe inválido.", xml: dpsTeste({ versao: "1.00" }) });
      const d = decidirProximaAcao(sessao, c, dpsTeste({ versao: "1.00" }), { autocorrecaoLigada: true });
      expect(d.acao).toBe("retentar");
      xml = d.xml;
      expect(xml).toContain('versao="1.02"');
    }
    expect(sessao.tentativas.length).toBe(3);
    const c = classificarRejeicao({ detalhe: "E1235: TVerNFSe inválido.", xml: dpsTeste({ versao: "1.00" }) });
    const d = decidirProximaAcao(sessao, c, dpsTeste({ versao: "1.00" }), { autocorrecaoLigada: true });
    expect(d.acao).toBe("parar");
    expect(d.motivo).toMatch(/Limite de 3 tentativas/);
    expect(sessao.tentativas.length).toBe(3);
  });

  it("kill-switch desliga tudo: nenhuma tentativa registrada", () => {
    const sessao = criarSessaoAutocorrecao();
    const c = classificarRejeicao({ detalhe: "E1235: TVerNFSe inválido.", xml: dpsTeste({ versao: "1.00" }) });
    const d = decidirProximaAcao(sessao, c, dpsTeste({ versao: "1.00" }), { autocorrecaoLigada: false });
    expect(d.acao).toBe("parar");
    expect(d.motivo).toMatch(/kill-switch/);
    expect(sessao.tentativas).toEqual([]);
    expect(d.xml).toContain('versao="1.00"'); // XML intocado
  });

  it("rejeição fiscal para sem tocar no XML", () => {
    const sessao = criarSessaoAutocorrecao();
    const xml = dpsTeste();
    const c = classificarRejeicao({
      detalhe: "E0239: O tomador identificado por CPF/CNPJ precisa ter endereço nacional.",
      xml,
    });
    const d = decidirProximaAcao(sessao, c, xml, { autocorrecaoLigada: true });
    expect(d.acao).toBe("parar");
    expect(d.xml).toBe(xml);
    expect(sessao.tentativas).toEqual([]);
    expect(d.motivo).toMatch(/fiscal/);
  });

  it("a tentativa fica registrada com antes/depois, código e hora", () => {
    const sessao = criarSessaoAutocorrecao();
    const xml = dpsTeste({ versao: "1.00" });
    const c = classificarRejeicao({ detalhe: "E1235: TVerNFSe inválido.", xml });
    const d = decidirProximaAcao(sessao, c, xml, { autocorrecaoLigada: true });
    expect(d.acao).toBe("retentar");
    const t = sessao.tentativas[0];
    expect(t.tentativa).toBe(1);
    expect(t.codigo).toBe("E1235");
    expect(t.consertoId).toBe("versao-dps-1.00-para-1.02");
    expect(t.xmlAntes).toContain('versao="1.00"');
    expect(t.xmlDepois).toContain('versao="1.02"');
    expect(t.quando).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("conserto que não muda o XML não retenta", () => {
    const sessao = criarSessaoAutocorrecao();
    const xml = dpsTeste(); // já 1.02, já com declaração, ordem certa
    const c = classificarRejeicao({ detalhe: "E1235: Falha no esquema XML do DF-e.", xml });
    // E1235 genérico sem nada mecânico para mudar cai em fiscal.
    expect(c.tipo).toBe("fiscal");
    const d = decidirProximaAcao(sessao, c, xml, { autocorrecaoLigada: true });
    expect(d.acao).toBe("parar");
    expect(sessao.tentativas).toEqual([]);
  });
});

describe("autocorrecaoAtivada — kill-switch por env", () => {
  it("ligada por padrão", () => {
    expect(autocorrecaoAtivada({})).toBe(true);
    expect(autocorrecaoAtivada()).toBe(true);
  });
  it("off/0/false desligam", () => {
    expect(autocorrecaoAtivada({ EMISSOR_AUTOCORRECAO: "off" })).toBe(false);
    expect(autocorrecaoAtivada({ EMISSOR_AUTOCORRECAO: "0" })).toBe(false);
    expect(autocorrecaoAtivada({ EMISSOR_AUTOCORRECAO: "false" })).toBe(false);
    expect(autocorrecaoAtivada({ EMISSOR_AUTOCORRECAO: "OFF" })).toBe(false);
  });
  it("MAX_TENTATIVAS_AUTOCORRECAO é 3", () => {
    expect(MAX_TENTATIVAS_AUTOCORRECAO).toBe(3);
  });
});

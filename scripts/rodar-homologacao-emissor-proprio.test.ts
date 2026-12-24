// Testes do script de homologação do emissor próprio (Vitest).
// O script é .mjs standalone; o Vitest importa as funções puras (a execução
// só roda quando o arquivo é chamado direto por `node`). Valores FICTÍCIOS.

import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  DECLARACAO_XML_UTF8,
  HOSTS_HOMOLOGACAO,
  MAX_TENTATIVAS_AUTOCORRECAO,
  adicionarDeclaracaoUtf8,
  autocorrecaoAtivada,
  classificarRecusa,
  classificarRejeicaoAutocorrecao,
  consertarFormatoCep,
  consertarFormatoData,
  consertarFormatoNumero,
  consertarVersaoDps,
  criarSessaoAutocorrecao,
  decidirProximaAcao,
  decodificarGzipBase64,
  extrairCodigoRejeicao,
  hostPermitido,
  interpretarRespostaConsultaNfce,
  interpretarRespostaConsultaNfse,
  interpretarRespostaEventoNfce,
  interpretarRespostaEventoNfse,
  interpretarRespostaNfse,
  lerOpcaoNt009,
  montarChaveNfce,
  montarIdInfDps,
  montarPedido,
  motivoDePular,
  montarRelatorioTexto,
  montarResumo,
  prepararXml,
  reordenarInfDps,
  resumoAuditoriaAutocorrecao,
  travarSeBancoDeLoja,
  travarSeProducao,
  validarChaveNfse,
  cnfProibido,
} from "./rodar-homologacao-emissor-proprio.mjs";

const CASOS = [
  { id: "H1", nome: "NFC-e de peça", esperado: "autorizada" },
  { id: "H2", nome: "NFS-e com tomador", esperado: "autorizada" },
  { id: "H3", nome: "NFS-e sem tomador", esperado: "autorizada sem tomador" },
  { id: "H4", nome: "Cancelamento da nota do H2", esperado: "cancelamento confirmado" },
  { id: "H5", nome: "Consulta da nota do H2", esperado: "consulta retorna a nota autorizada" },
];

describe("travas — abortam sem emitir", () => {
  it("trava 1: ambiente producao aborta", () => {
    expect(() => travarSeProducao("producao")).toThrow(/TRAVADO/);
    expect(() => travarSeProducao("homologacao")).not.toThrow();
    expect(() => travarSeProducao(undefined)).not.toThrow();
  });

  it("trava 2: token de produção aborta", () => {
    expect(() => travarSeBancoDeLoja({ temTokenProducao: true, temNotaForaDaLojaExemplo: false })).toThrow(
      /token de produção/,
    );
  });

  it("trava 3: nota fora da loja de exemplo aborta", () => {
    expect(() => travarSeBancoDeLoja({ temTokenProducao: false, temNotaForaDaLojaExemplo: true })).toThrow(
      /fora da loja de exemplo/,
    );
    expect(() =>
      travarSeBancoDeLoja({ temTokenProducao: false, temNotaForaDaLojaExemplo: false }),
    ).not.toThrow();
  });

  it("trava 4: só host de homologação — nenhum host de produção na lista", () => {
    expect(HOSTS_HOMOLOGACAO).toContain("sefin.producaorestrita.nfse.gov.br");
    expect(HOSTS_HOMOLOGACAO).toContain("homologacao.nfce.fazenda.sp.gov.br");
    for (const host of HOSTS_HOMOLOGACAO) {
      expect(host).not.toBe("sefin.nfse.gov.br");
      expect(host).not.toBe("api.focusnfe.com.br");
      expect(host).not.toBe("www.nfce.fazenda.sp.gov.br");
    }
  });

  it("hostPermitido: aceita o Supabase de teste e a SEFAZ de homologação, recusa produção", () => {
    const permitidos = ["exemplo.supabase.co", ...HOSTS_HOMOLOGACAO];
    expect(hostPermitido("https://exemplo.supabase.co/functions/v1/emissor-proprio", permitidos)).toBe(true);
    expect(hostPermitido("https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse", permitidos)).toBe(true);
    expect(hostPermitido("https://sefin.nfse.gov.br/SefinNacional/nfse", permitidos)).toBe(false);
    expect(hostPermitido("https://api.focusnfe.com.br/v2/nfce", permitidos)).toBe(false);
    expect(hostPermitido("não é url", permitidos)).toBe(false);
  });
});

describe("validarChaveNfse — espelho da checagem-fiscal", () => {
  // Mesma chave de teste da checagem-fiscal: série 00001 nas posições 41–45.
  const CHAVE = "350000022123456780001950000000000001261200001AB127";

  it("aceita a chave com a série certa (com e sem prefixo NFS)", () => {
    expect(validarChaveNfse(CHAVE, 1)).toEqual({ valida: true });
    expect(validarChaveNfse(`NFS${CHAVE}`, 1)).toEqual({ valida: true });
  });

  it("recusa quando a série não bate", () => {
    expect(validarChaveNfse(CHAVE, 2).valida).toBe(false);
  });
});

describe("montarChaveNfce e montarIdInfDps — números da rodada", () => {
  it("a chave tem 44 dígitos e o DV bate (módulo 11)", () => {
    const chave = montarChaveNfce({ cnpj: "12345678000195", serie: 1, numero: 1, cNF: 1, anoMes: "2612" });
    expect(chave).toMatch(/^\d{44}$/);
    expect(chave.slice(0, 2)).toBe("35");
    expect(chave.slice(20, 22)).toBe("65");
    // Reconfere o DV à mão.
    const base = chave.slice(0, 43);
    const pesos = [2, 3, 4, 5, 6, 7, 8, 9];
    let soma = 0;
    for (let i = 0; i < base.length; i++) soma += Number(base[base.length - 1 - i]) * pesos[i % pesos.length];
    const resto = soma % 11;
    const dv = resto === 0 || resto === 1 ? 0 : 11 - resto;
    expect(Number(chave[43])).toBe(dv);
  });

  it("o Id do infDPS tem 45 caracteres", () => {
    const id = montarIdInfDps({ cnpj: "12345678000195", serie: 1, numero: 1 });
    expect(id).toHaveLength(45);
    expect(id.startsWith("DPS35000002")).toBe(true);
    expect(id.slice(40, 45)).toBe("00001");
  });
});

describe("prepararXml — os marcadores do caso viram valores da rodada", () => {
  it("substitui CNPJ, NDPS, Id do infDPS, NNF e chave da NFC-e", () => {
    const xml = prepararXml(
      "<DPS versao=\"1.00\"><infDPS Id=\"{{ID_INFDPS}}\"><prest><CNPJ>{{CNPJ_LOJA}}</CNPJ></prest><nDPS>{{NDPS}}</nDPS></infDPS></DPS>",
      { cnpj: "12345678000195", agora: 1765300000000 },
    );
    expect(xml).not.toContain("{{");
    expect(xml).toContain("<CNPJ>12345678000195</CNPJ>");
    expect(xml).toContain("DPS350000021234567800019500001");
  });

  it("substitui DHEMI/DCOMPET pelo horário de Brasília e CLOCEMI pelo município informado", () => {
    const xml = prepararXml(
      "<infDPS Id=\"{{ID_INFDPS}}\"><dhEmi>{{DHEMI}}</dhEmi><dCompet>{{DCOMPET}}</dCompet><cLocEmi>{{CLOCEMI}}</cLocEmi></infDPS>",
      { cnpj: "12345678000195", agora: Date.UTC(2026, 11, 9, 13, 0, 0), cLocEmi: "3503208" },
    );
    expect(xml).not.toContain("{{");
    expect(xml).toContain("<dhEmi>2026-12-09T10:00:00-03:00</dhEmi>");
    expect(xml).toContain("<dCompet>2026-12-09</dCompet>");
    expect(xml).toContain("<cLocEmi>3503208</cLocEmi>");
    expect(xml).toContain("DPS35032082");
  });
});

describe("classificarRecusa — o relatório distingue os motivos", () => {
  const casoH2 = { id: "H2", esperado: "autorizada" };
  const casoH1 = { id: "H1", esperado: "autorizada" };

  it("resposta ok: passou", () => {
    expect(classificarRecusa(casoH2, { ok: true }).status).toBe("passou");
  });

  it("H6 que passou diz na linha que os campos foram no XML enviado", () => {
    const h6 = { id: "H6", esperado: "autorizada", so_nt009: true };
    expect(classificarRecusa(h6, { ok: true }).detalhe).toMatch(/XML enviado com regApIBSCBSSN, cAtvSN e cIndOp/);
    expect(classificarRecusa(CASOS[1], { ok: true }).detalhe).not.toMatch(/regApIBSCBSSN/);
  });

  it("501 sem_assinatura: bloqueado-assinatura, não falha", () => {
    const r = classificarRecusa(casoH2, { ok: false, motivo: "sem_assinatura", erro: "A assinatura com certificado A1 ainda não está pronta." });
    expect(r.status).toBe("bloqueado-assinatura");
  });

  it("H1 sem CSC: bloqueado-credencial, não falha", () => {
    const r = classificarRecusa(casoH1, { ok: false, erro: "Falta o CSC (código de segurança do contribuinte)." });
    expect(r.status).toBe("bloqueado-credencial");
  });

  it("recusa de convênio: recusa-convenio, não falha de código", () => {
    const r = classificarRecusa(casoH2, {
      ok: false,
      erro: "Município inexistente no cadastro de convênio da homologação.",
    });
    expect(r.status).toBe("recusa-convenio");
  });

  it("recusa de leiaute: falhou", () => {
    const r = classificarRecusa(casoH2, { ok: false, erro: "E1235: versão da DPS inválida." });
    expect(r.status).toBe("falhou");
  });
});

describe("interpretarRespostaNfse — o motivo da recusa não se perde", () => {
  // Formato real da SEFIN (visto na rodada da Focus): lista de erros.
  const E0244 = {
    codigo: "E0244",
    mensagem:
      "O código do município informado na DPS para o endereço do tomador do serviço, identificado pelo CNPJ, não corresponde ao município registrado em seus cadastros na data de competência informada na DPS.",
    correcao: null,
  };

  it("lista de erros vira 'CÓDIGO: mensagem'", () => {
    const r = interpretarRespostaNfse(400, JSON.stringify([E0244]));
    expect(r.ok).toBe(false);
    expect(r.erro).toBe(`E0244: ${E0244.mensagem}`);
  });

  it("vários erros na lista são juntados", () => {
    const r = interpretarRespostaNfse(
      400,
      JSON.stringify([E0244, { codigo: "E0001", mensagem: "Outro problema." }]),
    );
    expect(r.ok).toBe(false);
    expect(r.erro).toBe(`E0244: ${E0244.mensagem}; E0001: Outro problema.`);
  });

  it("lista dentro de 'erros' também é extraída", () => {
    const r = interpretarRespostaNfse(400, JSON.stringify({ erros: [E0244] }));
    expect(r.ok).toBe(false);
    expect(r.erro).toBe(`E0244: ${E0244.mensagem}`);
  });

  it("objeto com mensagem continua funcionando (comportamento antigo)", () => {
    const r = interpretarRespostaNfse(400, JSON.stringify({ mensagem: "Recusa qualquer." }));
    expect(r.ok).toBe(false);
    expect(r.erro).toBe("Recusa qualquer.");
  });

  it("corpo não-JSON mostra um trecho do corpo bruto", () => {
    const r = interpretarRespostaNfse(400, "<erro><codigo>E9999</codigo><mensagem>Falha qualquer.</mensagem></erro>");
    expect(r.ok).toBe(false);
    expect(r.erro).toContain("A SEFAZ recusou a nota (HTTP 400). Resposta:");
    expect(r.erro).toContain("E9999");
  });

  it("corpo vazio cai no genérico, sem 'Resposta:'", () => {
    const r = interpretarRespostaNfse(400, "");
    expect(r.ok).toBe(false);
    expect(r.erro).toBe("A SEFAZ recusou a nota (HTTP 400).");
  });

  it("201 + chaveAcesso continua sendo sucesso", () => {
    const chave = "350000022123456780001950000000000001261200001AB127";
    expect(interpretarRespostaNfse(201, JSON.stringify({ chaveAcesso: chave }))).toEqual({
      ok: true,
      chaveAcesso: chave,
    });
  });

  it("201 sem chaveAcesso continua sendo erro", () => {
    const r = interpretarRespostaNfse(201, JSON.stringify({}));
    expect(r.ok).toBe(false);
    expect(r.erro).toMatch(/sem a chave de acesso/);
  });
});

describe("interpretar consulta e evento — H4/H5 em duas partes", () => {
  const CHAVE = "350000022123456780001950000000000001261200001AB127";
  const CHAVE_NFCE = "35261212345678000195650010000000011000000011";

  it("decodificarGzipBase64: gzip+base64 vira texto; inválido vira null", () => {
    const texto = "<NFSe>exemplo</NFSe>";
    expect(decodificarGzipBase64(gzipSync(texto).toString("base64"))).toBe(texto);
    expect(decodificarGzipBase64("!!!não-é-base64")).toBeNull();
    expect(decodificarGzipBase64(null)).toBeNull();
  });

  it("consulta NFS-e: 200 com a NFSe da chave vira autorizado", () => {
    const xml = `<NFSe><infNFSe Id="NFS${CHAVE}"><chave>${CHAVE}</chave></infNFSe></NFSe>`;
    const r = interpretarRespostaConsultaNfse(
      200,
      JSON.stringify({ nfseXmlGZipB64: gzipSync(xml).toString("base64") }),
      CHAVE,
    );
    expect(r).toEqual({ ok: true, chaveAcesso: CHAVE });
  });

  it("consulta NFS-e: 200 com a NFSe de outra chave não passa", () => {
    const xml = `<NFSe><infNFSe Id="NFSoutra"><chave>outra</chave></infNFSe></NFSe>`;
    const r = interpretarRespostaConsultaNfse(
      200,
      JSON.stringify({ nfseXmlGZipB64: gzipSync(xml).toString("base64") }),
      CHAVE,
    );
    expect(r.ok).toBe(false);
    expect(r.erro).toMatch(/sem o XML da nota/);
  });

  it("consulta NFS-e: 404 vira 'não encontrou'", () => {
    const r = interpretarRespostaConsultaNfse(404, "não encontrada", CHAVE);
    expect(r.ok).toBe(false);
    expect(r.erro).toMatch(/não encontrou/);
  });

  it("consulta NFC-e: cStat 100 vira autorizado; 101 vira cancelado", () => {
    const soap100 =
      `<retConsSitNFe><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo>` +
      `<protNFe><infProt><nProt>135260000000001</nProt><chNFe>${CHAVE_NFCE}</chNFe></infProt></protNFe></retConsSitNFe>`;
    const r100 = interpretarRespostaConsultaNfce(soap100, 200);
    expect(r100.ok).toBe(true);
    expect(r100.cancelado).toBe(false);
    expect(r100.chave).toBe(CHAVE_NFCE);
    const r101 = interpretarRespostaConsultaNfce(soap100.replace("100", "101"), 200);
    expect(r101.ok).toBe(true);
    expect(r101.cancelado).toBe(true);
  });

  it("evento NFS-e: 201 com o 101101 da chave vira cancelado", () => {
    const xml = `<evento><infEvento><chNFSe>${CHAVE}</chNFSe><tpEvento>101101</tpEvento></infEvento></evento>`;
    const r = interpretarRespostaEventoNfse(
      201,
      JSON.stringify({ eventoXmlGZipB64: gzipSync(xml).toString("base64") }),
      CHAVE,
    );
    expect(r).toEqual({ ok: true, chaveAcesso: CHAVE, cancelado: true });
  });

  it("evento NFS-e: 201 sem o evento registrado não passa", () => {
    const r = interpretarRespostaEventoNfse(201, JSON.stringify({}), CHAVE);
    expect(r.ok).toBe(false);
    expect(r.erro).toMatch(/sem o evento registrado/);
  });

  it("evento NFC-e: cStat 135 vira cancelado; outro cStat vira erro com o motivo", () => {
    const soap135 =
      `<retEnvEvento><cStat>135</cStat><xMotivo>Evento registrado e vinculado</xMotivo>` +
      `<infEvento><chNFe>${CHAVE_NFCE}</chNFe></infEvento></retEnvEvento>`;
    const r = interpretarRespostaEventoNfce(soap135, 200);
    expect(r.ok).toBe(true);
    expect(r.cancelado).toBe(true);
    expect(r.chave).toBe(CHAVE_NFCE);
    const rErro = interpretarRespostaEventoNfce(
      `<retEnvEvento><cStat>999</cStat><xMotivo>Rejeição qualquer</xMotivo></retEnvEvento>`,
      200,
    );
    expect(rErro.ok).toBe(false);
    expect(rErro.erro).toContain("999");
  });
});

describe("montarResumo e montarRelatorioTexto — o formato de quem acompanha os testes", () => {
  it("só bloqueio não é falha: passou e exit 0", () => {
    const resultado = montarResumo([
      { casoId: "H1", status: "bloqueado-assinatura", detalhe: "Sem assinatura." },
      { casoId: "H2", status: "bloqueado-assinatura", detalhe: "Sem assinatura." },
      { casoId: "H3", status: "bloqueado-assinatura", detalhe: "Sem assinatura." },
      { casoId: "H4", status: "nao-rodou", detalhe: "Depende do H2." },
      { casoId: "H5", status: "nao-rodou", detalhe: "Depende do H2." },
    ]);
    expect(resultado.passou).toBe(true);
    const texto = montarRelatorioTexto(resultado, CASOS);
    expect(texto).toMatch(/# Relatório de homologação do emissor próprio/);
    expect(texto).toMatch(/H1 — NFC-e de peça/);
    expect(texto).toMatch(/Bloqueado por assinatura/);
    expect(texto).toMatch(/Não rodou/);
    expect(texto).toMatch(/homologação verde/);
  });

  it("um caso falhou: não passou", () => {
    const resultado = montarResumo([
      { casoId: "H2", status: "falhou", detalhe: "Recusado: E1235." },
    ]);
    expect(resultado.passou).toBe(false);
    const texto = montarRelatorioTexto(resultado, CASOS);
    expect(texto).toMatch(/Urgente/);
    expect(texto).toMatch(/Nada muda em produção/);
  });
});

// Autocorreção segura — espelho em JS puro de src/lib/autocorrecaoRejeicao.ts.
// Mesmos casos do teste TS: só erro mecânico auto-conserta; fiscal nunca;
// desconhecido não retenta; limite de 3; kill-switch; nunca inventa dado.

function dpsTeste(opcoes = {}) {
  const versao = opcoes.versao ?? "1.02";
  const declaracao = opcoes.declaracao === false ? "" : DECLARACAO_XML_UTF8;
  const cep = opcoes.cep ?? "14800000";
  const dCompet = opcoes.dCompet ?? "2026-12-10";
  const vServ = opcoes.vServ ?? "100.00";
  const prest =
    "<prest><CNPJ>12345678000195</CNPJ><regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib></prest>";
  const serv =
    "<serv><cServ><cTribNac>140101</cTribNac><cNBS>120013110</cNBS><xDescServ>Revisão de veículo</xDescServ></cServ></serv>";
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
    ? [...filhosOrdenados.slice(0, 9), serv, prest, ...filhosOrdenados.slice(11)]
    : filhosOrdenados;
  return (
    `${declaracao}<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${versao}">` +
    `<infDPS Id="DPS35032082123456780001510000000000000000001">${filhos.join("")}</infDPS></DPS>`
  );
}

describe("autocorreção — consertos mecânicos", () => {
  it("versão 1.00/1.01 vira 1.02; 1.02 não muda", () => {
    expect(consertarVersaoDps(dpsTeste({ versao: "1.00" }))).toContain('versao="1.02"');
    expect(consertarVersaoDps(dpsTeste({ versao: "1.01" }))).toContain('versao="1.02"');
    const xml = dpsTeste();
    expect(consertarVersaoDps(xml)).toBe(xml);
  });

  it("declaração UTF-8: adiciona quando falta, não duplica", () => {
    const semDeclaracao = dpsTeste({ declaracao: false });
    expect(adicionarDeclaracaoUtf8(semDeclaracao)).toBe(DECLARACAO_XML_UTF8 + semDeclaracao);
    expect(adicionarDeclaracaoUtf8(dpsTeste())).toBe(dpsTeste());
  });

  it("ordem: reordena serv antes de prest; não muda quando certa; não toca filho desconhecido", () => {
    const trocada = dpsTeste({ ordemTrocada: true });
    const consertada = reordenarInfDps(trocada);
    expect(consertada).not.toBe(trocada);
    expect(consertada.indexOf("<prest>")).toBeLessThan(consertada.indexOf("<serv>"));
    expect(reordenarInfDps(dpsTeste())).toBe(dpsTeste());
    expect(reordenarInfDps(dpsTeste().replace("</infDPS>", "<campoNovo>1</campoNovo></infDPS>"))).toBe(
      dpsTeste().replace("</infDPS>", "<campoNovo>1</campoNovo></infDPS>"),
    );
  });

  it("formato: CEP, data e número mudam só o formato", () => {
    expect(consertarFormatoCep(dpsTeste({ cep: "14800-000" }))).toContain("<CEP>14800000</CEP>");
    expect(consertarFormatoData(dpsTeste({ dCompet: "10/12/2026" }))).toContain("<dCompet>2026-12-10</dCompet>");
    expect(consertarFormatoNumero(dpsTeste({ vServ: "1.234,56" }))).toContain("<vServ>1234.56</vServ>");
    const xml = dpsTeste();
    expect(consertarFormatoCep(xml)).toBe(xml);
    expect(consertarFormatoData(xml)).toBe(xml);
    expect(consertarFormatoNumero(xml)).toBe(xml);
  });
});

describe("autocorreção — classificarRejeicaoAutocorrecao", () => {
  it("E1235 de versão é mecânico; motivo versao_dps do porteiro também", () => {
    const xml = dpsTeste({ versao: "1.00" });
    const c = classificarRejeicaoAutocorrecao({
      detalhe: "E1235: Falha no esquema XML do DF-e. The Pattern constraint failed. TVerNFSe.",
      xml,
    });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto.id).toBe("versao-dps-1.00-para-1.02");
    const c2 = classificarRejeicaoAutocorrecao({
      motivo: "versao_dps",
      detalhe: "A DPS precisa estar na versão 1.02 do leiaute.",
      xml,
    });
    expect(c2.tipo).toBe("mecanico");
  });

  it("E1229 é mecânico (declaração UTF-8)", () => {
    const xml = dpsTeste({ declaracao: false });
    const c = classificarRejeicaoAutocorrecao({ detalhe: "E1229: encoding UTF-8 obrigatório.", xml });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto.id).toBe("declaracao-utf8");
  });

  it("E1235 de ordem é mecânico só quando a reordenação muda o XML", () => {
    const c = classificarRejeicaoAutocorrecao({
      detalhe: "E1235: The element 'serv' has invalid child element 'prest'.",
      xml: dpsTeste({ ordemTrocada: true }),
    });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto.id).toBe("ordem-infdps");
    const c2 = classificarRejeicaoAutocorrecao({
      detalhe: "E1235: The element 'serv' has invalid child element 'prest'.",
      xml: dpsTeste(),
    });
    expect(c2.tipo).toBe("fiscal");
    expect(c2.conserto).toBeNull();
  });

  it("E1235 de gIBSCBS com valores é fiscal, nunca mecânico", () => {
    const xml = dpsTeste().replace("<IBSCBS><valores>", "<IBSCBS><valores><gIBSCBS><vBC>100.00</vBC></gIBSCBS>");
    const c = classificarRejeicaoAutocorrecao({
      detalhe: "E1235: The element 'valores' has invalid child element 'gIBSCBS'.",
      xml,
    });
    expect(c.tipo).toBe("fiscal");
    expect(c.conserto).toBeNull();
    expect(c.sugestao).toMatch(/não envia valores/);
  });

  it("E0860/E0239/E0187/E0244/E0245 são fiscais, sem conserto", () => {
    const casos = [
      "E0860: É obrigatório informar cIndOp.",
      "E0239: O tomador precisa ter endereço nacional.",
      "E0187: O grupo do tomador é obrigatório.",
      "E0244: Tomador inválido.",
      "E0245: Tomador inválido.",
    ];
    for (const detalhe of casos) {
      const c = classificarRejeicaoAutocorrecao({ detalhe, xml: dpsTeste() });
      expect(c.tipo).toBe("fiscal");
      expect(c.conserto).toBeNull();
    }
    const c = classificarRejeicaoAutocorrecao({
      detalhe: "E0239: O tomador precisa ter endereço nacional.",
      xml: dpsTeste(),
    });
    expect(c.sugestao).toMatch(/NUNCA inventar/);
  });

  it("código desconhecido não retenta", () => {
    const c = classificarRejeicaoAutocorrecao({ detalhe: "E9999: Erro que nunca vimos.", xml: dpsTeste() });
    expect(c.tipo).toBe("desconhecido");
    expect(c.conserto).toBeNull();
    expect(c.sugestao).toMatch(/não retentar/);
  });

  it("erro de transporte é mecânico e só reenvia", () => {
    const c = classificarRejeicaoAutocorrecao({ detalhe: "A SEFAZ não respondeu em 30 segundos." });
    expect(c.tipo).toBe("mecanico");
    expect(c.conserto.id).toBe("reenvio-transporte");
    expect(c.conserto.aplicarXml(dpsTeste())).toBe(dpsTeste());
  });

  it("extrairCodigoRejeicao: E1235 do detalhe, null sem código", () => {
    expect(extrairCodigoRejeicao("E1235: Falha no esquema.")).toBe("E1235");
    expect(extrairCodigoRejeicao("A SEFAZ não respondeu.")).toBeNull();
  });
});

describe("autocorreção — decidirProximaAcao, limite, kill-switch e auditoria", () => {
  it("retenta até 3 vezes e para na 4ª", () => {
    const sessao = criarSessaoAutocorrecao();
    for (let i = 1; i <= 3; i++) {
      const c = classificarRejeicaoAutocorrecao({ detalhe: "E1235: TVerNFSe inválido.", xml: dpsTeste({ versao: "1.00" }) });
      const d = decidirProximaAcao(sessao, c, dpsTeste({ versao: "1.00" }), { autocorrecaoLigada: true });
      expect(d.acao).toBe("retentar");
      expect(d.xml).toContain('versao="1.02"');
    }
    expect(sessao.tentativas.length).toBe(3);
    const c = classificarRejeicaoAutocorrecao({ detalhe: "E1235: TVerNFSe inválido.", xml: dpsTeste({ versao: "1.00" }) });
    const d = decidirProximaAcao(sessao, c, dpsTeste({ versao: "1.00" }), { autocorrecaoLigada: true });
    expect(d.acao).toBe("parar");
    expect(d.motivo).toMatch(/Limite de 3 tentativas/);
    expect(MAX_TENTATIVAS_AUTOCORRECAO).toBe(3);
  });

  it("kill-switch desliga tudo e não registra tentativa", () => {
    const sessao = criarSessaoAutocorrecao();
    const c = classificarRejeicaoAutocorrecao({ detalhe: "E1235: TVerNFSe inválido.", xml: dpsTeste({ versao: "1.00" }) });
    const d = decidirProximaAcao(sessao, c, dpsTeste({ versao: "1.00" }), { autocorrecaoLigada: false });
    expect(d.acao).toBe("parar");
    expect(d.motivo).toMatch(/kill-switch/);
    expect(sessao.tentativas).toEqual([]);
    expect(d.xml).toContain('versao="1.00"');
  });

  it("fiscal para sem tocar no XML; auditoria registra antes/depois, código e hora", () => {
    const sessao = criarSessaoAutocorrecao();
    const xml = dpsTeste();
    const c = classificarRejeicaoAutocorrecao({
      detalhe: "E0239: O tomador precisa ter endereço nacional.",
      xml,
    });
    const d = decidirProximaAcao(sessao, c, xml, { autocorrecaoLigada: true });
    expect(d.acao).toBe("parar");
    expect(d.xml).toBe(xml);
    expect(sessao.tentativas).toEqual([]);

    const sessao2 = criarSessaoAutocorrecao();
    const xml2 = dpsTeste({ versao: "1.00" });
    const c2 = classificarRejeicaoAutocorrecao({ detalhe: "E1235: TVerNFSe inválido.", xml: xml2 });
    decidirProximaAcao(sessao2, c2, xml2, { autocorrecaoLigada: true });
    const t = sessao2.tentativas[0];
    expect(t.codigo).toBe("E1235");
    expect(t.consertoId).toBe("versao-dps-1.00-para-1.02");
    expect(t.xmlAntes).toContain('versao="1.00"');
    expect(t.xmlDepois).toContain('versao="1.02"');
    expect(t.quando).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(resumoAuditoriaAutocorrecao(sessao2)).toMatch(/versao-dps-1.00-para-1.02/);
    expect(resumoAuditoriaAutocorrecao(criarSessaoAutocorrecao())).toBe("");
  });

  it("autocorrecaoAtivada: ligada por padrão, off/0/false desligam", () => {
    expect(autocorrecaoAtivada({})).toBe(true);
    expect(autocorrecaoAtivada({ EMISSOR_AUTOCORRECAO: "off" })).toBe(false);
    expect(autocorrecaoAtivada({ EMISSOR_AUTOCORRECAO: "0" })).toBe(false);
    expect(autocorrecaoAtivada({ EMISSOR_AUTOCORRECAO: "false" })).toBe(false);
  });
});

describe("que caso vai ao servidor, e com que pedido", () => {
  const nada = { nt009: false, pecas: false };
  const p1 = { id: "P1", acao: "emitir", tipo: "nfce", so_pecas: true };
  const p6 = { id: "P6", acao: "cancelar", tipo: "nfce", so_pecas: true, depende_de: "P1" };
  const emitidas = { P1: { ref: "ref-p1", chave: "chave-p1", protocolo: "proto-p1", autorizou: true } };

  it("peça só vai com --com-casos-de-pecas; NT 009 só com --com-campos-nt009", () => {
    expect(motivoDePular(p1, nada, {})).toMatch(/--com-casos-de-pecas/);
    expect(motivoDePular(p1, { ...nada, pecas: true }, {})).toBeNull();
    expect(motivoDePular({ id: "H6", acao: "emitir", so_nt009: true }, nada, {})).toMatch(/--com-campos-nt009/);
  });

  it("sem a nota de origem autorizada, não consulta nem cancela", () => {
    expect(motivoDePular(p6, { ...nada, pecas: true }, {})).toMatch(/Depende do P1/);
    expect(motivoDePular(p6, { ...nada, pecas: true }, emitidas)).toBeNull();
  });

  it("cancelamento da NFC-e leva a ref, a chave e o protocolo da nota de origem", () => {
    expect(montarPedido(p6, { lojaId: "loja", ref: "nova", emitidas })).toMatchObject({
      loja_id: "loja", acao: "cancelar", ref: "ref-p1", chave: "chave-p1", protocolo: "proto-p1",
    });
  });
});

describe("casos de homologação: nenhum é de produção", () => {
  const arquivo = JSON.parse(
    readFileSync(new URL("./casos-homologacao-emissor-proprio.json", import.meta.url), "utf8"),
  ) as { casos: { id: string; acao: string; xml?: string; so_nt009?: boolean }[] };

  it("todo XML de emissão está em tpAmb 2", () => {
    const emissoes = arquivo.casos.filter((c) => c.acao === "emitir");
    expect(emissoes.length).toBeGreaterThan(0);
    for (const caso of emissoes) {
      expect(caso.xml?.match(/<tpAmb>[^<]*<\/tpAmb>/g), caso.id).toEqual(["<tpAmb>2</tpAmb>"]);
    }
  });

  it("H7 cancela só a nota do H6, e os dois só rodam com --com-campos-nt009", () => {
    const h7 = arquivo.casos.find((c) => c.id === "H7");
    expect(h7).toMatchObject({ acao: "cancelar", depende_de: "H6", so_nt009: true });
    expect(arquivo.casos.find((c) => c.id === "H6")).toMatchObject({ so_nt009: true });
  });

  it("--com-campos-nt009 recusa caso em tpAmb 1", () => {
    const emProducao = {
      casos: arquivo.casos.map((c) => ({ ...c, xml: c.xml?.replace("<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>") })),
    };
    expect(() =>
      lerOpcaoNt009(["--com-campos-nt009", "--perfil=anexo3_sem_fator_r"], emProducao),
    ).toThrow(/recusa produção/);
  });
});

describe("cNF proibido (B03-10, rejeição 897)", () => {
  it("recusa os vinte da regra e o próprio nNF, e aceita o resto", () => {
    const iguais = Array.from({ length: 10 }, (_, d) => String(d).repeat(8));
    const sequencias = ["12345678", "23456789", "34567890", "45678901", "56789012", "67890123", "78901234", "89012345", "90123456", "01234567"];
    for (const cnf of [...iguais, ...sequencias]) expect(cnfProibido(cnf, 1), cnf).toBe(true);
    expect(cnfProibido("00000123", 123)).toBe(true);
    expect(cnfProibido("12345679", 123)).toBe(false);
  });
});

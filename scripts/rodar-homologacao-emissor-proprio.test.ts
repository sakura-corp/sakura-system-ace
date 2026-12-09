// Testes do script de homologação do emissor próprio (Vitest).
// O script é .mjs standalone; o Vitest importa as funções puras (a execução
// só roda quando o arquivo é chamado direto por `node`). Valores FICTÍCIOS.

import { describe, expect, it } from "vitest";
import {
  HOSTS_HOMOLOGACAO,
  classificarRecusa,
  hostPermitido,
  interpretarRespostaNfse,
  montarChaveNfce,
  montarIdInfDps,
  montarRelatorioTexto,
  montarResumo,
  prepararXml,
  travarSeBancoDeLoja,
  travarSeProducao,
  validarChaveNfse,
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

describe("montarResumo e montarRelatorioTexto — o formato que a Bibi mostra", () => {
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

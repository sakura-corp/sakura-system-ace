// Testes do emissor próprio (Vitest, sem rede, sem SEFAZ).
// Espelham src/lib/focusNfe.test.ts: provam o comportamento que o desenho
// promete, com dados fictícios. O porteiro é de mentira (mesmo padrão do
// teste do Focus: vi.mock de ./supabase).

import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CAMPOS_NT009_SIMPLES_PADRAO,
  EMISSOR_PADRAO,
  EmissorProprioError,
  FIN_NFSE_EM_PRODUCAO_PADRAO,
  PARAMETRIZACAO_IBSCBS,
  PERFIS_SIMPLES,
  VERSAO_DPS,
  aguardarAutorizacaoPropria,
  assinarXml,
  baixarPeloProprio,
  cancelarPeloProprio,
  chaveNfce,
  cIndOpPorLocalDaPrestacao,
  consultarPeloProprio,
  decodificarCampoGzipBase64,
  decodificarNfseAutorizada,
  emissorEfetivo,
  emissorProprioPermitido,
  emitirNFCePeloProprio,
  emitirNFSePeloProprio,
  idDoInfDps,
  interpretarRespostaNfcePropria,
  interpretarRespostaNfsePropria,
  montarDpsXml,
  montarNfceXml,
  interpretarRespostaConsultaNfcePropria,
  interpretarRespostaEventoNfcePropria,
  montarProcNfce,
  montarRefPropria,
  parametrizacaoIbsCbs,
  refPropriaValida,
  regimePrestadorIbsCbs,
  travarSeNaoForTeste,
  validarCstIbsCbs,
  type CondicoesDoTeste,
} from "./emissorProprio";
import { montarCorpoNFCe, montarCorpoNFSeNacional } from "./focusNfe";
// @ts-expect-error — validador standalone em .mjs (sem tipos)
import { validarDps, validarNfce } from "../../scripts/validar-xml-emissor-proprio.mjs";
import type { NFCeCorpo, NFSeNacionalCorpo } from "@/types/focusNfe";
import type { ConfiguracaoFiscalLoja } from "@/types/configuracao";
import type { Cliente } from "@/types/cliente";
import type { Peca } from "@/types/peca";

// Só a chamada ao porteiro usa o supabase; aqui ele é de mentira, pra provar
// que a nota em produção nem chega a ser pedida.
const invoke = vi.hoisted(() => vi.fn());
vi.mock("./supabase", () => ({ supabase: { functions: { invoke } } }));

// A ponte IPC do processo principal (electron/preload.ts) também é de
// mentira: o POST mTLS de verdade só acontece no programa instalado.
// O arquivo roda no ambiente node do Vitest (sem `window` de verdade),
// então a janela é um stub no `globalThis` — o mesmo padrão de
// computadores.test.ts.
const emissorMtlsEnviar = vi.hoisted(() => vi.fn());
function definirJanelaComPonte() {
  (globalThis as { window?: unknown }).window = {
    sakuraApp: {
      version: "0.0.0",
      salvarConexao: vi.fn(),
      emissorMtlsEnviar,
    },
  };
}
beforeEach(() => {
  invoke.mockReset();
  emissorMtlsEnviar.mockReset();
  definirJanelaComPonte();
});
afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

// Valores FICTÍCIOS, só para o teste. Não são CNPJ, cliente ou OS de verdade.
// CNPJ fictício válido 12.345.678/0001-95 e CPF fictício válido 123.456.789-09
// (os mesmos dos roteiros de homologação); loja "Autocenter Exemplo (TESTE)".
const CNPJ_FICTICIO = "12345678000195";
const CPF_FICTICIO = "12345678909";
const LOJA_ID = "00000000-0000-0000-0000-000000000000";

const CONDICOES_DE_TESTE: CondicoesDoTeste = {
  ambiente: "homologacao",
  testeLiberado: true,
};

function configuracaoFiscal(
  sobrescrever: Partial<ConfiguracaoFiscalLoja> = {},
): ConfiguracaoFiscalLoja {
  return {
    loja_id: LOJA_ID,
    cnpj: "12.345.678/0001-95",
    razao_social: "Autocenter Exemplo (TESTE)",
    nome_fantasia: "Autocenter Exemplo",
    inscricao_estadual: "123456789",
    inscricao_municipal: "12345",
    regime_tributario: "simples_nacional",
    cep: "14800-000",
    rua: "Rua Exemplo",
    numero: "100",
    bairro: "Centro",
    cidade: "Araraquara",
    uf: "SP",
    telefone: null,
    email: null,
    focus_nfe_configurado: true,
    focus_nfe_ambiente: "homologacao",
    codigo_municipio: "3503208",
    item_lista_servico: "14.01",
    aliquota_iss: 3,
    codigo_tributario_municipio: null,
    codigo_cnae: "4520-0/01",
    competencia_aliquota_confirmada: null,
    aliquota_passo_a_passo: null,
    percentual_tributos_simples: 6,
    percentual_tributos_pecas: null,
    percentual_estimativa_icms_st: null,
    competencia_tributos_confirmada: null,
    atualizado_em: new Date().toISOString(),
    ...sobrescrever,
  };
}

function clientePessoaFisica(sobrescrever: Partial<Cliente> = {}): Cliente {
  return {
    id: "cliente-1",
    nome: "Cliente Exemplo",
    tipo_pessoa: "fisica",
    cpf_cnpj: "123.456.789-09",
    telefone: null,
    email: null,
    cep: "14800-000",
    rua: "Rua Exemplo",
    numero: "100",
    bairro: "Centro",
    cidade: "Araraquara",
    uf: "SP",
    codigo_municipio: "3503208",
    data_nascimento: null,
    nao_avisar: false,
    criado_em: new Date().toISOString(),
    ...sobrescrever,
  };
}

function peca(sobrescrever: Partial<Peca> = {}): Peca {
  return {
    id: "peca-1",
    codigo_interno: "999",
    codigo_barras: null,
    descricao: "Peça de teste",
    marca: null,
    modelo: null,
    aplicacao: null,
    unidade: "UN",
    preco_custo: 100,
    preco_venda: 250,
    ncm: "40111000",
    cest: null,
    cfop_padrao: "5102",
    origem: "0",
    cst_ou_csosn: "102",
    aliquota_icms: 0,
    categoria_id: null,
    prazo_garantia_dias: null,
    estoque_minimo: null,
    medida: null,
    indice_carga_velocidade: null,
    dot: null,
    ativo: true,
    criado_em: new Date().toISOString(),
    ...sobrescrever,
  };
}

function corpoNfsen(): NFSeNacionalCorpo {
  return montarCorpoNFSeNacional(
    {
      ordem: { numero: 18 } as never,
      discriminacao: "Serviço de exemplo — troca de óleo e filtro",
      valorServicos: 150,
      cliente: clientePessoaFisica(),
      codigoMunicipioCliente: "3503208",
      configuracaoFiscal: configuracaoFiscal(),
    },
    { agora: new Date("2026-12-08T10:00:00-03:00"), numeroDps: 1700000000000 },
  );
}

function corpoNfce(): NFCeCorpo {
  return montarCorpoNFCe({
    ordem: { numero: 18 } as never,
    itens: [{ peca: peca(), quantidade: 1, precoUnitario: 250, desconto: 0 }],
    cliente: clientePessoaFisica(),
    pagamentos: [{ formaPagamento: "pix", valor: 250 }],
    configuracaoFiscal: configuracaoFiscal(),
  });
}

describe("trava de ambiente — produção recusa, homologação aceita", () => {
  it("produção recusa antes de montar qualquer coisa", () => {
    expect(() =>
      travarSeNaoForTeste({ ...CONDICOES_DE_TESTE, ambiente: "producao" }),
    ).toThrow(EmissorProprioError);
    expect(() =>
      travarSeNaoForTeste({ ...CONDICOES_DE_TESTE, ambiente: "producao" }),
    ).toThrow(/só existe em homologação/);
  });

  it("flag de teste desligada recusa, mesmo em homologação", () => {
    expect(() =>
      travarSeNaoForTeste({ ...CONDICOES_DE_TESTE, testeLiberado: false }),
    ).toThrow(/não está liberado para esta loja/);
  });

  // Sem teste de admin: a permissão de emitir (ordens_servico ou
  // notas_fiscais) é do porteiro, no servidor — não desta trava no app
  // (correção da revisão de alinhamento, 08/12/2026).

  it("homologação + flag ligada aceita", () => {
    expect(() => travarSeNaoForTeste(CONDICOES_DE_TESTE)).not.toThrow();
    expect(emissorProprioPermitido(CONDICOES_DE_TESTE)).toBe(true);
  });

  it("emitir em produção nem chama o porteiro", async () => {
    invoke.mockReset();
    await expect(
      emitirNFSePeloProprio(
        {
          ordem: { numero: 18 } as never,
          discriminacao: "Serviço de exemplo",
          valorServicos: 150,
          cliente: clientePessoaFisica(),
          codigoMunicipioCliente: "3503208",
          configuracaoFiscal: configuracaoFiscal(),
        },
        { ...CONDICOES_DE_TESTE, ambiente: "producao" },
      ),
    ).rejects.toThrow(EmissorProprioError);
    // A trava é antes da chamada: o porteiro nunca é chamado.
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("toggle — o padrão é sempre Focus", () => {
  it("o padrão é focus", () => {
    expect(EMISSOR_PADRAO).toBe("focus");
  });

  it("escolha 'proprio' com tudo liberado vira proprio", () => {
    expect(emissorEfetivo("proprio", CONDICOES_DE_TESTE)).toBe("proprio");
  });

  it("escolha 'proprio' em produção volta para focus, sem erro", () => {
    expect(
      emissorEfetivo("proprio", { ...CONDICOES_DE_TESTE, ambiente: "producao" }),
    ).toBe("focus");
  });

  it("escolha 'proprio' com flag desligada volta para focus, sem erro", () => {
    expect(
      emissorEfetivo("proprio", { ...CONDICOES_DE_TESTE, testeLiberado: false }),
    ).toBe("focus");
  });
});

describe("ref própria — formato e validação", () => {
  it("monta a ref com o sufixo -proprio", () => {
    expect(montarRefPropria(18, "nfsen")).toMatch(/^os18-nfsen-proprio-\d+$/);
  });

  it("aceita a ref própria e recusa a ref da Focus", () => {
    expect(refPropriaValida(montarRefPropria(18, "nfce"))).toBe(true);
    // Uma ref da Focus (sem -proprio) não é uma ref do emissor próprio.
    expect(refPropriaValida("os18-nfce-1700000000000")).toBe(false);
    expect(refPropriaValida("os18-nfsen-../../etc")).toBe(false);
  });
});

describe("DPS — lições do #1300 e do #1299 cravadas no montador", () => {
  it("o montador garante versao 1.02 e indDest por conta própria", () => {
    // O corpo vem de montarCorpoNFSeNacional, que desde o #1300 traz
    // versao "1.00" (a do caminho da Focus) — e o XML próprio sai 1.02
    // mesmo assim, com o indDest presente.
    const xml = montarDpsXml(corpoNfsen());
    expect(xml).toContain('versao="1.02"');
    expect(xml).toContain("<indDest>0</indDest>");
  });

  it("o XML sai com versao 1.02", () => {
    const xml = montarDpsXml(corpoNfsen());
    expect(xml).toContain(`<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${VERSAO_DPS}">`);
    expect(xml).not.toContain('versao="1.00"');
  });

  it("o XML sai com a declaração UTF-8 (a SEFIN recusa sem ela — E1229)", () => {
    const xml = montarDpsXml(corpoNfsen());
    expect(xml.startsWith(`<?xml version="1.0" encoding="UTF-8"?>`)).toBe(true);
  });

  it("o XML traz o indDest presente, logo depois do tomador", () => {
    const xml = montarDpsXml(corpoNfsen());
    expect(xml).toContain("<indDest>0</indDest>");
    // indDest vem depois do tomador (</toma>) e antes do serviço (<serv>).
    expect(xml.indexOf("<indDest>")).toBeGreaterThan(xml.indexOf("</toma>"));
    expect(xml.indexOf("<indDest>")).toBeLessThan(xml.indexOf("<serv>"));
  });

  it("a versão do corpo não manda no XML próprio: o corpo da Focus traz 1.00 e o XML sai 1.02", () => {
    // A `versao` do corpo é a do caminho da Focus; o montador próprio
    // ignora e escreve 1.02 (NT 009) por conta própria.
    const xml = montarDpsXml({ ...corpoNfsen(), versao: "1.00" } as unknown as NFSeNacionalCorpo);
    expect(xml).toContain('versao="1.02"');
    expect(xml).not.toContain('versao="1.00"');
  });

  it("sem tomador, o indDest continua presente (não é opcional)", () => {
    const corpo = corpoNfsen();
    const semTomador: NFSeNacionalCorpo = {
      ...corpo,
      cpf_tomador: undefined,
      cnpj_tomador: undefined,
      razao_social_tomador: undefined,
      logradouro_tomador: undefined,
      numero_tomador: undefined,
      bairro_tomador: undefined,
      codigo_municipio_tomador: undefined,
      cep_tomador: undefined,
    };
    const xml = montarDpsXml(semTomador);
    expect(xml).not.toContain("<toma>");
    expect(xml).toContain("<indDest>0</indDest>");
  });

  it("o CNPJ do prestador é o fictício, e a IM não vai (#948/E0120)", () => {
    const xml = montarDpsXml(corpoNfsen());
    expect(xml).toContain(
      `<prest><CNPJ>${CNPJ_FICTICIO}</CNPJ><regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib></prest>`,
    );
    expect(xml).not.toContain("<IM>");
  });

  it("o Id do infDPS tem 45 caracteres no formato DPS + município + CNPJ + série + número", () => {
    const id = idDoInfDps(corpoNfsen());
    expect(id).toHaveLength(45);
    expect(id).toBe(`DPS35032082${CNPJ_FICTICIO}00001001700000000000`);
  });

  it("o CPF do tomador vai no toma, com o endereço aninhado (E1235)", () => {
    const xml = montarDpsXml(corpoNfsen());
    expect(xml).toContain(`<CPF>${CPF_FICTICIO}</CPF>`);
    // endNac abre com cMun+CEP; logradouro/número/bairro vêm depois, dentro
    // do end (ordem validada na homologação — xLgr direto no endNac é E1235).
    expect(xml).toContain(
      "<end><endNac><cMun>3503208</cMun><CEP>14800000</CEP></endNac><xLgr>Rua Exemplo</xLgr><nro>100</nro><xBairro>Centro</xBairro></end>",
    );
  });

  it("a estrutura é a autorizada na homologação (09/12/2026): tpAmb, finNFSe, serv/valores e IBSCBS", () => {
    const xml = montarDpsXml(corpoNfsen());
    expect(xml).toContain("<tpAmb>2</tpAmb><dhEmi>");
    expect(xml).toContain("<verAplic>SSACE</verAplic>");
    expect(xml).toContain("<finNFSe>0</finNFSe><cLocEmi>");
    expect(xml).toContain("<locPrest><cLocPrestacao>3503208</cLocPrestacao></locPrest>");
    expect(xml).toContain("<cTribNac>140101</cTribNac><cNBS>120013110</cNBS>");
    expect(xml).toContain("<valores><vServPrest><vServ>150.00</vServ></vServPrest><trib>");
    // CST 000 (tributação integral) declarado em trib, SEM grupo de
    // valores: a DPS não envia valores de IBS/CBS (a SEFAZ calcula e
    // devolve na NFS-e autorizada; mandar o grupo foi recusado com E1235
    // em 10/12/2026). O cIndOp vem da tabela (050101 pro 14.01) — a SEFAZ
    // recusa com E0860 sem ele quando há tributação declarada (10/12/2026).
    // O 050101 é o serviço físico sobre bem móvel no estabelecimento do
    // fornecedor (incidência no prestador); o 100301 foi tentado antes e
    // caiu em E0239/E0187 porque exige tomador com endereço nacional.
    expect(xml).toContain(
      "<IBSCBS><cIndOp>050101</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS>",
    );
    expect(xml).toContain("<cIndOp>050101</cIndOp>");
    expect(xml).not.toContain("<gIBSCBS>");
    expect(xml).not.toContain("<vBC>");
  });

  it("não optante sai com indTotTrib 0 e sem regApTribSN", () => {
    const naoSimples: NFSeNacionalCorpo = {
      ...corpoNfsen(),
      codigo_opcao_simples_nacional: 1,
      regime_tributario_simples_nacional: undefined,
      percentual_total_tributos_simples_nacional: undefined,
    };
    const xml = montarDpsXml(naoSimples);
    expect(xml).toContain("<totTrib><indTotTrib>0</indTotTrib></totTrib>");
    expect(xml).not.toContain("<regApTribSN>");
    expect(xml).not.toContain("<pTotTribSN>");
    // O regime normal também tem linha na tabela (a classificação do
    // serviço não depende do regime): sai com CST 000, sem grupo de valores.
    expect(xml).toContain("<CST>000</CST><cClassTrib>000001</cClassTrib>");
    expect(xml).not.toContain("<gIBSCBS>");
  });
});

describe("parametrização do IBS/CBS — CST 000 pro serviço normal (10/12/2026)", () => {
  it("a tabela tem o 14.01 pros dois regimes (Simples e normal)", () => {
    expect(PARAMETRIZACAO_IBSCBS["140101|simples"]).toEqual({
      cst: "000",
      cClassTrib: "000001",
      cNbs: "120013110",
      cIndOp: "050101",
    });
    expect(PARAMETRIZACAO_IBSCBS["140101|normal"]).toEqual({
      cst: "000",
      cClassTrib: "000001",
      cNbs: "120013110",
      cIndOp: "050101",
    });
    expect(parametrizacaoIbsCbs("140101", "simples").cst).toBe("000");
    expect(parametrizacaoIbsCbs("140101", "normal").cClassTrib).toBe("000001");
  });

  it("o regime vem do opSimpNac (2 e 3 = Simples; 1 e 0 = normal)", () => {
    expect(regimePrestadorIbsCbs(3)).toBe("simples");
    expect(regimePrestadorIbsCbs(2)).toBe("simples");
    expect(regimePrestadorIbsCbs(1)).toBe("normal");
    expect(regimePrestadorIbsCbs(0)).toBe("normal");
    expect(regimePrestadorIbsCbs(undefined)).toBe("normal");
  });

  it("serviço sem linha na tabela recusa, em vez de chutar CST", () => {
    const outroServico = {
      ...corpoNfsen(),
      codigo_tributacao_nacional_iss: "999999",
    } as NFSeNacionalCorpo;
    expect(() => montarDpsXml(outroServico)).toThrow(/Sem parametrização de IBS\/CBS/);
    expect(() => parametrizacaoIbsCbs("999999", "simples")).toThrow(/Sem parametrização/);
  });

  it("CST 410 continua disponível por override (bonificação), sem grupo de valores", () => {
    const bonificacao = {
      ...corpoNfsen(),
      situacao_tributaria_ibscbs: "410",
      classificacao_tributaria_ibscbs: "410001",
    } as NFSeNacionalCorpo;
    const xml = montarDpsXml(bonificacao);
    expect(xml).toContain("<CST>410</CST><cClassTrib>410001</cClassTrib>");
    expect(xml).not.toContain("<gIBSCBS>");
  });

  it("cClassTrib que não começa com o CST recusa (1024 na SEFAZ)", () => {
    const errado = {
      ...corpoNfsen(),
      situacao_tributaria_ibscbs: "000",
      classificacao_tributaria_ibscbs: "410001",
    } as NFSeNacionalCorpo;
    expect(() => montarDpsXml(errado)).toThrow(/não bate com o CST 000/);
  });

  it("CST desconhecido recusa, em vez de sair com declaração errada", () => {
    validarCstIbsCbs("000");
    validarCstIbsCbs("410");
    expect(() => validarCstIbsCbs("999")).toThrow(/sem regra conhecida/);
    const desconhecido = {
      ...corpoNfsen(),
      situacao_tributaria_ibscbs: "999",
      classificacao_tributaria_ibscbs: "999001",
    } as NFSeNacionalCorpo;
    expect(() => montarDpsXml(desconhecido)).toThrow(/sem regra conhecida/);
  });

  it("CST 200 sai com a declaração, sem grupo de valores (não há cálculo na DPS)", () => {
    // Sem o grupo de valores, não há nada pra calcular por CST: a DPS só
    // declara CST/cClassTrib e a SEFAZ calcula. O 200 (com redução) sai
    // como o 000 — declaração em trib, sem <gIBSCBS>.
    const comReducao = {
      ...corpoNfsen(),
      situacao_tributaria_ibscbs: "200",
      classificacao_tributaria_ibscbs: "200003",
    } as NFSeNacionalCorpo;
    const xml = montarDpsXml(comReducao);
    expect(xml).toContain("<CST>200</CST><cClassTrib>200003</cClassTrib>");
    expect(xml).not.toContain("<gIBSCBS>");
    expect(xml).not.toContain("<vBC>");
  });

  it("a DPS de CST 000 NÃO contém grupo de valores, em nenhum valor de serviço", () => {
    // O erro era conceitual (o grupo de valores é da NF-e, não da DPS),
    // então a prova é estrutural: em vários valores de serviço, o IBSCBS
    // da DPS é sempre só a declaração em trib.
    for (const vServ of [0, 10, 20, 99.99, 150]) {
      const xml = montarDpsXml({ ...corpoNfsen(), valor_servico: vServ });
      expect(xml).toContain(
        "<IBSCBS><cIndOp>050101</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS>",
      );
      expect(xml).not.toContain("<gIBSCBS>");
      expect(xml).not.toContain("<vBC>");
    }
  });
});

describe("NFC-e — montador do XML modelo 65", () => {
  it("a chave tem 44 dígitos, começa com o cUF de SP e o CNPJ fictício", () => {
    const chave = chaveNfce(CNPJ_FICTICIO, "2026-12-08T10:00:00-03:00", 1, 123, 12345678);
    expect(chave).toMatch(/^\d{44}$/);
    expect(chave.startsWith(`35` + `2612` + CNPJ_FICTICIO + "65")).toBe(true);
  });

  it("o XML traz o emitente, o modelo 65, o item e os totais", () => {
    const xml = montarNfceXml(corpoNfce(), configuracaoFiscal(), { serie: 1, numero: 123 });
    expect(xml).toContain('<infNFe Id="NFe');
    expect(xml).toContain('versao="4.00"');
    expect(xml).toContain("<mod>65</mod>");
    expect(xml).toContain(`<CNPJ>${CNPJ_FICTICIO}</CNPJ>`);
    expect(xml).toContain("<tpAmb>2</tpAmb>");
    expect(xml).toContain("<NCM>40111000</NCM>");
    expect(xml).toContain("<vNF>250.00</vNF>");
    // Sem QR Code sem CSC: o infNFeSupl não existe no protótipo.
    expect(xml).not.toContain("infNFeSupl");
  });

  it("segue a ordem e os obrigatórios do leiaute em homologação (dest, FCP-ST, textos fixos, vTotTrib)", () => {
    const base = corpoNfce();
    const corpo: NFCeCorpo = {
      ...base,
      nome_destinatario: "Cliente Exemplo",
      cpf_destinatario: "12345678909",
      valor_total_tributos: "6.00",
      items: [{ ...base.items[0], valor_total_tributos: "6.00" }],
    };
    const xml = montarNfceXml(corpo, configuracaoFiscal(), { serie: 1, numero: 123 });
    expect(xml).toContain(
      "<dest><CPF>12345678909</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><indIEDest>9</indIEDest></dest>",
    );
    expect(xml).toContain("<xProd>NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xProd>");
    expect(xml).toContain("<vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>");
    expect(xml).toContain("<imposto><vTotTrib>6.00</vTotTrib><ICMS>");
  });

  it("cancelamento: lê o cStat do evento (135), não o do lote (128)", () => {
    const soap =
      `<retEnvEvento><cStat>128</cStat><xMotivo>Lote processado</xMotivo><retEvento><infEvento>` +
      `<cStat>135</cStat><xMotivo>Evento registrado</xMotivo><chNFe>${"1".repeat(44)}</chNFe>` +
      `</infEvento></retEvento></retEnvEvento>`;
    expect(interpretarRespostaEventoNfcePropria(soap, 200).status).toBe("cancelado");
  });

  it("fora do prazo também é cancelada: evento 155, consulta 151; consulta 150 é autorizada", () => {
    const chave = "1".repeat(44);
    const evento =
      `<retEnvEvento><cStat>128</cStat><retEvento><infEvento><cStat>155</cStat>` +
      `<chNFe>${chave}</chNFe></infEvento></retEvento></retEnvEvento>`;
    expect(interpretarRespostaEventoNfcePropria(evento, 200).status).toBe("cancelado");
    const consulta = (cStat: string) => `<retConsSitNFe><cStat>${cStat}</cStat><chNFe>${chave}</chNFe></retConsSitNFe>`;
    expect(interpretarRespostaConsultaNfcePropria(consulta("151"), 200).status).toBe("cancelado");
    expect(interpretarRespostaConsultaNfcePropria(consulta("150"), 200).status).toBe("autorizado");
  });

  it("CSOSN que a NFC-e não aceita para a emissão com erro claro", () => {
    const corpo = corpoNfce();
    const corpoComCsosnNovo: NFCeCorpo = {
      ...corpo,
      items: [{ ...corpo.items[0], icms_situacao_tributaria: "999" }],
    };
    expect(() =>
      montarNfceXml(corpoComCsosnNovo, configuracaoFiscal(), { serie: 1, numero: 123 }),
    ).toThrow(/não é aceito na NFC-e/);
  });

  it("loja fora de SP para a emissão (só SP no protótipo)", () => {
    expect(() =>
      montarNfceXml(corpoNfce(), configuracaoFiscal({ uf: "RJ" }), { serie: 1, numero: 123 }),
    ).toThrow(/só emite para loja de SP/);
  });
});

describe("assinatura — não está pronta, e recusa dizendo isso", () => {
  it("assinarXml joga erro de não implementado, em vez de mandar sem assinar", () => {
    expect(() => assinarXml("<DPS/>")).toThrow(/ainda não implementada/);
  });
});

describe("emitir pelo próprio — preparar + mTLS (09/12/2026)", () => {
  // O pacote que o `preparar` devolve. Certificado e chave são FICTÍCIOS
  // (texto de mentira, não PEM de verdade): o POST de verdade só acontece
  // no programa instalado, e aqui a ponte IPC é mockada.
  const pacoteNfsen = {
    xmlAssinado: "<DPS>assinado</DPS>",
    certificadoPem: "-----BEGIN CERTIFICATE-----\nfictício\n-----END CERTIFICATE-----",
    chavePem: "-----BEGIN PRIVATE KEY-----\nfictícia\n-----END PRIVATE KEY-----",
    url: "https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse",
    corpo: JSON.stringify({ dpsXmlGZipB64: "fictício" }),
    contentType: "application/json",
    tipo: "nfsen",
    ref: "os18-nfsen-proprio-1700000000000",
  };
  const pacoteNfce = {
    ...pacoteNfsen,
    xmlAssinado: "<NFe>assinado</NFe>",
    url: "https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx",
    corpo: "<soap> envelope fictício </soap>",
    contentType: "application/soap+xml; charset=utf-8",
    tipo: "nfce",
    ref: "os18-nfce-proprio-1700000000000",
  };
  const CHAVE_ACESSO_NFSE = "35261212345678000195650000000001230000000123456789";
  const CHAVE_NFCE =
    "35" + "2612" + CNPJ_FICTICIO + "65" + "001" + "000000123" + "1" + "00000001" + "5";

  function dadosNfse() {
    return {
      ordem: { numero: 18 } as never,
      discriminacao: "Serviço de exemplo",
      valorServicos: 150,
      cliente: clientePessoaFisica(),
      codigoMunicipioCliente: "3503208",
      configuracaoFiscal: configuracaoFiscal(),
    };
  }

  function dadosNfce() {
    return {
      ordem: { numero: 18 } as never,
      itens: [{ peca: peca(), quantidade: 1, precoUnitario: 250, desconto: 0 }],
      cliente: clientePessoaFisica(),
      pagamentos: [{ formaPagamento: "pix", valor: 250 }],
      configuracaoFiscal: configuracaoFiscal(),
    };
  }

  function soapAutorizado() {
    return (
      `<soap:Envelope><retEnviNFe><cStat>104</cStat>` +
      `<xMotivo>Lote processado</xMotivo>` +
      `<protNFe versao="4.00"><infProt><nProt>135260000000001</nProt>` +
      `<chNFe>${CHAVE_NFCE}</chNFe><cStat>100</cStat>` +
      `<xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>` +
      `</retEnviNFe></soap:Envelope>`
    );
  }

  it("NFS-e: preparar devolve o pacote, o POST mTLS é chamado com os dados certos e o 201 vira autorizado", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfsen },
      error: null,
    });
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 201,
      corpoTexto: JSON.stringify({ chaveAcesso: CHAVE_ACESSO_NFSE }),
    });
    const resposta = await emitirNFSePeloProprio(dadosNfse(), CONDICOES_DE_TESTE);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(
      "emissor-proprio",
      expect.objectContaining({
        body: expect.objectContaining({ acao: "preparar", tipo: "nfsen" }),
      }),
    );
    const primeiraChamada = invoke.mock.calls[0][1] as { body: { ref: string; xml: string } };
    expect(primeiraChamada.body.ref).toMatch(/^os18-nfsen-proprio-\d+$/);
    expect(primeiraChamada.body.xml).toContain('versao="1.02"');
    expect(primeiraChamada.body.xml).toContain("<indDest>0</indDest>");
    // O POST mTLS recebe exatamente o pacote do porteiro — e nada além.
    expect(emissorMtlsEnviar).toHaveBeenCalledTimes(1);
    expect(emissorMtlsEnviar).toHaveBeenCalledWith({
      url: pacoteNfsen.url,
      corpo: pacoteNfsen.corpo,
      contentType: pacoteNfsen.contentType,
      certificadoPem: pacoteNfsen.certificadoPem,
      chavePem: pacoteNfsen.chavePem,
    });
    expect(resposta.status).toBe("autorizado");
    expect(resposta.ref).toBe(primeiraChamada.body.ref);
    expect(resposta.chave_nfe).toBe(CHAVE_ACESSO_NFSE);
    expect(resposta.chaveAcesso).toBe(CHAVE_ACESSO_NFSE);
  });

  it("NFC-e: SOAP com cStat 100 vira autorizado, com a chave e o protocolo", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfce },
      error: null,
    });
    emissorMtlsEnviar.mockResolvedValueOnce({ status: 200, corpoTexto: soapAutorizado() });
    const resposta = await emitirNFCePeloProprio(dadosNfce(), CONDICOES_DE_TESTE);
    expect(invoke).toHaveBeenCalledWith(
      "emissor-proprio",
      expect.objectContaining({
        body: expect.objectContaining({ acao: "preparar", tipo: "nfce" }),
      }),
    );
    expect(emissorMtlsEnviar).toHaveBeenCalledWith(
      expect.objectContaining({ url: pacoteNfce.url }),
    );
    expect(resposta.status).toBe("autorizado");
    expect(resposta.chave_nfe).toBe(CHAVE_NFCE);
    expect(resposta.protocolo).toBe("135260000000001");
    expect(resposta.status_sefaz).toBe("100");
  });

  it("NFS-e: o 201 com a NFSe (gzip+base64) devolve o XML autorizado decodificado, para guardar", async () => {
    const nfseXml = `<NFSe><infNFSe><chave>${CHAVE_ACESSO_NFSE}</chave></infNFSe></NFSe>`;
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfsen },
      error: null,
    });
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 201,
      corpoTexto: JSON.stringify({
        chaveAcesso: CHAVE_ACESSO_NFSE,
        nfseXmlGZipB64: gzipSync(nfseXml).toString("base64"),
      }),
    });
    const resposta = await emitirNFSePeloProprio(dadosNfse(), CONDICOES_DE_TESTE);
    expect(resposta.status).toBe("autorizado");
    expect(resposta.xmlAutorizado).toBe(nfseXml);
  });

  it("NFS-e: o 201 sem a NFSe guarda o DPS assinado que foi enviado", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfsen },
      error: null,
    });
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 201,
      corpoTexto: JSON.stringify({ chaveAcesso: CHAVE_ACESSO_NFSE }),
    });
    const resposta = await emitirNFSePeloProprio(dadosNfse(), CONDICOES_DE_TESTE);
    expect(resposta.status).toBe("autorizado");
    expect(resposta.xmlAutorizado).toBe(pacoteNfsen.xmlAssinado);
  });

  it("NFC-e: o autorizado devolve o procNFe (NFe assinada + protocolo da SEFAZ), para guardar", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfce },
      error: null,
    });
    emissorMtlsEnviar.mockResolvedValueOnce({ status: 200, corpoTexto: soapAutorizado() });
    const resposta = await emitirNFCePeloProprio(dadosNfce(), CONDICOES_DE_TESTE);
    expect(resposta.status).toBe("autorizado");
    expect(resposta.xmlAutorizado).toContain("<nfeProc");
    expect(resposta.xmlAutorizado).toContain("<NFe>assinado</NFe>");
    expect(resposta.xmlAutorizado).toContain("<protNFe versao=\"4.00\">");
    expect(resposta.xmlAutorizado).toContain("<nProt>135260000000001</nProt>");
  });

  it("NFS-e: recusa da SEFAZ vira EmissorProprioError com a mensagem dela", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfsen },
      error: null,
    });
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 400,
      corpoTexto: JSON.stringify({ message: "DPS inválida: município sem convênio." }),
    });
    await expect(emitirNFSePeloProprio(dadosNfse(), CONDICOES_DE_TESTE)).rejects.toThrow(
      /DPS inválida: município sem convênio/,
    );
    expect(emissorMtlsEnviar).toHaveBeenCalledTimes(1);
  });

  it("NFC-e: outro cStat vira EmissorProprioError com o xMotivo", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfce },
      error: null,
    });
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 200,
      corpoTexto:
        `<retEnviNFe><cStat>225</cStat>` +
        `<xMotivo>Rejeição: Falha no Schema XML da NFe</xMotivo></retEnviNFe>`,
    });
    await expect(emitirNFCePeloProprio(dadosNfce(), CONDICOES_DE_TESTE)).rejects.toThrow(
      /A SEFAZ recusou a NFC-e \(225\): Rejeição: Falha no Schema XML da NFe/,
    );
  });

  it("NFC-e: cStat 103 (assíncrono) vira erro, não autorizado", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfce },
      error: null,
    });
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 200,
      corpoTexto: `<retEnviNFe><cStat>103</cStat><xMotivo>Lote recebido com sucesso</xMotivo></retEnviNFe>`,
    });
    await expect(emitirNFCePeloProprio(dadosNfce(), CONDICOES_DE_TESTE)).rejects.toThrow(
      /assíncrono/,
    );
  });

  it("sem a ponte IPC (fora do Electron) a emissão para antes do POST, sem chamar o mTLS", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: pacoteNfsen },
      error: null,
    });
    (globalThis as { window?: unknown }).window = {
      sakuraApp: { version: "0.0.0", salvarConexao: vi.fn() },
    };
    await expect(emitirNFSePeloProprio(dadosNfse(), CONDICOES_DE_TESTE)).rejects.toThrow(
      /só funciona no programa instalado/,
    );
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(emissorMtlsEnviar).not.toHaveBeenCalled();
  });

  it("pacote incompleto do porteiro para antes do POST mTLS", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: true, status: 200, dados: { ...pacoteNfsen, chavePem: "" } },
      error: null,
    });
    await expect(emitirNFSePeloProprio(dadosNfse(), CONDICOES_DE_TESTE)).rejects.toThrow(
      /pacote de envio incompleto/,
    );
    expect(emissorMtlsEnviar).not.toHaveBeenCalled();
  });

  it("recusa do porteiro no preparar não chega ao POST mTLS", async () => {
    invoke.mockResolvedValueOnce({
      data: { ok: false, status: 400, dados: { mensagem: "Sem CSC cadastrado." } },
      error: null,
    });
    await expect(emitirNFSePeloProprio(dadosNfse(), CONDICOES_DE_TESTE)).rejects.toThrow(
      /Sem CSC cadastrado/,
    );
    expect(emissorMtlsEnviar).not.toHaveBeenCalled();
  });

  it("orçamento não emite pelo próprio, com a mesma mensagem do Focus", async () => {
    await expect(
      emitirNFSePeloProprio(
        {
          ordem: { numero: null, status: "orcamento" } as never,
          discriminacao: "Serviço de exemplo",
          valorServicos: 150,
          cliente: clientePessoaFisica(),
          codigoMunicipioCliente: "3503208",
          configuracaoFiscal: configuracaoFiscal(),
        },
        CONDICOES_DE_TESTE,
      ),
    ).rejects.toThrow(/Orçamento não emite nota fiscal/);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("peça sem NCM não emite NFC-e pelo próprio", async () => {
    await expect(
      emitirNFCePeloProprio(
        {
          ordem: { numero: 18 } as never,
          itens: [{ peca: peca({ ncm: "" }), quantidade: 1, precoUnitario: 250, desconto: 0 }],
          cliente: clientePessoaFisica(),
          pagamentos: [{ formaPagamento: "pix", valor: 250 }],
          configuracaoFiscal: configuracaoFiscal(),
        },
        CONDICOES_DE_TESTE,
      ),
    ).rejects.toThrow(/sem NCM/);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("consultar com ref da Focus recusa antes de chamar o porteiro", async () => {
    await expect(consultarPeloProprio("os18-nfce-1700000000000", LOJA_ID)).rejects.toThrow(
      /Referência da nota de teste inválida/,
    );
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("consultar / cancelar / baixar — pacote mTLS em duas partes", () => {
  const CERT_FICTICIO = "-----BEGIN CERTIFICATE-----\nfictício\n-----END CERTIFICATE-----";
  const CHAVE_FICTICIA = "-----BEGIN PRIVATE KEY-----\nfictícia\n-----END PRIVATE KEY-----";
  const CHAVE_NFSE = "35261212345678000195650000000001230000000123456789";
  const CHAVE_NFCE =
    "35" + "2612" + CNPJ_FICTICIO + "65" + "001" + "000000123" + "1" + "00000001" + "5";
  const REF_NFSEN = "os18-nfsen-proprio-1700000000000";
  const REF_NFCE = "os18-nfce-proprio-1700000000000";

  function pacoteConsultaNfse() {
    return {
      metodo: "GET",
      certificadoPem: CERT_FICTICIO,
      chavePem: CHAVE_FICTICIA,
      url: `https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse/${CHAVE_NFSE}`,
      corpo: "",
      contentType: "application/json",
      tipo: "nfsen",
      ref: REF_NFSEN,
    };
  }

  function pacoteConsultaNfce() {
    return {
      metodo: "POST",
      certificadoPem: CERT_FICTICIO,
      chavePem: CHAVE_FICTICIA,
      url: "https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeConsultaProtocolo4.asmx",
      corpo: "<soap>consSitNFe</soap>",
      contentType: "application/soap+xml; charset=utf-8",
      tipo: "nfce",
      ref: REF_NFCE,
    };
  }

  function pacoteCancelamentoNfse() {
    return {
      metodo: "POST",
      certificadoPem: CERT_FICTICIO,
      chavePem: CHAVE_FICTICIA,
      url: `https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse/${CHAVE_NFSE}/eventos`,
      corpo: JSON.stringify({ pedidoRegistroEventoXmlGZipB64: "fictício" }),
      contentType: "application/json",
      tipo: "nfsen",
      ref: REF_NFSEN,
    };
  }

  function pacoteCancelamentoNfce() {
    return {
      metodo: "POST",
      certificadoPem: CERT_FICTICIO,
      chavePem: CHAVE_FICTICIA,
      url: "https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeRecepcaoEvento4.asmx",
      corpo: "<soap>envEvento</soap>",
      contentType: "application/soap+xml; charset=utf-8",
      tipo: "nfce",
      ref: REF_NFCE,
    };
  }

  function pacoteNoPorteiro(pacote: unknown) {
    invoke.mockResolvedValueOnce({ data: { ok: true, status: 200, dados: pacote }, error: null });
  }

  it("consultar NFS-e: pede o pacote GET, envia por mTLS e o 200 com a NFSe vira autorizado", async () => {
    const nfseXml = `<NFSe><infNFSe Id="NFS${CHAVE_NFSE}"><chave>${CHAVE_NFSE}</chave></infNFSe></NFSe>`;
    pacoteNoPorteiro(pacoteConsultaNfse());
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 200,
      corpoTexto: JSON.stringify({ nfseXmlGZipB64: gzipSync(nfseXml).toString("base64") }),
    });
    const resposta = await consultarPeloProprio(REF_NFSEN, LOJA_ID);
    expect(invoke).toHaveBeenCalledWith(
      "emissor-proprio",
      expect.objectContaining({
        body: expect.objectContaining({ acao: "consultar", tipo: "nfsen", ref: REF_NFSEN }),
      }),
    );
    // A consulta da NFS-e é um GET — o POST aqui seria recusa da SEFIN.
    expect(emissorMtlsEnviar).toHaveBeenCalledWith(
      expect.objectContaining({ metodo: "GET", url: expect.stringContaining(CHAVE_NFSE) }),
    );
    expect(resposta.status).toBe("autorizado");
    expect(resposta.chave_nfe).toBe(CHAVE_NFSE);
    expect(resposta.xmlAutorizado).toBe(nfseXml);
  });

  it("consultar NFS-e: 404 da SEFAZ vira erro claro, não autorizado", async () => {
    pacoteNoPorteiro(pacoteConsultaNfse());
    emissorMtlsEnviar.mockResolvedValueOnce({ status: 404, corpoTexto: "não encontrada" });
    await expect(consultarPeloProprio(REF_NFSEN, LOJA_ID)).rejects.toThrow(
      /não encontrou essa nota/,
    );
  });

  it("consultar NFC-e: cStat 100 vira autorizado, com a chave e o protocolo", async () => {
    pacoteNoPorteiro(pacoteConsultaNfce());
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 200,
      corpoTexto:
        `<retConsSitNFe><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo>` +
        `<protNFe><infProt><nProt>135260000000001</nProt>` +
        `<chNFe>${CHAVE_NFCE}</chNFe></infProt></protNFe></retConsSitNFe>`,
    });
    const resposta = await consultarPeloProprio(REF_NFCE, LOJA_ID);
    expect(emissorMtlsEnviar).toHaveBeenCalledWith(expect.objectContaining({ metodo: "POST" }));
    expect(resposta.status).toBe("autorizado");
    expect(resposta.chave_nfe).toBe(CHAVE_NFCE);
    expect(resposta.protocolo).toBe("135260000000001");
  });

  it("consultar NFC-e: cStat 101 vira cancelado (o mesmo status da Focus)", async () => {
    pacoteNoPorteiro(pacoteConsultaNfce());
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 200,
      corpoTexto:
        `<retConsSitNFe><cStat>101</cStat><xMotivo>Cancelamento de NF-e homologado</xMotivo>` +
        `<protNFe><infProt><nProt>135260000000001</nProt>` +
        `<chNFe>${CHAVE_NFCE}</chNFe></infProt></protNFe></retConsSitNFe>`,
    });
    const resposta = await consultarPeloProprio(REF_NFCE, LOJA_ID);
    expect(resposta.status).toBe("cancelado");
    expect(resposta.chave_nfe).toBe(CHAVE_NFCE);
  });

  it("cancelar NFS-e: o 201 com o evento 101101 vira cancelado", async () => {
    const eventoXml =
      `<evento><infEvento><chNFSe>${CHAVE_NFSE}</chNFSe>` +
      `<tpEvento>101101</tpEvento></infEvento></evento>`;
    pacoteNoPorteiro(pacoteCancelamentoNfse());
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 201,
      corpoTexto: JSON.stringify({
        eventoXmlGZipB64: gzipSync(eventoXml).toString("base64"),
      }),
    });
    const resposta = await cancelarPeloProprio(
      REF_NFSEN,
      "Nota de teste, cancelada na homologação.",
      LOJA_ID,
    );
    expect(invoke).toHaveBeenCalledWith(
      "emissor-proprio",
      expect.objectContaining({
        body: expect.objectContaining({
          acao: "cancelar",
          tipo: "nfsen",
          justificativa: "Nota de teste, cancelada na homologação.",
        }),
      }),
    );
    expect(resposta.status).toBe("cancelado");
    expect(resposta.chave_nfe).toBe(CHAVE_NFSE);
  });

  it("cancelar NFC-e: cStat 135 vira cancelado", async () => {
    pacoteNoPorteiro(pacoteCancelamentoNfce());
    emissorMtlsEnviar.mockResolvedValueOnce({
      status: 200,
      corpoTexto:
        `<retEnvEvento><cStat>135</cStat><xMotivo>Evento registrado e vinculado</xMotivo>` +
        `<infEvento><chNFe>${CHAVE_NFCE}</chNFe></infEvento></retEnvEvento>`,
    });
    const resposta = await cancelarPeloProprio(
      REF_NFCE,
      "Nota de teste, cancelada na homologação.",
      LOJA_ID,
      { protocolo: "135260000000001" },
    );
    expect(resposta.status).toBe("cancelado");
    expect(resposta.chave_nfe).toBe(CHAVE_NFCE);
  });

  it("pacote incompleto do porteiro para antes do mTLS", async () => {
    pacoteNoPorteiro({ url: "https://exemplo.com" });
    await expect(consultarPeloProprio(REF_NFSEN, LOJA_ID)).rejects.toThrow(/pacote incompleto/);
    expect(emissorMtlsEnviar).not.toHaveBeenCalled();
  });

  it("baixar xml: o envelope do porteiro vira o Blob do XML guardado", async () => {
    invoke.mockResolvedValueOnce({
      data: {
        ok: true,
        status: 200,
        tipo_conteudo: "application/xml",
        conteudo_base64: Buffer.from("<NFSe>guardada</NFSe>").toString("base64"),
      },
      error: null,
    });
    const blob = await baixarPeloProprio(REF_NFSEN, LOJA_ID, "xml");
    expect(invoke).toHaveBeenCalledWith(
      "emissor-proprio",
      expect.objectContaining({
        body: expect.objectContaining({ acao: "baixar", arquivo: "xml" }),
      }),
    );
    expect(blob.type).toBe("application/xml");
    await expect(blob.text()).resolves.toBe("<NFSe>guardada</NFSe>");
  });

  it("decodificarCampoGzipBase64: o campo do evento decodifica como o da NFSe", async () => {
    const eventoXml = `<evento>101101</evento>`;
    const corpo = JSON.stringify({
      eventoXmlGZipB64: gzipSync(eventoXml).toString("base64"),
    });
    await expect(decodificarCampoGzipBase64(corpo, "eventoXmlGZipB64")).resolves.toBe(eventoXml);
    await expect(decodificarCampoGzipBase64(corpo, "nfseXmlGZipB64")).resolves.toBeNull();
  });
});

describe("interpretar a resposta da SEFAZ — espelho do porteiro", () => {
  it("NFS-e: 201 sem chaveAcesso é erro, não autorizado", () => {
    expect(() => interpretarRespostaNfsePropria(201, JSON.stringify({}))).toThrow(
      /sem a chave de acesso/,
    );
  });

  it("NFS-e: recusa lê a mensagem dos campos que a SEFAZ usa", () => {
    expect(() =>
      interpretarRespostaNfsePropria(400, JSON.stringify({ erro: "DPS duplicada." })),
    ).toThrow(/DPS duplicada/);
    expect(() =>
      interpretarRespostaNfsePropria(400, JSON.stringify({ descricao: "Falha interna." })),
    ).toThrow(/Falha interna/);
  });

  it("NFS-e: recusa sem JSON vira a mensagem genérica com o HTTP", () => {
    expect(() => interpretarRespostaNfsePropria(502, "não é json")).toThrow(
      /A SEFAZ recusou a nota \(HTTP 502\)/,
    );
  });

  it("NFC-e: cStat 100 sem protocolo é erro, não autorizado", () => {
    expect(() =>
      interpretarRespostaNfcePropria(
        `<retEnviNFe><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></retEnviNFe>`,
        200,
      ),
    ).toThrow(/sem o protocolo/);
  });

  it("NFC-e: lote 104 com protNFe 100 é autorizado (o cStat da nota manda)", () => {
    const r = interpretarRespostaNfcePropria(
      `<retEnviNFe><cStat>104</cStat><xMotivo>Lote processado</xMotivo>` +
        `<protNFe versao="4.00"><infProt><chNFe>${"3".repeat(44)}</chNFe>` +
        `<nProt>135260000000001</nProt><cStat>100</cStat>` +
        `<xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe></retEnviNFe>`,
      200,
    );
    expect(r.status).toBe("autorizado");
    expect(r.protocolo).toBe("135260000000001");
  });

  it("NFC-e: sem cStat nenhum é erro com o HTTP", () => {
    expect(() => interpretarRespostaNfcePropria(`<retEnviNFe></retEnviNFe>`, 200)).toThrow(
      /sem o esperado \(HTTP 200\)/,
    );
  });
});

describe("o XML autorizado para guardar (gap do salvamento)", () => {
  it("decodificarNfseAutorizada: gzip+base64 vira o XML da NFSe", async () => {
    const nfseXml = `<NFSe><infNFSe><chave>exemplo</chave></infNFSe></NFSe>`;
    const corpo = JSON.stringify({
      chaveAcesso: "exemplo",
      nfseXmlGZipB64: gzipSync(nfseXml).toString("base64"),
    });
    await expect(decodificarNfseAutorizada(corpo)).resolves.toBe(nfseXml);
  });

  it("decodificarNfseAutorizada: sem o campo, ou corpo que não é JSON, devolve null (não quebra a emissão)", async () => {
    await expect(decodificarNfseAutorizada(JSON.stringify({ chaveAcesso: "exemplo" }))).resolves.toBeNull();
    await expect(decodificarNfseAutorizada("não é json")).resolves.toBeNull();
    await expect(decodificarNfseAutorizada(JSON.stringify({ nfseXmlGZipB64: "!!!não-é-base64" }))).resolves.toBeNull();
  });

  it("montarProcNfce: sem protNFe na resposta, devolve o XML assinado como está", () => {
    const xml = "<NFe>assinado</NFe>";
    expect(montarProcNfce(xml, "<retEnviNFe></retEnviNFe>")).toBe(xml);
  });

  it("montarProcNfce: a declaração XML do assinado não vai para o meio do procNFe", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><NFe>assinado</NFe>`;
    const soap = `<retEnviNFe><protNFe versao="4.00"><infProt><nProt>1</nProt></infProt></protNFe></retEnviNFe>`;
    const proc = montarProcNfce(xml, soap);
    expect(proc.indexOf(`<?xml`)).toBe(0);
    expect(proc).toContain("<nfeProc");
    expect(proc).toContain("<protNFe");
    expect(proc.endsWith("</nfeProc>")).toBe(true);
  });
});

describe("aguardar autorização — mantida para a conferência manual", () => {
  it("devolve na hora quando a consulta já traz autorizado", async () => {
    const resposta = await aguardarAutorizacaoPropria(
      async () => ({ status: "autorizado", ref: "os18-nfsen-proprio-1700000000000" }),
      "os18-nfsen-proprio-1700000000000",
      3,
    );
    expect(resposta.status).toBe("autorizado");
  });
});

// ---------------------------------------------------------------------------
// NT 009 — conferência campo a campo (frente 5, 16/12/2026) e validador de
// estrutura (scripts/validar-xml-emissor-proprio.mjs) sobre o que os
// montadores REALMENTE geram.
// ---------------------------------------------------------------------------
describe("NT 009: finNFSe atrás de trava (desligada por padrão)", () => {
  it("padrão: em tpAmb 1 (produção) o finNFSe NÃO vai — o caminho de hoje não muda", () => {
    const xml = montarDpsXml({ ...corpoNfsen(), tp_ambiente: 1 } as never);
    expect(xml).not.toContain("<finNFSe>");
    // Desligada a trava, o XSD de produção recusaria: o validador tem que dizer.
    expect(validarDps(xml, { permitirProducao: true })).toEqual(["infDPS: falta <finNFSe>"]);
  });

  it("trava ligada: em tpAmb 1 o finNFSe vai, no mesmo lugar do leiaute", () => {
    const xml = montarDpsXml({ ...corpoNfsen(), tp_ambiente: 1, fin_nfse_em_producao: true } as never);
    expect(xml).toContain("<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>");
  });

  it("em homologação (tpAmb 2) o finNFSe vai com a trava ligada ou não, uma vez só", () => {
    for (const trava of [undefined, true, false]) {
      const xml = montarDpsXml({ ...corpoNfsen(), fin_nfse_em_producao: trava } as never);
      expect(xml.match(/<finNFSe>/g)).toHaveLength(1);
    }
  });
});

describe("validador de estrutura × o que os montadores geram", () => {
  it("a DPS montada (com tomador, com endereço e sem tomador) passa no validador", () => {
    const comTomador = montarDpsXml(corpoNfsen());
    const semTomador = montarDpsXml({
      ...corpoNfsen(),
      cpf_tomador: undefined,
      cnpj_tomador: undefined,
      razao_social_tomador: undefined,
    } as never);
    expect(validarDps(comTomador)).toEqual([]);
    expect(validarDps(semTomador)).toEqual([]);
  });

  it("a NFC-e montada passa no validador (CSOSN 102 e 500)", () => {
    for (const csosn of ["102", "500"]) {
      const corpo = montarCorpoNFCe({
        ordem: { numero: 18 } as never,
        itens: [{ peca: peca({ cst_ou_csosn: csosn, cfop_padrao: csosn === "500" ? "5405" : "5102" }), quantidade: 2, precoUnitario: 250, desconto: 0 }],
        cliente: null,
        pagamentos: [{ formaPagamento: "pix", valor: 500 }],
        configuracaoFiscal: configuracaoFiscal(),
      });
      const xml = montarNfceXml(corpo, configuracaoFiscal(), { serie: 1, numero: 4321 });
      expect(validarNfce(xml)).toEqual([]);
    }
  });
});

describe("NT 009 (liberação de 24/12, obrigação em 01/01/2027): campos do Simples atrás de trava desligada", () => {
  it("regra pura do cIndOp pelo local da prestação", () => {
    expect(cIndOpPorLocalDaPrestacao(3503208, 3503208)).toBe("050101");
    expect(cIndOpPorLocalDaPrestacao(3503208, 3550308)).toBe("050102");
  });

  it("trava desligada: o XML é IDÊNTICO ao de hoje, mesmo com perfil e município de prestação diferente no corpo", () => {
    const base = montarDpsXml(corpoNfsen());
    const comLixo = montarDpsXml({
      ...corpoNfsen(), perfil_simples: "anexo3_sem_fator_r", reg_ap_ibscbs_sn: 9, c_atv_sn: "9",
    } as never);
    expect(comLixo).toBe(base);
    expect(base).toContain("<cIndOp>050101</cIndOp>");
    expect(base).not.toContain("regApIBSCBSSN");
    expect(base).not.toContain("cAtvSN");
  });

  it("trava ligada + loja do Simples SEM perfil escolhido: recusa com frase clara", () => {
    expect(() => montarDpsXml({ ...corpoNfsen(), campos_nt009_simples: true } as never)).toThrow(
      /perfil do Simples.*não foi escolhido/,
    );
  });

  it("trava ligada COM perfil escolhido: o Anexo III sem Fator R entrega regApIBSCBSSN=1 e cAtvSN=7", () => {
    expect(PERFIS_SIMPLES.anexo3_sem_fator_r).toMatchObject({ regApIBSCBSSN: 1, cAtvSN: "7" });
    const xml = montarDpsXml({ ...corpoNfsen(), campos_nt009_simples: true, perfil_simples: "anexo3_sem_fator_r" } as never);
    // Ordem do Anexo VI v1.04.02 (NT 009), linhas 156-159 e 232-237 do leiaute.
    expect(xml).toContain("<regApTribSN>1</regApTribSN><regApIBSCBSSN>1</regApIBSCBSSN><regEspTrib>0</regEspTrib></regTrib>");
    expect(xml).toMatch(/<cNBS>120013110<\/cNBS><cAtvSN>7<\/cAtvSN><xDescServ>[^<]+<\/xDescServ><\/cServ>/);
    expect(validarDps(xml)).toEqual([]);
  });

  it("trava ligada: cIndOp 050101 dentro do município e 050102 fora", () => {
    const dentro = montarDpsXml({ ...corpoNfsen(), campos_nt009_simples: true, perfil_simples: "anexo3_sem_fator_r" } as never);
    expect(dentro).toContain("<cIndOp>050101</cIndOp>");
    const fora = montarDpsXml({ ...corpoNfsen(), campos_nt009_simples: true, perfil_simples: "anexo3_sem_fator_r", codigo_municipio_prestacao: 3550308 } as never);
    expect(fora).toContain("<cIndOp>050102</cIndOp>");
    expect(fora).not.toContain("<cIndOp>050101</cIndOp>");
  });

  it("trava ligada com perfil desconhecido: recusa, não chuta", () => {
    expect(() =>
      montarDpsXml({ ...corpoNfsen(), campos_nt009_simples: true, perfil_simples: "outro" } as never),
    ).toThrow(/perfil/);
  });

  it("trava ligada em MEI (opSimpNac 2): os dois campos são PROIBIDOS (Anexo VI v1.04.02, regras 320 e 456)", () => {
    const xml = montarDpsXml({
      ...corpoNfsen(), campos_nt009_simples: true, perfil_simples: "anexo3_sem_fator_r", codigo_opcao_simples_nacional: 2,
    } as never);
    expect(xml).not.toContain("cAtvSN");
    expect(xml).not.toContain("regApIBSCBSSN");
  });

  it("trava ligada em loja fora do Simples: os campos do Simples não vão", () => {
    const xml = montarDpsXml({ ...corpoNfsen(), campos_nt009_simples: true, codigo_opcao_simples_nacional: 1 } as never);
    expect(xml).not.toContain("cAtvSN");
    expect(xml).not.toContain("regApIBSCBSSN");
  });
});

describe("travas de conteúdo: o caminho da tela não liga nenhuma", () => {
  // Campos que um cadastro, uma OS ou um cliente "contaminado" poderia trazer.
  const INTRUSOS = {
    tp_ambiente: 1,
    campos_nt009_simples: true,
    perfil_simples: "anexo3_sem_fator_r",
    fin_nfse_em_producao: true,
    reg_ap_ibscbs_sn: 1,
    c_atv_sn: "7",
  };

  async function xmlPedidoAoPorteiro(emitir: () => Promise<unknown>): Promise<string> {
    invoke.mockResolvedValue({ data: null, error: new Error("parar aqui") });
    await expect(emitir()).rejects.toThrow(EmissorProprioError);
    expect(invoke).toHaveBeenCalledTimes(1);
    return (invoke.mock.calls[0][1] as { body: { xml: string } }).body.xml;
  }

  it("as duas travas nascem desligadas", () => {
    expect(CAMPOS_NT009_SIMPLES_PADRAO).toBe(false);
    expect(FIN_NFSE_EM_PRODUCAO_PADRAO).toBe(false);
  });

  it("NFS-e: dados com campos intrusos saem em tpAmb 2 e sem os campos do Simples", async () => {
    const xml = await xmlPedidoAoPorteiro(() =>
      emitirNFSePeloProprio(
        {
          ...INTRUSOS,
          ordem: { numero: 18, ...INTRUSOS } as never,
          discriminacao: "Serviço de exemplo",
          valorServicos: 150,
          cliente: { ...clientePessoaFisica(), ...INTRUSOS },
          codigoMunicipioCliente: "3503208",
          configuracaoFiscal: { ...configuracaoFiscal(), ...INTRUSOS },
        },
        CONDICOES_DE_TESTE,
      ),
    );
    expect(xml).toContain("<tpAmb>2</tpAmb>");
    expect(xml).not.toContain("<tpAmb>1</tpAmb>");
    expect(xml).not.toContain("regApIBSCBSSN");
    expect(xml).not.toContain("cAtvSN");
  });

  it("NFC-e: sai sempre em tpAmb 2, mesmo com campos intrusos", async () => {
    const xml = await xmlPedidoAoPorteiro(() =>
      emitirNFCePeloProprio(
        {
          ordem: { numero: 18, ...INTRUSOS } as never,
          itens: [{ peca: peca(), quantidade: 1, precoUnitario: 250, desconto: 0 }],
          cliente: clientePessoaFisica(),
          pagamentos: [{ formaPagamento: "pix", valor: 250 }],
          configuracaoFiscal: { ...configuracaoFiscal(), ...INTRUSOS },
        },
        CONDICOES_DE_TESTE,
      ),
    );
    expect(xml).toContain("<tpAmb>2</tpAmb>");
    expect(xml).not.toContain("<tpAmb>1</tpAmb>");
  });

  it("loja sem a liberação do teste nem chama o porteiro", async () => {
    await expect(
      emitirNFSePeloProprio(
        {
          ordem: { numero: 18 } as never,
          discriminacao: "Serviço de exemplo",
          valorServicos: 150,
          cliente: clientePessoaFisica(),
          codigoMunicipioCliente: "3503208",
          configuracaoFiscal: configuracaoFiscal(),
        },
        { ...CONDICOES_DE_TESTE, testeLiberado: false },
      ),
    ).rejects.toThrow(EmissorProprioError);
    expect(invoke).not.toHaveBeenCalled();
  });
});

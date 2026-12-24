// Riscos de recusa da NFC-e do emissor próprio. Dados inventados; nenhuma rede.

import { afterEach, describe, expect, it, vi } from "vitest";
import { interpretarRespostaNfcePropria, montarNfceXml } from "./emissorProprio";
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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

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

describe("o que vem do cadastro cabe no esquema", () => {
  const cfgRuim = (mais: Record<string, unknown>) => () => montar(corpoDe(), loja(mais));

  it("endereço incompleto para com frase, em vez de tag vazia", () => {
    for (const campo of ["rua", "bairro", "cidade", "cep"]) {
      expect(cfgRuim({ [campo]: "  " })).toThrow(/endereço da loja/i);
    }
    expect(cfgRuim({ cep: "14800" })).toThrow(/endereço da loja/i);
  });

  it("número em branco vira S/N e telefone curto fica de fora", () => {
    const xml = montar(corpoDe(), loja({ numero: "", telefone: "123" }));
    expect(tag(xml, "nro")).toBe("S/N");
    expect(xml).not.toContain("<fone>");
  });

  it("texto livre sai sem espaço nas pontas, quebra de linha, símbolo fora do Latin-1 ou excesso", () => {
    const corpo = corpoDe([{ preco: 10 }, { preco: 20, peca: { descricao: `  Pneu “aro 14” – novo\n🚗 ${"x".repeat(150)} ` } }]);
    corpo.informacoes_adicionais_contribuinte = "linha 1\nlinha 2 ";
    const xml = montar(corpo, loja({ rua: " Rua Exemplo ", nome_fantasia: "   " }));
    const nome = xml.match(/<xProd>([^<]*)<\/xProd>/g)![1].slice(7, -8);
    expect(nome.startsWith("Pneu &quot;aro 14&quot; - novo x")).toBe(true);
    expect(nome.replaceAll("&quot;", '"')).toHaveLength(120);
    expect(tag(xml, "infCpl")).toBe("linha 1 linha 2");
    expect(tag(xml, "xLgr")).toBe("Rua Exemplo");
    expect(xml).not.toContain("<xFant>");
  });

  it("NCM com ponto sai só com os dígitos; NCM incompleto para com o nome da peça", () => {
    expect(tag(montar(corpoDe([{ preco: 10, peca: { ncm: "8708.99.90" } }])), "NCM")).toBe("87089990");
    expect(() => montar(corpoDe([{ preco: 10, peca: { ncm: "8708" } }]))).toThrow(/NCM.*8 dígitos/);
  });

  it("loja fora do Simples para: o montador só escreve os grupos do Simples", () => {
    expect(cfgRuim({ regime_tributario: "lucro_presumido" })).toThrow(/Simples Nacional/);
  });

  it("o total do ICMS é a soma dos itens (zero), mesmo com alíquota cadastrada na peça", () => {
    const xml = montar(corpoDe([{ preco: 100, peca: { aliquota_icms: 18 } }]));
    expect(xml).toContain("<ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS>");
    expect(validarNfce(xml.replace("<vICMS>0.00</vICMS>", "<vICMS>18.00</vICMS>")).join()).toMatch(/532|vICMS/);
  });
});

describe("pagamentos", () => {
  it("meio que a NFC-e recusa (99, 14 e 90) para antes, dizendo qual pagamento conferir", () => {
    // "a receber depois" e conta recebida por transferência caem em 99 hoje.
    for (const forma of ["outros", "transferencia"]) {
      expect(() => montar(corpoDe([{ preco: 10 }], [forma]))).toThrow(/1º pagamento \(R\$ 10,00\).*Dinheiro, Pix/s);
    }
    for (const [tPag, codigo] of [["14", "857"], ["90", "899"], ["99", "436"]]) {
      const corpo = corpoDe([{ preco: 10 }], ["pix", "dinheiro"]);
      corpo.formas_pagamento[1].forma_pagamento = tPag;
      expect(() => montar(corpo), codigo).toThrow(/2º pagamento/);
    }
  });

  it("soma dos pagamentos diferente do total da nota para (rejeições 865 e 866)", () => {
    for (const valor of ["9.99", "10.01"]) {
      const corpo = corpoDe([{ preco: 10 }]);
      corpo.formas_pagamento[0].valor_pagamento = valor;
      expect(() => montar(corpo)).toThrow(/pagamentos somam R\$ .*nota é de R\$ 10,00/);
    }
  });

  it("o validador dos casos também reprova o 99", () => {
    const xml = montar().replace("<tPag>01</tPag>", "<tPag>99</tPag>");
    expect(validarNfce(xml).join()).toMatch(/436/);
  });

  it("cartão e pix levam o grupo card, como maquininha não integrada", () => {
    for (const [forma, tPag] of [["cartao_credito", "03"], ["cartao_debito", "04"], ["pix", "17"]]) {
      const xml = montar(corpoDe([{ preco: 10 }], [forma]));
      expect(xml).toContain(`<tPag>${tPag}</tPag><vPag>10.00</vPag><card><tpIntegra>2</tpIntegra></card></detPag>`);
      expect(validarNfce(xml)).toEqual([]);
      expect(validarNfce(xml.replace("<card><tpIntegra>2</tpIntegra></card>", "")).join()).toMatch(/391/);
    }
    expect(montar(corpoDe([{ preco: 10 }], ["dinheiro"]))).not.toContain("<card>");
  });
});

describe("cNF proibido (B03-10, rejeição 897)", () => {
  const PROIBIDOS = [
    "00000000", "11111111", "22222222", "33333333", "44444444", "55555555", "66666666", "77777777",
    "88888888", "99999999", "12345678", "23456789", "34567890", "45678901", "56789012", "67890123",
    "78901234", "89012345", "90123456", "01234567",
  ];

  it("os vinte da regra e o próprio nNF são sorteados de novo", () => {
    const fila = [...PROIBIDOS.map(Number), 123, 55_443_322];
    vi.spyOn(crypto, "getRandomValues").mockImplementation((v) => {
      (v as Uint32Array)[0] = fila.shift()!;
      return v;
    });
    expect(tag(montar(), "cNF")).toBe("55443322");
    expect(fila).toEqual([]);
  });
});

describe("CFOP e CSOSN da NFC-e (I08-150, N12a-20, N12a-40 e N12a-44)", () => {
  const com = (cst_ou_csosn: string, cfop_padrao: string) => () =>
    montar(corpoDe([{ preco: 10, peca: { cst_ou_csosn, cfop_padrao, descricao: "Pneu Exemplo" } }]));

  it("aceita os pares que a regra permite", () => {
    for (const cfop of ["5101", "5102", "5103", "5104", "5115"]) expect(com("102", cfop)).not.toThrow();
    for (const cfop of ["5405", "5656", "5667"]) expect(com("500", cfop)).not.toThrow();
  });

  it("CSOSN fora da lista para, com o nome da peça (383)", () => {
    for (const csosn of ["101", "201", "202", "999", "00", "60"]) {
      expect(com(csosn, "5102")).toThrow(/Pneu Exemplo.*não é aceito na NFC-e/s);
    }
    for (const csosn of ["103", "300", "400", "900"]) {
      expect(com(csosn, "5102")).toThrow(/Pneu Exemplo.*não sabe escrever/s);
    }
  });

  it("CFOP fora da lista para, com o nome da peça (725)", () => {
    for (const cfop of ["6102", "5933", "5910", "1102"]) {
      expect(com("102", cfop)).toThrow(new RegExp(`Pneu Exemplo.*CFOP ${cfop}.*não é aceito na NFC-e`, "s"));
    }
  });

  it("CFOP que não combina com o CSOSN para (386)", () => {
    expect(com("500", "5102")).toThrow(/Pneu Exemplo.*CSOSN 500.*5405/s);
    expect(com("102", "5405")).toThrow(/Pneu Exemplo.*CSOSN 102.*5102/s);
  });
});

it("cliente com o mesmo CNPJ da loja para (E02-20, rejeição 220)", () => {
  const corpo = corpoDe();
  corpo.cnpj_destinatario = "12345678000195";
  expect(() => montar(corpo)).toThrow(/CNPJ da própria loja/);
});

it("recusa de horário pela SEFAZ (703/704) manda conferir o relógio do computador", () => {
  for (const cStat of ["703", "704"]) {
    const xml = `<retEnviNFe><cStat>104</cStat><protNFe><infProt><cStat>${cStat}</cStat><xMotivo>Data</xMotivo></infProt></protNFe></retEnviNFe>`;
    expect(() => interpretarRespostaNfcePropria(xml, 200)).toThrow(/relógio do computador/);
  }
});

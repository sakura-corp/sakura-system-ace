// A ordem, o grupo e a obrigatoriedade de cada elemento que o montador da DPS
// emite, contra o leiaute derivado do XSD oficial (leiaute-dps-1.02.json, sem
// o XSD no repositório; refazer com scripts/extrair-leiaute-dps.mjs).
// Dados inventados, nenhuma rede.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { montarDpsXml } from "../src/lib/emissorProprio";
import { montarCorpoNFSeNacional } from "../src/lib/focusNfe";
import { ORDEM_INF_DPS as ORDEM_DA_AUTOCORRECAO } from "../src/lib/autocorrecaoRejeicao";
import type { NFSeNacionalCorpo } from "../src/types/focusNfe";
// @ts-expect-error — .mjs standalone, sem tipos
import { LEIAUTE_DPS, conferirLeiaute, ordemDoGrupo } from "./conferir-leiaute-dps.mjs";
// @ts-expect-error — .mjs standalone, sem tipos
import { ORDEM_INF_DPS as ORDEM_DO_SCRIPT, PERFIS_NT009, prepararXml } from "./rodar-homologacao-emissor-proprio.mjs";
// @ts-expect-error — .mjs standalone, sem tipos
import { lerXml, validarDps } from "./validar-xml-emissor-proprio.mjs";

vi.mock("../src/lib/supabase", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

type No = { nome: string; attrs: Record<string, string>; filhos: No[]; texto: string };

function corpo({ simples = true, documento = "123.456.789-09" as string | null, endereco = false, email = false } = {}): NFSeNacionalCorpo {
  return montarCorpoNFSeNacional(
    {
      ordem: { numero: 18 },
      discriminacao: "Serviço de exemplo",
      valorServicos: 150,
      cliente: {
        nome: "Cliente Exemplo",
        cpf_cnpj: documento,
        email: email ? "teste@exemplo.com.br" : null,
        cep: endereco ? "14800-000" : null,
        rua: endereco ? "Rua Exemplo" : null,
        numero: "100",
        bairro: endereco ? "Centro" : null,
      },
      codigoMunicipioCliente: "3503208",
      configuracaoFiscal: {
        cnpj: "12.345.678/0001-95",
        regime_tributario: simples ? "simples_nacional" : "regime_normal",
        codigo_municipio: "3503208",
        item_lista_servico: "14.01",
        aliquota_iss: 3,
        percentual_tributos_simples: 6,
      },
    } as never,
    { agora: new Date("2026-12-08T10:00:00-03:00"), numeroDps: 1700000000000 },
  );
}

const PERFIL = { campos_nt009_simples: true, perfil_simples: "anexo3_sem_fator_r" };
const CASOS = JSON.parse(fs.readFileSync(path.join(__dirname, "casos-homologacao-emissor-proprio.json"), "utf8"));
const doCaso = (id: string): string => {
  const c = CASOS.casos.find((x: { id: string }) => x.id === id);
  return prepararXml(c.xml, {
    cnpj: "12345678000195", cLocEmi: "3503208", agora: 1798000000000,
    perfil: c.so_nt009 ? PERFIS_NT009.anexo3_sem_fator_r : undefined,
  });
};

const montar = (c: NFSeNacionalCorpo, extra: object = {}) => montarDpsXml({ ...c, ...extra } as never);

const VARIACOES: [string, () => string][] = [
  ["Simples, tomador PF", () => montar(corpo())],
  ["Simples, tomador PJ com endereço e e-mail", () => montar(corpo({ documento: "12.345.678/0001-95", endereco: true, email: true }))],
  ["sem tomador", () => montar(corpo({ documento: null }))],
  ["não optante, com endereço", () => montar(corpo({ simples: false, endereco: true }))],
  ["não optante, sem tomador", () => montar(corpo({ simples: false, documento: null }))],
  ["trava NT 009 ligada", () => montar(corpo({ endereco: true, email: true }), PERFIL)],
  ["trava NT 009 ligada, sem tomador, fora do município", () => montar({ ...corpo({ documento: null }), codigo_municipio_prestacao: 3550308 }, PERFIL)],
  ["produção com a trava do finNFSe ligada", () => montar(corpo(), { tp_ambiente: 1, fin_nfse_em_producao: true })],
  ["caso H2", () => doCaso("H2")],
  ["caso H3", () => doCaso("H3")],
  ["caso H6", () => doCaso("H6")],
];

const infDe = (xml: string): No => (lerXml(xml) as No).filhos.find((f) => f.nome === "infDPS")!;
const conferir = (inf: No): string[] => conferirLeiaute(inf);

/** Cada grupo (nó com filhos) da árvore, pelo caminho a partir do infDPS. */
function grupos(no: No, caminho = "infDPS", saida: [string, No][] = []): [string, No][] {
  saida.push([caminho, no]);
  for (const f of no.filhos) {
    if (f.filhos.length) grupos(f, caminho === "infDPS" ? f.nome : `${caminho}/${f.nome}`, saida);
  }
  return saida;
}

describe.each(VARIACOES)("DPS × leiaute do XSD: %s", (_nome, gerar) => {
  it("grupo, ordem e obrigatoriedade batem", () => {
    const xml = gerar();
    expect(conferir(infDe(xml))).toEqual([]);
    expect(validarDps(xml, { permitirProducao: true })).toEqual([]);
    // Todo grupo emitido está no leiaute gravado (senão ele não seria conferido).
    for (const [caminho] of grupos(infDe(xml))) expect(Object.keys(LEIAUTE_DPS.grupos)).toContain(caminho);
  });

  it("trocar QUALQUER par de irmãos vizinhos reprova", () => {
    const inf = infDe(gerar());
    let trocas = 0;
    for (const [caminho, no] of grupos(inf)) {
      for (let i = 0; i + 1 < no.filhos.length; i++) {
        const original = [...no.filhos];
        [no.filhos[i], no.filhos[i + 1]] = [original[i + 1]!, original[i]!];
        expect(conferir(inf), `${caminho}: ${original[i]!.nome} ↔ ${original[i + 1]!.nome}`).not.toEqual([]);
        no.filhos.splice(0, no.filhos.length, ...original);
        trocas++;
      }
    }
    expect(trocas).toBeGreaterThan(15);
  });
});

describe("o conferidor reprova os outros erros de estrutura", () => {
  const com = (mexer: (x: string) => string) => conferir(infDe(mexer(montar(corpo({ endereco: true })))));

  it("elemento obrigatório faltando", () => {
    expect(com((x) => x.replace("<regEspTrib>0</regEspTrib>", ""))).toContain("prest/regTrib: falta <regEspTrib>");
    expect(com((x) => x.replace(/<totTrib>.*<\/totTrib>/, ""))).toContain("valores/trib: falta <totTrib>");
    expect(com((x) => x.replace(/<CEP>\d+<\/CEP>/, ""))).toContain("toma/end/endNac: falta <CEP>");
  });

  it("elemento no grupo errado, repetido ou os dois lados de uma escolha", () => {
    expect(com((x) => x.replace("</prest>", "<cAtvSN>7</cAtvSN></prest>"))).toContain("prest: elemento <cAtvSN> fora do leiaute");
    expect(com((x) => x.replace("<nro>100</nro>", "<nro>100</nro><nro>100</nro>"))).toContain("toma/end: <nro> repetido");
    expect(com((x) => x.replace("<xNome>", "<CNPJ>12345678000195</CNPJ><xNome>"))).toContain("toma: só um entre <CNPJ> ou <CPF> ou <NIF> ou <cNaoNIF>");
  });
});

describe("listas de ordem escritas à mão × XSD", () => {
  it("ORDEM_INF_DPS do script e da autocorreção são a sequência do esquema", () => {
    const oficial = ordemDoGrupo("infDPS", { release4: false });
    expect(ORDEM_DO_SCRIPT).toEqual(oficial);
    expect([...ORDEM_DA_AUTOCORRECAO]).toEqual(oficial);
  });

  it("os campos da Release 4 ficam à parte e não estão no XSD publicado", () => {
    expect(ordemDoGrupo("prest/regTrib", { release4: false })).toEqual(["opSimpNac", "regApTribSN", "regEspTrib"]);
    expect(ordemDoGrupo("prest/regTrib")).toEqual(["opSimpNac", "regApTribSN", "regApIBSCBSSN", "regEspTrib"]);
    expect(ordemDoGrupo("serv/cServ")).toEqual(["cTribNac", "cTribMun", "cNBS", "cAtvSN", "cIntContrib", "xDescServ"]);
    expect(LEIAUTE_DPS.origem.sha256Zip).toMatch(/^[0-9a-f]{64}$/);
  });
});

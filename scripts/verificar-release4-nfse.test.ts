// Testes do verificador da Release 4. Sem rede: XSD e .zip inventados aqui.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { LEIAUTE_DPS } from "./conferir-leiaute-dps.mjs";
// @ts-expect-error — .mjs standalone, sem tipos
import { analisarEsquema, veredito, pacotesDeEsquema, textosDoZip } from "./verificar-release4-nfse.mjs";

function zipDe(arquivos: Record<string, string>) {
  const locais: Buffer[] = [];
  const indices: Buffer[] = [];
  let posicao = 0;
  for (const [nome, texto] of Object.entries(arquivos)) {
    const dados = deflateRawSync(Buffer.from(texto));
    const local = Buffer.alloc(30);
    local.write("PK\x03\x04", 0, "latin1");
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(nome.length, 26);
    const indice = Buffer.alloc(46);
    indice.write("PK\x01\x02", 0, "latin1");
    indice.writeUInt16LE(8, 10);
    indice.writeUInt32LE(dados.length, 20);
    indice.writeUInt16LE(nome.length, 28);
    indice.writeUInt32LE(posicao, 42);
    locais.push(local, Buffer.from(nome), dados);
    indices.push(indice, Buffer.from(nome));
    posicao += 30 + nome.length + dados.length;
  }
  const fim = Buffer.alloc(22);
  fim.write("PK\x05\x06", 0, "latin1");
  fim.writeUInt16LE(Object.keys(arquivos).length, 10);
  fim.writeUInt32LE(posicao, 16);
  return Buffer.concat([...locais, ...indices, fim]);
}

type Particula = { nome?: string; min: number; max: number | null; escolha?: Particula[] };
type Grupo = { tipo: string; particulas: Particula[] };

// XSD de mentira, montado do nosso leiaute guardado (o oficial não vem pro repositório).
function esquema({
  campos = false,
  codigos = ["7", "8"],
  mexer = (() => {}) as (g: Record<string, Grupo>) => void,
  versao = "1.02",
} = {}) {
  const grupos: Record<string, Grupo> = structuredClone(LEIAUTE_DPS.grupos);
  const entra = (g: string, depois: string, nome: string) => {
    const l = grupos[g].particulas;
    l.splice(l.findIndex((p) => p.nome === depois) + 1, 0, { nome, min: 0, max: 1 });
  };
  if (campos) {
    entra("prest/regTrib", "regApTribSN", "regApIBSCBSSN");
    entra("serv/cServ", "cNBS", "cAtvSN");
  }
  mexer(grupos);
  const tipos: Record<string, string> = { cAtvSN: "TSAtv", regApIBSCBSSN: "TSReg" };
  const el = (g: string, p: Particula): string => {
    const occ = `minOccurs="${p.min}" maxOccurs="${p.max ?? "unbounded"}"`;
    if (p.escolha) return `<xs:choice ${occ}>${p.escolha.map((e) => el(g, e)).join("")}</xs:choice>`;
    const filho = g === "infDPS" ? p.nome! : `${g}/${p.nome}`;
    const tipo = grupos[filho]?.tipo ?? tipos[p.nome!] ?? "xs:string";
    // Como o XSD oficial faz às vezes: minOccurs antes do name.
    return tipos[p.nome!] ? `<xs:element ${occ} name="${p.nome}" type="${tipo}"/>` : `<xs:element name="${p.nome}" type="${tipo}" ${occ}/>`;
  };
  const xs = (corpo: string) => `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">${corpo}</xs:schema>`;
  const complexos = new Map(
    Object.entries(grupos).map(([g, d]) => [
      d.tipo,
      `<xs:complexType name="${d.tipo}"><xs:sequence>${d.particulas.map((p) => el(g, p)).join("")}</xs:sequence></xs:complexType>`,
    ]),
  );
  const simples = (nome: string, facetas: string) =>
    `<xs:simpleType name="${nome}"><xs:annotation><xs:documentation>x</xs:documentation></xs:annotation><xs:restriction base="xs:string">${facetas}</xs:restriction></xs:simpleType>`;
  const lista = (v: string[]) => v.map((x) => `<xs:enumeration value="${x}"/>`).join("");
  return {
    "1.02/DPS_v1.02.xsd": xs(
      `<xs:include schemaLocation="tiposComplexos_v1.02.xsd"/><xs:element name="DPS" type="TCDPS"/>`,
    ),
    "1.02/tiposComplexos_v1.02.xsd": xs(
      `<xs:include schemaLocation="tiposSimples_v1.02.xsd"/><xs:complexType name="TCDPS"><xs:sequence>` +
        `<xs:element name="infDPS" type="${grupos.infDPS.tipo}"/></xs:sequence>` +
        `<xs:attribute name="versao" type="TVer" use="required"/></xs:complexType>${[...complexos.values()].join("")}`,
    ),
    "1.02/tiposSimples_v1.02.xsd": xs(
      simples("TVer", `<xs:pattern value="${versao.replace(".", "\\.")}"/>`) +
        simples("TSAtv", lista(codigos)) +
        simples("TSReg", `<xs:pattern value="[123]"/>`),
    ),
  };
}

const julgar = (opcoes?: Parameters<typeof esquema>[0]) => veredito([analisarEsquema(esquema(opcoes))]);

// O comando de verdade, com o portal trocado por respostas de mentira.
function rodarComando(arquivos: Record<string, string> | null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r4-"));
  const zip = arquivos ? zipDe(arquivos).toString("base64") : "";
  const portal = path.join(dir, "portal.cjs");
  fs.writeFileSync(
    portal,
    `globalThis.fetch = async (url) => new Response(url.endsWith(".zip/@@download/file")
      ? Buffer.from("${zip}", "base64")
      : JSON.stringify({ a: "https://www.gov.br/nfse/x/esquemas-xsd-20261208.zip" }));`,
  );
  const script = path.join(__dirname, "verificar-release4-nfse.mjs");
  const r = spawnSync("node", ["--require", portal, script], { env: { PATH: process.env.PATH ?? "" }, encoding: "utf8" });
  fs.rmSync(dir, { recursive: true });
  return r;
}

describe("o comando sai com o código do veredito", () => {
  it.each([
    [0, esquema({ campos: true })],
    [2, esquema()],
    [3, esquema({ campos: true, codigos: ["07"] })],
  ])("código %i", (codigo, arquivos) => {
    expect(rodarComando(arquivos).status).toBe(codigo);
  });

  it("código 1 quando não dá pra saber", () => {
    const r = rodarComando(null);
    expect(r.stderr).toMatch(/Não deu pra saber/);
    expect(r.status).toBe(1);
  });
});

describe("verificador da Release 4 da NFS-e", () => {
  it("abre o .zip", () => {
    const arquivos = textosDoZip(zipDe({ "1.02/x.xsd": "<a/>" }));
    expect(arquivos["1.02/x.xsd"]).toBe("<a/>");
  });

  it("esquema de hoje (sem os campos): ainda não saiu, código 2", () => {
    expect(julgar()).toMatchObject({ codigo: 2 });
    expect(julgar().texto).toMatch(/ainda não saiu/i);
  });

  it("saiu igual ao nosso, com \"7\": pode rodar o H6, código 0, e avisa que servidor é outra coisa", () => {
    const v = julgar({ campos: true });
    expect(v.texto).toMatch(/pode rodar o H6/);
    expect(v.texto).toMatch(/servidor/);
    expect(v.codigo).toBe(0);
  });

  it("pacote de versão antiga, que o portal deixa na página, não entra no veredito", () => {
    const vigente = analisarEsquema(esquema(), "esquemas-20261208.zip");
    const velho = {
      ...analisarEsquema(esquema({ versao: "1.01" }), "esquemas-20261124.zip"),
      versaoDoNome: "1.01",
    };
    expect(veredito([vigente, velho]).codigo).toBe(2);
    expect(veredito([velho, analisarEsquema(esquema({ campos: true }), "esquemas-20261208.zip")]).codigo).toBe(0);
    // mesma versão: vale o pacote de data mais nova
    const antes = analisarEsquema(esquema({ campos: true, codigos: ["07"] }), "esquemas-20261124.zip");
    expect(veredito([antes, analisarEsquema(esquema({ campos: true }), "esquemas-20261208.zip")]).codigo).toBe(0);
  });

  it("saiu com \"07\": NÃO rode, diz onde mudar", () => {
    const v = julgar({ campos: true, codigos: ["07", "08"] });
    expect(v.codigo).toBe(3);
    expect(v.texto).toMatch(/NÃO rode/);
    expect(v.texto).toMatch(/cAtvSN não aceita "7".*07, 08.*PERFIS_SIMPLES/s);
  });

  it("saiu com a ordem trocada em regTrib e em cServ: NÃO rode", () => {
    const v = julgar({
      campos: true,
      mexer: (g) => {
        for (const [grupo, nome] of [["prest/regTrib", "regApIBSCBSSN"], ["serv/cServ", "cAtvSN"]]) {
          const l = g[grupo].particulas;
          l.push(...l.splice(l.findIndex((p) => p.nome === nome), 1));
        }
      },
    });
    expect(v.codigo).toBe(3);
    expect(v.texto).toMatch(/prest\/regTrib: ordem diferente/);
    expect(v.texto).toMatch(/serv\/cServ: ordem diferente/);
  });

  it("apareceu outro campo obrigatório: NÃO rode", () => {
    const v = julgar({ campos: true, mexer: (g) => g.serv.particulas.push({ nome: "cNovo", min: 1, max: 1 }) });
    expect(v.codigo).toBe(3);
    expect(v.texto).toMatch(/serv: campo obrigatório novo: cNovo/);
  });

  it("campo novo opcional não atrapalha", () => {
    expect(julgar({ campos: true, mexer: (g) => g.serv.particulas.push({ nome: "cNovo", min: 0, max: 1 }) }).codigo).toBe(0);
  });

  it("só um dos dois campos, ou campo nosso que sumiu: NÃO rode", () => {
    const um = julgar({
      campos: true,
      mexer: (g) => (g["serv/cServ"].particulas = g["serv/cServ"].particulas.filter((p) => p.nome !== "cAtvSN")),
    });
    expect(um.texto).toMatch(/só um dos dois/);
    const soUm = esquema({
      campos: true,
      mexer: (g) => (g["serv/cServ"].particulas = g["serv/cServ"].particulas.filter((p) => p.nome !== "cAtvSN")),
    });
    expect(analisarEsquema(soUm).tem).toBe(false);
    const sumiu = julgar({
      campos: true,
      mexer: (g) => (g.infDPS.particulas = g.infDPS.particulas.filter((p) => p.nome !== "finNFSe")),
    });
    expect(sumiu.codigo).toBe(3);
    expect(sumiu.texto).toMatch(/infDPS: sumiu finNFSe/);
  });

  it("o esquema não aceita mais a versão 1.02: NÃO rode, mesmo sem os campos", () => {
    const v = julgar({ versao: "1.03" });
    expect(v.codigo).toBe(3);
    expect(v.texto).toMatch(/versao="1\.02".*aceita: 1\\\.03.*VERSAO_DPS/s);
  });

  it("um pacote antigo sem os campos não esconde o novo que tem", () => {
    const v = veredito([analisarEsquema(esquema()), analisarEsquema(esquema({ campos: true }))]);
    expect(v.codigo).toBe(0);
  });

  it("acha os pacotes de esquema na página, sem repetir e sem pegar outro arquivo", () => {
    const base = "https://www.gov.br/nfse/pt-br/x/";
    expect(
      pacotesDeEsquema({ a: `${base}esquemas-xsd-1.zip/@@download/file`, b: [`${base}esquemas-xsd-1.zip`, `${base}anexo.xlsx`] }),
    ).toEqual([`${base}esquemas-xsd-1.zip`]);
  });

  it("arquivo que não é .zip dá erro, nunca vira 'ainda não saiu'", () => {
    expect(() => textosDoZip(Buffer.from("<html>erro</html>"))).toThrow(/não é um \.zip/);
  });
});

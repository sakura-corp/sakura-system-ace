// Testes do validador de estrutura e do --dry-run do roteiro de homologação.
// Tudo com dados inventados; nenhuma rede.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PERFIS_SIMPLES } from "../src/lib/emissorProprio";
// @ts-expect-error — .mjs standalone, sem tipos
import { PERFIS_NT009, conferirCamposNt009, lerOpcaoNt009, prepararXml, rodarDryRun } from "./rodar-homologacao-emissor-proprio.mjs";
// @ts-expect-error — .mjs standalone, sem tipos
import { validarDps, validarNfce, lerXml } from "./validar-xml-emissor-proprio.mjs";

const CASOS = JSON.parse(fs.readFileSync(path.join(__dirname, "casos-homologacao-emissor-proprio.json"), "utf8"));
const caso = (id: string) => CASOS.casos.find((c: { id: string }) => c.id === id);
const preparar = (id: string, mexer: (xml: string) => string = (x) => x) =>
  prepararXml(mexer(caso(id).xml), {
    cnpj: "12345678000195", cLocEmi: "3503208", ie: "123456789012", agora: 1798000000000,
    perfil: caso(id).so_nt009 ? PERFIS_NT009.anexo3_sem_fator_r : undefined,
  });

describe("validador de DPS — o que a NT 009 e a homologação já provaram", () => {
  it("H2 e H3 como estão passam", () => {
    expect(validarDps(preparar("H2"))).toEqual([]);
    expect(validarDps(preparar("H3"))).toEqual([]);
  });

  it("sem indDest (NT 009) reprova", () => {
    expect(validarDps(preparar("H2", (x) => x.replace("<indDest>0</indDest>", "")))).toContain("infDPS: falta <indDest>");
  });

  it("indDest no lugar antigo (depois do serviço) reprova por ordem", () => {
    const p = validarDps(preparar("H2", (x) => x.replace("<indDest>0</indDest>", "").replace("</serv>", "</serv><indDest>0</indDest>")));
    expect(p).toContain("infDPS: <indDest> fora de ordem");
  });

  it("sem finNFSe na Produção Restrita reprova", () => {
    expect(validarDps(preparar("H2", (x) => x.replace("<finNFSe>0</finNFSe>", "")))).toContain(
      "finNFSe ausente ou diferente de 0 na Produção Restrita",
    );
  });

  it("tpAmb 1 (produção) reprova: o dry-run nunca aceita produção", () => {
    expect(validarDps(preparar("H2", (x) => x.replace("<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>"))).join()).toMatch(/tpAmb=1/);
  });

  it("versão 1.01, grupo de valores do IBS/CBS, Id errado e marcador sobrando reprovam", () => {
    expect(validarDps(preparar("H2", (x) => x.replace('versao="1.02"', 'versao="1.01"'))).join()).toMatch(/1\.01/);
    expect(
      validarDps(preparar("H2", (x) => x.replace("</trib></valores></IBSCBS>", "</trib><gIBSCBS/></valores></IBSCBS>"))).join(),
    ).toMatch(/E1235/);
    expect(validarDps(preparar("H2", (x) => x.replace("<serie>1</serie>", "<serie>2</serie>"))).join()).toMatch(/Id do infDPS/);
    expect(validarDps(preparar("H2", (x) => x.replace("<xNome>", "<xNome>{{X}}"))).join()).toMatch(/marcador/);
  });

  it("campos novos do Simples: H6 passa; fora de ordem reprova", () => {
    expect(validarDps(preparar("H6"))).toEqual([]);
    const p = validarDps(preparar("H6", (x) => x.replace("<regApIBSCBSSN>{{REG_AP_IBSCBS_SN}}</regApIBSCBSSN>", "").replace("<regEspTrib>", "<regApIBSCBSSN>1</regApIBSCBSSN><regEspTrib>")));
    expect(p.join()).toMatch(/regTrib: <regEspTrib> fora de ordem/);
  });

  it("XML malformado reprova com a razão", () => {
    expect(validarDps("<DPS><infDPS></DPS>")[0]).toMatch(/malformado/);
    expect(() => lerXml("<a><b></a>")).toThrow();
  });
});

describe("validador de NFC-e", () => {
  it("H1 como está passa", () => {
    expect(validarNfce(preparar("H1"))).toEqual([]);
  });

  it("chave/DV adulterados, nNF com zero à esquerda, grupo de ICMS trocado e pagamento que não fecha reprovam", () => {
    expect(validarNfce(preparar("H1", (x) => x.replace("<cDV>{{CDV}}</cDV>", "<cDV>9</cDV>"))).join()).toMatch(/cDV/);
    expect(validarNfce(preparar("H1", (x) => x.replace("<nNF>{{NNF}}</nNF>", "<nNF>0123</nNF>"))).join()).toMatch(/nNF/);
    expect(validarNfce(preparar("H1", (x) => x.replaceAll("ICMSSN500", "ICMSSN102"))).join()).toMatch(/grupo de ICMS/);
    expect(validarNfce(preparar("H1", (x) => x.replace("<vPag>10.00</vPag>", "<vPag>9.00</vPag>"))).join()).toMatch(/pagamentos/);
  });
});

describe("--dry-run", () => {
  it("valida H1–H3 e não roda H4/H5; passa sem variável de ambiente", () => {
    const r = rodarDryRun(CASOS, []);
    expect(r.map((x: { casoId: string; status: string }) => `${x.casoId}:${x.status}`)).toEqual([
      "H1:validado", "H2:validado", "H3:validado", "H4:nao-rodou", "H5:nao-rodou", "H6:validado", "H7:nao-rodou",
    ]);
  });

  it("pelo comando: sai 0 com os casos do repositório e 1 quando um caso perde o indDest", () => {
    const script = path.join(__dirname, "rodar-homologacao-emissor-proprio.mjs");
    const env = { PATH: process.env.PATH ?? "" }; // sem SSACE_*: prova que não precisa de nada
    const bom = spawnSync("node", [script, "--dry-run"], { env, encoding: "utf8" });
    expect(bom.status).toBe(0);
    expect(bom.stdout).toContain("XML validado (dry-run)");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dry-"));
    const ruim = JSON.parse(JSON.stringify(CASOS));
    ruim.casos[1].xml = ruim.casos[1].xml.replace("<indDest>0</indDest>", "");
    const arquivo = path.join(dir, "casos.json");
    fs.writeFileSync(arquivo, JSON.stringify(ruim));
    const mau = spawnSync("node", [script, "--dry-run", `--casos=${arquivo}`], { env, encoding: "utf8" });
    expect(mau.status).toBe(1);
    expect(mau.stdout).toContain("falta <indDest>");
    fs.rmSync(dir, { recursive: true });
  });
});

describe("H6 emitível em homologação: --com-campos-nt009 --perfil=", () => {
  it("os perfis do script não se afastam dos do código", () => {
    for (const [nome, p] of Object.entries(PERFIS_SIMPLES)) {
      expect(PERFIS_NT009[nome]).toMatchObject({ regApIBSCBSSN: p.regApIBSCBSSN, cAtvSN: p.cAtvSN });
    }
  });

  it("sem a opção nada liga; com a opção exige perfil explícito e conhecido", () => {
    expect(lerOpcaoNt009([], CASOS)).toEqual({ ligado: false });
    expect(() => lerOpcaoNt009(["--com-campos-nt009"], CASOS)).toThrow(/exige --perfil/);
    expect(() => lerOpcaoNt009(["--com-campos-nt009", "--perfil=outro"], CASOS)).toThrow(/desconhecido/);
    expect(lerOpcaoNt009(["--com-campos-nt009", "--perfil=anexo3_sem_fator_r"], CASOS)).toMatchObject({ ligado: true });
  });

  it("recusa se algum caso da NT 009 não estiver em tpAmb 2 (produção): não envia nada", () => {
    const prod = JSON.parse(JSON.stringify(CASOS));
    prod.casos.find((c: { id: string }) => c.id === "H6").xml = caso("H6").xml.replace("<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>");
    expect(() => lerOpcaoNt009(["--com-campos-nt009", "--perfil=anexo3_sem_fator_r"], prod)).toThrow(/tpAmb 2/);
  });

  it("o XML do H6 que seria enviado leva regApIBSCBSSN=1, cAtvSN=7 e cIndOp; sem perfil sobra marcador", () => {
    const xml = preparar("H6");
    expect(xml).toContain("<regApIBSCBSSN>1</regApIBSCBSSN>");
    expect(xml).toContain("<cAtvSN>7</cAtvSN>");
    expect(conferirCamposNt009(xml)).toEqual([]);
    expect(conferirCamposNt009(preparar("H2"))).toEqual(["regApIBSCBSSN", "cAtvSN"]);
    expect(validarDps(prepararXml(caso("H6").xml, { cnpj: "12345678000195" })).join()).toMatch(/marcador/);
  });

  it("pelo comando: opção sem perfil sai com erro antes de qualquer rede", () => {
    const script = path.join(__dirname, "rodar-homologacao-emissor-proprio.mjs");
    const r = spawnSync("node", [script, "--dry-run", "--com-campos-nt009"], { env: { PATH: process.env.PATH ?? "" }, encoding: "utf8" });
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toContain("exige --perfil");
  });
});

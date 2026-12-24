// Testes do validador de estrutura e do --dry-run do roteiro de homologação.
// Tudo com dados inventados; nenhuma rede.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PERFIS_SIMPLES, cIndOpPorLocalDaPrestacao } from "../src/lib/emissorProprio";
// @ts-expect-error — .mjs standalone, sem tipos
import { PERFIS_NT009, cIndOpPorLocal, conferirCamposNt009, gerarXmlsParaContador, lerOpcaoNt009, prepararXml, rodarDryRun } from "./rodar-homologacao-emissor-proprio.mjs";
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

  it("sem o grupo IBSCBS reprova (o XSD aceita; a DPS regular não)", () => {
    const sem = preparar("H2", (x) => x.replace(/<IBSCBS>.*<\/IBSCBS>/, ""));
    expect(validarDps(sem)).toContain("infDPS: falta <IBSCBS>");
  });

  it("sem finNFSe reprova também em produção: o XSD de produção exige o campo", () => {
    const prod = preparar("H2", (x) => x.replace("<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>").replace("<finNFSe>0</finNFSe>", ""));
    expect(validarDps(prod, { permitirProducao: true })).toContain("infDPS: falta <finNFSe>");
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
    // A ordem antiga (fim do grupo), que o H6 mandou em 24/12/2026, tem que reprovar.
    const reg = "<regApIBSCBSSN>{{REG_AP_IBSCBS_SN}}</regApIBSCBSSN>";
    const regNoFim = validarDps(preparar("H6", (x) => x.replace(reg, "").replace("</regTrib>", `${reg}</regTrib>`)));
    expect(regNoFim.join()).toMatch(/regTrib: <\w+> fora de ordem/);
    const atv = "<cAtvSN>{{C_ATV_SN}}</cAtvSN>";
    const atvNoFim = validarDps(preparar("H6", (x) => x.replace(atv, "").replace("</cServ>", `${atv}</cServ>`)));
    expect(atvNoFim.join()).toMatch(/cServ: <\w+> fora de ordem/);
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
    // O cNF é sorteado, então o DV certo muda: troca por outro dígito qualquer.
    const dvErrado = preparar("H1").replace(/<cDV>(\d)/, (_: string, dv: string) => `<cDV>${(Number(dv) + 1) % 10}`);
    expect(validarNfce(dvErrado).join()).toMatch(/cDV/);
    expect(validarNfce(preparar("H1", (x) => x.replace("<nNF>{{NNF}}</nNF>", "<nNF>0123</nNF>"))).join()).toMatch(/nNF/);
    expect(validarNfce(preparar("H1", (x) => x.replaceAll("ICMSSN500", "ICMSSN102"))).join()).toMatch(/grupo de ICMS/);
    expect(validarNfce(preparar("H1", (x) => x.replace("<vPag>10.00</vPag>", "<vPag>9.00</vPag>"))).join()).toMatch(/pagamentos/);
  });
});

describe("--dry-run", () => {
  it("valida as emissões (H, P e S) e não roda consulta/cancelamento; passa sem variável de ambiente", () => {
    const r = rodarDryRun(CASOS, []);
    expect(r.map((x: { casoId: string; status: string }) => `${x.casoId}:${x.status}`)).toEqual([
      "H1:validado", "H2:validado", "H3:validado", "H4:nao-rodou", "H5:nao-rodou", "H6:validado", "H7:nao-rodou",
      "P1:validado", "P2:validado", "P3:validado", "P4:validado", "P5:nao-rodou", "P6:nao-rodou",
      "S1:validado", "S2:validado",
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

describe("--so-gerar: XML de homologação pro contador, sem enviar nada", () => {
  const script = path.join(__dirname, "rodar-homologacao-emissor-proprio.mjs");

  it("a regra do cIndOp do script é a mesma do código", () => {
    for (const [a, b] of [[3503208, 3503208], [3503208, 3550308], ["3503208", 3503208]] as const) {
      expect(cIndOpPorLocal(a, b)).toBe(cIndOpPorLocalDaPrestacao(a, b));
    }
  });

  it("gera os 2 arquivos (050101 dentro, 050102 fora), com perfil, sem marcador e sem dado real", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gerar-"));
    const saidas = gerarXmlsParaContador(CASOS, { perfilNome: "anexo3_sem_fator_r", pasta: dir });
    expect(saidas.map((x: { cIndOp: string }) => x.cIndOp)).toEqual(["050101", "050102"]);
    for (const { arquivo, cIndOp } of saidas) {
      const xml = fs.readFileSync(arquivo, "utf8");
      expect(path.basename(arquivo)).toContain(`cIndOp-${cIndOp}`);
      expect(xml).toContain("<tpAmb>2</tpAmb>");
      expect(xml).toContain("<regApIBSCBSSN>1</regApIBSCBSSN>");
      expect(xml).toContain("<cAtvSN>7</cAtvSN>");
      expect(xml).toContain(`<cIndOp>${cIndOp}</cIndOp>`);
      expect(xml).not.toContain("{{");
      expect(xml).toContain("<CNPJ>12345678000195</CNPJ>"); // CNPJ de exemplo, não de loja
      expect(validarDps(xml)).toEqual([]);
    }
    fs.rmSync(dir, { recursive: true });
  });

  it("recusa perfil desconhecido e caso fora de tpAmb 2", () => {
    expect(() => gerarXmlsParaContador(CASOS, { perfilNome: "outro", pasta: os.tmpdir() })).toThrow(/desconhecido/);
    const prod = JSON.parse(JSON.stringify(CASOS));
    prod.casos.find((c: { id: string }) => c.id === "H6").xml = caso("H6").xml.replace("<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>");
    expect(() => gerarXmlsParaContador(prod, { perfilNome: "anexo3_sem_fator_r", pasta: os.tmpdir() })).toThrow(/tpAmb 2/);
  });

  it("pelo comando: gera os arquivos com toda conexão proibida (qualquer tentativa de rede derruba o processo)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "semrede-"));
    const bloqueio = path.join(dir, "sem-rede.cjs");
    fs.writeFileSync(
      bloqueio,
      [
        'const boom = () => { process.stderr.write("TENTOU ABRIR CONEXAO\\n"); process.exit(97); };',
        'require("net").Socket.prototype.connect = boom;',
        'require("dns").lookup = boom; require("dns").resolve = boom;',
        'globalThis.fetch = boom;',
        'require("https").request = boom; require("http").request = boom;',
      ].join("\n"),
    );
    const saida = path.join(dir, "saida");
    const r = spawnSync("node", ["--require", bloqueio, script, "--so-gerar", "--perfil=anexo3_sem_fator_r", `--saida=${saida}`], {
      env: { PATH: process.env.PATH ?? "" },
      encoding: "utf8",
    });
    expect(r.stderr).not.toContain("TENTOU");
    expect(r.status).toBe(0);
    expect(fs.readdirSync(saida)).toHaveLength(2);
    // Prova que o bloqueio funciona: o mesmo stub derruba uma tentativa de conexão.
    const sonda = spawnSync("node", ["--require", bloqueio, "-e", 'fetch("https://exemplo.invalid")'], { encoding: "utf8" });
    expect(sonda.status).toBe(97);
    fs.rmSync(dir, { recursive: true });
  });

  it("sem --perfil o comando recusa e não grava nada", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "semperfil-"));
    const r = spawnSync("node", [script, "--so-gerar", `--saida=${path.join(dir, "x")}`], { env: { PATH: process.env.PATH ?? "" }, encoding: "utf8" });
    expect(r.status).not.toBe(0);
    expect(fs.existsSync(path.join(dir, "x"))).toBe(false);
    fs.rmSync(dir, { recursive: true });
  });
});

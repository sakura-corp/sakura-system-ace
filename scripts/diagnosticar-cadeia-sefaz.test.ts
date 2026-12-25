// O veredito do diagnóstico da conexão com a SEFAZ (24/12/2026). Da nuvem, um
// intermediário de rede troca o certificado do servidor e a conexão "fecha" sem
// nunca ter chegado na SEFAZ: isso não pode virar "pode rodar o H1".

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
// @ts-expect-error — .mjs standalone, sem tipos
import { chamadoDireto, medir, principal, veredito } from "./diagnosticar-cadeia-sefaz.mjs";

const fecha = { ok: true };
const cadeia = { ok: false, erro: "unable to get local issuer certificate (UNABLE_TO_GET_ISSUER_CERT_LOCALLY)" };
const semRede = { ok: false, erro: "getaddrinfo ENOTFOUND (ENOTFOUND)" };

describe("veredito da conexão com a SEFAZ-SP", () => {
  it("só libera o H1 quando a cadeia fecha usando SÓ a raiz da ICP-Brasil", () => {
    const r = veredito({ leitura: fecha, sem: cadeia, com: fecha, soIcp: fecha });
    expect(r.codigo).toBe(0);
    expect(r.texto).toContain("Pode rodar o H1");
  });

  it("intermediário no meio (nuvem, antivírus): fecha com e sem a raiz, mas não com ela sozinha: não libera", () => {
    const r = veredito({ leitura: fecha, sem: fecha, com: fecha, soIcp: cadeia });
    expect(r.codigo).toBe(2);
    expect(r.texto).not.toContain("Pode rodar o H1");
    expect(r.texto).toContain("não prova");
  });

  it("a conferência só com a raiz caiu por rede: também não libera", () => {
    const r = veredito({ leitura: fecha, sem: cadeia, com: fecha, soIcp: semRede });
    expect(r.codigo).toBe(1);
    expect(r.texto).not.toContain("Pode rodar o H1");
    expect(r.texto).toContain("tente de novo");
  });

  it("sem rede nenhuma não culpa o certificado", () => {
    const r = veredito({ leitura: semRede, sem: semRede, com: semRede, soIcp: semRede });
    expect(r.codigo).toBe(1);
    expect(r.texto).toContain("a conexão não se completou");
  });

  // Antivírus no Windows: o Node não lê as autoridades do Windows e recusa as três.
  it.each([
    "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "CERT_HAS_EXPIRED",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "INVALID_CA",
    "INVALID_PURPOSE",
    "HOSTNAME_MISMATCH",
  ])("recusa de certificado %s: manda parar, sem culpar a internet nem só a raiz", (codigo) => {
    const recusou = { ok: false, erro: `recusado (${codigo})` };
    const r = veredito({ leitura: fecha, sem: recusou, com: recusou, soIcp: recusou });
    expect(r.codigo).toBe(1);
    expect(r.texto).toContain("não rode o H1");
    expect(r.texto).toContain("intermediário");
    expect(r.texto).not.toContain("internet");
    expect(veredito({ leitura: fecha, sem: fecha, com: fecha, soIcp: recusou }).codigo).toBe(2);
  });

  it.each(["ETIMEDOUT", "EHOSTUNREACH", "EPIPE", "ECONNABORTED", "ECONNRESET", "sem código"])(
    "queda %s nunca culpa o certificado nem libera, em todas ou no meio",
    (codigo) => {
      const caiu = { ok: false, erro: `falhou (${codigo})` };
      expect(veredito({ leitura: caiu, sem: caiu, com: caiu, soIcp: caiu }).texto).toContain("a conexão não se completou");
      for (const r of [
        veredito({ leitura: fecha, sem: cadeia, com: caiu, soIcp: caiu }),
        veredito({ leitura: fecha, sem: cadeia, com: caiu, soIcp: fecha }),
        veredito({ leitura: fecha, sem: fecha, com: fecha, soIcp: caiu }),
      ]) {
        expect(r.codigo).toBe(1);
        expect(r.texto).toContain("tente de novo antes do H1");
      }
    },
  );

  it("reconhece a chamada direta também por atalho de pasta, e não a importação", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atalho é ç "));
    try {
      const atalho = path.join(dir, "scripts");
      fs.symlinkSync(__dirname, atalho, "junction");
      expect(chamadoDireto(path.join(atalho, "diagnosticar-cadeia-sefaz.mjs"))).toBe(true);
      expect(chamadoDireto(path.join(__dirname, "diagnosticar-cadeia-sefaz.mjs"))).toBe(true);
      expect(chamadoDireto(__filename)).toBe(false);
      expect(chamadoDireto(undefined)).toBe(false);
      expect(chamadoDireto("quem-chama")).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it("importar o arquivo não abre conexão nem imprime nada", () => {
    const arquivo = path.join(__dirname, "diagnosticar-cadeia-sefaz.mjs");
    const codigo = `await import(${JSON.stringify(pathToFileURL(arquivo).href)})`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", codigo, "quem-chama"], {
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });
});

const temOpenssl = spawnSync("openssl", ["version"]).status === 0;

describe.skipIf(!temOpenssl)("contra um servidor de verdade em 127.0.0.1, com certificados inventados", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "intermediario-"));
  const ler = (nome: string) => fs.readFileSync(path.join(dir, nome), "utf8");
  let servidor: tls.Server;
  let alvo: { host: string; port: number; servername: string };

  beforeAll(async () => {
    // "responde" é quem atende a conexão; "outra" é uma autoridade que não tem nada com ele.
    for (const nome of ["responde", "outra"]) {
      const r = spawnSync("openssl", [
        ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=${nome}.exemplo`],
        ...["-addext", `subjectAltName=DNS:${nome}.exemplo`],
        ...["-keyout", path.join(dir, `${nome}.key`), "-out", path.join(dir, `${nome}.pem`)],
      ]);
      if (r.status !== 0) throw new Error(String(r.stderr));
    }
    servidor = tls.createServer({ key: ler("responde.key"), cert: ler("responde.pem") }, (s) => s.on("error", () => {}));
    servidor.on("tlsClientError", () => {});
    await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
    alvo = { host: "127.0.0.1", port: (servidor.address() as AddressInfo).port, servername: "responde.exemplo" };
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await new Promise((ok) => servidor.close(ok));
    fs.rmSync(dir, { recursive: true });
  });

  it("o computador confia no intermediário e ainda desliga a conferência: não libera", async () => {
    vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
    const m = await medir(alvo, [ler("responde.pem"), ler("outra.pem")], ler("outra.pem"));
    expect([m.leitura.ok, m.sem.ok, m.com.ok, m.soIcp.ok]).toEqual([true, false, true, false]);
    expect(veredito(m).codigo).toBe(2);
  });

  it("quem responde vem da raiz esperada: libera", async () => {
    const m = await medir(alvo, [ler("responde.pem")], ler("responde.pem"));
    expect([m.leitura.ok, m.sem.ok, m.com.ok, m.soIcp.ok]).toEqual([true, false, true, true]);
    expect(veredito(m).codigo).toBe(0);
  });

  it("o programa imprime a cadeia, as três conferências e o veredito, e devolve o código", async () => {
    const linhas: string[] = [];
    vi.spyOn(console, "log").mockImplementation((t: string) => void linhas.push(t));
    expect(await principal(alvo, ler("responde.pem"))).toBe(0);
    expect(linhas.join("\n")).toContain("emitido por: responde.exemplo");
    expect(linhas.join("\n")).toContain("Só com a raiz da ICP-Brasil: fecha");
    expect(linhas.at(-1)).toContain("Pode rodar o H1");

    expect(await principal(alvo)).toBe(1); // com a raiz de verdade, este servidor inventado não passa
    expect(linhas.at(-1)).toContain("não rode o H1");
  });
});

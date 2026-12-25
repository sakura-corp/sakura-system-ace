// O veredito do diagnóstico da conexão com a SEFAZ (24/12/2026). Da nuvem, um
// intermediário de rede troca o certificado do servidor e a conexão "fecha" sem
// nunca ter chegado na SEFAZ: isso não pode virar "pode rodar o H1".

import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error — .mjs standalone, sem tipos
import { veredito } from "./diagnosticar-cadeia-sefaz.mjs";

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
    expect(r.texto).toContain("não cheguei no servidor");
  });

  it("a raiz não resolve: manda parar", () => {
    const r = veredito({ leitura: fecha, sem: cadeia, com: cadeia, soIcp: cadeia });
    expect(r.codigo).toBe(1);
    expect(r.texto).toContain("não rode o H1");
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

// A promessa deste teste em uma frase: o comando recusa o que não deve ir pro GitHub ANTES de falar
// com o GitHub. A lógica inteira (corrida, largar, travar, entregar) é testada onde ele é montado.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// PATH vazio: se o comando tentasse chamar o `gh`, sairia com outro erro (código 4).
const semGh = mkdtempSync(join(tmpdir(), "estado-"));
afterAll(() => rmSync(semGh, { recursive: true, force: true }));
const rodar = (...args: string[]) =>
  spawnSync(process.execPath, [resolve("scripts/estado-tarefa.mjs"), ...args], {
    encoding: "utf8",
    env: { ...process.env, PATH: semGh, Path: semGh },
  });

describe("estado-tarefa", () => {
  it("sem pedido, ou com pedido que não existe, explica o uso", () => {
    for (const args of [[], ["inventar", "77"], ["pegar", "abc"], ["pegar", "77", "--motivo", "x"]]) {
      const r = rodar(...args);
      expect(r.status, args.join(" ")).toBe(2);
      expect(r.stderr).toContain("node scripts/estado-tarefa.mjs pegar");
    }
  });

  it("texto vazio ou com cara de dado pessoal ou de chave é recusado sem chamar o GitHub", () => {
    for (const motivo of [" ", "fulana@exemplo.test", "(11) 98765-4321", "123.456.789-09", "gh" + "p_abcdefghijkl", "a <!-- b"]) {
      const r = rodar("travar", "77", "--motivo", motivo, "--destrava", "x");
      expect(r.status, motivo).toBe(2);
    }
  });

  it("pedido certo passa da conferência e só então procura o GitHub", () => {
    expect(rodar("ver", "77").status).toBe(4);
  });
});

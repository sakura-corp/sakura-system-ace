// A promessa deste teste em uma frase: o comando recusa o que não deve ir pro GitHub ANTES de falar
// com o GitHub. A lógica inteira (corrida, largar, travar, entregar) é testada onde ele é montado.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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

// A regra que faz o Claude rodar o comando mora em texto: aqui ela não some, não sai da ordem e não
// ensina um comando que o programa recusa.
describe("a regra de rodar o comando", () => {
  const ler = (arquivo: string) => readFileSync(resolve(arquivo), "utf8");
  const RITUAL = ".claude/skills/ritual-de-tarefa/SKILL.md";
  const VERBOS = ["pegar", "travar", "retomar", "largar", "entregar"];

  it("pegar é a primeira coisa: no CLAUDE.md, antes da Recepção; no ritual, no passo 1", () => {
    const claude = ler("CLAUDE.md");
    const pegar = claude.indexOf("node scripts/estado-tarefa.mjs pegar N");
    expect(pegar).toBeGreaterThan(-1);
    expect(pegar).toBeLessThan(claude.indexOf("## Avisar a Recepção"));

    const passo1 = /## 2\. Antes de começar[^\n]*\n1\. ([\s\S]*?)\n2\. /.exec(ler(RITUAL))?.[1] ?? "";
    expect(passo1).toContain("node scripts/estado-tarefa.mjs pegar N");
    expect(passo1.indexOf("pegar N")).toBeLessThan(passo1.indexOf("Conferir quem trabalha"));
  });

  it("todo comando ensinado passa da conferência do programa, e os cinco estão lá", () => {
    for (const arquivo of ["CLAUDE.md", RITUAL, "docs/tarefas.md"]) {
      const comandos = [...ler(arquivo).matchAll(/node scripts\/estado-tarefa\.mjs ([^`\n]+)/g)].map((m) => m[1]);
      expect(VERBOS.filter((v) => !comandos.some((c) => c.startsWith(`${v} N`))), arquivo).toEqual([]);
      for (const c of comandos) {
        const args = [...c.replace(/\bN\b/g, "77").replace(/\bM\b/g, "78").matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
        // 4: os argumentos valem, e só faltou o `gh`.
        expect(rodar(...args).status, `${arquivo}: ${c}`).toBe(4);
      }
    }
  });
});

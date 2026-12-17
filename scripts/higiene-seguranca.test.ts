import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Higiene da auditoria de segurança (dez/2026). Parte de #1369.

const RAIZ = path.resolve(__dirname, "..");
const WORKFLOWS = path.join(RAIZ, ".github/workflows");
const usos = readdirSync(WORKFLOWS)
  .filter((f) => f.endsWith(".yml"))
  .flatMap((f) =>
    readFileSync(path.join(WORKFLOWS, f), "utf8")
      .split("\n")
      .map((linha, i) => ({ arquivo: f, linha: i + 1, texto: linha }))
      .filter((l) => /^\s*-?\s*uses:\s/.test(l.texto)),
  );

// Ações presas por COMMIT (uma tag pode ser movida, um commit não). As outras
// ainda estão por tag porque o commit delas precisa ser conferido no GitHub
// por quem tem acesso (o item continua aberto em #1369); quando uma for presa,
// ela sai desta lista e o teste passa a exigir o commit.
const AINDA_POR_TAG = new Set(["actions/setup-node", "actions/cache"]);

describe("workflows: ações presas por commit", () => {
  it("encontra os usos de ações", () => {
    expect(usos.length).toBeGreaterThan(10);
  });

  it("toda ação fora da lista pendente usa um commit de 40 caracteres, com o comentário da versão", () => {
    const soltas = usos.filter((u) => {
      const m = u.texto.match(/uses:\s*([^@\s]+)@(\S+)/);
      if (!m) return false;
      const [, acao, ref] = m;
      if (AINDA_POR_TAG.has(acao)) return false;
      return !(/^[0-9a-f]{40}$/.test(ref) && /#\s*v\d/.test(u.texto));
    });
    expect(soltas.map((u) => `${u.arquivo}:${u.linha}`)).toEqual([]);
  });
});

describe("documentos públicos", () => {
  it("não citam a conta pessoal dona do repositório de backups", () => {
    for (const arquivo of ["RESTAURAR-BACKUP.md", "docs/operacao.md"]) {
      expect(readFileSync(path.join(RAIZ, arquivo), "utf8"), arquivo).not.toMatch(/\/ssace-backups/);
    }
  });
});

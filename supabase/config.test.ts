import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Toda Edge Function declara o seu `verify_jwt` em supabase/config.toml.
// Sem isso, a segurança dela dependeria de como alguém a publicou.

const RAIZ = path.resolve(__dirname);
const funcoes = readdirSync(path.join(RAIZ, "functions")).filter(
  (nome) => !nome.startsWith("_") && statSync(path.join(RAIZ, "functions", nome)).isDirectory(),
);
const toml = readFileSync(path.join(RAIZ, "config.toml"), "utf8");

function blocoDe(nome: string): string | null {
  const m = toml.match(new RegExp(`\\[functions\\.${nome}\\]([\\s\\S]*?)(?=\\n\\[|$)`));
  return m ? m[1] : null;
}

describe("supabase/config.toml", () => {
  it("encontra as funções do repositório", () => {
    expect(funcoes.length).toBeGreaterThanOrEqual(5);
  });

  for (const nome of funcoes) {
    it(`declara verify_jwt para ${nome}`, () => {
      const bloco = blocoDe(nome);
      expect(bloco, `falta [functions.${nome}] em supabase/config.toml`).not.toBeNull();
      expect(bloco).toMatch(/^\s*verify_jwt\s*=\s*(true|false)\s*$/m);
    });
  }

  it("nenhuma função do app abre mão do portão do Supabase", () => {
    expect(toml).not.toMatch(/verify_jwt\s*=\s*false/);
  });
});

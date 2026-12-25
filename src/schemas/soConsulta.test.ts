import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEXTO_SO_CONSULTA } from "@/types/operador";

describe("a frase do só consulta (#1329)", () => {
  it("é a mesma na tela e no banco", () => {
    const pasta = join(process.cwd(), "supabase", "migrations");
    const arquivo = readdirSync(pasta).find((nome) => nome.endsWith("_so_consulta_nao_grava.sql"));
    expect(arquivo).toBeDefined();
    expect(readFileSync(join(pasta, arquivo!), "utf8")).toContain(`raise exception '${TEXTO_SO_CONSULTA}'`);
  });
});

/**
 * O banco e a tela travam as MESMAS regras (#1108).
 *
 * As regras que bloqueiam o encerramento estão escritas duas vezes: aqui
 * (`BLOQUEIOS_DO_BANCO`, que a tela usa) e na migration 0101 (o check da
 * tabela `liberacoes` e o gatilho que recusa o encerramento). Se uma delas
 * ganhar ou perder uma regra sem a outra, a tela mostra um bloqueio que o
 * banco não conhece (e "Liberar mesmo assim" esbarra no check) ou o banco
 * recusa uma regra que a tela nem mostra (e ninguém sabe o que liberar).
 * Este teste lê o texto da migration e exige o mesmo conjunto nos dois
 * lugares (item 40 de docs/licoes.md: a mesma regra escrita duas vezes).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BLOQUEIOS_DO_BANCO, REGRAS, TRAVAS_DO_BANCO } from "./conferencia";

const MIGRATION = "supabase/migrations/0101_liberacoes_da_conferencia.sql";

/** Tira os comentários `-- ...`: um id citado num comentário não é regra. */
function semComentarios(sql: string): string {
  return sql.replace(/--[^\n]*/g, "");
}

const sql = semComentarios(readFileSync(MIGRATION, "utf8"));
/** A última definição da trava e da cobertura da liberação (#1322). */
const MIGRATION_DA_TRAVA = "supabase/migrations/0121_liberacao_cobre_os_itens.sql";
const sqlDaTrava = semComentarios(readFileSync(MIGRATION_DA_TRAVA, "utf8"));

/** Os ids do `check (regra in (...))` da trava `ck_liberacoes_regra`. */
function idsDoCheck(): string[] {
  const casou = /add constraint ck_liberacoes_regra\s+check\s*\(\s*regra\s+in\s*\(([^)]*)\)\s*\)/i.exec(sql);
  if (!casou) throw new Error(`Não achei o check ck_liberacoes_regra em ${MIGRATION}`);
  return [...casou[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
}

/** Os ids que o gatilho põe na lista (um `array_append(v_falta, '<id>')` por regra). */
function idsDoGatilho(): string[] {
  const corpo = /create or replace function trava_conferencia_ao_encerrar\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/i.exec(sqlDaTrava);
  if (!corpo) throw new Error(`Não achei a função trava_conferencia_ao_encerrar em ${MIGRATION_DA_TRAVA}`);
  return [...corpo[1].matchAll(/array_append\(\s*v_falta\s*,\s*'([a-z_]+)'\s*\)/g)].map((m) => m[1]);
}

describe("a migration 0101 trava as mesmas regras de BLOQUEIOS_DO_BANCO", () => {
  it("o check da tabela de liberações", () => {
    expect([...idsDoCheck()].sort()).toEqual([...BLOQUEIOS_DO_BANCO].sort());
  });

  it("o gatilho que recusa o encerramento, uma vez cada, na ordem da tabela de regras", () => {
    const doGatilho = idsDoGatilho();
    expect(doGatilho).toEqual([...TRAVAS_DO_BANCO]);
    // Só uma não se libera: o check da tabela não a conhece (#1322).
    expect(TRAVAS_DO_BANCO.filter((id) => !(idsDoCheck() as string[]).includes(id))).toEqual(["falta_preco"]);
    // A ordem da recusa é a da tela (a lista "Precisa" segue REGRAS).
    const ordemDaTela = REGRAS.map((r) => r.id).filter((id) =>
      (TRAVAS_DO_BANCO as readonly string[]).includes(id),
    );
    expect(doGatilho).toEqual(ordemDaTela);
  });

  it("toda regra do banco é 'bloqueia' na tabela da tela", () => {
    for (const id of TRAVAS_DO_BANCO) {
      expect(REGRAS.find((r) => r.id === id)?.nivel).toBe("bloqueia");
    }
  });
});

describe("a cobertura da liberação é a mesma no banco e no programa (#1322)", () => {
  it("as chaves que o banco grava são as que o programa lê", () => {
    const gravadas = [...sqlDaTrava.matchAll(/'([qbtdp])', i\./g)].map((m) => m[1]);
    const cobre = { x: { q: 1, b: 0, t: "servico" as const, d: "d", p: null } };
    expect(gravadas.sort()).toEqual(Object.keys(cobre.x).sort());
  });

  it("a conta do item a zero é a de itens_zerados_da_ordem", () => {
    const corpo = /function itens_zerados_da_ordem[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sqlDaTrava)?.[1];
    expect(corpo).toContain("round((i.quantidade * i.preco_unitario - i.desconto) * 100) <= 0");
  });
});

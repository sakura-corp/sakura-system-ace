import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compararVersoes,
  contratosQueExistem,
  problemasDaDeclaracao,
  ULTIMA_SEM_CLASSE,
  // @ts-expect-error — script utilitário em .mjs puro, sem tipos
} from "./classe-da-migration.mjs";

const { suportadas } = JSON.parse(readFileSync("supabase/contratos/janela.json", "utf8")) as { suportadas: string[] };
const contratos: string[] = contratosQueExistem(readFileSync("supabase/contratos/programa-anterior.contrato.ts", "utf8"));
const regra = { maisAntigaSuportada: suportadas[0], contratos };

describe("a janela suportada", () => {
  it("são as 2 últimas versões liberadas, da mais antiga pra mais nova", () => {
    expect(suportadas).toHaveLength(2);
    expect(compararVersoes(suportadas[0], suportadas[1])).toBeLessThan(0);
  });

  // Sem isto a janela envelheceria calada, e o CI provaria versões que ninguém usa.
  it("anda junto com o programa: no máximo uma versão atrás do package.json", () => {
    const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    const [a, b, c] = suportadas[1].split(".").map(Number);
    expect(
      [suportadas[1], `${a}.${b}.${c + 1}`, `${a}.${b + 1}.0`, `${a + 1}.0.0`],
      "Liberou versão nova? Atualize supabase/contratos/janela.json (docs/operacao.md, 'Liberar')",
    ).toContain(version);
  });
});

describe("toda migration nova declara classe e contrato", () => {
  const novas = readdirSync("supabase/migrations").filter((n) => n.endsWith(".sql") && Number(n.slice(0, 4)) > ULTIMA_SEM_CLASSE);

  it.each(novas)("%s", (arquivo) => {
    expect(problemasDaDeclaracao(arquivo, readFileSync(`supabase/migrations/${arquivo}`, "utf8"), regra)).toEqual([]);
  });
});

describe("problemasDaDeclaracao reprova", () => {
  const certo = [
    "-- Migration 0122: exemplo",
    "-- classe: ponte",
    "-- compativel-com: 0.9.68",
    "-- degradacao-no-anterior: a coluna aparece vazia",
    "-- contrato-do-anterior: um, dois",
    "select 1;",
  ].join("\n");
  const problemas = (texto: string): string[] =>
    problemasDaDeclaracao("0122_x.sql", texto, { maisAntigaSuportada: "0.9.68", contratos: ["um", "dois"] });

  it("nada, quando está certo", () => {
    expect(problemas(certo)).toEqual([]);
  });

  it.each(["classe", "compativel-com", "degradacao-no-anterior", "contrato-do-anterior"])("a falta de %s", (campo) => {
    expect(problemas(certo.replace(new RegExp(`^-- ${campo}:.*\n`, "m"), "")).join()).toMatch(`falta a linha "-- ${campo}: ..."`);
    expect(problemas(certo.replace(new RegExp(`^-- ${campo}:.*$`, "m"), `-- ${campo}:`)).join()).toMatch("falta a linha");
  });

  it("classe inventada, contrato que não existe e versão mais nova que a janela", () => {
    expect(problemas(certo.replace("ponte", "remendo")).join()).toMatch(/"remendo" não existe/);
    expect(problemas(certo.replace("um, dois", ",")).join()).toMatch(/não cita contrato nenhum/);
    expect(problemas(certo.replace("um, dois", "um, tres")).join()).toMatch(/contrato "tres" não existe/);
    expect(problemas(certo.replace("0.9.68", "0.9.69")).join()).toMatch(/0\.9\.68 ainda é suportada/);
    expect(problemas(certo.replace("0.9.68", "0.10.0")).join()).toMatch(/ainda é suportada/);
  });

  it("versao-minima-do-programa, onde estiver no arquivo", () => {
    expect(problemas(`${certo}\n-- versao-minima-do-programa: 0.9.70`).join()).toMatch(/não existe mais/);
  });

  it("declaração escondida depois do primeiro comando", () => {
    expect(problemas(`select 1;\n${certo}`)).toHaveLength(4);
  });
});

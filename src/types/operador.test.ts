import { describe, expect, it } from "vitest";
import { MODULOS, PERMISSOES_EXTRAS, podeLiberarConferencia } from "./operador";
import type { ModuloChave } from "./operador";

function operador(permissoes: string[], admin = false) {
  return { admin, permissoes: permissoes as ModuloChave[] };
}

describe("podeLiberarConferencia (#1108)", () => {
  it("o admin sempre pode, mesmo sem a chave na lista", () => {
    expect(podeLiberarConferencia(operador(["painel"], true))).toBe(true);
  });

  it("quem tem a chave pode", () => {
    expect(podeLiberarConferencia(operador(["painel", "ordens_servico", "liberar_conferencia"]))).toBe(true);
  });

  it("quem só tem OS não pode: vê \"Pedir liberação\"", () => {
    expect(podeLiberarConferencia(operador(["painel", "ordens_servico"]))).toBe(false);
  });

  it("sem ninguém logado, não", () => {
    expect(podeLiberarConferencia(null)).toBe(false);
  });
});

describe("PERMISSOES_EXTRAS", () => {
  it("fica fora do menu: nenhuma chave extra é módulo", () => {
    const modulos = new Set<string>(MODULOS.map((m) => m.chave));
    expect(PERMISSOES_EXTRAS.filter((p) => modulos.has(p.chave))).toEqual([]);
  });

  it("tem a chave que o banco lê na policy de liberacoes (0096)", () => {
    expect(PERMISSOES_EXTRAS.map((p) => p.chave)).toContain("liberar_conferencia");
  });
});

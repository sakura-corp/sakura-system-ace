import { describe, expect, it } from "vitest";
import { primeiraRotaPermitida } from "@/schemas/primeiraRota";
import {
  MODULOS,
  PERMISSOES_EXTRAS,
  PERMISSOES_FINAS,
  podeLiberarConferencia,
  temPermissao,
  type ModuloChave,
  type Operador,
} from "./operador";

function operadorCom(permissoes: Operador["permissoes"], admin = false): Operador {
  return {
    id: "op-1",
    usuario: "teste",
    nome: "Operador de Teste",
    admin,
    permissoes,
    ativo: true,
    deve_trocar_senha: false,
  } as Operador;
}

describe("permissões finas (Leva 9 · 0.4)", () => {
  it("são as quatro combinadas, com nome de dono de oficina", () => {
    expect(PERMISSOES_FINAS.map((p) => p.chave)).toEqual([
      "os_faturar",
      "ver_custo",
      "os_comercial",
      "so_consulta",
    ]);
    expect(PERMISSOES_FINAS.map((p) => p.label)).toEqual([
      "Faturar e receber",
      "Ver custo e lucro",
      "Preço, desconto e aprovar orçamento",
      "Só consulta",
    ]);
  });

  it("não são módulo: nenhuma chave nova aparece no menu", () => {
    const modulos = new Set<string>(MODULOS.map((m) => m.chave));
    for (const fina of PERMISSOES_FINAS) expect(modulos.has(fina.chave)).toBe(false);
  });

  it("temPermissao enxerga a chave fina guardada na mesma lista", () => {
    const op = operadorCom(["painel", "ordens_servico", "os_faturar"]);
    expect(temPermissao(op, "os_faturar")).toBe(true);
    expect(temPermissao(op, "ver_custo")).toBe(false);
  });

  it("o administrador continua passando em todas (como nos módulos)", () => {
    const admin = operadorCom([], true);
    for (const fina of PERMISSOES_FINAS) expect(temPermissao(admin, fina.chave)).toBe(true);
    expect(temPermissao(admin, "caixa")).toBe(true);
  });

  it("sem operador nenhuma passa", () => {
    expect(temPermissao(null, "os_faturar")).toBe(false);
  });

  it("uma chave fina sozinha não abre rota nenhuma", () => {
    expect(primeiraRotaPermitida(["os_faturar", "ver_custo"], false)).toBeNull();
    expect(primeiraRotaPermitida(["os_faturar", "caixa"], false)).toBe("/caixa");
  });
});


function operadorExtra(permissoes: string[], admin = false) {
  return { admin, permissoes: permissoes as ModuloChave[] };
}

describe("podeLiberarConferencia (#1108)", () => {
  it("o admin sempre pode, mesmo sem a chave na lista", () => {
    expect(podeLiberarConferencia(operadorExtra(["painel"], true))).toBe(true);
  });

  it("quem tem a chave pode", () => {
    expect(podeLiberarConferencia(operadorExtra(["painel", "ordens_servico", "liberar_conferencia"]))).toBe(true);
  });

  it("quem só tem OS não pode: vê \"Pedir liberação\"", () => {
    expect(podeLiberarConferencia(operadorExtra(["painel", "ordens_servico"]))).toBe(false);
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

  it("tem a chave que o banco lê na policy de liberacoes (0101)", () => {
    expect(PERMISSOES_EXTRAS.map((p) => p.chave)).toContain("liberar_conferencia");
  });
});

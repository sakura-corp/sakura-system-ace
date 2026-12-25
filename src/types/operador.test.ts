import { describe, expect, it } from "vitest";
import { primeiraRotaPermitida } from "@/schemas/primeiraRota";
import {
  ehSoConsulta,
  MODULOS,
  PERMISSOES_EXTRAS,
  PERMISSOES_FINAS,
  permissoesFinasDe,
  podeLiberarConferencia,
  temPermissao,
  type ModuloChave,
  type Operador,
} from "./operador";

function operadorCom(
  permissoes: Operador["permissoes"],
  admin = false,
  permissoesFinas?: Operador["permissoes_finas"],
): Operador {
  return {
    id: "op-1",
    usuario: "teste",
    nome: "Operador de Teste",
    admin,
    permissoes,
    ...(permissoesFinas === undefined ? {} : { permissoes_finas: permissoesFinas }),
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

  // Redesenho compatível da 0105: a fina mora na coluna `permissoes_finas`,
  // que o programa velho não enxerga (e por isso não apaga ao salvar).
  it("temPermissao enxerga a chave fina guardada na coluna nova", () => {
    const op = operadorCom(["painel", "ordens_servico"], false, ["os_faturar"]);
    expect(temPermissao(op, "os_faturar")).toBe(true);
    expect(temPermissao(op, "ver_custo")).toBe(false);
    expect(temPermissao(op, "ordens_servico")).toBe(true);
  });

  it("temPermissao enxerga a chave fina ainda na lista (banco antigo, sem a coluna)", () => {
    const op = operadorCom(["painel", "ordens_servico", "os_faturar"]);
    expect(op.permissoes_finas).toBeUndefined();
    expect(temPermissao(op, "os_faturar")).toBe(true);
    expect(temPermissao(op, "ver_custo")).toBe(false);
  });

  it("coluna vazia não concede fina nenhuma, e módulo não vaza pra coluna", () => {
    const op = operadorCom(["painel"], false, []);
    expect(temPermissao(op, "os_faturar")).toBe(false);
    expect(temPermissao(op, "painel")).toBe(true);
  });

  it("permissoesFinasDe junta coluna e lista antiga sem duplicar", () => {
    const op = operadorCom(["painel", "ver_custo"], false, ["os_faturar", "ver_custo"]);
    expect(permissoesFinasDe(op)).toEqual(["os_faturar", "ver_custo"]);
    expect(permissoesFinasDe(operadorCom(["painel", "so_consulta"]))).toEqual(["so_consulta"]);
    expect(permissoesFinasDe(operadorCom(["painel"], false, ["os_comercial"]))).toEqual([
      "os_comercial",
    ]);
    expect(permissoesFinasDe(null)).toEqual([]);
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

describe("ehSoConsulta (#1329)", () => {
  it("vale a chave na coluna nova e na lista antiga", () => {
    expect(ehSoConsulta(operadorCom(["painel"], false, ["so_consulta"]))).toBe(true);
    expect(ehSoConsulta(operadorCom(["painel", "so_consulta"]))).toBe(true);
    expect(ehSoConsulta(operadorCom(["painel"], false, []))).toBe(false);
  });

  it("o administrador nunca é só consulta, nem com a chave", () => {
    expect(ehSoConsulta(operadorCom(["so_consulta"], true, ["so_consulta"]))).toBe(false);
  });

  it("sem operador, não é", () => {
    expect(ehSoConsulta(null)).toBe(false);
    // Perfil que veio sem as listas: não é só consulta, e não derruba a tela.
    expect(ehSoConsulta({ admin: false } as unknown as Operador)).toBe(false);
  });
});

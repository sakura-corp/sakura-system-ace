import { describe, expect, it } from "vitest";
import type { Operador } from "@/types/operador";
import { lugaresDoOperador } from "./lugares";

function operador(permissoes: Operador["permissoes"], admin = false): Operador {
  return {
    id: "op",
    usuario: "exemplo",
    nome: "Operadora Exemplo",
    admin,
    permissoes,
    ativo: true,
    deve_trocar_senha: false,
    criado_em: "2026-12-25T12:00:00Z",
  };
}

const rotulos = (o: Operador) => lugaresDoOperador(o).map((l) => l.rotulo);

describe("os lugares da barra de baixo", () => {
  it("quem administra vê os quatro", () => {
    expect(rotulos(operador([], true))).toEqual(["Início", "OS", "Buscar", "Equipe"]);
  });

  it("o mecânico (Ordens de Serviço) vê Início, OS e Buscar, sem Equipe", () => {
    expect(rotulos(operador(["ordens_servico"]))).toEqual(["Início", "OS", "Buscar"]);
  });

  it("quem só cuida do estoque busca peça, mas não vê OS", () => {
    expect(rotulos(operador(["estoque"]))).toEqual(["Início", "Buscar"]);
  });

  it("um módulo que só existe no PC deixa só o Início", () => {
    expect(rotulos(operador(["contas_pagar"]))).toEqual(["Início"]);
  });

  it("sem módulo nenhum, nenhum lugar", () => {
    expect(rotulos(operador([]))).toEqual([]);
  });

  it("permissão fina sozinha não é módulo: nenhum lugar", () => {
    expect(rotulos({ ...operador([]), permissoes_finas: ["so_consulta"] })).toEqual([]);
  });
});

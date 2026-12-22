import { describe, expect, it } from "vitest";
import type { Operador } from "@/types/operador";
import { criarOperadorFormSchema, paraNovoOperador, paraValoresFormulario } from "./operador";

const base = {
  nome: "João",
  senha: "123456",
  admin: false,
  permissoes: [],
  permissoesFinas: [],
  ativo: true,
  lojaIds: ["loja-1"],
};

describe("usuário do operador (#1195)", () => {
  const schema = criarOperadorFormSchema(false);
  it.each(["joao silva", "joão", "jo@o", " joao silva ", "joao/silva", ".joao", "-joao"])(
    "recusa %j",
    (usuario) => {
      const r = schema.safeParse({ ...base, usuario });
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues[0].message).toMatch(/não pode ter espaço, acento nem símbolo/);
    },
  );
  it.each(["joao", "Joao.Silva", "joao_silva-2", "9joao", " joao "])("aceita %j", (usuario) => {
    expect(schema.safeParse({ ...base, usuario }).success).toBe(true);
  });
  it("vazio continua dizendo que é obrigatório", () => {
    const r = schema.safeParse({ ...base, usuario: "" });
    expect(!r.success && r.error.issues[0].message).toBe("Usuário é obrigatório.");
  });
  it("na edição o usuário antigo fora da regra não trava", () => {
    expect(criarOperadorFormSchema(true).safeParse({ ...base, senha: "", usuario: "Maria da Silva" }).success).toBe(true);
  });
});

// Redesenho compatível da 0105: as finas moram na coluna `permissoes_finas`;
// a lista fica com módulos + extras. Banco antigo ainda pode ter fina na lista.
describe("permissões finas fora da lista (0105 compatível)", () => {
  function operador(mudanca: Partial<Operador>): Operador {
    return {
      id: "op-1",
      usuario: "teste",
      nome: "Operador de Teste",
      admin: false,
      permissoes: [],
      ativo: true,
      deve_trocar_senha: false,
      criado_em: "2026-12-22T00:00:00Z",
      ...mudanca,
    };
  }

  it("paraValoresFormulario lê as finas da coluna e deixa a lista só com módulos + extras", () => {
    const valores = paraValoresFormulario(
      operador({
        permissoes: ["painel", "ordens_servico", "liberar_conferencia"],
        permissoes_finas: ["os_faturar", "ver_custo"],
      }),
      ["loja-1"],
    );
    expect(valores.permissoes).toEqual(["painel", "ordens_servico", "liberar_conferencia"]);
    expect(valores.permissoesFinas).toEqual(["os_faturar", "ver_custo"]);
  });

  it("paraValoresFormulario em banco antigo tira a fina da lista pro campo próprio", () => {
    const valores = paraValoresFormulario(
      operador({ permissoes: ["painel", "os_faturar", "liberar_conferencia"] }),
      ["loja-1"],
    );
    expect(valores.permissoes).toEqual(["painel", "liberar_conferencia"]);
    expect(valores.permissoesFinas).toEqual(["os_faturar"]);
  });

  it("fina nos dois lugares (coluna e lista) não duplica no formulário", () => {
    const valores = paraValoresFormulario(
      operador({ permissoes: ["painel", "os_faturar"], permissoes_finas: ["os_faturar"] }),
      ["loja-1"],
    );
    expect(valores.permissoes).toEqual(["painel"]);
    expect(valores.permissoesFinas).toEqual(["os_faturar"]);
  });

  it("operador novo nasce sem fina nenhuma", () => {
    const valores = paraValoresFormulario(undefined, ["loja-1"]);
    expect(valores.permissoes).toEqual([]);
    expect(valores.permissoesFinas).toEqual([]);
  });

  it("paraNovoOperador devolve lista e coluna separados", () => {
    const novo = paraNovoOperador({
      ...base,
      usuario: "Teste",
      permissoes: ["painel", "liberar_conferencia"],
      permissoesFinas: ["os_faturar", "so_consulta"],
    });
    expect(novo.permissoes).toEqual(["painel", "liberar_conferencia"]);
    expect(novo.permissoes_finas).toEqual(["os_faturar", "so_consulta"]);
  });

  it("fina misturada na lista do formulário muda pra coluna, sem sumir nem duplicar", () => {
    const novo = paraNovoOperador({
      ...base,
      usuario: "teste",
      permissoes: ["painel", "os_faturar", "painel"],
      permissoesFinas: ["os_faturar", "ver_custo"],
    });
    expect(novo.permissoes).toEqual(["painel"]);
    expect([...novo.permissoes_finas].sort()).toEqual(["os_faturar", "ver_custo"]);
  });

  it("ida e volta: banco antigo entra, sai com a fina na coluna", () => {
    const novo = paraNovoOperador(
      paraValoresFormulario(
        operador({ permissoes: ["painel", "ordens_servico", "os_comercial"] }),
        ["loja-1"],
      ),
    );
    expect(novo.permissoes).toEqual(["painel", "ordens_servico"]);
    expect(novo.permissoes_finas).toEqual(["os_comercial"]);
  });
});

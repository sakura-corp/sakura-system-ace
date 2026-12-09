import { describe, expect, it, vi } from "vitest";

// #1229: o perfil do fornecedor busca só as contas PENDENTES da loja, com o
// filtro no banco (antes trazia todas as contas da loja a cada carga).

const filtros: [string, unknown][] = [];
let tabela = "";
let colunas = "";

function construtor(t: string) {
  tabela = t;
  const q = {
    select(c: string) {
      colunas = c;
      return q;
    },
    eq(coluna: string, valor: unknown) {
      filtros.push([coluna, valor]);
      return q;
    },
    order() {
      return q;
    },
    range() {
      return q;
    },
    then(ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) {
      return Promise.resolve({ data: [{ id: "c1", status: "pendente" }], error: null }).then(ok, erro);
    },
  };
  return q;
}

vi.mock("./supabase", () => ({ supabase: { from: (t: string) => construtor(t) } }));

const { listarContasPagarPendentes } = await import("./contasPagar");

describe("listarContasPagarPendentes", () => {
  it("filtra pela loja e por status pendente no banco, e traz o fornecedor_id", async () => {
    const contas = await listarContasPagarPendentes("loja-1");

    expect(tabela).toBe("contas_pagar");
    expect(filtros).toEqual(
      expect.arrayContaining([
        ["loja_id", "loja-1"],
        ["status", "pendente"],
      ]),
    );
    // `*` já traz a coluna nova; a categoria vem junto como nas outras listas.
    expect(colunas).toContain("*");
    expect(contas.map((c) => c.id)).toEqual(["c1"]);
  });
});

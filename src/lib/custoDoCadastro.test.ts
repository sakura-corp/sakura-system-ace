import { beforeEach, describe, expect, it, vi } from "vitest";
import { paraNovaPeca, pecaFormVazio } from "@/schemas/peca";
import { paraNovoServico, paraValoresFormulario } from "@/schemas/servico";
import { semMexerNoCustoEscondido } from "@/types/operador";

// #1328: o custo de peças e de serviços vem por função. O programa tem que ler
// certo nos três bancos: sem a 0119 (sem função, custo na coluna), entre a 0119
// e a 0120 (os dois) e depois da 0120 (só a função; pedir a coluna é recusado).
const banco = vi.hoisted(() => ({
  selects: [] as [string, string][],
  gravou: [] as [string, unknown][],
  rpcs: [] as [string, unknown][],
  trancado: true,
  linhas: {} as Record<string, Record<string, unknown>[]>,
  rpc: {} as Record<string, { data?: unknown; error?: unknown }>,
}));

vi.mock("./supabase", () => {
  const consulta = (resposta: () => unknown) => {
    const q: Record<string, unknown> = {};
    for (const metodo of ["eq", "in", "order", "range", "single"]) q[metodo] = () => q;
    q.then = (ok: (v: unknown) => unknown, ruim: (e: unknown) => unknown) =>
      Promise.resolve(resposta()).then(ok, ruim);
    return q;
  };
  return {
    supabase: {
      from: (tabela: string) => {
        const select = (colunas = "*") => {
          banco.selects.push([tabela, colunas]);
          const pedeCusto = /\*|preco_custo|(^|[ ,:])custo($|,)/.test(colunas);
          return consulta(() =>
            pedeCusto && banco.trancado
              ? { data: null, error: { code: "42501", message: `permission denied for table ${tabela}` } }
              : { data: banco.linhas[tabela], error: null },
          );
        };
        const gravar = (dados: unknown) => {
          banco.gravou.push([tabela, dados]);
          const volta = (colunas: string) => {
            banco.selects.push([tabela, colunas]);
            return consulta(() => ({ data: { id: "novo" }, error: null }));
          };
          const pedido = Object.assign(consulta(() => ({ data: null, error: null })), { select: volta });
          pedido.eq = () => pedido;
          return pedido;
        };
        return { select, insert: gravar, update: gravar };
      },
      rpc: (nome: string, args: unknown) => {
        banco.rpcs.push([nome, args]);
        return consulta(() => ({ data: [], error: null, ...banco.rpc[nome] }));
      },
    },
  };
});

const { listarPecas, buscarPecasPorIds, criarPeca, atualizarPeca } = await import("./pecas");
const { listarServicos, criarServico, atualizarServico } = await import("./servicos");
const { COLUNAS_DE_PECAS, COLUNAS_DE_SERVICOS } = await import("./custoDoCadastro");

beforeEach(() => {
  banco.selects.length = 0;
  banco.gravou.length = 0;
  banco.rpcs.length = 0;
  banco.trancado = true;
  banco.linhas = { pecas: [{ id: "p1" }, { id: "p2" }], servicos: [{ id: "s1" }] };
  banco.rpc = {
    custo_das_pecas: { data: [{ id: "p1", custo: "12.50" }] },
    custo_dos_servicos: { data: [{ id: "s1", custo: 7 }] },
  };
});

describe("o custo do cadastro (#1328)", () => {
  it("com a tranca, o custo vem da função, e o que falta fica nulo (nunca zero)", async () => {
    expect((await listarPecas()).map((p) => p.preco_custo)).toEqual([12.5, null]);
    expect((await listarServicos()).map((s) => s.custo)).toEqual([7]);
    expect((await buscarPecasPorIds(["p1"]))[0].preco_custo).toBe(12.5);
    expect(banco.rpcs).toContainEqual(["custo_das_pecas", { p_pecas: ["p1"] }]);
  });

  it("sem a permissão o cadastro carrega, sem o custo", async () => {
    const recusa = { data: null, error: { code: "42501", message: "só de quem tem" } };
    banco.rpc = { custo_das_pecas: recusa, custo_dos_servicos: recusa };
    expect((await listarPecas()).map((p) => p.preco_custo)).toEqual([null, null]);
    expect((await listarServicos()).map((s) => s.custo)).toEqual([null]);
  });

  it("banco sem a função: vale a coluna, como antes", async () => {
    const falta = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    banco.rpc = { custo_das_pecas: falta, custo_dos_servicos: falta };
    banco.trancado = false;
    banco.linhas = { pecas: [{ id: "p1", custo: 30 }], servicos: [{ id: "s1", custo: 4 }] };
    expect((await listarPecas())[0].preco_custo).toBe(30);
    expect((await listarServicos())[0].custo).toBe(4);
  });

  it("falha de rede no custo sobe: não pode virar 'sem custo'", async () => {
    banco.rpc.custo_das_pecas = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };
    await expect(listarPecas()).rejects.toMatchObject({ message: "TypeError: Failed to fetch" });
  });

  it("gravar não pede o custo de volta, e o custo da nota de compra vai", async () => {
    expect(await criarPeca({ ...paraNovaPeca(pecaFormVazio), preco_custo: 44 })).toEqual({ id: "novo" });
    await criarServico(paraNovoServico(paraValoresFormulario(), true));
    expect(banco.gravou[0][1]).toMatchObject({ preco_custo: 44 });
    expect(banco.selects).toEqual([["pecas", "id"]]);
  });

  it("a lista de colunas tem todo campo que o cadastro grava, menos o custo", () => {
    const colunas = (texto: string) => texto.split(", ").sort();
    const semCusto = (dados: object, custo: string) =>
      [...Object.keys(dados).filter((campo) => campo !== custo), "id", "criado_em"].sort();
    expect(colunas(COLUNAS_DE_PECAS)).toEqual(semCusto(paraNovaPeca(pecaFormVazio), "preco_custo"));
    expect(colunas(COLUNAS_DE_SERVICOS)).toEqual(semCusto(paraNovoServico(paraValoresFormulario(), true), "custo"));
  });
});

describe("apagar o custo (0120: vazio gravado é 'não mexa')", () => {
  it("quem deixou o campo em branco apaga por um pedido à parte", async () => {
    banco.rpc = { limpar_custo_da_peca: { data: null }, limpar_custo_do_servico: { data: null } };
    await atualizarPeca("p1", { preco_custo: null });
    await atualizarServico("s1", { custo: null });
    expect(banco.rpcs).toEqual([
      ["limpar_custo_da_peca", { p_peca: "p1" }],
      ["limpar_custo_do_servico", { p_servico: "s1" }],
    ]);
  });
  it("com número, ou sem mandar o campo, não apaga", async () => {
    await atualizarPeca("p1", { preco_custo: 0 });
    await atualizarPeca("p1", { descricao: "Outra" });
    expect(banco.rpcs).toEqual([]);
  });
  it("banco sem a função: segue; outra falha sobe", async () => {
    banco.rpc = { limpar_custo_da_peca: { data: null, error: { code: "PGRST202", message: "Could not find the function" } } };
    await atualizarPeca("p1", { preco_custo: null });
    banco.rpc = { limpar_custo_da_peca: { data: null, error: { code: "42501", message: "não pode" } } };
    await expect(atualizarPeca("p1", { preco_custo: null })).rejects.toMatchObject({ code: "42501" });
  });
});

describe("salvar sem ver o custo", () => {
  it("o custo não vai pro banco, nem vazio, nem zero, nem número", () => {
    expect(semMexerNoCustoEscondido({ a: 1, custo: null }, "custo", false)).toEqual({ a: 1 });
    expect(semMexerNoCustoEscondido({ a: 1, custo: 0 }, "custo", false)).toEqual({ a: 1 });
    expect(semMexerNoCustoEscondido({ a: 1, custo: 9 }, "custo", false)).toEqual({ a: 1 });
  });
  it("quem vê o custo apaga normalmente", () => {
    expect(semMexerNoCustoEscondido({ custo: null }, "custo", true)).toEqual({ custo: null });
  });
});

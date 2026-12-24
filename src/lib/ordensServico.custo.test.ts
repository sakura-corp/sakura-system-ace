import { beforeEach, describe, expect, it, vi } from "vitest";

// #1327: o custo da peça avulsa sai da linha do item (0117) e vem por
// `custo_dos_itens`. O programa tem que ler certo nos três bancos: sem a 0116
// (a função não existe e o custo está na linha), entre a 0116 e a 0117 (os
// dois) e depois da 0117 (só a função).
const banco = vi.hoisted(() => ({
  ordens: [] as unknown[],
  rpcs: [] as [string, Record<string, unknown>][],
  resposta: {} as Record<string, { data?: unknown; error?: unknown }>,
}));

vi.mock("./supabase", () => ({
  supabase: {
    from: () => {
      const q: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "in", "order", "range"]) q[metodo] = () => q;
      q.then = (ok: (v: unknown) => unknown) =>
        Promise.resolve({ data: banco.ordens, error: null }).then(ok);
      return q;
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      banco.rpcs.push([nome, args]);
      return { data: null, error: null, ...banco.resposta[nome] };
    },
  },
}));
vi.mock("./depositos", () => ({ buscarDepositoPadraoId: async () => "d" }));

const { listarOrcamentos, editarItemOrdem } = await import("./ordensServico");

const avulsa = (custo: number | null) => ({
  id: "i1",
  tipo: "peca",
  peca_id: null,
  custo_unitario: custo,
  tecnico_id: null,
});
const ordem = (itens: unknown[]) => ({ id: "o1", vendedor_id: null, itens });
const custoLido = async () => (await listarOrcamentos("loja-1"))[0].itens![0].custo_unitario;

beforeEach(() => {
  banco.rpcs.length = 0;
  banco.resposta = {};
});

describe("o custo dos itens (#1327)", () => {
  it("depois da 0117 o custo vem da função, não da linha", async () => {
    banco.ordens = [ordem([avulsa(null)])];
    banco.resposta.custo_dos_itens = { data: [{ item_id: "i1", custo_unitario: "12.50" }] };
    expect(await custoLido()).toBe(12.5);
    expect(banco.rpcs).toEqual([["custo_dos_itens", { p_ordens: ["o1"] }]]);
  });

  it("antes da 0116 (sem a função) vale o da linha, sem erro", async () => {
    banco.ordens = [ordem([avulsa(7), { ...avulsa(null), id: "i2" }])];
    banco.resposta.custo_dos_itens = { error: { code: "PGRST202", message: "not found" } };
    expect(await custoLido()).toBe(7);
  });

  it("sem a permissão o custo fica vazio (nunca zero) e a lista abre", async () => {
    banco.ordens = [ordem([avulsa(null)])];
    banco.resposta.custo_dos_itens = { error: { code: "42501", message: "sem permissão" } };
    expect(await custoLido()).toBeNull();
  });

  it("outro erro sobe: não vira 'custo não informado' calado", async () => {
    banco.ordens = [ordem([avulsa(null)])];
    banco.resposta.custo_dos_itens = { error: { code: "XX000", message: "quebrou" } };
    await expect(listarOrcamentos("loja-1")).rejects.toMatchObject({ code: "XX000" });
  });

  it("sem peça avulsa sem custo não faz pergunta nenhuma", async () => {
    banco.ordens = [ordem([{ ...avulsa(null), peca_id: "p1" }])];
    await listarOrcamentos("loja-1");
    expect(banco.rpcs).toEqual([]);
  });

  const item = { ...avulsa(40), id: "i1" } as never;
  it("apagar o custo que se via pede a limpeza ao banco", async () => {
    await editarItemOrdem(item, { custo_unitario: null } as never, "op");
    expect(banco.rpcs.map(([nome]) => nome)).toEqual(["editar_item_ordem", "limpar_custo_do_item"]);
  });

  it("patch sem a chave (quem não vê) não apaga nada", async () => {
    await editarItemOrdem(item, { quantidade: 2 } as never, "op");
    expect(banco.rpcs.map(([nome]) => nome)).toEqual(["editar_item_ordem"]);
  });

  it("banco sem a função de limpar não dá erro (lá o vazio já apagou)", async () => {
    banco.resposta.limpar_custo_do_item = { error: { code: "PGRST202", message: "not found" } };
    await expect(editarItemOrdem(item, { custo_unitario: null } as never, "op")).resolves.toBeUndefined();
  });
});

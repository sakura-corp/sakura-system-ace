import { beforeEach, describe, expect, it, vi } from "vitest";

// As liberações das conferências (#1108): o que a lib manda o banco gravar, e
// o que ela faz quando o banco desta empresa ainda não tem a 0096 (a migration
// sobe DEPOIS da versão do programa): segue sem erro, pra não trancar o balcão.
const banco = vi.hoisted(() => ({
  chamadas: [] as [string, string, unknown[]][],
  linhas: [] as unknown[],
  erro: null as null | { code: string; message: string },
}));

vi.mock("./supabase", () => ({
  supabase: {
    from: (tabela: string) => {
      const q: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "in", "order", "range", "upsert", "update"]) {
        q[metodo] = (...args: unknown[]) => {
          banco.chamadas.push([tabela, metodo, args]);
          return q;
        };
      }
      q.then = (ok: (v: unknown) => unknown, falhou?: (e: unknown) => unknown) =>
        Promise.resolve({ data: banco.erro ? null : banco.linhas, error: banco.erro }).then(ok, falhou);
      return q;
    },
  },
}));
vi.mock("./depositos", () => ({ buscarDepositoPadraoId: async () => "d" }));
vi.mock("./caixa", () => ({ criarMovimentoCaixa: async () => undefined }));
vi.mock("./contasReceber", () => ({ criarContaReceber: async () => undefined }));

const { liberarConferencia, listarLiberacoes, pedirLiberacao } = await import("./ordensServico");

const TABELA_QUE_FALTA = {
  code: "PGRST205",
  message: "Could not find the table 'public.liberacoes' in the schema cache",
};
const COLUNA_QUE_FALTA = {
  code: "PGRST204",
  message: "Could not find the 'liberacao_pedida_em' column of 'ordens_servico' in the schema cache",
};

beforeEach(() => {
  banco.chamadas.length = 0;
  banco.linhas = [];
  banco.erro = null;
});

describe("liberarConferencia", () => {
  it("grava uma linha por regra (sem repetir), com o motivo sem os espaços das pontas, sem duplicar no banco", async () => {
    const r = await liberarConferencia("os-1", ["km_faltando", "item_zerado", "km_faltando"], "  odômetro quebrado ");
    expect(r).toBe("gravada");
    const upsert = banco.chamadas.find(([, m]) => m === "upsert")!;
    expect(upsert[0]).toBe("liberacoes");
    expect(upsert[2][0]).toEqual([
      { ordem_id: "os-1", regra: "km_faltando", motivo: "odômetro quebrado" },
      { ordem_id: "os-1", regra: "item_zerado", motivo: "odômetro quebrado" },
    ]);
    // Nem loja nem operador: quem põe é o banco (a loja da OS e quem está logado).
    expect(upsert[2][1]).toEqual({ onConflict: "ordem_id,regra", ignoreDuplicates: true });
  });

  it("motivo curto não vai ao banco", async () => {
    await expect(liberarConferencia("os-1", ["km_faltando"], " ok ")).rejects.toThrow(/pelo menos 3 letras/);
    expect(banco.chamadas).toEqual([]);
  });

  it("banco sem a 0096: não dá erro, diz que o banco ainda não trava", async () => {
    banco.erro = TABELA_QUE_FALTA;
    await expect(liberarConferencia("os-1", ["km_faltando"], "cortesia")).resolves.toBe("banco_sem_trava");
  });

  it("sem a permissão: a frase de permissão, em português", async () => {
    banco.erro = { code: "42501", message: 'new row violates row-level security policy for table "liberacoes"' };
    await expect(liberarConferencia("os-1", ["km_faltando"], "cortesia")).rejects.toThrow(/não tem permissão/);
  });
});

describe("pedirLiberacao", () => {
  it("marca quando e quem pediu, só naquela OS", async () => {
    await expect(pedirLiberacao("os-1", "op-1")).resolves.toBe("gravada");
    const update = banco.chamadas.find(([, m]) => m === "update")!;
    expect(update[0]).toBe("ordens_servico");
    const dados = update[2][0] as { liberacao_pedida_em: string; liberacao_pedida_por: string };
    expect(dados.liberacao_pedida_por).toBe("op-1");
    expect(Number.isNaN(Date.parse(dados.liberacao_pedida_em))).toBe(false);
    expect(banco.chamadas).toContainEqual(["ordens_servico", "eq", ["id", "os-1"]]);
  });

  it("banco sem a coluna (antes da 0096): segue sem erro", async () => {
    banco.erro = COLUNA_QUE_FALTA;
    await expect(pedirLiberacao("os-1", "op-1")).resolves.toBe("banco_sem_trava");
  });
});

describe("listarLiberacoes", () => {
  it("agrupa por OS, na ordem em que foram liberadas, com o nome de quem liberou", async () => {
    banco.linhas = [
      { id: "b", ordem_id: "os-1", regra: "item_zerado", motivo: "cortesia", operador_id: "op", criado_em: "2026-12-08T10:00:00+00:00", operador: { nome: "Gerente" } },
      { id: "a", ordem_id: "os-1", regra: "km_faltando", motivo: "odômetro quebrado", operador_id: "op", criado_em: "2026-12-08T09:00:00+00:00", operador: null },
      { id: "c", ordem_id: "os-2", regra: "regra_de_banco_mais_novo", motivo: "x", operador_id: "op", criado_em: "2026-12-08T09:00:00+00:00", operador: null },
    ];
    const porOrdem = await listarLiberacoes(["os-1", "os-2"]);
    expect(porOrdem.get("os-1")!.map((l) => [l.regra, l.operador_nome])).toEqual([
      ["km_faltando", null],
      ["item_zerado", "Gerente"],
    ]);
    // Regra que este programa não conhece fica de fora.
    expect(porOrdem.has("os-2")).toBe(false);
    expect(banco.chamadas).toContainEqual(["liberacoes", "in", ["ordem_id", ["os-1", "os-2"]]]);
  });

  it("sem OS, nem vai ao banco", async () => {
    expect((await listarLiberacoes([])).size).toBe(0);
    expect(banco.chamadas).toEqual([]);
  });

  it("banco sem a 0096: lista vazia, sem erro (a lista de OS não pode quebrar)", async () => {
    banco.erro = TABELA_QUE_FALTA;
    expect((await listarLiberacoes(["os-1"])).size).toBe(0);
  });

  it("outro erro sobe em português", async () => {
    banco.erro = { code: "40P01", message: "deadlock detected" };
    await expect(listarLiberacoes(["os-1"])).rejects.toThrow(/Outro computador/);
  });
});

/**
 * #1177: o "quanto tenho hoje" da loja (tabela `saldos_informados`).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Chamada =
  | { tipo: "delete"; tabela: string; coluna: string; valor: unknown }
  | { tipo: "upsert"; tabela: string; linha: Record<string, unknown>; opcoes: unknown }
  | { tipo: "select"; tabela: string; colunas: string; coluna: string; valor: unknown };

const estado = vi.hoisted(() => ({
  chamadas: [] as Chamada[],
  resposta: { data: null as unknown, error: null as unknown },
}));

vi.mock("./supabase", () => ({
  supabase: {
    from: (tabela: string) => ({
      delete: () => ({
        eq: async (coluna: string, valor: unknown) => {
          estado.chamadas.push({ tipo: "delete", tabela, coluna, valor });
          return { error: estado.resposta.error };
        },
      }),
      upsert: async (linha: Record<string, unknown>, opcoes: unknown) => {
        estado.chamadas.push({ tipo: "upsert", tabela, linha, opcoes });
        return { error: estado.resposta.error };
      },
      select: (colunas: string) => ({
        eq: (coluna: string, valor: unknown) => ({
          maybeSingle: async () => {
            estado.chamadas.push({ tipo: "select", tabela, colunas, coluna, valor });
            return estado.resposta;
          },
        }),
      }),
    }),
  },
}));

const { buscarSaldoInformado, salvarSaldoInformado, apagarSaldoInformado } = await import("./saldoInformado");

beforeEach(() => {
  estado.chamadas.length = 0;
  estado.resposta = { data: null, error: null };
});

describe("buscarSaldoInformado", () => {
  it("lê as colunas da loja e converte o numeric que chega como texto", async () => {
    estado.resposta = {
      data: { loja_id: "loja-1", valor: "-1234.50", informado_em: "2026-11-17", atualizado_em: "2026-11-17T12:00:00Z" },
      error: null,
    };
    expect(await buscarSaldoInformado("loja-1")).toEqual({
      loja_id: "loja-1",
      valor: -1234.5,
      informado_em: "2026-11-17",
      atualizado_em: "2026-11-17T12:00:00Z",
    });
    expect(estado.chamadas[0]).toEqual({
      tipo: "select",
      tabela: "saldos_informados",
      colunas: "loja_id, valor, informado_em, atualizado_em",
      coluna: "loja_id",
      valor: "loja-1",
    });
  });

  it("sem linha devolve null", async () => {
    expect(await buscarSaldoInformado("loja-1")).toBeNull();
  });

  it("lança o erro (a tela decide)", async () => {
    estado.resposta = { data: null, error: new Error("sem rede") };
    await expect(buscarSaldoInformado("loja-1")).rejects.toThrow("sem rede");
  });
});

describe("salvarSaldoInformado", () => {
  it("grava por loja, com o dia informado e a hora de atualização", async () => {
    await salvarSaldoInformado("loja-1", -300.25, "2026-11-17");
    expect(estado.chamadas).toHaveLength(1);
    const c = estado.chamadas[0];
    if (c.tipo !== "upsert") throw new Error("esperava upsert");
    expect(c.tabela).toBe("saldos_informados");
    expect(c.linha).toMatchObject({ loja_id: "loja-1", valor: -300.25, informado_em: "2026-11-17" });
    expect(typeof c.linha.atualizado_em).toBe("string");
    expect(c.opcoes).toEqual({ onConflict: "loja_id" });
  });

  it("lança o erro do banco", async () => {
    estado.resposta = { data: null, error: new Error("ruim") };
    await expect(salvarSaldoInformado("loja-1", 10, "2026-11-17")).rejects.toThrow("ruim");
  });
});

describe("apagarSaldoInformado", () => {
  it("apaga só a linha da loja", async () => {
    await apagarSaldoInformado("loja-1");
    expect(estado.chamadas).toEqual([{ tipo: "delete", tabela: "saldos_informados", coluna: "loja_id", valor: "loja-1" }]);
  });

  it("lança o erro do banco", async () => {
    estado.resposta = { data: null, error: new Error("sem permissão") };
    await expect(apagarSaldoInformado("loja-1")).rejects.toThrow("sem permissão");
  });
});

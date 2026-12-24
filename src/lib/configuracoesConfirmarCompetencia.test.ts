/**
 * O "confirmei o mês" da alíquota grava pela função do banco
 * `confirmar_competencia_fiscal` (migration 0110), não por upsert direto: a
 * configuração fiscal da loja passou a ser só do admin da loja.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  rpc: [] as { nome: string; args: Record<string, unknown> }[],
  upserts: [] as string[],
  erro: null as unknown,
}));

vi.mock("./supabase", () => ({
  supabase: {
    from: (tabela: string) => ({
      upsert: async () => {
        estado.upserts.push(tabela);
        return { error: null };
      },
    }),
    rpc: async (nome: string, args: Record<string, unknown>) => {
      estado.rpc.push({ nome, args });
      return { error: estado.erro };
    },
  },
}));

import { confirmarAliquotaCompetencia, confirmarTributosDoMes } from "./configuracoes";

beforeEach(() => {
  estado.rpc = [];
  estado.upserts = [];
  estado.erro = null;
});

describe("confirmar a competência fiscal", () => {
  it("a alíquota do mês vai pela função do banco, só com a coluna da alíquota", async () => {
    await confirmarAliquotaCompetencia("loja-1", "2026-12-01");
    expect(estado.upserts).toEqual([]);
    expect(estado.rpc).toEqual([
      {
        nome: "confirmar_competencia_fiscal",
        args: { p_loja_id: "loja-1", p_campo: "competencia_aliquota_confirmada", p_competencia: "2026-12-01" },
      },
    ]);
  });

  it("os tributos do mês também", async () => {
    await confirmarTributosDoMes("loja-1", "2026-12-01");
    expect(estado.upserts).toEqual([]);
    expect(estado.rpc[0].args).toMatchObject({ p_campo: "competencia_tributos_confirmada" });
  });

  it("erro do banco sobe (quem chama decide se tolera)", async () => {
    estado.erro = { message: "sem acesso" };
    await expect(confirmarAliquotaCompetencia("loja-1", "2026-12-01")).rejects.toEqual({ message: "sem acesso" });
  });
});

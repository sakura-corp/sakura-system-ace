import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContaReceber } from "@/types/contaReceber";

// #1195, decisão 3: "Receber" em Contas a Receber numa transação só, no banco
// (`receber_conta_receber`): a tela manda o valor que MOSTROU, e o banco
// recusa se uma correção mudou a conta no meio. Nada de lançar no Caixa e
// depois marcar a conta em dois passos.

const chamadas: { tipo: string; nome: string; args?: unknown }[] = [];
const banco = vi.hoisted(() => ({ erro: null as unknown }));

vi.mock("./supabase", () => ({
  supabase: {
    from: (tabela: string) => {
      chamadas.push({ tipo: "from", nome: tabela });
      const q: Record<string, unknown> = {};
      for (const m of ["insert", "update", "select", "eq"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok);
      return q;
    },
    rpc: async (nome: string, args: unknown) => {
      chamadas.push({ tipo: "rpc", nome, args });
      return banco.erro ? { data: null, error: banco.erro } : { data: "mov-1", error: null };
    },
  },
}));

const { receberConta } = await import("./contasReceber");

const conta = {
  id: "conta-1",
  loja_id: "loja-1",
  cliente_id: "cli-1",
  ordem_servico_id: "ordem-1",
  descricao: "Diferença da correção da OS 30",
  valor: 20,
  vencimento: "2026-11-30",
  status: "pendente",
} as unknown as ContaReceber;

beforeEach(() => {
  chamadas.length = 0;
  banco.erro = null;
});

describe("receberConta", () => {
  it("é UMA chamada ao banco, com o valor que a tela mostrou", async () => {
    await receberConta({ conta, valorRecebido: 20, formaPagamento: "pix", operadorId: "op-1" });
    expect(chamadas).toEqual([
      {
        tipo: "rpc",
        nome: "receber_conta_receber",
        args: {
          p_conta: "conta-1",
          p_valor_esperado: 20,
          p_valor_recebido: 20,
          p_forma_pagamento: "pix",
          p_operador: "op-1",
        },
      },
    ]);
  });

  it("forma vazia vai como nula", async () => {
    await receberConta({ conta, valorRecebido: 18, formaPagamento: "", operadorId: "op-1" });
    expect(chamadas[0].args).toMatchObject({ p_forma_pagamento: null, p_valor_recebido: 18 });
  });

  it("a recusa do banco (a conta mudou) chega à tela como erro", async () => {
    banco.erro = { code: "SKMUD", message: "O valor desta conta mudou. Atualize a tela." };
    await expect(
      receberConta({ conta, valorRecebido: 20, formaPagamento: "pix", operadorId: "op-1" }),
    ).rejects.toMatchObject({ code: "SKMUD" });
  });
});

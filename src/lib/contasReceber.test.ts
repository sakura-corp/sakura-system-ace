import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContaReceber } from "@/types/contaReceber";

// #1195, decisão 3: "Receber" em Contas a Receber numa transação só, no banco
// (`receber_conta_receber`): a tela manda o valor que MOSTROU, e o banco
// recusa se uma correção mudou a conta no meio. Nada de lançar no Caixa e
// depois marcar a conta em dois passos.
//
// Parecer de 14/12: quem recebeu vem do login (o programa não manda mais o
// operador); o recebido diferente da conta vai com a escolha da tela
// (`p_diferenca`); e o recebimento no cartão grava a taxa da maquininha,
// pendurada na Entrada, como no faturamento (se falhar, volta um aviso).

const chamadas: { tipo: string; nome: string; args?: Record<string, unknown> }[] = [];
const banco = vi.hoisted(() => ({
  erro: null as unknown,
  tabela: [] as unknown[],
  erroAoGravarTaxa: null as unknown,
}));

vi.mock("./supabase", () => ({
  supabase: {
    from: (tabela: string) => {
      chamadas.push({ tipo: "from", nome: tabela });
      const q: Record<string, unknown> = {};
      for (const m of ["insert", "update", "select", "eq"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) =>
        Promise.resolve({
          data: tabela === "configuracoes_taxas_maquininha" ? banco.tabela : null,
          error: null,
        }).then(ok, erro);
      return q;
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      chamadas.push({ tipo: "rpc", nome, args });
      if (nome === "registrar_taxa_do_cartao") {
        return banco.erroAoGravarTaxa ? { data: null, error: banco.erroAoGravarTaxa } : { data: null, error: null };
      }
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

const TABELA_DEBITO = [
  { forma: "cartao_debito", parcelas: 1, taxa_percentual: 2, prazo_dias: 1, recebe_tudo_de_uma_vez: true },
];

beforeEach(() => {
  chamadas.length = 0;
  banco.erro = null;
  banco.tabela = [];
  banco.erroAoGravarTaxa = null;
});

describe("receberConta", () => {
  it("é UMA chamada ao banco, com o valor que a tela mostrou, sem operador", async () => {
    const r = await receberConta({ conta, valorRecebido: 20, formaPagamento: "pix" });
    expect(chamadas).toEqual([
      {
        tipo: "rpc",
        nome: "receber_conta_receber",
        args: {
          p_conta: "conta-1",
          p_valor_esperado: 20,
          p_valor_recebido: 20,
          p_forma_pagamento: "pix",
          p_diferenca: null,
        },
      },
    ]);
    expect(r).toEqual({ avisoTaxa: null });
  });

  it("o recebido a menos vai com a escolha da tela (o restante fica a receber, ou abate)", async () => {
    await receberConta({ conta, valorRecebido: 5, formaPagamento: "pix", diferenca: "fica_pendente" });
    expect(chamadas[0].args).toMatchObject({ p_valor_recebido: 5, p_diferenca: "fica_pendente" });
    chamadas.length = 0;
    await receberConta({ conta, valorRecebido: 5, formaPagamento: "pix", diferenca: "abater" });
    expect(chamadas[0].args).toMatchObject({ p_diferenca: "abater" });
  });

  it("forma vazia vai como nula (o banco recusa)", async () => {
    await receberConta({ conta, valorRecebido: 18, formaPagamento: "" });
    expect(chamadas[0].args).toMatchObject({ p_forma_pagamento: null, p_valor_recebido: 18 });
  });

  it("a recusa do banco (a conta mudou) chega à tela como erro, e não grava taxa", async () => {
    banco.erro = { code: "SKMUD", message: "O valor desta conta mudou. Atualize a tela." };
    banco.tabela = TABELA_DEBITO;
    await expect(
      receberConta({ conta, valorRecebido: 20, formaPagamento: "cartao_debito" }),
    ).rejects.toMatchObject({ code: "SKMUD" });
    expect(chamadas.some((c) => c.nome === "registrar_taxa_do_cartao")).toBe(false);
  });

  it("no cartão, grava a taxa da maquininha na Entrada que o banco lançou", async () => {
    banco.tabela = TABELA_DEBITO;
    const r = await receberConta({ conta, valorRecebido: 100, formaPagamento: "cartao_debito" });
    const taxa = chamadas.find((c) => c.nome === "registrar_taxa_do_cartao");
    expect(taxa?.args).toMatchObject({
      p_movimento: "mov-1",
      p_forma: "cartao_debito",
      p_parcelas: 1,
      p_valor_bruto: 100,
      p_valor_taxa: 2,
      p_valor_liquido: 98,
    });
    expect(r).toEqual({ avisoTaxa: null });
  });

  it("no Pix, nem lê a tabela de taxas", async () => {
    banco.tabela = TABELA_DEBITO;
    await receberConta({ conta, valorRecebido: 20, formaPagamento: "pix" });
    expect(chamadas.map((c) => c.nome)).toEqual(["receber_conta_receber"]);
  });

  it("se gravar a taxa falhar, a conta continua recebida e volta o aviso pra tela", async () => {
    banco.tabela = TABELA_DEBITO;
    banco.erroAoGravarTaxa = { message: "new row violates row-level security policy" };
    const r = await receberConta({ conta, valorRecebido: 100, formaPagamento: "cartao_debito" });
    expect(r.avisoTaxa).toMatch(/^A conta foi recebida, mas a taxa da maquininha não foi guardada/);
  });
});

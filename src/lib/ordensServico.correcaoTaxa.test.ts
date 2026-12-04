import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrdemServico } from "@/types/os";
import type { TaxaMaquininha } from "@/schemas/taxaMaquininha";

// #1195, decisão 1: na correção de OS faturada, a diferença "paga agora" no
// cartão grava a taxa da maquininha e as datas em que cai, igual ao
// faturamento (#387). A taxa é INFORMAÇÃO: se falhar, a correção continua
// feita e volta um aviso.

const rpcs: { nome: string; args: Record<string, unknown> }[] = [];
const banco = vi.hoisted(() => ({
  tabela: [] as unknown[],
  linha: null as unknown,
  movimento: null as unknown,
  erroAoGravarTaxa: null as unknown,
}));

vi.mock("./supabase", () => ({
  supabase: {
    from: (tabela: string) => {
      const q: Record<string, unknown> = {};
      let resposta: () => { data: unknown; error: unknown } = () => ({ data: null, error: null });
      q.select = () => {
        if (tabela === "configuracoes_taxas_maquininha") resposta = () => ({ data: banco.tabela, error: null });
        if (tabela === "ordens_servico_trocas") resposta = () => ({ data: banco.linha, error: null });
        if (tabela === "caixa_movimentos") resposta = () => ({ data: banco.movimento, error: null });
        return q;
      };
      q.eq = () => q;
      q.maybeSingle = () => Promise.resolve(resposta());
      q.single = () => Promise.resolve(resposta());
      q.then = (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) =>
        Promise.resolve(resposta()).then(ok, erro);
      return q;
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcs.push({ nome, args });
      if (nome === "corrigir_os_faturada") return { data: "linha-1", error: null };
      if (nome === "registrar_taxa_do_cartao" && banco.erroAoGravarTaxa) {
        return { data: null, error: banco.erroAoGravarTaxa };
      }
      return { data: null, error: null };
    },
  },
}));
vi.mock("./depositos", () => ({ buscarDepositoPadraoId: async () => "deposito-1" }));

const { corrigirOrdemFaturada } = await import("./ordensServico");

const os = {
  id: "ordem-1",
  loja_id: "loja-1",
  cliente_id: "cli-1",
  numero: 30,
  status: "faturada",
  tipo: "os",
} as unknown as OrdemServico;

// Taxas inventadas (nenhuma loja de verdade).
const tabela: TaxaMaquininha[] = [
  { forma: "cartao_debito", parcelas: 1, taxa_percentual: 2, prazo_dias: 1, recebe_tudo_de_uma_vez: false },
  { forma: "cartao_credito", parcelas: 1, taxa_percentual: 3, prazo_dias: 30, recebe_tudo_de_uma_vez: false },
];

function correcao(acerto: "pago_agora" | "a_receber" | "devolvido", forma: string | null) {
  return {
    ordem: os,
    itens: [],
    motivo: "faltou o alinhamento",
    totalFaturado: 100,
    acerto,
    formaPagamento: forma,
    vencimento: acerto === "a_receber" ? "2026-11-30" : null,
    hoje: "2026-11-18",
    chave: "chave-1",
    aceitaEstoqueNegativo: false,
    operadorId: "op-1",
  };
}

const gravacoesDeTaxa = () => rpcs.filter((r) => r.nome === "registrar_taxa_do_cartao");

beforeEach(() => {
  rpcs.length = 0;
  banco.tabela = tabela;
  banco.linha = { caixa_movimento_id: "mov-9", total_antes: 100, total_depois: 150 };
  banco.movimento = { valor: 50 };
  banco.erroAoGravarTaxa = null;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 15, 0, 0));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("corrigirOrdemFaturada: a taxa da maquininha na diferença paga agora", () => {
  it("no crédito, grava a taxa da Entrada da diferença (50), como no faturamento", async () => {
    const resultado = await corrigirOrdemFaturada(correcao("pago_agora", "cartao_credito"));
    expect(resultado).toEqual({ avisoTaxa: null });
    expect(gravacoesDeTaxa()).toHaveLength(1);
    expect(gravacoesDeTaxa()[0].args).toMatchObject({
      p_movimento: "mov-9",
      p_forma: "cartao_credito",
      p_parcelas: 1,
      p_taxa_percentual: 3,
      p_valor_bruto: 50,
      p_valor_taxa: 1.5,
      p_valor_liquido: 48.5,
      p_recebimentos: [{ numero: 1, data_prevista: "2026-12-18", valor: 48.5 }],
    });
    // A taxa vem DEPOIS da correção (pendurada no lançamento que ela criou).
    expect(rpcs.map((r) => r.nome)).toEqual(["corrigir_os_faturada", "registrar_taxa_do_cartao"]);
  });

  it("a taxa é do valor da ENTRADA lançada, não da conta refeita pelos totais (revisão)", async () => {
    // Meio centavo nos itens: os totais gravados arredondados um a um dão
    // 4,99, mas o banco lançou round(depois − antes) = 5,00.
    banco.linha = { caixa_movimento_id: "mov-9", total_antes: 5, total_depois: 9.99 };
    banco.movimento = { valor: 5 };
    await corrigirOrdemFaturada(correcao("pago_agora", "cartao_credito"));
    expect(gravacoesDeTaxa()[0].args).toMatchObject({ p_valor_bruto: 5 });
  });

  it("no débito também", async () => {
    await corrigirOrdemFaturada(correcao("pago_agora", "cartao_debito"));
    expect(gravacoesDeTaxa()[0].args).toMatchObject({ p_forma: "cartao_debito", p_valor_taxa: 1, p_valor_bruto: 50 });
  });

  it("no Pix, a receber e na devolução, nenhuma taxa", async () => {
    await corrigirOrdemFaturada(correcao("pago_agora", "pix"));
    await corrigirOrdemFaturada(correcao("a_receber", null));
    await corrigirOrdemFaturada(correcao("devolvido", "cartao_credito"));
    expect(gravacoesDeTaxa()).toHaveLength(0);
  });

  it("a loja sem a taxa informada: nada gravado e sem aviso", async () => {
    banco.tabela = [];
    const resultado = await corrigirOrdemFaturada(correcao("pago_agora", "cartao_credito"));
    expect(gravacoesDeTaxa()).toHaveLength(0);
    expect(resultado).toEqual({ avisoTaxa: null });
  });

  it("se gravar a taxa falhar, a correção não volta atrás: volta um aviso", async () => {
    banco.erroAoGravarTaxa = { message: "sem permissão" };
    const resultado = await corrigirOrdemFaturada(correcao("pago_agora", "cartao_credito"));
    expect(resultado.avisoTaxa).toMatch(/A OS foi corrigida, mas a taxa da maquininha não foi guardada/);
  });
});

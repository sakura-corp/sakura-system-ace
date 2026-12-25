import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NovoItemOS, OrdemServico } from "@/types/os";
import { MENSAGEM_SEM_CONEXAO, mensagemDeErro } from "./errors";

// #1326: criar a ordem (cabeçalho + itens + baixa) é UMA chamada ao banco
// (`criar_ordem`, 0114). O programa não grava nem apaga nada por conta própria,
// e o `from` de mentira explode de propósito. A regra (estoque, repetição) é do
// banco: supabase/scripts/testar-criar-ordem.sql.

const sb = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(() => {
    throw new Error("a criação não grava tabela direto");
  }),
}));
vi.mock("./supabase", () => ({ supabase: sb }));

const { criarOrdem, criarOrcamento, criarOrcamentoBalcao, registrarVendaBalcao, OrdemJaGravadaError } =
  await import("./ordensServico");

const item: NovoItemOS = {
  tipo: "peca",
  peca_id: "peca-1",
  servico_id: null,
  tecnico_id: null,
  descricao: "Palheta",
  quantidade: 2,
  preco_unitario: 35,
  desconto: 0,
};
const cabecalho = {
  cliente_id: "cliente-1",
  veiculo_id: "carro-1",
  vendedor_id: null,
  km_entrada: 10,
  descricao_problema: null,
  status: "em_andamento" as const,
};
const gravada = { id: "chave-1", numero: 17, status: "em_andamento", tipo: "os" } as OrdemServico;
const pagamento = { pagamentos: [{ formaPagamento: "pix", valor: 70 }], parcelas: 1, previsaoRecebimento: null };

const chamada = (i = 0) => sb.rpc.mock.calls[i] as [string, { p_ordem: Record<string, unknown>; p_itens: unknown }];

beforeEach(() => {
  sb.rpc.mockReset();
  sb.rpc.mockResolvedValue({ data: gravada, error: null });
});

describe("criar a ordem numa chamada só", () => {
  it("criarOrdem manda cabeçalho e itens juntos, com a chave da janela como id", async () => {
    const criada = await criarOrdem(cabecalho, [item], "op-1", "loja-1", "chave-1");
    expect(criada).toEqual(gravada);
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(chamada()).toEqual([
      "criar_ordem",
      {
        p_ordem: {
          ...cabecalho,
          id: "chave-1",
          criado_por_id: "op-1",
          atualizado_por_id: "op-1",
          loja_id: "loja-1",
        },
        p_itens: [item],
      },
    ]);
  });

  it("sem chave, cada chamada ganha uma nova", async () => {
    await criarOrdem(cabecalho, [item], "op-1", "loja-1");
    await criarOrdem(cabecalho, [item], "op-1", "loja-1");
    expect(chamada(0)[1].p_ordem.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(chamada(1)[1].p_ordem.id).not.toBe(chamada(0)[1].p_ordem.id);
  });

  it("criarOrcamento nasce orçamento, com a validade", async () => {
    const dados: Parameters<typeof criarOrcamento>[0] & { status?: string } = { ...cabecalho };
    delete dados.status;
    await criarOrcamento(dados, [item], "2027-01-31", "op-1", "loja-1", "chave-2");
    expect(chamada()[1].p_ordem).toMatchObject({ id: "chave-2", status: "orcamento", validade: "2027-01-31" });
  });

  it("o orçamento do balcão leva a chave e o tipo", async () => {
    await criarOrcamentoBalcao(
      { cliente_id: "c", vendedor_id: null },
      [item],
      "2027-01-31",
      "op-1",
      "loja-1",
      "chave-3",
    );
    expect(chamada()[1].p_ordem).toMatchObject({ id: "chave-3", tipo: "venda_balcao", status: "orcamento" });
  });

  it("a venda de balcão cria e só então fatura", async () => {
    sb.rpc
      .mockResolvedValueOnce({ data: { ...gravada, numero: 8, tipo: "venda_balcao", status: "concluida" }, error: null })
      .mockResolvedValueOnce({ data: { valor_cobrado: 70 }, error: null });
    await registrarVendaBalcao({ cliente_id: "c", vendedor_id: null }, [item], pagamento, "op-1", "loja-1", "chave-4");
    expect(sb.rpc.mock.calls.map((c) => c[0])).toEqual(["criar_ordem", "faturar_ordem"]);
    expect(chamada()[1].p_ordem).toMatchObject({ id: "chave-4", tipo: "venda_balcao", status: "concluida" });
  });

  it("erro do banco sobe como veio (com o código) e nada mais é chamado", async () => {
    const erro = { code: "SKDES", message: 'Diga o motivo do desconto do item "Palheta".' };
    sb.rpc.mockResolvedValue({ data: null, error: erro });
    await expect(criarOrdem(cabecalho, [item], "op-1", "loja-1")).rejects.toBe(erro);
    await expect(
      registrarVendaBalcao({ cliente_id: "c", vendedor_id: null }, [item], pagamento, "op", "loja"),
    ).rejects.toBe(erro);
    expect(sb.rpc.mock.calls.every((c) => c[0] === "criar_ordem")).toBe(true);
  });

  it("sem rede, a pessoa lê a frase de sempre e não fatura", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: { message: "TypeError: Failed to fetch", code: "" } });
    const erro = await registrarVendaBalcao(
      { cliente_id: "c", vendedor_id: null },
      [item],
      pagamento,
      "op",
      "loja",
      "chave-5",
    ).catch((e: unknown) => e);
    expect(mensagemDeErro(erro)).toBe(MENSAGEM_SEM_CONEXAO);
    expect(sb.rpc).toHaveBeenCalledTimes(1);
  });

  it("ordem que já tinha sido gravada (SKJAG) vira um erro próprio, com a frase do banco", async () => {
    sb.rpc.mockResolvedValue({
      data: null,
      error: { code: "SKJAG", message: "A Venda 8 já tinha sido gravada." },
    });
    const erro = await registrarVendaBalcao(
      { cliente_id: "c", vendedor_id: null },
      [item],
      pagamento,
      "op",
      "loja",
      "chave-6",
    ).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(OrdemJaGravadaError);
    expect(mensagemDeErro(erro)).toBe("A Venda 8 já tinha sido gravada.");
    expect(sb.rpc).toHaveBeenCalledTimes(1);
  });
});

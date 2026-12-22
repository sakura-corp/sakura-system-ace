import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemOS, NovoItemOS, OrdemServico } from "@/types/os";
import { mensagemDeErro } from "./errors";

// #706: adicionar item, corrigir item e aprovar orçamento passaram a ser UMA
// chamada ao banco cada (funções da migration 0071), que trava a linha da OS e
// faz tudo numa transação. Aqui só se confere o que a lib manda e como ela
// reage à resposta; a regra em si (estoque, nome do documento, trava) é do banco
// e é provada em supabase/scripts/testar-*.sql. O `from` de mentira explode de
// propósito: se a lib voltar a ler a situação da ordem ou a gravar item/estoque
// por conta própria, o teste reprova.

const sb = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
}));
vi.mock("./supabase", () => ({ supabase: sb }));
vi.mock("./depositos", () => ({ buscarDepositoPadraoId: async () => "deposito-1" }));
const caixa = vi.hoisted(() => ({ criarMovimentoCaixa: vi.fn() }));
const receber = vi.hoisted(() => ({ criarContaReceber: vi.fn() }));
vi.mock("./caixa", () => caixa);
vi.mock("./contasReceber", () => receber);

const {
  adicionarItensOrdem,
  aprovarOrcamento,
  cadastrarPecaDoItem,
  editarItemOrdem,
  faturarOrdem,
  OrdemMudouError,
  registrarVendaBalcao,
  PecaNaoLigadaNaAprovacaoError,
  reabrirOrcamento,
} = await import("./ordensServico");

const pneu: NovoItemOS = {
  tipo: "peca",
  peca_id: "pneu",
  servico_id: null,
  tecnico_id: null,
  descricao: "Pneu 175/70 R13",
  quantidade: 4,
  preco_unitario: 300,
  desconto: 0,
};

const ordemAprovada = {
  id: "ordem-1",
  loja_id: "loja-1",
  numero: 18,
  status: "em_andamento",
} as unknown as OrdemServico;

beforeEach(() => {
  sb.rpc.mockReset();
  sb.from.mockReset();
  caixa.criarMovimentoCaixa.mockReset();
  receber.criarContaReceber.mockReset();
  sb.from.mockImplementation((tabela: string) => {
    throw new Error(`a lib não podia ler/gravar "${tabela}" direto`);
  });
});

describe("adicionarItensOrdem", () => {
  it("manda os itens numa chamada só ao banco, sem ler a situação nem gravar direto", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: null });
    await adicionarItensOrdem("ordem-1", [pneu], "op-1");
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("adicionar_itens_ordem", {
      p_ordem: "ordem-1",
      p_itens: [pneu],
      p_operador: "op-1",
    });
    expect(sb.from).not.toHaveBeenCalled();
  });

  it("erro do banco sobe pra tela", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: { message: "Esta ordem não foi encontrada" } });
    await expect(adicionarItensOrdem("ordem-1", [pneu], "op-1")).rejects.toMatchObject({
      message: "Esta ordem não foi encontrada",
    });
  });

  it("sem itens só marca quem mexeu na ordem, sem chamar a função dos itens", async () => {
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn(() => ({ eq }));
    sb.from.mockImplementation(() => ({ update }));
    await adicionarItensOrdem("ordem-1", [], "op-1");
    expect(sb.rpc).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({ atualizado_por_id: "op-1" });
    expect(eq).toHaveBeenCalledWith("id", "ordem-1");
  });
});

// #803: "Cadastrar agora" na nota (#655) liga a peça avulsa ao cadastro numa
// chamada só (`cadastrar_peca_do_item`, migration 0079), que trava a OS, liga e,
// se já é OS, baixa. A regra (quando baixa, a trava, tudo ou nada) é provada em
// supabase/scripts/testar-cadastrar-peca-do-item.sql.
describe("cadastrarPecaDoItem", () => {
  it("manda o item, a peça e quem mexeu numa chamada só, sem ler a ordem nem gravar direto", async () => {
    sb.rpc.mockResolvedValue({ data: true, error: null });
    expect(await cadastrarPecaDoItem("item-1", "peca-nova", "op-1")).toBe(true);
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("cadastrar_peca_do_item", {
      p_item: "item-1",
      p_peca: "peca-nova",
      p_operador: "op-1",
    });
    expect(sb.from).not.toHaveBeenCalled();
  });

  it("o banco diz que o item já não era avulso (outro computador ligou): devolve false", async () => {
    sb.rpc.mockResolvedValue({ data: false, error: null });
    expect(await cadastrarPecaDoItem("item-1", "peca-nova", "op-1")).toBe(false);
  });

  it("erro do banco (sem depósito ativo, por exemplo) sobe pra tela: nada foi ligado", async () => {
    sb.rpc.mockResolvedValue({
      data: null,
      error: { message: "Nenhum depósito ativo encontrado pra essa loja." },
    });
    await expect(cadastrarPecaDoItem("item-1", "peca-nova", "op-1")).rejects.toMatchObject({
      message: "Nenhum depósito ativo encontrado pra essa loja.",
    });
  });
});

describe("editarItemOrdem", () => {
  const item = { ...pneu, id: "item-1", ordem_servico_id: "ordem-1" } as unknown as ItemOS;

  it("manda o item e o patch numa chamada só, sem ler a ordem nem gravar direto", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: null });
    const patch = { ...pneu, quantidade: 5 };
    await editarItemOrdem(item, patch, "op-1");
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("editar_item_ordem", {
      p_item: "item-1",
      p_patch: patch,
      p_operador: "op-1",
    });
    expect(sb.from).not.toHaveBeenCalled();
  });

  it("erro do banco sobe pra tela", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: { message: "Este item não foi encontrado" } });
    await expect(editarItemOrdem(item, pneu, "op-1")).rejects.toMatchObject({
      message: "Este item não foi encontrado",
    });
  });
});

describe("aprovarOrcamento", () => {
  it("manda a aprovação e os vínculos (com os nomes do banco) numa chamada só e devolve a OS", async () => {
    sb.rpc.mockResolvedValue({ data: { ordem: ordemAprovada, nao_ligados: [] }, error: null });
    const aprovada = await aprovarOrcamento({ id: "ordem-1" }, "Maria", "op-2", [
      { itemId: "item-9", pecaId: "valvula" },
    ]);
    expect(aprovada).toBe(ordemAprovada);
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("aprovar_orcamento", {
      p_ordem: "ordem-1",
      p_aprovado_por: "Maria",
      p_operador: "op-2",
      p_vinculos: [{ item_id: "item-9", peca_id: "valvula" }],
    });
    expect(sb.from).not.toHaveBeenCalled();
  });

  it("sem vínculos manda a lista vazia", async () => {
    sb.rpc.mockResolvedValue({ data: { ordem: ordemAprovada, nao_ligados: [] }, error: null });
    await aprovarOrcamento({ id: "ordem-1" }, "Maria", "op-2");
    expect(sb.rpc).toHaveBeenCalledWith(
      "aprovar_orcamento",
      expect.objectContaining({ p_vinculos: [] }),
    );
  });

  it("resposta nula (já aprovado ou recusado em outro computador) vira o aviso de já respondido", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: null });
    await expect(aprovarOrcamento({ id: "ordem-1" }, "Maria", "op-2")).rejects.toThrow(
      /já foi aprovado ou recusado/,
    );
  });

  it("erro do banco diz que o orçamento NÃO foi aprovado (aprovação e baixa são uma transação)", async () => {
    sb.rpc.mockResolvedValue({
      data: null,
      error: { message: "Nenhum depósito ativo", code: "P0001" },
    });
    await expect(aprovarOrcamento({ id: "ordem-1" }, "Maria", "op-2")).rejects.toThrow(
      /^O orçamento não foi aprovado e continua orçamento: Nenhum depósito ativo/,
    );
  });

  it("erro sem código do Postgres (rede, tempo esgotado) sobe como veio: a aprovação pode ter entrado", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: { message: "TypeError: fetch failed", code: "" } });
    const erro = await aprovarOrcamento({ id: "ordem-1" }, "Maria", "op-2").catch((e: unknown) => e);
    expect(erro).toMatchObject({ message: "TypeError: fetch failed" });
    expect((erro as Error).message).not.toMatch(/continua orçamento/);
  });

  it("limpa o \"aprovado por\" antes de mandar (o trim do banco não tira tab nem quebra de linha)", async () => {
    sb.rpc.mockResolvedValue({ data: { ordem: ordemAprovada, nao_ligados: [] }, error: null });
    await aprovarOrcamento({ id: "ordem-1" }, " \tMaria\n", "op-2");
    expect(sb.rpc).toHaveBeenCalledWith(
      "aprovar_orcamento",
      expect.objectContaining({ p_aprovado_por: "Maria" }),
    );
  });

  it("peça que não ligou ao cadastro: erro com a descrição e a OS aprovada", async () => {
    sb.rpc.mockResolvedValue({
      data: {
        ordem: ordemAprovada,
        nao_ligados: [{ id: "item-9", descricao: "Válvula de bico" }],
      },
      error: null,
    });
    const erro = await aprovarOrcamento({ id: "ordem-1" }, "Maria", "op-2", [
      { itemId: "item-9", pecaId: "valvula" },
    ]).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(PecaNaoLigadaNaAprovacaoError);
    expect((erro as { ordem: OrdemServico }).ordem).toBe(ordemAprovada);
    expect((erro as Error).message).toMatch(/OS 18 foi aprovada.*"Válvula de bico".*não foi ligada/s);
  });
});

// #803 (caso 2) e Leva 9 · 0.5: faturar é UMA chamada ao banco (`faturar_ordem`,
// migration 0106), que trava a OS, confere o total que a tela mostrou e lança
// OS, Caixa, taxa da maquininha e conta a receber numa transação só. O
// programa não lança mais nada por conta própria.
describe("faturarOrdem", () => {
  const os = {
    id: "ordem-1",
    loja_id: "loja-1",
    cliente_id: "cli-1",
    numero: 18,
    status: "concluida",
    tipo: "os",
  } as unknown as OrdemServico;
  const pix = [{ formaPagamento: "pix" as const, valor: 1200 }];

  it("manda as formas, o total dos itens e o operador numa chamada só, sem gravar nada direto", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: null });
    await faturarOrdem(os, pix, 1, null, "op-1", 1200);
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("faturar_ordem", {
      p_ordem: "ordem-1",
      p_linhas: [{ forma: "pix", valor: 1200, parcelas: 1 }],
      p_receber_em: null,
      p_total_da_tela: 1200,
      p_dia: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      p_forma_resumo: "Pix",
      p_operador: "op-1",
    });
    expect(sb.from).not.toHaveBeenCalled();
    expect(caixa.criarMovimentoCaixa).not.toHaveBeenCalled();
    expect(receber.criarContaReceber).not.toHaveBeenCalled();
  });

  it("não manda valor calculado: o valor da linha é o combinado ANTES dos juros", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: null });
    await faturarOrdem(
      os,
      [
        { formaPagamento: "pix", valor: 300 },
        { formaPagamento: "cartao_credito", valor: 1195, parcelas: 3 },
      ],
      3,
      null,
      "op-1",
      1495,
    );
    expect(sb.rpc.mock.calls[0][1].p_linhas).toEqual([
      { forma: "pix", valor: 300, parcelas: 1 },
      { forma: "cartao_credito", valor: 1195, parcelas: 3 },
    ]);
    expect(sb.rpc.mock.calls[0][1].p_forma_resumo).toBe("Pix + Cartão de crédito");
  });

  it("sem parcelas na linha: o crédito usa as do faturamento e as outras formas, 1", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: null });
    await faturarOrdem(
      os,
      [
        { formaPagamento: "cartao_credito", valor: 100 },
        { formaPagamento: "cartao_debito", valor: 50 },
      ],
      4,
      null,
      "op-1",
      150,
    );
    expect(sb.rpc.mock.calls[0][1].p_linhas).toEqual([
      { forma: "cartao_credito", valor: 100, parcelas: 4 },
      { forma: "cartao_debito", valor: 50, parcelas: 1 },
    ]);
  });

  // A tela lê os juros ao abrir; se o gerente mudar a tabela nesse meio tempo, o
  // banco grava com o juro novo. Já está gravado certo: é aviso, nunca tranca.
  it("juros mudaram com a janela aberta: avisa o que a tela mostrou e o que ficou gravado", async () => {
    sb.rpc.mockResolvedValue({ data: { valor_cobrado: 530 }, error: null });
    const credito = [{ formaPagamento: "cartao_credito", valor: 500, parcelas: 3, cobradoNaTela: 525 }];
    const { avisoTaxa } = await faturarOrdem(os, credito, 3, null, "op-1", 500);
    expect(avisoTaxa).toMatch(/OS 18 foi faturada.*525,00.*530,00/s);
    // só confere: o valor da tela não vai pro banco
    expect(sb.rpc.mock.calls[0][1].p_linhas).toEqual([
      { forma: "cartao_credito", valor: 500, parcelas: 3 },
    ]);
  });

  it("um centavo por forma é só arredondamento: não avisa; sem resposta do banco também não", async () => {
    const credito = [{ formaPagamento: "cartao_credito", valor: 1, parcelas: 3, cobradoNaTela: 1 }];
    sb.rpc.mockResolvedValue({ data: { valor_cobrado: 1.01 }, error: null });
    expect((await faturarOrdem(os, credito, 3, null, "op-1", 1)).avisoTaxa).toBeNull();
    sb.rpc.mockResolvedValue({ data: { valor_cobrado: 1.02 }, error: null });
    expect((await faturarOrdem(os, credito, 3, null, "op-1", 1)).avisoTaxa).not.toBeNull();
    sb.rpc.mockResolvedValue({ data: null, error: null });
    expect((await faturarOrdem(os, credito, 3, null, "op-1", 1)).avisoTaxa).toBeNull();
  });

  it("a trava das conferências (0101) recusa: o erro chega inteiro, com a frase que a janela mostra", async () => {
    sb.rpc.mockResolvedValue({
      data: null,
      error: { code: "SK108", message: "trava_conferencia:km_faltando" },
    });
    const erro = await faturarOrdem(os, pix, 1, null, "op-1", 1200).catch((e: unknown) => e);
    expect(erro).not.toBeInstanceOf(OrdemMudouError);
    expect(mensagemDeErro(erro)).toMatch(/falta a quilometragem.*Liberar mesmo assim/s);
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.from).not.toHaveBeenCalled();
  });

  it("manda o total da tela sem arredondar (o meio centavo de 1,5 × 85,35 não pode virar 128,02)", async () => {
    // Revisão da #803: arredondar aqui e lá separados recusava pra sempre uma
    // OS com quantidade quebrada. O banco compara pela diferença.
    sb.rpc.mockResolvedValue({ data: null, error: null });
    await faturarOrdem(os, pix, 1, null, "op-1", 1.5 * 85.35);
    expect(sb.rpc.mock.calls[0][1].p_total_da_tela).toBe(1.5 * 85.35);
  });

  it("OS que mudou em outro computador: OrdemMudouError e nada de caixa nem conta a receber", async () => {
    sb.rpc.mockResolvedValue({
      data: null,
      error: { code: "SK803", message: "Esta OS mudou em outro computador." },
    });
    const erro = await faturarOrdem(os, pix, 1, null, "op-1", 1200).catch((e) => e);
    expect(erro).toBeInstanceOf(OrdemMudouError);
    expect(erro.name).toBe("OrdemMudouError");
    expect(erro.message).toMatch(/mudou em outro computador/);
    expect(erro.message).toMatch(/Nada foi cobrado/);
    expect(caixa.criarMovimentoCaixa).not.toHaveBeenCalled();
    await expect(
      faturarOrdem(os, pix, 1, "2026-12-01", "op-1", 1200),
    ).rejects.toBeInstanceOf(OrdemMudouError);
    expect(receber.criarContaReceber).not.toHaveBeenCalled();
  });

  it("outro erro do banco sobe como veio e também não lança nada", async () => {
    const erroBanco = { code: "P0001", message: "Esta OS já foi faturada." };
    sb.rpc.mockResolvedValue({ data: null, error: erroBanco });
    await expect(faturarOrdem(os, pix, 1, null, "op-1", 1200)).rejects.toBe(erroBanco);
    expect(caixa.criarMovimentoCaixa).not.toHaveBeenCalled();
  });

  it("com previsão, é a MESMA chamada (o banco cria a conta a receber), sem nenhuma outra", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: null });
    await faturarOrdem(os, pix, 1, "2026-12-01", "op-1", 1200);
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc.mock.calls[0][1]).toMatchObject({ p_receber_em: "2026-12-01" });
    expect(receber.criarContaReceber).not.toHaveBeenCalled();
    expect(caixa.criarMovimentoCaixa).not.toHaveBeenCalled();
  });

  it("orçamento não é faturado: nem chama o banco", async () => {
    const orcamento = { ...os, status: "orcamento" } as unknown as OrdemServico;
    await expect(faturarOrdem(orcamento, pix, 1, null, "op-1", 1200)).rejects.toThrow(/Orçamento não é faturado/);
    expect(sb.rpc).not.toHaveBeenCalled();
  });
});

describe("registrarVendaBalcao", () => {
  it("fatura mandando o total dos itens da venda (a ordem nova não tem itens carregados)", async () => {
    const nova = { id: "venda-1", loja_id: "loja-1", cliente_id: "cli-1", numero: 5, tipo: "venda_balcao" };
    const single = vi.fn().mockResolvedValue({ data: nova, error: null });
    sb.from.mockImplementation(() => ({
      insert: () => ({ select: () => ({ single }) }),
    }));
    sb.rpc.mockResolvedValue({ data: null, error: null });
    await registrarVendaBalcao(
      { cliente_id: "cli-1", vendedor_id: null },
      [pneu],
      { pagamentos: [{ formaPagamento: "pix", valor: 1200 }], parcelas: 1, previsaoRecebimento: null },
      "op-1",
      "loja-1",
    );
    const fatura = sb.rpc.mock.calls.find((c) => c[0] === "faturar_ordem");
    expect(fatura?.[1]).toMatchObject({ p_ordem: "venda-1", p_total_da_tela: 1200, p_operador: "op-1" });
  });
});

// #1181: reabrir o orçamento recusado é UMA chamada (reabrir_orcamento,
// migration 0091). Com "Já aprovar agora", a aprovação de sempre vem DEPOIS,
// e se ela falhar o orçamento continua reaberto (nada se perde).
describe("reabrirOrcamento", () => {
  it("manda motivo, validade e operador numa chamada só", async () => {
    sb.rpc.mockResolvedValue({ data: "linha-1", error: null });
    const resultado = await reabrirOrcamento({ id: "ordem-1" }, "  Cliente voltou e aceitou  ", "2026-12-01", "op-2");
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("reabrir_orcamento", {
      p_ordem: "ordem-1",
      p_motivo: "Cliente voltou e aceitou",
      p_validade: "2026-12-01",
      p_operador: "op-2",
    });
    expect(resultado).toEqual({ aprovada: null, erroDaAprovacao: null });
    expect(sb.from).not.toHaveBeenCalled();
  });

  it("erro do banco ao reabrir sobe e não tenta aprovar", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: { message: "Este orçamento não está recusado", code: "P0001" } });
    await expect(
      reabrirOrcamento({ id: "ordem-1" }, "Cliente voltou", "2026-12-01", "op-2", { aprovadoPor: "o cliente" }),
    ).rejects.toMatchObject({ message: "Este orçamento não está recusado" });
    expect(sb.rpc).toHaveBeenCalledTimes(1);
  });

  it("'Já aprovar agora': reabre e depois chama a aprovação de sempre, devolvendo a OS", async () => {
    sb.rpc
      .mockResolvedValueOnce({ data: "linha-1", error: null })
      .mockResolvedValueOnce({ data: { ordem: ordemAprovada, nao_ligados: [] }, error: null });
    const resultado = await reabrirOrcamento({ id: "ordem-1" }, "Cliente voltou", "2026-12-01", "op-2", {
      aprovadoPor: " o cliente ",
    });
    expect(sb.rpc.mock.calls.map((c) => c[0])).toEqual(["reabrir_orcamento", "aprovar_orcamento"]);
    expect(sb.rpc).toHaveBeenLastCalledWith("aprovar_orcamento", {
      p_ordem: "ordem-1",
      p_aprovado_por: "o cliente",
      p_operador: "op-2",
      p_vinculos: [],
    });
    expect(resultado).toEqual({ aprovada: ordemAprovada, erroDaAprovacao: null });
  });

  it("a aprovação falhou: o orçamento fica reaberto e o erro volta pra tela", async () => {
    sb.rpc
      .mockResolvedValueOnce({ data: "linha-1", error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "Nenhum depósito ativo", code: "P0001" } });
    const resultado = await reabrirOrcamento({ id: "ordem-1" }, "Cliente voltou", "2026-12-01", "op-2", {
      aprovadoPor: "o cliente",
    });
    expect(resultado.aprovada).toBeNull();
    expect(resultado.erroDaAprovacao).toMatch(/não foi aprovado e continua orçamento: Nenhum depósito ativo/);
  });
});

describe("reabrirOrcamento — a conexão caiu na aprovação", () => {
  it("não afirma que não aprovou: pede pra conferir antes de aprovar de novo", async () => {
    sb.rpc
      .mockResolvedValueOnce({ data: "linha-1", error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "TypeError: Failed to fetch", code: "" } });
    const resultado = await reabrirOrcamento({ id: "ordem-1" }, "Cliente voltou", "2026-12-01", "op-2", {
      aprovadoPor: "o cliente",
    });
    expect(resultado.aprovada).toBeNull();
    expect(resultado.erroDaAprovacao).toMatch(/conexão caiu durante a aprovação/);
    expect(resultado.erroDaAprovacao).not.toMatch(/não foi aprovado/);
  });
});

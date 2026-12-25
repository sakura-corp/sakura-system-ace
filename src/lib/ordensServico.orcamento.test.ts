import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NovoItemOS, OrdemServico } from "@/types/os";

// Orçamento como etapa da OS (#379). A regra que mais custa se quebrar: a
// peça só sai do estoque quando o cliente APROVA — nunca ao orçar, nunca duas
// vezes. O Supabase aqui é um banco de mentira, em memória, que imita o que
// importa do de verdade: o filtro do update (`.eq("status", "orcamento")`) e
// o gatilho de número da migration 0065 (orçamento ganha `numero_orcamento`;
// o número de OS só nasce na aprovação).

type Linha = Record<string, unknown>;
const banco: Record<string, Linha[]> = {};
const falharEm = new Set<string>();
let proximoId = 1;
// Simula outro computador agindo no meio: roda uma vez, logo antes da
// próxima gravação (insert/update/delete) em qualquer tabela.
let antesDaProximaGravacao: (() => void) | null = null;

function proximoNumero(tabela: Linha[], loja: unknown, campo: string): number {
  const usados = tabela.filter((l) => l.loja_id === loja).map((l) => Number(l[campo] ?? 0));
  return Math.max(0, ...usados) + 1;
}

// O gatilho da migration 0065, do jeito que a lib enxerga.
function gatilhoNumero(linha: Linha, tabela: Linha[]) {
  const orcamento = linha.status === "orcamento" || linha.status === "recusado";
  if (orcamento) {
    linha.numero = null;
    linha.numero_orcamento ??= proximoNumero(tabela, linha.loja_id, "numero_orcamento");
  } else if (linha.numero == null) {
    linha.numero = proximoNumero(tabela, linha.loja_id, "numero");
  }
}

function construtor(tabela: string) {
  banco[tabela] ??= [];
  const linhas = banco[tabela];
  let operacao: "select" | "insert" | "update" | "delete" = "select";
  let dados: unknown;
  const filtros: [string, unknown][] = [];
  let modo: "lista" | "single" | "maybe" = "lista";

  function executar() {
    if (operacao !== "select" && antesDaProximaGravacao) {
      const outroComputador = antesDaProximaGravacao;
      antesDaProximaGravacao = null;
      outroComputador();
    }
    if (falharEm.has(`${tabela}:${operacao}`)) {
      return { data: null, error: { message: `falhou ${tabela}:${operacao}` } };
    }
    const casa = (l: Linha) => filtros.every(([c, v]) => l[c] === v);
    let resultado: Linha[] = [];
    if (operacao === "insert") {
      const novas = (Array.isArray(dados) ? dados : [dados]) as Linha[];
      for (const nova of novas) {
        const linha: Linha = { id: `id-${proximoId++}`, ...nova };
        if (tabela === "ordens_servico") {
          linha.status ??= "em_andamento";
          gatilhoNumero(linha, linhas);
        }
        linhas.push(linha);
        resultado.push(linha);
      }
    } else if (operacao === "update") {
      resultado = linhas.filter(casa);
      for (const linha of resultado) {
        Object.assign(linha, dados);
        if (tabela === "ordens_servico") gatilhoNumero(linha, linhas);
      }
    } else if (operacao === "delete") {
      resultado = linhas.filter(casa);
      banco[tabela] = linhas.filter((l) => !casa(l));
    } else {
      resultado = linhas.filter(casa);
    }
    const copia = resultado.map((l) => ({ ...l }));
    if (modo === "single") {
      return copia.length === 1
        ? { data: copia[0], error: null }
        : { data: null, error: { message: "nenhuma linha" } };
    }
    if (modo === "maybe") return { data: copia[0] ?? null, error: null };
    return { data: copia, error: null };
  }

  const q = {
    insert(d: unknown) {
      operacao = "insert";
      dados = d;
      return q;
    },
    update(d: unknown) {
      operacao = "update";
      dados = d;
      return q;
    },
    delete() {
      operacao = "delete";
      return q;
    },
    select() {
      return q;
    },
    eq(coluna: string, valor: unknown) {
      filtros.push([coluna, valor]);
      return q;
    },
    // `.is("coluna", null)`: aqui só se usa com null, que casa com `===`.
    is(coluna: string, valor: unknown) {
      filtros.push([coluna, valor]);
      return q;
    },
    single() {
      modo = "single";
      return q;
    },
    maybeSingle() {
      modo = "maybe";
      return q;
    },
    then(ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) {
      return Promise.resolve(executar()).then(ok, erro);
    },
  };
  return q;
}

// As funções do banco que o orçamento e a venda de balcão usam, do jeito que a
// lib enxerga: `criar_ordem` (0114) grava a ordem e os itens numa transação
// (falhou, não grava nada), sem baixa em orçamento; `aprovar_orcamento` (0071) só pega a linha se
// ela ainda for orçamento (senão devolve null e nada muda) e baixa as peças;
// `faturar_ordem` (0106) marca faturada e lança o Caixa na mesma transação (o
// banco de mentira faz as duas coisas, em `caixa.lancamentos`).
function rpcDeMentira(nome: string, args: Record<string, unknown>) {
  if (nome === "criar_ordem") {
    if (falharEm.has("rpc:criar_ordem")) return { data: null, error: { message: "falhou criar_ordem" } };
    const linha: Linha = { status: "em_andamento", ...(args.p_ordem as Linha) };
    gatilhoNumero(linha, (banco.ordens_servico ??= []));
    banco.ordens_servico.push(linha);
    for (const item of args.p_itens as Linha[]) {
      (banco.ordens_servico_itens ??= []).push({ id: `id-${proximoId++}`, ...item, ordem_servico_id: linha.id });
    }
    return { data: { ...linha }, error: null };
  }
  if (nome === "aprovar_orcamento") {
    // A rede cai: o fetch não chega (TypeError "Failed to fetch"), sem `code`.
    if (falharEm.has("rpc:aprovar_orcamento:rede")) throw new TypeError("Failed to fetch");
    const linha = banco.ordens_servico.find((l) => l.id === args.p_ordem);
    if (!linha || linha.status !== "orcamento") return { data: null, error: null };
    return { data: { ordem: aprovarNoBanco(linha.id as string) }, error: null };
  }
  if (nome === "faturar_ordem" || nome === "marcar_ordem_faturada") {
    if (falharEm.has("rpc:marcar_ordem_faturada")) {
      return { data: null, error: { message: "falhou marcar_ordem_faturada" } };
    }
    const linha = banco.ordens_servico.find((l) => l.id === args.p_ordem)!;
    // Como a 0086: o total da tela tem que bater com os itens gravados.
    const doBanco = (banco.ordens_servico_itens ?? [])
      .filter((i) => i.ordem_servico_id === linha.id)
      .reduce((s, i) => s + Number(i.quantidade) * Number(i.preco_unitario) - Number(i.desconto), 0);
    if (Math.abs(doBanco - Number(args.p_total_da_tela)) > 0.005) {
      return { data: null, error: { code: "SK803", message: "a OS mudou" } };
    }
    linha.status = "faturada";
    if (nome === "faturar_ordem") {
      // O Caixa sai da MESMA chamada (o programa não lança mais nada por conta própria).
      const nomeDoc = `${linha.tipo === "venda_balcao" ? "Venda" : "OS"} ${linha.numero}`;
      for (const l of args.p_linhas as { forma: string; valor: number }[]) {
        caixa.lancamentos.push({ descricao: `Faturamento da ${nomeDoc}`, valor: l.valor, forma_pagamento: l.forma });
      }
    }
    return { data: null, error: null };
  }
  if (nome === "recusar_orcamento") {
    if (falharEm.has("rpc:recusar_orcamento:sem_funcao")) {
      return { data: null, error: { code: "PGRST202", message: "Could not find the function public.recusar_orcamento" } };
    }
    if (falharEm.has("rpc:recusar_orcamento:sem_permissao")) {
      return { data: null, error: { code: "42501", message: 'Você não tem a permissão "Preço, desconto e aprovar orçamento"' } };
    }
    const linha = banco.ordens_servico.find((l) => l.id === args.p_ordem);
    if (!linha || linha.status !== "orcamento") return { data: false, error: null };
    Object.assign(linha, {
      status: "recusado",
      motivo_recusa: args.p_motivo,
      recusado_em: "2026-12-25T12:00:00Z",
      atualizado_por_id: args.p_operador,
    });
    return { data: true, error: null };
  }
  if (nome === "editar_item_ordem") {
    Object.assign(banco.ordens_servico_itens.find((l) => l.id === args.p_item)!, args.p_patch as object);
    return { data: null, error: null };
  }
  if (nome === "adicionar_itens_ordem") {
    for (const item of args.p_itens as object[]) {
      banco.ordens_servico_itens.push({ id: `id-${proximoId++}`, ordem_servico_id: args.p_ordem, ...item } as Linha);
    }
    return { data: null, error: null };
  }
  return { data: null, error: { message: `rpc desconhecida ${nome}` } };
}

vi.mock("./supabase", () => ({
  supabase: {
    from: (t: string) => construtor(t),
    rpc: async (nome: string, args: Record<string, unknown>) => rpcDeMentira(nome, args),
  },
}));
vi.mock("./depositos", () => ({ buscarDepositoPadraoId: async () => "deposito-1" }));
const caixa = vi.hoisted(() => ({ lancamentos: [] as unknown[] }));
vi.mock("./caixa", () => ({
  criarMovimentoCaixa: async (mov: unknown) => {
    caixa.lancamentos.push(mov);
  },
}));
vi.mock("./contasReceber", () => ({ criarContaReceber: async () => undefined }));

const {
  criarOrcamento,
  criarOrcamentoBalcao,
  faturarOrdem,
  recusarOrcamento,
  salvarOrcamentoBalcao,
  virarVendaDoOrcamento,
  VendaSemFaturamentoError,
  VirarVendaSemConfirmacaoError,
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
const alinhamento: NovoItemOS = {
  tipo: "servico",
  peca_id: null,
  servico_id: "alinhamento",
  tecnico_id: null,
  descricao: "Alinhamento",
  quantidade: 1,
  preco_unitario: 80,
  desconto: 0,
};
const dados = {
  cliente_id: "cliente-1",
  veiculo_id: "veiculo-1",
  km_entrada: 50_000,
  descricao_problema: "Trocar os quatro pneus",
  vendedor_id: null,
};

const estoque = () => banco.estoque_movimentos ?? [];
const ordem = (id: string) => banco.ordens_servico.find((l) => l.id === id)!;

// A aprovação de verdade é uma função do banco (`aprovar_orcamento`, #706) e
// tem teste próprio (ordensServico.rpc.test.ts e o script SQL). Aqui ela só
// prepara o cenário: a OS já aprovada, com número e a peça baixada.
function aprovarNoBanco(id: string): OrdemServico {
  const linha = ordem(id);
  Object.assign(linha, { status: "em_andamento", aprovado_por: "Maria" });
  gatilhoNumero(linha, banco.ordens_servico);
  for (const item of banco.ordens_servico_itens.filter((i) => i.ordem_servico_id === id)) {
    if (item.tipo === "peca" && item.peca_id) {
      (banco.estoque_movimentos ??= []).push({
        peca_id: item.peca_id,
        tipo: "saida",
        quantidade: item.quantidade,
        referencia: `${linha.tipo === "venda_balcao" ? "Venda" : "OS"} ${linha.numero}`,
      });
    }
  }
  return { ...linha } as unknown as OrdemServico;
}

function orcar() {
  return criarOrcamento(dados, [pneu, alinhamento], "2026-10-29", "op-1", "loja-1");
}

beforeEach(() => {
  for (const tabela of Object.keys(banco)) delete banco[tabela];
  // Uma OS 17 já existe na loja: o orçamento aprovado tem que virar a 18.
  banco.ordens_servico = [{ id: "os-17", loja_id: "loja-1", numero: 17, status: "faturada" }];
  falharEm.clear();
  antesDaProximaGravacao = null;
  caixa.lancamentos.length = 0;
  proximoId = 1;
});

describe("criarOrcamento", () => {
  it("grava como orçamento, com validade e os itens, e NÃO mexe no estoque", async () => {
    const criado = await orcar();
    expect(criado).toMatchObject({ status: "orcamento", validade: "2026-10-29", numero: null });
    expect(criado.numero_orcamento).toBe(1);
    expect(banco.ordens_servico_itens).toHaveLength(2);
    expect(estoque()).toHaveLength(0);
  });

  it("se a criação falha, não fica orçamento nenhum (tentar de novo é seguro)", async () => {
    falharEm.add("rpc:criar_ordem");
    await expect(orcar()).rejects.toBeTruthy();
    expect(banco.ordens_servico.filter((l) => l.status === "orcamento")).toHaveLength(0);
  });
});

describe("orçamento no balcão (#888)", () => {
  const consumidor = "00000000-0000-0000-0000-00000000c000";
  const pix = {
    pagamentos: [{ formaPagamento: "pix", valor: 1200 }],
    parcelas: 1,
    previsaoRecebimento: null,
  };

  async function orcarNoBalcao() {
    const criado = await criarOrcamentoBalcao(
      { cliente_id: consumidor, vendedor_id: "func-1" },
      [pneu],
      "2026-12-09",
      "op-1",
      "loja-1",
    );
    // A tela de Orçamentos tem o orçamento com os itens (listarOrcamentos).
    return {
      ...criado,
      itens: banco.ordens_servico_itens.filter((i) => i.ordem_servico_id === criado.id),
    } as unknown as OrdemServico;
  }

  it("salvar como orçamento: venda de balcão, sem veículo, no Consumidor, sem estoque e sem caixa", async () => {
    const criado = await orcarNoBalcao();
    expect(ordem(criado.id)).toMatchObject({
      tipo: "venda_balcao",
      status: "orcamento",
      veiculo_id: null,
      cliente_id: consumidor,
      vendedor_id: "func-1",
      validade: "2026-12-09",
      numero: null,
    });
    expect(criado.numero_orcamento).toBe(1);
    expect(estoque()).toHaveLength(0);
    expect(caixa.lancamentos).toHaveLength(0);
  });

  it("salvar o orçamento aberto de novo: muda o que mudou, põe o novo, sem estoque e sem caixa", async () => {
    const orcamento = await orcarNoBalcao();
    const calota: NovoItemOS = { ...pneu, peca_id: "calota", descricao: "Calota", quantidade: 1, preco_unitario: 50 };
    await salvarOrcamentoBalcao(
      orcamento,
      { cliente_id: "cliente-1", vendedor_id: null },
      [{ ...pneu, quantidade: 2 }, calota],
      "op-2",
    );
    expect(ordem(orcamento.id)).toMatchObject({ status: "orcamento", cliente_id: "cliente-1" });
    expect(banco.ordens_servico_itens.map((i) => [i.peca_id, i.quantidade])).toEqual([
      ["pneu", 2],
      ["calota", 1],
    ]);
    expect(estoque()).toHaveLength(0);
    expect(caixa.lancamentos).toHaveLength(0);
  });

  it("salvar um orçamento que já virou venda em outro computador não muda nada", async () => {
    const orcamento = await orcarNoBalcao();
    await virarVendaDoOrcamento(orcamento, { cliente_id: consumidor, vendedor_id: null }, pix, "op-1");
    await expect(
      salvarOrcamentoBalcao(orcamento, { cliente_id: "cliente-1", vendedor_id: null }, [{ ...pneu, quantidade: 9 }], "op-2"),
    ).rejects.toThrow(/já foi aprovado ou recusado/);
    expect(ordem(orcamento.id)).toMatchObject({ cliente_id: consumidor });
    expect(banco.ordens_servico_itens.map((i) => i.quantidade)).toEqual([4]);
  });

  it("virar venda: baixa o estoque uma vez, vira Venda 18 e entra no caixa", async () => {
    const orcamento = await orcarNoBalcao();
    const { ordem: venda } = await virarVendaDoOrcamento(
      orcamento,
      { cliente_id: "cliente-1", vendedor_id: "func-1" },
      pix,
      "op-2",
    );
    expect(venda.numero).toBe(18);
    expect(ordem(orcamento.id)).toMatchObject({ status: "faturada", cliente_id: "cliente-1" });
    expect(estoque()).toEqual([expect.objectContaining({ peca_id: "pneu", quantidade: 4 })]);
    expect(caixa.lancamentos).toEqual([
      expect.objectContaining({ descricao: "Faturamento da Venda 18", valor: 1200 }),
    ]);
  });

  it("virar venda duas vezes (clique duplo, outro computador) não baixa nem cobra de novo", async () => {
    const orcamento = await orcarNoBalcao();
    await virarVendaDoOrcamento(orcamento, { cliente_id: consumidor, vendedor_id: null }, pix, "op-1");
    await expect(
      virarVendaDoOrcamento(orcamento, { cliente_id: consumidor, vendedor_id: null }, pix, "op-1"),
    ).rejects.toThrow(/já foi aprovado ou recusado/);
    expect(estoque()).toHaveLength(1);
    expect(caixa.lancamentos).toHaveLength(1);
  });

  it("a rede caiu na aprovação: o erro manda conferir em Vendas de balcão antes de tentar de novo", async () => {
    const orcamento = await orcarNoBalcao();
    falharEm.add("rpc:aprovar_orcamento:rede");
    const erro = await virarVendaDoOrcamento(
      orcamento,
      { cliente_id: consumidor, vendedor_id: null },
      pix,
      "op-1",
    ).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(VirarVendaSemConfirmacaoError);
    expect((erro as Error).message).toMatch(/Vendas de balcão/);
    expect(caixa.lancamentos).toHaveLength(0);
  });

  it("orçamento com item que a venda de balcão não vende (serviço) não vira venda: nada muda", async () => {
    const criado = await criarOrcamentoBalcao(
      { cliente_id: consumidor, vendedor_id: null },
      [pneu, alinhamento],
      "2026-12-09",
      "op-1",
      "loja-1",
    );
    const comItens = {
      ...criado,
      itens: banco.ordens_servico_itens.filter((i) => i.ordem_servico_id === criado.id),
    } as unknown as OrdemServico;
    await expect(
      virarVendaDoOrcamento(comItens, { cliente_id: consumidor, vendedor_id: null }, pix, "op-1"),
    ).rejects.toThrow(/só vende peça/);
    expect(ordem(criado.id).status).toBe("orcamento");
    expect(estoque()).toHaveLength(0);
  });

  it("o pagamento falhou depois de virar venda: o erro manda faturar a que existe, nunca virar de novo", async () => {
    const orcamento = await orcarNoBalcao();
    falharEm.add("rpc:marcar_ordem_faturada");
    const erro = await virarVendaDoOrcamento(
      orcamento,
      { cliente_id: consumidor, vendedor_id: null },
      pix,
      "op-1",
    ).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(VendaSemFaturamentoError);
    expect((erro as Error).message).toMatch(/Venda 18 foi registrada/);
    expect(estoque()).toHaveLength(1);
    expect(caixa.lancamentos).toHaveLength(0);
  });
});

describe("recusarOrcamento", () => {
  it("marca como recusado, com o motivo e a hora", async () => {
    const criado = await orcar();
    await recusarOrcamento(criado.id, "outro_lugar", "op-2");
    expect(ordem(criado.id)).toMatchObject({
      status: "recusado",
      motivo_recusa: "outro_lugar",
      atualizado_por_id: "op-2",
    });
    expect(ordem(criado.id).recusado_em).toBeTruthy();
  });

  it("motivo é opcional", async () => {
    const criado = await orcar();
    await recusarOrcamento(criado.id, null, "op-1");
    expect(ordem(criado.id)).toMatchObject({ status: "recusado", motivo_recusa: null });
  });

  it("não recusa o que já virou OS", async () => {
    const criado = await orcar();
    aprovarNoBanco(criado.id);
    await expect(recusarOrcamento(criado.id, "preco", "op-1")).rejects.toThrow(
      /já foi aprovado ou recusado/,
    );
    expect(ordem(criado.id).status).toBe("em_andamento");
  });

  // #1324: sem a permissão o banco recusa, e a tela não pode tentar por fora.
  it("sem a permissão, o erro do banco sobe e nada muda", async () => {
    const criado = await orcar();
    falharEm.add("rpc:recusar_orcamento:sem_permissao");
    await expect(recusarOrcamento(criado.id, "preco", "op-1")).rejects.toMatchObject({ code: "42501" });
    expect(ordem(criado.id).status).toBe("orcamento");
  });

  describe("banco que ainda não tem a função (antes da 0122)", () => {
    it("recusa do jeito antigo", async () => {
      const criado = await orcar();
      falharEm.add("rpc:recusar_orcamento:sem_funcao");
      await recusarOrcamento(criado.id, "prazo", "op-2");
      expect(ordem(criado.id)).toMatchObject({
        status: "recusado",
        motivo_recusa: "prazo",
        atualizado_por_id: "op-2",
      });
      expect(ordem(criado.id).recusado_em).toBeTruthy();
    });

    it("não recusa o que já virou OS", async () => {
      const criado = await orcar();
      aprovarNoBanco(criado.id);
      falharEm.add("rpc:recusar_orcamento:sem_funcao");
      await expect(recusarOrcamento(criado.id, "preco", "op-1")).rejects.toThrow(/já foi aprovado ou recusado/);
      expect(ordem(criado.id).status).toBe("em_andamento");
    });
  });
});

describe("faturarOrdem", () => {
  it("orçamento não é faturado (não entra no caixa)", async () => {
    const criado = await orcar();
    await expect(
      faturarOrdem(criado, [{ formaPagamento: "pix", valor: 1280 }], 1, null, "op-1", 1280),
    ).rejects.toThrow(/orçamento/i);
    expect(caixa.lancamentos).toHaveLength(0);
    expect(ordem(criado.id).status).toBe("orcamento");
  });
});

// "Cadastrar agora" na nota (cadastrarPecaDoItem) virou uma função do banco
// (#803, migration 0079): o que a lib manda está em ordensServico.rpc.test.ts e
// a regra (baixa só em OS, a quantidade do banco, a trava, tudo ou nada) em
// supabase/scripts/testar-cadastrar-peca-do-item.sql.

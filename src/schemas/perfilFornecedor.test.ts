import { describe, expect, it } from "vitest";
import {
  contasDoFornecedor,
  fornecedorCasaComBusca,
  oQueComprou,
  quantoDeve,
} from "./perfilFornecedor";

const forn = (id: string, nome: string, extra: Partial<Record<string, string | null>> = {}) => ({
  id,
  nome,
  cnpj: null,
  telefone: null,
  cidade: null,
  ...extra,
});

describe("fornecedorCasaComBusca", () => {
  const f = forn("1", "Distribuidora São João", {
    cnpj: "12.345.678/0001-90",
    telefone: "(16) 99999-0000",
    cidade: "Araraquara",
  });

  it("acha pelo nome, sem ligar pra acento nem maiúscula", () => {
    expect(fornecedorCasaComBusca(f, "sao joao")).toBe(true);
    expect(fornecedorCasaComBusca(f, "DISTRIB")).toBe(true);
    expect(fornecedorCasaComBusca(f, "pirelli")).toBe(false);
  });

  it("acha pelo CNPJ e pelo telefone, com ou sem pontuação", () => {
    expect(fornecedorCasaComBusca(f, "12345678")).toBe(true);
    expect(fornecedorCasaComBusca(f, "99999-0000")).toBe(true);
  });

  it("acha pela cidade, e busca vazia mostra todos", () => {
    expect(fornecedorCasaComBusca(f, "araraq")).toBe(true);
    expect(fornecedorCasaComBusca(f, "  ")).toBe(true);
  });
});

describe("contasDoFornecedor", () => {
  const pirelli = forn("p", "Pirelli");
  const pirelliPneus = forn("pp", "Pirelli Pneus Ltda");
  const todos = [pirelli, pirelliPneus];
  const conta = (id: string, descricao: string) => ({
    id,
    descricao,
    valor: 100,
    vencimento: "2026-12-01",
    status: "pendente",
  });

  it("pega a conta com o nome do fornecedor na descrição (o jeito da nota XML)", () => {
    const contas = [conta("a", "NF 123 — Pirelli (1/2)"), conta("b", "Aluguel")];
    expect(contasDoFornecedor(contas, pirelli, todos).map((c) => c.id)).toEqual(["a"]);
  });

  it("quando dois nomes cabem, a conta é do nome mais comprido", () => {
    const contas = [conta("a", "NF 9 — Pirelli Pneus Ltda (1/1)"), conta("b", "NF 10 — pirelli (1/1)")];
    expect(contasDoFornecedor(contas, pirelli, todos).map((c) => c.id)).toEqual(["b"]);
    expect(contasDoFornecedor(contas, pirelliPneus, todos).map((c) => c.id)).toEqual(["a"]);
  });

  it("não pega pedaço de palavra", () => {
    const abc = forn("x", "ABC");
    expect(contasDoFornecedor([conta("a", "Conta ABCD")], abc, [abc])).toEqual([]);
  });

  // #1229: a conta com fornecedor_id vai pelo id, nunca pelo nome.
  const michelin = forn("m", "Michelin");
  const comId = (id: string, descricao: string, fornecedor_id: string | null) => ({
    ...conta(id, descricao),
    fornecedor_id,
  });

  it("conta com fornecedor_id fica só com aquele fornecedor, mesmo com outro nome na descrição", () => {
    const contas = [comId("a", "Boleto da distribuidora", "p"), comId("b", "NF 5 — Michelin (1/1)", "p")];
    expect(contasDoFornecedor(contas, pirelli, [...todos, michelin]).map((c) => c.id)).toEqual(["a", "b"]);
    expect(contasDoFornecedor(contas, michelin, [...todos, michelin])).toEqual([]);
  });

  it("conta antiga sem fornecedor_id ainda é achada pelo nome; com o id de outro, não entra", () => {
    const contas = [comId("velha", "NF 1 — Pirelli (1/1)", null), comId("outro", "NF 2 — Pirelli (1/1)", "m")];
    expect(contasDoFornecedor(contas, pirelli, [...todos, michelin]).map((c) => c.id)).toEqual(["velha"]);
  });

  it("cadastro duplicado com o mesmo nome: a conta com id não aparece nos dois", () => {
    const pirelli2 = forn("p2", "Pirelli");
    const contas = [comId("a", "NF 3 — Pirelli (1/1)", "p2")];
    expect(contasDoFornecedor(contas, pirelli, [pirelli, pirelli2])).toEqual([]);
    expect(contasDoFornecedor(contas, pirelli2, [pirelli, pirelli2]).map((c) => c.id)).toEqual(["a"]);
  });

  it("a conta com id não entra na disputa do nome mais comprido", () => {
    // "Pirelli Pneus Ltda" na descrição, mas a conta é do "Pirelli" (pelo id): fica com ele.
    const contas = [comId("a", "NF 9 — Pirelli Pneus Ltda (1/1)", "p")];
    expect(contasDoFornecedor(contas, pirelli, todos).map((c) => c.id)).toEqual(["a"]);
    expect(contasDoFornecedor(contas, pirelliPneus, todos)).toEqual([]);
  });
});

describe("quantoDeve", () => {
  const hoje = "2026-11-28";
  const c = (valor: number, vencimento: string, status = "pendente") => ({ valor, vencimento, status });

  it("é a soma das contas a pagar abertas, com o atrasado e o que vence em 7 dias separados", () => {
    const r = quantoDeve(
      [
        c(100.1, "2026-11-20"), // atrasada
        c(50.2, "2026-11-28"), // vence hoje: vence logo
        c(30, "2026-12-05"), // em 7 dias: vence logo
        c(999, "2026-12-06"), // depois
        c(70, "2026-11-01", "paga"), // paga não conta
      ],
      hoje,
    );
    expect(r.total).toBe(1179.3);
    expect(r.abertas).toBe(4);
    expect(r.atrasado).toEqual({ quantas: 1, total: 100.1 });
    expect(r.venceLogo).toEqual({ quantas: 2, total: 80.2 });
  });

  it("sem conta aberta, deve zero", () => {
    expect(quantoDeve([], hoje)).toEqual({
      total: 0,
      abertas: 0,
      atrasado: { quantas: 0, total: 0 },
      venceLogo: { quantas: 0, total: 0 },
    });
  });
});

describe("oQueComprou", () => {
  const item = (peca_id: string, descricao: string, q: number, recebida: number, preco: number | null) => ({
    id: `${peca_id}-${q}`,
    pedido_compra_id: "x",
    peca_id,
    quantidade_pedida: q,
    quantidade_recebida: recebida,
    preco_unitario: preco,
    peca: { descricao, unidade: "UN" },
  });
  const pedido = (id: string, status: string, data: string, itens: ReturnType<typeof item>[]) => ({
    id,
    status,
    data_pedido: data,
    itens,
  });

  it("junta por peça o que chegou, com o gasto e a última compra, e ignora cancelado", () => {
    const r = oQueComprou([
      pedido("1", "recebido", "2026-10-01", [item("a", "Pneu", 4, 4, 100), item("b", "Válvula", 10, 10, 2.5)]),
      pedido("2", "parcial", "2026-11-10", [item("a", "Pneu", 4, 2, 110)]),
      pedido("3", "cancelado", "2026-11-20", [item("a", "Pneu", 50, 0, 100)]),
    ]);
    expect(r.itens).toEqual([
      { pecaId: "a", descricao: "Pneu", unidade: "UN", quantidade: 6, gasto: 620, ultimaCompra: "2026-11-10" },
      { pecaId: "b", descricao: "Válvula", unidade: "UN", quantidade: 10, gasto: 25, ultimaCompra: "2026-10-01" },
    ]);
    expect(r.totalComprado).toBe(645);
  });
});

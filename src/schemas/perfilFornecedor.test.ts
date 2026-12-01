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

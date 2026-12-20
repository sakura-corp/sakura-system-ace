import { describe, expect, it } from "vitest";
import { fornecedorFormSchema, paraNovoFornecedor, paraValoresFormulario } from "./fornecedor";
import type { Fornecedor } from "@/types/fornecedor";

const INATIVO: Fornecedor = {
  id: "f-1",
  nome: "  Distribuidora Exemplo ",
  cnpj: "",
  telefone: "(16) 3301-7788",
  email: null,
  cep: null,
  rua: null,
  numero: null,
  bairro: null,
  cidade: "Araraquara",
  uf: "SP",
  ativo: false,
  criado_em: "2026-01-01T00:00:00.000Z",
  prazo_entrega_dias: null,
  pedido_minimo: null,
};

describe("paraNovoFornecedor", () => {
  it("editar um inativo continua inativo: o formulário não manda o ativo (revisão do #1228)", () => {
    const dados = paraNovoFornecedor(paraValoresFormulario(INATIVO));
    // Quem liga e desliga é o Inativar/Reativar; o fornecedor novo nasce
    // ativo pelo padrão do banco (`default true`, migration 0039).
    expect(dados).not.toHaveProperty("ativo");
  });

  it("limpa os espaços e troca campo vazio por nulo", () => {
    expect(paraNovoFornecedor(paraValoresFormulario(INATIVO))).toEqual({
      nome: "Distribuidora Exemplo",
      cnpj: null,
      telefone: "(16) 3301-7788",
      email: null,
      cep: null,
      rua: null,
      numero: null,
      bairro: null,
      cidade: "Araraquara",
      uf: "SP",
      prazo_entrega_dias: null,
      pedido_minimo: null,
    });
  });
});

describe("prazo de entrega e pedido mínimo (#1111)", () => {
  const base = paraValoresFormulario(INATIVO);
  const comCampos = (prazo: string, minimo: string) => ({ ...base, prazo_entrega_dias: prazo, pedido_minimo: minimo });

  it("vazio grava nulo; 2 grava 2; 350,5 grava 350.5", () => {
    expect(paraNovoFornecedor(comCampos("", "")).prazo_entrega_dias).toBeNull();
    expect(paraNovoFornecedor(comCampos("", "")).pedido_minimo).toBeNull();
    expect(paraNovoFornecedor(comCampos("2", "350.5"))).toMatchObject({ prazo_entrega_dias: 2, pedido_minimo: 350.5 });
    expect(paraNovoFornecedor(comCampos("0", "")).prazo_entrega_dias).toBe(0);
  });

  it("aceita vírgula no pedido mínimo", () => {
    expect(paraNovoFornecedor(comCampos("", "350,5")).pedido_minimo).toBe(350.5);
  });

  it("o formulário traz os valores do fornecedor cadastrado", () => {
    const v = paraValoresFormulario({ ...INATIVO, prazo_entrega_dias: 3, pedido_minimo: 500 });
    expect(v.prazo_entrega_dias).toBe("3");
    expect(v.pedido_minimo).toBe("500");
    expect(base.prazo_entrega_dias).toBe("");
  });

  it("recusa prazo fora de 0 a 365, quebrado, e pedido mínimo zero ou negativo", () => {
    const ok = (p: string, m: string) => fornecedorFormSchema.safeParse(comCampos(p, m)).success;
    expect(ok("", "")).toBe(true);
    expect(ok("0", "10")).toBe(true);
    expect(ok("365", "")).toBe(true);
    expect(ok("366", "")).toBe(false);
    expect(ok("-1", "")).toBe(false);
    expect(ok("2.5", "")).toBe(false);
    expect(ok("abc", "")).toBe(false);
    expect(ok("", "0")).toBe(false);
    expect(ok("", "-5")).toBe(false);
    expect(ok("", "abc")).toBe(false);
  });

  it("recusa pedido mínimo com mais de 2 casas depois da vírgula (o banco guarda 2)", () => {
    const resultado = fornecedorFormSchema.safeParse(comCampos("", "350,555"));
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]).toMatchObject({
      path: ["pedido_minimo"],
      message: "Use no máximo 2 casas depois da vírgula.",
    });
    expect(fornecedorFormSchema.safeParse(comCampos("", "350,55")).success).toBe(true);
    expect(fornecedorFormSchema.safeParse(comCampos("", "350.5")).success).toBe(true);
  });
});

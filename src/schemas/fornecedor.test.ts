import { describe, expect, it } from "vitest";
import { paraNovoFornecedor, paraValoresFormulario } from "./fornecedor";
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
    });
  });
});

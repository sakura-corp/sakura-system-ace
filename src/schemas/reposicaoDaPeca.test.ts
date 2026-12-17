import { describe, expect, it } from "vitest";
import { reposicaoFormSchema, type ReposicaoFormValues } from "./reposicaoDaPeca";

const vazio: ReposicaoFormValues = { multiplo: "", nao_repor: false, maximo: "", minimo: "" };

/** As mensagens de erro de cada campo, pra conferir onde a tela vai mostrar. */
function erros(valores: Partial<ReposicaoFormValues>): Record<string, string[]> {
  const resultado = reposicaoFormSchema.safeParse({ ...vazio, ...valores });
  const porCampo: Record<string, string[]> = {};
  for (const issue of resultado.success ? [] : resultado.error.issues) {
    const campo = String(issue.path[0]);
    (porCampo[campo] ??= []).push(issue.message);
  }
  return porCampo;
}

describe("reposicaoFormSchema: tudo vazio e o que já valia", () => {
  it("tudo vazio passa (peça sem ajuste)", () => {
    expect(erros({})).toEqual({});
  });

  it("embalagem 4, máximo 20 e mínimo 3 passam", () => {
    expect(erros({ multiplo: "4", maximo: "20", minimo: "3" })).toEqual({});
  });
});

describe("reposicaoFormSchema: no máximo 2 casas (o banco guarda numeric(12,2))", () => {
  it.each(["multiplo", "maximo", "minimo"] as const)("recusa 3 casas em %s, aceita 2", (campo) => {
    expect(erros({ [campo]: "1,255" })).toEqual({ [campo]: ["Use no máximo 2 casas depois da vírgula."] });
    expect(erros({ [campo]: "1.255" })).toEqual({ [campo]: ["Use no máximo 2 casas depois da vírgula."] });
    expect(erros({ [campo]: "1,25" })).toEqual({});
  });
});

describe("reposicaoFormSchema: o máximo e a embalagem", () => {
  it("recusa máximo menor que a embalagem (caixa de 12, máximo 10: a peça nunca seria comprada)", () => {
    expect(erros({ multiplo: "12", maximo: "10" })).toEqual({
      maximo: ["O máximo precisa caber pelo menos uma embalagem."],
    });
  });

  it("aceita máximo igual à embalagem, e cada um sozinho", () => {
    expect(erros({ multiplo: "12", maximo: "12" })).toEqual({});
    expect(erros({ multiplo: "12" })).toEqual({});
    expect(erros({ maximo: "10" })).toEqual({});
  });

  it("compara como número, com vírgula: 2,5 cabe em 10", () => {
    expect(erros({ multiplo: "2,5", maximo: "10" })).toEqual({});
    expect(erros({ multiplo: "10,5", maximo: "10" })).toEqual({
      maximo: ["O máximo precisa caber pelo menos uma embalagem."],
    });
  });
});

describe("reposicaoFormSchema: o mínimo e o máximo", () => {
  it("recusa mínimo maior que o máximo", () => {
    expect(erros({ maximo: "10", minimo: "15" })).toEqual({
      minimo: ["O mínimo não pode passar do máximo."],
    });
  });

  it("aceita mínimo igual ao máximo, e cada um sozinho", () => {
    expect(erros({ maximo: "10", minimo: "10" })).toEqual({});
    expect(erros({ minimo: "15" })).toEqual({});
  });

  it("um campo já com erro não ganha a comparação por cima", () => {
    expect(erros({ maximo: "abc", minimo: "15" })).toEqual({ maximo: ["O máximo não pode ser negativo."] });
    expect(erros({ multiplo: "4", maximo: "-5" })).toEqual({ maximo: ["O máximo não pode ser negativo."] });
  });
});

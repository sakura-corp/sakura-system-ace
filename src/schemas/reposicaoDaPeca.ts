import { z } from "zod";
import type { ReposicaoDaPeca } from "@/types/configuracaoEstoque";

// O bloco "Reposição" do perfil da peça (#1111): o ajuste de UMA peça numa
// loja. No formulário tudo é texto; vazio = "sem ajuste" e grava null.

const lerNumero = (valor: string): number => Number(valor.trim().replace(",", "."));

const MENSAGEM_CASAS = "Use no máximo 2 casas depois da vírgula.";

// O banco guarda `numeric(12,2)`: a terceira casa seria arredondada calada.
const ateDuasCasas = (v: string) => !/[.,]\d{3,}$/.test(v.trim());

const vazioOu = (valido: (n: number) => boolean, mensagem: string) =>
  z
    .string()
    .refine((v) => v.trim() === "" || valido(lerNumero(v)), mensagem)
    .refine(ateDuasCasas, MENSAGEM_CASAS);

/** O número do campo, ou null se está vazio, negativo ou não dá pra ler (aí o erro do próprio campo já aparece). */
const numeroPreenchido = (v: string): number | null => {
  if (v.trim() === "") return null;
  const n = lerNumero(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export const reposicaoFormSchema = z
  .object({
    multiplo: vazioOu((n) => Number.isFinite(n) && n > 0, "A embalagem tem de ser maior que zero."),
    nao_repor: z.boolean(),
    maximo: vazioOu((n) => Number.isFinite(n) && n >= 0, "O máximo não pode ser negativo."),
    minimo: vazioOu((n) => Number.isFinite(n) && n >= 0, "O mínimo não pode ser negativo."),
  })
  .superRefine((valores, ctx) => {
    const multiplo = numeroPreenchido(valores.multiplo);
    const maximo = numeroPreenchido(valores.maximo);
    const minimo = numeroPreenchido(valores.minimo);
    // Caixa maior que o teto: a sugestão nunca compraria a peça, e ela faltaria
    // sem aviso. Só compara quando os dois estão preenchidos.
    if (multiplo !== null && maximo !== null && maximo < multiplo) {
      ctx.addIssue({ code: "custom", path: ["maximo"], message: "O máximo precisa caber pelo menos uma embalagem." });
    }
    if (minimo !== null && maximo !== null && minimo > maximo) {
      ctx.addIssue({ code: "custom", path: ["minimo"], message: "O mínimo não pode passar do máximo." });
    }
  });

export type ReposicaoFormValues = z.infer<typeof reposicaoFormSchema>;

export function paraValoresDaReposicao(r: ReposicaoDaPeca | null): ReposicaoFormValues {
  return {
    multiplo: r?.multiplo?.toString() ?? "",
    nao_repor: r?.nao_repor ?? false,
    maximo: r?.maximo?.toString() ?? "",
    minimo: r?.minimo?.toString() ?? "",
  };
}

const paraNumeroOuNulo = (valor: string) => (valor.trim() === "" ? null : lerNumero(valor));

export function paraReposicaoDaPeca(valores: ReposicaoFormValues, pecaId: string, lojaId: string): ReposicaoDaPeca {
  return {
    peca_id: pecaId,
    loja_id: lojaId,
    multiplo: paraNumeroOuNulo(valores.multiplo),
    nao_repor: valores.nao_repor,
    maximo: paraNumeroOuNulo(valores.maximo),
    minimo: paraNumeroOuNulo(valores.minimo),
  };
}

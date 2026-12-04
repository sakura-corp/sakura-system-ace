import { z } from "zod";
import type { ReposicaoDaPeca } from "@/types/configuracaoEstoque";

// O bloco "Reposição" do perfil da peça (#1111): o ajuste de UMA peça numa
// loja. No formulário tudo é texto; vazio = "sem ajuste" e grava null.

const lerNumero = (valor: string): number => Number(valor.trim().replace(",", "."));

const vazioOu = (valido: (n: number) => boolean, mensagem: string) =>
  z.string().refine((v) => v.trim() === "" || valido(lerNumero(v)), mensagem);

export const reposicaoFormSchema = z.object({
  multiplo: vazioOu((n) => Number.isFinite(n) && n > 0, "A embalagem tem de ser maior que zero."),
  nao_repor: z.boolean(),
  maximo: vazioOu((n) => Number.isFinite(n) && n >= 0, "O máximo não pode ser negativo."),
  minimo: vazioOu((n) => Number.isFinite(n) && n >= 0, "O mínimo não pode ser negativo."),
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

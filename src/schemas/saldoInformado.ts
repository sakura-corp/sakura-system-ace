import { z } from "zod";
import { arredondarCentavo, paraCentavos } from "./dinheiro";
import type { SaldoInformado } from "@/types/saldoInformado";

/**
 * O campo "Quanto tenho hoje" do cartão Próximos 30 dias (#1177): o esquema
 * do formulário, o mapeamento formulário ↔ banco e o texto "atualizado em".
 * Conta de dinheiro nunca dentro da tela (`docs/licoes.md`, item 49).
 */

/** A faixa da coluna `saldos_informados.valor` (numeric(14,2)): ±999.999.999,99. */
export const LIMITE_DO_SALDO_INFORMADO = 999_999_999.99;

/**
 * O texto digitado → reais. Aceita o jeito brasileiro ("1.234,56", "-500,5")
 * e o do campo de número ("1234.56"). Vazio ou o que não é número → `null`.
 *
 * Sem vírgula, ponto seguido de exatamente 3 dígitos (um ou mais grupos) é
 * milhar: "1.500" é mil e quinhentos, não R$ 1,50 (revisão do #1279). Com 1 ou
 * 2 dígitos depois, ou com o primeiro grupo em 0 ("0.500" é meio real), o
 * ponto segue decimal.
 */
export function lerValorInformado(texto: string): number | null {
  let limpo = texto.trim().replace(/\s/g, "").replace(/^−/, "-").replace(/^R\$/i, "");
  if (limpo === "") return null;
  if (limpo.includes(",")) limpo = limpo.replace(/\./g, "").replace(",", ".");
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(limpo)) limpo = limpo.replace(/\./g, "");
  if (!/^-?\d+(\.\d+)?$/.test(limpo)) return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

export const saldoInformadoFormSchema = z.object({
  valor: z.string().superRefine((texto, ctx) => {
    if (texto.trim() === "") {
      ctx.addIssue({ code: "custom", message: "Diga quanto a loja tem hoje (pode ser zero ou negativo)." });
      return;
    }
    const n = lerValorInformado(texto);
    if (n === null) {
      ctx.addIssue({ code: "custom", message: "Digite só o número, como 1500,00 ou -300,00." });
      return;
    }
    // Dinheiro não muda em silêncio (revisão do #1279): mais de 2 casas é
    // recusado, em vez de arredondado pro centavo sem quem digitou saber.
    if (paraCentavos(n) / 100 !== n) {
      ctx.addIssue({ code: "custom", message: "Use no máximo 2 casas depois da vírgula, como 1.234,56." });
      return;
    }
    if (Math.abs(paraCentavos(n)) > paraCentavos(LIMITE_DO_SALDO_INFORMADO)) {
      ctx.addIssue({ code: "custom", message: "O valor precisa ficar entre -999.999.999,99 e 999.999.999,99." });
    }
  }),
});

export type SaldoInformadoFormValues = z.infer<typeof saldoInformadoFormSchema>;

/** Banco → formulário: abre com o valor de agora, com vírgula ("1500,50"), ou vazio. */
export function saldoInformadoVazio(existente: Pick<SaldoInformado, "valor"> | null): SaldoInformadoFormValues {
  return { valor: existente ? Number(existente.valor).toFixed(2).replace(".", ",") : "" };
}

/** Formulário → banco: o valor em reais. Só depois do esquema aprovar (que já recusa mais de 2 casas). */
export function paraValorInformado(valores: SaldoInformadoFormValues): number {
  return arredondarCentavo(lerValorInformado(valores.valor) ?? 0);
}

/**
 * "atualizado hoje", "atualizado em 17/11", ou "atualizado em 17/11/2025"
 * quando é de outro ano. Os dois dias são "AAAA-MM-DD" (`hoje` = `hojeLocal()`);
 * só reorganiza o texto, sem `Date` e sem fuso.
 */
export function textoDoAtualizado(informadoEm: string, hoje: string): string {
  if (informadoEm === hoje) return "atualizado hoje";
  const [ano, mes, dia] = informadoEm.split("-");
  const mesmoAno = ano === hoje.slice(0, 4);
  return `atualizado em ${dia}/${mes}${mesmoAno ? "" : `/${ano}`}`;
}

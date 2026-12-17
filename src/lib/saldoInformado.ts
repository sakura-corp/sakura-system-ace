import { supabase } from "./supabase";
import type { SaldoInformado } from "@/types/saldoInformado";

/**
 * "Quanto tenho hoje" (#1177, migration 0097, tabela `saldos_informados`):
 * uma linha por loja. Lê quem tem a loja e o módulo Relações; grava e apaga
 * só o admin da loja (a RLS recusa o resto). O erro do banco é lançado: a
 * tela traduz com `mensagemDeErro()`.
 */
export async function buscarSaldoInformado(lojaId: string): Promise<SaldoInformado | null> {
  const { data, error } = await supabase
    .from("saldos_informados")
    .select("loja_id, valor, informado_em, atualizado_em")
    .eq("loja_id", lojaId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  // `numeric` pode chegar como texto pelo PostgREST.
  const linha = data as Omit<SaldoInformado, "valor"> & { valor: number | string };
  return { ...linha, valor: Number(linha.valor) };
}

/** Grava (upsert por loja) o valor e o dia em que foi informado (`hojeLocal()`). */
export async function salvarSaldoInformado(lojaId: string, valor: number, informadoEm: string): Promise<void> {
  const { error } = await supabase
    .from("saldos_informados")
    .upsert(
      { loja_id: lojaId, valor, informado_em: informadoEm, atualizado_em: new Date().toISOString() },
      { onConflict: "loja_id" },
    );
  if (error) throw error;
}

/** Apaga o valor da loja: o cartão volta a começar do zero ("quanto falta cobrir"). */
export async function apagarSaldoInformado(lojaId: string): Promise<void> {
  const { error } = await supabase.from("saldos_informados").delete().eq("loja_id", lojaId);
  if (error) throw error;
}

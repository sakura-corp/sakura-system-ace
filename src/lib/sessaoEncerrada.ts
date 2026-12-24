// "Este aparelho foi derrubado?" (#1400). A trava é a do banco (migration 0103);
// aqui é só o aviso: sem ele o PC fica com as listas vazias, sem explicação, até
// o crachá vencer. Não precisa de função nova no banco: a leitura da PRÓPRIA
// linha de `operadores` não passa pela trava, então o crachá derrubado ainda
// consegue ler a data e compará-la com o `iat` dele. As duas horas são do
// servidor; o relógio deste computador não entra na conta.
import { supabase } from "./supabase";

/**
 * A mesma regra do banco (`sessao_do_operador_vale`): o crachá vale se
 * `iat >= desde`. O `iat` vem em segundos inteiros e a data tem microssegundos,
 * que o `Date` do JavaScript corta: qualquer fração empurra o limite pro
 * segundo seguinte. Data nula ou ilegível nunca recusa.
 */
export function crachaAnteriorA(iat: number, desde: unknown): boolean {
  if (typeof desde !== "string") return false;
  const temFracao = /\.\d*[1-9]/.test(desde);
  const segundos = Math.floor(Date.parse(desde.replace(/\.\d+/, "")) / 1000);
  // `Date.parse` de texto ilegível é NaN, e comparar com NaN é sempre falso.
  return iat < segundos + (temFracao ? 1 : 0);
}

/** O `iat` do crachá (JWT); `null` quando não dá pra ler. */
function iatDoCracha(cracha: string): number | null {
  try {
    const meio = cracha.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { iat } = JSON.parse(atob(meio)) as { iat?: unknown };
    return typeof iat === "number" ? iat : null;
  } catch {
    return null;
  }
}

/**
 * Só responde "sim" com prova: a data veio do banco e o crachá que está na mão
 * AGORA (pode ter sido renovado enquanto a consulta ia e voltava) é anterior a
 * ela. Rede fora, erro, banco sem a coluna ou crachá ilegível: "não".
 */
export async function sessaoFoiEncerrada(): Promise<boolean> {
  try {
    const { data: antes } = await supabase.auth.getSession();
    const id = antes.session?.user.id;
    if (!id) return false;

    const { data, error } = await supabase
      .from("operadores")
      .select("sessoes_validas_desde")
      .eq("id", id)
      .maybeSingle();
    if (error || !data) return false;

    const { data: agora } = await supabase.auth.getSession();
    if (agora.session?.user.id !== id) return false;
    const iat = iatDoCracha(agora.session.access_token);
    return iat !== null && crachaAnteriorA(iat, data.sessoes_validas_desde);
  } catch {
    return false;
  }
}

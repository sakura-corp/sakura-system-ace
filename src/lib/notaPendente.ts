/**
 * A referência da nota que JÁ FOI ENVIADA e ainda não resolveu (a prefeitura
 * demorou, a consulta falhou, ou a nota autorizou e o registro aqui falhou).
 *
 * Ela fica guardada NESTE computador (`localStorage`), por loja + OS + tipo
 * de nota. Antes ela vivia só na memória da janela de emissão: fechar a
 * janela apagava a referência, e reabrir oferecia "Confirmar emissão" de
 * novo — que gera referência nova e pode duplicar a nota fiscal da mesma
 * venda (aconteceu em produção em 11/12/2026: a nota já estava autorizada,
 * a janela foi fechada e uma segunda emissão foi tentada).
 *
 * Guardada, a janela reabre no "Conferir de novo" com a MESMA referência, e
 * só volta a oferecer emitir quando a consulta confirma rejeição/erro
 * definitivo ou a nota autorizada é registrada.
 */

import type { EnvioProprioGuardado } from "@/types/emissorProprio";

export type TipoNotaPendente = "NFC-e" | "NFS-e";

function chave(lojaId: string, ordemId: string, tipoNota: TipoNotaPendente): string {
  return `sakura.nota-pendente.${lojaId}.${ordemId}.${tipoNota}`;
}

// Só no emissor próprio: o que foi enviado, pra perguntar à SEFAZ depois.
const chaveDoEnvio = (...args: Parameters<typeof chave>) => `${chave(...args)}.envio`;

// A referência guardada tem que ser desta OS e deste tipo — lixo antigo ou
// de outra nota não pode travar a emissão desta.
function referenciaValida(ref: string, numeroOrdem: number | null, tipoNota: TipoNotaPendente): boolean {
  if (numeroOrdem === null) return false;
  const sufixo = tipoNota === "NFC-e" ? "nfce" : "nfsen?";
  return new RegExp(`^os${numeroOrdem}-${sufixo}(-proprio)?-\\d+$`).test(ref.trim());
}

/** Devolve se guardou: o emissor próprio não envia a nota que não conseguiu guardar. */
export function guardarNotaPendente(
  lojaId: string,
  ordemId: string,
  tipoNota: TipoNotaPendente,
  ref: string,
  envio?: EnvioProprioGuardado,
): boolean {
  try {
    window.localStorage.setItem(chave(lojaId, ordemId, tipoNota), ref);
    // Sem `envio`, o que já estava guardado fica: quem lê confere a referência.
    if (envio) {
      window.localStorage.setItem(chaveDoEnvio(lojaId, ordemId, tipoNota), JSON.stringify({ ...envio, ref }));
    }
    return true;
  } catch {
    // Computador que não deixa guardar: a janela continua protegida enquanto
    // estiver aberta; só não lembra depois de fechar.
    return false;
  }
}

export function lerNotaPendente(
  lojaId: string,
  ordemId: string,
  tipoNota: TipoNotaPendente,
  numeroOrdem: number | null,
): string | null {
  try {
    const ref = window.localStorage.getItem(chave(lojaId, ordemId, tipoNota));
    if (!ref) return null;
    if (!referenciaValida(ref, numeroOrdem, tipoNota)) {
      limparNotaPendente(lojaId, ordemId, tipoNota);
      return null;
    }
    return ref;
  } catch {
    return null;
  }
}

/** O envio guardado desta referência; null se não há, ou se é de outra. */
export function lerEnvioPendente(
  lojaId: string,
  ordemId: string,
  tipoNota: TipoNotaPendente,
  ref: string,
): EnvioProprioGuardado | null {
  try {
    const guardado = JSON.parse(
      window.localStorage.getItem(chaveDoEnvio(lojaId, ordemId, tipoNota)) ?? "null",
    ) as Partial<EnvioProprioGuardado & { ref: string }> | null;
    if (guardado?.ref !== ref) return null;
    if (typeof guardado.identificador !== "string" || typeof guardado.xmlAssinado !== "string") return null;
    return { identificador: guardado.identificador, xmlAssinado: guardado.xmlAssinado };
  } catch {
    return null;
  }
}

/** `soSeFor`: só esquece se a guardada for esta referência (a de outra emissão fica). */
export function limparNotaPendente(
  lojaId: string,
  ordemId: string,
  tipoNota: TipoNotaPendente,
  soSeFor?: string,
): void {
  try {
    if (soSeFor !== undefined && window.localStorage.getItem(chave(lojaId, ordemId, tipoNota)) !== soSeFor) return;
    window.localStorage.removeItem(chave(lojaId, ordemId, tipoNota));
    window.localStorage.removeItem(chaveDoEnvio(lojaId, ordemId, tipoNota));
  } catch {
    // Sem guardar, também não há o que limpar.
  }
}

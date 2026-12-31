// Tipos do emissor próprio de nota fiscal (frente C, só teste).
// Espelha src/types/focusNfe.ts: o corpo da nota continua sendo montado do
// mesmo jeito (montarCorpoNFCe / montarCorpoNFSeNacional); o que muda é o
// envelope (DPS/XML direto pra SEFAZ, sem a Focus no meio) e a resposta.
//
// Só SP (Araraquara) no protótipo. NFC-e (modelo 65) + NFS-e Nacional (DPS).
// NF-e modelo 55 (#409) continua fora do escopo.

import type { RespostaFocusNfe } from "./focusNfe";

/** Qual emissor emite a nota. O padrão é sempre "focus". */
export type EmissorNota = "focus" | "proprio";

/** Ambiente em que a nota sai. O emissor próprio SÓ existe em homologação. */
export type AmbienteEmissorProprio = "homologacao";

/**
 * O que o porteiro do emissor próprio recebe do app. Espelha o
 * PedidoPorteiro de focusNfe.ts, com duas diferenças:
 * - o corpo da nota vai como XML já montado (`xml`), não como JSON da Focus;
 * - a `ref` carrega o sufixo "-proprio", para uma nota de teste nunca ser
 *   confundida com uma nota Focus — nem na tela, nem no cancelamento.
 */
export type AcaoEmissorProprio = "emitir" | "preparar" | "consultar" | "cancelar" | "baixar";

/**
 * O pacote mínimo para uma chamada mTLS — o que `consultar` e
 * `cancelar` devolvem no porteiro (não há XML assinado para enviar: a
 * consulta é um GET e o cancelamento monta o evento no porteiro).
 * Espelha `PacoteMtls` do porteiro (supabase/functions/emissor-proprio/).
 */
export interface PacoteMtlsEmissorProprio {
  metodo: "GET" | "POST";
  certificadoPem: string;
  chavePem: string;
  url: string;
  corpo: string;
  contentType: string;
  tipo: "nfce" | "nfsen";
  ref: string;
}

/**
 * O pacote pronto para o envio mTLS — o que o `preparar` devolve para
 * quem chama enviar (o app, em Node.js). Espelha `PacoteDeEnvio` do
 * porteiro (supabase/functions/emissor-proprio/): o XML já assinado, o
 * certificado e a chave em PEM (o que o `https` do Node.js aceita em
 * `cert`/`key`), o endereço de homologação da SEFAZ, o corpo pronto e o
 * Content-Type do POST. O certificado e a chave vivem só em memória —
 * nunca vão para disco, log ou repositório.
 */
export interface PacoteDeEnvioEmissorProprio extends PacoteMtlsEmissorProprio {
  xmlAssinado: string;
}

export interface PedidoEmissorProprio {
  loja_id: string;
  acao: AcaoEmissorProprio;
  /** "nfce" | "nfsen" — o emissor próprio começa com os dois que já existem. */
  tipo: "nfce" | "nfsen";
  /** Formato: os<numero>-<tipo>-proprio-<timestamp>. Ex.: os18-nfce-proprio-... */
  ref: string;
  /** O DPS/XML já montado pelo app. Só na ação "emitir". */
  xml?: string;
  justificativa?: string;
  /** Motivo do cancelamento da NFS-e (1, 2 ou 9 — ver o porteiro). Só em "cancelar". */
  cMotivo?: 1 | 2 | 9;
  /** Protocolo de autorização da NFC-e (nProt). Só no cancelamento da NFC-e. */
  protocolo?: string;
  /** Chave de acesso da nota, quando quem pede já a tem. Só em "consultar"/"cancelar". */
  chave?: string;
  /** Id da DPS, pra consultar a NFS-e de que ainda não se tem a chave. Só em "consultar". */
  dps?: string;
  arquivo?: "xml" | "danfe";
}

/**
 * O que se guarda ANTES de enviar a nota, pra saber depois se ela saiu: a
 * chave da NFC-e ou o Id da DPS (os dois nascem no programa) e o XML assinado,
 * sem o qual a NFC-e autorizada não teria o que guardar.
 */
export interface EnvioProprioGuardado {
  identificador: string;
  xmlAssinado: string;
}

/** Resposta do porteiro, no mesmo envelope do porteiro Focus. */
export interface EnvelopeEmissorProprio {
  ok: boolean;
  status: number;
  dados?: unknown;
  tipo_conteudo?: string;
  conteudo_base64?: string | null;
}

/**
 * Resposta do emissor próprio, normalizada para o app. É o mesmo formato da
 * resposta da Focus (`RespostaFocusNfe`): o app trata os dois emissores do
 * mesmo jeito — inclusive o modal de emissão, que recebe a resposta e registra
 * a nota sem saber por qual emissor ela saiu.
 */
export type RespostaEmissorProprio = RespostaFocusNfe;

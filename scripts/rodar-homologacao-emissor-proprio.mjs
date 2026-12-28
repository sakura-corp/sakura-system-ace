// Teste de homologação do emissor próprio, rodando sozinho (frente C).
//
// O que faz: emite os casos H1–H5 (ver scripts/casos-homologacao-emissor-proprio.json;
// H6/H7 só com --com-campos-nt009, os de peça, P1…, só com --com-casos-de-pecas, e
// S1/S2 só com --com-casos-simples --aliquota-ibs-sn= --aliquota-cbs-sn=)
// contra o porteiro `emissor-proprio` em homologação e diz o que passou e o
// que falhou. Só isso.
//
// TRAVAS — o teste ABORTA (sem emitir nada) se qualquer uma disparar:
//   1. o cadastro da loja disser ambiente "producao";
//   2. o operador NÃO confirmar com --confirmar-token-homologacao que o token
//      guardado é o de homologação (o script não consegue ler o cofre com a
//      chave anônima — o RLS bloqueia — e o token não carrega o ambiente;
//      sem a confirmação explícita, aborta);
//   3. houver nota fiscal registrada fora da loja de exemplo (best-effort: o
//      RLS pode esconder as notas de outras lojas; o porteiro confere de
//      novo, do lado do servidor, antes de emitir);
//   4. o host chamado não for de homologação. O host de produção NÃO aparece
//      neste arquivo. Se aparecer um dia, é bug.
//
// Banco: só o `ssace-teste`. Dados: só fictícios (casos-homologacao-emissor-proprio.json).
// Nenhuma credencial neste arquivo: o login vem de SSACE_TESTE_USUARIO /
// SSACE_TESTE_SENHA (variáveis de ambiente, nunca no código nem no comando
// que fica no histórico). O certificado A1 fica no cofre, lido pelo
// porteiro — o teste pede ao porteiro a ação `preparar` (que valida e
// assina) e recebe o pacote pronto (XML assinado, certificado e chave em
// PEM, endereço e corpo); o POST mTLS é feito aqui, em Node.js, porque o
// Edge Runtime não oferece mTLS que funcione. `consultar` e `cancelar`
// (H4/H5) seguem o mesmo padrão em duas partes: o porteiro monta o
// pacote (consulta GET / SOAP, cancelamento com o evento assinado) e o
// teste envia. O certificado e a chave só vivem na memória desta
// execução — nunca em log, relatório ou arquivo.
//
// Como rodar (todo dia, de manhã, ex.: 07:00):
//   SSACE_TESTE_USUARIO=... SSACE_TESTE_SENHA=... SSACE_TESTE_LOJA_ID=... \
//     node scripts/rodar-homologacao-emissor-proprio.mjs --confirmar-token-homologacao
// Só as travas + relatório, sem emitir:
//   node scripts/rodar-homologacao-emissor-proprio.mjs --dry-run
// Saída: 0 se nada "falhou" (bloqueado por credencial/assinatura e "não rodou"
// não são falha), 1 se algum caso falhou ou alguma trava disparou.
//
// O relatório é em texto, no formato de quem acompanha os testes (ver o exemplo em
// 03-checagem-alerta/rascunho/relatorio-exemplo.md). Alerta só para quem acompanha os testes:
// nenhum envio direto à equipe, nenhum e-mail. NUNCA ensaio automático em
// produção.

import { randomInt } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import tls from "node:tls";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { validarDps, validarNfce } from "./validar-xml-emissor-proprio.mjs";

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CASOS_PADRAO = path.join(RAIZ, "scripts", "casos-homologacao-emissor-proprio.json");

// Lista fechada de hosts que o script pode chamar. Só homologação — não há
// host de produção aqui, nem como endereço, nem como caminho.
export const HOSTS_HOMOLOGACAO = [
  "sefin.producaorestrita.nfse.gov.br",
  "homologacao.nfce.fazenda.sp.gov.br",
  "homologacao.focusnfe.com.br",
];

export const MOTIVOS_DE_GOVERNO = [
  "inexistente no cadastro de convênio", // município fora do convênio da homologação
  "fora do ar", // ambiente de homologação indisponível
  "convenio", // recusa de convênio, em qualquer redação
];

export function travarSeProducao(ambienteDaLoja) {
  if (ambienteDaLoja === "producao") {
    throw new Error("TRAVADO: o cadastro da loja diz producao. O teste de homologação não roda.");
  }
}

export function travarSeBancoDeLoja({ temTokenProducao, temNotaForaDaLojaExemplo }) {
  if (temTokenProducao) {
    throw new Error("TRAVADO: há token de produção guardado. O teste não roda.");
  }
  if (temNotaForaDaLojaExemplo) {
    throw new Error("TRAVADO: há nota fiscal fora da loja de exemplo. O teste não roda.");
  }
}

/** Só chama o host do Supabase de teste (do .env) ou um host de homologação. */
export function hostPermitido(url, hostsPermitidos) {
  let host;
  try {
    host = new URL(url).host;
  } catch {
    return false;
  }
  return hostsPermitidos.includes(host);
}

/**
 * Valida a chave de acesso da NFS-e Nacional (NT 009 v1.02, item 2.17).
 * Espelho em JS puro da validarChaveNfseNacional() da Edge Function
 * checagem-fiscal — duplicação pequena, documentada nos dois lugares.
 * Série da DPS nas posições 41–45 (com zeros), aleatório 46–49 alfanumérico,
 * DV só conferido como dígito (o algoritmo do DV é desconhecido).
 */
export function validarChaveNfse(chave, serieDps) {
  const nucleo = chave.startsWith("NFS") ? chave.slice(3) : chave;
  if (nucleo.length !== 50) {
    return { valida: false, motivo: `A chave tem ${nucleo.length} posições; o esperado são 50 (ou 53 com o prefixo "NFS").` };
  }
  const serie = String(serieDps).padStart(5, "0");
  if (nucleo.slice(40, 45) !== serie) {
    return {
      valida: false,
      motivo: `A série da DPS na chave (${nucleo.slice(40, 45)}) não bate com a série da DPS (${serie}).`,
    };
  }
  if (!/^[A-Za-z0-9]{4}$/.test(nucleo.slice(45, 49))) {
    return { valida: false, motivo: "O código aleatório da chave (posições 46–49) não é alfanumérico." };
  }
  if (!/^\d$/.test(nucleo.slice(49, 50))) {
    return { valida: false, motivo: "O dígito verificador da chave (posição 50) não é um dígito." };
  }
  return { valida: true };
}

/**
 * A chave de 44 dígitos da NFC-e (modelo 65, SP), com DV módulo 11.
 * Espelho em JS puro da chaveNfce() do cliente (src/lib/emissorProprio.ts) —
 * duplicação pequena, documentada nos dois lugares. Serve para o H1 não
 * repetir número entre rodadas: o número da nota vem do relógio e a chave é
 * calculada a partir dele.
 */
export function montarChaveNfce({ cnpj, serie, numero, cNF, anoMes }) {
  const base =
    "35" + // cUF — SP
    anoMes + // AAMM
    cnpj.padStart(14, "0") +
    "65" + // mod
    String(serie).padStart(3, "0") +
    String(numero).padStart(9, "0") +
    "1" + // tpEmis — normal
    String(cNF).padStart(8, "0");
  const pesos = [2, 3, 4, 5, 6, 7, 8, 9];
  let soma = 0;
  for (let i = 0; i < base.length; i++) {
    soma += Number(base[base.length - 1 - i]) * pesos[i % pesos.length];
  }
  const resto = soma % 11;
  const dv = resto === 0 || resto === 1 ? 0 : 11 - resto;
  return base + String(dv);
}

/** cIndOp pelo local da prestação (mesma regra de cIndOpPorLocalDaPrestacao em
 *  src/lib/emissorProprio.ts; um teste confere): dentro do município 050101, fora 050102. */
export function cIndOpPorLocal(municipioPrestador, municipioPrestacao) {
  return String(municipioPrestacao) === String(municipioPrestador) ? "050101" : "050102";
}

/** O Id do infDPS (45 caracteres): "DPS" + cLocEmi + tpInsc + CNPJ + série + nDPS. */
export function montarIdInfDps({ cnpj, serie, numero, cLocEmi = "3500000" }) {
  return (
    "DPS" +
    cLocEmi +
    "2" +
    cnpj.padStart(14, "0") +
    String(serie).padStart(5, "0") +
    String(numero).padStart(15, "0")
  );
}

/** Data e hora locais (America/Sao_Paulo) para {{DHEMI}}/{{DCOMPET}}.
 *  O fuso é fixo em UTC-3 desde 2019 (sem horário de verão). */
function partesDataSP(agora) {
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(agora));
  const v = (tipo) => partes.find((p) => p.type === tipo).value;
  return {
    data: `${v("year")}-${v("month")}-${v("day")}`,
    hora: `${v("hour")}:${v("minute")}:${v("second")}`,
  };
}

/** B03-10 (897): a mesma regra de src/schemas/regrasNfce.ts (o roteiro não importa TS). */
export function cnfProibido(cnf, numeroNota) {
  const digitos = [...cnf].map(Number);
  return (
    Number(cnf) === Number(numeroNota) ||
    digitos.every((d) => d === digitos[0]) ||
    digitos.every((d, i) => d === (digitos[0] + i) % 10)
  );
}

/**
 * Substitui os marcadores do XML do caso pelos valores da rodada.
 * {{CNPJ_LOJA}} — o CNPJ da loja de teste (do cadastro, não do caso).
 * {{NDPS}} / {{ID_INFDPS}} — número da DPS e Id do infDPS (do relógio).
 * {{DHEMI}} / {{DCOMPET}} — emissão e competência (relógio, America/Sao_Paulo).
 * {{CLOCEMI}} — código IBGE do município emissor (do cadastro da loja).
 * {{NNF}} / {{CHAVE_NFCE}} — número e chave da NFC-e (do relógio).
 */
export function prepararXml(xml, { cnpj, agora = Date.now(), cLocEmi = "3500000", ie = "", perfil, cLocPrest, aliquotasSn }) {
  // O elemento nDPS não aceita zeros à esquerda (TSNumDPS): sai o inteiro
  // puro. O Id do infDPS é que carrega o número preenchido em 15 posições
  // (montarIdInfDps já preenche).
  const nDps = String(agora);
  // nNF não aceita zero à esquerda no esquema (pattern [1-9][0-9]{0,8}):
  // o número vem do relógio e pode começar com 0 — rejeição 225 provada
  // em 11/12/2026. A chave preenche com zeros de qualquer jeito.
  const nNf = String(agora).slice(-9).replace(/^0+/, "") || "1";
  // cNF aleatório, sem os valores que a regra proíbe.
  let cNf;
  do cNf = String(randomInt(0, 100_000_000)).padStart(8, "0");
  while (cnfProibido(cNf, nNf));
  // AAMM do mesmo relógio do dhEmi (Brasília), não do UTC.
  const { data, hora } = partesDataSP(agora);
  const anoMes = data.slice(2, 4) + data.slice(5, 7);
  const chaveNfce = montarChaveNfce({ cnpj, serie: 1, numero: nNf, cNF: cNf, anoMes });
  // S1: o item vale 100,00, então o imposto é a própria alíquota, em centavos.
  if (aliquotasSn) {
    for (const [nome, aliquota] of [["IBS", aliquotasSn.ibs], ["CBS", aliquotasSn.cbs]]) {
      xml = xml
        .replaceAll(`{{P_${nome}_SN}}`, aliquota.toFixed(4))
        .replaceAll(`{{V_${nome}_SN}}`, (Math.round(Math.round(aliquota * 10_000) / 100) / 100).toFixed(2));
    }
  }
  return xml
    .replaceAll("{{CNPJ_LOJA}}", cnpj)
    .replaceAll("{{IE_LOJA}}", ie)
    .replaceAll("{{REG_AP_IBSCBS_SN}}", perfil ? String(perfil.regApIBSCBSSN) : "{{REG_AP_IBSCBS_SN}}")
    .replaceAll("{{C_ATV_SN}}", perfil ? String(perfil.cAtvSN) : "{{C_ATV_SN}}")
    .replaceAll("{{CLOCPREST}}", cLocPrest ?? cLocEmi)
    .replaceAll("{{CINDOP}}", cIndOpPorLocal(cLocEmi, cLocPrest ?? cLocEmi))
    .replaceAll("{{CLOCEMI}}", cLocEmi)
    .replaceAll("{{DHEMI}}", `${data}T${hora}-03:00`)
    .replaceAll("{{DCOMPET}}", data)
    .replaceAll("{{NDPS}}", nDps)
    .replaceAll("{{ID_INFDPS}}", montarIdInfDps({ cnpj, serie: 1, numero: nDps, cLocEmi }))
    .replaceAll("{{NNF}}", nNf)
    .replaceAll("{{CNF}}", cNf)
    .replaceAll("{{CDV}}", chaveNfce.slice(-1))
    .replaceAll("{{CHAVE_NFCE}}", chaveNfce);
}

/**
 * Classifica a resposta do porteiro para um caso. O relatório distingue:
 * - "passou": autorizada como esperado;
 * - "bloqueado-assinatura": o porteiro recusou com 501 sem_assinatura — o
 *   assinador com A1 ainda não existe. Não é falha: é o estado atual do
 *   protótipo;
 * - "bloqueado-credencial": sem CSC/ID Token de homologação (H1);
 * - "recusa-convenio": motivo de governo (município fora do convênio da
 *   homologação, ambiente fora do ar) — não é falha de código;
 * - "falhou": recusa de leiaute ou erro — é o que dispara o alerta urgente.
 */
export function classificarRecusa(caso, resposta) {
  const base = { casoId: caso.id };
  if (resposta.ok) {
    // O H6 só é enviado se os 3 campos estão no XML (conferirCamposNt009).
    const campos = caso.so_nt009 && caso.id === "H6" ? " XML enviado com regApIBSCBSSN, cAtvSN e cIndOp." : "";
    return { ...base, status: "passou", detalhe: `Esperado "${caso.esperado}" — voltou autorizado.${campos}` };
  }
  const erro = resposta.erro ?? resposta.motivo ?? "sem mensagem de erro";
  if (resposta.motivo === "sem_assinatura" || /assinatura/i.test(erro)) {
    return {
      ...base,
      status: "bloqueado-assinatura",
      detalhe: `Sem assinatura com certificado A1 (o assinador ainda não existe): ${erro}`,
    };
  }
  // O porteiro recusou antes de montar o pacote (sem certificado, nota
  // desconhecida, sem protocolo na NFC-e): não é falha do transporte nem
  // recusa da SEFAZ — é o porteiro dizendo o que falta. Não conta como
  // "falhou" no resumo.
  if (resposta.motivo === "sem_cancelamento" || resposta.motivo === "nao_implementado") {
    return {
      ...base,
      status: "nao-implementado",
      detalhe: `Ação ainda não implementada no porteiro: ${erro}`,
    };
  }
  if (caso.id === "H1" && /csc|código de segurança|credenci/i.test(erro)) {
    return { ...base, status: "bloqueado-credencial", detalhe: `Sem CSC/ID Token de homologação: ${erro}` };
  }
  if (MOTIVOS_DE_GOVERNO.some((m) => erro.toLowerCase().includes(m.toLowerCase()))) {
    return { ...base, status: "recusa-convenio", detalhe: `Recusa de governo (convênio/ambiente), não de código: ${erro}` };
  }
  return { ...base, status: "falhou", detalhe: `Recusado: ${erro}` };
}

// ---------------------------------------------------------------------------
// AUTOCORREÇÃO SEGURA DE REJEIÇÕES — espelho em JS puro de
// src/lib/autocorrecaoRejeicao.ts (o roteiro roda em Node direto e não
// importa TS). Manter os dois iguais; os testes dos dois lados cobrem os
// mesmos casos.
//
// Política (meio-termo, decisão da dona, 10/12/2026): auto-conserta SÓ
// erro mecânico (versão do XML, encoding, ordem de campo, formato de dado,
// erro transitório de transporte). Classificação fiscal (CST, cClassTrib,
// CFOP, NCM, CEST, CSOSN, cIndOp, cNBS, regime, valores, tomador) NUNCA é
// auto-consertada — só classificada, registrada, sugerida e alertada.
// Travas: no máximo 3 tentativas por documento; todo auto-conserto vai
// para a sessão (antes/depois, código, hora); EMISSOR_AUTOCORRECAO=off
// desliga tudo; nunca inventa dado.
// ---------------------------------------------------------------------------

export const MAX_TENTATIVAS_AUTOCORRECAO = 3;
export const VERSAO_DPS_CORRETA = "1.02";
export const DECLARACAO_XML_UTF8 = '<?xml version="1.0" encoding="UTF-8"?>';

/** Ordem canônica dos filhos diretos do infDPS (XSD 1.02 restrita, conferida por teste contra leiaute-dps-1.02.json). */
export const ORDEM_INF_DPS = [
  "tpAmb",
  "dhEmi",
  "verAplic",
  "serie",
  "nDPS",
  "dCompet",
  "tpEmit",
  "cMotivoEmisTI",
  "finNFSe",
  "chNFSeRej",
  "cLocEmi",
  "subst",
  "prest",
  "toma",
  "indDest",
  "dest",
  "interm",
  "serv",
  "valores",
  "IBSCBS",
];

/** DPS com versao 1.00/1.01 → 1.02 (só na tag raiz `<DPS ...>`). */
export function consertarVersaoDps(xml) {
  return xml.replace(/(<DPS[^>]*versao=")1\.0[01](")/, `$1${VERSAO_DPS_CORRETA}$2`);
}

/** Adiciona a declaração XML UTF-8 quando ela falta no início. */
export function adicionarDeclaracaoUtf8(xml) {
  if (xml.startsWith("<?xml")) return xml;
  return DECLARACAO_XML_UTF8 + xml;
}

/** CEP com formatação (`12345-678`) → só dígitos (`12345678`). */
export function consertarFormatoCep(xml) {
  return xml.replace(/<CEP>([^<]*)<\/CEP>/g, (trecho, conteudo) => {
    const digitos = conteudo.replace(/\D/g, "");
    return digitos.length === 8 && digitos !== conteudo ? `<CEP>${digitos}</CEP>` : trecho;
  });
}

/** Data em formato brasileiro dentro de dCompet/dhEmi → AAAA-MM-DD. */
export function consertarFormatoData(xml) {
  const trocar = (trecho, conteudo) => {
    const m = conteudo.match(/^(\d{2})\/(\d{2})\/(\d{4})(.*)$/);
    if (!m) return trecho;
    const dia = Number(m[1]);
    const mes = Number(m[2]);
    if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return trecho;
    return trecho.replace(conteudo, `${m[3]}-${m[2]}-${m[1]}${m[4]}`);
  };
  return xml
    .replace(/<dCompet>([^<]*)<\/dCompet>/g, trocar)
    .replace(/<dhEmi>([^<]*)<\/dhEmi>/g, trocar);
}

/** Número em formato brasileiro (`1.234,56` → `1234.56`), mesmo valor. */
export function consertarFormatoNumero(xml) {
  const tags = ["vServ", "vBC", "vDesc", "vOutro"];
  const padrao = new RegExp(`<(${tags.join("|")})>([^<]*)</\\1>`, "g");
  return xml.replace(padrao, (trecho, tag, conteudo) => {
    const m = conteudo.match(/^(\d{1,3}(?:\.\d{3})*),(\d{2})$/);
    if (!m) return trecho;
    return `<${tag}>${m[1].replace(/\./g, "")}.${m[2]}</${tag}>`;
  });
}

function dividirFilhosInfDps(xml) {
  const inicio = xml.match(/<infDPS\b[^>]*>/);
  if (!inicio || inicio.index === undefined) return null;
  const fimAbertura = inicio.index + inicio[0].length;
  const fim = xml.indexOf("</infDPS>", fimAbertura);
  if (fim === -1) return null;
  const dentro = xml.slice(fimAbertura, fim);
  const filhos = [];
  let i = 0;
  while (i < dentro.length) {
    const lt = dentro.indexOf("<", i);
    if (lt === -1) break;
    if (dentro.slice(i, lt).trim() !== "") return null;
    if (dentro.startsWith("<!--", lt) || dentro.startsWith("<?", lt) || dentro.startsWith("<!", lt)) {
      const fimEspecial = dentro.indexOf(dentro.startsWith("<!--", lt) ? "-->" : "?>", lt + 2);
      if (fimEspecial === -1) return null;
      i = fimEspecial + (dentro.startsWith("<!--", lt) ? 3 : 2);
      continue;
    }
    if (dentro.startsWith("</", lt)) return null;
    const gt = dentro.indexOf(">", lt);
    if (gt === -1) return null;
    const dentroTag = dentro.slice(lt + 1, gt);
    const nome = dentroTag.split(/\s/)[0] ?? "";
    if (!nome) return null;
    if (dentroTag.endsWith("/")) {
      filhos.push(dentro.slice(lt, gt + 1));
      i = gt + 1;
      continue;
    }
    let profundidade = 1;
    let j = gt + 1;
    while (j < dentro.length && profundidade > 0) {
      const proximoLt = dentro.indexOf("<", j);
      if (proximoLt === -1) break;
      if (dentro.startsWith(`</${nome}`, proximoLt)) {
        profundidade -= 1;
        j = dentro.indexOf(">", proximoLt) + 1;
      } else if (dentro.startsWith(`<${nome}`, proximoLt) && !dentro.startsWith(`</${nome}`, proximoLt)) {
        const fimTag = dentro.indexOf(">", proximoLt);
        if (fimTag === -1) break;
        if (!dentro.slice(proximoLt + 1, fimTag).endsWith("/")) profundidade += 1;
        j = fimTag + 1;
      } else {
        j = proximoLt + 1;
      }
    }
    if (profundidade !== 0) return null;
    filhos.push(dentro.slice(lt, j));
    i = j;
  }
  if (dentro.slice(i).trim() !== "") return null;
  return { abertura: xml.slice(0, fimAbertura), filhos, fechamento: xml.slice(fim) };
}

function nomeDoFilho(filhoXml) {
  return filhoXml.match(/^<([A-Za-z0-9_]+)/)?.[1] ?? "";
}

/** Reordena os filhos do infDPS para a ordem canônica; não toca em filho desconhecido. */
export function reordenarInfDps(xml) {
  const dividido = dividirFilhosInfDps(xml);
  if (!dividido) return xml;
  const nomes = dividido.filhos.map(nomeDoFilho);
  if (nomes.some((n) => !ORDEM_INF_DPS.includes(n))) return xml;
  const ordem = new Map(ORDEM_INF_DPS.map((n, i) => [n, i]));
  const ordenado = dividido.filhos
    .map((filho, i) => ({ filho, indice: ordem.get(nomes[i]) ?? 99, posicao: i }))
    .sort((a, b) => a.indice - b.indice || a.posicao - b.posicao)
    .map((e) => e.filho);
  const jaOrdenado = ordenado.every((f, i) => f === dividido.filhos[i]);
  if (jaOrdenado) return xml;
  return dividido.abertura + ordenado.join("") + dividido.fechamento;
}

/** Extrai o código (E1235, E0860...) do detalhe, quando houver. */
export function extrairCodigoRejeicao(detalhe) {
  return detalhe.match(/\b(E\d{4})\b/)?.[1] ?? null;
}

const CONSERTO_REENVIO_TRANSPORTE = {
  id: "reenvio-transporte",
  descricao: "Erro transitório de transporte (timeout/5xx) — reenviar o mesmo pacote.",
  aplicarXml: (xml) => xml,
};

const CONSERTO_VERSAO_DPS = {
  id: "versao-dps-1.00-para-1.02",
  descricao: "DPS na versão 1.00/1.01 — a Produção Restrita só aceita 1.02.",
  aplicarXml: consertarVersaoDps,
};

const CONSERTO_DECLARACAO_UTF8 = {
  id: "declaracao-utf8",
  descricao: "Declaração XML UTF-8 faltando — a SEFIN exige a declaração.",
  aplicarXml: adicionarDeclaracaoUtf8,
};

const CONSERTO_ORDEM_INF_DPS = {
  id: "ordem-infdps",
  descricao: "Ordem dos filhos do infDPS fora do esquema — reordenar para o leiaute 1.02.",
  aplicarXml: reordenarInfDps,
};

const CONSERTO_FORMATO_CEP = {
  id: "formato-cep",
  descricao: "CEP com formatação — o esquema aceita só os 8 dígitos.",
  aplicarXml: consertarFormatoCep,
};

const CONSERTO_FORMATO_DATA = {
  id: "formato-data",
  descricao: "Data em formato brasileiro — o esquema aceita só AAAA-MM-DD.",
  aplicarXml: consertarFormatoData,
};

const CONSERTO_FORMATO_NUMERO = {
  id: "formato-numero",
  descricao: "Número em formato brasileiro — o esquema aceita só ponto decimal.",
  aplicarXml: consertarFormatoNumero,
};

const PADRAO_TRANSPORTE =
  /timeout|não respondeu|nao respondeu|ECONNRESET|ECONNREFUSED|socket hang up|falha no envio|HTTP 5\d\d|erro 5\d\d|temporariamente indisponível/i;

function mecanico(conserto, codigo, sugestao) {
  return { tipo: "mecanico", codigo, sugestao, conserto };
}

function fiscal(codigo, sugestao) {
  return { tipo: "fiscal", codigo, sugestao, conserto: null };
}

function desconhecido(codigo, detalhe) {
  return {
    tipo: "desconhecido",
    codigo,
    sugestao:
      `Código de rejeição desconhecido (${codigo ?? "sem código"}) — não retentar. ` +
      `Ler o detalhe e decidir com um humano: ${detalhe}`,
    conserto: null,
  };
}

/**
 * Classifica uma rejeição do emissor próprio (espelho de
 * classificarRejeicao() de src/lib/autocorrecaoRejeicao.ts).
 */
export function classificarRejeicaoAutocorrecao({ codigo: codigoInformado, detalhe, motivo, xml }) {
  const texto = detalhe ?? "";
  const xmlAtual = xml ?? "";
  const codigo = codigoInformado ?? extrairCodigoRejeicao(texto);

  if (motivo === "versao_dps") {
    return mecanico(
      CONSERTO_VERSAO_DPS,
      "E1235",
      "A DPS estava na versão 1.00/1.01 e a Produção Restrita só aceita 1.02 — consertado automaticamente (só a versão do leiaute, nada fiscal).",
    );
  }

  if (PADRAO_TRANSPORTE.test(texto)) {
    return mecanico(
      CONSERTO_REENVIO_TRANSPORTE,
      codigo,
      "Erro transitório de transporte — reenviar o mesmo pacote (nada muda no documento).",
    );
  }

  if (codigo === "E1229" || /E1229|encoding|UTF-8/i.test(texto)) {
    return mecanico(
      CONSERTO_DECLARACAO_UTF8,
      codigo ?? "E1229",
      "A SEFIN exige a declaração XML UTF-8 — adicionada automaticamente (só o cabeçalho, nada fiscal).",
    );
  }

  if (codigo === "E1235") {
    if (/gIBSCBS/i.test(texto) && /vBC|valores/i.test(texto)) {
      return fiscal(
        codigo,
        "A DPS não envia valores de IBS/CBS (só declara CST/cClassTrib) — os valores são calculados pela SEFAZ e voltam na nota autorizada. Tirar o grupo de valores do XML e reenviar (decisão humana, não automática).",
      );
    }
    if (/TVerNFSe|vers[aã]o/i.test(texto) || consertarVersaoDps(xmlAtual) !== xmlAtual) {
      return mecanico(
        CONSERTO_VERSAO_DPS,
        codigo,
        "O esquema recusou a versão do leiaute — consertado automaticamente para 1.02 (só a versão, nada fiscal).",
      );
    }
    if (/invalid child element|fora de ordem|ordem/i.test(texto)) {
      if (reordenarInfDps(xmlAtual) !== xmlAtual) {
        return mecanico(
          CONSERTO_ORDEM_INF_DPS,
          codigo,
          "Elemento fora de ordem no infDPS — reordenado automaticamente para o leiaute 1.02 (só a ordem, nada fiscal).",
        );
      }
      return fiscal(
        codigo,
        "O esquema recusou um elemento do infDPS, mas a ordem já está certa — o problema é de estrutura (grupo que não deveria estar ali ou campo faltando). Conferir o elemento citado no detalhe com um humano; nada de conserto automático.",
      );
    }
    if (/CEP/i.test(texto) && consertarFormatoCep(xmlAtual) !== xmlAtual) {
      return mecanico(
        CONSERTO_FORMATO_CEP,
        codigo,
        "CEP com formatação — consertado automaticamente para só os 8 dígitos (mesmo CEP, só o formato).",
      );
    }
    if (/dCompet|dhEmi|data/i.test(texto) && consertarFormatoData(xmlAtual) !== xmlAtual) {
      return mecanico(
        CONSERTO_FORMATO_DATA,
        codigo,
        "Data em formato brasileiro — consertada automaticamente para AAAA-MM-DD (mesma data, só o formato).",
      );
    }
    if (/vServ|vBC|valor/i.test(texto) && consertarFormatoNumero(xmlAtual) !== xmlAtual) {
      return mecanico(
        CONSERTO_FORMATO_NUMERO,
        codigo,
        "Número em formato brasileiro — consertado automaticamente para ponto decimal (mesmo valor, só o formato).",
      );
    }
    const tentativas = [CONSERTO_VERSAO_DPS, CONSERTO_DECLARACAO_UTF8, CONSERTO_ORDEM_INF_DPS];
    for (const conserto of tentativas) {
      if (conserto.aplicarXml(xmlAtual) !== xmlAtual) {
        return mecanico(conserto, codigo, `E1235 sem detalhe específico — aplicado o conserto mecânico ${conserto.id} (só leiaute, nada fiscal).`);
      }
    }
    return fiscal(
      codigo,
      "O esquema recusou a DPS e nenhum conserto mecânico se aplica — o problema é de estrutura do documento. Conferir o detalhe com um humano; nada de conserto automático.",
    );
  }

  if (codigo === "E0860") {
    return fiscal(
      codigo,
      "Com CST de tributação, a SEFAZ exige cIndOp na DPS. O cIndOp vem da tabela de parametrização por (serviço, regime) — conferir com o contador qual código descreve a operação (onde o serviço acontece) e completar a tabela. Nunca chutar o código.",
    );
  }

  if (codigo === "E0239") {
    return fiscal(
      codigo,
      "O cIndOp atual exige tomador identificado com endereço nacional. Ou o cIndOp está errado para a operação (conferir com o contador — ex.: serviço no estabelecimento do prestador tem incidência no prestador), ou falta o endereço real do tomador. NUNCA inventar endereço — só dado real do cadastro.",
    );
  }

  if (codigo === "E0187") {
    return fiscal(
      codigo,
      "O cIndOp informado exige o grupo do tomador na DPS. Conferir com o contador se o cIndOp está certo para a operação; se estiver, completar o tomador com dado real do cadastro. NUNCA inventar tomador.",
    );
  }

  if (codigo === "E0244" || codigo === "E0245") {
    return fiscal(
      codigo,
      "A SEFAZ recusou os dados do tomador. Conferir o tomador com dado real do cadastro (documento e endereço) — nunca inventar dado. Se o tomador é fictício de teste, trocar por um dado de teste válido.",
    );
  }

  if (codigo) {
    return desconhecido(codigo, texto);
  }
  return desconhecido(null, texto);
}

/** Kill-switch: EMISSOR_AUTOCORRECAO=off (ou 0/false/não) desliga o auto-conserto. */
export function autocorrecaoAtivada(env = process.env) {
  const valor = String(env?.EMISSOR_AUTOCORRECAO ?? "").trim().toLowerCase();
  return valor !== "off" && valor !== "0" && valor !== "false" && valor !== "nao" && valor !== "não";
}

export function criarSessaoAutocorrecao() {
  return { tentativas: [], encerrada: false, motivoEncerramento: null };
}

/**
 * Decide o próximo passo depois de uma rejeição classificada (espelho de
 * decidirProximaAcao() de src/lib/autocorrecaoRejeicao.ts). Registra a
 * tentativa na sessão (antes/depois, código, hora) quando retenta.
 */
export function decidirProximaAcao(sessao, classificacao, xmlAtual, opcoes = {}) {
  const encerrar = (motivo) => {
    sessao.encerrada = true;
    sessao.motivoEncerramento = motivo;
    return { acao: "parar", xml: xmlAtual, motivo };
  };

  if (sessao.encerrada) {
    return { acao: "parar", xml: xmlAtual, motivo: sessao.motivoEncerramento ?? "Sessão encerrada." };
  }
  const ligada = opcoes.autocorrecaoLigada ?? autocorrecaoAtivada();
  if (!ligada) {
    return encerrar("Autocorreção desligada pelo kill-switch (EMISSOR_AUTOCORRECAO=off).");
  }
  if (sessao.tentativas.length >= MAX_TENTATIVAS_AUTOCORRECAO) {
    return encerrar(`Limite de ${MAX_TENTATIVAS_AUTOCORRECAO} tentativas atingido — parar e alertar.`);
  }
  if (classificacao.tipo !== "mecanico" || !classificacao.conserto) {
    return encerrar(
      classificacao.tipo === "fiscal"
        ? `Rejeição fiscal (${classificacao.codigo ?? "sem código"}) — não auto-consertar. ${classificacao.sugestao}`
        : `Rejeição desconhecida (${classificacao.codigo ?? "sem código"}) — não retentar. ${classificacao.sugestao}`,
    );
  }
  const conserto = classificacao.conserto;
  const xmlNovo = conserto.aplicarXml(xmlAtual);
  if (xmlNovo === xmlAtual && conserto.id !== CONSERTO_REENVIO_TRANSPORTE.id) {
    return encerrar(`O conserto ${conserto.id} não muda o XML — o problema não é mecânico. ${classificacao.sugestao}`);
  }
  sessao.tentativas.push({
    tentativa: sessao.tentativas.length + 1,
    codigo: classificacao.codigo,
    consertoId: conserto.id,
    xmlAntes: xmlAtual,
    xmlDepois: xmlNovo,
    quando: new Date().toISOString(),
  });
  return {
    acao: "retentar",
    xml: xmlNovo,
    motivo: `Tentativa ${sessao.tentativas.length}: conserto ${conserto.id} aplicado. ${classificacao.sugestao}`,
  };
}

/** Formata a trilha de auditoria da sessão para o relatório (sem o XML, só o resumo). */
export function resumoAuditoriaAutocorrecao(sessao) {
  if (!sessao.tentativas.length) return "";
  const partes = sessao.tentativas.map(
    (t) => `tentativa ${t.tentativa}: ${t.consertoId} (${t.codigo ?? "sem código"}, ${t.quando})`,
  );
  return ` Autocorreção aplicada — ${partes.join("; ")}.`;
}

export function montarResumo(resultados) {
  const falhas = resultados.filter((r) => r.status === "falhou");
  const passou = falhas.length === 0;
  return {
    geradoEm: new Date().toISOString(),
    passou,
    resultados,
    resumo: passou
      ? "Homologação verde: nada falhou (bloqueio por credencial/assinatura e caso não rodado não são falha)."
      : `${falhas.length} caso(s) falhou(ram): ${falhas.map((f) => f.casoId).join(", ")}. ` +
        "Nada muda em produção. Alerta urgente para a dona; o conserto passa por código + teste + homologação.",
  };
}

const ROTULO_STATUS = {
  passou: "✅ Passou",
  falhou: "❌ Falhou",
  "bloqueado-credencial": "⚪ Bloqueado por credencial",
  "bloqueado-assinatura": "⚪ Bloqueado por assinatura",
  "recusa-convenio": "🟡 Recusa de convênio",
  "nao-implementado": "⚪ Não implementado",
  "nao-rodou": "⚪ Não rodou",
  validado: "🔎 XML validado (dry-run)",
};

export function montarRelatorioTexto(resultado, casos) {
  const linhas = [];
  const data = new Date(resultado.geradoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  linhas.push("# Relatório de homologação do emissor próprio");
  linhas.push("");
  linhas.push(`**Gerado em:** ${data} (horário de Brasília)`);
  linhas.push(`**Nível:** ${resultado.passou ? "🟢 Tudo certo" : "🔴 Urgente"}`);
  linhas.push(`**Resumo:** ${resultado.resumo}`);
  linhas.push("");
  linhas.push("## Teste de homologação de hoje");
  linhas.push("");
  linhas.push("| Caso | Resultado |");
  linhas.push("|---|---|");
  for (const r of resultado.resultados) {
    const caso = casos.find((c) => c.id === r.casoId);
    linhas.push(`| ${r.casoId} — ${caso?.nome ?? r.casoId} | ${ROTULO_STATUS[r.status]} (${r.detalhe}) |`);
  }
  linhas.push("");
  linhas.push("**Resumo:** " + (resultado.passou ? "homologação verde." : "homologação com falha — ver acima."));
  linhas.push("");
  linhas.push("## Próximos passos (a dona decide)");
  linhas.push("");
  if (resultado.passou) {
    linhas.push("1. Nada a decidir. Próxima rodada no horário agendado.");
  } else {
    linhas.push("1. Ler a recusa do caso que falhou e conferir se é leiaute (código) ou governo (convênio).");
    linhas.push("2. Se for leiaute: o conserto passa por código + teste + homologação — nada muda em produção.");
    linhas.push("3. Nada muda em produção, nenhum código muda, nenhuma nota muda de leiaute — até o sim da dona.");
  }
  linhas.push("");
  return linhas.join("\n");
}

function lerEnv() {
  const caminho = path.join(RAIZ, ".env");
  if (!fs.existsSync(caminho)) throw new Error("Falta o arquivo .env na raiz do repo.");
  const valores = {};
  for (const linha of fs.readFileSync(caminho, "utf8").split("\n")) {
    const m = linha.match(/^([A-Z_]+)=(.*)$/);
    if (m) valores[m[1]] = m[2].trim();
  }
  const url = valores.VITE_SUPABASE_URL || "";
  const chave = valores.VITE_SUPABASE_ANON_KEY || "";
  if (!url || !chave) {
    throw new Error("O .env não tem VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.");
  }
  return { url, chave };
}

async function chamar(url, { metodo = "GET", corpo = null, token = null, anonKey = null } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (anonKey) headers.apikey = anonKey;
  if (token) headers.Authorization = `Bearer ${token}`;
  const resposta = await fetch(url, {
    method: metodo,
    headers,
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  let dados = null;
  try {
    dados = await resposta.json();
  } catch {
    // corpo vazio ou não-JSON: segue com null
  }
  return { status: resposta.status, ok: resposta.ok, dados };
}

// ---------------------------------------------------------------------------
// ENVIO mTLS EM NODE.JS — o transporte do emissor próprio.
//
// O Supabase Edge Runtime (Deno) não oferece mTLS que funcione
// (`Deno.createHttpClient` falha por dentro, conferido em homologação
// 09/12/2026), então quem faz o POST mTLS é quem chama — o app SSACE ou
// este script, ambos em Node.js, que aceitam certificado de cliente em
// `https.request({ cert, key })`. O porteiro (`preparar`) valida, assina
// e devolve o pacote pronto (URL, corpo, contentType, certificado e chave
// em PEM); aqui só acontece o transporte, e a resposta da SEFAZ é
// interpretada logo abaixo. O certificado e a chave nunca vão para log,
// relatório ou arquivo — só vivem na memória desta execução.
// ---------------------------------------------------------------------------

// A SEFAZ-SP usa certificado de servidor da ICP-Brasil, e a lista de
// autoridades que vem no Node (a da Mozilla) não tem NENHUMA raiz da
// ICP-Brasil: sem ela a conexão cai antes de enviar a nota (H1, 24/12/2026).
// A raiz v10 oficial entra SÓ pros hosts da lista abaixo, somada às de
// sempre; a conferência do certificado continua ligada. Mesmo arquivo e
// mesma regra em electron/main.ts.
export const HOSTS_ICP_BRASIL = ["homologacao.nfce.fazenda.sp.gov.br"];
export const RAIZ_ICP_BRASIL = JSON.parse(
  fs.readFileSync(path.join(RAIZ, "electron", "icp-brasil-raiz-v10.json"), "utf8"),
);

/** As autoridades aceitas pro host; undefined = o padrão do Node, sem mudança. */
export function autoridadesDoHost(host, raizPem = RAIZ_ICP_BRASIL.pem, hostsIcp = HOSTS_ICP_BRASIL) {
  if (!hostsIcp.includes(host)) return undefined;
  // getCACertificates (Node 22.15+) respeita o NODE_EXTRA_CA_CERTS de quem roda.
  const padrao = tls.getCACertificates?.("default") ?? tls.rootCertificates;
  return [...padrao, raizPem];
}

/** mTLS com certificado de cliente. Só chama host de homologação. GET só na consulta da NFS-e; sem `metodo`, POST. */
export function enviarMtls({ url, corpo, contentType, certificadoPem, chavePem, hostsPermitidos, metodo = "POST", autoridades }) {
  return new Promise((resolve, reject) => {
    let alvo;
    try {
      alvo = new URL(url);
    } catch {
      reject(new Error(`Endereço de envio inválido: ${url}`));
      return;
    }
    if (!hostsPermitidos.includes(alvo.host)) {
      reject(new Error(`Host de envio não permitido: ${alvo.host}`));
      return;
    }
    const req = https.request(
      alvo,
      {
        method: metodo,
        cert: certificadoPem,
        key: chavePem,
        ca: autoridades ?? autoridadesDoHost(alvo.hostname),
        // Escrito de propósito: sem isto vale o padrão do Node, que a variável
        // NODE_TLS_REJECT_UNAUTHORIZED=0 do computador desliga (#1436).
        rejectUnauthorized: true,
        headers:
          metodo === "GET"
            ? {}
            : { "Content-Type": contentType, "Content-Length": Buffer.byteLength(corpo) },
        timeout: 30_000,
      },
      (res) => {
        let texto = "";
        res.setEncoding("utf8");
        res.on("data", (parte) => {
          texto += parte;
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, corpoTexto: texto }));
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("A SEFAZ não respondeu em 30 segundos."));
    });
    req.on("error", (erro) => {
      reject(new Error(`Não consegui falar com a SEFAZ: ${erro.message}${erro.code ? ` (${erro.code})` : ""}`));
    });
    req.end(metodo === "GET" ? undefined : corpo);
  });
}

/** Decodifica um campo gzip+base64 da SEFIN (a NFSe, o evento registrado). Null = ausente ou inválido. */
export function decodificarGzipBase64(b64) {
  if (typeof b64 !== "string" || !b64) return null;
  try {
    return gunzipSync(Buffer.from(b64, "base64")).toString("utf8");
  } catch {
    return null;
  }
}

// Um item de erro da SEFAZ: { codigo: "E0244", mensagem: "...", correcao: ... }
// ou, no formato da SEFIN Nacional, { Codigo: "E1235", Descricao: "...",
// Complemento: "..." } (maiúsculas, com o detalhe no Complemento), ou só
// uma string. Monta "CÓDIGO: mensagem" (com o complemento quando houver).
// Devolve null quando não dá para extrair nada do item.
function textoDeErro(item) {
  if (typeof item === "string") return item.trim() || null;
  if (item && typeof item === "object") {
    const codigoBruto = item.codigo ?? item.Codigo;
    const codigo = typeof codigoBruto === "string" && codigoBruto.trim() ? codigoBruto.trim() : null;
    for (const campo of ["mensagem", "message", "descricao", "Descricao", "detail", "erro", "error"]) {
      if (typeof item[campo] === "string" && item[campo].trim()) {
        const complBruto = item.Complemento ?? item.complemento;
        const compl = typeof complBruto === "string" && complBruto.trim() ? complBruto.trim() : null;
        const base = codigo ? `${codigo}: ${item[campo].trim()}` : item[campo].trim();
        return compl ? `${base} — ${compl}` : base;
      }
    }
  }
  return null;
}

function mensagemDeErroSefaz(dados, status, corpoTexto) {
  // A SEFIN devolve as recusas como lista [{ codigo, mensagem, correcao }] —
  // o objeto com "mensagem" sozinho não aparece nesse formato, e sem este
  // ramo o motivo se perdia no genérico "A SEFAZ recusou a nota (HTTP 400)".
  if (Array.isArray(dados)) {
    const partes = dados.map(textoDeErro).filter(Boolean);
    if (partes.length) return partes.join("; ");
  }
  if (dados && typeof dados === "object") {
    for (const campo of ["erros", "errors", "listaErros"]) {
      if (Array.isArray(dados[campo])) {
        const partes = dados[campo].map(textoDeErro).filter(Boolean);
        if (partes.length) return partes.join("; ");
      }
    }
    for (const campo of ["message", "mensagem", "erro", "error", "descricao", "detail"]) {
      if (typeof dados[campo] === "string" && dados[campo].trim()) return dados[campo];
    }
  }
  // Nada extraível: mostra um trecho do corpo bruto para o motivo não se perder.
  const trecho = typeof corpoTexto === "string" ? corpoTexto.replace(/\s+/g, " ").trim().slice(0, 3000) : "";
  if (trecho) return `A SEFAZ recusou a nota (HTTP ${status}). Resposta: ${trecho}`;
  return `A SEFAZ recusou a nota (HTTP ${status}).`;
}

/**
 * Interpreta a resposta da SEFIN Nacional ao POST /SefinNacional/nfse.
 * 201 + chaveAcesso → autorizado. Espelho do que o porteiro fazia quando
 * enviava por conta própria — duplicação pequena, documentada nos dois
 * lugares (o porteiro continua sendo a referência do leiaute). A recusa
 * vem como lista [{ codigo, mensagem }] e é extraída para "CÓDIGO: mensagem"
 * (ver mensagemDeErroSefaz); sem isso o motivo se perdia no genérico.
 */
export function interpretarRespostaNfse(status, corpoTexto) {
  let dados = null;
  try {
    dados = JSON.parse(corpoTexto);
  } catch {
    // corpo não-JSON: segue com null
  }
  if (status === 201) {
    const chaveAcesso = typeof dados?.chaveAcesso === "string" ? dados.chaveAcesso : null;
    if (!chaveAcesso) {
      return { ok: false, erro: "A SEFAZ autorizou, mas a resposta veio sem a chave de acesso." };
    }
    return { ok: true, chaveAcesso };
  }
  return { ok: false, erro: mensagemDeErroSefaz(dados, status, corpoTexto) };
}

function textoEntreXml(xml, tag) {
  return xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] ?? "";
}

/**
 * Interpreta o retEnviNFe (SOAP) da SEFAZ-SP. Espelho de
 * interpretarRespostaAutorizacaoNfce() do porteiro — duplicação pequena,
 * documentada nos dois lugares.
 */
export function interpretarRespostaNfce(corpoTexto, statusHttp) {
  // O cStat do lote (104 = lote processado) vem antes do protNFe; o
  // resultado da nota é o cStat de dentro do protNFe (100/150 autorizado,
  // outro = rejeição da nota). Ler o primeiro cStat reprova nota boa —
  // provado em 11/12/2026.
  const prot = corpoTexto.match(/<protNFe[\s>][\s\S]*?<\/protNFe>/)?.[0] ?? corpoTexto;
  const cStat = textoEntreXml(prot, "cStat");
  const xMotivo = textoEntreXml(prot, "xMotivo");
  if (cStat === "100" || cStat === "150") {
    const nProt = textoEntreXml(corpoTexto, "nProt");
    const chNFe = textoEntreXml(corpoTexto, "chNFe");
    if (!nProt || !chNFe) {
      return {
        ok: false,
        erro: "A SEFAZ autorizou, mas a resposta veio sem o protocolo. Nada foi registrado.",
      };
    }
    return { ok: true, chave: chNFe, protocolo: nProt, cStat, xMotivo };
  }
  if (cStat === "103") {
    return {
      ok: false,
      erro: "A SEFAZ respondeu com recibo (modo assíncrono) — só aceito a resposta síncrona. Nada foi registrado.",
    };
  }
  if (cStat) {
    return {
      ok: false,
      erro: xMotivo
        ? `A SEFAZ recusou a NFC-e (${cStat}): ${xMotivo}`
        : `A SEFAZ recusou a NFC-e (cStat ${cStat}).`,
    };
  }
  return { ok: false, erro: `A SEFAZ respondeu sem o esperado (HTTP ${statusHttp}).` };
}

/**
 * Interpreta a consulta da NFS-e Nacional (GET /nfse/{chave}). 200 com
 * a NFSe (o mesmo gzip+base64 do 201, com a chave) → autorizado.
 * Espelho do porteiro e do app.
 */
export function interpretarRespostaConsultaNfse(status, corpoTexto, chave) {
  if (status === 404) {
    return { ok: false, erro: "A SEFAZ não encontrou essa nota." };
  }
  if (status !== 200) {
    let dados = null;
    try {
      dados = JSON.parse(corpoTexto);
    } catch {
      // corpo não-JSON: segue com null
    }
    return { ok: false, erro: mensagemDeErroSefaz(dados, status, corpoTexto) };
  }
  let dados = null;
  try {
    dados = JSON.parse(corpoTexto);
  } catch {
    // corpo não-JSON: segue com null
  }
  const xml = decodificarGzipBase64(dados?.nfseXmlGZipB64);
  if (!xml || !xml.includes(chave)) {
    return { ok: false, erro: "A consulta voltou sem o XML da nota." };
  }
  return { ok: true, chaveAcesso: chave };
}

/**
 * Interpreta a consulta de protocolo da NFC-e (retConsSitNFe, SOAP).
 * cStat 100 → autorizado; 101 → cancelada (passa, com o flag).
 */
export function interpretarRespostaConsultaNfce(corpoTexto, statusHttp) {
  const cStat = textoEntreXml(corpoTexto, "cStat");
  const xMotivo = textoEntreXml(corpoTexto, "xMotivo");
  if (["100", "150", "101", "151"].includes(cStat)) {
    const nProt = textoEntreXml(corpoTexto, "nProt");
    const chNFe = textoEntreXml(corpoTexto, "chNFe");
    if (!chNFe) {
      return { ok: false, erro: "A SEFAZ respondeu à consulta sem a chave da nota." };
    }
    return { ok: true, chave: chNFe, protocolo: nProt, cStat, xMotivo, cancelado: cStat === "101" || cStat === "151" };
  }
  if (cStat) {
    return {
      ok: false,
      erro: xMotivo
        ? `A SEFAZ recusou a consulta da NFC-e (${cStat}): ${xMotivo}`
        : `A SEFAZ recusou a consulta da NFC-e (cStat ${cStat}).`,
    };
  }
  return { ok: false, erro: `A SEFAZ respondeu sem o esperado (HTTP ${statusHttp}).` };
}

/**
 * Interpreta o registro do evento de cancelamento da NFS-e Nacional
 * (POST /nfse/{chave}/eventos). 200/201 com o evento 101101 → cancelado.
 */
export function interpretarRespostaEventoNfse(status, corpoTexto, chave) {
  if (status !== 200 && status !== 201) {
    let dados = null;
    try {
      dados = JSON.parse(corpoTexto);
    } catch {
      // corpo não-JSON: segue com null
    }
    return { ok: false, erro: mensagemDeErroSefaz(dados, status, corpoTexto) };
  }
  let dados = null;
  try {
    dados = JSON.parse(corpoTexto);
  } catch {
    // corpo não-JSON: segue com null
  }
  const xml = decodificarGzipBase64(dados?.eventoXmlGZipB64);
  if (!xml || !xml.includes("101101") || !xml.includes(chave)) {
    return { ok: false, erro: "O cancelamento voltou sem o evento registrado." };
  }
  return { ok: true, chaveAcesso: chave, cancelado: true };
}

/**
 * Interpreta a recepção do evento de cancelamento da NFC-e
 * (retEnvEvento, SOAP). cStat 135 → evento registrado e vinculado.
 */
export function interpretarRespostaEventoNfce(corpoTexto, statusHttp) {
  // O 1º cStat do retEnvEvento é o do LOTE (128); o do cancelamento está
  // dentro do retEvento.
  const evento = corpoTexto.match(/<retEvento[\s>][\s\S]*?<\/retEvento>/)?.[0] ?? corpoTexto;
  const cStat = textoEntreXml(evento, "cStat");
  const xMotivo = textoEntreXml(evento, "xMotivo");
  if (cStat === "135" || cStat === "155") {
    const chNFe = textoEntreXml(corpoTexto, "chNFe");
    if (!chNFe) {
      return { ok: false, erro: "A SEFAZ registrou o cancelamento, mas a resposta veio sem a chave da nota." };
    }
    return { ok: true, chave: chNFe, cStat, xMotivo, cancelado: true };
  }
  if (cStat) {
    return {
      ok: false,
      erro: xMotivo
        ? `A SEFAZ recusou o cancelamento da NFC-e (${cStat}): ${xMotivo}`
        : `A SEFAZ recusou o cancelamento da NFC-e (cStat ${cStat}).`,
    };
  }
  return { ok: false, erro: `A SEFAZ respondeu sem o esperado (HTTP ${statusHttp}).` };
}

/**
 * Uma tentativa de emissão: o porteiro prepara (valida + assina) e este
 * script faz o POST mTLS. Devolve a classificação de entrada (ok/erro/
 * motivo) e os dados da SEFAZ quando autorizou. Sem auto-correção aqui —
 * quem decide retentar é o loop do `emitir` em main(). Uma falha ao
 * chamar o porteiro vira erro de transporte (retentável), em vez de
 * derrubar o script.
 */
async function tentarEmitir({ supabaseUrl, token, anonKey, hostsPermitidos, pedido, tipo }) {
  let preparado;
  try {
    preparado = await chamar(`${supabaseUrl}/functions/v1/emissor-proprio`, {
      metodo: "POST",
      corpo: { ...pedido, acao: "preparar" },
      token,
      anonKey,
    });
  } catch (erro) {
    return {
      entradaClassificacao: {
        ok: false,
        erro: erro instanceof Error ? erro.message : "falha ao chamar o porteiro",
        motivo: "sefaz_fora",
      },
      dadosSefaz: null,
    };
  }
  const pacote = preparado.ok ? preparado.dados?.dados : null;
  if (!pacote?.url || !pacote?.corpo || !pacote?.certificadoPem || !pacote?.chavePem) {
    // O porteiro recusou (sem CSC, sem assinatura, etc.): classifica
    // como antes, sem tocar na SEFAZ.
    return {
      entradaClassificacao: {
        ok: false,
        erro: preparado.dados?.erro,
        motivo: preparado.dados?.motivo,
      },
      dadosSefaz: null,
    };
  }
  let envio = null;
  let entradaClassificacao;
  try {
    envio = await enviarMtls({
      url: pacote.url,
      corpo: pacote.corpo,
      contentType: pacote.contentType,
      certificadoPem: pacote.certificadoPem,
      chavePem: pacote.chavePem,
      hostsPermitidos,
    });
  } catch (erro) {
    entradaClassificacao = {
      ok: false,
      erro: erro instanceof Error ? erro.message : "falha no envio mTLS",
      motivo: "sefaz_fora",
    };
  }
  if (!envio) return { entradaClassificacao, dadosSefaz: null };
  const interpretado =
    tipo === "nfsen"
      ? interpretarRespostaNfse(envio.status, envio.corpoTexto)
      : interpretarRespostaNfce(envio.corpoTexto, envio.status);
  if (interpretado.ok) {
    return { entradaClassificacao: { ok: true }, dadosSefaz: interpretado };
  }
  return {
    entradaClassificacao: { ok: false, erro: interpretado.erro, motivo: "recusa_sefaz" },
    dadosSefaz: null,
  };
}

// ---------------------------------------------------------------------------
// NT 009 — campos novos do Simples (regApIBSCBSSN, cAtvSN, cIndOp). A trava
// do código nasce desligada; esta opção a liga SÓ nesta execução, SÓ em
// homologação (tpAmb 2) e SÓ com perfil escolhido de propósito.
// Os valores do perfil repetem os de PERFIS_SIMPLES (src/lib/emissorProprio.ts);
// um teste confere que os dois não se afastam.
// ---------------------------------------------------------------------------
export const PERFIS_NT009 = {
  anexo3_sem_fator_r: { nome: "Simples Nacional · Anexo III · sem Fator R", regApIBSCBSSN: 1, cAtvSN: "7" },
};
const PERFIL_DRY_RUN = "anexo3_sem_fator_r";

/** Lê --com-campos-nt009 e --perfil=. Recusa sem perfil, com perfil desconhecido
 *  ou com algum XML de caso que não seja tpAmb 2. Não envia nada. */
export function lerOpcaoNt009(argv, casosArquivo) {
  const ligado = argv.includes("--com-campos-nt009");
  const nome = argv.find((a) => a.startsWith("--perfil="))?.slice("--perfil=".length);
  if (!ligado) return { ligado: false };
  if (!nome) throw new Error("TRAVADO: --com-campos-nt009 exige --perfil=<nome> escolhido de propósito (ex.: --perfil=anexo3_sem_fator_r).");
  if (!PERFIS_NT009[nome]) throw new Error(`TRAVADO: perfil "${nome}" desconhecido (conhecidos: ${Object.keys(PERFIS_NT009).join(", ")}).`);
  for (const c of casosArquivo.casos.filter((x) => x.so_nt009 && x.acao === "emitir")) {
    if (!/<tpAmb>2<\/tpAmb>/.test(c.xml)) {
      throw new Error(`TRAVADO: o caso ${c.id} não está em tpAmb 2 (homologação); --com-campos-nt009 recusa produção.`);
    }
  }
  return { ligado: true, perfil: PERFIS_NT009[nome] };
}

/** Por que o caso não vai ao servidor nesta rodada; `null` = vai. */
export function motivoDePular(caso, { nt009, pecas, simples }, emitidas) {
  if (caso.so_nt009 && !nt009) return "Só roda com --com-campos-nt009 (trava da NT 009 desligada).";
  if (caso.so_pecas && !pecas) return "Só roda com --com-casos-de-pecas.";
  if (caso.so_simples && !simples) return "Só roda com --com-casos-simples.";
  const pai = caso.acao === "emitir" ? null : (caso.depende_de ?? "H2");
  if (pai && !emitidas[pai]?.autorizou) return `Depende do ${pai} — a nota do ${pai} não autorizou nesta rodada.`;
  return null;
}

/** O pedido ao porteiro (sem o XML). Consulta e cancelamento usam a ref, a
 *  chave e o protocolo da nota de origem: ref nova daria nota_desconhecida. */
export function montarPedido(caso, { lojaId, ref, emitidas }) {
  const origem = caso.acao === "emitir" ? null : emitidas[caso.depende_de ?? "H2"];
  const pedido = { loja_id: lojaId, acao: caso.acao, tipo: caso.tipo, ref: origem?.ref ?? ref };
  if (caso.acao === "cancelar") pedido.justificativa = caso.justificativa ?? "Nota de teste, cancelada na homologação.";
  if (origem?.chave) pedido.chave = origem.chave;
  // O cancelamento da NFC-e precisa do protocolo de autorização.
  if (caso.acao === "cancelar" && caso.tipo === "nfce" && origem?.protocolo) pedido.protocolo = origem.protocolo;
  return pedido;
}

/** Os 3 campos que o H6 promete: devolve os que NÃO estão no XML. */
export function conferirCamposNt009(xml) {
  const faltando = [];
  if (!/<regApIBSCBSSN>\d+<\/regApIBSCBSSN>/.test(xml)) faltando.push("regApIBSCBSSN");
  if (!/<cAtvSN>[^<]+<\/cAtvSN>/.test(xml)) faltando.push("cAtvSN");
  if (!/<cIndOp>\d{6}<\/cIndOp>/.test(xml)) faltando.push("cIndOp");
  return faltando;
}

/** Lê --com-casos-de-pecas (P1…). Sem a opção, esses casos não vão ao
 *  servidor; com ela, todos têm que estar em tpAmb 2. Não envia nada. */
export function lerOpcaoPecas(argv, casosArquivo) {
  if (!argv.includes("--com-casos-de-pecas")) return { ligado: false };
  for (const c of casosArquivo.casos.filter((x) => x.so_pecas && x.acao === "emitir")) {
    if (!/<tpAmb>2<\/tpAmb>/.test(c.xml)) {
      throw new Error(`TRAVADO: o caso ${c.id} não está em tpAmb 2 (homologação); --com-casos-de-pecas recusa produção.`);
    }
  }
  return { ligado: true };
}

// Alíquotas de MENTIRA, só pro dry-run.
const DRY_RUN_ALIQUOTAS_SN = { ibs: 1.2345, cbs: 2.5 };

/** Lê --com-casos-simples (S1, S2). As duas alíquotas efetivas vêm da linha de
 *  comando: não há valor padrão. Não envia nada. */
export function lerOpcaoSimples(argv, casosArquivo) {
  if (!argv.includes("--com-casos-simples")) return { ligado: false };
  const ler = (nome) => {
    const texto = argv.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3) ?? "";
    if (!/^\d{1,3}(\.\d{1,4})?$/.test(texto) || Number(texto) > 100) {
      throw new Error(`TRAVADO: --com-casos-simples exige --${nome}= (em %, até 4 casas), informada pela contabilidade.`);
    }
    return Number(texto);
  };
  const aliquotas = { ibs: ler("aliquota-ibs-sn"), cbs: ler("aliquota-cbs-sn") };
  for (const c of casosArquivo.casos.filter((x) => x.so_simples)) {
    if (!/<tpAmb>2<\/tpAmb>/.test(c.xml)) {
      throw new Error(`TRAVADO: o caso ${c.id} não está em tpAmb 2 (homologação); --com-casos-simples recusa produção.`);
    }
  }
  return { ligado: true, aliquotas };
}

// CNPJ e município INVENTADOS só pro dry-run (nenhum dado de loja).
const DRY_RUN_CNPJ = "12345678000195";
const DRY_RUN_MUNICIPIO = "3503208";
const DRY_RUN_IE = "123456789012";

/** O XSD da NFe exige a <Signature>, que só entra no envio (porteiro). Pra
 *  conferir o corpo contra o XSD oficial, põe uma assinatura de mentira. */
export function comAssinaturaDeMentira(xml) {
  const id = xml.match(/<infNFe[^>]*\sId="([^"]+)"/)?.[1] ?? "";
  const ds = "http://www.w3.org/2000/09/xmldsig#";
  const c14n = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
  const zeros = "AAAAAAAAAAAAAAAAAAAAAAAAAAA=";
  const assinatura =
    `<Signature xmlns="${ds}"><SignedInfo><CanonicalizationMethod Algorithm="${c14n}"/>` +
    `<SignatureMethod Algorithm="${ds}rsa-sha1"/><Reference URI="#${id}"><Transforms>` +
    `<Transform Algorithm="${ds}enveloped-signature"/><Transform Algorithm="${c14n}"/></Transforms>` +
    `<DigestMethod Algorithm="${ds}sha1"/><DigestValue>${zeros}</DigestValue></Reference></SignedInfo>` +
    `<SignatureValue>AAAA</SignatureValue><KeyInfo><X509Data><X509Certificate>AAAA</X509Certificate>` +
    `</X509Data></KeyInfo></Signature>`;
  return xml.replace("</NFe>", `${assinatura}</NFe>`);
}

function xmllintContra(xsd, xml) {
  const r = spawnSync("xmllint", ["--noout", "--schema", xsd, "-"], { input: xml, encoding: "utf8" });
  if (r.error) return [`xmllint não rodou: ${r.error.message}`];
  return r.status === 0 ? [] : [(r.stderr || "").trim().split("\n").slice(0, 3).join(" | ")];
}

/**
 * --dry-run: valida o XML de cada caso de emissão contra a estrutura do
 * leiaute (e contra o XSD oficial, quando passado em --xsd-dps=/--xsd-nfce=),
 * sem login, sem variável de ambiente e sem tocar em rede.
 */
export function rodarDryRun(casosArquivo, argv = []) {
  const arg = (nome) => argv.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3);
  const xsd = { nfsen: arg("xsd-dps"), nfce: arg("xsd-nfce") };
  const textoCasos = JSON.stringify(casosArquivo);
  if (/sefin\.nfse\.gov\.br|api\.focusnfe\.com\.br|www\.nfce\.fazenda\.sp\.gov\.br/.test(textoCasos)) {
    return [{ casoId: "travas", status: "falhou", detalhe: "host de produção no arquivo de casos" }];
  }
  const agora = Date.now();
  return casosArquivo.casos.map((caso) => {
    if (caso.acao !== "emitir") {
      return { casoId: caso.id, status: "nao-rodou", detalhe: `Dry-run: ${caso.acao} só existe contra o servidor (usa a nota do ${caso.depende_de ?? "H2"}).` };
    }
    const xml = prepararXml(caso.xml, {
      cnpj: DRY_RUN_CNPJ, agora, cLocEmi: DRY_RUN_MUNICIPIO, ie: DRY_RUN_IE,
      perfil: caso.so_nt009 ? PERFIS_NT009[arg("perfil") ?? PERFIL_DRY_RUN] : undefined,
      aliquotasSn: caso.so_simples ? (lerOpcaoSimples(argv, casosArquivo).aliquotas ?? DRY_RUN_ALIQUOTAS_SN) : undefined,
    });
    const problemas = caso.tipo === "nfsen" ? validarDps(xml) : validarNfce(xml);
    if (xsd[caso.tipo]) problemas.push(...xmllintContra(xsd[caso.tipo], caso.tipo === "nfce" ? comAssinaturaDeMentira(xml) : xml));
    return problemas.length
      ? { casoId: caso.id, status: "falhou", detalhe: problemas.join("; ") }
      : { casoId: caso.id, status: "validado", detalhe: `estrutura ${caso.tipo === "nfsen" ? "DPS 1.02" : "NFC-e 4.00"} ok${xsd[caso.tipo] ? " + XSD" : ""}` };
  });
}

// ---------------------------------------------------------------------------
// --so-gerar: monta e SALVA o XML de homologação do H6 (trava da NT 009
// ligada, perfil escolhido) nos 2 casos de cIndOp, pra mandar ao contador.
// NÃO abre conexão, NÃO faz login, NÃO lê cadastro: só dados inventados.
// ---------------------------------------------------------------------------
const MUNICIPIO_FORA_EXEMPLO = "3550308"; // diferente do DRY_RUN_MUNICIPIO

export function gerarXmlsParaContador(casosArquivo, { perfilNome, pasta, agora = Date.now() }) {
  const perfil = PERFIS_NT009[perfilNome];
  if (!perfil) throw new Error(`TRAVADO: perfil "${perfilNome}" desconhecido.`);
  const h6 = casosArquivo.casos.find((c) => c.id === "H6");
  if (!h6) throw new Error("O arquivo de casos não tem o H6.");
  if (!/<tpAmb>2<\/tpAmb>/.test(h6.xml)) throw new Error("TRAVADO: o H6 não está em tpAmb 2 (homologação).");
  const variantes = [
    { sufixo: "cIndOp-050101-dentro-do-municipio", cLocPrest: DRY_RUN_MUNICIPIO },
    { sufixo: "cIndOp-050102-fora-do-municipio", cLocPrest: MUNICIPIO_FORA_EXEMPLO },
  ];
  const saidas = [];
  for (const v of variantes) {
    const xml = prepararXml(h6.xml, { cnpj: DRY_RUN_CNPJ, agora, cLocEmi: DRY_RUN_MUNICIPIO, ie: DRY_RUN_IE, perfil, cLocPrest: v.cLocPrest });
    const problemas = [...validarDps(xml), ...conferirCamposNt009(xml).map((c) => `falta ${c}`)];
    const cIndOp = xml.match(/<cIndOp>(\d{6})<\/cIndOp>/)?.[1];
    if (!v.sufixo.includes(cIndOp ?? "?")) problemas.push(`cIndOp ${cIndOp} não bate com o caso ${v.sufixo}`);
    if (problemas.length) throw new Error(`XML do caso ${v.sufixo} reprovado: ${problemas.join("; ")}`);
    fs.mkdirSync(pasta, { recursive: true });
    const arquivo = path.join(pasta, `NFSe-DPS-homologacao-Simples-Anexo-III-sem-Fator-R-${v.sufixo}.xml`);
    fs.writeFileSync(arquivo, xml, "utf8");
    saidas.push({ arquivo, cIndOp });
  }
  return saidas;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const seco = args.has("--dry-run");
  const confirmarToken = args.has("--confirmar-token-homologacao");
  const caminhoCasos = process.argv.find((a) => a.startsWith("--casos="))?.slice("--casos=".length) ?? CASOS_PADRAO;

  const casosArquivo = JSON.parse(fs.readFileSync(caminhoCasos, "utf8"));
  const casos = casosArquivo.casos;
  const nt009 = lerOpcaoNt009(process.argv, casosArquivo);

  const comPecas = lerOpcaoPecas(process.argv, casosArquivo).ligado;
  const simples = lerOpcaoSimples(process.argv, casosArquivo);

  if (args.has("--so-gerar")) {
    const perfilNome = process.argv.find((a) => a.startsWith("--perfil="))?.slice("--perfil=".length);
    if (!perfilNome) throw new Error("TRAVADO: --so-gerar exige --perfil=<nome> escolhido de propósito (ex.: --perfil=anexo3_sem_fator_r).");
    const pasta = process.argv.find((a) => a.startsWith("--saida="))?.slice("--saida=".length) ?? "xml-para-o-contador";
    const saidas = gerarXmlsParaContador(casosArquivo, { perfilNome, pasta });
    console.log("XML de homologação gerado (nada foi enviado a lugar nenhum; dados de exemplo):");
    for (const s of saidas) console.log(`- ${s.arquivo} (cIndOp ${s.cIndOp})`);
    process.exit(0);
  }
  const osExemplo = casosArquivo.os_exemplo ?? 18;

  if (seco) {
    // --dry-run: não precisa de variável nenhuma, não faz login, não chama
    // rede. Prepara o XML de cada caso de emissão com dados inventados e
    // valida a estrutura (validar-xml-emissor-proprio.mjs); com --xsd-dps= /
    // --xsd-nfce= também roda o xmllint contra o esquema oficial.
    const resultados = rodarDryRun(casosArquivo, process.argv);
    const resultado = montarResumo(resultados);
    console.log(montarRelatorioTexto(resultado, casos));
    process.exit(resultado.passou ? 0 : 1);
  }

  // O `fetch` do login e do porteiro (que devolve o certificado da loja de
  // teste) obedece a esta variável: com ela, nada é enviado (#1436).
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new Error(
      "TRAVADO: este computador está com NODE_TLS_REJECT_UNAUTHORIZED=0, que desliga a conferência de quem está do outro lado. Apague essa variável, abra o terminal de novo e rode outra vez.",
    );
  }

  const { url: supabaseUrl, chave: anonKey } = lerEnv();
  const hostSupabase = new URL(supabaseUrl).host;
  const hostsPermitidos = [hostSupabase, ...HOSTS_HOMOLOGACAO];

  // Trava 4 por construção: o script só chama o Supabase de teste.
  if (!hostPermitido(supabaseUrl, hostsPermitidos)) {
    throw new Error(`TRAVADO: o endereço do Supabase (${hostSupabase}) não está na lista de homologação.`);
  }

  const usuario = process.env.SSACE_TESTE_USUARIO || "";
  const senha = process.env.SSACE_TESTE_SENHA || "";
  const lojaId = process.env.SSACE_TESTE_LOJA_ID || "";
  if (!usuario || !senha || !lojaId) {
    throw new Error(
      "Faltam SSACE_TESTE_USUARIO, SSACE_TESTE_SENHA ou SSACE_TESTE_LOJA_ID. Passe por variável de ambiente — nunca escreva senha no código nem no comando que fica no histórico.",
    );
  }
  if (!confirmarToken) {
    throw new Error(
      "TRAVADO: rode com --confirmar-token-homologacao para afirmar que o token guardado é o de homologação. Sem essa confirmação, o teste não roda (trava 2).",
    );
  }

  // Login via Auth REST (nunca imprime a senha nem o token).
  const login = await chamar(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    metodo: "POST",
    corpo: { email: usuario, password: senha },
    anonKey,
  });
  if (!login.ok || !login.dados?.access_token) {
    throw new Error(`Login no ssace-teste falhou (HTTP ${login.status}). Confira SSACE_TESTE_USUARIO/SSACE_TESTE_SENHA.`);
  }
  const token = login.dados.access_token;

  // Trava 1: o ambiente vem do cadastro da loja, nunca do pedido.
  const fiscais = await chamar(
    `${supabaseUrl}/rest/v1/configuracoes_fiscais_loja?loja_id=eq.${encodeURIComponent(lojaId)}&select=cnpj,focus_nfe_ambiente,codigo_municipio,inscricao_estadual`,
    { token, anonKey },
  );
  if (!fiscais.ok || !fiscais.dados?.[0]) {
    throw new Error("Não consegui ler os dados fiscais da loja de teste. O teste não roda.");
  }
  const ambienteLoja = fiscais.dados[0].focus_nfe_ambiente;
  travarSeProducao(ambienteLoja);
  const cnpjLoja = String(fiscais.dados[0].cnpj ?? "").replace(/\D/g, "");
  if (cnpjLoja.length !== 14) {
    throw new Error("TRAVADO: o CNPJ da loja de teste não está cadastrado.");
  }
  // O município emissor vem do cadastro da loja (o mesmo do Id e do
  // cLocEmi/cLocPrestacao dos casos). Sem cadastro, vale o da loja de teste.
  // A IE do emitente vem do cadastro (IE fictícia é rejeição 209).
  const ieLoja = String(fiscais.dados[0].inscricao_estadual ?? "").replace(/\D/g, "");
  const municipioBruto = String(fiscais.dados[0].codigo_municipio ?? "").replace(/\D/g, "");
  const cLocEmi = municipioBruto ? municipioBruto.padStart(7, "0") : "3503208";

  // Trava 3 (best-effort: o RLS pode esconder as notas de outras lojas).
  const fora = await chamar(
    `${supabaseUrl}/rest/v1/notas_fiscais_arquivos?loja_id=neq.${encodeURIComponent(lojaId)}&select=id&limit=1`,
    { token, anonKey },
  );
  travarSeBancoDeLoja({ temTokenProducao: false, temNotaForaDaLojaExemplo: fora.ok && (fora.dados?.length ?? 0) > 0 });

  // Emite os casos em ordem. H4/H5 usam a ref do H2 (e a chave que o H2
  // devolveu); se o H2 não autorizar, viram "não rodou (depende do H2)".
  const resultados = [];
  const emitidas = {}; // casoId → { ref, chave, protocolo, autorizou }

  for (const caso of casos) {
    const pai = caso.acao === "emitir" ? null : (caso.depende_de ?? "H2");
    const pular = motivoDePular(caso, { nt009: nt009.ligado, pecas: comPecas, simples: simples.ligado }, emitidas);
    if (pular) {
      resultados.push({ casoId: caso.id, status: "nao-rodou", detalhe: pular });
      continue;
    }
    const agora = Date.now();
    const tipo = caso.tipo;
    const pedido = montarPedido(caso, { lojaId, ref: `os${osExemplo}-${tipo}-proprio-${agora}`, emitidas });
    if (caso.acao === "emitir") {
      pedido.xml = prepararXml(caso.xml, {
        cnpj: cnpjLoja, agora, cLocEmi, ie: ieLoja, perfil: caso.so_nt009 ? nt009.perfil : undefined,
        aliquotasSn: caso.so_simples ? simples.aliquotas : undefined,
      });
      if (caso.so_nt009) {
        // Confere no XML que VAI ser enviado: sem os 3 campos, não envia.
        const faltando = conferirCamposNt009(pedido.xml);
        if (faltando.length) {
          resultados.push({ casoId: caso.id, status: "falhou", detalhe: `XML sem ${faltando.join(", ")}: não enviado.` });
          continue;
        }
      }
    }
    // `emitir` em duas partes: o porteiro prepara (valida + assina) e
    // este script faz o POST mTLS — o Edge Runtime não oferece mTLS que
    // funcione. O certificado e a chave vêm no pacote e só vivem na
    // memória desta execução (nunca em log, relatório ou arquivo).
    //
    // Autocorreção segura (meio-termo): quando a rejeição é erro
    // mecânico, conserta o XML e retenta — no máximo 3 auto-consertos
    // por documento (1ª emissão + até 3 retentativas). Rejeição fiscal
    // ou desconhecida para na hora, com a sugestão no detalhe — nada de
    // conserto automático nesses casos. O kill-switch
    // EMISSOR_AUTOCORRECAO=off desliga o auto-conserto por completo.
    let entradaClassificacao;
    let dadosSefaz = null;
    if (caso.acao === "emitir") {
      const sessao = criarSessaoAutocorrecao();
      const ligada = autocorrecaoAtivada();
      let xmlAtual = pedido.xml;
      for (let tentativa = 1; tentativa <= MAX_TENTATIVAS_AUTOCORRECAO + 1; tentativa++) {
        const resultado = await tentarEmitir({
          supabaseUrl,
          token,
          anonKey,
          hostsPermitidos,
          pedido: { ...pedido, xml: xmlAtual },
          tipo,
        });
        entradaClassificacao = resultado.entradaClassificacao;
        dadosSefaz = resultado.dadosSefaz;
        if (entradaClassificacao.ok) break;
        const classificacao = classificarRejeicaoAutocorrecao({
          detalhe: entradaClassificacao.erro ?? "",
          motivo: entradaClassificacao.motivo ?? null,
          xml: xmlAtual,
        });
        const decisao = decidirProximaAcao(sessao, classificacao, xmlAtual, { autocorrecaoLigada: ligada });
        if (decisao.acao === "parar") {
          entradaClassificacao.sugestaoAutocorrecao = classificacao.sugestao;
          entradaClassificacao.motivoParada = decisao.motivo;
          break;
        }
        // Reenvio de transporte: espera (backoff) antes de retentar.
        if (classificacao.conserto?.id === "reenvio-transporte") {
          await new Promise((r) => setTimeout(r, 2000 * sessao.tentativas.length));
        }
        xmlAtual = decisao.xml;
      }
      // A trilha de auditoria vai para o detalhe do caso.
      if (sessao.tentativas.length) {
        entradaClassificacao.auditoriaAutocorrecao = resumoAuditoriaAutocorrecao(sessao);
      }
    } else {
      // Consultar/cancelar, em duas partes como o `emitir`: o porteiro
      // monta o pacote (consulta GET / SOAP, cancelamento com o evento
      // assinado) e este script faz a chamada mTLS — o Edge Runtime não
      // oferece mTLS que funcione. O certificado e a chave vêm no pacote
      // e só vivem na memória desta execução (nunca em log ou relatório).
      const resposta = await chamar(`${supabaseUrl}/functions/v1/emissor-proprio`, {
        metodo: "POST",
        corpo: pedido,
        token,
        anonKey,
      });
      const pacote = resposta.ok ? resposta.dados?.dados : null;
      if (!pacote?.url || !pacote?.certificadoPem || !pacote?.chavePem) {
        // O porteiro recusou (sem assinatura, nota desconhecida, etc.):
        // classifica como antes, sem tocar na SEFAZ.
        entradaClassificacao = {
          ok: false,
          erro: resposta.dados?.erro,
          motivo: resposta.dados?.motivo,
        };
      } else {
        let envio = null;
        try {
          envio = await enviarMtls({
            metodo: pacote.metodo ?? "POST",
            url: pacote.url,
            corpo: pacote.corpo ?? "",
            contentType: pacote.contentType,
            certificadoPem: pacote.certificadoPem,
            chavePem: pacote.chavePem,
            hostsPermitidos,
          });
        } catch (erro) {
          entradaClassificacao = {
            ok: false,
            erro: erro instanceof Error ? erro.message : "falha no envio mTLS",
            motivo: "sefaz_fora",
          };
        }
        if (envio) {
          const chave = pedido.chave ?? "";
          const interpretado =
            caso.acao === "consultar"
              ? tipo === "nfsen"
                ? interpretarRespostaConsultaNfse(envio.status, envio.corpoTexto, chave)
                : interpretarRespostaConsultaNfce(envio.corpoTexto, envio.status)
              : tipo === "nfsen"
                ? interpretarRespostaEventoNfse(envio.status, envio.corpoTexto, chave)
                : interpretarRespostaEventoNfce(envio.corpoTexto, envio.status);
          if (interpretado.ok) {
            dadosSefaz = interpretado;
            entradaClassificacao = { ok: true };
          } else {
            entradaClassificacao = { ok: false, erro: interpretado.erro, motivo: "recusa_sefaz" };
          }
        }
      }
    }
    const classificado = classificarRecusa(caso, entradaClassificacao);
    // Trilha de auditoria e sugestão da autocorreção vão para o detalhe.
    if (entradaClassificacao.auditoriaAutocorrecao) {
      classificado.detalhe += entradaClassificacao.auditoriaAutocorrecao;
    }
    if (entradaClassificacao.sugestaoAutocorrecao) {
      classificado.detalhe += ` Sugestão: ${entradaClassificacao.sugestaoAutocorrecao}`;
    }
    // H5: a chave devolvida é conferida (série da DPS nas posições 41–45).
    if (caso.id === "H5" && classificado.status === "passou" && dadosSefaz?.chaveAcesso) {
      const validacao = validarChaveNfse(dadosSefaz.chaveAcesso, 1);
      if (!validacao.valida) {
        classificado.status = "falhou";
        classificado.detalhe = `A chave devolvida não bate: ${validacao.motivo}`;
      }
    }
    if (caso.acao === "emitir") {
      emitidas[caso.id] = {
        ref,
        // NFS-e devolve chaveAcesso; NFC-e devolve chave + protocolo.
        chave: dadosSefaz?.chaveAcesso ?? dadosSefaz?.chave ?? null,
        protocolo: dadosSefaz?.protocolo ?? null,
        autorizou: classificado.status === "passou",
      };
    }
    resultados.push(classificado);
  }

  const resultado = montarResumo(resultados);
  console.log(montarRelatorioTexto(resultado, casos));
  process.exit(resultado.passou ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((erro) => {
    console.error(`\nTRAVADO/FALHOU: ${erro instanceof Error ? erro.message : String(erro)}`);
    process.exit(1);
  });
}

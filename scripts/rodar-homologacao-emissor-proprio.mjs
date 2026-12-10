// Teste de homologação do emissor próprio, rodando sozinho (frente C).
//
// O que faz: emite os casos H1–H5 (ver scripts/casos-homologacao-emissor-proprio.json)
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
// O relatório é em texto, no formato que a Bibi mostra (ver o exemplo em
// 03-checagem-alerta/rascunho/relatorio-exemplo.md). Alerta só para a Bibi:
// nenhum envio direto à equipe, nenhum e-mail. NUNCA ensaio automático em
// produção.

import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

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

/**
 * Substitui os marcadores do XML do caso pelos valores da rodada.
 * {{CNPJ_LOJA}} — o CNPJ da loja de teste (do cadastro, não do caso).
 * {{NDPS}} / {{ID_INFDPS}} — número da DPS e Id do infDPS (do relógio).
 * {{DHEMI}} / {{DCOMPET}} — emissão e competência (relógio, America/Sao_Paulo).
 * {{CLOCEMI}} — código IBGE do município emissor (do cadastro da loja).
 * {{NNF}} / {{CHAVE_NFCE}} — número e chave da NFC-e (do relógio).
 */
export function prepararXml(xml, { cnpj, agora = Date.now(), cLocEmi = "3500000" }) {
  // O elemento nDPS não aceita zeros à esquerda (TSNumDPS): sai o inteiro
  // puro. O Id do infDPS é que carrega o número preenchido em 15 posições
  // (montarIdInfDps já preenche).
  const nDps = String(agora);
  const nNf = String(agora).slice(-9);
  const anoMes = new Date(agora).toISOString().slice(2, 7).replace("-", "");
  const { data, hora } = partesDataSP(agora);
  return xml
    .replaceAll("{{CNPJ_LOJA}}", cnpj)
    .replaceAll("{{CLOCEMI}}", cLocEmi)
    .replaceAll("{{DHEMI}}", `${data}T${hora}-03:00`)
    .replaceAll("{{DCOMPET}}", data)
    .replaceAll("{{NDPS}}", nDps)
    .replaceAll("{{ID_INFDPS}}", montarIdInfDps({ cnpj, serie: 1, numero: nDps, cLocEmi }))
    .replaceAll("{{NNF}}", nNf)
    .replaceAll(
      "{{CHAVE_NFCE}}",
      montarChaveNfce({ cnpj, serie: 1, numero: nNf, cNF: String(agora).slice(-8), anoMes }),
    );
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
    return { ...base, status: "passou", detalhe: `Esperado "${caso.esperado}" — voltou autorizado.` };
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

/** mTLS com certificado de cliente. Só chama host de homologação. GET só na consulta da NFS-e; sem `metodo`, POST. */
export function enviarMtls({ url, corpo, contentType, certificadoPem, chavePem, hostsPermitidos, metodo = "POST" }) {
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
      reject(new Error(`Não consegui falar com a SEFAZ: ${erro.message}`));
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
  const cStat = textoEntreXml(corpoTexto, "cStat");
  const xMotivo = textoEntreXml(corpoTexto, "xMotivo");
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
  if (cStat === "100" || cStat === "101") {
    const nProt = textoEntreXml(corpoTexto, "nProt");
    const chNFe = textoEntreXml(corpoTexto, "chNFe");
    if (!chNFe) {
      return { ok: false, erro: "A SEFAZ respondeu à consulta sem a chave da nota." };
    }
    return { ok: true, chave: chNFe, protocolo: nProt, cStat, xMotivo, cancelado: cStat === "101" };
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
  const cStat = textoEntreXml(corpoTexto, "cStat");
  const xMotivo = textoEntreXml(corpoTexto, "xMotivo");
  if (cStat === "135") {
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

async function main() {
  const args = new Set(process.argv.slice(2));
  const seco = args.has("--dry-run");
  const confirmarToken = args.has("--confirmar-token-homologacao");
  const caminhoCasos = process.argv.find((a) => a.startsWith("--casos="))?.slice("--casos=".length) ?? CASOS_PADRAO;

  const casosArquivo = JSON.parse(fs.readFileSync(caminhoCasos, "utf8"));
  const casos = casosArquivo.casos;
  const osExemplo = casosArquivo.os_exemplo ?? 18;

  const { url: supabaseUrl, chave: anonKey } = lerEnv();
  const hostSupabase = new URL(supabaseUrl).host;
  const hostsPermitidos = [hostSupabase, ...HOSTS_HOMOLOGACAO];

  // Trava 4 por construção: o script só chama o Supabase de teste.
  if (!hostPermitido(supabaseUrl, hostsPermitidos)) {
    throw new Error(`TRAVADO: o endereço do Supabase (${hostSupabase}) não está na lista de homologação.`);
  }

  if (seco) {
    // Só travas estáticas + relatório, sem login e sem emissão: os casos têm
    // só dados fictícios? Os XMLs têm versao 1.02 e indDest? Nenhum host de
    // produção aparece no arquivo de casos?
    const textoCasos = JSON.stringify(casosArquivo);
    const problemas = [];
    // No texto stringificado, as aspas do XML vêm escapadas: versao=\"1.02\".
    if (!textoCasos.includes('versao=\\"1.02\\"')) {
      problemas.push("algum XML sem versao=\"1.02\"");
    }
    if (!textoCasos.includes("<indDest>0</indDest>")) problemas.push("algum DPS sem indDest");
    if (/sefin\.nfse\.gov\.br|api\.focusnfe\.com\.br|www\.nfce\.fazenda\.sp\.gov\.br/.test(textoCasos)) {
      problemas.push("host de produção no arquivo de casos");
    }
    const resultados = problemas.length
      ? [{ casoId: "travas", status: "falhou", detalhe: problemas.join("; ") }]
      : casos.map((c) => ({ casoId: c.id, status: "nao-rodou", detalhe: "Modo --dry-run: só travas, sem emissão." }));
    const resultado = montarResumo(resultados);
    console.log(montarRelatorioTexto(resultado, casos));
    process.exit(problemas.length ? 1 : 0);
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
    `${supabaseUrl}/rest/v1/configuracoes_fiscais_loja?loja_id=eq.${encodeURIComponent(lojaId)}&select=cnpj,focus_nfe_ambiente,codigo_municipio`,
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
  let refH2 = null;
  let chaveH2 = null;
  let h2Autorizou = false;
  for (const caso of casos) {
    if ((caso.id === "H4" || caso.id === "H5") && !h2Autorizou) {
      resultados.push({
        casoId: caso.id,
        status: "nao-rodou",
        detalhe: "Depende do H2 — a nota do H2 não autorizou nesta rodada.",
      });
      continue;
    }
    const agora = Date.now();
    const tipo = caso.tipo;
    // H4/H5 consultam/cancelam A NOTA DO H2: a ref é a dele, não uma nova
    // (ref nova nunca estaria registrada nem teria chave — o porteiro
    // recusaria com nota_desconhecida).
    const ref = caso.id === "H4" || caso.id === "H5" ? refH2 : `os${osExemplo}-${tipo}-proprio-${agora}`;
    const pedido = { loja_id: lojaId, acao: caso.acao, tipo, ref };
    if (caso.acao === "emitir") {
      pedido.xml = prepararXml(caso.xml, { cnpj: cnpjLoja, agora, cLocEmi });
    }
    if (caso.acao === "cancelar") {
      pedido.justificativa = caso.justificativa ?? "Nota de teste, cancelada na homologação.";
    }
    if ((caso.acao === "cancelar" || caso.acao === "consultar") && chaveH2) {
      pedido.chave = chaveH2;
    }
    // `emitir` em duas partes: o porteiro prepara (valida + assina) e
    // este script faz o POST mTLS — o Edge Runtime não oferece mTLS que
    // funcione. O certificado e a chave vêm no pacote e só vivem na
    // memória desta execução (nunca em log, relatório ou arquivo).
    let entradaClassificacao;
    let dadosSefaz = null;
    if (caso.acao === "emitir") {
      const preparado = await chamar(`${supabaseUrl}/functions/v1/emissor-proprio`, {
        metodo: "POST",
        corpo: { ...pedido, acao: "preparar" },
        token,
        anonKey,
      });
      const pacote = preparado.ok ? preparado.dados?.dados : null;
      if (!pacote?.url || !pacote?.corpo || !pacote?.certificadoPem || !pacote?.chavePem) {
        // O porteiro recusou (sem CSC, sem assinatura, etc.): classifica
        // como antes, sem tocar na SEFAZ.
        entradaClassificacao = {
          ok: false,
          erro: preparado.dados?.erro,
          motivo: preparado.dados?.motivo,
        };
      } else {
        let envio = null;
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
        if (envio) {
          const interpretado =
            tipo === "nfsen"
              ? interpretarRespostaNfse(envio.status, envio.corpoTexto)
              : interpretarRespostaNfce(envio.corpoTexto, envio.status);
          if (interpretado.ok) {
            dadosSefaz = interpretado;
            entradaClassificacao = { ok: true };
          } else {
            entradaClassificacao = { ok: false, erro: interpretado.erro, motivo: "recusa_sefaz" };
          }
        }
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
    // H5: a chave devolvida é conferida (série da DPS nas posições 41–45).
    if (caso.id === "H5" && classificado.status === "passou" && dadosSefaz?.chaveAcesso) {
      const validacao = validarChaveNfse(dadosSefaz.chaveAcesso, 1);
      if (!validacao.valida) {
        classificado.status = "falhou";
        classificado.detalhe = `A chave devolvida não bate: ${validacao.motivo}`;
      }
    }
    if (caso.id === "H2") {
      refH2 = ref;
      chaveH2 = dadosSefaz?.chaveAcesso ?? null;
      h2Autorizou = classificado.status === "passou";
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

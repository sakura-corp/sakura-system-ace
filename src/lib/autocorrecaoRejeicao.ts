// Autocorreção segura de rejeições do emissor próprio — nível MEIO-TERMO.
//
// Política (decisão da dona, 10/12/2026): o sistema auto-conserta SÓ erro
// mecânico — o que não muda o sentido fiscal do documento. Classificação
// fiscal (CST, cClassTrib, CFOP, NCM, CEST, CSOSN, cIndOp, cNBS, regime,
// valores, identidade/endereço do tomador) NUNCA é auto-consertada: nesses
// casos o sistema só classifica, registra, sugere o conserto e alerta para
// um humano aprovar.
//
// Por quê: a SEFAZ valida esquema e algumas regras, mas não verifica se a
// classificação fiscal está certa para a operação. Um conserto automático
// pode produzir uma nota AUTORIZADA, mas fiscalmente errada — e isso é pior
// que uma rejeição, porque a rejeição é visível e trava tudo, enquanto a
// nota autorizada errada só aparece numa auditoria ou multa. Exemplo real
// (homologação 10/12/2026): o E0239 travou H2/H3 e um loop automático
// poderia "consertar" inventando um endereço para o tomador ou tirando o
// tomador — os dois autorizariam, os dois estariam errados. O conserto
// certo exigiu entender onde o serviço acontece de verdade, que é um
// julgamento fiscal, não um conserto mecânico.
//
// Travas de segurança (obrigatórias, todas testadas):
//   - no máximo 3 tentativas por documento, depois para e alerta;
//   - todo auto-conserto registrado na sessão (antes/depois, código, hora);
//   - kill-switch: EMISSOR_AUTOCORRECAO=off desliga o auto-conserto;
//   - o auto-conserto só age quando o detalhe da rejeição bate um padrão
//     conhecido e seguro; fora disso, só sugere e alerta;
//   - nunca inventa dado: se o conserto exigiria criar dado que não existe
//     (ex.: endereço do tomador), NÃO conserta — sugere e alerta.
//
// O que é erro mecânico (auto-conserta):
//   - versão do XML errada (DPS 1.00/1.01 quando o certo é 1.02);
//   - declaração de encoding UTF-8 faltando (E1229);
//   - ordem de elemento no XML fora do esquema (E1235, só quando a
//     reordenação muda o XML — se não muda, o problema é de estrutura
//     e cai para fiscal);
//   - formato de dado (CEP, data, número) — só reescreve o formato,
//     nunca o valor;
//   - erro transitório de transporte (timeout, 5xx) — só reenvia, com
//     backoff (o reenvio em si fica com quem chama).
//
// Códigos conhecidos (todos vistos em homologação real, 09-10/12/2026):
// E1235 (esquema), E1229 (encoding), E0860 (cIndOp obrigatório), E0239
// (tomador precisa de endereço), E0187 (grupo do tomador obrigatório),
// E0244/E0245 (tomador). Código desconhecido: NÃO retenta, só alerta.
//
// Espelho em JS puro no roteiro de homologação
// (scripts/rodar-homologacao-emissor-proprio.mjs) — o roteiro roda em Node
// direto e não importa TS. Manter os dois iguais; os testes dos dois lados
// cobrem os mesmos casos.

/** Máximo de tentativas de auto-conserto por documento. */
export const MAX_TENTATIVAS_AUTOCORRECAO = 3;

/** A versão do leiaute da DPS que a Produção Restrita aceita (NT 009). */
export const VERSAO_DPS_CORRETA = "1.02";

/** Declaração XML que a SEFIN exige (sem ela, E1229). */
export const DECLARACAO_XML_UTF8 = '<?xml version="1.0" encoding="UTF-8"?>';

/**
 * Ordem canônica dos filhos diretos do infDPS (leiaute 1.02 restrita,
 * provada na homologação 09-10/12/2026). Inclui os opcionais do XSD que o
 * montador não emite; o teste confere contra scripts/leiaute-dps-1.02.json.
 */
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
] as const;

export type TipoRejeicao = "mecanico" | "fiscal" | "desconhecido";

/** Um conserto mecânico: só reescreve o XML, nunca o sentido fiscal. */
export interface ConsertoMecanico {
  /** Id estável, para o log de auditoria (ex.: "versao-dps-1.00-para-1.02"). */
  id: string;
  /** Descrição legível, para o relatório. */
  descricao: string;
  /**
   * Aplica o conserto ao XML. Devolve o XML INALTERADO quando não há o que
   * consertar (é o que diz se o conserto se aplica ao caso).
   */
  aplicarXml: (xml: string) => string;
}

export interface ClassificacaoRejeicao {
  tipo: TipoRejeicao;
  /** Código da rejeição (ex.: "E1235"), null quando não dá para extrair. */
  codigo: string | null;
  /** O que o humano deve fazer (sempre presente, mesmo quando há conserto). */
  sugestao: string;
  /** O conserto mecânico, só quando tipo é "mecanico". */
  conserto: ConsertoMecanico | null;
}

// ---------------------------------------------------------------------------
// Consertos mecânicos (funções puras, uma por padrão conhecido e seguro).
// ---------------------------------------------------------------------------

/** DPS com versao 1.00/1.01 → 1.02 (só na tag raiz `<DPS ...>`). */
export function consertarVersaoDps(xml: string): string {
  return xml.replace(/(<DPS[^>]*versao=")1\.0[01](")/, `$1${VERSAO_DPS_CORRETA}$2`);
}

/** Adiciona a declaração XML UTF-8 quando ela falta no início. */
export function adicionarDeclaracaoUtf8(xml: string): string {
  if (xml.startsWith("<?xml")) return xml;
  return DECLARACAO_XML_UTF8 + xml;
}

/** CEP com formatação (`12345-678`) → só dígitos (`12345678`). */
export function consertarFormatoCep(xml: string): string {
  return xml.replace(/<CEP>([^<]*)<\/CEP>/g, (trecho, conteudo: string) => {
    const digitos = conteudo.replace(/\D/g, "");
    return digitos.length === 8 && digitos !== conteudo ? `<CEP>${digitos}</CEP>` : trecho;
  });
}

/**
 * Data em formato brasileiro dentro de dCompet/dhEmi
 * (`10/12/2026` → `2026-12-10`). Só reescreve o formato, nunca a data.
 */
export function consertarFormatoData(xml: string): string {
  const trocar = (trecho: string, conteudo: string): string => {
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

/** Tags de valor que o conserto de número conhece (só formato brasileiro). */
const TAGS_VALOR_NUMERO = ["vServ", "vBC", "vDesc", "vOutro"];

/**
 * Número em formato brasileiro (`1.234,56` → `1234.56`). Só reescreve o
 * formato, nunca o valor — e só quando o padrão é inequívoco.
 */
export function consertarFormatoNumero(xml: string): string {
  const padrao = new RegExp(`<(${TAGS_VALOR_NUMERO.join("|")})>([^<]*)</\\1>`, "g");
  return xml.replace(padrao, (trecho, tag: string, conteudo: string) => {
    const m = conteudo.match(/^(\d{1,3}(?:\.\d{3})*),(\d{2})$/);
    if (!m) return trecho;
    return `<${tag}>${m[1].replace(/\./g, "")}.${m[2]}</${tag}>`;
  });
}

/**
 * Divide o conteúdo do `<infDPS>...</infDPS>` em filhos diretos, com
 * balanceamento de tags (os filhos podem ser containers: prest, toma,
 * serv, valores, IBSCBS). Devolve null quando não dá para dividir com
 * segurança — nesse caso nenhum conserto de ordem é aplicado.
 */
function dividirFilhosInfDps(xml: string): { abertura: string; filhos: string[]; fechamento: string } | null {
  const inicio = xml.match(/<infDPS\b[^>]*>/);
  if (!inicio || inicio.index === undefined) return null;
  const fimAbertura = inicio.index + inicio[0].length;
  const fim = xml.indexOf("</infDPS>", fimAbertura);
  if (fim === -1) return null;
  const dentro = xml.slice(fimAbertura, fim);
  const filhos: string[] = [];
  let i = 0;
  while (i < dentro.length) {
    const lt = dentro.indexOf("<", i);
    if (lt === -1) break;
    // Texto entre elementos (espaço em branco) é ignorado; texto com
    // conteúdo fora de um filho é estrutura desconhecida — aborta.
    if (dentro.slice(i, lt).trim() !== "") return null;
    if (dentro.startsWith("<!--", lt) || dentro.startsWith("<?", lt) || dentro.startsWith("<!", lt)) {
      const fimEspecial = dentro.indexOf(dentro.startsWith("<!--", lt) ? "-->" : "?>", lt + 2);
      if (fimEspecial === -1) return null;
      i = fimEspecial + (dentro.startsWith("<!--", lt) ? 3 : 2);
      continue;
    }
    if (dentro.startsWith("</", lt)) return null; // fechamento sem abertura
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
    // Procura o fechamento correspondente, contando o aninhamento do
    // mesmo nome (ex.: `<toma>` não aninha, mas a regra vale para todos).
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

function nomeDoFilho(filhoXml: string): string {
  return filhoXml.match(/^<([A-Za-z0-9_]+)/)?.[1] ?? "";
}

/**
 * Reordena os filhos diretos do infDPS para a ordem canônica do leiaute
 * 1.02. Só age quando TODOS os filhos são conhecidos; com qualquer filho
 * desconhecido, devolve o XML inalterado (não adivinha estrutura).
 */
export function reordenarInfDps(xml: string): string {
  const dividido = dividirFilhosInfDps(xml);
  if (!dividido) return xml;
  const nomes = dividido.filhos.map(nomeDoFilho);
  if (nomes.some((n) => !(ORDEM_INF_DPS as readonly string[]).includes(n))) return xml;
  const ordem = new Map<string, number>(ORDEM_INF_DPS.map((n, i) => [n, i]));
  const ordenado = dividido.filhos
    .map((filho, i) => ({ filho, indice: ordem.get(nomes[i]) ?? 99, posicao: i }))
    .sort((a, b) => a.indice - b.indice || a.posicao - b.posicao)
    .map((e) => e.filho);
  const jaOrdenado = ordenado.every((f, i) => f === dividido.filhos[i]);
  if (jaOrdenado) return xml;
  return dividido.abertura + ordenado.join("") + dividido.fechamento;
}

/** Reenvio por erro transitório de transporte: não muda o XML, só reenvia. */
export const CONSERTO_REENVIO_TRANSPORTE: ConsertoMecanico = {
  id: "reenvio-transporte",
  descricao: "Erro transitório de transporte (timeout/5xx) — reenviar o mesmo pacote.",
  aplicarXml: (xml: string): string => xml,
};

const CONSERTO_VERSAO_DPS: ConsertoMecanico = {
  id: "versao-dps-1.00-para-1.02",
  descricao: "DPS na versão 1.00/1.01 — a Produção Restrita só aceita 1.02.",
  aplicarXml: consertarVersaoDps,
};

const CONSERTO_DECLARACAO_UTF8: ConsertoMecanico = {
  id: "declaracao-utf8",
  descricao: "Declaração XML UTF-8 faltando — a SEFIN exige a declaração.",
  aplicarXml: adicionarDeclaracaoUtf8,
};

const CONSERTO_ORDEM_INF_DPS: ConsertoMecanico = {
  id: "ordem-infdps",
  descricao: "Ordem dos filhos do infDPS fora do esquema — reordenar para o leiaute 1.02.",
  aplicarXml: reordenarInfDps,
};

const CONSERTO_FORMATO_CEP: ConsertoMecanico = {
  id: "formato-cep",
  descricao: "CEP com formatação — o esquema aceita só os 8 dígitos.",
  aplicarXml: consertarFormatoCep,
};

const CONSERTO_FORMATO_DATA: ConsertoMecanico = {
  id: "formato-data",
  descricao: "Data em formato brasileiro — o esquema aceita só AAAA-MM-DD.",
  aplicarXml: consertarFormatoData,
};

const CONSERTO_FORMATO_NUMERO: ConsertoMecanico = {
  id: "formato-numero",
  descricao: "Número em formato brasileiro — o esquema aceita só ponto decimal.",
  aplicarXml: consertarFormatoNumero,
};

// ---------------------------------------------------------------------------
// Classificação da rejeição.
// ---------------------------------------------------------------------------

/** Extrai o código (E1235, E0860...) do detalhe, quando houver. */
export function extrairCodigoRejeicao(detalhe: string): string | null {
  return detalhe.match(/\b(E\d{4})\b/)?.[1] ?? null;
}

const PADRAO_TRANSPORTE = /timeout|não respondeu|nao respondeu|ECONNRESET|ECONNREFUSED|socket hang up|falha no envio|HTTP 5\d\d|erro 5\d\d|temporariamente indisponível/i;

function mecanico(conserto: ConsertoMecanico, codigo: string | null, sugestao: string): ClassificacaoRejeicao {
  return { tipo: "mecanico", codigo, sugestao, conserto };
}

function fiscal(codigo: string | null, sugestao: string): ClassificacaoRejeicao {
  return { tipo: "fiscal", codigo, sugestao, conserto: null };
}

function desconhecido(codigo: string | null, detalhe: string): ClassificacaoRejeicao {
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
 * Classifica uma rejeição do emissor próprio.
 *
 * `codigo` pode vir do motivo do porteiro (ex.: "versao_dps") ou do
 * detalhe da SEFAZ (ex.: "E1235: ..."). `xml` é o XML que foi enviado —
 * serve para desambiguar o E1235 (versão? ordem? estrutura?).
 */
export function classificarRejeicao(entrada: {
  codigo?: string | null;
  detalhe: string;
  motivo?: string | null;
  xml?: string;
}): ClassificacaoRejeicao {
  const detalhe = entrada.detalhe ?? "";
  const xml = entrada.xml ?? "";
  const codigo = entrada.codigo ?? extrairCodigoRejeicao(detalhe);

  // O porteiro recusou a DPS pela versão antes de mandar para a SEFAZ:
  // conserto mecânico, a versão é só leiaute.
  if (entrada.motivo === "versao_dps") {
    return mecanico(
      CONSERTO_VERSAO_DPS,
      "E1235",
      "A DPS estava na versão 1.00/1.01 e a Produção Restrita só aceita 1.02 — consertado automaticamente (só a versão do leiaute, nada fiscal).",
    );
  }

  // Erro transitório de transporte: só reenvia o mesmo pacote.
  if (PADRAO_TRANSPORTE.test(detalhe)) {
    return mecanico(
      CONSERTO_REENVIO_TRANSPORTE,
      codigo,
      "Erro transitório de transporte — reenviar o mesmo pacote (nada muda no documento).",
    );
  }

  // E1229: declaração de encoding UTF-8 faltando.
  if (codigo === "E1229" || /E1229|encoding|UTF-8/i.test(detalhe)) {
    return mecanico(
      CONSERTO_DECLARACAO_UTF8,
      codigo ?? "E1229",
      "A SEFIN exige a declaração XML UTF-8 — adicionada automaticamente (só o cabeçalho, nada fiscal).",
    );
  }

  if (codigo === "E1235") {
    // Grupo de valores do IBS/CBS na DPS: a DPS não envia valores, só
    // declara CST/cClassTrib — é estrutura fiscal, não conserto mecânico.
    if (/gIBSCBS/i.test(detalhe) && /vBC|valores/i.test(detalhe)) {
      return fiscal(
        codigo,
        "A DPS não envia valores de IBS/CBS (só declara CST/cClassTrib) — os valores são calculados pela SEFAZ e voltam na nota autorizada. Tirar o grupo de valores do XML e reenviar (decisão humana, não automática).",
      );
    }
    // Versão errada no detalhe ou no XML.
    if (/TVerNFSe|vers[aã]o/i.test(detalhe) || consertarVersaoDps(xml) !== xml) {
      return mecanico(
        CONSERTO_VERSAO_DPS,
        codigo,
        "O esquema recusou a versão do leiaute — consertado automaticamente para 1.02 (só a versão, nada fiscal).",
      );
    }
    // Elemento fora de ordem: só é mecânico quando a reordenação muda o
    // XML. Se não muda, a ordem já estava certa e o problema é de
    // estrutura — cai para fiscal.
    if (/invalid child element|fora de ordem|ordem/i.test(detalhe)) {
      if (reordenarInfDps(xml) !== xml) {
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
    // Formato de dado citado no detalhe: só conserta quando o conserto
    // muda o XML.
    if (/CEP/i.test(detalhe) && consertarFormatoCep(xml) !== xml) {
      return mecanico(
        CONSERTO_FORMATO_CEP,
        codigo,
        "CEP com formatação — consertado automaticamente para só os 8 dígitos (mesmo CEP, só o formato).",
      );
    }
    if (/dCompet|dhEmi|data/i.test(detalhe) && consertarFormatoData(xml) !== xml) {
      return mecanico(
        CONSERTO_FORMATO_DATA,
        codigo,
        "Data em formato brasileiro — consertada automaticamente para AAAA-MM-DD (mesma data, só o formato).",
      );
    }
    if (/vServ|vBC|valor/i.test(detalhe) && consertarFormatoNumero(xml) !== xml) {
      return mecanico(
        CONSERTO_FORMATO_NUMERO,
        codigo,
        "Número em formato brasileiro — consertado automaticamente para ponto decimal (mesmo valor, só o formato).",
      );
    }
    // E1235 genérico: tenta os consertos mecânicos que mudam o XML, na
    // ordem (versão → declaração → ordem). Nenhum muda? É estrutura.
    const tentativas = [CONSERTO_VERSAO_DPS, CONSERTO_DECLARACAO_UTF8, CONSERTO_ORDEM_INF_DPS];
    for (const conserto of tentativas) {
      if (conserto.aplicarXml(xml) !== xml) {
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
    return desconhecido(codigo, detalhe);
  }
  return desconhecido(null, detalhe);
}

// ---------------------------------------------------------------------------
// Sessão de auto-conserto: limite de tentativas, kill-switch, auditoria.
// ---------------------------------------------------------------------------

/** Uma tentativa de auto-conserto, para a trilha de auditoria. */
export interface TentativaAutocorrecao {
  tentativa: number;
  codigo: string | null;
  consertoId: string | null;
  xmlAntes: string;
  xmlDepois: string;
  quando: string;
}

export interface SessaoAutocorrecao {
  tentativas: TentativaAutocorrecao[];
  encerrada: boolean;
  motivoEncerramento: string | null;
}

export function criarSessaoAutocorrecao(): SessaoAutocorrecao {
  return { tentativas: [], encerrada: false, motivoEncerramento: null };
}

/**
 * Kill-switch: EMISSOR_AUTOCORRECAO=off (ou 0/false/não) desliga o
 * auto-conserto por completo. Sem a variável, ligado.
 */
export function autocorrecaoAtivada(env?: Record<string, string | undefined>): boolean {
  const fonte = env ?? (typeof process !== "undefined" ? process.env : {});
  const valor = String(fonte.EMISSOR_AUTOCORRECAO ?? "").trim().toLowerCase();
  return valor !== "off" && valor !== "0" && valor !== "false" && valor !== "nao" && valor !== "não";
}

/**
 * Decide o próximo passo depois de uma rejeição classificada.
 * Registra a tentativa na sessão (antes/depois, código, hora) quando
 * retenta. Nunca retenta sem conserto mecânico que mude o XML (ou
 * reenvio de transporte).
 */
export function decidirProximaAcao(
  sessao: SessaoAutocorrecao,
  classificacao: ClassificacaoRejeicao,
  xmlAtual: string,
  opcoes?: { autocorrecaoLigada?: boolean },
): { acao: "retentar" | "parar"; xml: string; motivo: string } {
  const encerrar = (motivo: string): { acao: "parar"; xml: string; motivo: string } => {
    sessao.encerrada = true;
    sessao.motivoEncerramento = motivo;
    return { acao: "parar", xml: xmlAtual, motivo };
  };

  if (sessao.encerrada) {
    return { acao: "parar", xml: xmlAtual, motivo: sessao.motivoEncerramento ?? "Sessão encerrada." };
  }
  const ligada = opcoes?.autocorrecaoLigada ?? autocorrecaoAtivada();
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

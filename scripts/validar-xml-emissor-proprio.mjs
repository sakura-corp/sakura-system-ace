// Validador ESTRUTURAL do XML do emissor próprio (DPS 1.02 e NFC-e 4.00).
//
// Por que não é o XSD de verdade: o esquema oficial (DPS_v1.0x.xsd da
// Produção Restrita, NFe 4.00 + NT 2025.002) não está no repositório e o
// ambiente das sessões não alcança o portal do governo. Este validador
// confere o que já foi provado na homologação (ordem e presença dos
// elementos, formato dos campos, coerência entre Id/chave e os campos).
// Quando o XSD oficial estiver numa pasta, o `--dry-run` também roda o
// `xmllint --schema` (opção --xsd-dps=ARQUIVO / --xsd-nfce=ARQUIVO).
//
// Só leitura de texto: não manda nada pra lugar nenhum.
//
// Na DPS, grupo, ordem e obrigatoriedade vêm do leiaute derivado do XSD
// oficial (leiaute-dps-1.02.json); o que fica aqui é regra de valor.

import { conferirLeiaute } from "./conferir-leiaute-dps.mjs";

// ---------------------------------------------------------------------------
// Mini-leitor de XML (sem dependência). Devolve a árvore ou lança erro.
// ---------------------------------------------------------------------------

export function lerXml(xml) {
  let i = 0;
  const raiz = { nome: "#raiz", attrs: {}, filhos: [], texto: "" };
  const pilha = [raiz];
  const n = xml.length;
  while (i < n) {
    const lt = xml.indexOf("<", i);
    const topo = pilha[pilha.length - 1];
    if (lt === -1) {
      topo.texto += xml.slice(i);
      break;
    }
    if (lt > i) topo.texto += xml.slice(i, lt);
    if (xml.startsWith("<?", lt)) {
      const fim = xml.indexOf("?>", lt);
      if (fim === -1) throw new Error("declaração <? sem fim");
      i = fim + 2;
      continue;
    }
    if (xml.startsWith("<!--", lt)) {
      const fim = xml.indexOf("-->", lt);
      if (fim === -1) throw new Error("comentário sem fim");
      i = fim + 3;
      continue;
    }
    const gt = xml.indexOf(">", lt);
    if (gt === -1) throw new Error("tag sem >");
    const dentro = xml.slice(lt + 1, gt);
    i = gt + 1;
    if (dentro.startsWith("/")) {
      const nome = dentro.slice(1).trim();
      const aberto = pilha.pop();
      if (!aberto || aberto.nome !== nome) {
        throw new Error(`</${nome}> não fecha ${aberto?.nome ?? "nada"}`);
      }
      continue;
    }
    const autoFecha = dentro.endsWith("/");
    const corpo = autoFecha ? dentro.slice(0, -1) : dentro;
    const m = corpo.match(/^([^\s/>]+)([\s\S]*)$/);
    if (!m) throw new Error("tag vazia");
    const attrs = {};
    for (const a of m[2].matchAll(/([^\s=]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = a[2];
    const no = { nome: m[1], attrs, filhos: [], texto: "" };
    pilha[pilha.length - 1].filhos.push(no);
    if (!autoFecha) pilha.push(no);
  }
  if (pilha.length !== 1) throw new Error(`<${pilha[pilha.length - 1].nome}> não foi fechado`);
  if (raiz.filhos.length !== 1) throw new Error("o XML precisa de um elemento raiz só");
  return raiz.filhos[0];
}

const filho = (no, nome) => no?.filhos.find((f) => f.nome === nome);
const txt = (no, nome) => (filho(no, nome)?.texto ?? "").trim();
const nomes = (no) => no.filhos.map((f) => f.nome);

/** Confere que os filhos estão na ordem do leiaute (subsequência de `ordem`)
 *  e que os `obrigatorios` estão presentes. Devolve a lista de problemas. */
function conferirOrdem(no, ordem, obrigatorios, rotulo) {
  const problemas = [];
  const presentes = nomes(no);
  let ultimo = -1;
  for (const nome of presentes) {
    const pos = ordem.indexOf(nome);
    if (pos === -1) {
      problemas.push(`${rotulo}: elemento <${nome}> fora do leiaute`);
      continue;
    }
    if (pos < ultimo) problemas.push(`${rotulo}: <${nome}> fora de ordem`);
    ultimo = Math.max(ultimo, pos);
  }
  for (const nome of obrigatorios) {
    if (!presentes.includes(nome)) problemas.push(`${rotulo}: falta <${nome}>`);
  }
  return problemas;
}

// ---------------------------------------------------------------------------
// DPS (NFS-e Nacional) 1.02 — Produção Restrita, NT 009.
// ---------------------------------------------------------------------------

/**
 * Valida a DPS. `opcoes.permitirProducao` só existe pro teste do próprio
 * validador: o dry-run NUNCA passa isso (tpAmb 1 é reprovado).
 * @returns {string[]} problemas (vazio = estrutura ok)
 */
export function validarDps(xml, opcoes = {}) {
  const problemas = [];
  let dps;
  try {
    dps = lerXml(xml);
  } catch (e) {
    return [`XML malformado: ${e.message}`];
  }
  if (xml.includes("{{")) problemas.push("sobrou marcador {{...}} sem substituir");
  if (dps.nome !== "DPS") return [`raiz é <${dps.nome}>, devia ser <DPS>`];
  if (dps.attrs.xmlns !== "http://www.sped.fazenda.gov.br/nfse") problemas.push("DPS sem o xmlns da NFS-e Nacional");
  if (dps.attrs.versao !== "1.02") problemas.push(`versao="${dps.attrs.versao}" (a Produção Restrita só aceita 1.02)`);
  const inf = filho(dps, "infDPS");
  if (!inf) return [...problemas, "falta <infDPS>"];

  const tpAmb = txt(inf, "tpAmb");
  // Vale nos dois ambientes: o XSD de produção também exige finNFSe (o
  // montador ainda o omite em produção, trava FIN_NFSE_EM_PRODUCAO_PADRAO).
  problemas.push(...conferirLeiaute(inf));
  // O XSD aceita sem IBSCBS; a DPS regular (finNFSe 0, NT 009) não.
  if (!filho(inf, "IBSCBS")) problemas.push("infDPS: falta <IBSCBS>");

  if (tpAmb !== "2" && !(opcoes.permitirProducao && tpAmb === "1")) {
    problemas.push(`tpAmb=${tpAmb}: o dry-run e a homologação só aceitam 2 (Produção Restrita)`);
  }
  // NT 009: o indDest é obrigatório no infDPS (entre o tomador e o serviço).
  if (!/^[01]$/.test(txt(inf, "indDest"))) problemas.push("indDest ausente ou fora de 0/1");
  // finNFSe é obrigatório no esquema da Produção Restrita.
  if (tpAmb === "2" && txt(inf, "finNFSe") !== "0") problemas.push("finNFSe ausente ou diferente de 0 na Produção Restrita");

  const cLocEmi = txt(inf, "cLocEmi");
  if (!/^\d{7}$/.test(cLocEmi)) problemas.push("cLocEmi precisa de 7 dígitos");
  const serie = txt(inf, "serie");
  if (!/^[1-9]\d{0,4}$/.test(serie) || Number(serie) > 49999) problemas.push("serie fora de 1..49999");
  const nDps = txt(inf, "nDPS");
  if (!/^[1-9]\d{0,14}$/.test(nDps)) problemas.push("nDPS: inteiro de 1 a 15 dígitos, sem zero à esquerda");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(txt(inf, "dhEmi"))) problemas.push("dhEmi sem data/hora com fuso");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(txt(inf, "dCompet"))) problemas.push("dCompet fora de AAAA-MM-DD");
  if (txt(inf, "tpEmit") !== "1") problemas.push("tpEmit diferente de 1 (prestador)");

  const prest = filho(inf, "prest");
  const cnpj = txt(prest, "CNPJ");
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj)) problemas.push("prest/CNPJ fora do formato (14 posições)");
  const reg = filho(prest, "regTrib");
  let opSimpNac = "";
  if (!reg) {
    problemas.push("prest sem regTrib");
  } else {
    opSimpNac = txt(reg, "opSimpNac");
    if (!/^[123]$/.test(opSimpNac)) problemas.push("opSimpNac fora de 1..3");
    if (opSimpNac === "3" && !txt(reg, "regApTribSN")) problemas.push("opSimpNac=3 pede regApTribSN");
  }

  // Id do infDPS: "DPS" + cLocEmi(7) + 2 (CNPJ) + CNPJ(14) + série(5) + nDPS(15).
  const idEsperado = `DPS${cLocEmi}2${cnpj}${serie.padStart(5, "0")}${nDps.padStart(15, "0")}`;
  if (inf.attrs.Id !== idEsperado) problemas.push(`Id do infDPS (${inf.attrs.Id ?? "ausente"}) não bate com cLocEmi/CNPJ/serie/nDPS`);

  const toma = filho(inf, "toma");
  if (toma) {
    const doc = txt(toma, "CNPJ") || txt(toma, "CPF");
    if (!doc) problemas.push("toma sem CPF/CNPJ");
    if (!txt(toma, "xNome")) problemas.push("toma sem xNome");
  }

  const serv = filho(inf, "serv");
  if (serv) {
    if (!/^\d{7}$/.test(txt(filho(serv, "locPrest"), "cLocPrestacao"))) problemas.push("serv/locPrest/cLocPrestacao com 7 dígitos");
    const cServ = filho(serv, "cServ");
    if (!cServ) problemas.push("serv sem cServ");
    else {
      if (!/^\d{6}$/.test(txt(cServ, "cTribNac"))) problemas.push("cTribNac com 6 dígitos");
      if (filho(cServ, "cNBS") && !/^\d{9}$/.test(txt(cServ, "cNBS"))) problemas.push("cNBS com 9 dígitos");
    }
  }

  const valores = filho(inf, "valores");
  if (valores) {
    if (!/^\d+\.\d{2}$/.test(txt(filho(valores, "vServPrest"), "vServ"))) problemas.push("vServ com 2 casas decimais");
    const trib = filho(valores, "trib");
    const mun = filho(trib, "tribMun");
    if (!mun) problemas.push("valores/trib sem tribMun");
    else {
      if (filho(mun, "pAliq") && (opSimpNac === "2" || opSimpNac === "3") && txt(mun, "tpRetISSQN") === "1") {
        problemas.push("pAliq com optante do Simples sem retenção (recusa E0625)");
      }
    }
    if (!filho(trib, "totTrib")) problemas.push("valores/trib sem totTrib");
  }

  const ibs = filho(inf, "IBSCBS");
  if (ibs) {
    const t = filho(filho(ibs, "valores"), "trib");
    const cst = txt(t, "CST");
    const cls = txt(t, "cClassTrib");
    if (!/^\d{3}$/.test(cst)) problemas.push("IBSCBS CST com 3 dígitos");
    if (!/^\d{6}$/.test(cls) || !cls.startsWith(cst)) problemas.push("cClassTrib com 6 dígitos começando pelo CST");
    if (filho(filho(ibs, "valores"), "gIBSCBS")) problemas.push("a DPS não leva grupo de valores do IBS/CBS (E1235)");
    if (cst === "000" && !txt(ibs, "cIndOp")) problemas.push("CST 000 pede cIndOp (E0860)");
  }
  return problemas;
}

// ---------------------------------------------------------------------------
// NFC-e (modelo 65) — NFe 4.00 + NT 2025.002. A chave, o QR Code e a
// assinatura entram no envio; aqui só o corpo.
// ---------------------------------------------------------------------------

const ORDEM_IDE = [
  "cUF", "cNF", "natOp", "mod", "serie", "nNF", "dhEmi", "tpNF", "idDest", "cMunFG",
  "tpImp", "tpEmis", "cDV", "tpAmb", "finNFe", "indFinal", "indPres", "procEmi", "verProc",
];

export function dvChaveNfe(base43) {
  let soma = 0;
  let peso = 2;
  for (let i = base43.length - 1; i >= 0; i--) {
    soma += Number(base43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto === 0 || resto === 1 ? "0" : String(11 - resto);
}

const GRUPO_POR_CSOSN = { 102: "ICMSSN102", 500: "ICMSSN500" };

// Ordem do leiaute NFe 4.00 (conferida contra o XSD PL_010), só com o que o
// emissor próprio escreve.
const ORDEM_DEST = ["CNPJ", "CPF", "xNome", "enderDest", "indIEDest", "IE", "email"];
const ORDEM_PROD = ["cProd", "cEAN", "xProd", "NCM", "CEST", "CFOP", "uCom", "qCom", "vUnCom", "vProd",
  "cEANTrib", "uTrib", "qTrib", "vUnTrib", "vFrete", "vSeg", "vDesc", "vOutro", "indTot", "cAtivSN"];
const ORDEM_ICMSTOT = ["vBC", "vICMS", "vICMSDeson", "vFCP", "vBCST", "vST", "vFCPST", "vFCPSTRet", "vProd",
  "vFrete", "vSeg", "vDesc", "vII", "vIPI", "vIPIDevol", "vPIS", "vCOFINS", "vOutro", "vNF", "vTotTrib"];
const DESCRICAO_ITEM_1 = "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
const NOME_DESTINATARIO = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
const soma = (lista) => lista.reduce((s, v) => s + Number(v || 0), 0);
const difere = (a, b, folga = 0.005) => !(Math.abs(a - b) <= folga);

// IBSCBSTot: soma dos itens. O H1 (autorizado) mandou o grupo nos itens, tudo
// zerado, sem o total; por isso só se cobra quando algum item tem valor.
function conferirTotaisIbsCbs(total, dets) {
  if (!total) return [];
  const problemas = conferirOrdem(total, ["ICMSTot", "ISSQNtot", "retTrib", "ISTot", "IBSCBSTot", "vNFTot"], ["ICMSTot"], "total");
  const ibsDosItens = dets.map((d) => filho(filho(d, "imposto"), "IBSCBS")).filter(Boolean);
  const grupos = ibsDosItens.map((i) => filho(i, "gIBSCBS")).filter(Boolean);
  const gruposSn = ibsDosItens.map((i) => filho(i, "gTribSN")).filter(Boolean);
  const somaDe = (...caminho) => soma(grupos.map((g) => txt(caminho.slice(0, -1).reduce(filho, g), caminho.at(-1))));
  const tot = filho(total, "IBSCBSTot");
  if (!tot) {
    const temValor = somaDe("gIBSUF", "vIBSUF") + somaDe("gIBSMun", "vIBSMun") + somaDe("gCBS", "vCBS") > 0;
    if (temValor || gruposSn.length) problemas.push("total: falta <IBSCBSTot> com itens de IBS/CBS (rejeição 1119)");
    return problemas;
  }
  // Simples (NT 2026.005, W59h a W59j).
  const totSn = filho(tot, "gTribSN");
  if (gruposSn.length && !totSn) problemas.push("IBSCBSTot: falta <gTribSN> (rejeição 1275)");
  if (totSn && !gruposSn.length) problemas.push("IBSCBSTot: <gTribSN> sem item com o grupo (rejeição 1276)");
  if (totSn && gruposSn.length) {
    for (const [v, grupo, codigo] of [["vIBSSN", "gIBSSN", 1277], ["vCBSSN", "gCBSSN", 1284]]) {
      if (difere(Number(txt(totSn, v)), soma(gruposSn.map((g) => txt(filho(g, grupo), v))))) {
        problemas.push(`IBSCBSTot: ${v} não é a soma dos itens (rejeição ${codigo})`);
      }
    }
  }
  const ibs = filho(tot, "gIBS");
  const pares = [
    ["vBCIBSCBS", txt(tot, "vBCIBSCBS"), somaDe("vBC")],
    ["vIBSUF", txt(filho(ibs, "gIBSUF"), "vIBSUF"), somaDe("gIBSUF", "vIBSUF")],
    ["vIBSMun", txt(filho(ibs, "gIBSMun"), "vIBSMun"), somaDe("gIBSMun", "vIBSMun")],
    ["vIBS", txt(ibs, "vIBS"), somaDe("vIBS")],
    ["vCBS", txt(filho(tot, "gCBS"), "vCBS"), somaDe("gCBS", "vCBS")],
  ];
  for (const [nome, escrito, esperado] of pares) {
    if (difere(Number(escrito), esperado)) problemas.push(`IBSCBSTot: ${nome} não é a soma dos itens`);
  }
  return problemas;
}

/** @returns {string[]} problemas */
export function validarNfce(xml) {
  const problemas = [];
  let nfe;
  try {
    nfe = lerXml(xml);
  } catch (e) {
    return [`XML malformado: ${e.message}`];
  }
  if (xml.includes("{{")) problemas.push("sobrou marcador {{...}} sem substituir");
  if (nfe.nome !== "NFe") return [`raiz é <${nfe.nome}>, devia ser <NFe>`];
  if (nfe.attrs.xmlns !== "http://www.portalfiscal.inf.br/nfe") problemas.push("NFe sem o xmlns da NF-e");
  const inf = filho(nfe, "infNFe");
  if (!inf) return [...problemas, "falta <infNFe>"];
  if (inf.attrs.versao !== "4.00") problemas.push(`infNFe versao="${inf.attrs.versao}" (devia ser 4.00)`);
  problemas.push(...conferirOrdem(inf, ["ide", "emit", "avulsa", "dest", "det", "total", "transp", "cobr", "pag", "infAdic"],
    ["ide", "emit", "det", "total", "transp", "pag"], "infNFe"));
  if (filho(inf, "infNFeSupl") || filho(nfe, "infNFeSupl")) problemas.push("infNFeSupl (QR Code) é montado no envio, não no corpo");

  const ide = filho(inf, "ide");
  const emit = filho(inf, "emit");
  // Tag vazia ou com espaço na ponta não passa no esquema (rejeição 225).
  for (const [tag] of xml.matchAll(/<(\w+)>(?:\s[^<]*|[^<]*\s)?<\/\1>/g)) problemas.push(`texto vazio ou com espaço na ponta: ${tag}`);
  if (ide) {
    problemas.push(...conferirOrdem(ide, ORDEM_IDE, ORDEM_IDE, "ide"));
    if (txt(ide, "mod") !== "65") problemas.push("mod diferente de 65");
    if (txt(ide, "tpAmb") !== "2") problemas.push("tpAmb diferente de 2 (homologação)");
    if (txt(ide, "tpEmis") !== "1") problemas.push("tpEmis diferente de 1 (normal)");
    if (!/^[1-9]\d{0,8}$/.test(txt(ide, "nNF"))) problemas.push("nNF: 1 a 9 dígitos, sem zero à esquerda (rejeição 225)");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(txt(ide, "dhEmi"))) problemas.push("dhEmi sem fuso");
    // Chave: cUF + AAMM + CNPJ + mod + série(3) + nNF(9) + tpEmis + cNF(8) + cDV.
    const dh = txt(ide, "dhEmi");
    const base =
      txt(ide, "cUF") + dh.slice(2, 4) + dh.slice(5, 7) + txt(emit, "CNPJ") + txt(ide, "mod") +
      txt(ide, "serie").padStart(3, "0") + txt(ide, "nNF").padStart(9, "0") + txt(ide, "tpEmis") +
      txt(ide, "cNF").padStart(8, "0");
    const idEsperado = `NFe${base}${dvChaveNfe(base)}`;
    if (!/^\d{43}$/.test(base)) problemas.push("campos do ide/emit não formam os 43 dígitos da chave");
    else {
      if (inf.attrs.Id !== idEsperado) problemas.push("Id da NFe não bate com os campos (chave/DV)");
      if (txt(ide, "cDV") !== dvChaveNfe(base)) problemas.push("cDV não bate com o módulo 11 da chave");
    }
  }
  if (emit) {
    problemas.push(...conferirOrdem(emit, ["CNPJ", "xNome", "xFant", "enderEmit", "IE", "IEST", "IM", "CNAE", "CRT"], ["CNPJ", "xNome", "enderEmit", "IE", "CRT"], "emit"));
    if (txt(emit, "CRT") !== "1") problemas.push("CRT diferente de 1: o emissor só escreve os grupos do Simples");
  }

  const dest = filho(inf, "dest");
  if (dest) {
    problemas.push(...conferirOrdem(dest, ORDEM_DEST, ["indIEDest"], "dest"));
    if (!txt(dest, "CPF") && !txt(dest, "CNPJ")) problemas.push("dest sem CPF/CNPJ");
    if (filho(dest, "xNome") && txt(dest, "xNome") !== NOME_DESTINATARIO) {
      problemas.push("dest/xNome em homologação precisa do texto fixo da SEFAZ (rejeição 598)");
    }
  }

  const dets = inf.filhos.filter((f) => f.nome === "det");
  let somaProd = 0;
  dets.forEach((det, idx) => {
    if (det.attrs.nItem !== String(idx + 1)) problemas.push(`det ${idx + 1}: nItem fora de sequência`);
    const prod = filho(det, "prod");
    const imp = filho(det, "imposto");
    if (!prod || !imp) return problemas.push(`det ${idx + 1}: falta prod ou imposto`);
    if (!/^\d{8}$/.test(txt(prod, "NCM"))) problemas.push(`det ${idx + 1}: NCM com 8 dígitos`);
    if (!/^\d{4}$/.test(txt(prod, "CFOP"))) problemas.push(`det ${idx + 1}: CFOP com 4 dígitos (sem ponto)`);
    somaProd += Number(txt(prod, "vProd"));
    problemas.push(...conferirOrdem(prod, ORDEM_PROD, ["cProd", "xProd", "NCM", "CFOP", "vProd", "indTot"], `det ${idx + 1} prod`));
    if (idx === 0 && txt(prod, "xProd") !== DESCRICAO_ITEM_1) {
      problemas.push("det 1: xProd em homologação precisa do texto fixo da SEFAZ (rejeição 373)");
    }
    // vProd = quantidade × unitário (rejeição 629).
    if (difere(Number(txt(prod, "qCom")) * Number(txt(prod, "vUnCom")), Number(txt(prod, "vProd")), 0.01)) {
      problemas.push(`det ${idx + 1}: vProd não é quantidade × valor unitário`);
    }
    const icms = filho(imp, "ICMS");
    const grupo = icms?.filhos[0];
    const csosn = txt(grupo, "CSOSN");
    if (!grupo || GRUPO_POR_CSOSN[csosn] !== grupo.nome) problemas.push(`det ${idx + 1}: grupo de ICMS (${grupo?.nome}) não combina com o CSOSN ${csosn}`);
    const ibs = filho(imp, "IBSCBS");
    if (ibs) {
      const cst = txt(ibs, "CST");
      const cls = txt(ibs, "cClassTrib");
      if (!/^\d{3}$/.test(cst) || !/^\d{6}$/.test(cls) || !cls.startsWith(cst)) problemas.push(`det ${idx + 1}: IBSCBS CST/cClassTrib incoerentes`);
      // Os valores têm que bater com base × alíquota (rejeições 1026/1036).
      const g = filho(ibs, "gIBSCBS");
      if (g) {
        const base = Number(txt(g, "vBC"));
        const uf = filho(g, "gIBSUF");
        const mun = filho(g, "gIBSMun");
        const cbs = filho(g, "gCBS");
        for (const [no, p, v] of [[uf, "pIBSUF", "vIBSUF"], [mun, "pIBSMun", "vIBSMun"], [cbs, "pCBS", "vCBS"]]) {
          if (difere((base * Number(txt(no, p))) / 100, Number(txt(no, v)), 0.01)) problemas.push(`det ${idx + 1}: ${v} não bate com a base × alíquota`);
        }
        if (difere(Number(txt(uf, "vIBSUF")) + Number(txt(mun, "vIBSMun")), Number(txt(g, "vIBS")))) problemas.push(`det ${idx + 1}: vIBS não é a soma UF + município`);
      }
    }
  });
  if (dets.length === 0) problemas.push("NFC-e sem item");

  const tot = filho(filho(inf, "total"), "ICMSTot");
  if (tot) problemas.push(...conferirOrdem(tot, ORDEM_ICMSTOT, ORDEM_ICMSTOT.filter((n) => n !== "vTotTrib"), "ICMSTot"));
  const icmsDosItens = soma(dets.map((d) => txt(filho(filho(d, "imposto"), "ICMS")?.filhos[0], "vICMS")));
  if (difere(icmsDosItens, Number(txt(tot, "vICMS")))) problemas.push("total vICMS não é a soma dos itens (rejeição 532)");
  if (difere(soma(dets.map((d) => txt(filho(d, "prod"), "vDesc"))), Number(txt(tot, "vDesc")))) {
    problemas.push("total vDesc não é a soma dos descontos dos itens");
  }
  if (difere(soma(dets.map((d) => txt(filho(d, "imposto"), "vTotTrib"))), Number(txt(tot, "vTotTrib")))) {
    problemas.push("total vTotTrib não é a soma dos itens (rejeição 685)");
  }
  problemas.push(...conferirTotaisIbsCbs(filho(inf, "total"), dets));
  for (const p of filho(inf, "pag")?.filhos ?? []) {
    problemas.push(...conferirOrdem(p, ["indPag", "tPag", "xPag", "vPag", "card"], ["tPag", "vPag"], "detPag"));
    if (/^(03|04|17)$/.test(txt(p, "tPag")) && !/^[12]$/.test(txt(filho(p, "card"), "tpIntegra"))) {
      problemas.push("detPag de cartão ou pix sem o grupo card (rejeição 391)");
    }
    if (/^(14|90|99)$/.test(txt(p, "tPag"))) problemas.push(`detPag com tPag ${txt(p, "tPag")}: a NFC-e recusa (857, 899, 436)`);
  }
  const vProd = Number(txt(tot, "vProd"));
  const vDesc = Number(txt(tot, "vDesc") || 0);
  const vNF = Number(txt(tot, "vNF"));
  if (Math.abs(vProd - somaProd) > 0.005) problemas.push("total vProd não é a soma dos itens");
  if (Math.abs(vNF - (vProd - vDesc)) > 0.005) problemas.push("vNF diferente de vProd - vDesc");
  const somaPag = filho(inf, "pag")?.filhos.filter((p) => p.nome === "detPag").reduce((s, p) => s + Number(txt(p, "vPag")), 0) ?? 0;
  if (Math.abs(somaPag - vNF) > 0.005) problemas.push("soma dos pagamentos diferente de vNF");
  return problemas;
}

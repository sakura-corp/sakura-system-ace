// Extrai do XSD oficial da DPS a sequência de filhos de cada grupo que o
// emissor próprio emite (ou pode emitir) e grava um JSON enxuto. O XSD NÃO
// vai pro repositório (a licença dele é própria e o repositório é público):
// só o derivado, com a origem, a data e o sha256 no topo.
//
// Uso:
//   node scripts/extrair-leiaute-dps.mjs --xsd=PASTA/DPS_v1.02.xsd \
//     --data=AAAA-MM-DD --sha-zip=HASH [--saida=scripts/leiaute-dps-1.02.json]
//
// Só leitura de arquivo local. Os include/import são seguidos só pelo nome do
// arquivo, dentro da mesma pasta do XSD.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lerXml } from "./validar-xml-emissor-proprio.mjs";

/** Grupos gravados, pelo caminho a partir do infDPS. */
export const GRUPOS = [
  "infDPS",
  "prest", "prest/regTrib",
  "toma", "toma/end", "toma/end/endNac",
  "serv", "serv/locPrest", "serv/cServ",
  "valores", "valores/vServPrest", "valores/trib", "valores/trib/tribMun",
  "valores/trib/tribFed", "valores/trib/totTrib",
  "IBSCBS", "IBSCBS/valores", "IBSCBS/valores/trib", "IBSCBS/valores/trib/gIBSCBS",
];

/**
 * Campos que o Anexo VI v1.04.01 (aba "LEIAUTE DPS_NFS-e - RT") já mostra e o
 * XSD 1.02 publicado ainda NÃO tem (Release 4). Transcritos à mão da planilha
 * (`linha` = número da coluna "__"). Sai daqui quando o XSD deles for
 * publicado: aí o extrator os acha sozinho e reclama da repetição.
 */
export const RELEASE4_ANEXO_VI = {
  fonte: 'Anexo VI v1.04.01 da NT 009, aba "LEIAUTE DPS_NFS-e - RT" (ausentes do XSD 1.02)',
  campos: [
    { grupo: "infDPS", nome: "tpNFSeDebito", min: 0, max: 1, depoisDe: "finNFSe", linha: 119 },
    { grupo: "infDPS", nome: "tpNFSeCredito", min: 0, max: 1, depoisDe: "tpNFSeDebito", linha: 120 },
    { grupo: "prest/regTrib", nome: "regApIBSCBSSN", min: 0, max: 1, depoisDe: "regApTribSN", linha: 153 },
    { grupo: "serv/cServ", nome: "cAtvSN", min: 0, max: 1, depoisDe: "cNBS", linha: 231 },
    { grupo: "IBSCBS", nome: "indZFMALC", min: 0, max: 1, depoisDe: "cIndOp", linha: 376 },
    { grupo: "IBSCBS", nome: "indDoacao", min: 0, max: 1, depoisDe: "tpEnteGov", linha: 381 },
    { grupo: "IBSCBS", nome: "gPgtoVinc", min: 0, max: 1, depoisDe: "valores", linha: 442 },
  ],
};

const local = (nome) => nome.replace(/^.*:/, "");
const numero = (v, padrao) => (v === undefined ? padrao : v === "unbounded" ? null : Number(v));

/** Lê o XSD e os include dele; devolve os complexType por nome e os arquivos. */
function carregar(arquivo, tipos = new Map(), lidos = new Map(), raizes = new Map()) {
  const nome = path.basename(arquivo);
  if (lidos.has(nome)) return { tipos, lidos, raizes };
  const texto = fs.readFileSync(arquivo, "utf8").replace(/^\uFEFF/, "");
  lidos.set(nome, createHash("sha256").update(fs.readFileSync(arquivo)).digest("hex"));
  const esquema = lerXml(texto);
  for (const no of esquema.filhos) {
    const tag = local(no.nome);
    if (tag === "complexType") tipos.set(no.attrs.name, no);
    else if (tag === "element") raizes.set(no.attrs.name, no.attrs.type);
    else if (tag === "include") {
      carregar(path.join(path.dirname(arquivo), path.basename(no.attrs.schemaLocation)), tipos, lidos, raizes);
    }
  }
  return { tipos, lidos, raizes };
}

/** As partículas (elemento ou escolha) do tipo, na ordem do esquema. */
function particulas(no) {
  const saida = [];
  for (const f of no.filhos) {
    const tag = local(f.nome);
    const min = numero(f.attrs.minOccurs, 1);
    const max = numero(f.attrs.maxOccurs, 1);
    if (tag === "sequence") {
      if (min !== 1 || max !== 1) throw new Error("sequence opcional ou repetida: o extrator não trata");
      saida.push(...particulas(f));
    } else if (tag === "element") {
      saida.push({ nome: f.attrs.name ?? local(f.attrs.ref), min, max, tipo: f.attrs.type });
    } else if (tag === "choice") {
      saida.push({ escolha: particulas(f), min, max });
    } else if (tag !== "annotation" && tag !== "attribute") {
      throw new Error(`construção <${f.nome}> que o extrator não trata`);
    }
  }
  return saida;
}

export function extrairLeiaute(arquivoXsd, { data, shaZip }) {
  const { tipos, lidos, raizes } = carregar(arquivoXsd);
  const tipoDe = (nome) => {
    const t = tipos.get(nome);
    if (!t) throw new Error(`tipo ${nome} não achado no esquema`);
    return particulas(t);
  };
  const achar = (lista, nome) =>
    lista.flatMap((p) => p.escolha ?? [p]).find((p) => p.nome === nome);
  const inf = achar(tipoDe(raizes.get("DPS")), "infDPS");
  const grupos = {};
  for (const caminho of GRUPOS) {
    let lista = tipoDe(inf.tipo);
    let tipo = inf.tipo;
    for (const passo of caminho === "infDPS" ? [] : caminho.split("/")) {
      const el = achar(lista, passo);
      if (!el) throw new Error(`${caminho}: <${passo}> não existe no esquema`);
      tipo = el.tipo;
      lista = tipoDe(tipo);
    }
    const limpar = (p) =>
      p.escolha
        ? { escolha: p.escolha.map(limpar), min: p.min, max: p.max }
        : { nome: p.nome, min: p.min, max: p.max };
    grupos[caminho] = { tipo, particulas: lista.map(limpar) };
  }
  for (const campo of RELEASE4_ANEXO_VI.campos) {
    if (achar(tipoDe(grupos[campo.grupo].tipo), campo.nome)) {
      throw new Error(`${campo.grupo}/${campo.nome} já está no XSD: tirar do bloco da Release 4`);
    }
  }
  return {
    origem: {
      esquema: "XSD oficial da DPS 1.02 (Produção Restrita), portal da NFS-e no gov.br",
      data,
      sha256Zip: shaZip,
      sha256Arquivos: Object.fromEntries([...lidos].sort()),
      geradoPor: "scripts/extrair-leiaute-dps.mjs",
    },
    grupos,
    release4: RELEASE4_ANEXO_VI,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const xsd = arg("xsd");
  if (!xsd || !arg("data") || !arg("sha-zip")) {
    console.error("Uso: --xsd=.../DPS_v1.02.xsd --data=AAAA-MM-DD --sha-zip=HASH [--saida=arquivo.json]");
    process.exit(2);
  }
  const saida = arg("saida") ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "leiaute-dps-1.02.json");
  const leiaute = extrairLeiaute(xsd, { data: arg("data"), shaZip: arg("sha-zip") });
  fs.writeFileSync(saida, `${JSON.stringify(leiaute, null, 1)}\n`);
  console.log(`gravado ${saida}`);
}

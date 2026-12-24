// A Release 4 da NT 009 (campos do Simples: regApIBSCBSSN e cAtvSN) já saiu?
//
// Lê duas páginas públicas do portal da NFS-e e abre os esquemas (XSD) que
// estiverem publicados. Só leitura: sem login, sem certificado, sem nota.
// O que decide é o esquema; o cronograma é só apoio. Compara ordem, códigos,
// versão e campos obrigatórios com o nosso leiaute e dá um veredito só.
//
// Como rodar:  node scripts/verificar-release4-nfse.mjs
// Saída (decide a homologação):
//   0 = saiu e bate com o nosso: pode rodar o H6
//   2 = ainda não saiu
//   3 = o esquema mudou de outro jeito: NÃO rode (o texto diz o que mudar)
//   1 = não deu pra saber (rede, portal ou esquema que não sei ler)

import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";
import { ordemDoGrupo, particulasDoGrupo } from "./conferir-leiaute-dps.mjs";
import { gruposDoXsd } from "./extrair-leiaute-dps.mjs";
import { PERFIS_NT009, VERSAO_DPS_CORRETA } from "./rodar-homologacao-emissor-proprio.mjs";

const PORTAL = "https://www.gov.br/nfse/";
const DOC = `${PORTAL}++api++/pt-br/biblioteca/documentacao-tecnica/`;
const CAMPOS = ["regApIBSCBSSN", "cAtvSN"];

/** Os textos dos arquivos de um .zip (lê o índice no fim do arquivo). */
export function textosDoZip(zip) {
  const fim = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (fim < 0) throw new Error("o arquivo baixado não é um .zip");
  const arquivos = {};
  let p = zip.readUInt32LE(fim + 16);
  for (let i = zip.readUInt16LE(fim + 10); i > 0; i--) {
    const metodo = zip.readUInt16LE(p + 10);
    const tamanho = zip.readUInt32LE(p + 20);
    const [nome, extra, comentario] = [28, 30, 32].map((d) => zip.readUInt16LE(p + d));
    const local = zip.readUInt32LE(p + 42);
    const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const bruto = zip.subarray(inicio, inicio + tamanho);
    arquivos[zip.toString("utf8", p + 46, p + 46 + nome)] = (metodo === 8 ? inflateRawSync(bruto) : bruto).toString("utf8");
    p += 46 + nome + extra + comentario;
  }
  return arquivos;
}

const local = (nome = "") => nome.replace(/^.*:/, "");
const nomes = (grupo) => grupo.particulas.flatMap((p) => p.escolha ?? [p]).map((p) => p.nome);

/** O simpleType aceita o valor? `null` = não sei conferir. */
function aceita(simples, tipo, valor) {
  if (tipo?.startsWith("xs:")) return true;
  const regra = simples.get(local(tipo))?.filhos.find((f) => local(f.nome) === "restriction");
  if (!regra) return null;
  const faceta = (n) => regra.filhos.filter((f) => local(f.nome) === n).map((f) => f.attrs.value);
  const lista = faceta("enumeration");
  const padroes = faceta("pattern");
  if (lista.length && !lista.includes(valor)) return false;
  if (padroes.length && !padroes.some((p) => new RegExp(`^(?:${p})$`).test(valor))) return false;
  if (faceta("length").some((n) => valor.length !== Number(n))) return false;
  if (faceta("minLength").some((n) => valor.length < Number(n))) return false;
  if (faceta("maxLength").some((n) => valor.length > Number(n))) return false;
  return aceita(simples, regra.attrs.base, valor);
}

const oQueAceita = (simples, tipo) =>
  (simples.get(local(tipo))?.filhos.find((f) => local(f.nome) === "restriction")?.filhos ?? [])
    .filter((f) => /enumeration|pattern/.test(f.nome))
    .map((f) => f.attrs.value)
    .join(", ") || `tipo ${tipo}`;

const ONDE_A_ORDEM = "montarDpsXml (src/lib/emissorProprio.ts), H6 (casos-homologacao) e depoisDe em extrair-leiaute-dps.mjs";

/**
 * Compara o esquema publicado com o nosso leiaute e com os códigos do perfil.
 * `arquivos` = {nome no .zip: texto}.
 */
export function analisarEsquema(arquivos, pacote = "") {
  const dps = Object.keys(arquivos)
    .filter((n) => /(^|\/)DPS_v[\d.]+\.xsd$/.test(n))
    .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }))
    .at(-1);
  if (!dps) throw new Error("o pacote veio sem o DPS_v*.xsd");
  const pasta = dps.slice(0, dps.lastIndexOf("/") + 1);
  const { grupos, tiposDosElementos, tipoVersao, simples } = gruposDoXsd(dps.slice(pasta.length), (nome) => {
    if (arquivos[pasta + nome] === undefined) throw new Error(`o pacote veio sem ${pasta}${nome}`);
    return Buffer.from(arquivos[pasta + nome]);
  });
  const problemas = [];
  const versaoDoNome = dps.match(/DPS_v([\d.]+)\.xsd$/)[1];

  if (aceita(simples, tipoVersao, VERSAO_DPS_CORRETA) !== true) {
    problemas.push(
      `o esquema não aceita versao="${VERSAO_DPS_CORRETA}" (aceita: ${oQueAceita(simples, tipoVersao)}). ` +
        "Mude VERSAO_DPS (src/lib/emissorProprio.ts) e VERSAO_DPS_CORRETA (script de homologação).",
    );
  }

  for (const [grupo, novo] of Object.entries(grupos)) {
    const posicao = new Map(novo.particulas.flatMap((p, i) => (p.escolha ?? [p]).map((e) => [e.nome, i])));
    const nossa = ordemDoGrupo(grupo).filter((n) => posicao.has(n));
    if (nossa.some((n, i) => i > 0 && posicao.get(n) < posicao.get(nossa[i - 1]))) {
      problemas.push(`${grupo}: ordem diferente. XSD: ${nomes(novo).join(", ")}. Nossa: ${nossa.join(", ")}. Mude em ${ONDE_A_ORDEM}.`);
    }
    for (const n of ordemDoGrupo(grupo, { release4: false }).filter((n) => !posicao.has(n))) {
      problemas.push(`${grupo}: sumiu ${n}`);
    }
    const jaObrigatorios = new Set(
      particulasDoGrupo(grupo, { release4: false }).filter((p) => p.min > 0).flatMap((p) => (p.escolha ?? [p]).map((e) => e.nome)),
    );
    for (const p of novo.particulas.filter((x) => x.min > 0)) {
      const alternativas = (p.escolha ?? [p]).map((e) => e.nome);
      // Os dois da Release 4 obrigatórios não são "outro" campo: o H6 manda.
      if (alternativas.some((n) => jaObrigatorios.has(n) || CAMPOS.includes(n))) continue;
      problemas.push(`${grupo}: campo obrigatório novo: ${alternativas.join(" ou ")}`);
    }
  }

  const onde = { regApIBSCBSSN: "prest/regTrib", cAtvSN: "serv/cServ" };
  const presentes = CAMPOS.filter((c) => nomes(grupos[onde[c]]).includes(c));
  if (presentes.length === 1) problemas.push(`só um dos dois campos apareceu (${presentes[0]})`);
  for (const campo of presentes) {
    const tipo = tiposDosElementos.get(`${onde[campo]}/${campo}`);
    for (const perfil of Object.values(PERFIS_NT009)) {
      const valor = String(perfil[campo]);
      if (aceita(simples, tipo, valor) === true) continue;
      problemas.push(
        `${campo} não aceita "${valor}" (o XSD aceita: ${oQueAceita(simples, tipo)}). ` +
          `Mude ${campo} em PERFIS_SIMPLES (src/lib/emissorProprio.ts) e no espelho PERFIS_NT009 (script de homologação).`,
      );
    }
  }

  return {
    tem: presentes.length === 2,
    problemas,
    versaoDoNome,
    data: pacote.match(/\d{8}/)?.[0] ?? "",
    regTrib: nomes(grupos["prest/regTrib"]),
    cServ: nomes(grupos["serv/cServ"]),
  };
}

const SERVIDOR = "XSD publicado não é servidor atualizado: quem confirma é o próprio H6.";

/** Um veredito só, a partir dos pacotes de homologação. 0 roda, 2 espera, 3 não rode. */
export function veredito(todas) {
  // O portal deixa pacotes velhos na página: vale a versão mais alta e, nela, a data mais nova.
  const ordem = (a) => `${a.versaoDoNome}-${a.data}`;
  const vigente = todas.map(ordem).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).at(-1);
  const analises = todas.filter((a) => ordem(a) === vigente);
  const problemas = [...new Set(analises.flatMap((a) => a.problemas))];
  if (problemas.length) {
    return { codigo: 3, texto: `NÃO rode o H6: o esquema mudou de um jeito que não é o nosso.\n- ${problemas.join("\n- ")}` };
  }
  if (analises.some((a) => a.tem)) return { codigo: 0, texto: `SAIU e bate com o nosso: pode rodar o H6. ${SERVIDOR}` };
  return { codigo: 2, texto: "A Release 4 ainda não saiu na homologação. Não rode o H6 e não ligue a trava." };
}

/** Endereços dos pacotes de esquema citados na resposta da página. */
export function pacotesDeEsquema(json) {
  const achados = JSON.stringify(json).match(/https:\/\/www\.gov\.br\/nfse\/[^"\\ ]*xsd[^"\\ ]*?\.zip/g) ?? [];
  return [...new Set(achados)];
}

async function baixar(url, aceita) {
  const r = await fetch(url, { headers: { Accept: aceita }, signal: AbortSignal.timeout(40_000) });
  if (!r.ok) throw new Error(`${url} respondeu ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
const pagina = async (caminho) => JSON.parse((await baixar(DOC + caminho, "application/json")).toString("utf8"));

async function conferirAmbiente(rotulo, caminho) {
  const json = await pagina(caminho);
  const pacotes = pacotesDeEsquema(json);
  if (!pacotes.length) throw new Error(`não achei esquema na página de ${rotulo} (o portal pode ter mudado)`);
  const analises = [];
  console.log(`\n${rotulo} (página alterada em ${json.modified})`);
  for (const url of pacotes) {
    const nome = url.split("/").pop();
    const a = analisarEsquema(textosDoZip(await baixar(`${url}/@@download/file`, "*/*")), nome);
    analises.push(a);
    console.log(`- ${nome} (DPS ${a.versaoDoNome}): ${a.tem ? "TEM os dois campos" : "não tem os dois campos"}`);
    console.log(`    regTrib: ${a.regTrib.join(", ")}\n    cServ: ${a.cServ.join(", ")}`);
  }
  return analises;
}

async function main() {
  const homologacao = veredito(await conferirAmbiente("Homologação", "producao-restrita"));
  const producao = veredito(await conferirAmbiente("Produção", "documentacao-atual"));
  try {
    const cronograma = JSON.stringify(await pagina("atualizacoes-e-implantacoes/cronograma-das-releases-da-nota-tecnica-009"));
    console.log(`\nCronograma ainda diz "Release 4 (em desenvolvimento)": ${/Release 4 \(em desenvolvimento\)/.test(cronograma) ? "sim" : "não"}`);
  } catch (e) {
    console.log(`\nNão li o cronograma (só apoio): ${e.message}`);
  }
  console.log(`\nResultado (homologação): ${homologacao.texto}`);
  console.log(`Produção, só pra saber: ${["os campos saíram", "", "os campos ainda não saíram", "o esquema mudou de outro jeito"][producao.codigo]}.`);
  process.exitCode = homologacao.codigo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`Não deu pra saber: ${e.message}`);
    process.exitCode = 1;
  });
}

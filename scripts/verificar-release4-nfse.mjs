// A Release 4 da NT 009 (campos do Simples: regApIBSCBSSN e cAtvSN) já saiu?
//
// Lê duas páginas públicas do portal da NFS-e e abre os esquemas (XSD) que
// estiverem publicados. Só leitura: sem login, sem certificado, sem nota.
// O que decide é o esquema ter os dois campos; o cronograma é só apoio.
//
// Como rodar:  node scripts/verificar-release4-nfse.mjs
// Saída: 0 = saiu na homologação; 2 = ainda não; 1 = não deu pra saber.

import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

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

/** A sequência de campos de regTrib e cServ num XSD de tipos complexos. */
export function lerGrupos(xsd) {
  const nomes = (tipo) => {
    const bloco = xsd.split(`<xs:complexType name="${tipo}">`)[1]?.split("</xs:complexType>")[0] ?? "";
    return [...bloco.matchAll(/<xs:element name="(\w+)"/g)].map((m) => m[1]);
  };
  return { regTrib: nomes("TCRegTrib"), cServ: nomes("TCCServ") };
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
  let saiu = false;
  console.log(`\n${rotulo} (página alterada em ${json.modified})`);
  for (const url of pacotes) {
    const arquivos = textosDoZip(await baixar(`${url}/@@download/file`, "*/*"));
    const tipos = Object.entries(arquivos).find(([nome]) => /tiposComplexos/.test(nome))?.[1];
    if (!tipos) throw new Error(`${url} veio sem o tiposComplexos`);
    const { regTrib, cServ } = lerGrupos(tipos);
    const tem = regTrib.includes(CAMPOS[0]) && cServ.includes(CAMPOS[1]);
    saiu ||= tem;
    console.log(`- ${url.split("/").pop()}: ${tem ? "TEM os dois campos" : "não tem os campos"}`);
    console.log(`    regTrib: ${regTrib.join(", ")}\n    cServ: ${cServ.join(", ")}`);
  }
  return saiu;
}

async function main() {
  const homologacao = await conferirAmbiente("Homologação", "producao-restrita");
  const producao = await conferirAmbiente("Produção", "documentacao-atual");
  const cronograma = JSON.stringify(await pagina("atualizacoes-e-implantacoes/cronograma-das-releases-da-nota-tecnica-009"));
  console.log(`\nCronograma ainda diz "Release 4 (em desenvolvimento)": ${/Release 4 \(em desenvolvimento\)/.test(cronograma) ? "sim" : "não"}`);
  console.log(
    homologacao
      ? "\nResultado: SAIU na homologação. Conferir a ordem acima com o nosso leiaute e rodar o H6."
      : "\nResultado: ainda NÃO saiu na homologação. Não ligar a trava.",
  );
  if (producao) console.log("O esquema de produção também já tem os campos.");
  process.exitCode = homologacao ? 0 : 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`Não deu pra saber: ${e.message}`);
    process.exitCode = 1;
  });
}

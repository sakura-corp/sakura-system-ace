// Uma SEFAZ e um porteiro de mentira, pros ensaios do emissor próprio: sem
// rede, sem banco, sem certificado de verdade. O porteiro é o de VERDADE
// (`atender`), com um banco inventado atrás; só a SEFAZ é inventada, e guarda
// as notas que "autorizou" pra dar pra contar quantas saíram.
// Dados FICTÍCIOS. O que a SEFAZ de verdade responde só a homologação prova.

import { generateKeyPairSync } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { atender, type Ambiente } from "../supabase/functions/emissor-proprio/index";

export const CNPJ_DE_MENTIRA = "12345678000195";
export const LOJA_DE_MENTIRA = "00000000-0000-0000-0000-000000000000";

export const chavesDeMentira = generateKeyPairSync("rsa", { modulusLength: 2048 });

const SEGREDO = {
  certificado_der_base64: Buffer.from("certificado de mentira").toString("base64"),
  chave_privada_pkcs8_base64: chavesDeMentira.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
};

/** O porteiro de verdade, na frente de um banco inventado (loja em homologação, liberada). */
export async function pedirAoPorteiroDeMentira(pedido: unknown): Promise<{ status: number; corpo: Record<string, unknown> }> {
  const banco = async (url: string) => {
    const responder = (dados: unknown) => new Response(JSON.stringify(dados), { status: 200 });
    if (url.includes("/rpc/pode_usar_emissor_proprio")) return responder(true);
    if (url.includes("csc_codigo")) return responder([{ csc_codigo: "", csc_id: "" }]);
    if (url.includes("segredos_emissor_proprio_loja")) return responder([SEGREDO]);
    if (url.includes("emissor_proprio_teste_habilitado")) return responder([{ emissor_proprio_teste_habilitado: true }]);
    if (url.includes("configuracoes_fiscais_loja")) return responder([{ cnpj: CNPJ_DE_MENTIRA, focus_nfe_ambiente: "homologacao" }]);
    if (url.includes("notas_fiscais_arquivos")) return responder([]);
    throw new Error(`O ensaio não esperava esta chamada: ${url}`);
  };
  const ambiente = {
    env: (nome: string) => (nome === "SUPABASE_URL" ? "https://banco.exemplo" : "chave-de-mentira"),
    fetch: banco,
    clienteMtls: () => {
      throw new Error("O porteiro não fala com a SEFAZ no preparar, consultar e cancelar.");
    },
  } as unknown as Ambiente;
  const resposta = await atender(
    new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify(pedido),
    }),
    ambiente,
  );
  return { status: resposta.status, corpo: (await resposta.json()) as Record<string, unknown> };
}

export interface PedidoDeEnvio {
  metodo?: "GET" | "POST";
  url: string;
  corpo: string;
}

interface NotaAutorizada {
  tipo: "nfce" | "nfsen";
  chave: string;
  xml: string;
  cancelada: boolean;
}

const comprimir = (xml: string) => gzipSync(Buffer.from(xml)).toString("base64");
const abrir = (b64: string) => gunzipSync(Buffer.from(b64, "base64")).toString("utf8");
const json = (status: number, dados: unknown) => ({ status, corpoTexto: JSON.stringify(dados) });
const soap = (dentro: string) => ({ status: 200, corpoTexto: `<soap:Envelope><soap:Body>${dentro}</soap:Body></soap:Envelope>` });

export function criarSefazDeMentira() {
  /** Pela identidade que nasce no programa: Id da DPS ou chave da NFC-e. */
  const notas = new Map<string, NotaAutorizada>();
  const eventos: string[] = [];
  const porChave = (chave: string) => [...notas.values()].find((n) => n.chave === chave);

  function receber({ metodo = "POST", url, corpo }: PedidoDeEnvio): { status: number; corpoTexto: string } {
    const { hostname, pathname } = new URL(url);
    if (hostname === "sefin.producaorestrita.nfse.gov.br") {
      const caminho = pathname.replace("/SefinNacional/", "");
      if (metodo === "POST" && caminho === "nfse") {
        const xml = abrir((JSON.parse(corpo) as { dpsXmlGZipB64: string }).dpsXmlGZipB64);
        const id = xml.match(/<infDPS Id="(DPS\d{42})"/)?.[1] ?? "";
        if (!id || notas.has(id)) return json(400, { erros: [{ Codigo: "E9999", Descricao: "DPS repetida (mentira)" }] });
        const sequencia = String(notas.size + 1);
        const chave = `35032082` + `2${CNPJ_DE_MENTIRA}` + sequencia.padStart(13, "0") + "2612" + "00001" + "AB12" + "7";
        notas.set(id, { tipo: "nfsen", chave, xml, cancelada: false });
        return json(201, { chaveAcesso: chave, nfseXmlGZipB64: comprimir(`<NFSe><infNFSe Id="NFS${chave}">${id}</infNFSe></NFSe>`) });
      }
      const [recurso, id, resto] = caminho.split("/");
      const nota = recurso === "dps" ? notas.get(id) : porChave(id);
      if (!nota) return json(404, { erros: [{ Codigo: "E9998", Descricao: "Não encontrada (mentira)" }] });
      if (recurso === "dps") return json(200, { idDps: id, chaveAcesso: nota.chave });
      if (metodo === "GET") return json(200, { nfseXmlGZipB64: comprimir(`<NFSe><infNFSe Id="NFS${nota.chave}"/></NFSe>`) });
      if (resto === "eventos") {
        const evento = abrir((JSON.parse(corpo) as { pedidoRegistroEventoXmlGZipB64: string }).pedidoRegistroEventoXmlGZipB64);
        if (nota.cancelada) return json(400, { erros: [{ Codigo: "E9997", Descricao: "Já cancelada (mentira)" }] });
        nota.cancelada = true;
        eventos.push(evento);
        return json(201, { eventoXmlGZipB64: comprimir(`<evento>${evento.replace(/^<\?xml[^>]*\?>/, "")}</evento>`) });
      }
    }
    if (hostname === "homologacao.nfce.fazenda.sp.gov.br") {
      const chave = corpo.match(/<infNFe Id="NFe(\d{44})"/)?.[1] ?? corpo.match(/<chNFe>(\d{44})<\/chNFe>/)?.[1] ?? "";
      const prot = `<protNFe versao="4.00"><infProt><chNFe>${chave}</chNFe><nProt>135260000000001</nProt><cStat>100</cStat><xMotivo>Autorizado</xMotivo></infProt></protNFe>`;
      if (pathname.includes("NFeAutorizacao4")) {
        if (notas.has(chave)) return soap("<retEnviNFe><cStat>104</cStat><protNFe><infProt><cStat>204</cStat><xMotivo>Duplicidade</xMotivo></infProt></protNFe></retEnviNFe>");
        notas.set(chave, { tipo: "nfce", chave, xml: corpo, cancelada: false });
        return soap(`<retEnviNFe><cStat>104</cStat>${prot}</retEnviNFe>`);
      }
      if (pathname.includes("NFeConsultaProtocolo4")) {
        const nota = notas.get(chave);
        if (!nota) return soap("<retConsSitNFe><cStat>217</cStat><xMotivo>NF-e nao consta na base de dados da SEFAZ</xMotivo></retConsSitNFe>");
        return soap(`<retConsSitNFe><cStat>${nota.cancelada ? 101 : 100}</cStat><xMotivo>ok</xMotivo><chNFe>${chave}</chNFe>${prot}</retConsSitNFe>`);
      }
    }
    throw new Error(`A SEFAZ de mentira não conhece ${metodo} ${url}`);
  }

  return { receber, notas, eventos, valendo: () => [...notas.values()].filter((n) => !n.cancelada) };
}

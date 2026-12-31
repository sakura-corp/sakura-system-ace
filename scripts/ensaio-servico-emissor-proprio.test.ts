// Ensaio do serviço de ponta a ponta, sem rede: H2 a H5 e, com a trava da
// NT 009 ligada só aqui, H6 e H7. Usa os casos e as funções do roteiro
// (rodar-homologacao-emissor-proprio.mjs) e o porteiro de VERDADE; a SEFAZ e o
// certificado são de mentira.
//
// O que ele NÃO prova: que o governo aceita. O esquema publicado ainda recusa
// os dois campos do H6; só a rodada de homologação, depois da Release 4, diz.

import { spawnSync } from "node:child_process";
import { createHash, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import ARQUIVO from "./casos-homologacao-emissor-proprio.json";
import {
  PERFIS_NT009,
  classificarRecusa,
  conferirCamposNt009,
  interpretarRespostaConsultaNfse,
  interpretarRespostaEventoNfse,
  interpretarRespostaNfse,
  montarPedido,
  motivoDePular,
  prepararXml,
  validarChaveNfse,
  // @ts-expect-error — .mjs standalone, sem tipos
} from "./rodar-homologacao-emissor-proprio.mjs";
import {
  CNPJ_DE_MENTIRA,
  LOJA_DE_MENTIRA,
  chavesDeMentira,
  criarSefazDeMentira,
  pedirAoPorteiroDeMentira,
  type PedidoDeEnvio,
} from "./sefaz-de-mentira";

type Caso = { id: string; acao: string; tipo: string; xml?: string; so_nt009?: boolean; depende_de?: string };
const CASOS = (ARQUIVO as { casos: Caso[] }).casos.filter((c) => c.tipo === "nfsen");
const PERFIL = PERFIS_NT009.anexo3_sem_fator_r;

/** A mesma ordem do roteiro, com a SEFAZ de mentira no lugar da rede. */
async function rodada({ nt009 }: { nt009: boolean }) {
  const sefaz = criarSefazDeMentira();
  const emitidas: Record<string, unknown> = {};
  const fim: Record<string, string> = {};
  let agora = 1_798_473_600_000;
  for (const caso of CASOS) {
    const pular = motivoDePular(caso, { nt009, pecas: false, simples: false }, emitidas);
    if (pular) {
      fim[caso.id] = `não rodou: ${pular}`;
      continue;
    }
    agora += 1;
    const pedido = montarPedido(caso, { lojaId: LOJA_DE_MENTIRA, ref: `os18-nfsen-proprio-${agora}`, emitidas });
    if (caso.acao === "emitir") {
      pedido.xml = prepararXml(caso.xml, {
        cnpj: CNPJ_DE_MENTIRA, agora, cLocEmi: "3503208", perfil: caso.so_nt009 ? PERFIL : undefined,
      });
      if (caso.so_nt009) expect(conferirCamposNt009(pedido.xml)).toEqual([]);
      pedido.acao = "preparar";
    }
    const { status, corpo } = await pedirAoPorteiroDeMentira(pedido);
    expect(status, `${caso.id}: ${JSON.stringify(corpo)}`).toBe(200);
    const envio = sefaz.receber(corpo.dados as PedidoDeEnvio);
    const lido =
      caso.acao === "emitir"
        ? interpretarRespostaNfse(envio.status, envio.corpoTexto)
        : caso.acao === "consultar"
          ? interpretarRespostaConsultaNfse(envio.status, envio.corpoTexto, pedido.chave)
          : interpretarRespostaEventoNfse(envio.status, envio.corpoTexto, pedido.chave);
    const classificado = classificarRecusa(caso, lido);
    fim[caso.id] = `${classificado.status}: ${classificado.detalhe}`;
    if (caso.acao === "emitir") {
      emitidas[caso.id] = { ref: pedido.ref, chave: lido.chaveAcesso, autorizou: classificado.status === "passou" };
    }
  }
  return { sefaz, fim, emitidas: emitidas as Record<string, { chave: string }> };
}

describe("ensaio do serviço (H2 a H7), sem rede", () => {
  it("trava desligada: H2 a H5 passam, H6 e H7 não rodam, e nenhum XML leva os campos novos", async () => {
    const { sefaz, fim } = await rodada({ nt009: false });
    for (const id of ["H2", "H3", "H4", "H5"]) expect(fim[id]).toMatch(/^passou/);
    for (const id of ["H6", "H7"]) expect(fim[id]).toMatch(/^não rodou/);
    for (const { xml } of sefaz.notas.values()) expect(xml).not.toMatch(/regApIBSCBSSN|cAtvSN/);
  });

  it("trava ligada só na execução: o H6 leva os 3 campos e o H7 cancela a nota do H6, e só ela", async () => {
    const { sefaz, fim, emitidas } = await rodada({ nt009: true });
    expect(fim.H6).toMatch(/^passou.*regApIBSCBSSN, cAtvSN e cIndOp/);
    expect(fim.H7).toMatch(/^passou/);
    const doH6 = [...sefaz.notas.values()].find((n) => n.chave === emitidas.H6.chave);
    expect(doH6?.xml).toMatch(/<regApIBSCBSSN>1<\/regApIBSCBSSN><regEspTrib>/);
    expect(doH6?.xml).toMatch(/<\/cNBS><cAtvSN>7<\/cAtvSN><xDescServ>/);
    expect(doH6?.xml).toContain("<tpAmb>2</tpAmb>");
    expect(doH6?.cancelada).toBe(true);
    expect(validarChaveNfse(emitidas.H6.chave, 1)).toEqual({ valida: true });
    // H4 cancela a do H2, H7 a do H6; a do H3 fica.
    expect(sefaz.eventos).toHaveLength(2);
    expect(sefaz.eventos[1]).toContain(`<chNFSe>${emitidas.H6.chave}</chNFSe>`);
    expect(sefaz.valendo().map((n) => n.chave)).toEqual([emitidas.H3.chave]);
  });

  it("H7 não roda se o H6 não saiu", () => {
    const h7 = CASOS.find((c) => c.id === "H7");
    expect(motivoDePular(h7, { nt009: true }, { H6: { autorizou: false } })).toMatch(/Depende do H6/);
  });

  // Quem confere a assinatura aqui não é o nosso código: é o xmllint (a forma
  // canônica) e o Node (o resumo e a chave).
  it.skipIf(spawnSync("xmllint", ["--version"]).error)(
    "a assinatura do H6 e a do cancelamento do H7 fecham numa conferência de fora",
    async () => {
      const { sefaz, emitidas } = await rodada({ nt009: true });
      const canonico = (xml: string) => spawnSync("xmllint", ["--c14n", "-"], { input: xml, encoding: "utf8" }).stdout;
      const conferir = (xml: string, elemento: string) => {
        const ns = "http://www.sped.fazenda.gov.br/nfse";
        const parte = xml.match(new RegExp(`<${elemento}[\\s\\S]*</${elemento}>`))?.[0] ?? "";
        const assinado = canonico(parte.replace(`<${elemento}`, `<${elemento} xmlns="${ns}"`));
        const resumo = (algoritmo: string) => createHash(algoritmo).update(assinado, "utf8").digest("base64");
        const digest = xml.match(/<DigestValue>([^<]+)</)?.[1];
        expect([resumo("sha1"), resumo("sha256")]).toContain(digest);
        const info = xml.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)?.[0] ?? "";
        const infoCanonico = canonico(info.replace(/<SignedInfo(?: xmlns="[^"]*")?/, '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#"'));
        const algoritmo = /rsa-sha256/.test(info) ? "RSA-SHA256" : "RSA-SHA1";
        const assinatura = Buffer.from(xml.match(/<SignatureValue>([^<]+)</)?.[1] ?? "", "base64");
        expect(verify(algoritmo, Buffer.from(infoCanonico), chavesDeMentira.publicKey, assinatura)).toBe(true);
      };
      const h6 = [...sefaz.notas.values()].find((n) => n.chave === emitidas.H6.chave);
      conferir(h6?.xml ?? "", "infDPS");
      conferir(sefaz.eventos[1], "infPedReg");
    },
  );
});

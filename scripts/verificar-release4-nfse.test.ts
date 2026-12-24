// Testes do verificador da Release 4. Sem rede: XSD e .zip inventados aqui.

import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
// @ts-expect-error — .mjs standalone, sem tipos
import { lerGrupos, pacotesDeEsquema, textosDoZip } from "./verificar-release4-nfse.mjs";

function zipDeUmArquivo(nome: string, texto: string) {
  const dados = deflateRawSync(Buffer.from(texto));
  const local = Buffer.alloc(30);
  local.write("PK\x03\x04", 0, "latin1");
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(nome.length, 26);
  const indice = Buffer.alloc(46);
  indice.write("PK\x01\x02", 0, "latin1");
  indice.writeUInt16LE(8, 10);
  indice.writeUInt32LE(dados.length, 20);
  indice.writeUInt16LE(nome.length, 28);
  const fim = Buffer.alloc(22);
  fim.write("PK\x05\x06", 0, "latin1");
  fim.writeUInt16LE(1, 10);
  fim.writeUInt32LE(30 + nome.length + dados.length, 16);
  return Buffer.concat([local, Buffer.from(nome), dados, indice, Buffer.from(nome), fim]);
}

const tipo = (nome: string, campos: string[]) =>
  `<xs:complexType name="${nome}"><xs:sequence>${campos.map((c) => `<xs:element name="${c}" type="x"/>`).join("")}</xs:sequence></xs:complexType>`;

describe("verificador da Release 4 da NFS-e", () => {
  it("abre o .zip e lê a ordem dos campos de regTrib e cServ, sem misturar com outro grupo", () => {
    const xsd =
      tipo("TCRegTrib", ["opSimpNac", "regApTribSN", "regEspTrib"]) +
      tipo("TCOutro", ["regApIBSCBSSN", "cAtvSN"]) +
      tipo("TCCServ", ["cTribNac", "cNBS", "xDescServ"]);
    const arquivos = textosDoZip(zipDeUmArquivo("1.02/tiposComplexos_v1.02.xsd", xsd));
    expect(lerGrupos(arquivos["1.02/tiposComplexos_v1.02.xsd"])).toEqual({
      regTrib: ["opSimpNac", "regApTribSN", "regEspTrib"],
      cServ: ["cTribNac", "cNBS", "xDescServ"],
    });
  });

  it("acha os pacotes de esquema na página, sem repetir e sem pegar outro arquivo", () => {
    const base = "https://www.gov.br/nfse/pt-br/x/";
    expect(
      pacotesDeEsquema({ a: `${base}esquemas-xsd-1.zip/@@download/file`, b: [`${base}esquemas-xsd-1.zip`, `${base}anexo.xlsx`] }),
    ).toEqual([`${base}esquemas-xsd-1.zip`]);
  });

  it("arquivo que não é .zip dá erro, nunca vira 'ainda não saiu'", () => {
    expect(() => textosDoZip(Buffer.from("<html>erro</html>"))).toThrow(/não é um \.zip/);
  });
});

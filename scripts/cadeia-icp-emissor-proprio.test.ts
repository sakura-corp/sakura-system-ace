// A cadeia de certificados do servidor da SEFAZ-SP (H1, 24/12/2026).
// Sobe um servidor TLS de verdade em 127.0.0.1 com uma cadeia INVENTADA
// (raiz → intermediária → servidor) e prova que o envio só passa quando a
// raiz está na lista, sem nunca desligar a conferência. Nenhuma rede externa.

import { spawnSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  HOSTS_ICP_BRASIL,
  RAIZ_ICP_BRASIL,
  autoridadesDoHost,
  enviarMtls,
  // @ts-expect-error — .mjs standalone, sem tipos
} from "./rodar-homologacao-emissor-proprio.mjs";

const HOST_SP = "homologacao.nfce.fazenda.sp.gov.br";
const lerRaiz = (arquivo: string) => fs.readFileSync(path.join(__dirname, "..", arquivo), "utf8").replaceAll("\r\n", "\n");

describe("a raiz da ICP-Brasil guardada no repositório", () => {
  const raiz = new X509Certificate(RAIZ_ICP_BRASIL.pem);

  it("é a v10 publicada pelo ITI: impressão digital, autoassinada e dentro da validade", () => {
    expect(raiz.fingerprint256).toBe(
      "6E:0B:FF:06:9A:26:99:4C:15:DE:2C:48:88:CC:54:AF:84:88:2E:54:95:B7:FB:F6:6B:E9:CC:FF:EC:74:89:F6",
    );
    expect(raiz.subject).toContain("Autoridade Certificadora Raiz Brasileira v10");
    expect(raiz.ca).toBe(true);
    expect(raiz.verify(raiz.publicKey)).toBe(true);
    expect(new Date(raiz.validTo).getTime()).toBeGreaterThan(Date.now());
  });

  it("o motivo do conserto: a lista que vem no Node não tem nenhuma raiz da ICP-Brasil", () => {
    // Se um dia isto reprovar, o Node passou a trazer a raiz e o arquivo pode sair.
    expect(tls.rootCertificates.filter((c) => /Raiz Brasileira/.test(new X509Certificate(c).subject))).toEqual([]);
  });

  it("entra só pro host da SEFAZ-SP; a NFS-e (que já autoriza) segue no padrão do Node", () => {
    expect(HOSTS_ICP_BRASIL).toEqual([HOST_SP]);
    expect(autoridadesDoHost("sefin.producaorestrita.nfse.gov.br")).toBeUndefined();
    const lista = autoridadesDoHost(HOST_SP);
    expect(lista).toContain(RAIZ_ICP_BRASIL.pem);
    expect(lista.length).toBeGreaterThan(100); // soma às de sempre, não troca
  });

  it("o programa (electron/main.ts) usa o mesmo arquivo e a mesma lista, e ninguém desliga a conferência", () => {
    const main = lerRaiz("electron/main.ts");
    expect(main).toContain('from "./icp-brasil-raiz-v10.json"');
    expect(main).toContain(`HOSTS_ICP_BRASIL = new Set(["${HOST_SP}"])`);
    expect(main).toContain("ca: autoridadesDoHost(alvo.hostname)");
    // Sem `rejectUnauthorized: true` escrito no envio, vale o padrão do Node, que
    // a variável NODE_TLS_REJECT_UNAUTHORIZED do computador desliga (#1436).
    for (const arquivo of ["electron/main.ts", "scripts/rodar-homologacao-emissor-proprio.mjs"]) {
      const codigo = lerRaiz(arquivo);
      const envios = codigo.split("https.request(\n").slice(1);
      expect(envios, arquivo).toHaveLength(1);
      expect(envios[0].slice(0, envios[0].indexOf("headers:")), arquivo).toMatch(/^\s*rejectUnauthorized: true,$/m);
      expect(codigo.match(/rejectUnauthorized(?!: true,)/g), arquivo).toBeNull();
    }
    // O programa não lê nem escreve a variável.
    expect(main).not.toContain("NODE_TLS_REJECT_UNAUTHORIZED");
  });
});

const temOpenssl = spawnSync("openssl", ["version"]).status === 0;

describe.skipIf(!temOpenssl)("envio contra um servidor TLS com cadeia inventada", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cadeia-"));
  const ler = (nome: string) => fs.readFileSync(path.join(dir, nome), "utf8");
  const servidores: https.Server[] = [];
  let hostCompleto = "";
  let hostSemIntermediaria = "";

  function openssl(...args: string[]) {
    const r = spawnSync("openssl", args, { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
  }

  function emitir(nome: string, extensoes: string, emissor?: string) {
    fs.writeFileSync(path.join(dir, `${nome}.ext`), extensoes);
    openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", `${nome}.key`, "-out", `${nome}.csr`, "-subj", `/CN=${nome} (TESTE)`);
    openssl(
      "x509", "-req", "-in", `${nome}.csr`, "-out", `${nome}.pem`, "-days", "2", "-extfile", `${nome}.ext`,
      ...(emissor ? ["-CA", `${emissor}.pem`, "-CAkey", `${emissor}.key`, "-CAcreateserial"] : ["-signkey", `${nome}.key`]),
    );
  }

  async function subir(cert: string) {
    const servidor = https.createServer(
      { cert, key: ler("servidor.key"), ca: ler("raiz.pem"), requestCert: true, rejectUnauthorized: true },
      (_req, res) => res.end("<ok/>"),
    );
    servidores.push(servidor);
    await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
    return `127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  }

  const enviar = (host: string, autoridades?: string[]) =>
    enviarMtls({
      url: `https://${host}/ws`, corpo: "<x/>", contentType: "application/soap+xml",
      certificadoPem: ler("cliente.pem"), chavePem: ler("cliente.key"), hostsPermitidos: [host], autoridades,
    });

  beforeAll(async () => {
    const ca = "basicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign,cRLSign\n";
    emitir("raiz", ca);
    emitir("intermediaria", ca, "raiz");
    emitir("servidor", "subjectAltName=IP:127.0.0.1\n", "intermediaria");
    emitir("cliente", "extendedKeyUsage=clientAuth\n", "raiz");
    hostCompleto = await subir(ler("servidor.pem") + ler("intermediaria.pem"));
    hostSemIntermediaria = await subir(ler("servidor.pem"));
  }, 60_000);

  afterAll(() => {
    for (const s of servidores) s.close();
    fs.rmSync(dir, { recursive: true });
  });

  it("sem a raiz na lista (como o H1 fazia) a conexão cai, e a mensagem traz o código", async () => {
    await expect(enviar(hostCompleto)).rejects.toThrow(/SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT/);
  });

  it("com a raiz somada à lista de sempre, o envio passa com o certificado do cliente", async () => {
    const lista = autoridadesDoHost("qualquer", ler("raiz.pem"), ["qualquer"]);
    await expect(enviar(hostCompleto, lista)).resolves.toEqual({ status: 200, corpoTexto: "<ok/>" });
  });

  it("a conferência segue ligada: com a raiz da ICP-Brasil de verdade, o servidor falso é recusado", async () => {
    await expect(enviar(hostCompleto, autoridadesDoHost(HOST_SP))).rejects.toThrow(/Não consegui falar com a SEFAZ/);
  });

  describe("com NODE_TLS_REJECT_UNAUTHORIZED=0 no computador (#1436)", () => {
    beforeAll(() => void vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0"));
    afterAll(() => void vi.unstubAllEnvs());

    it("a variável desliga mesmo a conferência de quem usa o padrão do Node (o teste vale)", async () => {
      const status = await new Promise((resolve, reject) => {
        https
          .get(`https://${hostCompleto}/`, { cert: ler("cliente.pem"), key: ler("cliente.key") }, (r) => {
            r.resume();
            resolve(r.statusCode);
          })
          .on("error", reject);
      });
      expect(status).toBe(200);
    });

    it("o envio cai do mesmo jeito: cadeia inventada, com e sem a lista da ICP-Brasil", async () => {
      await expect(enviar(hostCompleto)).rejects.toThrow(/SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT/);
      await expect(enviar(hostCompleto, autoridadesDoHost(HOST_SP))).rejects.toThrow(/Não consegui falar com a SEFAZ/);
      await expect(enviar(hostSemIntermediaria)).rejects.toThrow(/UNABLE_TO_VERIFY_LEAF_SIGNATURE/);
    });

    it("o caminho normal continua: com a raiz certa, o envio passa", async () => {
      const lista = autoridadesDoHost("qualquer", ler("raiz.pem"), ["qualquer"]);
      await expect(enviar(hostCompleto, lista)).resolves.toEqual({ status: 200, corpoTexto: "<ok/>" });
    });

    it("certificado bom, mas de outro endereço, é recusado", async () => {
      const lista = autoridadesDoHost("qualquer", ler("raiz.pem"), ["qualquer"]);
      const porta = hostCompleto.split(":")[1];
      await expect(enviar(`localhost:${porta}`, lista)).rejects.toThrow(/ERR_TLS_CERT_ALTNAME_INVALID/);
    });
  });

  it("servidor que não manda a intermediária falha com OUTRO código: só a raiz não resolve esse caso", async () => {
    const lista = autoridadesDoHost("qualquer", ler("raiz.pem"), ["qualquer"]);
    await expect(enviar(hostSemIntermediaria, lista)).rejects.toThrow(/UNABLE_TO_VERIFY_LEAF_SIGNATURE/);
  });
});

// O roteiro também fala com o porteiro (login, senha e o certificado da loja de
// teste na resposta) pelo `fetch`, que obedece à variável: ele para antes.
describe("o roteiro com a conferência desligada no computador", () => {
  const rodar = (valor: string, ...args: string[]) =>
    spawnSync(process.execPath, ["scripts/rodar-homologacao-emissor-proprio.mjs", ...args], {
      cwd: path.join(__dirname, ".."),
      encoding: "utf8",
      env: { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: valor, NODE_NO_WARNINGS: "1" },
    });

  it("a rodada de verdade para antes do login, e a frase diz o que fazer", () => {
    const r = rodar("0", "--confirmar-token-homologacao");
    expect(r.status).toBe(1);
    expect(r.stderr + r.stdout).toMatch(/TRAVADO.*NODE_TLS_REJECT_UNAUTHORIZED/);
  });

  it("o ensaio seco, que não usa rede, continua rodando", () => {
    expect(rodar("0", "--dry-run").status).toBe(0);
  });
});

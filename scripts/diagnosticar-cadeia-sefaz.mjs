// Mostra a cadeia de certificados que a SEFAZ-SP (homologação da NFC-e)
// apresenta e se ela fecha SEM e COM a raiz da ICP-Brasil.
//
// Só abre a conexão segura e fecha: não faz login, não usa certificado da
// loja, não manda nota nem byte nenhum depois do aperto de mão. A leitura da
// cadeia aceita qualquer certificado DE PROPÓSITO (é o que permite enxergar
// uma cadeia quebrada) e por isso mora aqui, separada do envio de nota, que
// nunca desliga a conferência.
//
// Como rodar:  node scripts/diagnosticar-cadeia-sefaz.mjs

import tls from "node:tls";
import { HOSTS_ICP_BRASIL, autoridadesDoHost } from "./rodar-homologacao-emissor-proprio.mjs";

const host = HOSTS_ICP_BRASIL[0];

function conectar(opcoes) {
  return new Promise((resolve) => {
    const s = tls.connect({ host, port: 443, servername: host, timeout: 20_000, ...opcoes });
    const fim = (r) => {
      s.destroy();
      resolve(r);
    };
    s.once("secureConnect", () => fim({ ok: true, certificado: s.getPeerCertificate(true) }));
    s.once("timeout", () => fim({ ok: false, erro: "sem resposta em 20 segundos" }));
    s.once("error", (e) => fim({ ok: false, erro: `${e.message} (${e.code ?? "sem código"})` }));
  });
}

console.log(`Servidor: ${host}\nNode: ${process.version}\n`);

const leitura = await conectar({ rejectUnauthorized: false });
if (leitura.ok) {
  console.log("Cadeia que o servidor mandou:");
  const vistos = new Set();
  for (let c = leitura.certificado; c?.fingerprint256 && !vistos.has(c.fingerprint256); c = c.issuerCertificate) {
    vistos.add(c.fingerprint256);
    console.log(`- ${c.subject?.CN}\n    emitido por: ${c.issuer?.CN}\n    vale até: ${c.valid_to}`);
  }
} else {
  console.log(`Não deu pra ler a cadeia: ${leitura.erro}`);
}

const sem = await conectar({});
const com = await conectar({ ca: autoridadesDoHost(host) });
console.log(`\nSem a raiz da ICP-Brasil: ${sem.ok ? "fecha" : `NÃO fecha: ${sem.erro}`}`);
console.log(`Com a raiz da ICP-Brasil: ${com.ok ? "fecha" : `NÃO fecha: ${com.erro}`}`);
const semRede = [leitura, sem, com].every((r) => !r.ok && /ENOTFOUND|ECONNREFUSED|ENETUNREACH|EAI_AGAIN|sem resposta/.test(r.erro));
console.log(
  com.ok
    ? "\nResultado: a conexão com a SEFAZ está certa. Pode rodar o H1."
    : semRede
      ? "\nResultado: não cheguei no servidor (internet, bloqueio da rede ou SEFAZ fora do ar). Isto não diz nada sobre o certificado; tente de novo."
      : "\nResultado: a raiz v10 sozinha não resolve. Copie este texto inteiro e mande de volta; não rode o H1.",
);
process.exitCode = com.ok ? 0 : 1;

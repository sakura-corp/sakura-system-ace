// Mostra a cadeia de certificados que a SEFAZ-SP (homologação da NFC-e)
// apresenta e se ela fecha SEM e COM a raiz da ICP-Brasil.
//
// Só abre a conexão segura e fecha: não faz login, não usa certificado da
// loja, não manda nota nem byte nenhum depois do aperto de mão. A leitura da
// cadeia aceita qualquer certificado DE PROPÓSITO (é o que permite enxergar
// uma cadeia quebrada) e por isso mora aqui, separada do envio de nota, que
// nunca desliga a conferência.
//
// "Fecha" sozinho não basta: na nuvem, ou com antivírus que inspeciona a
// internet, um intermediário responde no lugar da SEFAZ com o certificado dele,
// e o Node confia. Por isso a última conferência usa SÓ a raiz da ICP-Brasil.
//
// Como rodar:  node scripts/diagnosticar-cadeia-sefaz.mjs

import fs from "node:fs";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { HOSTS_ICP_BRASIL, RAIZ_ICP_BRASIL, autoridadesDoHost } from "./rodar-homologacao-emissor-proprio.mjs";

// Só o que é sabidamente recusa de certificado culpa o certificado. Qualquer
// outra queda (rede, código que ninguém previu) manda tentar de novo.
const CERTIFICADO = /CERT|SELF_SIGNED|UNABLE_TO_|INVALID_CA|INVALID_PURPOSE|HOSTNAME_MISMATCH/;
const caiuSemSerCertificado = (r) => !r.ok && !CERTIFICADO.test(r.erro);

/** O que concluir das quatro conexões. Código: 0 pode rodar, 1 não pode, 2 não prova nada. */
export function veredito({ leitura, sem, com, soIcp }) {
  if (com.ok && soIcp.ok) {
    return { codigo: 0, texto: "Resultado: a conexão com a SEFAZ está certa. Pode rodar o H1." };
  }
  if ([leitura, sem, com, soIcp].every(caiuSemSerCertificado)) {
    return {
      codigo: 1,
      texto:
        "Resultado: a conexão não se completou (internet, bloqueio da rede, SEFAZ fora do ar ou recusando). Isto não diz nada sobre o certificado; tente de novo.",
    };
  }
  if (caiuSemSerCertificado(com) || caiuSemSerCertificado(soIcp)) {
    return { codigo: 1, texto: "Resultado: a internet falhou no meio da conferência; tente de novo antes do H1." };
  }
  if (com.ok) {
    return {
      codigo: 2,
      texto:
        "Resultado: a conexão fechou, mas com um certificado que NÃO é da ICP-Brasil. Quem respondeu deve ser um " +
        'intermediário (a nuvem, um antivírus ou a rede da empresa): olhe o "emitido por" acima. Isto não prova ' +
        "nada sobre a SEFAZ; não rode o H1 daqui. Rode num PC sem esse intermediário.",
    };
  }
  return {
    codigo: 1,
    texto:
      "Resultado: o certificado de quem respondeu não foi aceito. Ou é um intermediário (antivírus, rede da empresa), " +
      'e aí o "emitido por" acima traz o nome dele, ou a raiz v10 da ICP-Brasil não basta. ' +
      "Copie este texto inteiro e mande de volta; não rode o H1.",
  };
}

function conectar(alvo, opcoes) {
  return new Promise((resolve) => {
    const s = tls.connect({ port: 443, servername: alvo.host, timeout: 20_000, ...alvo, rejectUnauthorized: true, ...opcoes });
    const fim = (r) => {
      s.destroy();
      resolve(r);
    };
    s.once("secureConnect", () => fim({ ok: true, certificado: s.getPeerCertificate(true) }));
    s.once("timeout", () => fim({ ok: false, erro: "sem resposta em 20 segundos" }));
    s.once("error", (e) => fim({ ok: false, erro: `${e.message} (${e.code ?? "sem código"})` }));
  });
}

/**
 * As quatro conexões. A conferência fica ligada à força em três delas: a
 * variável NODE_TLS_REJECT_UNAUTHORIZED=0 do computador não pode liberar o H1.
 */
export async function medir(alvo, autoridades, raizPem) {
  return {
    leitura: await conectar(alvo, { rejectUnauthorized: false }),
    sem: await conectar(alvo, {}),
    com: await conectar(alvo, { ca: autoridades }),
    soIcp: await conectar(alvo, { ca: [raizPem] }),
  };
}

/** O arquivo foi chamado direto (mesmo por atalho de pasta), e não importado. */
export function chamadoDireto(argv1) {
  try {
    return Boolean(argv1) && fs.realpathSync(argv1) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

/** Mede, imprime e devolve o código de saída. Os parâmetros só mudam no teste. */
export async function principal(alvo = { host: HOSTS_ICP_BRASIL[0] }, raizPem = RAIZ_ICP_BRASIL.pem) {
  console.log(`Servidor: ${alvo.host}\nNode: ${process.version}\n`);

  const { leitura, sem, com, soIcp } = await medir(alvo, autoridadesDoHost(HOSTS_ICP_BRASIL[0], raizPem), raizPem);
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

  console.log(`\nSem a raiz da ICP-Brasil: ${sem.ok ? "fecha" : `NÃO fecha: ${sem.erro}`}`);
  console.log(`Com a raiz da ICP-Brasil: ${com.ok ? "fecha" : `NÃO fecha: ${com.erro}`}`);
  console.log(`Só com a raiz da ICP-Brasil: ${soIcp.ok ? "fecha" : `NÃO fecha: ${soIcp.erro}`}`);
  const { codigo, texto } = veredito({ leitura, sem, com, soIcp });
  console.log(`\n${texto}`);
  return codigo;
}

if (chamadoDireto(process.argv[1])) process.exitCode = await principal();

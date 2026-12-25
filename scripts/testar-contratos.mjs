// ===================================================================
// npm run test:contratos — o programa ANTERIOR contra o banco NOVO
// ===================================================================
//
// POR QUE EXISTE. O banco de todas as empresas atualiza assim que a migration é
// mesclada, sem esperar computador nenhum. Então, por algum tempo, o programa
// anterior roda com o banco novo, e não pode quebrar no balcão, apagar dado que
// não enxerga nem mostrar dado protegido.
//
// O QUE FAZ. Pra cada versão de supabase/contratos/janela.json (as 2 últimas
// liberadas): tira o `src` daquela versão da tag do Git, instala um banco com TODAS
// as migrations deste repositório, sobe a mesma API do Supabase (PostgREST) e roda
// o código de verdade daquela versão por cenários do dia a dia
// (supabase/contratos/programa-anterior.contrato.ts).
//
// A CONTRAPROVA. Um teste que nunca reprova não prova nada. Cada arquivo de
// supabase/contratos/contraprovas/ desfaz uma ponte e diz quais contratos TÊM que
// quebrar (`-- reprova: <versão> <contratos>`). Se não quebrarem, este comando
// reprova.
//
// COMO RODAR: no CI, sozinho. Num Linux com Postgres local, como o test:sql.
//   Endereço do banco: SAKURA_RLS_URL. PostgREST já baixado: POSTGREST=<caminho>.
// Todo banco criado aqui é descartável e é apagado no fim.
// ===================================================================

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONTRATOS = join(RAIZ, "supabase", "contratos");
// Dentro do node_modules: o código da versão anterior acha as dependências
// subindo as pastas, e nada disto entra no Git.
const CACHE = join(RAIZ, "node_modules", ".cache", "contratos");
const URL_ADMIN = process.env.SAKURA_RLS_URL || "postgres://postgres:postgres@127.0.0.1:5432/postgres";
const SEGREDO = "segredo-so-do-teste-de-contrato-32-letras";

// Versão fixada, com a impressão digital: o binário vem de fora.
const POSTGREST = {
  versao: "v12.2.3",
  sha256: "9f71269e61ac3a940281e93ff415760f5957e430e475ba4c3889f3ede7d5527c",
};

function psql(url, ...args) {
  return execFileSync("psql", [url, "-X", "-q", "-v", "ON_ERROR_STOP=1", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function urlDoBanco(nome) {
  const u = new URL(URL_ADMIN);
  u.pathname = `/${nome}`;
  return u.toString();
}

/** O PostgREST: o de POSTGREST, ou baixado do endereço oficial e conferido. */
function acharPostgrest() {
  if (process.env.POSTGREST) return process.env.POSTGREST;
  const programa = join(CACHE, `postgrest-${POSTGREST.versao}`, "postgrest");
  if (existsSync(programa)) return programa;
  const pasta = dirname(programa);
  mkdirSync(pasta, { recursive: true });
  const pacote = join(pasta, "postgrest.tar.xz");
  execFileSync("curl", [
    "-fsSL", "--retry", "3", "-o", pacote,
    `https://github.com/PostgREST/postgrest/releases/download/${POSTGREST.versao}/postgrest-${POSTGREST.versao}-linux-static-x64.tar.xz`,
  ]);
  const digital = createHash("sha256").update(readFileSync(pacote)).digest("hex");
  if (digital !== POSTGREST.sha256) {
    rmSync(pasta, { recursive: true, force: true });
    throw new Error(`O PostgREST baixado não é o esperado (sha256 ${digital}).`);
  }
  execFileSync("tar", ["xf", pacote, "-C", pasta]);
  return programa;
}

/** O `src` daquela versão, tirado da tag. */
function programaDaVersao(versao) {
  const pasta = join(CACHE, `programa-${versao}`);
  if (existsSync(join(pasta, "src"))) return pasta;
  const tag = `v${versao}`;
  if (spawnSync("git", ["-C", RAIZ, "rev-parse", "-q", "--verify", `refs/tags/${tag}`]).status !== 0) {
    execFileSync("git", ["-C", RAIZ, "fetch", "-q", "--depth", "1", "origin", `refs/tags/${tag}:refs/tags/${tag}`]);
  }
  mkdirSync(pasta, { recursive: true });
  const pacote = join(pasta, "src.tar");
  execFileSync("git", ["-C", RAIZ, "archive", "-o", pacote, tag, "src"]);
  execFileSync("tar", ["xf", pacote, "-C", pasta]);
  rmSync(pacote);
  return pasta;
}

const portaLivre = () =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

/** Roda os contratos daquela versão num banco. Devolve o nome dos que quebraram. */
async function rodar({ versao, programa, postgrest, banco, nome }) {
  const porta = await portaLivre();
  const configuracao = join(CACHE, `${nome}.conf`);
  writeFileSync(
    configuracao,
    `db-uri = "${banco}"\ndb-schemas = "public"\ndb-anon-role = "anon"\ndb-pool = 4\njwt-secret = "${SEGREDO}"\n` +
      `server-host = "127.0.0.1"\nserver-port = ${porta}\nlog-level = "crit"\n`,
  );
  const api = spawn(postgrest, [configuracao], { stdio: ["ignore", "ignore", "pipe"] });
  let reclamou = "";
  api.stderr.on("data", (d) => (reclamou += d));
  try {
    const endereco = `http://127.0.0.1:${porta}`;
    for (let i = 0; ; i++) {
      // 200 em `/` só depois de o PostgREST ler o banco inteiro.
      const ok = await fetch(`${endereco}/lojas?limit=1`).then((r) => r.ok, () => false);
      if (ok) break;
      if (i > 150) throw new Error(`O PostgREST não respondeu.\n${reclamou}`);
      await new Promise((r) => setTimeout(r, 200));
    }
    const saida = join(CACHE, `${nome}.json`);
    rmSync(saida, { force: true });
    const texto = await new Promise((resolve) => {
      const v = spawn(
        process.execPath,
        [join(RAIZ, "node_modules", "vitest", "vitest.mjs"), "run", "--config", join(CONTRATOS, "vitest.config.ts"),
          "--reporter=json", `--outputFile=${saida}`],
        {
          cwd: RAIZ,
          env: { ...process.env, CONTRATO_PROGRAMA: programa, CONTRATO_API: endereco, CONTRATO_BANCO: banco,
            CONTRATO_VERSAO: versao, CONTRATO_SEGREDO: SEGREDO },
        },
      );
      let tudo = "";
      v.stdout.on("data", (d) => (tudo += d));
      v.stderr.on("data", (d) => (tudo += d));
      v.on("close", () => resolve(tudo));
    });
    if (!existsSync(saida)) throw new Error(`Os contratos da ${versao} nem começaram.\n${texto}`);
    const casos = JSON.parse(readFileSync(saida, "utf8")).testResults.flatMap((t) => t.assertionResults);
    if (casos.length === 0) throw new Error(`Nenhum contrato rodou na ${versao}.\n${texto}`);
    return {
      total: casos.length,
      quebrados: casos.filter((c) => c.status !== "passed").map((c) => ({ nome: c.title, motivo: (c.failureMessages[0] ?? "").split("\n")[0] })),
    };
  } finally {
    api.kill();
  }
}

/** "-- reprova: 0.9.68 a, b" → { versao, contratos } */
function lerContraprova(arquivo) {
  const texto = readFileSync(join(CONTRATOS, "contraprovas", arquivo), "utf8");
  const casos = [...texto.matchAll(/^-- reprova: (\S+) (.+)$/gm)].map(([, versao, nomes]) => ({
    arquivo, versao, contratos: nomes.split(",").map((n) => n.trim()),
  }));
  if (casos.length === 0) throw new Error(`${arquivo} não diz o que reprova ("-- reprova: <versão> <contratos>").`);
  return casos;
}

mkdirSync(CACHE, { recursive: true });
const { suportadas } = JSON.parse(readFileSync(join(CONTRATOS, "janela.json"), "utf8"));
const criados = [];
const criarBanco = (nome, modelo) => {
  psql(URL_ADMIN, "-c", `drop database if exists ${nome} with (force)`);
  psql(URL_ADMIN, "-c", `create database ${nome}${modelo ? ` template ${modelo}` : ""}`);
  criados.push(nome);
  return urlDoBanco(nome);
};

let falhas = 0;
try {
  const postgrest = acharPostgrest();
  const programas = new Map(suportadas.map((v) => [v, programaDaVersao(v)]));

  const modelo = `sakura_contrato_modelo_${process.pid}`;
  const url = criarBanco(modelo);
  psql(url, "-f", join(RAIZ, "supabase", "scripts", "stub-supabase-local.sql"));
  psql(url, "-f", join(RAIZ, "supabase", "instalacao", "instalacao-completa.sql"));
  psql(url, "-f", join(CONTRATOS, "preparo.sql"));

  const contraprovas = readdirSync(join(CONTRATOS, "contraprovas")).filter((a) => a.endsWith(".sql")).sort().flatMap((arquivo) => {
    const casos = lerContraprova(arquivo).filter((c) => suportadas.includes(c.versao));
    // Sem isto elas sumiriam caladas quando a janela andasse.
    if (casos.length === 0) throw new Error(`${arquivo} só fala de versões fora da janela (${suportadas.join(", ")}). A ponte já pode sair? Atualize ou apague o arquivo de propósito.`);
    return casos;
  });
  if (contraprovas.length === 0) throw new Error("Nenhuma contraprova: não há prova de que os contratos reprovam.");
  const rodadas = [
    ...suportadas.map((versao) => ({ versao })),
    ...contraprovas,
  ].map((r, i) => {
    const nome = `sakura_contrato_${process.pid}_${i}`;
    const banco = criarBanco(nome, modelo);
    if (r.arquivo) psql(banco, "-f", join(CONTRATOS, "contraprovas", r.arquivo));
    return { ...r, nome, banco, postgrest, programa: programas.get(r.versao) };
  });

  // Quatro por vez: cada rodada é um banco e uma API próprios.
  const fila = [...rodadas];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let r = fila.shift(); r; r = fila.shift()) r.resultado = await rodar(r);
  }));

  for (const { versao, arquivo, contratos, resultado } of rodadas) {
    const nomes = resultado.quebrados.map((q) => q.nome).sort();
    if (!arquivo) {
      if (nomes.length === 0) console.log(`✓ ${versao}: os ${resultado.total} contratos passaram com o banco novo.`);
      else {
        falhas += 1;
        console.error(`✗ ${versao}: ${nomes.length} contrato(s) quebraram com o banco novo:`);
        for (const q of resultado.quebrados) console.error(`    ${q.nome}: ${q.motivo}`);
      }
      continue;
    }
    // Exatamente os citados: quebrar tudo (um SQL torto) não é prova de nada.
    const esperados = [...contratos].sort();
    if (nomes.join() === esperados.join()) console.log(`✓ contraprova ${arquivo} (${versao}): reprovou ${nomes.join(", ")}, como devia.`);
    else {
      falhas += 1;
      console.error(`✗ contraprova ${arquivo} (${versao}): devia reprovar só ${esperados.join(", ")}; reprovou ${nomes.join(", ") || "nada"}.`);
    }
  }
} finally {
  for (const nome of criados.reverse()) {
    try {
      psql(URL_ADMIN, "-c", `drop database if exists ${nome} with (force)`);
    } catch {
      // melhor esforço
    }
  }
}
if (falhas > 0) process.exit(1);

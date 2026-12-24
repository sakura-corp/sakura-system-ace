import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HOSTS_HOMOLOGACAO } from "./rodar-homologacao-emissor-proprio.mjs";

// Higiene da auditoria de segurança (dez/2026). Parte de #1369.

const RAIZ = path.resolve(__dirname, "..");
const WORKFLOWS = path.join(RAIZ, ".github/workflows");
const usos = readdirSync(WORKFLOWS)
  .filter((f) => f.endsWith(".yml"))
  .flatMap((f) =>
    readFileSync(path.join(WORKFLOWS, f), "utf8")
      .split("\n")
      .map((linha, i) => ({ arquivo: f, linha: i + 1, texto: linha }))
      .filter((l) => /^\s*-?\s*uses:\s/.test(l.texto)),
  );

// Ações presas por COMMIT (uma tag pode ser movida, um commit não), sempre com
// o comentário da versão. Nenhuma fica por tag: o commit se lê com
// `git ls-remote https://github.com/actions/<ação> 'refs/tags/v*'`.
const AINDA_POR_TAG = new Set<string>();

describe("workflows: ações presas por commit", () => {
  it("encontra os usos de ações", () => {
    expect(usos.length).toBeGreaterThan(10);
  });

  it("toda ação fora da lista pendente usa um commit de 40 caracteres, com o comentário da versão", () => {
    const soltas = usos.filter((u) => {
      const m = u.texto.match(/uses:\s*([^@\s]+)@(\S+)/);
      if (!m) return false;
      const [, acao, ref] = m;
      if (AINDA_POR_TAG.has(acao)) return false;
      return !(/^[0-9a-f]{40}$/.test(ref) && /#\s*v\d/.test(u.texto));
    });
    expect(soltas.map((u) => `${u.arquivo}:${u.linha}`)).toEqual([]);
  });
});

describe("documentos públicos", () => {
  it("não citam a conta pessoal dona do repositório de backups", () => {
    for (const arquivo of ["RESTAURAR-BACKUP.md", "docs/operacao.md"]) {
      expect(readFileSync(path.join(RAIZ, arquivo), "utf8"), arquivo).not.toMatch(/\/ssace-backups/);
    }
  });
});

describe("emissor próprio: nada de produção no app, no script e nos workflows", () => {
  const principal = readFileSync(path.join(RAIZ, "electron/main.ts"), "utf8");

  it("o processo principal só permite os dois hosts de homologação", () => {
    const lista = principal.match(/const HOSTS_SEFAZ_HOMOLOGACAO = new Set\(\[([\s\S]*?)\]\)/)?.[1] ?? "";
    expect([...lista.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([
      "sefin.producaorestrita.nfse.gov.br",
      "homologacao.nfce.fazenda.sp.gov.br",
    ]);
  });

  it("o envio mTLS confere protocolo e host antes de abrir a conexão", () => {
    const envio = principal.slice(principal.indexOf("function enviarMtlsEmissor"));
    const conferencia = envio.indexOf(
      'if (alvo.protocol !== "https:" || !HOSTS_SEFAZ_HOMOLOGACAO.has(alvo.hostname))',
    );
    expect(conferencia).toBeGreaterThan(-1);
    expect(conferencia).toBeLessThan(envio.indexOf("https.request("));
    // A lista não ganha item depois de criada.
    expect(principal).not.toContain("HOSTS_SEFAZ_HOMOLOGACAO.add");
  });

  it("o envio mTLS só aceita a porta padrão e endereço sem usuário ou senha", () => {
    const envio = principal.slice(principal.indexOf("function enviarMtlsEmissor"));
    const conferencia = envio.indexOf("if (alvo.port || alvo.username || alvo.password)");
    expect(conferencia).toBeGreaterThan(-1);
    expect(conferencia).toBeLessThan(envio.indexOf("https.request("));
  });

  it("o script de homologação só conhece hosts de homologação", () => {
    expect(HOSTS_HOMOLOGACAO).toEqual([
      "sefin.producaorestrita.nfse.gov.br",
      "homologacao.nfce.fazenda.sp.gov.br",
      "homologacao.focusnfe.com.br",
    ]);
  });

  it("nenhum workflow publica Edge Function sozinho", () => {
    for (const arquivo of readdirSync(WORKFLOWS)) {
      expect(readFileSync(path.join(WORKFLOWS, arquivo), "utf8"), arquivo).not.toMatch(
        /functions\s+deploy|supabase\/functions\/deploy|\/functions\/deploy/,
      );
    }
  });
});

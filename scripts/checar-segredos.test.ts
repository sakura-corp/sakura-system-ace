// A promessa deste teste em uma frase: chave com formato conhecido NUNCA sai
// escondida, e "cara de senha" NUNCA tranca o trabalho.
//
// As credenciais de mentira são montadas aqui em tempo de execução (pedaço + pedaço),
// de propósito: escritas inteiras no arquivo, o `gitleaks` do CI as acharia, com razão.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  analisarDiff,
  classificarComando,
  // @ts-expect-error — script utilitário em .mjs puro, sem tipos
} from "./checar-segredos.mjs";

const chaveAnthropic = () => "sk-ant-" + "a1b2c3d4e5".repeat(4);
const chaveSupabase = () => "sb_secret_" + "Z9y8X7w6V5".repeat(3);

/** Diff mínimo com uma linha adicionada num arquivo. */
function diffCom(arquivo: string, linha: string) {
  return `diff --git a/${arquivo} b/${arquivo}\n--- a/${arquivo}\n+++ b/${arquivo}\n@@ -0,0 +7 @@\n+${linha}\n`;
}

describe("classificarComando", () => {
  it("reconhece commit e push, inclusive no meio de uma sequência", () => {
    expect(classificarComando("git commit -m x").commit).toBe(true);
    expect(classificarComando("git push -u origin main").push).toBe(true);
    expect(classificarComando("git add . && git commit -m x").adiciona).toBe(true);
    expect(classificarComando("git -C /tmp/repo commit -m x").commit).toBe(true);
    expect(classificarComando("git commit -am x").adiciona).toBe(true);
  });

  // `echo git push` ainda conta como push, de propósito: errar pra esse lado só faz o
  // gatilho olhar o que está pendente; errar pro outro deixaria a chave passar.
  it("não confunde com outros comandos", () => {
    for (const c of ["git status", "git log --grep commit", "git diff --cached", "npm run lint"]) {
      const t = classificarComando(c);
      expect(t.commit || t.push, c).toBe(false);
    }
  });
});

describe("analisarDiff: o que barra", () => {
  it("barra as chaves do projeto e diz o arquivo e a linha, sem repetir a chave", () => {
    const a = analisarDiff(diffCom("src/x.ts", `const k = "${chaveAnthropic()}";`));
    expect(a.barrar).toHaveLength(1);
    expect(a.barrar[0]).toMatchObject({ arquivo: "src/x.ts", linha: 7, regra: "anthropic-chave-api" });
    expect(JSON.stringify(a)).not.toContain(chaveAnthropic());

    expect(analisarDiff(diffCom("a.md", chaveSupabase())).barrar[0].regra).toBe("supabase-chave-secreta");
  });

  it("barra chave privada e arquivo de certificado, mesmo binário", () => {
    expect(analisarDiff(diffCom("k.txt", "-----BEGIN RSA PRIVATE KEY-----")).barrar).toHaveLength(1);
    for (const nome of ["certificado.pfx", "pasta/empresa.P12", "supabase/conexao.json"]) {
      const binario = `diff --git a/${nome} b/${nome}\nnew file mode 100644\nBinary files /dev/null and b/${nome} differ\n`;
      expect(analisarDiff(binario).barrar[0]?.regra, nome).toBe("arquivo-de-certificado");
    }
  });

  it("só olha o que foi ADICIONADO: apagar a chave não barra", () => {
    const removida = `diff --git a/x.ts b/x.ts\n@@ -3 +3,0 @@\n-const k = "${chaveAnthropic()}";\n`;
    expect(analisarDiff(removida).barrar).toHaveLength(0);
  });

  it("respeita as mesmas liberações do .gitleaks.toml", () => {
    expect(analisarDiff(diffCom("package-lock.json", chaveAnthropic())).barrar).toHaveLength(0);
    expect(analisarDiff(diffCom("src/t.ts", `"${chaveAnthropic()}" // naoPodeVazar`)).barrar).toHaveLength(0);
  });
});

describe("analisarDiff: o que só avisa", () => {
  it("avisa de 'senha: abc123' e não barra", () => {
    const a = analisarDiff(diffCom("x.md", "senha: abc123"));
    expect(a.barrar).toHaveLength(0);
    expect(a.avisar).toEqual([{ arquivo: "x.md", linha: 7 }]);
  });

  it("não avisa de código comum nem de valor de exemplo", () => {
    for (const l of ["token: string;", "senha: process.env.SENHA1", 'const csc = "<seu-csc-1>"', "password=${SENHA1}"]) {
      expect(analisarDiff(diffCom("x.ts", l)).avisar, l).toHaveLength(0);
    }
  });
});

describe("o gatilho de ponta a ponta", () => {
  const pastas: string[] = [];
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
  });

  /** Repositório de mentira com um arquivo preparado; roda o gatilho como o Claude roda. */
  function rodar(conteudo: string, comando: string) {
    const pasta = mkdtempSync(join(tmpdir(), "segredos-"));
    pastas.push(pasta);
    const git = (...args: string[]) => spawnSync("git", args, { cwd: pasta });
    git("init", "-q");
    writeFileSync(join(pasta, "arquivo.txt"), conteudo);
    git("add", "arquivo.txt");
    return spawnSync("node", [join(__dirname, "checar-segredos.mjs")], {
      input: JSON.stringify({ tool_name: "Bash", tool_input: { command: comando }, cwd: pasta }),
      encoding: "utf8",
    });
  }

  it("barra (exit 2) o commit com chave no formato sk-ant-...", () => {
    const r = rodar(`${chaveAnthropic()}\n`, "git commit -m teste");
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("BARRADO");
    expect(r.stderr).toContain("arquivo.txt:1");
    expect(r.stderr).not.toContain(chaveAnthropic());
  });

  it("deixa seguir o commit com 'senha: abc123', mas mostra o aviso", () => {
    const r = rodar("senha: abc123\n", "git commit -m teste");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("AVISO");
  });

  it("deixa seguir o que não é commit nem push, e entrada ilegível", () => {
    expect(rodar(`${chaveAnthropic()}\n`, "git status").status).toBe(0);
    const r = spawnSync("node", [join(__dirname, "checar-segredos.mjs")], { input: "lixo", encoding: "utf8" });
    expect(r.status).toBe(0);
  });
});

describe("os ganchos do git (pre-commit e pre-push)", () => {
  const pastas: string[] = [];
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
  });

  const ganchos = join(__dirname, "..", ".githooks");
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
  };

  /** Repositório de mentira com os ganchos DESTE repositório ligados, e um remoto de mentira. */
  function repo() {
    const pasta = mkdtempSync(join(tmpdir(), "ganchos-"));
    pastas.push(pasta);
    const remoto = join(pasta, "remoto.git");
    const local = join(pasta, "local");
    const git = (cwd: string, ...args: string[]) =>
      spawnSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd, env, encoding: "utf8" });
    git(pasta, "init", "-q", "--bare", remoto);
    git(pasta, "init", "-q", local);
    git(local, "config", "core.hooksPath", ganchos);
    git(local, "remote", "add", "origin", remoto);
    return { local, remoto, git };
  }

  it("o commit com chave é barrado e NÃO entra, mesmo sem passar pelo gatilho do Claude", () => {
    const { local, git } = repo();
    writeFileSync(join(local, "a.txt"), `chave = ${chaveAnthropic()}\n`);
    git(local, "add", "a.txt");
    const r = git(local, "commit", "-m", "x");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("BARRADO");
    expect(git(local, "rev-parse", "--verify", "HEAD").status).not.toBe(0); // nenhum commit nasceu
  });

  it("o commit com 'senha: abc123' segue, com aviso", () => {
    const { local, git } = repo();
    writeFileSync(join(local, "a.txt"), "senha: abc123\n");
    git(local, "add", "a.txt");
    const r = git(local, "commit", "-m", "x");
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("AVISO");
  });

  it("o push de um commit que já tem chave é barrado e nada chega no remoto", () => {
    const { local, remoto, git } = repo();
    writeFileSync(join(local, "a.txt"), `chave = ${chaveAnthropic()}\n`);
    git(local, "add", "a.txt");
    expect(git(local, "commit", "--no-verify", "-m", "x").status).toBe(0); // fura o pre-commit de propósito
    const r = git(local, "push", "origin", "HEAD:refs/heads/main");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("BARRADO");
    expect(git(remoto, "show-ref").stdout).toBe(""); // o remoto continua vazio
  });

  // 06/11: trazer a `main` pra uma branch antiga barrava o push por uma linha
  // que já estava no GitHub (a "chave" de mentira dos próprios testes daqui):
  // o gancho olhava `remoto..local`, que inclui os commits da `main` trazidos
  // no merge. O que já está no remoto já saiu; só o que é novo conta.
  it("o push de uma branch que trouxe a main não barra o que a main já tinha", () => {
    const { local, remoto, git } = repo();
    writeFileSync(join(local, "a.txt"), "base\n");
    git(local, "add", "a.txt");
    expect(git(local, "commit", "-m", "base").status).toBe(0);
    expect(git(local, "push", "origin", "HEAD:refs/heads/main").status).toBe(0);
    expect(git(local, "push", "origin", "HEAD:refs/heads/tarefa").status).toBe(0);
    // A main anda com um commit que o verificador estranharia, e já está no remoto.
    writeFileSync(join(local, "teste.txt"), `exemplo = ${chaveAnthropic()}\n`);
    git(local, "add", "teste.txt");
    expect(git(local, "commit", "--no-verify", "-m", "na main").status).toBe(0);
    expect(git(local, "push", "--no-verify", "origin", "HEAD:refs/heads/main").status).toBe(0);
    // A branch da tarefa traz a main e ganha um commit limpo.
    git(local, "checkout", "-q", "-b", "tarefa", "HEAD~1");
    expect(git(local, "fetch", "-q", "origin").status).toBe(0);
    expect(git(local, "merge", "-q", "--no-edit", "origin/main").status).toBe(0);
    writeFileSync(join(local, "b.txt"), "trabalho novo\n");
    git(local, "add", "b.txt");
    expect(git(local, "commit", "-m", "novo").status).toBe(0);
    const r = git(local, "push", "origin", "HEAD:refs/heads/tarefa");
    expect(r.stderr).not.toContain("BARRADO");
    expect(r.status).toBe(0);

    // Mas um commit NOVO com chave, no mesmo caminho, continua barrado.
    writeFileSync(join(local, "c.txt"), `outra = ${chaveSupabase()}\n`);
    git(local, "add", "c.txt");
    expect(git(local, "commit", "--no-verify", "-m", "chave nova").status).toBe(0);
    const r2 = git(local, "push", "origin", "HEAD:refs/heads/tarefa");
    expect(r2.status).not.toBe(0);
    expect(r2.stderr).toContain("BARRADO");
    expect(git(remoto, "rev-parse", "refs/heads/tarefa").stdout.trim()).toBe(
      git(local, "rev-parse", "HEAD~1").stdout.trim(),
    );
  });

  // Merge com conflito: o que veio da main já é público. Só o que a pessoa escreveu
  // na resolução do conflito (e o que é do branch) conta. Mesmo raciocínio do push.
  describe("merge em andamento", () => {
    /** Main com uma "chave" de mentira e um conflito em a.txt; deixa o merge parado, conflito resolvido com `resolucao`. */
    function mergeParado(resolucao: string) {
      const { local, git } = repo();
      writeFileSync(join(local, "a.txt"), "base\n");
      git(local, "add", "a.txt");
      expect(git(local, "commit", "-m", "base").status).toBe(0);
      git(local, "branch", "-M", "main");
      git(local, "checkout", "-q", "-b", "tarefa");
      writeFileSync(join(local, "a.txt"), "do branch\n");
      git(local, "commit", "-qam", "branch");
      git(local, "checkout", "-q", "main");
      writeFileSync(join(local, "a.txt"), "da main\n");
      writeFileSync(join(local, "teste.txt"), `exemplo = ${chaveAnthropic()}\n`);
      git(local, "add", "a.txt", "teste.txt");
      expect(git(local, "commit", "--no-verify", "-m", "main").status).toBe(0);
      git(local, "checkout", "-q", "tarefa");
      expect(git(local, "merge", "main").status).not.toBe(0); // conflito em a.txt
      writeFileSync(join(local, "a.txt"), resolucao);
      git(local, "add", "a.txt");
      return { local, git };
    }

    const gatilho = (local: string) =>
      spawnSync("node", [join(__dirname, "checar-segredos.mjs")], {
        input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "git commit --no-edit" }, cwd: local }),
        encoding: "utf8",
      });

    it("não barra o que a main trouxe (gatilho do Claude e pre-commit)", () => {
      const { local, git } = mergeParado("juntado\n");
      expect(gatilho(local).status).toBe(0);
      const r = git(local, "commit", "--no-edit");
      expect(r.stderr).not.toContain("BARRADO");
      expect(r.status).toBe(0);
    });

    it("continua barrando chave escrita na resolução do conflito", () => {
      const { local, git } = mergeParado(`chave = ${chaveSupabase()}\n`);
      const g = gatilho(local);
      expect(g.status).toBe(2);
      expect(g.stderr).toContain("a.txt:1");
      const r = git(local, "commit", "--no-edit");
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain("BARRADO");
    });
  });

  it("o push de commit limpo passa", () => {
    const { local, remoto, git } = repo();
    writeFileSync(join(local, "a.txt"), "tudo certo\n");
    git(local, "add", "a.txt");
    expect(git(local, "commit", "-m", "x").status).toBe(0);
    expect(git(local, "push", "origin", "HEAD:refs/heads/main").status).toBe(0);
    expect(git(remoto, "show-ref").stdout).toContain("refs/heads/main");
  });
});

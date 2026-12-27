import { fileURLToPath } from "node:url";
import { build, type Rollup } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A guarda do app de celular (#1330), conferida no pacote DE VERDADE: monta o
 * site (sem gravar nada no disco) e olha o que saiu. Ler só os arquivos de
 * `src/celular/` não bastaria: a ponte do Electron entra de carona pelas peças
 * e `lib/` que ele reaproveita.
 */
const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const ENDERECO_DO_ENV = "https://endereco-do-env.invalid";
const CHAVE_DO_ENV = "chave-inventada-que-nao-pode-ir-no-pacote";

let arquivos: (Rollup.OutputChunk | Rollup.OutputAsset)[];

beforeAll(async () => {
  // O vitest roda com NODE_ENV=test; o site publicado é montado em produção.
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VITE_SUPABASE_URL", ENDERECO_DO_ENV);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", CHAVE_DO_ENV);
  const saida = (await build({
    root: RAIZ,
    configFile: `${RAIZ}vite.config.ts`,
    mode: "celular",
    logLevel: "silent",
    // Sem minificar: mais rápido, e o que se procura aqui não muda com isso.
    build: { write: false, minify: false },
  })) as Rollup.RollupOutput;
  arquivos = saida.output;
}, 120_000);

afterAll(() => vi.unstubAllEnvs());

const codigo = () =>
  arquivos.map((a) => (a.type === "chunk" ? a.code : String(a.source))).join("\n");
const modulos = () =>
  arquivos.flatMap((a) => (a.type === "chunk" ? a.moduleIds : [])).map((id) => id.replaceAll("\\", "/"));

describe("o pacote do celular", () => {
  it("é o app de celular, e abre pelo index.html", () => {
    const pagina = arquivos.find((a) => a.fileName === "index.html");
    expect(pagina).toBeDefined();
    expect(modulos().some((id) => id.endsWith("/src/celular/main.tsx"))).toBe(true);
  });

  it("não tem a ponte do Electron nem nada de electron/", () => {
    // `includes`, e não `toContain`: reprovando, ele despejaria o pacote inteiro.
    expect(codigo().includes("sakuraApp")).toBe(false);
    expect(modulos().filter((id) => /\/electron\/|vite-plugin-electron|browser-external/.test(id))).toEqual([]);
  });

  it("não arrasta o programa do PC junto (App, menu lateral, barra da janela)", () => {
    expect(
      modulos().filter((id) => /\/src\/(App|main|components\/(Sidebar|BarraDaJanela))\.tsx$/.test(id)),
    ).toEqual([]);
  });

  it("não leva o endereço nem a chave do .env de quem montou", () => {
    expect(codigo().includes(ENDERECO_DO_ENV)).toBe(false);
    expect(codigo().includes(CHAVE_DO_ENV)).toBe(false);
  });
});

// A ativação fiscal (#376) informa e NUNCA tranca: nenhum passo "não feito"
// pode bloquear cadastro, OS, estoque, caixa ou a própria emissão de nota.
//
// Como provar isso sem banco: a tabela `ativacao_fiscal_passos` e a lib dela
// só podem ser usadas pela tela de Configurações e pela exclusão da loja. Se
// alguém, amanhã, fizer a emissão, a OS ou o caixa consultarem esta lista,
// este teste reprova e obriga a decidir de propósito (e mudar a decisão da
// issue com a Sofia).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = join(__dirname, "..", "..");
// As migrations entram também: um gatilho ou função no banco que consultasse
// a lista pra barrar a emissão seria a mesma trava, só que escondida.
const PASTAS = ["src", "electron", "supabase/functions", "supabase/migrations"];

// Quem pode falar da tabela ou da lib da ativação fiscal.
const PERMITIDOS = new Set([
  "src/lib/ativacaoFiscal.ts",
  "src/lib/ativacaoFiscal.test.ts",
  "src/lib/ativacaoFiscal.naoTranca.test.ts",
  "src/lib/errors.ts",
  "src/lib/errors.test.ts",
  "src/schemas/ativacaoFiscal.ts",
  "src/schemas/ativacaoFiscal.test.ts",
  "src/pages/configuracoes/AtivacaoFiscalSection.tsx",
  "src/pages/configuracoes/AtivacaoFiscalSection.test.tsx",
  "src/pages/configuracoes/ConfiguracoesPage.tsx",
  "src/pages/configuracoes/ConfiguracoesPage.trocaLoja.test.tsx",
  "supabase/migrations/0098_ativacao_fiscal.sql",
  // A exclusão da loja (função excluir_loja, #1418): só apaga os passos.
  "supabase/migrations/0109_excluir_loja_so_dono.sql",
]);

// O que denuncia uso: o nome da tabela, ou importar a lib/o schema.
const SINAIS = [/ativacao_fiscal_passos/, /from\s+["'][^"']*ativacaoFiscal["']/];

function arquivosDe(pasta: string): string[] {
  let entradas: string[];
  try {
    entradas = readdirSync(pasta);
  } catch {
    return [];
  }
  return entradas.flatMap((nome) => {
    if (nome === "node_modules" || nome.startsWith(".")) return [];
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivosDe(caminho);
    return /\.(ts|tsx|js|mjs|cjs|sql)$/.test(nome) ? [caminho] : [];
  });
}

export function quemUsaAtivacaoFiscal(arquivos: { caminho: string; texto: string }[]) {
  return arquivos
    .filter(({ caminho }) => !PERMITIDOS.has(caminho))
    .filter(({ texto }) => SINAIS.some((s) => s.test(texto)))
    .map(({ caminho }) => caminho);
}

describe("ativação fiscal não tranca nada (#376)", () => {
  it("só a tela de Configurações e a exclusão da loja usam a lista de passos", () => {
    const arquivos = PASTAS.flatMap((p) => arquivosDe(join(RAIZ, p))).map((caminho) => ({
      caminho: relative(RAIZ, caminho).split(sep).join("/"),
      texto: readFileSync(caminho, "utf8"),
    }));
    expect(arquivos.length).toBeGreaterThan(100);
    expect(quemUsaAtivacaoFiscal(arquivos)).toEqual([]);
  });

  it("o detector pega quem consulta a tabela ou importa a lib (prova de que ele funciona)", () => {
    expect(
      quemUsaAtivacaoFiscal([
        { caminho: "src/lib/focusNfe.ts", texto: 'supabase.from("ativacao_fiscal_passos")' },
        { caminho: "src/pages/os/OsPage.tsx", texto: 'import { x } from "@/lib/ativacaoFiscal";' },
        { caminho: "src/lib/caixa.ts", texto: "nada a ver" },
      ]),
    ).toEqual(["src/lib/focusNfe.ts", "src/pages/os/OsPage.tsx"]);
  });
});

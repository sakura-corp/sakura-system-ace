import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Ninguém pede TODAS as colunas dos itens da OS sem estar na lista abaixo.
 *
 * Por quê: `ordens_servico_itens.custo_unitario` vai sair da leitura comum
 * (Leva 9, onda 0, item 0.12): quem não tem "Ver custo e lucro" não pode
 * lê-lo, e um `select *` num item passa a FALHAR pra essa pessoa. Antes de
 * mexer no banco, o programa precisa pedir as colunas pelo nome em todo
 * lugar. Hoje só sobra um `(*)` (a lista de OS, `lib/ordensServico.ts`); este
 * teste trava o segundo, pra a conta da 0.12 não crescer enquanto a migration
 * espera na fila.
 *
 * Pega: `ordens_servico_itens(*)` embutido em outro select, e
 * `.from("ordens_servico_itens").select()` ou `.select("*")`.
 * Limite conhecido: não pega o `.select()` que vem depois de um
 * `insert`/`update` (devolve a linha inteira) nem o `*` montado em variável.
 * Pode-se tirar uma exceção da lista quando o `(*)` for trocado por colunas;
 * acrescentar uma exige o motivo escrito.
 */
const PEDEM_TUDO_DE_PROPOSITO: Record<string, { quantas: number; motivo: string }> = {
  "src/lib/ordensServico.ts": {
    quantas: 1,
    motivo: "a lista de OS traz os itens inteiros (a edição de peça avulsa mostra o custo); sai na 0.12",
  },
};

const EMBUTIDO = /ordens_servico_itens\s*(?:![A-Za-z_]+)?\s*\(\s*\*/g;
const DO_FROM = /from\(\s*["'`]ordens_servico_itens["'`]\s*\)\s*\.select\(\s*(?:["'`]\s*\*\s*["'`])?\s*\)/g;

function quantosPedemTudo(texto: string): number {
  return (texto.match(EMBUTIDO) ?? []).length + (texto.match(DO_FROM) ?? []).length;
}

function arquivos(pasta: string, prefixo: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((entrada) => {
    const relativo = `${prefixo}/${entrada.name}`;
    if (entrada.isDirectory()) return arquivos(join(pasta, entrada.name), relativo);
    if (!/\.tsx?$/.test(entrada.name) || /\.test\.tsx?$/.test(entrada.name)) return [];
    return [relativo];
  });
}

describe("quem pede todas as colunas de ordens_servico_itens", () => {
  it("reconhece os dois jeitos de pedir tudo", () => {
    expect(quantosPedemTudo('"itens:ordens_servico_itens(*)"')).toBe(1);
    expect(quantosPedemTudo('x(*), itens:ordens_servico_itens ( * )')).toBe(1);
    expect(quantosPedemTudo('supabase.from("ordens_servico_itens").select()')).toBe(1);
    expect(quantosPedemTudo('supabase.from("ordens_servico_itens").select("*")')).toBe(1);
  });

  it("não confunde com quem lista as colunas", () => {
    expect(
      quantosPedemTudo('"itens:ordens_servico_itens(id, tipo, quantidade, preco_unitario, desconto)"'),
    ).toBe(0);
    expect(quantosPedemTudo('supabase.from("ordens_servico_itens").select("id, tipo")')).toBe(0);
    expect(quantosPedemTudo('supabase.from("ordens_servico_itens").insert(x)')).toBe(0);
  });

  it("só a lista da exceção pede tudo no código do programa (a demonstração fica de fora)", () => {
    const achados: Record<string, number> = {};
    for (const arquivo of arquivos("src", "src")) {
      if (arquivo.startsWith("src/demo/")) continue;
      const quantas = quantosPedemTudo(readFileSync(arquivo, "utf8"));
      if (quantas > 0) achados[arquivo] = quantas;
    }
    const esperado = Object.fromEntries(
      Object.entries(PEDEM_TUDO_DE_PROPOSITO).map(([arquivo, { quantas }]) => [arquivo, quantas]),
    );
    expect(achados).toEqual(esperado);
  });
});

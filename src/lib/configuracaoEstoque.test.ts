/**
 * Testes da leitura e gravação dos ajustes do estoquista (#1111).
 * Portas: as 5 funções de `configuracaoEstoque.ts`, com um banco de mentira.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const chamadas: { tabela: string; metodo: string; args: unknown[] }[] = [];
let resposta: { data: unknown; error: unknown } = { data: null, error: null };
vi.mock("./supabase", () => ({
  supabase: {
    from(tabela: string) {
      const construtor: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "order"]) {
        construtor[metodo] = (...args: unknown[]) => {
          chamadas.push({ tabela, metodo, args });
          return construtor;
        };
      }
      for (const metodo of ["maybeSingle", "range", "upsert"]) {
        construtor[metodo] = (...args: unknown[]) => {
          chamadas.push({ tabela, metodo, args });
          return Promise.resolve(resposta);
        };
      }
      return construtor;
    },
  },
}));

const lib = await import("./configuracaoEstoque");

beforeEach(() => {
  chamadas.length = 0;
  resposta = { data: null, error: null };
});

describe("carregarConfiguracaoDaLoja", () => {
  it("loja que nunca mexeu: null (vale o padrão)", async () => {
    expect(await lib.carregarConfiguracaoDaLoja("loja-1")).toBeNull();
    expect(chamadas).toContainEqual({ tabela: "estoque_config_loja", metodo: "eq", args: ["loja_id", "loja-1"] });
  });

  it("lê os números (mesmo que cheguem como texto) e mantém o vazio como null", async () => {
    resposta = {
      data: {
        loja_id: "loja-1",
        prazo_padrao_dias: 3,
        dias_entre_compras: "30",
        folga_a: 0,
        folga_b: null,
        folga_c: null,
        semanas_historico: 8,
        dias_parado: null,
        meses_sobrando: 4,
        alta_preco_percentual: null,
      },
      error: null,
    };
    expect(await lib.carregarConfiguracaoDaLoja("loja-1")).toEqual({
      loja_id: "loja-1",
      prazo_padrao_dias: 3,
      dias_entre_compras: 30,
      folga_a: 0,
      folga_b: null,
      folga_c: null,
      semanas_historico: 8,
      dias_parado: null,
      meses_sobrando: 4,
      alta_preco_percentual: null,
    });
  });

  it("erro do banco sobe (a tela mostra com mensagemDeErro)", async () => {
    resposta = { data: null, error: { message: "permission denied" } };
    await expect(lib.carregarConfiguracaoDaLoja("loja-1")).rejects.toEqual({ message: "permission denied" });
  });
});

describe("salvarConfiguracaoDaLoja", () => {
  it("grava por loja (upsert na loja_id), com a loja e os campos", async () => {
    const campos = {
      prazo_padrao_dias: null,
      dias_entre_compras: 30,
      folga_a: null,
      folga_b: null,
      folga_c: null,
      semanas_historico: null,
      dias_parado: null,
      meses_sobrando: null,
      alta_preco_percentual: null,
    };
    await lib.salvarConfiguracaoDaLoja("loja-1", campos);
    const upsert = chamadas.find((c) => c.metodo === "upsert");
    expect(upsert?.tabela).toBe("estoque_config_loja");
    expect(upsert?.args[0]).toMatchObject({ ...campos, loja_id: "loja-1" });
    expect(upsert?.args[1]).toEqual({ onConflict: "loja_id" });
  });

  it("erro do banco sobe", async () => {
    resposta = { data: null, error: { message: "falhou" } };
    await expect(lib.salvarConfiguracaoDaLoja("loja-1", {} as never)).rejects.toEqual({ message: "falhou" });
  });
});

describe("carregarReposicoesDaLoja / carregarReposicaoDaPeca / salvarReposicaoDaPeca", () => {
  it("lê os ajustes da loja por peça, com numeric (texto) virando número", async () => {
    resposta = {
      data: [
        { peca_id: "p1", loja_id: "loja-1", multiplo: "12.00", nao_repor: false, maximo: null, minimo: "3.50" },
        { peca_id: "p2", loja_id: "loja-1", multiplo: null, nao_repor: true, maximo: "8.00", minimo: null },
      ],
      error: null,
    };
    const mapa = await lib.carregarReposicoesDaLoja("loja-1");
    expect(mapa).toEqual(
      new Map([
        ["p1", { peca_id: "p1", loja_id: "loja-1", multiplo: 12, nao_repor: false, maximo: null, minimo: 3.5 }],
        ["p2", { peca_id: "p2", loja_id: "loja-1", multiplo: null, nao_repor: true, maximo: 8, minimo: null }],
      ]),
    );
    expect(chamadas).toContainEqual({ tabela: "pecas_reposicao_loja", metodo: "eq", args: ["loja_id", "loja-1"] });
    expect(chamadas.some((c) => c.metodo === "range")).toBe(true);
  });

  it("o ajuste de uma peça: filtra peça e loja; sem linha, null", async () => {
    expect(await lib.carregarReposicaoDaPeca("p1", "loja-1")).toBeNull();
    expect(chamadas).toContainEqual({ tabela: "pecas_reposicao_loja", metodo: "eq", args: ["peca_id", "p1"] });
    expect(chamadas).toContainEqual({ tabela: "pecas_reposicao_loja", metodo: "eq", args: ["loja_id", "loja-1"] });
    resposta = {
      data: { peca_id: "p1", loja_id: "loja-1", multiplo: "0.50", nao_repor: false, maximo: null, minimo: null },
      error: null,
    };
    expect(await lib.carregarReposicaoDaPeca("p1", "loja-1")).toMatchObject({ multiplo: 0.5 });
  });

  it("grava o ajuste por peça + loja", async () => {
    const r = { peca_id: "p1", loja_id: "loja-1", multiplo: 12, nao_repor: true, maximo: 20, minimo: null };
    await lib.salvarReposicaoDaPeca(r);
    const upsert = chamadas.find((c) => c.metodo === "upsert");
    expect(upsert?.tabela).toBe("pecas_reposicao_loja");
    expect(upsert?.args[0]).toMatchObject(r);
    expect(upsert?.args[1]).toEqual({ onConflict: "peca_id,loja_id" });
  });

  it("erro do banco sobe", async () => {
    resposta = { data: null, error: { message: "falhou" } };
    await expect(lib.carregarReposicoesDaLoja("loja-1")).rejects.toEqual({ message: "falhou" });
    await expect(lib.salvarReposicaoDaPeca({} as never)).rejects.toEqual({ message: "falhou" });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

// #376: ler e salvar os passos da ativação fiscal da loja e contar as peças
// sem dados fiscais. O supabase é de mentira: cada consulta guarda os passos
// que a lib pediu e devolve o que o teste mandar.

type Passo = [string, ...unknown[]];
interface Consulta {
  tabela: string;
  passos: Passo[];
}
const consultas: Consulta[] = [];
let resposta: (c: Consulta) => { data?: unknown; count?: number | null; error: unknown } = () => ({
  data: [],
  error: null,
});

vi.mock("./supabase", () => ({
  supabase: {
    from: (tabela: string) => {
      const c: Consulta = { tabela, passos: [] };
      consultas.push(c);
      const q: Record<string, unknown> = {};
      for (const nome of ["select", "eq", "or", "upsert"]) {
        q[nome] = (...args: unknown[]) => {
          c.passos.push([nome, ...args]);
          return q;
        };
      }
      q.then = (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) =>
        Promise.resolve(resposta(c)).then(ok, erro);
      return q;
    },
  },
}));

const { buscarPassosAtivacao, salvarPassoAtivacao, contarPecasSemDadosFiscais } = await import("./ativacaoFiscal");

const passos = (c: Consulta | undefined, nome: string) => c?.passos.filter((p) => p[0] === nome) ?? [];

beforeEach(() => {
  consultas.length = 0;
  resposta = () => ({ data: [], error: null });
});

describe("buscarPassosAtivacao", () => {
  it("lê só a loja pedida, com o nome de quem mudou", async () => {
    await buscarPassosAtivacao("loja-1");
    const c = consultas[0];
    expect(c.tabela).toBe("ativacao_fiscal_passos");
    expect(passos(c, "eq")).toEqual([["eq", "loja_id", "loja-1"]]);
    const colunas = String(passos(c, "select")[0][1]);
    expect(colunas).toContain("operador:operadores(nome)");
    expect(colunas).toContain("mudado_por");
  });

  it("tabela vazia: os 13 passos iniciais", async () => {
    const r = await buscarPassosAtivacao("loja-1");
    expect(r).toHaveLength(13);
    expect(r.filter((p) => p.situacao === "nao_se_aplica")).toHaveLength(3);
  });

  it("junta a linha do banco e o nome de quem mudou", async () => {
    resposta = () => ({
      data: [
        {
          loja_id: "loja-1",
          passo: "documentos_emissor",
          situacao: "feito",
          responsavel: "sakura",
          observacao: "ok",
          mudado_em: "2026-12-01T10:00:00Z",
          mudado_por: "op-1",
          operador: { nome: "Ana" },
        },
      ],
      error: null,
    });
    const r = await buscarPassosAtivacao("loja-1");
    expect(r[0]).toMatchObject({ situacao: "feito", responsavel: "sakura", mudadoPorNome: "Ana", mudadoEm: "2026-12-01T10:00:00Z" });
  });

  it("o erro do banco sobe", async () => {
    const erro = { message: "falhou" };
    resposta = () => ({ data: null, error: erro });
    await expect(buscarPassosAtivacao("loja-1")).rejects.toBe(erro);
  });
});

describe("salvarPassoAtivacao", () => {
  it("manda os campos certos e o onConflict, sem mudado_em nem mudado_por", async () => {
    await salvarPassoAtivacao("loja-1", "csc_token", { situacao: "feito", responsavel: "loja", observacao: null });
    const c = consultas[0];
    expect(c.tabela).toBe("ativacao_fiscal_passos");
    const [, linha, opcoes] = passos(c, "upsert")[0];
    expect(linha).toEqual({
      loja_id: "loja-1",
      passo: "csc_token",
      situacao: "feito",
      responsavel: "loja",
      observacao: null,
    });
    expect(opcoes).toEqual({ onConflict: "loja_id,passo" });
  });

  it("o erro do banco sobe", async () => {
    const erro = { message: "barrou" };
    resposta = () => ({ error: erro });
    await expect(
      salvarPassoAtivacao("loja-1", "csc_token", { situacao: "feito", responsavel: null, observacao: null }),
    ).rejects.toBe(erro);
  });
});

describe("contarPecasSemDadosFiscais", () => {
  it("conta só peças ativas com NCM, CFOP ou CST/CSOSN faltando", async () => {
    resposta = () => ({ count: 7, error: null });
    expect(await contarPecasSemDadosFiscais()).toBe(7);
    const c = consultas[0];
    expect(c.tabela).toBe("pecas");
    expect(passos(c, "select")[0].slice(1)).toEqual(["id", { count: "exact", head: true }]);
    expect(passos(c, "eq")).toEqual([["eq", "ativo", true]]);
    const filtro = String(passos(c, "or")[0][1]);
    for (const col of ["ncm", "cfop_padrao", "cst_ou_csosn"]) {
      expect(filtro).toContain(`${col}.is.null`);
      expect(filtro).toContain(`${col}.eq.`);
    }
  });

  it("sem contagem devolve zero; erro sobe", async () => {
    resposta = () => ({ count: null, error: null });
    expect(await contarPecasSemDadosFiscais()).toBe(0);
    const erro = { message: "x" };
    resposta = () => ({ error: erro });
    await expect(contarPecasSemDadosFiscais()).rejects.toBe(erro);
  });
});

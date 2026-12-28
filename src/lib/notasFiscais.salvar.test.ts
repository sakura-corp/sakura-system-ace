// Salvar a nota autorizada (lib/notasFiscais.ts → salvarArquivoEmitido).
// O caminho da Focus NFe: o XML é baixado do porteiro dela. O caminho do
// emissor próprio: o XML já vem na resposta (xmlAutorizado) e não há nada
// para baixar — sem ele, a nota autorizada não seria registrada (o modal
// caía no "Conferir de novo" para sempre). Valores fictícios.
import { beforeEach, describe, expect, it, vi } from "vitest";

const uploads: { caminho: string; conteudo: Blob; opcoes: unknown }[] = [];
const removidos: string[][] = [];
const inserts: Record<string, unknown>[] = [];
let erroNoInsert: { message: string } | null = null;
let erroNaConsulta: { message: string } | null = null;
const consultas: string[] = [];
const baixarChamadas: { lojaId: string; tipo: string; ref: string; arquivo: string }[] = [];

vi.mock("./supabase", () => ({
  supabase: {
    from: (tabela: string) => ({
      insert: async (linha: Record<string, unknown>) => {
        if (tabela === "notas_fiscais_arquivos") inserts.push(linha);
        return { error: erroNoInsert };
      },
      select: () => {
        consultas.push(tabela);
        const filtros: Record<string, unknown> = {};
        const consulta = {
          eq: (coluna: string, valor: unknown) => {
            filtros[coluna] = valor;
            return consulta;
          },
          limit: async () => ({
            data: inserts.filter((l) => Object.entries(filtros).every(([c, v]) => l[c] === v)),
            error: erroNaConsulta,
          }),
        };
        return consulta;
      },
    }),
    storage: {
      from: () => ({
        upload: async (caminho: string, conteudo: Blob, opcoes: unknown) => {
          uploads.push({ caminho, conteudo, opcoes });
          return { error: null };
        },
        remove: async (caminhos: string[]) => {
          removidos.push(caminhos);
          return { error: null };
        },
      }),
    },
  },
}));

vi.mock("./focusNfe", async (importOriginal) => {
  const original = await importOriginal<typeof import("./focusNfe")>();
  return {
    ...original,
    baixarArquivoNota: async (lojaId: string, tipo: string, ref: string, arquivo: string) => {
      baixarChamadas.push({ lojaId, tipo, ref, arquivo });
      return new Blob(["<xml>da-focus</xml>"], { type: "application/xml" });
    },
  };
});

const { salvarArquivoEmitido } = await import("./notasFiscais");

const RESPOSTA_PROPRIA = {
  status: "autorizado",
  numero: "10",
  ref: "os18-nfsen-proprio-1700000000000",
  chave_nfe: "35261212345678000195650000000001230000000123456789",
  xmlAutorizado: "<NFSe>autorizada</NFSe>",
};

beforeEach(() => {
  uploads.length = 0;
  removidos.length = 0;
  inserts.length = 0;
  baixarChamadas.length = 0;
  erroNoInsert = null;
  erroNaConsulta = null;
  consultas.length = 0;
});

// A janela fechada no meio do envio e a reaberta chegam as duas aqui.
describe("salvarArquivoEmitido — a mesma nota própria duas vezes", () => {
  const propria = {
    tipo: "nfse" as const, resposta: RESPOSTA_PROPRIA, ordemServicoId: "os-18", operadorId: "op-1", lojaId: "loja-1",
    valores: null, xml: RESPOSTA_PROPRIA.xmlAutorizado,
  };

  it("uma depois da outra, ou ao mesmo tempo: uma linha e um arquivo só", async () => {
    await Promise.all([salvarArquivoEmitido(propria), salvarArquivoEmitido(propria)]);
    await salvarArquivoEmitido(propria);
    expect(inserts).toHaveLength(1);
    expect(uploads).toHaveLength(1);
  });

  it("outra nota, ou a mesma referência em outra loja, é registrada", async () => {
    await salvarArquivoEmitido(propria);
    await salvarArquivoEmitido({ ...propria, lojaId: "loja-2" });
    await salvarArquivoEmitido({ ...propria, resposta: { ...RESPOSTA_PROPRIA, ref: "os18-nfsen-proprio-2" } });
    expect(inserts).toHaveLength(3);
  });

  it("não deu pra conferir: erro, sem gravar nada, e tentar de novo funciona", async () => {
    erroNaConsulta = { message: "caiu" };
    await expect(salvarArquivoEmitido(propria)).rejects.toMatchObject({ message: "caiu" });
    expect(uploads).toHaveLength(0);
    erroNaConsulta = null;
    await salvarArquivoEmitido(propria);
    expect(inserts).toHaveLength(1);
  });

  it("o caminho da Focus não muda: nenhuma consulta a mais", async () => {
    await salvarArquivoEmitido({
      ...propria, xml: undefined,
      resposta: { status: "autorizado", numero: "1", ref: "os18-nfsen-1", caminho_xml_nota_fiscal: "/x.xml" },
    });
    expect(consultas).toEqual([]);
    expect(inserts).toHaveLength(1);
  });
});

describe("salvarArquivoEmitido — emissor próprio (o XML já vem na resposta)", () => {
  it("com o XML na resposta, guarda sem baixar nada do porteiro", async () => {
    await salvarArquivoEmitido({
      tipo: "nfse",
      resposta: RESPOSTA_PROPRIA,
      ordemServicoId: "os-18",
      operadorId: "op-1",
      lojaId: "loja-1",
      valores: null,
      xml: RESPOSTA_PROPRIA.xmlAutorizado,
    });
    expect(baixarChamadas).toEqual([]);
    expect(uploads).toHaveLength(1);
    expect(uploads[0].caminho).toMatch(/^nfse\/\d{4}-\d{2}\/[^/]+\.xml$/);
    await expect(uploads[0].conteudo.text()).resolves.toBe("<NFSe>autorizada</NFSe>");
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({
      tipo: "nfse",
      origem: "automatica",
      numero: "10",
      chave_acesso: RESPOSTA_PROPRIA.chave_nfe,
      status: "autorizado",
      focus_nfe_ref: RESPOSTA_PROPRIA.ref,
    });
    expect(inserts[0].storage_path).toBe(uploads[0].caminho);
  });

  it("sem XML e sem caminho da Focus, recusa sem subir nada", async () => {
    await expect(
      salvarArquivoEmitido({
        tipo: "nfse",
        resposta: { status: "autorizado", ref: "os18-nfsen-proprio-1700000000000" },
        ordemServicoId: "os-18",
        operadorId: "op-1",
        lojaId: "loja-1",
      }),
    ).rejects.toThrow(/não veio o XML para guardar/);
    expect(uploads).toEqual([]);
    expect(baixarChamadas).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it("caminho da Focus sem XML: baixa do porteiro como sempre", async () => {
    await salvarArquivoEmitido({
      tipo: "nfe",
      resposta: {
        status: "autorizado",
        numero: "10",
        ref: "ref-focus-1",
        caminho_xml_nota_fiscal: "/x.xml",
      },
      ordemServicoId: "os-18",
      operadorId: "op-1",
      lojaId: "loja-1",
    });
    expect(baixarChamadas).toEqual([
      { lojaId: "loja-1", tipo: "nfce", ref: "ref-focus-1", arquivo: "xml" },
    ]);
    expect(uploads).toHaveLength(1);
    await expect(uploads[0].conteudo.text()).resolves.toBe("<xml>da-focus</xml>");
  });

  it("se o registro não entrar, apaga o arquivo que subiu (mesmo no caminho próprio)", async () => {
    erroNoInsert = { message: "banco fora do ar" };
    await expect(
      salvarArquivoEmitido({
        tipo: "nfse",
        resposta: RESPOSTA_PROPRIA,
        ordemServicoId: "os-18",
        operadorId: "op-1",
        lojaId: "loja-1",
        xml: RESPOSTA_PROPRIA.xmlAutorizado,
      }),
    ).rejects.toThrow("banco fora do ar");
    expect(uploads).toHaveLength(1);
    expect(removidos).toEqual([[uploads[0].caminho]]);
  });
});

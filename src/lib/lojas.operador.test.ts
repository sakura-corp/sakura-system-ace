/**
 * Tarefa #1244: um administrador editado em Configurações → Operadores ficou
 * sem nenhuma loja (lista de operadores vazia, sem cadastrar cliente). A troca
 * das lojas apagava tudo antes de gravar as novas: com a lista vazia, ou com a
 * gravação nova falhando, o operador ficava trancado fora.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Vinculo = { operador_id: string; loja_id: string };

const banco = vi.hoisted(() => ({
  vinculos: [] as Vinculo[],
  insercaoFalha: false,
}));

vi.mock("./supabase", () => {
  const tabela = () => ({
    select: () => ({
      eq: async (_campo: string, operadorId: string) => ({
        data: banco.vinculos
          .filter((v) => v.operador_id === operadorId)
          .map((v) => ({ loja_id: v.loja_id })),
        error: null,
      }),
    }),
    insert: async (linhas: Vinculo[]) => {
      if (banco.insercaoFalha) return { error: { message: "falhou a gravação" } };
      banco.vinculos.push(...linhas);
      return { error: null };
    },
    delete: () => {
      const filtros: Array<(v: Vinculo) => boolean> = [];
      const consulta = {
        eq: (campo: keyof Vinculo, valor: string) => {
          filtros.push((v) => v[campo] === valor);
          return consulta;
        },
        in: (campo: keyof Vinculo, valores: string[]) => {
          filtros.push((v) => valores.includes(v[campo]));
          return consulta;
        },
        // O `.select()` devolve as linhas apagadas, como o PostgREST; a RLS barra calada (zero).
        select: () => ({
          then: (resolver: (r: { data: { loja_id: string }[]; error: null }) => void) => {
            if ((banco as { exclusaoBarrada?: boolean }).exclusaoBarrada) {
              resolver({ data: [], error: null });
              return;
            }
            const apagadas = banco.vinculos.filter((v) => filtros.every((f) => f(v)));
            banco.vinculos = banco.vinculos.filter((v) => !filtros.every((f) => f(v)));
            resolver({ data: apagadas.map((v) => ({ loja_id: v.loja_id })), error: null });
          },
        }),
        then: (resolver: (r: { error: null }) => void) => {
          banco.vinculos = banco.vinculos.filter((v) => !filtros.every((f) => f(v)));
          resolver({ error: null });
        },
      };
      return consulta;
    },
  });
  return { supabase: { from: () => tabela() } };
});

const { definirLojasDoOperador } = await import("./lojas");

const lojasDe = (operadorId: string) =>
  banco.vinculos
    .filter((v) => v.operador_id === operadorId)
    .map((v) => v.loja_id)
    .sort();

beforeEach(() => {
  banco.vinculos = [
    { operador_id: "op-1", loja_id: "loja-a" },
    { operador_id: "op-1", loja_id: "loja-b" },
    { operador_id: "op-2", loja_id: "loja-a" },
  ];
  banco.insercaoFalha = false;
  (banco as { exclusaoBarrada?: boolean }).exclusaoBarrada = false;
});

describe("definirLojasDoOperador", () => {
  it("recusa a lista de lojas vazia e o operador continua com as lojas que tinha", async () => {
    await expect(definirLojasDoOperador("op-1", [])).rejects.toThrow(/pelo menos uma loja/);
    expect(lojasDe("op-1")).toEqual(["loja-a", "loja-b"]);
  });

  it("se a gravação das lojas novas falha, as antigas continuam", async () => {
    banco.insercaoFalha = true;
    await expect(definirLojasDoOperador("op-1", ["loja-c"])).rejects.toBeTruthy();
    expect(lojasDe("op-1")).toEqual(["loja-a", "loja-b"]);
  });

  it("troca as lojas: grava as novas, tira as que saíram e não mexe em outro operador", async () => {
    await definirLojasDoOperador("op-1", ["loja-b", "loja-c"]);
    expect(lojasDe("op-1")).toEqual(["loja-b", "loja-c"]);
    expect(lojasDe("op-2")).toEqual(["loja-a"]);
  });

  it("não grava de novo uma loja que o operador já tinha", async () => {
    await definirLojasDoOperador("op-1", ["loja-a", "loja-b"]);
    expect(banco.vinculos.filter((v) => v.operador_id === "op-1")).toHaveLength(2);
  });

  // 0112 (#1395): a recusa também vem de "o vínculo de admin só o dono apaga" e
  // de "o único admin não sai da loja", então a frase tem que dizer os três casos.
  it("se a RLS barra calada a saída de uma loja (zero linhas), dá erro em vez de dizer que salvou", async () => {
    (banco as { exclusaoBarrada?: boolean }).exclusaoBarrada = true;
    await expect(definirLojasDoOperador("op-1", ["loja-b"])).rejects.toThrow(
      "Não deu pra tirar este operador da loja. Só quem administra a loja tira alguém dela, " +
        "só o dono tira um administrador, e o único administrador de uma loja não sai dela.",
    );
  });
});

import { describe, expect, it } from "vitest";
import { conferirQuemChama, type Ambiente } from "./porteiro";

// O porteiro da leitura de nota por IA, com um `fetch` de mentira no lugar do
// Supabase. O que importa aqui: quem NÃO é operador ativo com o módulo (a
// chave `anon` pública, um inativo, quem não tem Estoque) é barrado ANTES de
// a função chegar na Anthropic.

const SB = "https://projeto.supabase.co";

function ambiente(rpc: () => Response | Promise<Response>, env: Record<string, string> = {}) {
  const chamadas: { url: string; auth: string | null; corpo: string }[] = [];
  const amb: Ambiente = {
    env: (nome) => ({ SUPABASE_URL: SB, SUPABASE_ANON_KEY: "anon", ...env })[nome],
    fetch: (async (url: string, init?: RequestInit) => {
      chamadas.push({
        url: String(url),
        auth: new Headers(init?.headers).get("Authorization"),
        corpo: String(init?.body ?? ""),
      });
      return rpc();
    }) as typeof fetch,
  };
  return { amb, chamadas };
}

const pedido = (auth?: string) =>
  new Request("https://x/functions/v1/ler-notas-fiscais", {
    method: "POST",
    headers: auth ? { Authorization: auth } : {},
    body: "{}",
  });

describe("conferirQuemChama", () => {
  it("deixa passar o operador ativo com o módulo Estoque", async () => {
    const { amb, chamadas } = ambiente(() => Response.json(true));
    expect(await conferirQuemChama(pedido("Bearer jwt-do-operador"), amb)).toBeNull();
    expect(chamadas[0].url).toBe(`${SB}/rest/v1/rpc/operador_tem_permissao`);
    expect(chamadas[0].auth).toBe("Bearer jwt-do-operador"); // como o operador, não como servidor
    expect(JSON.parse(chamadas[0].corpo)).toEqual({ modulo: "estoque" });
  });

  it("barra a chave anon pública (o banco responde falso: sem operador)", async () => {
    const { amb } = ambiente(() => Response.json(false));
    const r = await conferirQuemChama(pedido("Bearer chave-anon-publica"), amb);
    expect(r?.status).toBe(403);
  });

  it("barra operador inativo ou sem o módulo (falso)", async () => {
    const { amb } = ambiente(() => Response.json(false));
    expect((await conferirQuemChama(pedido("Bearer jwt"), amb))?.status).toBe(403);
  });

  it("barra pedido sem Authorization, sem nem perguntar ao banco", async () => {
    const { amb, chamadas } = ambiente(() => Response.json(true));
    expect((await conferirQuemChama(pedido(), amb))?.status).toBe(401);
    expect(chamadas).toHaveLength(0);
  });

  it("JWT vencido (401 do banco) vira 401", async () => {
    const { amb } = ambiente(() => new Response("{}", { status: 401 }));
    expect((await conferirQuemChama(pedido("Bearer velho"), amb))?.status).toBe(401);
  });

  it("na dúvida (banco fora do ar ou erro), barra", async () => {
    const queda = ambiente(() => {
      throw new Error("rede");
    });
    expect((await conferirQuemChama(pedido("Bearer jwt"), queda.amb))?.status).toBe(502);
    const erro = ambiente(() => new Response("{}", { status: 500 }));
    expect((await conferirQuemChama(pedido("Bearer jwt"), erro.amb))?.status).toBe(403);
  });

  it("sem configuração do Supabase, barra (500)", async () => {
    const { amb } = ambiente(() => Response.json(true), { SUPABASE_ANON_KEY: "" });
    expect((await conferirQuemChama(pedido("Bearer jwt"), amb))?.status).toBe(500);
  });
});

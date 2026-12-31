// @vitest-environment jsdom
/**
 * #1336: no celular a sessão fica guardada; no PC, nunca. Com o cliente de
 * verdade do Supabase: cada `abrir()` carrega o módulo de novo, como abrir o app.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const URL_BASE = "https://exemplo.supabase.co";
vi.mock("./conexao", () => ({
  conexaoAtual: () => ({ url: URL_BASE, chave: "chave-de-mentira" }),
  modoDemonstracao: () => false,
}));

const usuario = { id: "u1", aud: "authenticated", email: "exemplo@sakura.local" };
const sessao = (venceEm = 3600) => ({
  access_token: "cracha",
  refresh_token: "renovacao",
  token_type: "bearer",
  expires_in: venceEm,
  expires_at: Math.floor(Date.now() / 1000) + venceEm,
  user: usuario,
});
const pedidos: string[] = [];
let semInternet = false;
// Wi-fi ligado e sem internet: o pedido nem responde nem falha.
let pendurada = false;

async function abrir(modo: "celular" | "production") {
  vi.resetModules();
  vi.stubEnv("MODE", modo);
  const { supabase, sessaoSalva } = await import("./supabase");
  const { entrar, sair } = await import("./auth");
  return { supabase, sessaoSalva, entrar, sair };
}
const senhasPedidas = () => pedidos.filter((p) => p.includes("grant_type=password")).length;

beforeEach(() => {
  localStorage.clear();
  pedidos.length = 0;
  semInternet = false;
  pendurada = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (entrada: RequestInfo | URL, init?: RequestInit) => {
    pedidos.push(String(entrada));
    if (pendurada) return new Promise<Response>((_, recusar) => init?.signal?.addEventListener("abort", () => recusar(init.signal?.reason)));
    if (semInternet) throw new TypeError("Failed to fetch");
    if (String(entrada).includes("/logout")) return new Response(null, { status: 204 });
    return Response.json(sessao());
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("a sessão guardada (#1336)", () => {
  it("celular: fechar e abrir 10 vezes não pede a senha", async () => {
    await (await abrir("celular")).entrar("exemplo", "x");
    for (let vez = 1; vez <= 10; vez++) {
      const { supabase } = await abrir("celular");
      const { data } = await supabase.auth.getSession();
      expect(data.session?.user.id, `abertura ${vez}`).toBe("u1");
    }
    expect(senhasPedidas()).toBe(1);
  });

  it("PC: nada vai pro disco, e abrir de novo pede a senha", async () => {
    await (await abrir("production")).entrar("exemplo", "x");
    expect(localStorage).toHaveLength(0);
    const { supabase } = await abrir("production");
    expect((await supabase.auth.getSession()).data.session).toBeNull();
  });

  it("PC não aproveita uma sessão que esteja no disco", async () => {
    await (await abrir("celular")).entrar("exemplo", "x");
    const { supabase } = await abrir("production");
    expect((await supabase.auth.getSession()).data.session).toBeNull();
  });

  it.each(["celular", "production"] as const)("%s: o Sair derruba só este aparelho", async (modo) => {
    const { entrar, sair } = await abrir(modo);
    await entrar("exemplo", "x");
    await sair();
    expect(pedidos.filter((p) => p.includes("/logout"))).toEqual([`${URL_BASE}/auth/v1/logout?scope=local`]);
    expect(localStorage).toHaveLength(0);
  });

  it.each([
    ["que ainda vale", 3600],
    ["vencida", -60],
  ])("celular sem internet, sessão %s: o Sair apaga na hora, sem erro", async (_nome, venceEm) => {
    const { entrar } = await abrir("celular");
    await entrar("exemplo", "x");
    const chave = localStorage.key(0)!;
    localStorage.setItem(chave, JSON.stringify(sessao(venceEm)));
    semInternet = true;
    const { sair, sessaoSalva } = await abrir("celular");
    expect(sessaoSalva()).not.toBeNull();
    await sair();
    expect(sessaoSalva()).toBeNull();
  });

  it("celular com a internet pendurada: o Sair apaga na hora, e um login novo não é apagado depois", async () => {
    const { entrar, sair, sessaoSalva } = await abrir("celular");
    await entrar("exemplo", "x");
    pendurada = true;
    await sair();
    expect(sessaoSalva()).toBeNull();
    pendurada = false;
    await entrar("exemplo", "x");
    expect(sessaoSalva()).not.toBeNull();
  });

  it("celular: renovar com a internet pendurada desiste em 10 s, e a sessão continua guardada", async () => {
    await (await abrir("celular")).entrar("exemplo", "x");
    localStorage.setItem(localStorage.key(0)!, JSON.stringify(sessao(-60)));
    pendurada = true;
    vi.useFakeTimers();
    try {
      vi.resetModules();
      vi.stubEnv("MODE", "celular");
      const { aoMudarARede, sessaoSalva } = await import("./supabase");
      const rede: string[] = [];
      aoMudarARede((estado) => rede.push(estado));
      await vi.advanceTimersByTimeAsync(9_000);
      expect(rede).toEqual([]);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(rede).toEqual(["falhou"]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sessaoSalva()).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("celular: um link com login no endereço não entra por ninguém", async () => {
    window.location.hash = "#access_token=de-outro&refresh_token=x&expires_in=3600&token_type=bearer";
    const { supabase } = await abrir("celular");
    expect((await supabase.auth.getSession()).data.session).toBeNull();
    expect(localStorage).toHaveLength(0);
    window.location.hash = "";
  });

  it("sessão estragada no armazenamento não derruba o app", async () => {
    await (await abrir("celular")).entrar("exemplo", "x");
    localStorage.setItem(localStorage.key(0)!, "{quebrado");
    expect((await abrir("celular")).sessaoSalva()).toBeNull();
  });
});

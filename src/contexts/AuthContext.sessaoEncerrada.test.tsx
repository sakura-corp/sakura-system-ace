// @vitest-environment jsdom
/**
 * #1400: o aparelho derrubado ("sair de todos", senha redefinida) vai pra tela
 * de entrada sem esperar o crachá vencer. Rede fora não derruba ninguém.
 */
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";

const HORA = 1_800_000_000;
const cracha = (iat: number) => `c.${btoa(JSON.stringify({ iat }))}.a`;
const sessaoCom = (iat: number) => ({ access_token: cracha(iat), user: { id: "u1" } });

let sessao: ReturnType<typeof sessaoCom> | null;
let avisar: (evento: string, s: unknown) => void;
const resposta = vi.fn();
const signOut = vi.fn();
const sairDeTodosOsAparelhos = vi.fn();
let demo = false;

vi.mock("@/lib/auth", () => ({
  buscarOperadorAtual: vi.fn().mockResolvedValue({ id: "u1", usuario: "operadora" }),
  entrar: vi.fn(async () => {
    sessao = sessaoCom(HORA + 100);
    avisar("SIGNED_IN", sessao);
  }),
  sair: vi.fn(async () => {
    sessao = null;
    avisar("SIGNED_OUT", null);
  }),
}));
vi.mock("@/lib/lojas", () => ({ listarLojasDoOperador: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/operadores", () => ({ sairDeTodosOsAparelhos: () => sairDeTodosOsAparelhos() }));
vi.mock("@/lib/conexao", () => ({ modoDemonstracao: () => demo }));
vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: sessao } }),
      onAuthStateChange: (callback: (evento: string, s: unknown) => void) => {
        avisar = callback;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signOut: (opcoes: unknown) => signOut(opcoes),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => resposta() }) }) }),
  },
}));

const { AuthProvider, useAuth } = await import("./AuthContext");

const desde = (segundos: number | null) => ({
  data: { sessoes_validas_desde: segundos === null ? null : new Date(segundos * 1000).toISOString() },
  error: null,
});

function Mostra() {
  const { carregando, session, sessaoEncerrada, login, logout, sairDeTodos } = useAuth();
  if (carregando) return <p>carregando</p>;
  return (
    <>
      <p>{session ? "dentro" : "na entrada"}</p>
      <p>{sessaoEncerrada ? "com a frase" : "sem a frase"}</p>
      <button onClick={() => void login("operadora", "x")}>entrar</button>
      <button onClick={() => void logout()}>sair</button>
      <button onClick={() => void sairDeTodos().catch(() => {})}>sair de todos</button>
    </>
  );
}

async function abrir() {
  const tela = renderizar(
    <AuthProvider>
      <Mostra />
    </AuthProvider>,
  );
  await screen.findByText("dentro");
  // Deixa os efeitos (o relógio e os ouvintes) ligarem antes do teste mexer.
  await act(async () => {});
  return tela;
}
const passar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const focar = () =>
  act(async () => {
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
  });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  demo = false;
  sessao = sessaoCom(HORA);
  resposta.mockResolvedValue(desde(null));
  signOut.mockImplementation(async () => {
    sessao = null;
    avisar("SIGNED_OUT", null);
    return { error: null };
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe("AuthContext — sessão encerrada noutro aparelho (#1400)", () => {
  it("ao voltar o foco, crachá recusado: sai só deste aparelho e mostra a frase", async () => {
    await abrir();
    resposta.mockResolvedValue(desde(HORA + 50));
    await focar();
    expect(await screen.findByText("na entrada")).toBeInTheDocument();
    expect(screen.getByText("com a frase")).toBeInTheDocument();
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("sem mexer na janela, cai em até 1 minuto; e ao ficar visível também confere", async () => {
    await abrir();
    resposta.mockResolvedValue(desde(HORA + 50));
    await passar(60_000);
    expect(screen.getByText("na entrada")).toBeInTheDocument();
  });

  it("visibilitychange confere na hora", async () => {
    await abrir();
    resposta.mockResolvedValue(desde(HORA + 50));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("na entrada")).toBeInTheDocument();
  });

  it("o signOut falhar não segura a pessoa dentro", async () => {
    await abrir();
    signOut.mockRejectedValue(new TypeError("Failed to fetch"));
    resposta.mockResolvedValue(desde(HORA + 50));
    await focar();
    expect(screen.getByText("na entrada")).toBeInTheDocument();
    expect(screen.getByText("com a frase")).toBeInTheDocument();
  });

  it("rede fora, erro, resposta vazia e data nula não derrubam", async () => {
    await abrir();
    resposta
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST000" } })
      .mockResolvedValueOnce({ data: null, error: null });
    for (let i = 0; i < 4; i++) await passar(60_000);
    expect(screen.getByText("dentro")).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("sem laço: fica na entrada parada; entrar de novo funciona e a frase some", async () => {
    const { user } = await abrir();
    resposta.mockResolvedValue(desde(HORA + 50));
    await focar();
    const consultas = resposta.mock.calls.length;
    await passar(5 * 60_000);
    await focar();
    expect(resposta.mock.calls.length).toBe(consultas);
    expect(screen.getByText("com a frase")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "entrar" }));
    expect(await screen.findByText("dentro")).toBeInTheDocument();
    await passar(60_000);
    expect(screen.getByText("dentro")).toBeInTheDocument();
    expect(screen.getByText("sem a frase")).toBeInTheDocument();
  });

  it("Sair normal não mostra a frase", async () => {
    const { user } = await abrir();
    await user.click(screen.getByRole("button", { name: "sair" }));
    expect(await screen.findByText("na entrada")).toBeInTheDocument();
    expect(screen.getByText("sem a frase")).toBeInTheDocument();
  });

  it("nunca duas conferências ao mesmo tempo, e nenhuma depois de desmontar", async () => {
    const tela = await abrir();
    resposta.mockReturnValue(new Promise(() => {}));
    await focar();
    await focar();
    await passar(60_000);
    expect(resposta).toHaveBeenCalledTimes(1);
    tela.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resposta atrasada de um login antigo não derruba o novo", async () => {
    const { user } = await abrir();
    let responder: (r: unknown) => void = () => {};
    resposta.mockReturnValueOnce(new Promise((r) => (responder = r)));
    await focar();
    await user.click(screen.getByRole("button", { name: "sair" }));
    await screen.findByText("na entrada");
    await user.click(screen.getByRole("button", { name: "entrar" }));
    await screen.findByText("dentro");
    await act(async () => responder(desde(HORA + 500)));
    expect(screen.getByText("dentro")).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("só derruba se a segunda leitura confirmar", async () => {
    await abrir();
    resposta.mockResolvedValueOnce(desde(HORA + 50));
    await focar();
    expect(resposta).toHaveBeenCalledTimes(2);
    expect(screen.getByText("dentro")).toBeInTheDocument();
  });

  it("resposta que chega com a tela já fechada não mexe no login", async () => {
    const tela = await abrir();
    let responder: (r: unknown) => void = () => {};
    resposta.mockReturnValueOnce(new Promise((r) => (responder = r)));
    resposta.mockResolvedValue(desde(HORA + 50));
    await focar();
    tela.unmount();
    await act(async () => responder(desde(HORA + 50)));
    expect(signOut).not.toHaveBeenCalled();
  });

  it("na demonstração não confere", async () => {
    demo = true;
    await abrir();
    await passar(120_000);
    await focar();
    expect(resposta).not.toHaveBeenCalled();
  });

  it("sair de todos por este aparelho: vai pra entrada sem a frase, mesmo conferindo no meio", async () => {
    const { user } = await abrir();
    let terminar: () => void = () => {};
    sairDeTodosOsAparelhos.mockReturnValue(new Promise<void>((r) => (terminar = r)));
    await user.click(screen.getByRole("button", { name: "sair de todos" }));
    resposta.mockResolvedValue(desde(HORA + 50));
    await focar();
    expect(screen.getByText("dentro")).toBeInTheDocument();
    await act(async () => terminar());
    expect(await screen.findByText("na entrada")).toBeInTheDocument();
    expect(screen.getByText("sem a frase")).toBeInTheDocument();
  });

  it("sair de todos que falha: continua dentro e volta a conferir", async () => {
    const { user } = await abrir();
    sairDeTodosOsAparelhos.mockRejectedValue(new Error("rede"));
    await user.click(screen.getByRole("button", { name: "sair de todos" }));
    expect(screen.getByText("dentro")).toBeInTheDocument();
    resposta.mockResolvedValue(desde(HORA + 50));
    await focar();
    expect(screen.getByText("com a frase")).toBeInTheDocument();
  });
});

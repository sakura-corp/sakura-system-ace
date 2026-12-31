// @vitest-environment jsdom
/**
 * #1336: o login do app de celular. A sessão fica guardada, então o app precisa
 * saber quando ela caiu (e por quê) e não confundir isso com falta de internet.
 */
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";

vi.hoisted(() => vi.stubEnv("MODE", "celular"));

const HORA = 1_800_000_000;
const sessaoDe = (iat: number) => ({ access_token: `c.${btoa(JSON.stringify({ iat }))}.a`, user: { id: "u1" } });
const REDE = new TypeError("Failed to fetch");
const ativa = { id: "u1", usuario: "exemplo", ativo: true, deve_trocar_senha: false };

let sessao: ReturnType<typeof sessaoDe> | null;
let guardada: boolean;
let desde: string | null;
let aberturaLenta: Promise<unknown> | null = null;
let avisar: (evento: string, s: unknown) => void;
const perfil = vi.fn();
const signOut = vi.fn();
const sairDesteCelular = vi.fn();
const sair = vi.fn();
const servidorResponde = vi.fn();
const recarregarJanela = vi.fn();

vi.mock("@/lib/auth", () => ({
  buscarOperadorAtual: () => perfil(),
  sair: () => sair(),
  entrar: async () => {
    sessao = sessaoDe(HORA + 1000);
    guardada = true;
    avisar("SIGNED_IN", sessao);
  },
}));
vi.mock("@/lib/lojas", () => ({ listarLojasDoOperador: async () => [] }));
vi.mock("@/lib/operadores", () => ({ sairDeTodosOsAparelhos: vi.fn() }));
vi.mock("@/lib/conexao", () => ({ modoDemonstracao: () => false }));
vi.mock("@/lib/janela", () => ({ recarregarJanela: () => recarregarJanela() }));
vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: true,
  haviaSessaoAoAbrir: true,
  sessaoSalva: () => (guardada ? {} : null),
  sairDesteCelular: () => sairDesteCelular(),
  servidorResponde: () => servidorResponde(),
  supabase: {
    auth: {
      getSession: () => {
        const lenta = aberturaLenta;
        aberturaLenta = null;
        return lenta ?? Promise.resolve({ data: { session: sessao } });
      },
      onAuthStateChange: (ouvinte: typeof avisar) => {
        avisar = ouvinte;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signOut: (o: unknown) => signOut(o),
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { sessoes_validas_desde: desde }, error: null }) }),
      }),
    }),
  },
}));

const { AuthProvider, useAuth } = await import("./AuthContext");

function Mostra() {
  const { carregando, session, operador, semRede, motivoDaSaida, tentarCarregarPerfil, login, logout } = useAuth();
  if (carregando) return <p>carregando</p>;
  return (
    <>
      <p>{semRede ? "sem conexão" : session && operador ? "dentro" : "entrada"}</p>
      <p>motivo: {motivoDaSaida ?? "nenhum"}</p>
      <button onClick={() => void tentarCarregarPerfil()}>tentar</button>
      <button onClick={() => void login("exemplo", "x")}>entrar</button>
      <button onClick={() => void logout()}>sair</button>
      <button>um botão qualquer</button>
    </>
  );
}
async function abrir() {
  const tela = renderizar(
    <AuthProvider>
      <Mostra />
    </AuthProvider>,
  );
  await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
  return tela;
}
const passar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const tocar = async (nome = "um botão qualquer") => {
  act(() => screen.getByRole("button", { name: nome }).click());
  await passar(10);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessao = sessaoDe(HORA);
  guardada = true;
  desde = null;
  perfil.mockReset().mockResolvedValue(ativa);
  servidorResponde.mockResolvedValue(true);
  const sairDaqui = async () => {
    sessao = null;
    guardada = false;
    avisar("SIGNED_OUT", null);
    return { error: null };
  };
  signOut.mockImplementation(sairDaqui);
  // O de verdade apaga na hora, sem aviso da biblioteca.
  const apagar = async () => {
    sessao = null;
    guardada = false;
  };
  sairDesteCelular.mockImplementation(apagar);
  sair.mockImplementation(apagar);
});
afterEach(() => vi.useRealTimers());

describe("AuthContext no celular (#1336)", () => {
  it("abre dentro, sem pedir a senha", async () => {
    await abrir();
    expect(screen.getByText("dentro")).toBeInTheDocument();
    expect(screen.getByText("motivo: nenhum")).toBeInTheDocument();
  });

  it("inativado no PC: o próximo toque derruba, com o motivo", async () => {
    await abrir();
    perfil.mockResolvedValue({ ...ativa, ativo: false });
    expect(screen.getByText("dentro")).toBeInTheDocument();
    await tocar();
    expect(screen.getByText("entrada")).toBeInTheDocument();
    expect(screen.getByText("motivo: inativado")).toBeInTheDocument();
    expect(sairDesteCelular).toHaveBeenCalledOnce();
    expect(guardada).toBe(false);
  });

  it("dois toques seguidos: o segundo espera a vez, e não é perdido", async () => {
    await abrir();
    await tocar();
    perfil.mockResolvedValue({ ...ativa, ativo: false });
    await tocar();
    expect(screen.getByText("dentro")).toBeInTheDocument();
    await passar(2_000);
    expect(screen.getByText("motivo: inativado")).toBeInTheDocument();
  });

  it("toque durante uma conferência lenta confere de novo depois dela", async () => {
    await abrir();
    let responder: (p: unknown) => void = () => {};
    perfil.mockReturnValueOnce(new Promise((r) => (responder = r)));
    await tocar();
    perfil.mockResolvedValue({ ...ativa, ativo: false });
    await tocar();
    await act(async () => responder(ativa));
    await passar(10);
    expect(screen.getByText("motivo: inativado")).toBeInTheDocument();
  });

  it("desativado que tenta entrar volta pra entrada com o motivo; reativado entra", async () => {
    await abrir();
    perfil.mockResolvedValue({ ...ativa, ativo: false });
    await tocar();
    await tocar("entrar");
    expect(screen.getByText("entrada")).toBeInTheDocument();
    expect(screen.getByText("motivo: inativado")).toBeInTheDocument();
    perfil.mockResolvedValue(ativa);
    await tocar("entrar");
    expect(screen.getByText("dentro")).toBeInTheDocument();
    expect(screen.getByText("motivo: nenhum")).toBeInTheDocument();
  });

  it("desativado nunca vê o app por dentro, nem com o servidor demorando a sair", async () => {
    perfil.mockResolvedValue({ ...ativa, ativo: false });
    sairDesteCelular.mockReturnValue(new Promise(() => {}));
    await abrir();
    expect(screen.queryByText("dentro")).not.toBeInTheDocument();
  });

  it.each([
    ["senha redefinida pelo dono", true, "senha_redefinida"],
    ["saiu de todos noutro aparelho", false, "encerrada"],
  ])("%s com o app fechado: cai ao abrir, com o motivo", async (_nome, deve_trocar_senha, motivo) => {
    desde = new Date((HORA + 50) * 1000).toISOString();
    perfil.mockResolvedValue({ ...ativa, deve_trocar_senha });
    await abrir();
    expect(screen.getByText(`motivo: ${motivo}`)).toBeInTheDocument();
    expect(screen.getByText("entrada")).toBeInTheDocument();
  });

  it("sessão guardada que o servidor recusou ao abrir: entrada, com o motivo", async () => {
    sessao = null;
    guardada = false;
    await abrir();
    expect(screen.getByText("motivo: encerrada")).toBeInTheDocument();
  });

  it("a biblioteca derruba no meio do uso: entrada, com o motivo", async () => {
    await abrir();
    await act(async () => void (await signOut()));
    expect(screen.getByText("motivo: encerrada")).toBeInTheDocument();
  });

  it("Sair: entrada sem motivo, e sem sessão guardada", async () => {
    await abrir();
    await tocar("sair");
    expect(screen.getByText("entrada")).toBeInTheDocument();
    expect(screen.getByText("motivo: nenhum")).toBeInTheDocument();
    expect(guardada).toBe(false);
  });

  it("sem internet, sessão que ainda vale: Sem conexão, nunca a entrada; voltando, abre", async () => {
    perfil.mockRejectedValue(REDE);
    await abrir();
    expect(screen.getByText("sem conexão")).toBeInTheDocument();
    perfil.mockResolvedValue(ativa);
    await tocar("tentar");
    expect(screen.getByText("dentro")).toBeInTheDocument();
  });

  it("sem internet, sessão vencida: Sem conexão; só recarrega com o servidor de volta", async () => {
    sessao = null;
    await abrir();
    expect(screen.getByText("sem conexão")).toBeInTheDocument();
    servidorResponde.mockResolvedValue(false);
    await tocar("tentar");
    expect(recarregarJanela).not.toHaveBeenCalled();
    servidorResponde.mockResolvedValue(true);
    await tocar("tentar");
    expect(recarregarJanela).toHaveBeenCalledOnce();
  });

  it("a internet cai com o app aberto: tocar não derruba", async () => {
    await abrir();
    perfil.mockRejectedValue(REDE);
    await tocar();
    await passar(60_000);
    expect(screen.getByText("dentro")).toBeInTheDocument();
    expect(sairDesteCelular).not.toHaveBeenCalled();
  });

  it("saiu antes de a abertura terminar: a resposta atrasada não inventa motivo", async () => {
    sessao = null;
    let abertura: (r: unknown) => void = () => {};
    aberturaLenta = new Promise((r) => (abertura = r));
    await abrir();
    await act(async () => avisar("INITIAL_SESSION", null));
    expect(screen.getByText("sem conexão")).toBeInTheDocument();
    await tocar("sair");
    await act(async () => abertura({ data: { session: null } }));
    expect(screen.getByText("entrada")).toBeInTheDocument();
    expect(screen.getByText("motivo: nenhum")).toBeInTheDocument();
  });

  it("saiu noutra aba: o próximo toque leva pra entrada, sem motivo", async () => {
    await abrir();
    sessao = null;
    guardada = false;
    await tocar();
    expect(screen.getByText("entrada")).toBeInTheDocument();
    expect(screen.getByText("motivo: nenhum")).toBeInTheDocument();
  });
});

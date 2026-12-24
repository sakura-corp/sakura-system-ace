// @vitest-environment jsdom
/**
 * #1417: ao voltar de minimizada (e a cada renovação do crachá), o Supabase
 * avisa de novo a MESMA sessão. O perfil é atualizado por trás: a tela não sai
 * do lugar, e o que estava digitado continua lá.
 */
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import type { Loja } from "@/types/loja";
import type { Operador } from "@/types/operador";

type Sessao = { access_token: string; user: { id: string } } | null;
const sessaoDe = (id: string, cracha = "c1"): Sessao => ({ access_token: cracha, user: { id } });

let sessao: Sessao;
let avisar: (evento: string, s: Sessao) => void;
const buscarOperadorAtual = vi.fn();
const listarLojasDoOperador = vi.fn();
const sair = vi.fn();

vi.mock("@/lib/auth", () => ({
  buscarOperadorAtual: (...a: unknown[]) => buscarOperadorAtual(...a),
  entrar: vi.fn(),
  sair: () => sair(),
}));
vi.mock("@/lib/lojas", () => ({
  listarLojasDoOperador: (...a: unknown[]) => listarLojasDoOperador(...a),
}));
vi.mock("@/lib/conexao", () => ({ modoDemonstracao: () => true }));
vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: sessao } }),
      onAuthStateChange: (callback: typeof avisar) => {
        avisar = callback;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
  },
}));

const { AuthProvider, useAuth } = await import("./AuthContext");

// Uma cópia nova a cada busca, como a resposta do banco.
const operadora = (mudou: Partial<Operador> = {}) =>
  ({ id: "u1", usuario: "operadora", permissoes: ["clientes"], ativo: true, deve_trocar_senha: false, ...mudou }) as Operador;
const loja = (id: string, nome = `Loja ${id}`) => ({ id, nome }) as Loja;
const lojas = (...ids: string[]) => ids.map((id) => loja(id));

let visto: ReturnType<typeof useAuth>;
function Mostra() {
  visto = useAuth();
  const { carregando, session, operador, lojaAtual, perfilFalhou } = visto;
  if (carregando) return <p>carregando</p>;
  return (
    <>
      <p>{session ? "dentro" : "na entrada"}</p>
      <p>{operador ? `operador ${operador.usuario}` : "sem operador"}</p>
      <p>{lojaAtual ? `em ${lojaAtual.nome}` : "sem loja"}</p>
      <p>{perfilFalhou ? "falhou" : "não falhou"}</p>
      <input aria-label="rascunho" />
    </>
  );
}

const rascunho = () => screen.getByLabelText("rascunho") as HTMLInputElement;

/** O aviso do Supabase, esperando as buscas que ele dispara. */
async function evento(nome: string, nova: Sessao) {
  sessao = nova;
  await act(async () => avisar(nome, nova));
}

/** Aberto, na primeira loja, com um texto digitado. */
async function abrir() {
  const tela = renderizar(
    <AuthProvider>
      <Mostra />
    </AuthProvider>,
  );
  await screen.findByText("dentro");
  await tela.user.type(rascunho(), "pneu traseiro");
  return { ...tela, campo: rascunho() };
}

function pendente<T>() {
  let resolver: (v: T) => void = () => {};
  let rejeitar: (e: Error) => void = () => {};
  const promessa = new Promise<T>((ok, erro) => {
    resolver = ok;
    rejeitar = erro;
  });
  return { promessa, resolver, rejeitar };
}

beforeEach(() => {
  window.localStorage.clear();
  sessao = sessaoDe("u1");
  buscarOperadorAtual.mockReset().mockImplementation(async () => operadora());
  listarLojasDoOperador.mockReset().mockImplementation(async () => lojas("a", "b"));
  sair.mockReset().mockImplementation(async () => avisar("SIGNED_OUT", null));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("o mesmo usuário avisado de novo (#1417)", () => {
  it.each(["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"])(
    "%s: a tela não sai do lugar enquanto o perfil é buscado, nem depois",
    async (nome) => {
      const { campo } = await abrir();
      const busca = pendente<Operador>();
      buscarOperadorAtual.mockImplementationOnce(() => busca.promessa);

      await evento(nome, sessaoDe("u1", "c2"));
      expect(screen.queryByText("carregando")).not.toBeInTheDocument();
      expect(rascunho()).toBe(campo);

      await act(async () => busca.resolver(operadora()));
      expect(rascunho()).toBe(campo);
      expect(campo).toHaveValue("pneu traseiro");
      expect(visto.session?.access_token).toBe("c2");
    },
  );

  it("nada mudou no banco: operador, loja e lista de lojas são os MESMOS objetos", async () => {
    await abrir();
    const antes = visto;
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(buscarOperadorAtual.mock.calls.length).toBeGreaterThan(1);
    expect(visto.operador).toBe(antes.operador);
    expect(visto.lojaAtual).toBe(antes.lojaAtual);
    expect(visto.lojasDisponiveis).toBe(antes.lojasDisponiveis);
  });

  it.each([
    ["inativado", { ativo: false }],
    ["permissão retirada", { permissoes: [] }],
    ["senha a trocar", { deve_trocar_senha: true }],
  ])("o que mudou no perfil vale: %s", async (_, mudou) => {
    await abrir();
    buscarOperadorAtual.mockImplementation(async () => operadora(mudou as Partial<Operador>));
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(visto.operador).toEqual(operadora(mudou as Partial<Operador>));
  });

  it("sem cadastro agora (null): sai o operador e as lojas; se voltar, volta", async () => {
    await abrir();
    buscarOperadorAtual.mockResolvedValue(null);
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(screen.getByText("sem operador")).toBeInTheDocument();
    expect(screen.getByText("sem loja")).toBeInTheDocument();
    expect(screen.getByText("não falhou")).toBeInTheDocument();
    expect(visto.lojasDisponiveis).toEqual([]);

    buscarOperadorAtual.mockImplementation(async () => operadora());
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(screen.getByText("em Loja a")).toBeInTheDocument();
  });

  it("a loja em uso foi retirada: troca; renomeada: o nome novo aparece", async () => {
    await abrir();
    listarLojasDoOperador.mockResolvedValue([loja("a", "Loja nova")]);
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(screen.getByText("em Loja nova")).toBeInTheDocument();

    listarLojasDoOperador.mockResolvedValue(lojas("b"));
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(screen.getByText("em Loja b")).toBeInTheDocument();
  });

  it("a loja escolhida durante a atualização não é trocada", async () => {
    await abrir();
    const busca = pendente<Operador>();
    buscarOperadorAtual.mockImplementationOnce(() => busca.promessa);
    await evento("SIGNED_IN", sessaoDe("u1"));
    act(() => visto.definirLojaAtual("b"));
    // O que o computador lembra pode ser de outra janela: vale o que está na tela.
    window.localStorage.setItem("sakura_loja_ativa_id", "a");
    await act(async () => busca.resolver(operadora()));
    expect(screen.getByText("em Loja b")).toBeInTheDocument();
  });

  it.each(["perfil", "lojas"])("sem rede na busca do %s: nada se perde", async (qual) => {
    const { campo } = await abrir();
    const antes = visto;
    const falha = qual === "perfil" ? buscarOperadorAtual : listarLojasDoOperador;
    falha.mockRejectedValue(new Error("rede"));
    await evento("SIGNED_IN", sessaoDe("u1"));

    expect(rascunho()).toBe(campo);
    expect(screen.getByText("não falhou")).toBeInTheDocument();
    expect(visto.operador).toBe(antes.operador);
    expect(visto.lojaAtual).toBe(antes.lojaAtual);
    expect(visto.lojasDisponiveis).toBe(antes.lojasDisponiveis);
  });

  it("aviso no meio da primeira carga: não fica presa em carregando, mesmo se a nova falhar", async () => {
    const primeira = pendente<Operador>();
    buscarOperadorAtual.mockImplementationOnce(() => primeira.promessa);
    renderizar(
      <AuthProvider>
        <Mostra />
      </AuthProvider>,
    );
    await act(async () => {});
    buscarOperadorAtual.mockRejectedValue(new Error("rede"));
    await evento("SIGNED_IN", sessaoDe("u1"));
    await act(async () => primeira.resolver(operadora()));
    // Na primeira carga continua como era (#752): a mais nova falhou.
    expect(screen.queryByText("carregando")).not.toBeInTheDocument();
    expect(screen.getByText("falhou")).toBeInTheDocument();

    // E quem falhou não conta como carregado: a próxima busca mostra carregando.
    const segunda = pendente<Operador>();
    buscarOperadorAtual.mockImplementationOnce(() => segunda.promessa);
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(screen.getByText("carregando")).toBeInTheDocument();
    await act(async () => segunda.resolver(operadora()));
    expect(screen.getByText("operador operadora")).toBeInTheDocument();
  });

  it("senha trocada: a atualização por trás que começou antes não traz o perfil velho de volta", async () => {
    buscarOperadorAtual.mockImplementation(async () => operadora({ deve_trocar_senha: true }));
    await abrir();
    const velha = pendente<Operador>();
    buscarOperadorAtual.mockImplementationOnce(() => velha.promessa);
    await evento("USER_UPDATED", sessaoDe("u1"));

    buscarOperadorAtual.mockImplementation(async () => operadora());
    await act(() => visto.recarregarOperador());
    await act(async () => velha.resolver(operadora({ deve_trocar_senha: true })));
    expect(visto.operador?.deve_trocar_senha).toBe(false);
  });
});

describe("outro usuário, e a saída (#1417)", () => {
  it("trocar de usuário mostra carregando e não mistura com o anterior, nem na volta", async () => {
    await abrir();
    const busca = pendente<Operador>();
    buscarOperadorAtual.mockImplementationOnce(() => busca.promessa);
    await evento("SIGNED_IN", sessaoDe("u2"));
    expect(screen.getByText("carregando")).toBeInTheDocument();

    // Voltou pro primeiro antes do segundo carregar: ainda é carga inteira.
    const volta = pendente<Operador>();
    buscarOperadorAtual.mockImplementationOnce(() => volta.promessa);
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(screen.getByText("carregando")).toBeInTheDocument();
    await act(async () => busca.resolver(operadora({ id: "u2", usuario: "outra" })));
    await act(async () => volta.resolver(operadora()));
    expect(screen.getByText("operador operadora")).toBeInTheDocument();
  });

  it("outro usuário sem rede: nada do anterior sobra", async () => {
    await abrir();
    buscarOperadorAtual.mockRejectedValue(new Error("rede"));
    await evento("SIGNED_IN", sessaoDe("u2"));
    expect(screen.getByText("sem operador")).toBeInTheDocument();
    expect(screen.getByText("sem loja")).toBeInTheDocument();
    expect(screen.getByText("falhou")).toBeInTheDocument();
  });

  it("voltou pro primeiro com o perfil do segundo pela metade, sem rede: o do segundo não fica", async () => {
    await abrir();
    const lojasDaOutra = pendente<Loja[]>();
    buscarOperadorAtual.mockResolvedValueOnce(operadora({ id: "u2", usuario: "outra" }));
    listarLojasDoOperador.mockImplementationOnce(() => lojasDaOutra.promessa);
    await evento("SIGNED_IN", sessaoDe("u2"));
    buscarOperadorAtual.mockRejectedValue(new Error("rede"));
    await evento("SIGNED_IN", sessaoDe("u1"));
    await act(async () => lojasDaOutra.resolver(lojas("z")));
    expect(screen.getByText("sem operador")).toBeInTheDocument();
    expect(screen.getByText("falhou")).toBeInTheDocument();
  });

  it("saiu e entrou de novo com o mesmo usuário: carrega por inteiro", async () => {
    await abrir();
    await act(() => visto.logout());
    expect(screen.getByText("na entrada")).toBeInTheDocument();
    expect(screen.getByText("sem operador")).toBeInTheDocument();

    const busca = pendente<Operador>();
    buscarOperadorAtual.mockImplementationOnce(() => busca.promessa);
    await evento("SIGNED_IN", sessaoDe("u1"));
    expect(screen.getByText("carregando")).toBeInTheDocument();
    await act(async () => busca.resolver(operadora()));
    expect(screen.getByText("operador operadora")).toBeInTheDocument();
  });

  it("saiu no meio de uma atualização por trás: a resposta atrasada não devolve o perfil", async () => {
    await abrir();
    const busca = pendente<Operador>();
    buscarOperadorAtual.mockImplementationOnce(() => busca.promessa);
    await evento("SIGNED_IN", sessaoDe("u1"));
    await act(() => visto.logout());
    await act(async () => busca.resolver(operadora()));
    expect(visto.operador).toBeNull();
    expect(visto.lojaAtual).toBeNull();
    expect(screen.getByText("na entrada")).toBeInTheDocument();
  });
});

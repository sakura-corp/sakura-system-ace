// @vitest-environment jsdom
/** A casca do app de celular (#1330): o que cada pessoa vê e onde ela cai. */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/testes/tela";
import type { Operador } from "@/types/operador";

vi.mock("@/lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: true }));

let ligado = true;
vi.mock("@/lib/conexao", () => ({ conexaoConfigurada: () => ligado }));

const logout = vi.fn(async () => {});
let auth: Record<string, unknown>;
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));

const { Celular } = await import("./Celular");

function operador(permissoes: Operador["permissoes"], extra: Partial<Operador> = {}): Operador {
  return {
    id: "op",
    usuario: "exemplo",
    nome: "Operadora Exemplo",
    admin: false,
    permissoes,
    ativo: true,
    deve_trocar_senha: false,
    criado_em: "2026-12-25T12:00:00Z",
    ...extra,
  };
}

function abrir(rota = "/") {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <Celular />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const barra = () => screen.getByRole("navigation", { name: "Lugares do app" });
const titulo = (nome: string) => screen.getByRole("heading", { level: 1, name: nome });

beforeEach(() => {
  ligado = true;
  logout.mockReset();
  logout.mockResolvedValue(undefined);
  auth = {
    carregando: false,
    session: { user: { id: "op" } },
    operador: operador(["ordens_servico"]),
    lojaAtual: { id: "l1", nome: "Loja Exemplo" },
    perfilFalhou: false,
    logout,
  };
});

describe("antes de entrar", () => {
  it("celular sem oficina ligada explica, em vez de mostrar um login que não funciona", () => {
    ligado = false;
    auth.session = null;
    abrir();
    titulo("Este celular ainda não está ligado à oficina");
    expect(screen.queryByLabelText("Senha")).not.toBeInTheDocument();
  });

  it("sem login, mostra o login e nenhuma barra", () => {
    auth.session = null;
    auth.operador = null;
    abrir();
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("do 'Configurar a conexão' do login dá pra voltar", async () => {
    auth.session = null;
    auth.operador = null;
    const user = abrir();
    await user.click(screen.getByRole("button", { name: "Configurar a conexão" }));
    // Aqui há conexão: dizer "não está ligado" seria mentira.
    titulo("Este celular já está ligado a uma oficina");
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
  });

  it("senha redefinida: troca antes de ver qualquer lugar", () => {
    auth.operador = operador(["ordens_servico"], { deve_trocar_senha: true });
    abrir();
    titulo("Crie uma senha nova");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("login sem perfil: dá pra sair", () => {
    auth.operador = null;
    abrir();
    expect(screen.getByRole("button", { name: "Sair" })).toBeInTheDocument();
  });
});

describe("dentro do app", () => {
  it("tocar num lugar troca a tela e marca o lugar", async () => {
    const user = abrir();
    titulo("Início");
    await user.click(within(barra()).getByRole("link", { name: "OS" }));
    titulo("Ordens de Serviço");
    expect(within(barra()).getByRole("link", { name: "OS" })).toHaveAttribute("aria-current", "page");
    expect(within(barra()).getByRole("link", { name: "Início" })).not.toHaveAttribute("aria-current");
  });

  it("endereço de um lugar que a pessoa não tem volta pro Início", () => {
    abrir("/equipe");
    titulo("Início");
  });

  it("sem módulo nenhum: a frase de sempre e o caminho pra sair", async () => {
    auth.operador = operador([]);
    const user = abrir();
    expect(screen.getByText(/Nenhum módulo liberado/)).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /Sua conta/ }));
    expect(screen.getByRole("button", { name: "Sair" })).toBeInTheDocument();
  });

  it("o topo diz a loja, e a conta diz quem está e deixa sair", async () => {
    const user = abrir();
    expect(within(screen.getByRole("banner")).getByText("Loja Exemplo")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /Sua conta/ }));
    expect(screen.getByRole("link", { name: /Sua conta/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Operadora Exemplo")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sair" }));
    expect(logout).toHaveBeenCalledOnce();
  });

  it("sair falhou: a pessoa fica sabendo e o botão volta", async () => {
    logout.mockRejectedValue(new Error("caiu"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = abrir("/conta");
    await user.click(screen.getByRole("button", { name: "Sair" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sair" })).toBeEnabled();
  });
});

// @vitest-environment jsdom
/**
 * O operador desativado entra com a senha, e o banco não entrega nada pra ele
 * (0102). Antes, o programa mostrava o menu do mesmo jeito: Contas a Pagar
 * ficava carregando sem fim e Relações dizia R$ 0,00. O certo é dizer que o
 * usuário está desativado, com o "Sair" à mão.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import type { Operador } from "@/types/operador";

vi.mock("@/lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: false, emDemonstracao: false }));
vi.mock("@/lib/computadores", () => ({ registrarEsteComputador: vi.fn() }));
vi.mock("@/lib/conexao", async (original) => ({
  ...(await original<object>()),
  conexaoConfigurada: () => true,
}));
vi.mock("@/hooks/useSituacaoDoEsquema", () => ({ useSituacaoDoEsquema: () => null }));
vi.mock("@/components/Sidebar", () => ({ Sidebar: () => <nav aria-label="Menu" /> }));
vi.mock("@/components/BuscaGlobal", () => ({ BuscaGlobal: () => null }));
vi.mock("@/components/FaixaSemConexao", () => ({ FaixaSemConexao: () => null }));
vi.mock("@/components/AvisoVersaoBanco", () => ({ AvisoVersaoBanco: () => null }));
vi.mock("@/pages/login/TrocarSenhaPage", () => ({ TrocarSenhaPage: () => <h1>Trocar a senha</h1> }));

const operadora = (mudou: Partial<Operador> = {}): Operador => ({
  id: "u1",
  usuario: "operadora",
  nome: "Operadora Exemplo",
  admin: false,
  permissoes: [],
  ativo: true,
  deve_trocar_senha: false,
  criado_em: "2026-12-26T12:00:00Z",
  ...mudou,
});

const logout = vi.fn();
const tentarCarregarPerfil = vi.fn();
const session = { user: { id: "u1" } };
let operador: Operador;
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    carregando: false,
    session,
    operador,
    lojaAtual: null,
    lojasDisponiveis: [],
    perfilFalhou: false,
    logout,
    tentarCarregarPerfil,
  }),
}));

const { default: App } = await import("./App");

// O jsdom não tem ResizeObserver, e a área rolável do programa usa.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

beforeEach(() => {
  logout.mockReset().mockResolvedValue(undefined);
  tentarCarregarPerfil.mockReset();
});

describe("operador desativado", () => {
  it("vê o aviso de desativado, e não o menu do programa", async () => {
    operador = operadora({ ativo: false });
    const { user } = renderizar(<App />);

    expect(screen.queryByRole("navigation", { name: "Menu" })).not.toBeInTheDocument();
    expect(screen.getByText(/usuário está desativado/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sair" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("com senha a trocar, o aviso vem antes da troca de senha", () => {
    operador = operadora({ ativo: false, deve_trocar_senha: true });
    renderizar(<App />);
    expect(screen.queryByRole("heading", { name: "Trocar a senha" })).not.toBeInTheDocument();
    expect(screen.getByText(/usuário está desativado/i)).toBeInTheDocument();
  });

  it("reativado agora: o Tentar de novo busca o perfil sem precisar sair", async () => {
    operador = operadora({ ativo: false });
    const { user } = renderizar(<App />);
    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(tentarCarregarPerfil).toHaveBeenCalledTimes(1);
  });

  it("operador ativo entra no programa como antes", () => {
    operador = operadora();
    renderizar(<App />);
    expect(screen.getByRole("navigation", { name: "Menu" })).toBeInTheDocument();
    expect(screen.queryByText(/desativado/i)).not.toBeInTheDocument();
  });
});

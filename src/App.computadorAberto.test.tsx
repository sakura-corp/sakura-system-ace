// @vitest-environment jsdom
/**
 * O "visto em" deste computador (0063) se renova a cada aviso de sessão. Era a
 * tela de carregando que disparava isso; sem ela (#1417), tem que ser a sessão.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const registrar = vi.fn();
vi.mock("@/lib/computadores", () => ({ registrarEsteComputador: (l: unknown) => registrar(l) }));
vi.mock("@/lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: false, emDemonstracao: false }));
vi.mock("@/lib/conexao", async (original) => ({
  ...(await original<object>()),
  conexaoConfigurada: () => true,
}));
vi.mock("@/pages/login/TrocarSenhaPage", () => ({ TrocarSenhaPage: () => null }));

// Com senha a trocar, o App desenha só essa tela: os efeitos rodam do mesmo jeito.
const operador = { id: "u1", usuario: "operadora", deve_trocar_senha: true };
const lojaAtual = { id: "a", nome: "Loja a" };
let session = { access_token: "c1" };
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ carregando: false, session, operador, lojaAtual }),
}));

const { default: App } = await import("./App");

describe("o computador aberto continua se anunciando (#1417)", () => {
  it("sessão renovada registra de novo; desenhar de novo sem aviso, não", () => {
    const tela = () => (
      <MemoryRouter>
        <App />
      </MemoryRouter>
    );
    const { rerender } = render(tela());
    expect(registrar).toHaveBeenCalledTimes(1);
    rerender(tela());
    expect(registrar).toHaveBeenCalledTimes(1);
    session = { access_token: "c2" };
    rerender(tela());
    expect(registrar).toHaveBeenCalledTimes(2);
    expect(registrar).toHaveBeenLastCalledWith("a");
  });
});

// @vitest-environment jsdom
/** #1336: a entrada do celular e a tela de "Sem conexão". */
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";

const login = vi.fn();
const logout = vi.fn();
const tentarCarregarPerfil = vi.fn();
let motivoDaSaida: string | null = null;
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ login, logout, tentarCarregarPerfil, motivoDaSaida }),
}));
let semConexao = true;
vi.mock("@/hooks/useConexao", () => ({ useConexao: () => ({ semConexao }) }));

const { Entrar } = await import("./Entrar");
const { SemConexao } = await import("./SemConexao");

beforeEach(() => {
  login.mockReset().mockResolvedValue(undefined);
  logout.mockReset().mockResolvedValue(undefined);
  tentarCarregarPerfil.mockReset().mockResolvedValue(undefined);
  motivoDaSaida = null;
  semConexao = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Entrar", () => {
  const abrir = () => renderizar(<Entrar onConfigurarConexao={() => {}} />);

  it.each([
    ["encerrada", /sessão foi encerrada/],
    ["senha_redefinida", /senha foi redefinida/],
    ["inativado", /usuário está desativado/],
  ])("motivo %s tem a sua frase", (motivo, frase) => {
    motivoDaSaida = motivo;
    abrir();
    expect(screen.getByRole("status")).toHaveTextContent(frase);
  });

  it("abertura normal: nenhuma frase", () => {
    abrir();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("senha errada recusa em português, e o que foi digitado fica", async () => {
    login.mockRejectedValue(Object.assign(new Error("Invalid login credentials"), { code: "invalid_credentials" }));
    const { user } = abrir();
    await user.type(screen.getByLabelText("Usuário"), "exemplo");
    await user.type(screen.getByLabelText("Senha"), "errada");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(login).toHaveBeenCalledWith("exemplo", "errada");
    expect(await screen.findByRole("alert")).toHaveTextContent("Usuário ou senha errados");
    expect(screen.getByLabelText("Usuário")).toHaveValue("exemplo");
  });

  it("mostrar e ocultar a senha, sem enviar o formulário", async () => {
    const { user } = abrir();
    const senha = screen.getByLabelText("Senha");
    expect(senha).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Mostrar a senha" }));
    expect(senha).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Ocultar a senha" }));
    expect(senha).toHaveAttribute("type", "password");
    expect(login).not.toHaveBeenCalled();
  });

  it("'Esqueci a senha' diz que quem redefine é o dono", async () => {
    const { user } = abrir();
    await user.click(screen.getByRole("button", { name: "Esqueci a senha" }));
    expect(screen.getByText(/Quem redefine a senha é o dono/)).toBeInTheDocument();
  });
});

describe("SemConexao", () => {
  it("diz que é a conexão, sem pedir a senha, e deixa tentar e sair", async () => {
    const { user } = renderizar(<SemConexao />);
    expect(screen.getByRole("heading", { name: "Sem conexão" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Senha")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(tentarCarregarPerfil).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Sair deste celular" }));
    expect(logout).toHaveBeenCalledOnce();
  });

  it("a conexão voltou: tenta sozinho, uma vez", async () => {
    const { rerender } = renderizar(<SemConexao />);
    expect(tentarCarregarPerfil).not.toHaveBeenCalled();
    semConexao = false;
    await act(async () => rerender(<SemConexao />));
    await act(async () => rerender(<SemConexao />));
    expect(tentarCarregarPerfil).toHaveBeenCalledOnce();
  });
});

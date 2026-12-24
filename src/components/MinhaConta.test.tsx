// @vitest-environment jsdom
/**
 * #1400: "Sair de todos os aparelhos" na conta de quem está logado, que todo
 * operador alcança pelo próprio nome no pé do menu.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, within } from "@/testes/tela";

const sairDeTodos = vi.fn();
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ sairDeTodos }) }));

const { MinhaConta } = await import("./MinhaConta");

const fechar = vi.fn();
function abrir() {
  return renderizar(
    <MinhaConta operador={{ nome: "Operadora Exemplo", usuario: "exemplo" }} onFechar={fechar} />,
  );
}
const botaoDaConta = () => screen.getByRole("button", { name: "Sair de todos os aparelhos" });
const pergunta = () => screen.getByRole("dialog", { name: "Sair de todos os aparelhos?" });

beforeEach(() => {
  vi.clearAllMocks();
  sairDeTodos.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("MinhaConta — sair de todos os aparelhos", () => {
  it("diz quem está logado, pergunta com a frase e só então sai", async () => {
    const { user } = abrir();
    expect(screen.getByText("Operadora Exemplo")).toBeInTheDocument();
    await user.click(botaoDaConta());
    expect(
      within(pergunta()).getByText("Todos os aparelhos, inclusive este, vão pedir a senha de novo."),
    ).toBeInTheDocument();
    expect(sairDeTodos).not.toHaveBeenCalled();
    await user.click(within(pergunta()).getByRole("button", { name: "Sair de todos" }));
    expect(sairDeTodos).toHaveBeenCalledTimes(1);
  });

  it("Cancelar não sai", async () => {
    const { user } = abrir();
    await user.click(botaoDaConta());
    await user.click(within(pergunta()).getByRole("button", { name: "Cancelar" }));
    expect(sairDeTodos).not.toHaveBeenCalled();
  });

  it("clique duplo chama uma vez só, e a janela não fecha no meio", async () => {
    sairDeTodos.mockReturnValue(new Promise(() => {}));
    const { user } = abrir();
    await user.click(botaoDaConta());
    await user.dblClick(within(pergunta()).getByRole("button", { name: "Sair de todos" }));
    await user.dblClick(screen.getByRole("button", { name: "Saindo…" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(sairDeTodos).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Sair de todos os aparelhos?" })).not.toBeInTheDocument();
    expect(fechar).not.toHaveBeenCalled();
  });

  it("falhou: mostra o erro em português, continua aqui e dá pra tentar de novo", async () => {
    sairDeTodos.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { user } = abrir();
    await user.click(botaoDaConta());
    await user.click(within(pergunta()).getByRole("button", { name: "Sair de todos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/conexão/i);
    expect(botaoDaConta()).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(fechar).toHaveBeenCalled();
  });
});

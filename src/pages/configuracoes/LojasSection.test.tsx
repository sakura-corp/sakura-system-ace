// @vitest-environment jsdom
/**
 * Excluir loja é só do dono da empresa (#1418): a lista não oferece o botão a
 * quem não é, e diz o porquê. A recusa do banco aparece na tela.
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const excluirLoja = vi.fn();
vi.mock("@/lib/lojas", () => ({
  excluirLoja,
  criarLoja: vi.fn(),
  atualizarLoja: vi.fn(),
  atualizarStatusLoja: vi.fn(),
}));

const { LojasSection } = await import("./LojasSection");

const lojas = [{ id: "l1", nome: "Loja Exemplo", cidade: null, uf: null, ativo: true, criado_em: "" }];

function montar(ehDono: boolean) {
  render(<LojasSection lojas={lojas} operadorCriadorId="o1" ehDono={ehDono} onSalvo={async () => {}} />);
}

afterEach(cleanup);

describe("LojasSection: excluir loja", () => {
  it("quem não é o dono não vê o botão, mas inativa e lê o porquê", () => {
    montar(false);
    expect(screen.queryByRole("button", { name: /Excluir a loja/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Inativar a loja/ })).toBeTruthy();
    expect(screen.getByText(/Só o dono da empresa exclui uma loja/)).toBeTruthy();
  });

  it("o dono vê o botão, e a recusa do banco aparece na tela", async () => {
    excluirLoja.mockRejectedValue({ code: "42501", message: "Só uma loja em que ele está." });
    montar(true);
    await userEvent.click(screen.getByRole("button", { name: /Excluir a loja/ }));
    await userEvent.click(screen.getByRole("button", { name: "Excluir loja" }));
    expect(await screen.findByText("Só uma loja em que ele está.")).toBeTruthy();
    expect(screen.queryByText(/Só o dono da empresa exclui uma loja/)).toBeNull();
  });
});

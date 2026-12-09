// @vitest-environment jsdom
/**
 * Aviso de falta de internet na seção de atualizações (#374): só texto,
 * o botão Salvar não é travado (aviso, nunca tranca).
 */
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reiniciarConexaoParaTeste } from "@/hooks/useConexao";
import { renderizar, screen, waitFor } from "@/testes/tela";
import { AtualizacoesComputadorSection } from "./AtualizacoesComputadorSection";

beforeEach(() => {
  reiniciarConexaoParaTeste();
  // A ponte do Electron, de mentira: sem ela a seção diz que só existe no programa instalado.
  (window as unknown as { sakuraApp: unknown }).sakuraApp = {
    canalAtualizacao: async () => "normal",
    definirCanalAtualizacao: async () => undefined,
  };
});

afterEach(() => {
  delete (window as unknown as { sakuraApp?: unknown }).sakuraApp;
});

describe("AtualizacoesComputadorSection — sem internet (#374)", () => {
  it("offline: mostra a frase e o Salvar não é travado por ela", async () => {
    renderizar(<AtualizacoesComputadorSection />);
    await screen.findByRole("button", { name: "Salvar" });
    expect(screen.queryByText(/Sem internet o programa não procura atualização/)).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByText(/Sem internet o programa não procura atualização/)).toBeInTheDocument();
  });
});

describe("AtualizacoesComputadorSection — canal de teste (#1100)", () => {
  it("escolher o canal de teste pede a confirmação na janela do programa", async () => {
    const definir = vi.fn().mockResolvedValue(undefined);
    (window as unknown as { sakuraApp: unknown }).sakuraApp = {
      canalAtualizacao: async () => "normal",
      definirCanalAtualizacao: definir,
    };
    const { user } = renderizar(<AtualizacoesComputadorSection />);
    await screen.findByRole("button", { name: "Salvar" });
    await user.click(screen.getByRole("radio", { name: /teste/i }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await user.click(await screen.findByRole("button", { name: "Cancelar" }));
    expect(definir).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await user.click(await screen.findByRole("button", { name: "Usar o canal de teste" }));
    await waitFor(() => expect(definir).toHaveBeenCalledWith("teste"));
  });
});

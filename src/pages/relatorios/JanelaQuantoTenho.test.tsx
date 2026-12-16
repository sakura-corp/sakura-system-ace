// @vitest-environment jsdom
/**
 * #1177 (revisão do #1279, 14/12): o campo "Valor em reais" recebe o texto do
 * jeito brasileiro, tecla a tecla. Com `type="number"`, "1.500,00" virava
 * "1.5" e gravava R$ 1,50. O esperado é escrito à mão.
 */
import { describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor } from "@/testes/tela";
import { JanelaQuantoTenho } from "./JanelaQuantoTenho";

function montar() {
  const aoSalvar = vi.fn<(valor: number) => Promise<void>>(async () => {});
  const aoFechar = vi.fn();
  const tela = renderizar(<JanelaQuantoTenho atual={null} aoSalvar={aoSalvar} aoFechar={aoFechar} />);
  return { ...tela, aoSalvar, aoFechar };
}

describe("JanelaQuantoTenho: o valor digitado do jeito brasileiro", () => {
  it.each([
    ["1.500,00", 1500],
    ["1.500", 1500],
    ["1500", 1500],
    ["0,50", 0.5],
    ["1,50", 1.5],
    ["1.234,56", 1234.56],
    ["-300,50", -300.5],
  ])("%s grava %s", async (digitado, esperado) => {
    const { user, aoSalvar } = montar();
    await user.type(screen.getByLabelText(/Valor em reais/), digitado);
    await user.click(screen.getByRole("button", { name: /Salvar valor/ }));
    await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(1));
    expect(aoSalvar).toHaveBeenCalledWith(esperado);
  });

  it("mais de 2 casas decimais: recusa com aviso e não grava", async () => {
    const { user, aoSalvar } = montar();
    await user.type(screen.getByLabelText(/Valor em reais/), "1,234");
    await user.click(screen.getByRole("button", { name: /Salvar valor/ }));
    expect(await screen.findByText(/no máximo 2 casas depois da vírgula/)).toBeInTheDocument();
    expect(aoSalvar).not.toHaveBeenCalled();
  });

  it("abre com o valor de agora escrito com vírgula", () => {
    renderizar(
      <JanelaQuantoTenho
        atual={{ loja_id: "l1", valor: 1500.5, informado_em: "2026-12-14", atualizado_em: "2026-12-14T12:00:00Z" } as never}
        aoSalvar={async () => {}}
        aoFechar={() => {}}
      />,
    );
    expect(screen.getByLabelText(/Valor em reais/)).toHaveValue("1500,50");
  });
});

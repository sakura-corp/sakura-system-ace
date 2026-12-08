// @vitest-environment jsdom
/**
 * Teste de TELA do "Liberar mesmo assim" (#1108): o link discreto e a janela
 * com o que será liberado, os 3 motivos prontos e o campo do motivo.
 *
 * O que fica guardado:
 * - o link só abre a janela; nada é gravado antes de "Liberar";
 * - a janela diz o que está sendo liberado;
 * - os motivos prontos preenchem o campo com um clique;
 * - o motivo é obrigatório (a mesma regra do banco): vazio, curto ou longo
 *   demais não grava e diz o porquê;
 * - Liberar grava com o motivo sem as sobras dos lados, e a janela fecha;
 * - erro de quem grava aparece na janela, que continua aberta;
 * - Esc cancela só esta janela e não grava.
 */
import { describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import { LiberarMesmoAssim } from "./LiberarMesmoAssim";

function montar(aoLiberar = vi.fn().mockResolvedValue(undefined)) {
  const tela = renderizar(<LiberarMesmoAssim itens={["KM de entrada", "Veículo"]} aoLiberar={aoLiberar} />);
  return { ...tela, aoLiberar };
}

async function abrir(user: ReturnType<typeof montar>["user"]) {
  await user.click(screen.getByRole("button", { name: "Liberar mesmo assim" }));
  return screen.findByRole("dialog", { name: "Liberar mesmo assim?" });
}

describe("LiberarMesmoAssim (#1108)", () => {
  it("só o link aparece; abrir a janela não grava nada", async () => {
    const { user, aoLiberar } = montar();
    expect(screen.queryByRole("dialog")).toBeNull();
    const janela = await abrir(user);
    expect(within(janela).getByText("KM de entrada")).toBeInTheDocument();
    expect(within(janela).getByText("Veículo")).toBeInTheDocument();
    expect(aoLiberar).not.toHaveBeenCalled();
  });

  it("os três motivos prontos estão lá, e um clique preenche o campo", async () => {
    const { user } = montar();
    const janela = await abrir(user);
    const prontos = within(janela).getByRole("group", { name: "Motivos prontos" });
    expect(within(prontos).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "odômetro quebrado",
      "carro guinchado",
      "cortesia",
    ]);
    await user.click(within(prontos).getByRole("button", { name: "carro guinchado" }));
    expect(within(janela).getByRole("textbox", { name: "Motivo" })).toHaveValue("carro guinchado");
  });

  it("motivo vazio não grava e diz o que falta; o campo fica com o foco", async () => {
    const { user, aoLiberar } = montar();
    const janela = await abrir(user);
    await user.click(within(janela).getByRole("button", { name: "Liberar" }));
    expect(within(janela).getByRole("alert")).toHaveTextContent("Diga o motivo da liberação");
    expect(aoLiberar).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(within(janela).getByRole("textbox", { name: "Motivo" }));
  });

  it("motivo de 2 letras (com espaços) não passa; o de 201 também não", async () => {
    const { user, aoLiberar } = montar();
    const janela = await abrir(user);
    const campo = within(janela).getByRole("textbox", { name: "Motivo" });
    await user.type(campo, "  ab  ");
    await user.click(within(janela).getByRole("button", { name: "Liberar" }));
    expect(within(janela).getByRole("alert")).toHaveTextContent("pelo menos 3");
    await user.clear(campo);
    await user.click(campo);
    await user.paste("x".repeat(201));
    await user.click(within(janela).getByRole("button", { name: "Liberar" }));
    expect(within(janela).getByRole("alert")).toHaveTextContent("no máximo 200");
    expect(aoLiberar).not.toHaveBeenCalled();
  });

  it("com o motivo de um clique, Liberar grava e a janela fecha", async () => {
    const { user, aoLiberar } = montar();
    const janela = await abrir(user);
    await user.click(within(janela).getByRole("button", { name: "cortesia" }));
    await user.click(within(janela).getByRole("button", { name: "Liberar" }));
    await waitFor(() => expect(aoLiberar).toHaveBeenCalledWith("cortesia"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("motivo escrito vai sem os espaços das pontas, e o Enter libera", async () => {
    const { user, aoLiberar } = montar();
    const janela = await abrir(user);
    await user.type(within(janela).getByRole("textbox", { name: "Motivo" }), "  cliente antigo  {Enter}");
    await waitFor(() => expect(aoLiberar).toHaveBeenCalledWith("cliente antigo"));
  });

  it("erro de quem grava aparece na janela, que continua aberta", async () => {
    const { user } = montar(vi.fn().mockRejectedValue(new Error("Você não tem permissão pra liberar.")));
    const janela = await abrir(user);
    await user.click(within(janela).getByRole("button", { name: "cortesia" }));
    await user.click(within(janela).getByRole("button", { name: "Liberar" }));
    expect(await within(janela).findByRole("alert")).toHaveTextContent("Você não tem permissão pra liberar.");
    expect(screen.getByRole("dialog", { name: "Liberar mesmo assim?" })).toBeInTheDocument();
  });

  it("Esc cancela, sem gravar", async () => {
    const { user, aoLiberar } = montar();
    const janela = await abrir(user);
    await user.click(within(janela).getByRole("button", { name: "cortesia" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(aoLiberar).not.toHaveBeenCalled();
  });
});

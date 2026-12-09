// @vitest-environment jsdom
/**
 * Tarefa #1244: o formulário deixava salvar um operador sem nenhuma loja, e o
 * operador ficava trancado fora (lista vazia, sem cadastrar cliente).
 */
import { describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import { OperadorForm } from "./OperadorForm";

const lojaA = { id: "loja-a", nome: "Loja A", cidade: "Cidade Teste" };
const lojaB = { id: "loja-b", nome: "Loja B", cidade: "Cidade Teste" };
const operador = {
  id: "op-1",
  nome: "Admin Teste",
  usuario: "admin",
  admin: true,
  ativo: true,
  permissoes: [],
};

describe("OperadorForm: lojas do operador", () => {
  it("não salva sem nenhuma loja marcada e diz o porquê", async () => {
    const onSalvar = vi.fn();
    const { user } = renderizar(
      <OperadorForm
        operadorExistente={operador as never}
        lojasDisponiveis={[lojaA, lojaB] as never}
        lojaIdsExistente={["loja-a"]}
        onSalvar={onSalvar}
        onCancelar={() => {}}
      />,
    );
    await user.click(screen.getByRole("checkbox", { name: "Loja A" }));
    await user.click(screen.getByRole("button", { name: "Salvar operador" }));

    expect(await screen.findByText("Marque pelo menos uma loja para o operador.")).toBeInTheDocument();
    expect(onSalvar).not.toHaveBeenCalled();
  });

  it("com uma loja só na empresa, um operador que ficou sem loja volta a ter ela ao salvar", async () => {
    const onSalvar = vi.fn().mockResolvedValue(undefined);
    const { user } = renderizar(
      <OperadorForm
        operadorExistente={operador as never}
        lojasDisponiveis={[lojaA] as never}
        lojaIdsExistente={[]}
        onSalvar={onSalvar}
        onCancelar={() => {}}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Salvar operador" }));

    expect(onSalvar).toHaveBeenCalledTimes(1);
    expect(onSalvar.mock.calls[0][2]).toEqual(["loja-a"]);
  });
});

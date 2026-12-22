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

describe("OperadorForm: permissões do dia a dia (Leva 9 · 0.4)", () => {
  // 0105 compatível: as finas moram na coluna `permissoes_finas`, fora da
  // lista de módulos + extras.
  const atendimento = {
    id: "op-2",
    nome: "Atendimento Teste",
    usuario: "atendimento",
    admin: false,
    ativo: true,
    permissoes: ["painel", "ordens_servico"],
    permissoes_finas: ["os_faturar", "os_comercial"],
  };

  it("mostra as quatro caixinhas com nome de dono de oficina, marcadas as que o operador já tem", () => {
    renderizar(
      <OperadorForm
        operadorExistente={atendimento as never}
        lojasDisponiveis={[lojaA] as never}
        lojaIdsExistente={["loja-a"]}
        onSalvar={vi.fn()}
        onCancelar={() => {}}
      />,
    );
    expect(screen.getByRole("checkbox", { name: "Faturar e receber" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Preço, desconto e aprovar orçamento" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Ver custo e lucro" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Só consulta" })).not.toBeChecked();
  });

  it("salvar sem mexer nelas NÃO as apaga, e elas saem fora da lista", async () => {
    const onSalvar = vi.fn().mockResolvedValue(undefined);
    const { user } = renderizar(
      <OperadorForm
        operadorExistente={atendimento as never}
        lojasDisponiveis={[lojaA] as never}
        lojaIdsExistente={["loja-a"]}
        onSalvar={onSalvar}
        onCancelar={() => {}}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Salvar operador" }));
    expect(onSalvar).toHaveBeenCalledTimes(1);
    expect([...onSalvar.mock.calls[0][0].permissoes].sort()).toEqual([
      "ordens_servico",
      "painel",
    ]);
    expect([...onSalvar.mock.calls[0][0].permissoes_finas].sort()).toEqual([
      "os_comercial",
      "os_faturar",
    ]);
  });

  it("marcar uma caixinha nova entra na coluna, não na lista dos módulos", async () => {
    const onSalvar = vi.fn().mockResolvedValue(undefined);
    const { user } = renderizar(
      <OperadorForm
        operadorExistente={atendimento as never}
        lojasDisponiveis={[lojaA] as never}
        lojaIdsExistente={["loja-a"]}
        onSalvar={onSalvar}
        onCancelar={() => {}}
      />,
    );
    await user.click(screen.getByRole("checkbox", { name: "Ver custo e lucro" }));
    await user.click(screen.getByRole("button", { name: "Salvar operador" }));
    expect(onSalvar.mock.calls[0][0].permissoes_finas).toContain("ver_custo");
    expect(onSalvar.mock.calls[0][0].permissoes).not.toContain("ver_custo");
  });

  it("salvar NÃO apaga chave sem caixinha na tela (liberar_conferencia e futuras)", async () => {
    const onSalvar = vi.fn().mockResolvedValue(undefined);
    const { user } = renderizar(
      <OperadorForm
        operadorExistente={
          {
            ...atendimento,
            permissoes: [...atendimento.permissoes, "liberar_conferencia", "chave_futura"],
          } as never
        }
        lojasDisponiveis={[lojaA] as never}
        lojaIdsExistente={["loja-a"]}
        onSalvar={onSalvar}
        onCancelar={() => {}}
      />,
    );
    // Mexer numa caixinha da tela e salvar: era exatamente aí que a
    // `liberar_conferencia` sumia.
    await user.click(screen.getByRole("checkbox", { name: "Ver custo e lucro" }));
    await user.click(screen.getByRole("button", { name: "Salvar operador" }));
    expect(onSalvar).toHaveBeenCalledTimes(1);
    expect([...onSalvar.mock.calls[0][0].permissoes].sort()).toEqual([
      "chave_futura",
      "liberar_conferencia",
      "ordens_servico",
      "painel",
    ]);
    expect([...onSalvar.mock.calls[0][0].permissoes_finas].sort()).toEqual([
      "os_comercial",
      "os_faturar",
      "ver_custo",
    ]);
  });

  it("banco antigo: fina ainda na lista marca a caixinha e ao salvar vai pra coluna", async () => {
    const onSalvar = vi.fn().mockResolvedValue(undefined);
    const { user } = renderizar(
      <OperadorForm
        operadorExistente={
          {
            ...atendimento,
            permissoes: ["painel", "ordens_servico", "os_faturar", "liberar_conferencia"],
            permissoes_finas: undefined,
          } as never
        }
        lojasDisponiveis={[lojaA] as never}
        lojaIdsExistente={["loja-a"]}
        onSalvar={onSalvar}
        onCancelar={() => {}}
      />,
    );
    expect(screen.getByRole("checkbox", { name: "Faturar e receber" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Salvar operador" }));
    expect(onSalvar).toHaveBeenCalledTimes(1);
    expect([...onSalvar.mock.calls[0][0].permissoes].sort()).toEqual([
      "liberar_conferencia",
      "ordens_servico",
      "painel",
    ]);
    expect(onSalvar.mock.calls[0][0].permissoes_finas).toEqual(["os_faturar"]);
  });

  it("desmarcar a caixinha fina tira da coluna (não volta pra lista)", async () => {
    const onSalvar = vi.fn().mockResolvedValue(undefined);
    const { user } = renderizar(
      <OperadorForm
        operadorExistente={atendimento as never}
        lojasDisponiveis={[lojaA] as never}
        lojaIdsExistente={["loja-a"]}
        onSalvar={onSalvar}
        onCancelar={() => {}}
      />,
    );
    await user.click(screen.getByRole("checkbox", { name: "Faturar e receber" }));
    await user.click(screen.getByRole("button", { name: "Salvar operador" }));
    expect(onSalvar.mock.calls[0][0].permissoes_finas).toEqual(["os_comercial"]);
    expect(onSalvar.mock.calls[0][0].permissoes).not.toContain("os_faturar");
  });

  it("administrador não vê as caixinhas (já passa em todas)", () => {
    renderizar(
      <OperadorForm
        operadorExistente={operador as never}
        lojasDisponiveis={[lojaA] as never}
        lojaIdsExistente={["loja-a"]}
        onSalvar={vi.fn()}
        onCancelar={() => {}}
      />,
    );
    expect(screen.queryByRole("checkbox", { name: "Faturar e receber" })).not.toBeInTheDocument();
  });
});

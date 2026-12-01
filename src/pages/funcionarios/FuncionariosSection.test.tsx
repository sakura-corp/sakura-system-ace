// @vitest-environment jsdom
/**
 * Teste de TELA da lista de funcionários (molde de lista, #1099; antes, a
 * tarefa 14 do visual novo, #990).
 *
 * O que este teste prova: clicar no nome abre o perfil; "Editar dados" e
 * "Inativar/Reativar" continuam existindo (no "⋯") e fazendo o que faziam; a
 * busca acha pelo cargo; e o cadastro sem nome é recusado com a mensagem E o
 * campo marcado, agora na ficha em janela, sem abas.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { renderizar, screen } from "@/testes/tela";
import type { Funcionario } from "@/types/funcionario";

const atualizarFuncionario = vi.fn();
const criarFuncionario = vi.fn();
vi.mock("@/lib/funcionarios", () => ({
  atualizarFuncionario: (...a: unknown[]) => atualizarFuncionario(...a),
  criarFuncionario: (...a: unknown[]) => criarFuncionario(...a),
}));

const { FuncionariosSection } = await import("./FuncionariosSection");

const ana = { id: "f1", nome: "Ana", cargo: "Mecânica", ativo: true, operador: null } as unknown as Funcionario;
const rui = { id: "f2", nome: "Rui", cargo: "Vendedor", ativo: false, operador: null } as unknown as Funcionario;

function montar() {
  const onRecarregar = vi.fn().mockResolvedValue(undefined);
  const aoAbrir = vi.fn();
  function ComBusca() {
    const [busca, setBusca] = useState("");
    return (
      <FuncionariosSection
        funcionarios={[ana, rui]}
        lojaId="l"
        aoAbrir={aoAbrir}
        busca={busca}
        aoBuscar={setBusca}
        onRecarregar={onRecarregar}
      />
    );
  }
  const r = renderizar(<ComBusca />);
  return { ...r, onRecarregar, aoAbrir };
}

beforeEach(() => {
  atualizarFuncionario.mockReset().mockResolvedValue(undefined);
  criarFuncionario.mockReset().mockResolvedValue(undefined);
});

describe("FuncionariosSection", () => {
  it("marca quem está inativo com palavra, não só com cor", () => {
    montar();
    expect(screen.getByText("Inativo")).toBeInTheDocument();
  });

  it("clicar no nome abre o perfil do funcionário", async () => {
    const { user, aoAbrir } = montar();
    await user.click(screen.getByRole("button", { name: /^Ana/ }));
    expect(aoAbrir).toHaveBeenCalledWith(ana);
  });

  it("inativa pelo menu de três pontos", async () => {
    const { user, onRecarregar } = montar();
    await user.click(screen.getByRole("button", { name: "Mais ações — o funcionário Ana" }));
    await user.click(screen.getByRole("menuitem", { name: "Inativar" }));

    expect(atualizarFuncionario).toHaveBeenCalledWith("f1", { ativo: false });
    expect(onRecarregar).toHaveBeenCalled();
  });

  it("reativa quem está inativo, pelo mesmo menu", async () => {
    const { user } = montar();
    await user.click(screen.getByRole("button", { name: "Mais ações — o funcionário Rui" }));
    await user.click(screen.getByRole("menuitem", { name: "Reativar" }));

    expect(atualizarFuncionario).toHaveBeenCalledWith("f2", { ativo: true });
  });

  it("Editar dados abre a ficha numa janela, com Dados gerais e Família em seções (sem abas)", async () => {
    const { user } = montar();
    await user.click(screen.getByRole("button", { name: "Mais ações — o funcionário Ana" }));
    await user.click(screen.getByRole("menuitem", { name: "Editar dados" }));

    const janela = screen.getByRole("dialog", { name: "Editar dados de Ana" });
    expect(janela).toContainElement(screen.getByDisplayValue("Ana"));
    expect(screen.getByRole("heading", { name: "Dados gerais" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Família" })).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("a busca acha pelo cargo", async () => {
    const { user } = montar();
    await user.type(screen.getByRole("searchbox", { name: "Buscar funcionário" }), "vende");
    expect(screen.getByRole("button", { name: /^Rui/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Ana/ })).not.toBeInTheDocument();
  });

  it("recusa o cadastro sem nome: mensagem escrita e campo marcado como inválido", async () => {
    const { user } = montar();
    await user.click(screen.getByRole("button", { name: "Novo funcionário" }));
    await user.click(screen.getByRole("button", { name: "Salvar funcionário" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/nome/i);
    expect(screen.getByRole("textbox", { name: /^Nome\s\(obrigatório\)/ })).toHaveAttribute("aria-invalid", "true");
    expect(criarFuncionario).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
/**
 * Teste de TELA da lista de Fornecedores (#969, #1098): a busca acha o
 * fornecedor, o formulário abre em janela com o foco no primeiro campo e
 * excluir passa pela janela de confirmação do programa (nunca o quadro do navegador).
 */
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { Fornecedor } from "@/types/fornecedor";

vi.mock("@/lib/fornecedores", () => ({
  criarFornecedor: vi.fn(),
  atualizarFornecedor: vi.fn(),
  atualizarStatusFornecedor: vi.fn(),
  excluirFornecedor: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const lib = await import("@/lib/fornecedores");
const { FornecedoresSection } = await import("./FornecedoresSection");

const DISTRIBUIDORA: Fornecedor = {
  id: "f-1",
  nome: "Distribuidora Exemplo",
  cnpj: null,
  telefone: null,
  email: null,
  cep: null,
  rua: null,
  numero: null,
  bairro: null,
  cidade: null,
  uf: null,
  ativo: true,
  criado_em: "2026-01-01T00:00:00.000Z",
  prazo_entrega_dias: null,
  pedido_minimo: null,
};
const ATACADO: Fornecedor = { ...DISTRIBUIDORA, id: "f-2", nome: "Atacado Segundo", cidade: "Matão", uf: "SP" };

beforeEach(() => {
  vi.mocked(lib.excluirFornecedor).mockReset();
});

// A busca mora na página (revisão do #1228); aqui, um estado no lugar dela.
function ComBusca(props: { fornecedores: Fornecedor[]; aoAbrir: (f: Fornecedor) => void }) {
  const [busca, setBusca] = useState("");
  return (
    <FornecedoresSection
      {...props}
      busca={busca}
      aoBuscar={setBusca}
      onRecarregar={vi.fn().mockResolvedValue(undefined)}
    />
  );
}

function montar(fornecedores: Fornecedor[] = [DISTRIBUIDORA], aoAbrir = vi.fn()) {
  return renderizar(<ComBusca fornecedores={fornecedores} aoAbrir={aoAbrir} />);
}

describe("FornecedoresSection — busca (#1098)", () => {
  it("digitar parte do nome deixa só o fornecedor certo na lista", async () => {
    const { user } = montar([DISTRIBUIDORA, ATACADO]);
    expect(screen.getByText("Distribuidora Exemplo")).toBeInTheDocument();
    expect(screen.getByText("Atacado Segundo")).toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: /Buscar fornecedor/ }), "atacad");

    expect(screen.getByText("Atacado Segundo")).toBeInTheDocument();
    expect(screen.queryByText("Distribuidora Exemplo")).toBeNull();
  });

  it("clicar no nome abre o perfil daquele fornecedor", async () => {
    const aoAbrir = vi.fn();
    const { user } = montar([DISTRIBUIDORA, ATACADO], aoAbrir);
    await user.click(screen.getByRole("button", { name: /^Atacado Segundo/ }));
    expect(aoAbrir).toHaveBeenCalledWith(ATACADO);
  });

  it("sem fornecedor nenhum: a frase e o botão pra começar", () => {
    montar([]);
    expect(screen.getByText("Nenhum fornecedor cadastrado ainda.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Novo fornecedor" }).length).toBeGreaterThan(0);
  });
});

describe("FornecedoresSection — o formulário em janela", () => {
  it("o Editar do menu abre a janela com os dados e o foco no primeiro campo", async () => {
    const { user } = montar();
    await user.click(screen.getByRole("button", { name: /^Mais ações .*Distribuidora Exemplo/ }));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));

    const janela = await screen.findByRole("dialog");
    const nome = within(janela).getByDisplayValue("Distribuidora Exemplo");
    expect(document.activeElement).toBe(nome);
  });

  it("editar um fornecedor inativo e salvar não reativa ele (revisão do #1228)", async () => {
    vi.mocked(lib.atualizarFornecedor).mockReset().mockResolvedValue(undefined);
    const inativo = { ...DISTRIBUIDORA, ativo: false };
    const { user } = montar([inativo]);
    await user.click(screen.getByRole("button", { name: /^Mais ações .*Distribuidora Exemplo/ }));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));
    const janela = await screen.findByRole("dialog");
    await user.click(within(janela).getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(lib.atualizarFornecedor).toHaveBeenCalledTimes(1));
    expect(vi.mocked(lib.atualizarFornecedor).mock.calls[0][1]).not.toHaveProperty("ativo");
  });

  it('o "Novo fornecedor" do topo também abre a janela, com o foco dentro dela', async () => {
    const { user } = montar();
    await user.click(screen.getAllByRole("button", { name: "Novo fornecedor" })[0]);
    const janela = await screen.findByRole("dialog");
    expect(within(janela).getByRole("button", { name: "Salvar fornecedor" })).toBeInTheDocument();
    expect(document.activeElement?.closest("[role=dialog]")).toBe(janela);
  });

  it("fechar e editar outro mostra os dados do outro, nunca os do anterior (#969)", async () => {
    const { user } = montar([DISTRIBUIDORA, ATACADO]);
    await user.click(screen.getByRole("button", { name: /^Mais ações .*Distribuidora Exemplo/ }));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: /^Mais ações .*Atacado Segundo/ }));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));

    expect(await screen.findByDisplayValue("Atacado Segundo")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Distribuidora Exemplo")).toBeNull();
  });
});

describe("FornecedoresSection — excluir (#1098)", () => {
  async function pedirExclusao() {
    const confirmar = vi.spyOn(window, "confirm");
    const tela = montar([DISTRIBUIDORA, ATACADO]);
    await tela.user.click(screen.getByRole("button", { name: /^Mais ações .*Atacado Segundo/ }));
    await tela.user.click(screen.getByRole("menuitem", { name: "Excluir fornecedor" }));
    return { ...tela, confirmar };
  }

  it("abre a janela do programa com o nome e só exclui depois de confirmar", async () => {
    vi.mocked(lib.excluirFornecedor).mockResolvedValue(undefined);
    const { user, confirmar } = await pedirExclusao();

    const janela = await screen.findByRole("dialog");
    expect(within(janela).getByText(/Excluir o fornecedor Atacado Segundo\?/)).toBeInTheDocument();
    expect(lib.excluirFornecedor).not.toHaveBeenCalled();

    await user.click(within(janela).getByRole("button", { name: "Excluir fornecedor" }));
    await waitFor(() => expect(lib.excluirFornecedor).toHaveBeenCalledWith("f-2"));
    expect(confirmar).not.toHaveBeenCalled();
  });

  it("cancelar a janela não exclui nada", async () => {
    const { user } = await pedirExclusao();
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    expect(lib.excluirFornecedor).not.toHaveBeenCalled();
  });

  it("fornecedor com pedido de compra: explica por que não dá pra excluir", async () => {
    vi.mocked(lib.excluirFornecedor).mockRejectedValue(
      new Error('violates foreign key "pedidos_compra_fornecedor_id_fkey"'),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { user } = await pedirExclusao();
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Excluir fornecedor" }));
    expect(await screen.findByText(/já tem Pedidos de Compra vinculados/)).toBeInTheDocument();
  });
});

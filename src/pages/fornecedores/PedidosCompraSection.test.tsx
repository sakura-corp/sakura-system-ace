// @vitest-environment jsdom
/**
 * Teste de TELA da aba Pedidos de compra (#1098): "Receber" fica à vista no
 * topo (o único laranja), e leva ao recebimento do pedido que está esperando;
 * com vários abertos, pergunta qual chegou; cancelar passa pela janela do
 * programa (nunca o quadro do navegador).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { PedidoCompra } from "@/types/pedidoCompra";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    lojaAtual: { id: "loja-1", nome: "Loja Teste" },
    operador: { id: "op-1", admin: false, permissoes: ["fornecedores"] },
  }),
}));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: vi.fn().mockResolvedValue({}),
  registrarMensagemAberta: vi.fn(),
  textoDoModelo: () => "",
}));
vi.mock("@/lib/pedidosCompra", () => ({
  cancelarPedido: vi.fn().mockResolvedValue(undefined),
  criarPedido: vi.fn(),
  receberItensPedido: vi.fn(),
}));

const lib = await import("@/lib/pedidosCompra");
const { PedidosCompraSection } = await import("./PedidosCompraSection");

function pedido(id: string, numero: number, status: PedidoCompra["status"], fornecedor: string): PedidoCompra {
  return {
    id,
    numero,
    loja_id: "loja-1",
    fornecedor_id: `f-${id}`,
    status,
    data_pedido: "2026-11-14",
    observacao: null,
    operador_id: null,
    criado_em: "2026-11-14T10:00:00.000Z",
    fornecedor: { nome: fornecedor },
    itens: [
      {
        id: `i-${id}`,
        pedido_id: id,
        peca_id: "peca-1",
        quantidade_pedida: 10,
        quantidade_recebida: 0,
        preco_unitario: 50,
        peca: { descricao: "Pneu 175/70 R14", unidade: "UN" },
      },
    ],
  } as unknown as PedidoCompra;
}

function montar(pedidos: PedidoCompra[]) {
  return renderizar(
    <PedidosCompraSection
      pedidos={pedidos}
      fornecedores={[]}
      pecas={[]}
      depositos={[]}
      lojaId="loja-1"
      operadorId="op-1"
      onRecarregar={vi.fn().mockResolvedValue(undefined)}
    />,
  );
}

beforeEach(() => {
  vi.mocked(lib.cancelarPedido).mockClear();
});

describe('PedidosCompraSection — o "Receber" do topo', () => {
  it("com um pedido aberto, abre o recebimento dele direto", async () => {
    const { user } = montar([pedido("a", 34, "pendente", "Pirelli"), pedido("b", 35, "recebido", "Michelin")]);
    await user.click(screen.getByRole("button", { name: "Receber" }));
    expect(await screen.findByRole("dialog", { name: "Receber Pedido 34" })).toBeInTheDocument();
  });

  it("com vários abertos, pergunta qual chegou e abre o escolhido", async () => {
    const { user } = montar([pedido("a", 34, "pendente", "Pirelli"), pedido("b", 35, "parcial", "Michelin")]);
    await user.click(screen.getByRole("button", { name: "Receber" }));

    const escolha = await screen.findByRole("dialog", { name: "Qual pedido chegou?" });
    expect(within(escolha).getByRole("button", { name: /Pedido 34 — Pirelli/ })).toBeInTheDocument();
    await user.click(within(escolha).getByRole("button", { name: /Pedido 35 — Michelin/ }));

    expect(await screen.findByRole("dialog", { name: "Receber Pedido 35" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Qual pedido chegou?" })).toBeNull();
  });

  it("sem pedido esperando, o botão fica desligado e diz por quê", () => {
    montar([pedido("b", 35, "recebido", "Michelin")]);
    const botao = screen.getByRole("button", { name: "Receber" });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAttribute("title", "Nenhum pedido esperando");
  });

  it("o Importar XML e o Novo pedido ficam à vista, sem abrir menu", () => {
    montar([pedido("a", 34, "pendente", "Pirelli")]);
    expect(screen.getByRole("button", { name: /Importar XML de nota fiscal/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Novo pedido/ })).toBeInTheDocument();
  });
});

describe("PedidosCompraSection — cancelar o pedido", () => {
  async function pedirCancelamento() {
    const confirmar = vi.spyOn(window, "confirm");
    const tela = montar([pedido("a", 34, "pendente", "Pirelli")]);
    await tela.user.click(screen.getByRole("button", { name: /^Mais ações .*Pedido 34/ }));
    await tela.user.click(screen.getByRole("menuitem", { name: "Cancelar pedido" }));
    return { ...tela, confirmar };
  }

  it("abre a janela do programa com o nome do pedido e só cancela depois de confirmar", async () => {
    const { user, confirmar } = await pedirCancelamento();
    const janela = await screen.findByRole("dialog");
    expect(within(janela).getByText(/Cancelar o pedido Pedido 34\?/)).toBeInTheDocument();
    expect(lib.cancelarPedido).not.toHaveBeenCalled();

    await user.click(within(janela).getByRole("button", { name: "Cancelar pedido" }));
    await waitFor(() => expect(lib.cancelarPedido).toHaveBeenCalledWith("a"));
    expect(confirmar).not.toHaveBeenCalled();
  });

  it("desistir na janela não cancela nada", async () => {
    const { user } = await pedirCancelamento();
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    expect(lib.cancelarPedido).not.toHaveBeenCalled();
  });
});

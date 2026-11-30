// @vitest-environment jsdom
/**
 * Teste de TELA da aba Pedidos de compra (#1098): "Receber" fica à vista no
 * topo (o único laranja), e leva ao recebimento do pedido que está esperando;
 * com vários abertos, pergunta qual chegou; cancelar passa pela janela do
 * programa (nunca o quadro do navegador).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { Fornecedor } from "@/types/fornecedor";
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
const abrirConversaWhatsapp = vi.fn();
vi.mock("@/lib/whatsapp", () => ({
  abrirConversaWhatsapp: (...a: unknown[]) => abrirConversaWhatsapp(...a),
}));
vi.mock("@/lib/pedidosCompra", () => ({
  cancelarPedido: vi.fn().mockResolvedValue(undefined),
  criarPedido: vi.fn(),
  receberItensPedido: vi.fn(),
}));

const lib = await import("@/lib/pedidosCompra");
const modelos = await import("@/lib/modelosWhatsapp");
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

function montar(pedidos: PedidoCompra[], fornecedores: Fornecedor[] = []) {
  return renderizar(
    <PedidosCompraSection
      pedidos={pedidos}
      fornecedores={fornecedores}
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
  vi.mocked(modelos.registrarMensagemAberta).mockClear();
  abrirConversaWhatsapp.mockReset().mockResolvedValue(undefined);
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

describe("PedidosCompraSection — a linha do pedido (revisão do #1228)", () => {
  const fornecedor = (id: string, telefone: string | null) =>
    ({ id, nome: "Pirelli", telefone, ativo: true }) as unknown as Fornecedor;

  it('na linha fica só o "Receber"; o "⋯" tem "Enviar pelo WhatsApp" e "Cancelar pedido"', async () => {
    const { user } = montar([pedido("a", 34, "pendente", "Pirelli")], [fornecedor("f-a", "(16) 99999-0000")]);
    expect(screen.getByRole("button", { name: /^Receber .*Pedido 34/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Enviar/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: /^Mais ações .*Pedido 34/ }));
    const itens = screen.getAllByRole("menuitem").map((item) => item.textContent?.trim());
    expect(itens).toEqual(["Enviar pelo WhatsApp", "Cancelar pedido"]);
  });

  it("Enviar pelo WhatsApp abre a conversa com o telefone do fornecedor e registra a abertura", async () => {
    const { user } = montar([pedido("a", 34, "pendente", "Pirelli")], [fornecedor("f-a", "(16) 99999-0000")]);
    await user.click(screen.getByRole("button", { name: /^Mais ações .*Pedido 34/ }));
    await user.click(screen.getByRole("menuitem", { name: "Enviar pelo WhatsApp" }));

    await waitFor(() => expect(abrirConversaWhatsapp).toHaveBeenCalledWith("(16) 99999-0000", expect.any(String)));
    await waitFor(() =>
      expect(modelos.registrarMensagemAberta).toHaveBeenCalledWith("loja-1", "pedido_compra", "a", "(16) 99999-0000", "op-1"),
    );
  });

  it("fornecedor sem telefone: o item fica desligado", async () => {
    const { user } = montar([pedido("a", 34, "pendente", "Pirelli")], [fornecedor("f-a", null)]);
    await user.click(screen.getByRole("button", { name: /^Mais ações .*Pedido 34/ }));
    expect(screen.getByRole("menuitem", { name: "Enviar pelo WhatsApp" })).toBeDisabled();
  });

  it("não deu pra abrir o WhatsApp: o erro aparece na tela e nada é registrado", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    abrirConversaWhatsapp.mockRejectedValue(new Error("WhatsApp não abriu"));
    const { user } = montar([pedido("a", 34, "pendente", "Pirelli")], [fornecedor("f-a", "(16) 99999-0000")]);
    await user.click(screen.getByRole("button", { name: /^Mais ações .*Pedido 34/ }));
    await user.click(screen.getByRole("menuitem", { name: "Enviar pelo WhatsApp" }));

    expect(await screen.findByText(/WhatsApp não abriu/)).toBeInTheDocument();
    expect(modelos.registrarMensagemAberta).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
/**
 * Teste de TELA do perfil do fornecedor (#1098): o "quanto a loja deve" é a
 * soma das contas a pagar abertas DELE (a paga e a de outro fornecedor não
 * entram), com o atrasado e o que vence logo escritos com palavra; sem a
 * permissão de Contas a Pagar o número principal vira o total comprado; e
 * excluir passa pela janela do programa.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { ContaPagar } from "@/types/contaPagar";
import type { Fornecedor } from "@/types/fornecedor";
import type { PedidoCompra } from "@/types/pedidoCompra";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ lojaAtual: { id: "loja-1", nome: "Loja Teste" } }) }));
vi.mock("@/lib/fornecedores", () => ({
  atualizarFornecedor: vi.fn(),
  atualizarStatusFornecedor: vi.fn(),
  excluirFornecedor: vi.fn(),
}));

const lib = await import("@/lib/fornecedores");
const { PerfilDoFornecedor } = await import("./PerfilDoFornecedor");

const base = {
  cnpj: "12.345.678/0001-90",
  telefone: "(16) 99999-0000",
  email: "vendas@pirelli.exemplo",
  cep: null,
  rua: "Rua das Flores",
  numero: "10",
  bairro: "Centro",
  cidade: "Matão",
  uf: "SP",
  ativo: true,
  criado_em: "2026-01-01T00:00:00.000Z",
  prazo_entrega_dias: null,
  pedido_minimo: null,
};
const PIRELLI: Fornecedor = { ...base, id: "f-1", nome: "Pirelli" };
const OUTRO: Fornecedor = { ...base, id: "f-2", nome: "Michelin" };

const HOJE = "2026-11-28";

function conta(id: string, descricao: string, valor: number, vencimento: string, status: "pendente" | "paga" = "pendente") {
  return { id, descricao, valor, vencimento, status } as unknown as ContaPagar;
}

const CONTAS: ContaPagar[] = [
  conta("c1", "NF 10 — Pirelli (1/2)", 100, "2026-11-10"), // atrasada
  conta("c2", "Boleto Pirelli", 50.5, "2026-12-02"), // vence logo
  conta("c3", "NF 9 — Pirelli (1/1)", 999, "2026-10-01", "paga"), // paga: não entra
  conta("c4", "NF 77 — Michelin (1/1)", 777, "2026-12-01"), // de outro fornecedor: não entra
];

function pedido(id: string, numero: number, fornecedorId: string, status: PedidoCompra["status"], data: string, recebida: number) {
  return {
    id,
    numero,
    fornecedor_id: fornecedorId,
    status,
    data_pedido: data,
    itens: [
      {
        id: `i-${id}`,
        peca_id: "p-1",
        quantidade_pedida: 10,
        quantidade_recebida: recebida,
        preco_unitario: 20,
        peca: { descricao: "Pneu 175/70 R13", unidade: "UN" },
      },
    ],
  } as unknown as PedidoCompra;
}

const PEDIDOS: PedidoCompra[] = [
  pedido("p1", 1, "f-1", "recebido", "2026-11-05", 10),
  pedido("p2", 2, "f-1", "pendente", "2026-11-20", 0),
  pedido("p3", 3, "f-2", "recebido", "2026-11-22", 10),
];

function montar(contas: ContaPagar[] | null, fornecedor = PIRELLI) {
  const aoVoltar = vi.fn();
  const tela = renderizar(
    <PerfilDoFornecedor
      fornecedor={fornecedor}
      fornecedores={[PIRELLI, OUTRO]}
      pedidos={PEDIDOS}
      contas={contas}
      hoje={HOJE}
      onVoltar={aoVoltar}
      onRecarregar={vi.fn().mockResolvedValue(undefined)}
    />,
  );
  return { ...tela, aoVoltar };
}

beforeEach(() => {
  vi.mocked(lib.excluirFornecedor).mockReset();
});

describe("PerfilDoFornecedor — quanto a loja deve", () => {
  it("é a soma das contas abertas dele: a paga e a de outro fornecedor ficam de fora", () => {
    montar(CONTAS);
    const numero = screen.getByRole("group", { name: "Quanto a loja deve" });
    // 100,00 + 50,50 = 150,50. Com a paga (999) ou a da Michelin (777) seria outro número.
    expect(within(numero).getByText(/150,50/)).toBeInTheDocument();
    expect(within(numero).queryByText(/999|777/)).toBeNull();
  });

  it("escreve o atrasado e o que vence logo com palavra, não só com cor", () => {
    montar(CONTAS);
    const numero = screen.getByRole("group", { name: "Quanto a loja deve" });
    expect(within(numero).getByText(/atrasado/i)).toHaveTextContent(/100,00/);
    expect(within(numero).getByText(/vence em até 7 dias/i)).toHaveTextContent(/50,50/);
  });

  it("sem conta aberta, diz 'nada em aberto'", () => {
    montar([CONTAS[2], CONTAS[3]]);
    const numero = screen.getByRole("group", { name: "Quanto a loja deve" });
    expect(within(numero).getByText(/nada em aberto/i)).toBeInTheDocument();
    expect(within(numero).getByText(/0,00/)).toBeInTheDocument();
  });

  it("lista só as contas abertas dele, com a palavra Atrasada ou Vence logo", () => {
    montar(CONTAS);
    const lista = screen.getByRole("region", { name: "Contas a pagar em aberto" });
    expect(within(lista).getByText("NF 10 — Pirelli (1/2)")).toBeInTheDocument();
    expect(within(lista).getByText("Boleto Pirelli")).toBeInTheDocument();
    expect(within(lista).queryByText(/Michelin/)).toBeNull();
    expect(within(lista).queryByText(/NF 9/)).toBeNull();
    expect(within(lista).getByText("Atrasada")).toBeInTheDocument();
    expect(within(lista).getByText("Vence logo")).toBeInTheDocument();
  });

  it("a explicação do número diz que a ligação é pelo fornecedor, e pelo nome só nas antigas", async () => {
    const { user } = montar(CONTAS);
    await user.click(screen.getByRole("button", { name: /O que é Quanto a loja deve/ }));
    expect(await screen.findByText(/ligadas a ele.*contas antigas sem fornecedor.*nome dele na descrição/)).toBeInTheDocument();
  });
});

describe("PerfilDoFornecedor — sem a permissão de Contas a Pagar", () => {
  it("o número principal vira o total comprado e a lista de contas não aparece", () => {
    montar(null);
    expect(screen.queryByRole("group", { name: "Quanto a loja deve" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Contas a pagar em aberto" })).toBeNull();
    // Só o pedido 1 (recebido) tem entrega: 10 × R$ 20,00. O pedido 3 é da Michelin.
    const total = screen.getByRole("group", { name: "Total comprado" });
    expect(within(total).getByText(/200,00/)).toBeInTheDocument();
  });
});

describe("PerfilDoFornecedor — pedidos e o que comprou", () => {
  it("mostra só os pedidos dele, com o status escrito", () => {
    montar(CONTAS);
    const lista = screen.getByRole("region", { name: "Pedidos" });
    expect(within(lista).getByText("Pedido 1")).toBeInTheDocument();
    expect(within(lista).getByText("Pedido 2")).toBeInTheDocument();
    expect(within(lista).queryByText("Pedido 3")).toBeNull();
    expect(within(lista).getByText("Pendente")).toBeInTheDocument();
    expect(within(lista).getByText("Recebido")).toBeInTheDocument();
  });

  it("'O que comprou' mostra a peça recebida", () => {
    montar(CONTAS);
    const lista = screen.getByRole("region", { name: "O que comprou" });
    expect(within(lista).getByText("Pneu 175/70 R13")).toBeInTheDocument();
  });
});

describe("PerfilDoFornecedor — contato", () => {
  it("mostra telefone com WhatsApp, e-mail e endereço", () => {
    montar(CONTAS);
    expect(screen.getByRole("button", { name: /WhatsApp/ })).toBeInTheDocument();
    expect(screen.getByText("vendas@pirelli.exemplo")).toBeInTheDocument();
    expect(screen.getByText(/Rua das Flores, 10/)).toBeInTheDocument();
  });

  it("sem telefone, diz 'sem telefone' e não oferece o WhatsApp", () => {
    montar(CONTAS, { ...PIRELLI, telefone: null });
    expect(screen.getByText("sem telefone")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /WhatsApp/ })).toBeNull();
  });
});

describe("PerfilDoFornecedor — excluir", () => {
  it("abre a janela do programa com o nome e só exclui depois de confirmar", async () => {
    vi.mocked(lib.excluirFornecedor).mockResolvedValue(undefined);
    const { user, aoVoltar } = montar(CONTAS);
    await user.click(screen.getByRole("button", { name: /^Mais ações/ }));
    await user.click(screen.getByRole("menuitem", { name: "Excluir fornecedor" }));

    const janela = await screen.findByRole("dialog");
    expect(within(janela).getByText(/Excluir o fornecedor Pirelli\?/)).toBeInTheDocument();
    expect(lib.excluirFornecedor).not.toHaveBeenCalled();

    await user.click(within(janela).getByRole("button", { name: "Excluir fornecedor" }));
    await waitFor(() => expect(lib.excluirFornecedor).toHaveBeenCalledWith("f-1"));
    expect(aoVoltar).toHaveBeenCalled();
  });
});

describe("PerfilDoFornecedor — o botão Editar", () => {
  it("abre o formulário em janela, com os dados dele", async () => {
    const { user } = montar(CONTAS);
    await user.click(screen.getByRole("button", { name: "Editar fornecedor" }));
    const janela = await screen.findByRole("dialog");
    expect(within(janela).getByDisplayValue("Pirelli")).toBeInTheDocument();
  });
});

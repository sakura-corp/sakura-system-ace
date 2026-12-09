// @vitest-environment jsdom
/**
 * A aba "De onde vieram" de Relações (#1022). A conta mora em
 * `src/schemas/origemRelatorio.ts` (e tem o teste dela); aqui, o que só a
 * tela prova: as linhas e o total na tabela, abrir o detalhe de uma origem,
 * a coluna de clientes novos sem acesso a Clientes (sem fingir zero) e os
 * orçamentos por origem.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, within } from "@/testes/tela";
import type { ClienteDaOrigem } from "@/schemas/origemRelatorio";
import type { OrdemServico } from "@/types/os";

const listarClientesDaOrigem = vi.fn();
vi.mock("@/lib/relatorios", () => ({
  listarClientesDaOrigem: (...a: unknown[]) => listarClientesDaOrigem(...a),
}));

const { OrigemSection } = await import("./OrigemSection");

const PERIODO = { de: "2026-11-01", ate: "2026-11-30" };

function ordem(parcial: Partial<OrdemServico> & { valor: number }): OrdemServico {
  const { valor, ...resto } = parcial;
  return {
    id: crypto.randomUUID(),
    numero: 1,
    loja_id: "loja-a",
    cliente_id: "cli",
    veiculo_id: null,
    status: "faturada",
    km_entrada: null,
    descricao_problema: null,
    forma_pagamento: null,
    parcelas: 1,
    data_abertura: "2026-11-10T12:00:00",
    data_fechamento: null,
    vendedor_id: null,
    criado_por_id: null,
    atualizado_por_id: null,
    itens: [
      {
        id: "i",
        ordem_servico_id: "os",
        tipo: "peca",
        peca_id: null,
        servico_id: null,
        tecnico_id: null,
        descricao: "Pneu",
        quantidade: 1,
        preco_unitario: valor,
        desconto: 0,
      },
    ],
    origem: null,
    origem_detalhe: null,
    ...resto,
  };
}

const ORDENS = [
  ordem({ origem: "google", origem_detalhe: "Anúncio pneu aro 13", valor: 300 }),
  ordem({ origem: "google", origem_detalhe: "anúncio  PNEU aro 13", valor: 200 }),
  ordem({ origem: null, tipo: "venda_balcao", valor: 100 }),
  ordem({ origem: "google", status: "orcamento", numero: null, numero_orcamento: 1, valor: 999 }),
];

const CLIENTES: ClienteDaOrigem[] = [
  { id: "c1", criado_em: "2026-11-09T12:00:00", origem: "google", origem_detalhe: "Anúncio pneu aro 13" },
  { id: "c2", criado_em: "2026-11-09T12:00:00", origem: null, origem_detalhe: null },
];

function linhaDe(tabela: HTMLElement, rotulo: string): HTMLElement {
  return within(tabela).getByRole("rowheader", { name: new RegExp(rotulo) }).closest("tr") as HTMLElement;
}

function celulas(linha: HTMLElement): string[] {
  return within(linha)
    .getAllByRole("cell")
    .map((c) => (c.textContent ?? "").replace(/\s/g, " "));
}

beforeEach(() => {
  listarClientesDaOrigem.mockReset().mockResolvedValue(CLIENTES);
});

describe("OrigemSection", () => {
  it("mostra cada origem com clientes novos, vendas, total, ticket médio e % do total; Não informado sempre", async () => {
    renderizar(<OrigemSection ordens={ORDENS} periodo={PERIODO} podeVerClientes />);
    const tabela = await screen.findByRole("table", { name: /quanto cada origem trouxe/i });
    await within(tabela).findAllByText("1");

    expect(celulas(linhaDe(tabela, "Google"))).toEqual(["1", "2", "R$ 500,00", "R$ 250,00", "83,3%"]);
    expect(celulas(linhaDe(tabela, "Não informado"))).toEqual(["1", "1", "R$ 100,00", "R$ 100,00", "16,7%"]);
    const total = within(tabela).getByRole("rowheader", { name: "Total" }).closest("tr") as HTMLElement;
    expect(celulas(total)).toEqual(["2", "3", "R$ 600,00", "R$ 200,00", "100,0%"]);
    expect(listarClientesDaOrigem).toHaveBeenCalledTimes(1);
  });

  it("clicar na origem abre o detalhe por anúncio (juntando maiúscula e espaços)", async () => {
    const { user } = renderizar(<OrigemSection ordens={ORDENS} periodo={PERIODO} podeVerClientes />);
    const tabela = await screen.findByRole("table", { name: /quanto cada origem trouxe/i });
    const botao = within(tabela).getByRole("button", { name: /Google/ });
    expect(botao).toHaveAttribute("aria-expanded", "false");
    expect(within(tabela).queryByText("Anúncio pneu aro 13")).not.toBeInTheDocument();

    await user.click(botao);

    expect(botao).toHaveAttribute("aria-expanded", "true");
    const detalhe = within(tabela).getByText("Anúncio pneu aro 13").closest("tr") as HTMLElement;
    expect(celulas(detalhe)).toEqual(["1", "2", "R$ 500,00", "R$ 250,00", "83,3%"]);
  });

  it("sem acesso a Clientes: não busca os clientes, a coluna mostra — e avisa por quê", async () => {
    renderizar(<OrigemSection ordens={ORDENS} periodo={PERIODO} podeVerClientes={false} />);
    const tabela = await screen.findByRole("table", { name: /quanto cada origem trouxe/i });
    expect(celulas(linhaDe(tabela, "Google"))[0]).toBe("—");
    expect(screen.getByText(/clientes novos aparece pra quem tem acesso a clientes/i)).toBeInTheDocument();
    expect(listarClientesDaOrigem).not.toHaveBeenCalled();
  });

  it("erro ao buscar os clientes: as vendas continuam e o aviso diz o que faltou", async () => {
    listarClientesDaOrigem.mockRejectedValue({ message: "Failed to fetch" });
    renderizar(<OrigemSection ordens={ORDENS} periodo={PERIODO} podeVerClientes />);
    expect(await screen.findByText(/não deu pra contar os clientes novos/i)).toBeInTheDocument();
    const tabela = screen.getByRole("table", { name: /quanto cada origem trouxe/i });
    expect(celulas(linhaDe(tabela, "Google"))).toEqual(["—", "2", "R$ 500,00", "R$ 250,00", "83,3%"]);
  });

  it("orçamentos por origem: feitos, aprovados e a parte aprovada", async () => {
    const ordens = [
      ...ORDENS,
      ordem({
        origem: "google",
        status: "faturada",
        numero_orcamento: 2,
        orcado_em: "2026-11-05T12:00:00",
        valor: 50,
      }),
    ];
    renderizar(<OrigemSection ordens={ordens} periodo={PERIODO} podeVerClientes />);
    const tabela = await screen.findByRole("table", { name: /orçamentos por origem/i });
    expect(celulas(linhaDe(tabela, "Google"))).toEqual(["2", "1", "50,0%"]);
  });

  it("sem orçamento no período: uma frase, sem tabela vazia", async () => {
    renderizar(<OrigemSection ordens={[]} periodo={PERIODO} podeVerClientes />);
    expect(await screen.findByText(/nenhum orçamento feito neste período/i)).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: /orçamentos por origem/i })).not.toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import { SeloDaOrdem } from "./SeloDaOrdem";
import type { LiberacaoDaOrdem, OrdemServico } from "@/types/os";

// Os casos do orçamento que moravam no teste do `StatusOrdemBadge` (apagado
// na #1091, sem uso desde o #1038), agora no selo do visual novo, com as
// cores da folha da tela: vencido em amarelo, recusado em vermelho.
const ordem = (extra: Partial<OrdemServico>) =>
  ({ id: "o", numero: null, status: "orcamento", itens: [], ...extra }) as unknown as OrdemServico;

/** A classe de cor do selo que tem esta palavra. */
function corDo(palavra: string): string {
  return screen.getByText(palavra).closest("span[class*='bg-']")?.className ?? "";
}

describe("SeloDaOrdem — orçamento (#379, #1091)", () => {
  it("orçamento aberto no prazo: só 'Orçamento', em cinza", () => {
    renderizar(<SeloDaOrdem ordem={ordem({ validade: "2099-01-01" })} notas={[]} />);
    expect(corDo("Orçamento")).toContain("text-texto-2");
    expect(screen.queryByText("Vencido")).not.toBeInTheDocument();
  });

  it("orçamento aberto vencido ganha o 'Vencido' em amarelo (atenção)", () => {
    renderizar(<SeloDaOrdem ordem={ordem({ validade: "2020-01-01" })} notas={[]} />);
    expect(screen.getByText("Orçamento")).toBeInTheDocument();
    expect(corDo("Vencido")).toContain("text-atencao");
  });

  it("recusado: 'Recusado' em vermelho, mesmo com a validade passada, sem 'Vencido'", () => {
    renderizar(<SeloDaOrdem ordem={ordem({ status: "recusado", validade: "2020-01-01" })} notas={[]} />);
    expect(corDo("Recusado")).toContain("text-perigo");
    expect(screen.queryByText("Vencido")).not.toBeInTheDocument();
  });
});

// O selo de baixo (#1108): "esperando liberação" e "liberada".
function liberacao(regra: LiberacaoDaOrdem["regra"], motivo: string, quando = "2026-12-02T10:00:00.000Z"): LiberacaoDaOrdem {
  return {
    id: `l-${regra}`,
    ordem_id: "o",
    regra,
    motivo,
    operador_id: "op",
    operador_nome: "Ana",
    criado_em: quando,
  };
}

describe("SeloDaOrdem — liberação da conferência (#1108)", () => {
  it("OS aberta com pedido e sem liberação: 'esperando liberação' em amarelo, embaixo do status", () => {
    renderizar(
      <SeloDaOrdem
        ordem={ordem({ status: "em_andamento", liberacao_pedida_em: "2026-12-01T10:00:00.000Z" })}
        notas={[]}
      />,
    );
    expect(screen.getByText("Em andamento")).toBeInTheDocument();
    expect(corDo("esperando liberação")).toContain("text-atencao");
  });

  it("sem pedido e sem liberação: nenhum dos dois selos", () => {
    renderizar(<SeloDaOrdem ordem={ordem({ status: "em_andamento", liberacao_pedida_em: null })} notas={[]} />);
    expect(screen.queryByText("esperando liberação")).not.toBeInTheDocument();
    expect(screen.queryByText("liberada")).not.toBeInTheDocument();
  });

  it("liberada: o selo cinza, e o motivo e quem liberou no texto (leitor de tela) e na dica (mouse e Tab)", async () => {
    const { user } = renderizar(
      <SeloDaOrdem
        ordem={ordem({ status: "em_andamento" })}
        notas={[]}
        liberacoes={[liberacao("km_faltando", "odômetro quebrado"), liberacao("item_zerado", "cortesia")]}
      />,
    );
    expect(corDo("liberada")).toContain("text-texto-2");
    expect(screen.getByText(/KM de entrada: odômetro quebrado \(por Ana\); Item por R\$ 0,00: cortesia \(por Ana\)/)).toBeInTheDocument();
    expect(screen.queryByText("esperando liberação")).not.toBeInTheDocument();
    // Pelo teclado: chegar com o Tab acende a dica com o motivo.
    await user.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Liberada: KM de entrada: odômetro quebrado (por Ana)");
  });

  it("pedido mais novo que a liberação volta a 'esperando liberação'", () => {
    renderizar(
      <SeloDaOrdem
        ordem={ordem({ status: "em_andamento", liberacao_pedida_em: "2026-12-03T10:00:00.000Z" })}
        notas={[]}
        liberacoes={[liberacao("km_faltando", "cortesia")]}
      />,
    );
    expect(screen.getByText("esperando liberação")).toBeInTheDocument();
    expect(screen.queryByText("liberada")).not.toBeInTheDocument();
  });
});

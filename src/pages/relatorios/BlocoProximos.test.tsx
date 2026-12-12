// @vitest-environment jsdom
/**
 * #389 e #1086: o bloco Próximos 30 dias (o período é 7, 30, 60 ou 90). A
 * conta mora em `schemas/fluxoProjetado.ts` e `schemas/relacoes.ts`; aqui se
 * confere o que a tela mostra com ela: lado sem acesso nunca vira R$ 0,00,
 * cada conta cai na linha do seu dia (no "Ver como tabela"), a recorrente
 * aparece como "prevista", o período muda o nome do cartão e o que se vê, e
 * sem o "quanto tenho hoje" o gráfico diz "quanto falta cobrir".
 */
import { describe, expect, it, vi } from "vitest";
import { renderizar, screen, within } from "@/testes/tela";
import type { ContaPagar } from "@/types/contaPagar";
import type { ContaReceber } from "@/types/contaReceber";
import type { SaldoInformado } from "@/types/saldoInformado";
import { BlocoProximos } from "./BlocoProximos";

const HOJE = "2026-11-11";

function pagar(parcial: Partial<ContaPagar>): ContaPagar {
  return {
    id: crypto.randomUUID(),
    loja_id: "loja",
    descricao: "Conta",
    valor: 100,
    vencimento: "2026-11-14",
    categoria_id: null,
    recorrente: false,
    recorrente_ate: null,
    status: "pendente",
    data_pagamento: null,
    caixa_movimento_id: null,
    operador_id: null,
    fornecedor_id: null,
    criado_em: "2026-11-01T12:00:00",
    ...parcial,
  };
}

function receber(parcial: Partial<ContaReceber>): ContaReceber {
  return {
    id: crypto.randomUUID(),
    loja_id: "loja",
    cliente_id: "cli",
    ordem_servico_id: null,
    descricao: "Fiado",
    valor: 250,
    vencimento: "2026-11-16",
    status: "pendente",
    data_recebimento: null,
    caixa_movimento_id: null,
    operador_id: null,
    criado_em: "2026-11-01T12:00:00",
    ...parcial,
  };
}


function desenhar(parcial: { pagar?: ContaPagar[] | null; receber?: ContaReceber[] | null }) {
  return renderizar(
    <BlocoProximos
      contasPagar={parcial.pagar === undefined ? [] : parcial.pagar}
      contasReceber={parcial.receber === undefined ? [] : parcial.receber}
      carregando={false}
      erro={null}
      hoje={HOJE}
    />,
  );
}

async function abrirATabela(user: ReturnType<typeof renderizar>["user"]) {
  await user.click(screen.getByRole("button", { name: "Ver como tabela" }));
}

describe("BlocoProximos", () => {
  it("sem acesso aos dois módulos: avisa os dois lados e nunca mostra R$ 0,00", () => {
    desenhar({ pagar: null, receber: null });

    expect(screen.getByText("Sem acesso a Contas a Pagar")).toBeInTheDocument();
    expect(screen.getByText("Sem acesso a Contas a Receber")).toBeInTheDocument();
    expect(screen.queryByText(/R\$\s*0,00/)).toBeNull();
    // Sem saldo não há gráfico: o aviso fica no lugar dele.
    expect(screen.getByRole("heading", { name: "Falta acesso pra projetar o saldo" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Quanto falta cobrir/ })).toBeNull();
  });

  it("só com Contas a Pagar: avisa o lado da Receber e mostra a soma do que sai", () => {
    desenhar({ pagar: [pagar({ valor: 100 }), pagar({ valor: 50.5 })], receber: null });

    expect(screen.getByText("Sem acesso a Contas a Receber")).toBeInTheDocument();
    expect(screen.queryByText("Sem acesso a Contas a Pagar")).toBeNull();
    expect(screen.getAllByText(/150,50/).length).toBeGreaterThan(0);
  });

  it("com os dois: o gráfico diz quanto falta cobrir, e Entra e Sai vêm escritos", () => {
    desenhar({
      pagar: [pagar({ descricao: "Aluguel", valor: 1000, vencimento: "2026-11-14" })],
      receber: [receber({ valor: 250, vencimento: "2026-11-16" })],
    });

    expect(screen.getByRole("heading", { name: /Quanto falta cobrir nos próximos 30 dias: R\$ 1 mil/ })).toBeInTheDocument();
    expect(screen.getByRole("figure")).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?250,00/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?1\.000,00/)).toBeInTheDocument();
  });

  it("uma conta a pagar e uma a receber caem nas linhas dos seus dias", async () => {
    const { user } = desenhar({
      pagar: [pagar({ valor: 100, vencimento: "2026-11-14" })],
      receber: [receber({ valor: 250, vencimento: "2026-11-16" })],
    });
    await abrirATabela(user);

    const linhaPagar = screen.getByRole("row", { name: /14\/11\/2026/ });
    expect(within(linhaPagar).getAllByText(/100,00/).length).toBeGreaterThan(0);
    expect(within(linhaPagar).queryByText(/250,00/)).toBeNull();

    const linhaReceber = screen.getByRole("row", { name: /16\/11\/2026/ });
    expect(within(linhaReceber).getAllByText(/250,00/).length).toBeGreaterThan(0);

    // O dia de hoje aparece sempre, mesmo sem conta; dia vazio sem ser hoje não.
    expect(screen.getByRole("row", { name: /11\/11\/2026/ })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /12\/11\/2026/ })).toBeNull();
  });

  it("abrir a linha mostra a conta e o selo 'prevista' da recorrente", async () => {
    const { user } = desenhar({
      pagar: [pagar({ descricao: "Aluguel", valor: 1000, vencimento: "2026-11-20", recorrente: true })],
    });
    await abrirATabela(user);

    // Em 30 dias só a conta real (20/11); a prevista do mês seguinte (20/12) fica de fora.
    await user.click(screen.getByRole("button", { name: /20\/11\/2026/ }));
    expect(screen.getByText("Aluguel")).toBeInTheDocument();
    expect(screen.queryByText(/^prevista$/i)).toBeNull();

    await user.click(screen.getByRole("button", { name: "60 dias" }));
    const botaoPrevista = screen.getByRole("button", { name: /20\/12\/2026/ });
    expect(botaoPrevista).toHaveAttribute("aria-expanded", "false");
    await user.click(botaoPrevista);
    expect(botaoPrevista).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Prevista")).toBeInTheDocument();
  });

  it("trocar o período muda o nome do cartão e o que aparece", async () => {
    const { user } = desenhar({
      pagar: [
        pagar({ descricao: "Perto", vencimento: "2026-11-14" }),
        pagar({ descricao: "Longe", vencimento: "2026-12-30" }),
      ],
    });
    await abrirATabela(user);

    expect(screen.getByRole("button", { name: "30 dias" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Próximos 30 dias")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /14\/11\/2026/ })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /30\/12\/2026/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "60 dias" }));
    expect(screen.getByText("Próximos 60 dias")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /30\/12\/2026/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "7 dias" }));
    expect(screen.getByText("Próximos 7 dias")).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /30\/12\/2026/ })).toBeNull();
    expect(screen.getByRole("button", { name: /14\/11\/2026/ })).toBeInTheDocument();
  });

  it("carregando as contas e erro nas contas têm o seu próprio aviso", () => {
    const { rerender } = renderizar(
      <BlocoProximos contasPagar={null} contasReceber={null} carregando erro={null} hoje={HOJE} />,
    );
    expect(screen.getByText("Carregando as contas...")).toBeInTheDocument();

    rerender(<BlocoProximos contasPagar={null} contasReceber={null} carregando={false} erro="caiu a internet" hoje={HOJE} />);
    expect(screen.getByText(/Não deu pra carregar as contas: caiu a internet/)).toBeInTheDocument();
    expect(screen.queryByText(/Sem acesso/)).toBeNull();
  });

  // #1177: o "quanto tenho hoje".
  describe("quanto tenho hoje", () => {
    const ALUGUEL = [pagar({ descricao: "Aluguel", valor: 1000, vencimento: "2026-11-14" })];
    const FIADO = [receber({ valor: 250, vencimento: "2026-11-16" })];
    const INFORMADO: SaldoInformado = {
      loja_id: "loja",
      valor: 2000,
      informado_em: "2026-11-05",
      atualizado_em: "2026-11-05T12:00:00Z",
    };

    function comSaldo(props: Partial<Parameters<typeof BlocoProximos>[0]>) {
      return renderizar(
        <BlocoProximos
          contasPagar={ALUGUEL}
          contasReceber={FIADO}
          carregando={false}
          erro={null}
          hoje={HOJE}
          aoSalvarSaldo={async () => {}}
          aoApagarSaldo={async () => {}}
          {...props}
        />,
      );
    }

    it("com o valor informado: começa dele, e o título escreve o dia mais baixo, a data e o motivo", () => {
      comSaldo({ saldoInformado: INFORMADO });

      // 2.000 hoje, 1.000 no dia 14 (sai o aluguel), 1.250 no dia 16.
      expect(
        screen.getByRole("heading", { name: "O dia mais apertado é 14/11: R$ 1 mil (Aluguel)" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /Quanto falta cobrir/ })).toBeNull();
      const linha = screen.getByText(/Quanto tenho hoje:/).closest("p")!;
      expect(linha).toHaveTextContent(/Quanto tenho hoje:\s*R\$\s?2\.000,00\s*·\s*atualizado em 05\/11/);
    });

    it("sem valor informado, o admin vê o botão de informar; quem não é admin não vê", () => {
      const { rerender } = comSaldo({ saldoInformado: null, podeInformarSaldo: true });
      expect(screen.getByRole("heading", { name: /Quanto falta cobrir/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Informar quanto tenho hoje" })).toBeInTheDocument();

      rerender(
        <BlocoProximos contasPagar={ALUGUEL} contasReceber={FIADO} carregando={false} erro={null} hoje={HOJE} saldoInformado={null} podeInformarSaldo={false} aoSalvarSaldo={async () => {}} />,
      );
      expect(screen.queryByRole("button", { name: "Informar quanto tenho hoje" })).toBeNull();
    });

    it("quem não é admin vê o valor, mas não edita nem apaga", () => {
      comSaldo({ saldoInformado: INFORMADO, podeInformarSaldo: false });
      expect(screen.getByText(/Quanto tenho hoje:/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Mudar/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /Apagar/ })).toBeNull();
    });

    it("o admin informa o valor (negativo também) pela janela", async () => {
      const aoSalvarSaldo = vi.fn(async () => {});
      const { user } = comSaldo({ saldoInformado: null, podeInformarSaldo: true, aoSalvarSaldo });

      await user.click(screen.getByRole("button", { name: "Informar quanto tenho hoje" }));
      const campo = screen.getByRole("spinbutton", { name: /Valor em reais/ });
      await user.type(campo, "-300.5");
      await user.click(screen.getByRole("button", { name: "Salvar valor" }));

      expect(aoSalvarSaldo).toHaveBeenCalledWith(-300.5);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("o banco recusa: o erro aparece na janela, que continua aberta", async () => {
      const aoSalvarSaldo = vi.fn(async () => {
        throw new Error("sem permissão");
      });
      const { user } = comSaldo({ saldoInformado: INFORMADO, podeInformarSaldo: true, aoSalvarSaldo });

      await user.click(screen.getByRole("button", { name: "Mudar o valor" }));
      await user.click(screen.getByRole("button", { name: "Salvar valor" }));

      expect(aoSalvarSaldo).toHaveBeenCalledWith(2000);
      expect(await screen.findByText(/sem permissão/)).toBeInTheDocument();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("o admin apaga o valor depois de confirmar", async () => {
      const aoApagarSaldo = vi.fn(async () => {});
      const { user } = comSaldo({ saldoInformado: INFORMADO, podeInformarSaldo: true, aoApagarSaldo });

      await user.click(screen.getByRole("button", { name: "Apagar o valor" }));
      expect(aoApagarSaldo).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Apagar valor" }));
      expect(aoApagarSaldo).toHaveBeenCalledTimes(1);
    });

    it("erro ao ler o valor: o cartão segue como 'quanto falta cobrir', com um aviso pequeno", () => {
      comSaldo({ saldoInformado: null, erroSaldoInformado: "caiu a internet", podeInformarSaldo: true });
      expect(screen.getByRole("heading", { name: /Quanto falta cobrir/ })).toBeInTheDocument();
      expect(screen.getByText(/Não deu pra ler quanto a loja tem hoje: caiu a internet/)).toBeInTheDocument();
    });
  });
});

// @vitest-environment jsdom
/**
 * Teste de TELA do Caixa Diário (#790): o faturamento grava a CHAVE da forma
 * de pagamento ("cartao_debito"), e a tela tem que mostrar o NOME ("Cartão de
 * débito"), na tabela e na lista das formas de pagamento do dia. Os dados de
 * exemplo gravam o nome, por isso as fotos não mostravam o problema.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, within } from "@/testes/tela";
import type { MovimentoCaixa } from "@/types/caixa";
import { diaBrasileiro, hojeLocal } from "@/lib/datas";
import { diaAnterior } from "@/schemas/caixa";
import { DiarioSection } from "./DiarioSection";

// O fechamento de mentira: com `comValorDigitado`, ele avisa que há contagem
// digitada (o que o de verdade faz quando a pessoa digita, #1090).
const mockDoFechamento = vi.hoisted(() => ({ comValorDigitado: false }));
vi.mock("./FechamentoSection", async () => {
  const { useEffect } = await import("react");
  return {
    FechamentoSection: ({ aoMudarRascunho }: { aoMudarRascunho?: (tem: boolean) => void }) => {
      useEffect(() => {
        if (mockDoFechamento.comValorDigitado) aoMudarRascunho?.(true);
      }, [aoMudarRascunho]);
      return <p>parte: fechamento</p>;
    },
  };
});
vi.mock("./CartaoAReceberSection", () => ({ CartaoAReceberSection: () => null }));

const agora = new Date().toISOString();

function mov(id: string, valor: number, forma: string | null): MovimentoCaixa {
  return { id, loja_id: "l", data: agora, ordem_servico_id: null, tipo: "entrada", forma_pagamento: forma, valor, descricao: null, categoria_id: null };
}

function abrir(movimentos: MovimentoCaixa[], dia = hojeLocal()) {
  return renderizar(
    <DiarioSection dia={dia} lojaId="l" movimentos={movimentos} custoDasOrdens={new Map()} categorias={[]} onSalvar={vi.fn()} />,
  );
}

beforeEach(() => {
  mockDoFechamento.comValorDigitado = false;
});
afterEach(() => {
  vi.useRealTimers();
});

describe("DiarioSection", () => {
  it("mostra o nome da forma de pagamento, nunca a chave gravada", () => {
    abrir([mov("1", 50, "cartao_debito"), mov("2", 20, "pix")]);
    const tabela = screen.getByRole("table");
    expect(within(tabela).getByText("Cartão de débito")).toBeTruthy();
    expect(within(tabela).getByText("Pix")).toBeTruthy();
    expect(screen.queryByText("cartao_debito")).toBeNull();
  });

  it("a chave e o nome digitado à mão caem no mesmo lugar na lista de formas do dia", () => {
    abrir([mov("1", 50, "cartao_debito"), mov("2", 30, "Cartão de débito")]);
    const cartoes = screen.getByRole("heading", { name: "Como recebeu hoje" }).parentElement!;
    expect(within(cartoes).getAllByText("Cartão de débito")).toHaveLength(1);
    expect(within(cartoes).getByText(/80,00/)).toBeTruthy();
  });

  // #1235: "Dinheiro do dia" (entradas menos saídas da gaveta) e o Dinheiro da
  // lateral (só o que entrou) são números diferentes de propósito; os textos
  // explicam, sem mudar conta.
  it("a lateral se chama 'Como recebeu hoje' e diz que são só as entradas (#1235)", () => {
    abrir([mov("1", 50, "dinheiro")]);
    const lateral = screen.getByRole("heading", { name: "Como recebeu hoje" }).parentElement!;
    expect(within(lateral).getByText("Só as entradas, antes das saídas.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Formas de pagamento do dia" })).toBeNull();
  });

  it("olhando outro dia, a lateral diz 'Como recebeu neste dia' (#1235)", () => {
    renderizar(
      <DiarioSection dia="2020-01-15" lojaId="l" movimentos={[]} custoDasOrdens={new Map()} categorias={[]} onSalvar={vi.fn()} />,
    );
    expect(screen.getByRole("heading", { name: "Como recebeu neste dia" })).toBeTruthy();
  });

  it("o '?' do 'Dinheiro do dia' explica a diferença com o Dinheiro de 'Como recebeu' (#1235)", async () => {
    const { user } = abrir([]);
    await user.click(screen.getByRole("button", { name: "O que é Dinheiro do dia?" }));
    expect(
      within(screen.getByRole("dialog", { name: "O que é Dinheiro do dia" })).getByText(
        /Por isso é diferente do Dinheiro em "Como recebeu", que mostra só o que entrou\./,
      ),
    ).toBeTruthy();
  });

  // #1197: o cartão "Do mês" tem a chave Saídas / Entradas; o resumo das
  // entradas manuais por categoria (da aba Entradas antiga) voltou por ela.
  it("o cartão 'Do mês' começa nas saídas; a chave Entradas mostra as entradas por categoria e voltar mostra as saídas (#1197)", async () => {
    const movimentos: MovimentoCaixa[] = [
      { ...mov("e1", 300, "pix"), categoria_id: "c1", categoria: { nome: "Aporte do sócio" } },
      { ...mov("e2", 45, "dinheiro"), categoria_id: "c2", categoria: { nome: "Venda de sucata" } },
      { ...mov("s1", 120, "dinheiro"), tipo: "saida", categoria_id: "c3", categoria: { nome: "Conta de luz" } },
    ];
    const { user } = abrir(movimentos);
    const cartao = screen.getByRole("heading", { name: "Do mês" }).closest("section")!;
    const chave = within(cartao).getByRole("group", { name: "Mostrar no mês" });

    expect(within(chave).getByRole("button", { name: /Saídas/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(cartao).getByText("Conta de luz")).toBeTruthy();
    expect(within(cartao).queryByText("Aporte do sócio")).toBeNull();

    await user.click(within(chave).getByRole("button", { name: /Entradas/ }));
    expect(within(cartao).getByText("Aporte do sócio")).toBeTruthy();
    expect(within(cartao).getByText("Venda de sucata")).toBeTruthy();
    expect(within(cartao).getByText(/345,00/)).toBeTruthy();
    expect(within(cartao).queryByText("Conta de luz")).toBeNull();

    await user.click(within(chave).getByRole("button", { name: /Saídas/ }));
    expect(within(cartao).getByText("Conta de luz")).toBeTruthy();
    expect(within(cartao).queryByText("Aporte do sócio")).toBeNull();
  });

  it("o cartão 'Do mês' sem entrada no mês diz 'Nenhuma entrada neste mês.' (#1197)", async () => {
    const { user } = abrir([]);
    const cartao = screen.getByRole("heading", { name: "Do mês" }).closest("section")!;
    expect(within(cartao).getByText("Nenhuma saída neste mês.")).toBeTruthy();
    await user.click(within(cartao).getByRole("button", { name: /Entradas/ }));
    expect(within(cartao).getByText("Nenhuma entrada neste mês.")).toBeTruthy();
  });

  it("lançamento manual com texto livre continua como foi escrito", () => {
    abrir([mov("1", 10, "Vale da loja")]);
    expect(within(screen.getByRole("table")).getByText("Vale da loja")).toBeTruthy();
  });

  it("fechamento sem nada digitado: o Esc fecha a janela direto", async () => {
    const { user } = abrir([]);
    await user.click(screen.getByRole("button", { name: "Fechar o caixa de hoje" }));
    expect(screen.getByRole("dialog", { name: "Fechamento do caixa" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("fechamento com valor digitado: o Esc pergunta antes; 'Cancelar' fica, 'Sair sem fechar' sai (#1090)", async () => {
    mockDoFechamento.comValorDigitado = true;
    const { user } = abrir([]);
    await user.click(screen.getByRole("button", { name: "Fechar o caixa de hoje" }));
    await user.keyboard("{Escape}");
    const pergunta = screen.getByRole("dialog", { name: "Sair sem fechar o caixa?" });
    await user.click(within(pergunta).getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("dialog", { name: "Fechamento do caixa" })).toBeTruthy();

    await user.keyboard("{Escape}");
    await user.click(
      within(screen.getByRole("dialog", { name: "Sair sem fechar o caixa?" })).getByRole("button", { name: "Sair sem fechar" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("olhando um dia passado, a janela avisa ANTES de gravar que entra no caixa de hoje (#1232)", async () => {
    // Data fixa, no meio do ano: em 1º de janeiro "ontem" é de outro ano, e o aviso
    // mostra o ano de propósito (o caso do teste seguinte).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 18, 12, 0));
    const { user } = abrir([], diaAnterior(hojeLocal()));
    await user.click(screen.getByRole("button", { name: "Novo lançamento" }));
    const janela = screen.getByRole("dialog", { name: "Novo lançamento" });
    const hojeCurto = diaBrasileiro(hojeLocal()).slice(0, 5);
    expect(within(janela).getByText(new RegExp(`caixa de hoje \\(${hojeCurto}\\)`))).toBeTruthy();
    expect(within(janela).getByRole("button", { name: "Lançar no caixa de hoje" })).toBeTruthy();
    expect(within(janela).queryByRole("button", { name: "Registrar lançamento" })).toBeNull();
    const ontemCurto = diaBrasileiro(diaAnterior(hojeLocal())).slice(0, 5);
    expect(within(janela).getByRole("status").textContent).toMatch(new RegExp(`não no de ${ontemCurto}`));
  });

  it("dia de outro ano: o aviso mostra o ano, pra as duas datas não parecerem iguais (#1232)", async () => {
    const hoje = hojeLocal();
    const anoPassado = `${Number(hoje.slice(0, 4)) - 1}-03-10`;
    const { user } = abrir([], anoPassado);
    await user.click(screen.getByRole("button", { name: "Novo lançamento" }));
    const aviso = within(screen.getByRole("dialog", { name: "Novo lançamento" })).getByRole("status");
    expect(aviso.textContent).toContain(diaBrasileiro(anoPassado));
    expect(aviso.textContent).toContain(`caixa de hoje (${diaBrasileiro(hoje)})`);
  });

  it("em hoje, a janela de lançamento continua igual: sem aviso e com 'Registrar lançamento' (#1232)", async () => {
    const { user } = abrir([]);
    await user.click(screen.getByRole("button", { name: "Novo lançamento" }));
    const janela = screen.getByRole("dialog", { name: "Novo lançamento" });
    expect(within(janela).queryByText(/caixa de hoje/)).toBeNull();
    expect(within(janela).getByRole("button", { name: "Registrar lançamento" })).toBeTruthy();
  });
});

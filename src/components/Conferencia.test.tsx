// @vitest-environment jsdom
/**
 * Teste de TELA da lista de conferências (#1107): o que falta antes de
 * encerrar a OS, em dois grupos, "Precisa" e "Vale conferir".
 *
 * O que fica guardado:
 * - os dois grupos com título e contagem, e o "+N" quando o "vale conferir"
 *   passa de 3;
 * - sem nada pendente, só "Tudo certo ✓";
 * - a lista é anunciada ("2 precisam, 1 vale conferir");
 * - o foco abre no primeiro item de "Precisa";
 * - a linha sem conserto na própria linha é um botão que leva ao campo;
 * - Esc é o "Voltar", e o "Voltar" não continua nada;
 * - com `travarComPrecisa`, o "Salvar e continuar" fica desligado enquanto
 *   houver "Precisa".
 */
import { describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { Ocorrencia, ResultadoConferencia } from "@/schemas/conferencia";
import type { LiberacaoDaOrdem } from "@/types/os";
import { Conferencia, type LiberacaoDaConferencia } from "./Conferencia";

const kmFaltando: Ocorrencia = {
  regra: "km_faltando",
  nivel: "bloqueia",
  frase: "Falta a quilometragem. É ela que vale na garantia.",
  campo: "km_entrada",
  conserto: true,
};
const zerado: Ocorrencia = {
  regra: "item_zerado",
  nivel: "bloqueia",
  frase: '"Alinhamento" está por R$ 0,00. Confira o preço: item de graça precisa de liberação.',
  campo: "itens.preco_unitario",
  conserto: true,
  itemId: "item-2",
};
function abaixo(itemId: string, nome: string): Ocorrencia {
  return {
    regra: "abaixo_do_custo",
    nivel: "confira",
    frase: `"${nome}" sai por R$ 100,00 a unidade, abaixo do custo. Assim esta venda dá prejuízo.`,
    campo: "itens.preco_unitario",
    conserto: true,
    itemId,
  };
}

function resultado(parcial: Partial<ResultadoConferencia> = {}): ResultadoConferencia {
  return { precisa: [], valeConferir: [], maisValeConferir: 0, sugere: [], ...parcial };
}

function montar(
  r: ResultadoConferencia,
  extra: Partial<Parameters<typeof Conferencia>[0]> = {},
) {
  const props = {
    onVoltar: vi.fn(),
    onContinuar: vi.fn(),
    onIrAte: vi.fn(),
    ...extra,
  };
  const tela = renderizar(<Conferencia resultado={r} {...props} />);
  return { ...tela, ...props };
}

const janela = () => screen.getByRole("dialog");

describe("Conferencia (#1107)", () => {
  it("os dois grupos com título e contagem", () => {
    montar(resultado({ precisa: [kmFaltando, zerado], valeConferir: [abaixo("item-1", "Pneu")] }));
    const precisa = screen.getByRole("region", { name: "Precisa (2)" });
    const vale = screen.getByRole("region", { name: "Vale conferir (1)" });
    expect(within(precisa).getAllByRole("listitem")).toHaveLength(2);
    expect(within(vale).getAllByRole("listitem")).toHaveLength(1);
    // Cada item: uma linha forte (o que é) e uma de detalhe (o porquê).
    expect(within(precisa).getByText("KM de entrada")).toBeInTheDocument();
    expect(within(precisa).getByText(/É ela que vale na garantia/)).toBeInTheDocument();
  });

  it("o 'vale conferir' mostra no máximo 3 e o resto vira '+N'", () => {
    montar(
      resultado({
        valeConferir: [abaixo("a", "A"), abaixo("b", "B"), abaixo("c", "C")],
        maisValeConferir: 2,
      }),
    );
    const vale = screen.getByRole("region", { name: "Vale conferir (5)" });
    expect(within(vale).getAllByRole("listitem")).toHaveLength(3);
    expect(within(vale).getByText("+2")).toBeInTheDocument();
  });

  it("sem pendência: só 'Tudo certo ✓', sem grupos", () => {
    montar(resultado());
    expect(within(janela()).getByText("Tudo certo ✓")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Precisa/ })).toBeNull();
    expect(screen.queryByRole("region", { name: /Vale conferir/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Salvar e continuar" })).toBeEnabled();
  });

  it("a lista é anunciada pelo resumo", () => {
    montar(resultado({ precisa: [kmFaltando, zerado], valeConferir: [abaixo("item-1", "Pneu")] }));
    expect(janela()).toHaveAccessibleDescription("2 precisam, 1 vale conferir");
    expect(screen.getByRole("status")).toHaveTextContent("2 precisam, 1 vale conferir");
  });

  it("o foco abre no primeiro item de 'Precisa'", async () => {
    montar(resultado({ precisa: [zerado], valeConferir: [abaixo("item-1", "Pneu")] }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: /Item por R\$ 0,00/ })),
    );
  });

  it("sem 'Precisa', o foco abre no primeiro do 'Vale conferir'; sem nada, no botão de continuar", async () => {
    const { unmount } = montar(resultado({ valeConferir: [abaixo("item-1", "Pneu")] }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: /Abaixo do custo/ })),
    );
    unmount();
    montar(resultado());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Salvar e continuar" })),
    );
  });

  it("clicar na linha leva ao campo do item", async () => {
    const { user, onIrAte } = montar(resultado({ valeConferir: [abaixo("item-1", "Pneu")] }));
    await user.click(screen.getByRole("button", { name: /Abaixo do custo/ }));
    expect(onIrAte).toHaveBeenCalledWith(abaixo("item-1", "Pneu"));
  });

  it("o conserto na linha aparece no lugar do botão de ir até o campo", () => {
    montar(resultado({ precisa: [kmFaltando] }), {
      consertoNaLinha: (oc) => (oc.regra === "km_faltando" ? <input aria-label="Quilometragem" /> : null),
    });
    const precisa = screen.getByRole("region", { name: "Precisa (1)" });
    expect(within(precisa).getByRole("textbox", { name: "Quilometragem" })).toBeInTheDocument();
    expect(within(precisa).queryByRole("button", { name: /KM de entrada/ })).toBeNull();
  });

  it("Esc é o Voltar, e o Voltar não continua", async () => {
    const { user, onVoltar, onContinuar } = montar(resultado({ precisa: [kmFaltando] }));
    await user.keyboard("{Escape}");
    expect(onVoltar).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onVoltar).toHaveBeenCalledTimes(2);
    expect(onContinuar).not.toHaveBeenCalled();
  });

  it("um botão laranja só: o 'Salvar e continuar'", async () => {
    const { user, onContinuar } = montar(resultado({ valeConferir: [abaixo("item-1", "Pneu")] }));
    const laranjas = within(janela())
      .getAllByRole("button")
      .filter((b) => /\bbg-acao\b/.test(b.className));
    expect(laranjas).toHaveLength(1);
    expect(laranjas[0]).toHaveTextContent("Salvar e continuar");
    await user.click(laranjas[0]);
    expect(onContinuar).toHaveBeenCalledTimes(1);
  });

  it("com a trava ligada, 'Precisa' desliga o 'Salvar e continuar'", () => {
    montar(resultado({ precisa: [kmFaltando] }), { travarComPrecisa: true });
    expect(screen.getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
    expect(within(janela()).getByText(/Resolva o que está em "Precisa"/)).toBeInTheDocument();
  });

  it("com a trava desligada, dá pra seguir com 'Precisa' e a lista diz isso", async () => {
    const { user, onContinuar } = montar(resultado({ precisa: [kmFaltando] }), { travarComPrecisa: false });
    const precisa = screen.getByRole("region", { name: "Precisa (1)" });
    expect(within(precisa).getByText(/dá pra seguir mesmo assim/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    expect(onContinuar).toHaveBeenCalledTimes(1);
  });

  it("o erro de continuar aparece dentro da janela", () => {
    montar(resultado(), { erro: "Sem conexão com o banco." });
    expect(within(janela()).getByRole("alert")).toHaveTextContent("Sem conexão com o banco.");
  });
});

// O "liberar mesmo assim" (#1108).
const fiscal: Ocorrencia = {
  regra: "dado_fiscal_nota",
  nivel: "bloqueia",
  frase: "Falta o NCM de um item pra nota fiscal.",
  campo: "itens.ncm",
  conserto: false,
};
function liberada(regra: LiberacaoDaOrdem["regra"], motivo: string, por: string | null = "Ana"): LiberacaoDaOrdem {
  return {
    id: `l-${regra}`,
    ordem_id: "os-1",
    regra,
    motivo,
    operador_id: "op-1",
    operador_nome: por,
    criado_em: "2026-12-01T10:00:00.000Z",
  };
}
function liberacao(parcial: Partial<LiberacaoDaConferencia> = {}): LiberacaoDaConferencia {
  return {
    liberadas: [],
    podeLiberar: true,
    aoLiberar: vi.fn().mockResolvedValue(undefined),
    aoPedir: vi.fn().mockResolvedValue(undefined),
    aoConferirDeNovo: vi.fn().mockResolvedValue(undefined),
    ...parcial,
  };
}

describe("Conferencia — a trava e o liberar (#1108)", () => {
  it("bloqueio do banco sem liberação desliga o 'Salvar e continuar', mesmo com travarComPrecisa desligada", () => {
    montar(resultado({ precisa: [kmFaltando] }), { travarComPrecisa: false, liberacao: liberacao() });
    expect(screen.getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
    expect(within(janela()).getByText(/Resolva ou libere o que está em "Precisa"/)).toBeInTheDocument();
  });

  it("quem pode liberar vê o link; o 'Pedir liberação' não aparece", () => {
    montar(resultado({ precisa: [kmFaltando] }), { liberacao: liberacao({ podeLiberar: true }) });
    expect(screen.getByRole("button", { name: "Liberar mesmo assim" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pedir liberação" })).toBeNull();
  });

  it("quem não pode vê o 'Pedir liberação'; o link de liberar não aparece", () => {
    montar(resultado({ precisa: [kmFaltando] }), { liberacao: liberacao({ podeLiberar: false }) });
    expect(screen.getByRole("button", { name: "Pedir liberação" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Liberar mesmo assim" })).toBeNull();
  });

  it("pedir: chama o pedido uma vez e troca o botão pela mensagem", async () => {
    const aoPedir = vi.fn().mockResolvedValue(undefined);
    const { user } = montar(resultado({ precisa: [kmFaltando] }), {
      liberacao: liberacao({ podeLiberar: false, aoPedir }),
    });
    await user.click(screen.getByRole("button", { name: "Pedir liberação" }));
    expect(aoPedir).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText("Pedido enviado. Quem tem a permissão libera desta OS, de outro computador."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pedir liberação" })).toBeNull();
    // Pedir não destrava: quem libera é outra pessoa.
    expect(screen.getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
  });

  it("pedir que falha mostra a frase e deixa tentar de novo", async () => {
    const { user } = montar(resultado({ precisa: [kmFaltando] }), {
      liberacao: liberacao({ podeLiberar: false, aoPedir: vi.fn().mockRejectedValue(new Error("Sem conexão.")) }),
    });
    await user.click(screen.getByRole("button", { name: "Pedir liberação" }));
    expect(await screen.findByText("Sem conexão.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pedir liberação" })).toBeEnabled();
  });

  it("liberar manda só as regras do banco que faltam, com o motivo", async () => {
    const aoLiberar = vi.fn().mockResolvedValue(undefined);
    const { user } = montar(resultado({ precisa: [kmFaltando, zerado, fiscal] }), {
      liberacao: liberacao({ aoLiberar }),
    });
    await user.click(screen.getByRole("button", { name: "Liberar mesmo assim" }));
    const janelaDeLiberar = await screen.findByRole("dialog", { name: "Liberar mesmo assim?" });
    await user.click(within(janelaDeLiberar).getByRole("button", { name: "odômetro quebrado" }));
    await user.click(within(janelaDeLiberar).getByRole("button", { name: "Liberar" }));
    await waitFor(() =>
      expect(aoLiberar).toHaveBeenCalledWith(["km_faltando", "item_zerado"], "odômetro quebrado"),
    );
  });

  it("falta preço trava e não se libera: nem quem pode vê o link, e a cortesia ao lado se libera sem ela", async () => {
    const faltaPreco: Ocorrencia = {
      regra: "falta_preco", nivel: "bloqueia", campo: "itens.preco_unitario", conserto: true, itemId: "i9",
      frase: '"Peça da oficina" não tem cadastro nem preço. Ponha o preço: esta não dá pra liberar.',
    };
    const aoLiberar = vi.fn().mockResolvedValue(undefined);
    const { unmount } = montar(resultado({ precisa: [faltaPreco] }), { liberacao: liberacao({ aoLiberar }) });
    expect(screen.getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Liberar mesmo assim|Pedir liberação/ })).toBeNull();
    expect(within(janela()).getByText('Resolva o que está em "Precisa" pra continuar.')).toBeInTheDocument();
    unmount();

    const { user } = montar(resultado({ precisa: [faltaPreco, zerado] }), { liberacao: liberacao({ aoLiberar }) });
    await user.click(screen.getByRole("button", { name: "Liberar mesmo assim" }));
    const janelaDeLiberar = await screen.findByRole("dialog", { name: "Liberar mesmo assim?" });
    await user.click(within(janelaDeLiberar).getByRole("button", { name: "cortesia" }));
    await user.click(within(janelaDeLiberar).getByRole("button", { name: "Liberar" }));
    await waitFor(() => expect(aoLiberar).toHaveBeenCalledWith(["item_zerado"], "cortesia"));
  });

  it("o já liberado vira 'Liberado: motivo, por quem' e não trava: o botão liga", async () => {
    const { user, onContinuar } = montar(resultado({ precisa: [kmFaltando] }), {
      liberacao: liberacao({ liberadas: [liberada("km_faltando", "odômetro quebrado")] }),
    });
    expect(screen.queryByRole("region", { name: /Precisa/ })).toBeNull();
    const grupo = screen.getByRole("region", { name: "Liberado (1)" });
    expect(grupo).toHaveTextContent("KM de entrada");
    expect(grupo).toHaveTextContent("Liberado: odômetro quebrado, por Ana");
    expect(screen.queryByRole("button", { name: "Liberar mesmo assim" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    expect(onContinuar).toHaveBeenCalledTimes(1);
  });

  it("liberar uma regra e faltar outra: a que falta ainda trava", () => {
    montar(resultado({ precisa: [kmFaltando, zerado] }), {
      liberacao: liberacao({ liberadas: [liberada("km_faltando", "cortesia")] }),
    });
    expect(screen.getByRole("region", { name: "Precisa (1)" })).toHaveTextContent("Item por R$ 0,00");
    expect(screen.getByRole("region", { name: "Liberado (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
  });

  it("'Precisa' que não é bloqueio do banco avisa e deixa seguir (item 33: aviso nunca tranca)", async () => {
    const { user, onContinuar } = montar(resultado({ precisa: [fiscal] }), { liberacao: liberacao() });
    expect(screen.getByText(/Dá pra seguir mesmo assim/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Liberar mesmo assim" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    expect(onContinuar).toHaveBeenCalledTimes(1);
  });

  it("sem a prop de liberação (banco sem a trava): como antes, deixa seguir e não oferece liberar", async () => {
    const { user, onContinuar } = montar(resultado({ precisa: [kmFaltando] }), { travarComPrecisa: false });
    expect(screen.queryByRole("button", { name: /Liberar mesmo assim|Pedir liberação/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Salvar e continuar" }));
    expect(onContinuar).toHaveBeenCalledTimes(1);
  });
});

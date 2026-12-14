// @vitest-environment jsdom
/**
 * Relações numa página só (#1086) e os cuidados que vieram das abas antigas.
 *
 * A conta de cada bloco está em schemas/ e o desenho em
 * components/graficos/. O que só a página prova:
 * - o período lá em cima vale pra TODOS os blocos (trocar muda tudo);
 * - nenhum gráfico de dia, nem a Curva ABC, usa curva suave;
 * - as contas dos Próximos dias só são buscadas pra quem tem o módulo, e um
 *   erro nelas não apaga o resto nem vira "Sem acesso" (#389);
 * - período sem venda: frase + botão que volta pro mês.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { renderizar, screen, within } from "@/testes/tela";
import type { Operador } from "@/types/operador";
import type { ItemOS, OrdemServico } from "@/types/os";

const listarContasPagar = vi.fn();
const listarContasReceber = vi.fn();
const listarMovimentosCaixa = vi.fn();
const listarOrdens = vi.fn();
const buscarSaldoInformado = vi.fn();
const salvarSaldoInformado = vi.fn();
const apagarSaldoInformado = vi.fn();

vi.mock("@/lib/contasPagar", async (original) => ({
  ...(await original<typeof import("@/lib/contasPagar")>()),
  listarContasPagar: (...a: unknown[]) => listarContasPagar(...a),
}));
vi.mock("@/lib/contasReceber", () => ({
  listarContasReceber: (...a: unknown[]) => listarContasReceber(...a),
}));
vi.mock("@/lib/caixa", () => ({
  listarMovimentosCaixa: (...a: unknown[]) => listarMovimentosCaixa(...a),
  buscarCustoDasOrdens: async () => [],
}));
vi.mock("@/lib/ordensServico", () => ({ listarOrdens: (...a: unknown[]) => listarOrdens(...a) }));
// O "quanto tenho hoje" (#1177).
vi.mock("@/lib/saldoInformado", () => ({
  buscarSaldoInformado: (...a: unknown[]) => buscarSaldoInformado(...a),
  salvarSaldoInformado: (...a: unknown[]) => salvarSaldoInformado(...a),
  apagarSaldoInformado: (...a: unknown[]) => apagarSaldoInformado(...a),
}));
vi.mock("@/lib/pecas", () => ({ listarPecas: async () => [] }));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
// A aba DRE (#388) lê categorias e taxas à parte; a conta é a `montarDre` de verdade.
const carregarDadosDoDre = vi.fn();
// A aba De onde vieram (#1022) lê os clientes à parte.
const listarClientesDaOrigem = vi.fn();
vi.mock("@/lib/relatorios", () => ({
  carregarDadosDoDre: (...a: unknown[]) => carregarDadosDoDre(...a),
  listarClientesDaOrigem: (...a: unknown[]) => listarClientesDaOrigem(...a),
}));
vi.mock("@/lib/configuracoes", () => ({ buscarConfiguracaoFiscal: async () => null }));

const LOJA = { id: "loja-a", nome: "Loja Centro", cidade: null, uf: null, ativo: true, criado_em: "" };
let operador: Partial<Operador> = { id: "op", admin: true, permissoes: [] };
let lojaAtual = LOJA;
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual, lojasDisponiveis: [lojaAtual] }),
}));

const { RelatoriosPage } = await import("./RelatoriosPage");

function item(descricao: string, preco: number, custo: number): ItemOS {
  return {
    id: crypto.randomUUID(),
    ordem_servico_id: "os",
    tipo: "peca",
    peca_id: null,
    servico_id: null,
    tecnico_id: null,
    descricao,
    quantidade: 1,
    preco_unitario: preco,
    desconto: 0,
    custo_unitario: custo,
  };
}

function ordem(dia: string, cliente: string, itens: ItemOS[]): OrdemServico {
  return {
    id: crypto.randomUUID(),
    numero: 1,
    loja_id: "loja-a",
    cliente_id: cliente,
    cliente: { nome: cliente },
    veiculo_id: null,
    status: "faturada",
    km_entrada: null,
    descricao_problema: null,
    forma_pagamento: null,
    parcelas: 1,
    data_abertura: `${dia}T12:00:00`,
    data_fechamento: null,
    vendedor_id: null,
    criado_por_id: null,
    atualizado_por_id: null,
    itens,
  } as unknown as OrdemServico;
}

// O relógio fica parado num dia do meio do mês (#1248): no dia 1º, "Este mês"
// e "Hoje" são o mesmo período e a tela marca o mais curto ("Hoje"); no dia 1º
// de janeiro, "Este ano" também. Com o relógio de verdade, o teste reprovava
// todo dia 1º.
const HOJE = "2026-11-18";
// Dois meses: este (Pneu, 1.000 vendidos, 400 de sobra) e o passado (Palheta, 200 e 150).
const DOIS_MESES = [
  ordem(HOJE, "João", [item("Pneu", 1000, 600)]),
  ordem("2026-10-10", "Maria", [item("Palheta", 200, 50)]),
];

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 12, 0));
  operador = { id: "op", admin: true, permissoes: [] };
  lojaAtual = LOJA;
  listarContasPagar.mockReset().mockResolvedValue([]);
  listarContasReceber.mockReset().mockResolvedValue([]);
  listarMovimentosCaixa.mockReset().mockResolvedValue([]);
  listarOrdens.mockReset().mockResolvedValue([]);
  buscarSaldoInformado.mockReset().mockResolvedValue(null);
  salvarSaldoInformado.mockReset().mockResolvedValue(undefined);
  apagarSaldoInformado.mockReset().mockResolvedValue(undefined);
  carregarDadosDoDre.mockReset().mockResolvedValue({ categorias: [], taxas: [] });
  listarClientesDaOrigem.mockReset().mockResolvedValue([]);
});

function cartao(nome: string): HTMLElement {
  return screen.getByText(nome, { selector: "p" }).closest("[data-cartao-numero]") as HTMLElement;
}

function chip(nome: string): HTMLElement {
  return within(screen.getByRole("group", { name: "Período" })).getByRole("button", { name: nome });
}

function bloco(id: string): HTMLElement {
  return document.getElementById(id) as HTMLElement;
}

describe("RelatoriosPage — o período único (#1086)", () => {
  it("começa em Este mês; trocar o período lá em cima muda o resumo e todos os blocos", async () => {
    listarOrdens.mockResolvedValue(DOIS_MESES);
    const { user } = renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });

    expect(chip("Este mês")).toHaveAttribute("aria-pressed", "true");
    expect(cartao("Vendido")).toHaveTextContent(/1\.000,00/);
    expect(screen.getByRole("heading", { name: "De R$ 1 mil vendidos, sobraram R$ 400" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Pneu é quem mais deu dinheiro: R\$ 400/ })).toBeInTheDocument();
    const tituloDoMes = within(bloco("o-mes-ate-hoje")).getByRole("heading").textContent;
    const tituloDoDia = within(bloco("dia-a-dia")).getByRole("heading").textContent;
    await user.click(within(bloco("curva-abc")).getByRole("button", { name: "Ver como tabela" }));
    expect(within(bloco("curva-abc")).getByRole("row", { name: /Pneu/ })).toBeInTheDocument();

    await user.click(chip("Mês passado"));

    expect(chip("Mês passado")).toHaveAttribute("aria-pressed", "true");
    expect(cartao("Vendido")).toHaveTextContent(/200,00/);
    expect(cartao("Vendido")).not.toHaveTextContent(/1\.000,00/);
    expect(screen.getByRole("heading", { name: "De R$ 200 vendidos, sobraram R$ 150" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Palheta é quem mais deu dinheiro: R\$ 150/ })).toBeInTheDocument();
    expect(within(bloco("o-mes-ate-hoje")).getByRole("heading").textContent).not.toBe(tituloDoMes);
    expect(within(bloco("dia-a-dia")).getByRole("heading").textContent).not.toBe(tituloDoDia);
    const abc = within(bloco("curva-abc"));
    expect(abc.getByRole("row", { name: /Palheta/ })).toBeInTheDocument();
    expect(abc.queryByRole("row", { name: /Pneu/ })).toBeNull();
  });

  it("a comparação com o mês anterior só aparece quando o período é um mês", async () => {
    listarOrdens.mockResolvedValue(DOIS_MESES);
    const { user } = renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });
    expect(cartao("Vendido")).toHaveTextContent(/contra/);

    await user.click(chip("Hoje"));
    expect(cartao("Vendido")).not.toHaveTextContent(/contra/);
  });

  it("Falta receber não compara com o mês anterior (o de lá já foi quase todo recebido)", async () => {
    listarOrdens.mockResolvedValue(DOIS_MESES);
    renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });
    expect(cartao("Vendido")).toHaveTextContent(/contra/);
    expect(cartao("Falta receber")).not.toHaveTextContent(/contra/);
  });

  it("De depois de Até: avisa ao lado das datas", async () => {
    listarOrdens.mockResolvedValue(DOIS_MESES);
    const { user } = renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });
    const de = screen.getByLabelText("De");
    await user.clear(de);
    await user.type(de, "2099-12-31");
    expect(screen.getByRole("alert")).toHaveTextContent("A data De precisa ser antes da Até");
  });

  it("período sem venda: a frase e o botão que volta pro mês", async () => {
    listarOrdens.mockResolvedValue([]);
    const { user } = renderizar(<RelatoriosPage />);
    expect(await screen.findByRole("heading", { name: "Nenhuma venda neste período" })).toBeInTheDocument();

    await user.click(chip("Hoje"));
    await user.click(screen.getByRole("button", { name: "Ver este mês" }));
    expect(chip("Este mês")).toHaveAttribute("aria-pressed", "true");
  });

  it("os botões Ir para estão no topo, e o Resumo pro dono mora aqui", async () => {
    listarOrdens.mockResolvedValue(DOIS_MESES);
    renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });
    const ir = within(screen.getByRole("navigation", { name: "Ir para" }));
    for (const nome of ["Resumo", "Por item", "Curva ABC", "Próximos 30 dias"]) {
      expect(ir.getByRole("button", { name: nome })).toBeInTheDocument();
    }
    expect(screen.getByText("Resumo pro dono:")).toBeInTheDocument();
  });
});

describe("RelatoriosPage — nada de curva suave", () => {
  it("os gráficos de dia e a Curva ABC só têm retas no desenho", async () => {
    listarOrdens.mockResolvedValue(DOIS_MESES);
    renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });
    for (const id of ["o-mes-ate-hoje", "dia-a-dia", "curva-abc", "proximos-30-dias"]) {
      const caminhos = Array.from(bloco(id).querySelectorAll("path")).map((p) => p.getAttribute("d") ?? "");
      for (const d of caminhos) expect(d, `${id}: ${d}`).not.toMatch(/[CcQqSsTtAa]/);
    }
  });
});

describe("RelatoriosPage — Próximos dias (#389)", () => {
  it("só com Relações: não busca as contas e mostra os dois 'Sem acesso'", async () => {
    operador = { id: "op", admin: false, permissoes: ["relatorios"] };
    renderizar(<RelatoriosPage />);

    expect(await screen.findByText("Sem acesso a Contas a Pagar")).toBeInTheDocument();
    expect(screen.getByText("Sem acesso a Contas a Receber")).toBeInTheDocument();
    expect(listarContasPagar).not.toHaveBeenCalled();
    expect(listarContasReceber).not.toHaveBeenCalled();
  });

  it("com Relações e Contas a Pagar: busca só as contas a pagar", async () => {
    operador = { id: "op", admin: false, permissoes: ["relatorios", "contas_pagar"] };
    renderizar(<RelatoriosPage />);

    expect(await screen.findByText("Sem acesso a Contas a Receber")).toBeInTheDocument();
    expect(screen.queryByText("Sem acesso a Contas a Pagar")).not.toBeInTheDocument();
    expect(listarContasPagar).toHaveBeenCalledWith("loja-a");
    expect(listarContasReceber).not.toHaveBeenCalled();
  });

  it("erro ao buscar as contas: diz que não carregou, sem 'Sem acesso', e o resto da página segue", async () => {
    listarContasPagar.mockRejectedValue(new Error("caiu a internet"));
    listarOrdens.mockResolvedValue(DOIS_MESES);
    renderizar(<RelatoriosPage />);

    expect(await screen.findByText(/Não deu pra carregar as contas: caiu a internet/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sobra das OS" })).toBeInTheDocument();
    expect(screen.queryByText(/Sem acesso/)).not.toBeInTheDocument();
  });

  it("erro ao carregar a página: diz o que fazer e deixa tentar de novo", async () => {
    listarOrdens.mockRejectedValueOnce(new Error("sem rede")).mockResolvedValue(DOIS_MESES);
    const { user } = renderizar(<RelatoriosPage />);
    expect(await screen.findByText(/Não deu pra carregar as relações: sem rede/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("heading", { name: "Sobra das OS" })).toBeInTheDocument();
  });
});

describe("RelatoriosPage — quanto tenho hoje (#1177)", () => {
  const ALUGUEL = {
    id: "c1",
    loja_id: "loja-a",
    descricao: "Aluguel",
    valor: 1000,
    vencimento: "2026-11-25",
    categoria_id: null,
    recorrente: false,
    recorrente_ate: null,
    status: "pendente",
    data_pagamento: null,
    caixa_movimento_id: null,
    operador_id: null,
    criado_em: "2026-11-01T12:00:00",
  };

  it("lê o valor da loja e o cartão começa dele", async () => {
    listarContasPagar.mockResolvedValue([ALUGUEL]);
    buscarSaldoInformado.mockResolvedValue({
      loja_id: "loja-a",
      valor: 3000,
      informado_em: "2026-11-17",
      atualizado_em: null,
    });
    renderizar(<RelatoriosPage />);

    expect(
      await screen.findByRole("heading", { name: "O dia mais apertado é 25/11: R$ 2 mil (Aluguel)" }),
    ).toBeInTheDocument();
    expect(buscarSaldoInformado).toHaveBeenCalledWith("loja-a");
    expect(screen.getByText(/Quanto tenho hoje:/).closest("p")).toHaveTextContent(/atualizado em 17\/11/);
  });

  it("o admin informa: grava na loja com o dia de hoje, e o cartão passa a começar do valor", async () => {
    listarContasPagar.mockResolvedValue([ALUGUEL]);
    const { user } = renderizar(<RelatoriosPage />);

    await user.click(await screen.findByRole("button", { name: "Informar quanto tenho hoje" }));
    await user.type(screen.getByRole("textbox", { name: /Valor em reais/ }), "1.500,00");
    await user.click(screen.getByRole("button", { name: "Salvar valor" }));

    expect(salvarSaldoInformado).toHaveBeenCalledWith("loja-a", 1500, HOJE);
    expect(
      await screen.findByRole("heading", { name: "O dia mais apertado é 25/11: R$ 500 (Aluguel)" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Quanto tenho hoje:/).closest("p")).toHaveTextContent(/atualizado hoje/);
  });

  it("trocou de loja enquanto apagava: o valor da loja nova continua na tela", async () => {
    listarContasPagar.mockResolvedValue([ALUGUEL]);
    buscarSaldoInformado.mockImplementation(async (loja: string) => ({
      loja_id: loja,
      valor: loja === "loja-a" ? 3000 : 5000,
      informado_em: "2026-11-17",
      atualizado_em: null,
    }));
    let terminarDeApagar!: () => void;
    apagarSaldoInformado.mockImplementation(
      () =>
        new Promise<void>((r) => {
          terminarDeApagar = r;
        }),
    );
    const { user, rerender } = renderizar(<RelatoriosPage />);

    await user.click(await screen.findByRole("button", { name: "Apagar o valor" }));
    await user.click(await screen.findByRole("button", { name: "Apagar valor" }));
    expect(apagarSaldoInformado).toHaveBeenCalledWith("loja-a");

    lojaAtual = { ...LOJA, id: "loja-b", nome: "Loja B" };
    rerender(<RelatoriosPage />);
    expect(await screen.findByText(/R\$\s5\.000,00/)).toBeInTheDocument();

    await act(async () => {
      terminarDeApagar();
    });

    expect(screen.getByText(/Quanto tenho hoje:/).closest("p")).toHaveTextContent(/R\$\s5\.000,00/);
  });

  it("quem não é admin não vê o botão de informar", async () => {
    operador = { id: "op", admin: false, permissoes: ["relatorios", "contas_pagar", "contas_receber"] };
    listarContasPagar.mockResolvedValue([ALUGUEL]);
    renderizar(<RelatoriosPage />);

    expect(await screen.findByRole("heading", { name: /Quanto falta cobrir/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Informar quanto tenho hoje" })).toBeNull();
  });

  it("erro ao ler o valor: o cartão segue como 'quanto falta cobrir', com um aviso pequeno", async () => {
    listarContasPagar.mockResolvedValue([ALUGUEL]);
    buscarSaldoInformado.mockRejectedValue(new Error("caiu a internet"));
    renderizar(<RelatoriosPage />);

    expect(await screen.findByRole("heading", { name: /Quanto falta cobrir/ })).toBeInTheDocument();
    expect(screen.getByText(/Não deu pra ler quanto a loja tem hoje: caiu a internet/)).toBeInTheDocument();
  });
});

describe("RelatoriosPage: a aba DRE (#388)", () => {
  it("a Visão geral é a de sempre; clicar em DRE troca pro DRE e voltar traz tudo de volta", async () => {
    listarOrdens.mockResolvedValue(DOIS_MESES);
    const { user } = renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });
    const abas = within(screen.getByRole("tablist", { name: "Partes de Relações" }));
    expect(abas.getByRole("tab", { name: "Visão geral" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("heading", { name: "DRE" })).toBeNull();
    expect(carregarDadosDoDre).not.toHaveBeenCalled();

    await user.click(abas.getByRole("tab", { name: "DRE" }));
    expect(await screen.findByRole("heading", { name: "DRE" })).toBeInTheDocument();
    expect(abas.getByRole("tab", { name: "DRE" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("heading", { name: "Sobra das OS" })).toBeNull();
    expect(carregarDadosDoDre).toHaveBeenCalledWith("loja-a");

    await user.click(abas.getByRole("tab", { name: "Visão geral" }));
    expect(await screen.findByRole("heading", { name: "Sobra das OS" })).toBeInTheDocument();
  });

  it("o DRE de verdade (montarDre) mostra a receita da OS do mês", async () => {
    listarOrdens.mockResolvedValue(DOIS_MESES);
    const { user } = renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });
    await user.click(screen.getByRole("tab", { name: "DRE" }));
    const tabela = await screen.findByRole("table");
    expect(within(tabela).getByRole("row", { name: /Receita bruta/ })).toHaveTextContent(/R\$\s1\.000,00/);
  });

  it("erro de carga da página aparece também na aba DRE", async () => {
    listarOrdens.mockRejectedValue(new Error("sem internet"));
    const { user } = renderizar(<RelatoriosPage />);
    await user.click(await screen.findByRole("tab", { name: "DRE" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Não deu pra carregar as relações/);
    expect(screen.queryByRole("heading", { name: "DRE" })).toBeNull();
  });
});

describe("RelatoriosPage: a aba De onde vieram (#1022)", () => {
  const COM_ORIGEM = [
    { ...ordem(HOJE, "João", [item("Pneu", 1000, 600)]), origem: "google", origem_detalhe: "Anúncio" },
    ordem(HOJE, "Ana", [item("Válvula", 50, 10)]),
    { ...ordem("2026-10-10", "Maria", [item("Palheta", 200, 50)]), origem: "indicacao" },
  ] as OrdemServico[];

  it("a aba mostra cada origem no período lá de cima; trocar o período muda os números", async () => {
    listarOrdens.mockResolvedValue(COM_ORIGEM);
    const { user } = renderizar(<RelatoriosPage />);
    await screen.findByRole("heading", { name: "Sobra das OS" });
    expect(listarClientesDaOrigem).not.toHaveBeenCalled();

    await user.click(screen.getByRole("tab", { name: "De onde vieram" }));
    const tabela = await screen.findByRole("table", { name: "Quanto cada origem trouxe" });
    expect(within(tabela).getByRole("row", { name: /Google/ })).toHaveTextContent(/R\$\s1\.000,00/);
    expect(within(tabela).getByRole("row", { name: /Não informado/ })).toHaveTextContent(/R\$\s50,00/);
    expect(within(tabela).queryByRole("row", { name: /Indicação/ })).toBeNull();
    expect(listarClientesDaOrigem).toHaveBeenCalledTimes(1);

    await user.click(chip("Mês passado"));
    const doMesPassado = await screen.findByRole("table", { name: "Quanto cada origem trouxe" });
    expect(within(doMesPassado).getByRole("row", { name: /Indicação/ })).toHaveTextContent(/R\$\s200,00/);
    expect(within(doMesPassado).queryByRole("row", { name: /Google/ })).toBeNull();
  });

  it("sem o módulo Clientes: a aba abre e não busca os clientes", async () => {
    operador = { id: "op", admin: false, permissoes: ["relatorios"] };
    listarOrdens.mockResolvedValue(COM_ORIGEM);
    const { user } = renderizar(<RelatoriosPage />);
    await user.click(await screen.findByRole("tab", { name: "De onde vieram" }));
    await screen.findByRole("table", { name: "Quanto cada origem trouxe" });
    expect(screen.getByText(/clientes novos aparece pra quem tem acesso a clientes/i)).toBeInTheDocument();
    expect(listarClientesDaOrigem).not.toHaveBeenCalled();
  });
});

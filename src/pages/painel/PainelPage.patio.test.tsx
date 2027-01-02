// @vitest-environment jsdom
/**
 * #1101: o Início sem a tabela "OS abertas" e sem o "Veículos no pátio" (eram a
 * mesma coisa duas vezes) — no lugar, o "No pátio agora", em 2 colunas — e o
 * cartão "Hoje até agora". A conta do cartão é testada em `schemas/painelInicio`;
 * aqui se confere o que a TELA mostra.
 */
import { render, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@/testes/tela";
import type { HojeAteAgora } from "@/schemas/painelInicio";
import type { Operador } from "@/types/operador";
import type { OrdemServico } from "@/types/os";

// A lista do pátio e do calendário rola por dentro (AreaRolavel), que mede com
// ResizeObserver; o jsdom não tem.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const listarOrdens = vi.fn();
vi.mock("@/lib/ordensServico", () => ({ listarOrdens: (...a: unknown[]) => listarOrdens(...a) }));
vi.mock("@/lib/clientes", () => ({ listarClientes: async () => [] }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/retornos", () => ({
  listarOrdensParaRetornos: async () => [],
  listarServicosComIntervalo: async () => [],
  listarDonosDosVeiculos: async () => new Map(),
}));
vi.mock("@/lib/caixa", () => ({
  listarMovimentosCaixa: async () => [],
  buscarCustoDasOrdens: async () => new Map(),
}));
vi.mock("@/lib/contasPagar", () => ({ listarContasPagar: async () => [] }));
vi.mock("@/lib/fechamentoCaixa", () => ({ listarFechamentosCaixa: async () => [] }));
vi.mock("@/lib/whatsapp", () => ({ abrirWhatsappSemNumero: vi.fn(), abrirConversaWhatsapp: vi.fn() }));
vi.mock("@/lib/modelosWhatsapp", async (original) => ({
  ...(await original<typeof import("@/lib/modelosWhatsapp")>()),
  listarModelosWhatsapp: async () => ({}),
  ultimasMensagensPorReferencia: async () => new Map(),
  registrarMensagemAberta: vi.fn(),
}));
vi.mock("@/lib/pecas", () => ({ listarPecas: async () => [] }));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({
  buscarConfiguracaoFiscal: async () => null,
  buscarConfiguracaoPainelInicio: async () => ["vendas_mes"],
  confirmarAliquotaCompetencia: vi.fn(),
}));

// O cartão "Hoje até agora" mostra o que a função devolve. Por padrão é a
// função de verdade; os testes da frase (acima, abaixo) trocam a resposta.
let respostaDoHojeAteAgora: HojeAteAgora | null = null;
vi.mock("@/schemas/painelInicio", async (original) => {
  const real = await original<typeof import("@/schemas/painelInicio")>();
  return {
    ...real,
    hojeAteAgora: (...a: Parameters<typeof real.hojeAteAgora>) => respostaDoHojeAteAgora ?? real.hojeAteAgora(...a),
  };
});

let operador: Partial<Operador> = {};
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: { id: "loja-a", nome: "Loja Centro" } }),
}));

const { PainelPage, colunasDoPatio } = await import("./PainelPage");

let contador = 0;
function os(extra: Partial<OrdemServico> & { cliente?: { nome: string }; valor?: number }): OrdemServico {
  contador += 1;
  const { valor, ...resto } = extra;
  return {
    id: `os-${contador}`,
    numero: contador,
    loja_id: "loja-a",
    tipo: "os",
    cliente_id: `c-${contador}`,
    veiculo_id: `v-${contador}`,
    status: "em_andamento",
    km_entrada: null,
    descricao_problema: null,
    forma_pagamento: null,
    parcelas: 1,
    data_abertura: new Date().toISOString(),
    data_fechamento: null,
    vendedor_id: null,
    criado_por_id: null,
    atualizado_por_id: null,
    cliente: { nome: `Cliente ${contador}` },
    veiculo: { placa: `AAA${contador}A00`, marca: "Fiat", modelo: "Uno", cor: "Prata", tipo: "carro" },
    itens: valor ? [{ quantidade: 1, preco_unitario: valor, desconto: 0 } as never] : [],
    ...resto,
  } as OrdemServico;
}

function Local() {
  const l = useLocation();
  return <p data-testid="local">{`${l.pathname}|${JSON.stringify(l.state)}`}</p>;
}

function montar() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<PainelPage />} />
        <Route path="*" element={<Local />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  contador = 0;
  respostaDoHojeAteAgora = null;
  operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
  listarOrdens.mockReset();
  listarOrdens.mockResolvedValue([]);
});

describe("colunasDoPatio", () => {
  it("em andamento vai pra 'Em serviço', concluída pra 'Pronto pra retirar'; faturada, balcão e orçamento ficam de fora", () => {
    const emServico = os({ status: "em_andamento" });
    const pronta = os({ status: "concluida" });
    const faturada = os({ status: "faturada" });
    const balcao = os({ status: "concluida", tipo: "venda_balcao" });
    const balcaoAberta = os({ status: "em_andamento", tipo: "venda_balcao" });
    const colunas = colunasDoPatio([emServico, pronta, faturada, balcao, balcaoAberta]);
    expect(colunas.emServico.map((o) => o.id)).toEqual([emServico.id]);
    expect(colunas.prontos.map((o) => o.id)).toEqual([pronta.id]);
  });

  it("OS sem veículo não é carro no pátio (fica de fora das duas colunas)", () => {
    const comCarro = os({ status: "em_andamento" });
    const semCarro = os({ status: "em_andamento", veiculo_id: null, veiculo: null } as never);
    const prontaSemCarro = os({ status: "concluida", veiculo_id: null, veiculo: null } as never);
    const colunas = colunasDoPatio([comCarro, semCarro, prontaSemCarro]);
    expect(colunas.emServico.map((o) => o.id)).toEqual([comCarro.id]);
    expect(colunas.prontos).toEqual([]);
  });

  it("o mais antigo vem primeiro, em cada coluna", () => {
    const novo = os({ data_abertura: "2026-11-20T10:00:00Z" });
    const velho = os({ data_abertura: "2026-11-10T10:00:00Z" });
    expect(colunasDoPatio([novo, velho]).emServico.map((o) => o.id)).toEqual([velho.id, novo.id]);
  });
});

describe("PainelPage: No pátio agora", () => {
  it("uma OS aberta aparece UMA vez só no pátio, na coluna 'Em serviço'; a concluída, na outra; faturada e balcão não aparecem", async () => {
    listarOrdens.mockResolvedValue([
      os({ status: "em_andamento", cliente: { nome: "Ana Aberta" } }),
      os({ status: "concluida", cliente: { nome: "Paulo Pronto" } }),
      os({ status: "faturada", cliente: { nome: "Fabio Faturado" } }),
      os({ status: "concluida", tipo: "venda_balcao", cliente: { nome: "Bia Balcao" } }),
    ]);
    montar();
    const patio = await screen.findByRole("region", { name: "No pátio agora" });
    const emServico = within(patio).getByRole("region", { name: /Em serviço/ });
    const prontos = within(patio).getByRole("region", { name: /Pronto pra retirar/ });

    expect(within(patio).getAllByText("Ana Aberta")).toHaveLength(1);
    expect(within(emServico).getByText("Ana Aberta")).toBeTruthy();
    expect(within(prontos).queryByText("Ana Aberta")).toBeNull();
    expect(within(prontos).getByText("Paulo Pronto")).toBeTruthy();
    expect(within(emServico).queryByText("Paulo Pronto")).toBeNull();
    expect(within(patio).queryByText("Fabio Faturado")).toBeNull();
    expect(within(patio).queryByText("Bia Balcao")).toBeNull();
    // A tabela antiga e o bloco duplicado saíram.
    expect(screen.queryByText("OS abertas")).toBeNull();
    expect(screen.queryByText("Veículos no pátio")).toBeNull();
  });

  it("a coluna rola por dentro mesmo com poucos carros (o carro em pé, em tela estreita, não vaza do cartão)", async () => {
    listarOrdens.mockResolvedValue([os({}), os({}), os({})]);
    montar();
    const coluna = await screen.findByRole("region", { name: "Em serviço" });
    expect(coluna.querySelector(".overflow-y-auto li")).toBeTruthy();
  });

  it("cada carro mostra o cliente, a placa e o modelo, a idade e o desenho do veículo", async () => {
    listarOrdens.mockResolvedValue([os({ cliente: { nome: "Ana Aberta" } })]);
    montar();
    const patio = await screen.findByRole("region", { name: "No pátio agora" });
    const texto = patio.textContent ?? "";
    expect(texto).toContain("Ana Aberta");
    expect(texto).toContain("AAA1A00 · Fiat Uno");
    expect(texto).toMatch(/No pátio hoje/);
    expect(patio.querySelector("svg")).toBeTruthy();
  });

  it("clicar no carro abre a OS (e dá pra fazer pelo teclado)", async () => {
    const aberta = os({ cliente: { nome: "Ana Aberta" } });
    listarOrdens.mockResolvedValue([aberta]);
    montar();
    const botao = await screen.findByRole("button", { name: /Ana Aberta/ });
    botao.focus();
    await userEvent.keyboard("{Enter}");
    expect((await screen.findByTestId("local")).textContent).toBe(
      `/ordens-servico|${JSON.stringify({ abrirOrdemId: aberta.id })}`,
    );
  });

  it("sem carro nenhum: 'Nenhum carro no pátio agora' e um botão pra abrir uma OS", async () => {
    montar();
    const patio = await screen.findByRole("region", { name: "No pátio agora" });
    expect(within(patio).getByText("Nenhum carro no pátio agora")).toBeTruthy();
    const link = within(patio).getByRole("link", { name: /Abrir uma OS/ });
    expect(link.getAttribute("href")).toBe("/ordens-servico");
  });

  it("sem o módulo OS: o bloco não existe e as OS nem são pedidas", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    montar();
    await screen.findByText(/Início/);
    await waitFor(() => expect(screen.queryByText("Carregando...")).toBeNull());
    expect(screen.queryByRole("region", { name: "No pátio agora" })).toBeNull();
    expect(listarOrdens).not.toHaveBeenCalled();
  });
});

describe("PainelPage: Resumo pro dono", () => {
  it("o botão não aparece mais no Início (nem pra quem tem Caixa e Relações)", async () => {
    operador = { id: "op", admin: true, permissoes: ["caixa", "relatorios", "ordens_servico"] };
    montar();
    await screen.findByRole("region", { name: "No pátio agora" });
    expect(screen.queryByText("Resumo pro dono:")).toBeNull();
    expect(screen.queryByRole("button", { name: "Este mês" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Resumo pro dono/ })).toBeNull();
  });
});

describe("PainelPage: Hoje até agora", () => {
  function cartao() {
    return screen.findByRole("region", { name: "Hoje até agora" });
  }

  it("mostra o vendido hoje em R$ com 2 casas", async () => {
    listarOrdens.mockResolvedValue([os({ valor: 1234.5 }), os({ valor: 100 })]);
    montar();
    const c = await cartao();
    expect((c.textContent ?? "").replace(/\u00a0/g, " ")).toContain("R$ 1.334,50");
  });

  it("sem semanas anteriores pra comparar: só o vendido e uma linha discreta dizendo isso", async () => {
    listarOrdens.mockResolvedValue([os({ valor: 200 })]);
    montar();
    const c = await cartao();
    const texto = (c.textContent ?? "").replace(/\u00a0/g, " ");
    expect(texto).toContain("R$ 200,00");
    expect(texto).toContain("Ainda sem semanas anteriores pra comparar");
    expect(texto).not.toMatch(/acima|abaixo|comum/);
  });

  it("acima da média: a frase aparece com a seta pra cima", async () => {
    listarOrdens.mockResolvedValue([os({ valor: 560 })]);
    respostaDoHojeAteAgora = {
      vendidoHoje: 560,
      media: 500,
      diferencaPercentual: 12,
      direcao: "acima",
      frase: "12% acima de uma terça comum",
    };
    montar();
    const c = await cartao();
    expect(c.textContent).toContain("12% acima de uma terça comum");
    expect(c.textContent).not.toContain("Ainda sem semanas");
    expect(c.querySelector("[data-direcao='acima']")).toBeTruthy();
    expect(c.querySelector("[data-direcao='acima'].text-ok")).toBeTruthy();
  });

  it("abaixo da média: o '−' escrito, a seta pra baixo e vermelho", async () => {
    listarOrdens.mockResolvedValue([os({ valor: 440 })]);
    respostaDoHojeAteAgora = {
      vendidoHoje: 440,
      media: 500,
      diferencaPercentual: -12,
      direcao: "abaixo",
      frase: "12% abaixo de uma terça comum",
    };
    montar();
    const c = await cartao();
    const faixa = c.querySelector("[data-direcao='abaixo']") as HTMLElement;
    expect(faixa.textContent).toContain("−12% abaixo de uma terça comum");
    expect(faixa.className).toContain("text-perigo");
    expect(faixa.querySelector("svg")).toBeTruthy();
  });

  it("de manhã, com a média até a hora zerada: a frase neutra, sem porcentagem nem vermelho", async () => {
    listarOrdens.mockResolvedValue([os({ valor: 0 })]);
    respostaDoHojeAteAgora = {
      vendidoHoje: 0,
      media: 0,
      diferencaPercentual: null,
      direcao: null,
      frase: "Até esta hora, uma terça comum ainda não tinha vendido",
    };
    montar();
    const c = await cartao();
    const texto = c.textContent ?? "";
    expect(texto).toContain("Até esta hora, uma terça comum ainda não tinha vendido");
    expect(texto).not.toContain("Ainda sem semanas");
    expect(texto).not.toMatch(/%/);
    expect(c.querySelector(".text-perigo")).toBeNull();
  });

  it("se a carga falhar, o cartão não mostra R$ 0,00 com cara de certo", async () => {
    listarOrdens.mockRejectedValue(new Error("sem rede"));
    montar();
    const c = await cartao();
    const texto = (c.textContent ?? "").replace(/\u00a0/g, " ");
    expect(texto).not.toContain("R$ 0,00");
    expect(texto).not.toContain("Ainda sem semanas");
    expect(texto).toContain("Não deu pra carregar");
  });

  it("o dia virou com a tela aberta: no próximo render o cartão já é do dia novo", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 1, 23, 50));
      listarOrdens.mockResolvedValue([os({ valor: 300, data_abertura: new Date(2026, 11, 1, 9, 0).toISOString() })]);
      montar();
      const c = await cartao();
      expect((c.textContent ?? "").replace(/\u00a0/g, " ")).toContain("R$ 300,00");
      // Passou da meia-noite; qualquer coisa que redesenhe a tela (trocar o mês).
      vi.setSystemTime(new Date(2026, 11, 2, 0, 10));
      await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
      await waitFor(() =>
        expect((c.textContent ?? "").replace(/\u00a0/g, " ")).not.toContain("R$ 300,00"),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("sem o módulo OS: o cartão não aparece", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    montar();
    await screen.findByText(/Início/);
    await waitFor(() => expect(screen.queryByText("Carregando...")).toBeNull());
    expect(screen.queryByRole("region", { name: "Hoje até agora" })).toBeNull();
  });
});

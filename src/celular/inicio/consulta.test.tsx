// @vitest-environment jsdom
/** O Início de quem é "Só consulta" no celular (#1353): vê os números e o pátio, não mexe em nada. */
import { act, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/testes/tela";
import { formatarMoeda } from "@/schemas/dinheiro";
import type { Operador } from "@/types/operador";
import type { OrdemServico } from "@/types/os";

const listarOrdens = vi.fn();
const listarMovimentosCaixa = vi.fn();
const buscarCustoDasOrdens = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: true, aoMudarARede: () => () => {} }));
vi.mock("@/lib/ordensServico", () => ({ listarOrdens: (l: string) => listarOrdens(l) }));
vi.mock("@/lib/caixa", () => ({
  listarMovimentosCaixa: (l: string) => listarMovimentosCaixa(l),
  buscarCustoDasOrdens: (ids: string[]) => buscarCustoDasOrdens(ids),
}));
// O Início do PC, pra comparar: o que ele busca a mais não importa aqui.
vi.mock("@/lib/contasPagar", () => ({ listarContasPagar: async () => [] }));
vi.mock("@/lib/clientes", () => ({ listarClientes: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({
  buscarConfiguracaoFiscal: async () => null,
  buscarConfiguracaoPainelInicio: async () => ["vendas_mes", "lucro_mes"],
  confirmarAliquotaCompetencia: vi.fn(),
  confirmarTributosDoMes: vi.fn(),
}));
vi.mock("@/components/CentralDoDia", () => ({ CentralDoDia: () => null }));
vi.mock("@/components/AreaRolavel", () => ({ AreaRolavel: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

let auth: { operador: Partial<Operador>; lojaAtual: { id: string; nome: string } | null };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));

const { Consulta } = await import("./Consulta");
const { PainelPage, colunasDoPatio } = await import("@/pages/painel/PainelPage");

/** "Só consulta" com estes módulos e, se for o caso, mais chaves finas. */
const consulta = (permissoes: Operador["permissoes"], finas: string[] = []): Partial<Operador> => ({
  id: "op",
  admin: false,
  permissoes,
  permissoes_finas: ["so_consulta", ...finas] as Operador["permissoes_finas"],
});
const TUDO = consulta(["painel", "caixa", "ordens_servico"], ["ver_custo"]);

const ordem = (n: number, status: string, abertura: string, extra = {}) => ({
  id: `os${n}`, numero: n, status, tipo: "os", data_abertura: abertura, veiculo_id: `v${n}`,
  cliente: { nome: `Cliente ${n}` },
  veiculo: { placa: `ABC1D0${n}`, marca: "Fiat", modelo: "Uno", cor: null, tipo: null },
  itens: [{ id: `i${n}`, tipo: "peca", peca_id: "p", descricao: "Pastilha", quantidade: 1, preco_unitario: 321, desconto: 0 }],
  ...extra,
});
const ORDENS = [
  ordem(1, "em_andamento", "2026-11-18T12:00:00Z"),
  ordem(2, "concluida", "2026-11-17T12:00:00Z"),
  ordem(3, "em_andamento", "2026-11-13T12:00:00Z"),
  ordem(4, "orcamento", "2026-11-18T12:00:00Z"),
  ordem(5, "faturada", "2026-11-10T12:00:00Z"),
  ordem(6, "em_andamento", "2026-11-18T12:00:00Z", { veiculo_id: null, veiculo: null }),
  ordem(7, "concluida", "2026-11-18T12:00:00Z", { tipo: "venda_balcao" }),
  ordem(8, "recusado", "2026-11-18T12:00:00Z"),
  ordem(9, "em_andamento", "2026-11-12T12:00:00Z", { tipo: "venda_balcao" }),
];
const lancamento = (id: string, tipo: string, valor: number, data: string, os: string | null = null) => ({
  id, loja_id: "a", data, tipo, valor, forma_pagamento: "pix", descricao: id, categoria_id: null, ordem_servico_id: os,
  ordem_servico: os ? { id: os, numero: 5, tipo: "os", cliente: { nome: "Cliente 5" }, itens: [] } : null,
});
const MOVIMENTOS = [
  lancamento("m1", "entrada", 1000, "2026-11-10T15:00:00Z", "os5"),
  lancamento("m2", "entrada", 250.5, "2026-11-17T15:00:00Z"),
  lancamento("m3", "saida", 80, "2026-11-12T15:00:00Z"),
  lancamento("m4", "entrada", 500, "2026-10-05T15:00:00Z"),
  // Depois do dia 18: fora da comparação com o mesmo período de outubro.
  lancamento("m5", "entrada", 9000, "2026-10-25T15:00:00Z"),
];

function Onde() {
  return <p data-testid="onde">{useLocation().pathname}</p>;
}
const arvore = () => (
  <MemoryRouter>
    <Routes>
      <Route path="/" element={<Consulta />} />
      <Route path="*" element={<Onde />} />
    </Routes>
  </MemoryRouter>
);
const cartao = (nome: string) => screen.findByRole("button", { name: new RegExp(`^${nome}`) });
const semEspaco = (t: string | null) => (t ?? "").replace(/\s/g, " ");
const reais = (valor: number) => semEspaco(formatarMoeda(valor));
const patio = () => screen.findByRole("region", { name: /^No pátio agora/ });
const placas = (onde: HTMLElement) => [...onde.querySelectorAll("[data-placa-grande]")].map((p) => p.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 12, 0));
  // O jsdom não tem estes.
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  auth = { operador: TUDO, lojaAtual: { id: "a", nome: "Loja A" } };
  listarOrdens.mockReset().mockImplementation(async (l) => (l === "a" ? ORDENS : []));
  listarMovimentosCaixa.mockReset().mockImplementation(async (l) =>
    l === "a" ? MOVIMENTOS : [lancamento("b1", "entrada", 42, "2026-11-02T15:00:00Z")]);
  buscarCustoDasOrdens.mockReset().mockResolvedValue(new Map([["os5", { custo: 300, completo: true }]]));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("os números", () => {
  it("são os mesmos do Início do PC, com os mesmos dados", async () => {
    const pc = render(<MemoryRouter><PainelPage /></MemoryRouter>);
    await screen.findByText("Ganho do mês");
    const doPC = semEspaco(pc.container.textContent);
    pc.unmount();
    render(arvore());
    // 1.000 + 250,50 recebidos; menos 300 de custo e 80 de saída. Outubro fica fora.
    for (const [nome, valor] of [["Recebido no mês", 1250.5], ["Ganho do mês", 870.5]] as const) {
      expect(doPC).toContain(reais(valor));
      expect(semEspaco((await cartao(nome)).textContent)).toContain(reais(valor));
    }
    // A conta do resumo pro dono: tudo em andamento, também o que não tem carro no pátio.
    expect(await cartao("OS abertas")).toHaveTextContent(/^OS abertas4$/);
  });

  it("sem o módulo Início não há número nenhum, nem o Caixa é pedido; o pátio fica", async () => {
    auth.operador = consulta(["caixa", "ordens_servico"], ["ver_custo"]);
    render(arvore());
    await patio();
    expect(screen.queryByText(/Recebido no mês|Ganho do mês|OS abertas/)).not.toBeInTheDocument();
    expect(listarMovimentosCaixa).not.toHaveBeenCalled();
  });

  it("sem 'Ver custo e lucro' não há ganho, nem o custo é pedido", async () => {
    auth.operador = consulta(["painel", "caixa", "ordens_servico"]);
    render(arvore());
    await cartao("Recebido no mês");
    expect(screen.queryByText(/Ganho/)).not.toBeInTheDocument();
    expect(buscarCustoDasOrdens).not.toHaveBeenCalled();
  });

  it("quem tem Relações lê o Caixa inteiro e vê o ganho, como no PC", async () => {
    auth.operador = consulta(["painel", "relatorios"]);
    render(arvore());
    expect(semEspaco((await cartao("Recebido no mês")).textContent)).toContain(reais(1250.5));
    expect(semEspaco((await cartao("Ganho do mês")).textContent)).toContain(reais(870.5));
  });

  it("sem o Caixa o recebido diz que não tem acesso, e nunca R$ 0,00", async () => {
    auth.operador = consulta(["painel", "ordens_servico"], ["ver_custo"]);
    render(arvore());
    expect(await screen.findByText("Sem acesso a Caixa Diário")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Recebido/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/R\$|Ganho/);
    expect(listarMovimentosCaixa).not.toHaveBeenCalled();
  });

  it("sem Ordens de Serviço não há OS abertas nem pátio, nem a OS é pedida", async () => {
    auth.operador = consulta(["painel", "caixa"]);
    render(arvore());
    await cartao("Recebido no mês");
    expect(screen.queryByText(/OS abertas|pátio/)).not.toBeInTheDocument();
    expect(listarOrdens).not.toHaveBeenCalled();
  });

  it("quem não tem nada do Início lê uma frase, não uma tela vazia", async () => {
    auth.operador = consulta(["clientes"]);
    render(arvore());
    expect(await screen.findByText(/Seu usuário não vê os números da loja nem o pátio/)).toBeInTheDocument();
  });

  it("tocar num número explica a conta", async () => {
    render(arvore());
    await userEvent.setup().click(await cartao("Ganho do mês"));
    const folha = within(screen.getByRole("dialog", { name: "Ganho do mês" }));
    const linhas = semEspaco(folha.getByText("Recebido").closest("dl")!.textContent);
    expect(linhas).toBe(`Recebido${reais(1250.5)}Menos custos e saídas${reais(380)}Ganho${reais(870.5)}`);
    // 870,50 contra 500 até o dia 18 de outubro: subiu, e subir é bom.
    expect(folha.getByText(/contra outubro/).parentElement).toHaveTextContent(/^\+74% ?contra outubro$/);
    expect(folha.getByText(/contra outubro/).parentElement).toHaveClass("text-ok");
  });

  it("a folha do recebido não fala do ganho", async () => {
    auth.operador = consulta(["painel", "caixa"]);
    render(arvore());
    await userEvent.setup().click(await cartao("Recebido no mês"));
    const folha = screen.getByRole("dialog", { name: "Recebido no mês" });
    expect(semEspaco(folha.textContent)).toContain(reais(1250.5));
    expect(folha.textContent).not.toMatch(/ganho|custo/i);
  });

  it("tocar em OS abertas abre a lista", async () => {
    render(arvore());
    await userEvent.setup().click(await cartao("OS abertas"));
    expect(screen.getByTestId("onde")).toHaveTextContent(/^\/os$/);
  });
});

describe("o pátio", () => {
  it("tem os mesmos carros do PC, um cartão por OS, o mais antigo primeiro", async () => {
    render(arvore());
    const { emServico, prontos } = colunasDoPatio(ORDENS as unknown as OrdemServico[]);
    const doPC = [...emServico, ...prontos].map((o) => o.veiculo!.placa);
    expect(doPC).toEqual(["ABC1D03", "ABC1D01", "ABC1D02"]);
    const bloco = await patio();
    expect(placas(bloco)).toEqual(doPC);
    expect(within(bloco).getAllByRole("listitem")).toHaveLength(3);
    expect(within(bloco).getByRole("heading", { name: "No pátio agora (3)" })).toBeInTheDocument();
    expect(within(bloco).getByText("2 em serviço · 1 pronto pra retirar")).toBeInTheDocument();
  });

  it("cada cartão diz o estado, o carro, o cliente e há quanto tempo, sem preço", async () => {
    render(arvore());
    const cartoes = within(await patio()).getAllByRole("button");
    expect(cartoes[0]).toHaveTextContent(/ABC1D03.*Em serviço.*Fiat Uno.*Cliente 3.*No pátio há 5 dias/);
    expect(cartoes[2]).toHaveTextContent(/ABC1D02.*Pronto pra retirar.*No pátio ontem/);
    for (const c of cartoes) expect(c.textContent).not.toContain("R$");
  });

  it("tocar no carro abre a OS dele", async () => {
    render(arvore());
    await userEvent.setup().click(within(await patio()).getByRole("button", { name: /ABC1D02/ }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/os/os2");
  });

  it("pátio cheio mostra os primeiros e o resto num toque", async () => {
    listarOrdens.mockResolvedValue(
      Array.from({ length: 9 }, (_, i) => ordem(i + 1, i === 0 ? "concluida" : "em_andamento", `2026-11-1${i % 8}T12:00:00Z`)),
    );
    render(arvore());
    const bloco = await patio();
    expect(placas(bloco)).toHaveLength(5);
    expect(within(bloco).getByText("8 em serviço · 1 pronto pra retirar")).toBeInTheDocument();
    await userEvent.setup().click(within(bloco).getByRole("button", { name: "Ver todos os 9 carros" }));
    expect(new Set(placas(bloco)).size).toBe(9);
    expect(within(bloco).queryByRole("button", { name: /Ver todos/ })).not.toBeInTheDocument();
    // O botão some: quem usa leitor de tela continua no primeiro carro novo.
    expect(within(bloco).getAllByRole("button")[5]).toHaveFocus();
  });

  it("vazio tem frase", async () => {
    listarOrdens.mockResolvedValue([]);
    render(arvore());
    expect(within(await patio()).getByText("Nenhum carro no pátio agora.")).toBeInTheDocument();
  });
});

describe("não mexe em nada", () => {
  it("nenhum campo, e cada botão só abre ou mostra", async () => {
    render(arvore());
    await patio();
    expect(document.querySelectorAll("input, select, textarea, form")).toHaveLength(0);
    const botoes = screen.getAllByRole("button").map((b) => b.textContent);
    expect(botoes).toHaveLength(6); // 3 números e 3 carros
    for (const nome of botoes) expect(nome).toMatch(/^(Recebido|Ganho|OS abertas|ABC1D0)/);
  });
});

describe("a carga", () => {
  it("erro não vira número nem pátio vazio, e 'Tentar de novo' busca outra vez", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listarOrdens.mockRejectedValueOnce(new Error("caiu"));
    render(arvore());
    const tentar = await screen.findByRole("button", { name: "Tentar de novo" });
    expect(document.body.textContent).not.toMatch(/R\$|Nenhum carro/);
    await userEvent.setup().click(tentar);
    await patio();
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).not.toBeInTheDocument();
  });

  it("a resposta atrasada da loja antiga não entra na nova", async () => {
    let soltarA: (m: unknown[]) => void = () => {};
    listarMovimentosCaixa.mockImplementation((l) =>
      l === "a" ? new Promise((r) => (soltarA = r)) : Promise.resolve([lancamento("b1", "entrada", 42, "2026-11-02T15:00:00Z")]));
    const tela = render(arvore());
    await waitFor(() => expect(listarMovimentosCaixa).toHaveBeenCalledWith("a"));
    auth = { ...auth, lojaAtual: { id: "b", nome: "Loja B" } };
    tela.rerender(arvore());
    await cartao("Recebido no mês");
    await act(async () => soltarA(MOVIMENTOS));
    expect(semEspaco((await cartao("Recebido no mês")).textContent)).toContain("42,00");
  });

  it("os números da loja antiga somem na hora da troca", async () => {
    const tela = render(arvore());
    await cartao("Recebido no mês");
    listarOrdens.mockImplementation(() => new Promise(() => {}));
    auth = { ...auth, lojaAtual: { id: "b", nome: "Loja B" } };
    tela.rerender(arvore());
    expect(screen.queryByText("Recebido no mês")).not.toBeInTheDocument();
    expect(screen.queryByText("ABC1D03")).not.toBeInTheDocument();
  });

  it("ganhar 'Ver custo' com a tela aberta não mostra um ganho sem o custo", async () => {
    auth.operador = consulta(["painel", "caixa", "ordens_servico"]);
    const tela = render(arvore());
    await cartao("Recebido no mês");
    buscarCustoDasOrdens.mockImplementation(() => new Promise(() => {}));
    auth = { ...auth, operador: TUDO };
    tela.rerender(arvore());
    await waitFor(() => expect(buscarCustoDasOrdens).toHaveBeenCalled());
    expect(screen.queryByText(/Ganho/)).not.toBeInTheDocument();
  });

  it("voltar em outro dia tira os números de ontem na hora, mesmo sem passar um minuto", async () => {
    vi.setSystemTime(new Date(2026, 10, 30, 23, 59, 50));
    render(arvore());
    await cartao("Recebido no mês");
    let soltar: (m: unknown[]) => void = () => {};
    listarMovimentosCaixa.mockImplementation(() => new Promise((r) => (soltar = r)));
    vi.setSystemTime(new Date(2026, 11, 1, 0, 0, 10));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(screen.queryByText("Recebido no mês")).not.toBeInTheDocument();
    expect(listarMovimentosCaixa).toHaveBeenCalledTimes(2);
    await act(async () => soltar(MOVIMENTOS));
    expect(semEspaco((await cartao("Recebido no mês")).textContent)).toContain(reais(0));
  });

  it("se a atualização falha, os números ficam e dizem de que hora são", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(arvore());
    await cartao("Recebido no mês");
    vi.setSystemTime(new Date(2026, 10, 18, 19, 0));
    listarOrdens.mockRejectedValueOnce(new Error("caiu"));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(await screen.findByText(/Os números abaixo são das 12:00\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Recebido/ })).toBeInTheDocument();
  });

  it("trocar de loja fecha a folha aberta", async () => {
    const tela = render(arvore());
    await userEvent.setup().click(await cartao("Recebido no mês"));
    auth = { ...auth, lojaAtual: { id: "b", nome: "Loja B" } };
    tela.rerender(arvore());
    await waitFor(() => expect(semEspaco(document.body.textContent)).toContain("42,00"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("voltar pro app busca de novo, mas não a cada piscada", async () => {
    render(arvore());
    await cartao("Recebido no mês");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(listarMovimentosCaixa).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(2026, 10, 18, 15, 0));
    listarMovimentosCaixa.mockResolvedValue([lancamento("novo", "entrada", 77, "2026-11-18T17:00:00Z")]);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(semEspaco(screen.getByRole("button", { name: /^Recebido/ }).textContent)).toContain("77,00"));
  });

  it("sem loja diz o que fazer", () => {
    auth = { ...auth, lojaAtual: null };
    render(arvore());
    expect(screen.getByText(/não está em nenhuma loja/)).toBeInTheDocument();
  });
});

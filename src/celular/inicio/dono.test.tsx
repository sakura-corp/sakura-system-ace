// @vitest-environment jsdom
/** O Início do dono no celular (#1343). */
import { act, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/testes/tela";
import { formatarMoeda } from "@/schemas/dinheiro";
import type { Operador } from "@/types/operador";

const listarOrdens = vi.fn();
const listarMovimentosCaixa = vi.fn();
const buscarCustoDasOrdens = vi.fn();
const listarContasPagar = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: true, aoMudarARede: () => () => {} }));
vi.mock("@/lib/ordensServico", () => ({ listarOrdens: (l: string) => listarOrdens(l) }));
vi.mock("@/lib/caixa", () => ({
  listarMovimentosCaixa: (l: string) => listarMovimentosCaixa(l),
  buscarCustoDasOrdens: (ids: string[]) => buscarCustoDasOrdens(ids),
}));
vi.mock("@/lib/contasPagar", () => ({ listarContasPagar: (l: string) => listarContasPagar(l) }));
// O Início do PC, pra comparar os números: o que ele busca a mais não importa aqui.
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

const { Dono } = await import("./Dono");
const { PainelPage } = await import("@/pages/painel/PainelPage");

const item = (id: string, extra = {}) => ({
  id, tipo: "peca", peca_id: "p1", servico_id: null, descricao: "Pastilha", quantidade: 1, preco_unitario: 100, desconto: 0, ...extra,
});
const ordem = (id: string, status: string, extra = {}) => ({
  id, numero: Number(id.replace(/\D/g, "")), status, tipo: "os", data_abertura: "2026-11-17T12:00:00Z", veiculo_id: "v",
  cliente: { nome: `Cliente ${id}` }, veiculo: { placa: "ABC1D23", marca: null, modelo: null, cor: null, tipo: null },
  itens: [item(`i-${id}`)], ...extra,
});
const entrada = (id: string, valor: number, data: string, os: string | null = null) => ({
  id, loja_id: "a", data, tipo: "entrada", valor, forma_pagamento: "pix", descricao: `Entrada ${id}`, categoria_id: null, ordem_servico_id: os,
  ordem_servico: os ? { id: os, numero: 7, tipo: "os", cliente: { nome: "Cliente pago" }, itens: [] } : null,
});
const conta = { id: "c1", descricao: "Aluguel", valor: 900, vencimento: "2026-11-19", status: "pendente" };

const DA_LOJA_A = {
  movimentos: [
    entrada("m1", 1000, "2026-11-10T15:00:00Z", "os7"),
    entrada("m2", 250.5, "2026-11-17T15:00:00Z"),
    { ...entrada("m3", 80, "2026-11-12T15:00:00Z"), tipo: "saida" },
    entrada("m4", 500, "2026-10-05T15:00:00Z"),
  ],
  ordens: [
    ordem("os1", "concluida"),
    ordem("os2", "concluida"),
    ordem("os3", "em_andamento", { itens: [item("bom"), item("sem-preco", { peca_id: null, preco_unitario: 0, descricao: "Coxim" })] }),
    ordem("os4", "orcamento", { numero: null, numero_orcamento: 12, validade: "2026-11-15" }),
    ordem("os5", "em_andamento"),
  ],
  contas: [conta],
};

function Onde() {
  const { pathname, search } = useLocation();
  return <p data-testid="onde">{pathname + search}</p>;
}
const arvore = () => (
  <MemoryRouter>
    <Routes>
      <Route path="/" element={<Dono />} />
      <Route path="*" element={<Onde />} />
    </Routes>
  </MemoryRouter>
);
const cartao = (nome: string) => screen.findByRole("button", { name: new RegExp(`^${nome}`) });
const semEspaco = (t: string | null) => (t ?? "").replace(/\s/g, " ");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 12, 0));
  // O jsdom não tem estes dois.
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  auth = { operador: { id: "op", admin: true, permissoes: [] }, lojaAtual: { id: "a", nome: "Loja A" } };
  listarMovimentosCaixa.mockReset().mockImplementation(async (l) => (l === "a" ? DA_LOJA_A.movimentos : [entrada("b1", 42, "2026-11-02T15:00:00Z")]));
  listarOrdens.mockReset().mockImplementation(async (l) => (l === "a" ? DA_LOJA_A.ordens : []));
  listarContasPagar.mockReset().mockImplementation(async (l) => (l === "a" ? DA_LOJA_A.contas : []));
  buscarCustoDasOrdens.mockReset().mockResolvedValue(new Map([["os7", { custo: 300, completo: true }]]));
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
    // 1.000 + 250,50 recebidos; menos 300 de custo e 80 de saída.
    for (const [nome, valor] of [["Ganho do mês", 870.5], ["Recebido no mês", 1250.5]] as const) {
      const dinheiro = semEspaco(formatarMoeda(valor));
      expect(doPC).toContain(dinheiro);
      expect(semEspaco((await cartao(nome)).textContent)).toContain(dinheiro);
    }
    expect(await cartao("OS abertas")).toHaveTextContent(/^OS abertas2$/);
  });

  it("sem 'Ver custo e lucro' o cartão de ganho não aparece, nem o custo é pedido", async () => {
    auth.operador = { id: "op", admin: false, permissoes: ["caixa", "ordens_servico"] };
    render(arvore());
    await cartao("Recebido no mês");
    expect(screen.queryByText(/Ganho/)).not.toBeInTheDocument();
    expect(buscarCustoDasOrdens).not.toHaveBeenCalled();
  });

  it("sem o Caixa não mostra um recebido pela metade", async () => {
    auth.operador = { id: "op", admin: false, permissoes: ["ver_custo", "ordens_servico"] };
    render(arvore());
    await cartao("OS abertas");
    expect(screen.queryByText(/Recebido|Ganho/)).not.toBeInTheDocument();
    expect(listarMovimentosCaixa).not.toHaveBeenCalled();
  });

  it("trocar de loja troca os números, e os da loja antiga somem na hora", async () => {
    const tela = render(arvore());
    await cartao("Recebido no mês");
    let soltar: (ordens: unknown[]) => void = () => {};
    listarOrdens.mockImplementation(() => new Promise((r) => (soltar = r)));
    auth = { ...auth, lojaAtual: { id: "b", nome: "Loja B" } };
    tela.rerender(arvore());
    expect(screen.queryByText("Recebido no mês")).not.toBeInTheDocument();
    await waitFor(() => expect(listarOrdens).toHaveBeenLastCalledWith("b"));
    soltar([]);
    expect(semEspaco((await cartao("Recebido no mês")).textContent)).toContain("42,00");
    expect(screen.getByText("Nada pendente hoje.")).toBeInTheDocument();
  });

  it("a resposta atrasada da loja antiga não entra na nova", async () => {
    let soltarA: (m: unknown[]) => void = () => {};
    listarMovimentosCaixa.mockImplementation((l) =>
      l === "a" ? new Promise((r) => (soltarA = r)) : Promise.resolve([entrada("b1", 42, "2026-11-02T15:00:00Z")]));
    const tela = render(arvore());
    await waitFor(() => expect(listarMovimentosCaixa).toHaveBeenCalledWith("a"));
    auth = { ...auth, lojaAtual: { id: "b", nome: "Loja B" } };
    tela.rerender(arvore());
    await cartao("Recebido no mês");
    await act(async () => soltarA(DA_LOJA_A.movimentos));
    expect(semEspaco((await cartao("Recebido no mês")).textContent)).toContain("42,00");
  });

  it("voltar pro app busca de novo, mas não a cada piscada", async () => {
    render(arvore());
    await cartao("Recebido no mês");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(listarMovimentosCaixa).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(2026, 10, 18, 15, 0));
    listarMovimentosCaixa.mockResolvedValue([entrada("novo", 77, "2026-11-18T17:00:00Z")]);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(semEspaco(screen.getByRole("button", { name: /^Recebido/ }).textContent)).toContain("77,00"));
  });

  it("virou o mês com o app aberto: não soma os lançamentos velhos num R$ 0,00", async () => {
    const tela = render(arvore());
    await cartao("Recebido no mês");
    vi.setSystemTime(new Date(2026, 11, 1, 8, 0));
    listarMovimentosCaixa.mockReturnValue(new Promise(() => {}));
    tela.rerender(arvore());
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
    expect(listarMovimentosCaixa).toHaveBeenCalledTimes(2);
  });

  it("ligaram 'Ver custo e lucro' com a tela aberta: nada de ganho sem o custo", async () => {
    auth.operador = { id: "op", admin: false, permissoes: ["caixa"] };
    const tela = render(arvore());
    await cartao("Recebido no mês");
    let soltar: (c: unknown) => void = () => {};
    buscarCustoDasOrdens.mockImplementation(() => new Promise((r) => (soltar = r)));
    auth = { ...auth, operador: { id: "op", admin: false, permissoes: ["caixa", "ver_custo"] } };
    tela.rerender(arvore());
    expect(screen.queryByText(/Ganho/)).not.toBeInTheDocument();
    await waitFor(() => expect(buscarCustoDasOrdens).toHaveBeenCalled());
    await act(async () => soltar(new Map([["os7", { custo: 300, completo: true }]])));
    expect(semEspaco((await cartao("Ganho do mês")).textContent)).toContain("870,50");
  });

  it("sem loja, diz isso em vez de ficar em branco", () => {
    auth = { ...auth, lojaAtual: null };
    render(arvore());
    expect(screen.getByText(/nenhuma loja/)).toBeInTheDocument();
  });

  it("tocar em 'OS abertas' leva à lista de OS", async () => {
    render(arvore());
    await userEvent.setup().click(await cartao("OS abertas"));
    expect(screen.getByTestId("onde")).toHaveTextContent(/^\/os$/);
  });

  it("a carga falhou: diz o erro, sem R$ 0,00, e o 'Tentar de novo' busca outra vez", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    buscarCustoDasOrdens.mockRejectedValueOnce(new Error("caiu"));
    render(arvore());
    await userEvent.setup().click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await cartao("Ganho do mês")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("com erro não aparece número nenhum", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listarOrdens.mockRejectedValue(new Error("caiu"));
    render(arvore());
    await screen.findByRole("alert");
    expect(screen.queryByText(/R\$|Nada pendente/)).not.toBeInTheDocument();
  });
});

describe("as folhas", () => {
  it("a explicação do ganho só existe na folha do Ganho", async () => {
    render(arvore());
    const ganho = await cartao("Ganho do mês");
    expect(screen.queryByText(/menos o custo das peças/)).not.toBeInTheDocument();
    await userEvent.setup().click(ganho);
    expect(within(screen.getByRole("dialog")).getByText(/menos o custo das peças/)).toBeInTheDocument();
  });

  it("a do Recebido: 'Últimos recebimentos', do mais novo, com o total do mês separado", async () => {
    render(arvore());
    await userEvent.setup().click(await cartao("Recebido no mês"));
    const folha = screen.getByRole("dialog", { name: "Últimos recebimentos" });
    expect(semEspaco(within(folha).getByText("Total do mês").parentElement!.textContent)).toContain("1.250,50");
    const linhas = within(folha).getAllByRole("listitem");
    expect(linhas).toHaveLength(2); // sem a saída e sem o mês passado
    expect(linhas[0]).toHaveTextContent("Entrada m2");
    expect(linhas[1]).toHaveTextContent("Cliente pago");
  });
});

describe("Precisa de você", () => {
  const bloco = () => screen.findByRole("region", { name: /^Precisa de você/ });

  it("mostra a contagem, até 3 linhas e o resto no 'Ver todas'", async () => {
    render(arvore());
    const b = await bloco();
    expect(b).toHaveAccessibleName("Precisa de você (5)");
    expect(within(b).getAllByRole("listitem")).toHaveLength(3);
    await userEvent.setup().click(within(b).getByRole("button", { name: "Ver todas" }));
    expect(within(screen.getByRole("dialog")).getAllByRole("listitem")).toHaveLength(5);
  });

  it("a falta de preço abre a OS certa, já no item", async () => {
    render(arvore());
    await userEvent.setup().click(within(await bloco()).getByRole("button", { name: /Falta preço Coxim/ }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/os/os3?item=sem-preco");
  });

  it.each([[/^Pronto Cliente os1/, "/os/os1"], [/^Sem resposta Cliente os4/, "/os/os4"]])("%s abre a OS dela", async (nome, rota) => {
    render(arvore());
    const user = userEvent.setup();
    await user.click(within(await bloco()).getByRole("button", { name: "Ver todas" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: nome }));
    expect(screen.getByTestId("onde")).toHaveTextContent(rota);
  });

  it("a conta a pagar abre a conta", async () => {
    render(arvore());
    const user = userEvent.setup();
    await user.click(within(await bloco()).getByRole("button", { name: "Ver todas" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Aluguel/ }));
    expect(screen.getByRole("dialog", { name: "Aluguel" })).toHaveTextContent("19/11/2026");
  });
});

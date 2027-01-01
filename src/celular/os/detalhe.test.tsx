// @vitest-environment jsdom
/** O detalhe da OS no celular (#1347). */
import { act, render, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/testes/tela";
import { PodeGravarContext } from "@/hooks/usePodeGravar";
import { ehSoConsulta, type Operador } from "@/types/operador";

const listarOrdens = vi.fn();
const listarOrdensDoVeiculo = vi.fn();
const atualizarOrdem = vi.fn();
const buscarCustoDasOrdens = vi.fn();
const buscarPecasPorIds = vi.fn();
const listarServicos = vi.fn();
const buscarClienteEVeiculoDaOrdem = vi.fn();
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { onAuthStateChange: () => {} } },
  isSupabaseConfigured: true,
  aoMudarARede: () => () => {},
}));
vi.mock("@/lib/schemaVersao", () => ({ buscarVersaoDoBanco: async () => null }));
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: (l: string) => listarOrdens(l),
  listarOrdensDoVeiculo: (v: string) => listarOrdensDoVeiculo(v),
  atualizarOrdem: (...a: unknown[]) => atualizarOrdem(...a),
}));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens: (ids: string[]) => buscarCustoDasOrdens(ids) }));
vi.mock("@/lib/pecas", () => ({ buscarPecasPorIds: (ids: string[]) => buscarPecasPorIds(ids) }));
vi.mock("@/lib/servicos", () => ({ listarServicos: () => listarServicos() }));
vi.mock("@/lib/clientes", () => ({ buscarClienteEVeiculoDaOrdem: (id: string) => buscarClienteEVeiculoDaOrdem(id) }));

let auth: { operador: Partial<Operador>; lojaAtual: { id: string; nome: string } | null };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));

const { Detalhe } = await import("./Detalhe");
const { filaDeEnvios } = await import("../envio");
const { reiniciarConexaoParaTeste } = await import("@/hooks/useConexao");

const item = (id: string, extra = {}) => ({
  id, ordem_servico_id: "os1", tipo: "peca", peca_id: "p1", servico_id: null, tecnico_id: null,
  descricao: `Peça ${id}`, quantidade: 2, preco_unitario: 100, desconto: 0, ...extra,
});
const ordem = (extra = {}) => ({
  id: "os1", numero: 12, status: "em_andamento", tipo: "os", data_abertura: "2026-12-18T12:00:00Z", veiculo_id: "v1", km_entrada: 84200,
  cliente: { nome: "Cliente Exemplo" }, veiculo: { placa: "ABC1D23", marca: "Fiat", modelo: "Uno", cor: "Prata", tipo: null },
  itens: [item("a"), item("b", { tipo: "servico", peca_id: null, servico_id: "s1", quantidade: 1, preco_unitario: 50 })], ...extra,
});

const DONO = { id: "op", admin: true, permissoes: [] };
const MECANICO = { id: "op", admin: false, permissoes: ["ordens_servico"], permissoes_finas: [] };

function abrir(rota = "/os/os1") {
  const tela = render(
    <PodeGravarContext.Provider value={!ehSoConsulta(auth.operador as Operador)}>
      <MemoryRouter initialEntries={[rota]}>
        <Routes>
          <Route path="/os/:id" element={<><Detalhe /><Link to="/os">Lista</Link><Link to="/os/outra">Outra OS</Link></>} />
          <Route path="/os" element={<Link to="/os/os1">Abrir a OS 12</Link>} />
        </Routes>
      </MemoryRouter>
    </PodeGravarContext.Provider>,
  );
  return { user: userEvent.setup(), ...tela };
}
const texto = () => (document.body.textContent ?? "").replace(/\s/g, " ");
const carregou = () => screen.findByText("ABC1D23");
const campo = () => screen.getByLabelText("Km de entrada");

beforeEach(() => {
  reiniciarConexaoParaTeste();
  filaDeEnvios.trocarDeOperador();
  for (const i of filaDeEnvios.ler().interrompidos) filaDeEnvios.dispensarInterrompido(i.id);
  // O jsdom não tem estes dois.
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  auth = { operador: DONO as Partial<Operador>, lojaAtual: { id: "l1", nome: "Loja Exemplo" } };
  listarOrdens.mockReset().mockResolvedValue([ordem({ id: "outra", numero: 99 }), ordem()]);
  // O banco de mentira: o que o `atualizarOrdem` grava é o que a leitura devolve.
  let gravado: number | null = null;
  listarOrdensDoVeiculo.mockReset().mockImplementation(async () =>
    gravado === null ? [] : [{ id: "os1", veiculo_id: "v1", km_entrada: gravado, data_abertura: "2026-12-18T12:00:00Z", status: "em_andamento" }],
  );
  atualizarOrdem.mockReset().mockImplementation(async (_id, patch) => { gravado = patch.km_entrada; });
  buscarCustoDasOrdens.mockReset().mockResolvedValue(new Map([["os1", { custo: 120, completo: true }]]));
  buscarPecasPorIds.mockReset().mockResolvedValue([{ id: "p1", preco_custo: 37 }]);
  listarServicos.mockReset().mockResolvedValue([{ id: "s1", custo: null }]);
  buscarClienteEVeiculoDaOrdem.mockReset().mockResolvedValue({ cliente: null, veiculo: null });
});
afterEach(() => vi.unstubAllGlobals());

describe("o que cada pessoa vê", () => {
  it("o dono vê a OS inteira, com o total e a sobra antes dos itens", async () => {
    abrir();
    await carregou();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^OS 12$/);
    const resumo = screen.getByRole("region", { name: "Resumo" });
    for (const parte of ["Em andamento", "Fiat Uno Prata", "Cliente Exemplo", "84.200 km"]) {
      expect(resumo).toHaveTextContent(parte);
    }
    expect(texto()).toMatch(/Total.*R\$ 250,00.*Sobra.*R\$ 130,00.*Itens \(2\)/);
    expect(texto().match(/Fiat Uno/g)).toHaveLength(1);
  });

  it("o mecânico não vê nenhum R$, nem na folha do item, e o custo nem é pedido", async () => {
    auth.operador = MECANICO as Partial<Operador>;
    const { user } = abrir();
    await carregou();
    await user.click(screen.getByRole("button", { name: /Peça a/ }));
    expect(within(screen.getByRole("dialog")).getByText("Quantidade")).toBeInTheDocument();
    expect(texto()).not.toMatch(/R\$|Sobra|Custo/);
    expect(texto()).toContain("O preço aparece só pra quem cuida do preço ou do estoque.");
    expect(buscarCustoDasOrdens).not.toHaveBeenCalled();
    expect(buscarPecasPorIds).not.toHaveBeenCalled();
  });

  it.each([["os_comercial"], ["estoque"]])("com %s e sem ver custo, aparece o preço e não a sobra", async (chave) => {
    auth.operador = { ...MECANICO, permissoes: ["ordens_servico", chave] } as Partial<Operador>;
    const { user } = abrir();
    await carregou();
    expect(texto()).toContain("R$ 250,00");
    expect(texto()).toContain('A sobra aparece só pra quem tem "Ver custo e lucro".');
    await user.click(screen.getByRole("button", { name: /Peça a/ }));
    expect(screen.getByRole("dialog")).not.toHaveTextContent("Custo");
    expect(buscarCustoDasOrdens).not.toHaveBeenCalled();
  });

  it("quem vê custo mas não preço não fica sabendo de nenhum valor", async () => {
    auth.operador = { ...MECANICO, permissoes_finas: ["ver_custo"] } as Partial<Operador>;
    const { user } = abrir();
    await carregou();
    await user.click(screen.getByRole("button", { name: /Peça a/ }));
    expect(texto()).not.toMatch(/R\$/);
  });

  it("o custo mora só na folha do item, e o que falta não vira zero", async () => {
    const { user } = abrir();
    await carregou();
    expect(texto()).not.toContain("R$ 37,00");
    await user.click(screen.getByRole("button", { name: /Peça a/ }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(/Custo de cadaR\$\s37,00/));
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    await user.click(screen.getByRole("button", { name: /Peça b/ }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("custo não informado"));
  });

  it("custo incompleto não vira sobra inflada", async () => {
    buscarCustoDasOrdens.mockResolvedValue(new Map([["os1", { custo: 10, completo: false }]]));
    abrir();
    await carregou();
    expect(texto()).toMatch(/Sobracusto não informado/);
  });

  it("só consulta não tem campo nem ação", async () => {
    auth.operador = { ...MECANICO, permissoes_finas: ["so_consulta"] } as Partial<Operador>;
    abrir();
    await carregou();
    expect(screen.queryByRole("button", { name: /km/ })).not.toBeInTheDocument();
    expect(document.querySelector("input, textarea, select, [data-barra-de-acao]")).toBeNull();
    expect(texto()).toContain("pode ver, mas não grava");
  });

  it.each([["faturada"], ["recusado"]])("OS %s não oferece mudar o km", async (status) => {
    listarOrdens.mockResolvedValue([ordem({ status })]);
    abrir();
    await carregou();
    expect(screen.queryByRole("button", { name: /km/ })).not.toBeInTheDocument();
  });
});

describe("os itens", () => {
  it("lista longa mostra os primeiros, e o botão mostra todos", async () => {
    listarOrdens.mockResolvedValue([ordem({ itens: Array.from({ length: 7 }, (_, i) => item(`n${i}`)) })]);
    const { user } = abrir();
    await carregou();
    expect(screen.getAllByText(/^Peça n/)).toHaveLength(4);
    await user.click(screen.getByRole("button", { name: "Ver todos os 7 itens" }));
    expect(screen.getAllByText(/^Peça n/)).toHaveLength(7);
    expect(screen.queryByRole("button", { name: /Ver todos/ })).not.toBeInTheDocument();
  });

  it("peça sem cadastro e sem preço diz que falta, sem R$ 0,00", async () => {
    listarOrdens.mockResolvedValue([ordem({ itens: [item("x", { peca_id: null, preco_unitario: 0 })] })]);
    abrir();
    await carregou();
    expect(screen.getByRole("button", { name: /Peça x.*Falta preço/ })).not.toHaveTextContent("R$");
  });

  it("?item= já abre a folha daquele item", async () => {
    abrir("/os/os1?item=b");
    expect(await screen.findByRole("dialog", { name: "Peça b" })).toBeInTheDocument();
  });

  it("OS que não está na loja explica", async () => {
    abrir("/os/sumiu");
    expect(await screen.findByText(/Não achei esta OS nesta loja/)).toBeInTheDocument();
  });
});

describe("o km", () => {
  async function abrirKm(extra = {}) {
    listarOrdens.mockResolvedValue([ordem(extra)]);
    const tela = abrir();
    await carregou();
    await tela.user.click(screen.getByRole("button", { name: /o km$/ }));
    return tela;
  }

  it("vazio e zero são coisas diferentes", async () => {
    listarOrdens.mockResolvedValue([ordem({ km_entrada: null })]);
    const { unmount } = abrir();
    await carregou();
    expect(texto()).toContain("Sem km anotado");
    expect(screen.getByRole("button", { name: "Anotar o km" })).toBeInTheDocument();
    unmount();
    listarOrdens.mockResolvedValue([ordem({ km_entrada: 0 })]);
    abrir();
    await carregou();
    expect(screen.getByRole("region", { name: "Resumo" })).toHaveTextContent("0 km");
    expect(screen.getByRole("button", { name: "Mudar o km" })).toBeInTheDocument();
  });

  it("vazio recusa com a frase; zero avisa e deixa salvar", async () => {
    const { user } = await abrirKm({ km_entrada: null });
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Digite o km");
    expect(atualizarOrdem).not.toHaveBeenCalled();
    await user.type(campo(), "0");
    expect(texto()).toContain("Com km 0 a OS não encerra");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(atualizarOrdem).toHaveBeenCalledWith("os1", { km_entrada: 0 }, "op"));
  });

  it.each([["84.2"], ["abc"], ["-5"], ["99999999"]])("%s não grava", async (digitado) => {
    const { user } = await abrirKm({ km_entrada: null });
    await user.type(campo(), digitado);
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Confira o km");
    expect(atualizarOrdem).not.toHaveBeenCalled();
  });

  it("menor que o da visita anterior avisa com a frase do PC, e deixa salvar", async () => {
    listarOrdensDoVeiculo.mockResolvedValue([
      { id: "os1", veiculo_id: "v1", km_entrada: 999999, data_abertura: "2026-12-18T12:00:00Z", status: "em_andamento" },
      { id: "velha", veiculo_id: "v1", km_entrada: 90000, data_abertura: "2026-10-01T12:00:00Z", status: "faturada" },
    ]);
    const { user } = await abrirKm({ km_entrada: null });
    await user.type(campo(), "89.999");
    await waitFor(() => expect(texto()).toContain("Na última passagem deste veículo o KM era 90.000."));
    await user.clear(campo());
    await user.type(campo(), "90.000");
    expect(texto()).not.toContain("Na última passagem");
    await user.clear(campo());
    await user.type(campo(), "8900");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(atualizarOrdem).toHaveBeenCalledWith("os1", { km_entrada: 8900 }, "op"));
  });

  it("carro sem passagem usa o km do cadastro, só pra quem tem Clientes", async () => {
    buscarClienteEVeiculoDaOrdem.mockResolvedValue({ cliente: null, veiculo: { km_atual: 70000 } });
    const { user, unmount } = await abrirKm({ km_entrada: null });
    await user.type(campo(), "60000");
    await waitFor(() => expect(texto()).toContain("o KM era 70.000"));
    unmount();
    buscarClienteEVeiculoDaOrdem.mockClear();
    auth.operador = MECANICO as Partial<Operador>;
    await abrirKm({ km_entrada: null });
    await act(async () => {});
    expect(buscarClienteEVeiculoDaOrdem).not.toHaveBeenCalled();
  });

  it("enquanto envia, o resumo mostra o km do banco; salvo, mostra o novo", async () => {
    let responder = () => {};
    atualizarOrdem.mockImplementation(() => new Promise<void>((ok) => { responder = ok; }));
    const { user } = await abrirKm();
    await user.clear(campo());
    await user.type(campo(), "85000");
    listarOrdens.mockResolvedValue([ordem({ km_entrada: 85000 })]);
    listarOrdensDoVeiculo.mockResolvedValue([{ id: "os1", km_entrada: 85000 }]);
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Enviando")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Resumo" })).toHaveTextContent("84.200 km");
    await waitFor(() => expect(atualizarOrdem).toHaveBeenCalled());
    await act(async () => responder());
    expect(await screen.findByText("Salvo")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("region", { name: "Resumo" })).toHaveTextContent("85.000 km"));
  });

  it("recusado pelo banco diz 'Não salvou', e o resumo continua com o de antes", async () => {
    atualizarOrdem.mockRejectedValue({ code: "42501", message: "recusado" });
    const { user } = await abrirKm();
    await user.clear(campo());
    await user.type(campo(), "85000");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Não salvou")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Resumo" })).toHaveTextContent("84.200 km");
  });

  it("gravação que não mudou nada no banco não diz 'Salvo'", async () => {
    atualizarOrdem.mockResolvedValue(undefined); // zero linhas, sem erro
    const { user } = await abrirKm();
    await user.clear(campo());
    await user.type(campo(), "85000");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Não salvou")).toBeInTheDocument();
    expect(texto()).toContain("O km não ficou gravado");
  });

  it("quem sai e volta no meio do envio vê o km novo quando ele salva", async () => {
    let responder = () => {};
    atualizarOrdem.mockImplementation(() => new Promise<void>((ok) => { responder = ok; }));
    const { user } = await abrirKm();
    await user.clear(campo());
    await user.type(campo(), "85000");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await user.click(screen.getByRole("link", { name: "Lista" }));
    await user.click(screen.getByRole("link", { name: "Abrir a OS 12" }));
    await carregou();
    listarOrdens.mockResolvedValue([ordem({ km_entrada: 85000 })]);
    listarOrdensDoVeiculo.mockResolvedValue([{ id: "os1", km_entrada: 85000 }]);
    await act(async () => responder());
    await waitFor(() => expect(screen.getByRole("region", { name: "Resumo" })).toHaveTextContent("85.000 km"));
  });

  it("voltar pro km de antes com outro a caminho também vai pra fila", async () => {
    const respostas: (() => void)[] = [];
    atualizarOrdem.mockImplementation(() => new Promise<void>((ok) => respostas.push(ok)));
    const { user } = await abrirKm();
    await user.clear(campo());
    await user.type(campo(), "85000");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(respostas).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Mudar o km" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    listarOrdensDoVeiculo.mockResolvedValue([{ id: "os1", km_entrada: 85000 }]);
    await act(async () => respostas[0]());
    await waitFor(() => expect(atualizarOrdem).toHaveBeenLastCalledWith("os1", { km_entrada: 84200 }, "op"));
    listarOrdensDoVeiculo.mockResolvedValue([{ id: "os1", km_entrada: 84200 }]);
    await act(async () => respostas[1]());
  });

  it("sem conseguir ler a visita anterior, diz isso e deixa salvar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listarOrdensDoVeiculo.mockRejectedValue(new Error("caiu"));
    await abrirKm();
    expect(await screen.findByText(/Não deu pra comparar com o km da visita anterior/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("a folha do km de uma OS não reabre em outra", async () => {
    const { user } = await abrirKm();
    listarOrdens.mockResolvedValue([ordem({ id: "outra", numero: 99 })]);
    await user.click(screen.getByRole("link", { name: "Outra OS" }));
    await screen.findByRole("heading", { level: 1, name: "OS 99" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("o mesmo km não vira um envio à toa", async () => {
    const { user } = await abrirKm();
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(atualizarOrdem).not.toHaveBeenCalled();
  });
});

describe("sem conexão", () => {
  it("a OS aberta continua legível, e nada muda", async () => {
    const { user } = abrir();
    await carregou();
    await user.click(screen.getByRole("button", { name: "Mudar o km" }));
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(campo()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mudar o km", hidden: true })).toBeDisabled();
    expect(texto()).toContain("Cliente Exemplo");
    expect(document.querySelectorAll("[data-faixa-de-aviso]")).toHaveLength(1);
  });

  it("erro de carga oferece tentar de novo", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listarOrdens.mockRejectedValueOnce({ code: "XX000", message: "falhou" });
    const { user } = abrir();
    await user.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    await carregou();
  });
});

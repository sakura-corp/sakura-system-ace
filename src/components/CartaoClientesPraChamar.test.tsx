// @vitest-environment jsdom
/**
 * O cartão "Clientes pra chamar" na tela (#1473): quem não tem o módulo nem
 * pergunta ao banco; o clique abre o WhatsApp, registra e tira a pessoa da
 * lista; erro é erro, nunca "ninguém". Quem entra está em
 * `schemas/clientesPraChamar.test.ts`.
 */
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor, within } from "@/testes/tela";
import type { Cliente } from "@/types/cliente";
import type { Operador } from "@/types/operador";

const listarOrdensParaRetornos = vi.fn();
const listarServicosComIntervalo = vi.fn();
const listarDonosDosVeiculos = vi.fn();
const listarModelosWhatsapp = vi.fn();
const ultimasMensagensPorReferencia = vi.fn();
const registrarMensagemAberta = vi.fn();
const abrirConversaWhatsapp = vi.fn();
vi.mock("@/lib/retornos", () => ({
  listarOrdensParaRetornos: () => listarOrdensParaRetornos(),
  listarServicosComIntervalo: () => listarServicosComIntervalo(),
  listarDonosDosVeiculos: () => listarDonosDosVeiculos(),
}));
vi.mock("@/lib/modelosWhatsapp", async (original) => ({
  ...(await original<typeof import("@/lib/modelosWhatsapp")>()),
  listarModelosWhatsapp: (...a: unknown[]) => listarModelosWhatsapp(...a),
  ultimasMensagensPorReferencia: (...a: unknown[]) => ultimasMensagensPorReferencia(...a),
  registrarMensagemAberta: (...a: unknown[]) => registrarMensagemAberta(...a),
}));
vi.mock("@/lib/whatsapp", () => ({ abrirConversaWhatsapp: (...a: unknown[]) => abrirConversaWhatsapp(...a) }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

let operador: Partial<Operador> = {};
let lojaAtual = { id: "loja-a", nome: "Loja Centro" };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ operador, lojaAtual }) }));

const { CartaoClientesPraChamar } = await import("./CartaoClientesPraChamar");

function diaHa(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}
const cliente = (id: string, nome: string) => ({ id, nome, telefone: "(16) 99123-4567", nao_avisar: false }) as Cliente;
const os = (clienteId: string, dias: number, servicoId: string | null, lojaId = "loja-a") => ({
  id: `os-${clienteId}`,
  numero: 1,
  loja_id: lojaId,
  cliente_id: clienteId,
  status: "faturada",
  km_entrada: null,
  data_abertura: diaHa(dias),
  data_fechamento: diaHa(dias),
  veiculo_id: `v-${clienteId}`,
  veiculo: { placa: "ABC1D23", marca: "Fiat", modelo: "Uno" },
  itens: [
    { id: "i", tipo: "servico", peca_id: null, servico_id: servicoId, descricao: "Freio", quantidade: 1, preco_unitario: 987, desconto: 0 },
  ],
});

/** O que o banco guardou de conversas abertas, por loja e tipo. */
let conversas: Record<string, Map<string, string>> = {};
const CLIENTES = [cliente("ana", "Ana Exemplo"), cliente("bia", "Bia Exemplo"), cliente("caio", "Caio Exemplo")];

function LocalAtual() {
  const l = useLocation();
  return <p data-testid="local">{l.pathname + JSON.stringify(l.state)}</p>;
}
// Árvore nova a cada chamada: o React ignora um elemento idêntico ao anterior.
const arvore = (clientes: Cliente[]) => (
  <MemoryRouter>
    <Routes>
      <Route path="/" element={<CartaoClientesPraChamar clientes={clientes} />} />
      <Route path="*" element={<LocalAtual />} />
    </Routes>
  </MemoryRouter>
);
function montar(clientes = CLIENTES) {
  const r = render(arvore(clientes));
  return { rerender: () => r.rerender(arvore(clientes)) };
}
/** O "Chamar" da linha da pessoa. */
async function botaoDe(nome: string) {
  const linha = (await screen.findByText(nome)).closest("li") as HTMLElement;
  return within(linha).getByRole("button", { name: "Chamar" });
}
const titulo = () => screen.queryByRole("heading", { name: "Clientes pra chamar" });

beforeEach(() => {
  vi.clearAllMocks();
  operador = { id: "op", admin: false, permissoes: ["clientes"] };
  lojaAtual = { id: "loja-a", nome: "Loja Centro" };
  conversas = {};
  listarOrdensParaRetornos.mockResolvedValue([os("ana", 95, "alin"), os("bia", 300, null), os("caio", 300, null, "loja-b")]);
  listarServicosComIntervalo.mockResolvedValue([{ id: "alin", descricao: "Alinhamento", intervalo_dias: 90, intervalo_km: null }]);
  listarDonosDosVeiculos.mockResolvedValue(new Map());
  listarModelosWhatsapp.mockResolvedValue({});
  ultimasMensagensPorReferencia.mockImplementation(async (loja: string, chave: string) => new Map(conversas[`${loja}/${chave}`] ?? []));
  registrarMensagemAberta.mockImplementation(async (loja: string, chave: string, referencia: string) => {
    (conversas[`${loja}/${chave}`] ??= new Map()).set(referencia, new Date().toISOString());
  });
  abrirConversaWhatsapp.mockResolvedValue(undefined);
});

describe("CartaoClientesPraChamar", () => {
  it("sem o módulo Clientes não aparece e nada é pedido ao banco", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico", "caixa"] };
    montar();
    await act(async () => {});
    expect(titulo()).toBeNull();
    for (const f of [listarOrdensParaRetornos, listarServicosComIntervalo, listarDonosDosVeiculos, listarModelosWhatsapp, ultimasMensagensPorReferencia])
      expect(f).not.toHaveBeenCalled();
  });

  it("mostra quem chamar, com o motivo, e nunca o valor gasto", async () => {
    montar();
    expect(await screen.findByText("Ana Exemplo")).toBeTruthy();
    expect(screen.getByText("Retorno")).toBeTruthy();
    expect(screen.getByText("Alinhamento · Fiat Uno · 5 dias de atraso")).toBeTruthy();
    expect(screen.getByText("Bia Exemplo")).toBeTruthy();
    expect(screen.getByText("Sumiu")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/987|R\$/);
  });

  it("ninguém pra chamar: o cartão não aparece", async () => {
    listarOrdensParaRetornos.mockResolvedValue([os("ana", 5, "alin")]);
    montar();
    await waitFor(() => expect(ultimasMensagensPorReferencia).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(titulo()).toBeNull();
  });

  it("chamar o retorno: abre com a mensagem certa, registra, e só essa pessoa sai", async () => {
    montar();
    await userEvent.click(await botaoDe("Ana Exemplo"));
    await waitFor(() => expect(screen.queryByText("Ana Exemplo")).toBeNull());
    expect(screen.getByText("Bia Exemplo")).toBeTruthy();
    const [telefone, texto] = abrirConversaWhatsapp.mock.calls[0];
    expect(telefone).toBe("(16) 99123-4567");
    expect(texto).toContain("Ana Exemplo");
    expect(texto).toContain("Alinhamento");
    expect(texto).not.toMatch(/\{\w+\}/);
    expect(registrarMensagemAberta).toHaveBeenCalledExactlyOnceWith("loja-a", "retorno", "v-ana:alin", "(16) 99123-4567", "op");
    await waitFor(() => expect(document.activeElement).toBe(titulo()));
  });

  it("chamar quem sumiu registra pelo cliente, com o modelo dele", async () => {
    listarModelosWhatsapp.mockResolvedValue({ cliente_sumido: "Volta, {cliente}! Seu {veiculo} na {loja}" });
    montar();
    await userEvent.click(await botaoDe("Bia Exemplo"));
    await waitFor(() => expect(screen.queryByText("Bia Exemplo")).toBeNull());
    expect(abrirConversaWhatsapp.mock.calls[0][1]).toBe("Volta, Bia Exemplo! Seu Fiat Uno na Loja Centro");
    expect(registrarMensagemAberta).toHaveBeenCalledExactlyOnceWith("loja-a", "cliente_sumido", "bia", "(16) 99123-4567", "op");
  });

  it("o registro não gravou: a pessoa continua na lista", async () => {
    registrarMensagemAberta.mockResolvedValue(undefined);
    montar();
    await userEvent.click(await botaoDe("Ana Exemplo"));
    await waitFor(() => expect(ultimasMensagensPorReferencia).toHaveBeenCalledTimes(4));
    await act(async () => {});
    expect(screen.getByText("Ana Exemplo")).toBeTruthy();
  });

  it("chamou, mas não deu pra ler de volta: mostra o erro, e não a lista velha", async () => {
    montar();
    const botao = await botaoDe("Ana Exemplo");
    ultimasMensagensPorReferencia.mockRejectedValueOnce(new Error("caiu"));
    await userEvent.click(botao);
    await userEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Bia Exemplo")).toBeTruthy();
    expect(screen.queryByText("Ana Exemplo")).toBeNull();
  });

  it("o WhatsApp não abriu: nada é registrado e a pessoa continua", async () => {
    abrirConversaWhatsapp.mockRejectedValue(new Error("Não abriu"));
    montar();
    await userEvent.click(await botaoDe("Ana Exemplo"));
    expect(await screen.findByText(/Não abriu/)).toBeTruthy();
    expect(registrarMensagemAberta).not.toHaveBeenCalled();
    expect(screen.getByText("Ana Exemplo")).toBeTruthy();
  });

  it("erro de leitura aparece como erro, e 'Tentar de novo' busca outra vez", async () => {
    listarOrdensParaRetornos.mockRejectedValueOnce(new Error("caiu"));
    montar();
    await userEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Ana Exemplo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
  });

  it("trocar de loja no meio: a resposta atrasada da loja anterior não aparece", async () => {
    // São duas leituras por loja (retorno e sumido): só as DUAS soltas completam a resposta da loja A.
    const soltarA: ((v: Map<string, string>) => void)[] = [];
    ultimasMensagensPorReferencia.mockImplementation((loja: string) =>
      loja === "loja-a" ? new Promise((ok) => soltarA.push(ok)) : Promise.resolve(new Map()),
    );
    const { rerender } = montar();
    await waitFor(() => expect(soltarA).toHaveLength(2));
    lojaAtual = { id: "loja-b", nome: "Loja Vila" };
    rerender();
    // Ana e Bia foram atendidas na loja A; o Caio, na B.
    expect(await screen.findByText("Caio Exemplo")).toBeTruthy();
    await act(async () => soltarA.forEach((soltar) => soltar(new Map())));
    expect(screen.getByText("Caio Exemplo")).toBeTruthy();
    expect(screen.queryByText("Ana Exemplo")).toBeNull();
  });

  it("trocou de loja com os dados da outra já na tela: eles somem na hora", async () => {
    const { rerender } = montar();
    await screen.findByText("Ana Exemplo");
    ultimasMensagensPorReferencia.mockReturnValue(new Promise(() => {}));
    lojaAtual = { id: "loja-b", nome: "Loja Vila" };
    rerender();
    await waitFor(() => expect(titulo()).toBeNull());
  });

  it("os links do pé abrem Clientes já na lista certa", async () => {
    montar();
    await userEvent.click(await screen.findByRole("button", { name: "Ver os retornos" }));
    expect(screen.getByTestId("local").textContent).toBe('/clientes{"verClientes":"retornos"}');
  });

  it("só aparece o link do motivo que tem gente", async () => {
    listarOrdensParaRetornos.mockResolvedValue([os("bia", 300, null)]);
    montar();
    await userEvent.click(await screen.findByRole("button", { name: "Ver quem sumiu" }));
    expect(screen.getByTestId("local").textContent).toBe('/clientes{"verClientes":"sumiram"}');
  });
});

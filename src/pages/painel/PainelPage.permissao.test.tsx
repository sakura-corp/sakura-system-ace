// @vitest-environment jsdom
/**
 * Migration 0069: o cadastro de clientes só responde a quem tem o módulo
 * Clientes. O Início usa o cadastro só pros aniversários do calendário, então
 * quem não tem o módulo nem pergunta (e o calendário fica sem aniversários).
 */
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@/testes/tela";
import type { Operador } from "@/types/operador";


const listarClientes = vi.fn();
vi.mock("@/lib/clientes", () => ({ listarClientes: (...a: unknown[]) => listarClientes(...a) }));
const listarOrdens = vi.fn();
vi.mock("@/lib/ordensServico", () => ({ listarOrdens: (...a: unknown[]) => listarOrdens(...a) }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
// A barra de rolagem própria (AreaRolavel) mede com ResizeObserver, que o jsdom
// não tem. Desde a #1101 as listas do pátio e do calendário ficam sempre
// dentro dela.
vi.mock("@/components/AreaRolavel", () => ({
  AreaRolavel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
const buscarCustoDasOrdens = vi.fn<(...a: unknown[]) => Promise<Map<string, unknown>>>(async () => new Map());
let cartoesDoBanco = ["vendas_mes"];
let movimentosDoBanco: unknown[] = [];
const listarOrdensParaRetornos = vi.fn();
vi.mock("@/lib/retornos", () => ({
  listarOrdensParaRetornos: () => listarOrdensParaRetornos(),
  listarServicosComIntervalo: async () => [],
  listarDonosDosVeiculos: async () => new Map(),
}));
vi.mock("@/lib/caixa", () => ({
  listarMovimentosCaixa: async () => movimentosDoBanco,
  buscarCustoDasOrdens: (...a: unknown[]) => buscarCustoDasOrdens(...a),
}));
let contasDoBanco: unknown[] = [];
vi.mock("@/lib/contasPagar", () => ({ listarContasPagar: async () => contasDoBanco }));
vi.mock("@/lib/fechamentoCaixa", () => ({ listarFechamentosCaixa: async () => [] }));
const abrirWhatsappSemNumero = vi.fn();
vi.mock("@/lib/whatsapp", () => ({
  abrirWhatsappSemNumero: (...a: unknown[]) => abrirWhatsappSemNumero(...a),
  abrirConversaWhatsapp: vi.fn(),
}));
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
  buscarConfiguracaoPainelInicio: async () => cartoesDoBanco,
  confirmarAliquotaCompetencia: vi.fn(),
}));

let operador: Partial<Operador> = {};
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: { id: "loja-a", nome: "Loja Centro" } }),
}));

const { PainelPage } = await import("./PainelPage");

function montar() {
  return render(
    <MemoryRouter>
      <PainelPage />
    </MemoryRouter>,
  );
}

const HOJE_DO_TESTE = new Date(2026, 10, 18, 12, 0);

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  // O relógio fica parado num dia de novembro/2026 (#1248): o calendário, o
  // pátio e as OS do dia mudam com o mês, e o teste não pode mudar junto.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(HOJE_DO_TESTE);
  cartoesDoBanco = ["vendas_mes"];
  buscarCustoDasOrdens.mockClear();
  movimentosDoBanco = [];
  contasDoBanco = [];
  abrirWhatsappSemNumero.mockReset().mockResolvedValue(undefined);
  listarClientes.mockReset();
  listarClientes.mockResolvedValue([]);
  listarOrdensParaRetornos.mockReset();
  listarOrdensParaRetornos.mockResolvedValue([]);
  listarOrdens.mockReset();
  listarOrdens.mockResolvedValue([]);
});

describe("PainelPage — permissão pro cadastro de clientes", () => {
  it("NÃO chama listarClientes pra quem não tem o módulo Clientes", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    montar();
    await waitFor(() => expect(listarOrdens).toHaveBeenCalled());
    await screen.findByText(/Início|Painel|Calendário/i);
    expect(listarClientes).not.toHaveBeenCalled();
  });

  it("chama listarClientes pra quem tem o módulo Clientes", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    montar();
    await waitFor(() => expect(listarClientes).toHaveBeenCalledTimes(1));
  });
});

// #1473: o cartão aparece no Início pra quem tem o módulo Clientes, e só pra ele.
describe("PainelPage — clientes pra chamar", () => {
  const sumido = {
    id: "os-1", numero: 1, loja_id: "loja-a", cliente_id: "c1", status: "faturada", km_entrada: null,
    data_abertura: "2026-02-10T15:00:00.000Z", data_fechamento: "2026-02-10T15:00:00.000Z",
    veiculo_id: null, veiculo: null, itens: [],
  };

  it("só com o módulo Clientes, o cartão aparece (mesmo sem a Central do dia)", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    listarClientes.mockResolvedValue([{ id: "c1", nome: "Ana Exemplo", telefone: "(16) 99123-4567", nao_avisar: false }]);
    listarOrdensParaRetornos.mockResolvedValue([sumido]);
    montar();
    expect(await screen.findByRole("region", { name: "Clientes pra chamar" })).toBeTruthy();
    expect(screen.getByText("Ana Exemplo")).toBeTruthy();
  });

  it("sem o módulo Clientes, nem pergunta ao banco", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    montar();
    await screen.findByRole("region", { name: "No pátio agora" });
    expect(listarOrdensParaRetornos).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Clientes pra chamar" })).toBeNull();
  });
});

// #367 (migration 0076): a OS só responde a quem tem o módulo Ordens de
// Serviço. Sem ele, o Início nem pede as OS e os dois blocos de OS somem
// (não ficam com "—"); o resto da tela continua.
describe("PainelPage — permissão pra OS", () => {
  it("sem o módulo OS: NÃO chama listarOrdens e os blocos 'No pátio agora' e 'Hoje até agora' somem", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    montar();
    await waitFor(() => expect(listarClientes).toHaveBeenCalled());
    await screen.findByText(/Início|Painel|Calendário/i);
    expect(listarOrdens).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "No pátio agora" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Hoje até agora" })).toBeNull();
  });

  it("com o módulo OS: chama listarOrdens e mostra o pátio e o 'Hoje até agora'", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    montar();
    await waitFor(() => expect(listarOrdens).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("region", { name: "No pátio agora" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Hoje até agora" })).toBeTruthy();
  });
});

// #1101: o "Resumo pro dono" saiu do Início (já mora em Relações e no fim do
// fechamento do caixa). Quem tem Caixa ou Relações também não vê o botão.
describe("PainelPage — o resumo pro dono não está mais no Início", () => {
  it("sem Caixa e sem Relações: o botão não aparece", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico", "contas_pagar"] };
    montar();
    await waitFor(() => expect(listarOrdens).toHaveBeenCalled());
    await screen.findByRole("region", { name: "No pátio agora" });
    expect(screen.queryByText("Resumo pro dono:")).toBeNull();
    expect(screen.queryByRole("button", { name: "Este mês" })).toBeNull();
  });

  it("com Caixa e com Relações: também não aparece", async () => {
    operador = { id: "op", admin: false, permissoes: ["caixa", "relatorios"] };
    montar();
    await waitFor(() => expect(listarClientes).not.toHaveBeenCalled());
    await screen.findByText(/Visão geral da loja/);
    await waitFor(() => expect(screen.queryByText("Carregando...")).toBeNull());
    expect(screen.queryByText("Resumo pro dono:")).toBeNull();
    expect(screen.queryByRole("button", { name: "Este mês" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hoje" })).toBeNull();
    expect(abrirWhatsappSemNumero).not.toHaveBeenCalled();
  });
});

// #1327: "Ganho do mês" e "Custos do mês" são feitos do custo das peças.
describe("PainelPage — quem não vê custo (#1327)", () => {
  it("os dois cartões dizem por quê, sem número, e o custo nem é pedido", async () => {
    cartoesDoBanco = ["vendas_mes", "custos_mes", "lucro_mes"];
    operador = { id: "op", admin: false, permissoes: ["caixa"] };
    montar();
    expect(await screen.findAllByText('Só com "Ver custo e lucro"')).toHaveLength(2);
    expect(buscarCustoDasOrdens).not.toHaveBeenCalled();
  });

  it("com a permissão, os cartões têm número e o custo é pedido", async () => {
    cartoesDoBanco = ["vendas_mes", "custos_mes", "lucro_mes"];
    operador = { id: "op", admin: false, permissoes: ["caixa"], permissoes_finas: ["ver_custo"] };
    montar();
    await waitFor(() => expect(buscarCustoDasOrdens).toHaveBeenCalled());
    await screen.findByText("Ganho do mês");
    expect(screen.queryByText('Só com "Ver custo e lucro"')).toBeNull();
  });
});

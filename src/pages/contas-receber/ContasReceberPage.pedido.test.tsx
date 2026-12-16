// @vitest-environment jsdom
/**
 * O "Receber" da Central do dia abre a janela de receber DAQUELA conta (#856):
 * a Central manda `{ receberContaId }` no `state` da navegação. A conta já
 * recebida (ou sumida) cai na lista normal com um aviso, e o pedido vale uma
 * vez só: voltar pra tela não reabre a janela.
 */
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor } from "@/testes/tela";
import { avisosAtuais, limparAvisos } from "@/lib/avisoQueSome";
import type { ContaReceber } from "@/types/contaReceber";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    operador: { id: "op", admin: true, permissoes: [] },
    lojaAtual: { id: "loja", nome: "Loja" },
  }),
}));
const listarContasReceber = vi.hoisted(() => vi.fn());
vi.mock("@/lib/contasReceber", () => ({
  listarContasReceber,
  receberConta: vi.fn(),
  criarContaReceber: vi.fn(),
}));
vi.mock("@/lib/clientes", () => ({ listarClientesParaEscolha: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({ buscarConfiguracaoPix: async () => null }));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: async () => ({}),
  registrarMensagemAberta: vi.fn(async () => {}),
  textoDoModelo: () => "",
  ultimasMensagensPorReferencia: async () => new Map(),
}));
vi.mock("@/lib/whatsapp", () => ({ abrirConversaWhatsapp: vi.fn() }));

const { ContasReceberPage } = await import("./ContasReceberPage");

function conta(id: string, descricao: string, status: ContaReceber["status"] = "pendente"): ContaReceber {
  return {
    id, descricao, status, loja_id: "loja", cliente_id: "c1", ordem_servico_id: null, valor: 100,
    vencimento: "2026-11-30", data_recebimento: null, caixa_movimento_id: null, operador_id: "op",
    criado_em: "2026-11-01T12:00:00Z", cliente: { nome: "Ana" },
  } as ContaReceber;
}

/** Um menu de mentira: ir pra outra tela e voltar pra Contas a receber. */
function Menu() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate("/outra")}>ir pra outra tela</button>
      <button onClick={() => navigate("/contas-receber")}>voltar pelo menu</button>
      <button onClick={() => navigate(-1)}>voltar do navegador</button>
    </>
  );
}

function montar(state: unknown) {
  render(
    <MemoryRouter initialEntries={["/", { pathname: "/contas-receber", state }]} initialIndex={1}>
      <Menu />
      <Routes>
        <Route path="/contas-receber" element={<ContasReceberPage />} />
        <Route path="*" element={<p>outra tela</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // Novembro: as contas (vencendo dia 30) estão no mês que a lista abre.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 20, 10, 0));
  limparAvisos();
  listarContasReceber.mockResolvedValue([conta("a", "Serviço da frota"), conta("b", "TESTE 856")]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Contas a receber: o pedido da Central (#856)", () => {
  it("abre a janela de Receber da conta pedida (e não de outra)", async () => {
    montar({ receberContaId: "b" });
    const janela = await screen.findByRole("dialog", { name: "Receber conta" });
    expect(janela).toHaveTextContent("TESTE 856");
    expect(janela).not.toHaveTextContent("Serviço da frota");
  });

  it("conta já recebida: lista normal, sem janela, com o aviso", async () => {
    listarContasReceber.mockResolvedValue([conta("a", "Serviço da frota"), conta("b", "TESTE 856", "recebido")]);
    montar({ receberContaId: "b" });
    await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" });
    await waitFor(() => expect(avisosAtuais().map((a) => a.texto)).toContain("Essa conta já foi recebida."));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("conta que não existe mais: lista normal com o aviso", async () => {
    montar({ receberContaId: "sumiu" });
    await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" });
    await waitFor(() =>
      expect(avisosAtuais().map((a) => a.texto)).toContain("Não achei essa conta: ela pode ter sido excluída."),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a carga falhou: o pedido é esquecido (o Tentar de novo não abre a janela de surpresa)", async () => {
    listarContasReceber.mockRejectedValueOnce(new Error("sem rede"));
    montar({ receberContaId: "b" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" });
    // A janela, se viesse, viria uns renders depois da lista aparecer.
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sem pedido, nenhuma janela abre", async () => {
    montar(null);
    await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("voltar pra tela não reabre a janela (nem pelo menu, nem pelo voltar)", async () => {
    montar({ receberContaId: "b" });
    const user = userEvent.setup();
    await screen.findByRole("dialog", { name: "Receber conta" });
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "ir pra outra tela" }));
    await screen.findByText("outra tela");
    await user.click(screen.getByRole("button", { name: "voltar do navegador" }));
    await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" });
    await waitFor(() => expect(listarContasReceber).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "voltar pelo menu" }));
    await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

// #1252: o "Receber em Contas a Receber" da OS faturada manda
// `{ ordemServicoId, ordemServicoNumero }`: a lista mostra só as contas dessa
// OS (pendentes e recebidas, de qualquer mês), com o aviso e um jeito de tirar
// o filtro. O filtro não fica guardado: voltar pra tela mostra a lista normal.
describe("Contas a receber: as contas de uma OS (#1252)", () => {
  function daOrdem(
    id: string,
    descricao: string,
    ordem: string | null,
    extra: Partial<ContaReceber> = {},
  ): ContaReceber {
    return { ...conta(id, descricao), ordem_servico_id: ordem, ...extra };
  }

  beforeEach(() => {
    listarContasReceber.mockResolvedValue([
      daOrdem("a", "OS 12 faturamento", "os-1", {
        status: "recebido", vencimento: "2026-10-10", data_recebimento: "2026-10-10",
      }),
      daOrdem("b", "Serviço da frota", null),
      daOrdem("c", "Correção da OS 12", "os-1", { vencimento: "2026-12-15" }),
      daOrdem("d", "OS 13 faturamento", "os-2"),
    ]);
  });

  it("mostra só as contas da OS, recebidas e a receber, de qualquer mês, com o aviso", async () => {
    montar({ ordemServicoId: "os-1", ordemServicoNumero: 12 });
    expect(await screen.findByText("Mostrando as contas da OS nº 12.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Receber — a conta Correção da OS 12" })).toBeInTheDocument();
    expect(screen.getByText(/OS 12 faturamento/)).toBeInTheDocument();
    expect(screen.queryByText(/Serviço da frota/)).toBeNull();
    expect(screen.queryByText(/OS 13 faturamento/)).toBeNull();
  });

  it("tirar o filtro volta a lista de sempre", async () => {
    montar({ ordemServicoId: "os-1", ordemServicoNumero: 12 });
    const user = userEvent.setup();
    await screen.findByText("Mostrando as contas da OS nº 12.");
    await user.click(screen.getByRole("button", { name: "Limpar os filtros" }));
    expect(screen.queryByText("Mostrando as contas da OS nº 12.")).toBeNull();
    // A lista de sempre: o mês de hoje (novembro), todas as situações.
    expect(await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Receber — a conta OS 13 faturamento" })).toBeInTheDocument();
    expect(screen.queryByText(/OS 12 faturamento/)).toBeNull();
  });

  it("sem o pedido da OS, a lista é a de sempre e não tem aviso", async () => {
    montar(null);
    await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" });
    expect(screen.queryByText(/Mostrando as contas da OS/)).toBeNull();
  });

  it("o filtro não fica guardado: sair e voltar pelo menu mostra a lista de sempre", async () => {
    montar({ ordemServicoId: "os-1", ordemServicoNumero: 12 });
    const user = userEvent.setup();
    await screen.findByText("Mostrando as contas da OS nº 12.");
    await user.click(screen.getByRole("button", { name: "ir pra outra tela" }));
    await screen.findByText("outra tela");
    await user.click(screen.getByRole("button", { name: "voltar pelo menu" }));
    await screen.findByRole("button", { name: "Receber — a conta Serviço da frota" });
    expect(screen.queryByText(/Mostrando as contas da OS/)).toBeNull();
  });

  it("a OS sem conta nenhuma: um botão só de \"Limpar os filtros\" (o da lista vazia)", async () => {
    montar({ ordemServicoId: "os-sem-conta", ordemServicoNumero: 99 });
    expect(await screen.findByText("Mostrando as contas da OS nº 99.")).toBeInTheDocument();
    expect(await screen.findAllByRole("button", { name: "Limpar os filtros" })).toHaveLength(1);
  });

  it("sem o número da OS, o aviso diz \"desta OS\"", async () => {
    montar({ ordemServicoId: "os-1" });
    expect(await screen.findByText("Mostrando as contas desta OS.")).toBeInTheDocument();
  });
});

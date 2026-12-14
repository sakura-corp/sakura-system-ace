// @vitest-environment jsdom
/**
 * #927: trocar de loja enquanto a carga anterior ainda busca. Só a carga mais
 * nova mexe na tela, e se a carga da loja nova der erro a tela não mostra as
 * contas da loja anterior.
 */
import type { ReactElement } from "react";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hojeLocal } from "@/lib/datas";
import { renderizar, screen } from "@/testes/tela";
import type { ContaReceber } from "@/types/contaReceber";

const lojaA = { id: "loja-a", nome: "Loja A" };
const lojaB = { id: "loja-b", nome: "Loja B" };
const auth = vi.hoisted(() => ({ lojaAtual: null as unknown }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador: { id: "op", admin: true, permissoes: [] }, lojaAtual: auth.lojaAtual }),
}));

const listarContasReceber = vi.hoisted(() => vi.fn());
vi.mock("@/lib/contasReceber", () => ({
  listarContasReceber,
  criarContaReceber: vi.fn(),
  receberConta: vi.fn(),
}));
vi.mock("@/lib/clientes", () => ({ listarClientesParaEscolha: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({ buscarConfiguracaoPix: async () => null }));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: async () => ({}),
  registrarMensagemAberta: vi.fn(),
  textoDoModelo: () => "",
  ultimasMensagensPorReferencia: async () => new Map(),
}));

const { ContasReceberPage } = await import("./ContasReceberPage");

function adiada<T>() {
  let resolver!: (v: T) => void;
  let rejeitar!: (e: unknown) => void;
  const promessa = new Promise<T>((res, rej) => {
    resolver = res;
    rejeitar = rej;
  });
  return { promessa, resolver, rejeitar };
}

function conta(id: string, lojaId: string, descricao: string): ContaReceber {
  return {
    id, loja_id: lojaId, cliente_id: "c1", ordem_servico_id: null, descricao, valor: 100,
    // Vence hoje: a lista abre no mês de hoje (#1094).
    vencimento: hojeLocal(), status: "pendente", data_recebimento: null,
    caixa_movimento_id: null, operador_id: null, criado_em: "2026-01-01T00:00:00Z", cliente: null,
  };
}

function respostas() {
  const a = adiada<ContaReceber[]>();
  const b = adiada<ContaReceber[]>();
  listarContasReceber.mockImplementation((loja: string) => (loja === "loja-a" ? a.promessa : b.promessa));
  return { a, b };
}

async function trocarPraB(rerender: (ui: ReactElement) => void) {
  auth.lojaAtual = lojaB;
  rerender(<ContasReceberPage />);
  await vi.waitFor(() => expect(listarContasReceber).toHaveBeenCalledWith("loja-b"));
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.lojaAtual = lojaA;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Contas a Receber: troca de loja no meio da carga (#927)", () => {
  it("a loja A chega depois da B: a tela fica com as contas da B", async () => {
    const { a, b } = respostas();
    const { rerender } = renderizar(<ContasReceberPage />);
    await vi.waitFor(() => expect(listarContasReceber).toHaveBeenCalledWith("loja-a"));
    await trocarPraB(rerender);

    await act(async () => b.resolver([conta("b", "loja-b", "Conta da loja B")]));
    expect(await screen.findByText("Conta da loja B")).toBeInTheDocument();

    await act(async () => {
      a.resolver([conta("a", "loja-a", "Conta da loja A")]);
      await a.promessa;
    });
    expect(screen.getByText("Conta da loja B")).toBeInTheDocument();
    expect(screen.queryByText("Conta da loja A")).not.toBeInTheDocument();
  });

  it("a loja A carregou e a carga da B dá erro: aparece o erro e não as contas da A", async () => {
    const { a, b } = respostas();
    const { rerender } = renderizar(<ContasReceberPage />);
    await act(async () => a.resolver([conta("a", "loja-a", "Conta da loja A")]));
    expect(await screen.findByText("Conta da loja A")).toBeInTheDocument();

    await trocarPraB(rerender);
    await act(async () => b.rejeitar(new Error("Falha da loja B")));

    expect(await screen.findByText(/Falha da loja B/)).toBeInTheDocument();
    expect(screen.queryByText("Conta da loja A")).not.toBeInTheDocument();
    expect(screen.queryByText("Atrasadas", { selector: "p" })).not.toBeInTheDocument();
  });
});

// #1252: o filtro "só as contas da OS" é da loja em que a OS estava. Trocar de
// loja tira o filtro (a OS da loja A não tem conta na B).
describe("Contas a Receber: trocar de loja tira o filtro da OS (#1252)", () => {
  it("a lista da loja B vem inteira, sem o aviso da OS", async () => {
    const { a, b } = respostas();
    const { rerender } = render(<ContasReceberPage />, {
      wrapper: ({ children }) => (
        <MemoryRouter initialEntries={[{ pathname: "/contas-receber", state: { ordemServicoId: "os-a", ordemServicoNumero: 7 } }]}>
          {children}
        </MemoryRouter>
      ),
    });
    await act(async () => a.resolver([{ ...conta("a", "loja-a", "Conta da OS 7"), ordem_servico_id: "os-a" }]));
    expect(await screen.findByText("Mostrando as contas da OS nº 7.")).toBeInTheDocument();

    await trocarPraB(rerender);
    await act(async () => b.resolver([conta("b", "loja-b", "Conta da loja B")]));
    expect(await screen.findByText("Conta da loja B")).toBeInTheDocument();
    expect(screen.queryByText(/Mostrando as contas da OS/)).not.toBeInTheDocument();
  });
});

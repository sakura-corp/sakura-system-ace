// @vitest-environment jsdom
/**
 * O perfil do funcionário dentro da página (#1099, achados da revisão):
 * - "Pagar comissão" não pode aparecer antes de os pagamentos chegarem (o
 *   perfil fica "carregando" até lá; senão ofereceria pagar um período pago);
 * - recarregar os funcionários (depois de editar ou inativar) não desmonta o
 *   perfil (o período escolhido nele se perderia);
 * - trocar de loja fecha o perfil (voltar pra loja não reabre sozinho).
 */
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import type { ComissaoFechamento } from "@/types/comissaoFechamento";
import type { Funcionario } from "@/types/funcionario";

const lojaA = { id: "loja-a", nome: "Loja A" };
const lojaB = { id: "loja-b", nome: "Loja B" };
const auth = vi.hoisted(() => ({ lojaAtual: null as unknown }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador: { id: "op", admin: true, permissoes: [] }, lojaAtual: auth.lojaAtual }),
}));

const m = vi.hoisted(() => ({
  listarFuncionarios: vi.fn(),
  listarComissoesPagas: vi.fn(),
  montagens: 0,
}));
vi.mock("@/lib/funcionarios", () => ({ listarFuncionarios: m.listarFuncionarios }));
vi.mock("@/lib/ordensServico", () => ({ listarOrdensParaComissoes: async () => [] }));
vi.mock("@/lib/comissoesFechamentos", () => ({ listarComissoesPagas: m.listarComissoesPagas }));
vi.mock("@/lib/pecas", () => ({ listarPecas: async () => [] }));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/contasReceber", () => ({ listarContasReceber: async () => [] }));
vi.mock("./FuncionariosSection", () => ({
  FuncionariosSection: ({ funcionarios, aoAbrir }: { funcionarios: Funcionario[]; aoAbrir: (f: Funcionario) => void }) => (
    <ul>
      {funcionarios.map((f) => (
        <li key={f.id}>
          <button type="button" onClick={() => aoAbrir(f)}>{`Abrir ${f.nome}`}</button>
        </li>
      ))}
    </ul>
  ),
}));
vi.mock("./PerfilDoFuncionario", () => ({
  PerfilDoFuncionario: ({
    funcionario,
    estadoComissoes,
    pagamentos,
    onRecarregar,
  }: {
    funcionario: Funcionario;
    estadoComissoes: string;
    pagamentos: ComissaoFechamento[];
    onRecarregar: () => Promise<void>;
  }) => {
    useEffect(() => {
      m.montagens += 1;
    }, []);
    return (
      <div>
        <p>{`Perfil de ${funcionario.nome}: ${estadoComissoes}, ${pagamentos.length} pagamento(s)`}</p>
        <button type="button" onClick={() => void onRecarregar()}>
          Recarregar
        </button>
      </div>
    );
  },
}));

const { FuncionariosPage } = await import("./FuncionariosPage");

const ana = { id: "ana", nome: "Ana" } as unknown as Funcionario;
const pago = { id: "pg", funcionario_id: "ana", funcionario_nome: "Ana" } as unknown as ComissaoFechamento;

beforeEach(() => {
  vi.clearAllMocks();
  m.montagens = 0;
  auth.lojaAtual = lojaA;
  m.listarFuncionarios.mockResolvedValue([ana]);
  m.listarComissoesPagas.mockResolvedValue([pago]);
});

describe("FuncionariosPage — o perfil", () => {
  it("fica 'carregando' até os pagamentos chegarem", async () => {
    let soltar!: (v: ComissaoFechamento[]) => void;
    m.listarComissoesPagas.mockReturnValue(new Promise((res) => (soltar = res)));
    const { user } = renderizar(<FuncionariosPage />);
    await user.click(await screen.findByRole("button", { name: "Abrir Ana" }));

    await vi.waitFor(() => expect(m.listarComissoesPagas).toHaveBeenCalled());
    expect(screen.getByText(/Perfil de Ana: carregando/)).toBeInTheDocument();

    soltar([pago]);
    expect(await screen.findByText("Perfil de Ana: pronto, 1 pagamento(s)")).toBeInTheDocument();
  });

  it("recarregar os funcionários não desmonta o perfil", async () => {
    const { user } = renderizar(<FuncionariosPage />);
    await user.click(await screen.findByRole("button", { name: "Abrir Ana" }));
    await screen.findByText(/Perfil de Ana: pronto/);
    const antes = m.montagens;

    await user.click(screen.getByRole("button", { name: "Recarregar" }));
    await vi.waitFor(() => expect(m.listarFuncionarios).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/Perfil de Ana/)).toBeInTheDocument();
    expect(m.montagens).toBe(antes);
  });

  it("trocar de loja fecha o perfil: voltar pra loja mostra a lista", async () => {
    const { user, rerender } = renderizar(<FuncionariosPage />);
    await user.click(await screen.findByRole("button", { name: "Abrir Ana" }));
    await screen.findByText(/Perfil de Ana/);

    auth.lojaAtual = lojaB;
    rerender(<FuncionariosPage />);
    await vi.waitFor(() => expect(m.listarFuncionarios).toHaveBeenCalledWith("loja-b"));
    auth.lojaAtual = lojaA;
    rerender(<FuncionariosPage />);

    expect(await screen.findByRole("button", { name: "Abrir Ana" })).toBeInTheDocument();
    expect(screen.queryByText(/Perfil de Ana/)).not.toBeInTheDocument();
  });
});

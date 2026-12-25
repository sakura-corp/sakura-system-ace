// @vitest-environment jsdom
/**
 * "Só consulta" (#1329) na tela de Clientes: a lista e a ficha continuam à
 * vista; criar, excluir e salvar aparecem desligados.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import { PodeGravarContext } from "@/hooks/usePodeGravar";
import { TEXTO_SO_CONSULTA } from "@/types/operador";

const CLIENTE = {
  id: "c1",
  nome: "Cliente Exemplo",
  tipo_pessoa: "fisica",
  cpf_cnpj: null,
  telefone: null,
  email: null,
  veiculos: [],
};

vi.mock("@/lib/clientes", () => ({
  COLUNAS_DA_LISTA_DE_CLIENTES: ["nome", "cidade"],
  listarClientes: async () => [CLIENTE],
  buscarCliente: async () => CLIENTE,
  listarClientesPagina: async () => ({ linhas: [CLIENTE], total: 1 }),
  criarCliente: vi.fn(),
  atualizarCliente: vi.fn(),
  excluirCliente: vi.fn(),
}));
vi.mock("@/lib/clientesSumidos", () => ({ listarOrdensFaturadasDosClientes: async () => [] }));
vi.mock("@/lib/modelosWhatsapp", async (original) => ({
  ...(await original<typeof import("@/lib/modelosWhatsapp")>()),
  listarModelosWhatsapp: async () => ({}),
  ultimasMensagensPorReferencia: async () => new Map(),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/hooks/useConexao", () => ({ useConexao: () => ({ semConexao: false }) }));
const LOJA = { id: "loja-a", nome: "Loja Centro", cidade: null, uf: null, ativo: true, criado_em: "" };
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    operador: { id: "op", admin: false, permissoes: ["clientes"] },
    lojaAtual: LOJA,
    lojasDisponiveis: [LOJA],
  }),
}));

const { ClientesPage } = await import("./ClientesPage");

function montar() {
  return renderizar(
    <PodeGravarContext.Provider value={false}>
      <ClientesPage />
    </PodeGravarContext.Provider>,
  );
}

beforeEach(() => localStorage.clear());

describe("ClientesPage — Só consulta", () => {
  it("mostra a lista, com o Novo cliente e o Excluir desligados", async () => {
    const { user } = montar();
    expect(await screen.findByText("Cliente Exemplo")).toBeInTheDocument();
    const novo = screen.getByRole("button", { name: "Novo cliente" });
    expect(novo).toBeDisabled();
    expect(novo).toHaveAttribute("title", TEXTO_SO_CONSULTA);
    await user.click(screen.getByRole("button", { name: /mais ações/i }));
    expect(screen.getByRole("menuitem", { name: "Excluir cliente" })).toBeDisabled();
    expect(screen.getByRole("menuitem", { name: "Editar" })).toBeEnabled();
  });

  it("abre o cadastro pra ver, e o salvar fica desligado", async () => {
    const { user } = montar();
    await screen.findByText("Cliente Exemplo");
    await user.click(screen.getByRole("button", { name: /mais ações/i }));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));
    const salvar = await screen.findByRole("button", { name: "Salvar alterações" });
    expect(salvar).toBeDisabled();
    expect(salvar).toHaveAttribute("title", TEXTO_SO_CONSULTA);
  });
});

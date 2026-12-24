// @vitest-environment jsdom
/**
 * Leva 9 · 0.6 (#1321): faturar e receber só com a permissão `os_faturar`. A
 * trava de verdade é a do banco (migration 0113, `testar-faturar-permissao.sql`);
 * aqui só se confere que a tela não oferece o que ia dar erro: quem não tem a
 * chave não vê "Faturar" na lista nem "Venda de balcão" (só guarda orçamento de
 * balcão); quem tem, e o administrador, veem.
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { vigiarFormDentroDeForm } from "@/testes/semFormDentroDeForm";
import type { Operador } from "@/types/operador";

const faturarOrdem = vi.fn();
const avisar = vi.fn();
let operador: Partial<Operador> = {};

const ORDEM = {
  id: "os148",
  numero: 148,
  tipo: "os",
  status: "em_andamento",
  cliente_id: "c1",
  cliente: { nome: "Cliente Exemplo" },
  veiculo_id: "v1",
  veiculo: { placa: "ABC1D23" },
  data_abertura: "2026-11-02T10:00:00Z",
  parcelas: 1,
  // R$ 1.000,00: 2 peças de R$ 400 + 1 serviço de R$ 200.
  itens: [
    { id: "i1", tipo: "peca", descricao: "Pneu", quantidade: 2, preco_unitario: 400, desconto: 0 },
    { id: "i2", tipo: "servico", descricao: "Alinhamento", quantidade: 1, preco_unitario: 200, desconto: 0 },
  ],
};

vi.mock("@/lib/clientes", () => ({
  listarClientesParaEscolha: async () => [
    { id: "c1", nome: "Cliente Exemplo", telefone: "(16) 99123-4567" },
  ],
  cadastrarClienteRapido: vi.fn(),
  cadastrarVeiculoRapido: vi.fn(),
}));
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: async () => [ORDEM],
  adicionarItensOrdem: vi.fn(),
  atualizarOrdem: vi.fn(),
  concluirOrdem: vi.fn(),
  criarOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  faturarOrdem: (...a: unknown[]) => faturarOrdem(...a),
  registrarVendaBalcao: vi.fn(),
  VendaSemFaturamentoError: class extends Error {},
  OrdemMudouError: class OrdemMudouError extends Error {},
}));
vi.mock("@/lib/avisoQueSome", () => ({ avisar: (texto: string) => avisar(texto) }));
// A tela ouve a rede pelo `useConexao` (#1017): o banco de mentira avisa nada.
vi.mock("@/lib/supabase", () => ({ supabase: {}, aoMudarARede: () => () => {} }));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens: async () => new Map() }));
vi.mock("@/lib/pecas", () => ({ listarPecasJanela: async () => [] }));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/funcionarios", () => ({ listarFuncionariosPublico: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({
  // Os juros da loja: 3x no cartão = 5%.
  listarJurosParcelas: async () => [
    { loja_id: "loja-a", numero_parcelas: 2, juros_percentual: 3 },
    { loja_id: "loja-a", numero_parcelas: 3, juros_percentual: 5 },
  ],
  buscarTextoGarantia: async () => "",
  buscarConfiguracaoFiscal: async () => null,
  buscarConfiguracaoPix: async () => null,
  buscarLinkAvaliacao: async () => null,
}));
vi.mock("@/lib/notasFiscais", () => ({ listarArquivosDasOrdens: async () => [] }));
vi.mock("@/lib/estoque", () => ({ listarSaldos: async () => new Map() }));
vi.mock("@/lib/whatsapp", () => ({ abrirConversaWhatsapp: vi.fn() }));
vi.mock("@/lib/modelosWhatsapp", async () => {
  const { modeloPorChave } = await import("@/schemas/whatsapp");
  return {
    listarModelosWhatsapp: async () => ({}),
    textoDoModelo: (m: Record<string, string>, c: never) => m[c] ?? modeloPorChave(c).padrao,
    registrarMensagemAberta: vi.fn(),
  };
});

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: { id: "loja-a", nome: "Loja Centro" } }),
}));

const { OrdensServicoPage } = await import("./OrdensServicoPage");

afterEach(cleanup);
// A trava de <form> dentro de <form> (#1130): este arquivo não usa o @/testes/tela.
vigiarFormDentroDeForm();
beforeEach(() => {
  faturarOrdem.mockReset();
  avisar.mockReset();
});

function montar() {
  render(
    <MemoryRouter>
      <OrdensServicoPage />
    </MemoryRouter>,
  );
}

describe("OrdensServicoPage: faturar só com a permissão (0.6)", () => {
  it("sem a chave: a lista mostra a OS, mas não oferece Faturar nem Venda de balcão", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico", "clientes"] };
    montar();
    expect(await screen.findByText(/148/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Faturar — / })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Venda de balcão/ })).not.toBeInTheDocument();
    // Abrir OS não é faturar: o botão do mecânico continua lá.
    expect(screen.getByRole("button", { name: "Nova ordem de serviço" })).toBeInTheDocument();
  });

  it("sem a chave: o balcão vira só orçamento, sem nenhum botão que cobre", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico", "clientes"] };
    montar();
    await userEvent.click(await screen.findByRole("button", { name: "Orçamento de balcão" }));
    expect(screen.getByRole("button", { name: "Salvar orçamento" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ir para o pagamento" })).not.toBeInTheDocument();
  });

  it("com a chave a Venda de balcão segue igual: pagamento e salvar como orçamento", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico", "clientes"], permissoes_finas: ["os_faturar"] };
    montar();
    await userEvent.click(await screen.findByRole("button", { name: "Venda de balcão" }));
    expect(screen.getByRole("button", { name: "Ir para o pagamento" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar como orçamento" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Orçamento de balcão" })).not.toBeInTheDocument();
  });

  it("com a chave os_faturar: oferece Faturar e Venda de balcão", async () => {
    operador = { id: "op", admin: false, permissoes: ["ordens_servico", "clientes"], permissoes_finas: ["os_faturar"] };
    montar();
    expect(await screen.findByRole("button", { name: /^Faturar — / })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Venda de balcão/ })).toBeInTheDocument();
  });

  it("administrador passa sem precisar da chave", async () => {
    operador = { id: "op", admin: true, permissoes: [] };
    montar();
    expect(await screen.findByRole("button", { name: /^Faturar — / })).toBeInTheDocument();
  });
});

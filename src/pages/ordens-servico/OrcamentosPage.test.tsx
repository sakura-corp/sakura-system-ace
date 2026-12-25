// @vitest-environment jsdom
/**
 * Teste de TELA da lista de orçamentos (#379): o que a dona decidiu aparece
 * na tela e as ações chamam a lib certa.
 */
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/testes/tela";
import { validadePadrao } from "@/schemas/orcamento";
import { CLIENTE_CONSUMIDOR_ID } from "@/types/cliente";
import type { OrdemServico } from "@/types/os";

const aprovarOrcamento = vi.fn();
const recusarOrcamento = vi.fn();
const reabrirOrcamento = vi.fn();
const listarTrocasDaOrdem = vi.fn();
const listarOrcamentos = vi.fn();
const listarOrdens = vi.fn();
const listarOrdensDoVeiculo = vi.fn();
const virarVendaDoOrcamento = vi.fn();
const salvarOrcamentoBalcao = vi.fn();
const cadastrarClienteRapido = vi.fn();
const listarJurosParcelas = vi.fn();
vi.mock("@/lib/ordensServico", () => ({
  listarOrcamentos: (...a: unknown[]) => listarOrcamentos(...a),
  listarOrdens: (...a: unknown[]) => listarOrdens(...a),
  listarOrdensDoVeiculo: (...a: unknown[]) => listarOrdensDoVeiculo(...a),
  aprovarOrcamento: (...a: unknown[]) => aprovarOrcamento(...a),
  virarVendaDoOrcamento: (...a: unknown[]) => virarVendaDoOrcamento(...a),
  salvarOrcamentoBalcao: (...a: unknown[]) => salvarOrcamentoBalcao(...a),
  VendaSemFaturamentoError: class VendaSemFaturamentoError extends Error {},
  VirarVendaSemConfirmacaoError: class VirarVendaSemConfirmacaoError extends Error {},
  recusarOrcamento: (...a: unknown[]) => recusarOrcamento(...a),
  reabrirOrcamento: (...a: unknown[]) => reabrirOrcamento(...a),
  listarTrocasDaOrdem: (...a: unknown[]) => listarTrocasDaOrdem(...a),
  criarOrcamento: vi.fn(),
  atualizarOrdem: vi.fn(),
  adicionarItensOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  cadastrarPecaDoItem: (...a: unknown[]) => cadastrarPecaDoItem(...a),
  AprovadoSemEstoqueError: class extends Error {},
}));
const cadastrarPecaDoItem = vi.fn();
// O cadastro de peça inteiro vira um botão: aqui só importa o que a tela faz
// com a peça que ele devolve.
vi.mock("./CadastroPecaAvulsaModal", () => ({
  CadastroPecaAvulsaModal: ({ onCadastrada }: { onCadastrada: (peca: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onCadastrada({ id: "p-nova", descricao: "Palheta nova", codigo_interno: null, codigo_barras: null, medida: null })
      }
    >
      Salvar peça de mentira
    </button>
  ),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
const buscarConfiguracaoFiscal = vi.fn();
vi.mock("@/lib/configuracoes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/configuracoes")>()),
  buscarConfiguracaoFiscal: (...a: unknown[]) => buscarConfiguracaoFiscal(...a),
  listarJurosParcelas: (...a: unknown[]) => listarJurosParcelas(...a),
  buscarConfiguracaoPix: async () => null,
}));
vi.mock("@/lib/clientes", () => ({
  listarClientesParaEscolha: async () => [
    { id: "c1", nome: "Maria da Silva", telefone: "(16) 99123-4567", veiculos: [] },
  ],
  cadastrarClienteRapido: (...a: unknown[]) => cadastrarClienteRapido(...a),
  cadastrarVeiculoRapido: vi.fn(),
}));
vi.mock("@/lib/pecas", () => ({
  listarPecasJanela: async () => [{ id: "p-1", descricao: "Palheta 20 pol", codigo_interno: null, codigo_barras: null, medida: null }],
  listarPecas: async () => [],
}));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/funcionarios", () => ({ listarFuncionariosPublico: async () => [] }));
vi.mock("@/lib/estoque", () => ({
  listarSaldos: async () => new Map(),
}));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: async () => ({}),
  textoDoModelo: () => "Olá, {cliente}! Orçamento {numero}",
  registrarMensagemAberta: vi.fn(),
}));
let operadorAtual: { id: string; admin: boolean; permissoes: string[]; permissoes_finas?: string[] } = {
  id: "op",
  admin: true,
  permissoes: [],
};
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    operador: operadorAtual,
    lojaAtual: { id: "loja-a", nome: "Loja Centro" },
  }),
}));

const { OrcamentosPage } = await import("./OrcamentosPage");

/** O espaço que não quebra, que o formatarMoeda põe depois do "R$". */
const ESPACO_FIXO = String.fromCharCode(160);

function ordem(extra: Partial<OrdemServico>): OrdemServico {
  return {
    id: "x",
    numero: null,
    loja_id: "loja-a",
    cliente_id: "c1",
    veiculo_id: null,
    status: "orcamento",
    data_abertura: "2026-10-20T15:00:00.000Z",
    cliente: { nome: "Maria da Silva" },
    veiculo: null,
    itens: [
      { id: "i1", tipo: "servico", descricao: "Alinhamento", quantidade: 1, preco_unitario: 100, desconto: 0 },
    ],
    ...extra,
  } as unknown as OrdemServico;
}

const noPrazo = ordem({ id: "o1", numero_orcamento: 1, validade: "2099-01-01" });
const vencido = ordem({ id: "o2", numero_orcamento: 2, validade: "2020-01-01", cliente: { nome: "João Vencido" } as never });
const recusado = ordem({ id: "o3", numero_orcamento: 3, status: "recusado", validade: "2099-01-01", cliente: { nome: "Ana Recusada" } as never });

function LocalAtual() {
  const l = useLocation();
  return <p data-testid="local">{l.pathname + JSON.stringify(l.state)}</p>;
}

function montar() {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/orcamentos"]}>
      <Routes>
        <Route path="/orcamentos" element={<OrcamentosPage />} />
        <Route path="*" element={<LocalAtual />} />
      </Routes>
    </MemoryRouter>,
  );
  return user;
}

beforeEach(() => {
  operadorAtual = { id: "op", admin: true, permissoes: [] };
  localStorage.clear();
  vi.clearAllMocks();
  listarOrcamentos.mockResolvedValue([noPrazo, vencido, recusado]);
  listarOrdensDoVeiculo.mockResolvedValue([]);
  listarTrocasDaOrdem.mockResolvedValue([]);
  buscarConfiguracaoFiscal.mockResolvedValue({ nome_fantasia: "Loja Centro de Exemplo" });
  listarJurosParcelas.mockResolvedValue([]);
});

describe("OrcamentosPage", () => {
  // Desde a #1091 (molde de lista), "Enviar" e "Imprimir" moram no "Mais
  // ações" da linha; a ação da linha é o "Aprovar".
  async function abrirMaisAcoes(user: ReturnType<typeof userEvent.setup>, documento: string) {
    await user.click(await screen.findByRole("button", { name: `Mais ações — ${documento}` }));
  }

  it("sem o módulo Clientes, o mandar pelo WhatsApp some (o telefone não chega pela janela)", async () => {
    operadorAtual = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    const user = montar();
    await abrirMaisAcoes(user, "Orçamento 1");
    expect(screen.queryByRole("menuitem", { name: "Enviar pelo WhatsApp" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Imprimir" })).toBeInTheDocument();
  });

  it("com o módulo Clientes, o mandar pelo WhatsApp continua, no Mais ações", async () => {
    const user = montar();
    await abrirMaisAcoes(user, "Orçamento 1");
    expect(screen.getByRole("menuitem", { name: "Enviar pelo WhatsApp" })).toBeInTheDocument();
  });

  it("a linha tem uma ação só, o Aprovar, e ele abre o orçamento já com a janela de aprovar, sem motivo", async () => {
    const user = montar();
    await user.click(await screen.findByRole("button", { name: "Aprovar — Orçamento 1" }));
    const janela = screen.getByRole("dialog", { name: "Aprovar o Orçamento 1" });
    expect(within(janela).getByLabelText("Quem aprovou?")).toBeInTheDocument();
    expect(within(janela).queryByLabelText("Motivo da recusa (opcional)")).not.toBeInTheDocument();
  });

  it("o Recusar mora no fim do Mais ações e abre a janela que pede o motivo", async () => {
    recusarOrcamento.mockResolvedValue(undefined);
    const user = montar();
    await abrirMaisAcoes(user, "Orçamento 1");
    const itens = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(itens.at(-1)).toBe("Recusar");
    await user.click(screen.getByRole("menuitem", { name: "Recusar" }));
    const janela = screen.getByRole("dialog", { name: "Recusar o Orçamento 1?" });
    expect(within(janela).queryByLabelText("Quem aprovou?")).not.toBeInTheDocument();
    await user.selectOptions(within(janela).getByLabelText("Motivo da recusa (opcional)"), "prazo");
    await user.click(within(janela).getByRole("button", { name: "Recusar orçamento" }));
    expect(recusarOrcamento).toHaveBeenCalledWith("o1", "prazo", "op");
  });

  it("Imprimir abre a folha do orçamento com os itens, o total e o telefone; o Imprimir da janela chama a impressão (#1019)", async () => {
    const user = montar();
    await screen.findByText("Orçamento 1");

    await abrirMaisAcoes(user, "Orçamento 1");
    await user.click(screen.getByRole("menuitem", { name: "Imprimir" }));

    const janela = await screen.findByRole("dialog", { name: "Imprimir Orçamento 1" });
    const folha = (await within(janela).findByTitle("Pré-visualização do orçamento")) as HTMLIFrameElement;
    const html = folha.getAttribute("srcdoc") ?? "";
    expect(html).toContain("Orçamento 1");
    expect(html).toContain("Loja Centro de Exemplo");
    expect(html).toContain("Maria da Silva");
    expect(html).toContain("(16) 99123-4567");
    expect(html).toContain("Alinhamento");
    expect(html.replaceAll(ESPACO_FIXO, " ")).toContain("Total R$ 100,00");
    expect(buscarConfiguracaoFiscal).toHaveBeenCalledWith("loja-a");

    const imprimir = vi.fn();
    Object.defineProperty(folha.contentWindow!, "print", { value: imprimir, configurable: true });
    await user.click(within(janela).getByRole("button", { name: "Imprimir" }));
    expect(imprimir).toHaveBeenCalledTimes(1);

    // O "Fechar" do rodapé (o X do canto tem o mesmo nome).
    await user.click(within(janela).getAllByRole("button", { name: "Fechar" }).at(-1)!);
    expect(screen.queryByRole("dialog", { name: "Imprimir Orçamento 1" })).not.toBeInTheDocument();
  });

  it("sem o módulo Clientes, imprime assim mesmo, só sem o telefone (#1019)", async () => {
    operadorAtual = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    const user = montar();
    await screen.findByText("Orçamento 1");

    await abrirMaisAcoes(user, "Orçamento 1");
    await user.click(screen.getByRole("menuitem", { name: "Imprimir" }));
    const janela = await screen.findByRole("dialog", { name: "Imprimir Orçamento 1" });
    const html =
      (await within(janela).findByTitle("Pré-visualização do orçamento")).getAttribute("srcdoc") ?? "";
    expect(html).toContain("Maria da Silva");
    expect(html).not.toContain("99123-4567");
  });

  it("orçamento recusado não tem Imprimir (#1019)", async () => {
    const user = montar();
    await screen.findByText("Orçamento 1");
    await user.click(screen.getByRole("tab", { name: "Recusados 1" }));

    // Nem Imprimir, nem Aprovar, nem Recusar: o recusado já acabou.
    expect(screen.queryByRole("button", { name: /^Aprovar/ })).not.toBeInTheDocument();
    await abrirMaisAcoes(user, "Orçamento 3");
    expect(screen.queryByRole("menuitem", { name: "Imprimir" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Recusar" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Abrir o orçamento" })).toBeInTheDocument();
  });

  it("o orçamento aberto também tem Imprimir, ao lado do Enviar (#1019)", async () => {
    const user = montar();
    await user.click(await screen.findByText("Orçamento 1"));

    await user.click(screen.getByRole("button", { name: "Imprimir Orçamento 1" }));
    expect(await screen.findByRole("dialog", { name: "Imprimir Orçamento 1" })).toBeInTheDocument();
  });

  it("busca só os orçamentos da loja, nunca a lista inteira de OS", async () => {
    montar();
    await screen.findByText("Orçamento 1");

    expect(listarOrcamentos).toHaveBeenCalledWith("loja-a");
    expect(listarOrdens).not.toHaveBeenCalled();
  });

  it("lista só orçamentos abertos, com número, cliente e validade; vencido leva etiqueta", async () => {
    montar();

    expect(await screen.findByText("Orçamento 1")).toBeInTheDocument();
    expect(screen.getByText("Orçamento 2")).toBeInTheDocument();
    expect(screen.getByText("01/01/2099")).toBeInTheDocument();
    expect(screen.getAllByText("Vencido")).toHaveLength(1);
    // Nem OS, nem recusado, na aba de abertos.
    expect(screen.queryByText("Ana Recusada")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Novo orçamento" })).toBeInTheDocument();
  });

  it("recusados ficam numa aba própria", async () => {
    const user = montar();
    await screen.findByText("Orçamento 1");

    await user.click(screen.getByRole("tab", { name: "Recusados 1" }));

    expect(screen.getByText("Ana Recusada")).toBeInTheDocument();
    expect(screen.queryByText("Orçamento 1")).not.toBeInTheDocument();
  });

  it("aprovar chama aprovarOrcamento com quem aprovou e leva pra OS que nasceu", async () => {
    aprovarOrcamento.mockResolvedValue({ ...noPrazo, id: "o1", numero: 51, status: "em_andamento" });
    const user = montar();

    await user.click(await screen.findByText("Orçamento 1"));
    await user.click(screen.getByRole("button", { name: "Aprovar" }));
    await user.type(screen.getByLabelText("Quem aprovou?"), "pelo telefone");
    await user.click(screen.getByRole("button", { name: "Confirmar aprovação" }));

    expect(aprovarOrcamento).toHaveBeenCalledWith(expect.objectContaining({ id: "o1" }), "pelo telefone", "op", []);
    expect(await screen.findByTestId("local")).toHaveTextContent('/ordens-servico{"abrirOrdemId":"o1"}');
  });

  it("orçamento com peça sem cadastro: a janela manda o vínculo da peça escolhida pro aprovarOrcamento (#655)", async () => {
    const comAvulsa = ordem({
      id: "o4",
      numero_orcamento: 4,
      validade: "2099-01-01",
      cliente: { nome: "Cliente da Palheta" } as never,
      itens: [
        { id: "i9", tipo: "peca", peca_id: null, descricao: "Palheta 20 polegadas", quantidade: 1, preco_unitario: 80, desconto: 0 },
      ] as never,
    });
    listarOrcamentos.mockResolvedValue([comAvulsa]);
    aprovarOrcamento.mockResolvedValue({ ...comAvulsa, numero: 52, status: "em_andamento" });
    const user = montar();

    await user.click(await screen.findByText("Orçamento 4"));
    await user.click(screen.getByRole("button", { name: "Aprovar" }));
    await user.type(screen.getByLabelText("Quem aprovou?"), "pelo telefone");
    await user.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
    await user.click(screen.getByRole("radio", { name: "É uma peça que já tenho" }));
    await user.click(screen.getByDisplayValue("Escolha a peça do cadastro"));
    await user.click(screen.getByRole("button", { name: /^Palheta 20 pol/ }));
    await user.click(screen.getByRole("button", { name: "Aprovar orçamento" }));

    expect(aprovarOrcamento).toHaveBeenCalledWith(
      expect.objectContaining({ id: "o4" }),
      "pelo telefone",
      "op",
      [{ itemId: "i9", pecaId: "p-1" }],
    );
  });

  it("peça cadastrada na aprovação: liga na hora e o orçamento aberto recarrega já ligado (#720)", async () => {
    const avulsa = { id: "i9", tipo: "peca", peca_id: null, descricao: "Palheta 20 polegadas", quantidade: 1, preco_unitario: 80, desconto: 0 };
    const comAvulsa = ordem({
      id: "o4",
      numero_orcamento: 4,
      validade: "2099-01-01",
      itens: [avulsa] as never,
    });
    const ligado = { ...comAvulsa, itens: [{ ...avulsa, peca_id: "p-nova" }] } as unknown as OrdemServico;
    listarOrcamentos.mockResolvedValueOnce([comAvulsa]).mockResolvedValue([ligado]);
    cadastrarPecaDoItem.mockResolvedValue(true);
    aprovarOrcamento.mockResolvedValue({ ...ligado, numero: 53, status: "em_andamento" });
    const user = montar();

    await user.click(await screen.findByText("Orçamento 4"));
    await user.click(screen.getByRole("button", { name: "Aprovar" }));
    await user.type(screen.getByLabelText("Quem aprovou?"), "pelo telefone");
    await user.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
    await user.click(screen.getByRole("radio", { name: "Cadastrar agora" }));
    await user.click(screen.getByRole("button", { name: "Cadastrar a peça" }));
    await user.click(screen.getByRole("button", { name: "Salvar peça de mentira" }));

    expect(cadastrarPecaDoItem).toHaveBeenCalledWith("i9", "p-nova", "op");
    expect(await screen.findByText(/Não sobrou nenhuma peça sem cadastro/)).toBeInTheDocument();
    expect(listarOrcamentos).toHaveBeenCalledTimes(2);

    // Voltar e confirmar de novo: o orçamento recarregado já não tem peça
    // avulsa, então aprova direto, sem janela e sem vínculo.
    const janela = screen.getByRole("dialog", { name: "Peças sem cadastro" });
    await user.click(within(janela).getByRole("button", { name: "Voltar" }));
    await user.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
    expect(screen.queryByRole("dialog", { name: "Peças sem cadastro" })).not.toBeInTheDocument();
    expect(aprovarOrcamento).toHaveBeenCalledWith(expect.objectContaining({ id: "o4" }), "pelo telefone", "op", []);
  });

  // Revisão: fechar o orçamento enquanto o banco ligava a peça fazia ele
  // reabrir sozinho quando a resposta chegava.
  it("fechar o orçamento enquanto a peça liga não faz ele reabrir sozinho (#720)", async () => {
    const avulsa = { id: "i9", tipo: "peca", peca_id: null, descricao: "Palheta 20 polegadas", quantidade: 1, preco_unitario: 80, desconto: 0 };
    const comAvulsa = ordem({ id: "o4", numero_orcamento: 4, validade: "2099-01-01", itens: [avulsa] as never });
    listarOrcamentos.mockResolvedValue([comAvulsa]);
    let terminar!: (v: boolean) => void;
    cadastrarPecaDoItem.mockImplementation(() => new Promise<boolean>((r) => (terminar = r)));
    const user = montar();

    await user.click(await screen.findByText("Orçamento 4"));
    await user.click(screen.getByRole("button", { name: "Aprovar" }));
    await user.type(screen.getByLabelText("Quem aprovou?"), "pelo telefone");
    await user.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
    await user.click(screen.getByRole("radio", { name: "Cadastrar agora" }));
    await user.click(screen.getByRole("button", { name: "Cadastrar a peça" }));
    await user.click(screen.getByRole("button", { name: "Salvar peça de mentira" }));
    const janela = screen.getByRole("dialog", { name: "Peças sem cadastro" });
    await user.click(within(janela).getByRole("button", { name: "Voltar" }));
    // A janela de aprovar continua por baixo: fecha ela e depois o orçamento.
    const aprovar = screen.getByRole("dialog", { name: "Aprovar o Orçamento 4" });
    await user.click(within(aprovar).getByRole("button", { name: "Cancelar" }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("button", { name: "Confirmar aprovação" })).not.toBeInTheDocument();

    terminar(true);
    await vi.waitFor(() => expect(listarOrcamentos).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Confirmar aprovação" })).not.toBeInTheDocument();
    expect(screen.getByText("Orçamento 4")).toBeInTheDocument();
  });

  // Revisão: o carregar() da página não lança, então a falha do recarregar
  // ficava atrás da janela e ninguém via.
  it("ligou, mas o orçamento não recarregou: o aviso aparece dentro da janela (#720)", async () => {
    const avulsa = { id: "i9", tipo: "peca", peca_id: null, descricao: "Palheta 20 polegadas", quantidade: 1, preco_unitario: 80, desconto: 0 };
    const comAvulsa = ordem({ id: "o4", numero_orcamento: 4, validade: "2099-01-01", itens: [avulsa] as never });
    listarOrcamentos.mockResolvedValueOnce([comAvulsa]).mockRejectedValue(new Error("sem internet"));
    cadastrarPecaDoItem.mockResolvedValue(true);
    const user = montar();

    await user.click(await screen.findByText("Orçamento 4"));
    await user.click(screen.getByRole("button", { name: "Aprovar" }));
    await user.type(screen.getByLabelText("Quem aprovou?"), "pelo telefone");
    await user.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
    await user.click(screen.getByRole("radio", { name: "Cadastrar agora" }));
    await user.click(screen.getByRole("button", { name: "Cadastrar a peça" }));
    await user.click(screen.getByRole("button", { name: "Salvar peça de mentira" }));

    const janela = await screen.findByRole("dialog", { name: "Peças sem cadastro" });
    expect(
      await within(janela).findByText(/A peça foi cadastrada e ligada ao item, mas o orçamento não recarregou/),
    ).toBeInTheDocument();
  });

  it("recusar com motivo chama recusarOrcamento e some dos abertos", async () => {
    recusarOrcamento.mockResolvedValue(undefined);
    const user = montar();

    await user.click(await screen.findByText("Orçamento 1"));
    // O motivo só aparece depois do "Recusar", na janela dele (#1091).
    expect(screen.queryByLabelText("Motivo da recusa (opcional)")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Recusar" }));
    await user.selectOptions(screen.getByLabelText("Motivo da recusa (opcional)"), "prazo");
    await user.click(screen.getByRole("button", { name: "Recusar orçamento" }));

    expect(recusarOrcamento).toHaveBeenCalledWith("o1", "prazo", "op");
  });
});

// #1181: o recusado reabre pela ação da linha na aba "Recusados" e pela faixa
// do orçamento aberto; as duas abrem a mesma janela.
describe("OrcamentosPage — reabrir orçamento recusado", () => {
  const recusadoComRecusa = {
    ...recusado,
    motivo_recusa: "preco",
    recusado_em: "2026-11-23T14:00:00",
  } as unknown as OrdemServico;

  beforeEach(() => {
    listarOrcamentos.mockResolvedValue([noPrazo, vencido, recusadoComRecusa]);
  });

  it("a linha do recusado tem a ação Reabrir; reabrir chama a lib, avisa e volta pra aba Abertos", async () => {
    reabrirOrcamento.mockResolvedValue({ aprovada: null, erroDaAprovacao: null });
    const user = montar();
    await screen.findByText("Orçamento 1");
    await user.click(screen.getByRole("tab", { name: "Recusados 1" }));

    await user.click(screen.getByRole("button", { name: /^Reabrir — / }));
    const janela = screen.getByRole("dialog", { name: "Reabrir o Orçamento 3?" });
    await user.click(within(janela).getByRole("button", { name: "Reabrir" }));

    expect(reabrirOrcamento).toHaveBeenCalledWith(
      expect.objectContaining({ id: "o3" }),
      "Cliente voltou e aceitou (tinha sido recusado em 23/11, motivo: Preço)",
      validadePadrao(),
      "op",
      undefined,
    );
    expect(await screen.findByText("Orçamento 3 reaberto.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Abertos/ })).toHaveAttribute("aria-selected", "true");
  });

  it("com 'Já aprovar agora', leva pra OS que nasceu", async () => {
    reabrirOrcamento.mockResolvedValue({
      aprovada: { ...recusadoComRecusa, numero: 52, status: "em_andamento" },
      erroDaAprovacao: null,
    });
    const user = montar();
    await screen.findByText("Orçamento 1");
    await user.click(screen.getByRole("tab", { name: "Recusados 1" }));
    await user.click(screen.getByRole("button", { name: /^Reabrir — / }));

    await user.click(screen.getByRole("checkbox", { name: /Já aprovar agora/ }));
    await user.type(screen.getByLabelText("Quem aprovou?"), "o cliente");
    await user.click(screen.getByRole("button", { name: "Reabrir" }));

    expect(reabrirOrcamento).toHaveBeenCalledWith(
      expect.objectContaining({ id: "o3" }),
      expect.any(String),
      validadePadrao(),
      "op",
      { aprovadoPor: "o cliente" },
    );
    expect(await screen.findByTestId("local")).toHaveTextContent('/ordens-servico{"abrirOrdemId":"o3"}');
  });

  it("a aprovação falhou: o orçamento fica reaberto e a tela diz o erro", async () => {
    reabrirOrcamento.mockResolvedValue({
      aprovada: null,
      erroDaAprovacao: "O orçamento não foi aprovado e continua orçamento: Nenhum depósito ativo",
    });
    const user = montar();
    await screen.findByText("Orçamento 1");
    await user.click(screen.getByRole("tab", { name: "Recusados 1" }));
    await user.click(screen.getByRole("button", { name: /^Reabrir — / }));
    await user.click(screen.getByRole("checkbox", { name: /Já aprovar agora/ }));
    await user.type(screen.getByLabelText("Quem aprovou?"), "o cliente");
    await user.click(screen.getByRole("button", { name: "Reabrir" }));

    expect(
      await screen.findByText(/Orçamento 3 foi reaberto. O orçamento não foi aprovado e continua orçamento: Nenhum depósito ativo/),
    ).toBeInTheDocument();
  });

  it("o recusado aberto tem o botão na faixa e mostra o histórico da OS", async () => {
    reabrirOrcamento.mockResolvedValue({ aprovada: null, erroDaAprovacao: null });
    listarTrocasDaOrdem.mockResolvedValue([
      {
        id: "h1",
        tipo: "reabertura",
        operador_nome: "Ana",
        motivo: "Recusado por engano (tinha sido recusado em 20/11, sem motivo)",
        total: 100,
        criado_em: "2026-11-21T12:00:00.000Z",
        itens_antes: [],
        itens_depois: [],
      },
    ]);
    const user = montar();
    await screen.findByText("Orçamento 1");
    await user.click(screen.getByRole("tab", { name: "Recusados 1" }));
    await user.click(screen.getByText("Ana Recusada"));

    expect(listarTrocasDaOrdem).toHaveBeenCalledWith("o3");
    expect(await screen.findByText(/Reabertura · Ana · motivo: Recusado por engano/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reabrir orçamento" }));
    expect(screen.getByRole("dialog", { name: "Reabrir o Orçamento 3?" })).toBeInTheDocument();
  });
});

// Orçamentos de balcão (#888): a venda guardada sem veículo.
const itemDeBalcao = {
  id: "ib1",
  tipo: "peca",
  peca_id: "p-1",
  descricao: "Palheta 20 pol",
  quantidade: 2,
  preco_unitario: 30,
  desconto: 0,
};
const balcaoDaMaria = ordem({
  id: "b1",
  numero_orcamento: 4,
  tipo: "venda_balcao",
  validade: "2099-01-01",
  cliente_id: "c1",
  itens: [itemDeBalcao] as never,
});
const balcaoConsumidor = ordem({
  id: "b2",
  numero_orcamento: 5,
  tipo: "venda_balcao",
  validade: "2099-01-01",
  cliente_id: CLIENTE_CONSUMIDOR_ID,
  cliente: { nome: "Consumidor" } as never,
  itens: [itemDeBalcao] as never,
});

describe("OrcamentosPage: orçamento de balcão (#888)", () => {
  async function abrirMais(user: ReturnType<typeof userEvent.setup>, documento: string) {
    await user.click(await screen.findByRole("button", { name: `Mais ações — ${documento}` }));
  }

  beforeEach(() => {
    listarOrcamentos.mockResolvedValue([noPrazo, balcaoDaMaria, balcaoConsumidor]);
  });

  it("o filtro Todos / OS / Balcão separa os dois tipos", async () => {
    const user = montar();
    await screen.findByText("Orçamento 1");
    expect(screen.getByText("Orçamento 4")).toBeInTheDocument();

    const filtro = screen.getByRole("group", { name: "Tipo de orçamento" });
    await user.click(within(filtro).getByRole("button", { name: "Balcão" }));
    expect(screen.queryByText("Orçamento 1")).not.toBeInTheDocument();
    expect(screen.getByText("Orçamento 4")).toBeInTheDocument();
    expect(screen.getByText("Orçamento 5")).toBeInTheDocument();

    await user.click(within(filtro).getByRole("button", { name: "OS" }));
    expect(screen.getByText("Orçamento 1")).toBeInTheDocument();
    expect(screen.queryByText("Orçamento 4")).not.toBeInTheDocument();

    await user.click(within(filtro).getByRole("button", { name: "Todos" }));
    expect(screen.getByText("Orçamento 1")).toBeInTheDocument();
    expect(screen.getByText("Orçamento 4")).toBeInTheDocument();
  });

  it("a linha de balcão tem a marca Balcão e o Virar venda, sem Aprovar; a da OS segue com o Aprovar", async () => {
    montar();
    const linhaBalcao = (await screen.findByText("Orçamento 4")).closest("li") as HTMLElement;
    expect(within(linhaBalcao).getByText("Balcão")).toBeInTheDocument();
    expect(within(linhaBalcao).getByRole("button", { name: "Virar venda — Orçamento 4" })).toBeInTheDocument();
    expect(within(linhaBalcao).queryByRole("button", { name: /^Aprovar/ })).not.toBeInTheDocument();

    const linhaOs = screen.getByText("Orçamento 1").closest("li") as HTMLElement;
    expect(within(linhaOs).queryByText("Balcão")).not.toBeInTheDocument();
    expect(within(linhaOs).getByRole("button", { name: "Aprovar — Orçamento 1" })).toBeInTheDocument();
  });

  it("no Mais ações do balcão: WhatsApp (cliente com telefone), Imprimir e Recusar; sem a ficha do veículo", async () => {
    const user = montar();
    await abrirMais(user, "Orçamento 4");
    expect(screen.getByRole("menuitem", { name: "Enviar pelo WhatsApp" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Imprimir" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Recusar" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Ficha do veículo" })).not.toBeInTheDocument();
  });

  it("no Consumidor não há pra quem mandar: sem o WhatsApp", async () => {
    const user = montar();
    await abrirMais(user, "Orçamento 5");
    expect(screen.queryByRole("menuitem", { name: "Enviar pelo WhatsApp" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Imprimir" })).toBeInTheDocument();
  });

  it("Recusar o balcão pede o motivo numa janela e chama a recusa", async () => {
    recusarOrcamento.mockResolvedValue(undefined);
    const user = montar();
    await abrirMais(user, "Orçamento 4");
    await user.click(screen.getByRole("menuitem", { name: "Recusar" }));
    const janela = screen.getByRole("dialog", { name: "Recusar o Orçamento 4?" });
    await user.selectOptions(within(janela).getByLabelText("Motivo da recusa (opcional)"), "preco");
    await user.click(within(janela).getByRole("button", { name: "Recusar orçamento" }));
    expect(recusarOrcamento).toHaveBeenCalledWith("b1", "preco", "op");
    expect(await screen.findByText("Orçamento 4 recusado.")).toBeInTheDocument();
  });

  async function pagarOVirarVenda(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("button", { name: "Ir para o pagamento" }));
    // A forma começa vazia (#1106): quem recebe escolhe.
    await user.selectOptions(screen.getByRole("combobox", { name: "Forma de pagamento" }), "pix");
    await user.click(screen.getByRole("button", { name: "Confirmar venda" }));
    await user.click(await screen.findByRole("button", { name: "Fechar a venda" }));
  }

  it("sem \"Faturar e receber\" (0.6): o balcão não oferece Virar venda (aprovar baixa o estoque e cobrar seria recusado)", async () => {
    operadorAtual = { id: "op", admin: false, permissoes: ["ordens_servico"] };
    montar();
    const linhaBalcao = (await screen.findByText("Orçamento 4")).closest("li") as HTMLElement;
    expect(within(linhaBalcao).getByText("Balcão")).toBeInTheDocument();
    expect(within(linhaBalcao).queryByRole("button", { name: "Virar venda — Orçamento 4" })).not.toBeInTheDocument();
    // o orçamento de OS segue com o Aprovar (aprovar OS não cobra)
    const linhaOs = screen.getByText("Orçamento 1").closest("li") as HTMLElement;
    expect(within(linhaOs).getByRole("button", { name: /^Aprovar/ })).toBeInTheDocument();
  });

  const semChave = { id: "op", admin: false, permissoes: ["ordens_servico"] };

  it("sem a chave: a linha e o Mais ações abrem o orçamento de balcão, que salva sem cobrar", async () => {
    operadorAtual = semChave;
    salvarOrcamentoBalcao.mockResolvedValue(undefined);
    const user = montar();
    await abrirMais(user, "Orçamento 5");
    await user.click(screen.getByRole("menuitem", { name: "Abrir o orçamento" }));
    expect(await screen.findByRole("heading", { name: "Orçamento 5" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ir para o pagamento" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    const linha = (await screen.findByText("Orçamento 5")).closest("li") as HTMLElement;
    await user.click(within(linha).getByRole("button", { name: /Consumidor/ }));
    await user.click(await screen.findByRole("button", { name: "Salvar orçamento" }));

    expect(salvarOrcamentoBalcao).toHaveBeenCalledTimes(1);
    const [orcamento, , itens, operadorId] = salvarOrcamentoBalcao.mock.calls[0];
    expect(orcamento.id).toBe("b2");
    expect(itens).toEqual([expect.objectContaining({ quantidade: 2 })]);
    expect(operadorId).toBe("op");
    expect(await screen.findByText("Orçamento 5 salvo.")).toBeInTheDocument();
    expect(virarVendaDoOrcamento).not.toHaveBeenCalled();
    expect(listarOrcamentos).toHaveBeenCalledTimes(2);
  });

  it("sem a chave: o erro de salvar fica na tela do orçamento", async () => {
    operadorAtual = semChave;
    salvarOrcamentoBalcao.mockRejectedValue(new Error("Este orçamento já foi aprovado ou recusado."));
    const user = montar();
    await abrirMais(user, "Orçamento 5");
    await user.click(screen.getByRole("menuitem", { name: "Abrir o orçamento" }));
    await user.click(await screen.findByRole("button", { name: "Salvar orçamento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("já foi aprovado ou recusado");
    expect(screen.getByRole("heading", { name: "Orçamento 5" })).toBeInTheDocument();
  });

  it("sem a chave: o balcão recusado só reabre ('Já aprovar agora' desligado) e não abre tela de venda", async () => {
    operadorAtual = semChave;
    listarOrcamentos.mockResolvedValue([ordem({ ...balcaoDaMaria, status: "recusado" })]);
    const user = montar();
    await user.click(await screen.findByRole("tab", { name: /Recusados/ }));
    // Sem "Mais ações": o recusado de balcão só tem o Reabrir.
    expect(screen.queryByRole("button", { name: "Mais ações — Orçamento 4" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reabrir — Orçamento 4" }));
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });

  it("com a chave o balcão não muda: sem 'Abrir o orçamento' no Mais ações", async () => {
    const user = montar();
    await abrirMais(user, "Orçamento 4");
    expect(screen.queryByRole("menuitem", { name: "Abrir o orçamento" })).not.toBeInTheDocument();
  });

  it("com a chave os_faturar o balcão oferece o Virar venda", async () => {
    operadorAtual = { id: "op", admin: false, permissoes: ["ordens_servico"], permissoes_finas: ["os_faturar"] };
    montar();
    const linhaBalcao = (await screen.findByText("Orçamento 4")).closest("li") as HTMLElement;
    expect(within(linhaBalcao).getByRole("button", { name: "Virar venda — Orçamento 4" })).toBeInTheDocument();
  });

  it("Virar venda abre a tela de venda com as peças do orçamento e, ao receber, vira venda e leva pra ela", async () => {
    virarVendaDoOrcamento.mockResolvedValue({ ordem: { id: "b2" }, avisoTaxa: null });
    const user = montar();
    await user.click(await screen.findByRole("button", { name: "Virar venda — Orçamento 5" }));

    expect(await screen.findByText(/Virar venda — Orçamento 5/)).toBeInTheDocument();
    expect(screen.queryByText("Orçamento 1")).not.toBeInTheDocument(); // a lista some
    expect(screen.getByLabelText(/Quantidade de Palheta 20 pol/)).toHaveValue(2);
    expect(listarJurosParcelas).toHaveBeenCalledWith("loja-a");

    await pagarOVirarVenda(user);

    expect(virarVendaDoOrcamento).toHaveBeenCalledTimes(1);
    const [orcamento, venda, pagamento, operadorId] = virarVendaDoOrcamento.mock.calls[0];
    expect(orcamento.id).toBe("b2");
    expect(venda.cliente_id).toBe(CLIENTE_CONSUMIDOR_ID);
    expect(pagamento.pagamentos).toEqual([{ formaPagamento: "pix", valor: 60, cobradoNaTela: 60 }]);
    expect(operadorId).toBe("op");
    expect(await screen.findByTestId("local")).toHaveTextContent(
      `/ordens-servico${JSON.stringify({ abrirOrdemId: "b2" })}`,
    );
  });

  it("clicar na linha do balcão também abre o Virar venda", async () => {
    const user = montar();
    const linha = (await screen.findByText("Orçamento 5")).closest("li") as HTMLElement;
    await user.click(within(linha).getByRole("button", { name: /Consumidor/ }));
    expect(await screen.findByText(/Virar venda — Orçamento 5/)).toBeInTheDocument();
  });

  it("venda gravada mas sem faturar: fecha a tela, recarrega e mostra o erro no topo", async () => {
    const { VendaSemFaturamentoError } = await import("@/lib/ordensServico");
    virarVendaDoOrcamento.mockRejectedValue(
      new (VendaSemFaturamentoError as unknown as new (m: string) => Error)(
        "A venda foi gravada, mas o pagamento não.",
      ),
    );
    const user = montar();
    await user.click(await screen.findByRole("button", { name: "Virar venda — Orçamento 5" }));
    await pagarOVirarVenda(user);

    expect(await screen.findByRole("alert")).toHaveTextContent("A venda foi gravada, mas o pagamento não.");
    expect(screen.queryByText(/Virar venda — Orçamento 5/)).not.toBeInTheDocument();
  });

  it("a rede caiu na aprovação: fecha a tela e manda conferir antes de tentar de novo", async () => {
    const { VirarVendaSemConfirmacaoError } = await import("@/lib/ordensServico");
    virarVendaDoOrcamento.mockRejectedValue(
      new (VirarVendaSemConfirmacaoError as unknown as new (m: string) => Error)(
        'Confira em "Vendas de balcão".',
      ),
    );
    const user = montar();
    await user.click(await screen.findByRole("button", { name: "Virar venda — Orçamento 5" }));
    await pagarOVirarVenda(user);

    expect(await screen.findByRole("alert")).toHaveTextContent('Confira em "Vendas de balcão".');
    expect(screen.queryByText(/Virar venda — Orçamento 5/)).not.toBeInTheDocument();
  });

  it("a taxa da maquininha não foi guardada: fica nos Orçamentos com a venda registrada e o aviso", async () => {
    virarVendaDoOrcamento.mockResolvedValue({
      ordem: { id: "b2", numero: 150, tipo: "venda_balcao", status: "concluida" },
      avisoTaxa: "A taxa do cartão não foi guardada.",
    });
    const user = montar();
    await user.click(await screen.findByRole("button", { name: "Virar venda — Orçamento 5" }));
    await pagarOVirarVenda(user);

    expect(await screen.findByText(/Venda 150 registrada/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("A taxa do cartão não foi guardada.");
  });

  it("balcão recusado reaberto com 'Já aprovar agora' não aprova sozinho: só reabre e abre o Virar venda", async () => {
    const balcaoRecusado = {
      ...balcaoConsumidor,
      status: "recusado",
      motivo_recusa: "preco",
      recusado_em: "2026-11-23T14:00:00",
    } as unknown as OrdemServico;
    listarOrcamentos.mockResolvedValueOnce([noPrazo, balcaoRecusado]);
    listarOrcamentos.mockResolvedValue([noPrazo, balcaoConsumidor]);
    reabrirOrcamento.mockResolvedValue({ aprovada: null, erroDaAprovacao: null });
    const user = montar();
    await screen.findByText("Orçamento 1");
    await user.click(screen.getByRole("tab", { name: "Recusados 1" }));
    await user.click(screen.getByRole("button", { name: /^Reabrir — / }));
    await user.click(screen.getByRole("checkbox", { name: /Já aprovar agora/ }));
    await user.type(screen.getByLabelText("Quem aprovou?"), "o cliente");
    await user.click(screen.getByRole("button", { name: "Reabrir" }));

    expect(reabrirOrcamento).toHaveBeenCalledWith(
      expect.objectContaining({ id: "b2" }),
      expect.any(String),
      validadePadrao(),
      "op",
      undefined,
    );
    expect(await screen.findByText(/Virar venda — Orçamento 5/)).toBeInTheDocument();
  });
});

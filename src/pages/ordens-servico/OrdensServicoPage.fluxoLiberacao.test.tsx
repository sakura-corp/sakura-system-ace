// @vitest-environment jsdom
/**
 * #1108, ponta a ponta na tela de OS (banco de mentira em memória): quem tem só
 * "ordens_servico" (não é admin) tenta encerrar uma OS sem km, pede a
 * liberação, o admin libera noutro computador, ela confere de novo, encerra, a
 * OS segue pro receber, e na lista a linha mostra o selo "liberada" com o motivo.
 */
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@/testes/tela";
import { hojeLocal } from "@/lib/datas";
import type { LiberacaoDaOrdem } from "@/types/os";

// O "banco": a OS e as liberações vivem aqui, e só as funções mockadas mexem.
const banco = vi.hoisted(() => ({
  ordem: null as unknown as Record<string, unknown>,
  liberacoes: [] as unknown[],
}));
const pedirLiberacao = vi.fn();
const concluirOrdem = vi.fn();
const liberarConferencia = vi.fn();
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: async () => [{ ...banco.ordem }],
  listarLiberacoes: async (ids: string[]) => {
    const mapa = new Map<string, unknown[]>();
    for (const l of banco.liberacoes as { ordem_id: string }[]) {
      if (!ids.includes(l.ordem_id)) continue;
      mapa.set(l.ordem_id, [...(mapa.get(l.ordem_id) ?? []), l]);
    }
    return mapa;
  },
  pedirLiberacao: (...a: unknown[]) => pedirLiberacao(...a),
  concluirOrdem: (...a: unknown[]) => concluirOrdem(...a),
  liberarConferencia: (...a: unknown[]) => liberarConferencia(...a),
  adicionarItensOrdem: vi.fn(),
  atualizarOrdem: vi.fn(),
  criarOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  faturarOrdem: vi.fn(),
  registrarVendaBalcao: vi.fn(),
  VendaSemFaturamentoError: class extends Error {},
  OrdemMudouError: class extends Error {},
}));
vi.mock("@/lib/supabase", () => ({ supabase: {}, aoMudarARede: () => () => {} }));
vi.mock("@/lib/clientes", () => ({
  listarClientesParaEscolha: async () => [
    {
      id: "c1", nome: "Maria", telefone: null,
      veiculos: [{ id: "v1", placa: "ABC1D23", marca: "VW", modelo: "Gol" }],
    },
  ],
  cadastrarClienteRapido: vi.fn(),
  cadastrarVeiculoRapido: vi.fn(),
}));
vi.mock("@/lib/pecas", () => ({ listarPecasJanela: async () => [], listarPecas: async () => [] }));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens: async () => new Map() }));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/funcionarios", () => ({ listarFuncionariosPublico: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({
  listarJurosParcelas: async () => [],
  buscarTextoGarantia: async () => "",
  buscarConfiguracaoAtendimento: async () => ({ garantia_servico_dias: 90 }),
  buscarConfiguracaoFiscal: async () => null,
  buscarConfiguracaoPix: async () => null,
  buscarLinkAvaliacao: async () => null,
}));
vi.mock("@/lib/notasFiscais", () => ({ listarArquivosDasOrdens: async () => [] }));
vi.mock("@/lib/avisoDaOrdem", () => ({ quandoAvisouCarroPronto: async () => null }));
vi.mock("@/lib/estoque", () => ({ listarSaldos: async () => new Map() }));
vi.mock("@/lib/whatsapp", () => ({ abrirConversaWhatsapp: vi.fn() }));
vi.mock("@/lib/modelosWhatsapp", () => ({
  listarModelosWhatsapp: async () => ({}),
  textoDoModelo: () => "",
  registrarMensagemAberta: vi.fn(),
}));
const avisar = vi.fn();
vi.mock("@/lib/avisoQueSome", () => ({ avisar: (texto: string) => avisar(texto) }));
// Quem opera: "ordens_servico" e, quase sempre, "Faturar e receber"; não é admin (um teste troca).
const quem = vi.hoisted(() => ({ admin: false }));
let finas: string[] = ["os_faturar"];
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    operador: { id: "op", admin: quem.admin, permissoes: ["ordens_servico"], permissoes_finas: finas },
    lojaAtual: { id: "loja-a", nome: "Loja Centro" },
  }),
}));

const { OrdensServicoPage } = await import("./OrdensServicoPage");

beforeEach(() => {
  localStorage.clear();
  finas = ["os_faturar"];
  avisar.mockReset();
  quem.admin = false;
  liberarConferencia.mockReset();
  pedirLiberacao.mockReset().mockImplementation(async () => {
    banco.ordem.liberacao_pedida_em = "2026-12-01T10:00:00.000Z";
    return "gravada";
  });
  concluirOrdem.mockReset().mockImplementation(async (ordemId: string) => {
    const liberada = (banco.liberacoes as LiberacaoDaOrdem[]).some(
      (l) => l.ordem_id === ordemId && l.regra === "km_faltando",
    );
    if (!liberada) throw { code: "SK108", message: "trava_conferencia:km_faltando" };
    banco.ordem.status = "concluida";
  });
  banco.liberacoes = [];
  banco.ordem = {
    id: "os1", numero: 77, tipo: "os", loja_id: "loja-a", cliente_id: "c1", veiculo_id: "v1",
    cliente: { nome: "Maria" }, veiculo: { placa: "ABC1D23" },
    data_abertura: `${hojeLocal()}T15:00:00.000Z`,
    status: "em_andamento", km_entrada: null, parcelas: 1,
    // A chave existe (nula): é o sinal de banco com a trava.
    liberacao_pedida_em: null,
    itens: [
      { id: "i1", tipo: "servico", descricao: "Alinhamento", quantidade: 1, preco_unitario: 200, desconto: 0 },
    ],
  } as unknown as Record<string, unknown>;
});

describe("OrdensServicoPage — pedir e receber a liberação, ponta a ponta (#1108)", () => {
  it("sem km: pede, o admin libera noutro computador, ela encerra e a lista mostra 'liberada'", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <OrdensServicoPage />
      </MemoryRouter>,
    );

    // 1. Abre a OS pela linha da lista.
    await user.click(await screen.findByText("Maria"));

    // 2. "Encerrar e receber": a lista trava, com "Pedir liberação" e sem "Liberar mesmo assim".
    await user.click(await screen.findByRole("button", { name: "Encerrar e receber" }));
    const janela = await screen.findByRole("dialog", { name: "Conferir antes de encerrar" });
    expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
    expect(within(janela).queryByText("Liberar mesmo assim")).toBeNull();
    const pedir = await within(janela).findByRole("button", { name: "Pedir liberação" });

    // 3. Pede: "Pedido enviado", e o banco guardou o pedido.
    await user.click(pedir);
    expect(await within(janela).findByText(/Pedido enviado/)).toBeInTheDocument();
    expect(pedirLiberacao).toHaveBeenCalledWith("os1", "op");
    expect(banco.ordem.liberacao_pedida_em).not.toBeNull();
    expect(concluirOrdem).not.toHaveBeenCalled();

    // 4. Noutro computador, o admin libera.
    banco.liberacoes.push({
      id: "l1", ordem_id: "os1", regra: "km_faltando", motivo: "odômetro quebrado",
      operador_id: "op-admin", operador_nome: "Ana", criado_em: "2026-12-02T10:00:00.000Z",
    } satisfies LiberacaoDaOrdem);

    // 5. "Conferir de novo": o botão liga, e o "Salvar e continuar" encerra.
    await user.click(within(janela).getByRole("button", { name: "Conferir de novo" }));
    const salvar = within(janela).getByRole("button", { name: "Salvar e continuar" });
    await waitFor(() => expect(salvar).toBeEnabled());
    await user.click(salvar);
    await waitFor(() => expect(concluirOrdem).toHaveBeenCalledWith("os1", "op"));
    // A OS segue pro receber: a janela do Faturar abre por cima dela.
    expect(await screen.findByRole("dialog", { name: "Faturar OS 77" })).toBeInTheDocument();
    expect(banco.ordem.status).toBe("concluida");

    // 6. Volta pra lista: fecha o Faturar e a OS.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Faturar OS 77" })).toBeNull());
    await user.click((await screen.findAllByRole("button", { name: "Voltar" }))[0]);
    const linha = (await screen.findByText("Maria")).closest("li") as HTMLElement;
    // #1387, cenário 8: encerrar já recarrega a lista; ela mostra "Concluída" sem sair da página.
    expect(within(linha).getByText("Concluída")).toBeInTheDocument();
    expect(within(linha).getByText("liberada")).toBeInTheDocument();
    expect(within(linha).getByText(/KM de entrada: odômetro quebrado \(por Ana\)/)).toBeInTheDocument();
  });

  it("sem \"Faturar e receber\" (#1321): encerra a OS, não abre o Faturar e diz quem termina", async () => {
    finas = [];
    banco.liberacoes.push({
      id: "l1", ordem_id: "os1", regra: "km_faltando", motivo: "odômetro quebrado",
      operador_id: "op-admin", operador_nome: "Ana", criado_em: "2026-12-02T10:00:00.000Z",
    } satisfies LiberacaoDaOrdem);
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <OrdensServicoPage />
      </MemoryRouter>,
    );
    await user.click(await screen.findByText("Maria"));
    await user.click(await screen.findByRole("button", { name: "Encerrar e receber" }));
    const janela = await screen.findByRole("dialog", { name: "Conferir antes de encerrar" });
    const salvar = within(janela).getByRole("button", { name: "Salvar e continuar" });
    await waitFor(() => expect(salvar).toBeEnabled());
    await user.click(salvar);
    await waitFor(() => expect(concluirOrdem).toHaveBeenCalledWith("os1", "op"));
    await waitFor(() =>
      expect(avisar).toHaveBeenCalledWith('OS 77 encerrada. Quem tem "Faturar e receber" termina o recebimento.'),
    );
    expect(screen.queryByRole("dialog", { name: "Faturar OS 77" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Receber R\$/ })).toBeNull();
  });
});

describe("OS concluída que ganhou item sem preço (#1322): dá pra liberar no passo Receber", () => {
  it("o passo oferece 'Conferir e liberar', e liberada ela segue pro recebimento sem concluir de novo", async () => {
    quem.admin = true;
    const cortesia = { id: "i2", tipo: "servico", descricao: "Calibragem", quantidade: 1, preco_unitario: 0, desconto: 0 };
    const antigo = { id: "i3", tipo: "servico", descricao: "Rodízio", quantidade: 1, preco_unitario: 0, desconto: 0 };
    Object.assign(banco.ordem, {
      status: "concluida",
      km_entrada: 100,
      itens: [...(banco.ordem.itens as unknown[]), antigo, cortesia],
    });
    // A liberação de antes só cobre o "Rodízio": a "Calibragem" entrou depois.
    banco.liberacoes = [
      {
        id: "l1", ordem_id: "os1", regra: "item_zerado", motivo: "cortesia", operador_id: "op",
        operador_nome: null, criado_em: "2026-12-01T09:00:00.000Z",
        cobre: { i3: { q: 1, b: 0, t: "servico", d: "Rodízio", p: null } },
      },
    ];
    liberarConferencia.mockImplementation(async () => {
      (banco.liberacoes[0] as { cobre: Record<string, unknown> }).cobre.i2 = {
        q: 1, b: 0, t: "servico", d: "Calibragem", p: null,
      };
      return "gravada";
    });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <OrdensServicoPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByText("Maria"));
    await user.click(await screen.findByRole("button", { name: "Conferir e liberar" }));
    const janela = await screen.findByRole("dialog", { name: "Conferir antes de receber" });
    // Só a que ficou de fora precisa de liberação.
    expect(await within(janela).findByText(/"Calibragem" está por/)).toBeInTheDocument();
    expect(within(janela).queryByText(/"Rodízio" está por/)).toBeNull();
    expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();

    await user.click(within(janela).getByText("Liberar mesmo assim"));
    await user.click(within(janela).getByRole("button", { name: "cortesia" }));
    await user.click(within(janela).getByRole("button", { name: /^Liberar$/ }));
    await waitFor(() =>
      expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeEnabled(),
    );
    await user.click(within(janela).getByRole("button", { name: "Salvar e continuar" }));

    expect(concluirOrdem).not.toHaveBeenCalled();
    // A janela de receber abre.
    expect(await screen.findByRole("dialog", { name: /Faturar|Receber|Pagamento/ })).toBeInTheDocument();
  });

  it("peça sem cadastro a R$ 0,00: 'Conferir o preço', sem jeito de liberar nem pra administrador", async () => {
    quem.admin = true;
    const peca = { id: "i4", tipo: "peca", peca_id: null, descricao: "Peça da oficina", quantidade: 1, preco_unitario: 0, desconto: 0 };
    Object.assign(banco.ordem, {
      status: "concluida",
      km_entrada: 100,
      itens: [...(banco.ordem.itens as unknown[]), peca],
    });
    // Liberação antiga, sem a cobertura (banco de antes): também não vale pra ela.
    banco.liberacoes = [
      {
        id: "l1", ordem_id: "os1", regra: "item_zerado", motivo: "cortesia", operador_id: "op",
        operador_nome: null, criado_em: "2026-12-01T09:00:00.000Z",
      },
    ];
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <OrdensServicoPage />
      </MemoryRouter>,
    );
    await user.click(await screen.findByText("Maria"));
    await user.click(await screen.findByRole("button", { name: "Conferir o preço" }));
    const janela = await screen.findByRole("dialog", { name: "Conferir antes de receber" });
    expect(await within(janela).findByText(/"Peça da oficina" não tem cadastro nem preço/)).toBeInTheDocument();
    expect(within(janela).queryByText("Liberar mesmo assim")).toBeNull();
    expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
    expect(liberarConferencia).not.toHaveBeenCalled();
  });
});

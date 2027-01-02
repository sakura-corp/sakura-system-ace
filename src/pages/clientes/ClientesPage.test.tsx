// @vitest-environment jsdom
/**
 * Teste de TELA do filtro "clientes que sumiram" (FN-11, tarefa #455).
 *
 * As contas (última visita, total gasto, quem conta como sumido) estão em
 * schemas/clientesSumidos.test.ts. O que só a tela prova é a costura: que o
 * filtro mostra quem a conta diz, na ordem de quem mais gastou; que o total
 * some pra quem não pode ver valores; e que o botão abre o WhatsApp com a
 * mensagem certa e registra a abertura, como os outros botões.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { renderizar, screen, userEvent, within } from "@/testes/tela";
import type { Cliente } from "@/types/cliente";
import type { Operador } from "@/types/operador";
import type { OrdemDoCliente } from "@/schemas/clientesSumidos";

// Os testes do #969 trocam o scrollIntoView (o jsdom não tem) por um espião;
// no fim de cada um, volta o que era.
const scrollIntoViewOriginal = Element.prototype.scrollIntoView;
afterEach(() => {
  Element.prototype.scrollIntoView = scrollIntoViewOriginal;
});

const listarClientes = vi.fn();
const buscarCliente = vi.fn();
const atualizarCliente = vi.fn();
const listarClientesPagina = vi.fn();
const excluirCliente = vi.fn();
const listarOrdensFaturadasDosClientes = vi.fn();
const listarModelosWhatsapp = vi.fn();
const ultimasMensagensPorReferencia = vi.fn();
const registrarMensagemAberta = vi.fn();
const abrirConversaWhatsapp = vi.fn();
const listarOrdensParaRetornos = vi.fn();
const listarServicosComIntervalo = vi.fn();
const listarDonosDosVeiculos = vi.fn();

vi.mock("@/lib/clientes", () => ({
  COLUNAS_DA_LISTA_DE_CLIENTES: ["nome", "cidade"],
  listarClientes: () => listarClientes(),
  buscarCliente: (...a: unknown[]) => buscarCliente(...a),
  listarClientesPagina: (...a: unknown[]) => listarClientesPagina(...a),
  criarCliente: vi.fn(),
  atualizarCliente: (...a: unknown[]) => atualizarCliente(...a),
  excluirCliente: (...a: unknown[]) => excluirCliente(...a),
}));
vi.mock("@/lib/clientesSumidos", () => ({
  listarOrdensFaturadasDosClientes: () => listarOrdensFaturadasDosClientes(),
}));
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
vi.mock("@/lib/whatsapp", () => ({
  abrirConversaWhatsapp: (...a: unknown[]) => abrirConversaWhatsapp(...a),
}));
const listarLotesImportacao = vi.fn();
const desfazerImportacao = vi.fn();
vi.mock("@/lib/importacaoClientes", () => ({
  carregarCadastroParaConferir: vi.fn(),
  importarClientes: vi.fn(),
  listarLotesImportacao: () => listarLotesImportacao(),
  desfazerImportacao: (...a: unknown[]) => desfazerImportacao(...a),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
// A rede de mentira (#1017): o teste liga e desliga o "sem conexão".
const conexao = vi.hoisted(() => ({ semConexao: false }));
vi.mock("@/hooks/useConexao", () => ({ useConexao: () => ({ semConexao: conexao.semConexao }) }));

const LOJA_A = { id: "loja-a", nome: "Loja Centro", cidade: null, uf: null, ativo: true, criado_em: "" };
const LOJA_B = { id: "loja-b", nome: "Loja Vila", cidade: null, uf: null, ativo: true, criado_em: "" };
let operador: Partial<Operador> = { id: "op", admin: true, permissoes: [] };
let lojaAtual = LOJA_A;
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual, lojasDisponiveis: [LOJA_A, LOJA_B] }),
}));

const { ClientesPage } = await import("./ClientesPage");

function diaHa(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  d.setHours(15, 0, 0, 0);
  return d.toISOString();
}

function cliente(id: string, nome: string, telefone: string | null): Cliente {
  return {
    id,
    nome,
    tipo_pessoa: "fisica",
    cpf_cnpj: null,
    telefone,
    email: null,
    cep: null,
    rua: null,
    numero: null,
    bairro: null,
    cidade: null,
    uf: null,
    codigo_municipio: null,
    data_nascimento: null,
    nao_avisar: false,
    criado_em: "",
    veiculos: [],
  } as Cliente;
}

function ordem(
  id: string,
  clienteId: string,
  diasAtras: number,
  valor: number,
  servico: string,
): OrdemDoCliente {
  return {
    id,
    cliente_id: clienteId,
    status: "faturada",
    data_abertura: diaHa(diasAtras),
    data_fechamento: diaHa(diasAtras),
    veiculo: { placa: "ABC-1D23", marca: "Fiat", modelo: "Uno" },
    itens: [{ tipo: "servico", descricao: servico, quantidade: 1, preco_unitario: valor, desconto: 0 }],
  };
}

interface PedidoDaPagina {
  de: number;
  ate: number;
  ordem: { coluna: "nome" | "cidade"; crescente: boolean };
  busca: string;
}

/**
 * O banco de mentira da lista por página: ordena e corta a tabela INTEIRA,
 * como o Postgres faria. O que o teste prova é que a tela mostra o que ele
 * devolveu, na ordem dele.
 */
function bancoComOsClientes(todos: Cliente[]) {
  return async ({ de, ate, ordem: o, busca }: PedidoDaPagina) => {
    const achados = todos.filter((c) => c.nome.toLowerCase().includes(busca.toLowerCase()));
    const ordenados = [...achados].sort(
      (a, b) => (a[o.coluna] ?? "").localeCompare(b[o.coluna] ?? "") * (o.crescente ? 1 : -1),
    );
    return { linhas: ordenados.slice(de, ate + 1), total: achados.length };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  conexao.semConexao = false;
  operador = { id: "op", admin: true, permissoes: [] };
  lojaAtual = LOJA_A;
  const quatro = [
    cliente("c1", "Cliente Pouco", "(16) 99000-0001"),
    cliente("c2", "Cliente Muito", "(16) 99000-0002"),
    cliente("c3", "Cliente Sempre", "(16) 99000-0003"),
    cliente("c4", "Cliente Novo", "(16) 99000-0004"),
  ];
  listarClientes.mockResolvedValue(quatro);
  listarClientesPagina.mockImplementation(bancoComOsClientes(quatro));
  listarOrdensFaturadasDosClientes.mockResolvedValue([
    ordem("o1", "c1", 300, 80, "Alinhamento"),
    ordem("o2", "c2", 250, 900, "Troca de pneus"),
    ordem("o3", "c3", 10, 5000, "Suspensão"),
  ]);
  listarOrdensParaRetornos.mockResolvedValue([]);
  listarServicosComIntervalo.mockResolvedValue([]);
  listarDonosDosVeiculos.mockResolvedValue(new Map());
  listarModelosWhatsapp.mockResolvedValue({});
  ultimasMensagensPorReferencia.mockResolvedValue(new Map());
  registrarMensagemAberta.mockResolvedValue(undefined);
  abrirConversaWhatsapp.mockResolvedValue(undefined);
});

async function ligarFiltro() {
  const tela = renderizar(<ClientesPage />);
  await screen.findByText("Cliente Pouco");
  await tela.user.click(screen.getByRole("button", { name: "Sumiram" }));
  await screen.findByRole("columnheader", { name: "Última visita" });
  return tela;
}

function nomesDasLinhas(): string[] {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((linha) => within(linha).getAllByRole("cell")[0].textContent ?? "");
}

describe("ClientesPage — clientes que sumiram", () => {
  it("mostra só quem não vem há mais de 6 meses, de quem mais gastou pra quem menos", async () => {
    await ligarFiltro();
    // c3 veio há 10 dias; c4 nunca veio: nenhum dos dois "sumiu".
    expect(nomesDasLinhas()).toEqual(["Cliente Muito", "Cliente Pouco"]);
    expect(screen.getByRole("spinbutton", { name: /meses/i })).toHaveValue(6);
    expect(screen.getByText("Troca de pneus")).toBeInTheDocument();
    expect(screen.getByText(/R\$\s*900,00/)).toBeInTheDocument();
  });

  it("o total gasto some pra quem não pode ver valores", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    await ligarFiltro();
    expect(nomesDasLinhas()).toEqual(["Cliente Muito", "Cliente Pouco"]);
    expect(screen.queryByRole("columnheader", { name: /total gasto/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
  });

  it("quem tem Relações vê o total", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes", "relatorios"] };
    await ligarFiltro();
    expect(screen.getByRole("columnheader", { name: /total gasto/i })).toBeInTheDocument();
  });

  it("o botão abre o WhatsApp com a mensagem montada e registra a abertura", async () => {
    const { user } = await ligarFiltro();
    const linha = screen.getByText("Cliente Muito").closest("tr")!;
    await user.click(within(linha).getByRole("button", { name: /^chamar$/i }));

    expect(abrirConversaWhatsapp).toHaveBeenCalledWith(
      "(16) 99000-0002",
      "Oi Cliente Muito, tudo bem? Aqui é da Loja Centro.\n" +
        "Faz um tempinho que você não passa por aqui. Que tal dar uma olhada no Fiat Uno? " +
        "É só responder que a gente marca um horário.",
    );
    expect(registrarMensagemAberta).toHaveBeenCalledWith(
      "loja-a",
      "cliente_sumido",
      "c2",
      "(16) 99000-0002",
      "op",
    );
  });

  it("usa o texto que a loja editou em Configurações", async () => {
    listarModelosWhatsapp.mockResolvedValue({ cliente_sumido: "Volta, {cliente}! ({veiculo})" });
    const { user } = await ligarFiltro();
    const linha = screen.getByText("Cliente Pouco").closest("tr")!;
    await user.click(within(linha).getByRole("button", { name: /^chamar$/i }));
    expect(abrirConversaWhatsapp).toHaveBeenCalledWith("(16) 99000-0001", "Volta, Cliente Pouco! (Fiat Uno)");
  });

  it("mudar os meses muda quem aparece", async () => {
    const { user } = await ligarFiltro();
    const meses = screen.getByRole("spinbutton", { name: /meses/i });
    await user.clear(meses);
    await user.type(meses, "9");
    // Só o c1 (300 dias) passou de 9 meses.
    expect(nomesDasLinhas()).toEqual(["Cliente Pouco"]);
  });
});

describe("ClientesPage — trocar de loja com o filtro ligado", () => {
  it("passa a usar o texto e os 'chamado em' da loja nova", async () => {
    listarModelosWhatsapp.mockImplementation(async (lojaId: string) =>
      lojaId === "loja-b" ? { cliente_sumido: "Da Vila: {cliente}" } : { cliente_sumido: "Do Centro: {cliente}" },
    );
    ultimasMensagensPorReferencia.mockImplementation(async (lojaId: string) =>
      lojaId === "loja-a" ? new Map([["c2", "2026-10-01T15:00:00.000Z"]]) : new Map(),
    );
    const { user, rerender } = await ligarFiltro();
    expect(await screen.findByText(/chamado em/)).toBeInTheDocument();

    lojaAtual = LOJA_B;
    rerender(<ClientesPage />);
    // Os "chamado em" são de cada loja: os da Centro somem na Vila.
    await vi.waitFor(() => expect(screen.queryByText(/chamado em/)).not.toBeInTheDocument());

    const linha = screen.getByText("Cliente Muito").closest("tr")!;
    await user.click(within(linha).getByRole("button", { name: /^chamar$/i }));
    expect(abrirConversaWhatsapp).toHaveBeenCalledWith("(16) 99000-0002", "Da Vila: Cliente Muito");
    expect(registrarMensagemAberta).toHaveBeenCalledWith("loja-b", "cliente_sumido", "c2", "(16) 99000-0002", "op");
  });
});

/**
 * #969: abrir o formulário (canetinha ou "+ Novo cliente") rola a tela até ele
 * e põe o cursor no primeiro campo. Antes, com a lista rolada, o formulário
 * abria fora da vista e parecia que o clique não tinha feito nada.
 */
describe("ClientesPage — abrir o cadastro (#969, #1097)", () => {
  it("a canetinha abre a edição em página própria, com o cursor no Nome", async () => {
    const { user } = renderizar(<ClientesPage />);
    const linha = (await screen.findByText("Cliente Pouco")).closest("li")!;
    await user.click(within(linha).getByRole("button", { name: /ações/i }));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));

    expect(await screen.findByRole("heading", { name: "Editar cliente" })).toBeInTheDocument();
    // O cursor vai pro Nome (onde se digita), não pro "Pessoa física" que vem
    // antes dele: digitando ali, nada seria escrito.
    expect(document.activeElement).toBe(screen.getByDisplayValue("Cliente Pouco"));
  });

  it('o "Novo cliente" põe o cursor num campo de texto do formulário', async () => {
    const { user, container } = renderizar(<ClientesPage />);
    await screen.findByText("Cliente Pouco");
    await user.click(screen.getByRole("button", { name: "Novo cliente" }));

    const formulario = container.querySelector("form")!;
    const foco = document.activeElement as HTMLInputElement;
    expect(formulario.contains(foco)).toBe(true);
    expect(foco.tagName).toBe("INPUT");
    expect(foco.type).toBe("text");
  });

  it("editar outro cliente depois de voltar abre o outro, com os dados dele", async () => {
    // O formulário tem key: sem ela, defaultValues só valem na montagem e salvar
    // gravava o cliente A por cima do B (#969).
    const { user } = renderizar(<ClientesPage />);
    let linha = (await screen.findByText("Cliente Pouco")).closest("li")!;
    await user.click(within(linha).getByRole("button", { name: /ações/i }));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));
    await user.click(await screen.findByRole("button", { name: "Cancelar" }));

    linha = (await screen.findByText("Cliente Muito")).closest("li")!;
    await user.click(within(linha).getByRole("button", { name: /ações/i }));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));

    expect(await screen.findByDisplayValue("Cliente Muito")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Cliente Pouco")).toBeNull();
  });
});

/**
 * A lista "Retornos" (FN-06, #381). As contas estão em schemas/retornos.test.ts;
 * aqui só a costura: a linha aparece, "não avisar" some, o WhatsApp abre com
 * o texto do modelo e registra a abertura.
 */
describe("ClientesPage — retornos (#381)", () => {
  const OLEO = { id: "oleo", descricao: "Troca de óleo", intervalo_dias: 180, intervalo_km: null };

  function osComOleo(id: string, clienteId: string, veiculoId: string, placa: string, diasAtras: number) {
    return {
      id,
      numero: 1,
      loja_id: "loja-a",
      cliente_id: clienteId,
      status: "faturada",
      km_entrada: null,
      data_abertura: diaHa(diasAtras),
      data_fechamento: diaHa(diasAtras),
      veiculo_id: veiculoId,
      veiculo: { placa, marca: "Fiat", modelo: "Uno" },
      itens: [
        {
          id: `i-${id}`,
          tipo: "servico",
          peca_id: null,
          servico_id: "oleo",
          descricao: "Troca de óleo",
          quantidade: 1,
          preco_unitario: 100,
          desconto: 0,
          peca: null,
        },
      ],
    };
  }

  beforeEach(() => {
    listarServicosComIntervalo.mockResolvedValue([OLEO]);
    listarOrdensParaRetornos.mockResolvedValue([
      // 200 dias atrás + 180 = venceu há 20 dias.
      osComOleo("r1", "c1", "v1", "ABC-1D23", 200),
      // 175 dias atrás + 180 = vence em 5 dias.
      osComOleo("r2", "c2", "v2", "XYZ-9K88", 175),
      // Atrasado, mas o cliente pediu pra não ser avisado.
      osComOleo("r3", "c3", "v3", "NAO-0A00", 400),
    ]);
    listarClientes.mockResolvedValue([
      cliente("c1", "Cliente Pouco", "(16) 99000-0001"),
      cliente("c2", "Cliente Muito", null),
      { ...cliente("c3", "Cliente Calado", "(16) 99000-0003"), nao_avisar: true },
    ]);
  });

  async function abrirRetornos() {
    const tela = renderizar(<ClientesPage />);
    await screen.findByText("Cliente Pouco");
    await tela.user.click(screen.getByRole("button", { name: "Retornos" }));
    await screen.findByRole("heading", { name: /atrasados/i });
    return tela;
  }

  it("mostra o atrasado e o da semana, com a placa, o serviço e quando vence", async () => {
    await abrirRetornos();
    const linhaAtrasada = screen.getByText("Cliente Pouco").closest("tr")!;
    expect(within(linhaAtrasada).getByRole("button", { name: "ABC-1D23" })).toBeInTheDocument();
    expect(within(linhaAtrasada).getByText("Troca de óleo")).toBeInTheDocument();
    expect(within(linhaAtrasada).getByText("20 dias de atraso")).toBeInTheDocument();
    const linhaDaSemana = screen.getByText("Cliente Muito").closest("tr")!;
    expect(within(linhaDaSemana).getByText("vence em 5 dias")).toBeInTheDocument();
  });

  it("cada loja só vê os retornos dos serviços feitos nela (decisão da dona, 16/11)", async () => {
    listarOrdensParaRetornos.mockResolvedValue([
      osComOleo("r1", "c1", "v1", "ABC-1D23", 200),
      { ...osComOleo("r2", "c2", "v2", "XYZ-9K88", 200), loja_id: "loja-b" },
    ]);
    await abrirRetornos();
    expect(screen.getByRole("button", { name: "ABC-1D23" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "XYZ-9K88" })).not.toBeInTheDocument();
  });

  it("quem pediu pra não receber lembrete não aparece", async () => {
    await abrirRetornos();
    expect(screen.queryByText("Cliente Calado")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "NAO-0A00" })).not.toBeInTheDocument();
  });

  it("o botão abre o WhatsApp com o texto do modelo e registra a abertura", async () => {
    const { user } = await abrirRetornos();
    const linha = screen.getByText("Cliente Pouco").closest("tr")!;
    await user.click(within(linha).getByRole("button", { name: /^avisar$/i }));
    expect(abrirConversaWhatsapp).toHaveBeenCalledWith(
      "(16) 99000-0001",
      "Oi Cliente Pouco, tudo bem? Aqui é da Loja Centro. " +
        "Pelo nosso controle, já está na hora de fazer Troca de óleo no Fiat Uno (ABC-1D23). " +
        "Quer que a gente marque um horário? É só responder aqui.",
    );
    expect(registrarMensagemAberta).toHaveBeenCalledWith("loja-a", "retorno", "v1:oleo", "(16) 99000-0001", "op");
  });

  it("sem telefone, o botão fica desligado e explica por quê", async () => {
    await abrirRetornos();
    const linha = screen.getByText("Cliente Muito").closest("tr")!;
    const botao = within(linha).getByRole("button", { name: /sem telefone/i });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAttribute("title", expect.stringMatching(/sem telefone/i));
  });

  it("lista vazia explica que só entra serviço com intervalo no cadastro", async () => {
    listarOrdensParaRetornos.mockResolvedValue([]);
    const tela = renderizar(<ClientesPage />);
    await screen.findByText("Cliente Pouco");
    await tela.user.click(screen.getByRole("button", { name: "Retornos" }));
    expect(await screen.findByText(/cadastro de Serviços/)).toBeInTheDocument();
  });

  it("erro ao carregar aparece na tela", async () => {
    listarOrdensParaRetornos.mockRejectedValue(new Error("falhou a rede"));
    const tela = renderizar(<ClientesPage />);
    await screen.findByText("Cliente Pouco");
    await tela.user.click(screen.getByRole("button", { name: "Retornos" }));
    expect(await screen.findByText(/falhou a rede/)).toBeInTheDocument();
  });

  it("carro passado pra outro cliente: a linha vai pro dono atual", async () => {
    // O v1 (ABC-1D23) foi da Cliente Pouco na OS, mas hoje é da Cliente Muito no cadastro.
    listarDonosDosVeiculos.mockResolvedValue(new Map([["v1", "c2"]]));
    await abrirRetornos();
    const linha = screen.getByRole("button", { name: "ABC-1D23" }).closest("tr")!;
    expect(within(linha).getByText("Cliente Muito")).toBeInTheDocument();
    expect(within(linha).queryByText("Cliente Pouco")).not.toBeInTheDocument();
  });

  it("atrasado há mais de 12 meses fica escondido até marcar \"Mostrar os mais antigos\"", async () => {
    listarOrdensParaRetornos.mockResolvedValue([
      osComOleo("r1", "c1", "v1", "ABC-1D23", 200),
      // 600 dias atrás + 180 = 420 dias de atraso.
      osComOleo("r4", "c2", "v4", "VEL-4H00", 600),
    ]);
    const { user } = await abrirRetornos();
    expect(screen.queryByRole("button", { name: "VEL-4H00" })).not.toBeInTheDocument();
    const caixa = screen.getByRole("checkbox", { name: /mostrar os mais antigos/i });
    expect(caixa).toHaveAccessibleName(/1 escondido/);
    await user.click(caixa);
    expect(await screen.findByRole("button", { name: "VEL-4H00" })).toBeInTheDocument();
    expect(screen.getByText("420 dias de atraso")).toBeInTheDocument();
  });

  it("mostra quando o aviso foi aberto pela última vez", async () => {
    ultimasMensagensPorReferencia.mockResolvedValue(new Map([["v1:oleo", diaHa(2)]]));
    await abrirRetornos();
    expect(await screen.findByText(/avisado em/)).toBeInTheDocument();
  });
});

// O cartão "Clientes pra chamar" do Início (#1473) manda pra cá já na lista certa.
describe("ClientesPage — aberta pelo cartão do Início (#1473)", () => {
  function LocalDaRota() {
    return <p data-testid="state">{JSON.stringify(useLocation().state)}</p>;
  }
  function abrirCom(state: unknown) {
    render(
      <MemoryRouter initialEntries={[{ pathname: "/clientes", state }]}>
        <ClientesPage />
        <LocalDaRota />
      </MemoryRouter>,
    );
  }
  const ligado = (nome: string) => screen.getByRole("button", { name: nome }).getAttribute("aria-pressed");

  it.each([
    ["retornos", "Retornos"],
    ["sumiram", "Sumiram"],
  ])("verClientes %s abre em %s, e o pedido é limpo", async (pedido, botao) => {
    listarOrdensParaRetornos.mockResolvedValue([]);
    listarServicosComIntervalo.mockResolvedValue([]);
    listarDonosDosVeiculos.mockResolvedValue(new Map());
    abrirCom({ verClientes: pedido });
    await vi.waitFor(() => expect(ligado(botao)).toBe("true"));
    expect(screen.getByTestId("state").textContent).toBe("null");
  });

  it("com a lista principal em erro, ainda dá pra voltar pra Todos", async () => {
    listarClientesPagina.mockRejectedValue(new Error("caiu"));
    listarOrdensParaRetornos.mockResolvedValue([]);
    listarServicosComIntervalo.mockResolvedValue([]);
    listarDonosDosVeiculos.mockResolvedValue(new Map());
    abrirCom({ verClientes: "retornos" });
    await vi.waitFor(() => expect(ligado("Retornos")).toBe("true"));
    expect(screen.getByRole("button", { name: "Todos" })).toBeTruthy();
  });

  it("sem pedido, abre na lista de sempre", async () => {
    abrirCom(null);
    await vi.waitFor(() => expect(ligado("Todos")).toBe("true"));
    expect(listarOrdensFaturadasDosClientes).not.toHaveBeenCalled();
    expect(listarOrdensParaRetornos).not.toHaveBeenCalled();
  });
});

describe("importar planilha (#457)", () => {
  it("só o administrador vê o botão", async () => {
    operador = { id: "op", admin: false, permissoes: ["clientes"] };
    renderizar(<ClientesPage />);
    await screen.findByText("Cliente Pouco");
    expect(screen.queryByRole("button", { name: "Importar planilha" })).not.toBeInTheDocument();
  });

  it("o botão abre a importação e, ao desfazer, a lista de clientes recarrega", async () => {
    listarLotesImportacao.mockResolvedValue([
      { id: "l1", tipo: "clientes", nome_arquivo: "a.csv", operador_id: "op", criado_em: "2026-11-05T15:30:00-03:00",
        total_linhas: 1, clientes_criados: 1, veiculos_criados: 0, desfeito_em: null, desfeito_por: null },
    ]);
    desfazerImportacao.mockResolvedValue({ veiculos_apagados: 0, clientes_apagados: 1, mantidos: [] });
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Cliente Pouco");
    // A lista principal vem por página desde a #373: recarregar é pedir a página de novo.
    const vezes = listarClientesPagina.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Importar planilha" }));
    await user.click(await screen.findByRole("button", { name: "Desfazer" }));
    await user.click(screen.getByRole("button", { name: "Sim, desfazer" }));
    await screen.findByText(/Desfeito: a.csv/);
    await vi.waitFor(() => expect(listarClientesPagina.mock.calls.length).toBe(vezes + 1));
  });
});

describe("ClientesPage — a lista por página (#373)", () => {
  // 120 clientes, cadastrados fora da ordem do alfabeto: "Teste 000" … "Teste 119".
  const CENTO_E_VINTE = Array.from({ length: 120 }, (_, i) => {
    const n = String((i * 37) % 120).padStart(3, "0");
    return cliente(`id-${n}`, `Teste ${n}`, null);
  });

  function nomesDaLista(): string[] {
    return within(screen.getByRole("list", { name: "Clientes" }))
      .getAllByRole("listitem")
      .map((linha) => within(linha).getAllByRole("button")[0].textContent ?? "");
  }

  beforeEach(() => {
    listarClientesPagina.mockImplementation(bancoComOsClientes(CENTO_E_VINTE));
  });

  it("mostra 50 por vez, e embaixo de quantos", async () => {
    renderizar(<ClientesPage />);
    await screen.findByText("Teste 000");
    expect(nomesDaLista()).toHaveLength(50);
    expect(screen.getByText("Mostrando 1 a 50 de 120")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    // A lista inteira não é mais baixada pra lista principal.
    expect(listarClientes).not.toHaveBeenCalled();
  });

  it("ordenar por Nome decrescente traz os últimos do alfabeto da tabela INTEIRA", async () => {
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Teste 000");

    await user.selectOptions(screen.getByRole("combobox", { name: "Ordenar" }), "nome-desc");

    await screen.findByText("Teste 119");
    const nomes = nomesDaLista();
    expect(nomes[0]).toBe("Teste 119");
    expect(nomes[49]).toBe("Teste 070");
    expect(screen.getByRole("combobox", { name: "Ordenar" })).toHaveValue("nome-desc");
    expect(listarClientesPagina).toHaveBeenLastCalledWith({
      de: 0,
      ate: 49,
      ordem: { coluna: "nome", crescente: false },
      busca: "",
    });
  });

  it("Próxima e Anterior andam pelas páginas, e o número embaixo acompanha", async () => {
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Teste 000");

    await user.click(screen.getByRole("button", { name: "Próxima" }));
    await screen.findByText("Mostrando 51 a 100 de 120");
    expect(nomesDaLista()[0]).toBe("Teste 050");

    await user.click(screen.getByRole("button", { name: "Próxima" }));
    await screen.findByText("Mostrando 101 a 120 de 120");
    expect(screen.getByRole("button", { name: "Próxima" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Anterior" }));
    await screen.findByText("Mostrando 51 a 100 de 120");
  });

  it("a busca vai pro banco e acha quem está em outra página", async () => {
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Teste 000");
    expect(screen.queryByText("Teste 117")).not.toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "Buscar cliente" }), "117");

    await screen.findByText("Teste 117");
    expect(nomesDaLista()).toEqual(["Teste 117"]);
    expect(screen.getByText("Mostrando 1 a 1 de 1")).toBeInTheDocument();
    expect(listarClientesPagina).toHaveBeenLastCalledWith(
      expect.objectContaining({ de: 0, busca: "117" }),
    );
  });

  it("busca sem resultado diz que não achou, e a busca continua na tela", async () => {
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Teste 000");
    await user.type(screen.getByRole("searchbox", { name: "Buscar cliente" }), "zzz");
    await screen.findByText(/Nada encontrado com/);
    expect(screen.getByRole("searchbox", { name: "Buscar cliente" })).toHaveValue("zzz");
  });

  it("apagar uma busca que não achou nada não tira a busca da tela", async () => {
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Teste 000");
    const campo = screen.getByRole("searchbox", { name: "Buscar cliente" });
    await user.type(campo, "zzz");
    await screen.findByText(/Nada encontrado com/);

    let soltar: (() => void) | null = null;
    const banco = bancoComOsClientes(CENTO_E_VINTE);
    listarClientesPagina.mockImplementation(
      (pedido: PedidoDaPagina) =>
        new Promise((ok) => {
          soltar = () => void banco(pedido).then(ok);
        }),
    );
    await user.clear(campo);
    await vi.waitFor(() => expect(soltar).not.toBeNull());
    // A resposta ainda não chegou: a busca continua na tela, com o foco.
    expect(screen.getByRole("searchbox", { name: "Buscar cliente" })).toHaveFocus();
    soltar!();
    await screen.findByText("Teste 000");
  });

  it("excluir um cliente da página 2 recarrega a página 2", async () => {
    excluirCliente.mockResolvedValue(undefined);
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Teste 000");
    await user.click(screen.getByRole("button", { name: "Próxima" }));
    await screen.findByText("Mostrando 51 a 100 de 120");
    listarClientesPagina.mockClear();

    const linha = screen.getByText("Teste 050").closest("li")!;
    await user.click(within(linha).getByRole("button", { name: /mais ações|ações/i }));
    await user.click(screen.getByRole("menuitem", { name: /excluir cliente/i }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Excluir cliente" }));

    await vi.waitFor(() => expect(excluirCliente).toHaveBeenCalledWith("id-050"));
    await vi.waitFor(() =>
      expect(listarClientesPagina).toHaveBeenCalledWith(expect.objectContaining({ de: 50, ate: 99 })),
    );
  });

  it("sem cliente nenhum, diz que não há cadastro e esconde a busca", async () => {
    listarClientesPagina.mockResolvedValue({ linhas: [], total: 0 });
    renderizar(<ClientesPage />);
    await screen.findByText("Nenhum cliente cadastrado ainda.");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });
});


describe("ClientesPage — sem internet (#1017)", () => {
  const ERRO_DE_REDE = new TypeError("Failed to fetch");

  it("a busca falhou: mostra só o erro e o 'Tentar de novo', sem o 'Nenhum cliente cadastrado'", async () => {
    listarClientesPagina.mockRejectedValue(ERRO_DE_REDE);
    renderizar(<ClientesPage />);
    expect(await screen.findByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/conex/i);
    expect(screen.queryByText(/Nenhum cliente/)).not.toBeInTheDocument();
  });

  it("a busca deu certo e voltou vazia: mostra o 'Nenhum cliente cadastrado ainda.'", async () => {
    listarClientesPagina.mockResolvedValue({ linhas: [], total: 0 });
    renderizar(<ClientesPage />);
    expect(await screen.findByText("Nenhum cliente cadastrado ainda.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).not.toBeInTheDocument();
  });

  it("'Tentar de novo' busca de novo e mostra a lista", async () => {
    listarClientesPagina.mockRejectedValueOnce(ERRO_DE_REDE);
    const tela = renderizar(<ClientesPage />);
    await tela.user.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Cliente Pouco")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).not.toBeInTheDocument();
  });

  it("a internet voltou: a lista no erro busca de novo sozinha", async () => {
    listarClientesPagina.mockRejectedValueOnce(ERRO_DE_REDE);
    const tela = renderizar(<ClientesPage />);
    await screen.findByRole("button", { name: "Tentar de novo" });
    conexao.semConexao = true;
    tela.rerender(<ClientesPage />);
    conexao.semConexao = false;
    tela.rerender(<ClientesPage />);
    expect(await screen.findByText("Cliente Pouco")).toBeInTheDocument();
  });

  it("a internet caiu e voltou com a lista funcionando: não busca de novo", async () => {
    const tela = renderizar(<ClientesPage />);
    await screen.findByText("Cliente Pouco");
    const chamadas = listarClientesPagina.mock.calls.length;
    conexao.semConexao = true;
    tela.rerender(<ClientesPage />);
    conexao.semConexao = false;
    tela.rerender(<ClientesPage />);
    await new Promise((r) => setTimeout(r, 20));
    expect(listarClientesPagina.mock.calls.length).toBe(chamadas);
  });
});

describe("ClientesPage — a lista no molde de lista (#1097)", () => {
  function clienteCompleto(): Cliente {
    return {
      ...cliente("c9", "Cliente Completo", "(16) 99999-0000"),
      cidade: "Araraquara",
      uf: "SP",
      veiculos: [
        { id: "v1", cliente_id: "c9", placa: "ABC1D23", marca: "Fiat", modelo: "Uno" },
        { id: "v2", cliente_id: "c9", placa: "", marca: "Ford", modelo: "Ka" },
      ],
    } as Cliente;
  }

  beforeEach(() => {
    listarClientesPagina.mockImplementation(bancoComOsClientes([clienteCompleto(), cliente("c1", "Cliente Pouco", null)]));
    listarClientes.mockResolvedValue([clienteCompleto(), cliente("c1", "Cliente Pouco", null)]);
    buscarCliente.mockResolvedValue(clienteCompleto());
  });

  it("a linha mostra telefone, cidade e placa embaixo do nome", async () => {
    renderizar(<ClientesPage />);
    const nome = await screen.findByText("Cliente Completo");
    const linha = nome.closest("li")!;
    expect(linha).toHaveTextContent("(16) 99999-0000 · Araraquara/SP · ABC1D23, Ford Ka");
  });

  it('"Excluir cliente" pede confirmação com o nome e só exclui no botão da janela', async () => {
    excluirCliente.mockResolvedValue(undefined);
    const { user } = renderizar(<ClientesPage />);
    const linha = (await screen.findByText("Cliente Completo")).closest("li")!;
    await user.click(within(linha).getByRole("button", { name: /ações/i }));
    await user.click(screen.getByRole("menuitem", { name: /excluir cliente/i }));

    const janela = await screen.findByRole("dialog");
    expect(janela).toHaveTextContent("Excluir o cliente Cliente Completo?");
    expect(excluirCliente).not.toHaveBeenCalled();
    await user.click(within(janela).getByRole("button", { name: "Cancelar" }));
    expect(excluirCliente).not.toHaveBeenCalled();

    await user.click(within(linha).getByRole("button", { name: /ações/i }));
    await user.click(screen.getByRole("menuitem", { name: /excluir cliente/i }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Excluir cliente" }));
    await vi.waitFor(() => expect(excluirCliente).toHaveBeenCalledWith("c9"));
  });

  it('"Novo cliente" abre o cadastro em página própria e a lista some', async () => {
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Cliente Completo");
    await user.click(screen.getByRole("button", { name: "Novo cliente" }));

    expect(await screen.findByRole("heading", { name: "Novo cliente" })).toBeInTheDocument();
    expect(screen.queryByText("Cliente Completo")).not.toBeInTheDocument();
    expect(screen.queryByRole("searchbox", { name: "Buscar cliente" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Clientes" })).not.toBeInTheDocument();
  });

  it("chegar com state.editarClienteId abre a edição daquele cliente", async () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: "/clientes", state: { editarClienteId: "c9" } }]}>
        <ClientesPage />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Editar cliente" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("Cliente Completo")).toBeInTheDocument();
    expect(screen.queryByText("Cliente Pouco")).not.toBeInTheDocument();
    // Busca só aquele cliente, e não o cadastro inteiro da empresa.
    expect(buscarCliente).toHaveBeenCalledWith("c9");
    expect(listarClientes).not.toHaveBeenCalled();
  });

  /** A ficha (/clientes/c9) e, por cima dela no histórico, Clientes com o pedido de editar. */
  function abrirEdicaoPelaFicha() {
    const user = userEvent.setup();
    render(
      <MemoryRouter
        initialEntries={["/clientes/c9", { pathname: "/clientes", state: { editarClienteId: "c9" } }]}
        initialIndex={1}
      >
        <Routes>
          <Route path="/clientes" element={<ClientesPage />} />
          <Route path="/clientes/:id" element={<p>Ficha do cliente aberta</p>} />
        </Routes>
      </MemoryRouter>,
    );
    return { user };
  }

  it("editar pela ficha e cancelar volta pra ficha", async () => {
    const { user } = abrirEdicaoPelaFicha();
    await screen.findByRole("heading", { name: "Editar cliente" });
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(await screen.findByText("Ficha do cliente aberta")).toBeInTheDocument();
  });

  it("editar pela ficha e salvar volta pra ficha, sem recarregar a lista que saiu da tela", async () => {
    atualizarCliente.mockResolvedValue(undefined);
    const { user } = abrirEdicaoPelaFicha();
    await screen.findByRole("heading", { name: "Editar cliente" });
    listarClientesPagina.mockClear();
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(await screen.findByText("Ficha do cliente aberta")).toBeInTheDocument();
    expect(atualizarCliente).toHaveBeenCalledWith("c9", expect.anything(), expect.anything());
    expect(listarClientesPagina).not.toHaveBeenCalled();
  });

  it("state.editarClienteId de um cliente que não existe mais: diz que não achou", async () => {
    buscarCliente.mockResolvedValue(null);
    render(
      <MemoryRouter initialEntries={[{ pathname: "/clientes", state: { editarClienteId: "sumiu" } }]}>
        <ClientesPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/Não achei esse cliente/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Editar cliente" })).not.toBeInTheDocument();
  });

  it("a ordem Nome (Z a A) vai pro banco", async () => {
    const { user } = renderizar(<ClientesPage />);
    await screen.findByText("Cliente Completo");
    await user.selectOptions(screen.getByRole("combobox", { name: "Ordenar" }), "nome-desc");
    await vi.waitFor(() =>
      expect(listarClientesPagina).toHaveBeenLastCalledWith(
        expect.objectContaining({ ordem: { coluna: "nome", crescente: false } }),
      ),
    );
  });
});

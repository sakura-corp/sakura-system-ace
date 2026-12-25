// @vitest-environment jsdom
/**
 * O aviso no campo na OS (#1106): a km pede certo (o "usar a última", a km
 * que falta, a km menor com "o painel foi trocado") e a linha da peça avisa
 * quando ela sai abaixo do custo, com "não avisar de novo pra esta peça".
 * Tudo aparece AO SAIR do campo, nunca enquanto digita.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor } from "@/testes/tela";
import { OrdemServicoForm } from "./OrdemServicoForm";
import type { Cliente } from "@/types/cliente";
import type { Funcionario } from "@/types/funcionario";
import type { ItemOS, OrdemServico } from "@/types/os";
import type { PecaJanela } from "@/types/peca";
import type { Servico } from "@/types/servico";

vi.mock("./FechamentoTab", () => ({ FechamentoTab: () => <div>aba fechamento</div> }));
const { operadorDoTeste, buscarCustoDasOrdens, listarPecas } = vi.hoisted(() => ({
  operadorDoTeste: { admin: false, permissoes: [] as string[], permissoes_finas: ["ver_custo"] },
  buscarCustoDasOrdens: vi.fn(),
  listarPecas: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ operador: operadorDoTeste }) }));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens }));
vi.mock("@/lib/pecas", () => ({ listarPecas }));

beforeEach(() => {
  localStorage.clear();
  operadorDoTeste.permissoes = [];
  buscarCustoDasOrdens.mockReset().mockResolvedValue(new Map());
  listarPecas.mockReset().mockResolvedValue([]);
});

const pecas = [
  { id: "peca-1", descricao: "PNEU 175/70 R14", codigo_interno: "PN175", codigo_barras: "7891111111111", preco_venda: 400, sem_custo: false },
  { id: "peca-2", descricao: "PASTILHA DE FREIO", codigo_interno: "PF01", codigo_barras: "7892222222222", preco_venda: 180, sem_custo: false },
].map((p) => ({ ...p, ativo: true }) as unknown as PecaJanela);

const servicos = [] as Servico[];

const funcionarios = [
  { id: "func-1", loja_id: "loja-1", nome: "Carlos", cargo: "Mecânico", ativo: true },
] as unknown as Funcionario[];

const clientes = [
  {
    id: "cliente-1", nome: "Maria da Silva", tipo_pessoa: "fisica",
    veiculos: [{ id: "veic-1", placa: "ABC1D23", marca: "Fiat", modelo: "Uno", km_atual: 84200 }],
  },
] as unknown as Cliente[];

function osDoUno(parcial: Partial<OrdemServico> = {}): OrdemServico {
  const itens: ItemOS[] = [];
  return {
    id: "os-1", numero: 12, loja_id: "loja-1", cliente_id: "cliente-1", veiculo_id: "veic-1",
    status: "em_andamento", km_entrada: null, descricao_problema: null, forma_pagamento: null,
    parcelas: 1, data_abertura: "2026-09-01T12:00:00.000Z", data_fechamento: null, vendedor_id: null,
    criado_por_id: null, atualizado_por_id: null, cliente: { nome: "Maria da Silva" }, itens,
    ...parcial,
  } as unknown as OrdemServico;
}

function montar(extra: Partial<Parameters<typeof OrdemServicoForm>[0]> = {}) {
  return renderizar(
    <OrdemServicoForm
      clientes={clientes}
      pecas={pecas}
      servicos={servicos}
      funcionarios={funcionarios}
      funcionarioAtualId="func-1"
      ordens={[]}
      saldoPorPeca={new Map([["peca-1", 10], ["peca-2", 10]])}
      saldoCarregado
      onSalvarNova={vi.fn().mockResolvedValue(undefined)}
      onSalvarEdicao={vi.fn().mockResolvedValue(undefined)}
      onEditarItem={vi.fn().mockResolvedValue(undefined)}
      onEncerrar={vi.fn().mockResolvedValue(undefined)}
      onCadastrarCliente={vi.fn()}
      onCadastrarVeiculo={vi.fn()}
      onCancelar={vi.fn()}
      ordemExistente={osDoUno()}
      {...extra}
    />,
  );
}

const campoKm = () => screen.getByRole("spinbutton", { name: "KM de entrada" });
const FALTA_KM = /Falta a quilometragem\. É ela que vale na garantia\./;
const KM_MENOR = /Na última passagem deste veículo o KM era 84\.200/;

describe("a km da OS (#1106)", () => {
  it("o campo é de teclado numérico", () => {
    montar();
    expect(campoKm()).toHaveAttribute("inputmode", "numeric");
  });

  it('com o campo vazio, "usar a última (84.200)" põe a km de antes', async () => {
    const { user } = montar();
    await user.click(screen.getByRole("button", { name: "usar a última (84.200)" }));
    expect(campoKm()).toHaveValue(84200);
    // Preenchido, o botão sai da frente.
    expect(screen.queryByRole("button", { name: /usar a última/ })).not.toBeInTheDocument();
  });

  it("km vazia: nada ao abrir; ao sair do campo, o aviso; enquanto digita, nada", async () => {
    const { user } = montar();
    expect(screen.queryByText(FALTA_KM)).not.toBeInTheDocument();

    await user.click(campoKm());
    await user.tab();
    expect(screen.getByText(FALTA_KM)).toBeInTheDocument();
    expect(campoKm()).toHaveAccessibleDescription(
      "Confira: Falta a quilometragem. É ela que vale na garantia.",
    );

    await user.click(campoKm());
    await user.type(campoKm(), "9");
    await user.clear(campoKm());
    expect(screen.queryByText(FALTA_KM)).not.toBeInTheDocument();
  });

  it("km menor: aviso ao sair, e 'o painel foi trocado' some com ele nesta OS", async () => {
    const { user, unmount } = montar();
    await user.type(campoKm(), "8420");
    expect(screen.queryByText(KM_MENOR)).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByText(KM_MENOR)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "o painel foi trocado" }));
    expect(screen.queryByText(KM_MENOR)).not.toBeInTheDocument();

    // Sai e volta pro campo: não pergunta de novo.
    await user.click(campoKm());
    await user.tab();
    expect(screen.queryByText(KM_MENOR)).not.toBeInTheDocument();

    // Fechou e abriu a mesma OS: continua decidido.
    unmount();
    const segunda = montar({ ordemExistente: osDoUno({ km_entrada: 8420 }) });
    await segunda.user.click(campoKm());
    await segunda.user.tab();
    expect(screen.queryByText(KM_MENOR)).not.toBeInTheDocument();
  });

  it("só com o teclado: Shift+Tab chega em 'o painel foi trocado', e o Enter devolve o cursor pra km", async () => {
    const { user } = montar();
    await user.type(campoKm(), "8420");
    await user.tab();
    expect(screen.getByText(KM_MENOR)).toBeInTheDocument();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "o painel foi trocado" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.queryByText(KM_MENOR)).not.toBeInTheDocument();
    expect(campoKm()).toHaveFocus();
  });

  it("noutra OS, a km menor volta a avisar", async () => {
    localStorage.setItem("ssace:aviso-dispensado:km_menor:os-1", "1");
    const { user } = montar({ ordemExistente: osDoUno({ id: "os-2", km_entrada: 8420 }) });
    await user.click(campoKm());
    await user.tab();
    expect(screen.getByText(KM_MENOR)).toBeInTheDocument();
  });
});

describe("a peça abaixo do custo, na linha (#1106)", () => {
  async function lancarPneuAbaixoDoCusto() {
    operadorDoTeste.permissoes = ["estoque"];
    listarPecas.mockResolvedValue([
      { id: "peca-1", preco_custo: 450 },
      { id: "peca-2", preco_custo: 100 },
    ]);
    const resultado = montar({ ordemExistente: undefined });
    await waitFor(() => expect(listarPecas).toHaveBeenCalled());
    const busca = screen.getByRole("combobox", { name: "Buscar peça ou serviço" });
    await resultado.user.type(busca, "7891111111111{Enter}");
    return resultado;
  }

  it("o aviso aparece na linha (o preço de venda está abaixo do custo)", async () => {
    await lancarPneuAbaixoDoCusto();
    expect(
      await screen.findByText(/"PNEU 175\/70 R14" sai por R\$\s*400,00 a unidade, abaixo do custo/),
    ).toBeInTheDocument();
  });

  it("não aparece enquanto digita o preço, e volta ao sair do campo", async () => {
    const { user } = await lancarPneuAbaixoDoCusto();
    const preco = screen.getByRole("spinbutton", { name: "Preço de PNEU 175/70 R14" });
    await user.clear(preco);
    await user.type(preco, "420");
    expect(screen.queryByText(/abaixo do custo/)).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByText(/sai por R\$\s*420,00 a unidade, abaixo do custo/)).toBeInTheDocument();
    // Acima do custo: some.
    await user.click(preco);
    await user.clear(preco);
    await user.type(preco, "500");
    await user.tab();
    expect(screen.queryByText(/abaixo do custo/)).not.toBeInTheDocument();
  });

  it("'não avisar de novo pra esta peça' some e não volta noutra OS", async () => {
    const { user, unmount } = await lancarPneuAbaixoDoCusto();
    await user.click(await screen.findByRole("button", { name: "não avisar de novo pra esta peça" }));
    expect(screen.queryByText(/abaixo do custo/)).not.toBeInTheDocument();
    unmount();

    await lancarPneuAbaixoDoCusto();
    // Espera a linha nascer antes de conferir que o aviso não veio.
    await screen.findByRole("spinbutton", { name: "Preço de PNEU 175/70 R14" });
    expect(screen.queryByText(/abaixo do custo/)).not.toBeInTheDocument();
  });

  it("na linha, o aviso não manda usar Shift+Tab: o botão fica ANTES dos campos", async () => {
    const { user } = await lancarPneuAbaixoDoCusto();
    const preco = screen.getByRole("spinbutton", { name: "Preço de PNEU 175/70 R14" });
    await user.click(preco);
    await user.tab();
    // Do desconto, Shift+Tab volta pro preço, e não pro botão do aviso.
    expect(await screen.findByText(/abaixo do custo/)).toBeInTheDocument();
    expect(screen.queryByText(/Shift\+Tab/)).not.toBeInTheDocument();
  });

  it("Enter em 'não avisar de novo' devolve o cursor pro preço da peça", async () => {
    const { user } = await lancarPneuAbaixoDoCusto();
    const botao = await screen.findByRole("button", { name: "não avisar de novo pra esta peça" });
    botao.focus();
    await user.keyboard("{Enter}");
    expect(screen.queryByText(/abaixo do custo/)).not.toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "Preço de PNEU 175/70 R14" })).toHaveFocus();
  });

  it("quem não vê custo (sem Estoque) não recebe o aviso: o custo não sai da janela", async () => {
    // O custo existe no cadastro: o que cala o aviso é a falta da permissão.
    operadorDoTeste.permissoes = [];
    listarPecas.mockResolvedValue([{ id: "peca-1", preco_custo: 450 }]);
    const { user } = montar({ ordemExistente: undefined });
    expect(listarPecas).not.toHaveBeenCalled();
    const busca = screen.getByRole("combobox", { name: "Buscar peça ou serviço" });
    await user.type(busca, "7891111111111{Enter}");
    await screen.findByRole("spinbutton", { name: "Preço de PNEU 175/70 R14" });
    expect(screen.queryByText(/abaixo do custo/)).not.toBeInTheDocument();
  });
});

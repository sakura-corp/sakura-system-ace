// @vitest-environment jsdom
/**
 * Teste de TELA da lista de conferências no passo "conferir" da OS (#1107).
 *
 * O que fica guardado (o "No PC de quem fez" da issue, aqui sem banco):
 * - OS sem km e com um item abaixo do custo: "Precisa (1)" e "Vale conferir (1)";
 * - a km digitada DENTRO da lista tira o item, e o "Salvar e continuar" grava
 *   a km e só então encerra;
 * - clicar na linha do item abaixo do custo fecha a lista, abre a edição do
 *   item e põe o cursor no preço;
 * - Esc volta pra OS sem gravar nada e sem levar a km digitada na lista;
 * - OS completa: só "Tudo certo ✓", e o botão encerra (leva ao receber).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { Cliente } from "@/types/cliente";
import type { Funcionario } from "@/types/funcionario";
import type { ItemOS, OrdemServico } from "@/types/os";
import type { PecaJanela } from "@/types/peca";

const { buscarConfiguracaoAtendimento, buscarCustoDasOrdens, listarPecas } = vi.hoisted(() => ({
  buscarConfiguracaoAtendimento: vi.fn(),
  buscarCustoDasOrdens: vi.fn(),
  listarPecas: vi.fn(),
}));
vi.mock("@/lib/notasFiscais", () => ({ listarArquivosDasOrdens: async () => [] }));
vi.mock("@/lib/avisoDaOrdem", () => ({ quandoAvisouCarroPronto: async () => null }));
vi.mock("@/lib/configuracoes", () => ({ buscarConfiguracaoAtendimento, buscarTextoGarantia: async () => "" }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador: { id: "op", admin: true, permissoes: [] }, lojaAtual: { id: "loja-1" } }),
}));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens }));
vi.mock("@/lib/pecas", () => ({ listarPecas }));

const { OrdemServicoForm } = await import("./OrdemServicoForm");

beforeEach(() => {
  localStorage.clear();
  buscarConfiguracaoAtendimento.mockReset().mockResolvedValue({ garantia_servico_dias: 90 });
  buscarCustoDasOrdens.mockReset().mockResolvedValue(new Map());
  // O custo do pneu é 300: vender por 250 fica abaixo.
  listarPecas.mockReset().mockResolvedValue([{ id: "peca-1", preco_custo: 300 }]);
});

const funcionarios = [
  { id: "func-1", loja_id: "loja-1", nome: "Carlos", cargo: "Mecânico", ativo: true },
] as unknown as Funcionario[];
const clientes = [
  {
    id: "cliente-1", nome: "Maria da Silva", tipo_pessoa: "fisica",
    veiculos: [{ id: "veic-1", placa: "ABC1D23", marca: "VW", modelo: "Gol" }],
  },
] as unknown as Cliente[];
const pecas = [
  { id: "peca-1", descricao: "PNEU 175/70 R14", preco_venda: 400, prazo_garantia_dias: 90, sem_custo: false, ativo: true },
] as unknown as PecaJanela[];

function ordem({ km, precoPneu }: { km: number | null; precoPneu: number }): OrdemServico {
  const itens: ItemOS[] = [
    {
      id: "item-1", ordem_servico_id: "os-1", tipo: "peca", peca_id: "peca-1", servico_id: null,
      tecnico_id: null, descricao: "PNEU 175/70 R14", quantidade: 1, preco_unitario: precoPneu, desconto: 0,
    },
  ] as unknown as ItemOS[];
  return {
    id: "os-1", numero: 12, loja_id: "loja-1", cliente_id: "cliente-1", veiculo_id: "veic-1",
    status: "em_andamento", km_entrada: km, descricao_problema: null, forma_pagamento: null, parcelas: 1,
    data_abertura: "2026-09-01T12:00:00.000Z", data_fechamento: null,
    vendedor_id: null, criado_por_id: null, atualizado_por_id: null,
    cliente: { nome: "Maria da Silva" }, veiculo: { placa: "ABC1D23" }, itens,
  } as unknown as OrdemServico;
}

function montar(os: OrdemServico, extra: Partial<Parameters<typeof OrdemServicoForm>[0]> = {}) {
  const props = {
    onEncerrar: vi.fn().mockResolvedValue(undefined),
    onSalvarEdicao: vi.fn().mockResolvedValue(undefined),
    onEditarItem: vi.fn().mockResolvedValue(undefined),
    onCancelar: vi.fn(),
  };
  const tela = renderizar(
    <OrdemServicoForm
      ordemExistente={os}
      clientes={clientes}
      pecas={pecas}
      servicos={[]}
      funcionarios={funcionarios}
      funcionarioAtualId="func-1"
      ordens={[]}
      saldoPorPeca={new Map()}
      saldoCarregado
      onSalvarNova={vi.fn()}
      onCadastrarCliente={vi.fn()}
      onCadastrarVeiculo={vi.fn()}
      {...props}
      {...extra}
    />,
  );
  return { ...tela, ...props };
}

async function abrirLista(user: ReturnType<typeof montar>["user"]) {
  await user.click(await screen.findByRole("button", { name: "Encerrar e receber" }));
  return screen.findByRole("dialog", { name: "Conferir antes de encerrar" });
}

describe("OrdemServicoForm — a lista do passo 'conferir' (#1107)", () => {
  it("OS sem km e com item abaixo do custo: Precisa (1) e Vale conferir (1)", async () => {
    const { user, onEncerrar } = montar(ordem({ km: null, precoPneu: 250 }));
    // O custo das peças chega depois: espera ele, como a pessoa espera a tela.
    await waitFor(() => expect(listarPecas).toHaveBeenCalled());
    const janela = await abrirLista(user);
    await waitFor(() => expect(within(janela).getByRole("region", { name: "Vale conferir (1)" })).toBeInTheDocument());
    expect(within(janela).getByRole("region", { name: "Precisa (1)" })).toHaveTextContent("Falta a quilometragem");
    expect(janela).toHaveAccessibleDescription("1 precisa, 1 vale conferir");
    // Abrir a lista não encerra nada.
    expect(onEncerrar).not.toHaveBeenCalled();
  });

  it("a km digitada na lista tira o item, e o Salvar e continuar grava a km e encerra", async () => {
    const { user, onEncerrar, onSalvarEdicao } = montar(ordem({ km: null, precoPneu: 400 }));
    const janela = await abrirLista(user);
    const km = within(janela).getByRole("textbox", { name: "Quilometragem" });
    // O foco abre no primeiro item de "Precisa": o campo da km.
    await waitFor(() => expect(document.activeElement).toBe(km));
    await user.type(km, "84.200{Enter}");
    expect(within(janela).queryByRole("region", { name: /Precisa/ })).toBeNull();
    expect(within(janela).getByText("Tudo certo ✓")).toBeInTheDocument();
    expect(onSalvarEdicao).not.toHaveBeenCalled();

    await user.click(within(janela).getByRole("button", { name: "Salvar e continuar" }));
    await waitFor(() => expect(onEncerrar).toHaveBeenCalledTimes(1));
    expect(onSalvarEdicao).toHaveBeenCalledTimes(1);
    expect(onSalvarEdicao.mock.calls[0][1]).toMatchObject({ km_entrada: 84200 });
    expect(onEncerrar.mock.calls[0][0]).toMatchObject({ id: "os-1", km_entrada: 84200 });
    // Gravou antes de encerrar.
    expect(onSalvarEdicao.mock.invocationCallOrder[0]).toBeLessThan(onEncerrar.mock.invocationCallOrder[0]);
  });

  it("com a página dando o onSalvarKm, grava só a km (sem fechar a OS) e encerra", async () => {
    const onSalvarKm = vi.fn().mockResolvedValue(undefined);
    const tela = montar(ordem({ km: null, precoPneu: 400 }), { onSalvarKm });
    const janela = await abrirLista(tela.user);
    await tela.user.type(within(janela).getByRole("textbox", { name: "Quilometragem" }), "84200{Enter}");
    await tela.user.click(within(janela).getByRole("button", { name: "Salvar e continuar" }));
    await waitFor(() => expect(tela.onEncerrar).toHaveBeenCalledTimes(1));
    expect(onSalvarKm).toHaveBeenCalledWith(expect.objectContaining({ id: "os-1" }), 84200);
    expect(tela.onSalvarEdicao).not.toHaveBeenCalled();
    expect(onSalvarKm.mock.invocationCallOrder[0]).toBeLessThan(tela.onEncerrar.mock.invocationCallOrder[0]);
  });

  it("km que não é número não passa pra lista", async () => {
    const { user } = montar(ordem({ km: null, precoPneu: 400 }));
    const janela = await abrirLista(user);
    await user.type(within(janela).getByRole("textbox", { name: "Quilometragem" }), "84,2{Enter}");
    expect(within(janela).getByText(/só com números/)).toBeInTheDocument();
    expect(within(janela).getByRole("region", { name: "Precisa (1)" })).toBeInTheDocument();
  });

  it("clicar no item abaixo do custo: a lista fecha, a edição abre e o cursor fica no preço", async () => {
    const { user, onEncerrar } = montar(ordem({ km: 84000, precoPneu: 250 }));
    await waitFor(() => expect(listarPecas).toHaveBeenCalled());
    const janela = await abrirLista(user);
    const linha = await within(janela).findByRole("button", { name: /Abaixo do custo/ });
    await user.click(linha);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(document.querySelector('input[name="preco_unitario"]')),
    );
    expect(onEncerrar).not.toHaveBeenCalled();
  });

  it("Esc volta pra OS como estava: nada gravado e a km da lista esquecida", async () => {
    const { user, onEncerrar, onSalvarEdicao } = montar(ordem({ km: null, precoPneu: 400 }));
    let janela = await abrirLista(user);
    await user.type(within(janela).getByRole("textbox", { name: "Quilometragem" }), "84200{Enter}");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onEncerrar).not.toHaveBeenCalled();
    expect(onSalvarEdicao).not.toHaveBeenCalled();
    expect((document.querySelector('input[name="km_entrada"]') as HTMLInputElement).value).toBe("");
    // Abrir de novo: a km continua faltando.
    janela = await abrirLista(user);
    expect(within(janela).getByRole("region", { name: "Precisa (1)" })).toBeInTheDocument();
  });

  it("OS completa: só 'Tudo certo ✓', e o botão encerra sem gravar nada", async () => {
    const { user, onEncerrar, onSalvarEdicao } = montar(ordem({ km: 84000, precoPneu: 400 }));
    const janela = await abrirLista(user);
    expect(within(janela).getByText("Tudo certo ✓")).toBeInTheDocument();
    const continuar = within(janela).getByRole("button", { name: "Salvar e continuar" });
    await waitFor(() => expect(document.activeElement).toBe(continuar));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(onEncerrar).toHaveBeenCalledTimes(1));
    expect(onSalvarEdicao).not.toHaveBeenCalled();
  });

  it("erro ao encerrar aparece na lista, e ela continua aberta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { user, onEncerrar } = montar(ordem({ km: 84000, precoPneu: 400 }));
    onEncerrar.mockRejectedValue(new Error("sem rede"));
    const janela = await abrirLista(user);
    await user.click(within(janela).getByRole("button", { name: "Salvar e continuar" }));
    expect(await within(janela).findByRole("alert")).toHaveTextContent(/sem rede/);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

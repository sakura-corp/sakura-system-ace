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
import { useState } from "react";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import type { Cliente } from "@/types/cliente";
import type { Funcionario } from "@/types/funcionario";
import type { ItemOS, OrdemServico } from "@/types/os";
import type { PecaJanela } from "@/types/peca";

const { buscarConfiguracaoAtendimento, buscarCustoDasOrdens, listarPecas, quemEstaLogado } = vi.hoisted(() => ({
  buscarConfiguracaoAtendimento: vi.fn(),
  buscarCustoDasOrdens: vi.fn(),
  listarPecas: vi.fn(),
  // Quem está logado muda de teste pra teste (admin, ou só com OS).
  quemEstaLogado: { operador: { id: "op", admin: true, permissoes: [] as string[] } },
}));
vi.mock("@/lib/notasFiscais", () => ({ listarArquivosDasOrdens: async () => [] }));
vi.mock("@/lib/avisoDaOrdem", () => ({ quandoAvisouCarroPronto: async () => null }));
vi.mock("@/lib/configuracoes", () => ({ buscarConfiguracaoAtendimento, buscarTextoGarantia: async () => "" }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador: quemEstaLogado.operador, lojaAtual: { id: "loja-1" } }),
}));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens }));
vi.mock("@/lib/pecas", () => ({ listarPecas }));

const { OrdemServicoForm } = await import("./OrdemServicoForm");
import type { LiberacaoDaConferenciaDaOrdem } from "./OrdemServicoForm";

beforeEach(() => {
  localStorage.clear();
  quemEstaLogado.operador = { id: "op", admin: true, permissoes: [] };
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


// A trava e o "liberar mesmo assim" (#1108).
describe("OrdemServicoForm — trava da conferência e liberação (#1108)", () => {
  /** A OS como o banco COM a 0096 devolve: a coluna do pedido existe (nula = ninguém pediu). */
  const comTrava = (os: OrdemServico) => ({ ...os, liberacao_pedida_em: null }) as OrdemServico;

  function liberacaoDaPagina(parcial: Partial<LiberacaoDaConferenciaDaOrdem> = {}): LiberacaoDaConferenciaDaOrdem {
    return {
      liberadas: [],
      aoLiberar: vi.fn().mockResolvedValue("gravada"),
      aoPedir: vi.fn().mockResolvedValue("gravada"),
      recarregar: vi.fn().mockResolvedValue(undefined),
      ...parcial,
    };
  }

  const liberadaKm = {
    id: "lib-1",
    ordem_id: "os-1",
    regra: "km_faltando" as const,
    motivo: "odômetro quebrado",
    operador_id: "op-2",
    operador_nome: "Ana",
    criado_em: "2026-12-01T10:00:00.000Z",
  };

  it("sem km e sem liberação: o Salvar e continuar fica desligado, e o admin vê o link de liberar", async () => {
    const { user, onEncerrar } = montar(comTrava(ordem({ km: null, precoPneu: 400 })), {
      liberacaoDaConferencia: liberacaoDaPagina(),
    });
    const janela = await abrirLista(user);
    expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
    expect(within(janela).getByRole("button", { name: "Liberar mesmo assim" })).toBeInTheDocument();
    expect(within(janela).queryByRole("button", { name: "Pedir liberação" })).toBeNull();
    expect(onEncerrar).not.toHaveBeenCalled();
  });

  it("o admin libera: manda a OS, a regra e o motivo", async () => {
    const liberacaoDaConferencia = liberacaoDaPagina();
    const { user } = montar(comTrava(ordem({ km: null, precoPneu: 400 })), { liberacaoDaConferencia });
    const janela = await abrirLista(user);
    await user.click(within(janela).getByRole("button", { name: "Liberar mesmo assim" }));
    const pergunta = await screen.findByRole("dialog", { name: "Liberar mesmo assim?" });
    await user.click(within(pergunta).getByRole("button", { name: "odômetro quebrado" }));
    await user.click(within(pergunta).getByRole("button", { name: "Liberar" }));
    await waitFor(() =>
      expect(liberacaoDaConferencia.aoLiberar).toHaveBeenCalledWith(
        expect.objectContaining({ id: "os-1" }),
        ["km_faltando"],
        "odômetro quebrado",
      ),
    );
  });

  it("quem só tem OS: vê o Pedir liberação (e não o link), e pedir chama o pedido da OS", async () => {
    quemEstaLogado.operador = { id: "op-3", admin: false, permissoes: ["ordens_servico"] };
    const liberacaoDaConferencia = liberacaoDaPagina();
    const { user } = montar(comTrava(ordem({ km: null, precoPneu: 400 })), { liberacaoDaConferencia });
    const janela = await abrirLista(user);
    expect(within(janela).queryByRole("button", { name: "Liberar mesmo assim" })).toBeNull();
    await user.click(within(janela).getByRole("button", { name: "Pedir liberação" }));
    await waitFor(() =>
      expect(liberacaoDaConferencia.aoPedir).toHaveBeenCalledWith(expect.objectContaining({ id: "os-1" })),
    );
    expect(await within(janela).findByText(/Pedido enviado/)).toBeInTheDocument();
    expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
  });

  it("quem tem a permissão extra (sem ser admin) também vê o link", async () => {
    quemEstaLogado.operador = { id: "op-4", admin: false, permissoes: ["ordens_servico", "liberar_conferencia"] };
    const { user } = montar(comTrava(ordem({ km: null, precoPneu: 400 })), {
      liberacaoDaConferencia: liberacaoDaPagina(),
    });
    const janela = await abrirLista(user);
    expect(within(janela).getByRole("button", { name: "Liberar mesmo assim" })).toBeInTheDocument();
  });

  it("km já liberada nesta OS: aparece o motivo, o botão liga e encerra", async () => {
    const { user, onEncerrar } = montar(comTrava(ordem({ km: null, precoPneu: 400 })), {
      liberacaoDaConferencia: liberacaoDaPagina({ liberadas: [liberadaKm] }),
    });
    const janela = await abrirLista(user);
    expect(within(janela).getByRole("region", { name: "Liberado (1)" })).toHaveTextContent(
      "Liberado: odômetro quebrado, por Ana",
    );
    await user.click(within(janela).getByRole("button", { name: "Salvar e continuar" }));
    await waitFor(() => expect(onEncerrar).toHaveBeenCalledTimes(1));
  });

  it("banco sem a trava (OS carregada sem a coluna do pedido): avisa, mas não tranca nem oferece liberar", async () => {
    const { user, onEncerrar } = montar(ordem({ km: null, precoPneu: 400 }), {
      liberacaoDaConferencia: liberacaoDaPagina(),
    });
    const janela = await abrirLista(user);
    expect(within(janela).getByRole("region", { name: "Precisa (1)" })).toBeInTheDocument();
    expect(within(janela).queryByRole("button", { name: /Liberar mesmo assim|Pedir liberação/ })).toBeNull();
    await user.click(within(janela).getByRole("button", { name: "Salvar e continuar" }));
    await waitFor(() => expect(onEncerrar).toHaveBeenCalledTimes(1));
  });

  it("liberar que volta banco_sem_trava (a migration ainda não subiu): a lista destranca", async () => {
    const liberacaoDaConferencia = liberacaoDaPagina({ aoLiberar: vi.fn().mockResolvedValue("banco_sem_trava") });
    const { user, onEncerrar } = montar(comTrava(ordem({ km: null, precoPneu: 400 })), { liberacaoDaConferencia });
    const janela = await abrirLista(user);
    await user.click(within(janela).getByRole("button", { name: "Liberar mesmo assim" }));
    const pergunta = await screen.findByRole("dialog", { name: "Liberar mesmo assim?" });
    await user.click(within(pergunta).getByRole("button", { name: "cortesia" }));
    await user.click(within(pergunta).getByRole("button", { name: "Liberar" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Liberar mesmo assim?" })).toBeNull());
    const continuar = within(janela).getByRole("button", { name: "Salvar e continuar" });
    expect(continuar).toBeEnabled();
    await user.click(continuar);
    await waitFor(() => expect(onEncerrar).toHaveBeenCalledTimes(1));
  });

  it("o banco recusa o encerrar (outro computador mudou algo): mostra a frase e recarrega as liberações", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const liberacaoDaConferencia = liberacaoDaPagina({ liberadas: [liberadaKm] });
    const { user, onEncerrar } = montar(comTrava(ordem({ km: null, precoPneu: 400 })), { liberacaoDaConferencia });
    onEncerrar.mockRejectedValue({ code: "SK108", message: "trava_conferencia:km_faltando" });
    const janela = await abrirLista(user);
    await user.click(within(janela).getByRole("button", { name: "Salvar e continuar" }));
    expect(await within(janela).findByRole("alert")).toHaveTextContent(
      "Esta OS não pode ser encerrada: falta a quilometragem.",
    );
    // Uma vez ao abrir a lista, e outra depois da recusa.
    await waitFor(() => expect(liberacaoDaConferencia.recarregar).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("dialog", { name: "Conferir antes de encerrar" })).toBeInTheDocument();
  });

  /**
   * A página de verdade: as liberações moram nela, e `recarregar` busca no
   * "banco" (`noBanco`), onde outro computador pode ter gravado uma.
   */
  function montarComPagina(os: OrdemServico, noBanco: { liberadas: (typeof liberadaKm)[] }) {
    const recarregar = vi.fn();
    const onEncerrar = vi.fn().mockResolvedValue(undefined);
    function Pagina() {
      const [liberadas, setLiberadas] = useState<(typeof liberadaKm)[]>([]);
      recarregar.mockImplementation(async () => setLiberadas([...noBanco.liberadas]));
      return (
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
          onEncerrar={onEncerrar}
          onSalvarEdicao={vi.fn().mockResolvedValue(undefined)}
          onEditarItem={vi.fn().mockResolvedValue(undefined)}
          onCancelar={vi.fn()}
          liberacaoDaConferencia={{
            liberadas,
            aoLiberar: vi.fn().mockResolvedValue("gravada"),
            aoPedir: vi.fn().mockResolvedValue("gravada"),
            recarregar,
          }}
        />
      );
    }
    return { ...renderizar(<Pagina />), onEncerrar, recarregar };
  }

  it("pediu, outro computador liberou: o 'Conferir de novo' busca, o botão liga e encerra", async () => {
    quemEstaLogado.operador = { id: "op-3", admin: false, permissoes: ["ordens_servico"] };
    const noBanco = { liberadas: [] as (typeof liberadaKm)[] };
    const { user, onEncerrar } = montarComPagina(comTrava(ordem({ km: null, precoPneu: 400 })), noBanco);
    const janela = await abrirLista(user);
    await user.click(within(janela).getByRole("button", { name: "Pedir liberação" }));
    await within(janela).findByText(/Pedido enviado/);
    expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();

    noBanco.liberadas = [liberadaKm]; // o admin liberou, de outro computador
    await user.click(within(janela).getByRole("button", { name: "Conferir de novo" }));
    const continuar = within(janela).getByRole("button", { name: "Salvar e continuar" });
    await waitFor(() => expect(continuar).toBeEnabled());
    await user.click(continuar);
    await waitFor(() => expect(onEncerrar).toHaveBeenCalledTimes(1));
  });

  it("reabrir a lista busca as liberações de novo (a liberada noutro computador já aparece)", async () => {
    const noBanco = { liberadas: [] as (typeof liberadaKm)[] };
    const { user } = montarComPagina(comTrava(ordem({ km: null, precoPneu: 400 })), noBanco);
    let janela = await abrirLista(user);
    expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
    await user.click(within(janela).getByRole("button", { name: "Voltar" }));

    noBanco.liberadas = [liberadaKm];
    janela = await abrirLista(user);
    await waitFor(() =>
      expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeEnabled(),
    );
  });

  it("OS que já tinha o pedido: abre mostrando 'Pedido enviado' e o 'Conferir de novo'", async () => {
    quemEstaLogado.operador = { id: "op-3", admin: false, permissoes: ["ordens_servico"] };
    const pedida = { ...ordem({ km: null, precoPneu: 400 }), liberacao_pedida_em: "2026-12-08T10:00:00Z" } as OrdemServico;
    const { user } = montar(pedida, { liberacaoDaConferencia: liberacaoDaPagina() });
    const janela = await abrirLista(user);
    expect(within(janela).getByText(/Pedido enviado/)).toBeInTheDocument();
    expect(within(janela).getByRole("button", { name: "Conferir de novo" })).toBeInTheDocument();
  });

  it("programa aberto de antes da migration (OS sem a coluna) e o banco recusa: passa a mostrar o liberar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { user, onEncerrar } = montar(ordem({ km: null, precoPneu: 400 }), {
      liberacaoDaConferencia: liberacaoDaPagina(),
    });
    onEncerrar.mockRejectedValue({ code: "SK108", message: "trava_conferencia:km_faltando" });
    const janela = await abrirLista(user);
    expect(within(janela).queryByRole("button", { name: "Liberar mesmo assim" })).toBeNull();
    await user.click(within(janela).getByRole("button", { name: "Salvar e continuar" }));
    expect(await within(janela).findByRole("button", { name: "Liberar mesmo assim" })).toBeInTheDocument();
    expect(within(janela).getByRole("button", { name: "Salvar e continuar" })).toBeDisabled();
  });
});

// @vitest-environment jsdom
/**
 * #1387 (relato da dona, 17/12): emitir a nota de dentro da OS aberta e voltar
 * pra lista deixava a linha congelada em "Faturada · falta NFS-e" com o botão
 * "Emitir nota", até sair da página e voltar. A página guarda as notas de cada
 * OS (`notasPorOrdem`) e ninguém avisava que uma nota nova tinha sido emitida.
 *
 * Aqui a página é a de verdade e NUNCA é remontada: é isso que prova o
 * conserto. A janela da nota é de mentira (o "Nota autorizada" chama o
 * `onEmitido`, como a de verdade faz depois de gravar a nota); a busca das
 * notas é controlável. Dados fictícios.
 */
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { vigiarFormDentroDeForm } from "@/testes/semFormDentroDeForm";
import type { NotaFiscalArquivo } from "@/types/notaFiscal";
import type { Operador } from "@/types/operador";

const PECA = { id: "i1", tipo: "peca", descricao: "Pneu", quantidade: 1, preco_unitario: 400, desconto: 0 };
const SERVICO = { id: "i2", tipo: "servico", descricao: "Alinhamento", quantidade: 1, preco_unitario: 200, desconto: 0 };

function os(id: string, numero: number, itens: unknown[], extra: Record<string, unknown> = {}) {
  return {
    id,
    numero,
    tipo: "os",
    status: "faturada",
    cliente_id: "c1",
    cliente: { nome: `Cliente Exemplo ${numero}` },
    veiculo_id: "v1",
    veiculo: { placa: "ABC1D23" },
    data_abertura: "2026-11-02T10:00:00Z",
    data_fechamento: "2026-11-02T12:00:00Z",
    forma_pagamento: "Pix",
    parcelas: 1,
    itens,
    ...extra,
  };
}

let ordens: ReturnType<typeof os>[] = [];
/** As notas "gravadas no banco": a busca devolve as das OS pedidas. */
let notasNoBanco: NotaFiscalArquivo[] = [];

function nota(ordemId: string, tipo: "nfe" | "nfse", status = "autorizado"): NotaFiscalArquivo {
  const id = `${ordemId}-${tipo}`;
  return {
    id,
    loja_id: "loja-a",
    tipo,
    competencia: "2026-11",
    nome_arquivo: `${id}.xml`,
    storage_path: `x/${id}.xml`,
    ordem_servico_id: ordemId,
    operador_id: null,
    criado_em: "2026-11-02T10:00:00Z",
    origem: "automatica",
    numero: "1",
    chave_acesso: null,
    status,
    focus_nfe_ref: "ref",
  } as NotaFiscalArquivo;
}

const { buscarNotas } = vi.hoisted(() => ({ buscarNotas: vi.fn() }));
function buscaDeVerdade(ids: string[]) {
  return Promise.resolve(notasNoBanco.filter((n) => ids.includes(n.ordem_servico_id ?? "")));
}

vi.mock("@/lib/clientes", () => ({
  listarClientesParaEscolha: async () => [{ id: "c1", nome: "Cliente Exemplo", telefone: "(16) 99123-4567" }],
  cadastrarClienteRapido: vi.fn(),
  cadastrarVeiculoRapido: vi.fn(),
}));
vi.mock("@/lib/ordensServico", () => ({
  listarOrdens: async () => ordens,
  adicionarItensOrdem: vi.fn(),
  atualizarOrdem: vi.fn(),
  concluirOrdem: vi.fn(),
  criarOrdem: vi.fn(),
  editarItemOrdem: vi.fn(),
  faturarOrdem: vi.fn(),
  registrarVendaBalcao: vi.fn(),
  listarLiberacoes: async () => new Map(),
  listarTrocasDaOrdem: async () => [],
  VendaSemFaturamentoError: class extends Error {},
}));
vi.mock("@/lib/supabase", () => ({ supabase: {}, aoMudarARede: () => () => {} }));
vi.mock("@/lib/caixa", () => ({ buscarCustoDasOrdens: async () => new Map() }));
vi.mock("@/lib/pecas", () => ({ listarPecasJanela: async () => [], listarPecas: async () => [] }));
vi.mock("@/lib/servicos", () => ({ listarServicos: async () => [] }));
vi.mock("@/lib/funcionarios", () => ({ listarFuncionariosPublico: async () => [] }));
vi.mock("@/lib/configuracoes", () => ({
  listarJurosParcelas: async () => [],
  buscarTextoGarantia: async () => "",
  buscarConfiguracaoFiscal: async () => null,
  buscarConfiguracaoPix: async () => null,
  buscarLinkAvaliacao: async () => null,
}));
vi.mock("@/lib/notasFiscais", () => ({
  listarArquivosDasOrdens: (ids: string[]) => buscarNotas(ids),
  buscarDanfeEmitida: async () => new Blob(["%PDF"], { type: "application/pdf" }),
  cancelarArquivoEmitido: vi.fn(),
}));
vi.mock("@/lib/avisoDaOrdem", () => ({ quandoAvisouCarroPronto: async () => null }));
vi.mock("@/lib/estoque", () => ({ listarSaldos: async () => new Map() }));
vi.mock("@/lib/whatsapp", () => ({ abrirConversaWhatsapp: vi.fn() }));
vi.mock("@/lib/avisoQueSome", () => ({ avisar: vi.fn() }));
vi.mock("@/lib/modelosWhatsapp", async () => {
  const { modeloPorChave } = await import("@/schemas/whatsapp");
  return {
    listarModelosWhatsapp: async () => ({}),
    textoDoModelo: (m: Record<string, string>, c: never) => m[c] ?? modeloPorChave(c).padrao,
    registrarMensagemAberta: vi.fn(),
  };
});
// A janela da nota de mentira: "Nota autorizada" grava a nota no "banco" e
// chama o onEmitido, como a de verdade; "Fechar" só fecha (erro/recusa: a de
// verdade não chama o onEmitido).
vi.mock("./EmitirNotaFiscalModal", () => ({
  EmitirNotaFiscalModal: ({
    ordem,
    tipoNota,
    onEmitido,
    onFechar,
  }: {
    ordem: { id: string };
    tipoNota: "NFC-e" | "NFS-e";
    onEmitido: () => void;
    onFechar: () => void;
  }) => (
    <div role="dialog" aria-label={`Emitir ${tipoNota}`}>
      <button
        type="button"
        onClick={() => {
          notasNoBanco = [...notasNoBanco, nota(ordem.id, tipoNota === "NFC-e" ? "nfe" : "nfse")];
          onEmitido();
        }}
      >
        Nota autorizada
      </button>
      <button type="button" onClick={onFechar}>
        Fechar a janela da nota
      </button>
    </div>
  ),
}));

// A janela de cancelar de mentira: "Nota cancelada" marca a nota como
// cancelada no "banco" e chama o onCancelado, como a de verdade.
vi.mock("@/pages/notas-fiscais/CancelarNotaModal", () => ({
  CancelarNotaModal: ({
    arquivo,
    onCancelado,
    onFechar,
  }: {
    arquivo: NotaFiscalArquivo;
    onCancelado: () => void;
    onFechar: () => void;
  }) => (
    <div role="dialog" aria-label="Cancelar a nota">
      <button
        type="button"
        onClick={() => {
          notasNoBanco = notasNoBanco.map((n) =>
            n.id === arquivo.id ? ({ ...n, status: "cancelado" } as NotaFiscalArquivo) : n,
          );
          onCancelado();
          onFechar();
        }}
      >
        Nota cancelada
      </button>
    </div>
  ),
}));

const operador: Partial<Operador> = {
  id: "op",
  admin: true,
  permissoes: ["ordens_servico", "clientes"],
};
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual: { id: "loja-a", nome: "Loja Exemplo" } }),
}));

const { OrdensServicoPage } = await import("./OrdensServicoPage");

beforeAll(() => {
  URL.createObjectURL = () => "blob:pdf";
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
vigiarFormDentroDeForm();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 12, 0));
  ordens = [os("os141", 141, [SERVICO])];
  notasNoBanco = [];
  buscarNotas.mockReset().mockImplementation(buscaDeVerdade);
});

async function montar() {
  render(
    <MemoryRouter>
      <OrdensServicoPage />
    </MemoryRouter>,
  );
  await screen.findAllByRole("button", { name: /^Emitir nota — OS/ });
  return userEvent.setup();
}

/** A linha da OS na lista (o <li> com o cliente dela). */
function linha(numero: number) {
  const li = screen
    .getAllByText(`Cliente Exemplo ${numero}`)
    .map((el) => el.closest("li"))
    .find((el) => el !== null);
  if (!li) throw new Error(`linha da OS ${numero} não achada`);
  return li as HTMLElement;
}

async function emitirPelaTrilha(user: ReturnType<typeof userEvent.setup>, rotulo: "Emitir NFC-e" | "Emitir NFS-e") {
  await user.click(await screen.findByRole("button", { name: rotulo }));
  await user.click(screen.getByRole("button", { name: "Nota autorizada" }));
  await user.click(screen.getByRole("button", { name: "Fechar a janela da nota" }));
}

async function voltar(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole("button", { name: "Voltar" })[0]);
}

function esperarFinalizada(numero: number) {
  return waitFor(() => {
    const tr = linha(numero);
    expect(within(tr).getByText("Finalizada")).toBeInTheDocument();
    expect(within(tr).queryByText(/falta NF/)).toBeNull();
    expect(within(tr).getByRole("button", { name: `Nota do cliente — OS ${numero}` })).toBeInTheDocument();
  });
}

describe("OrdensServicoPage — a lista depois de emitir a nota (#1387)", () => {
  it("principal: emitir a NFS-e dentro da OS e voltar mostra 'Finalizada' e 'Nota do cliente', sem remontar", async () => {
    const user = await montar();
    expect(within(linha(141)).getByText(/falta NFS-e/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await emitirPelaTrilha(user, "Emitir NFS-e");
    await voltar(user);
    await esperarFinalizada(141);
    expect(screen.queryByRole("button", { name: "Emitir nota — OS 141" })).toBeNull();
  });

  it("a página fica sabendo da nota ainda com a OS aberta (aviso na emissão, não só ao voltar)", async () => {
    ordens = [os("os141", 141, [SERVICO]), os("os142", 142, [SERVICO])];
    const user = await montar();
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await user.click(await screen.findByRole("button", { name: "Emitir NFS-e" }));
    const antes = buscarNotas.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Nota autorizada" }));
    // A trilha busca só a OS dela; a página, as da lista inteira (as duas).
    await waitFor(() =>
      expect(buscarNotas.mock.calls.slice(antes).some(([ids]) => (ids as string[]).length === 2)).toBe(true),
    );
  });

  it("duas notas: emitir só a NFC-e não finaliza cedo; emitir a NFS-e depois finaliza", async () => {
    ordens = [os("os141", 141, [PECA, SERVICO])];
    const user = await montar();
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await emitirPelaTrilha(user, "Emitir NFC-e");
    await voltar(user);
    await waitFor(() => expect(within(linha(141)).getByText(/falta NFS-e/)).toBeInTheDocument());
    expect(within(linha(141)).queryByText(/NFC-e/)).toBeNull();
    expect(within(linha(141)).queryByText("Finalizada")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await emitirPelaTrilha(user, "Emitir NFS-e");
    await voltar(user);
    await esperarFinalizada(141);
  });

  it("erro na emissão (a janela fecha sem emitir): continua 'falta NFS-e' e 'Emitir nota'", async () => {
    const user = await montar();
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await user.click(await screen.findByRole("button", { name: "Emitir NFS-e" }));
    await user.click(screen.getByRole("button", { name: "Fechar a janela da nota" }));
    await voltar(user);
    await waitFor(() => expect(within(linha(141)).getByText(/falta NFS-e/)).toBeInTheDocument());
    expect(within(linha(141)).queryByText("Finalizada")).toBeNull();
    expect(screen.getByRole("button", { name: "Emitir nota — OS 141" })).toBeInTheDocument();
  });

  it("cancelar a nota pela faixa da OS depois de emitir: a lista volta a mostrar a falta", async () => {
    // Duas OS: a busca da página (as duas) não se confunde com a da trilha (uma).
    ordens = [os("os141", 141, [SERVICO]), os("os142", 142, [SERVICO])];
    const user = await montar();
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await emitirPelaTrilha(user, "Emitir NFS-e");
    await voltar(user);
    await esperarFinalizada(141);
    // Abre a OS pela própria linha (aba Detalhes, onde fica a faixa).
    await user.click(linha(141).querySelector("button") as HTMLElement);
    await user.click(await screen.findByRole("button", { name: "Cancelar a nota" }));
    const antes = buscarNotas.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Nota cancelada" }));
    // O aviso do cancelamento (onNotaCancelada) já busca as notas da página.
    await waitFor(() =>
      expect(buscarNotas.mock.calls.slice(antes).some(([ids]) => (ids as string[]).length === 2)).toBe(true),
    );
    await voltar(user);
    await waitFor(() => expect(within(linha(141)).getByText(/falta NFS-e/)).toBeInTheDocument());
    expect(within(linha(141)).queryByText("Finalizada")).toBeNull();
    expect(screen.getByRole("button", { name: "Emitir nota — OS 141" })).toBeInTheDocument();
  });

  it("duas OS seguidas: uma não contamina a outra", async () => {
    ordens = [os("os141", 141, [SERVICO]), os("os142", 142, [PECA, SERVICO])];
    const user = await montar();
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await emitirPelaTrilha(user, "Emitir NFS-e");
    await voltar(user);
    await esperarFinalizada(141);

    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 142" }));
    await emitirPelaTrilha(user, "Emitir NFC-e");
    await voltar(user);
    await waitFor(() => expect(within(linha(142)).getByText(/falta NFS-e/)).toBeInTheDocument());
    expect(within(linha(142)).queryByText("Finalizada")).toBeNull();
    await esperarFinalizada(141);
  });

  it("pior caso: a busca da emissão falha e a do voltar funciona — a lista finaliza mesmo assim", async () => {
    // Duas OS: a busca da página (as duas) não se confunde com a da trilha (uma).
    ordens = [os("os141", 141, [SERVICO]), os("os142", 142, [SERVICO])];
    const user = await montar();
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await user.click(await screen.findByRole("button", { name: "Emitir NFS-e" }));
    // Daqui em diante a busca da lista inteira falha uma vez (a da emissão).
    let falhouUma = false;
    buscarNotas.mockImplementation((ids: string[]) => {
      if (!falhouUma && ids.length === 2 && notasNoBanco.length > 0) {
        falhouUma = true;
        return Promise.reject(new Error("rede caiu"));
      }
      return buscaDeVerdade(ids);
    });
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    await user.click(screen.getByRole("button", { name: "Nota autorizada" }));
    await user.click(screen.getByRole("button", { name: "Fechar a janela da nota" }));
    await voltar(user);
    await esperarFinalizada(141);
    erro.mockRestore();
  });

  it("pior caso: as duas buscas falham — a tela não quebra e mantém 'falta NFS-e'", async () => {
    const user = await montar();
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await user.click(await screen.findByRole("button", { name: "Emitir NFS-e" }));
    // Depois do "Nota autorizada", toda busca de notas falha: a da trilha, a
    // do aviso pra página e a do voltar.
    let depoisDaNota = false;
    buscarNotas.mockImplementation((ids: string[]) =>
      depoisDaNota ? Promise.reject(new Error("rede caiu")) : buscaDeVerdade(ids),
    );
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    depoisDaNota = true;
    await user.click(screen.getByRole("button", { name: "Nota autorizada" }));
    await user.click(screen.getByRole("button", { name: "Fechar a janela da nota" }));
    await voltar(user);
    await act(async () => {});
    expect(within(linha(141)).getByText(/falta NFS-e/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Emitir nota — OS 141" })).toBeInTheDocument();
    erro.mockRestore();
  });

  it("abrir e voltar sem mexer: a busca digitada continua", async () => {
    ordens = [os("os141", 141, [SERVICO]), os("os142", 142, [SERVICO])];
    const user = await montar();
    const busca = screen.getAllByRole("searchbox")[0] ?? screen.getAllByRole("textbox")[0];
    await user.type(busca, "141");
    await waitFor(() => expect(screen.queryByText("Cliente Exemplo 142")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Emitir nota — OS 141" }));
    await voltar(user);
    expect(await screen.findByDisplayValue("141")).toBeInTheDocument();
    expect(screen.queryByText("Cliente Exemplo 142")).toBeNull();
  });
});

describe("OrdensServicoPage — venda de balcão aberta pela lista (#1387)", () => {
  it("emitir a NFC-e no detalhe da venda e voltar mostra 'Finalizada' na aba de vendas", async () => {
    ordens = [
      os("os141", 141, [SERVICO]),
      { ...os("v77", 77, [PECA]), tipo: "venda_balcao", veiculo_id: null, veiculo: null } as unknown as ReturnType<typeof os>,
    ];
    const user = await montar();
    await user.click(screen.getByRole("tab", { name: /Vendas de balcão/ }));
    const emitir = await screen.findByRole("button", { name: /^Emitir nota — .*77/ });
    await user.click(emitir);
    await emitirPelaTrilha(user, "Emitir NFC-e");
    await voltar(user);
    await waitFor(() => {
      const tr = linha(77);
      expect(within(tr).getByText("Finalizada")).toBeInTheDocument();
      expect(within(tr).queryByText(/falta NFC-e/)).toBeNull();
    });
    // Voltou pra mesma aba (a de vendas), não pra de OS.
    expect(screen.getByRole("tab", { name: /Vendas de balcão/ })).toHaveAttribute("aria-selected", "true");
  });

  it("cancelar a nota pela faixa do detalhe da venda também atualiza o painel do fechamento abaixo", async () => {
    ordens = [
      os("os141", 141, [SERVICO]),
      { ...os("v77", 77, [PECA]), tipo: "venda_balcao", veiculo_id: null, veiculo: null } as unknown as ReturnType<typeof os>,
    ];
    notasNoBanco = [nota("v77", "nfe")];
    const user = await montar();
    await user.click(screen.getByRole("tab", { name: /Vendas de balcão/ }));
    await screen.findByRole("button", { name: /^Nota do cliente — .*77/ });
    // Abre a venda pela própria linha (o primeiro botão dela).
    await user.click(linha(77).querySelector("button") as HTMLElement);
    await user.click(await screen.findByRole("button", { name: "Cancelar a nota" }));
    // Antes de cancelar, o painel não oferece emitir (a nota existe).
    expect(screen.queryByRole("button", { name: "Emitir NFC-e" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Nota cancelada" }));
    expect(await screen.findByRole("button", { name: "Emitir NFC-e" })).toBeInTheDocument();
  });
});

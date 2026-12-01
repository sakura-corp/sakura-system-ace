// @vitest-environment jsdom
/**
 * Visual novo, tarefa 12 (#990), pedido da Sofia de 15/11: a nota do cliente
 * fácil de achar. Na linha fica o botão que abre a nota (era "Ver DANFE"), e
 * nada do que existia some: o resto mora no "Mais ações", cada opção de baixar
 * dizendo o que baixa e pra quem.
 */
import { cleanup, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, within } from "@/testes/tela";
import type { NotaFiscalArquivo } from "@/types/notaFiscal";

const listarArquivos = vi.fn();
const baixarArquivo = vi.fn();
const excluirArquivo = vi.fn();
vi.mock("@/lib/notasFiscais", () => ({
  baixarArquivo: (...a: unknown[]) => baixarArquivo(...a),
  baixarZipDoMes: vi.fn(),
  enviarArquivo: vi.fn(),
  excluirArquivo: (...a: unknown[]) => excluirArquivo(...a),
  listarArquivos: (...a: unknown[]) => listarArquivos(...a),
  listarOrdensParaNotas: async () => [],
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("./CancelarNotaModal", () => ({
  CancelarNotaModal: ({ arquivo, perguntarAntes }: { arquivo: NotaFiscalArquivo; perguntarAntes?: boolean }) => (
    <p>
      janela de cancelar {arquivo.id}
      {perguntarAntes ? " (com a pergunta final)" : " (sem a pergunta final)"}
    </p>
  ),
}));
vi.mock("./NotaFiscalVisualModal", () => ({
  NotaFiscalVisualModal: ({ arquivo }: { arquivo: NotaFiscalArquivo }) => <p>janela do resumo {arquivo.id}</p>,
}));
vi.mock("./VerDanfeModal", () => ({
  VerDanfeModal: ({ arquivo }: { arquivo: NotaFiscalArquivo }) => <p>janela do PDF {arquivo.id}</p>,
}));

const operador = { id: "op", admin: true, permissoes: [] };
const lojaAtual = { id: "loja-a", nome: "Loja A" };
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ operador, lojaAtual }),
}));

const { ArquivosSection } = await import("./ArquivosSection");

function nota(id: string, extra: Partial<NotaFiscalArquivo>): NotaFiscalArquivo {
  return {
    id,
    loja_id: "loja-a",
    tipo: "nfe",
    competencia: "2026-11-01",
    nome_arquivo: `${id}.xml`,
    storage_path: `x/${id}.xml`,
    ordem_servico_id: null,
    operador_id: null,
    criado_em: "2026-11-10T15:00:00.000Z",
    origem: "automatica",
    numero: null,
    chave_acesso: null,
    status: "autorizado",
    focus_nfe_ref: "ref",
    ...extra,
  };
}

const AUTORIZADA = nota("autorizada", { numero: "2202" });
const CANCELADA = nota("cancelada", { status: "cancelado" });
const DE_FORA = nota("de-fora", { origem: "manual", status: null, focus_nfe_ref: null });
const DE_FORA_CANCELADA = nota("de-fora-cancelada", {
  origem: "manual",
  status: "cancelado",
  focus_nfe_ref: null,
});

beforeEach(() => {
  listarArquivos.mockReset();
  baixarArquivo.mockReset();
  excluirArquivo.mockReset();
  excluirArquivo.mockResolvedValue(undefined);
  listarArquivos.mockResolvedValue([AUTORIZADA, CANCELADA, DE_FORA, DE_FORA_CANCELADA]);
  // A lista carrega sozinha ao montar.
  renderizar(<ArquivosSection tipo="nfe" />);
});

function botaoDaLinha(id: string) {
  return screen.getByRole("button", { name: new RegExp(`— ${id}\\.xml$`) });
}

function abrirMaisAcoes(id: string) {
  fireEvent.click(screen.getByRole("button", { name: `Mais ações — a nota ${id}.xml` }));
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

describe("ArquivosSection — a linha da nota (visual novo, #990)", () => {
  it("a autorizada mostra 'Nota do cliente', que abre o PDF", async () => {
    expect(await screen.findByText("Nº 2202")).toBeInTheDocument();
    const botao = botaoDaLinha("autorizada");
    expect(botao).toHaveTextContent("Nota do cliente");
    fireEvent.click(botao);
    expect(screen.getByText("janela do PDF autorizada")).toBeInTheDocument();
  });

  it("a cancelada mostra 'Ver a nota' (o PDF), sem 'Cancelar nota' no menu", async () => {
    await screen.findByText("Nº 2202");
    const botao = botaoDaLinha("cancelada");
    expect(botao).toHaveTextContent("Ver a nota");
    fireEvent.click(botao);
    expect(screen.getByText("janela do PDF cancelada")).toBeInTheDocument();
    // Decisão da Sofia (20/11, revisão do #1126): nota cancelada não tem
    // versão pro cliente; o registro é o XML.
    expect(abrirMaisAcoes("cancelada")).toEqual(["Baixar o XML (pro contador)", "Excluir nota"]);
  });

  it("a feita fora e cancelada não abre a versão pro cliente: só o XML no menu", async () => {
    await screen.findByText("Nº 2202");
    expect(screen.queryByRole("button", { name: /— de-fora-cancelada\.xml$/ })).not.toBeInTheDocument();
    expect(abrirMaisAcoes("de-fora-cancelada")).toEqual(["Baixar o XML (pro contador)", "Excluir nota"]);
  });

  it("a feita fora abre o resumo do XML, que é o que existe pra ela", async () => {
    await screen.findByText("Nº 2202");
    fireEvent.click(botaoDaLinha("de-fora"));
    expect(screen.getByText("janela do resumo de-fora")).toBeInTheDocument();
    expect(abrirMaisAcoes("de-fora")).toEqual(["Baixar o XML (pro contador)", "Excluir nota"]);
  });

  it("nada sumiu do menu da autorizada, e o perigoso fica por último", async () => {
    await screen.findByText("Nº 2202");
    expect(abrirMaisAcoes("autorizada")).toEqual([
      "Versão para o cliente (resumo do XML)",
      "Baixar o XML (pro contador)",
      "Cancelar nota",
      "Excluir nota",
    ]);
    fireEvent.mouseDown(screen.getByRole("menuitem", { name: "Baixar o XML (pro contador)" }));
    expect(baixarArquivo).toHaveBeenCalledWith(AUTORIZADA);
  });

  it("o botão do mês diz que é o pacote do contador", async () => {
    await screen.findByText("Nº 2202");
    expect(screen.getByRole("button", { name: /Baixar os XML do mês, pro contador/ })).toBeInTheDocument();
  });

  it("'Excluir nota' pergunta na janela do programa, com o número, e não no confirm() do Windows", async () => {
    const confirmDoWindows = vi.spyOn(window, "confirm").mockReturnValue(true);
    await screen.findByText("Nº 2202");
    abrirMaisAcoes("autorizada");
    fireEvent.mouseDown(screen.getByRole("menuitem", { name: "Excluir nota" }));

    const pergunta = await screen.findByRole("dialog", { name: "Excluir a nota Nº 2202?" });
    // A autorizada avisa que excluir não desfaz a nota lá fora.
    expect(pergunta).toHaveTextContent(/continua valendo na SEFAZ/);
    expect(excluirArquivo).not.toHaveBeenCalled();
    fireEvent.click(within(pergunta).getByRole("button", { name: "Excluir nota" }));
    await vi.waitFor(() => expect(excluirArquivo).toHaveBeenCalledWith(AUTORIZADA));
    expect(confirmDoWindows).not.toHaveBeenCalled();
    confirmDoWindows.mockRestore();
  });

  it("'Cancelar nota' abre a janela com a pergunta final ligada (#1095)", async () => {
    // A janela sozinha é provada no CancelarNotaModal.test.tsx; aqui, que
    // Notas Fiscais liga a pergunta (se a ligação sumir, este teste reprova).
    await screen.findByText("Nº 2202");
    abrirMaisAcoes("autorizada");
    fireEvent.mouseDown(screen.getByRole("menuitem", { name: "Cancelar nota" }));
    expect(screen.getByText("janela de cancelar autorizada (com a pergunta final)")).toBeInTheDocument();
  });

  it("desistir na janela não exclui nada", async () => {
    await screen.findByText("Nº 2202");
    abrirMaisAcoes("cancelada");
    fireEvent.mouseDown(screen.getByRole("menuitem", { name: "Excluir nota" }));
    const pergunta = await screen.findByRole("dialog", { name: "Excluir a nota cancelada.xml?" });
    fireEvent.click(within(pergunta).getByRole("button", { name: "Cancelar" }));
    expect(excluirArquivo).not.toHaveBeenCalled();
  });
});

describe("ArquivosSection — o mês e a busca (molde de lista, #1095)", () => {
  const OUTUBRO = nota("de-outubro", { numero: "1990", competencia: "2026-10-01" });
  const COM_CLIENTE = nota("da-maria", {
    numero: "2210",
    ordem_servico: { numero: 148, tipo: "os", cliente: { nome: "Maria Souza" } },
  });

  beforeEach(() => {
    // Troca a tela montada no beforeEach de cima por uma com dois meses.
    cleanup();
    listarArquivos.mockResolvedValue([AUTORIZADA, COM_CLIENTE, OUTUBRO]);
    renderizar(<ArquivosSection tipo="nfe" />);
  });

  it("abre no mês mais novo; 'Todos os meses' mostra todas", async () => {
    expect(await screen.findByText("Nº 2202")).toBeInTheDocument();
    expect(screen.queryByText("Nº 1990")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Mês das notas" }), { target: { value: "todos" } });
    expect(screen.getByText("Nº 1990")).toBeInTheDocument();
  });

  it("a busca olha todos os meses: pelo número, pelo cliente ou pela OS", async () => {
    await screen.findByText("Nº 2202");
    const campo = screen.getByRole("searchbox", { name: "Buscar nota, em todos os meses" });
    fireEvent.change(campo, { target: { value: "1990" } });
    expect(screen.getByText("Nº 1990")).toBeInTheDocument();
    expect(screen.queryByText("Nº 2202")).toBeNull();
    fireEvent.change(campo, { target: { value: "maria" } });
    expect(screen.getByText("Nº 2210")).toBeInTheDocument();
    expect(screen.queryByText("Nº 1990")).toBeNull();
  });
});

// @vitest-environment jsdom
/**
 * "Cancelar nota" (#1095; #1079, item 1): cancelar desfaz a nota lá fora, na
 * SEFAZ ou na prefeitura, e não tem volta. Antes de mandar, a janela de
 * confirmar (`JanelaDeConfirmar`) diz QUAL nota: o número e o cliente. O
 * motivo (a justificativa de 15 letras) continua como era.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, within } from "@/testes/tela";
import type { NotaFiscalArquivo } from "@/types/notaFiscal";

const cancelarArquivoEmitido = vi.fn();
vi.mock("@/lib/notasFiscais", () => ({
  cancelarArquivoEmitido: (...a: unknown[]) => cancelarArquivoEmitido(...a),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const { CancelarNotaModal } = await import("./CancelarNotaModal");

const NOTA: NotaFiscalArquivo = {
  id: "n1",
  loja_id: "loja-a",
  tipo: "nfe",
  competencia: "2026-11-01",
  nome_arquivo: "nfce-2202.xml",
  storage_path: "x/nfce-2202.xml",
  ordem_servico_id: "os1",
  operador_id: null,
  criado_em: "2026-11-10T15:00:00.000Z",
  origem: "automatica",
  numero: "2202",
  chave_acesso: null,
  status: "autorizado",
  focus_nfe_ref: "ref",
  ordem_servico: { numero: 148, tipo: "os", cliente: { nome: "Maria Souza" } },
};

const MOTIVO = "Nota emitida com o valor errado";

function montar(arquivo: NotaFiscalArquivo = NOTA) {
  const onCancelado = vi.fn();
  const onFechar = vi.fn();
  const tela = renderizar(
    <CancelarNotaModal arquivo={arquivo} onFechar={onFechar} onCancelado={onCancelado} perguntarAntes />,
  );
  return { ...tela, onCancelado, onFechar };
}

describe("CancelarNotaModal", () => {
  beforeEach(() => {
    cancelarArquivoEmitido.mockReset();
    cancelarArquivoEmitido.mockResolvedValue(undefined);
  });

  it("a janela já diz qual nota: o número e o cliente", () => {
    montar();
    const janela = screen.getByRole("dialog");
    expect(janela).toHaveTextContent("Nº 2202");
    expect(janela).toHaveTextContent("Maria Souza");
  });

  it("cancelar passa pela janela de confirmar com o número da nota, e só então cancela", async () => {
    const { user, onCancelado } = montar();
    await user.type(screen.getByRole("textbox", { name: /Justificativa/ }), MOTIVO);
    await user.click(screen.getByRole("button", { name: "Cancelar nota" }));

    // Ainda não foi pra Focus NFe: primeiro a pergunta, com o número e o cliente.
    expect(cancelarArquivoEmitido).not.toHaveBeenCalled();
    const pergunta = screen.getByRole("dialog", { name: "Cancelar a nota Nº 2202 de Maria Souza?" });
    expect(pergunta).toHaveTextContent(MOTIVO);

    await user.click(within(pergunta).getByRole("button", { name: "Sim, cancelar a nota" }));
    expect(cancelarArquivoEmitido).toHaveBeenCalledTimes(1);
    expect(cancelarArquivoEmitido).toHaveBeenCalledWith(NOTA, MOTIVO);
    expect(onCancelado).toHaveBeenCalled();
  });

  it("desistir na janela de confirmar não cancela nada, e o motivo fica lá", async () => {
    const { user } = montar();
    const campo = screen.getByRole("textbox", { name: /Justificativa/ });
    await user.type(campo, MOTIVO);
    await user.click(screen.getByRole("button", { name: "Cancelar nota" }));
    const pergunta = screen.getByRole("dialog", { name: /Cancelar a nota Nº 2202 de/ });
    await user.click(within(pergunta).getByRole("button", { name: "Cancelar" }));

    expect(cancelarArquivoEmitido).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: /Cancelar a nota Nº 2202 de/ })).toBeNull();
    expect(screen.getByRole("textbox", { name: /Justificativa/ })).toHaveValue(MOTIVO);
  });

  it("motivo curto: o botão nem deixa chegar na pergunta", async () => {
    const { user } = montar();
    await user.type(screen.getByRole("textbox", { name: /Justificativa/ }), "curto");
    expect(screen.getByRole("button", { name: "Cancelar nota" })).toBeDisabled();
  });

  it("nota sem número: a pergunta usa o nome do arquivo", async () => {
    const { user } = montar({ ...NOTA, numero: null, ordem_servico: null });
    await user.type(screen.getByRole("textbox", { name: /Justificativa/ }), MOTIVO);
    await user.click(screen.getByRole("button", { name: "Cancelar nota" }));
    expect(screen.getByRole("dialog", { name: "Cancelar a nota nfce-2202.xml?" })).toBeInTheDocument();
  });

  it("sem a pergunta (OS e venda de balcão): o título e o botão de sempre, e cancela direto", async () => {
    const { user } = renderizar(<CancelarNotaModal arquivo={NOTA} onFechar={() => {}} onCancelado={() => {}} />);
    expect(screen.getByRole("dialog", { name: "Cancelar nota fiscal" })).toHaveTextContent("Nº 2202");
    await user.type(screen.getByRole("textbox", { name: /Justificativa/ }), MOTIVO);
    await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(cancelarArquivoEmitido).toHaveBeenCalledWith(NOTA, MOTIVO);
  });
});

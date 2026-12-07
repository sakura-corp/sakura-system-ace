// @vitest-environment jsdom
// #1000: o aviso de banco desatualizado é decidido pela versão que o programa
// já lê ao abrir. Este teste prova que o hook guarda o que leu (e esquece ao
// sair do login ou quando a leitura falha), sem consulta nova a cada erro.
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MENSAGEM_BANCO_DESATUALIZADO, guardarSituacaoDoEsquema, mensagemDeErro } from "@/lib/errors";
import { buscarVersaoDoBanco } from "@/lib/schemaVersao";
import { VERSAO_ESQUEMA_ESPERADA, situacaoDoEsquema } from "@/schemas/versaoEsquema";
import { useSituacaoDoEsquema } from "./useSituacaoDoEsquema";

vi.mock("@/lib/schemaVersao", () => ({ buscarVersaoDoBanco: vi.fn() }));

const VIEW_QUE_FALTA = {
  code: "PGRST205",
  message: "Could not find the table 'public.configuracoes_atendimento' in the schema cache",
};

afterEach(() => {
  cleanup();
  vi.mocked(buscarVersaoDoBanco).mockReset();
});

describe("useSituacaoDoEsquema guarda a situação pro aviso de banco desatualizado", () => {
  it("banco atrasado: o objeto que falta vira o aviso; ao sair do login, volta a mensagem original", async () => {
    vi.mocked(buscarVersaoDoBanco).mockResolvedValue(VERSAO_ESQUEMA_ESPERADA - 1);
    const { result, rerender } = renderHook(({ ativo }) => useSituacaoDoEsquema(ativo), {
      initialProps: { ativo: true },
    });
    await waitFor(() => expect(result.current.versaoBanco).toBe(VERSAO_ESQUEMA_ESPERADA - 1));
    expect(mensagemDeErro(VIEW_QUE_FALTA)).toBe(MENSAGEM_BANCO_DESATUALIZADO);

    rerender({ ativo: false });
    await waitFor(() => expect(result.current.estado).toBe("desconhecido"));
    expect(mensagemDeErro(VIEW_QUE_FALTA)).toBe(VIEW_QUE_FALTA.message);
  });

  it("banco em dia: a mensagem original", async () => {
    vi.mocked(buscarVersaoDoBanco).mockResolvedValue(VERSAO_ESQUEMA_ESPERADA);
    const { result } = renderHook(() => useSituacaoDoEsquema(true));
    await waitFor(() => expect(result.current.estado).toBe("em_dia"));
    expect(mensagemDeErro(VIEW_QUE_FALTA)).toBe(VIEW_QUE_FALTA.message);
  });

  it("a leitura falhou: esquece o atraso guardado antes e volta a mensagem original", async () => {
    // Um atraso guardado de antes (outra conexão, por exemplo) não pode sobrar.
    guardarSituacaoDoEsquema(situacaoDoEsquema(VERSAO_ESQUEMA_ESPERADA - 1));
    vi.mocked(buscarVersaoDoBanco).mockRejectedValue(new Error("sem rede"));
    const { result } = renderHook(() => useSituacaoDoEsquema(true));
    await waitFor(() => expect(buscarVersaoDoBanco).toHaveBeenCalled());
    await waitFor(() => expect(result.current.estado).toBe("desconhecido"));
    expect(mensagemDeErro(VIEW_QUE_FALTA)).toBe(VIEW_QUE_FALTA.message);
  });
});

// @vitest-environment jsdom
/** Sem conexão, só o que já foi aberto neste celular (#1339). */
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reiniciarConexaoParaTeste } from "@/hooks/useConexao";
import { renderizar, screen } from "@/testes/tela";
import { CorpoDaLeitura, JaAberto, useLeitura } from "./index";
import { TEMPO_LIMITE_LEITURA_NA_TELA_MS } from "./useLeitura";

let mudarARede: (estado: "falhou" | "respondeu") => void = () => {};
vi.mock("@/lib/supabase", () => ({
  supabase: {},
  aoMudarARede: (ouvinte: typeof mudarARede) => {
    mudarARede = (estado) => act(() => ouvinte(estado));
    return () => {};
  },
}));

const buscar = vi.fn<(id: string) => Promise<string>>();

function Os({ id }: { id: string }) {
  const leitura = useLeitura(`os:${id}`, () => buscar(id));
  return (
    <CorpoDaLeitura leitura={leitura} nuncaAberta="Esta OS ainda não foi aberta neste celular.">
      {(texto) => <p>{texto}</p>}
    </CorpoDaLeitura>
  );
}
const app = (id: string, dono = "operadora-a:loja1") => (
  <JaAberto dono={dono}>
    <Os id={id} />
  </JaAberto>
);

beforeEach(() => {
  reiniciarConexaoParaTeste();
  buscar.mockReset();
  buscar.mockImplementation(async (id) => `Itens da OS ${id}`);
});

describe("a leitura sem conexão", () => {
  it("a OS aberta antes da queda continua legível; a nunca aberta não abre nem é buscada", async () => {
    const { rerender } = renderizar(app("148"));
    expect(await screen.findByText("Itens da OS 148")).toBeInTheDocument();
    mudarARede("falhou");
    expect(screen.getByText("Itens da OS 148")).toBeInTheDocument();
    buscar.mockClear();
    rerender(app("149"));
    expect(screen.getByText("Esta OS ainda não foi aberta neste celular.")).toBeInTheDocument();
    rerender(app("148"));
    expect(screen.getByText("Itens da OS 148")).toBeInTheDocument();
    expect(buscar).not.toHaveBeenCalled();
  });

  it("quando a conexão volta, a que não abriu abre sozinha", async () => {
    renderizar(app("149"));
    mudarARede("falhou");
    expect(screen.getByText("Esta OS ainda não foi aberta neste celular.")).toBeInTheDocument();
    mudarARede("respondeu");
    expect(await screen.findByText("Itens da OS 149")).toBeInTheDocument();
  });

  it("a conexão caiu e voltou no meio: o dado que chegou é usado", async () => {
    let responder: (texto: string) => void = () => {};
    buscar.mockImplementationOnce(() => new Promise((r) => (responder = r)));
    buscar.mockImplementation(() => new Promise(() => {}));
    renderizar(app("149"));
    mudarARede("falhou");
    mudarARede("respondeu");
    await act(async () => responder("chegou na repetição"));
    expect(screen.getByText("chegou na repetição")).toBeInTheDocument();
  });

  it("outra pessoa ou outra loja não vê o que a anterior abriu", async () => {
    const { rerender } = renderizar(app("148"));
    await screen.findByText("Itens da OS 148");
    mudarARede("falhou");
    rerender(app("148", "operadora-b:loja1"));
    expect(screen.queryByText("Itens da OS 148")).not.toBeInTheDocument();
  });

  it("nada vai pro disco do celular", async () => {
    const gravar = vi.spyOn(Storage.prototype, "setItem");
    renderizar(app("148"));
    await screen.findByText("Itens da OS 148");
    expect(gravar).not.toHaveBeenCalled();
    gravar.mockRestore();
  });
});

describe("a carga que falhou com conexão", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it("a leitura pendurada não fica presa no esqueleto", async () => {
    vi.useFakeTimers();
    try {
      buscar.mockImplementation(() => new Promise(() => {}));
      renderizar(app("148"));
      expect(screen.getByText("Carregando...")).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(TEMPO_LIMITE_LEITURA_NA_TELA_MS));
      expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("diz o erro, e o 'Tentar de novo' busca outra vez", async () => {
    buscar.mockRejectedValueOnce(new Error("defeito inventado"));
    const { user } = renderizar(app("148"));
    await user.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Itens da OS 148")).toBeInTheDocument();
  });

  it("reabrir com erro mantém o que já estava aberto e avisa que não atualizou", async () => {
    const { rerender } = renderizar(app("148"));
    await screen.findByText("Itens da OS 148");
    rerender(app("149"));
    await screen.findByText("Itens da OS 149");
    buscar.mockRejectedValueOnce(new Error("defeito inventado"));
    rerender(app("148"));
    expect(await screen.findByText("Não atualizou agora")).toBeInTheDocument();
    expect(screen.getByText("Itens da OS 148")).toBeInTheDocument();
  });
});

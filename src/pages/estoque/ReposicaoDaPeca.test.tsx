// @vitest-environment jsdom
/**
 * Teste de TELA do bloco "Reposição" do perfil da peça (#1111): o ajuste da
 * peça é POR LOJA (embalagem, não repor, máximo, mínimo da loja).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor } from "@/testes/tela";
import type { ReposicaoDaPeca as Reposicao } from "@/types/configuracaoEstoque";
import type { Peca } from "@/types/peca";

const carregarReposicaoDaPeca = vi.fn();
const salvarReposicaoDaPeca = vi.fn();
vi.mock("@/lib/configuracaoEstoque", () => ({
  carregarReposicaoDaPeca: (...a: unknown[]) => carregarReposicaoDaPeca(...a),
  salvarReposicaoDaPeca: (...a: unknown[]) => salvarReposicaoDaPeca(...a),
}));

const { ReposicaoDaPeca } = await import("./ReposicaoDaPeca");

const PECA = { id: "p1", descricao: "Óleo 5W30", unidade: "L", estoque_minimo: 10 } as unknown as Peca;

const AJUSTE_DA_L1: Reposicao = { peca_id: "p1", loja_id: "l1", multiplo: 12, nao_repor: false, maximo: 48, minimo: 6 };

function campo(nome: RegExp) {
  const nomeDoCampo = new RegExp(`^${nome.source}`, "i");
  const tipo = /repor/i.test(nome.source) ? "checkbox" : "spinbutton";
  return screen.getByRole(tipo, { name: nomeDoCampo }) as HTMLInputElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  salvarReposicaoDaPeca.mockResolvedValue(undefined);
  carregarReposicaoDaPeca.mockImplementation(async (_p: string, loja: string) => (loja === "l1" ? AJUSTE_DA_L1 : null));
});

describe("ReposicaoDaPeca (#1111)", () => {
  it("carrega o ajuste da loja certa", async () => {
    renderizar(<ReposicaoDaPeca peca={PECA} lojaId="l1" />);
    await waitFor(() => expect(campo(/embalagem/).value).toBe("12"));
    expect(carregarReposicaoDaPeca).toHaveBeenCalledWith("p1", "l1");
    expect(campo(/máximo/).value).toBe("48");
    expect(campo(/mínimo desta loja/).value).toBe("6");
    expect(campo(/não repor/).checked).toBe(false);
  });

  it("sem ajuste: campos vazios e a dica diz o mínimo do cadastro da peça", async () => {
    renderizar(<ReposicaoDaPeca peca={PECA} lojaId="l2" />);
    await waitFor(() => expect(carregarReposicaoDaPeca).toHaveBeenCalledWith("p1", "l2"));
    await waitFor(() => expect(campo(/embalagem/).disabled).toBe(false));
    expect(campo(/embalagem/).value).toBe("");
    expect(screen.getByText(/o mínimo do cadastro da peça, 10/i)).toBeTruthy();
  });

  it("salvar manda os campos, com a peça e a loja", async () => {
    const { user } = renderizar(<ReposicaoDaPeca peca={PECA} lojaId="l2" />);
    await waitFor(() => expect(campo(/embalagem/).disabled).toBe(false));
    await user.type(campo(/embalagem/), "0.5");
    await user.type(campo(/máximo/), "20");
    await user.click(screen.getByRole("button", { name: /salvar/i }));
    await waitFor(() => expect(salvarReposicaoDaPeca).toHaveBeenCalledTimes(1));
    expect(salvarReposicaoDaPeca).toHaveBeenCalledWith({
      peca_id: "p1",
      loja_id: "l2",
      multiplo: 0.5,
      nao_repor: false,
      maximo: 20,
      minimo: null,
    });
  });

  it("'não repor' vai como true", async () => {
    const { user } = renderizar(<ReposicaoDaPeca peca={PECA} lojaId="l2" />);
    await waitFor(() => expect(campo(/embalagem/).disabled).toBe(false));
    expect(screen.getByText(/sai da sugestão de compra; continua vendendo/i)).toBeTruthy();
    await user.click(campo(/não repor/));
    await user.click(screen.getByRole("button", { name: /salvar/i }));
    await waitFor(() => expect(salvarReposicaoDaPeca).toHaveBeenCalled());
    expect(salvarReposicaoDaPeca.mock.calls[0][0]).toMatchObject({ nao_repor: true, multiplo: null });
  });

  it("trocar de loja recarrega: o ajuste de uma loja não aparece na outra", async () => {
    const { rerender } = renderizar(<ReposicaoDaPeca peca={PECA} lojaId="l1" />);
    await waitFor(() => expect(campo(/embalagem/).value).toBe("12"));
    rerender(<ReposicaoDaPeca peca={PECA} lojaId="l2" />);
    await waitFor(() => expect(carregarReposicaoDaPeca).toHaveBeenCalledWith("p1", "l2"));
    await waitFor(() => expect(campo(/embalagem/).value).toBe(""));
    expect(campo(/máximo/).value).toBe("");
  });

  it("embalagem zero não grava e mostra o motivo", async () => {
    const { user } = renderizar(<ReposicaoDaPeca peca={PECA} lojaId="l2" />);
    await waitFor(() => expect(campo(/embalagem/).disabled).toBe(false));
    await user.type(campo(/embalagem/), "0");
    await user.click(screen.getByRole("button", { name: /salvar/i }));
    expect(await screen.findByText(/maior que zero/i)).toBeTruthy();
    expect(salvarReposicaoDaPeca).not.toHaveBeenCalled();
  });

  it("caixa maior que o máximo não grava e mostra o motivo no máximo", async () => {
    const { user } = renderizar(<ReposicaoDaPeca peca={PECA} lojaId="l2" />);
    await waitFor(() => expect(campo(/embalagem/).disabled).toBe(false));
    await user.type(campo(/embalagem/), "12");
    await user.type(campo(/máximo/), "10");
    await user.click(screen.getByRole("button", { name: /salvar/i }));
    expect(await screen.findByText("O máximo precisa caber pelo menos uma embalagem.")).toBeTruthy();
    expect(salvarReposicaoDaPeca).not.toHaveBeenCalled();
  });

  it("erro ao salvar aparece na tela", async () => {
    salvarReposicaoDaPeca.mockRejectedValue(new Error("sem rede"));
    const { user } = renderizar(<ReposicaoDaPeca peca={PECA} lojaId="l2" />);
    await waitFor(() => expect(campo(/embalagem/).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: /salvar/i }));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});

// @vitest-environment jsdom
/** A abertura do app de celular (#1339): some quando carrega, e em 10 s diz a causa. */
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import { Abertura } from "./index";

vi.mock("@/lib/supabase", () => ({ supabase: {}, aoMudarARede: () => () => {} }));
vi.mock("@/lib/conexao", () => ({
  TEMPO_LIMITE_CONEXAO_MS: 10_000,
  conexaoAtual: () => ({ url: "https://oficina.invalid", chave: "chave-inventada" }),
}));

type Resultado = number | "caiu" | "pendurado";
let oficina: Resultado;
let site: Resultado;
let naRede: boolean;

const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const titulo = () => screen.queryByRole("heading", { level: 1 })?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers();
  oficina = site = "caiu";
  naRede = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => naRede);
  // O de verdade não anda com o relógio de mentira.
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controle = new AbortController();
    setTimeout(() => controle.abort(), ms);
    return controle.signal;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (endereco: string, opcoes: RequestInit) => {
      const resultado = endereco.startsWith("https://oficina.invalid") ? oficina : site;
      if (resultado === "pendurado") {
        await new Promise((_, falhar) => opcoes.signal?.addEventListener("abort", () => falhar(new Error("cancelado"))));
      }
      if (typeof resultado === "string") throw new TypeError("Failed to fetch");
      return new Response(null, { status: resultado });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a abertura", () => {
  it("espera até os 10 s sem acusar nada", async () => {
    renderizar(<Abertura aoTentar={() => {}} />);
    await passar(9_900);
    expect(titulo()).toBeNull();
    expect(screen.getByText("Abrindo...")).toBeInTheDocument();
  });

  it.each<[string, Resultado, Resultado, string]>([
    ["wi-fi ligado sem internet", "pendurado", "pendurado", "Sem internet neste celular"],
    ["servidor que nem responde", "pendurado", 200, "A oficina não respondeu"],
    ["chave recusada", 401, 200, "A oficina não respondeu"],
    ["servidor fora", "caiu", 200, "A oficina não respondeu"],
    ["servidor com defeito", 503, 200, "A oficina não respondeu"],
    ["tudo responde", 200, 200, "Está demorando mais que o normal"],
  ])("%s", async (_caso, daOficina, doSite, esperado) => {
    oficina = daOficina;
    site = doSite;
    renderizar(<Abertura aoTentar={() => {}} />);
    await passar(10_000);
    expect(titulo()).toBe(esperado);
  });

  it("celular sem rede nenhuma: diz logo, e tenta sozinho quando ela volta", async () => {
    naRede = false;
    const aoTentar = vi.fn();
    renderizar(<Abertura aoTentar={aoTentar} />);
    await passar(1_000);
    expect(titulo()).toBe("Sem internet neste celular");
    naRede = true;
    act(() => void window.dispatchEvent(new Event("online")));
    expect(aoTentar).toHaveBeenCalledOnce();
    expect(screen.getByText("Abrindo...")).toBeInTheDocument();
  });

  it("a rede caiu depois da pergunta: vale a de agora, e não a resposta guardada", async () => {
    oficina = site = 200;
    renderizar(<Abertura aoTentar={() => {}} />);
    await passar(8_000);
    naRede = false;
    act(() => void window.dispatchEvent(new Event("offline")));
    await passar(2_000);
    expect(titulo()).toBe("Sem internet neste celular");
  });

  it("a rede voltou depois da pergunta: pergunta de novo", async () => {
    renderizar(<Abertura aoTentar={() => {}} />);
    await passar(8_000);
    oficina = site = 200;
    act(() => void window.dispatchEvent(new Event("online")));
    await passar(2_000);
    expect(titulo()).toBe("Está demorando mais que o normal");
  });

  it("o carregamento desistiu antes: diz a causa sem esperar os 10 s", async () => {
    site = 200;
    renderizar(<Abertura falhou aoTentar={() => {}} />);
    await passar(100);
    expect(titulo()).toBe("A oficina não respondeu");
  });

  it("'Tentar de novo' volta pra abertura e conta outros 10 s", async () => {
    const aoTentar = vi.fn();
    renderizar(<Abertura aoTentar={aoTentar} />);
    await passar(10_000);
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(aoTentar).toHaveBeenCalledOnce();
    await passar(9_900);
    expect(titulo()).toBeNull();
    await passar(100);
    expect(titulo()).toBe("Sem internet neste celular");
  });

  it("as outras duas saídas só aparecem quando existem de verdade", async () => {
    const aoDigitarEndereco = vi.fn();
    const aoDesligar = vi.fn();
    const { rerender } = renderizar(<Abertura aoTentar={() => {}} />);
    await passar(10_000);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    rerender(<Abertura aoTentar={() => {}} aoDigitarEndereco={aoDigitarEndereco} aoDesligar={aoDesligar} />);
    fireEvent.click(screen.getByRole("button", { name: "Digitar o endereço" }));
    fireEvent.click(screen.getByRole("button", { name: "Desligar este celular" }));
    expect(aoDigitarEndereco).toHaveBeenCalledOnce();
    expect(aoDesligar).toHaveBeenCalledOnce();
  });
});

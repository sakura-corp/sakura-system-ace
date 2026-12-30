// @vitest-environment jsdom
/**
 * O movimento do app (#1333): o que dá pra provar sem navegador. O que se vê
 * (a animação ligada, desligada e os quadros) é do `conferir-celular.mjs`.
 */
import { act, render } from "@testing-library/react";
import { House, ClipboardList } from "lucide-react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor } from "@/testes/tela";
import { Casca } from "./Casca";
import { sentidoDa, useNavegar } from "./navegacao";
import { Folha, PlacaGrande, SeloMovel } from "./pecas";

const COM_FIM = { getComputedTiming: () => ({ endTime: 320 }) };
const EM_LACO = { getComputedTiming: () => ({ endTime: Infinity }) };

/** Um navegador que anima: devolve o "acabou" de cada animação. */
function comAnimacao() {
  const fins: (() => void)[] = [];
  Object.assign(HTMLElement.prototype, {
    getAnimations: () => [{ effect: COM_FIM, finished: new Promise<void>((fim) => fins.push(fim)) }],
  });
  return fins;
}
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
  vi.restoreAllMocks();
});

describe("pra que lado a tela entra", () => {
  it.each([
    ["/", "/os", false, "lado"],
    ["/os", "/os/148", false, "entrar"],
    ["/", "/os/148", false, "entrar"],
    ["/os/148", "/os", false, "voltar"],
    ["/os/148", "/", true, "voltar"],
    ["/os/148", "/", false, "lado"],
    ["/os/14", "/os/148", false, "lado"],
    ["/os", "/os", false, "lado"],
  ] as const)("de %s pra %s (voltar do aparelho: %s) = %s", (de, para, pop, sentido) => {
    expect(sentidoDa(de, para, pop)).toBe(sentido);
  });
});

const LUGARES = [
  { rota: "/", rotulo: "Início", titulo: "Início", icone: House },
  { rota: "/os", rotulo: "OS", titulo: "OS", icone: ClipboardList },
];

function Lista() {
  const { irPara } = useNavegar();
  return (
    <>
      {["147", "148", "148"].map((os, i) => (
        <button key={i} type="button" onClick={(e) => irPara(`/os/${os}`, e.currentTarget)}>
          <PlacaGrande placa={`PLACA ${i}`} viaja={os} />
        </button>
      ))}
    </>
  );
}

function Detalhe() {
  const { voltar } = useNavegar();
  return (
    <>
      <PlacaGrande placa="A PLACA" viaja="148" />
      <PlacaGrande placa="A MESMA, NO RESUMO" viaja="148" />
      <button type="button" onClick={() => voltar("/os")}>
        Voltar
      </button>
    </>
  );
}

function abrir(rota = "/os") {
  render(
    <MemoryRouter initialEntries={[rota]}>
      <Casca loja="Loja Exemplo" lugares={LUGARES}>
        <Routes>
          <Route path="/" element={<p>o início</p>} />
          <Route path="/os" element={<Lista />} />
          <Route path="/os/:numero" element={<Detalhe />} />
        </Routes>
      </Casca>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

describe("a placa viajando", () => {
  const noCaminho = () => document.querySelectorAll<HTMLElement>("[data-placa-no-caminho]");
  const esperando = () => document.querySelectorAll("[data-esperando-a-copia]");
  /** Cada placa num lugar, pra conferir de onde a cópia sai. */
  const LUGAR: Record<string, number> = { "PLACA 0": 10, "PLACA 1": 60, "PLACA 2": 200, "A PLACA": 20 };
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "MAIN" ? new DOMRect(0, 0, 360, 500) : new DOMRect(0, LUGAR[this.textContent ?? ""] ?? 0, 100, 40);
    });
  });

  it("uma cópia só, do cartão tocado, na ida e na volta, mesmo com a OS repetida na tela", async () => {
    const fins = comAnimacao();
    const user = abrir();
    await user.click(screen.getByText("PLACA 2"));
    expect(noCaminho()).toHaveLength(1);
    expect(noCaminho()[0]).toHaveTextContent("A PLACA");
    expect(noCaminho()[0]).toHaveAttribute("inert");
    expect(noCaminho()[0].style.getPropertyValue("--de-y")).toBe("180px"); // de 200 pra 20
    expect(esperando()).toHaveLength(1);
    await act(async () => fins[0]());
    expect(noCaminho()).toHaveLength(0);
    expect(esperando()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(noCaminho()).toHaveLength(1);
    expect(noCaminho()[0].style.getPropertyValue("--de-y")).toBe("-40px"); // de 20 pra 60
    await act(async () => fins[1]());
    expect(noCaminho()).toHaveLength(0);
  });

  it("sem animação, a placa já nasce no lugar", async () => {
    const user = abrir();
    await user.click(screen.getByText("PLACA 2"));
    expect(screen.getByText("A PLACA")).toBeInTheDocument();
    expect(noCaminho()).toHaveLength(0);
    expect(esperando()).toHaveLength(0);
  });

  it("placa meio escondida pela barra não viaja", async () => {
    comAnimacao();
    LUGAR["PLACA 2"] = 480;
    const user = abrir();
    await user.click(screen.getByText("PLACA 2"));
    expect(screen.getByText("A PLACA")).toBeInTheDocument();
    expect(noCaminho()).toHaveLength(0);
    LUGAR["PLACA 2"] = 200;
  });

  it("a tela diz de que lado entra, e o toque na barra não leva placa", async () => {
    comAnimacao();
    const user = abrir();
    const tela = () => document.querySelector("[data-tela]");
    await user.click(screen.getByText("PLACA 2"));
    expect(tela()).toHaveAttribute("data-entrando", "entrar");
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(tela()).toHaveAttribute("data-entrando", "voltar");
    await user.click(screen.getByRole("link", { name: "Início" }));
    expect(tela()).toHaveAttribute("data-entrando", "lado");
  });

  it("troca rápida: a cópia da troca anterior não fica por cima da tela nova", async () => {
    comAnimacao();
    const user = abrir();
    await user.click(screen.getByText("PLACA 2"));
    expect(noCaminho()).toHaveLength(1);
    await user.click(screen.getByRole("link", { name: "Início" }));
    expect(noCaminho()).toHaveLength(0);
  });

  it("cada troca faz uma tela nova, senão a entrada não recomeça", async () => {
    const user = abrir();
    const antes = document.querySelector("[data-tela]");
    await user.click(screen.getByText("PLACA 2"));
    expect(document.querySelector("[data-tela]")).not.toBe(antes);
  });

  it("aberto direto no detalhe, voltar leva pra lista", async () => {
    const user = abrir("/os/148");
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(await screen.findByText("PLACA 1")).toBeInTheDocument();
  });
});

describe("a casca", () => {
  it("passado o tempo da entrada, um bloco novo não repete o movimento", () => {
    vi.useFakeTimers();
    abrir();
    const tela = document.querySelector("[data-tela]")!;
    expect(tela).toHaveAttribute("data-entrando", "lado");
    act(() => void vi.advanceTimersByTime(800));
    expect(tela).not.toHaveAttribute("data-entrando");
    vi.useRealTimers();
  });

  it("o indicador fica no lugar aberto, também dentro do detalhe", async () => {
    const user = abrir("/os/148");
    const indicador = document.querySelector<HTMLElement>("[data-indicador]")!;
    expect(indicador.style.transform).toBe("translateX(100%)");
    await user.click(screen.getByRole("link", { name: "Início" }));
    expect(indicador.style.transform).toBe("translateX(0%)");
  });
});

describe("o selo trocando", () => {
  it("o anel só aparece quando o selo troca, e de novo a cada troca", () => {
    const { container, rerender } = render(<SeloMovel tipo="info" palavra="Em andamento" />);
    const selo = () => container.querySelector("[data-selo]")!;
    expect(selo()).not.toHaveClass("celular-selo-trocou");
    rerender(<SeloMovel tipo="info" palavra="Em andamento" />);
    expect(selo()).not.toHaveClass("celular-selo-trocou");
    rerender(<SeloMovel tipo="ok" palavra="Pronto" />);
    const primeiro = selo();
    expect(primeiro).toHaveClass("celular-selo-trocou");
    rerender(<SeloMovel tipo="ok" palavra="Entregue" />);
    expect(selo()).not.toBe(primeiro); // elemento novo: o anel recomeça
  });
});

describe("a folha descendo", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.querySelector("[data-miolo]")!.scrollTop = 0; // como no navegador: escondida, perde a rolagem
    };
  });
  const saindo = () => document.querySelector("[data-folha-saindo]");
  const folha = (
    <Folha titulo="Item" aoFechar={() => {}}>
      <input aria-label="Km" />
    </Folha>
  );

  it("sai com o que a pessoa digitou, sem dar pra tocar, e some no fim", async () => {
    const fins = comAnimacao();
    const { unmount } = render(folha);
    await userEvent.type(screen.getByLabelText("Km"), "48210");
    document.querySelector("[data-miolo]")!.scrollTop = 120;
    unmount();
    await waitFor(() => expect(saindo()).toBeInTheDocument());
    expect(saindo()).toHaveAttribute("inert");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(saindo()!.querySelector("input")!.value).toBe("48210");
    expect(saindo()!.querySelector("[data-miolo]")!.scrollTop).toBe(120);
    await act(async () => fins.forEach((fim) => fim()));
    expect(saindo()).not.toBeInTheDocument();
  });

  it("trocar uma folha por outra não desmarca a escolha da nova", async () => {
    const fins = comAnimacao();
    const passo = (n: number) => (
      <Folha key={n} titulo={`Passo ${n}`} aoFechar={() => {}}>
        <input type="radio" name="forma" aria-label={`Pix ${n}`} defaultChecked />
      </Folha>
    );
    const { rerender } = render(passo(1));
    rerender(passo(2));
    await waitFor(() => expect(saindo()).toBeInTheDocument());
    // No navegador, duas opções marcadas com o mesmo nome não convivem na página.
    expect(saindo()!.querySelector("input")).not.toHaveAttribute("name");
    expect(screen.getByLabelText("Pix 2")).toHaveAttribute("name", "forma");
    await act(async () => fins.forEach((fim) => fim()));
  });

  it("algo em laço dentro da folha não a prende na página", async () => {
    Object.assign(HTMLElement.prototype, { getAnimations: () => [{ effect: EM_LACO, finished: new Promise(() => {}) }] });
    const { unmount } = render(folha);
    unmount();
    await act(async () => {});
    expect(saindo()).not.toBeInTheDocument();
  });

  it("sem animação nenhuma, some na hora", async () => {
    const { unmount } = render(folha);
    unmount();
    await act(async () => {});
    expect(document.querySelector("dialog")).not.toBeInTheDocument();
    expect(saindo()).not.toBeInTheDocument();
  });
});

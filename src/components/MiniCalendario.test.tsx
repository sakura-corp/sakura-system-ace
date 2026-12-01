// @vitest-environment jsdom
//
// O calendário do Início tem altura FIXA (#1101): o mês muda, os eventos
// mudam, o "Voltar para hoje" aparece e some, e o que está embaixo dele não
// pode pular. Em jsdom não há layout, então o teste olha a ESTRUTURA que
// garante a altura (42 dias, a área dos compromissos com altura escrita, o
// botão dentro dessa área); as medidas de verdade vêm do navegador.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MiniCalendario, type EventoCalendario } from "./MiniCalendario";

beforeEach(() => {
  // A barra de rolagem própria (AreaRolavel) mede com ResizeObserver, que o jsdom não tem.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // "Hoje" é 30/11/2026: novembro de 2026 é o mês de hoje.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 30, 12));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function evento(dia: number, nome = `Evento ${dia}`): EventoCalendario {
  return { data: `2026-08-${String(dia).padStart(2, "0")}`, tipo: "feriado", nome };
}

function montar(ano: number, mes: number, eventos: EventoCalendario[] = []) {
  return render(<MiniCalendario ano={ano} mes={mes} eventos={eventos} aoMudarMes={() => {}} />);
}

function area(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>("[data-lista-compromissos]");
  if (!el) throw new Error("A área dos compromissos não existe");
  return el;
}

describe("MiniCalendario: altura fixa", () => {
  it("mostra sempre 6 semanas (42 dias): fevereiro de 2026 (28 dias, começa no domingo) e agosto de 2026 (6 semanas)", () => {
    const fev = montar(2026, 1);
    expect(fev.container.querySelectorAll("[data-dia]")).toHaveLength(42);
    cleanup();
    const ago = montar(2026, 7);
    expect(ago.container.querySelectorAll("[data-dia]")).toHaveLength(42);
  });

  it("a área dos compromissos existe e tem a MESMA altura escrita com 0, 1 e 5 eventos, em qualquer mês", () => {
    const alturas = new Set<string>();
    for (const [ano, mes, eventos] of [
      [2026, 1, []],
      [2026, 7, []],
      [2026, 7, [evento(3)]],
      [2026, 7, [evento(3), evento(4), evento(5), evento(6), evento(7)]],
      [2026, 10, []],
    ] as const) {
      const { container } = montar(ano, mes, [...eventos]);
      alturas.add(area(container).style.height);
      cleanup();
    }
    expect(alturas.size).toBe(1);
    expect([...alturas][0]).toMatch(/^\d+px$/);
  });

  it("sem compromissos, a área diz que não há nenhum (e não fica um buraco)", () => {
    const { container } = montar(2026, 10);
    expect(area(container).textContent).toContain("Nenhum compromisso");
  });

  it("com mais de 3 compromissos, todos estão na lista (que rola por dentro)", () => {
    const { container } = montar(2026, 7, [evento(3), evento(4), evento(5), evento(6), evento(7)]);
    expect(area(container).querySelectorAll("li")).toHaveLength(5);
  });

  it("'Voltar para hoje' aparece fora do mês de hoje, DENTRO da área fixa (não acrescenta altura)", () => {
    const { container } = montar(2026, 7);
    const botao = screen.getByRole("button", { name: "Voltar para hoje" });
    expect(area(container).contains(botao)).toBe(true);
  });

  it("no mês de hoje o botão não existe, e a área continua lá com a mesma altura", () => {
    const fora = montar(2026, 7);
    const alturaFora = area(fora.container).style.height;
    cleanup();
    const dentro = montar(2026, 10);
    expect(screen.queryByRole("button", { name: "Voltar para hoje" })).toBeNull();
    expect(area(dentro.container).style.height).toBe(alturaFora);
  });
});

describe("MiniCalendario: a lista dentro da área fixa", () => {
  it("rola por dentro mesmo com até 3 datas (um nome comprido que quebra de linha não vaza)", () => {
    const { container } = montar(2026, 7, [
      evento(3, "Vence: Conta de luz da loja de baixo (R$ 450,00)"),
      evento(10),
    ]);
    const area = container.querySelector("[data-lista-compromissos]") as HTMLElement;
    expect(area.querySelector(".overflow-y-auto li")).toBeTruthy();
  });
});

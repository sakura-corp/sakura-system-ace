// @vitest-environment jsdom
//
// O rodapé que um formulário de dentro da janela manda pro rodapé fixo do
// Modal (#1125): em zoom 125% a janela fica mais alta que a tela, e o botão
// principal só aparecia rolando. Os botões vão pra fora da parte que rola.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useId } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Modal } from "./Modal";
import { RodapeDaJanela } from "./RodapeDaJanela";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([
    {} as DOMRect,
  ] as unknown as DOMRectList);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Formulario({ aoEnviar }: { aoEnviar: () => void }) {
  const formId = useId();
  return (
    <form
      id={formId}
      onSubmit={(e) => {
        e.preventDefault();
        aoEnviar();
      }}
    >
      <input aria-label="Nome" />
      <RodapeDaJanela nota={<span>Confira o nome</span>}>
        <button type="button">Cancelar</button>
        <button type="submit" form={formId}>
          Salvar
        </button>
      </RodapeDaJanela>
    </form>
  );
}

describe("RodapeDaJanela", () => {
  it("dentro do Modal, os botões vão pro rodapé fixo, fora da parte que rola", async () => {
    await act(async () => {
      render(
        <Modal titulo="Cadastrar" onFechar={() => {}}>
          <Formulario aoEnviar={() => {}} />
        </Modal>,
      );
    });
    const salvar = screen.getByRole("button", { name: "Salvar" });
    const corpo = document.querySelector("[data-modal-corpo]");
    const rodape = document.querySelector("[data-modal-rodape]");
    expect(rodape).not.toBeNull();
    expect(rodape!.contains(salvar)).toBe(true);
    expect(corpo!.contains(salvar)).toBe(false);
    // A nota fica no rodapé também, à esquerda das ações.
    expect(rodape!.contains(screen.getByText("Confira o nome"))).toBe(true);
  });

  it("o Salvar do rodapé ainda envia o formulário de dentro do corpo", async () => {
    const aoEnviar = vi.fn();
    await act(async () => {
      render(
        <Modal titulo="Cadastrar" onFechar={() => {}}>
          <Formulario aoEnviar={aoEnviar} />
        </Modal>,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(aoEnviar).toHaveBeenCalledTimes(1);
  });

  it("fora de uma janela (o formulário na página), fica onde está", () => {
    render(<Formulario aoEnviar={() => {}} />);
    const salvar = screen.getByRole("button", { name: "Salvar" });
    expect(salvar.closest("form")).not.toBeNull();
    expect(screen.getByText("Confira o nome").closest("form")).not.toBeNull();
  });

  it("o Tab dá a volta passando pelos botões do rodapé", async () => {
    await act(async () => {
      render(
        <Modal titulo="Cadastrar" onFechar={() => {}}>
          <Formulario aoEnviar={() => {}} />
        </Modal>,
      );
    });
    const salvar = screen.getByRole("button", { name: "Salvar" });
    salvar.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Fechar" }));
  });
});

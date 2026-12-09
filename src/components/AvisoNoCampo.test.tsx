// @vitest-environment jsdom
/**
 * O aviso no campo (#1106): colado embaixo do campo, aparece AO SAIR dele
 * (nunca enquanto digita, nem com a tela recém-aberta), com ícone + palavra +
 * cor de atenção (sem vermelho), no máximo um botão de conserto, e ligado ao
 * campo por `aria-describedby` pro leitor de tela ler junto.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { useId, useRef, useState } from "react";
import { renderizar, screen } from "@/testes/tela";
import { AvisoNoCampo, avisoDispensado, dispensarAviso, useAvisoAoSair } from "./AvisoNoCampo";

/** Um campo de km de mentira: avisa quando fica vazio. */
function CampoDeTeste({
  aoConsertar,
  consertoPreenche = false,
}: {
  aoConsertar?: () => void;
  /** O conserto preenche o campo: o aviso (e o botão) somem no clique. */
  consertoPreenche?: boolean;
}) {
  const [valor, setValor] = useState("");
  const campoRef = useRef<HTMLInputElement>(null);
  const aviso = useAvisoAoSair();
  const idDoAviso = useId();
  const frase = valor.trim() === "" ? "Falta a quilometragem. É ela que vale na garantia." : null;
  const visivel = aviso.mostrar && frase != null;
  return (
    <div>
      <label htmlFor="km">KM de entrada</label>
      <input
        id="km"
        ref={campoRef}
        value={valor}
        aria-describedby={visivel ? idDoAviso : undefined}
        onChange={(e) => {
          aviso.aoDigitar();
          setValor(e.target.value);
        }}
        onBlur={aviso.aoSair}
      />
      {visivel && (
        <AvisoNoCampo
          id={idDoAviso}
          frase={frase}
          acao={
            aoConsertar
              ? {
                  rotulo: "usar a última (84.200)",
                  aoClicar: () => {
                    aoConsertar();
                    if (consertoPreenche) setValor("84200");
                  },
                  focoVoltaPara: campoRef,
                }
              : undefined
          }
        />
      )}
      <button type="button">Outro campo</button>
    </div>
  );
}

afterEach(() => {
  localStorage.clear();
});

describe("AvisoNoCampo", () => {
  it("com a tela recém-aberta, nada aparece (mesmo com o campo vazio)", () => {
    renderizar(<CampoDeTeste />);
    expect(screen.queryByText(/Falta a quilometragem/)).not.toBeInTheDocument();
  });

  it("aparece ao sair do campo, não enquanto digita", async () => {
    const { user } = renderizar(<CampoDeTeste />);
    const campo = screen.getByRole("textbox", { name: "KM de entrada" });

    await user.click(campo);
    await user.type(campo, "8");
    await user.clear(campo);
    // Ainda dentro do campo: digitando, nada aparece.
    expect(screen.queryByText(/Falta a quilometragem/)).not.toBeInTheDocument();

    await user.tab();
    expect(screen.getByText(/Falta a quilometragem/)).toBeInTheDocument();

    // Voltou a digitar: o aviso sai da frente até sair do campo de novo.
    await user.click(campo);
    await user.type(campo, "1");
    await user.clear(campo);
    expect(screen.queryByText(/Falta a quilometragem/)).not.toBeInTheDocument();
  });

  it("o leitor de tela lê o aviso junto com o campo (aria-describedby)", async () => {
    const { user } = renderizar(<CampoDeTeste />);
    const campo = screen.getByRole("textbox", { name: "KM de entrada" });
    await user.click(campo);
    await user.tab();
    expect(campo).toHaveAccessibleDescription(
      "Confira: Falta a quilometragem. É ela que vale na garantia.",
    );
  });

  it("tem ícone, a palavra 'Confira' e a cor de atenção, nunca a de perigo", async () => {
    const { user } = renderizar(<CampoDeTeste />);
    await user.click(screen.getByRole("textbox", { name: "KM de entrada" }));
    await user.tab();
    const aviso = screen.getByText(/Falta a quilometragem/).closest("[data-aviso-no-campo]");
    expect(aviso).not.toBeNull();
    expect(aviso).toHaveClass("text-atencao");
    expect(aviso?.className).not.toMatch(/perigo/);
    expect(aviso?.querySelector("svg")).not.toBeNull();
    expect(aviso).toHaveTextContent(/^Confira:/);
  });

  it("o botão de conserto é um só, pequeno, e funciona pelo teclado", async () => {
    const aoConsertar = vi.fn();
    const { user } = renderizar(<CampoDeTeste aoConsertar={aoConsertar} />);
    await user.click(screen.getByRole("textbox", { name: "KM de entrada" }));
    await user.tab();
    const botoes = screen
      .getByText(/Falta a quilometragem/)
      .closest("[data-aviso-no-campo]")
      ?.querySelectorAll("button");
    expect(botoes).toHaveLength(1);
    const botao = screen.getByRole("button", { name: "usar a última (84.200)" });
    botao.focus();
    await user.keyboard("{Enter}");
    expect(aoConsertar).toHaveBeenCalledTimes(1);
  });

  it("é anunciado pelo leitor de tela quando aparece (role=status)", async () => {
    const { user } = renderizar(<CampoDeTeste />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.click(screen.getByRole("textbox", { name: "KM de entrada" }));
    await user.tab();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Confira: Falta a quilometragem. É ela que vale na garantia.",
    );
  });

  it("com botão, a frase diz o atalho pra voltar até ele (Shift+Tab)", async () => {
    const { user } = renderizar(<CampoDeTeste aoConsertar={vi.fn()} />);
    const campo = screen.getByRole("textbox", { name: "KM de entrada" });
    await user.click(campo);
    // O Tab que faz o aviso aparecer já passou do lugar do botão.
    await user.tab();
    const botao = screen.getByRole("button", { name: "usar a última (84.200)" });
    expect(botao).not.toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent(/Shift\+Tab volta pro botão/);
    // E o atalho funciona: Shift+Tab chega no botão.
    await user.tab({ shift: true });
    expect(botao).toHaveFocus();
  });

  it("sem botão, não fala de atalho nenhum", async () => {
    const { user } = renderizar(<CampoDeTeste />);
    await user.click(screen.getByRole("textbox", { name: "KM de entrada" }));
    await user.tab();
    expect(screen.getByRole("status")).not.toHaveTextContent(/Shift\+Tab/);
  });

  it("o botão que some devolve o foco pro campo, e não pro topo da página", async () => {
    const { user } = renderizar(<CampoDeTeste aoConsertar={vi.fn()} consertoPreenche />);
    const campo = screen.getByRole("textbox", { name: "KM de entrada" });
    await user.click(campo);
    await user.tab();
    await user.tab({ shift: true });
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("button", { name: "usar a última (84.200)" })).not.toBeInTheDocument();
    expect(campo).toHaveFocus();
  });

  it("o 'não avisar de novo' fica guardado neste computador, por chave", () => {
    expect(avisoDispensado("abaixo_do_custo:peca-1")).toBe(false);
    dispensarAviso("abaixo_do_custo:peca-1");
    expect(avisoDispensado("abaixo_do_custo:peca-1")).toBe(true);
    expect(avisoDispensado("abaixo_do_custo:peca-2")).toBe(false);
  });
});

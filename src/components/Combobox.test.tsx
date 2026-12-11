// @vitest-environment jsdom
/**
 * O Enter no campo de lista (#1096, achado da revisão): com a lista aberta e
 * NADA digitado, o Enter escolhia a primeira opção da lista inteira. Quem
 * passava pelos campos com Enter (o balcão) trocava a marca do carro, "Ford"
 * virava "Fiat", sem perceber. Agora, sem digitar e sem andar pelas setas, o
 * Enter só fecha a lista e mantém o que estava.
 */
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import { Combobox } from "./Combobox";
import { Modal } from "./Modal";

const OPCOES = ["Fiat", "Ford", "Volkswagen"].map((m) => ({ valor: m, rotulo: m }));

function Campo({ inicial, aoMudar }: { inicial: string; aoMudar: (v: string) => void }) {
  const [valor, setValor] = useState(inicial);
  return (
    <Combobox
      id="marca"
      opcoes={OPCOES}
      valor={valor}
      onMudar={(v) => {
        aoMudar(v);
        setValor(v);
      }}
      opcaoVazia="Sem marca"
      permitirLivre
    />
  );
}

function montar(inicial: string) {
  const aoMudar = vi.fn();
  const r = renderizar(<Campo inicial={inicial} aoMudar={aoMudar} />);
  return { ...r, aoMudar, campo: screen.getByRole("combobox") };
}

describe("Combobox — o Enter", () => {
  it("sem digitar nada, o Enter fecha a lista e NÃO troca o valor", async () => {
    const { user, aoMudar, campo } = montar("Ford");

    await user.click(campo);
    expect(campo).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Enter}");

    expect(aoMudar).not.toHaveBeenCalled();
    expect(campo).toHaveAttribute("aria-expanded", "false");
    expect(campo).toHaveValue("Ford");
  });

  it("andando pelas setas, o Enter escolhe a opção marcada", async () => {
    const { user, aoMudar, campo } = montar("Ford");

    await user.click(campo);
    // A 1ª posição é o "Sem marca"; uma seta pra baixo marca "Fiat".
    await user.keyboard("{ArrowDown}{Enter}");

    expect(aoMudar).toHaveBeenCalledWith("Fiat");
  });

  it("digitando, o Enter escolhe a primeira opção que bate", async () => {
    const { user, aoMudar, campo } = montar("");

    await user.click(campo);
    await user.keyboard("volks{Enter}");

    expect(aoMudar).toHaveBeenCalledWith("Volkswagen");
  });
});

/**
 * A lista cortada dentro da janela (#1236): o corpo do `Modal` rola, e a lista
 * presa dentro dele (`absolute`) só mostrava o pedaço que cabia; o resto ficava
 * atrás do rodapé. Agora ela é desenhada por cima da janela (`fixed`), na
 * posição do campo, e abre pra cima quando falta espaço embaixo. O jsdom não
 * desenha nada, então o lugar do campo é dito na mão; a prova no navegador de
 * verdade é a cena "27b-caixa-form-categoria" do `largura:telas`.
 */
describe("Combobox — a lista dentro da janela", () => {
  function montarNaJanela(lugarDoCampo: { top: number; bottom: number; left: number; width: number }) {
    const r = renderizar(
      <Modal titulo="Lançamento" onFechar={() => {}}>
        <Campo inicial="" aoMudar={() => {}} />
      </Modal>,
    );
    const campo = screen.getByRole("combobox");
    campo.getBoundingClientRect = () =>
      ({
        ...lugarDoCampo,
        right: lugarDoCampo.left + lugarDoCampo.width,
        height: lugarDoCampo.bottom - lugarDoCampo.top,
        x: lugarDoCampo.left,
        y: lugarDoCampo.top,
        toJSON: () => ({}),
      }) as DOMRect;
    return { ...r, campo };
  }

  it("abre por cima da janela, colada embaixo do campo e da largura dele", async () => {
    const { user, campo } = montarNaJanela({ top: 100, bottom: 144, left: 50, width: 300 });

    await user.click(campo);
    const lista = campo.nextElementSibling as HTMLElement;

    expect(lista.style.position).toBe("fixed");
    expect(lista.style.top).toBe("148px");
    expect(lista.style.left).toBe("50px");
    expect(lista.style.width).toBe("300px");
  });

  it("sem espaço embaixo, abre pra cima do campo", async () => {
    const altura = window.innerHeight;
    const { user, campo } = montarNaJanela({
      top: altura - 60,
      bottom: altura - 16,
      left: 50,
      width: 300,
    });

    await user.click(campo);
    const lista = campo.nextElementSibling as HTMLElement;

    expect(lista.style.position).toBe("fixed");
    expect(lista.style.top).toBe("");
    expect(lista.style.bottom).toBe("64px");
  });

  // Achado da revisão: um ancestral com `backdrop-filter` (o fundo da janela,
  // o `sakura-card`) vira a referência do `fixed`. No Windows instalado o fundo
  // da janela começa 40 px abaixo do topo (a barra própria), e a lista caía
  // 40 px longe do campo. Aqui a "caixa de referência" começa em (30, 40) e
  // termina no pé da tela, e o navegador de mentira desenha a lista a partir
  // dela: a lista tem que aparecer colada no campo mesmo assim.
  it("com a referência do fixed deslocada (barra do Windows), a lista continua colada no campo", async () => {
    const REFERENCIA = { left: 30, top: 40 };
    const original = HTMLElement.prototype.getBoundingClientRect;
    const espiao = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (!this.hasAttribute("data-combobox-lista")) return original.call(this);
        const s = this.style;
        const left = parseFloat(s.left) + REFERENCIA.left;
        const width = parseFloat(s.width);
        const height = 100;
        const top =
          s.top !== ""
            ? parseFloat(s.top) + REFERENCIA.top
            : window.innerHeight - parseFloat(s.bottom) - height;
        return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
      });
    try {
      const { user, campo } = montarNaJanela({ top: 100, bottom: 144, left: 50, width: 300 });

      await user.click(campo);
      const lista = campo.nextElementSibling as HTMLElement;
      const desenhada = lista.getBoundingClientRect();

      expect(desenhada.top).toBe(148);
      expect(desenhada.left).toBe(50);
    } finally {
      espiao.mockRestore();
    }
  });

  it("com a lista aberta, as setas e o Enter continuam escolhendo", async () => {
    const aoMudar = vi.fn();
    const { user } = renderizar(
      <Modal titulo="Lançamento" onFechar={() => {}}>
        <Campo inicial="" aoMudar={aoMudar} />
      </Modal>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(aoMudar).toHaveBeenCalledWith("Ford");
  });
});

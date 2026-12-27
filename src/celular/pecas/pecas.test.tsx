// @vitest-environment jsdom
/** As peças de toque do celular (#1331): o que cada uma garante sozinha. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { PodeGravarContext } from "@/hooks/usePodeGravar";
import { renderizar, screen, waitFor, within } from "@/testes/tela";
import { TEXTO_SO_CONSULTA } from "@/types/operador";
import {
  BarraDeAcao,
  CartaoNumeroMovel,
  Esqueleto,
  FaixaDeAvisos,
  Folha,
  SeloMovel,
  Tela,
  type AvisoDaFaixa,
} from "./index";

vi.mock("@/lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: true }));

/** O que o jsdom não tem: diz à peça se o fim da lista está à vista. */
let fimAVista: (aVista: boolean) => void;

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(aoMudar: (entradas: { isIntersecting: boolean }[]) => void) {
        fimAVista = (aVista) => act(() => aoMudar([{ isIntersecting: aVista }]));
      }
      observe() {}
      disconnect() {}
    },
  );
  // O jsdom não abre <dialog> como janela; o navegador de verdade é conferido
  // pelo `conferir-celular.mjs`.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

const AVISOS: AvisoDaFaixa[] = [
  { id: "a", tipo: "info", palavra: "Mensagem nova", texto: "O cliente respondeu." },
  { id: "b", tipo: "perigo", palavra: "Sem conexão", texto: "Só dá pra ver o que já foi aberto." },
  { id: "c", tipo: "atencao", palavra: "Falta preço", texto: "Uma peça está sem preço." },
];

describe("a faixa mostra um aviso por vez", () => {
  it("o mais grave vai na faixa, e os outros viram selo", () => {
    const { container } = renderizar(<FaixaDeAvisos avisos={AVISOS} />);
    expect(screen.getByText("Só dá pra ver o que já foi aberto.")).toBeInTheDocument();
    expect(screen.queryByText("Uma peça está sem preço.")).not.toBeInTheDocument();
    const selos = [...container.querySelectorAll("[data-selo]")].map((s) => s.textContent);
    expect(selos).toEqual(["Falta preço", "Mensagem nova"]);
  });

  it("sem aviso, não ocupa lugar", () => {
    const { container } = renderizar(<FaixaDeAvisos avisos={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("a tela com a barra de ação", () => {
  it("diz que há mais embaixo só enquanto o fim não aparece", () => {
    renderizar(
      <Tela titulo="OS" acao={{ rotulo: "Nova OS", aoTocar: () => {} }}>
        <p>cartão</p>
      </Tela>,
    );
    fimAVista(false);
    expect(screen.getByText("Mais embaixo")).toBeInTheDocument();
    fimAVista(true);
    expect(screen.queryByText("Mais embaixo")).not.toBeInTheDocument();
  });

  it("a barra fica fora do que rola", () => {
    renderizar(
      <Tela titulo="OS" acao={{ rotulo: "Nova OS", aoTocar: () => {} }}>
        <p>cartão</p>
      </Tela>,
    );
    const rolagem = screen.getByText("cartão").closest("[data-rolagem]") as HTMLElement;
    expect(within(rolagem).queryByRole("button", { name: "Nova OS" })).not.toBeInTheDocument();
  });

  it("ação com formulário envia o formulário", async () => {
    const enviar = vi.fn((e: React.FormEvent) => e.preventDefault());
    const { user } = renderizar(
      <Tela titulo="Km" acao={{ rotulo: "Salvar", formulario: "km", grava: false }}>
        <form id="km" onSubmit={enviar} />
      </Tela>,
    );
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(enviar).toHaveBeenCalledOnce();
  });
});

describe("a folha que sobe de baixo", () => {
  it("abre com nome, e o X, o fundo e o voltar do aparelho fecham", async () => {
    const aoFechar = vi.fn();
    const { user } = renderizar(
      <Folha titulo="Pastilha de freio" aoFechar={aoFechar}>
        <p>miolo</p>
      </Folha>,
    );
    const folha = screen.getByRole<HTMLDialogElement>("dialog", { name: "Pastilha de freio" });
    expect(folha.open).toBe(true);

    await user.click(screen.getByText("miolo"));
    expect(aoFechar).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(aoFechar).toHaveBeenCalledTimes(1);

    folha.showModal();
    await user.click(folha);
    expect(aoFechar).toHaveBeenCalledTimes(2);

    folha.showModal();
    act(() => folha.close()); // o navegador pode fechar sem perguntar
    expect(aoFechar).toHaveBeenCalledTimes(3);
  });

  it("quem chama segura o fechar (salvando): a folha continua aberta", async () => {
    const aoFechar = vi.fn();
    renderizar(<Folha titulo="Item" aoFechar={aoFechar}>x</Folha>);
    const folha = screen.getByRole<HTMLDialogElement>("dialog");
    // O Esc e o voltar do Android pedem antes de fechar.
    const pedido = new Event("cancel", { cancelable: true });
    act(() => void folha.dispatchEvent(pedido));
    expect(pedido.defaultPrevented).toBe(true);
    expect(aoFechar).toHaveBeenCalledTimes(1);
    // Num segundo pedido seguido, o navegador fecha mesmo assim.
    act(() => folha.close());
    await waitFor(() => expect(folha.open).toBe(true));
  });

  it("cancelar a escolha de um arquivo lá dentro não fecha a folha", () => {
    const aoFechar = vi.fn();
    renderizar(<Folha titulo="Item" aoFechar={aoFechar}><input type="file" aria-label="Foto" /></Folha>);
    act(() => void screen.getByLabelText("Foto").dispatchEvent(new Event("cancel", { bubbles: true })));
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("sobe pra cima do teclado do aparelho", () => {
    const area = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 });
    vi.stubGlobal("visualViewport", area);
    renderizar(<Folha titulo="Item" aoFechar={() => {}}>x</Folha>);
    const folha = screen.getByRole("dialog");
    expect(folha.style.marginBottom).toBe("0px");
    area.height -= 300;
    area.dispatchEvent(new Event("resize"));
    expect(folha.style.marginBottom).toBe("300px");
    expect(folha.style.maxHeight).toBe(`${area.height}px`);
  });

  it("tirada da tela por quem chamou, fecha (devolve o foco) sem avisar de novo", () => {
    const aoFechar = vi.fn();
    const fechou = vi.spyOn(HTMLDialogElement.prototype, "close");
    const { unmount } = renderizar(<Folha titulo="Item" aoFechar={aoFechar}>x</Folha>);
    unmount();
    expect(fechou).toHaveBeenCalled();
    expect(aoFechar).not.toHaveBeenCalled();
  });
});

describe("quem é só consulta", () => {
  const travado = (ui: React.ReactElement) =>
    renderizar(<PodeGravarContext.Provider value={false}>{ui}</PodeGravarContext.Provider>);

  it("lê na barra por que não pode, porque no toque não há dica", () => {
    travado(<BarraDeAcao acao={{ rotulo: "Salvar", formulario: "km" }} />);
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(screen.getByText(TEXTO_SO_CONSULTA)).toBeInTheDocument();
  });

  it("não vê a frase quando a ação só mostra", () => {
    travado(<BarraDeAcao acao={{ rotulo: "Ver a OS" }} />);
    expect(screen.queryByText(TEXTO_SO_CONSULTA)).not.toBeInTheDocument();
  });

  it("não grava pelo botão da faixa", () => {
    travado(<FaixaDeAvisos avisos={[{ ...AVISOS[2], acao: { rotulo: "Pôr o preço", aoTocar: () => {}, grava: true } }]} />);
    expect(screen.getByRole("button", { name: "Pôr o preço" })).toBeDisabled();
  });
});

describe("o aviso do topo", () => {
  it("a região existe vazia, e o Desfazer chama quem pediu", async () => {
    const aoDesfazer = vi.fn();
    const { user, rerender } = renderizar(<Tela titulo="OS">x</Tela>);
    const regiao = screen.getByRole("status");
    expect(regiao).toBeEmptyDOMElement();
    rerender(<Tela titulo="OS" aviso={{ texto: "Peça posta na OS", aoDesfazer, aoFechar: () => {} }}>x</Tela>);
    expect(regiao).toHaveTextContent("Peça posta na OS");
    await user.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(aoDesfazer).toHaveBeenCalledOnce();
  });
});

describe("o cartão de número", () => {
  it("tocar abre o detalhe, e o prejuízo tem sinal", async () => {
    const aoTocar = vi.fn();
    const { user } = renderizar(<CartaoNumeroMovel titulo="Ganho do mês" valor={-3344} aoTocar={aoTocar} />);
    const cartao = screen.getByRole("button", { name: /Ganho do mês/ });
    expect(cartao).toHaveTextContent("−R$ 3.344,00");
    await user.click(cartao);
    expect(aoTocar).toHaveBeenCalledOnce();
  });

  it("sem acesso não mostra número nenhum", () => {
    renderizar(<CartaoNumeroMovel titulo="Ganho do mês" valor={0} semAcesso="Sem acesso ao custo" />);
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
    expect(screen.getByText("Sem acesso ao custo")).toBeInTheDocument();
  });

  it("contagem não vira dinheiro", () => {
    renderizar(<CartaoNumeroMovel titulo="OS abertas" valor={1204} formato="contagem" />);
    expect(screen.getByText("1.204")).toBeInTheDocument();
  });
});

describe("selo e esqueleto", () => {
  it("o selo guarda o ícone e a palavra do selo do PC", () => {
    const { container } = renderizar(<SeloMovel tipo="atencao" palavra="Falta preço · não fatura" />);
    expect(screen.getByText("Falta preço · não fatura")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  it("a palavra vazia continua sem compilar, como no selo do PC", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // @ts-expect-error a palavra é obrigatória (regra 4 do visual)
    renderizar(<SeloMovel tipo="ok" palavra="" />);
    expect(screen.getByText("Certo")).toBeInTheDocument();
  });

  it("o esqueleto avisa que carrega e não se mexe", () => {
    const { container } = renderizar(<Esqueleto quantos={4} />);
    expect(screen.getByRole("status")).toHaveTextContent("Carregando");
    expect(container.querySelectorAll("[data-esqueleto]")).toHaveLength(4);
    expect(container.innerHTML).not.toMatch(/animate-/);
  });
});

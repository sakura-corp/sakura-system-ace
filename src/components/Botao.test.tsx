// @vitest-environment jsdom
//
// O Botao do visual novo (#990, tarefa 2). O que estes testes guardam é o
// COMPORTAMENTO que as telas vão herdar ao trocar o botão delas por este:
// não enviar formulário sem querer, não clicar desligado, e a regra 3 das
// cores (letra em cima do laranja é escura, nunca branca).

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Botao, LinkBotao } from "./Botao";
import { PodeGravarContext } from "@/hooks/usePodeGravar";
import { TEXTO_SO_CONSULTA } from "@/types/operador";

afterEach(cleanup);

function classesDe(elemento: Element): string[] {
  return (elemento.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
}

describe("Botao", () => {
  it("não envia o formulário em volta, a não ser que peçam", () => {
    const aoEnviar = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={aoEnviar}>
        <Botao>Cancelar</Botao>
        <Botao type="submit" variante="principal">
          Salvar
        </Botao>
      </form>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(aoEnviar).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(aoEnviar).toHaveBeenCalledTimes(1);
  });

  it("o principal é laranja com a letra ESCURA, nunca branca (regra 3)", () => {
    render(<Botao variante="principal">Faturar</Botao>);
    const classes = classesDe(screen.getByRole("button", { name: "Faturar" }));
    expect(classes).toContain("bg-acao");
    expect(classes).toContain("text-sobre-acao");
    expect(classes).not.toContain("text-white");
    expect(classes).not.toContain("text-texto");
  });

  it("o perigo é vermelho com letra branca, e desligado vira cinza legível", () => {
    render(
      <>
        <Botao variante="perigo">Confirmar cancelamento</Botao>
        <Botao variante="perigo" disabled>
          Sim, desfazer
        </Botao>
      </>,
    );
    const ligado = classesDe(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    expect(ligado).toContain("bg-red-600");
    expect(ligado).toContain("text-white");
    expect(ligado).not.toContain("bg-acao");
    const desligado = classesDe(screen.getByRole("button", { name: "Sim, desfazer" }));
    expect(desligado).toContain("disabled:bg-passar");
    expect(desligado).toContain("disabled:text-texto-2");
  });

  it("sem dizer a variante, sai o secundário: laranja é um por tela, e é escolha", () => {
    render(<Botao>Venda de balcão</Botao>);
    const classes = classesDe(screen.getByRole("button", { name: "Venda de balcão" }));
    expect(classes).not.toContain("bg-acao");
    expect(classes).toContain("border-linha-forte");
  });

  it("os três tamanhos têm as alturas das regras: 32, 40 e 48", () => {
    render(
      <>
        <Botao tamanho="pequeno">Pequeno</Botao>
        <Botao>Normal</Botao>
        <Botao tamanho="grande">Grande</Botao>
      </>,
    );
    expect(classesDe(screen.getByRole("button", { name: "Pequeno" }))).toContain("h-8");
    expect(classesDe(screen.getByRole("button", { name: "Normal" }))).toContain("h-10");
    expect(classesDe(screen.getByRole("button", { name: "Grande" }))).toContain("h-12");
  });

  it("ocupado: não clica de novo e avisa o leitor de tela", () => {
    const aoClicar = vi.fn();
    render(
      <Botao ocupado onClick={aoClicar}>
        Salvando
      </Botao>,
    );
    const botao = screen.getByRole("button", { name: "Salvando" });
    fireEvent.click(botao);
    expect(aoClicar).not.toHaveBeenCalled();
    expect(botao.getAttribute("aria-busy")).toBe("true");
  });

  it("só com ícone, o nome pro leitor de tela vem do aria-label", () => {
    render(<Botao soIcone aria-label="Mais ações" icone={<svg data-testid="icone" />} />);
    const botao = screen.getByRole("button", { name: "Mais ações" });
    expect(botao.querySelector('[data-testid="icone"]')).not.toBeNull();
  });

  it("o ícone vem antes do texto e não é lido duas vezes", () => {
    render(<Botao icone={<svg data-testid="icone" />}>Nova ordem de serviço</Botao>);
    const botao = screen.getByRole("button", { name: "Nova ordem de serviço" });
    const envelope = botao.querySelector('[data-testid="icone"]')?.parentElement;
    expect(envelope?.getAttribute("aria-hidden")).toBe("true");
    expect(botao.firstElementChild).toBe(envelope);
  });
});

describe("LinkBotao", () => {
  it("é um link de verdade (abre com Ctrl+clique), com a cara do botão", () => {
    render(
      <MemoryRouter>
        <LinkBotao to="/ordens-servico/nova" variante="principal">
          Nova ordem de serviço
        </LinkBotao>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Nova ordem de serviço" });
    expect(link.getAttribute("href")).toBe("/ordens-servico/nova");
    expect(classesDe(link)).toContain("bg-acao");
    expect(classesDe(link)).toContain("text-sobre-acao");
  });
});

describe("Botao — Só consulta (#1329)", () => {
  function montar(podeGravar: boolean) {
    render(
      <PodeGravarContext.Provider value={podeGravar}>
        <Botao type="submit">Salvar</Botao>
        <Botao grava>Excluir</Botao>
        <Botao>Imprimir</Botao>
        <Botao type="submit" grava={false}>
          Entrar
        </Botao>
      </PodeGravarContext.Provider>,
    );
  }
  const botao = (nome: string) => screen.getByRole("button", { name: nome }) as HTMLButtonElement;

  it("desliga o enviar e o que grava, com a frase", () => {
    montar(false);
    for (const nome of ["Salvar", "Excluir"]) {
      expect(botao(nome).disabled).toBe(true);
      expect(botao(nome).title).toBe(TEXTO_SO_CONSULTA);
    }
    expect(botao("Imprimir").disabled).toBe(false);
    expect(botao("Entrar").disabled).toBe(false);
  });

  it("quem pode gravar não vê diferença", () => {
    montar(true);
    for (const nome of ["Salvar", "Excluir", "Imprimir", "Entrar"]) {
      expect(botao(nome).disabled).toBe(false);
      expect(botao(nome).title).toBe("");
    }
  });
});

// @vitest-environment jsdom
/**
 * #1176: no ranking "O que me dá dinheiro", o item sem custo informado (peça
 * avulsa) leva à OS onde a peça está, que é onde se corrige o custo. Antes o
 * link ia pra lista do Estoque, onde a peça avulsa nem existe. Sem OS pra
 * abrir, fica o texto, sem link quebrado.
 */
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { screen, userEvent } from "@/testes/tela";
import type { LinhaLucro } from "@/schemas/lucratividade";
import { BlocoPorItem } from "./BlocoPorItem";

function linha(parcial: Partial<LinhaLucro>): LinhaLucro {
  return {
    descricao: "Pneu",
    tipo: "peca",
    quantidade: 1,
    receita: 800,
    custo: 600,
    margem: 200,
    custoNaoInformado: false,
    pecaId: "pneu",
    ordemSemCustoId: null,
    ...parcial,
  };
}

const farolSemCusto = linha({
  descricao: "Farol",
  receita: 500,
  custo: 0,
  margem: 500,
  custoNaoInformado: true,
  pecaId: null,
  ordemSemCustoId: "os-42",
});

function OndeEstou() {
  const local = useLocation();
  const pedido = local.state as { abrirOrdemId?: string; voltarAoFechar?: boolean } | null;
  return (
    <p>
      Fui pra {local.pathname}, abrir: {pedido?.abrirOrdemId}
      {pedido?.voltarAoFechar ? ", voltar pra Relações" : ""}
    </p>
  );
}

function montar(linhas: LinhaLucro[]) {
  return render(
    <MemoryRouter initialEntries={["/relatorios"]}>
      <Routes>
        <Route path="/relatorios" element={<BlocoPorItem linhas={linhas} />} />
        <Route path="/ordens-servico" element={<OndeEstou />} />
        <Route path="/estoque" element={<p>Fui pro Estoque</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("BlocoPorItem: o link do custo não informado (#1176)", () => {
  it("clicar em 'cadastre o custo da peça' abre a OS do item", async () => {
    const user = userEvent.setup();
    montar([linha({}), farolSemCusto]);

    const links = screen.getAllByRole("link", { name: "cadastre o custo da peça" });
    expect(links.length).toBeGreaterThan(0);
    await user.click(links[0]);

    expect(screen.getByText(/Fui pra/)).toHaveTextContent("Fui pra /ordens-servico, abrir: os-42, voltar pra Relações");
  });

  it("item sem OS pra abrir fica só com o texto, sem link quebrado", () => {
    montar([linha({}), { ...farolSemCusto, ordemSemCustoId: null }]);

    expect(screen.queryByRole("link", { name: /custo/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("informe o custo na OS").length).toBeGreaterThan(0);
  });

  it("item com custo não ganha link nenhum", () => {
    montar([linha({})]);
    expect(screen.queryByRole("link", { name: /custo/ })).not.toBeInTheDocument();
  });
});

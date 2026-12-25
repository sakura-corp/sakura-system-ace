// @vitest-environment jsdom
/**
 * Teste de TELA do Estoque sem "Ver custo e lucro" (#1328): custo, margem e
 * valor do estoque somem com uma frase (nunca viram zero nem "sem custo"), e
 * salvar o cadastro não apaga o custo que a pessoa não vê.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor } from "@/testes/tela";
import type { Peca } from "@/types/peca";

const atualizarPeca = vi.fn();
vi.mock("@/lib/pecas", () => ({
  atualizarPeca: (...a: unknown[]) => atualizarPeca(...a),
  criarPeca: vi.fn(),
  excluirPeca: vi.fn(),
  atualizarStatusPeca: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const { PerfilDaPeca } = await import("./PerfilDaPeca");
const { ProdutosSection } = await import("./ProdutosSection");
const { RelatoriosEstoqueSection } = await import("./RelatoriosEstoqueSection");

// O custo vem preenchido de propósito: é o banco antes da tranca.
const PECA = {
  id: "p1", codigo_interno: null, codigo_barras: null, descricao: "Filtro de óleo", marca: null, modelo: null,
  aplicacao: null, unidade: "UN", preco_custo: 20, preco_venda: 40, ncm: "84212300", cest: "0100100",
  cfop_padrao: "5102", origem: "0", cst_ou_csosn: "500", aliquota_icms: null, categoria_id: null,
  prazo_garantia_dias: null, estoque_minimo: null, medida: null, indice_carga_velocidade: null, dot: null,
  ativo: true, criado_em: "2026-01-01T00:00:00.000Z",
} as Peca;
const saldos = new Map([["p1", 3]]);
const recarregar = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  atualizarPeca.mockResolvedValue(undefined);
  Element.prototype.scrollIntoView = vi.fn();
});

function editar(verCusto: boolean) {
  return renderizar(
    <ProdutosSection
      pecas={[PECA]} categorias={[]} saldos={saldos} regime="simples_nacional" lojaId="l"
      onRecarregar={recarregar} avisoEstoqueInicial={null} onAvisoEstoqueInicial={vi.fn()}
      editarAoAbrir={PECA} verCusto={verCusto}
    />,
  );
}
const custo = () => screen.getByLabelText("Aquisição (custo)") as HTMLInputElement;
const salvar = () => screen.getByRole("button", { name: /^Salvar/ });

describe("Estoque sem ver o custo (#1328)", () => {
  it("editar: o campo do custo vem vazio, com a explicação, e salvar não o manda", async () => {
    const { user } = editar(false);
    expect(custo().value).toBe("");
    expect(screen.getByText(/Fica o que já está gravado/)).toBeTruthy();
    await user.click(salvar());
    await waitFor(() => expect(atualizarPeca).toHaveBeenCalledTimes(1));
    expect(atualizarPeca.mock.calls[0][1]).not.toHaveProperty("preco_custo");
    expect(atualizarPeca.mock.calls[0][1]).toMatchObject({ preco_venda: 40 });
  });

  it("editar: o campo do custo não aceita digitar (o que está gravado só troca quem vê)", async () => {
    const { user } = editar(false);
    expect(custo()).toBeDisabled();
    await user.type(custo(), "22");
    await user.click(salvar());
    await waitFor(() => expect(atualizarPeca).toHaveBeenCalledTimes(1));
    expect(atualizarPeca.mock.calls[0][1]).not.toHaveProperty("preco_custo");
  });

  it("com a permissão nada muda: o custo aparece e apagar grava vazio", async () => {
    const { user } = editar(true);
    expect(custo().value).toBe("20");
    expect(custo()).toBeEnabled();
    expect(screen.queryByText(/Fica o que já está gravado/)).toBeNull();
    await user.clear(custo());
    await user.click(salvar());
    await waitFor(() => expect(atualizarPeca).toHaveBeenCalledTimes(1));
    expect(atualizarPeca.mock.calls[0][1]).toMatchObject({ preco_custo: null });
  });

  it.each([
    [false, false],
    [true, true],
  ])("lista e perfil: margem e custo aparecem só com a permissão (%s)", (verCusto, aparece) => {
    renderizar(
      <>
        <ProdutosSection
          pecas={[PECA]} categorias={[]} saldos={saldos} regime={null} lojaId="l" onRecarregar={recarregar}
          avisoEstoqueInicial={null} onAvisoEstoqueInicial={vi.fn()} verCusto={verCusto}
        />
        <PerfilDaPeca
          peca={PECA} saldo={3} movimentos={[]} depositos={[]} categorias={[]} onVoltar={vi.fn()}
          onEditar={vi.fn()} onRecarregar={recarregar} verCusto={verCusto}
        />
      </>,
    );
    expect(screen.queryAllByText(/margem 50%/).length > 0).toBe(aparece);
    const preco = screen.getByRole("group", { name: "Preço de venda" }).textContent ?? "";
    expect(preco.includes("20,00")).toBe(aparece);
    expect(preco.includes('só com "Ver custo e lucro"')).toBe(!aparece);
    expect(preco).not.toContain("sem custo cadastrado");
  });

  it("relatórios: sem a permissão, o valor do estoque não vira R$ 0,00", () => {
    renderizar(<RelatoriosEstoqueSection pecas={[{ ...PECA, preco_custo: null }]} movimentos={[]} saldos={saldos} verCusto={false} />);
    expect(screen.getByText('só com "Ver custo e lucro"')).toBeTruthy();
    expect(screen.queryByText(/R\$/)).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Valor em estoque" })).toBeNull();
  });
});

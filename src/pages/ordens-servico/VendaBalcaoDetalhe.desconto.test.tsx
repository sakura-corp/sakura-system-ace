// @vitest-environment jsdom
/**
 * Tarefa #1323: a venda de balcão já registrada mostra por que o desconto foi
 * dado e quem deu, como a OS.
 */
import { expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import type { OrdemServico } from "@/types/os";

vi.mock("@/lib/configuracoes", () => ({ buscarTextoGarantia: async () => "" }));
vi.mock("./useFechamentoDaOrdem", () => ({
  useFechamentoDaOrdem: () => ({
    notas: [],
    recarregarNotas: vi.fn(),
    notaParaEmitir: null,
    setNotaParaEmitir: vi.fn(),
    proximaNota: null,
  }),
}));

const { VendaBalcaoDetalhe } = await import("./VendaBalcaoDetalhe");

it("mostra o motivo e quem deu só na peça com desconto; venda antiga diz que não tem motivo", async () => {
  const peca = { ordem_servico_id: "v1", tipo: "peca", quantidade: 1, preco_unitario: 100 };
  const venda = {
    id: "v1",
    numero: 7,
    tipo: "venda_balcao",
    status: "faturada",
    loja_id: "loja-1",
    data_abertura: "2026-12-01T10:00:00Z",
    cliente: { nome: "Cliente Exemplo" },
    itens: [
      { ...peca, id: "i1", descricao: "Bateria", desconto: 10, desconto_motivo: "cliente antigo", desconto_por_nome: "Operadora Exemplo" },
      { ...peca, id: "i2", descricao: "Palheta", desconto: 5 },
      { ...peca, id: "i3", descricao: "Lâmpada", desconto: 0 },
    ],
  } as unknown as OrdemServico;
  renderizar(<VendaBalcaoDetalhe ordem={venda} notas={[]} onFaturar={() => {}} onVoltar={() => {}} />);

  expect(await screen.findByText("Desconto: cliente antigo (por Operadora Exemplo)")).toBeInTheDocument();
  expect(screen.getAllByText(/^Desconto/)).toHaveLength(2);
  expect(screen.getByText("Desconto sem motivo registrado")).toBeInTheDocument();
});

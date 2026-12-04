// @vitest-environment jsdom
/**
 * Teste de TELA da engrenagem do Comprar (#1111): os 7 números da loja, com o
 * padrão à vista, o "voltar ao padrão" (campo vazio = `null` no banco) e o
 * salvar. A conta que usa os números é de src/schemas/estoque.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, screen, waitFor, within } from "@/testes/tela";

const carregarConfiguracaoDaLoja = vi.fn();
const salvarConfiguracaoDaLoja = vi.fn();
vi.mock("@/lib/configuracaoEstoque", () => ({
  carregarConfiguracaoDaLoja: (...a: unknown[]) => carregarConfiguracaoDaLoja(...a),
  salvarConfiguracaoDaLoja: (...a: unknown[]) => salvarConfiguracaoDaLoja(...a),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const { ConfiguracaoDoComprar } = await import("./ConfiguracaoDoComprar");

const SEM_NADA = {
  loja_id: "l1",
  prazo_padrao_dias: null,
  dias_entre_compras: null,
  folga_a: null,
  folga_b: null,
  folga_c: null,
  semanas_historico: null,
  dias_parado: null,
  meses_sobrando: null,
  alta_preco_percentual: null,
};

const TUDO_NULO = {
  prazo_padrao_dias: null,
  dias_entre_compras: null,
  folga_a: null,
  folga_b: null,
  folga_c: null,
  semanas_historico: null,
  dias_parado: null,
  meses_sobrando: null,
  alta_preco_percentual: null,
};

function abrir(aoSalvar = vi.fn().mockResolvedValue(true), aoFechar = vi.fn()) {
  const tela = renderizar(<ConfiguracaoDoComprar lojaId="l1" aoSalvar={aoSalvar} aoFechar={aoFechar} />);
  return { ...tela, aoSalvar, aoFechar };
}

describe("ConfiguracaoDoComprar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    carregarConfiguracaoDaLoja.mockResolvedValue(null);
    salvarConfiguracaoDaLoja.mockResolvedValue(undefined);
  });

  it("mostra os 7 números com o padrão de cada um", async () => {
    abrir();
    const janela = await screen.findByRole("dialog", { name: /ajustes do comprar/i });
    for (const nome of [
      /^prazo de entrega padrão/i,
      /^compra a cada/i,
      /^folga da letra A/i,
      /^folga da letra B/i,
      /^folga da letra C/i,
      /^semanas de histórico/i,
      /^parado/i,
      /^sobrando/i,
      /^alerta de alta de preço/i,
    ]) {
      expect(within(janela).getByLabelText(nome)).toBeInTheDocument();
    }
    expect(within(janela).getByLabelText(/^prazo de entrega padrão/i)).toHaveAttribute("placeholder", "7");
    expect(within(janela).getByLabelText(/^compra a cada/i)).toHaveAttribute("placeholder", "15");
    expect(within(janela).getByLabelText(/^semanas de histórico/i)).toHaveAttribute("placeholder", "12");
    expect(within(janela).getByLabelText(/^alerta de alta de preço/i)).toHaveAttribute("placeholder", "10");
    expect(within(janela).getAllByText(/^padrão:/i).length).toBeGreaterThanOrEqual(7);
  });

  it("mostra o que a loja já mudou", async () => {
    carregarConfiguracaoDaLoja.mockResolvedValue({ ...SEM_NADA, dias_entre_compras: 30 });
    abrir();
    expect(await screen.findByLabelText(/^compra a cada/i)).toHaveValue("30");
  });

  it("salva os números digitados e recarrega o Comprar", async () => {
    const { user, aoSalvar, aoFechar } = abrir();
    const campo = await screen.findByLabelText(/^compra a cada/i);
    await user.type(campo, "30");
    await user.click(screen.getByRole("button", { name: /^salvar$/i }));
    await waitFor(() => expect(salvarConfiguracaoDaLoja).toHaveBeenCalledTimes(1));
    expect(salvarConfiguracaoDaLoja).toHaveBeenCalledWith("l1", { ...TUDO_NULO, dias_entre_compras: 30 });
    await waitFor(() => expect(aoSalvar).toHaveBeenCalled());
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
  });

  it("voltar ao padrão esvazia o campo e manda null", async () => {
    carregarConfiguracaoDaLoja.mockResolvedValue({ ...SEM_NADA, dias_entre_compras: 30, folga_a: 9 });
    const { user } = abrir();
    const campo = await screen.findByLabelText(/^compra a cada/i);
    expect(campo).toHaveValue("30");
    await user.click(screen.getByRole("button", { name: /voltar ao padrão.*compra a cada/i }));
    expect(campo).toHaveValue("");
    await user.click(screen.getByRole("button", { name: /^salvar$/i }));
    await waitFor(() => expect(salvarConfiguracaoDaLoja).toHaveBeenCalled());
    expect(salvarConfiguracaoDaLoja).toHaveBeenCalledWith("l1", { ...TUDO_NULO, folga_a: 9 });
  });

  it("não grava número fora da faixa do banco", async () => {
    const { user } = abrir();
    await user.type(await screen.findByLabelText(/^alerta de alta de preço/i), "150");
    await user.type(screen.getByLabelText(/^compra a cada/i), "0");
    await user.click(screen.getByRole("button", { name: /^salvar$/i }));
    expect(await screen.findAllByText(/use um número inteiro de/i)).toHaveLength(2);
    expect(salvarConfiguracaoDaLoja).not.toHaveBeenCalled();
  });

  it("mostra o erro do banco e continua aberta", async () => {
    salvarConfiguracaoDaLoja.mockRejectedValue(new Error("sem permissão"));
    const { user, aoFechar } = abrir();
    await user.type(await screen.findByLabelText(/^compra a cada/i), "30");
    await user.click(screen.getByRole("button", { name: /^salvar$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/sem permissão/i);
    expect(aoFechar).not.toHaveBeenCalled();
  });
});

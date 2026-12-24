/**
 * Excluir loja (#1418): o programa pede UMA função do banco (`excluir_loja`,
 * 0109), que apaga a configuração e a loja numa transação só. Antes eram pedidos
 * soltos, e a recusa no fim deixava a loja sem a configuração.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const from = vi.fn();

vi.mock("./supabase", () => ({ supabase: { rpc, from } }));

const { excluirLoja } = await import("./lojas");

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ error: null });
  from.mockReset();
});

describe("excluirLoja", () => {
  it("faz um pedido só, e não apaga tabela nenhuma por fora", async () => {
    await excluirLoja("loja-1");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("excluir_loja", { p_loja_id: "loja-1" });
    expect(from).not.toHaveBeenCalled();
  });

  it("loja com dados: diz para deixar inativa", async () => {
    rpc.mockResolvedValue({ error: { code: "23503", message: "violates foreign key constraint" } });
    await expect(excluirLoja("loja-1")).rejects.toThrow("Deixe-a inativa");
  });

  it("a recusa do banco chega como veio, em português", async () => {
    const recusa = { code: "42501", message: "Só o dono da empresa exclui uma loja." };
    rpc.mockResolvedValue({ error: recusa });
    await expect(excluirLoja("loja-1")).rejects.toBe(recusa);
  });
});

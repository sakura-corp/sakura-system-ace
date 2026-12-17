// @vitest-environment jsdom
/**
 * Teste de TELA da janela do "Receber" (parecer de 14/12 na #1195): o valor
 * recebido diferente da conta nunca encerra a conta em silêncio.
 *
 * - A menos: a janela pergunta o que fazer com o restante. O que já vem
 *   escolhido é "continua a receber" (a conta fica pendente com o saldo);
 *   abater (perdoar) só com o clique na opção.
 * - A mais: só segue com a caixinha marcada ("o cliente pagou a mais").
 * - Igual: nada a perguntar.
 */
import { describe, expect, it, vi } from "vitest";
import { renderizar, screen } from "@/testes/tela";
import type { ContaReceber } from "@/types/contaReceber";
import { ReceberContaModal } from "./ReceberContaModal";

const conta = {
  id: "conta-1",
  loja_id: "loja-1",
  cliente_id: "cli-1",
  ordem_servico_id: null,
  descricao: "Conta de teste",
  valor: 100,
  vencimento: "2026-12-20",
  status: "pendente",
  cliente: { nome: "Cliente Exemplo" },
} as unknown as ContaReceber;

function montar() {
  const onConfirmar = vi.fn().mockResolvedValue(undefined);
  const resultado = renderizar(
    <ReceberContaModal conta={conta} hoje="2026-12-14" onConfirmar={onConfirmar} onFechar={vi.fn()} />,
  );
  return { ...resultado, onConfirmar };
}

async function digitarValor(user: ReturnType<typeof montar>["user"], valor: string) {
  const campo = screen.getByLabelText("Valor recebido");
  await user.clear(campo);
  await user.type(campo, valor);
}

const confirmar = (user: ReturnType<typeof montar>["user"]) =>
  user.click(screen.getByRole("button", { name: "Confirmar recebimento" }));

describe("ReceberContaModal — recebido diferente da conta", () => {
  it("igual à conta: não pergunta nada e manda sem escolha", async () => {
    const { user, onConfirmar } = montar();
    expect(screen.queryByRole("group", { name: /restante/i })).not.toBeInTheDocument();
    await confirmar(user);
    expect(onConfirmar).toHaveBeenCalledWith(100, "dinheiro", null);
  });

  it("a menos: o restante continua a receber, a não ser que escolha abater", async () => {
    const { user, onConfirmar } = montar();
    await digitarValor(user, "30");
    expect(screen.getByText(/R\$\s70,00 continua a receber nesta conta/)).toBeInTheDocument();
    await confirmar(user);
    expect(onConfirmar).toHaveBeenLastCalledWith(30, "dinheiro", "fica_pendente");

    await user.click(screen.getByRole("button", { name: /Abater o restante/ }));
    expect(screen.getByText(/fica registrado na conta/)).toBeInTheDocument();
    await confirmar(user);
    expect(onConfirmar).toHaveBeenLastCalledWith(30, "dinheiro", "abater");
  });

  it("a mais: só segue com o valor a mais confirmado", async () => {
    const { user, onConfirmar } = montar();
    await digitarValor(user, "110");
    await confirmar(user);
    expect(onConfirmar).not.toHaveBeenCalled();
    expect(screen.getByText(/Confirme o valor a mais/)).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /pagou R\$\s10,00 a mais/ }));
    await confirmar(user);
    expect(onConfirmar).toHaveBeenCalledWith(110, "dinheiro", "excedente");
  });
});

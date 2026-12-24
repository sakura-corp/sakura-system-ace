import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NovoItemOS } from "@/types/os";

// A gravação da venda de balcão (item FN-09). O que se testa aqui é a falha
// pela metade, que é onde uma venda de balcão custaria caro: o cliente está
// no balcão e o reflexo de quem vê erro é clicar de novo.
//   • falhou ao gravar → o banco não gravou nada (`criar_ordem`, #1326; a
//     prova é supabase/scripts/testar-criar-ordem.sql);
//   • falhou no pagamento → a venda FICA, e o erro diz pra faturar a que já
//     existe — registrar outra baixaria o estoque duas vezes.

const vendaGravada = {
  id: "venda-1",
  numero: 17,
  tipo: "venda_balcao",
  loja_id: "loja-1",
  cliente_id: "consumidor",
  status: "concluida",
};

// Gravar e faturar são funções do banco: o fake só guarda o que a lib mandou.
// `from` explode: a lib não grava nem apaga tabela por conta própria.
const rpcs: { nome: string; args: Record<string, unknown> }[] = [];
const falhar = { criar: false, faturar: false };
vi.mock("./supabase", () => ({
  supabase: {
    from: () => {
      throw new Error("a venda não grava tabela direto");
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcs.push({ nome, args });
      if (nome === "criar_ordem") {
        if (falhar.criar) return { data: null, error: { message: "falhou criar_ordem" } };
        return { data: vendaGravada, error: null };
      }
      if (falhar.faturar) return { data: null, error: new Error("sem rede") };
      return { data: null, error: null };
    },
  },
}));

const { registrarVendaBalcao, VendaSemFaturamentoError } = await import("./ordensServico");

const itens: NovoItemOS[] = [
  {
    tipo: "peca",
    peca_id: "palheta",
    servico_id: null,
    tecnico_id: null,
    descricao: "Palheta",
    quantidade: 2,
    preco_unitario: 35,
    desconto: 0,
  },
];
const pagamento = {
  pagamentos: [{ formaPagamento: "pix", valor: 70 }],
  parcelas: 1,
  previsaoRecebimento: null,
};

function registrar() {
  return registrarVendaBalcao(
    { cliente_id: "consumidor", vendedor_id: "func-1" },
    itens,
    pagamento,
    "op-1",
    "loja-1",
  );
}

beforeEach(() => {
  rpcs.length = 0;
  falhar.criar = false;
  falhar.faturar = false;
});

describe("registrarVendaBalcao", () => {
  it("grava a venda marcada como venda de balcão, já concluída e sem veículo", async () => {
    await registrar();
    expect(rpcs[0]).toMatchObject({
      nome: "criar_ordem",
      args: {
        p_ordem: {
          tipo: "venda_balcao",
          status: "concluida",
          veiculo_id: null,
          cliente_id: "consumidor",
          vendedor_id: "func-1",
          loja_id: "loja-1",
        },
        p_itens: itens,
      },
    });
  });

  it("fatura na hora, depois de gravar, numa chamada só ao banco", async () => {
    await registrar();
    expect(rpcs.map((r) => r.nome)).toEqual(["criar_ordem", "faturar_ordem"]);
    expect(rpcs[1].args).toMatchObject({
      p_ordem: "venda-1",
      p_total_da_tela: 70,
      p_operador: "op-1",
      p_receber_em: null,
    });
  });

  it("se a venda não grava, não fatura (e não há o que desfazer)", async () => {
    falhar.criar = true;
    await expect(registrar()).rejects.toMatchObject({ message: "falhou criar_ordem" });
    expect(rpcs.map((r) => r.nome)).toEqual(["criar_ordem"]);
  });

  it("se o pagamento falha, a venda FICA e o erro manda faturar a que existe", async () => {
    falhar.faturar = true;
    const erro = await registrar().catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(VendaSemFaturamentoError);
    expect((erro as Error).message).toMatch(/Venda 17 foi registrada/);
    expect((erro as Error).message).toMatch(/não registre a venda de novo/);
  });

  it("recusa venda sem peça antes de gravar qualquer coisa", async () => {
    await expect(
      registrarVendaBalcao({ cliente_id: "c", vendedor_id: null }, [], pagamento, "op", "loja"),
    ).rejects.toThrow(/nenhuma peça/);
    expect(rpcs).toHaveLength(0);
  });
});

import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calcularLinhasPagamento, type LinhaPagamentoValues } from "./faturamento";
import { somar } from "./dinheiro";
import { calcularTaxaDaMaquininha, type TaxaMaquininha } from "./taxaMaquininha";

/**
 * Paridade programa × banco do faturamento (Leva 9 · 0.5).
 *
 * O dinheiro do faturamento é calculado pela função `faturar_ordem` do banco
 * (migration 0106): o juro do parcelamento, o cobrado de cada forma, a taxa da
 * maquininha e as datas em que o cartão cai. O que o programa mostra ANTES de
 * confirmar é só prévia, e esta conta precisa dar o mesmo. Os mesmos casos de
 * `supabase/scripts/casos-faturamento.json` são lidos aqui e por
 * `supabase/scripts/testar-faturar-ordem-transacao.sql`: um arquivo só, dois
 * lados. Se uma das contas mudar sozinha, um dos dois testes reprova.
 *
 * Ficam de fora, de propósito, as contas que caem em meio centavo exato: o
 * banco arredonda pra cima (numeric), o programa pode cair um fio abaixo
 * (`dinheiro.ts`).
 */
interface Caso {
  nome: string;
  total: number;
  juros: { numero_parcelas: number; juros_percentual: number }[];
  taxas: TaxaMaquininha[];
  linhas: { forma: string; valor: number; parcelas: number }[];
  receber_em: string | null;
  dia: string;
  esperado?: Resultado;
}

interface Resultado {
  valor_cobrado: number;
  caixa: { forma: string; valor: number }[];
  taxas: {
    forma: string;
    parcelas: number;
    valor_taxa: number;
    valor_liquido: number;
    recebimentos: { numero: number; data_prevista: string; valor: number }[];
  }[];
  conta_receber: { valor: number; vencimento: string } | null;
}

const arquivo = JSON.parse(readFileSync("supabase/scripts/casos-faturamento.json", "utf8")) as {
  casos: Caso[];
};

function pelaConta(caso: Caso): Resultado {
  const linhas: LinhaPagamentoValues[] = caso.linhas.map((l) => ({
    formaPagamento: l.forma,
    valor: String(l.valor),
    parcelas: String(l.parcelas),
  }));
  const calculadas = calcularLinhasPagamento(
    linhas,
    caso.juros.map((j) => ({ ...j, loja_id: "loja-teste" })),
  );
  const valorCobrado = somar(calculadas.map((l) => l.valorCobrado));

  if (caso.receber_em) {
    return {
      valor_cobrado: valorCobrado,
      caixa: [],
      taxas: [],
      conta_receber: { valor: valorCobrado, vencimento: caso.receber_em },
    };
  }
  const taxas: Resultado["taxas"] = [];
  for (const l of calculadas) {
    const calculo = calcularTaxaDaMaquininha(l.valorCobrado, l.formaPagamento, l.parcelas, caso.taxas, caso.dia);
    if (!calculo.informada) continue;
    taxas.push({
      forma: calculo.forma,
      parcelas: calculo.parcelas,
      valor_taxa: calculo.valorTaxa,
      valor_liquido: calculo.valorLiquido,
      recebimentos: calculo.recebimentos.map((r) => ({
        numero: r.numero,
        data_prevista: r.dataPrevista,
        valor: r.valor,
      })),
    });
  }
  // Ordem fixa (forma, depois valor/parcelas): o banco não promete a ordem em que
  // as linhas do Caixa voltam, e comparar por ordem de leitura reprovaria à toa.
  const caixa = calculadas
    .map((l) => ({ forma: l.formaPagamento, valor: l.valorCobrado }))
    .sort((a, b) => a.forma.localeCompare(b.forma) || a.valor - b.valor);
  taxas.sort((a, b) => a.forma.localeCompare(b.forma) || a.parcelas - b.parcelas);
  return { valor_cobrado: valorCobrado, caixa, taxas, conta_receber: null };
}

describe("faturamento: a conta do programa dá o mesmo que a função do banco", () => {
  it("o arquivo de casos existe e não está vazio", () => {
    expect(arquivo.casos.length).toBeGreaterThanOrEqual(8);
  });

  for (const caso of arquivo.casos) {
    it(caso.nome, () => {
      expect(caso.esperado, "caso sem `esperado` no JSON").toBeDefined();
      expect(pelaConta(caso)).toEqual(caso.esperado);
    });
  }
});

// Gera o `esperado` dos casos novos no próprio JSON:
//   GERAR_ESPERADO=1 npx vitest run src/schemas/faturamento.paridadeSql.test.ts
// Revise o diff à mão antes de confiar (o esperado é a promessa, não o código).
if (process.env.GERAR_ESPERADO) {
  const comEsperado = arquivo.casos.map((c) => ({ ...c, esperado: pelaConta(c) }));
  writeFileSync("supabase/scripts/casos-faturamento.json", `${JSON.stringify({ casos: comEsperado }, null, 1)}\n`);
}

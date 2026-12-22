import { arredondarCentavo, formatarMoeda, repartirEmCentavos } from "./dinheiro";
import { z } from "zod";
import type { PagamentoOrdem } from "@/lib/ordensServico";
import type { JurosParcela } from "@/types/configuracao";
import { ehConsumidor } from "@/types/cliente";
import { FORMA_PAGAMENTO_LABEL, type ItemOS, type OrdemServico } from "@/types/os";
import type { Peca } from "@/types/peca";

const linhaPagamentoSchema = z.object({
  formaPagamento: z.string(),
  valor: z.string(),
  // Parcelas daquela forma de pagamento — só faz sentido no cartão de
  // crédito; nas outras formas fica sempre "1" (à vista).
  parcelas: z.string(),
});

export const MENSAGEM_ESCOLHA_A_FORMA = "Escolha a forma de pagamento.";

export const faturamentoFormSchema = z
  .object({
    recebidoAgora: z.boolean(),
    previsaoRecebimento: z.string(),
    dividirPagamento: z.boolean(),
    formaPagamento: z.string(),
    parcelas: z.string(),
    linhasPagamento: z.array(linhaPagamentoSchema),
  })
  // A forma começa vazia (#1106): quem recebe escolhe. Só o pagamento dividido
  // e recebido agora dispensa a forma única, porque cada linha tem a sua.
  .superRefine((valores, ctx) => {
    const usaFormaUnica = !(valores.recebidoAgora && valores.dividirPagamento);
    if (usaFormaUnica && valores.formaPagamento.trim() === "") {
      ctx.addIssue({ code: "custom", path: ["formaPagamento"], message: MENSAGEM_ESCOLHA_A_FORMA });
    }
  });

export type FaturamentoFormValues = z.infer<typeof faturamentoFormSchema>;
export type LinhaPagamentoValues = FaturamentoFormValues["linhasPagamento"][number];

function hojeIso(): string {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(
    hoje.getDate(),
  ).padStart(2, "0")}`;
}

export function faturamentoFormVazio(total: number): FaturamentoFormValues {
  return {
    recebidoAgora: true,
    previsaoRecebimento: hojeIso(),
    dividirPagamento: false,
    // Sem forma marcada (#1106): com "Pix" já escolhido, quem recebia em
    // dinheiro confirmava sem olhar e o caixa do dia saía errado. A última
    // forma do cliente aparece como sugestão (`ultimaFormaDoCliente`).
    formaPagamento: "",
    parcelas: "1",
    linhasPagamento: [
      { formaPagamento: "pix", valor: String(total), parcelas: "1" },
      { formaPagamento: "cartao_credito", valor: "0", parcelas: "1" },
    ],
  };
}

export type OrdemParaFormaSugerida = Pick<
  OrdemServico,
  "cliente_id" | "status" | "forma_pagamento" | "data_abertura" | "data_fechamento"
>;

const CHAVE_DO_ROTULO = new Map(
  Object.entries(FORMA_PAGAMENTO_LABEL).map(([chave, rotulo]) => [rotulo, chave]),
);

/** A chave da forma ("pix") a partir do que a OS guardou: o rótulo ("Pix") ou, nas antigas, a chave. */
function chaveDaFormaGravada(gravada: string): string | null {
  const texto = gravada.trim();
  if (Object.hasOwn(FORMA_PAGAMENTO_LABEL, texto)) return texto;
  return CHAVE_DO_ROTULO.get(texto) ?? null;
}

/**
 * A forma com que o cliente pagou da última vez (#1106), pra sugerir no
 * Receber. A OS grava o resumo legível ("Pix", "Pix + Dinheiro"): pagamento
 * dividido não vira sugestão, porque não dá pra dizer qual das formas. O
 * Consumidor é gente diferente a cada venda: nunca tem sugestão.
 */
export function ultimaFormaDoCliente(
  ordens: readonly OrdemParaFormaSugerida[],
  clienteId: string | null | undefined,
): string | null {
  if (!clienteId || ehConsumidor(clienteId)) return null;
  let ultima: OrdemParaFormaSugerida | null = null;
  let quandoUltima = "";
  for (const ordem of ordens) {
    if (ordem.cliente_id !== clienteId || !ordem.forma_pagamento) continue;
    if (ordem.status === "orcamento" || ordem.status === "recusado") continue;
    const quando = ordem.data_fechamento ?? ordem.data_abertura;
    if (ultima === null || quando > quandoUltima) {
      ultima = ordem;
      quandoUltima = quando;
    }
  }
  return ultima?.forma_pagamento ? chaveDaFormaGravada(ultima.forma_pagamento) : null;
}

// --- Cálculo de juros/parcelas — funções puras, sem depender do React,
// extraídas do componente pra ficar fácil de olhar (e testar) isolado. ---

export function calcularJurosPercentual(
  jurosParcelas: JurosParcela[],
  parcelas: number,
): number {
  return jurosParcelas.find((j) => j.numero_parcelas === parcelas)?.juros_percentual ?? 0;
}

// Arredonda pra 2 casas — sem isso, `total * (1 + juros / 100)` pode sair
// tipo 110.00000000000001 em ponto flutuante (ex: 100 * 1.1), um erro de
// centavo silencioso que só apareceria numa comparação exata mais adiante
// (o teste automatizado pegou esse caso — ver faturamento.test.ts).
export function calcularValorCobrado(total: number, jurosPercentual: number): number {
  return arredondarCentavo(total * (1 + jurosPercentual / 100));
}

function addMeses(data: Date, meses: number): Date {
  const nova = new Date(data);
  nova.setMonth(nova.getMonth() + meses);
  return nova;
}

export interface ParcelaCalculada {
  numero: number;
  vencimento: Date;
  valor: number;
}

// As parcelas precisam somar exatamente o valor cobrado. Dividir e mostrar
// o mesmo número em todas dá diferença de centavo (R$100 em 3x viraria
// "3x de R$33,33", que soma R$99,99): a última parcela absorve a sobra,
// como faz a maquininha — mesma técnica de `ratearPagamentos` abaixo.
export function calcularListaParcelas(
  valorCobrado: number,
  parcelas: number,
  apartirDe: Date = new Date(),
): ParcelaCalculada[] {
  // Reparte em centavos inteiros (pesos iguais) em vez de arredondar cada
  // parcela e jogar a sobra toda na última: assim a soma fecha exatamente,
  // nenhuma parcela sai negativa e nenhuma fica mais de um centavo fora das
  // outras — ver `repartirEmCentavos` em dinheiro.ts pros contraexemplos que
  // motivaram isso. R$100 em 3x continua saindo 33,33 / 33,33 / 33,34.
  const valores = repartirEmCentavos(valorCobrado, Array(parcelas).fill(1));
  return valores.map((valor, i) => ({
    numero: i + 1,
    vencimento: addMeses(apartirDe, i + 1),
    valor,
  }));
}

// O texto "3x de R$ …" mostrado no faturamento (#979). Sai das mesmas
// parcelas de `calcularListaParcelas`, então soma exatamente o valor cobrado:
// R$100 em 3x vira "2x de R$ 33,33 + 1x de R$ 33,34", e não "3x de R$ 33,33"
// (que soma R$99,99). Parcelas vizinhas iguais viram um grupo só; à vista
// mostra só o valor, sem "x".
export function textoDasParcelas(valorCobrado: number, parcelas: number): string {
  const valores = calcularListaParcelas(valorCobrado, parcelas).map((p) => p.valor);
  if (valores.length <= 1) return formatarMoeda(valores[0] ?? valorCobrado);
  const grupos: { quantidade: number; valor: number }[] = [];
  for (const valor of valores) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.valor === valor) ultimo.quantidade += 1;
    else grupos.push({ quantidade: 1, valor });
  }
  return grupos.map((g) => `${g.quantidade}x de ${formatarMoeda(g.valor)}`).join(" + ");
}

export function somarLinhasPagamento(linhas: LinhaPagamentoValues[]): number {
  return linhas.reduce((soma, linha) => soma + (Number(linha.valor) || 0), 0);
}

// Só o cartão de crédito parcela — as outras formas são sempre à vista
// (Pix, dinheiro e débito saem da conta do cliente de uma vez só).
export function formaPermiteParcelar(formaPagamento: string): boolean {
  return formaPagamento === "cartao_credito";
}

export function parcelasDaLinha(linha: LinhaPagamentoValues): number {
  if (!formaPermiteParcelar(linha.formaPagamento)) return 1;
  const parcelas = Math.trunc(Number(linha.parcelas));
  return parcelas > 0 ? parcelas : 1;
}

export interface LinhaPagamentoCalculada {
  formaPagamento: string;
  /** O que o cliente combinou de pagar naquela forma, antes de juros. */
  valorBase: number;
  parcelas: number;
  jurosPercentual: number;
  /** Valor que entra de verdade no Caixa — o base já com os juros do cartão. */
  valorCobrado: number;
}

// No pagamento dividido, o juro do parcelamento incide só sobre a parte que
// passou no cartão — não sobre a OS inteira. Ex: R$300 no Pix + R$1.195 no
// cartão em 3x cobra juros só sobre os R$1.195, igual à maquininha.
export function calcularLinhasPagamento(
  linhas: LinhaPagamentoValues[],
  jurosParcelas: JurosParcela[],
): LinhaPagamentoCalculada[] {
  return linhas.map((linha) => {
    const valorBase = Number(linha.valor) || 0;
    const parcelas = parcelasDaLinha(linha);
    const jurosPercentual = parcelas > 1 ? calcularJurosPercentual(jurosParcelas, parcelas) : 0;
    return {
      formaPagamento: linha.formaPagamento,
      valorBase,
      parcelas,
      jurosPercentual,
      valorCobrado: calcularValorCobrado(valorBase, jurosPercentual),
    };
  });
}

export function somarLinhasCobradas(
  linhas: LinhaPagamentoValues[],
  jurosParcelas: JurosParcela[],
): number {
  const soma = calcularLinhasPagamento(linhas, jurosParcelas).reduce(
    (total, linha) => total + linha.valorCobrado,
    0,
  );
  return arredondarCentavo(soma);
}

// Quanto os juros do cartão acrescentam, no pagamento dividido: a diferença
// entre o que o cliente vai pagar de verdade e o que ele combinou. Vive aqui,
// e não na tela, porque conta de dinheiro do sistema mora em src/schemas/
// como função pura testada (PROJETO_STATUS.md, seção 6, item 40).
export function jurosDasLinhas(
  linhas: LinhaPagamentoValues[],
  jurosParcelas: JurosParcela[],
): number {
  return arredondarCentavo(
    somarLinhasCobradas(linhas, jurosParcelas) - somarLinhasPagamento(linhas),
  );
}

// `ordens_servico.parcelas` é um número só, então no pagamento dividido
// grava o maior parcelamento usado (na prática, o do cartão de crédito) —
// é o que faz sentido mostrar como "OS parcelada em Nx".
export function parcelasDaOrdem(valores: FaturamentoFormValues): number {
  if (valores.recebidoAgora && valores.dividirPagamento) {
    return valores.linhasPagamento
      .filter((linha) => (Number(linha.valor) || 0) > 0)
      .reduce((maior, linha) => Math.max(maior, parcelasDaLinha(linha)), 1);
  }
  const parcelas = Math.trunc(Number(valores.parcelas));
  return parcelas > 0 ? parcelas : 1;
}

export function paraPagamentos(
  valores: FaturamentoFormValues,
  total: number,
  jurosParcelas: JurosParcela[] = [],
): PagamentoOrdem[] {
  // Cada linha leva o que o cliente COMBINOU pagar naquela forma, ANTES dos
  // juros do parcelamento: o banco (`faturar_ordem`, 0106) calcula os juros, o
  // cobrado, a taxa da maquininha e as datas. Mandar o valor já com juros faria
  // as duas contas se misturarem. O `cobradoNaTela` (com juros) não vai pro
  // banco: só serve pra avisar se o que ficou gravado foi outro valor.
  if (valores.recebidoAgora && valores.dividirPagamento) {
    const linhas = calcularLinhasPagamento(valores.linhasPagamento, jurosParcelas);
    const comValor = linhas.filter((linha) => linha.valorBase > 0);
    // OS de R$ 0,00: nenhuma linha tem valor, mas uma precisa ir, pra gravar a
    // linha de R$ 0,00 no Caixa. É por ela que o custo da OS sai do lucro do
    // dia; o banco recusa faturar sem forma nenhuma (0106).
    return (comValor.length > 0 ? comValor : linhas.slice(0, 1))
      // As parcelas de cada linha vão junto (#387): no dividido, cada parte de
      // cartão tem a sua taxa da maquininha (à vista ≠ 3x) e o seu juro.
      .map((linha) => ({
        formaPagamento: linha.formaPagamento,
        valor: linha.valorBase,
        parcelas: linha.parcelas,
        cobradoNaTela: linha.valorCobrado,
      }));
  }
  const parcelas = parcelasDaOrdem(valores);
  const juros = parcelas > 1 ? calcularJurosPercentual(jurosParcelas, parcelas) : 0;
  return [
    {
      formaPagamento: valores.formaPagamento,
      valor: total,
      cobradoNaTela: calcularValorCobrado(total, juros),
    },
  ];
}

// Divide um total (ex: só a parte de peça de uma OS, que é o que a NFC-e
// representa) entre as formas de pagamento já usadas, mantendo a proporção
// de cada uma. O rateio é feito sobre a SOMA das formas, não sobre o total
// da OS: com juros de cartão, o dinheiro que entrou é maior que o total dos
// itens, e usar o total da OS como divisor podia fazer uma linha estourar o
// total da nota (deixando a última negativa, que a SEFAZ rejeita).
// A última linha absorve a diferença de arredondamento, pra soma bater
// exatamente com o total pedido.
export function ratearPagamentos<T extends { valor: number }>(
  pagamentos: T[],
  totalDestino: number,
): T[] {
  const somaOriginal = pagamentos.reduce((soma, p) => soma + p.valor, 0);
  if (pagamentos.length === 0 || somaOriginal <= 0) return [];

  // Mesma razão de `calcularListaParcelas`: repartir em centavos inteiros,
  // proporcional ao que foi pago em cada forma. A versão antiga arredondava
  // cada linha e deixava a última absorver a diferença, o que podia deixá-la
  // NEGATIVA quando o pagamento estava dividido em várias formas e o total
  // de destino era bem menor que o pago (uma OS quase toda de serviço, com a
  // parte de peça indo pra NFC-e). Valor negativo é rejeição na emissão.
  const valores = repartirEmCentavos(
    totalDestino,
    pagamentos.map((p) => p.valor),
  );
  return pagamentos.map((p, i) => ({ ...p, valor: valores[i] }));
}

// --- Peça que não pode sair na NFC-e (#655) ---
// A NFC-e precisa do NCM de cada peça, e o NCM só existe no cadastro. Nenhuma
// nota sai sem ele: peça digitada sem cadastro (avulsa) ou cadastrada sem NCM
// trava a emissão até alguém cadastrar ou completar a peça.

export const MENSAGEM_PECA_PRECISA_CADASTRO = "Essa peça precisa ser cadastrada pra sair na nota.";
export const MENSAGEM_PECA_SEM_NCM =
  "Essa peça está sem NCM no cadastro: preencha pra sair na nota.";

export type MotivoImpedeNFCe = "avulsa" | "sem_ncm";

/**
 * As peças desta ordem que impedem a NFC-e, com o motivo. Avulsa é a que não
 * tem `peca_id` ou cujo cadastro não veio em `pecasCadastradas`; sem NCM é a
 * cadastrada com NCM vazio (ou só espaços). Serviço não entra (vai na NFS-e).
 */
export function itensQueImpedemNFCe(
  itens: ItemOS[],
  pecasCadastradas: Pick<Peca, "id" | "ncm" | "descricao">[],
): { item: ItemOS; motivo: MotivoImpedeNFCe }[] {
  const porId = new Map(pecasCadastradas.map((peca) => [peca.id, peca]));
  return itens.flatMap((item): { item: ItemOS; motivo: MotivoImpedeNFCe }[] => {
    if (item.tipo !== "peca") return [];
    const peca = item.peca_id ? porId.get(item.peca_id) : undefined;
    if (!peca) return [{ item, motivo: "avulsa" }];
    if (!peca.ncm?.trim()) return [{ item, motivo: "sem_ncm" }];
    return [];
  });
}

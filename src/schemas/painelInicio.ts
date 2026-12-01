import { diaLocal } from "@/lib/datas";
import { deCentavos, paraCentavos } from "./dinheiro";
import { contaNosNumeros } from "./orcamento";
import { resumirMovimentos, type CustoDaOrdem } from "./metricasCaixa";
import { DIAS_DE_CONTAS_VENCENDO } from "@/types/configuracao";
import type { CartaoMetrica } from "@/types/configuracao";
import type { ContaPagar } from "@/types/contaPagar";
import type { MovimentoCaixa } from "@/types/caixa";
import type { ModuloChave } from "@/types/operador";
import { vendidoDaOrdem, vendidoPorDia, type OrdemDasRelacoes } from "./relacoes";

/**
 * As contas da tela Início, como funções puras.
 *
 * Ficam aqui, e não dentro de `PainelPage.tsx`, pela razão de sempre: conta
 * de dinheiro escrita dentro de uma tela já divergiu quatro vezes neste
 * projeto (PROJETO_STATUS.md, seção 6, itens 35, 40, 44 e 49), e o Início foi
 * justamente uma das telas que mostrava faturamento no lugar de lucro.
 *
 * O que é conta de Caixa mesmo (lucro, custo de aquisição, ticket médio) não
 * é reescrito aqui — vem de `metricasCaixa.ts`, que é onde o Caixa Diário e
 * as Relações também buscam, pra as três telas continuarem respondendo o
 * mesmo número pro mesmo período.
 */

/**
 * A janela do cartão "Contas a pagar vencendo" era "o mês corrente", e isso
 * tinha um ponto cego conhecido: no dia 31 o cartão mostrava R$ 0,00 com uma
 * conta vencendo no dia seguinte, porque a fronteira do mês não significa
 * nada pra quem paga conta. Agora são dias corridos
 * (`DIAS_DE_CONTAS_VENCENDO`, em `types/configuracao.ts` — fica lá porque a
 * explicação do cartão cita esse mesmo número).
 */

/**
 * A partir de quantos dias uma OS aberta (ou um carro parado no pátio) passa
 * a aparecer em cor de alerta.
 *
 * Três dias porque carro parado é dinheiro parado e é reclamação a caminho —
 * não é um número sagrado, é o ponto em que vale chamar atenção.
 */
export const DIAS_PARA_ALERTAR_OS = 3;

export interface JanelaDeDias {
  inicio: Date;
  fim: Date;
}

export interface MetricasDoPeriodo {
  vendas: number;
  custos: number;
  lucro: number;
  ticketMedio: number;
}

/** Do primeiro dia do mês até o fim do dia de referência. */
export function janelaDoMesAteODia(referencia: Date): JanelaDeDias {
  const ano = referencia.getFullYear();
  const mes = referencia.getMonth();
  return {
    inicio: new Date(ano, mes, 1),
    fim: new Date(ano, mes, referencia.getDate(), 23, 59, 59, 999),
  };
}

/** O dia de referência inteiro, da meia-noite ao último milissegundo (#397). */
export function janelaDoDia(referencia: Date): JanelaDeDias {
  const ano = referencia.getFullYear();
  const mes = referencia.getMonth();
  const dia = referencia.getDate();
  return {
    inicio: new Date(ano, mes, dia),
    fim: new Date(ano, mes, dia, 23, 59, 59, 999),
  };
}

/**
 * A mesma fatia de dias, um mês atrás — é contra ela que a variação dos
 * cartões é medida.
 *
 * Comparar o mês corrente pela metade com o mês anterior inteiro diria que a
 * loja está sempre caindo; o que responde a pergunta de verdade ("estou indo
 * melhor que mês passado?") é comparar do dia 1º até o mesmo dia do mês.
 *
 * O dia é segurado no último dia do mês de destino: 31 de março comparado
 * com fevereiro vira 28 (ou 29), e não "31 de fevereiro", que em JavaScript
 * silenciosamente vira 3 de março — a mesma armadilha que já fez conta
 * recorrente pular um mês inteiro (seção 6, item 43).
 */
export function mesmaJanelaNoMesAnterior(referencia: Date): JanelaDeDias {
  const ano = referencia.getFullYear();
  const mes = referencia.getMonth();
  const ultimoDiaDoMesAnterior = new Date(ano, mes, 0).getDate();
  const dia = Math.min(referencia.getDate(), ultimoDiaDoMesAnterior);
  return {
    inicio: new Date(ano, mes - 1, 1),
    fim: new Date(ano, mes - 1, dia, 23, 59, 59, 999),
  };
}

/** Os lançamentos de Caixa que caem dentro da janela. */
export function movimentosDaJanela(
  movimentos: MovimentoCaixa[],
  janela: JanelaDeDias,
): MovimentoCaixa[] {
  return movimentos.filter((movimento) => {
    const data = new Date(movimento.data);
    return data >= janela.inicio && data <= janela.fim;
  });
}

export function metricasDoPeriodo(
  movimentos: MovimentoCaixa[],
  janela: JanelaDeDias,
  custoDaOrdem: CustoDaOrdem,
): MetricasDoPeriodo {
  const resumo = resumirMovimentos(movimentosDaJanela(movimentos, janela), custoDaOrdem);
  return {
    vendas: resumo.entradas,
    // Custo aqui é o custo de verdade: o que a loja pagou pelas peças e pelo
    // serviço vendidos, MAIS as saídas lançadas à mão (aluguel, sucata).
    custos: resumo.saidas + resumo.custoDeAquisicao,
    lucro: resumo.lucro,
    ticketMedio: resumo.ticketMedio,
  };
}

/**
 * Quanto está pendente com vencimento até daqui a N dias.
 *
 * Conta vencida entra: é justamente a mais urgente, e esconder dela o
 * lojista seria o oposto do que o cartão serve.
 */
export function contasVencendoAte(
  contas: ContaPagar[],
  hoje: Date,
  dias = DIAS_DE_CONTAS_VENCENDO,
): number {
  const limite = diaLocal(
    new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + dias),
  );
  let total = 0;
  for (const conta of contas) {
    if (conta.status !== "pendente") continue;
    // Data no formato "YYYY-MM-DD" compara certo como texto, sem fuso no meio.
    if (conta.vencimento > limite) continue;
    total += conta.valor;
  }
  return total;
}

export function valoresPorCartao(
  metricas: MetricasDoPeriodo,
  contasVencendo: number,
): Record<CartaoMetrica, number> {
  return {
    vendas_mes: metricas.vendas,
    custos_mes: metricas.custos,
    lucro_mes: metricas.lucro,
    ticket_medio_mes: metricas.ticketMedio,
    contas_pagar_vencendo: contasVencendo,
  };
}

/**
 * De quanto por cento o valor mudou — ou `null` quando não dá pra dizer.
 *
 * Devolve `null` se não houve nada no período anterior: "subiu 100%" partindo
 * de zero não é informação, é enfeite. A tela mostra a variação só quando ela
 * existe, em vez de uma seta neutra que promete tendência e não entrega.
 */
export function variacaoPercentual(atual: number, anterior: number): number | null {
  if (anterior === 0) return null;
  return ((atual - anterior) / Math.abs(anterior)) * 100;
}

export function variacoesPorCartao(
  atual: MetricasDoPeriodo,
  anterior: MetricasDoPeriodo,
): Record<CartaoMetrica, number | null> {
  return {
    vendas_mes: variacaoPercentual(atual.vendas, anterior.vendas),
    custos_mes: variacaoPercentual(atual.custos, anterior.custos),
    lucro_mes: variacaoPercentual(atual.lucro, anterior.lucro),
    ticket_medio_mes: variacaoPercentual(atual.ticketMedio, anterior.ticketMedio),
    // "Contas a pagar vencendo" olha pra frente, não pra um período fechado —
    // comparar com o mês passado não quer dizer nada aqui.
    contas_pagar_vencendo: null,
  };
}

/**
 * Quem pode ver os blocos de OS do Início: o "No pátio agora" e o cartão "Hoje
 * até agora" (#367, #1101). A OS só responde a quem tem o módulo Ordens de
 * Serviço (migration 0076); sem ele, os dois SOMEM da tela (não ficam com "—")
 * e o Início nem pede as OS ao banco. Decisão da Sofia.
 */
export const MODULOS_DOS_BLOCOS_DE_OS: readonly ModuloChave[] = ["ordens_servico"];

/**
 * A OS que conta como "aberta" no resumo pro dono (#397): a que está em
 * andamento. É a mesma regra da coluna "Em serviço" do "No pátio agora".
 */
export function ehOsAberta(ordem: { status: string }): boolean {
  return ordem.status === "em_andamento";
}

export function mostraBlocosDeOS(temModulo: (modulo: ModuloChave) => boolean): boolean {
  return MODULOS_DOS_BLOCOS_DE_OS.some(temModulo);
}

/**
 * Quem enxerga os lançamentos do Caixa INTEIROS (migration 0062): o próprio
 * Caixa e Relações. Outros módulos veem só um pedaço — quem tem OS vê só os
 * lançamentos de OS —, e um pedaço somado vira um número errado com cara de
 * certo. Por isso o Início só pede os lançamentos pra quem tem um destes.
 */
export const MODULOS_QUE_LEEM_O_CAIXA: readonly ModuloChave[] = ["caixa", "relatorios"];

/**
 * Os módulos que dão o número de cada cartão — basta ter UM deles
 * (TR-04.1, migrations 0061 e 0062).
 *
 * Sem eles, o banco devolve ZERO linha — sem erro nenhum — e zero linha
 * somada vira R$ 0,00: um número com cara de verdade pra quem simplesmente
 * não pode ver os dados. Pra esse operador o cartão mostra "—" e diz por quê.
 * Decisão dela, 26/09/2026, pros dois lotes.
 */
export const MODULOS_DO_CARTAO: Record<CartaoMetrica, readonly ModuloChave[]> = {
  vendas_mes: MODULOS_QUE_LEEM_O_CAIXA,
  custos_mes: MODULOS_QUE_LEEM_O_CAIXA,
  lucro_mes: MODULOS_QUE_LEEM_O_CAIXA,
  ticket_medio_mes: MODULOS_QUE_LEEM_O_CAIXA,
  contas_pagar_vencendo: ["contas_pagar"],
};

/**
 * O módulo que falta pra este cartão ter número (o primeiro da lista, que é
 * o que a tela cita), ou `null` se a pessoa tem algum deles.
 */
export function moduloQueFaltaAoCartao(
  cartao: CartaoMetrica,
  podeVer: (modulo: ModuloChave) => boolean,
): ModuloChave | null {
  const modulos = MODULOS_DO_CARTAO[cartao];
  return modulos.some(podeVer) ? null : modulos[0];
}

/**
 * Se subir é bom ou ruim depende do cartão: vender mais é ótimo, gastar mais
 * não. Sem isso, "custos +30%" sairia em verde.
 */
export const SUBIR_E_BOM: Record<CartaoMetrica, boolean> = {
  vendas_mes: true,
  custos_mes: false,
  lucro_mes: true,
  ticket_medio_mes: true,
  contas_pagar_vencendo: false,
};

function meiaNoiteLocal(chave: string): Date {
  const [ano, mes, dia] = chave.split("-").map(Number);
  return new Date(ano, mes - 1, dia);
}

/**
 * Quantos dias inteiros se passaram — contando dia de calendário no fuso de
 * quem usa, não horas corridas.
 *
 * O `Math.round` não é preguiça: com horário de verão um "dia" tem 23 ou 25
 * horas, e dividir por 24 daria 0,96 de dia.
 */
export function diasDesde(dataIso: string, hoje: Date): number {
  const inicio = meiaNoiteLocal(diaLocal(dataIso));
  const fim = meiaNoiteLocal(diaLocal(hoje));
  return Math.round((fim.getTime() - inicio.getTime()) / 86_400_000);
}

/** "hoje", "ontem", "há 3 dias" — o que a data crua obriga a contar nos dedos. */
export function rotuloDeIdade(dias: number): string {
  if (dias <= 0) return "hoje";
  if (dias === 1) return "ontem";
  return `há ${dias} dias`;
}

// ---------------------------------------------------------------------------
// O cartão "Hoje até agora" (#1101)

/**
 * O "Vendido hoje" contra um dia comum igual a hoje.
 *
 * "Vendido" é a palavra do sistema: o que as OS ABERTAS no dia venderam (a
 * mesma conta das Relações, `vendidoPorDia`). Um dia comum é a média dos
 * mesmos dias da semana nas 4 semanas anteriores, só dos que venderam alguma
 * coisa (`mediaDoDiaAberto`): feriado ou loja fechada não puxa a média pra
 * baixo. Nenhum vendeu → sem média, e o cartão mostra só o vendido de hoje.
 */
export interface HojeAteAgora {
  /** R$, 2 casas. */
  vendidoHoje: number;
  /** R$; `null` = sem histórico. */
  media: number | null;
  /** Arredondado a inteiro; positivo = acima; `null` sem média. */
  diferencaPercentual: number | null;
  direcao: "acima" | "abaixo" | "igual" | null;
  /**
   * "12% acima de uma terça comum"; "Até esta hora, uma terça comum ainda não
   * tinha vendido" (média zero até a hora, sem porcentagem); `null` sem histórico.
   */
  frase: string | null;
}

/** Quantas semanas pra trás formam "um dia comum". */
const SEMANAS_DO_DIA_COMUM = 4;

/** Pelo `getDay()`: domingo é 0. "Um" sábado e domingo; "uma" segunda a sexta. */
const DIA_COMUM: readonly string[] = [
  "um domingo comum",
  "uma segunda comum",
  "uma terça comum",
  "uma quarta comum",
  "uma quinta comum",
  "uma sexta comum",
  "um sábado comum",
];

/**
 * O vendido de cada um dos 4 mesmos dias da semana antes de hoje, em centavos:
 * o do dia inteiro (diz se a loja vendeu naquele dia) e o até o mesmo horário
 * de agora (é o que se compara). A palavra "Vendido" é a de Relações: os mesmos
 * status (`contaNosNumeros`) e o mesmo valor (`vendidoDaOrdem`).
 */
function mesmosDiasAteAgora(ordens: readonly OrdemDasRelacoes[], agora: Date) {
  const dias = [];
  for (let semana = 1; semana <= SEMANAS_DO_DIA_COMUM; semana += 1) {
    // Mesmo horário LOCAL, 7 × semana dias antes (o `Date` local resolve a virada de mês).
    const corte = new Date(
      agora.getFullYear(),
      agora.getMonth(),
      agora.getDate() - 7 * semana,
      agora.getHours(),
      agora.getMinutes(),
      agora.getSeconds(),
      agora.getMilliseconds(),
    );
    dias.push({ dia: diaLocal(corte), corte: corte.getTime(), inteiro: 0, ateAgora: 0 });
  }
  for (const o of ordens) {
    if (!contaNosNumeros(o)) continue;
    const dia = diaLocal(o.data_abertura);
    const alvo = dias.find((d) => d.dia === dia);
    if (!alvo) continue;
    const centavos = paraCentavos(vendidoDaOrdem(o));
    alvo.inteiro += centavos;
    if (new Date(o.data_abertura).getTime() <= alvo.corte) alvo.ateAgora += centavos;
  }
  return dias;
}

/**
 * "Hoje até agora" (decisão da Sofia, 01/12, opção A): o vendido de hoje contra
 * a média dos mesmos dias da semana nas 4 semanas anteriores, **até o mesmo
 * horário de agora** (a mesma ideia do "do dia 1º até o mesmo dia" do mês).
 * Só entram na média os dias que venderam alguma coisa no dia INTEIRO (feriado
 * e loja fechada não puxam pra baixo); o valor de cada um é o vendido até a
 * hora. Média zero até a hora: sem porcentagem, só uma frase.
 */
export function hojeAteAgora(ordens: readonly OrdemDasRelacoes[], agora: Date): HojeAteAgora {
  const vendidoHoje = vendidoPorDia(ordens, { de: diaLocal(agora), ate: diaLocal(agora) })[0].valor;
  const abertos = mesmosDiasAteAgora(ordens, agora).filter((d) => d.inteiro > 0);
  if (abertos.length === 0) {
    return { vendidoHoje, media: null, diferencaPercentual: null, direcao: null, frase: null };
  }
  const centavosDaMedia = Math.round(
    abertos.reduce((soma, d) => soma + d.ateAgora, 0) / abertos.length,
  );
  const media = deCentavos(centavosDaMedia);
  const diaComum = DIA_COMUM[agora.getDay()];
  if (centavosDaMedia === 0) {
    return {
      vendidoHoje,
      media,
      diferencaPercentual: null,
      direcao: null,
      frase: `Até esta hora, ${diaComum} ainda não tinha vendido`,
    };
  }
  // Em centavos, pra a conta não tropeçar na vírgula. Arredonda pelo tamanho
  // (12,5% acima e abaixo viram 13% dos dois lados); o `|| 0` tira o "-0".
  const centavosDeHoje = paraCentavos(vendidoHoje);
  const bruto = ((centavosDeHoje - centavosDaMedia) * 100) / centavosDaMedia;
  const diferencaPercentual = Math.sign(bruto) * Math.round(Math.abs(bruto)) || 0;
  const direcao = diferencaPercentual > 0 ? "acima" : diferencaPercentual < 0 ? "abaixo" : "igual";
  const frase =
    direcao === "igual"
      ? `igual a ${diaComum}`
      : `${Math.abs(diferencaPercentual)}% ${direcao} de ${diaComum}`;
  return { vendidoHoje, media, diferencaPercentual, direcao, frase };
}

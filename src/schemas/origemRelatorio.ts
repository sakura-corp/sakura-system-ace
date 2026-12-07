import { diaLocal } from "@/lib/datas";
import { ehConsumidor } from "@/types/cliente";
import type { OrdemServico } from "@/types/os";
import { deCentavos, paraCentavos, repartirEmCentavos } from "./dinheiro";
import { contaNosNumeros, ehOrcamento } from "./orcamento";
import { ORIGENS_CLIENTE, ORIGEM_CLIENTE_LABEL, ROTULO_SEM_ORIGEM, ehOrigemCliente } from "./origemCliente";
import type { PeriodoRelacoes } from "./relacoes";
import { valorLiquidoDoItem } from "./valorItem";

/**
 * "De onde vieram" (#1022): quanto cada origem ("De onde veio", #1021) trouxe
 * de clientes novos, de vendas e de dinheiro no período. É o que mostra se a
 * divulgação se paga.
 *
 * As regras (decisões da Sofia na issue):
 *   • conta pela origem DA OS (de onde veio daquela vez), não pela do cliente;
 *     os clientes novos, sim, pela origem do cliente;
 *   • venda é a mesma do Vendido de Relações (`resumoDoPeriodo`): toda ordem
 *     que conta nos números (`contaNosNumeros`), aberta no período, somada
 *     pelo valor de cada item, arredondado uma vez só no fim e repartido em
 *     centavos entre as linhas. Por isso a soma das linhas bate com o Vendido;
 *   • em branco vira "Não informado", que SEMPRE aparece (a loja vê quanto
 *     ainda falta preencher), e sempre por último;
 *   • o detalhe ("qual anúncio ou quem indicou") junta maiúscula/minúscula e
 *     espaços;
 *   • orçamentos: os feitos no período (pela data em que foi orçado) e
 *     quantos deles já foram aprovados.
 */

export const ROTULO_SEM_DETALHE = "Sem detalhe";

/** O cliente como esta conta precisa: só a data do cadastro e a origem. */
export interface ClienteDaOrigem {
  id: string;
  criado_em: string;
  origem?: string | null;
  origem_detalhe?: string | null;
}

export type OrdemDaOrigem = Pick<
  OrdemServico,
  "id" | "status" | "data_abertura" | "itens" | "origem" | "origem_detalhe" | "numero_orcamento" | "orcado_em"
>;

interface Numeros {
  rotulo: string;
  /** Nulo quando quem vê não tem acesso aos clientes: não dá pra contar. */
  clientesNovos: number | null;
  vendas: number;
  totalVendido: number;
  ticketMedio: number;
  /** Do total vendido no período, de 0 a 100. */
  percentualDoTotal: number;
}

export type DetalheDaOrigem = Numeros;

export interface LinhaDaOrigem extends Numeros {
  /** A chave da lista fixa, ou null pra "Não informado". */
  origem: string | null;
  detalhes: DetalheDaOrigem[];
}

export interface OrcamentosDaOrigem {
  origem: string | null;
  rotulo: string;
  feitos: number;
  aprovados: number;
  /** Dos feitos, quantos foram aprovados, de 0 a 100. */
  percentualAprovados: number;
}

export interface OrigemDoPeriodo {
  linhas: LinhaDaOrigem[];
  orcamentos: OrcamentosDaOrigem[];
  totalVendido: number;
  vendas: number;
  ticketMedio: number;
  clientesNovos: number | null;
}

function noPeriodo(dia: string, periodo: PeriodoRelacoes): boolean {
  return dia >= periodo.de && dia <= periodo.ate;
}

/** A origem como chave: só as da lista; qualquer outra coisa é "Não informado". */
function chaveDaOrigem(origem: string | null | undefined): string | null {
  return ehOrigemCliente(origem) ? origem : null;
}

function rotuloDaChave(chave: string | null): string {
  return chave && ehOrigemCliente(chave) ? ORIGEM_CLIENTE_LABEL[chave] : ROTULO_SEM_ORIGEM;
}

/** "  seu   JOÃO " e "Seu João" são o mesmo detalhe. */
function textoDoDetalhe(detalhe: string | null | undefined): string {
  return (detalhe ?? "").trim().replace(/\s+/g, " ");
}

interface Acumulado {
  clientes: number;
  vendas: number;
  /**
   * Em reais, SEM arredondar: o Vendido do Resumo soma os itens assim e só
   * arredonda no fim (revisão do PR: arredondando OS por OS, 3 OS de
   * 1,5 × R$ 33,33 davam 150,00 aqui e 149,98 lá).
   */
  reais: number;
  /** O primeiro jeito em que o detalhe foi escrito: é o que aparece. */
  rotulo: string;
}

function novoAcumulado(rotulo: string): Acumulado {
  return { clientes: 0, vendas: 0, reais: 0, rotulo };
}

interface AcumuladoDaOrigem extends Acumulado {
  detalhes: Map<string, Acumulado>;
}

function numeros(a: Acumulado, totalVendido: number, total: number, comClientes: boolean): Numeros {
  const centavos = paraCentavos(totalVendido);
  const totalCentavos = paraCentavos(total);
  return {
    rotulo: a.rotulo,
    clientesNovos: comClientes ? a.clientes : null,
    vendas: a.vendas,
    totalVendido,
    ticketMedio: a.vendas > 0 ? deCentavos(Math.round(centavos / a.vendas)) : 0,
    percentualDoTotal: totalCentavos > 0 ? (centavos / totalCentavos) * 100 : 0,
  };
}

/** Quem vendeu mais primeiro; empate, quem trouxe mais clientes; depois pelo nome. */
function ordemDasLinhas(a: Acumulado, b: Acumulado): number {
  return b.reais - a.reais || b.vendas - a.vendas || b.clientes - a.clientes || a.rotulo.localeCompare(b.rotulo, "pt-BR");
}

/**
 * Os pedaços em centavos que fecham EXATAMENTE no total: o total é
 * arredondado uma vez só, e a sobra dos centavos vai pra quem tem o maior
 * resto (`repartirEmCentavos`). Assim a soma das linhas é o Vendido, e a dos
 * detalhes é a linha.
 */
function repartir(total: number, pedacos: readonly Acumulado[]): number[] {
  return repartirEmCentavos(
    total,
    pedacos.map((p) => Math.max(0, p.reais)),
  );
}

export function origemPorPeriodo({
  ordens,
  clientes,
  periodo,
}: {
  ordens: readonly OrdemDaOrigem[];
  /** null = quem vê não tem acesso aos clientes (a coluna fica sem número). */
  clientes: readonly ClienteDaOrigem[] | null;
  periodo: PeriodoRelacoes;
}): OrigemDoPeriodo {
  const porOrigem = new Map<string | null, AcumuladoDaOrigem>();
  function daOrigem(chave: string | null): AcumuladoDaOrigem {
    let a = porOrigem.get(chave);
    if (!a) {
      a = { ...novoAcumulado(rotuloDaChave(chave)), detalhes: new Map() };
      porOrigem.set(chave, a);
    }
    return a;
  }
  function doDetalhe(origem: AcumuladoDaOrigem, detalhe: string | null | undefined): Acumulado {
    const texto = textoDoDetalhe(detalhe);
    const chave = texto.toLocaleLowerCase("pt-BR");
    let a = origem.detalhes.get(chave);
    if (!a) {
      a = novoAcumulado(texto || ROTULO_SEM_DETALHE);
      origem.detalhes.set(chave, a);
    }
    return a;
  }
  // "Não informado" sempre aparece.
  daOrigem(null);

  let totalReais = 0;
  let vendas = 0;
  for (const o of ordens) {
    if (!contaNosNumeros(o) || !noPeriodo(diaLocal(o.data_abertura), periodo)) continue;
    // O valor de cada item, como o Vendido do Resumo (`lucratividadePorItem`)
    // soma: sem arredondar a OS (o `vendidoDaOrdem` arredonda cada uma).
    const reais = (o.itens ?? []).reduce((soma, item) => soma + valorLiquidoDoItem(item), 0);
    const origem = daOrigem(chaveDaOrigem(o.origem));
    const detalhe = doDetalhe(origem, o.origem_detalhe);
    for (const a of [origem, detalhe]) {
      a.vendas += 1;
      a.reais += reais;
    }
    totalReais += reais;
    vendas += 1;
  }

  let clientesNovos: number | null = null;
  if (clientes) {
    clientesNovos = 0;
    for (const c of clientes) {
      if (ehConsumidor(c.id) || !noPeriodo(diaLocal(c.criado_em), periodo)) continue;
      const origem = daOrigem(chaveDaOrigem(c.origem));
      origem.clientes += 1;
      doDetalhe(origem, c.origem_detalhe).clientes += 1;
      clientesNovos += 1;
    }
  }

  const comClientes = clientes !== null;
  const totalVendido = deCentavos(paraCentavos(totalReais));
  const origens = [...porOrigem.entries()].sort(([ca, a], [cb, b]) =>
    ca === null ? 1 : cb === null ? -1 : ordemDasLinhas(a, b),
  );
  const valoresDasLinhas = repartir(
    totalVendido,
    origens.map(([, a]) => a),
  );
  const linhas: LinhaDaOrigem[] = origens.map(([chave, a], i) => {
    const detalhes = [...a.detalhes.entries()]
      .sort(([ka, da], [kb, db]) => (ka === "" ? 1 : kb === "" ? -1 : ordemDasLinhas(da, db)))
      .map(([, d]) => d);
    const valoresDosDetalhes = repartir(valoresDasLinhas[i], detalhes);
    return {
      ...numeros(a, valoresDasLinhas[i], totalVendido, comClientes),
      origem: chave,
      detalhes: detalhes.map((d, j) => numeros(d, valoresDosDetalhes[j], totalVendido, comClientes)),
    };
  });

  return {
    linhas,
    orcamentos: orcamentosPorOrigem(ordens, periodo),
    totalVendido,
    vendas,
    ticketMedio: vendas > 0 ? deCentavos(Math.round(paraCentavos(totalVendido) / vendas)) : 0,
    clientesNovos,
  };
}

/**
 * Foi orçamento? O aberto e o recusado são; o aprovado guarda o número do
 * orçamento (0065). O dia em que foi orçado: o `orcado_em` do aprovado (a
 * aprovação troca a `data_abertura`), senão a própria abertura.
 */
function orcamentosPorOrigem(ordens: readonly OrdemDaOrigem[], periodo: PeriodoRelacoes): OrcamentosDaOrigem[] {
  const porOrigem = new Map<string | null, OrcamentosDaOrigem>();
  for (const o of ordens) {
    const foiOrcamento = ehOrcamento(o) || (o.numero_orcamento ?? null) !== null;
    if (!foiOrcamento) continue;
    if (!noPeriodo(diaLocal(o.orcado_em ?? o.data_abertura), periodo)) continue;
    const chave = chaveDaOrigem(o.origem);
    let a = porOrigem.get(chave);
    if (!a) {
      a = { origem: chave, rotulo: rotuloDaChave(chave), feitos: 0, aprovados: 0, percentualAprovados: 0 };
      porOrigem.set(chave, a);
    }
    a.feitos += 1;
    if (!ehOrcamento(o)) a.aprovados += 1;
    a.percentualAprovados = (a.aprovados / a.feitos) * 100;
  }
  const ordemFixa = (chave: string | null) => (chave === null ? ORIGENS_CLIENTE.length : ORIGENS_CLIENTE.indexOf(chave as never));
  return [...porOrigem.values()].sort(
    (a, b) =>
      (a.origem === null ? 1 : b.origem === null ? -1 : b.feitos - a.feitos) || ordemFixa(a.origem) - ordemFixa(b.origem),
  );
}

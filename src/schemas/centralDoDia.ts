import { diaBrasileiro, diaLocal, diasEntre } from "@/lib/datas";
import { formatarMoeda, somar } from "./dinheiro";
import { montarSugestaoCompra } from "./estoque";
import { UNIDADES_PADRAO } from "./peca";
import { NOTA_LABEL, situacaoDaNota } from "./situacaoFiscal";
import { rotuloDeIdade } from "./painelInicio";
import { mesPorExtenso } from "./pacoteContabilidade";
import type { ContaPagar } from "@/types/contaPagar";
import type { ContaReceber } from "@/types/contaReceber";
import type { MovimentoCaixa } from "@/types/caixa";
import type { FechamentoCaixa } from "@/types/fechamentoCaixa";
import type { NotaFiscalArquivo, TipoNotaFiscal } from "@/types/notaFiscal";
import type { ModuloChave } from "@/types/operador";
import { nomeDocumento, totalOrdem, type OrdemServico } from "@/types/os";

/**
 * A Central do dia do Início (#454): o que precisa de atenção hoje, do mais
 * urgente pro menos, cada linha com o botão que resolve.
 *
 * É regra, não IA: o "o que entra e em que ordem" mora aqui, como função pura
 * testada, e a tela (`components/CentralDoDia.tsx`) só desenha. É também o
 * esqueleto em que o assistente vai trabalhar depois (#458).
 *
 * Decisões da Sofia em 22/10/2026 (texto da #454): a ordem abaixo; OS parada
 * = 3 dias; conta a pagar vencendo = próximos 3 dias (o cartão do Início
 * continua com os 15 dele); o pacote da contabilidade do dia 1 ao 10. Nada
 * aqui trava ou manda nada sozinho: é aviso.
 */

/** A ordem da lista. Mudar a ordem é decisão da Sofia. */
export const ORDEM_DAS_PENDENCIAS = [
  "nota_com_erro",
  "caixa_sem_fechar",
  "conta_receber_vencida",
  "carro_pronto",
  "conta_pagar_vencendo",
  "os_parada",
  "o_que_comprar",
  "contabilidade_notas",
  "contabilidade_extrato",
] as const;

export type TipoPendencia = (typeof ORDEM_DAS_PENDENCIAS)[number];

/**
 * O módulo que cada linha exige: a mesma regra dos cartões do Início. Sem o
 * módulo, o banco devolve zero linha (sem erro), e zero linha viraria "nada
 * pendente" com cara de verdade, por isso a linha some em vez de ficar vazia.
 */
export const MODULO_DA_PENDENCIA: Record<TipoPendencia, ModuloChave> = {
  nota_com_erro: "notas_fiscais",
  caixa_sem_fechar: "caixa",
  conta_receber_vencida: "contas_receber",
  carro_pronto: "ordens_servico",
  conta_pagar_vencendo: "contas_pagar",
  os_parada: "ordens_servico",
  o_que_comprar: "estoque",
  contabilidade_notas: "notas_fiscais",
  contabilidade_extrato: "caixa",
};

/** OS em andamento há este tanto de dias já é "parada". */
export const DIAS_OS_PARADA = 3;
/** Conta a pagar que vence até este tanto de dias pra frente (a vencida também entra). */
export const DIAS_CONTA_PAGAR_VENCENDO = 3;
/** Até que dia do mês as notas do mês anterior vão pro contador. */
export const ULTIMO_DIA_NOTAS_CONTADOR = 7;
/** Até que dia do mês o extrato do mês anterior vai pro contador. */
export const ULTIMO_DIA_EXTRATO_CONTADOR = 10;
/**
 * Quantos dias pra trás o "caixa sem fechar" procura o último dia com
 * movimento. Uma semana cobre o fim de semana e o feriado; mais que isso já
 * não é "o caixa de ontem", é um buraco antigo, e o lugar dele é o Caixa.
 */
export const DIAS_PRA_TRAS_DO_CAIXA = 7;
/** Quantas linhas de cada tipo a lista mostra; o resto vira "e mais N". */
export const LIMITE_POR_TIPO = 5;

/** Os status da Focus NFe que querem dizer "a nota voltou com problema". */
const STATUS_DE_NOTA_COM_ERRO = new Set(["erro_autorizacao", "erro_cancelamento", "denegado"]);

interface Base {
  /** Única na lista: `<tipo>:<id>`. */
  chave: string;
  titulo: string;
  detalhe: string;
}

export type Pendencia =
  | (Base & { tipo: "nota_com_erro"; nota: NotaFiscalArquivo })
  | (Base & { tipo: "caixa_sem_fechar"; dia: string })
  | (Base & { tipo: "conta_receber_vencida"; conta: ContaReceber })
  | (Base & { tipo: "carro_pronto"; ordem: OrdemServico })
  | (Base & { tipo: "conta_pagar_vencendo"; conta: ContaPagar })
  | (Base & { tipo: "os_parada"; ordem: OrdemServico })
  | (Base & { tipo: "o_que_comprar"; compra: EstadoDoCartaoDeCompra })
  | (Base & { tipo: "contabilidade_notas" })
  | (Base & { tipo: "contabilidade_extrato" });

/**
 * O que a central lê. Cada lista já vem vazia pra quem não tem o módulo dela
 * (a tela nem pergunta ao banco); a regra confere o módulo de novo, pra uma
 * lista que chegou por engano não virar linha.
 */
export interface EntradaCentralDoDia {
  /** Hoje, "YYYY-MM-DD", no fuso de quem usa (`hojeLocal()`). */
  hoje: string;
  notasComErro: NotaFiscalArquivo[];
  movimentos: Pick<MovimentoCaixa, "data">[];
  fechamentos: Pick<FechamentoCaixa, "data">[];
  contasReceber: ContaReceber[];
  ordens: OrdemServico[];
  contasPagar: ContaPagar[];
  /** O que a Sugestão de compra (#1102) leu, ou o estado da leitura. */
  compra: EstadoDaCompra;
}

/** Os dados de `montarSugestaoCompra`, tudo menos o dia (que é o `hoje` da central). */
export type DadosDaCompra = Omit<Parameters<typeof montarSugestaoCompra>[0], "hoje">;

/**
 * A leitura do cartão "o que comprar", que anda separada do resto da central
 * (lê 12 semanas de movimento): o resto não espera por ela.
 * `vistos` são os ids das peças da lista quando a pessoa clicou "Visto";
 * `null` = nunca clicou, ou a leitura do que ficou guardado falhou.
 */
export type EstadoDaCompra =
  | { estado: "carregando" }
  | { estado: "erro"; mensagem: string }
  | { estado: "pronto"; dados: DadosDaCompra; vistos: readonly string[] | null };

/** Quantas peças o cartão mostra; o resto vira "e mais N". */
export const MAXIMO_DE_ITENS_DO_CARTAO_DE_COMPRA = 5;
export const TITULO_DO_CARTAO_DE_COMPRA = "O que comprar esta semana";
export const TEXTO_COMPRA_VAZIA = "Nada pra comprar esta semana. Tudo cobre a próxima entrega.";
export const TEXTO_COMPRA_POUCO_HISTORICO =
  "Ainda tenho pouco histórico de venda; por enquanto uso o estoque mínimo.";

export interface ItemDoCartaoDeCompra {
  peca_id: string;
  descricao: string;
  unidade: string | null;
  saldo: number;
  /** A quantidade sugerida pela #1102 (sempre maior que zero aqui). */
  comprar: number;
  /** Dias que o saldo dura no ritmo de venda, pra baixo; `null` sem ritmo. */
  diasQueDura: number | null;
  /** Só com saldo zero: dias desde o último movimento da peça; `null` se não houver. */
  zeradoHaDias: number | null;
  /** Saldo zero e venda nas 12 semanas: já está perdendo venda. */
  zeradoEVendendo: boolean;
}

export interface CartaoDeCompra {
  itens: ItemDoCartaoDeCompra[];
  /** Quantas linhas com compra maior que zero ficaram fora dos 5. */
  maisN: number;
  /** Todas as linhas com compra maior que zero, na ordem da #1102: é com elas que o "Visto" compara. */
  idsDaLista: string[];
  /** Soma dos totais conhecidos de TODAS as linhas (não só das 5). */
  totalEstimado: number;
  /** Quantas linhas não têm preço (sem cotação) e ficaram fora da soma. */
  semPreco: number;
  /** Os dados ainda não dizem o que vende: a lista usou o estoque mínimo, ou "tudo cobre" não é afirmável. */
  poucoHistorico: boolean;
}

export type EstadoDoCartaoDeCompra =
  | { estado: "carregando" }
  | { estado: "erro"; mensagem: string }
  | { estado: "pronto"; cartao: CartaoDeCompra };

/**
 * O cartão "o que comprar esta semana": as primeiras peças da Sugestão de
 * compra (#1102), na mesma ordem. A linha "comprar 0" (o que já foi pedido
 * cobre) não entra: ela continua na lista completa, mas aqui seria ruído.
 */
export function montarCartaoDeCompra(dados: DadosDaCompra, hoje: string): CartaoDeCompra {
  const linhas = montarSugestaoCompra({ ...dados, hoje }).filter((l) => l.quantidadeSugerida > 0);
  const itens = linhas.slice(0, MAXIMO_DE_ITENS_DO_CARTAO_DE_COMPRA).map((l): ItemDoCartaoDeCompra => {
    let zeradoHaDias: number | null = null;
    if (l.saldo === 0) {
      let ultimo: string | null = null;
      for (const m of dados.movimentos) {
        if (m.peca_id !== l.peca_id) continue;
        const dia = diaLocal(m.criado_em);
        if (dia > hoje) continue;
        if (ultimo === null || dia > ultimo) ultimo = dia;
      }
      if (ultimo !== null) zeradoHaDias = diasEntre(ultimo, hoje);
    }
    return {
      peca_id: l.peca_id,
      descricao: l.descricao,
      unidade: l.unidade,
      saldo: l.saldo,
      comprar: l.quantidadeSugerida,
      diasQueDura: l.diasRestantes === null ? null : Math.floor(l.diasRestantes),
      zeradoHaDias,
      zeradoEVendendo: l.saldo === 0 && l.explicacao.dozeSemanas.vendido > 0,
    };
  });
  const poucoHistorico =
    linhas.length > 0
      ? linhas.every((l) => l.explicacao.poucoHistorico !== null)
      : !dados.movimentos.some(
          (m) => m.tipo === "saida" && (m.motivo === "venda" || m.motivo === "uso_em_os"),
        );
  return {
    itens,
    maisN: linhas.length - itens.length,
    idsDaLista: linhas.map((l) => l.peca_id),
    totalEstimado: somar(linhas.flatMap((l) => (l.total === null ? [] : [l.total]))),
    semPreco: linhas.filter((l) => l.total === null).length,
    poucoHistorico,
  };
}

/** "jogo" → "jogos", "par" → "pares", "metro quadrado" → "metros quadrados". */
function noPlural(nome: string): string {
  return nome
    .split(" ")
    .map((p) => (p.endsWith("r") ? `${p}es` : `${p}s`))
    .join(" ");
}

/**
 * "6 unidades", "14 jogos", "1,5 litros": o número com a unidade por extenso,
 * pro leitor de tela (a sigla "JG" seria lida "jota gê"). Unidade fora da
 * lista padrão vai como foi cadastrada.
 */
export function quantidadeComUnidade(n: number, unidade: string | null | undefined): string {
  const u = (unidade ?? "").trim().toUpperCase() || "UN";
  const padrao = UNIDADES_PADRAO.find((x) => x.valor === u);
  if (!padrao) return `${quantidade(n)} ${(unidade ?? "").trim()}`;
  const nome = padrao.rotulo.split(" — ")[1];
  return `${quantidade(n)} ${n === 1 ? nome : noPlural(nome)}`;
}

/**
 * O "Visto" guarda só as peças que ainda estão na lista. A que saiu (foi
 * comprada) e voltou depois é peça nova, e o cartão tem que reaparecer.
 * Lista vazia ou nada guardado: `null` (apaga o que estava guardado).
 */
export function podarVistos(
  vistos: readonly string[] | null,
  idsDaLista: readonly string[],
): string[] | null {
  if (vistos === null) return null;
  const restantes = vistos.filter((id) => idsDaLista.includes(id));
  return restantes.length > 0 ? restantes : null;
}

function dias(n: number): string {
  return `${n} ${n === 1 ? "dia" : "dias"}`;
}

/**
 * A linha cinza do item: "tem 6 · dura 9 dias" ou "zerado há 3 dias". Com
 * `leitura`, o saldo leva a unidade ("tem 6 unidades"), pro leitor de tela.
 */
export function textoDoItemDeCompra(
  item: Pick<ItemDoCartaoDeCompra, "saldo" | "diasQueDura" | "zeradoHaDias">,
  leitura?: string | null,
): string {
  if (item.saldo === 0) {
    if (item.zeradoHaDias === null) return "zerado";
    return item.zeradoHaDias === 0 ? "zerado hoje" : `zerado há ${dias(item.zeradoHaDias)}`;
  }
  const saldo = leitura === undefined ? quantidade(item.saldo) : quantidadeComUnidade(item.saldo, leitura);
  const tem = `tem ${saldo}`;
  if (item.diasQueDura === null) return tem;
  return item.diasQueDura === 0 ? `${tem} · dura menos de 1 dia` : `${tem} · dura ${dias(item.diasQueDura)}`;
}

/** O rodapé do cartão: o total das linhas com preço e quantas ficaram sem. */
export function textoDoTotalEstimado(
  cartao: Pick<CartaoDeCompra, "totalEstimado" | "semPreco" | "idsDaLista">,
): string {
  if (cartao.semPreco >= cartao.idsDaLista.length) return "nenhuma peça com preço pra somar";
  const total = `total estimado ${formatarMoeda(cartao.totalEstimado)}`;
  return cartao.semPreco > 0 ? `${total} (${cartao.semPreco} sem preço)` : total;
}

/**
 * O cartão só entra na conta da capa quando há o que comprar: carregando,
 * erro e vazio não são "coisa que pede atenção". As outras pendências contam sempre.
 */
export function contaComoPendencia(p: Pendencia): boolean {
  if (p.tipo !== "o_que_comprar") return true;
  return p.compra.estado === "pronto" && p.compra.cartao.itens.length > 0;
}

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const DIAS_DA_SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** "YYYY-MM-DD" somado de N dias, sem passar por UTC. */
export function somarDias(dia: string, dias: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  return diaLocal(new Date(a, m - 1, d + dias));
}

function diaDaSemana(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number);
  return DIAS_DA_SEMANA[new Date(a, m - 1, d).getDay()];
}

/** O nome do mês anterior ao de `hoje` ("YYYY-MM-DD"): em novembro, "outubro". */
export function nomeDoMesAnterior(hoje: string): string {
  const mes = Number(hoje.slice(5, 7)); // 1 a 12
  return MESES[(mes + 10) % 12];
}

/**
 * O mês do pacote da contabilidade, "AAAA-MM": o anterior ao de `hoje`, o mesmo
 * que o nome da linha da Central diz (#383). Sem `Date`, pra não depender de fuso.
 */
export function mesDoPacote(hoje: string): string {
  const ano = Number(hoje.slice(0, 4));
  const mes = Number(hoje.slice(5, 7));
  const [a, m] = mes === 1 ? [ano - 1, 12] : [ano, mes - 1];
  return `${a}-${String(m).padStart(2, "0")}`;
}

/** Os marcadores do modelo `contabilidade`. */
export function marcadoresDaContabilidade(
  contador: string,
  loja: string | null | undefined,
  mes: string,
): Record<string, string | null | undefined> {
  return { contador, loja, mes: mesPorExtenso(mes) };
}

/** "dd/mm" de um "YYYY-MM-DD". */
function diaCurto(dia: string): string {
  return diaBrasileiro(dia).slice(0, 5);
}

function quandoVence(vencimento: string, hoje: string): string {
  const dias = diasEntre(hoje, vencimento);
  if (dias < 0) return `venceu em ${diaCurto(vencimento)} (${rotuloDeIdade(-dias)})`;
  if (dias === 0) return "vence hoje";
  if (dias === 1) return "vence amanhã";
  return `vence em ${diaCurto(vencimento)}`;
}

function juntar(...partes: (string | null | undefined)[]): string {
  return partes.filter(Boolean).join(" · ");
}

function notasComErro(e: EntradaCentralDoDia): Pendencia[] {
  return e.notasComErro
    .filter((n) => n.origem === "automatica" && n.status && STATUS_DE_NOTA_COM_ERRO.has(n.status))
    .sort((a, b) => a.criado_em.localeCompare(b.criado_em))
    .map((nota) => ({
      tipo: "nota_com_erro",
      chave: `nota_com_erro:${nota.id}`,
      titulo: `${NOTA_LABEL[nota.tipo]} ${nota.numero ?? ""} com problema`.replace("  ", " "),
      detalhe: juntar(situacaoDaNota(nota).rotulo, nota.ordem_servico?.cliente?.nome),
      nota,
    }));
}

/**
 * O último dia com movimento antes de hoje (até uma semana pra trás), se
 * ninguém fechou o caixa dele. "Ontem" na maioria dos dias; na segunda, o
 * sábado, quando a loja não abre no domingo. Dia sem movimento não pede
 * fechamento.
 */
function caixaSemFechar(e: EntradaCentralDoDia): Pendencia[] {
  const inicio = somarDias(e.hoje, -DIAS_PRA_TRAS_DO_CAIXA);
  let ultimo: string | null = null;
  for (const m of e.movimentos) {
    const dia = diaLocal(m.data);
    if (dia >= e.hoje || dia < inicio) continue;
    if (ultimo === null || dia > ultimo) ultimo = dia;
  }
  if (ultimo === null) return [];
  if (e.fechamentos.some((f) => f.data === ultimo)) return [];

  const ontem = somarDias(e.hoje, -1);
  const qual = ultimo === ontem ? "de ontem" : `de ${diaDaSemana(ultimo)}, ${diaCurto(ultimo)},`;
  return [
    {
      tipo: "caixa_sem_fechar",
      chave: `caixa_sem_fechar:${ultimo}`,
      titulo: `O caixa ${qual} não foi fechado`,
      detalhe: "Teve movimento nesse dia e ninguém fez o fechamento.",
      dia: ultimo,
    },
  ];
}

/**
 * Conta a receber vencida: pendente e com vencimento antes de hoje. Mora aqui
 * pra o número do menu (#1092) usar exatamente a mesma conta da Central.
 */
export function contaReceberAtrasada(
  c: Pick<ContaReceber, "status" | "vencimento">,
  hoje: string,
): boolean {
  return c.status === "pendente" && c.vencimento < hoje;
}

function contasReceberVencidas(e: EntradaCentralDoDia): Pendencia[] {
  return e.contasReceber
    .filter((c) => contaReceberAtrasada(c, e.hoje))
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
    .map((conta) => ({
      tipo: "conta_receber_vencida",
      chave: `conta_receber_vencida:${conta.id}`,
      titulo: `Conta vencida: ${conta.cliente?.nome ?? "cliente"}`,
      detalhe: juntar(formatarMoeda(conta.valor), conta.descricao, quandoVence(conta.vencimento, e.hoje)),
      conta,
    }));
}

function placaEModelo(ordem: OrdemServico): string | null {
  const modelo = [ordem.veiculo?.marca, ordem.veiculo?.modelo].filter(Boolean).join(" ");
  return juntar(ordem.veiculo?.placa, modelo) || null;
}

/**
 * OS pronta pra retirar: concluída e que não é venda de balcão. A mesma regra
 * da linha "carro pronto" da Central, usada também pelo número do menu (#1092).
 */
export function osProntaPraRetirar(o: Pick<OrdemServico, "status" | "tipo">): boolean {
  return o.status === "concluida" && o.tipo !== "venda_balcao";
}

/**
 * OS concluída e ainda não faturada: o carro está pronto e o cliente não veio.
 * A OS não guarda quando foi concluída (`data_fechamento` só nasce no
 * faturamento), então a idade que aparece é a da abertura, e diz isso.
 */
function carrosProntos(e: EntradaCentralDoDia): Pendencia[] {
  return e.ordens
    .filter(osProntaPraRetirar)
    .sort((a, b) => a.data_abertura.localeCompare(b.data_abertura))
    .map((ordem) => ({
      tipo: "carro_pronto",
      chave: `carro_pronto:${ordem.id}`,
      titulo: `Carro pronto esperando: ${ordem.cliente?.nome ?? "cliente"}`,
      detalhe: juntar(
        placaEModelo(ordem),
        nomeDocumento(ordem),
        `concluída, OS aberta ${rotuloDeIdade(diasEntre(diaLocal(ordem.data_abertura), e.hoje))}`,
      ),
      ordem,
    }));
}

/**
 * Conta a pagar pendente que vence até `limite` (dia "YYYY-MM-DD"; a vencida
 * também entra). A Central e o número do menu (#1092) usam o mesmo limite:
 * hoje + `DIAS_CONTA_PAGAR_VENCENDO`.
 */
export function contaPagarVenceAte(
  c: Pick<ContaPagar, "status" | "vencimento">,
  limite: string,
): boolean {
  return c.status === "pendente" && c.vencimento <= limite;
}

function contasPagarVencendo(e: EntradaCentralDoDia): Pendencia[] {
  const limite = somarDias(e.hoje, DIAS_CONTA_PAGAR_VENCENDO);
  return e.contasPagar
    .filter((c) => contaPagarVenceAte(c, limite))
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
    .map((conta) => ({
      tipo: "conta_pagar_vencendo",
      chave: `conta_pagar_vencendo:${conta.id}`,
      titulo: `Conta a pagar: ${conta.descricao}`,
      detalhe: juntar(formatarMoeda(conta.valor), quandoVence(conta.vencimento, e.hoje)),
      conta,
    }));
}

/**
 * OS em andamento há `DIAS_OS_PARADA` dias ou mais. A OS não guarda a data da
 * última mudança (só `atualizado_por_id`, sem data), então conta da abertura:
 * a mesma conta que já pinta de alerta a idade da OS no bloco "OS abertas".
 */
function osParadas(e: EntradaCentralDoDia): Pendencia[] {
  return e.ordens
    .filter(
      (o) =>
        o.status === "em_andamento" && diasEntre(diaLocal(o.data_abertura), e.hoje) >= DIAS_OS_PARADA,
    )
    .sort((a, b) => a.data_abertura.localeCompare(b.data_abertura))
    .map((ordem) => ({
      tipo: "os_parada",
      chave: `os_parada:${ordem.id}`,
      titulo: `OS parada: ${nomeDocumento(ordem)} · ${ordem.cliente?.nome ?? "cliente"}`,
      detalhe: juntar(
        placaEModelo(ordem),
        `aberta ${rotuloDeIdade(diasEntre(diaLocal(ordem.data_abertura), e.hoje))}, ainda em andamento`,
      ),
      ordem,
    }));
}

/** Quantidade como se escreve no Brasil: 1,5 e não 1.5 (peça vendida em litro). */
function quantidade(n: number): string {
  return n.toLocaleString("pt-BR");
}

/**
 * O cartão "o que comprar": um só, na posição do antigo "estoque baixo". Aparece
 * pra quem tem Estoque em todos os estados (carregando, erro, vazio, pouco
 * histórico), menos quando a pessoa clicou "Visto" e nenhuma peça nova entrou
 * na lista desde então.
 */
function oQueComprar(e: EntradaCentralDoDia): Pendencia[] {
  const base = { tipo: "o_que_comprar", chave: "o_que_comprar", titulo: TITULO_DO_CARTAO_DE_COMPRA } as const;
  const c = e.compra;
  if (c.estado === "carregando") return [{ ...base, detalhe: "", compra: c }];
  if (c.estado === "erro") return [{ ...base, detalhe: c.mensagem, compra: c }];
  const cartao = montarCartaoDeCompra(c.dados, e.hoje);
  const visto =
    c.vistos !== null &&
    cartao.itens.length > 0 &&
    cartao.idsDaLista.every((id) => (c.vistos as readonly string[]).includes(id));
  if (visto) return [];
  const detalhe =
    cartao.itens.length === 0
      ? cartao.poucoHistorico
        ? TEXTO_COMPRA_POUCO_HISTORICO
        : TEXTO_COMPRA_VAZIA
      : cartao.poucoHistorico
        ? TEXTO_COMPRA_POUCO_HISTORICO
        : "";
  return [{ ...base, detalhe, compra: { estado: "pronto", cartao } }];
}

function prazo(dia: number, ultimo: number): string {
  return dia === ultimo ? "hoje é o último dia" : `até o dia ${ultimo}`;
}

function pacoteDaContabilidade(e: EntradaCentralDoDia): Pendencia[] {
  const dia = Number(e.hoje.slice(8, 10));
  const mes = nomeDoMesAnterior(e.hoje);
  const lista: Pendencia[] = [];
  if (dia <= ULTIMO_DIA_NOTAS_CONTADOR) {
    lista.push({
      tipo: "contabilidade_notas",
      chave: `contabilidade_notas:${e.hoje.slice(0, 7)}`,
      titulo: `Pacote da contabilidade: as notas de ${mes}`,
      detalhe: `Mandar pro contador, ${prazo(dia, ULTIMO_DIA_NOTAS_CONTADOR)}.`,
    });
  }
  if (dia <= ULTIMO_DIA_EXTRATO_CONTADOR) {
    lista.push({
      tipo: "contabilidade_extrato",
      chave: `contabilidade_extrato:${e.hoje.slice(0, 7)}`,
      titulo: `Pacote da contabilidade: o extrato de ${mes}`,
      detalhe: `O extrato do banco, pro contador, ${prazo(dia, ULTIMO_DIA_EXTRATO_CONTADOR)}.`,
    });
  }
  return lista;
}

/**
 * A lista inteira, na ordem decidida, só com as linhas dos módulos que a
 * pessoa tem. Dentro de cada tipo, a mais antiga (ou a mais urgente) primeiro.
 */
export function montarCentralDoDia(
  entrada: EntradaCentralDoDia,
  temModulo: (modulo: ModuloChave) => boolean,
): Pendencia[] {
  const todas = [
    ...notasComErro(entrada),
    ...caixaSemFechar(entrada),
    ...contasReceberVencidas(entrada),
    ...carrosProntos(entrada),
    ...contasPagarVencendo(entrada),
    ...osParadas(entrada),
    ...oQueComprar(entrada),
    ...pacoteDaContabilidade(entrada),
  ];
  return todas.filter((p) => temModulo(MODULO_DA_PENDENCIA[p.tipo]));
}

/**
 * Se a central aparece, e se ela é só um pedaço. Quem não tem nenhum dos
 * módulos não vê a central (um "nada pendente" seria mentira); quem tem só
 * alguns vê, e a lista vazia diz que é só das áreas dele.
 */
export function alcanceDaCentral(temModulo: (modulo: ModuloChave) => boolean): {
  mostra: boolean;
  parcial: boolean;
} {
  const modulos = [...new Set(Object.values(MODULO_DA_PENDENCIA))];
  const tem = modulos.filter(temModulo);
  return { mostra: tem.length > 0, parcial: tem.length < modulos.length };
}

export function mensagemDaListaVazia(parcial: boolean): string {
  return parcial ? "Nada pendente hoje nas áreas que você pode ver." : "Nada pendente hoje.";
}

/**
 * No máximo `LIMITE_POR_TIPO` linhas de cada tipo: dez contas vencidas
 * empurrariam o resto da lista pra fora da tela. O que sobra vira "e mais N",
 * com o botão pra tela onde estão todas.
 */
export function limitarPorTipo(
  pendencias: Pendencia[],
  limite = LIMITE_POR_TIPO,
): { visiveis: Pendencia[]; escondidas: Map<TipoPendencia, number> } {
  const contagem = new Map<TipoPendencia, number>();
  const visiveis: Pendencia[] = [];
  const escondidas = new Map<TipoPendencia, number>();
  for (const p of pendencias) {
    const n = (contagem.get(p.tipo) ?? 0) + 1;
    contagem.set(p.tipo, n);
    if (n <= limite) visiveis.push(p);
    else escondidas.set(p.tipo, (escondidas.get(p.tipo) ?? 0) + 1);
  }
  return { visiveis, escondidas };
}

/**
 * Os marcadores da mensagem de cobrança (modelo "cobranca"), os mesmos de
 * Contas a Receber. O vencimento sai por `diaBrasileiro`, sem passar por
 * `Date`: "2026-11-01" lido como `Date` é meia-noite em UTC, e no Brasil vira
 * 31/10 (`docs/licoes.md`, item 42).
 */
export function marcadoresDaCobranca(
  conta: ContaReceber,
  loja: string | null | undefined,
): Record<string, string | null | undefined> {
  return {
    cliente: conta.cliente?.nome,
    valor: formatarMoeda(conta.valor),
    vencimento: diaBrasileiro(conta.vencimento),
    descricao: conta.descricao,
    loja,
  };
}

/** Os marcadores do "Seu carro está pronto" (modelo "carro_pronto"), os mesmos da OS. */
export function marcadoresDoCarroPronto(
  ordem: OrdemServico,
  loja: string | null | undefined,
): Record<string, string | null | undefined> {
  const veiculo = [ordem.veiculo?.marca, ordem.veiculo?.modelo].filter(Boolean).join(" ");
  return {
    cliente: ordem.cliente?.nome,
    veiculo: veiculo || "veículo",
    placa: ordem.veiculo?.placa,
    valor: formatarMoeda(totalOrdem(ordem.itens ?? [])),
    os: nomeDocumento(ordem),
    loja,
  };
}

/*
 * O botão da Central abre o item exato (#856), do mesmo jeito da OS e de
 * Fornecedores: a Central manda um pedido no `state` da navegação, a tela de
 * destino lê, abre e limpa (o pedido vale uma vez só). O formato de cada
 * pedido mora aqui, pra a Central e a tela não combinarem "de boca".
 *
 * Se o item não existe mais quando a tela abre (outra pessoa já pagou, a nota
 * foi excluída), a tela fica na lista normal e mostra um aviso curto: aviso,
 * nunca tranca.
 */

/** Contas a receber: abrir a janela de Receber desta conta. */
export interface PedidoReceberConta {
  receberContaId: string;
}
/** Contas a pagar: abrir a janela de Pagar desta conta. */
export interface PedidoPagarConta {
  pagarContaId: string;
}
/** Caixa: abrir o Fechamento neste dia ("AAAA-MM-DD", dia de calendário). */
export interface PedidoFecharCaixa {
  fecharCaixaDia: string;
}
/** Notas fiscais: abrir na aba da nota e destacar a linha dela. */
export interface PedidoVerNota {
  verNotaId: string;
  tipoDaNota: TipoNotaFiscal;
}

/** O que a tela faz com o pedido: abre o item, ou mostra o aviso. */
export type DestinoDoPedido<T> = { abrir: T } | { aviso: string };

function campoDeTexto(state: unknown, nome: string): string | null {
  if (!state || typeof state !== "object") return null;
  const valor = (state as Record<string, unknown>)[nome];
  return typeof valor === "string" && valor !== "" ? valor : null;
}

export function lerPedidoReceberConta(state: unknown): PedidoReceberConta | null {
  const id = campoDeTexto(state, "receberContaId");
  return id ? { receberContaId: id } : null;
}

export function lerPedidoPagarConta(state: unknown): PedidoPagarConta | null {
  const id = campoDeTexto(state, "pagarContaId");
  return id ? { pagarContaId: id } : null;
}

export function lerPedidoFecharCaixa(state: unknown): PedidoFecharCaixa | null {
  const dia = campoDeTexto(state, "fecharCaixaDia");
  return dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? { fecharCaixaDia: dia } : null;
}

export function lerPedidoVerNota(state: unknown): PedidoVerNota | null {
  const id = campoDeTexto(state, "verNotaId");
  const tipo = campoDeTexto(state, "tipoDaNota");
  return id && (tipo === "nfe" || tipo === "nfse") ? { verNotaId: id, tipoDaNota: tipo } : null;
}

/**
 * A conta do pedido, na lista que a tela acabou de carregar (nunca a cópia
 * que a Central tinha: o valor e a situação valem os de agora).
 */
export function contaDoPedido<T extends { id: string; status: string }>(
  contas: T[],
  id: string,
  quitada: "recebida" | "paga",
): DestinoDoPedido<T> {
  const conta = contas.find((c) => c.id === id);
  if (!conta) return { aviso: "Não achei essa conta: ela pode ter sido excluída." };
  if (conta.status !== "pendente") return { aviso: `Essa conta já foi ${quitada}.` };
  return { abrir: conta };
}

/** O dia do fechamento pedido: abre se ainda não foi fechado. */
export function fechamentoDoPedido(
  fechamentos: Pick<FechamentoCaixa, "data">[],
  dia: string,
  hoje: string,
): DestinoDoPedido<string> {
  if (dia > hoje) return { aviso: "Não dá pra fechar um dia que ainda não chegou." };
  if (fechamentos.some((f) => f.data === dia)) {
    return { aviso: `O caixa de ${diaBrasileiro(dia)} já foi fechado.` };
  }
  return { abrir: dia };
}

/** A nota do pedido, na lista da aba. */
export function notaDoPedido<T extends { id: string }>(notas: T[], id: string): DestinoDoPedido<T> {
  const nota = notas.find((n) => n.id === id);
  return nota ? { abrir: nota } : { aviso: "Não achei essa nota: ela pode ter sido excluída." };
}

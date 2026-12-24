import { diaLocal, diasEntre } from "@/lib/datas";
import { mesPorExtenso } from "@/schemas/aliquotaCompetencia";
import { classificarABC, CORTES_ABC, type LetraABC } from "@/schemas/curvaABC";
import { arredondarCentavo, formatarMoeda, formatarPercentual, somar } from "@/schemas/dinheiro";
import type { CamposDaConfiguracao } from "@/types/configuracaoEstoque";
import type { MotivoMovimento, NovoMovimentoEstoque, TipoMovimento } from "@/types/estoque";

/**
 * O que o saldo de uma peça está dizendo — em um lugar só.
 *
 * Mora aqui, e não dentro da tela de Produtos, porque a MESMA pergunta
 * aparece em três lugares diferentes: a lista de Produtos (item TL-11 do
 * guia), o relatório de estoque e o lançamento de item numa OS. Este projeto
 * já viu quatro vezes o que acontece quando a mesma regra é reescrita em cada
 * tela — as três telas de lucro respondendo números diferentes pro mesmo dia
 * (PROJETO_STATUS.md, seção 6, itens 35, 40, 44 e 49). Regra de negócio
 * repetida é regra de negócio que diverge.
 */

export type SituacaoSaldo = "negativo" | "zerado" | "abaixo_do_minimo" | "normal";

export interface LeituraDeSaldo {
  situacao: SituacaoSaldo;
  /**
   * Quantas unidades faltam pra voltar ao mínimo — `null` quando não há
   * mínimo cadastrado ou quando o saldo já está acima dele. É o número que
   * responde "o que eu preciso comprar?", que é a pergunta que o estoque
   * mínimo veio resolver.
   */
  faltam: number | null;
}

/**
 * Saldo negativo NÃO é "pouco estoque", é erro de lançamento: quer dizer que
 * saiu peça que nunca entrou. O relatório de estoque já tratava assim, e a
 * lista de Produtos mostrava o mesmo número em preto, como se fosse normal.
 *
 * Um saldo igual ao mínimo já conta como "abaixo do mínimo", de propósito: o
 * mínimo é o ponto de comprar, não o ponto de acabar. Quem cadastra mínimo 2
 * está dizendo "quando chegar em 2, compre" — avisar só em 1 seria avisar
 * tarde demais, que é o que faz a peça faltar com o carro no pátio.
 *
 * Mínimo `null` quer dizer "essa peça não tem mínimo definido" e nunca vira
 * aviso — diferente de mínimo zero, que é um mínimo de verdade. Sem essa
 * distinção, o catálogo inteiro (que hoje está sem mínimo nenhum) viraria uma
 * lista de alarmes no dia em que a coluna nascesse, e alarme que toca pra
 * tudo é alarme que ninguém olha.
 */
export function lerSaldo(saldo: number, estoqueMinimo: number | null | undefined): LeituraDeSaldo {
  if (saldo < 0) return { situacao: "negativo", faltam: null };
  if (saldo === 0) {
    return {
      situacao: "zerado",
      // `== null` pega null E undefined de propósito: dado vindo do banco
      // por uma versão anterior à migration 0051 chega sem a coluna, e
      // `undefined !== null` deixaria passar um mínimo que não existe.
      faltam: estoqueMinimo != null && estoqueMinimo > 0 ? estoqueMinimo : null,
    };
  }
  if (estoqueMinimo != null && saldo <= estoqueMinimo) {
    return { situacao: "abaixo_do_minimo", faltam: estoqueMinimo - saldo };
  }
  return { situacao: "normal", faltam: null };
}

/**
 * Entra na lista de "o que preciso comprar?". Saldo negativo fica de FORA de
 * propósito: ele é erro de lançamento, e comprar por causa dele esconderia o
 * erro em vez de corrigir — o lugar de resolver isso é a Contagem.
 */
export function precisaComprar(saldo: number, estoqueMinimo: number | null | undefined): boolean {
  const { situacao } = lerSaldo(saldo, estoqueMinimo);
  return situacao === "abaixo_do_minimo" || (situacao === "zerado" && estoqueMinimo != null);
}

export const SITUACAO_SALDO_ROTULO: Record<SituacaoSaldo, string> = {
  negativo: "Saldo negativo — saiu peça que não entrou. Confira na Contagem.",
  zerado: "Sem estoque.",
  abaixo_do_minimo: "No mínimo ou abaixo dele — hora de comprar.",
  normal: "",
};

// --- Busca na lista de Produtos (item TL-11 do guia) ---------------------

/** O mínimo que a busca precisa saber de uma peça. */
export interface PecaBuscavel {
  descricao: string;
  codigo_interno: string | null;
  codigo_barras: string | null;
  marca: string | null;
  modelo: string | null;
  medida: string | null;
}

function normalizar(texto: string | null | undefined): string {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // tira acento: "suspensão" acha "suspensao"
    .toLowerCase()
    .trim();
}

/** Só letras e números: tira barra, espaço, ponto, traço. */
function soLetrasENumeros(texto: string): string {
  return texto.replace(/[^a-z0-9]/g, "");
}

/** Quantos dígitos o termo precisa ter pro jeito "só números" valer (#1180). */
const MIN_DIGITOS_BUSCA_NUMERICA = 5;

/**
 * Casa por qualquer campo que alguém usaria pra achar a peça no balcão —
 * inclusive a `medida` do pneu (migration 0051), que é justamente o que
 * permite responder "tem 175/70 R14?" sem ler peça por peça.
 *
 * A medida é digitada de qualquer jeito ("1757513", "175 75 13", "175/75r13"),
 * então o campo casa se o termo aparecer de um destes 3 jeitos (#1180):
 * 1. como veio (sem acento e sem maiúscula);
 * 2. só letras e números dos dois lados;
 * 3. só números dos dois lados — apenas quando o termo é só número e tem
 *    5 ou mais dígitos (pra "13" não achar meio estoque).
 */
export function pecaCasaComBusca(peca: PecaBuscavel, termo: string): boolean {
  const busca = prepararBusca(termo);
  if (busca.normal === "") return true;
  return camposBuscaveis(peca).some((campo) => campoCasa(campo, busca, "contem"));
}

/**
 * Só pra ORDENAR a lista da busca única (#1180): o campo "começa com" o
 * termo, pelos mesmos 3 jeitos de `pecaCasaComBusca`. Quem digita a medida
 * sem barras ("1757513") vem antes de quem só tem aquilo no meio do texto.
 */
export function pecaComecaComBusca(peca: PecaBuscavel, termo: string): boolean {
  const busca = prepararBusca(termo);
  return camposBuscaveis(peca).some((campo) => campoCasa(campo, busca, "comeca"));
}

interface BuscaPreparada {
  normal: string;
  alfa: string;
  /** Só preenchida quando o termo é só número e tem 5 ou mais dígitos. */
  numerica: string | null;
}

function prepararBusca(termo: string): BuscaPreparada {
  const normal = normalizar(termo);
  const alfa = soLetrasENumeros(normal);
  const numerica =
    /^[0-9]+$/.test(alfa) && alfa.length >= MIN_DIGITOS_BUSCA_NUMERICA ? alfa : null;
  return { normal, alfa, numerica };
}

function camposBuscaveis(peca: PecaBuscavel): (string | null)[] {
  return [peca.descricao, peca.codigo_interno, peca.codigo_barras, peca.marca, peca.modelo, peca.medida];
}

function campoCasa(campo: string | null, busca: BuscaPreparada, modo: "contem" | "comeca"): boolean {
  const casa = (texto: string, parte: string) =>
    modo === "contem" ? texto.includes(parte) : texto.startsWith(parte);
  const texto = normalizar(campo);
  if (casa(texto, busca.normal)) return true;
  if (busca.alfa !== "" && casa(soLetrasENumeros(texto), busca.alfa)) return true;
  return busca.numerica !== null && casa(texto.replace(/[^0-9]/g, ""), busca.numerica);
}

/**
 * A peça cujo código de barras (ou referência) é EXATAMENTE o que foi
 * digitado. É o que faz o leitor de código de barras funcionar: o leitor se
 * comporta como um teclado que digita o código e aperta Enter, então o Enter
 * no campo de busca com correspondência exata abre aquela peça direto.
 *
 * Exige correspondência exata, e não "contém", de propósito: abrir a peça
 * errada por um código que só parecia igual é pior que não abrir nada. E
 * devolve `null` quando mais de uma peça tem o mesmo código — catálogo
 * duplicado existe, e nesse caso o certo é mostrar a lista filtrada pra
 * pessoa escolher, não chutar uma.
 */
export function acharPorCodigoExato<T extends PecaBuscavel>(
  pecas: T[],
  termo: string,
): T | null {
  const busca = normalizar(termo);
  if (busca === "") return null;
  const casaram = pecas.filter(
    (peca) =>
      normalizar(peca.codigo_barras) === busca || normalizar(peca.codigo_interno) === busca,
  );
  return casaram.length === 1 ? casaram[0] : null;
}

/**
 * A entrada de "estoque inicial" que nasce junto com a peça quando quem
 * cadastra informa uma quantidade. Um lugar só pros dois cadastros — o do
 * Estoque (`ProdutosSection`) e o da peça avulsa da OS (`cadastrarPecaNova`,
 * #655) — pra o lançamento não sair diferente em cada um (#720).
 *
 * @returns o movimento, ou `null` quando não há o que lançar (vazio ou zero)
 */
export function movimentoDeEstoqueInicial(
  pecaId: string,
  quantidade: number | null,
): Omit<NovoMovimentoEstoque, "deposito_id"> | null {
  if (!quantidade || quantidade <= 0) return null;
  return {
    peca_id: pecaId,
    tipo: "entrada",
    quantidade,
    motivo: "ajuste",
    referencia: "Estoque inicial (cadastro do produto)",
  };
}

// --- Sugestão de compra (#382, FN-07; conta nova na #1102) ----------------

/**
 * Os números da conta da Sugestão de compra, num lugar só, cada um com o
 * texto que explica por que ele existe (decididos na #1102). É regra, não
 * IA. Desde a #1111 ("Estoquista 6"), o prazo padrão, a cobertura, a folga
 * por letra e as semanas do ritmo daqui são o PADRÃO: a loja troca os dela
 * na engrenagem do Comprar (`RegrasDaLoja`, `regrasDaLoja`). Os outros
 * números continuam fixos.
 */
export const REGRAS_DA_SUGESTAO = {
  semanasDoRitmo: {
    valor: 12,
    explicacao:
      "O ritmo de venda olha as últimas 12 semanas (84 dias, contando hoje): é tempo bastante pra uma " +
      "semana fraca não derrubar a média, e pouco pra não carregar a venda de outra estação.",
  },
  diasDeCobertura: {
    valor: 15,
    explicacao:
      "Depois que a compra chega, ela deve durar mais 15 dias: é o intervalo entre uma compra e a próxima.",
  },
  minimoDeDiasComSaida: {
    valor: 3,
    explicacao:
      "Peça que saiu em menos de 3 dias nas 12 semanas vende de vez em quando: a média dela seria um " +
      "número inventado, então a sugestão usa o mínimo ou 'ter 1 e repor quando sair'.",
  },
  minimoDeDiasComEstoqueNoMes: {
    valor: 7,
    explicacao:
      "O mês passado só entra na comparação se a peça teve estoque em pelo menos 7 dias dele: vender 4 " +
      "no único dia em que tinha não quer dizer que ela vende 4 por dia.",
  },
  diasDePecaNova: {
    valor: 30,
    explicacao: "Peça cadastrada há menos de 30 dias ainda não tem história pra tirar média.",
  },
  multiploDaVendaGrande: {
    valor: 3,
    explicacao:
      "Um dia que vendeu mais de 3 vezes a média da semana é venda grande (um frotista, uma promoção): " +
      "a frase avisa, e ela continua na conta.",
  },
  pedidosParaOPrazo: {
    valor: 5,
    explicacao:
      "O prazo do fornecedor é a mediana dos últimos 5 pedidos recebidos: os mais recentes dizem como " +
      "ele entrega hoje, e a mediana não deixa um atraso só dobrar o prazo.",
  },
  minimoDePedidosMedidos: {
    valor: 3,
    explicacao: "Com menos de 3 pedidos recebidos e medidos, ainda não dá pra confiar no prazo medido.",
  },
  prazoPadraoEmDias: {
    valor: 7,
    explicacao: "Sem prazo medido (fornecedor novo ou sem cotação), conta 7 dias de entrega.",
  },
  folgaPorLetra: {
    valor: { A: 5, B: 3, C: 0 },
    explicacao:
      "Dias a mais de estoque pela letra ABC da venda: a peça A (a que mais vende em dinheiro) não pode " +
      "faltar e ganha 5 dias; a B, 3; a C, nenhum.",
  },
} as const;

/**
 * Quantos dias de venda a compra cobre depois de chegar (o "+15 dias";
 * a dona, 10/11). Continua exportado com o nome antigo pra tela. É o PADRÃO:
 * a loja pode ter outro (`dados.regras.diasDeCobertura`, #1111).
 */
export const DIAS_DE_FOLGA_SUGESTAO = REGRAS_DA_SUGESTAO.diasDeCobertura.valor;
/** A janela padrão, em dias de calendário contando hoje, de onde sai o ritmo de saída (12 semanas; a loja pode ter outra, #1111). */
export const DIAS_DO_RITMO_DE_SAIDA = REGRAS_DA_SUGESTAO.semanasDoRitmo.valor * 7;

export interface MovimentoParaConsumo {
  peca_id: string;
  tipo: TipoMovimento;
  motivo: MotivoMovimento;
  quantidade: number;
  criado_em: string;
  /** Pra reconhecer a correção de item da OS (abaixo) e o "Pedido 12" do recebimento. */
  referencia?: string | null;
}

/** Os motivos de saída que são a peça indo embora de verdade, pro cliente. */
const MOTIVOS_DE_CONSUMO: readonly MotivoMovimento[] = ["venda", "uso_em_os"];

/** A peça saiu pro cliente: venda ou uso em OS. Ajuste da Contagem não é. */
function ehSaidaDeConsumo(movimento: MovimentoParaConsumo): boolean {
  return movimento.tipo === "saida" && MOTIVOS_DE_CONSUMO.includes(movimento.motivo);
}

/**
 * O fim da referência que a migration 0071 (`editar_item_ordem`) grava quando
 * um item de OS já lançado é corrigido: "OS 12 (correção de item)". Peça a
 * mais sai como "saida"/"uso_em_os" (já é consumo); peça a menos VOLTA como
 * "entrada"/"ajuste", porque não existe um motivo "des-uso em OS".
 */
export const SUFIXO_CORRECAO_DE_ITEM_DA_OS = " (correção de item)";

/**
 * A peça que voltou pra prateleira porque um item de OS foi corrigido pra
 * menos. Ela desfaz um consumo que nunca aconteceu de verdade (a OS lançou 4,
 * o carro levou 2), então ABATE o ritmo de saída (decisão da dona na revisão
 * do #989). O ajuste da Contagem e o lançado à mão continuam fora: eles
 * corrigem um número errado, não uma saída.
 */
export function ehDevolucaoPorCorrecaoDeOS(movimento: MovimentoParaConsumo): boolean {
  return (
    movimento.tipo === "entrada" &&
    movimento.motivo === "ajuste" &&
    (movimento.referencia ?? "").endsWith(SUFIXO_CORRECAO_DE_ITEM_DA_OS)
  );
}

// --- Datas como "AAAA-MM-DD", sem fuso ---
// O dia já chega local (`diaLocal`); daqui pra frente é só calendário. Por
// isso a conta é em UTC, onde todo dia tem 24 horas: somar dias com a hora
// local erraria na virada de um horário de verão.

function textoDoDia(data: Date): string {
  return [
    data.getUTCFullYear(),
    String(data.getUTCMonth() + 1).padStart(2, "0"),
    String(data.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

/** `dia` mais `dias` dias de calendário (negativo volta). */
function somarDias(dia: string, dias: number): string {
  const [ano, mes, d] = dia.split("-").map(Number);
  return textoDoDia(new Date(Date.UTC(ano, mes - 1, d + dias)));
}

/** O mês-calendário anterior ao de `hoje`: "AAAA-MM" e quantos dias tem. */
function mesAnterior(hoje: string): { competencia: string; diasNoMes: number } {
  const [ano, mes] = hoje.split("-").map(Number);
  // Dia 0 do mês de hoje é o último dia do mês anterior (28, 29, 30 ou 31).
  const ultimoDia = new Date(Date.UTC(ano, mes - 1, 0));
  return { competencia: textoDoDia(ultimoDia).slice(0, 7), diasNoMes: ultimoDia.getUTCDate() };
}

/** Arredonda a 6 casas: tira a cauda do ponto flutuante (0,1 + 0,2). */
function semCauda(numero: number): number {
  return Math.round(numero * 1e6) / 1e6;
}

/** O que mudou no estoque de UMA peça num dia, e quanto dele foi venda. */
interface DiaDaPeca {
  /** Entradas menos saídas, de todos os motivos. */
  liquido: number;
  /** Venda e uso em OS, menos a volta por correção de item de OS. */
  consumo: number;
}

/** Quanto vendeu num período e em quantos dias a peça tinha o que vender. */
interface Periodo {
  vendido: number;
  diasComEstoque: number;
  diasComSaida: number;
  /** Dias do período em que a peça já existia (do cadastro em diante). */
  diasDaPeca: number;
}

/**
 * As datas da conta, calculadas UMA vez por chamada, e não uma vez por peça:
 * com 8.000 peças, refazer os 84 dias e o nome do mês em cada uma levava
 * quase um segundo pra abrir a tela.
 */
interface Calendario {
  hoje: string;
  /** Os dias da janela do ritmo (12 semanas, ou as da loja), de hoje (posição 0) pra trás. */
  dias: readonly string[];
  /**
   * Os dias que a conta percorre, de hoje pra trás: a janela do ritmo e, se
   * ela for mais curta que o mês passado inteiro (4 semanas da loja, #1111),
   * até o dia 1º dele. Com 12 semanas é a própria janela.
   */
  diasDaVolta: readonly string[];
  /** O mês passado: o primeiro e o último dia, quantos dias tem e o nome. */
  mes: { inicio: string; fim: string; diasNoMes: number; nome: string };
}

function montarCalendario(hoje: string, diasDoRitmo: number = DIAS_DO_RITMO_DE_SAIDA): Calendario {
  const mes = mesAnterior(hoje);
  const inicioDoMes = `${mes.competencia}-01`;
  const diasDaVolta = Array.from(
    { length: Math.max(diasDoRitmo, diasEntre(inicioDoMes, hoje) + 1) },
    (_, atras) => somarDias(hoje, -atras),
  );
  return {
    hoje,
    dias: diasDaVolta.slice(0, diasDoRitmo),
    diasDaVolta,
    mes: {
      inicio: `${mes.competencia}-01`,
      fim: `${mes.competencia}-${String(mes.diasNoMes).padStart(2, "0")}`,
      diasNoMes: mes.diasNoMes,
      nome: mesPorExtenso(mes.competencia),
    },
  };
}

/**
 * Quantos dias de movimento (contando hoje) a leitura precisa trazer pra
 * conta do ritmo: as semanas da loja e, se elas forem mais curtas que o mês
 * passado inteiro (4 semanas, #1111), desde o dia 1º dele. Com as 12
 * semanas de sempre, são os mesmos 84 dias.
 */
export function diasParaLerORitmo(hoje: string, semanasDoRitmo: number): number {
  return montarCalendario(hoje, semanasDoRitmo * 7).diasDaVolta.length;
}

/** Quantos dias de `inicio` a `fim` (os dois inclusive) são do cadastro em diante. */
function diasDesdeOCadastro(inicio: string, fim: string, criadaEm: string): number {
  if (criadaEm <= inicio) return diasEntre(inicio, fim) + 1;
  if (criadaEm > fim) return 0;
  return diasEntre(criadaEm, fim) + 1;
}

/**
 * O ritmo de saída de uma peça (#1102): o MAIOR entre o mês-calendário
 * anterior e as últimas 12 semanas, os dois por dia COM ESTOQUE.
 *
 * Por que o maior: o mês passado pega a peça que começou a vender mais (a
 * média de 12 semanas demora a subir); as 12 semanas seguram o mês passado
 * fraco por acaso. Errar pra mais é comprar um pouco antes; errar pra menos
 * é o carro no pátio esperando peça.
 *
 * Mas o mês passado só entra na comparação com pelo menos 7 dias de estoque
 * (`minimoDeDiasComEstoqueNoMes`): a peça que ficou zerada o mês todo e
 * vendeu 4 no único dia em que teve viraria "4 por dia", e a sugestão
 * mandaria comprar 100. Com tão poucos dias, quem fala são as 12 semanas.
 *
 * Por que só os dias com estoque: peça que ficou zerada metade do mês não
 * vendeu porque não tinha, não porque ninguém quis. Dividir pelo mês inteiro
 * cortaria o ritmo pela metade e a próxima compra viria pequena — e a peça
 * zeraria de novo.
 *
 * O saldo de cada dia é reconstruído de trás pra frente: o saldo de hoje
 * menos tudo o que entrou e mais tudo o que saiu depois daquele dia (todos os
 * motivos: compra, ajuste e venda mexem no que tinha na prateleira). Um dia
 * tem estoque quando começou com saldo, OU quando vendeu (se vendeu, tinha:
 * a compra que chegou de manhã e saiu de tarde).
 *
 * Dia antes do cadastro da peça (`criadaEm`, dia local) não conta pra nada:
 * nem como dia com estoque, nem como dia zerado. A peça não existia.
 */
function analisarRitmo(
  dias: ReadonlyMap<string, DiaDaPeca> | undefined,
  saldoHoje: number,
  calendario: Calendario,
  criadaEm: string,
): Pick<
  ExplicacaoDaSugestao,
  "ritmoPorDia" | "fonteDoRitmo" | "mesPassado" | "dozeSemanas" | "diasZeradoNoPeriodo"
> & {
  consumoPorDia: Map<string, number>;
  /** Dias sem estoque no mês passado (só os da peça já cadastrada): a base da venda perdida (#1110). */
  diasZeradoNoMes: number;
} {
  const { mes, hoje } = calendario;
  const janela = calendario.dias;
  const doze: Periodo = { vendido: 0, diasComEstoque: 0, diasComSaida: 0, diasDaPeca: 0 };
  const doMes: Periodo = { vendido: 0, diasComEstoque: 0, diasComSaida: 0, diasDaPeca: 0 };
  const consumoPorDia = new Map<string, number>();

  if (!dias || dias.size === 0) {
    // Caminho curto (a maioria do catálogo): sem movimento, o saldo foi o
    // mesmo a janela toda. Ou teve estoque todos os dias, ou nenhum.
    doze.diasDaPeca = diasDesdeOCadastro(janela[janela.length - 1], hoje, criadaEm);
    doMes.diasDaPeca = diasDesdeOCadastro(mes.inicio, mes.fim, criadaEm);
    if (semCauda(saldoHoje) > 0) {
      doze.diasComEstoque = doze.diasDaPeca;
      doMes.diasComEstoque = doMes.diasDaPeca;
    }
  } else {
    // Movimento com dia depois de hoje (relógio errado de algum computador)
    // já está no saldo de hoje: ele é "depois" de todos os dias da janela.
    let saldoNoFimDoDia = saldoHoje;
    for (const [dia, movimento] of dias) if (dia > hoje) saldoNoFimDoDia -= movimento.liquido;
    const inicioDaJanela = janela[janela.length - 1];
    for (const dia of calendario.diasDaVolta) {
      if (dia < criadaEm) break; // daqui pra trás a peça ainda não existia
      const movimento = dias.get(dia);
      const liquido = movimento?.liquido ?? 0;
      const consumo = movimento?.consumo ?? 0;
      const saldoNoInicioDoDia = saldoNoFimDoDia - liquido;
      saldoNoFimDoDia = saldoNoInicioDoDia;
      const vendeu = semCauda(consumo) > 0;
      const temEstoque = semCauda(saldoNoInicioDoDia) > 0 || vendeu;
      const naJanela = dia >= inicioDaJanela;
      if (consumo !== 0 && naJanela) consumoPorDia.set(dia, consumo);
      const periodos: Periodo[] = [];
      if (naJanela) periodos.push(doze);
      if (dia >= mes.inicio && dia <= mes.fim) periodos.push(doMes);
      for (const periodo of periodos) {
        periodo.diasDaPeca += 1;
        periodo.vendido += consumo;
        if (temEstoque) periodo.diasComEstoque += 1;
        if (vendeu) periodo.diasComSaida += 1;
      }
    }
  }
  // Nunca negativo: a correção pode estar na janela e a saída original não
  // (OS de 4 meses atrás corrigida ontem). Aí a peça só não tem venda.
  const vendidoMes = Math.max(0, semCauda(doMes.vendido));
  const vendidoDoze = Math.max(0, semCauda(doze.vendido));
  const porDiaMes = doMes.diasComEstoque > 0 ? vendidoMes / doMes.diasComEstoque : null;
  const porDiaDoze = doze.diasComEstoque > 0 ? vendidoDoze / doze.diasComEstoque : null;
  const mesVale =
    porDiaMes !== null && doMes.diasComEstoque >= REGRAS_DA_SUGESTAO.minimoDeDiasComEstoqueNoMes.valor;

  let fonteDoRitmo: FonteDoRitmo | null = null;
  if (mesVale && (porDiaDoze === null || porDiaMes > porDiaDoze)) fonteDoRitmo = "mes_passado";
  else if (porDiaDoze !== null) fonteDoRitmo = "doze_semanas";
  const ritmoPorDia =
    fonteDoRitmo === "mes_passado"
      ? (porDiaMes ?? 0)
      : fonteDoRitmo === "doze_semanas"
        ? (porDiaDoze ?? 0)
        : 0;
  const diasZeradoNoPeriodo =
    fonteDoRitmo === "mes_passado"
      ? doMes.diasDaPeca - doMes.diasComEstoque
      : fonteDoRitmo === "doze_semanas"
        ? doze.diasDaPeca - doze.diasComEstoque
        : 0;

  return {
    ritmoPorDia,
    fonteDoRitmo,
    mesPassado: {
      nome: mes.nome,
      vendido: vendidoMes,
      diasComEstoque: doMes.diasComEstoque,
      diasNoMes: mes.diasNoMes,
      porDia: porDiaMes,
    },
    dozeSemanas: {
      vendido: vendidoDoze,
      diasComEstoque: doze.diasComEstoque,
      dias: janela.length,
      diasComSaida: doze.diasComSaida,
      porDia: porDiaDoze,
    },
    diasZeradoNoPeriodo,
    consumoPorDia,
    diasZeradoNoMes: doMes.diasDaPeca - doMes.diasComEstoque,
  };
}

/** Os movimentos agrupados por peça e por dia local (`diaLocal`). */
function diasPorPeca(movimentos: readonly MovimentoParaConsumo[]): Map<string, Map<string, DiaDaPeca>> {
  const porPeca = new Map<string, Map<string, DiaDaPeca>>();
  for (const movimento of movimentos) {
    const quantidade = Number(movimento.quantidade);
    const ehConsumo = ehSaidaDeConsumo(movimento);
    const ehDevolucao = ehDevolucaoPorCorrecaoDeOS(movimento);
    let dias = porPeca.get(movimento.peca_id);
    if (!dias) {
      dias = new Map();
      porPeca.set(movimento.peca_id, dias);
    }
    const dia = diaLocal(movimento.criado_em);
    const atual = dias.get(dia) ?? { liquido: 0, consumo: 0 };
    atual.liquido += movimento.tipo === "entrada" ? quantidade : -quantidade;
    if (ehConsumo) atual.consumo += quantidade;
    if (ehDevolucao) atual.consumo -= quantidade;
    dias.set(dia, atual);
  }
  return porPeca;
}

/** O dia local do cadastro ("AAAA-MM-DD"), ou "" quando a data não dá pra ler. */
function diaDoCadastro(criadoEm: string): string {
  const dia = diaLocal(criadoEm);
  return /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : "";
}

/**
 * O ritmo de uma peça e se ele vale, num lugar só: a Sugestão de compra
 * (#1102) e o Dinheiro parado (#1109) usam o MESMO número. Se cada um
 * decidisse sozinho o que é "pouco histórico", a peça podia estar
 * "sobrando" numa aba e "faltando" na outra.
 *
 * Pouco histórico (peça cadastrada há menos de 30 dias, ou que saiu em
 * menos de 3 dias nas 12 semanas) não tem média: aí `ritmoDaConta` é 0.
 */
function ritmoDaPeca(
  peca: { criado_em: string },
  saldo: number,
  diasDaPeca: ReadonlyMap<string, DiaDaPeca> | undefined,
  calendario: Calendario,
) {
  const regras = REGRAS_DA_SUGESTAO;
  // O dia do cadastro, no fuso da loja. Data que não dá pra ler conta
  // como peça antiga: melhor que sumir com os dias de estoque dela.
  const criadaEm = diaDoCadastro(peca.criado_em);
  const ritmo = analisarRitmo(diasDaPeca, saldo, calendario, criadaEm);
  const diasDeCadastro = criadaEm ? diasEntre(criadaEm, calendario.hoje) : Number.POSITIVE_INFINITY;
  const pecaNova = diasDeCadastro < regras.diasDePecaNova.valor;
  const poucasSaidas = ritmo.dozeSemanas.diasComSaida < regras.minimoDeDiasComSaida.valor;
  return {
    ritmo,
    diasDeCadastro,
    pecaNova,
    poucasSaidas,
    /** O ritmo que entra na conta: 0 no pouco histórico. */
    ritmoDaConta: pecaNova || poucasSaidas ? 0 : ritmo.ritmoPorDia,
  };
}

export interface PecaParaSugestao {
  id: string;
  descricao: string;
  unidade: string | null;
  estoque_minimo: number | null;
  ativo: boolean;
  /** Pra letra ABC da reposição (venda × preço). Sem preço, a peça é C. */
  preco_venda: number | null;
  /** Quando a peça foi cadastrada (ISO): a de menos de 30 dias não tira média. */
  criado_em: string;
  /** A medida do pneu ("205/55 R16"): junta as marcas no "Pneus por medida" (#1110). */
  medida?: string | null;
  marca?: string | null;
}

export interface CotacaoParaSugestao {
  peca_id: string;
  fornecedor_id: string;
  fornecedor_nome: string;
  preco: number;
  criado_em: string;
  /**
   * `false` = fornecedor inativo (#1110). A cotação dele ainda conta como o
   * custo da última compra, mas não vira sugestão nem alerta. Ausente = ativo.
   */
  fornecedor_ativo?: boolean;
}

export interface PedidoParaSugestao {
  status: "pendente" | "parcial" | "recebido" | "cancelado";
  itens: { peca_id: string; quantidade_pedida: number; quantidade_recebida: number }[];
}

/** Um pedido ao fornecedor, pra medir quanto tempo ele leva pra entregar. */
export interface PedidoParaPrazo {
  fornecedor_id: string;
  /** O número por loja: a entrada do recebimento grava "Pedido <numero>". */
  numero: number;
  /** "AAAA-MM-DD". */
  data_pedido: string;
  status: "pendente" | "parcial" | "recebido" | "cancelado";
  /** Pra reconhecer o pedido que veio de nota importada (`ehPedidoDeNotaImportada`). */
  observacao?: string | null;
}

/** De onde veio o ritmo: o mês-calendário anterior ou as últimas 12 semanas. */
export type FonteDoRitmo = "mes_passado" | "doze_semanas";

/**
 * Os números por trás de uma linha da sugestão, e a frase que os conta. É
 * o que a tela mostra embaixo da peça e o que o assistente (#458) vai ler.
 */
export interface ExplicacaoDaSugestao {
  /** O ritmo usado na conta; 0 no pouco histórico. */
  ritmoPorDia: number;
  /** `null` quando nenhum dos dois períodos teve um dia com estoque. */
  fonteDoRitmo: FonteDoRitmo | null;
  /** `porDia` é `null` quando a peça não teve estoque nenhum dia do mês. */
  mesPassado: {
    nome: string;
    vendido: number;
    diasComEstoque: number;
    diasNoMes: number;
    porDia: number | null;
  };
  dozeSemanas: {
    vendido: number;
    diasComEstoque: number;
    dias: number;
    diasComSaida: number;
    porDia: number | null;
  };
  /** Dias sem estoque no período que deu o ritmo (0 se nenhum). */
  diasZeradoNoPeriodo: number;
  /** Preenchido quando não deu pra tirar média: o porquê e o que foi usado no lugar. */
  poucoHistorico: null | {
    motivo: "poucas_saidas" | "peca_nova";
    diasComSaida: number;
    diasDeCadastro: number;
    usou: "minimo" | "ter_um";
  };
  /** Dias que venderam mais de 3× a média da semana. Só aviso: continuam na conta. */
  vendasGrandes: { dia: string; quantidade: number }[];
  /** Vendido nas 12 semanas / 12. */
  mediaSemanal: number;
  /**
   * `digitado`: o prazo é o cadastrado no fornecedor (#1111), que vale no
   * lugar do medido; `pedidosMedidos` continua dizendo quantos foram medidos.
   */
  prazo: { dias: number; medido: boolean; pedidosMedidos: number; digitado: boolean };
  letra: LetraABC;
  /** Dias a mais pela letra (A 5, B 3, C 0). */
  folga: number;
  /** Dias que a compra cobre depois de chegar (15). */
  cobertura: number;
  /** Em unidades: com o saldo nisso ou abaixo, é hora de comprar. 0 no pouco histórico. */
  pontoDePedido: number;
  /** Quanto ter, sem arredondar (a frase mostra arredondado pra cima). */
  alvo: number;
  /** O alvo é o mínimo cadastrado (que ficou acima da conta pela venda). */
  alvoDoMinimo: boolean;
  /**
   * O que o ajuste da peça nesta loja (#1111) mudou na linha, pra frase e pra
   * tela; `null` quando nada mudou (sem ajuste, ou ajuste que não pesou).
   */
  ajuste: AjusteDaLinha | null;
  /**
   * A estimativa da venda perdida no mês passado (#1110): os dias que a peça
   * ficou zerada nele × o ritmo da linha. `null` quando não ficou zerada ou
   * não há ritmo (inclui o pouco histórico).
   */
  vendaPerdida: VendaPerdida | null;
  frase: string;
}

/** O que o ajuste da peça nesta loja mudou na linha (#1111). */
export interface AjusteDaLinha {
  /** O mínimo da conta é o desta loja, no lugar do `estoque_minimo` da peça. */
  minimoDaLoja: boolean;
  /** Quanto a conta pedia antes da embalagem e do máximo (até 2 casas, pra cima). */
  semAjuste: number;
  /** A embalagem, quando ela mudou a quantidade; senão `null`. */
  multiplo: number | null;
  /** O máximo desta loja, quando ele limitou a quantidade; senão `null`. */
  maximo: number | null;
}

export interface VendaPerdida {
  /** Dias sem estoque no mês-calendário anterior (só os dias da peça já cadastrada). */
  diasZerado: number;
  /** diasZerado × ritmo por dia, sem a cauda do ponto flutuante. */
  quantidade: number;
  /**
   * quantidade × (preço de venda − custo da última compra), no centavo; 0 se
   * a peça vende no prejuízo. `null` sem custo ou sem preço de venda.
   */
  valor: number | null;
  /** Por que o valor ficou `null` (a frase diz qual dos dois faltou); `null` quando há valor. */
  semValor: "sem_custo" | "sem_preco_de_venda" | null;
}

export interface LinhaSugestaoCompra {
  peca_id: string;
  descricao: string;
  unidade: string | null;
  saldo: number;
  estoque_minimo: number | null;
  /** O ritmo da conta, sem arredondar (quem mostra arredonda); 0 no pouco histórico. */
  consumoPorDia: number;
  /** saldo / consumoPorDia; `null` quando não há ritmo. */
  diasRestantes: number | null;
  /** Pedido ao fornecedor e ainda não chegou (pendente ou parcial). */
  jaPedido: number;
  /**
   * Nunca negativa; zero quando o que já está pedido cobre o alvo. Número
   * inteiro, a não ser com embalagem fracionada da loja (#1111: frasco de 0,5).
   */
  quantidadeSugerida: number;
  fornecedor: { id: string; nome: string } | null;
  preco: number | null;
  /** `totalDaLinha(quantidadeSugerida, preco)`; `null` sem cotação. */
  total: number | null;
  letra: LetraABC;
  explicacao: ExplicacaoDaSugestao;
}

/**
 * A quantidade com a embalagem e o máximo desta loja (#1111), na ordem
 * decidida: a quantidade da conta → o teto do máximo → arredonda PRA CIMA ao
 * múltiplo (12 com caixa de 12 = 12, não 24); se a caixa passar do teto,
 * arredonda pra BAIXO ao múltiplo (e, se não couber uma caixa, fica 0).
 *
 * Sem embalagem, a compra segue em número inteiro, como antes. Com embalagem
 * fracionada (frasco de 0,5 L), a conta parte da falta com 2 casas: 6,2 L
 * com frasco de 0,5 vira 6,5, e não 7. Toda divisão passa pelo `semCauda`
 * antes do `ceil`/`floor`: 1,1 / 0,1 dá 11,000000000000002 no computador, e
 * sem o cuidado o `ceil` pediria 1,2.
 *
 * O teto é máximo − saldo − já pedido, nunca negativo.
 *
 * Sem ajuste nenhum, é a conta de sempre (#1102): a falta arredondada a 6
 * casas ANTES do `ceil`, de propósito. O ritmo é uma divisão (25 vendidos em
 * 11 dias) e a conta que deveria dar 50 (25 / 11 × 22) dá 50.00000000000001
 * no computador — sem esse cuidado, o `ceil` mandaria comprar 51. Seis casas
 * tiram a cauda sem esconder fração de verdade.
 */
function quantidadeComAjuste(
  alvo: number,
  saldo: number,
  jaPedido: number,
  ajuste: AjusteDaReposicao | undefined,
): { quantidade: number; semAjuste: number; multiplo: number | null; maximo: number | null } {
  const multiplo = ajuste?.multiplo != null && Number(ajuste.multiplo) > 0 ? Number(ajuste.multiplo) : null;
  const maximo = ajuste?.maximo != null ? Number(ajuste.maximo) : null;
  const falta = Math.max(0, semCauda(alvo - saldo - jaPedido));
  // Sem embalagem (ou caixa de número inteiro), a conta é em número inteiro;
  // com embalagem fracionada, em centésimos (a coluna é numeric(12,2)).
  const passoDaConta = multiplo !== null && !Number.isInteger(multiplo) ? 0.01 : 1;
  const semAjuste = semCauda(Math.ceil(semCauda(falta / passoDaConta)) * passoDaConta);
  const passo = multiplo ?? 1;
  const teto = maximo === null ? null : Math.max(0, semCauda(maximo - saldo - jaPedido));
  let limitou = false;
  let quantidade = semAjuste;
  if (teto !== null && quantidade > teto) {
    quantidade = teto;
    limitou = true;
  }
  const limitada = quantidade;
  quantidade = semCauda(Math.ceil(semCauda(quantidade / passo)) * passo);
  if (teto !== null && quantidade > teto) {
    quantidade = semCauda(Math.floor(semCauda(teto / passo)) * passo);
    limitou = true;
  }
  quantidade = Math.max(0, quantidade);
  return {
    quantidade,
    semAjuste,
    multiplo: multiplo !== null && quantidade !== limitada ? multiplo : null,
    maximo: limitou ? maximo : null,
  };
}

/**
 * "Arredondei de 7 pra 12: vem em caixa com 12." /
 * "A conta pedia 17; ficou em 5 pro estoque não passar de 10, o máximo desta loja."
 *
 * O máximo é o teto do ESTOQUE (saldo + já pedido + compra), não da compra:
 * a frase diz quanto a compra ficou, pra ninguém ler "limitei a 10" e achar
 * que vai comprar 10. Com o máximo, a caixa só aparece quando arredondou PRA
 * BAIXO pra caber no teto (`quantidadeComAjuste`), e ela explica por que a
 * compra ficou abaixo do teto.
 */
function fraseDoAjuste(ajuste: AjusteDaLinha | null, quantidade: number): string | null {
  if (!ajuste || (ajuste.multiplo === null && ajuste.maximo === null)) return null;
  const caixa = ajuste.multiplo === null ? "" : `vem em caixa com ${quantidadeEmTexto(ajuste.multiplo)}`;
  if (ajuste.maximo === null) {
    return `Arredondei de ${quantidadeEmTexto(ajuste.semAjuste)} pra ${quantidadeEmTexto(quantidade)}: ${caixa}.`;
  }
  const limite =
    `A conta pedia ${quantidadeEmTexto(ajuste.semAjuste)}; ficou em ${quantidadeEmTexto(quantidade)} ` +
    `pro estoque não passar de ${quantidadeEmTexto(ajuste.maximo)}, o máximo desta loja`;
  return ajuste.multiplo === null ? `${limite}.` : `${limite}: ${caixa}.`;
}

/**
 * O que já foi pedido ao fornecedor e ainda não chegou, por peça.
 *
 * Só pedido `pendente` ou `parcial`: o `recebido` já virou saldo (ou foi
 * fechado com falta e não vem mais) e o `cancelado` não vem nunca. O `max(0)`
 * segura o item que chegou a mais que o pedido — sem ele, o excesso viraria
 * desconto negativo e a sugestão subiria por causa de uma entrega maior.
 */
function jaPedidoPorPeca(pedidos: readonly PedidoParaSugestao[]): Map<string, number> {
  const porPeca = new Map<string, number>();
  for (const pedido of pedidos) {
    if (pedido.status !== "pendente" && pedido.status !== "parcial") continue;
    for (const item of pedido.itens) {
      const falta = Math.max(0, item.quantidade_pedida - item.quantidade_recebida);
      porPeca.set(item.peca_id, (porPeca.get(item.peca_id) ?? 0) + falta);
    }
  }
  return porPeca;
}

const compararNomes = new Intl.Collator("pt-BR").compare;

/**
 * O fornecedor sugerido pra cada peça: o mais barato, olhando só a ÚLTIMA
 * cotação de cada fornecedor — a mesma regra do `melhorCotacaoPorFornecedor`
 * (`src/lib/cotacoesPecas.ts`), reescrita aqui porque `src/schemas/` é conta
 * pura e não importa de `src/lib/`. Preço antigo e mais barato não vale: é
 * o preço que o fornecedor não pratica mais.
 *
 * Empate de preço vai pelo nome (e, se até o nome empatar, pelo id), pra
 * sugestão sair sempre a mesma: depender da ordem que o banco devolveu faria
 * o fornecedor trocar sozinho de uma abertura da tela pra outra.
 */
function compararCotacoes(a: CotacaoParaSugestao, b: CotacaoParaSugestao): number {
  if (a.preco !== b.preco) return a.preco - b.preco;
  const porNome = compararNomes(a.fornecedor_nome, b.fornecedor_nome);
  if (porNome !== 0) return porNome;
  return a.fornecedor_id < b.fornecedor_id ? -1 : a.fornecedor_id > b.fornecedor_id ? 1 : 0;
}

function melhorCotacaoPorPeca(
  cotacoes: readonly CotacaoParaSugestao[],
): Map<string, CotacaoParaSugestao> {
  const ultimaPorPecaEFornecedor = new Map<string, CotacaoParaSugestao>();
  for (const cotacao of cotacoes) {
    const chave = `${cotacao.peca_id}\u0000${cotacao.fornecedor_id}`;
    const existente = ultimaPorPecaEFornecedor.get(chave);
    if (!existente || new Date(cotacao.criado_em) > new Date(existente.criado_em)) {
      ultimaPorPecaEFornecedor.set(chave, cotacao);
    }
  }
  const melhorPorPeca = new Map<string, CotacaoParaSugestao>();
  for (const cotacao of ultimaPorPecaEFornecedor.values()) {
    const atual = melhorPorPeca.get(cotacao.peca_id);
    if (!atual || compararCotacoes(cotacao, atual) < 0) melhorPorPeca.set(cotacao.peca_id, cotacao);
  }
  return melhorPorPeca;
}

/**
 * A letra ABC da reposição (#1102): pela venda das 12 semanas (quantidade ×
 * preço de venda), com os mesmos cortes da Curva ABC das Relações (#390).
 * A letra dá a folga: o que mais pesa na venda é o que menos pode faltar.
 *
 * Peça sem preço de venda fica fora da conta e vai pro C: inventar um preço
 * daria uma letra que ninguém consegue conferir. O desempate é pelo id, e
 * não pela descrição, porque descrição pode repetir no catálogo.
 */
function letraDaReposicao(
  pecas: readonly { peca: PecaParaSugestao; vendido: number }[],
): Map<string, LetraABC> {
  const curva = classificarABC(
    pecas,
    ({ peca, vendido }) => (peca.preco_venda ? vendido * peca.preco_venda : null),
    CORTES_ABC,
    ({ peca }) => peca.id,
  );
  return new Map(curva.linhas.map(({ linha, letra }) => [linha.peca.id, letra]));
}

/**
 * O começo da observação que a importação de nota XML grava no pedido
 * (`observacaoDaImportacao`, em `src/lib/pedidosCompra.ts`, copiado aqui
 * porque `src/schemas/` é conta pura e não importa de `src/lib/`).
 */
const INICIOS_DA_NOTA_IMPORTADA = ["Importado da NFe", "Importado de nota fiscal XML"] as const;

/**
 * O pedido nasceu da importação de uma nota fiscal pelo XML (#1020): ele é
 * criado já "recebido", com a data de hoje e a entrada no mesmo dia. Não é
 * um pedido que esperou o fornecedor, então não mede prazo nenhum — contar
 * daria "o fornecedor leva 0 dias", e a peça seria pedida tarde demais.
 *
 * Reconhece pelo texto que a importação grava ("Importado da NFe nº 123
 * (chave …)", ou sem a chave, nas notas de antes da #1020) e, por garantia,
 * pela chave de acesso de 44 dígitos que o `buscarPedidoDaNota` procura.
 */
export function ehPedidoDeNotaImportada(observacao: string | null | undefined): boolean {
  if (!observacao) return false;
  return (
    INICIOS_DA_NOTA_IMPORTADA.some((inicio) => observacao.startsWith(inicio)) ||
    /chave \d{44}/.test(observacao)
  );
}

/** A referência que o recebimento grava na entrada (`nomePedido`): "Pedido 12". */
function referenciaDoPedido(numero: number): string {
  return `Pedido ${numero}`;
}

/**
 * Quantos dias cada fornecedor leva pra entregar, medido nos pedidos que
 * já chegaram (#1102): do dia do pedido até o dia da ÚLTIMA entrada com a
 * referência dele ("Pedido 12") — é quando o pedido ficou completo.
 *
 * Só pedido `recebido`: o parcial ainda não acabou de chegar e o cancelado
 * nunca chegou. O que veio de nota importada também fica fora: nasce
 * recebido no mesmo dia e diria "0 dias". Pedido sem entrada achada, ou com entrada antes do pedido
 * (data digitada errada), fica fora: é melhor medir com menos pedidos do que
 * com um número inventado.
 *
 * Usa a mediana dos últimos 5 (a do meio, e não a média, pra uma entrega que
 * atrasou um mês não dobrar o prazo), arredondada pra cima em dia inteiro.
 * Com menos de 3 pedidos medidos, ainda não dá pra confiar: vale o padrão.
 */
function prazoPorFornecedor(
  pedidos: readonly PedidoParaPrazo[],
  entradas: readonly MovimentoParaConsumo[],
  prazoPadrao: number,
): Map<string, ExplicacaoDaSugestao["prazo"]> {
  const ultimaChegada = new Map<string, string>();
  for (const entrada of entradas) {
    if (entrada.tipo !== "entrada" || entrada.motivo !== "compra" || !entrada.referencia) continue;
    const dia = diaLocal(entrada.criado_em);
    const atual = ultimaChegada.get(entrada.referencia);
    if (!atual || dia > atual) ultimaChegada.set(entrada.referencia, dia);
  }
  const medidosPorFornecedor = new Map<string, { data: string; numero: number; dias: number }[]>();
  for (const pedido of pedidos) {
    if (pedido.status !== "recebido" || ehPedidoDeNotaImportada(pedido.observacao)) continue;
    const chegada = ultimaChegada.get(referenciaDoPedido(pedido.numero));
    if (!chegada) continue;
    const dias = diasEntre(pedido.data_pedido, chegada);
    if (dias < 0) continue;
    const lista = medidosPorFornecedor.get(pedido.fornecedor_id) ?? [];
    lista.push({ data: pedido.data_pedido, numero: pedido.numero, dias });
    medidosPorFornecedor.set(pedido.fornecedor_id, lista);
  }
  const prazos = new Map<string, ExplicacaoDaSugestao["prazo"]>();
  for (const [fornecedorId, medidos] of medidosPorFornecedor) {
    const recentes = medidos
      .sort((a, b) => (a.data !== b.data ? (a.data < b.data ? 1 : -1) : b.numero - a.numero))
      .slice(0, REGRAS_DA_SUGESTAO.pedidosParaOPrazo.valor)
      .map((m) => m.dias)
      .sort((a, b) => a - b);
    prazos.set(fornecedorId, prazoDosDias(recentes, prazoPadrao));
  }
  return prazos;
}

/** O prazo medido; com menos de 3 pedidos medidos, o padrão da loja (`prazoPadrao`). */
function prazoDosDias(dias: readonly number[], prazoPadrao: number): ExplicacaoDaSugestao["prazo"] {
  if (dias.length < REGRAS_DA_SUGESTAO.minimoDePedidosMedidos.valor) {
    return { dias: prazoPadrao, medido: false, pedidosMedidos: dias.length, digitado: false };
  }
  const meio = Math.floor(dias.length / 2);
  const mediana = dias.length % 2 === 1 ? dias[meio] : (dias[meio - 1] + dias[meio]) / 2;
  return { dias: Math.ceil(mediana), medido: true, pedidosMedidos: dias.length, digitado: false };
}

const formatoQuantidade = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
  useGrouping: false,
});
const formatoRitmo = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1, useGrouping: false });
const formatoRitmoPequeno = new Intl.NumberFormat("pt-BR", {
  maximumSignificantDigits: 1,
  useGrouping: false,
});

/** Quantidade como vem (até 2 casas, a da coluna), com vírgula. */
function quantidadeEmTexto(numero: number): string {
  return formatoQuantidade.format(semCauda(numero));
}

/**
 * Ritmo com 1 casa ("0,4"). Ritmo que existe mas é menor que 0,05 ganharia
 * um "0 por dia" que contradiz o "vendeu 3": aí vai com 1 algarismo ("0,04").
 */
function ritmoEmTexto(porDia: number): string {
  const texto = formatoRitmo.format(porDia);
  return texto === "0" && porDia > 0 ? formatoRitmoPequeno.format(porDia) : texto;
}

const formatosDaConta = [2, 3, 4, 5, 6].map(
  (casas) =>
    [casas, new Intl.NumberFormat("pt-BR", { maximumFractionDigits: casas, useGrouping: false })] as const,
);

/**
 * O ritmo como aparece na conta do "ideal" ("0,71 por dia × 30 dias"), com
 * as casas que bastam pra conta fechar de cabeça: começa com 2 e só põe mais
 * quando, arredondado, o ritmo × os dias não daria o ideal mostrado (0,70 ×
 * 30 = 21, mas o ideal é 22 porque o ritmo é 0,7004). Se nem com 6 casas
 * fechar, diz "cerca de" em vez de mostrar uma conta que não bate.
 */
function ritmoDaConta(ritmo: number, diasDaConta: number, ideal: number): string {
  for (const [casas, formato] of formatosDaConta) {
    const mostrado = Math.round(ritmo * 10 ** casas) / 10 ** casas;
    if (Math.ceil(semCauda(mostrado * diasDaConta)) === ideal) return formato.format(mostrado);
  }
  return `cerca de ${ritmoEmTexto(ritmo)}`;
}

function dias(numero: number): string {
  return `${quantidadeEmTexto(numero)} ${numero === 1 ? "dia" : "dias"}`;
}

/** "Tem 3 e já pediu 2: recomendo comprar 7." (ou "o que já foi pedido cobre"). */
function fraseDoQueTemEDoQueComprar(
  linha: Pick<LinhaSugestaoCompra, "saldo" | "jaPedido" | "quantidadeSugerida">,
): string {
  const tem =
    linha.jaPedido > 0
      ? `Tem ${quantidadeEmTexto(linha.saldo)} e já pediu ${quantidadeEmTexto(linha.jaPedido)}`
      : `Tem ${quantidadeEmTexto(linha.saldo)}`;
  if (linha.quantidadeSugerida > 0) {
    return `${tem}: recomendo comprar ${quantidadeEmTexto(linha.quantidadeSugerida)}.`;
  }
  return linha.jaPedido > 0
    ? `${tem}: o que já foi pedido cobre, não precisa comprar agora.`
    : `${tem}: não precisa comprar agora.`;
}

/**
 * "estimo 16 vendas perdidas (R$ 800,00 que deixou de ganhar)" (#1110). A
 * quantidade vai com 1 casa, como o ritmo; sem valor, diz o que faltou.
 */
function estimativaDaVendaPerdida(perdida: VendaPerdida): string {
  const quantidade = ritmoEmTexto(perdida.quantidade);
  const vendas = quantidade === "1" ? "venda perdida" : "vendas perdidas";
  const emReais =
    perdida.valor !== null
      ? `${formatarMoeda(perdida.valor)} que deixou de ganhar`
      : perdida.semValor === "sem_preco_de_venda"
        ? "sem preço de venda, não dá pra dizer em R$"
        : "sem custo de compra, não dá pra dizer em R$";
  return `estimo ${quantidade} ${vendas} (${emReais})`;
}

/**
 * A venda que a peça perdeu no mês passado por estar zerada (#1110): os dias
 * sem estoque nele × o ritmo da linha (o mesmo da compra; 0 no pouco
 * histórico, e aí não há estimativa). O valor é o LUCRO que deixou de entrar:
 * cada venda × (preço de venda − custo da última compra), no centavo. Vender no
 * prejuízo não perde lucro, então o valor fica 0, nunca negativo. Sem custo ou
 * sem preço de venda não dá pra dizer em reais: só a quantidade.
 */
function estimarVendaPerdida(
  diasZerado: number,
  ritmoPorDia: number,
  peca: PecaParaSugestao,
  custo: UltimoCusto | undefined,
): VendaPerdida | null {
  if (diasZerado <= 0 || !(ritmoPorDia > 0)) return null;
  const quantidade = semCauda(diasZerado * ritmoPorDia);
  const vendaC = emCentavos(peca.preco_venda ?? 0);
  if (!custo) return { diasZerado, quantidade, valor: null, semValor: "sem_custo" };
  if (vendaC <= 0) return { diasZerado, quantidade, valor: null, semValor: "sem_preco_de_venda" };
  const lucroC = Math.max(0, vendaC - emCentavos(custo.preco));
  return { diasZerado, quantidade, valor: arredondarCentavo((quantidade * lucroC) / 100), semValor: null };
}

/**
 * A frase de uma linha da Sugestão de compra (#1102): de onde veio cada
 * número, em português de balcão. A loja não confia num número que não
 * entende; com a frase, dá pra conferir a conta de cabeça.
 *
 * Mora aqui, junto da conta, pra frase e número nunca divergirem: a tela só
 * mostra o texto. "Quanto ter" aparece arredondado pra cima (como a compra
 * é), e o ritmo com 1 casa.
 */
export function fraseDaSugestao(
  explicacao: Omit<ExplicacaoDaSugestao, "frase">,
  linha: Pick<
    LinhaSugestaoCompra,
    "saldo" | "jaPedido" | "quantidadeSugerida" | "estoque_minimo" | "fornecedor"
  >,
): string {
  // As semanas do ritmo são as da loja (#1111): a janela da explicação as carrega.
  const semanas = Math.round(explicacao.dozeSemanas.dias / 7);
  const qualMinimo = explicacao.ajuste?.minimoDaLoja ? "o mínimo desta loja" : "o mínimo cadastrado";
  const pouco = explicacao.poucoHistorico;
  if (pouco) {
    const porque =
      pouco.motivo === "peca_nova"
        ? `Peça nova (cadastrada há ${dias(pouco.diasDeCadastro)}): ainda não dá pra tirar média.`
        : pouco.diasComSaida === 0
          ? `Não vendeu nas últimas ${semanas} semanas: não dá pra tirar média.`
          : `Vende de vez em quando (${dias(pouco.diasComSaida)} com saída nas últimas ${semanas} ` +
            "semanas): não dá pra tirar média.";
    const usou =
      pouco.usou === "minimo"
        ? `Usei ${qualMinimo} (${quantidadeEmTexto(linha.estoque_minimo ?? explicacao.alvo)})`
        : "Melhor ter 1 e repor quando sair";
    const doAjuste = fraseDoAjuste(explicacao.ajuste, linha.quantidadeSugerida);
    const fim =
      linha.jaPedido === 0 && linha.quantidadeSugerida > 0 && !doAjuste
        ? `${usou}: recomendo comprar ${quantidadeEmTexto(linha.quantidadeSugerida)}.`
        : `${usou}. ${doAjuste ? `${doAjuste} ` : ""}${fraseDoQueTemEDoQueComprar(linha)}`;
    return `${porque} ${fim}`;
  }

  const { mesPassado, dozeSemanas, prazo } = explicacao;
  // O mês passado com menos de 7 dias de estoque não entra na comparação: a
  // frase diz isso no lugar do "por dia", pra ninguém achar que foi usado.
  const mesVale =
    mesPassado.porDia !== null &&
    mesPassado.diasComEstoque >= REGRAS_DA_SUGESTAO.minimoDeDiasComEstoqueNoMes.valor;
  const porDiaDoMes =
    mesPassado.porDia === null
      ? "sem estoque o mês todo"
      : mesVale
        ? `${ritmoEmTexto(mesPassado.porDia)} por dia`
        : `só ${dias(mesPassado.diasComEstoque)} com estoque: pouco pra valer`;
  const porDiaDoze =
    dozeSemanas.porDia === null
      ? `sem estoque nas ${semanas} semanas`
      : `${ritmoEmTexto(dozeSemanas.porDia)} por dia`;
  const partes = [
    `Vendeu ${quantidadeEmTexto(mesPassado.vendido)} em ${mesPassado.nome} (${porDiaDoMes}) ` +
      `e ${quantidadeEmTexto(dozeSemanas.vendido)} nas últimas ${semanas} semanas (${porDiaDoze}), ` +
      `contando só os dias com estoque; ${mesVale ? "usei o maior" : `usei as ${semanas} semanas`}.`,
  ];
  const perdida = explicacao.vendaPerdida;
  let perdidaJaDita = false;
  if (explicacao.diasZeradoNoPeriodo > 0 && explicacao.fonteDoRitmo) {
    const doMes = explicacao.fonteDoRitmo === "mes_passado";
    const onde = doMes ? `em ${mesPassado.nome}` : `nas últimas ${semanas} semanas`;
    const inicio = `Ficou ${dias(explicacao.diasZeradoNoPeriodo)} zerado ${onde}; contei só os dias com estoque`;
    // Quando o zerado é o do mês passado, a venda perdida (que é dele) vai na mesma frase.
    perdidaJaDita = doMes && perdida !== null;
    partes.push(perdidaJaDita && perdida ? `${inicio} e ${estimativaDaVendaPerdida(perdida)}.` : `${inicio}.`);
  }
  if (perdida && !perdidaJaDita) {
    partes.push(
      `Em ${mesPassado.nome} ficou ${dias(perdida.diasZerado)} zerado: ${estimativaDaVendaPerdida(perdida)}.`,
    );
  }
  if (!linha.fornecedor) partes.push(`Sem fornecedor com cotação: contei ${dias(prazo.dias)} de entrega.`);
  else if (prazo.digitado) partes.push(`O fornecedor leva ${dias(prazo.dias)} (prazo cadastrado no fornecedor).`);
  else if (prazo.medido) {
    partes.push(
      `O fornecedor leva ${dias(prazo.dias)} (medido nos últimos ${prazo.pedidosMedidos} pedidos).`,
    );
  } else {
    partes.push(
      `O fornecedor leva ${dias(prazo.dias)} ` +
        `(padrão: menos de ${REGRAS_DA_SUGESTAO.minimoDePedidosMedidos.valor} pedidos recebidos).`,
    );
  }
  if (explicacao.alvoDoMinimo) {
    partes.push(`O ideal é ter ${quantidadeEmTexto(explicacao.alvo)} (${qualMinimo}).`);
  } else {
    const diasDaConta = prazo.dias + explicacao.cobertura + explicacao.folga;
    const ideal = Math.ceil(semCauda(explicacao.alvo));
    partes.push(
      `O ideal é ter ${quantidadeEmTexto(ideal)} ` +
        `(${ritmoDaConta(explicacao.ritmoPorDia, diasDaConta, ideal)} por dia × ${diasDaConta} dias: ` +
        `${prazo.dias} de prazo, ${explicacao.cobertura} de cobertura e ${explicacao.folga} de folga ` +
        `da letra ${explicacao.letra}).`,
    );
  }
  const doAjuste = fraseDoAjuste(explicacao.ajuste, linha.quantidadeSugerida);
  if (doAjuste) partes.push(doAjuste);
  partes.push(fraseDoQueTemEDoQueComprar(linha));
  if (explicacao.vendasGrandes.length > 0) {
    const quais = explicacao.vendasGrandes.map(
      ({ dia, quantidade }) =>
        `em ${dia.slice(8, 10)}/${dia.slice(5, 7)} saíram ${quantidadeEmTexto(quantidade)}`,
    );
    const lista =
      quais.length === 1 ? quais[0] : `${quais.slice(0, -1).join(", ")} e ${quais[quais.length - 1]}`;
    partes.push(
      `Atenção: ${lista} de uma vez (mais de ${REGRAS_DA_SUGESTAO.multiploDaVendaGrande.valor} vezes ` +
        "a média da semana); continua na conta.",
    );
  }
  return partes.join(" ");
}

/**
 * A lista de "o que comprar agora", peça por peça (#382, FN-07; conta nova
 * na #1102 — as regras estão em `REGRAS_DA_SUGESTAO`).
 *
 * Uma peça entra quando já está no mínimo (a mesma regra do `precisaComprar`)
 * OU quando o saldo chegou no ponto de pedido (o que sai enquanto o
 * fornecedor entrega, mais a folga da letra) — é isso que pega o pneu que
 * vende bem e ainda tem estoque "normal", mas vai faltar antes da entrega.
 *
 * Fica de fora: peça inativa (ninguém compra o que saiu de linha) e saldo
 * negativo, que é erro de lançamento e se resolve na Contagem, não comprando.
 *
 * A quantidade mira "quanto ter" e desconta o que já está pedido e não
 * chegou — sem esse desconto, quem abre a tela duas vezes na semana compra o
 * mesmo pneu duas vezes. Cada linha leva a explicação: os números e a frase.
 */
export function montarSugestaoCompra(dados: DadosDaSugestaoCompra): LinhaSugestaoCompra[] {
  return contaDaSugestao(dados).linhas;
}

/** O que a Sugestão de compra lê (o mesmo de `carregarDadosDaSugestao`, mais o dia). */
export interface DadosDaSugestaoCompra {
  pecas: readonly PecaParaSugestao[];
  saldos: ReadonlyMap<string, number>;
  movimentos: readonly MovimentoParaConsumo[];
  cotacoes: readonly CotacaoParaSugestao[];
  pedidos: readonly PedidoParaSugestao[];
  pedidosParaPrazo: readonly PedidoParaPrazo[];
  entradasDePedido: readonly MovimentoParaConsumo[];
  hoje: string;
  /** Os números da loja (#1111). Ausente = `REGRAS_PADRAO_DA_LOJA`, a conta de antes. */
  regras?: RegrasDaLoja;
  /** O ajuste de cada peça nesta loja (#1111), por `peca_id`. Ausente = nenhum. */
  ajustes?: ReadonlyMap<string, AjusteDaReposicao>;
  /** O prazo e o pedido mínimo cadastrados, por `fornecedor_id` (#1111). Ausente = nenhum. */
  fornecedores?: ReadonlyMap<string, FornecedorParaSugestao>;
}

/** Uma peça com ritmo que ficou FORA da sugestão (ainda acima do ponto de pedido): a base do "adiantar". */
interface ForaDaSugestao {
  peca: PecaParaSugestao;
  saldo: number;
  ritmoPorDia: number;
  cotacao: CotacaoParaSugestao | undefined;
  alvo: number;
  jaPedido: number;
  ajuste: AjusteDaReposicao | undefined;
}

/** A conta da Sugestão de compra: as linhas e, à parte, as peças com ritmo que ficaram fora. */
function contaDaSugestao(dados: DadosDaSugestaoCompra): { linhas: LinhaSugestaoCompra[]; fora: ForaDaSugestao[] } {
  const regras = REGRAS_DA_SUGESTAO;
  const daLoja = dados.regras ?? REGRAS_PADRAO_DA_LOJA;
  const cobertura = daLoja.diasDeCobertura;
  const movimentosPorPeca = diasPorPeca(dados.movimentos);
  const pedidoPorPeca = jaPedidoPorPeca(dados.pedidos);
  // Fornecedor inativo não vira sugestão (#1110: as cotações dele chegam pra
  // contar como custo da última compra, mas a compra não sai dele).
  const cotacaoPorPeca = melhorCotacaoPorPeca(dados.cotacoes.filter((c) => c.fornecedor_ativo !== false));
  const custos = ultimoCustoPorPeca(dados.cotacoes);
  const prazos = prazoPorFornecedor(dados.pedidosParaPrazo, dados.entradasDePedido, daLoja.prazoPadraoEmDias);
  const calendario = montarCalendario(dados.hoje, daLoja.semanasDoRitmo * 7);

  // O ritmo de TODAS as peças ativas vem primeiro: a letra de uma depende
  // do quanto as outras vendem (a curva é sobre o total).
  const ativas = dados.pecas
    .filter((peca) => peca.ativo)
    .map((peca) => {
      const saldo = dados.saldos.get(peca.id) ?? 0;
      return { peca, saldo, ...ritmoDaPeca(peca, saldo, movimentosPorPeca.get(peca.id), calendario) };
    });
  const letras = letraDaReposicao(
    ativas.map(({ peca, ritmo }) => ({ peca, vendido: ritmo.dozeSemanas.vendido })),
  );

  const linhas: { linha: LinhaSugestaoCompra; grupo: number }[] = [];
  const fora: ForaDaSugestao[] = [];
  for (const { peca, saldo, ritmo, diasDeCadastro, pecaNova, poucasSaidas } of ativas) {
    if (saldo < 0) continue;
    // "Não repor" (#1111) sai da lista, mas só aqui: a venda dela continua
    // pesando na letra das outras (a curva acima já foi feita com ela).
    const ajusteDaPeca = dados.ajustes?.get(peca.id);
    if (ajusteDaPeca?.nao_repor) continue;
    const vendeu = ritmo.dozeSemanas.vendido > 0;
    // O mínimo desta loja vale no lugar do da peça; vazio volta pro da peça.
    const minimoDaLoja = ajusteDaPeca?.minimo != null;
    const minimo = minimoDaLoja ? Number(ajusteDaPeca?.minimo) : peca.estoque_minimo;
    const temMinimo = minimo != null;

    const diasComSaida = ritmo.dozeSemanas.diasComSaida;
    const poucoHistorico: ExplicacaoDaSugestao["poucoHistorico"] =
      pecaNova || poucasSaidas
        ? {
            motivo: pecaNova ? "peca_nova" : "poucas_saidas",
            diasComSaida,
            diasDeCadastro,
            usou: temMinimo ? "minimo" : "ter_um",
          }
        : null;

    // O fornecedor da linha é o da cotação mais barata: é dele que a compra
    // vai sair, então é o prazo dele que importa.
    const cotacao = cotacaoPorPeca.get(peca.id);
    // O prazo digitado no fornecedor (#1111) vale no lugar do medido; vazio
    // volta pro medido e, sem medido, pro padrão da loja.
    const medido = (cotacao && prazos.get(cotacao.fornecedor_id)) || prazoDosDias([], daLoja.prazoPadraoEmDias);
    const digitado = cotacao ? dados.fornecedores?.get(cotacao.fornecedor_id)?.prazo_entrega_dias : null;
    const prazo: ExplicacaoDaSugestao["prazo"] =
      digitado != null
        ? { dias: Number(digitado), medido: false, pedidosMedidos: medido.pedidosMedidos, digitado: true }
        : medido;
    const letra = letras.get(peca.id) ?? "C";
    const folga = daLoja.folgaPorLetra[letra];

    let ritmoPorDia: number;
    let pontoDePedido: number;
    let alvo: number;
    let alvoDoMinimo: boolean;
    let noPontoDePedido = false;
    let entra: boolean;
    if (poucoHistorico) {
      // Pouco histórico não vira média: 2 vendas em 12 semanas dariam um
      // número inventado. Usa o mínimo, se a loja cadastrou; senão, a peça
      // que já vendeu fica com 1 na prateleira e repõe quando sair.
      ritmoPorDia = 0;
      pontoDePedido = 0;
      if (poucoHistorico.usou === "minimo") {
        alvo = minimo ?? 0;
        alvoDoMinimo = true;
        entra = precisaComprar(saldo, minimo);
      } else {
        if (!vendeu) continue; // nunca vendeu e sem mínimo: nada diz que falta
        alvo = 1;
        alvoDoMinimo = false;
        entra = saldo < 1;
      }
    } else {
      ritmoPorDia = ritmo.ritmoPorDia;
      // Ponto de pedido: o que sai enquanto o fornecedor entrega, mais a
      // folga da letra. Nunca menos que 15 dias de venda, pra nunca avisar
      // mais tarde do que a regra antiga (que avisava com 15 dias).
      pontoDePedido = ritmoPorDia * Math.max(cobertura, prazo.dias + folga);
      // Quanto ter: o que sai até a entrega, mais 15 dias de cobertura, mais
      // a folga. Nunca abaixo do mínimo que a loja cadastrou.
      const pelaVenda = ritmoPorDia * (prazo.dias + cobertura + folga);
      alvoDoMinimo = minimo != null && minimo > pelaVenda;
      alvo = alvoDoMinimo ? (minimo ?? 0) : pelaVenda;
      noPontoDePedido = ritmoPorDia > 0 && semCauda(saldo) <= semCauda(pontoDePedido);
      entra = precisaComprar(saldo, minimo) || noPontoDePedido;
    }
    const jaPedido = pedidoPorPeca.get(peca.id) ?? 0;
    if (!entra) {
      if (ritmoPorDia > 0) fora.push({ peca, saldo, ritmoPorDia, cotacao, alvo, jaPedido, ajuste: ajusteDaPeca });
      continue;
    }

    // Venda grande: um dia que vendeu mais de 3 vezes a média da semana (um
    // frotista, uma promoção). SÓ avisa, e continua na conta: tirar sozinho
    // seria adivinhar se ela volta. No pouco histórico não há média, então
    // não há o que comparar (qualquer venda pareceria grande).
    const mediaSemanal = ritmo.dozeSemanas.vendido / daLoja.semanasDoRitmo;
    const limiteDaVendaGrande = regras.multiploDaVendaGrande.valor * mediaSemanal;
    const vendasGrandes = poucoHistorico
      ? []
      : [...ritmo.consumoPorDia]
          .filter(([, quantidade]) => semCauda(quantidade) > semCauda(limiteDaVendaGrande))
          .map(([dia, quantidade]) => ({ dia, quantidade: semCauda(quantidade) }))
          .sort((a, b) => (a.dia < b.dia ? -1 : 1));

    const diasRestantes = ritmoPorDia > 0 ? saldo / ritmoPorDia : null;
    const ajustada = quantidadeComAjuste(alvo, saldo, jaPedido, ajusteDaPeca);
    const quantidadeSugerida = ajustada.quantidade;
    // "Comprar 0" sem nada a caminho não é sugestão: é a peça no mínimo exato
    // e sem venda (mínimo 4, saldo 4), ou que acabou de receber a compra. Ela
    // ficaria na lista pra sempre (revisão do #989). Com pedido pendente, fica:
    // a linha mostra o "Já pedido" e explica por que não pede de novo.
    if (quantidadeSugerida === 0 && jaPedido === 0) continue;
    const vendaPerdida = estimarVendaPerdida(ritmo.diasZeradoNoMes, ritmoPorDia, peca, custos.get(peca.id));
    const semFrase: Omit<ExplicacaoDaSugestao, "frase"> = {
      ritmoPorDia,
      fonteDoRitmo: ritmo.fonteDoRitmo,
      mesPassado: ritmo.mesPassado,
      dozeSemanas: ritmo.dozeSemanas,
      diasZeradoNoPeriodo: ritmo.diasZeradoNoPeriodo,
      poucoHistorico,
      vendasGrandes,
      mediaSemanal,
      prazo,
      letra,
      folga,
      cobertura,
      pontoDePedido,
      alvo,
      alvoDoMinimo,
      ajuste:
        minimoDaLoja || ajustada.multiplo !== null || ajustada.maximo !== null
          ? { minimoDaLoja, semAjuste: ajustada.semAjuste, multiplo: ajustada.multiplo, maximo: ajustada.maximo }
          : null,
      vendaPerdida,
    };
    const fornecedor = cotacao ? { id: cotacao.fornecedor_id, nome: cotacao.fornecedor_nome } : null;
    const linha = { saldo, jaPedido, quantidadeSugerida, estoque_minimo: minimo, fornecedor };
    // O grupo da ordem: 0 = zerada e vendendo (já está perdendo venda);
    // 1 = no ponto de pedido (vai faltar antes da entrega); 2 = o resto
    // (entrou pelo mínimo ou pelo pouco histórico).
    const grupo = saldo === 0 && vendeu ? 0 : noPontoDePedido ? 1 : 2;
    linhas.push({
      grupo,
      linha: {
        peca_id: peca.id,
        descricao: peca.descricao,
        unidade: peca.unidade,
        ...linha,
        consumoPorDia: ritmoPorDia,
        diasRestantes,
        preco: cotacao?.preco ?? null,
        total: cotacao ? totalDaLinha(quantidadeSugerida, cotacao.preco) : null,
        letra,
        explicacao: { ...semFrase, frase: fraseDaSugestao(semFrase, linha) },
      },
    });
  }
  // Dentro do grupo: a letra (o A não pode faltar), depois o que acaba
  // primeiro (sem ritmo vai pro fim), depois a descrição — e o id, se até a
  // descrição empatar, pra lista não pular de uma abertura pra outra.
  const ordenadas = linhas
    .sort((a, b) => {
      if (a.grupo !== b.grupo) return a.grupo - b.grupo;
      if (a.linha.letra !== b.linha.letra) return a.linha.letra < b.linha.letra ? -1 : 1;
      const diasA = a.linha.diasRestantes;
      const diasB = b.linha.diasRestantes;
      if (diasA !== diasB) {
        if (diasA === null) return 1;
        if (diasB === null) return -1;
        return diasA - diasB;
      }
      const porNome = compararNomes(a.linha.descricao, b.linha.descricao);
      if (porNome !== 0) return porNome;
      return a.linha.peca_id < b.linha.peca_id ? -1 : a.linha.peca_id > b.linha.peca_id ? 1 : 0;
    })
    .map(({ linha }) => linha);
  return { linhas: ordenadas, fora };
}

/**
 * Quanto falta pro pedido mínimo do fornecedor (#1111), em R$, fechado no
 * centavo: 0 quando o total já chegou nele; `null` quando o fornecedor não
 * tem pedido mínimo (não há o que avisar).
 */
export function faltaProPedidoMinimo(total: number, pedidoMinimo: number | null | undefined): number | null {
  if (pedidoMinimo == null) return null;
  return Math.max(0, emCentavos(Number(pedidoMinimo)) - emCentavos(total)) / 100;
}

/** Uma peça que dá pra adiantar no pedido de um fornecedor (#1111); serve pro `agruparPorFornecedor`. */
export interface ItemParaAdiantar {
  peca_id: string;
  descricao: string;
  unidade: string | null;
  saldo: number;
  /** saldo / ritmo de venda. */
  diasRestantes: number;
  /** A quantidade pela mesma conta da sugestão (quanto ter − saldo − já pedido, com embalagem e máximo). */
  quantidade: number;
  fornecedor: { id: string; nome: string };
  preco: number;
  /** `totalDaLinha(quantidade, preco)`. */
  total: number;
}

/**
 * O que dá pra adiantar pra chegar no pedido mínimo de cada fornecedor
 * (#1111): as peças daquele fornecedor (o da cotação mais barata, como na
 * sugestão) que AINDA não estão na sugestão, mas vão acabar antes da compra
 * seguinte — o saldo já está abaixo do "quanto ter", só não chegou no ponto
 * de pedido. Abaixo do quanto ter, a peça sempre chega no ponto de pedido em
 * até `diasDeCobertura` dias (15): é a que entraria na lista da próxima vez.
 *
 * A quantidade é a mesma conta da sugestão (quanto ter − saldo − já pedido,
 * com a embalagem e o máximo desta loja); peça que daria 0 fica fora. Fica
 * fora também o "não repor", o pouco histórico (sem ritmo não dá pra dizer
 * quando acaba) e a peça sem cotação. Só fornecedor com pedido mínimo ganha
 * lista. Dentro dela, o que acaba primeiro vem antes.
 *
 * `linhas` é opcional: a conta é refeita aqui (as mesmas entradas dão as
 * mesmas linhas), e o parâmetro existe pra a tela poder passar o que já tem.
 */
export function itensParaAdiantar(
  dados: DadosDaSugestaoCompra & { linhas?: readonly LinhaSugestaoCompra[] },
): Map<string, ItemParaAdiantar[]> {
  const { fora } = contaDaSugestao(dados);
  const naLista = dados.linhas ? new Set(dados.linhas.map((l) => l.peca_id)) : null;
  const porFornecedor = new Map<string, ItemParaAdiantar[]>();
  for (const [id, fornecedor] of dados.fornecedores ?? []) {
    if (fornecedor.pedido_minimo != null) porFornecedor.set(id, []);
  }
  for (const item of fora) {
    if (!item.cotacao || naLista?.has(item.peca.id)) continue;
    const lista = porFornecedor.get(item.cotacao.fornecedor_id);
    if (!lista) continue;
    const { quantidade } = quantidadeComAjuste(item.alvo, item.saldo, item.jaPedido, item.ajuste);
    if (quantidade <= 0) continue;
    lista.push({
      peca_id: item.peca.id,
      descricao: item.peca.descricao,
      unidade: item.peca.unidade,
      saldo: item.saldo,
      diasRestantes: item.saldo / item.ritmoPorDia,
      quantidade,
      fornecedor: { id: item.cotacao.fornecedor_id, nome: item.cotacao.fornecedor_nome },
      preco: item.cotacao.preco,
      total: totalDaLinha(quantidade, item.cotacao.preco),
    });
  }
  for (const lista of porFornecedor.values()) {
    lista.sort(
      (a, b) =>
        a.diasRestantes - b.diasRestantes ||
        compararNomes(a.descricao, b.descricao) ||
        compararIds(a.peca_id, b.peca_id),
    );
  }
  return porFornecedor;
}

/** Um dia do mini gráfico do "Por quê?" da tela Comprar (#1104). */
export interface DiaDoGraficoDaPeca {
  /** "AAAA-MM-DD". */
  dia: string;
  /** Venda e uso em OS do dia (menos a volta por correção de item de OS); nunca negativo. */
  vendido: number;
  /** O dia começou sem saldo e não vendeu: a peça não tinha o que vender. */
  zerado: boolean;
  /** A peça ainda não estava cadastrada (não conta nem como zerado). */
  antesDoCadastro: boolean;
}

/**
 * Os dias das 12 semanas de UMA peça, do mais velho pra hoje, pro mini
 * gráfico do "Por quê?" (#1104): quanto vendeu em cada dia e em quais ela
 * estava zerada. Não muda a conta da sugestão: refaz o MESMO caminho do
 * `analisarRitmo` (o saldo de cada dia de trás pra frente, a partir do de
 * hoje), então os dias zerados aqui são os mesmos que a conta usa nas 12
 * semanas (quando a frase fala do mês passado, ela conta só os dias dele).
 */
export function diasDoGraficoDaPeca(dados: {
  movimentos: readonly MovimentoParaConsumo[];
  pecaId: string;
  saldoHoje: number;
  /** O `criado_em` da peça (ISO). */
  criadaEm: string;
  hoje: string;
  /** Os números da loja (#1111): o gráfico mostra as semanas do ritmo dela. */
  regras?: RegrasDaLoja;
}): DiaDoGraficoDaPeca[] {
  const calendario = montarCalendario(dados.hoje, (dados.regras ?? REGRAS_PADRAO_DA_LOJA).semanasDoRitmo * 7);
  const doDia = diasPorPeca(dados.movimentos.filter((m) => m.peca_id === dados.pecaId)).get(dados.pecaId);
  const diaDoCadastro = diaLocal(dados.criadaEm);
  const criadaEm = /^\d{4}-\d{2}-\d{2}$/.test(diaDoCadastro) ? diaDoCadastro : "";
  let saldoNoFimDoDia = dados.saldoHoje;
  if (doDia) for (const [dia, movimento] of doDia) if (dia > dados.hoje) saldoNoFimDoDia -= movimento.liquido;
  const resultado: DiaDoGraficoDaPeca[] = [];
  for (const dia of calendario.dias) {
    if (dia < criadaEm) {
      resultado.push({ dia, vendido: 0, zerado: false, antesDoCadastro: true });
      continue;
    }
    const movimento = doDia?.get(dia);
    const saldoNoInicioDoDia = saldoNoFimDoDia - (movimento?.liquido ?? 0);
    saldoNoFimDoDia = saldoNoInicioDoDia;
    const consumo = semCauda(movimento?.consumo ?? 0);
    const vendeu = consumo > 0;
    resultado.push({
      dia,
      vendido: Math.max(0, consumo),
      zerado: !(semCauda(saldoNoInicioDoDia) > 0 || vendeu),
      antesDoCadastro: false,
    });
  }
  return resultado.reverse();
}

/**
 * Quantidade × preço, fechado no centavo. Um lugar só pra conta da linha e
 * pro total do pedido por fornecedor, pra os dois nunca divergirem por um
 * centavo de arredondamento (item 49 de `docs/licoes.md`).
 */
export function totalDaLinha(quantidade: number, preco: number): number {
  return arredondarCentavo(quantidade * preco);
}

export interface ItemParaAgrupar {
  peca_id: string;
  descricao: string;
  quantidade: number;
  fornecedor: { id: string; nome: string } | null;
  preco: number | null;
}

export interface GrupoPorFornecedor {
  fornecedor: { id: string; nome: string };
  itens: { peca_id: string; descricao: string; quantidade: number; preco: number; total: number }[];
  total: number;
}

/**
 * Os pedidos que a tela vai abrir, um por fornecedor, a partir das linhas que
 * a pessoa deixou marcadas (já com a quantidade que ela ajustou).
 *
 * Fica de fora o que não dá pra pedir: sem fornecedor ou sem preço (não há a
 * quem pedir nem por quanto) e quantidade zero ou menos (a peça já está toda
 * pedida — a linha aparece na tela pra informar, não pra virar item vazio).
 *
 * O total do grupo soma os totais JÁ fechados de cada linha, com `somar()`:
 * é o mesmo número que a pessoa vê linha a linha, sem um centavo de diferença
 * entre a soma da tela e o total do pedido.
 */
export function agruparPorFornecedor(itens: readonly ItemParaAgrupar[]): GrupoPorFornecedor[] {
  const porFornecedor = new Map<string, Omit<GrupoPorFornecedor, "total">>();
  for (const item of itens) {
    if (!item.fornecedor || item.preco === null || item.quantidade <= 0) continue;
    let grupo = porFornecedor.get(item.fornecedor.id);
    if (!grupo) {
      grupo = { fornecedor: item.fornecedor, itens: [] };
      porFornecedor.set(item.fornecedor.id, grupo);
    }
    grupo.itens.push({
      peca_id: item.peca_id,
      descricao: item.descricao,
      quantidade: item.quantidade,
      preco: item.preco,
      total: totalDaLinha(item.quantidade, item.preco),
    });
  }
  return Array.from(porFornecedor.values())
    .map((grupo) => ({ ...grupo, total: somar(grupo.itens.map((i) => i.total)) }))
    .sort((a, b) => compararNomes(a.fornecedor.nome, b.fornecedor.nome));
}

/** O maior número que `pedidos_compra_itens.quantidade_pedida` (numeric(12,2)) guarda. */
const MAIOR_QUANTIDADE_DO_PEDIDO = 9_999_999_999.99;

/**
 * O que a pessoa digitou na caixa "Comprar" da Sugestão de compra.
 *
 * - vazio vale 0: a pessoa apagou, a peça sai do pedido (é o jeito de tirar);
 * - aceita até 2 casas, com vírgula ou ponto, porque óleo e graxa se compram
 *   em litro e a coluna do banco é `numeric(12,2)`;
 * - negativo, 3 casas, texto, notação "1e3" ou número que não cabe no banco
 *   devolvem `null` (inválido). Antes viravam 0 sem aviso e a peça sumia do
 *   pedido calada; com `null` a tela marca o campo e trava o "Gerar pedidos".
 */
export function lerQuantidadeDigitada(texto: string): number | null {
  const limpo = texto.trim().replace(",", ".");
  if (limpo === "") return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return null;
  const numero = Number(limpo);
  return numero <= MAIOR_QUANTIDADE_DO_PEDIDO ? numero : null;
}

// --- Preços e margem (#1110) ----------------------------------------------

/** O custo da última compra de uma peça: a cotação mais recente, de qualquer fornecedor. */
export interface UltimoCusto {
  preco: number;
  fornecedor: { id: string; nome: string };
  criado_em: string;
}

/** Real em centavos inteiros: as comparações de porcentagem são feitas aqui, sem ponto flutuante. */
function emCentavos(valor: number): number {
  return Math.round(Number(valor) * 100);
}

/** Momento de uma cotação, em milissegundos (texto que não dá pra ler conta como o mais antigo). */
function momento(criadoEm: string): number {
  const ms = new Date(criadoEm).getTime();
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

/**
 * A cotação "mais nova" entre duas: a de data maior; no mesmo instante, a de
 * preço maior (conservador: o custo não fica menor do que talvez seja); e, se
 * até o preço empatar, a de fornecedor de id menor, pra sair sempre a mesma.
 */
function maisNova(a: CotacaoParaSugestao, b: CotacaoParaSugestao): CotacaoParaSugestao {
  const ma = momento(a.criado_em);
  const mb = momento(b.criado_em);
  if (ma !== mb) return ma > mb ? a : b;
  const pa = emCentavos(a.preco);
  const pb = emCentavos(b.preco);
  if (pa !== pb) return pa > pb ? a : b;
  return a.fornecedor_id <= b.fornecedor_id ? a : b;
}

/**
 * O custo da última compra de cada peça (#1110): a cotação MAIS RECENTE, de
 * qualquer fornecedor, ativo ou não. O pedido de compra e a importação da nota
 * XML gravam cotação, então ela é o preço da última vez que a peça entrou.
 * Fornecedor inativo conta: a peça foi comprada dele, o custo foi esse.
 */
export function ultimoCustoPorPeca(cotacoes: readonly CotacaoParaSugestao[]): Map<string, UltimoCusto> {
  const ultima = new Map<string, CotacaoParaSugestao>();
  for (const cotacao of cotacoes) {
    const atual = ultima.get(cotacao.peca_id);
    ultima.set(cotacao.peca_id, atual ? maisNova(atual, cotacao) : cotacao);
  }
  const custos = new Map<string, UltimoCusto>();
  for (const [pecaId, cotacao] of ultima) {
    custos.set(pecaId, {
      preco: arredondarCentavo(Number(cotacao.preco)),
      fornecedor: { id: cotacao.fornecedor_id, nome: cotacao.fornecedor_nome },
      criado_em: cotacao.criado_em,
    });
  }
  return custos;
}

export interface AltaDePreco {
  peca_id: string;
  descricao: string;
  fornecedor: { id: string; nome: string };
  antes: number;
  agora: number;
  diferenca: number;
  percentual: number;
  quando: string;
  maisBarato: { fornecedor: { id: string; nome: string }; preco: number } | null;
}

const ALTA_MINIMA_EM_PORCENTO = 10;

/** As cotações de cada (peça, fornecedor), da mais velha pra mais nova; no mesmo instante, fica a de preço maior. */
function historicoPorPecaEFornecedor(
  cotacoes: readonly CotacaoParaSugestao[],
): Map<string, CotacaoParaSugestao[]> {
  const grupos = new Map<string, CotacaoParaSugestao[]>();
  for (const cotacao of cotacoes) {
    const chave = `${cotacao.peca_id}\u0000${cotacao.fornecedor_id}`;
    const lista = grupos.get(chave) ?? [];
    lista.push(cotacao);
    grupos.set(chave, lista);
  }
  for (const [chave, lista] of grupos) {
    const porMomento = new Map<number, CotacaoParaSugestao>();
    for (const cotacao of lista) {
      const m = momento(cotacao.criado_em);
      const atual = porMomento.get(m);
      porMomento.set(m, atual ? maisNova(atual, cotacao) : cotacao);
    }
    grupos.set(
      chave,
      [...porMomento.entries()].sort(([a], [b]) => a - b).map(([, cotacao]) => cotacao),
    );
  }
  return grupos;
}

function compararIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * "Subiu de preço" (#1110; decisão da dona): a cotação nova de um fornecedor
 * ficou 10% OU MAIS acima da ANTERIOR do MESMO fornecedor pra MESMA peça.
 * Comparar com outro fornecedor seria comparar lojas, não preço subindo.
 *
 * A conta é em centavos inteiros (`agora × 100 >= antes × 110`): em reais,
 * 19,90 × 1,1 dá 21,890000000000004 e a alta de 10% exatos ficaria de fora.
 *
 * Só peça ativa e fornecedor ativo (o inativo não vende mais pra loja). O
 * `maisBarato` é o outro fornecedor ATIVO cuja ÚLTIMA cotação é a menor e
 * menor que o preço novo: é a resposta pra "e agora, compro de quem?".
 */
export function altasDePreco(dados: {
  pecas: readonly PecaParaSugestao[];
  cotacoes: readonly CotacaoParaSugestao[];
  /** Os números da loja (#1111): a alta mínima. Ausente = 10%. */
  regras?: RegrasDaLoja;
}): AltaDePreco[] {
  const altaMinima = (dados.regras ?? REGRAS_PADRAO_DA_LOJA).altaMinimaEmPorcento;
  const ativas = new Map(dados.pecas.filter((p) => p.ativo).map((p) => [p.id, p]));
  const cotacoesAtivas = dados.cotacoes.filter(
    (c) => c.fornecedor_ativo !== false && ativas.has(c.peca_id),
  );
  const historicos = historicoPorPecaEFornecedor(cotacoesAtivas);

  const ultimasPorPeca = new Map<string, CotacaoParaSugestao[]>();
  for (const historico of historicos.values()) {
    const ultima = historico[historico.length - 1];
    const lista = ultimasPorPeca.get(ultima.peca_id) ?? [];
    lista.push(ultima);
    ultimasPorPeca.set(ultima.peca_id, lista);
  }

  const altas: AltaDePreco[] = [];
  for (const historico of historicos.values()) {
    if (historico.length < 2) continue;
    const nova = historico[historico.length - 1];
    const agoraC = emCentavos(nova.preco);
    // A anterior é a última de preço DIFERENTE: a mesma compra grava cotação
    // no pedido e de novo na importação do XML, e "120 → 120" apagaria a
    // alta de "100 → 120" poucos dias depois (revisão da #1110).
    let i = historico.length - 2;
    while (i >= 0 && emCentavos(historico[i].preco) === agoraC) i--;
    if (i < 0) continue;
    const antesC = emCentavos(historico[i].preco);
    if (antesC <= 0) continue;
    if (agoraC * 100 < antesC * (100 + altaMinima)) continue;

    const outros = (ultimasPorPeca.get(nova.peca_id) ?? [])
      .filter((c) => c.fornecedor_id !== nova.fornecedor_id && emCentavos(c.preco) < agoraC)
      .sort(
        (a, b) =>
          emCentavos(a.preco) - emCentavos(b.preco) ||
          compararNomes(a.fornecedor_nome, b.fornecedor_nome) ||
          compararIds(a.fornecedor_id, b.fornecedor_id),
      );
    const maisBarato = outros[0]
      ? {
          fornecedor: { id: outros[0].fornecedor_id, nome: outros[0].fornecedor_nome },
          preco: emCentavos(outros[0].preco) / 100,
        }
      : null;

    altas.push({
      peca_id: nova.peca_id,
      descricao: ativas.get(nova.peca_id)?.descricao ?? "",
      fornecedor: { id: nova.fornecedor_id, nome: nova.fornecedor_nome },
      antes: antesC / 100,
      agora: agoraC / 100,
      diferenca: (agoraC - antesC) / 100,
      percentual: semCauda((agoraC - antesC) / antesC),
      quando: nova.criado_em,
      maisBarato,
    });
  }
  return altas.sort(
    (a, b) =>
      b.percentual - a.percentual ||
      b.diferenca - a.diferenca ||
      compararNomes(a.descricao, b.descricao) ||
      compararIds(a.peca_id, b.peca_id) ||
      compararIds(a.fornecedor.id, b.fornecedor.id),
  );
}

export interface MargemBaixa {
  peca_id: string;
  descricao: string;
  /** O fornecedor da última compra (de onde veio o custo). */
  fornecedor: { id: string; nome: string };
  custo: number;
  venda: number;
  diferenca: number;
  margem: number;
  negativa: boolean;
}

const MARGEM_MINIMA_EM_PORCENTO = 10;

/**
 * "Margem baixa" (#1110): o preço de venda de HOJE contra o custo da ÚLTIMA
 * compra (`ultimoCustoPorPeca`). Entra a peça ativa, com preço de venda, cuja
 * margem ficou abaixo de 10% (`10 × (venda − custo) < venda`, em centavos
 * inteiros: 10% exatos não entram). Custo acima da venda é margem negativa:
 * a loja perde dinheiro em cada uma que vende.
 *
 * Só avisa: nada aqui muda preço. Peça sem custo (nunca comprada pelo sistema)
 * fica de fora, porque não há com o que comparar.
 */
/**
 * A margem da aba Preços com 1 casa (#1110), arredondada PRA BAIXO:
 * arredondar pro mais perto mostraria "10,0%" numa margem de 9,99% (que está
 * na lista por ser menor que 10%) e "-0,0%" numa negativa por 1 centavo. O
 * `round` em milionésimos antes tira a cauda do ponto flutuante
 * (0,07 × 1000 = 70,00000000000001).
 */
export function margemEmTexto(margem: number): string {
  const milesimos = Math.floor(Math.round(margem * 1e6) / 1000);
  return formatarPercentual(milesimos / 10);
}

export function margensBaixas(dados: {
  pecas: readonly PecaParaSugestao[];
  cotacoes: readonly CotacaoParaSugestao[];
}): MargemBaixa[] {
  const custos = ultimoCustoPorPeca(dados.cotacoes);
  const margens: MargemBaixa[] = [];
  for (const peca of dados.pecas) {
    if (!peca.ativo) continue;
    const vendaC = emCentavos(peca.preco_venda ?? 0);
    const custo = custos.get(peca.id);
    if (vendaC <= 0 || !custo) continue;
    const custoC = emCentavos(custo.preco);
    if (100 * (vendaC - custoC) >= MARGEM_MINIMA_EM_PORCENTO * vendaC) continue;
    margens.push({
      peca_id: peca.id,
      descricao: peca.descricao,
      fornecedor: custo.fornecedor,
      custo: custoC / 100,
      venda: vendaC / 100,
      diferenca: (vendaC - custoC) / 100,
      margem: semCauda((vendaC - custoC) / vendaC),
      negativa: custoC > vendaC,
    });
  }
  return margens.sort(
    (a, b) =>
      a.margem - b.margem || compararNomes(a.descricao, b.descricao) || compararIds(a.peca_id, b.peca_id),
  );
}

/** O 3º número da faixa da tela Comprar (#1110): a venda perdida somada nas linhas da sugestão. */
export interface SomaDaVendaPerdida {
  /** Soma dos valores que existem (com `somar()`, no centavo). */
  valor: number;
  /** Linhas com venda perdida. */
  pecas: number;
  /** Delas, as sem valor em reais (sem custo ou sem preço de venda). */
  semCusto: number;
  /** Soma das quantidades, sem a cauda do ponto flutuante. */
  quantidade: number;
}

export function somarVendaPerdida(linhas: readonly LinhaSugestaoCompra[]): SomaDaVendaPerdida {
  const perdidas = linhas.flatMap((l) => (l.explicacao.vendaPerdida ? [l.explicacao.vendaPerdida] : []));
  const comValor = perdidas.flatMap((p) => (p.valor !== null ? [p.valor] : []));
  return {
    valor: somar(comValor),
    pecas: perdidas.length,
    semCusto: perdidas.length - comValor.length,
    quantidade: semCauda(perdidas.reduce((soma, p) => soma + p.quantidade, 0)),
  };
}

/** Uma peça (marca) dentro do grupo da mesma medida (#1110). */
export interface PecaDoGrupoPorMedida {
  peca_id: string;
  descricao: string;
  marca: string | null;
  saldo: number;
  /** O ritmo do `analisarRitmo` (o mesmo da Sugestão, #1102), sem o corte do pouco histórico. */
  ritmoPorDia: number;
  /** A quantidade sugerida da linha da Sugestão, ou 0. */
  comprar: number;
  naSugestao: boolean;
}

/** "Pneus por medida" (#1110): todas as marcas da mesma medida juntas. */
export interface GrupoPorMedida {
  /** A medida só com letras e números, em maiúsculo ("20555R16"). */
  chave: string;
  /** A medida como está escrita na primeira peça do grupo, pela descrição. */
  medida: string;
  saldo: number;
  ritmoPorDia: number;
  comprar: number;
  pecas: PecaDoGrupoPorMedida[];
}

/** A medida só com letras e números, em maiúsculo: "205/55 r16" e "205/55R16" viram "20555R16". */
function chaveDaMedida(medida: string | null | undefined): string {
  return soLetrasENumeros(normalizar(medida)).toUpperCase();
}

/**
 * "Pneus por medida" (#1110): todas as marcas da mesma medida juntas, pra
 * responder "quanto de 205/55 R16 eu tenho e quanto vende?" sem somar de
 * cabeça. Só peça ativa com medida. A medida é comparada só pelas letras e
 * números ("205/55R16" = "205/55 r16"); o texto mostrado é o da primeira peça
 * do grupo pela descrição.
 *
 * O ritmo de cada peça é o mesmo da Sugestão (`analisarRitmo`, #1102), e o
 * "comprar" é a quantidade sugerida da linha dela, quando está na sugestão.
 * Entra o grupo em que alguma peça vendeu nas 12 semanas OU está na sugestão:
 * medida parada e sem compra não tem o que dizer.
 */
export function agruparPorMedida(dados: {
  pecas: readonly PecaParaSugestao[];
  saldos: ReadonlyMap<string, number>;
  movimentos: readonly MovimentoParaConsumo[];
  linhas: readonly LinhaSugestaoCompra[];
  hoje: string;
  /** Os números da loja (#1111): o ritmo olha as semanas dela, como na Sugestão. */
  regras?: RegrasDaLoja;
}): GrupoPorMedida[] {
  const movimentosPorPeca = diasPorPeca(dados.movimentos);
  const calendario = montarCalendario(dados.hoje, (dados.regras ?? REGRAS_PADRAO_DA_LOJA).semanasDoRitmo * 7);
  const linhaPorPeca = new Map(dados.linhas.map((l) => [l.peca_id, l]));
  const porChave = new Map<string, { pecas: PecaParaSugestao[]; vendeu: boolean; itens: PecaDoGrupoPorMedida[] }>();
  for (const peca of dados.pecas) {
    if (!peca.ativo) continue;
    const chave = chaveDaMedida(peca.medida);
    if (chave === "") continue;
    const saldo = dados.saldos.get(peca.id) ?? 0;
    const dia = diaLocal(peca.criado_em);
    const criadaEm = /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : "";
    const ritmo = analisarRitmo(movimentosPorPeca.get(peca.id), saldo, calendario, criadaEm);
    const linha = linhaPorPeca.get(peca.id);
    const grupo = porChave.get(chave) ?? { pecas: [], vendeu: false, itens: [] };
    grupo.pecas.push(peca);
    grupo.vendeu ||= ritmo.dozeSemanas.vendido > 0;
    grupo.itens.push({
      peca_id: peca.id,
      descricao: peca.descricao,
      marca: peca.marca ?? null,
      saldo,
      ritmoPorDia: ritmo.ritmoPorDia,
      comprar: linha?.quantidadeSugerida ?? 0,
      naSugestao: linha !== undefined,
    });
    porChave.set(chave, grupo);
  }

  const grupos: GrupoPorMedida[] = [];
  for (const [chave, grupo] of porChave) {
    if (!grupo.vendeu && !grupo.itens.some((i) => i.naSugestao)) continue;
    const primeira = [...grupo.pecas].sort(
      (a, b) => compararNomes(a.descricao, b.descricao) || compararIds(a.id, b.id),
    )[0];
    const itens = grupo.itens.sort(
      (a, b) =>
        b.ritmoPorDia - a.ritmoPorDia ||
        compararNomes(a.descricao, b.descricao) ||
        compararIds(a.peca_id, b.peca_id),
    );
    grupos.push({
      chave,
      medida: (primeira.medida ?? "").trim(),
      saldo: semCauda(itens.reduce((soma, i) => soma + i.saldo, 0)),
      ritmoPorDia: semCauda(itens.reduce((soma, i) => soma + i.ritmoPorDia, 0)),
      comprar: semCauda(itens.reduce((soma, i) => soma + i.comprar, 0)),
      pecas: itens,
    });
  }
  return grupos.sort(
    (a, b) =>
      Number(b.comprar > 0) - Number(a.comprar > 0) ||
      b.ritmoPorDia - a.ritmoPorDia ||
      compararNomes(a.medida, b.medida) ||
      compararIds(a.chave, b.chave),
  );
}

// --- Dinheiro parado e "arrumar antes de confiar" (#1109) -----------------

/**
 * Os números do "Dinheiro parado" da tela Comprar, num lugar só e com o
 * porquê de cada um (decididos pela dona em 17/11), como em
 * `REGRAS_DA_SUGESTAO`. Desde a #1111 são o PADRÃO: a loja troca os dela
 * na engrenagem do Comprar (`RegrasDaLoja`).
 */
export const REGRAS_DO_DINHEIRO_PARADO = {
  diasSemSaida: {
    valor: 90,
    explicacao:
      "Peça com estoque que não sai há mais de 90 dias (3 meses) é dinheiro parado na prateleira: " +
      "nem venda nem uso em OS nesse tempo. Peça que nunca saiu conta do dia do cadastro, pra a " +
      "recém-chegada não entrar.",
  },
  diasDeSobra: {
    valor: 180,
    explicacao:
      "Peça que ainda sai, mas tem estoque pra mais de 6 meses (180 dias) pelo ritmo de venda da " +
      "Sugestão de compra, está sobrando: comprou mais do que vende. Peça sem ritmo (pouco histórico) " +
      "não entra, porque não dá pra dizer quanto tempo o estoque dura.",
  },
} as const;

// --- Os números da loja e o ajuste por peça × loja (#1111) ----------------

/**
 * Os números do estoquista que a loja pode trocar na engrenagem do Comprar
 * (#1111, decidido em 17/11). Onde a loja não mexeu, vale o padrão, que é
 * o número de sempre (`REGRAS_DA_SUGESTAO`, `REGRAS_DO_DINHEIRO_PARADO` e a
 * alta de preço de 10%). Os outros números da conta continuam fixos.
 */
export interface RegrasDaLoja {
  /** Dias de entrega quando o fornecedor não tem prazo digitado nem medido. */
  prazoPadraoEmDias: number;
  /** Dias que a compra cobre depois de chegar ("compra a cada"). */
  diasDeCobertura: number;
  /** Dias a mais de estoque pela letra ABC. */
  folgaPorLetra: { A: number; B: number; C: number };
  /** Quantas semanas de venda o ritmo olha. */
  semanasDoRitmo: number;
  /** "Parado": sem saída há mais disto. */
  diasSemSaida: number;
  /** "Sobrando": estoque pra mais disto pelo ritmo. */
  diasDeSobra: number;
  /** "Subiu de preço": a cotação nova ficou isto ou mais acima da anterior. */
  altaMinimaEmPorcento: number;
}

export const REGRAS_PADRAO_DA_LOJA: RegrasDaLoja = {
  prazoPadraoEmDias: REGRAS_DA_SUGESTAO.prazoPadraoEmDias.valor,
  diasDeCobertura: REGRAS_DA_SUGESTAO.diasDeCobertura.valor,
  folgaPorLetra: { ...REGRAS_DA_SUGESTAO.folgaPorLetra.valor },
  semanasDoRitmo: REGRAS_DA_SUGESTAO.semanasDoRitmo.valor,
  diasSemSaida: REGRAS_DO_DINHEIRO_PARADO.diasSemSaida.valor,
  diasDeSobra: REGRAS_DO_DINHEIRO_PARADO.diasDeSobra.valor,
  altaMinimaEmPorcento: ALTA_MINIMA_EM_PORCENTO,
};

/** Um "mês" do "sobrando" tem 30 dias: 6 meses = 180 dias, o número de antes. */
const DIAS_POR_MES_DA_SOBRA = 30;

/**
 * As regras de uma loja a partir da linha de `estoque_config_loja`: coluna
 * vazia (ou a loja sem linha nenhuma) vale o padrão. Zero é número de
 * verdade (prazo 0, folga 0), por isso a troca é só no `null`.
 */
export function regrasDaLoja(config: CamposDaConfiguracao | null | undefined): RegrasDaLoja {
  const p = REGRAS_PADRAO_DA_LOJA;
  const ou = (valor: number | null | undefined, padrao: number) => (valor == null ? padrao : Number(valor));
  return {
    prazoPadraoEmDias: ou(config?.prazo_padrao_dias, p.prazoPadraoEmDias),
    diasDeCobertura: ou(config?.dias_entre_compras, p.diasDeCobertura),
    folgaPorLetra: {
      A: ou(config?.folga_a, p.folgaPorLetra.A),
      B: ou(config?.folga_b, p.folgaPorLetra.B),
      C: ou(config?.folga_c, p.folgaPorLetra.C),
    },
    semanasDoRitmo: ou(config?.semanas_historico, p.semanasDoRitmo),
    diasSemSaida: ou(config?.dias_parado, p.diasSemSaida),
    diasDeSobra:
      config?.meses_sobrando == null ? p.diasDeSobra : Number(config.meses_sobrando) * DIAS_POR_MES_DA_SOBRA,
    altaMinimaEmPorcento: ou(config?.alta_preco_percentual, p.altaMinimaEmPorcento),
  };
}

/** O ajuste de UMA peça numa loja (`pecas_reposicao_loja`); ausente = sem ajuste. */
export interface AjusteDaReposicao {
  /** A embalagem: a compra vem em múltiplos disto. `null` = sem. */
  multiplo: number | null;
  /** Sai da sugestão de compra (continua vendendo). */
  nao_repor: boolean;
  /** O teto do estoque nesta loja. `null` = sem teto. */
  maximo: number | null;
  /** O mínimo desta loja. `null` = vale o `estoque_minimo` da peça. */
  minimo: number | null;
}

/** O que a conta usa do cadastro do fornecedor (#1111). */
export interface FornecedorParaSugestao {
  /** Prazo digitado: vale no lugar do medido. `null` = o medido (ou o padrão da loja). */
  prazo_entrega_dias: number | null;
  /** Pedido mínimo em R$. `null` = sem mínimo. */
  pedido_minimo: number | null;
}

export interface PecaParaDinheiroParado extends PecaParaSugestao {
  /** Custo da peça. Em branco ou zero = "sem custo". */
  preco_custo: number | null;
}

export interface LinhaDinheiroParado {
  peca_id: string;
  descricao: string;
  unidade: string | null;
  saldo: number;
  /** Dia local "AAAA-MM-DD" da última venda/uso em OS; null = nunca saiu. */
  ultimaSaida: string | null;
  /** saldo × custo, arredondado ao centavo; null = sem custo. */
  valor: number | null;
  /** Só no grupo "sobrando": quantos dias o saldo dura pelo ritmo. null no "parado". */
  diasDeEstoque: number | null;
}

export interface DinheiroParado {
  /** Soma dos valores das duas listas (só peça com custo). */
  total: number;
  /** Quantas peças entraram no total (com custo). */
  pecasNoTotal: number;
  /** Quantas peças das listas estão sem custo (aparecem, mas não somam). */
  semCusto: number;
  parado: LinhaDinheiroParado[];
  sobrando: LinhaDinheiroParado[];
}

/**
 * O dia (local) da última vez que cada peça saiu pro cliente: venda ou uso
 * em OS, os mesmos motivos que contam no ritmo da Sugestão. Ajuste da
 * Contagem e entrada ficam de fora: corrigir o número ou comprar não é a
 * peça girando. Peça que nunca saiu não aparece no resultado.
 *
 * Recebe o histórico INTEIRO (não só as 12 semanas): a pergunta é "há
 * quanto tempo ela não sai", e a resposta pode ser de um ano atrás.
 */
export function ultimaVendaPorPeca(movimentos: readonly MovimentoParaConsumo[]): Map<string, string> {
  const ultima = new Map<string, string>();
  for (const movimento of movimentos) {
    if (!ehSaidaDeConsumo(movimento)) continue;
    const dia = diaLocal(movimento.criado_em);
    const atual = ultima.get(movimento.peca_id);
    if (!atual || dia > atual) ultima.set(movimento.peca_id, dia);
  }
  return ultima;
}

/**
 * O "Dinheiro parado" da tela Comprar (#1109): quanto dinheiro está na
 * prateleira em peça que não gira. As regras estão em
 * `REGRAS_DO_DINHEIRO_PARADO`; uma peça cai em um grupo só.
 *
 * - **Parado**: tem saldo e não sai há mais de 90 dias (a última venda ou uso
 *   em OS; se nunca saiu, conta do cadastro).
 * - **Sobrando**: ainda sai, mas o saldo dura mais de 180 dias pelo ritmo da
 *   Sugestão de compra (o mesmo número, pela `ritmoDaPeca`).
 *
 * Só peça ativa e com saldo positivo: saldo negativo é erro de lançamento e
 * aparece no "arrumar antes de confiar". Peça sem custo aparece na lista com
 * o valor em branco e fica fora do total, que somaria um número inventado.
 */
export function montarDinheiroParado(dados: {
  pecas: readonly PecaParaDinheiroParado[];
  saldos: ReadonlyMap<string, number>;
  /** Os movimentos das 12 semanas (os mesmos da Sugestão): o ritmo da #1102. */
  movimentos: readonly MovimentoParaConsumo[];
  /** peca_id -> dia local da última venda/uso em OS, do histórico INTEIRO (ultimaVendaPorPeca). */
  ultimaSaida: ReadonlyMap<string, string>;
  hoje: string;
  /** Os números da loja (#1111): "parado", "sobrando" e as semanas do ritmo. Ausente = o padrão. */
  regras?: RegrasDaLoja;
}): DinheiroParado {
  const regras = dados.regras ?? REGRAS_PADRAO_DA_LOJA;
  const movimentosPorPeca = diasPorPeca(dados.movimentos);
  const calendario = montarCalendario(dados.hoje, regras.semanasDoRitmo * 7);
  const parado: LinhaDinheiroParado[] = [];
  const sobrando: LinhaDinheiroParado[] = [];
  for (const peca of dados.pecas) {
    if (!peca.ativo) continue;
    const saldo = dados.saldos.get(peca.id) ?? 0;
    if (!(semCauda(saldo) > 0)) continue;
    const ultimaSaida = dados.ultimaSaida.get(peca.id) ?? null;
    // Nunca saiu: conta do dia do cadastro, pra a peça que acabou de chegar
    // não virar "parada". Cadastro que não dá pra ler conta como peça
    // antiga, como na Sugestão.
    const referencia = ultimaSaida ?? diaDoCadastro(peca.criado_em);
    const custo = peca.preco_custo;
    const linha: LinhaDinheiroParado = {
      peca_id: peca.id,
      descricao: peca.descricao,
      unidade: peca.unidade,
      saldo,
      ultimaSaida,
      valor: custo != null && custo > 0 ? arredondarCentavo(saldo * custo) : null,
      diasDeEstoque: null,
    };
    if (!referencia || diasEntre(referencia, dados.hoje) > regras.diasSemSaida) {
      parado.push(linha);
      continue;
    }
    // Ainda sai, mas devagar demais pro tanto que tem: o ritmo é o MESMO da
    // Sugestão (0 no pouco histórico, que então não entra aqui).
    const { ritmoDaConta } = ritmoDaPeca(peca, saldo, movimentosPorPeca.get(peca.id), calendario);
    if (ritmoDaConta <= 0) continue;
    const diasDeEstoque = saldo / ritmoDaConta;
    if (semCauda(diasDeEstoque) > regras.diasDeSobra) sobrando.push({ ...linha, diasDeEstoque });
  }
  // O total soma os valores JÁ fechados de cada linha, com `somar()`: é o
  // mesmo número que a pessoa vê somando a tela, sem um centavo de diferença.
  const comCusto = [...parado, ...sobrando].flatMap((linha) => (linha.valor === null ? [] : [linha.valor]));
  return {
    total: somar(comCusto),
    pecasNoTotal: comCusto.length,
    semCusto: parado.length + sobrando.length - comCusto.length,
    parado: parado.sort(compararDinheiroParado),
    sobrando: sobrando.sort(compararDinheiroParado),
  };
}

/**
 * Maior valor primeiro (é onde está o dinheiro); as sem custo no fim, porque
 * não dá pra saber quanto pesam. Empate pela descrição e, se até ela
 * empatar, pelo id, pra lista não pular de uma abertura pra outra.
 */
function compararDinheiroParado(a: LinhaDinheiroParado, b: LinhaDinheiroParado): number {
  if (a.valor !== b.valor) {
    if (a.valor === null) return 1;
    if (b.valor === null) return -1;
    return b.valor - a.valor;
  }
  const porNome = compararNomes(a.descricao, b.descricao);
  if (porNome !== 0) return porNome;
  return a.peca_id < b.peca_id ? -1 : a.peca_id > b.peca_id ? 1 : 0;
}

export interface PecaAArrumar {
  peca_id: string;
  descricao: string;
}

export interface CadastroAArrumar {
  saldoNegativo: PecaAArrumar[];
  semCusto: PecaAArrumar[];
  semCotacao: PecaAArrumar[];
  /** Peças DISTINTAS em pelo menos uma das três listas. */
  total: number;
}

/**
 * O que está errado no cadastro e deixa os números da tela Comprar sem
 * confiança (#1109): saldo negativo (saiu peça que não entrou: o Dinheiro
 * parado e a Sugestão erram), sem custo (não entra no total do dinheiro
 * parado) e sem cotação (a Sugestão não tem de quem comprar nem por quanto).
 *
 * Só peça ativa: a que saiu de linha não entra em conta nenhuma. Cada lista
 * vem pela descrição; o `total` conta a peça uma vez só, mesmo que ela esteja
 * errada em mais de uma coisa.
 */
export function contarCadastroAArrumar(dados: {
  /** Custo ausente (`undefined`) = quem olha não pode vê-lo (#1328): não conta como "sem custo". */
  pecas: readonly { id: string; descricao: string; ativo: boolean; preco_custo?: number | null }[];
  saldos: ReadonlyMap<string, number>;
  cotacoes: readonly { peca_id: string; fornecedor_ativo?: boolean }[];
}): CadastroAArrumar {
  // Cotação de fornecedor inativo não serve pra comprar: a peça continua "sem
  // cotação" (a leitura passou a trazê-las na #1110, pro custo da última compra).
  const comCotacao = new Set(
    dados.cotacoes.filter((cotacao) => cotacao.fornecedor_ativo !== false).map((cotacao) => cotacao.peca_id),
  );
  const ativas = dados.pecas
    .filter((peca) => peca.ativo)
    .sort((a, b) => compararNomes(a.descricao, b.descricao) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const saldoNegativo: PecaAArrumar[] = [];
  const semCusto: PecaAArrumar[] = [];
  const semCotacao: PecaAArrumar[] = [];
  const distintas = new Set<string>();
  for (const peca of ativas) {
    const item = { peca_id: peca.id, descricao: peca.descricao };
    const listas = [
      [saldoNegativo, (dados.saldos.get(peca.id) ?? 0) < 0],
      [semCusto, peca.preco_custo !== undefined && (peca.preco_custo === null || peca.preco_custo <= 0)],
      [semCotacao, !comCotacao.has(peca.id)],
    ] as const;
    for (const [lista, entra] of listas) {
      if (!entra) continue;
      lista.push(item);
      distintas.add(peca.id);
    }
  }
  return { saldoNegativo, semCusto, semCotacao, total: distintas.size };
}

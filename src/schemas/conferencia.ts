import type { Peca } from "@/types/peca";
import type { ItemOS, LiberacaoDaOrdem, OrdemServico } from "@/types/os";
import { ehVendaBalcao } from "@/types/os";
import { deCentavos, formatarMoeda, paraCentavos } from "./dinheiro";
import {
  MENSAGEM_PECA_PRECISA_CADASTRO,
  MENSAGEM_PECA_SEM_NCM,
  itensQueImpedemNFCe,
} from "./faturamento";
import { precoAbaixoDoCusto } from "./peca";
import { valorLiquidoDoItem } from "./valorItem";

/**
 * O que conferir antes de encerrar ou faturar uma OS (#1105), numa tabela só.
 *
 * Até aqui encerrar a OS não conferia nada, e os poucos avisos que existiam
 * moravam soltos (`avisosOrdemServico.ts`). Agora cada conferência é uma
 * linha de `REGRAS`: um nome, quando ela vale, quão séria ela é, a frase e o
 * campo pra onde a tela leva quem for consertar. A tela e o banco leem daqui,
 * pra que a mesma regra não seja escrita duas vezes e acabe divergindo
 * (item 40 de `docs/licoes.md`).
 *
 * Os três níveis:
 * - `bloqueia`: precisa da liberação de alguém pra seguir. Não é tranca
 *   absoluta: o carro está no pátio e o cliente esperando, então sempre há um
 *   jeito de passar, só que com alguém assumindo.
 * - `confira`: mostra e deixa seguir.
 * - `sugere`: aparece só no campo, enquanto a pessoa digita.
 *
 * Regra da casa (item 33 de `docs/licoes.md`): o que não é certeza é aviso,
 * nunca tranca. Por isso toda regra que depende de um dado que pode faltar
 * (o custo, o saldo) **cala** quando o dado falta, em vez de reclamar.
 *
 * Abrir a OS nunca passa por aqui: nada impede de abrir.
 */

export type NivelConferencia = "bloqueia" | "confira" | "sugere";
export type QuandoConferir = "campo" | "encerrar";

export type IdRegra =
  | "km_faltando"
  | "os_sem_veiculo"
  | "falta_preco"
  | "item_zerado"
  | "dado_fiscal_nota"
  | "garantia_sem_prazo"
  | "abaixo_do_custo"
  | "km_menor"
  | "peca_sem_custo"
  | "estoque_negativo";

export interface ItemParaConferir {
  id: string;
  tipo: "peca" | "servico";
  descricao: string;
  peca_id: string | null;
  quantidade: number;
  preco_unitario: number;
  desconto: number;
  /** Já resolvido por quem chama: peça = cadastro da peça; serviço = garantia de serviço da loja. null = sem prazo. */
  prazo_garantia_dias?: number | null;
  /** Custo conhecido (peça avulsa tem `custo_unitario`; a janela de peças NÃO dá o custo). undefined/null = não sei → a regra cala. */
  preco_custo?: number | null;
  /** Da janela de peças (`sem_custo`). */
  sem_custo?: boolean;
  /** Saldo em estoque da peça; undefined = sem movimentação = zero (mesma regra de hoje). Só a regra de campo usa. */
  saldo?: number;
  /** Quantidade como digitada no campo (string), pra regra de campo de saldo. */
  quantidade_digitada?: string;
}

export interface OsParaConferir {
  /** Ausente ou null = OS (ver `ehVendaBalcao`). */
  tipo?: "os" | "venda_balcao" | null;
  veiculo_id: string | null;
  /** Pode vir do campo como texto: "", "0", "84.200", "84200". */
  km_entrada: number | string | null;
  /** De `ultimoKmConhecido` (orçamento recusado já não conta lá). */
  ultimo_km?: number | null;
  itens: ItemParaConferir[];
  /** Vai emitir NFC-e? Só então a regra fiscal confere. */
  emitir_nfce?: boolean;
  /** Cadastro das peças pra checagem fiscal (o mesmo de `itensQueImpedemNFCe`). */
  pecas_cadastradas?: Pick<Peca, "id" | "ncm" | "descricao">[];
}

export interface Ocorrencia {
  regra: IdRegra;
  nivel: NivelConferencia;
  frase: string;
  /** Pra onde a tela leva quem for consertar. */
  campo: string;
  /** Dá pra resolver na própria linha da OS? */
  conserto: boolean;
  /** Em regra de item, qual item. */
  itemId?: string;
}

/** O que a regra devolve; o resto da ocorrência vem da linha da tabela. */
export type Achado = Omit<Ocorrencia, "regra" | "nivel" | "campo" | "conserto">;

export interface RegraConferencia {
  id: IdRegra;
  quando: QuandoConferir;
  nivel: NivelConferencia;
  campo: string;
  conserto: boolean;
  /** Vazio = passou. Regra de item devolve um achado por item, com `itemId`. */
  checa: (os: OsParaConferir) => Achado[];
}

export interface ResultadoConferencia {
  /** Nível `bloqueia`: precisa da liberação de alguém. */
  precisa: Ocorrencia[];
  /** Nível `confira`: no máximo `MAXIMO_VALE_CONFERIR`, pra a lista não virar ruído. */
  valeConferir: Ocorrencia[];
  /** Quantas do `confira` ficaram de fora (o "+N" da tela). */
  maisValeConferir: number;
  /** Nível `sugere`: só no campo, sem limite. */
  sugere: Ocorrencia[];
}

/** Mais que isso e ninguém lê: o resto vira "+N". */
export const MAXIMO_VALE_CONFERIR = 3;

/**
 * Lê a quilometragem como a pessoa escreve no Brasil.
 *
 * O ponto é separador de milhar ("84.200" é 84200). Vírgula não faz sentido
 * em km, e um ponto fora do lugar de milhar ("84.2") é ambíguo: nos dois
 * casos devolve null, que a regra trata como "falta a km". É o lado seguro:
 * pedir pra conferir um número esquisito custa um clique; aceitar 84 no lugar
 * de 84 mil estraga a garantia.
 */
export function lerKm(valor: number | string | null | undefined): number | null {
  if (valor == null) return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  const texto = valor.replace(/\s/g, "");
  if (texto === "") return null;
  if (!/^\d+$/.test(texto) && !/^\d{1,3}(\.\d{3})+$/.test(texto)) return null;
  return Number(texto.replace(/\./g, ""));
}

function numeroPtBr(valor: number): string {
  return valor.toLocaleString("pt-BR");
}

/** Lê um campo de formulário numérico; devolve null quando não dá um número. */
function paraNumeroOuNulo(valor: string): number | null {
  if (valor.trim() === "") return null;
  const numero = Number(valor);
  return Number.isNaN(numero) ? null : numero;
}

function semVeiculo(os: OsParaConferir): boolean {
  return !os.veiculo_id?.trim();
}

function nomeDoItem(item: ItemParaConferir): string {
  return `"${item.descricao.trim() || "Item sem descrição"}"`;
}

/** O valor da linha em centavos: comparar em centavos não se engana com sobra de ponto flutuante. */
function centavosDoItem(item: ItemParaConferir): number {
  // Quantidade, preço e desconto têm 2 casas: em décimos de milésimo a conta é
  // exata, e o meio centavo arredonda pra cima, como o `round` do banco (#1322).
  return Math.round(Math.round(valorLiquidoDoItem(item) * 10_000) / 100);
}

/** Peça sem cadastro e sem preço, antes do desconto: a mesma conta de `item_sem_preco()` (0121). */
function itemSemPreco(item: ItemParaConferir): boolean {
  return item.tipo === "peca" && !item.peca_id && Math.round(Math.round(item.quantidade * item.preco_unitario * 10_000) / 100) <= 0;
}

/** Monta o mínimo de um `ItemOS` pra usar a checagem que a nota já usa. */
function comoItemOS(item: ItemParaConferir): ItemOS {
  return {
    id: item.id,
    ordem_servico_id: "",
    tipo: item.tipo,
    peca_id: item.peca_id,
    servico_id: null,
    tecnico_id: null,
    descricao: item.descricao,
    quantidade: item.quantidade,
    preco_unitario: item.preco_unitario,
    desconto: item.desconto,
  };
}

/**
 * A tabela. A ordem daqui é a ordem em que as ocorrências aparecem na tela.
 */
export const REGRAS: readonly RegraConferencia[] = [
  {
    // A km é o que prova a garantia ("trocou o pneu com 84 mil, voltou com
    // 86 mil"). Zero não prova nada, então conta como faltando. Venda de
    // balcão não tem carro; OS sem carro quem acusa é a regra de baixo.
    id: "km_faltando",
    quando: "encerrar",
    nivel: "bloqueia",
    campo: "km_entrada",
    conserto: true,
    checa: (os) => {
      if (ehVendaBalcao(os) || semVeiculo(os)) return [];
      const km = lerKm(os.km_entrada);
      if (km != null && km > 0) return [];
      return [{ frase: "Falta a quilometragem. É ela que vale na garantia." }];
    },
  },
  {
    id: "os_sem_veiculo",
    quando: "encerrar",
    nivel: "bloqueia",
    campo: "veiculo_id",
    conserto: true,
    checa: (os) => {
      if (ehVendaBalcao(os) || !semVeiculo(os)) return [];
      return [
        { frase: "A OS está sem veículo. Sem ele a garantia e o histórico do carro ficam sem dono." },
      ];
    },
  },
  {
    // Peça sem cadastro a R$ 0,00 é preço esquecido, não cortesia: ninguém
    // libera, só sai com o preço (decisão da dona, 24/12/2026, #1322).
    id: "falta_preco",
    quando: "encerrar",
    nivel: "bloqueia",
    campo: "itens.preco_unitario",
    conserto: true,
    checa: (os) =>
      os.itens.filter(itemSemPreco).map((item) => ({
        frase: `${nomeDoItem(item)} não tem cadastro nem preço. Ponha o preço: esta não dá pra liberar.`,
        itemId: item.id,
      })),
  },
  {
    // Item de graça existe (cortesia), mas alguém precisa assumir: na maioria
    // das vezes é preço esquecido ou desconto digitado errado.
    id: "item_zerado",
    quando: "encerrar",
    nivel: "bloqueia",
    campo: "itens.preco_unitario",
    conserto: true,
    checa: (os) =>
      os.itens.flatMap((item) => {
        const centavos = centavosDoItem(item);
        if (centavos > 0 || itemSemPreco(item)) return [];
        // `centavos === 0` vira 0 de propósito: -0 sairia "-R$ 0,00" na tela.
        const valor = centavos === 0 ? 0 : deCentavos(centavos);
        return [
          {
            frase:
              `${nomeDoItem(item)} está por ${formatarMoeda(valor)}. ` +
              "Confira o preço: item de graça precisa de liberação.",
            itemId: item.id,
          },
        ];
      }),
  },
  {
    // A mesma checagem que a nota já faz (`itensQueImpedemNFCe`), adiantada
    // pro encerramento: melhor descobrir antes de o cliente ir embora. Só
    // confere quando vai sair NFC-e.
    id: "dado_fiscal_nota",
    quando: "encerrar",
    nivel: "bloqueia",
    campo: "itens.peca_id",
    conserto: false,
    checa: (os) => {
      // Sem o cadastro das peças não dá pra saber: cala, em vez de acusar
      // toda peça como avulsa (dado que falta não vira bloqueio).
      if (os.emitir_nfce !== true || !os.pecas_cadastradas) return [];
      const porId = new Map(os.itens.map((item) => [item.id, item]));
      return itensQueImpedemNFCe(os.itens.map(comoItemOS), os.pecas_cadastradas).map(
        ({ item, motivo }) => {
          const original = porId.get(item.id);
          const nome = original ? nomeDoItem(original) : `"${item.descricao}"`;
          const mensagem = motivo === "avulsa" ? MENSAGEM_PECA_PRECISA_CADASTRO : MENSAGEM_PECA_SEM_NCM;
          return { frase: `${nome}: ${mensagem}`, itemId: item.id };
        },
      );
    },
  },
  {
    // Zero dias é escolha (peça sem garantia); vazio é esquecimento.
    id: "garantia_sem_prazo",
    quando: "encerrar",
    nivel: "confira",
    campo: "itens.prazo_garantia_dias",
    conserto: false,
    checa: (os) =>
      os.itens.flatMap((item) =>
        item.prazo_garantia_dias == null
          ? [
              {
                frase:
                  `${nomeDoItem(item)} está sem prazo de garantia. ` +
                  "Assim o cliente sai sem saber até quando a garantia vale.",
                itemId: item.id,
              },
            ]
          : [],
      ),
  },
  {
    // Compara o custo com o que a unidade sai de verdade, já com o desconto.
    // Custo desconhecido cala (não dá pra afirmar prejuízo sem ele), e item
    // zerado também: esse já precisa de liberação pela regra `item_zerado`.
    id: "abaixo_do_custo",
    quando: "encerrar",
    nivel: "confira",
    campo: "itens.preco_unitario",
    conserto: true,
    checa: (os) =>
      os.itens.flatMap((item) => {
        const custo = item.preco_custo;
        if (custo == null || custo <= 0) return [];
        const centavosDaLinha = centavosDoItem(item);
        if (item.quantidade <= 0 || centavosDaLinha <= 0) return [];
        // Compara o total da linha com o custo total, tudo em centavos: dividir
        // por unidade em ponto flutuante fazia 3 × 10,70 parecer abaixo de 10,70.
        const custoDaLinha = Math.round(paraCentavos(custo) * item.quantidade);
        if (!precoAbaixoDoCusto(String(custoDaLinha), String(centavosDaLinha))) return [];
        const porUnidade = deCentavos(Math.round(centavosDaLinha / item.quantidade));
        return [
          {
            frase:
              // O custo fica fora da frase de propósito: desde a #366 ele não
              // aparece pra quem só vende.
              `${nomeDoItem(item)} sai por ${formatarMoeda(porUnidade)} a unidade, ` +
              "abaixo do custo. Assim esta venda dá prejuízo.",
            itemId: item.id,
          },
        ];
      }),
  },
  {
    // KM menor que o da última passagem quase sempre é dígito faltando. Só
    // sugere: odômetro trocado e carro guinchado existem.
    //
    // Lê o km do jeito antigo (`Number`, via `paraNumeroOuNulo`), e não com
    // `lerKm`: é o mesmo aviso que a tela já mostra, e trocar a leitura
    // mudaria o que ele diz pra "84.200" (#1105).
    id: "km_menor",
    quando: "campo",
    nivel: "sugere",
    campo: "km_entrada",
    conserto: true,
    checa: (os) => {
      if (ehVendaBalcao(os) || os.ultimo_km == null) return [];
      const km = paraNumeroOuNulo(os.km_entrada == null ? "" : String(os.km_entrada));
      if (km == null || km >= os.ultimo_km) return [];
      return [
        {
          frase:
            `Na última passagem deste veículo o KM era ${numeroPtBr(os.ultimo_km)}. ` +
            `Confira se não faltou um dígito — normalmente o KM só sobe.`,
        },
      ];
    },
  },
  {
    // `sem_custo` vem da janela de peças (`pecas_janela`, migration 0073): o
    // banco diz SE falta o custo (em branco ou zero), nunca quanto é (#366).
    // Peça sem custo infla o lucro da OS, a comissão e a Lucratividade.
    id: "peca_sem_custo",
    quando: "campo",
    nivel: "sugere",
    campo: "itens.peca_id",
    conserto: false,
    checa: (os) =>
      os.itens.flatMap((item) =>
        item.sem_custo
          ? [
              {
                frase:
                  "Esta peça está sem preço de custo cadastrado — a sobra desta OS e a comissão " +
                  "vão sair maiores do que são de verdade. Dá pra cadastrar o custo em Estoque → Produtos.",
                itemId: item.id,
              },
            ]
          : [],
      ),
  },
  {
    // O saldo pode ficar negativo de propósito (o balcão não espera
    // conferência de estoque), mas o relatório de estoque trata negativo como
    // erro de lançamento: melhor avisar na origem. Saldo indefinido é peça
    // sem movimentação, ou seja zero de verdade. Sem quantidade digitada (quem
    // chamou não está num campo) e em serviço, cala.
    id: "estoque_negativo",
    quando: "campo",
    nivel: "sugere",
    campo: "itens.quantidade",
    conserto: true,
    checa: (os) =>
      os.itens.flatMap((item) => {
        if (item.tipo !== "peca" || item.quantidade_digitada === undefined) return [];
        const quantidade = paraNumeroOuNulo(item.quantidade_digitada);
        if (quantidade == null || quantidade <= 0) return [];
        const saldoAtual = item.saldo ?? 0;
        if (quantidade <= saldoAtual) return [];
        const faltando = quantidade - saldoAtual;
        return [
          {
            frase:
              `Saldo em estoque: ${numeroPtBr(saldoAtual)}. ` +
              `Lançando ${numeroPtBr(quantidade)}, o estoque fica negativo em ${numeroPtBr(faltando)}.`,
            itemId: item.id,
          },
        ];
      }),
  },
];

/**
 * As regras `bloqueia` que o banco confere ao encerrar a OS e que se liberam (#1108,
 * migration 0101: a trava, a tabela `liberacoes` e o check dos ids). Mudou
 * aqui, muda lá: `conferencia.migration.test.ts` confere que são as mesmas.
 */
export const BLOQUEIOS_DO_BANCO = ["km_faltando", "os_sem_veiculo", "item_zerado"] as const;

export type IdBloqueio = (typeof BLOQUEIOS_DO_BANCO)[number];

/** O que o banco trava ao encerrar, na ordem da tela: as que se liberam e a que só sai com o preço (0121). */
export const TRAVAS_DO_BANCO = ["km_faltando", "os_sem_veiculo", "falta_preco", "item_zerado"] as const;

export type IdTrava = (typeof TRAVAS_DO_BANCO)[number];

/** O banco recusa encerrar com esta pendência aberta? */
export function ehTravaDoBanco(regra: string): regra is IdTrava {
  return (TRAVAS_DO_BANCO as readonly string[]).includes(regra);
}

/** A regra é uma das que o banco trava (e que se libera)? */
export function ehBloqueioDoBanco(regra: string): regra is IdBloqueio {
  return (BLOQUEIOS_DO_BANCO as readonly string[]).includes(regra);
}

/** A foto de um item a R$ 0,00 quando foi liberado (`liberacoes.cobre`, migration 0121): o banco grava. */
export interface ItemCoberto {
  q: number;
  /** Quantidade × preço, antes do desconto. */
  b: number;
  t: "peca" | "servico";
  d: string;
  p: string | null;
}
export type CoberturaDaLiberacao = Record<string, ItemCoberto>;

/**
 * A liberação de "item por R$ 0,00" ainda vale pra este item? A mesma conta de
 * `liberacao_vale()` (0121, #1322): item novo ou zerado depois, mais
 * quantidade, desconto de 100% sobre valor maior ou outra coisa no lugar pedem
 * liberação de novo. Sem a cobertura (banco sem a 0121), vale pra OS toda.
 */
export function liberacaoCobreItem(
  cobre: CoberturaDaLiberacao | null | undefined,
  item: Pick<ItemParaConferir, "id" | "tipo" | "descricao" | "peca_id" | "quantidade" | "preco_unitario">,
): boolean {
  if (!cobre) return true;
  const antes = cobre[item.id];
  if (!antes) return false;
  // Quantidade e preço têm 2 casas: o produto tem 4.
  const bruto = (valor: number) => Math.round(valor * 10_000);
  return (
    item.quantidade <= antes.q &&
    bruto(item.quantidade * item.preco_unitario) <= bruto(antes.b) &&
    item.tipo === antes.t &&
    item.descricao === antes.d &&
    // Peça diferente com o mesmo nome é ficha repetida que foi juntada (o banco vê
    // a junção na auditoria). Se não for, o banco recusa e a lista recarrega.
    (antes.p == null || item.peca_id != null)
  );
}

/** Esta pendência já foi liberada? Km e veículo valem pra OS; item a zero, só o que a liberação cobre. */
export function ocorrenciaLiberada(
  ocorrencia: Pick<Ocorrencia, "regra" | "itemId">,
  liberacoes: readonly Pick<LiberacaoDaOrdem, "regra" | "cobre">[],
  itens: readonly Parameters<typeof liberacaoCobreItem>[1][] = [],
): boolean {
  const liberacao = liberacoes.find((l) => l.regra === ocorrencia.regra);
  if (!liberacao) return false;
  const item = itens.find((i) => i.id === ocorrencia.itemId);
  return !item || liberacaoCobreItem(liberacao.cobre, item);
}

/**
 * Os motivos prontos do "Liberar mesmo assim" (#1108), pra clicar em vez de
 * digitar. O motivo é obrigatório: pode ser um destes ou outro escrito.
 */
export const MOTIVOS_PRONTOS_DA_LIBERACAO = ["odômetro quebrado", "carro guinchado", "cortesia"] as const;

/** O tamanho do motivo que o banco aceita (ck_liberacoes_motivo, 0101), já sem os espaços das pontas. */
export const MOTIVO_DA_LIBERACAO_MINIMO = 3;
export const MOTIVO_DA_LIBERACAO_MAXIMO = 200;

/** Vazio quando o motivo serve; senão, a frase pra mostrar no campo. */
export function problemaDoMotivoDaLiberacao(motivo: string): string | null {
  const tamanho = motivo.trim().length;
  if (tamanho < MOTIVO_DA_LIBERACAO_MINIMO) return "Diga o motivo da liberação (pelo menos 3 letras).";
  if (tamanho > MOTIVO_DA_LIBERACAO_MAXIMO) return "O motivo da liberação pode ter no máximo 200 letras.";
  return null;
}

export type SeloDaLiberacao = "esperando_liberacao" | "liberada";

/**
 * O selo da OS na lista (#1108):
 * - "esperando liberação": a OS ainda aberta, alguém pediu, e ninguém liberou
 *   nada depois do pedido;
 * - "liberada": alguma conferência foi liberada (o motivo vai no "passar o
 *   mouse", com `liberacoes`);
 * - nenhum dos dois: null.
 * Pedido mais novo que a última liberação (apareceu outra regra) volta a ser
 * "esperando".
 */
export function seloDaLiberacao(
  ordem: Pick<OrdemServico, "status" | "liberacao_pedida_em">,
  liberacoes: readonly Pick<LiberacaoDaOrdem, "criado_em">[],
): SeloDaLiberacao | null {
  const aberta = ordem.status === "em_andamento";
  const pedido = ordem.liberacao_pedida_em ? Date.parse(ordem.liberacao_pedida_em) : null;
  const ultimaLiberacao = liberacoes.reduce<number | null>((maior, l) => {
    const quando = Date.parse(l.criado_em);
    return maior === null || quando > maior ? quando : maior;
  }, null);
  if (aberta && pedido !== null && (ultimaLiberacao === null || pedido > ultimaLiberacao)) {
    return "esperando_liberacao";
  }
  return liberacoes.length > 0 ? "liberada" : null;
}

function paraOcorrencias(regra: RegraConferencia, os: OsParaConferir): Ocorrencia[] {
  return regra.checa(os).map((achado) => ({
    regra: regra.id,
    nivel: regra.nivel,
    frase: achado.frase,
    campo: regra.campo,
    conserto: regra.conserto,
    ...(achado.itemId !== undefined ? { itemId: achado.itemId } : {}),
  }));
}

/** Roda uma regra só, pelo nome (é o que os avisos de campo de hoje usam). */
export function ocorrenciasDaRegra(id: IdRegra, os: OsParaConferir): Ocorrencia[] {
  const regra = REGRAS.find((r) => r.id === id);
  return regra ? paraOcorrencias(regra, os) : [];
}

/**
 * Roda as regras de um momento ("campo" ou "encerrar") e separa por nível, na
 * ordem da tabela e, dentro de cada regra, na ordem dos itens.
 */
export function conferir(os: OsParaConferir, quando: QuandoConferir): ResultadoConferencia {
  const todas = REGRAS.filter((regra) => regra.quando === quando).flatMap((regra) =>
    paraOcorrencias(regra, os),
  );
  const confira = todas.filter((oc) => oc.nivel === "confira");
  return {
    precisa: todas.filter((oc) => oc.nivel === "bloqueia"),
    valeConferir: confira.slice(0, MAXIMO_VALE_CONFERIR),
    maisValeConferir: Math.max(0, confira.length - MAXIMO_VALE_CONFERIR),
    sugere: todas.filter((oc) => oc.nivel === "sugere"),
  };
}

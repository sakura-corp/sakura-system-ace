import type { CoberturaDaLiberacao } from "@/schemas/conferencia";
import type { TipoVeiculo } from "@/types/cliente";
import type { MotivoRecusa } from "@/schemas/orcamento";
import type { OrigemCliente } from "@/schemas/origemCliente";
import type { IdBloqueio } from "@/schemas/conferencia";
import { somarValoresLiquidos } from "@/schemas/valorItem";

/**
 * "orcamento" e "recusado" são a etapa de orçamento da OS (#379, migration
 * 0065): moram na mesma tabela, mas não são venda — não baixam estoque, não
 * têm número de OS e não entram em conta nenhuma (ver `contaNosNumeros` em
 * `src/schemas/orcamento.ts`).
 */
export type StatusOS = "orcamento" | "recusado" | "em_andamento" | "concluida" | "faturada";

/**
 * "os" é a ordem de serviço de sempre; "venda_balcao" é a venda de peça no
 * balcão, sem veículo (migration 0064, item FN-09). As duas moram na mesma
 * tabela, de propósito: baixa de estoque, caixa, nota e garantia são as
 * mesmas. O que muda é a tela e onde cada uma aparece.
 */
export type TipoOrdem = "os" | "venda_balcao";

/**
 * `tipo` pode chegar ausente: banco anterior à migration 0064 não tem a
 * coluna. Ausente é OS — que é o que toda ordem era antes de a venda existir.
 */
export function ehVendaBalcao(ordem: { tipo?: TipoOrdem | null } | null | undefined): boolean {
  return ordem?.tipo === "venda_balcao";
}

export type TipoItemOS = "peca" | "servico";

export interface ItemOS {
  id: string;
  ordem_servico_id: string;
  tipo: TipoItemOS;
  peca_id: string | null;
  servico_id: string | null;
  tecnico_id: string | null;
  descricao: string;
  quantidade: number;
  preco_unitario: number;
  desconto: number;
  /**
   * Custo da peça digitada sem cadastro no orçamento (#655, migration 0066).
   * `null` = não informado. Opcional: banco anterior à 0066 não tem a coluna.
   * Peça cadastrada e serviço usam o custo do cadastro, não este.
   */
  custo_unitario?: number | null;
  /**
   * Por que o desconto foi dado, e quem deu (#1323, migrations 0107 e 0108).
   * Quem deu vem do login, no banco: o programa nunca manda. O nome fica
   * gravado junto pra continuar certo se o operador mudar ou sair. Opcionais:
   * banco anterior à 0107 não tem as colunas, e item antigo fica sem motivo.
   */
  desconto_motivo?: string | null;
  desconto_por?: string | null;
  desconto_por_nome?: string | null;
  tecnico?: { nome: string } | null;
}

export type NovoItemOS = Omit<
  ItemOS,
  "id" | "ordem_servico_id" | "tecnico" | "desconto_por" | "desconto_por_nome"
>;

// O que dá pra mudar num item que já está lançado na OS. É o mesmo conjunto
// de campos de um item novo — a diferença é que aqui o item já existe no
// banco (e, se for peça, já baixou estoque), então quem grava precisa
// comparar com o valor antigo pra acertar a diferença.
export type PatchItemOS = NovoItemOS;

export type ItemDaTrocaGravado = Pick<
  ItemOS,
  | "id"
  | "tipo"
  | "peca_id"
  | "servico_id"
  | "tecnico_id"
  | "descricao"
  | "quantidade"
  | "preco_unitario"
  | "desconto"
>;

/** O que cada linha do histórico da OS registra (coluna `tipo`, migration 0091). */
export type TipoDoHistoricoOS = "troca" | "reabertura" | "correcao_valor";

/**
 * Uma linha do histórico da OS: troca de peça/serviço feita depois de faturar
 * (#1145, migration 0087), reabertura de orçamento recusado (#1181) ou
 * correção de valor (#1182).
 */
export interface TrocaDeOsFaturada {
  id: string;
  tipo: TipoDoHistoricoOS;
  operador_nome: string | null;
  motivo: string;
  /** Os itens como estavam e como ficaram (com id, peça, serviço, quantidade, preço e desconto). */
  itens_antes: ItemDaTrocaGravado[];
  itens_depois: ItemDaTrocaGravado[];
  total: number;
  /**
   * A correção de valor (#1182, migration 0092): o total antes e depois e
   * como a diferença foi acertada. Nulos nas trocas de total igual antigas.
   */
  total_antes?: number | null;
  total_depois?: number | null;
  acerto?: "conta_aberta" | "pago_agora" | "a_receber" | "devolvido" | null;
  criado_em: string;
}

export interface OrdemServico {
  id: string;
  /**
   * Número de OS. Nulo enquanto é orçamento (aberto ou recusado): o número
   * de OS só nasce na aprovação (migration 0065), e a OS segue a sequência
   * sem buraco. Pra mostrar, use `nomeDocumento`.
   */
  numero: number | null;
  loja_id: string;
  /** Ausente em banco anterior à migration 0064 — ver `ehVendaBalcao`. */
  tipo?: TipoOrdem;
  cliente_id: string;
  veiculo_id: string | null;
  status: StatusOS;
  km_entrada: number | null;
  descricao_problema: string | null;
  forma_pagamento: string | null;
  parcelas: number;
  data_abertura: string;
  data_fechamento: string | null;
  vendedor_id: string | null;
  criado_por_id: string | null;
  atualizado_por_id: string | null;
  cliente?: { nome: string };
  veiculo?: {
    placa: string;
    marca: string | null;
    modelo: string | null;
    cor: string | null;
    tipo: TipoVeiculo | null;
  } | null;
  vendedor?: { nome: string } | null;
  criado_por?: { nome: string } | null;
  atualizado_por?: { nome: string } | null;
  itens?: ItemOS[];
  // Orçamento (#379, migration 0065). Opcionais: banco anterior não tem as
  // colunas.
  /** Contador próprio dos orçamentos, por loja. Continua lá depois de aprovado. */
  numero_orcamento?: number | null;
  /** Dia de calendário ("AAAA-MM-DD") até quando o orçamento vale. */
  validade?: string | null;
  /** Quem aprovou, em texto livre ("o próprio, pelo telefone"). */
  aprovado_por?: string | null;
  aprovado_em?: string | null;
  motivo_recusa?: MotivoRecusa | null;
  recusado_em?: string | null;
  /** Quando o orçamento foi feito. Só na OS que nasceu de orçamento: na
   * aprovação, o banco guarda aqui a data antiga e põe a da aprovação em
   * `data_abertura`. */
  orcado_em?: string | null;
  /**
   * "De onde veio" DESTA vez (#1021, migration 0093) — na OS, no orçamento e
   * na venda de balcão. Opcionais: banco anterior à 0093 não tem as colunas.
   * Nulo = "Não informado".
   */
  origem?: OrigemCliente | null;
  origem_detalhe?: string | null;
  /**
   * O "Pedir liberação" (#1108, migration 0101): quando e quem pediu. Opcionais:
   * banco anterior à 0101 não tem as colunas. Nulo = ninguém pediu.
   */
  liberacao_pedida_em?: string | null;
  liberacao_pedida_por?: string | null;
}

/**
 * Uma conferência que bloqueava o encerramento e alguém liberou (#1108,
 * tabela `liberacoes`, migration 0101). Uma por regra em cada OS.
 */
export interface LiberacaoDaOrdem {
  id: string;
  ordem_id: string;
  regra: IdBloqueio;
  motivo: string;
  operador_id: string;
  /** Nome de quem liberou (da tabela de operadores); null se não deu pra ler. */
  operador_nome: string | null;
  criado_em: string;
  /** Só em item_zerado: o que foi liberado (0114, #1322). Ausente = banco sem a coluna. */
  cobre?: CoberturaDaLiberacao | null;
}

/** Guarda de tipo: a ordem já tem número de OS (não é orçamento). */
export function temNumeroDeOS<T extends { numero: number | null }>(
  ordem: T,
): ordem is T & { numero: number } {
  return ordem.numero !== null;
}

/**
 * O que cada tela que NÃO é a de OS recebe do banco (tarefa #367, migration
 * 0075): cada uma lê uma janela estreita e só com as colunas que usa, então o
 * tipo diz isso em vez de fingir que é a OS inteira.
 */
/** Item de OS só com o que as contas de venda usam (Caixa, Início). */
export type ItemParaVenda = Pick<ItemOS, "quantidade" | "preco_unitario" | "desconto">;

/** Item de OS como a janela das comissões entrega. */
export type ItemParaComissao = Pick<
  ItemOS,
  | "id"
  | "tipo"
  | "peca_id"
  | "servico_id"
  | "quantidade"
  | "preco_unitario"
  | "desconto"
  | "custo_unitario"
  | "tecnico_id"
>;

/** OS como a janela das comissões entrega (só faturadas, sem veículo nem descrição). */
export type OrdemParaComissao = Pick<
  OrdemServico,
  "id" | "numero" | "tipo" | "status" | "data_abertura" | "data_fechamento" | "vendedor_id"
> & {
  cliente?: { nome: string };
  itens?: ItemParaComissao[];
};

/** OS como o seletor "OS relacionada" das Notas Fiscais precisa. */
export type OrdemParaNotas = Pick<
  OrdemServico,
  "id" | "numero" | "tipo" | "status" | "data_abertura"
> & {
  cliente?: { nome: string };
};

export interface NovaOrdemServico {
  cliente_id: string;
  veiculo_id: string | null;
  km_entrada: number | null;
  descricao_problema: string | null;
  vendedor_id: string | null;
  /**
   * Só a venda de balcão manda estes dois: ela é "venda_balcao" e já nasce
   * "concluida" (não existe "em andamento" numa venda de balcão). A OS de
   * sempre não manda nenhum — e assim continua funcionando num banco
   * anterior à migration 0064, que nem tem a coluna `tipo`.
   */
  tipo?: TipoOrdem;
  status?: StatusOS;
  /** "De onde veio" (#1021). Opcionais aqui: quem não manda grava nulo. */
  origem?: OrigemCliente | null;
  origem_detalhe?: string | null;
}

export type PatchOrdemServico = Partial<
  Pick<
    OrdemServico,
    | "cliente_id"
    | "veiculo_id"
    | "km_entrada"
    | "descricao_problema"
    | "vendedor_id"
    | "status"
    | "validade"
    | "origem"
    | "origem_detalhe"
  >
>;

// Status em que a aba "Fechamento" (garantia + emissão de nota fiscal) fica
// disponível — usado tanto pelo form da OS (pra decidir se mostra a aba)
// quanto pela lista (pra decidir se mostra o atalho direto pra ela).
export const STATUS_COM_FECHAMENTO: StatusOS[] = ["concluida", "faturada"];

export const STATUS_LABEL: Record<StatusOS, string> = {
  orcamento: "Orçamento",
  recusado: "Recusado",
  em_andamento: "Em andamento",
  concluida: "Concluída",
  faturada: "Faturada",
};

// Cores por status pra bater o olho rápido numa lista grande — "concluída"
// (esperando faturar) usa laranja de propósito, pra chamar mais atenção que
// as outras: é o estado que ainda exige uma ação (faturar).
export const STATUS_COR: Record<StatusOS, string> = {
  // Orçamento ainda não é trabalho na oficina: cinza, neutro (pedido da
  // tarefa #379). Recusado também — é só histórico.
  orcamento: "bg-slate-100 text-slate-700",
  recusado: "bg-slate-100 text-slate-700",
  em_andamento: "bg-amber-50 text-amber-800",
  concluida: "bg-orange-100 text-orange-800",
  faturada: "bg-emerald-50 text-emerald-700",
};

// Nome curto e amigável da OS pra exibir em qualquer lugar do app — nunca o
// UUID (`ordem.id`), que não tem nenhum sentido pra quem usa o sistema.
// Venda de balcão usa o MESMO contador de número (migration 0064), então o
// número sozinho já é único na loja; o tipo só troca a palavra.
export function nomeOrdem(numero: number, tipo?: TipoOrdem | null): string {
  return `${tipo === "venda_balcao" ? "Venda" : "OS"} ${numero}`;
}

/**
 * O nome que acompanha a etapa (#379): "Orçamento 45" enquanto é orçamento
 * (aberto ou recusado, sem número de OS); "OS 17" / "Venda 17" depois.
 * Prefira esta a `nomeOrdem` sempre que a ordem puder ser um orçamento.
 */
export function nomeDocumento(ordem: {
  status?: StatusOS;
  numero: number | null;
  numero_orcamento?: number | null;
  tipo?: TipoOrdem | null;
}): string {
  if (ordem.numero === null || ordem.status === "orcamento" || ordem.status === "recusado") {
    return `Orçamento ${ordem.numero_orcamento ?? ""}`.trim();
  }
  return nomeOrdem(ordem.numero, ordem.tipo);
}

export const FORMA_PAGAMENTO_LABEL: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  cartao_debito: "Cartão de débito",
  cartao_credito: "Cartão de crédito",
};

// Só precisa dos três campos da conta — e aceitar só eles deixa quem busca
// uma versão enxuta do item (a ficha do veículo, por exemplo) usar a MESMA
// conta, em vez de escrever outra igual.
export function totalOrdem(
  itens: readonly Pick<ItemOS, "quantidade" | "preco_unitario" | "desconto">[],
): number {
  return somarValoresLiquidos(itens);
}

export function totalPorTipo(itens: ItemOS[], tipo: TipoItemOS): number {
  return somarValoresLiquidos(itens.filter((item) => item.tipo === tipo));
}

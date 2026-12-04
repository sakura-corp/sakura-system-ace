import { diaBrasileiro, diaLocal, hojeLocal } from "@/lib/datas";
import { arredondarCentavo, formatarMoeda } from "./dinheiro";
import type { MapaCusto } from "./metricasCaixa";
import { ehVendaBalcao, totalOrdem } from "@/types/os";
import type { ItemOS, OrdemServico, StatusOS, TipoOrdem } from "@/types/os";

/**
 * Os dois status da etapa de orçamento da OS (#379). Um orçamento aberto
 * ("orcamento") ou recusado ("recusado") não é venda: não tem número de OS,
 * não baixa estoque e não entra em conta nenhuma.
 *
 * Exportado como lista pra servir também de filtro de consulta no Supabase:
 * `.not("status", "in", `(${STATUS_DE_ORCAMENTO.join(",")})`)`.
 */
export const STATUS_DE_ORCAMENTO = ["orcamento", "recusado"] as const satisfies readonly StatusOS[];

export function ehOrcamento(ordem: { status: StatusOS }): boolean {
  return (STATUS_DE_ORCAMENTO as readonly StatusOS[]).includes(ordem.status);
}

/**
 * A REGRA ÚNICA: esta ordem entra nos números da loja (lucro, comissão,
 * ticket médio, caixa, relatórios, ficha do veículo, garantias, clientes
 * sumidos, lista de OS)? OS e venda de balcão sim; orçamento não.
 */
export function contaNosNumeros(ordem: { status: StatusOS }): boolean {
  return !ehOrcamento(ordem);
}

/**
 * Item lançado nesta ordem baixa estoque agora? Em orçamento não: a peça só
 * sai da prateleira quando o cliente aprova (`aprovarOrcamento`).
 */
export function baixaEstoqueAoLancarItem(status: StatusOS): boolean {
  return contaNosNumeros({ status });
}

/** Só orçamento aberto pode ser aprovado (o recusado precisa ser reaberto antes). */
export function podeAprovar(ordem: { status: StatusOS }): boolean {
  return ordem.status === "orcamento";
}

/** Só orçamento aberto pode ser recusado. */
export function podeRecusar(ordem: { status: StatusOS }): boolean {
  return ordem.status === "orcamento";
}

/** O status que o orçamento ganha ao ser aprovado: vira OS de verdade. */
export const STATUS_AO_APROVAR = "em_andamento" as const satisfies StatusOS;

/**
 * Dá pra ir de `de` pra `para`?
 *   • orçamento → em andamento (aprovado) ou recusado;
 *   • recusado → só orçamento aberto, pelo "Reabrir" (#1181; no banco, só
 *     pela função `reabrir_orcamento`, migration 0091). Nunca vira OS direto:
 *     a aprovação é sempre a partir do orçamento aberto;
 *   • OS → nunca volta a orçamento (já tem número de OS, e o banco também
 *     proíbe: `ck_ordens_servico_numero_orcamento`);
 *   • entre os status de OS, nada muda nesta tarefa.
 */
export function transicaoPermitida(de: StatusOS, para: StatusOS): boolean {
  if (de === "orcamento") return para === STATUS_AO_APROVAR || para === "recusado";
  if (de === "recusado") return para === "orcamento";
  return contaNosNumeros({ status: para });
}

/** Só o orçamento recusado pode ser reaberto (#1181). OS aprovada nunca volta. */
export function podeReabrir(ordem: { status: StatusOS }): boolean {
  return ordem.status === "recusado";
}

/** Por que o orçamento está sendo reaberto (obrigatório, um clique). */
export const MOTIVOS_REABERTURA = ["cliente_voltou", "engano", "outro"] as const;
export type MotivoReabertura = (typeof MOTIVOS_REABERTURA)[number];

export const MOTIVO_REABERTURA_LABEL: Record<MotivoReabertura, string> = {
  cliente_voltou: "Cliente voltou e aceitou",
  engano: "Recusado por engano",
  outro: "Outro",
};

/** O mínimo do motivo digitado no "Outro" (o mesmo check do histórico, 0087). */
const MINIMO_DO_MOTIVO = 3;

/**
 * O texto que vai pro histórico da OS: o motivo e a recusa antiga, que o
 * banco apaga da OS ao reabrir ("Cliente voltou e aceitou (tinha sido
 * recusado em 23/11, motivo: Preço)"). O dia sai no relógio da loja
 * (`diaLocal`): o banco não sabe o fuso.
 */
export function textoDaReabertura(
  motivo: MotivoReabertura,
  outroTexto: string,
  recusa: { recusado_em?: string | null; motivo_recusa?: MotivoRecusa | null },
): string {
  const principal = motivo === "outro" ? outroTexto.trim() : MOTIVO_REABERTURA_LABEL[motivo];
  const quando = recusa.recusado_em ? ` em ${diaBrasileiro(diaLocal(recusa.recusado_em)).slice(0, 5)}` : "";
  const porque = recusa.motivo_recusa
    ? `motivo: ${MOTIVO_RECUSA_LABEL[recusa.motivo_recusa]}`
    : "sem motivo";
  return `${principal} (tinha sido recusado${quando}, ${porque})`;
}

/**
 * O que falta na janela de reabrir, ou `null` se dá pra mandar. A validade
 * nova não pode ser vazia nem antes de hoje (dia de calendário).
 */
export function erroDaReabertura(
  motivo: MotivoReabertura,
  outroTexto: string,
  validade: string,
  hoje: string = hojeLocal(),
): string | null {
  if (motivo === "outro" && outroTexto.trim().length < MINIMO_DO_MOTIVO) {
    return "Escreva o motivo da reabertura (pelo menos 3 letras).";
  }
  if (!validade) return "Escolha a nova validade do orçamento.";
  if (validade < hoje) return "A nova validade não pode ser antes de hoje.";
  return null;
}

/** Quantos dias o orçamento vale, se ninguém mudar (pedido da tarefa #379). */
export const VALIDADE_PADRAO_DIAS = 7;

/**
 * A validade padrão de um orçamento feito `hoje` ("AAAA-MM-DD", dia local):
 * hoje + 7 dias. Monta o dia ao meio-dia LOCAL pra não escorregar um dia na
 * troca do horário de verão, e devolve pelo `diaLocal` — nunca por
 * `toISOString().slice`, que daria o dia de UTC.
 */
export function validadePadrao(hoje: string = hojeLocal()): string {
  const [ano, mes, dia] = hoje.split("-").map(Number);
  return diaLocal(new Date(ano, mes - 1, dia + VALIDADE_PADRAO_DIAS, 12));
}

/**
 * O orçamento passou da validade? Vale até o fim do dia da validade, então
 * só vence no dia seguinte. As duas datas são dia de calendário
 * ("AAAA-MM-DD"), e a comparação de texto já dá a ordem certa. Sem validade
 * gravada (banco anterior à migration 0065), nunca aparece vencido.
 */
export function orcamentoVencido(
  validade: string | null | undefined,
  hoje: string = hojeLocal(),
): boolean {
  return !!validade && hoje > validade;
}

/**
 * Por que o cliente não quis (opcional, um clique). Os valores são os mesmos
 * do check `motivo_recusa` da migration 0065.
 */
export const MOTIVOS_RECUSA = ["preco", "prazo", "outro_lugar", "desistiu", "outro"] as const;
export type MotivoRecusa = (typeof MOTIVOS_RECUSA)[number];

export const MOTIVO_RECUSA_LABEL: Record<MotivoRecusa, string> = {
  preco: "Preço",
  prazo: "Prazo",
  outro_lugar: "Foi em outro lugar",
  desistiu: "Desistiu",
  outro: "Outro",
};

/** O número ao lado de "Orçamentos" no menu: só os que esperam resposta. */
/**
 * O filtro da lista de Orçamentos (#888): os da OS e os do balcão moram na
 * mesma lista, e o filtro separa. Sem `tipo` (banco anterior à migration
 * 0064) é OS.
 */
export type FiltroTipoOrcamento = "todos" | "os" | "balcao";

export const FILTRO_TIPO_ORCAMENTO_LABEL: Record<FiltroTipoOrcamento, string> = {
  todos: "Todos",
  os: "OS",
  balcao: "Balcão",
};

export function filtrarOrcamentosPorTipo<T extends { tipo?: TipoOrdem | null }>(
  ordens: readonly T[],
  filtro: FiltroTipoOrcamento,
): T[] {
  if (filtro === "todos") return [...ordens];
  return ordens.filter((ordem) => ehVendaBalcao(ordem) === (filtro === "balcao"));
}

export function contarOrcamentosAbertos(ordens: readonly { status: StatusOS }[]): number {
  return ordens.filter((ordem) => ordem.status === "orcamento").length;
}

/**
 * Os valores dos marcadores do modelo de WhatsApp "orcamento" (texto da
 * tarefa #379, em `schemas/whatsapp.ts`). O total é o mesmo `totalOrdem` da
 * lista de OS; a validade sai como "29/10/2026", sem passar por `Date`.
 */
export function valoresMensagemOrcamento(
  ordem: Pick<OrdemServico, "numero" | "numero_orcamento" | "status" | "validade" | "cliente" | "veiculo"> & {
    itens?: readonly Pick<ItemOS, "quantidade" | "preco_unitario" | "desconto">[];
  },
  nomeLoja: string,
): Record<string, string> {
  const veiculo = [ordem.veiculo?.marca, ordem.veiculo?.modelo].filter(Boolean).join(" ");
  return {
    cliente: ordem.cliente?.nome ?? "",
    numero: String(ordem.numero_orcamento ?? ""),
    loja: nomeLoja,
    veiculo: veiculo || ordem.veiculo?.placa || "",
    valor: formatarMoeda(totalOrdem(ordem.itens ?? [])),
    validade: ordem.validade ? diaBrasileiro(ordem.validade) : "",
  };
}

// ---------------------------------------------------------------------------
// Peça digitada sem cadastro no orçamento (#655)
// ---------------------------------------------------------------------------

/**
 * Peça avulsa: digitada no orçamento sem escolher do cadastro (`peca_id`
 * nulo). Não mexe no estoque e não sai em NFC-e (não tem NCM) até ganhar um
 * cadastro. Só o orçamento cria. Desde a #1128 o orçamento só vira OS com
 * cada peça avulsa ligada ao cadastro; OS antigas, aprovadas quando ainda
 * existia "seguir sem cadastro", podem ter peça avulsa (a janela da nota
 * cadastra).
 */
export function ehPecaAvulsa(item: Pick<ItemOS, "tipo" | "peca_id">): boolean {
  return item.tipo === "peca" && !item.peca_id;
}

export function pecasAvulsas<T extends Pick<ItemOS, "tipo" | "peca_id">>(itens: readonly T[]): T[] {
  return itens.filter(ehPecaAvulsa);
}

/**
 * O que fazer com cada peça avulsa ao aprovar o orçamento (que é o mesmo
 * passo de virar OS):
 *   • "existente": é uma peça que já está no cadastro → o item passa a
 *     apontar pra ela e baixa estoque;
 *   • "cadastrar": a tela cadastrou a peça na hora (`pecaId` é o da nova) →
 *     idem.
 * Não existe mais "seguir sem cadastro" (#1128): peça sem cadastro não tem
 * NCM, e a OS só descobria isso na hora da NFC-e, já faturada.
 */
export type CaminhoAvulsa =
  | { caminho: "existente"; pecaId: string }
  | { caminho: "cadastrar"; pecaId: string };

/** O caminho está completo? Só vale com a peça escolhida (ou cadastrada). */
function caminhoCompleto(escolha: CaminhoAvulsa | undefined): boolean {
  if (!escolha) return false;
  return escolha.pecaId.trim() !== "";
}

/**
 * As peças avulsas que ainda não têm caminho escolhido (`escolhas` é por
 * `item.id`). A aprovação só segue com a lista vazia.
 */
export function pendenciasDaAprovacao<T extends Pick<ItemOS, "id" | "tipo" | "peca_id">>(
  itens: readonly T[],
  escolhas: ReadonlyMap<string, CaminhoAvulsa>,
): T[] {
  return pecasAvulsas(itens).filter((item) => !caminhoCompleto(escolhas.get(item.id)));
}

/**
 * Os itens que ganham `peca_id` na aprovação ("existente" e "cadastrar"),
 * pra `aprovarOrcamento` gravar antes de baixar o estoque. Escolha pra item
 * que não é avulso é ignorada.
 */
export function vinculosDaAprovacao(
  itens: readonly Pick<ItemOS, "id" | "tipo" | "peca_id">[],
  escolhas: ReadonlyMap<string, CaminhoAvulsa>,
): { itemId: string; pecaId: string }[] {
  return pecasAvulsas(itens).flatMap((item) => {
    const escolha = escolhas.get(item.id);
    if (!escolha || !caminhoCompleto(escolha)) return [];
    return [{ itemId: item.id, pecaId: escolha.pecaId }];
  });
}

/**
 * Quanto custou pra loja uma unidade do item, ou `null` se ninguém informou:
 *   • peça do cadastro → custo do cadastro (0 se ele não tem, como sempre);
 *   • peça avulsa → o custo digitado no orçamento; sem ele, `null`;
 *   • serviço → custo do cadastro (0 se não tem), sem mudança.
 */
export function custoUnitarioDoItem(
  item: Pick<ItemOS, "tipo" | "peca_id" | "servico_id" | "custo_unitario">,
  custoPeca: MapaCusto,
  custoServico: MapaCusto,
): number | null {
  if (item.tipo === "servico") return custoServico.get(item.servico_id ?? "") ?? 0;
  if (ehPecaAvulsa(item)) return item.custo_unitario ?? null;
  return custoPeca.get(item.peca_id ?? "") ?? 0;
}

/** O que a tela mostra no lugar do lucro quando falta custo de peça avulsa. */
export const TEXTO_CUSTO_NAO_INFORMADO = "custo não informado";

/**
 * Lucro da ordem (venda − custo). Se algum item tem custo não informado
 * (peça avulsa sem custo), não há número: `custoNaoInformado` e a tela
 * mostra `TEXTO_CUSTO_NAO_INFORMADO`.
 */
export type LucroDaOrdem =
  | { lucro: number; custoNaoInformado: false }
  | { lucro: null; custoNaoInformado: true };

export function lucroDaOrdem(
  itens: readonly Pick<
    ItemOS,
    "tipo" | "peca_id" | "servico_id" | "custo_unitario" | "quantidade" | "preco_unitario" | "desconto"
  >[],
  custoPeca: MapaCusto,
  custoServico: MapaCusto,
): LucroDaOrdem {
  let custo = 0;
  for (const item of itens) {
    const unitario = custoUnitarioDoItem(item, custoPeca, custoServico);
    // Um custo faltando já basta: qualquer número aqui seria lucro inventado.
    if (unitario === null) return { lucro: null, custoNaoInformado: true };
    custo += item.quantidade * unitario;
  }
  return { lucro: arredondarCentavo(totalOrdem(itens) - custo), custoNaoInformado: false };
}

/**
 * Lucro da ordem a partir do custo que o banco calculou (`custo_das_ordens`):
 * mesma regra de `lucroDaOrdem`, pra quem não lê o cadastro de peças (#366).
 * Sem custo do banco ou com `completo = false` (peça avulsa sem custo),
 * não há número.
 */
export function lucroDaOrdemPeloBanco(
  itens: readonly Pick<ItemOS, "quantidade" | "preco_unitario" | "desconto">[],
  doBanco: { custo: number; completo: boolean } | undefined,
): LucroDaOrdem {
  if (!doBanco || !doBanco.completo) return { lucro: null, custoNaoInformado: true };
  return { lucro: arredondarCentavo(totalOrdem(itens) - doBanco.custo), custoNaoInformado: false };
}

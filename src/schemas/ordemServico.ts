import { z } from "zod";
import type {
  ItemOS,
  NovaOrdemServico,
  NovoItemOS,
  OrdemServico,
  PatchItemOS,
  PatchOrdemServico,
} from "@/types/os";
import { totalPorTipo } from "@/types/os";
import { arredondarCentavo } from "./dinheiro";
import { ehPecaAvulsa, lucroDaOrdem, lucroDaOrdemPeloBanco } from "./orcamento";
import type { MapaCusto } from "./metricasCaixa";
import { origemParaGravar } from "./origemCliente";
import { somarValoresLiquidos, valorLiquidoDoItem } from "./valorItem";

// Mesma ideia dos outros schemas: formulário trabalha só com strings (mesmo
// pros campos number | null no banco) — a conversão pra NovaOrdemServico/
// PatchOrdemServico/NovoItemOS acontece só na borda. IDs opcionais (veiculo,
// peca, servico, tecnico, vendedor) usam string vazia como "nenhum" — mesma
// convenção do `categoria_id` em PecaForm — não `null`, pra registrar em
// selects sem precisar de sentinela especial.
const itemFormSchema = z.object({
  tipo: z.enum(["peca", "servico"]),
  peca_id: z.string(),
  servico_id: z.string(),
  tecnico_id: z.string(),
  descricao: z.string(),
  quantidade: z.string(),
  preco_unitario: z.string(),
  desconto: z.string(),
  // Custo da peça digitada sem cadastro no orçamento (#655); "" = não
  // informado. O `catch` completa o rascunho de antes, que não tem o campo.
  custo_unitario: z.string().catch(""),
  // O motivo do desconto (#1323). Opcional no tipo: o rascunho de antes não
  // tem o campo.
  desconto_motivo: z.string().optional().catch(""),
});

export const ordemServicoFormSchema = z.object({
  cliente_id: z.string().min(1, "Selecione um cliente."),
  veiculo_id: z.string(),
  km_entrada: z.string(),
  descricao_problema: z.string(),
  vendedor_id: z.string(),
  // Só o orçamento usa (#379): dia "AAAA-MM-DD" até quando ele vale. Na OS
  // fica "" e nunca vai pro banco (`paraCamposComuns` não leva). O `catch`
  // completa com "" o rascunho gravado pela versão anterior, que não tem o
  // campo: sem ele, o "Salvar" da OS travava sem mensagem nenhuma.
  validade: z.string().catch(""),
  // "De onde veio" (#1021): opcional, "" = Não informado. Vale pra OS e pro
  // orçamento. O `catch` completa o rascunho da versão anterior, sem o campo.
  origem: z.string().catch(""),
  origem_detalhe: z.string().catch(""),
  itens: z.array(itemFormSchema),
});

export type OrdemServicoFormValues = z.infer<typeof ordemServicoFormSchema>;
export type ItemFormValues = OrdemServicoFormValues["itens"][number];

export const itemFormVazio: ItemFormValues = {
  tipo: "peca",
  peca_id: "",
  servico_id: "",
  tecnico_id: "",
  descricao: "",
  quantidade: "1",
  preco_unitario: "",
  desconto: "",
  custo_unitario: "",
  desconto_motivo: "",
};

export function paraValoresFormulario(
  ordemExistente: OrdemServico | undefined,
  funcionarioAtualId: string,
): OrdemServicoFormValues {
  return {
    cliente_id: ordemExistente?.cliente_id ?? "",
    veiculo_id: ordemExistente?.veiculo_id ?? "",
    km_entrada: ordemExistente?.km_entrada != null ? String(ordemExistente.km_entrada) : "",
    descricao_problema: ordemExistente?.descricao_problema ?? "",
    // Faturada sem vendedor fica sem: preencher com quem abriu a tela daria a
    // comissão a essa pessoa no primeiro "Salvar" (e a 0116 não deixa, #1325).
    vendedor_id:
      ordemExistente?.vendedor_id ?? (ordemExistente?.status === "faturada" ? "" : funcionarioAtualId),
    validade: ordemExistente?.validade ?? "",
    // A origem DESTA OS. Na OS nova começa vazia: a do cliente entra quando
    // ele é escolhido (`origemSugerida`, em DetalhesFields).
    origem: ordemExistente?.origem ?? "",
    origem_detalhe: ordemExistente?.origem_detalhe ?? "",
    // Começa sem item nenhum, nova ou não (#1087): a tabela de itens diz
    // "Nenhum item ainda" e o item entra pela busca única. Na OS existente
    // os itens já gravados vêm à parte (`ordem.itens`), nunca por aqui.
    itens: [],
  };
}

export function paraCamposComuns(
  valores: OrdemServicoFormValues,
): NovaOrdemServico & PatchOrdemServico {
  return {
    cliente_id: valores.cliente_id,
    veiculo_id: valores.veiculo_id || null,
    km_entrada: valores.km_entrada.trim() === "" ? null : Number(valores.km_entrada),
    descricao_problema: valores.descricao_problema.trim() || null,
    vendedor_id: valores.vendedor_id || null,
    ...origemParaGravar(valores.origem, valores.origem_detalhe),
  };
}

const paraNumero = (valor: string): number => {
  const numero = Number(valor);
  return Number.isNaN(numero) ? 0 : numero;
};

// Custo digitado: vazio (ou ilegível) é "não informado", nunca zero — zero
// é um custo de verdade e daria um lucro inventado.
const paraCusto = (valor: string): number | null => {
  if (valor.trim() === "") return null;
  const numero = Number(valor);
  return Number.isNaN(numero) ? null : numero;
};

// A chave `custo_unitario` só vai no item de peça avulsa (#655). Nos outros
// ela nem é mandada: a OS comum continua gravando num banco ainda sem a
// coluna (anterior à migration 0066).
function comCustoSeAvulsa<T extends Pick<NovoItemOS, "tipo" | "peca_id">>(
  item: T,
  custo: string,
): T & { custo_unitario?: number | null } {
  return ehPecaAvulsa(item) ? { ...item, custo_unitario: paraCusto(custo) } : item;
}

// O motivo só vai junto quando há desconto (#1323): sem desconto o banco limpa
// o motivo sozinho, e o item comum continua gravando num banco sem a coluna.
export function comMotivoSeDesconto<T extends Pick<NovoItemOS, "desconto">>(
  item: T,
  motivo: string | undefined,
): T & { desconto_motivo?: string | null } {
  return item.desconto > 0 ? { ...item, desconto_motivo: (motivo ?? "").trim() } : item;
}

export function paraItensValidos(itens: ItemFormValues[]): NovoItemOS[] {
  return itens
    .filter((item) => item.descricao.trim() && paraNumero(item.quantidade) > 0)
    .map((item) =>
      comCustoSeAvulsa(
        comMotivoSeDesconto({
          tipo: item.tipo,
          peca_id: item.peca_id || null,
          servico_id: item.servico_id || null,
          tecnico_id: item.tecnico_id || null,
          descricao: item.descricao,
          quantidade: paraNumero(item.quantidade),
          preco_unitario: paraNumero(item.preco_unitario),
          desconto: paraNumero(item.desconto),
        }, item.desconto_motivo),
        item.custo_unitario,
      ),
    );
}

const MENSAGEM_CUSTO_NEGATIVO = "O custo não pode ser negativo.";

/** De 3 a 200 letras, a mesma medida da trava do banco (migration 0107). */
export const MENSAGEM_FALTA_MOTIVO = "Diga o motivo do desconto (pelo menos 3 letras).";
export const TAMANHO_MAXIMO_MOTIVO = 200;

/**
 * O que torna um item de OS impossível: preço ou desconto negativo, ou
 * desconto maior que a própria linha (que deixaria a linha negativa e
 * derrubaria a nota fiscal — §6 item 60). É a MESMA regra das travas
 * `ck_ordens_servico_itens_*` do banco (migration 0060): aqui ela só avisa
 * antes, em português, em vez de o banco recusar depois.
 *
 * E todo desconto da OS, do orçamento e da venda de balcão tem motivo (#1323,
 * migration 0108). Só cobra de quem manda o campo: a prévia na tela
 * (`previaDoDesconto`) e o orçamento de balcão de antes do motivo não mandam.
 *
 * @returns a frase do problema, ou `null` se o item está bom
 */
export function problemaDoItem(
  item: Pick<
    NovoItemOS,
    "quantidade" | "preco_unitario" | "desconto" | "custo_unitario" | "desconto_motivo"
  >,
): string | null {
  if (item.preco_unitario < 0) return "O preço não pode ser negativo.";
  if (item.custo_unitario != null && item.custo_unitario < 0) return MENSAGEM_CUSTO_NEGATIVO;
  if (item.desconto < 0) return "O desconto não pode ser negativo.";
  const linha = item.quantidade * item.preco_unitario;
  if (item.desconto > Math.max(linha, 0) + 1e-9) {
    return "O desconto não pode ser maior que o valor do item (quantidade × preço).";
  }
  if (
    item.desconto > 0 &&
    item.desconto_motivo !== undefined &&
    (item.desconto_motivo ?? "").trim().length < 3
  ) {
    return MENSAGEM_FALTA_MOTIVO;
  }
  return null;
}

/**
 * O que a linha mostra embaixo quando há desconto (#1323): quanto o item valia
 * e por quanto fica, ou por que esse desconto não pode. `null` sem desconto.
 * A falta do motivo não entra aqui: ela só é cobrada ao salvar.
 */
export function previaDoDesconto(
  item: Pick<ItemFormValues, "quantidade" | "preco_unitario" | "desconto">,
): { de: number; por: number; problema: null } | { problema: string } | null {
  const valores = {
    quantidade: paraNumero(item.quantidade),
    preco_unitario: paraNumero(item.preco_unitario),
    desconto: paraNumero(item.desconto),
  };
  if (valores.desconto === 0) return null;
  const problema = problemaDoItem(valores);
  if (problema) return { problema };
  return {
    de: valorLiquidoDoItem({ ...valores, desconto: 0 }),
    por: valorLiquidoDoItem(valores),
    problema: null,
  };
}

/** O motivo do desconto e quem deu (#1323); item antigo não tem nenhum dos dois. */
export function textoDoDesconto(
  item: Pick<ItemOS, "desconto_motivo" | "desconto_por_nome">,
): string {
  const quem = item.desconto_por_nome ? ` (por ${item.desconto_por_nome})` : "";
  return item.desconto_motivo
    ? `Desconto: ${item.desconto_motivo}${quem}`
    : `Desconto sem motivo registrado${quem}`;
}

// Corrigir um item já lançado usa um formulário próprio, de um item só
// (`ItemExistenteRow`), fora do formulário grande da OS. A diferença é que
// aqui não dá pra "descartar linha vazia" como `paraItensValidos` faz: se
// faltar descrição ou quantidade, a correção precisa reclamar na tela em vez
// de sumir com o item.
export const itemExistenteFormSchema = itemFormSchema
  .refine((item) => item.descricao.trim().length > 0, {
    message: "Descreva a peça ou o serviço.",
    path: ["descricao"],
  })
  .refine((item) => paraNumero(item.quantidade) > 0, {
    message: "A quantidade precisa ser maior que zero.",
    path: ["quantidade"],
  })
  .superRefine((item, ctx) => {
    const problema = problemaDoItem({
      quantidade: paraNumero(item.quantidade),
      preco_unitario: paraNumero(item.preco_unitario),
      desconto: paraNumero(item.desconto),
      custo_unitario: paraCusto(item.custo_unitario),
      desconto_motivo: item.desconto_motivo ?? "",
    });
    const campo =
      problema === MENSAGEM_CUSTO_NEGATIVO
        ? "custo_unitario"
        : problema === MENSAGEM_FALTA_MOTIVO
          ? "desconto_motivo"
          : "desconto";
    if (problema) ctx.addIssue({ code: "custom", message: problema, path: [campo] });
  });

export function paraValoresItemExistente(item: ItemOS): ItemFormValues {
  return {
    tipo: item.tipo,
    peca_id: item.peca_id ?? "",
    servico_id: item.servico_id ?? "",
    tecnico_id: item.tecnico_id ?? "",
    descricao: item.descricao,
    quantidade: String(item.quantidade),
    preco_unitario: paraDisplayNumero(item.preco_unitario),
    desconto: paraDisplayNumero(item.desconto),
    // Aqui 0 aparece "0": custo zero informado não é o mesmo que vazio.
    custo_unitario: item.custo_unitario != null ? String(item.custo_unitario) : "",
    desconto_motivo: item.desconto_motivo ?? "",
  };
}

export function paraPatchItem(valores: ItemFormValues): PatchItemOS {
  return comCustoSeAvulsa(
    comMotivoSeDesconto({
      tipo: valores.tipo,
      peca_id: valores.peca_id || null,
      servico_id: valores.servico_id || null,
      tecnico_id: valores.tecnico_id || null,
      descricao: valores.descricao.trim(),
      quantidade: paraNumero(valores.quantidade),
      preco_unitario: paraNumero(valores.preco_unitario),
      desconto: paraNumero(valores.desconto),
    }, valores.desconto_motivo),
    valores.custo_unitario,
  );
}

export function totalItensFormulario(itens: ItemFormValues[]): number {
  return somarValoresLiquidos(
    itens.map((item) => ({
      quantidade: paraNumero(item.quantidade),
      preco_unitario: paraNumero(item.preco_unitario),
      desconto: paraNumero(item.desconto),
    })),
  );
}

export interface TotaisOrdem {
  pecas: number;
  servicos: number;
  total: number;
}

/**
 * O que a barra de total do rodapé mostra: peças, serviços e o total geral,
 * juntando o que já está lançado na OS com o que está sendo digitado agora.
 *
 * Mora aqui, e não na tela, pelo motivo de sempre (PROJETO_STATUS.md, seção
 * 6, item 40): a mesma conta refeita em cada tela sempre acabou divergindo.
 * Repare que ela reaproveita `totalPorTipo` (itens já gravados)
 * e `totalItensFormulario` (itens em digitação) em vez de somar de novo por
 * conta própria — assim o rodapé nunca discorda do total que a lista de OS
 * mostra.
 */
export function totaisDaOrdem(
  itensExistentes: ItemOS[],
  itensFormulario: ItemFormValues[],
): TotaisOrdem {
  const doFormulario = (tipo: ItemFormValues["tipo"]) =>
    totalItensFormulario(itensFormulario.filter((item) => item.tipo === tipo));

  const pecas = totalPorTipo(itensExistentes, "peca") + doFormulario("peca");
  const servicos = totalPorTipo(itensExistentes, "servico") + doFormulario("servico");

  return {
    pecas,
    servicos,
    // Soma dos dois, e não uma terceira varredura dos itens: qualquer item
    // é peça ou serviço, então um total calculado à parte só criaria mais um
    // lugar pra divergir.
    total: pecas + servicos,
  };
}

// Mesmo truque visual de antes: 0 mostra campo vazio (não "0" travado no
// meio da digitação) — só importa pro auto-preenchimento de preço ao
// escolher uma peça/serviço do catálogo.
export function paraDisplayNumero(valor: number): string {
  return valor ? valor.toString() : "";
}

// ---------------------------------------------------------------------------
// Costura do nome de vendedor e técnico (TR-04.3, migration 0056)
// ---------------------------------------------------------------------------
// Antes, os dois nomes vinham por join embutido em `funcionarios`. A tabela
// passou a exigir a permissão do módulo, e um join embutido numa tabela
// fechada não dá erro: devolve `null`, e o "técnico: Fulano" some da tela do
// balconista sem nada explicando. Os nomes agora vêm da view pública, e estas
// duas funções são o antes e o depois dessa consulta — puras, pra poderem ser
// testadas sem banco.

/** Quem precisa ser nomeado nestas ordens: vendedor da OS e técnico do item. */
export function idsDeFuncionarios(ordens: OrdemServico[]): string[] {
  const ids = new Set<string>();
  for (const ordem of ordens) {
    if (ordem.vendedor_id) ids.add(ordem.vendedor_id);
    for (const item of ordem.itens ?? []) {
      if (item.tecnico_id) ids.add(item.tecnico_id);
    }
  }
  return [...ids];
}

/**
 * Preenche `ordem.vendedor` e `item.tecnico` a partir do mapa de nomes.
 *
 * Id sem nome no mapa vira `null`, nunca um nome inventado nem um objeto com
 * texto vazio: é o que acontece se o funcionário for de outra loja, e ali
 * "não sei quem é" é a resposta honesta — a tela já sabe mostrar o travessão.
 */
export function nomearFuncionarios(
  ordens: OrdemServico[],
  nomes: Map<string, string>,
): OrdemServico[] {
  const nomear = (id: string | null) => {
    const nome = id ? nomes.get(id) : undefined;
    return nome ? { nome } : null;
  };

  return ordens.map((ordem) => ({
    ...ordem,
    vendedor: nomear(ordem.vendedor_id),
    itens: ordem.itens?.map((item) => ({ ...item, tecnico: nomear(item.tecnico_id) })),
  }));
}

// ---------------------------------------------------------------------------
// Lucro previsto, enquanto a OS ainda está sendo montada (#1087)
// ---------------------------------------------------------------------------

/**
 * O lucro que a OS (ou o orçamento, ou a venda de balcão) vai dar, mostrado
 * enquanto ela ainda está sendo montada. Ou é um número, ou diz por que não
 * há número:
 *   • "custo-nao-informado": algum item não tem custo (peça avulsa sem custo,
 *     ou itens gravados cujo custo o banco não completou) — qualquer número
 *     seria lucro inventado. A tela mostra `TEXTO_CUSTO_NAO_INFORMADO`.
 *   • "aparece-ao-salvar": quem está na tela não lê o custo das peças do
 *     cadastro (sem o módulo Estoque, #366); depois de gravar, o banco
 *     calcula. A tela mostra `TEXTO_LUCRO_APARECE_AO_SALVAR`.
 */
export type LucroPrevisto =
  | { lucro: number; falta: null }
  | { lucro: null; falta: "custo-nao-informado" | "aparece-ao-salvar" | "sem-permissao" };

export const TEXTO_LUCRO_APARECE_AO_SALVAR = "aparece ao salvar";

/**
 * Lucro previsto = lucro dos itens já gravados + lucro dos itens em
 * digitação, arredondado ao centavo. Não é uma conta nova: os gravados usam
 * `lucroDaOrdemPeloBanco` (o custo que o banco calculou pra esta OS) e os
 * novos usam `lucroDaOrdem` (os mapas de custo), as mesmas do resto do
 * programa — assim o número de antes de salvar bate com o de depois.
 *
 * "custo-nao-informado" passa na frente de "aparece-ao-salvar": se falta um
 * custo, nem depois de salvar vai haver número.
 */
export function lucroPrevistoDaOrdem(args: {
  itensExistentes: ItemOS[];
  custoDosExistentes: { custo: number; completo: boolean } | undefined;
  itensFormulario: ItemFormValues[];
  custoPeca: MapaCusto | null;
  custoServico: MapaCusto;
}): LucroPrevisto {
  const { itensExistentes, custoDosExistentes, itensFormulario, custoPeca, custoServico } = args;
  // Os itens já gravados: o custo vem pronto do banco (`custo_das_ordens`),
  // pela mesma conta do resto do programa. Sem item gravado não há o que
  // pedir ao banco, e essa parte é zero.
  const lucroExistentes =
    itensExistentes.length > 0
      ? lucroDaOrdemPeloBanco(itensExistentes, custoDosExistentes)
      : { lucro: 0, custoNaoInformado: false as const };
  if (lucroExistentes.custoNaoInformado) return { lucro: null, falta: "custo-nao-informado" };

  // Os itens em digitação: só as linhas que seriam gravadas
  // (`paraItensValidos` descarta a linha em branco), com a conta de sempre.
  // Sem o mapa de custo das peças, o mapa vazio aqui só serve pra achar a
  // peça avulsa sem custo: a peça do cadastro sairia com custo zero, e por
  // isso ela é barrada logo abaixo.
  const novos = paraItensValidos(itensFormulario);
  const lucroNovos = lucroDaOrdem(novos, custoPeca ?? new Map(), custoServico);
  if (lucroNovos.custoNaoInformado) return { lucro: null, falta: "custo-nao-informado" };

  // Quem não tem o módulo Estoque não lê o custo da peça do cadastro: o
  // número só existe depois de gravar, quando o banco calcula
  // (`custo_das_ordens`). Mostrar antes seria lucro com custo zero.
  if (custoPeca === null && novos.some((item) => item.tipo === "peca" && !ehPecaAvulsa(item))) {
    return { lucro: null, falta: "aparece-ao-salvar" };
  }

  return { lucro: arredondarCentavo(lucroExistentes.lucro + lucroNovos.lucro), falta: null };
}

import { supabase } from "./supabase";
import { buscarPorIdsEmBlocos, buscarTudoEmPaginas } from "./paginacao";
import { buscarDepositoPadraoId } from "./depositos";
import { ehErroDeRede, ehObjetoQueFaltaNoBanco, mensagemDeErro } from "./errors";
import { diaLocal, hojeLocal } from "./datas";
import { TaxasDoFaturamento } from "./taxasMaquininha";
import type { AcertoDaCorrecao, ItemDaTroca } from "@/schemas/trocaFaturada";
import { formatarMoeda, paraCentavos, somar } from "@/schemas/dinheiro";
import { formaECartao } from "@/schemas/taxaMaquininha";
import { idsDeFuncionarios, nomearFuncionarios } from "@/schemas/ordemServico";
import {
  baixaEstoqueAoLancarItem,
  contaNosNumeros,
  STATUS_DE_ORCAMENTO,
} from "@/schemas/orcamento";
import type { MotivoRecusa } from "@/schemas/orcamento";
import type { OrigemCliente } from "@/schemas/origemCliente";
import { ehBloqueioDoBanco, problemaDoMotivoDaLiberacao, type IdBloqueio } from "@/schemas/conferencia";
import { FORMA_PAGAMENTO_LABEL, nomeDocumento, totalOrdem } from "@/types/os";
import { pecasDoOrcamento } from "@/schemas/vendaBalcao";
import type {
  ItemOS,
  ItemParaComissao,
  LiberacaoDaOrdem,
  OrdemParaComissao,
  StatusOS,
  TipoOrdem,
  NovaOrdemServico,
  NovoItemOS,
  OrdemServico,
  PatchItemOS,
  PatchOrdemServico,
  TrocaDeOsFaturada,
} from "@/types/os";

export interface PagamentoOrdem {
  formaPagamento: string;
  valor: number;
  /**
   * As parcelas desta linha na maquininha (#387, pra achar a taxa). Sem ele,
   * o cartão de crédito usa as `parcelas` do faturamento, e o resto, 1.
   */
  parcelas?: number;
  /**
   * O cobrado que a tela mostrou nesta linha, com os juros. NÃO vai pro banco,
   * que faz a conta dele: serve só pra avisar se os dois saíram diferentes.
   */
  cobradoNaTela?: number;
}

/** O que o faturamento devolve além de ter dado certo. */
export interface ResultadoFaturamento {
  /**
   * A venda foi faturada, mas há algo pra pessoa conferir: hoje, só o valor
   * gravado diferente do que a tela mostrou (os juros mudaram com a janela
   * aberta). A frase já vem pronta pra mostrar; `null` quando deu tudo certo.
   * (O nome é de quando o aviso era a taxa da maquininha não guardada, #387.)
   */
  avisoTaxa: string | null;
}

// Os nomes de vendedor e técnico NÃO vêm mais por join embutido aqui.
// Desde a migration 0056 (TR-04.3), `funcionarios` só responde a quem tem o
// módulo — e um join embutido devolveria `null` calado pro balconista,
// apagando o "técnico: Fulano" da OS e do documento de garantia dele. Os
// nomes passam a vir da view `funcionarios_publico`, numa consulta à parte
// que é costurada em `nomearFuncionarios()` logo abaixo.
const SELECT_ORDEM =
  "*, cliente:clientes_janela(nome), veiculo:veiculos_janela(placa, marca, modelo, cor, tipo), " +
  "criado_por:operadores!ordens_servico_criado_por_id_fkey(nome), " +
  "atualizado_por:operadores!ordens_servico_atualizado_por_id_fkey(nome), " +
  "itens:ordens_servico_itens(*)";

export async function listarOrdens(lojaId: string): Promise<OrdemServico[]> {
  // Por páginas: o Supabase corta em 1.000 linhas. `id` desempata aberturas iguais.
  const dados = await buscarTudoEmPaginas((de, ate) =>
    supabase
      .from("ordens_servico")
      .select(SELECT_ORDEM)
      .eq("loja_id", lojaId)
      .order("data_abertura", { ascending: false })
      .order("id", { ascending: false })
      .range(de, ate),
  );
  const ordens = dados as unknown as OrdemServico[];
  return completarOrdens(ordens);
}

/** A linha da janela `ordens_servico_comissoes` (migration 0075, #367). */
interface LinhaOrdemParaComissao {
  id: string;
  numero: number | null;
  tipo?: TipoOrdem;
  status: StatusOS;
  data_abertura: string;
  data_fechamento: string | null;
  vendedor_id: string | null;
  cliente_nome: string | null;
  itens: ItemParaComissao[] | null;
}

/** Monta o formato que a conta de comissões usa (`cliente: { nome }`) a partir da janela. */
export function ordemParaComissaoDaJanela(linha: LinhaOrdemParaComissao): OrdemParaComissao {
  return {
    id: linha.id,
    numero: linha.numero,
    ...(linha.tipo ? { tipo: linha.tipo } : {}),
    status: linha.status,
    data_abertura: linha.data_abertura,
    data_fechamento: linha.data_fechamento,
    vendedor_id: linha.vendedor_id,
    ...(linha.cliente_nome != null ? { cliente: { nome: linha.cliente_nome } } : {}),
    itens: linha.itens ?? [],
  };
}

/**
 * As OS faturadas da loja pra aba Comissões, pela janela `ordens_servico_comissoes`:
 * quem tem só o módulo Funcionários não lê a tabela de OS, e a janela traz
 * só o que a conta usa (vendedor, técnico e itens crus, sem veículo nem
 * descrição). A conta em `schemas/comissoes.ts` não muda.
 */
export async function listarOrdensParaComissoes(lojaId: string): Promise<OrdemParaComissao[]> {
  const dados = await buscarTudoEmPaginas((de, ate) =>
    supabase
      .from("ordens_servico_comissoes")
      .select(
        "id, numero, tipo, status, data_abertura, data_fechamento, vendedor_id, cliente_nome, itens",
      )
      .eq("loja_id", lojaId)
      .order("data_abertura", { ascending: false })
      .order("id", { ascending: false })
      .range(de, ate),
  );
  return (dados as unknown as LinhaOrdemParaComissao[]).map(ordemParaComissaoDaJanela);
}

/**
 * Só os orçamentos (abertos e recusados) da loja, filtrados no banco. A tela de
 * Orçamentos não precisa da loja inteira: `listarOrdens` trazia todas as OS com
 * itens a cada abertura e a cada aprovação.
 */
export async function listarOrcamentos(lojaId: string): Promise<OrdemServico[]> {
  const dados = await buscarTudoEmPaginas((de, ate) =>
    supabase
      .from("ordens_servico")
      .select(SELECT_ORDEM)
      .eq("loja_id", lojaId)
      .in("status", [...STATUS_DE_ORCAMENTO])
      .order("data_abertura", { ascending: false })
      .order("id", { ascending: false })
      .range(de, ate),
  );
  const ordens = dados as unknown as OrdemServico[];
  return completarOrdens(ordens);
}

export type OrdemParaKmDoVeiculo = Pick<
  OrdemServico,
  "id" | "veiculo_id" | "km_entrada" | "data_abertura" | "status"
>;

/**
 * As passagens de um veículo, só com o que o aviso de KM precisa (sem itens,
 * sem join). O formulário busca isto quando o veículo é escolhido, em vez de
 * receber a loja inteira.
 */
export async function listarOrdensDoVeiculo(veiculoId: string): Promise<OrdemParaKmDoVeiculo[]> {
  const dados = await buscarTudoEmPaginas((de, ate) =>
    supabase
      .from("ordens_servico")
      .select("id, veiculo_id, km_entrada, data_abertura, status")
      .eq("veiculo_id", veiculoId)
      .order("data_abertura", { ascending: false })
      .order("id", { ascending: false })
      .range(de, ate),
  );
  return dados as unknown as OrdemParaKmDoVeiculo[];
}

// O que a consulta da OS não traz sozinha: os nomes e o custo da peça avulsa.
async function completarOrdens(ordens: OrdemServico[]): Promise<OrdemServico[]> {
  const [nomes, comCusto] = await Promise.all([
    buscarNomesDeFuncionarios(ordens),
    completarCustos(ordens),
  ]);
  return nomearFuncionarios(comCusto, nomes);
}

// Desde a 0117 (#1327) o custo da peça avulsa não vem na linha do item: vem de
// `custo_dos_itens`, que só responde a quem tem "Ver custo e lucro". Sem a
// função (banco antes da 0116) vale o da linha; sem a permissão o custo fica
// vazio, que a conta lê como "não informado", nunca como zero.
async function completarCustos(ordens: OrdemServico[]): Promise<OrdemServico[]> {
  const falta = (item: ItemOS) =>
    item.tipo === "peca" && !item.peca_id && item.custo_unitario == null;
  const ids = ordens.filter((o) => o.itens?.some(falta)).map((o) => o.id);
  if (ids.length === 0) return ordens;

  const custos = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await supabase.rpc("custo_dos_itens", {
      p_ordens: ids.slice(i, i + 500),
    });
    if (error) {
      if (ehObjetoQueFaltaNoBanco(error) || (error as { code?: string }).code === "42501") {
        return ordens;
      }
      throw error;
    }
    for (const linha of (data ?? []) as { item_id: string; custo_unitario: number | string }[]) {
      custos.set(linha.item_id, Number(linha.custo_unitario));
    }
  }
  return ordens.map((ordem) => ({
    ...ordem,
    itens: ordem.itens?.map((item) =>
      custos.has(item.id) ? { ...item, custo_unitario: custos.get(item.id) } : item,
    ),
  }));
}

// Busca o nome de cada funcionário citado nestas ordens, e só deles. Devolve
// um mapa vazio quando não há ninguém a procurar, pra não gastar uma consulta
// numa loja que ainda não preenche técnico nem vendedor.
async function buscarNomesDeFuncionarios(
  ordens: OrdemServico[],
): Promise<Map<string, string>> {
  const ids = idsDeFuncionarios(ordens);
  if (ids.length === 0) return new Map();

  // Em blocos e por páginas (#498): uma loja grande cita centenas.
  const data = await buscarPorIdsEmBlocos(ids, (bloco, de, ate) =>
    supabase
      .from("funcionarios_publico")
      .select("id, nome")
      .in("id", bloco)
      .order("id")
      .range(de, ate),
  );
  return new Map((data as { id: string; nome: string }[]).map((f) => [f.id, f.nome]));
}

// Grava os itens e, se `baixarEstoque`, lança a saída das peças. Orçamento
// não baixa (#379): a peça só sai da prateleira na aprovação, que é a função
// `aprovar_orcamento` do banco (migration 0071, ver `aprovarOrcamento`).
async function inserirItens(
  ordemId: string,
  referencia: string,
  itens: NovoItemOS[],
  lojaId: string,
  baixarEstoque: boolean,
): Promise<void> {
  if (itens.length === 0) return;

  const { error: erroItens } = await supabase.from("ordens_servico_itens").insert(
    itens.map((item) => ({ ...item, ordem_servico_id: ordemId })),
  );
  if (erroItens) throw erroItens;

  if (baixarEstoque) await baixarEstoqueDasPecas(itens, referencia, lojaId);
}

// A saída de estoque das peças de uma ordem. Item de serviço e peça digitada
// à mão (sem cadastro) não mexem no estoque.
async function baixarEstoqueDasPecas(
  itens: Pick<NovoItemOS, "tipo" | "peca_id" | "quantidade">[],
  referencia: string,
  lojaId: string,
): Promise<void> {
  const itensPeca = itens.filter((item) => item.tipo === "peca" && item.peca_id);
  if (itensPeca.length > 0) {
    const depositoId = await buscarDepositoPadraoId(lojaId);
    const { error: erroEstoque } = await supabase.from("estoque_movimentos").insert(
      itensPeca.map((item) => ({
        peca_id: item.peca_id,
        deposito_id: depositoId,
        tipo: "saida" as const,
        quantidade: item.quantidade,
        motivo: "uso_em_os" as const,
        referencia,
        loja_id: lojaId,
      })),
    );
    if (erroEstoque) throw erroEstoque;
  }
}

export async function criarOrdem(
  ordem: NovaOrdemServico,
  itens: NovoItemOS[],
  operadorId: string,
  lojaId: string,
): Promise<OrdemServico> {
  const { data: ordemCriada, error: erroOrdem } = await supabase
    .from("ordens_servico")
    .insert({
      ...ordem,
      criado_por_id: operadorId,
      atualizado_por_id: operadorId,
      loja_id: lojaId,
    })
    .select()
    .single();

  if (erroOrdem) throw erroOrdem;

  const criada = ordemCriada as OrdemServico;
  await inserirItens(
    criada.id,
    nomeDocumento(criada),
    itens,
    lojaId,
    baixaEstoqueAoLancarItem(criada.status),
  );

  return criada;
}

/**
 * Cria um orçamento (#379): uma ordem com status "orcamento", sem número de
 * OS (o banco dá o número do orçamento) e SEM baixar estoque. Se os itens
 * não gravam, o orçamento é apagado — não há estoque a desfazer, então
 * tentar de novo é seguro.
 *
 * `dados` é o mesmo da OS, sem `status`; o `tipo` só vem do orçamento do
 * balcão (`criarOrcamentoBalcao`, #888). `validade` é dia de calendário
 * ("AAAA-MM-DD"); o padrão é `validadePadrao()` de `src/schemas/orcamento.ts`.
 */
export async function criarOrcamento(
  dados: Omit<NovaOrdemServico, "status">,
  itens: NovoItemOS[],
  validade: string,
  operadorId: string,
  lojaId: string,
): Promise<OrdemServico> {
  const { data, error } = await supabase
    .from("ordens_servico")
    .insert({
      ...dados,
      status: "orcamento",
      validade,
      criado_por_id: operadorId,
      atualizado_por_id: operadorId,
      loja_id: lojaId,
    })
    .select()
    .single();
  if (error) throw error;
  const orcamento = data as OrdemServico;

  try {
    await inserirItens(orcamento.id, nomeDocumento(orcamento), itens, lojaId, false);
  } catch (erroItens) {
    const { error: erroDesfazer } = await supabase
      .from("ordens_servico")
      .delete()
      .eq("id", orcamento.id);
    if (erroDesfazer) console.error("Não deu pra desfazer o orçamento pela metade:", erroDesfazer);
    throw erroItens;
  }

  return orcamento;
}

const MENSAGEM_JA_RESPONDIDO =
  "Este orçamento já foi aprovado ou recusado (talvez em outro computador). Atualize a lista.";

/**
 * A OS foi aprovada (e já tem número), mas a baixa das peças não entrou. Desde
 * a #706 a aprovação e a baixa são uma transação só no banco, então
 * `aprovarOrcamento` não lança mais este erro quando a baixa falha (a
 * aprovação também não entra). A classe continua porque a tela a testa com
 * `instanceof` e o `PecaNaoLigadaNaAprovacaoError` herda dela: a reação certa
 * é NÃO aprovar de novo (nem dá: já não é orçamento).
 */
export class AprovadoSemEstoqueError extends Error {
  constructor(
    readonly ordem: OrdemServico,
    motivo: string,
  ) {
    super(
      `A ${nomeDocumento(ordem)} foi aprovada, mas a baixa das peças no estoque não entrou: ` +
        `${motivo}. Confira o estoque em Movimentações e lance a saída à mão.`,
    );
    this.name = "AprovadoSemEstoqueError";
  }
}

/**
 * A aprovação entrou e o estoque das peças ligadas baixou, mas alguma peça
 * avulsa não foi ligada ao cadastro (#655): ela ficou como peça digitada,
 * sem baixa. É um `AprovadoSemEstoqueError` pra tela tratar igual (a OS já
 * nasceu, não tentar de novo); só a mensagem muda.
 */
export class PecaNaoLigadaNaAprovacaoError extends AprovadoSemEstoqueError {
  constructor(ordem: OrdemServico, descricoes: string[]) {
    super(ordem, "");
    const lista = descricoes.map((d) => `"${d}"`).join(", ");
    this.message =
      descricoes.length === 1
        ? `A ${nomeDocumento(ordem)} foi aprovada, mas a peça ${lista} não foi ligada ao cadastro: ` +
          "ficou como peça digitada, sem baixa no estoque. As outras peças foram baixadas. " +
          "Se ela saiu do estoque, lance a saída à mão em Movimentações."
        : `A ${nomeDocumento(ordem)} foi aprovada, mas as peças ${lista} não foram ligadas ao cadastro: ` +
          "ficaram como peças digitadas, sem baixa no estoque. As outras peças foram baixadas. " +
          "Se elas saíram do estoque, lance a saída à mão em Movimentações.";
    this.name = "PecaNaoLigadaNaAprovacaoError";
  }
}

/**
 * O cliente aprovou o orçamento (#379): vira OS "em andamento", ganha o
 * próximo número de OS (o gatilho da migration 0065 dá) e as peças saem do
 * estoque — o ÚNICO lugar em que um orçamento baixa estoque.
 *
 * É UMA chamada ao banco (`aprovar_orcamento`, migration 0071, #706): ela
 * trava a linha da OS, confere que ainda é orçamento, aprova, grava os
 * vínculos e baixa as peças, tudo na mesma transação. Dois computadores
 * aprovando juntos: o segundo espera a trava, vê que já não é orçamento e
 * recebe o aviso, sem baixar nada. Item que outro computador acrescenta no
 * instante da aprovação entra na baixa ou espera a trava e baixa por conta
 * própria (já como OS): não escapa do estoque. As peças baixadas são as que
 * estão no banco nessa hora, não as que a tela tinha.
 *
 * Se a baixa falha (ex.: sem depósito ativo), a aprovação também não entra:
 * a OS continua orçamento e é só tentar de novo. O erro diz isso com todas as
 * letras, pra ninguém achar que a OS nasceu. Por isso o
 * `AprovadoSemEstoqueError` não é mais lançado daqui.
 *
 * `vinculos` (#655): as peças avulsas que ganham cadastro na aprovação
 * (caminhos "existente" e "cadastrar", ver `vinculosDaAprovacao`). O banco
 * grava o `peca_id` delas DEPOIS de a aprovação pegar a linha e ANTES da
 * baixa. Se um vínculo falha, a OS já existe: o item fica avulso (sem baixa,
 * coerente), a baixa das outras continua e o banco devolve a lista dos "não
 * ligados", que vira o `PecaNaoLigadaNaAprovacaoError` abaixo. As "sem
 * cadastro" ficam de fora e não baixam.
 */
export async function aprovarOrcamento(
  orcamento: Pick<OrdemServico, "id">,
  aprovadoPor: string,
  operadorId: string,
  vinculos: { itemId: string; pecaId: string }[] = [],
): Promise<OrdemServico> {
  const { data, error } = await supabase.rpc("aprovar_orcamento", {
    p_ordem: orcamento.id,
    // O trim daqui, e não o do banco: o `trim()` do Postgres só tira espaço,
    // não tab nem quebra de linha.
    p_aprovado_por: aprovadoPor.trim(),
    p_operador: operadorId,
    p_vinculos: vinculos.map((v) => ({ item_id: v.itemId, peca_id: v.pecaId })),
  });
  if (error) {
    // Só erro que veio do Postgres (tem `code`) garante que a transação
    // desfez tudo. Sem código (rede caiu, tempo esgotado) a aprovação pode ter
    // entrado antes da resposta se perder: aí o erro sobe como veio.
    if (!error.code) throw error;
    throw new Error(`O orçamento não foi aprovado e continua orçamento: ${mensagemDeErro(error)}`);
  }
  // Null: já não era orçamento (outro computador respondeu antes). Nada mudou.
  if (!data) throw new Error(MENSAGEM_JA_RESPONDIDO);
  const resposta = data as {
    ordem: OrdemServico;
    nao_ligados?: { id: string; descricao: string }[];
  };

  const naoLigados = resposta.nao_ligados ?? [];
  if (naoLigados.length > 0) {
    throw new PecaNaoLigadaNaAprovacaoError(
      resposta.ordem,
      naoLigados.map((item) => item.descricao),
    );
  }

  return resposta.ordem;
}

/**
 * A peça avulsa ganhou cadastro depois da aprovação (#655) — o caminho da
 * nota: a NFC-e precisa do NCM, e a tela cadastra a peça ali. O item passa a
 * apontar pra peça e, se a ordem já é OS, baixa o estoque dele. Em orçamento
 * só vincula: a aprovação é que baixa.
 *
 * Uma chamada só (`cadastrar_peca_do_item`, migration 0079, #803): o banco
 * trava a OS, liga, decide a baixa pela situação da ordem NO BANCO (não a da
 * tela) e baixa a quantidade gravada, tudo numa transação. Assim, aprovar o
 * orçamento em outro computador no mesmo instante não deixa a peça sem
 * baixa. Se a baixa falha (sem depósito ativo), a peça também não fica ligada.
 *
 * Só pega o item se ele ainda for avulso: chamado duas vezes (clique duplo,
 * outro computador), a segunda não troca a peça nem baixa de novo.
 *
 * @returns se o item foi vinculado agora (false: já tinha peça, ou sumiu)
 */
export async function cadastrarPecaDoItem(
  itemId: string,
  pecaId: string,
  operadorId: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("cadastrar_peca_do_item", {
    p_item: itemId,
    p_peca: pecaId,
    p_operador: operadorId,
  });
  if (error) throw error;
  return data === true;
}

/**
 * O cliente não quis (#379). Motivo é opcional (um clique). Como na
 * aprovação, só pega a linha se ela ainda for orçamento.
 */
export async function recusarOrcamento(
  id: string,
  motivo: MotivoRecusa | null,
  operadorId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("ordens_servico")
    .update({
      status: "recusado",
      motivo_recusa: motivo,
      recusado_em: new Date().toISOString(),
      atualizado_por_id: operadorId,
    })
    .eq("id", id)
    .eq("status", "orcamento")
    .select()
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(MENSAGEM_JA_RESPONDIDO);
}

/** O que voltou da reabertura: a OS, se "Já aprovar agora" deu certo, ou o erro da aprovação. */
export interface ResultadoDaReabertura {
  aprovada: OrdemServico | null;
  erroDaAprovacao: string | null;
}

/**
 * Reabre o orçamento recusado (#1181): volta pra orçamento aberto, com o mesmo
 * número, a validade nova e uma linha no histórico da OS. Uma chamada só
 * (`reabrir_orcamento`, migration 0091); erro dela sobe e nada muda.
 *
 * Com `aprovarAgora` ("Já aprovar agora"), chama em seguida a aprovação de
 * sempre (`aprovarOrcamento`). Se a aprovação falhar, o orçamento continua
 * reaberto (nada se perde) e o erro volta em `erroDaAprovacao` pra tela
 * mostrar. Peça que não ligou ao cadastro já nasce OS: devolve a OS e o aviso.
 *
 * `motivo` é o texto do histórico, já com a recusa antiga (`textoDaReabertura`).
 */
export async function reabrirOrcamento(
  orcamento: Pick<OrdemServico, "id">,
  motivo: string,
  validade: string,
  operadorId: string,
  aprovarAgora?: { aprovadoPor: string },
): Promise<ResultadoDaReabertura> {
  const { error } = await supabase.rpc("reabrir_orcamento", {
    p_ordem: orcamento.id,
    p_motivo: motivo.trim(),
    p_validade: validade,
    p_operador: operadorId,
  });
  if (error) throw error;
  if (!aprovarAgora) return { aprovada: null, erroDaAprovacao: null };
  try {
    const aprovada = await aprovarOrcamento(orcamento, aprovarAgora.aprovadoPor, operadorId);
    return { aprovada, erroDaAprovacao: null };
  } catch (err) {
    if (err instanceof AprovadoSemEstoqueError) return { aprovada: err.ordem, erroDaAprovacao: err.message };
    // Sem resposta do banco, a aprovação pode ter entrado (ver aprovarOrcamento):
    // não dá pra dizer que não aprovou.
    if (ehErroDeRede(err)) {
      return {
        aprovada: null,
        erroDaAprovacao:
          "A conexão caiu durante a aprovação: confira na lista de OS se ela entrou antes de aprovar de novo.",
      };
    }
    return { aprovada: null, erroDaAprovacao: mensagemDeErro(err) };
  }
}

export async function atualizarOrdem(
  id: string,
  patch: PatchOrdemServico,
  operadorId: string,
): Promise<void> {
  const { error } = await supabase
    .from("ordens_servico")
    .update({ ...patch, atualizado_por_id: operadorId })
    .eq("id", id);

  if (error) throw error;
}

// Só acrescenta itens novos numa OS (ou orçamento) já existente — corrigir
// um item já salvo é outro caminho, `editarItemOrdem()` logo abaixo. Em
// orçamento não baixa estoque; quem decide é o status no banco, dentro da
// função `adicionar_itens_ordem` (migration 0071, #706): ela trava a linha da
// OS, grava os itens, baixa as peças se já for OS e marca quem mexeu, tudo
// numa transação. Assim, aprovar em outro computador no mesmo instante não
// deixa item sem baixa. A loja do estoque é a da própria ordem, no banco.
// OS já faturada o banco recusa (outro computador pode ter faturado com a
// tela aberta aqui).
export async function adicionarItensOrdem(
  ordemId: string,
  itens: NovoItemOS[],
  operadorId: string,
): Promise<void> {
  if (itens.length === 0) {
    await atualizarOrdem(ordemId, {}, operadorId);
    return;
  }
  const { error } = await supabase.rpc("adicionar_itens_ordem", {
    p_ordem: ordemId,
    p_itens: itens,
    p_operador: operadorId,
  });
  if (error) throw error;
}

// Corrige um item já lançado numa OS (preço digitado errado, quantidade
// trocada, peça errada). Só faz sentido enquanto a OS ainda não foi
// faturada: depois do faturamento o pagamento já entrou no Caixa com o total
// antigo, e mexer no item deixaria os dois discordando — quem chama precisa
// garantir isso antes (a tela já esconde o botão), e o banco recusa se outro
// computador faturou com a tela aberta aqui.
//
// Uma chamada só (`editar_item_ordem`, migration 0071, #706): o banco trava a
// OS, relê o item (o original é o do banco, não o da tela), grava e lança só a
// DIFERENÇA de estoque (mudou a quantidade, trocou a peça, virou serviço, ou o
// contrário; some sozinha quando só o preço muda). Em orçamento (#379) nada de
// estoque: a aprovação baixa o que estiver gravado nessa hora. Se o estoque
// falha, a correção do item também não grava. `itemOriginal.id` é o que vale;
// a loja do estoque é a da própria ordem, no banco.
export async function editarItemOrdem(
  itemOriginal: ItemOS,
  patch: PatchItemOS,
  operadorId: string,
): Promise<void> {
  const { error } = await supabase.rpc("editar_item_ordem", {
    p_item: itemOriginal.id,
    p_patch: patch,
    p_operador: operadorId,
  });
  if (error) throw error;
  // Depois da 0117 custo vazio quer dizer "não mexa": apagar o que se via é um
  // pedido à parte. Sem a função (banco antigo), o vazio acima já apagou.
  if (patch.custo_unitario === null && itemOriginal.custo_unitario != null) {
    const limpeza = await supabase.rpc("limpar_custo_do_item", { p_item: itemOriginal.id });
    if (limpeza.error && !ehObjetoQueFaltaNoBanco(limpeza.error)) throw limpeza.error;
  }
}

// Trocar peça ou serviço de uma OS JÁ FATURADA, com o total igual (#1145).
// É o único caminho pra mexer nos itens depois de faturar: `editarItemOrdem`
// e `adicionarItensOrdem` continuam recusando. Uma chamada só
// (`trocar_itens_os_faturada`, migration 0087): o banco trava a OS, confere
// que quem chama é gerente (admin da loja), que não há nota fiscal, que o
// caixa do dia da fatura está aberto e que o total é o mesmo; troca os itens,
// acerta o estoque pela diferença de cada peça e grava o histórico. Caixa e
// contas a receber não mudam. `itens` é a lista FINAL da OS.
//
// O dia da fatura vai daqui porque o banco não sabe o fuso da loja (o mesmo
// motivo do fechamento de caixa, 0058).
export async function trocarItensOsFaturada(
  ordem: OrdemServico,
  itens: ItemDaTroca[],
  motivo: string,
  aceitaEstoqueNegativo: boolean,
  operadorId: string,
): Promise<void> {
  if (ordem.status !== "faturada" || !ordem.data_fechamento) {
    throw new Error("Esta OS ainda não foi faturada: corrija os itens direto na OS.");
  }
  const { error } = await supabase.rpc("trocar_itens_os_faturada", {
    p_ordem: ordem.id,
    p_itens: itens.map((item) => ({
      ...(item.id ? { id: item.id } : {}),
      tipo: item.tipo,
      peca_id: item.peca_id,
      servico_id: item.servico_id,
      tecnico_id: item.tecnico_id,
      descricao: item.descricao.trim(),
      quantidade: item.quantidade,
      preco_unitario: item.preco_unitario,
      desconto: item.desconto,
      custo_unitario: item.custo_unitario ?? null,
    })),
    p_motivo: motivo.trim(),
    p_dia_da_fatura: diaLocal(ordem.data_fechamento),
    p_aceita_estoque_negativo: aceitaEstoqueNegativo,
    p_operador: operadorId,
  });
  if (error) {
    if ((error as { code?: string }).code === "SKNEG") throw new EstoqueNegativoNaTrocaError(error.message);
    throw error;
  }
}

/**
 * O banco viu que a troca deixaria peça com estoque negativo e a pessoa não
 * tinha confirmado (o saldo da tela estava velho). A janela mostra o aviso e
 * pede a confirmação.
 */
export class EstoqueNegativoNaTrocaError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "EstoqueNegativoNaTrocaError";
  }
}

/**
 * O que a janela "Corrigir a OS" precisa saber antes de abrir o 2º passo
 * (#1182). Só pra avisar e escolher as opções: o banco decide tudo de novo,
 * com a OS travada.
 */
export interface SituacaoDaCorrecao {
  /** A conta a receber do FATURAMENTO desta OS, se ainda não foi recebida. */
  contaDoFaturamentoEmAberto: { id: string; valor: number } | null;
  /** O caixa de hoje já foi fechado: a correção não pode lançar nele. */
  caixaDeHojeFechado: boolean;
  /** Já foi registrado pagamento de comissão num período que pega o dia da fatura. */
  comissaoDoPeriodoPaga: boolean;
  /**
   * O que ainda falta receber de correções ANTERIORES desta OS ("fica a
   * receber"): quando o total desce, é abatido antes de devolver dinheiro.
   */
  aReceberDeCorrecoes: number;
}

export async function buscarSituacaoDaCorrecao(
  ordem: OrdemServico,
  hoje: string,
): Promise<SituacaoDaCorrecao> {
  const diaDaFatura = ordem.data_fechamento ? diaLocal(ordem.data_fechamento) : null;
  const [conta, correcoes, fechamento, comissao] = await Promise.all([
    supabase
      .from("contas_receber")
      .select("id, valor")
      .eq("ordem_servico_id", ordem.id)
      .eq("origem", "faturamento")
      .eq("status", "pendente")
      .maybeSingle(),
    supabase
      .from("contas_receber")
      .select("valor")
      .eq("ordem_servico_id", ordem.id)
      .eq("origem", "correcao")
      .eq("status", "pendente"),
    supabase
      .from("fechamentos_caixa")
      .select("id")
      .eq("loja_id", ordem.loja_id)
      .eq("data", hoje)
      .maybeSingle(),
    diaDaFatura
      ? supabase
          .from("comissoes_fechamentos")
          .select("id")
          .eq("loja_id", ordem.loja_id)
          .lte("periodo_inicio", diaDaFatura)
          .gte("periodo_fim", diaDaFatura)
          .limit(1)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (conta.error) throw conta.error;
  if (correcoes.error) throw correcoes.error;
  if (fechamento.error) throw fechamento.error;
  if (comissao.error) throw comissao.error;
  const linhaConta = conta.data as { id: string; valor: number | string } | null;
  return {
    contaDoFaturamentoEmAberto: linhaConta ? { id: linhaConta.id, valor: Number(linhaConta.valor) } : null,
    caixaDeHojeFechado: fechamento.data !== null,
    comissaoDoPeriodoPaga: (comissao.data ?? []).length > 0,
    aReceberDeCorrecoes: somar(((correcoes.data ?? []) as { valor: number | string }[]).map((c) => Number(c.valor))),
  };
}

export interface CorrecaoDaOrdem {
  ordem: OrdemServico;
  /** A lista FINAL de itens da OS. */
  itens: ItemDaTroca[];
  motivo: string;
  /** O total que a janela mostrou como faturado: se o banco tiver outro, a OS mudou. */
  totalFaturado: number;
  /** Nulo quando o total não muda. */
  acerto: AcertoDaCorrecao | null;
  /** A chave da forma de pagamento (pago agora e devolvido). */
  formaPagamento: string | null;
  /** "YYYY-MM-DD" (fica a receber). */
  vencimento: string | null;
  /** O dia de hoje no relógio da loja: o Caixa em que a diferença entra. */
  hoje: string;
  /** Uma por janela aberta: a mesma chamada 2 vezes não lança 2 vezes. */
  chave: string;
  aceitaEstoqueNegativo: boolean;
  operadorId: string;
}

// Corrigir uma OS (ou venda) JÁ FATURADA: peça, serviço e valor (#1182). Uma
// chamada só (`corrigir_os_faturada`, migration 0092), tudo ou nada: o banco
// trava a OS, confere gerente, nota, o caixa de HOJE, o total faturado e o
// acerto que vale pro caso; troca os itens, acerta o estoque, lança a
// diferença (Caixa de hoje ou conta a receber) e grava o histórico. Com o
// total igual também passa por aqui (acerto nulo): o caixa do dia da fatura
// fechado não trava mais. A `trocarItensOsFaturada` (0087) fica pra versão
// antiga do programa.
//
// A diferença "paga agora" no cartão ganha a taxa da maquininha e as datas
// do "Cartão a receber", exatamente como no faturamento (#1195, decisão 1;
// #387): depois da correção, pendurada na Entrada que ela lançou. A taxa é
// informação: se falhar, a correção continua feita e volta `avisoTaxa`.
export async function corrigirOrdemFaturada(c: CorrecaoDaOrdem): Promise<{ avisoTaxa: string | null }> {
  if (c.ordem.status !== "faturada") {
    throw new Error("Esta OS ainda não foi faturada: corrija os itens direto na OS.");
  }
  const { data: linhaId, error } = await supabase.rpc("corrigir_os_faturada", {
    p_ordem: c.ordem.id,
    p_itens: c.itens.map((item) => ({
      ...(item.id ? { id: item.id } : {}),
      tipo: item.tipo,
      peca_id: item.peca_id,
      servico_id: item.servico_id,
      tecnico_id: item.tecnico_id,
      descricao: item.descricao.trim(),
      quantidade: item.quantidade,
      preco_unitario: item.preco_unitario,
      desconto: item.desconto,
      custo_unitario: item.custo_unitario ?? null,
    })),
    p_motivo: c.motivo.trim(),
    p_hoje: c.hoje,
    // Sem arredondar: o banco compara com a folga de meio centavo (0086).
    p_total_faturado: c.totalFaturado,
    p_acerto: c.acerto,
    p_forma_pagamento: c.formaPagamento,
    p_vencimento: c.vencimento,
    p_chave: c.chave,
    p_aceita_estoque_negativo: c.aceitaEstoqueNegativo,
    p_operador: c.operadorId,
  });
  if (error) {
    const codigo = (error as { code?: string }).code;
    if (codigo === "SKNEG") throw new EstoqueNegativoNaTrocaError(error.message);
    if (codigo === "SKNOT") throw new NotaEmitidaNaCorrecaoError(error.message);
    if (codigo === "SKCXH") throw new CaixaDeHojeFechadoError(error.message);
    if (codigo === "SKMUD") throw new CorrecaoMudouError(error.message);
    throw error;
  }

  if (c.acerto !== "pago_agora" || !c.formaPagamento || !formaECartao(c.formaPagamento)) {
    return { avisoTaxa: null };
  }
  const taxas = new TaxasDoFaturamento(c.ordem.loja_id, "A OS foi corrigida");
  try {
    // A Entrada que a correção lançou, e o valor DELA (não refeito pelos
    // totais: o banco arredonda a diferença uma vez só, e a taxa tem que
    // bater com o lançamento, senão `registrar_taxa_do_cartao` recusa).
    const { data: linha, error: erroLinha } = await supabase
      .from("ordens_servico_trocas")
      .select("caixa_movimento_id")
      .eq("id", linhaId as string)
      .maybeSingle();
    if (erroLinha) throw erroLinha;
    const movimentoId = (linha as { caixa_movimento_id: string | null } | null)?.caixa_movimento_id;
    if (!movimentoId) throw new Error("o lançamento da diferença não foi encontrado");
    const { data: movimento, error: erroMovimento } = await supabase
      .from("caixa_movimentos")
      .select("valor")
      .eq("id", movimentoId)
      .maybeSingle();
    if (erroMovimento) throw erroMovimento;
    if (!movimento) throw new Error("o lançamento da diferença não foi encontrado");
    const valor = Number((movimento as { valor: number | string }).valor);
    // A janela não pergunta parcelas: a diferença no crédito é à vista (1x).
    await taxas.gravar(movimentoId, { formaPagamento: c.formaPagamento, valor }, 1);
  } catch (erro) {
    taxas.anotar(erro);
  }
  return { avisoTaxa: taxas.aviso() };
}

/** A OS tem nota fiscal emitida (#1182): a janela leva ao "Cancelar nota". */
export class NotaEmitidaNaCorrecaoError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "NotaEmitidaNaCorrecaoError";
  }
}

/** O caixa de hoje foi fechado (#1182): desfazer o fechamento de hoje antes. */
export class CaixaDeHojeFechadoError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "CaixaDeHojeFechadoError";
  }
}

/**
 * A OS ou a conta dela mudou em outro computador (#1182): o total faturado ou
 * o acerto escolhido não valem mais. A janela pede pra atualizar.
 */
export class CorrecaoMudouError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "CorrecaoMudouError";
  }
}

/**
 * O histórico da OS (#1145, #1181, #1182): trocas depois de faturada, reaberturas de
 * orçamento e correções de valor, da mais nova pra mais velha.
 */
export async function listarTrocasDaOrdem(ordemId: string): Promise<TrocaDeOsFaturada[]> {
  const { data, error } = await supabase
    .from("ordens_servico_trocas")
    .select("id, tipo, operador_nome, motivo, itens_antes, itens_depois, total, total_antes, total_depois, acerto, criado_em")
    .eq("ordem_servico_id", ordemId)
    .order("criado_em", { ascending: false });
  if (error) throw error;
  return (data ?? []) as TrocaDeOsFaturada[];
}

/**
 * A venda de balcão foi gravada (e já baixou o estoque), mas o pagamento não
 * entrou. É um erro à parte porque pede uma reação diferente de qualquer
 * outro: NÃO registrar a venda de novo — isso baixaria o estoque duas vezes.
 * O certo é faturar a que já existe, pela lista de vendas.
 */
export class VendaSemFaturamentoError extends Error {
  constructor(
    readonly ordem: OrdemServico,
    motivo: string,
  ) {
    super(
      `A ${nomeDocumento(ordem)} foi registrada e já baixou o estoque, mas o ` +
        `pagamento não foi lançado: ${motivo}. Ela está em "Vendas de balcão" com o botão ` +
        `Faturar — fature por lá, não registre a venda de novo.`,
    );
    this.name = "VendaSemFaturamentoError";
  }
}

/**
 * "Virar venda" (#888): a conexão caiu durante a aprovação, e não dá pra
 * saber se ela entrou. Como o `VendaSemFaturamentoError`, pede pra NÃO virar
 * (nem refazer) a venda antes de conferir a lista.
 */
export class VirarVendaSemConfirmacaoError extends Error {
  constructor(readonly orcamento: OrdemServico) {
    super(
      `A conexão caiu e não deu pra saber se o ${nomeDocumento(orcamento)} virou venda. ` +
        `Confira em "Vendas de balcão": se a venda estiver lá, fature por lá. Não faça a venda ` +
        "de novo antes de conferir (o estoque baixaria duas vezes).",
    );
    this.name = "VirarVendaSemConfirmacaoError";
  }
}

/**
 * A OS foi mexida em outro computador entre a tela abrir e o "Confirmar" (#803):
 * o total que o banco tem não é o que a pessoa viu. Nada foi cobrado nem
 * lançado; a tela recarrega a OS e a pessoa confere o total novo.
 */
export class OrdemMudouError extends Error {
  constructor(readonly ordem: OrdemServico) {
    super(
      `A ${nomeDocumento(ordem)} mudou em outro computador (alguém acrescentou ou corrigiu ` +
        `um item). Nada foi cobrado: atualize a tela e fature de novo.`,
    );
    this.name = "OrdemMudouError";
  }
}

export interface DadosVendaBalcao {
  cliente_id: string;
  vendedor_id: string | null;
  /** "De onde veio" (#1021). Sem ela, grava nulo ("Não informado"). */
  origem?: OrigemCliente | null;
  origem_detalhe?: string | null;
}

export interface PagamentoDaVenda {
  pagamentos: PagamentoOrdem[];
  parcelas: number;
  previsaoRecebimento: string | null;
}

/**
 * Registra e fatura uma venda de balcão num passo só (item FN-09).
 *
 * Por baixo é uma ordem de serviço `tipo = 'venda_balcao'` que já nasce
 * concluída — e é por isso que estoque, caixa, contas a receber e nota fiscal
 * funcionam sem uma linha nova: são os mesmos `inserirItens` e
 * `faturarOrdem` da OS.
 *
 * O que muda é o cuidado com a falha pela metade, que aqui custaria mais que
 * numa OS: a venda é feita com o cliente no balcão, e o reflexo de quem vê
 * um erro é clicar de novo. Então:
 *   • falhou ANTES de o pagamento entrar (a venda ou os itens não gravaram) →
 *     a venda é desfeita inteira, e tentar de novo é seguro;
 *   • falhou NO pagamento → a venda fica, e o erro diz pra faturar a que já
 *     existe (`VendaSemFaturamentoError`), nunca pra registrar outra.
 */
export async function registrarVendaBalcao(
  venda: DadosVendaBalcao,
  itens: NovoItemOS[],
  pagamento: PagamentoDaVenda,
  operadorId: string,
  lojaId: string,
): Promise<{ ordem: OrdemServico } & ResultadoFaturamento> {
  if (itens.length === 0) throw new Error("A venda não tem nenhuma peça.");

  const { data, error } = await supabase
    .from("ordens_servico")
    .insert({
      cliente_id: venda.cliente_id,
      vendedor_id: venda.vendedor_id,
      origem: venda.origem ?? null,
      origem_detalhe: venda.origem_detalhe ?? null,
      veiculo_id: null,
      km_entrada: null,
      descricao_problema: null,
      tipo: "venda_balcao",
      status: "concluida",
      criado_por_id: operadorId,
      atualizado_por_id: operadorId,
      loja_id: lojaId,
    })
    .select()
    .single();
  if (error) throw error;
  const ordem = data as OrdemServico;

  try {
    await inserirItens(ordem.id, nomeDocumento(ordem), itens, lojaId, true);
  } catch (erroItens) {
    // Os itens entram antes da baixa de estoque (ver `inserirItens`), então
    // apagar a venda aqui leva os itens junto (cascata) e não deixa estoque
    // mexido. Se nem apagar der, o erro original é o que importa mostrar.
    const { error: erroDesfazer } = await supabase
      .from("ordens_servico")
      .delete()
      .eq("id", ordem.id);
    if (erroDesfazer) console.error("Não deu pra desfazer a venda pela metade:", erroDesfazer);
    throw erroItens;
  }

  let resultado: ResultadoFaturamento;
  try {
    resultado = await faturarOrdem(
      ordem,
      pagamento.pagamentos,
      pagamento.parcelas,
      pagamento.previsaoRecebimento,
      operadorId,
      // A ordem recém-criada não tem itens carregados: o total é o dos itens
      // que acabaram de entrar.
      totalOrdem(itens),
    );
  } catch (erroPagamento) {
    // Inclui OrdemMudouError: numa venda que acabou de nascer ninguém mais a
    // conhece, então é praticamente impossível; se vier, o aviso de "fature
    // pela lista" também é o certo.
    throw new VendaSemFaturamentoError(ordem, mensagemDeErro(erroPagamento));
  }

  return { ordem, avisoTaxa: resultado.avisoTaxa };
}

/**
 * O cliente do balcão perguntou o preço e não levou (#888): a venda fica
 * salva como orçamento. É o mesmo orçamento da OS (`criarOrcamento`): número
 * de orçamento próprio, sem baixar estoque e fora de todos os números. Só
 * nasce marcado como venda de balcão e sem veículo; o cliente é opcional (o
 * Consumidor, como na venda).
 */
export async function criarOrcamentoBalcao(
  venda: DadosVendaBalcao,
  itens: NovoItemOS[],
  validade: string,
  operadorId: string,
  lojaId: string,
): Promise<OrdemServico> {
  if (itens.length === 0) throw new Error("O orçamento não tem nenhuma peça.");
  return criarOrcamento(
    {
      cliente_id: venda.cliente_id,
      vendedor_id: venda.vendedor_id,
      origem: venda.origem ?? null,
      origem_detalhe: venda.origem_detalhe ?? null,
      veiculo_id: null,
      km_entrada: null,
      descricao_problema: null,
      tipo: "venda_balcao",
    },
    itens,
    validade,
    operadorId,
    lojaId,
  );
}

/**
 * Cliente, vendedor e origem do orçamento de balcão, só se a linha ainda é
 * orçamento (outro computador pode ter virado venda ou recusado).
 */
async function gravarCabecalhoDoBalcao(
  id: string,
  venda: DadosVendaBalcao,
  operadorId: string,
): Promise<void> {
  const { data: conferido, error } = await supabase
    .from("ordens_servico")
    .update({
      cliente_id: venda.cliente_id,
      vendedor_id: venda.vendedor_id,
      origem: venda.origem ?? null,
      origem_detalhe: venda.origem_detalhe ?? null,
      atualizado_por_id: operadorId,
    })
    .eq("id", id)
    .eq("status", "orcamento")
    .select();
  if (error) throw error;
  if (!conferido || (conferido as unknown[]).length === 0) throw new Error(MENSAGEM_JA_RESPONDIDO);
}

/**
 * Salva o orçamento de balcão aberto pra editar (#1321). `itens` vem da tela:
 * primeiro as peças gravadas, na ordem (`pecasDoOrcamento`), depois as novas.
 * Só a linha que mudou é regravada; as novas entram por último, numa chamada
 * só, então tentar de novo depois de um erro não duplica peça.
 */
export async function salvarOrcamentoBalcao(
  orcamento: OrdemServico,
  venda: DadosVendaBalcao,
  itens: NovoItemOS[],
  operadorId: string,
): Promise<void> {
  await gravarCabecalhoDoBalcao(orcamento.id, venda, operadorId);
  const gravadas = pecasDoOrcamento(orcamento.itens ?? []);
  for (const [i, gravada] of gravadas.entries()) {
    const item = itens[i];
    const mudou =
      item.quantidade !== gravada.quantidade ||
      item.preco_unitario !== gravada.preco_unitario ||
      item.desconto !== gravada.desconto ||
      (item.desconto_motivo ?? "") !== (item.desconto > 0 ? (gravada.desconto_motivo ?? "") : "");
    if (mudou) await editarItemOrdem(gravada, item, operadorId);
  }
  const novos = itens.slice(gravadas.length);
  if (novos.length > 0) await adicionarItensOrdem(orcamento.id, novos, operadorId);
}

/**
 * O cliente voltou e levou (#888): o orçamento do balcão vira a venda, na
 * mesma linha. Os passos:
 *   1. grava o cliente, o vendedor e a origem que a pessoa conferiu, só se
 *      a linha ainda é orçamento;
 *   2. aprova (`aprovarOrcamento`): ganha o número de venda e as peças saem
 *      do estoque, uma vez só — a função do banco trava a linha e, se ela já
 *      não é orçamento (clique duplo, outro computador), nada muda e o erro
 *      diz isso;
 *   3. conclui e fatura, como a venda de balcão de sempre.
 *
 * Falhou nos passos 1 ou 2: nada mudou, tentar de novo é seguro. Falhou no 3:
 * a venda já existe e já baixou o estoque, então o erro é o mesmo
 * `VendaSemFaturamentoError` da venda de balcão (fature pela lista, nunca
 * vire de novo). Os itens e o total são os do orçamento gravado: a tela não
 * muda peça nem preço aqui.
 */
export async function virarVendaDoOrcamento(
  orcamento: OrdemServico,
  venda: DadosVendaBalcao,
  pagamento: PagamentoDaVenda,
  operadorId: string,
): Promise<{ ordem: OrdemServico } & ResultadoFaturamento> {
  // A tela da venda só mostra (e só cobra) peça com cadastro. Um serviço ou
  // uma peça digitada no orçamento ficaria fora do pagamento: recusa antes de
  // mexer em qualquer coisa.
  const itens = orcamento.itens ?? [];
  if (itens.length === 0 || itens.some((item) => item.tipo !== "peca" || !item.peca_id)) {
    throw new Error(
      `A venda de balcão só vende peça do cadastro, e o ${nomeDocumento(orcamento)} tem outro ` +
        "tipo de item. Recuse este orçamento e faça a venda de novo.",
    );
  }

  await gravarCabecalhoDoBalcao(orcamento.id, venda, operadorId);

  let aprovada: OrdemServico;
  try {
    aprovada = await aprovarOrcamento(orcamento, "Venda de balcão", operadorId);
  } catch (erroAprovacao) {
    // A rede caiu com a aprovação a caminho: ela pode ter entrado (a venda
    // existe e já baixou o estoque) sem a resposta chegar. Virar de novo
    // daria "já aprovado"; refazer a venda baixaria o estoque duas vezes.
    if (ehErroDeRede(erroAprovacao)) throw new VirarVendaSemConfirmacaoError(orcamento);
    throw erroAprovacao;
  }

  let resultado: ResultadoFaturamento;
  try {
    await concluirOrdem(aprovada.id, operadorId);
    resultado = await faturarOrdem(
      { ...aprovada, status: "concluida" },
      pagamento.pagamentos,
      pagamento.parcelas,
      pagamento.previsaoRecebimento,
      operadorId,
      totalOrdem(orcamento.itens ?? []),
    );
  } catch (erroPagamento) {
    throw new VendaSemFaturamentoError(aprovada, mensagemDeErro(erroPagamento));
  }
  return { ordem: aprovada, avisoTaxa: resultado.avisoTaxa };
}

// Marca a OS como "concluída" — usado pelo botão "Encerrar OS", que já leva
// direto pra tela de faturamento em seguida. Desde a 0101 (#1108) o banco
// recusa sem a liberação (SK108, "trava_conferencia:<ids>"): o erro sobe cru,
// e `bloqueiosDaRecusa` (errors.ts) diz quais regras faltam.
export async function concluirOrdem(id: string, operadorId: string): Promise<void> {
  await atualizarOrdem(id, { status: "concluida" }, operadorId);
}

// ---------------------------------------------------------------------------
// As liberações das conferências (#1108, migration 0101)
// ---------------------------------------------------------------------------
// A 0101 sobe DEPOIS da versão do programa que tem estas funções (ela declara
// versao-minima-do-programa): durante a espera, a tabela e as colunas ainda
// não existem, e o banco também não trava nada. Por isso as três, ao achar o
// objeto faltando, NÃO dão erro: a lista volta vazia, e liberar/pedir devolve
// "banco_sem_trava" — a tela segue como antes da #1108 (encerra sem liberação,
// que é o que o banco desse momento aceita). Nunca trancar quem está no
// balcão por um recurso que o banco ainda não tem (docs/licoes.md, item 33).

/** O resultado de liberar ou pedir: gravou, ou o banco desta empresa ainda não tem a trava (0101). */
export type ResultadoDaLiberacao = "gravada" | "banco_sem_trava";

/**
 * "Liberar mesmo assim": grava uma liberação por regra, com o motivo, em nome
 * de quem está logado (o banco põe o operador e a loja da OS). Só quem tem
 * `liberar_conferencia` (ou é admin) consegue; os outros recebem a frase de
 * permissão. Liberar de novo a mesma regra não duplica nem dá erro.
 */
export async function liberarConferencia(
  ordemId: string,
  regras: readonly IdBloqueio[],
  motivo: string,
): Promise<ResultadoDaLiberacao> {
  const problema = problemaDoMotivoDaLiberacao(motivo);
  if (problema) throw new Error(problema);
  const unicas = [...new Set(regras)];
  if (unicas.length === 0) return "gravada";

  const { error } = await supabase
    .from("liberacoes")
    .upsert(
      unicas.map((regra) => ({ ordem_id: ordemId, regra, motivo: motivo.trim() })),
      { onConflict: "ordem_id,regra", ignoreDuplicates: true },
    );
  if (error) {
    if (ehObjetoQueFaltaNoBanco(error)) return "banco_sem_trava";
    throw new Error(mensagemDeErro(error));
  }
  return "gravada";
}

/**
 * "Pedir liberação": quem não tem a permissão marca a OS (o selo "esperando
 * liberação" na lista), pra quem tem liberar de outro computador. A hora
 * mandada daqui só marca que houve pedido: o banco troca pela hora dele
 * (gatilho da 0101), porque o selo compara com a hora da liberação, que
 * também é a do banco, e o relógio do balcão pode estar adiantado.
 */
export async function pedirLiberacao(ordemId: string, operadorId: string): Promise<ResultadoDaLiberacao> {
  const { error } = await supabase
    .from("ordens_servico")
    .update({ liberacao_pedida_em: new Date().toISOString(), liberacao_pedida_por: operadorId })
    .eq("id", ordemId);
  if (error) {
    if (ehObjetoQueFaltaNoBanco(error)) return "banco_sem_trava";
    throw new Error(mensagemDeErro(error));
  }
  return "gravada";
}

interface LinhaDaLiberacao {
  id: string;
  ordem_id: string;
  regra: string;
  motivo: string;
  operador_id: string;
  criado_em: string;
  cobre?: LiberacaoDaOrdem["cobre"];
  operador: { nome: string } | null;
}

/**
 * As liberações de cada OS (pro selo "liberada" na lista e pra tela da OS
 * saber o que já foi liberado), por id da ordem. Ordem sem liberação não
 * aparece no mapa. Uma consulta à parte, e não dentro do select da lista: a
 * lista não pode quebrar num banco que ainda não tem a 0101. Quem não tem o
 * módulo OS nem a permissão recebe o mapa vazio (a RLS esconde).
 */
export async function listarLiberacoes(
  ordemIds: readonly string[],
): Promise<Map<string, LiberacaoDaOrdem[]>> {
  const porOrdem = new Map<string, LiberacaoDaOrdem[]>();
  if (ordemIds.length === 0) return porOrdem;

  let linhas: LinhaDaLiberacao[];
  try {
    linhas = await buscarPorIdsEmBlocos(ordemIds, (bloco, de, ate) =>
      supabase
        .from("liberacoes")
        // `*`: a coluna `cobre` (0114) entra quando existir, sem quebrar o banco que não a tem.
        .select("*, operador:operadores(nome)")
        .in("ordem_id", bloco)
        .order("id")
        .range(de, ate),
    ) as unknown as LinhaDaLiberacao[];
  } catch (erro) {
    if (ehObjetoQueFaltaNoBanco(erro)) return porOrdem;
    throw new Error(mensagemDeErro(erro));
  }

  // Na ordem em que foram liberadas; uma regra que este programa não conhece
  // (banco mais novo) fica de fora.
  linhas.sort((a, b) => a.criado_em.localeCompare(b.criado_em) || a.id.localeCompare(b.id));
  for (const linha of linhas) {
    if (!ehBloqueioDoBanco(linha.regra)) continue;
    const lista = porOrdem.get(linha.ordem_id) ?? [];
    lista.push({
      id: linha.id,
      ordem_id: linha.ordem_id,
      regra: linha.regra,
      motivo: linha.motivo,
      operador_id: linha.operador_id,
      operador_nome: linha.operador?.nome ?? null,
      criado_em: linha.criado_em,
      cobre: linha.cobre,
    });
    porOrdem.set(linha.ordem_id, lista);
  }
  return porOrdem;
}

/**
 * Fatura a OS: o banco faz tudo numa transação só (`faturar_ordem`, migration
 * 0106). Marca a OS como faturada, lança o Caixa por forma de pagamento (com a
 * taxa da maquininha de cada cartão) ou, com `previsaoRecebimento`, a conta a
 * receber. Se qualquer passo falhar, NADA fica: nem OS faturada sem Caixa, nem
 * Caixa sem OS.
 *
 * O dinheiro é calculado no banco, nunca aqui. `pagamentos[].valor` é o que o
 * cliente combinou pagar em cada forma ANTES dos juros do parcelamento; os
 * juros, o cobrado, a taxa e as datas do cartão saem da função (o que a tela
 * mostra antes de confirmar é só prévia, e `faturamento.paridadeSql.test.ts`
 * garante que dão o mesmo). As parcelas de cada linha são as de `pagamento` ou,
 * sem elas, as `parcelas` do faturamento no crédito e 1 nas outras formas.
 */
export async function faturarOrdem(
  ordem: OrdemServico,
  pagamentos: PagamentoOrdem[],
  parcelas: number,
  previsaoRecebimento: string | null,
  operadorId: string,
  // O "Total dos itens" que a tela mostrou (não a soma dos pagamentos: os
  // juros do cartão deixam o cobrado maior). O banco confere com o que está
  // gravado e recusa se a OS mudou em outro computador.
  totalDosItens: number,
): Promise<ResultadoFaturamento> {
  // Orçamento não é venda (#379): não entra no caixa nem em contas a
  // receber. Aprovar antes faz dele uma OS.
  if (!contaNosNumeros(ordem)) {
    throw new Error("Orçamento não é faturado: aprove o orçamento antes (ele vira OS).");
  }

  // Resumo legível pra exibir em qualquer lugar (garantia, lista de OS) —
  // uma forma só continua mostrando só ela; duas ou mais aparecem juntas
  // (ex: "Pix + Cartão de crédito").
  const formaPagamentoResumo = [...new Set(pagamentos.map((p) => p.formaPagamento))]
    .map((forma) => FORMA_PAGAMENTO_LABEL[forma] ?? forma)
    .join(" + ");

  const { data, error } = await supabase.rpc("faturar_ordem", {
    p_ordem: ordem.id,
    p_linhas: pagamentos.map((p) => ({
      forma: p.formaPagamento,
      valor: p.valor,
      parcelas: p.parcelas ?? (p.formaPagamento === "cartao_credito" ? parcelas : 1),
    })),
    p_receber_em: previsaoRecebimento,
    // Sem arredondar: o banco compara pela diferença (até meio centavo), e
    // arredondar aqui jogaria o meio centavo pro lado errado.
    p_total_da_tela: totalDosItens,
    p_dia: hojeLocal(),
    p_forma_resumo: formaPagamentoResumo,
    p_operador: operadorId,
  });
  if (error) {
    if ((error as { code?: string }).code === "SK803") throw new OrdemMudouError(ordem);
    throw error;
  }

  // Desde a 0106 a taxa da maquininha é gravada na mesma transação: se ela
  // falhasse, a venda inteira falharia. Não há mais "faturou, mas a taxa não
  // foi guardada".
  return { avisoTaxa: avisoDeCobradoDiferente(ordem, pagamentos, data) };
}

/**
 * A tela lê a tabela de juros ao abrir; se ela mudou nesse meio tempo, o banco
 * gravou com o juro novo e o cliente pode ter passado o valor velho na
 * maquininha. Já está gravado: é aviso, nunca tranca. Um centavo por forma é
 * só o arredondamento do meio centavo (ver o cabeçalho da 0106).
 */
function avisoDeCobradoDiferente(
  ordem: OrdemServico,
  pagamentos: PagamentoOrdem[],
  resposta: unknown,
): string | null {
  const gravado = Number((resposta as { valor_cobrado?: unknown } | null)?.valor_cobrado ?? NaN);
  if (!Number.isFinite(gravado) || pagamentos.some((p) => p.cobradoNaTela === undefined)) return null;
  const naTela = somar(pagamentos.map((p) => p.cobradoNaTela ?? 0));
  if (Math.abs(paraCentavos(gravado) - paraCentavos(naTela)) <= pagamentos.length) return null;
  return (
    `${nomeDocumento(ordem)} foi faturada, mas os juros do cartão mudaram com a janela aberta: ` +
    `a tela mostrou ${formatarMoeda(naTela)} e ficou gravado ${formatarMoeda(gravado)}. ` +
    "Confira o valor que passou na maquininha."
  );
}

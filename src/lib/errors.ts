import {
  MENSAGEM_PERCENTUAL_ICMS_ST,
  MENSAGEM_PERCENTUAL_PECAS,
  MENSAGEM_PERCENTUAL_TRIBUTOS_SIMPLES,
} from "@/schemas/percentualTributosSimples";
import { bancoEstaAtrasDoPrograma, type SituacaoEsquema } from "@/schemas/versaoEsquema";
import type { IdBloqueio } from "@/schemas/conferencia";

/**
 * A frase em português de cada trava do banco (migrations 0058 a 0060).
 *
 * Sem isto, quem esbarra numa trava lê "new row for relation ... violates
 * check constraint ...", que não diz o que fazer (item TR-02.6 do guia). O
 * nome da trava é a chave — por isso toda trava nova tem nome explícito
 * `ck_<tabela>_<regra>`, e ganha uma linha aqui.
 */
export const MENSAGEM_DA_TRAVA: Record<string, string> = {
  // Orçamento (#379, migration 0065).
  ck_ordens_servico_numero_orcamento:
    "Orçamento não tem número de OS, e OS não volta a ser orçamento. Atualize a tela e confira.",
  ck_ordens_servico_numero_orcamento_obrigatorio:
    "O orçamento ficou sem número de orçamento. Atualize a tela e tente de novo.",
  ck_ordens_servico_motivo_recusa:
    "Motivo de recusa inválido: escolha um da lista (preço, prazo, outro lugar, desistiu ou outro).",
  // Esta vem do gatilho (um CHECK não vê o status de antes), com a mesma frase de um CHECK.
  ck_ordens_servico_transicao_orcamento:
    "Orçamento só pode ser aprovado ou recusado; recusado só volta pelo botão \"Reabrir orçamento\". Atualize a tela e confira.",
  ck_ordens_servico_itens_preco: "O preço do item não pode ser negativo.",
  ck_ordens_servico_itens_desconto:
    "O desconto do item não pode ser negativo nem maior que o valor do item (quantidade × preço).",
  ck_ordens_servico_itens_custo: "O custo do item não pode ser negativo.",
  ck_pecas_preco_custo: "O preço de custo não pode ser negativo.",
  ck_pecas_preco_venda: "O preço de venda não pode ser negativo.",
  ck_pecas_prazo_garantia: "O prazo de garantia não pode ser negativo.",
  ck_pecas_aliquota_icms: "A alíquota de ICMS precisa estar entre 0 e 100%.",
  ck_servicos_preco_padrao: "O preço do serviço não pode ser negativo.",
  ck_servicos_custo: "O custo do serviço não pode ser negativo.",
  ck_contas_pagar_valor: "O valor da conta não pode ser negativo.",
  ck_contas_receber_valor: "O valor a receber não pode ser negativo.",
  ck_pedidos_compra_itens_preco: "O preço do item do pedido não pode ser negativo.",
  ck_pedidos_compra_itens_recebida: "A quantidade recebida não pode ser negativa.",
  ck_ordens_servico_datas:
    "A data de fechamento ficou antes da abertura da OS. Confira a data e a hora deste computador.",
  ck_juros_percentual: "O juro de parcelamento precisa estar entre 0 e 100%.",
  ck_config_fiscal_aliquota_iss: "A alíquota de ISS precisa estar entre 0 e 10%.",
  ck_config_fiscal_cnpj: "O CNPJ da loja está incompleto — ele tem 14 caracteres.",
  // Migration 0078 (#866).
  ck_config_fiscal_percentual_tributos_simples: MENSAGEM_PERCENTUAL_TRIBUTOS_SIMPLES,
  // Migration 0081 (#456): os limites do código do Pix (BR Code).
  ck_config_pix_chave: "A chave Pix não pode ficar em branco nem passar de 77 letras.",
  ck_config_pix_nome_recebedor: "O nome de quem recebe o Pix não pode ficar em branco nem passar de 25 letras.",
  ck_config_pix_cidade_recebedor: "A cidade de quem recebe o Pix não pode ficar em branco nem passar de 15 letras.",
  // Migration 0082 (#459): o link de avaliação no Google.
  ck_configuracoes_avaliacao_link_https:
    "O link de avaliação precisa começar com https:// e não pode ter espaço.",
  // Importação por planilha (#457, migration 0083): só o tipo "clientes" existe
  // na parte 1; um programa mais novo que o banco cairia aqui.
  ck_importacao_lotes_tipo:
    "Este tipo de importação ainda não existe no banco desta empresa. Avise quem cuida do sistema.",
  // Migration 0084 (#381): o intervalo do retorno do cliente, no cadastro do serviço.
  ck_servicos_intervalo: "O intervalo do serviço precisa ser maior que zero e no máximo 3.650 dias ou 1.000.000 km (ou ficar vazio).",
  // Migration 0085 (#383): o contato da contabilidade.
  ck_configuracoes_contabilidade_nome:
    "O nome da contabilidade não pode ficar em branco nem passar de 80 letras.",
  ck_configuracoes_contabilidade_whatsapp:
    "O WhatsApp da contabilidade precisa ter o DDD e o número: de 10 a 13 dígitos.",
  ck_configuracoes_contabilidade_email:
    "O e-mail da contabilidade não está certo: precisa ter um @, sem espaço, e no máximo 120 letras.",
  ck_configuracoes_contabilidade_algum_contato:
    "Informe o WhatsApp ou o e-mail da contabilidade (pelo menos um dos dois).",
  // Migration 0088 (#386): o grupo do DRE da categoria de caixa.
  ck_categorias_caixa_grupo: "Esse grupo não existe. Escolha um dos grupos da lista.",
  ck_categorias_caixa_grupo_do_tipo:
    "Esse grupo não serve pro tipo da categoria: categoria de entrada só vai em grupo de entrada, e de saída em grupo de saída.",
  // Migration 0090 (#1040): os tributos aproximados na nota (Lei 12.741/2012).
  // A mesma frase da tela (src/schemas/percentualTributosSimples.ts).
  ck_config_fiscal_percentual_tributos_pecas: MENSAGEM_PERCENTUAL_PECAS,
  ck_config_fiscal_percentual_estimativa_icms_st: MENSAGEM_PERCENTUAL_ICMS_ST,
  // Migration 0094 (#1033): o atendimento e a garantia dos serviços.
  ck_configuracoes_atendimento_whatsapp:
    "O WhatsApp da loja precisa ter o DDD e o número: de 10 a 13 dígitos.",
  ck_configuracoes_atendimento_horario:
    "O horário de funcionamento não pode ficar em branco nem passar de 80 letras.",
  ck_configuracoes_atendimento_garantia:
    "A garantia dos serviços precisa ser de 1 a 3.650 dias.",
  // Migration 0097 (#1177): o "quanto tenho hoje" da loja.
  ck_saldos_informados_valor:
    "O valor de \"quanto tenho hoje\" passou do limite (999 milhões, pra mais ou pra menos). Confira se não sobrou um dígito.",
  ck_clientes_cnpj_juridica:
    "O CNPJ está incompleto — ele tem 14 caracteres. Complete ou deixe o campo em branco.",
  ck_ordens_servico_trocas_motivo: "Diga o motivo da troca (pelo menos 3 letras).",
  ck_ordens_servico_trocas_tipo: "Esse tipo de registro não existe no histórico da OS.",
  // Migration 0092 (#1182): a correção de valor de OS faturada.
  ck_ordens_servico_trocas_acerto: "Esse jeito de acertar a diferença não existe. Atualize a OS e tente de novo.",
  ck_ordens_servico_trocas_correcao:
    "A correção de valor ficou sem o total de antes, o de depois ou o acerto. Atualize a OS e tente de novo.",
  // Migration 0098 (#376): a ativação fiscal da loja.
  ck_ativacao_fiscal_passos_passo: "Esse passo da ativação fiscal não é válido. Atualize a tela e tente de novo.",
  ck_ativacao_fiscal_passos_situacao: "Essa situação não existe. Escolha uma da lista.",
  ck_ativacao_fiscal_passos_responsavel: "Esse responsável não existe. Escolha um da lista ou deixe em branco.",
  ck_ativacao_fiscal_passos_observacao:
    "A observação não pode passar de 500 letras. Se estiver só com espaços, apague.",
  ck_contas_receber_origem: "Essa origem de conta a receber não existe. Atualize a tela e tente de novo.",
  ck_contas_receber_abatimento: "O abatimento da conta precisa de valor e de data. Atualize a tela e tente de novo.",
  ck_contas_receber_excedente: "O valor a mais da conta precisa ser maior que zero. Atualize a tela e tente de novo.",
  // Migration 0093 (#1021): "De onde veio", a origem do cliente.
  ck_clientes_origem:
    "Esta origem do cliente não existe no banco desta empresa. Escolha uma da lista ou deixe \"Não informado\".",
  ck_ordens_servico_origem:
    "Esta origem do cliente não existe no banco desta empresa. Escolha uma da lista ou deixe \"Não informado\".",
  ck_clientes_origem_detalhe: "O \"qual anúncio ou quem indicou\" pode ter no máximo 80 letras.",
  ck_ordens_servico_origem_detalhe: "O \"qual anúncio ou quem indicou\" pode ter no máximo 80 letras.",
  ck_clientes_consumidor_sem_origem:
    "O cliente Consumidor não guarda origem. A origem desta venda fica só na venda.",
  ck_fechamentos_caixa_valores: "O valor contado e o troco não podem ser negativos.",
  ck_comissoes_fechamentos_valores:
    "O valor pago não pode ser negativo, e o fim do período não pode vir antes do início.",
  // Migration 0063 (computadores). Quem grava é o próprio programa, a cada
  // login — estas frases só aparecem se algo muito estranho chegar ao banco.
  ck_computadores_versao: "A versão do programa informada por este computador não está no formato 0.9.43.",
  ck_computadores_canal: 'O canal de atualização deste computador precisa ser "normal" ou "teste".',
  ck_computadores_tamanhos: "O nome ou o apelido do computador está comprido demais (apelido: até 60 letras).",
  // Migration 0064 (venda de balcão). Quem grava o tipo é o próprio programa.
  ck_ordens_servico_tipo: 'O tipo da ordem precisa ser "os" ou "venda_balcao".',
  // Migration 0089 (taxas da maquininha, #387).
  ck_taxas_maquininha_forma: "A taxa da maquininha é só pra cartão de débito ou de crédito.",
  ck_taxas_maquininha_parcelas: "As parcelas vão de 1 a 12, e o débito é sempre à vista (1 parcela).",
  ck_taxas_maquininha_taxa: "A taxa tem que ser de 0% até menos de 100%.",
  ck_taxas_maquininha_prazo: "O prazo pra cair na conta vai de 0 a 365 dias.",
  ck_caixa_taxas_cartao_condicoes:
    "A taxa do cartão desta venda não fecha (forma, parcelas, taxa ou prazo).",
  ck_caixa_taxas_cartao_valores: "A taxa do cartão desta venda não fecha (os valores não batem).",
  ck_caixa_cartao_a_receber_numero: "As datas do cartão a receber não fecham (número da parcela).",
  ck_caixa_cartao_a_receber_valor: "As datas do cartão a receber não fecham (valor negativo).",
  // 0100 (Estoquista 6): a configuração por loja, o fornecedor e o ajuste da peça.
  ck_estoque_config_loja_prazo_padrao: "O prazo de entrega padrão vai de 0 a 365 dias.",
  ck_estoque_config_loja_dias_entre_compras: "Os dias entre uma compra e outra vão de 1 a 365.",
  ck_estoque_config_loja_folgas: "A folga de cada letra (A, B e C) vai de 0 a 90 dias.",
  ck_estoque_config_loja_semanas_historico: "As semanas de histórico vão de 4 a 52.",
  ck_estoque_config_loja_dias_parado: "Os dias sem saída pra contar como parada vão de 7 a 3650.",
  ck_estoque_config_loja_meses_sobrando: "Os meses de estoque pra contar como sobra vão de 1 a 60.",
  ck_estoque_config_loja_alta_preco: "O aviso de alta de preço vai de 1% a 100%.",
  ck_fornecedores_prazo_entrega: "O prazo de entrega do fornecedor vai de 0 a 365 dias.",
  ck_fornecedores_pedido_minimo: "O pedido mínimo precisa ser maior que zero (ou deixe vazio).",
  ck_pecas_reposicao_loja_multiplo: "A embalagem (múltiplo) precisa ser maior que zero (ou deixe vazio).",
  ck_pecas_reposicao_loja_maximo: "O máximo não pode ser negativo.",
  ck_pecas_reposicao_loja_minimo: "O mínimo não pode ser negativo.",
  // Migration 0101 (#1108): o "Liberar mesmo assim".
  ck_liberacoes_regra: "Essa conferência não se libera. Atualize a OS e tente de novo.",
  ck_liberacoes_motivo: "Diga o motivo da liberação (de 3 a 200 letras).",
  // Vem do gatilho da 0101 (parecer de 14/12/2026): o programa nunca troca o tipo.
  ck_ordens_servico_tipo_balcao: "Uma OS não vira venda de balcão depois de criada. Abra uma venda de balcão nova.",
  // 0100 (Estoquista 6): a configuração por loja, o fornecedor e o ajuste da peça.
  ck_estoque_config_loja_prazo_padrao: "O prazo de entrega padrão vai de 0 a 365 dias.",
  ck_estoque_config_loja_dias_entre_compras: "Os dias entre uma compra e outra vão de 1 a 365.",
  ck_estoque_config_loja_folgas: "A folga de cada letra (A, B e C) vai de 0 a 90 dias.",
  ck_estoque_config_loja_semanas_historico: "As semanas de histórico vão de 4 a 52.",
  ck_estoque_config_loja_dias_parado: "Os dias sem saída pra contar como parada vão de 7 a 3650.",
  ck_estoque_config_loja_meses_sobrando: "Os meses de estoque pra contar como sobra vão de 1 a 60.",
  ck_estoque_config_loja_alta_preco: "O aviso de alta de preço vai de 1% a 100%.",
  ck_fornecedores_prazo_entrega: "O prazo de entrega do fornecedor vai de 0 a 365 dias.",
  ck_fornecedores_pedido_minimo: "O pedido mínimo precisa ser maior que zero (ou deixe vazio).",
  ck_pecas_reposicao_loja_multiplo: "A embalagem (múltiplo) precisa ser maior que zero (ou deixe vazio).",
  ck_pecas_reposicao_loja_maximo: "O máximo não pode ser negativo.",
  ck_pecas_reposicao_loja_minimo: "O mínimo não pode ser negativo.",
};

/**
 * O que falta, na frase da recusa ao encerrar a OS (#1108, migration 0101).
 * Um texto por regra que o banco trava; o `Record` reprova no typecheck se
 * `BLOQUEIOS_DO_BANCO` ganhar uma regra sem frase.
 */
const FALTA_DO_BLOQUEIO: Record<IdBloqueio, string> = {
  km_faltando: "falta a quilometragem",
  os_sem_veiculo: "está sem veículo",
  item_zerado: "tem item de R$ 0,00",
};

/** A marca que o gatilho da 0101 põe na mensagem: `trava_conferencia:km_faltando,item_zerado`. */
const MARCA_DA_TRAVA_DE_CONFERENCIA = /\btrava_conferencia:([a-z_]+(?:,[a-z_]+)*)/;

/**
 * As regras que o banco recusou ao encerrar a OS (#1108), na ordem em que ele
 * mandou, ou `null` se o erro não é essa recusa. Pela marca na mensagem, e não
 * pelo código (SK108): quem relança só a mensagem perde o código. Aceita o
 * erro do Supabase, um `Error` ou a própria mensagem. Ids que este programa
 * não conhece ficam de fora; sobrando nenhum, devolve lista vazia (ainda é a
 * recusa, só não dá pra dizer qual).
 */
export function bloqueiosDaRecusa(erro: unknown): IdBloqueio[] | null {
  let mensagem: string | null = null;
  if (typeof erro === "string") mensagem = erro;
  else if (erro && typeof erro === "object" && typeof (erro as { message?: unknown }).message === "string") {
    mensagem = (erro as { message: string }).message;
  }
  const casou = mensagem ? MARCA_DA_TRAVA_DE_CONFERENCIA.exec(mensagem) : null;
  if (!casou) return null;
  return casou[1]
    .split(",")
    .filter((id): id is IdBloqueio => Object.prototype.hasOwnProperty.call(FALTA_DO_BLOQUEIO, id));
}

function juntarComE(partes: string[]): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
}

/** A frase da recusa ao encerrar a OS sem a liberação (#1108). */
export function fraseDaTravaDeConferencia(ids: readonly IdBloqueio[]): string {
  const faltas = ids.map((id) => FALTA_DO_BLOQUEIO[id]);
  const oQue = faltas.length > 0 ? juntarComE(faltas) : "falta conferir um item";
  return (
    `Esta OS não pode ser encerrada: ${oQue}. ` +
    'Abra a OS e use "Liberar mesmo assim" (ou "Pedir liberação").'
  );
}

/** A frase da trava, se a mensagem do banco for de uma trava conhecida. */
export function traduzirTrava(mensagem: string): string | null {
  const bloqueios = bloqueiosDaRecusa(mensagem);
  if (bloqueios) return fraseDaTravaDeConferencia(bloqueios);
  const casou = /violates check constraint "([^"]+)"/.exec(mensagem);
  return casou ? (MENSAGEM_DA_TRAVA[casou[1]] ?? null) : null;
}

/**
 * O banco recusou por PERMISSÃO (RLS), desde que a permissão de módulo passou
 * a ser conferida lá também (TR-04.1, migrations 0056 e 0061).
 *
 * Só a recusa de GRAVAR chega aqui como erro: a de LER não dá erro nenhum, só
 * devolve zero linha (§6 item 15) — é por isso que as telas conferem a
 * permissão antes de pedir, em vez de contar com esta frase.
 */
export const MENSAGEM_SEM_PERMISSAO =
  "Você não tem permissão pra fazer isso. Peça a um administrador pra liberar o módulo no seu cadastro (Configurações → Operadores).";

/**
 * Dois computadores se travaram um esperando o outro (deadlock, código 40P01
 * do Postgres): o banco desfaz um dos dois por inteiro e o outro segue. Raro
 * (ex.: juntar peças enquanto outra tela mexe nas mesmas peças), mas a frase
 * do Postgres vinha em inglês (#803).
 */
export const MENSAGEM_TRAVAMENTO_MUTUO =
  "Outro computador estava mexendo nas mesmas informações ao mesmo tempo, e este pedido não foi gravado. Atualize a tela e tente de novo.";

/**
 * O programa pediu uma coluna, tabela, view, ligação ou função que o banco
 * desta empresa ainda não tem: a versão nova chegou antes da migration (a ordem
 * certa é o banco primeiro, mas migration com `versao-minima-do-programa` faz o
 * contrário de propósito — ex.: criar orçamento antes da 0065). Sem isto, a
 * tela mostrava o inglês técnico do PostgREST.
 */
export const MENSAGEM_BANCO_DESATUALIZADO =
  "O banco desta empresa ainda não foi atualizado pra esta versão do programa, então isto ainda não funciona. Avise quem cuida do sistema.";

/**
 * A situação do banco que o programa leu ao abrir (`useSituacaoDoEsquema`
 * guarda aqui), pra `mensagemDeErro()` saber se o banco está atrás do programa
 * sem perguntar de novo a cada erro (#1000). Começa desconhecida: antes do
 * login, ou se a leitura falhou, nada vira o aviso.
 */
let situacaoGuardada: SituacaoEsquema | null = null;

export function guardarSituacaoDoEsquema(situacao: SituacaoEsquema): void {
  situacaoGuardada = situacao;
}

/**
 * Os erros de "objeto que falta", pelo código (#1000): ligação (embed) que o
 * PostgREST não acha (PGRST200), função (PGRST202), coluna (PGRST204), tabela
 * ou view (PGRST205); e, do Postgres, coluna (42703), tabela ou view (42P01) e
 * função (42883).
 */
const CODIGOS_DE_OBJETO_QUE_FALTA = new Set(["PGRST200", "PGRST202", "PGRST204", "PGRST205", "42703", "42P01", "42883"]);

/**
 * As mesmas frases, pra quando quem chamou relançou só a mensagem
 * (`new Error(error.message)`) e o código se perdeu.
 */
const FRASES_DE_OBJETO_QUE_FALTA = [
  /Could not find a relationship between /,
  /Could not find the function /,
  /Could not find the '[^']+' column/,
  /Could not find the table '/,
  /\bcolumn "?[\w.]+"?(?: of relation "[^"]+")? does not exist/,
  // Sem o "for relation" de `constraint "x" for relation "y" does not exist`.
  /(?<!for )\brelation "[^"]+" does not exist/,
  /\bfunction [\w."]+\(.*\) does not exist/,
];

function ehObjetoQueFalta(codigo: unknown, mensagem: string): boolean {
  if (typeof codigo === "string" && CODIGOS_DE_OBJETO_QUE_FALTA.has(codigo)) return true;
  return FRASES_DE_OBJETO_QUE_FALTA.some((frase) => frase.test(mensagem));
}

/**
 * O erro é "o banco desta empresa ainda não tem essa tabela/coluna/função"?
 * Pra quem precisa seguir sem o recurso novo enquanto a migration espera (ex.:
 * as liberações da 0101, que sobe DEPOIS da versão do programa, #1108). Não
 * olha a situação guardada do banco: quem chama decide o que fazer.
 */
export function ehObjetoQueFaltaNoBanco(erro: unknown): boolean {
  if (!erro || typeof erro !== "object") return false;
  const { code: codigo, message: mensagem } = erro as { code?: unknown; message?: unknown };
  return ehObjetoQueFalta(codigo, typeof mensagem === "string" ? mensagem : "");
}

/**
 * O aviso só sai com o banco ATRÁS do programa (faltando migration, de
 * propósito ou não). Banco em dia, à frente ou de versão desconhecida: a
 * mensagem original, porque aí o objeto que falta é defeito do programa, e
 * mandar "atualizar o banco" só esconderia o defeito. É aviso, nunca tranca.
 */
function bancoAtrasDoPrograma(): boolean {
  return situacaoGuardada !== null && bancoEstaAtrasDoPrograma(situacaoGuardada);
}

/**
 * A internet da loja caiu (#374): o pedido nem chegou ao Supabase. Sem isto, a
 * tela mostrava "TypeError: Failed to fetch", que não diz o que fazer.
 */
export const MENSAGEM_SEM_CONEXAO = "Sem conexão com a internet. Confira a rede e tente de novo.";

/**
 * A frase que cada navegador põe no `TypeError` do fetch quando a rede cai:
 * Chromium/Electron, Firefox, Safari e o polyfill do React Native, nessa
 * ordem. Inteira (com `^` e `$`) de propósito: uma frase nossa que só cita a
 * do navegador não é a queda. Aceita o nome do erro na frente, como o
 * postgrest-js escreve ("TypeError: Failed to fetch"), e o endereço entre
 * parênteses no fim, que o Chromium passou a acrescentar em algumas versões.
 */
const FRASE_DE_QUEDA =
  /^(?:\w*Error:\s*)?(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|Network request failed)(?:\s*\([^)]*\))?$/i;

/** Quem chamou desistiu do pedido (AbortError): isso não é queda de rede. */
function foiCancelado(erro: { name?: unknown; code?: unknown; message?: unknown }): boolean {
  if (erro.name === "AbortError" || erro.code === "ABORT_ERR") return true;
  // O postgrest-js e o auth-js copiam só a frase: "AbortError: This operation was aborted".
  return typeof erro.message === "string" && /^AbortError\b|\baborted\b/i.test(erro.message);
}

/**
 * A rede caiu? Reconhece a queda em todas as formas que chegam às telas: o
 * `TypeError` do navegador; o objeto `{ message, details, hint, code: "" }` que
 * o PostgREST (`.from`/`.rpc`) devolve; o `AuthRetryableFetchError` do login
 * (com `status` 0, que é "nem houve resposta" — com 5xx o servidor respondeu);
 * o `StorageUnknownError` dos arquivos e o `FunctionsFetchError` das funções,
 * que guardam o erro do navegador dentro (`originalError` e `context`).
 *
 * Nunca confunde com recusa do banco: erro com `code` do Postgres/PostgREST
 * preenchido (RLS 42501, trava 23514, 42P01, PGRST205, deadlock 40P01…) não é
 * rede, e cancelamento (AbortError) também não.
 */
export function ehErroDeRede(erro: unknown): boolean {
  return quedaDeRede(erro, 0);
}

// A profundidade só protege de um erro que guarda a si mesmo dentro.
function quedaDeRede(erro: unknown, profundidade: number): boolean {
  if (!erro || typeof erro !== "object" || profundidade > 3) return false;
  const e = erro as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
    status?: unknown;
    originalError?: unknown;
    context?: unknown;
  };
  if (foiCancelado(e)) return false;
  if (typeof e.code === "string" && e.code !== "") return false;
  switch (e.name) {
    case "AuthRetryableFetchError":
      // status 0: o fetch lançou, nem houve resposta. 5xx: o servidor respondeu.
      return e.status === 0;
    case "StorageUnknownError":
      return quedaDeRede(e.originalError, profundidade + 1);
    case "FunctionsFetchError":
      return quedaDeRede(e.context, profundidade + 1);
  }
  return typeof e.message === "string" && FRASE_DE_QUEDA.test(e.message.trim());
}

/**
 * O Supabase recusa o e-mail interno do operador (`usuario@sakura.local`,
 * src/lib/auth.ts) quando o usuário tem espaço, acento ou símbolo, em inglês
 * (#1195). A tela de Operadores já recusa antes de salvar
 * (src/schemas/operador.ts); isto é a rede de baixo.
 */
export const MENSAGEM_USUARIO_INVALIDO =
  "O usuário não pode ter espaço, acento nem símbolo: use só letras, números, ponto, hífen ou sublinhado (ex.: joao.silva).";

function traduzir(mensagem: string, codigo?: unknown): string {
  if (/violates row-level security policy/.test(mensagem)) return MENSAGEM_SEM_PERMISSAO;
  if (/Unable to validate email address/i.test(mensagem)) return MENSAGEM_USUARIO_INVALIDO;
  if (/\bdeadlock detected\b/.test(mensagem)) return MENSAGEM_TRAVAMENTO_MUTUO;
  if (bancoAtrasDoPrograma() && ehObjetoQueFalta(codigo, mensagem)) return MENSAGEM_BANCO_DESATUALIZADO;
  return traduzirTrava(mensagem) ?? mensagem;
}

export function mensagemDeErro(erro: unknown): string {
  // Primeiro a queda de rede: a frase do navegador (em inglês) não diz o que fazer.
  if (ehErroDeRede(erro)) return MENSAGEM_SEM_CONEXAO;
  // Pelo código, que não depende do idioma do banco nem de quem embrulhou a frase.
  if (erro && typeof erro === "object" && (erro as { code?: unknown }).code === "40P01") {
    return MENSAGEM_TRAVAMENTO_MUTUO;
  }
  if (erro && typeof erro === "object" && "message" in erro) {
    const { message: mensagem, code: codigo } = erro as { message?: unknown; code?: unknown };
    if (typeof mensagem === "string" && mensagem.length > 0) return traduzir(mensagem, codigo);
  }
  if (erro instanceof Error) return traduzir(erro.message);
  return "Erro desconhecido ao salvar. Se continuar, mande um print desta mensagem pra quem cuida do sistema.";
}

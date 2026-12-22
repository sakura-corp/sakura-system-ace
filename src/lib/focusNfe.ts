import { FunctionsHttpError } from "@supabase/supabase-js";
import { dataHoraLocalComFuso, diaLocal, hojeLocal } from "./datas";
import { supabase } from "./supabase";
import { arredondarCentavo as arredondar } from "@/schemas/dinheiro";
import { discriminacaoComTributos } from "@/schemas/discriminacaoNFSe";
import { lerDocumentoCliente, motivoDocumentoInvalido } from "@/schemas/documentoCliente";
import { cfopSoNumeros } from "@/schemas/tributacao";
import {
  textoTributosAproximados,
  tributosDasPecas,
  tributosDoServico,
} from "@/schemas/tributosAproximados";
import { valorLiquidoDoItem } from "@/schemas/valorItem";
import type { ConfiguracaoFiscalLoja } from "@/types/configuracao";
import type { Cliente } from "@/types/cliente";
import { ehConsumidor } from "@/types/cliente";
import type {
  FormaPagamentoNFCe,
  ItemNFCe,
  NFCeCorpo,
  NFSeCorpo,
  NFSeNacionalCorpo,
  RespostaFocusNfe,
} from "@/types/focusNfe";
import type { OrdemServico } from "@/types/os";
import type { PecaDadosFiscais } from "@/types/peca";

// Sakura System — AutoCenter Edition
// Cliente HTTP para a API do Focus NFe (https://focusnfe.com.br). Formato de
// requisição confirmado contra os exemplos oficiais do repositório
// github.com/FocusNFe/javascript (pasta NFCe/v2 e NFSe/v2) — ver
// PROJETO_STATUS.md seção 8, item 1, pro que ainda precisa ser validado com
// uma emissão de teste real (o formato da resposta da NFS-e, em especial,
// ainda não foi confirmado — só o da NFC-e).

export class FocusNfeError extends Error {
  constructor(
    message: string,
    public status?: number,
    public corpo?: unknown,
  ) {
    super(message);
    this.name = "FocusNfeError";
  }
}

// ---------------------------------------------------------------------------
// O caminho até a Focus NFe passa pelo PORTEIRO (item TR-04.2).
//
// Até a v0.9.40 este arquivo chamava a Focus NFe direto, pela ponte do
// Electron, com o token lido do banco — ou seja, o token que emite e cancela
// nota no CNPJ da loja ficava na memória de todo computador, balconista
// incluído. Agora quem tem o token é a Edge Function `focus-nfe`
// (supabase/functions/focus-nfe/index.ts): este arquivo manda "emita esta
// nota pela loja X" e ela confere quem pede antes de repassar.
//
// O que NÃO mudou: a nota continua sendo montada aqui (montarCorpoNFCe /
// montarCorpoNFSe, com o teste-ouro), e o porteiro só repassa. E a resposta
// da Focus NFe chega do mesmo jeito que chegava — o porteiro devolve o
// código e o corpo dela dentro de um envelope.
// ---------------------------------------------------------------------------

// nfsen = NFS-e pelo Padrão Nacional (#837). Quem decide entre nfse e nfsen
// numa nota já emitida é a `ref` dela (ver tipoPelaRef): assim a nota antiga
// do caminho municipal continua sendo consultada e cancelada por lá.
type TipoNotaPorteiro = "nfce" | "nfse" | "nfsen";

const REF_NACIONAL = /^os\d+-nfsen-\d+$/;

function tipoPelaRef(tipo: TipoNotaPorteiro, ref: string): TipoNotaPorteiro {
  return tipo === "nfse" && REF_NACIONAL.test(ref.trim()) ? "nfsen" : tipo;
}

type PedidoPorteiro =
  | { acao: "emitir"; tipo: TipoNotaPorteiro; ref: string; corpo: unknown }
  | { acao: "consultar"; tipo: TipoNotaPorteiro; ref: string }
  | { acao: "cancelar"; tipo: TipoNotaPorteiro; ref: string; justificativa: string }
  | { acao: "baixar"; tipo: TipoNotaPorteiro; ref: string; arquivo: "xml" | "danfe" };

interface EnvelopePorteiro {
  ok: boolean;
  status: number;
  dados?: unknown;
  tipo_conteudo?: string;
  conteudo_base64?: string | null;
}

// Quando o porteiro RECUSA (em vez de repassar), o corpo é { erro, motivo }.
// `motivo` é o que o código confere; `erro` é a frase pra pessoa ler.
export function motivoDaRecusa(erro: unknown): string | null {
  if (!(erro instanceof FocusNfeError)) return null;
  const corpo = erro.corpo as { motivo?: unknown } | null | undefined;
  return typeof corpo?.motivo === "string" ? corpo.motivo : null;
}

async function pedirAoPorteiro(lojaId: string, pedido: PedidoPorteiro): Promise<EnvelopePorteiro> {
  const { data, error } = await supabase.functions.invoke("focus-nfe", {
    body: { loja_id: lojaId, ...pedido, tipo: tipoPelaRef(pedido.tipo, pedido.ref) },
  });

  if (error) {
    if (error instanceof FunctionsHttpError) {
      const resposta = error.context as Response;
      const corpo = (await resposta.json().catch(() => null)) as { erro?: string } | null;
      if (corpo?.erro) throw new FocusNfeError(corpo.erro, resposta.status, corpo);
      // Sem o corpo do porteiro, um 404 quer dizer que a função nem existe
      // neste Supabase — é o passo de publicar o porteiro que faltou (seção
      // 9 do PROJETO_STATUS.md, "Ativar o porteiro da Focus NFe").
      if (resposta.status === 404) {
        throw new FocusNfeError(
          "A emissão de nota ainda não foi ativada neste banco: falta publicar o porteiro da " +
            "Focus NFe (a função focus-nfe) no Supabase. Avise quem cuida do sistema.",
          404,
        );
      }
      throw new FocusNfeError(
        `O porteiro da Focus NFe respondeu com erro ${resposta.status}.`,
        resposta.status,
      );
    }
    throw new FocusNfeError(
      "Não consegui falar com o servidor para emitir a nota. Confira a internet e tente de novo.",
    );
  }
  return data as EnvelopePorteiro;
}

async function chamarFocusNfe<T>(lojaId: string, pedido: PedidoPorteiro): Promise<T> {
  const envelope = await pedirAoPorteiro(lojaId, pedido);
  const dados = envelope.dados ?? null;
  if (!envelope.ok) {
    throw new FocusNfeError(
      (dados as { mensagem?: string } | null)?.mensagem ??
        `Focus NFe retornou erro ${envelope.status}`,
      envelope.status,
      dados,
    );
  }
  return dados as T;
}

// Baixa o XML ou o PDF (DANFE) de uma nota. Quem escolhe o endereço do
// arquivo é o porteiro, pela resposta da própria Focus NFe — aqui só se diz
// qual nota e qual arquivo.
export async function baixarArquivoNota(
  lojaId: string,
  tipo: TipoNotaPorteiro,
  ref: string,
  arquivo: "xml" | "danfe",
): Promise<Blob> {
  const envelope = await pedirAoPorteiro(lojaId, { acao: "baixar", tipo, ref, arquivo });
  if (!envelope.ok || !envelope.conteudo_base64) {
    throw new FocusNfeError(
      `Não foi possível baixar o arquivo da nota (HTTP ${envelope.status})`,
      envelope.status,
    );
  }
  const bytes = Uint8Array.from(atob(envelope.conteudo_base64), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: tipoDoArquivo(arquivo, bytes, envelope.tipo_conteudo) });
}

// O S3 da NFS-e Nacional pode servir o DANFSe como "binary/octet-stream" (ou
// sem tipo), e um Blob assim o iframe da prévia não mostra: o Electron trata
// como download (#965). Se os bytes começam com "%PDF", é PDF, venha com o
// tipo que vier. O XML e o DANFE em HTML (NFC-e) ficam com o tipo de antes.
function tipoDoArquivo(arquivo: "xml" | "danfe", bytes: Uint8Array, tipo?: string): string {
  const assinaturaPdf = [0x25, 0x50, 0x44, 0x46]; // "%PDF"
  if (arquivo === "danfe" && assinaturaPdf.every((b, i) => bytes[i] === b)) {
    return "application/pdf";
  }
  return tipo || "application/octet-stream";
}

function aguardar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// A espera venceu, mas o pedido de emissão JÁ FOI ENVIADO: a nota pode sair
// autorizada minutos depois. É um erro à parte (e não um FocusNfeError
// qualquer) porque leva a `ref` junto — é com ela que a tela confere de novo
// e registra a nota quando sair, em vez de deixar a pessoa emitir outra.
export class EsperaVencidaError extends FocusNfeError {
  constructor(
    message: string,
    public ref: string,
  ) {
    super(message);
    this.name = "EsperaVencidaError";
  }
}

// A emissão é assíncrona do lado da Focus NFe/SEFAZ — o POST inicial quase
// sempre volta com status "processando_autorizacao", e é preciso consultar
// de novo até sair desse estado. Tenta por um tempo antes de desistir (a
// nota continua processando do lado deles; dá pra consultar de novo depois).
// A prefeitura costuma ser mais lenta que a SEFAZ (em 01/10/2026 a NFS-e
// passou dos 30s e saiu autorizada logo depois), por isso espera o dobro.
//
// Só é chamada DEPOIS de o envio ter sido aceito. Daí em diante, consulta que
// falha (sem internet, porteiro fora do ar) não quer dizer que a nota não
// saiu: tenta de novo na próxima volta e, se não der, sai com a `ref` — nunca
// com um erro comum, que devolveria a tela pro "Confirmar emissão" (#1112).
async function aguardarAutorizacao(
  consultar: () => Promise<RespostaFocusNfe>,
  ref: string,
  quemAutoriza: "A SEFAZ" | "A prefeitura",
  tentativas: number,
): Promise<RespostaFocusNfe> {
  const intervaloMs = 3000;
  let ultimaFalha: unknown = null;
  for (let i = 0; i < tentativas; i++) {
    try {
      const resposta = await consultar();
      if (resposta.status !== "processando_autorizacao") return resposta;
      ultimaFalha = null;
    } catch (erro) {
      ultimaFalha = erro;
      // O porteiro RECUSOU (sem permissão, por exemplo): esperar não muda
      // nada. Sai já, mas ainda com a `ref`, pra conferir depois.
      if (motivoDaRecusa(erro)) break;
    }
    if (i < tentativas - 1) await aguardar(intervaloMs);
  }
  // A `ref` precisa ir junto. Sem ela, o caminho natural seria clicar em
  // "emitir" de novo e acabar com DUAS notas fiscais válidas pra mesma venda.
  // A mensagem da falha não vai junto: a de rede diz "tente de novo", e aqui
  // isso seria lido como "emita de novo".
  const motivo = ultimaFalha
    ? "Não consegui conferir se a nota saiu (a internet ou o servidor falhou). A nota já foi " +
      "enviada e pode sair autorizada"
    : `${quemAutoriza} está demorando mais que o normal pra responder. A nota já foi enviada e ` +
      "deve sair autorizada em instantes";
  throw new EsperaVencidaError(
    `${motivo} — não emita de novo. Espere um pouco e clique em "Conferir de novo": quando ` +
      "ela sair, o sistema registra aqui.",
    ref,
  );
}

// A `ref` de toda nota emitida pelo sistema começa com o número da OS e o
// tipo (ver montarRefNota). Conferir isso antes de registrar uma nota pela
// referência digitada evita grudar na OS 15 a nota de outra OS.
export function refPertenceAOrdem(
  ref: string,
  numeroOrdem: number,
  tipo: TipoNotaPorteiro,
): boolean {
  // A NFS-e pode ter saído pelo caminho municipal (nfse) ou nacional (nfsen).
  const sufixo = tipo === "nfce" ? "nfce" : "nfsen?";
  return new RegExp(`^os${numeroOrdem}-${sufixo}-\\d+$`).test(ref.trim());
}

// Tabela de formas de pagamento do layout da NFe/NFC-e (SEFAZ) — mapeia as
// chaves já usadas em ordens_servico/caixa_movimentos (ver
// types/os.ts → FORMA_PAGAMENTO_LABEL) pro código que a nota fiscal exige.
const CODIGO_FORMA_PAGAMENTO_SEFAZ: Record<string, string> = {
  dinheiro: "01",
  cartao_credito: "03",
  cartao_debito: "04",
  pix: "17",
};

function codigoFormaPagamentoSefaz(formaPagamento: string): string {
  return CODIGO_FORMA_PAGAMENTO_SEFAZ[formaPagamento] ?? "99";
}

function formatarValor(valor: number): string {
  return valor.toFixed(2);
}

export interface ItemParaNFCe {
  // Só os dados fiscais: quem emite a nota pode não ter o módulo Estoque (#366).
  peca: PecaDadosFiscais;
  quantidade: number;
  precoUnitario: number;
  /** Desconto em reais dado naquela linha da OS (0 quando não houve). */
  desconto: number;
}

export interface PagamentoParaNota {
  formaPagamento: string;
  valor: number;
}

export interface DadosEmissaoNFCe {
  ordem: OrdemServico;
  itens: ItemParaNFCe[];
  cliente: Cliente | null;
  pagamentos: PagamentoParaNota[];
  configuracaoFiscal: ConfiguracaoFiscalLoja;
}

/**
 * O que a linha vale de verdade: quantidade × preço menos o desconto dado
 * nela. Fica numa função só porque o mesmo número é usado em três lugares
 * (o item, o total dos produtos e a base do ICMS) e antes cada um refazia a
 * conta — dois deles esquecendo o desconto.
 */
type ValoresDaLinha = Pick<ItemParaNFCe, "quantidade" | "precoUnitario" | "desconto">;

export function valorLiquidoItem(item: ValoresDaLinha): number {
  return arredondar(
    valorLiquidoDoItem({
      quantidade: item.quantidade,
      preco_unitario: item.precoUnitario,
      desconto: item.desconto,
    }),
  );
}

/**
 * O total da NFC-e (`valor_produtos`/`valor_total`): cada linha arredondada no
 * centavo antes de somar. É o que o aviso do limite da UF compara (#881).
 */
export function valorTotalNFCe(itens: readonly ValoresDaLinha[]): number {
  return arredondar(itens.reduce((soma, item) => soma + valorLiquidoItem(item), 0));
}

function montarItemNFCe(item: ItemParaNFCe, numeroItem: number): ItemNFCe {
  const { peca, quantidade } = item;
  const aliquota = peca.aliquota_icms ?? 0;

  // O desconto da linha entra abatido no preço unitário, e não como um campo
  // separado, porque a SEFAZ confere que "valor bruto = quantidade × preço
  // unitário" — mandar o bruto já com desconto sem mexer no unitário seria
  // recusado. Ignorar o desconto (como era antes) deixava a nota valendo
  // mais do que o cliente pagou: os pagamentos informados são rateados sobre
  // o total da OS, que **já** desconta, então a soma dos pagamentos ficava
  // menor que o total da nota e a SEFAZ rejeitava a emissão.
  const valorBruto = valorLiquidoItem(item);
  const precoUnitario = quantidade > 0 ? valorBruto / quantidade : 0;

  return {
    numero_item: String(numeroItem),
    codigo_ncm: peca.ncm ?? "",
    codigo_produto: peca.codigo_interno || peca.id,
    descricao: peca.descricao,
    quantidade_comercial: quantidade.toFixed(4),
    quantidade_tributavel: quantidade.toFixed(4),
    // Só os números do CFOP: peça gravada com "5.405" saía com ponto na nota
    // (#981); o aviso do #968 já lia assim. Sem CFOP continua 5102.
    cfop: peca.cfop_padrao == null ? "5102" : cfopSoNumeros(peca.cfop_padrao),
    valor_unitario_comercial: precoUnitario.toFixed(10),
    valor_unitario_tributavel: precoUnitario.toFixed(10),
    valor_bruto: formatarValor(valorBruto),
    unidade_comercial: peca.unidade || "UN",
    unidade_tributavel: peca.unidade || "UN",
    icms_origem: peca.origem ?? "0",
    icms_situacao_tributaria: peca.cst_ou_csosn ?? "",
    icms_aliquota: String(aliquota),
    // Simplificação: só calcula base de ICMS quando há alíquota (regime
    // normal); em Simples Nacional (CSOSN, sem destaque de ICMS na nota) a
    // alíquota fica zerada e a base também — ver PROJETO_STATUS.md.
    icms_base_calculo: aliquota > 0 ? formatarValor(valorBruto) : "0",
    icms_modalidade_base_calculo: "3",
    // Reforma Tributária (IBS/CBS) — período de transição 2026: CST "000"
    // (tributação integral) + cClassTrib "000001" (situação plenamente
    // tributada). As alíquotas de teste (0,9% CBS / 0,1% IBS-UF / 0% IBS-mun)
    // são fixadas por lei pra 2026 (Nota Técnica NFe 2025.002/LC 214/2025) —
    // símbolicas, compensadas com PIS/Cofins/ICMS/ISS já cobrados, sem
    // aumento real de imposto — mas a SEFAZ rejeita a nota se o valor não
    // bater exatamente com isso (rejeição 1026/1027/1036/1037). A
    // contabilidade da loja tinha orientado tudo zerado (ver
    // PROJETO_STATUS.md seção 8, item 1) — essa parte específica (o valor
    // exato da alíquota de teste) foi corrigida depois de uma rejeição real
    // da SEFAZ em homologação apontando exatamente pra isso.
    ibs_cbs_situacao_tributaria: "000",
    ibs_cbs_classificacao_tributaria: "000001",
    ibs_cbs_base_calculo: formatarValor(valorBruto),
    cbs_aliquota: "0.90",
    cbs_valor: formatarValor((valorBruto * 0.9) / 100),
    ibs_uf_aliquota: "0.10",
    ibs_uf_valor: formatarValor((valorBruto * 0.1) / 100),
    ibs_mun_aliquota: "0.00",
    ibs_mun_valor: "0.00",
    ibs_valor_total: formatarValor((valorBruto * 0.1) / 100),
  };
}

/**
 * Como o destinatário entra na NFC-e, conforme o suporte da Focus NFe
 * (03/09/2026): pessoa física vai com `cpf_destinatario`; pessoa jurídica vai
 * com `cnpj_destinatario` mais `indicador_inscricao_estadual_destinatario`
 * "9" (não contribuinte) — e a inscrição estadual do destinatário não deve
 * ser enviada de jeito nenhum nesse caso.
 *
 * Sem cliente, ou com o documento faltando/incompleto no cadastro, a nota sai
 * como "consumidor não identificado" (todos os campos vazios), que é o
 * comportamento válido de sempre — mandar um documento pela metade seria pior,
 * porque a SEFAZ rejeita a nota inteira. Quem avisa a usuária desse caso é a
 * tela de emissão, antes de mandar.
 *
 * O cliente "Consumidor" da venda de balcão (migration 0064) sai SEMPRE como
 * não identificado, mesmo que alguém tenha gravado um documento nele: ele é
 * "ninguém em particular", e um CPF parado nele iria parar em toda venda
 * anônima da loja.
 */
export function montarDestinatarioNFCe(
  cliente: Cliente | null,
): Pick<
  NFCeCorpo,
  | "nome_destinatario"
  | "cpf_destinatario"
  | "cnpj_destinatario"
  | "indicador_inscricao_estadual_destinatario"
> {
  if (ehConsumidor(cliente?.id)) return { nome_destinatario: "", cpf_destinatario: "" };

  const documento = (cliente?.cpf_cnpj ?? "").replace(/\D/g, "");

  if (cliente?.tipo_pessoa === "juridica") {
    return documento.length === 14
      ? {
          nome_destinatario: cliente.nome,
          cnpj_destinatario: documento,
          indicador_inscricao_estadual_destinatario: "9",
        }
      : { nome_destinatario: "" };
  }

  // O nome só vai junto com o CPF de 11 números: a Focus recusa o nome
  // sozinho antes da SEFAZ ("xNome não esperado", #861).
  if (cliente?.tipo_pessoa === "fisica") {
    return documento.length === 11
      ? { nome_destinatario: cliente.nome, cpf_destinatario: documento }
      : { nome_destinatario: "", cpf_destinatario: "" };
  }

  return { nome_destinatario: "", cpf_destinatario: "" };
}

/**
 * A NFC-e vai sair com o cliente identificado (CPF ou CNPJ)? Responde pelo
 * que `montarDestinatarioNFCe()` manda pra Focus, sem repetir a regra: é o que
 * o aviso do limite da UF usa (#881, `src/schemas/limiteNFCe.ts`).
 */
export function destinatarioIdentificadoNFCe(cliente: Cliente | null): boolean {
  const destinatario = montarDestinatarioNFCe(cliente);
  return Boolean(destinatario.cpf_destinatario || destinatario.cnpj_destinatario);
}

function montarRefNota(numeroOrdem: number, sufixo: string): string {
  return `os${numeroOrdem}-${sufixo}-${Date.now()}`;
}

// Orçamento (#379) não tem número de OS e nunca emite nota: a nota é da
// venda, e orçamento ainda não é venda. A tela não oferece o botão, mas quem
// emite não pode depender disso — uma nota "osnull" na SEFAZ não tem volta.
function numeroParaNota(ordem: { numero: number | null; status?: string }): number {
  if (ordem.numero === null || ordem.status === "orcamento" || ordem.status === "recusado") {
    throw new FocusNfeError(
      "Orçamento não emite nota fiscal: aprove o orçamento (ele vira OS) e fature antes.",
    );
  }
  return ordem.numero;
}

export function montarCorpoNFCe({
  itens,
  cliente,
  pagamentos,
  configuracaoFiscal,
}: DadosEmissaoNFCe): NFCeCorpo {
  const valorProdutos = valorTotalNFCe(itens);
  const valorIcmsTotal = itens.reduce((soma, item) => {
    const aliquota = item.peca.aliquota_icms ?? 0;
    return aliquota > 0 ? soma + (valorLiquidoItem(item) * aliquota) / 100 : soma;
  }, 0);
  // Tributos aproximados (Lei 12.741/2012, #1040): com a alíquota das peças
  // da loja do Simples, cada item leva o seu valor e a nota leva a frase. A
  // peça com CSOSN 500 (ICMS-ST) soma a estimativa do ST. Sem a alíquota,
  // nenhum dos dois campos vai e o corpo fica igual ao de antes.
  const tributos = tributosDasPecas(
    itens.map((item) => ({
      valor: valorLiquidoItem(item),
      temST: (item.peca.cst_ou_csosn ?? "").trim() === "500",
    })),
    configuracaoFiscal,
  );

  return {
    natureza_operacao: "VENDA AO CONSUMIDOR",
    data_emissao: new Date().toISOString(),
    tipo_documento: "1",
    presenca_comprador: "1",
    consumidor_final: "1",
    finalidade_emissao: "1",
    cnpj_emitente: (configuracaoFiscal.cnpj ?? "").replace(/\D/g, ""),
    ...montarDestinatarioNFCe(cliente),
    ...(tributos
      ? {
          informacoes_adicionais_contribuinte: textoTributosAproximados(tributos),
          // O total (vTotTrib dos totais) tem que ser a soma dos itens, senão a
          // SEFAZ recusa; `tributos.total` já é a soma das linhas arredondadas.
          valor_total_tributos: formatarValor(tributos.total),
        }
      : {}),
    valor_produtos: formatarValor(valorProdutos),
    valor_desconto: "0.00",
    valor_total: formatarValor(valorProdutos),
    // "0" = pagamento à vista, "1" = a prazo — venda de balcão à vista
    // sempre, o parcelamento (quando existe) é do cartão de crédito, não da
    // nota em si (ver formas_pagamento abaixo, que é quem carrega o meio de
    // pagamento de verdade).
    forma_pagamento: "0",
    icms_valor_total: formatarValor(valorIcmsTotal),
    modalidade_frete: "9",
    items: itens.map((item, indice) => ({
      ...montarItemNFCe(item, indice + 1),
      ...(tributos ? { valor_total_tributos: formatarValor(tributos.linhas[indice]) } : {}),
    })),
    formas_pagamento: pagamentos.map(
      (pagamento): FormaPagamentoNFCe => ({
        forma_pagamento: codigoFormaPagamentoSefaz(pagamento.formaPagamento),
        valor_pagamento: formatarValor(pagamento.valor),
      }),
    ),
  };
}

const MENSAGEM_SEM_TOKEN =
  "Token do Focus NFe não configurado — cadastre em Configurações → Dados fiscais da loja.";

export interface OpcoesEmissaoNFCe {
  /**
   * Emite como "consumidor não identificado", mesmo com o cliente tendo CPF ou
   * CNPJ no cadastro (#1112): é o "Emitir sem identificar o cliente" da tela,
   * depois que a SEFAZ recusou o documento do destinatário (ex.: CNPJ
   * recém-aberto que a base dela ainda não tem). Sem a opção, nada muda.
   */
  semDestinatario?: boolean;
}

export async function emitirNFCe(
  dados: DadosEmissaoNFCe,
  opcoes: OpcoesEmissaoNFCe = {},
): Promise<RespostaFocusNfe> {
  const { configuracaoFiscal, ordem } = dados;
  const numero = numeroParaNota(ordem);
  if (!configuracaoFiscal.focus_nfe_configurado) throw new FocusNfeError(MENSAGEM_SEM_TOKEN);
  // Nenhuma nota sai sem NCM (#655): a tela já avisa antes, e esta é a
  // última trava, antes de pedir qualquer coisa à Focus.
  const semNcm = dados.itens.find((item) => !item.peca.ncm?.trim());
  if (semNcm) {
    throw new FocusNfeError(
      `A peça "${semNcm.peca.descricao}" está sem NCM no cadastro: preencha pra sair na nota.`,
    );
  }

  const lojaId = configuracaoFiscal.loja_id;
  const ref = montarRefNota(numero, "nfce");
  // Sem destinatário = o mesmo corpo de `montarDestinatarioNFCe(null)`: só o
  // cliente sai da nota; itens, pagamentos e totais são os mesmos.
  const corpo = montarCorpoNFCe(opcoes.semDestinatario ? { ...dados, cliente: null } : dados);

  if (!opcoes.semDestinatario && simularRecusaDoDestinatario()) return recusaSimulada(ref, corpo);

  await chamarFocusNfe<RespostaFocusNfe>(lojaId, { acao: "emitir", tipo: "nfce", ref, corpo });

  const resposta = await aguardarAutorizacao(
    () => consultarNFCe(ref, lojaId),
    ref,
    "A SEFAZ",
    10,
  );
  // A `ref` é o único jeito de achar a nota depois (reabrir o PDF, cancelar),
  // e ela é daqui, não da Focus NFe: garante que ela vá junto mesmo se a
  // resposta não a repetir.
  return { ...resposta, ref: resposta.ref ?? ref };
}

// Teste no PC da #1112: a homologação pode não recusar CNPJ nenhum. Com
// `VITE_SIMULAR_RECUSA_DESTINATARIO=1 npm run dev`, a emissão normal devolve a
// recusa de 17/11 sem pedir nada à Focus (o "Emitir sem identificar o
// cliente" vai de verdade). `import.meta.env.DEV` é falso no programa
// instalado: lá isto nunca liga, nem com a variável.
function simularRecusaDoDestinatario(): boolean {
  return Boolean(import.meta.env.DEV) && (import.meta.env.VITE_SIMULAR_RECUSA_DESTINATARIO || "") === "1";
}

function recusaSimulada(ref: string, corpo: NFCeCorpo): RespostaFocusNfe {
  const documento = corpo.cnpj_destinatario
    ? `CNPJ ${corpo.cnpj_destinatario}`
    : `CPF ${corpo.cpf_destinatario || ""}`.trim();
  return {
    ref,
    status: "erro_autorizacao",
    mensagem_sefaz: `Rejeição: ${documento} do destinatário não cadastrado na Receita Federal`,
  };
}

export async function consultarNFCe(ref: string, lojaId: string): Promise<RespostaFocusNfe> {
  return chamarFocusNfe<RespostaFocusNfe>(lojaId, { acao: "consultar", tipo: "nfce", ref });
}

export async function cancelarNFCe(
  ref: string,
  justificativa: string,
  lojaId: string,
): Promise<RespostaFocusNfe> {
  return chamarFocusNfe<RespostaFocusNfe>(lojaId, {
    acao: "cancelar",
    tipo: "nfce",
    ref,
    justificativa,
  });
}

export interface DadosEmissaoNFSe {
  ordem: OrdemServico;
  discriminacao: string;
  valorServicos: number;
  cliente: Cliente;
  // Código IBGE do município do cliente (tomador). Vem do cadastro do cliente
  // (`codigo_municipio`, preenchido pelo CEP), mas a tela de emissão deixa
  // conferir e digitar na hora quando ele está vazio (ver
  // EmitirNotaFiscalModal.tsx).
  codigoMunicipioCliente: string;
  configuracaoFiscal: ConfiguracaoFiscalLoja;
}

// A discriminação da NFS-e com a frase dos tributos aproximados no fim, numa
// linha nova (Lei 12.741/2012, #1040), quando a loja do Simples informa a
// alíquota do serviço. A base é o valor dos serviços da nota, que não muda.
// Não achamos na doc da Focus (fora do alcance na hora) um campo de
// informações complementares da NFS-e: por isso a frase vai na discriminação.
// Se passar de 2000 caracteres, corta o resumo, nunca a frase.
function discriminacaoDaNota(
  discriminacao: string,
  valorServicos: number,
  configuracaoFiscal: ConfiguracaoFiscalLoja,
  separador = "\n",
): string {
  const tributos = tributosDoServico(arredondar(valorServicos), configuracaoFiscal);
  return discriminacaoComTributos(
    discriminacao,
    tributos && textoTributosAproximados(tributos),
    separador,
  );
}

/**
 * O CPF ou CNPJ do tomador, pras duas NFS-e (#1296). Decide pelo **tamanho**
 * depois de tirar a máscara (11 = CPF, 14 = CNPJ), com o dígito verificador
 * conferido, e não pelo "Pessoa física / jurídica" do cadastro: em 12/2026 um
 * cliente marcado como pessoa física com 23 números no campo fez a NFS-e
 * Nacional mandar os 23 no `toma/CPF`, e a Focus recusou com o texto do XSD.
 *
 * Se o tipo do cadastro diverge do tamanho, vale o tamanho: um CNPJ com o
 * dígito certo é um CNPJ, e é ele que identifica o tomador na nota (o
 * cadastro passa a recusar essa divergência ao salvar).
 *
 * Documento que não é CPF nem CNPJ válido **para a nota antes de ir pra
 * Focus**, com o motivo em português: mandar sem tomador esconderia o erro, e
 * a empresa cliente ficaria sem a nota no nome dela.
 */
function documentoDoTomadorNFSe(
  cliente: Pick<Cliente, "cpf_cnpj">,
): { tipo: "vazio" } | { tipo: "cpf" | "cnpj"; numero: string } {
  const documento = lerDocumentoCliente(cliente.cpf_cnpj);
  if (documento.tipo === "invalido") {
    throw new FocusNfeError(
      `O CPF/CNPJ do cliente ${motivoDocumentoInvalido(documento)}. A nota não foi enviada: ` +
        "corrija o documento no cadastro do cliente (tela Clientes, ou peça a quem cuida dos " +
        "clientes) e emita de novo.",
    );
  }
  // O formato novo, com letras: a Focus aceita (#513), mas o resto do caminho
  // da nota ainda tira o que não é número (#962). Parar com o motivo é melhor
  // do que mandar o CNPJ mutilado.
  if (documento.tipo === "cnpj_alfanumerico") {
    throw new FocusNfeError(
      "O CNPJ do cliente é do formato novo, com letras, e a nota com ele ainda não sai pelo " +
        "programa. A nota não foi enviada: avise o suporte do Sakura System.",
    );
  }
  return documento;
}

export function montarCorpoNFSe({
  discriminacao,
  valorServicos,
  cliente,
  codigoMunicipioCliente,
  configuracaoFiscal,
}: DadosEmissaoNFSe): NFSeCorpo {
  const documento = documentoDoTomadorNFSe(cliente);

  return {
    // Dia local — com toISOString() a nota emitida à noite sairia com a
    // data de amanhã. Ver lib/datas.ts.
    data_emissao: hojeLocal(),
    prestador: {
      cnpj: (configuracaoFiscal.cnpj ?? "").replace(/\D/g, ""),
      inscricao_municipal: configuracaoFiscal.inscricao_municipal ?? "",
      codigo_municipio: configuracaoFiscal.codigo_municipio ?? "",
    },
    tomador: {
      // Sem documento, fica o campo vazio de sempre, pelo tipo do cadastro.
      ...(documento.tipo === "cnpj"
        ? { cnpj: documento.numero }
        : documento.tipo === "cpf"
          ? { cpf: documento.numero }
          : cliente.tipo_pessoa === "juridica"
            ? { cnpj: "" }
            : { cpf: "" }),
      razao_social: cliente.nome,
      email: cliente.email ?? undefined,
      endereco:
        cliente.rua && cliente.cep
          ? {
              logradouro: cliente.rua,
              numero: cliente.numero ?? "S/N",
              bairro: cliente.bairro ?? "",
              codigo_municipio: codigoMunicipioCliente,
              uf: cliente.uf ?? "",
              cep: (cliente.cep ?? "").replace(/\D/g, ""),
            }
          : undefined,
    },
    servico: {
      // Arredondados: são os únicos valores que saem como número (o resto do
      // corpo é texto com 2 casas), e soma de item em ponto flutuante pode
      // produzir coisa como 90.00000000000001 — que viraria isso no XML.
      aliquota: arredondar(configuracaoFiscal.aliquota_iss ?? 0),
      // No caminho municipal (ABRASF) cada prefeitura tem o seu marcador de
      // linha, e a quebra de linha comum pode ser recusada ou sair embolada:
      // aqui as linhas vão separadas por "; ", como era antes do #1040.
      discriminacao: discriminacaoDaNota(discriminacao, valorServicos, configuracaoFiscal, "; "),
      iss_retido: "false",
      item_lista_servico: configuracaoFiscal.item_lista_servico || "14.01",
      codigo_tributario_municipio: configuracaoFiscal.codigo_tributario_municipio ?? undefined,
      codigo_cnae: (configuracaoFiscal.codigo_cnae ?? "").replace(/\D/g, ""),
      valor_servicos: arredondar(valorServicos),
    },
  };
}

// ---------------------------------------------------------------------------
// NFS-e pelo Padrão Nacional (#837)
//
// Desde 01/11/2026 a empresa do Simples Nacional da cidade da loja piloto só emite NFS-e
// pelo Padrão Nacional (comunicado da prefeitura de 19/10/2026, Resolução
// CGSN nº 191/2026): o portal municipal (Giap) não emite mais pra ela. Na
// Focus NFe isso é outro endereço (`/v2/nfsen`) e outro corpo. Sem coluna
// nova no banco: o regime tributário, que já está nos dados fiscais da loja,
// decide o caminho. Os campos estão conferidos em docs/pendencias-e-futuro.md; o
// que ainda depende do suporte da Focus NFe está anotado lá.
// ---------------------------------------------------------------------------

export type PadraoNFSe = "municipal" | "nacional";

export function padraoNFSe(configuracaoFiscal: Pick<ConfiguracaoFiscalLoja, "regime_tributario">): PadraoNFSe {
  return configuracaoFiscal.regime_tributario === "simples_nacional" ? "nacional" : "municipal";
}

// O código de tributação nacional (cTribNac) tem 6 dígitos: item (2),
// subitem (2) e desdobro (2) da LC 116. O cadastro guarda o item como
// "14.01"; sem desdobro informado, vai o "01". Quem precisar de outro
// desdobro digita os três pedaços no mesmo campo ("14.01.02").
export function codigoTributacaoNacional(item: string | null | undefined): string {
  const partes = (item ?? "").trim().split(".");
  if (partes.length < 2 || partes.length > 3 || partes.some((p) => !/^\d{1,2}$/.test(p))) return "";
  const [itemLc, subitem, desdobro = "01"] = partes;
  return `${itemLc.padStart(2, "0")}${subitem.padStart(2, "0")}${desdobro.padStart(2, "0")}`;
}

export function montarCorpoNFSeNacional(
  { discriminacao, valorServicos, cliente, codigoMunicipioCliente, configuracaoFiscal }: DadosEmissaoNFSe,
  { agora, numeroDps }: { agora: Date; numeroDps: number },
): NFSeNacionalCorpo {
  const documento = documentoDoTomadorNFSe(cliente);
  const municipio = Number((configuracaoFiscal.codigo_municipio ?? "").replace(/\D/g, ""));
  const simples = configuracaoFiscal.regime_tributario === "simples_nacional";
  // No leiaute da DPS, o tomador exige CPF, CNPJ ou NIF (o nome sozinho é
  // recusado) e o endereço exige bairro. O tomador é opcional: sem documento,
  // a nota sai sem ele (revisão de 06/11).
  const temTomador = documento.tipo !== "vazio";
  const temEndereco = temTomador && Boolean(cliente.rua?.trim() && cliente.cep && cliente.bairro?.trim());

  return {
    // Versao da DPS Nacional: a Focus gera "1.01" por padrao (XSD DPS_v1.01.xsd),
    // mas o datatype TVerNFSe so aceita "1.00" e a homologacao recusa com E1235.
    // Enviamos "1.00" explicito pra forçar a versao valida.
    versao: "1.00",
    data_emissao: dataHoraLocalComFuso(agora),
    // Dia local — o mesmo cuidado da data de emissão da NFS-e municipal.
    data_competencia: diaLocal(agora),
    // Série da API: 00001 a 49999 (a documentação reserva o resto pros
    // emissores do governo). O número só precisa não se repetir na série.
    serie_dps: 1,
    numero_dps: numeroDps,
    emitente_dps: 1, // 1 = prestador
    codigo_municipio_emissora: municipio,
    cnpj_prestador: (configuracaoFiscal.cnpj ?? "").replace(/\D/g, ""),
    // A IM do prestador não vai (#948): é opcional no leiaute, e o Ambiente
    // Nacional recusa a DPS que traz a IM quando o município não registra as
    // informações complementares no CNC NFS-e (o caso do portal da prefeitura; a Focus confirmou
    // em 09/11). O campo da loja segue valendo pro caminho municipal.
    // 3 = optante ME/EPP; 1 = não optante. O cadastro não separa MEI (2).
    codigo_opcao_simples_nacional: simples ? 3 : 1,
    // 1 = tributos federais e municipal apurados pelo Simples.
    ...(simples ? { regime_tributario_simples_nacional: 1 } : {}),
    regime_especial_tributacao: 0, // 0 = nenhum
    ...(temTomador
      ? {
          ...(documento.tipo === "cnpj"
            ? { cnpj_tomador: documento.numero }
            : { cpf_tomador: documento.numero }),
          razao_social_tomador: cliente.nome,
          ...(cliente.email ? { email_tomador: cliente.email } : {}),
        }
      : {}),
    ...(temEndereco
      ? {
          logradouro_tomador: cliente.rua as string,
          numero_tomador: cliente.numero || "S/N",
          bairro_tomador: (cliente.bairro ?? "").trim(),
          codigo_municipio_tomador: Number(codigoMunicipioCliente.replace(/\D/g, "")),
          cep_tomador: (cliente.cep ?? "").replace(/\D/g, ""),
        }
      : {}),
    // O indDest é obrigatório desde a NT 009 da NFS-e Nacional (reforma
    // tributária): saiu do grupo IBSCBS e foi pro infDPS, logo depois do
    // tomador e antes do serviço (DPS_v1.01.xsd da produção restrita, de
    // 24/11/2026). Sem ele o Ambiente Nacional recusa a DPS ("Element serv:
    // This element is not expected. Expected is (indDest)": as 3 emissões do
    // teste do #1297, #1299). Vai sempre 0, "o destinatário é o próprio
    // tomador/adquirente identificado na NFS-e": o serviço é feito no carro de
    // quem paga. Sem tomador também vai 0 (o elemento não é opcional, e quem
    // recebe o serviço é quem compra; o 1 pede outro destinatário, que o
    // programa não tem). Na Focus o campo é `indicador_destinatario`.
    indicador_destinatario: 0,
    // O serviço é feito na loja.
    codigo_municipio_prestacao: municipio,
    codigo_tributacao_nacional_iss: codigoTributacaoNacional(configuracaoFiscal.item_lista_servico || "14.01"),
    descricao_servico: discriminacaoDaNota(discriminacao, valorServicos, configuracaoFiscal),
    valor_servico: arredondar(valorServicos),
    tributacao_iss: 1, // 1 = operação tributável
    tipo_retencao_iss: 1, // 1 = não retido
    // A alíquota só vai fora do Simples. Pro ME/EPP do Simples, com o ISS
    // apurado pelo Simples e sem retenção, o Ambiente Nacional recusa a DPS
    // que traz a alíquota (OS 18, 09/11, #837): o ISS vai dentro do DAS.
    ...(simples
      ? {}
      : { percentual_aliquota_relativa_municipio: arredondar(configuracaoFiscal.aliquota_iss ?? 0) }),
    // O grupo totTrib é obrigatório: sem ele o Ambiente Nacional recusa a DPS
    // (ensaio de 03/11, "Expected is one of (tribFed, totTrib)"). Pro optante
    // do Simples é o pTotTribSN: o percentual aproximado dos tributos, que a
    // contabilidade passa e a loja cadastra nos Dados fiscais (#866, migration
    // 0078). Vazio manda 0, pra não travar a emissão. O `simples ?` é só
    // defesa: hoje `padraoNFSe` só manda pra nota nacional a loja do Simples,
    // então o outro lado não acontece (o teste dele trava isso se mudar).
    ...(simples
      ? {
          percentual_total_tributos_simples_nacional: arredondar(
            configuracaoFiscal.percentual_tributos_simples ?? 0,
          ),
        }
      : {}),
  };
}

// A resposta da NFS-e Nacional traz o PDF em `url_danfse` e a chave só
// dentro do `url` da consulta pública. O resto do programa lê
// `caminho_danfe` e `chave_nfe`: aqui os dois são preenchidos.
// NT 009 v1.02: a chave (50 posições sem o literal NFS) inclui a série da
// DPS e um código aleatório alfanumérico de 4 posições — letras maiúsculas
// são válidas, por isso a extração não pode exigir só dígitos.
function normalizarRespostaNacional(resposta: RespostaFocusNfe): RespostaFocusNfe {
  const chave = resposta.url?.match(/[?&]chave=([0-9A-Z]{50})(?:&|$)/)?.[1];
  return {
    ...resposta,
    caminho_danfe: resposta.caminho_danfe ?? resposta.url_danfse,
    chave_nfe: resposta.chave_nfe ?? chave,
  };
}

export async function emitirNFSe(dados: DadosEmissaoNFSe): Promise<RespostaFocusNfe> {
  const { configuracaoFiscal, ordem } = dados;
  const numero = numeroParaNota(ordem);
  if (!configuracaoFiscal.focus_nfe_configurado) throw new FocusNfeError(MENSAGEM_SEM_TOKEN);
  if (padraoNFSe(configuracaoFiscal) === "nacional") return emitirNFSeNacional(dados, numero);
  if (!configuracaoFiscal.codigo_municipio) {
    throw new FocusNfeError(
      "Código do município da loja não configurado — cadastre em Configurações → Dados " +
        "fiscais da loja, seção \"Emissão de NFS-e\".",
    );
  }
  if (!configuracaoFiscal.codigo_cnae) {
    throw new FocusNfeError(
      "Código CNAE da loja não configurado — cadastre em Configurações → Dados fiscais da " +
        "loja, seção \"Emissão de NFS-e\" (está no Cartão CNPJ da empresa).",
    );
  }
  // Sem essa checagem, alíquota em branco virava 0% na nota, sem erro nenhum:
  // a prefeitura autorizaria um ISS zerado e o problema só apareceria depois,
  // com a contabilidade. É o mesmo cuidado já aplicado ao município e ao CNAE.
  if (!configuracaoFiscal.aliquota_iss) {
    throw new FocusNfeError(
      "Alíquota do ISS não configurada — cadastre em Configurações → Dados fiscais da loja, " +
        "seção \"Emissão de NFS-e\". Sem ela a nota sairia com ISS zerado.",
    );
  }

  const lojaId = configuracaoFiscal.loja_id;
  const ref = montarRefNota(numero, "nfse");
  const corpo = montarCorpoNFSe(dados);

  await chamarFocusNfe<RespostaFocusNfe>(lojaId, { acao: "emitir", tipo: "nfse", ref, corpo });

  const resposta = await aguardarAutorizacao(
    () => consultarNFSe(ref, lojaId),
    ref,
    "A prefeitura",
    20,
  );
  return { ...resposta, ref: resposta.ref ?? ref };
}

async function emitirNFSeNacional(dados: DadosEmissaoNFSe, numero: number): Promise<RespostaFocusNfe> {
  const { configuracaoFiscal } = dados;
  if (!configuracaoFiscal.codigo_municipio) {
    throw new FocusNfeError(
      "Código do município da loja não configurado — cadastre em Configurações → Dados " +
        "fiscais da loja, seção \"Emissão de NFS-e\".",
    );
  }
  // Em branco vale o 14.01, como no caminho municipal; só o formato estranho para a nota.
  if (!codigoTributacaoNacional(configuracaoFiscal.item_lista_servico || "14.01")) {
    throw new FocusNfeError(
      "Item da lista de serviços (LC 116) da loja não configurado ou fora do formato \"14.01\" — " +
        "cadastre em Configurações → Dados fiscais da loja, seção \"Emissão de NFS-e\".",
    );
  }
  // A loja do Simples não manda a alíquota (ver `montarCorpoNFSeNacional`),
  // então só a de fora do Simples precisa dela cadastrada.
  if (configuracaoFiscal.regime_tributario !== "simples_nacional" && !configuracaoFiscal.aliquota_iss) {
    throw new FocusNfeError(
      "Alíquota do ISS não configurada — cadastre em Configurações → Dados fiscais da loja, " +
        "seção \"Emissão de NFS-e\". Sem ela a nota sairia com ISS zerado.",
    );
  }

  const lojaId = configuracaoFiscal.loja_id;
  const agora = new Date();
  const ref = montarRefNota(numero, "nfsen");
  // Número da DPS: os milissegundos desde 1970 (13 dígitos; o campo aceita 15).
  // Não se repete na mesma loja, que é o que o Ambiente Nacional confere
  // (série + número + município + CNPJ). Em segundos, dois computadores
  // emitindo no mesmo segundo dariam o mesmo número.
  const corpo = montarCorpoNFSeNacional(dados, { agora, numeroDps: agora.getTime() });

  await chamarFocusNfe<RespostaFocusNfe>(lojaId, { acao: "emitir", tipo: "nfsen", ref, corpo });

  const resposta = await aguardarAutorizacao(
    () => consultarNFSe(ref, lojaId),
    ref,
    "A prefeitura",
    20,
  );
  return { ...resposta, ref: resposta.ref ?? ref };
}

export async function consultarNFSe(ref: string, lojaId: string): Promise<RespostaFocusNfe> {
  const resposta = await chamarFocusNfe<RespostaFocusNfe>(lojaId, {
    acao: "consultar",
    tipo: "nfse",
    ref,
  });
  return tipoPelaRef("nfse", ref) === "nfsen" ? normalizarRespostaNacional(resposta) : resposta;
}

export async function cancelarNFSe(
  ref: string,
  justificativa: string,
  lojaId: string,
): Promise<RespostaFocusNfe> {
  return chamarFocusNfe<RespostaFocusNfe>(lojaId, {
    acao: "cancelar",
    tipo: "nfse",
    ref,
    justificativa,
  });
}

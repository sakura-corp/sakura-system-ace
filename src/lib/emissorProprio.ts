// Cliente do emissor próprio de nota fiscal (frente C, só teste).
//
// Espelha src/lib/focusNfe.ts: o app monta a nota do mesmo jeito e o
// porteiro novo (supabase/functions/emissor-proprio/) é quem assina e
// devolve o pacote pronto. O que é NOVO aqui: a trava de ambiente, o
// montador de DPS/XML e o desvio pelo toggle. O envio é em duas partes
// (09/12/2026): o app pede ao porteiro a ação `preparar` (que valida,
// assina e devolve o pacote pronto) e faz o POST mTLS pelo processo
// principal do Electron (`emissor:mtls-enviar`), que é quem tem o
// `https` do Node.js — o Edge Runtime não oferece mTLS que funcione.
// A resposta da SEFAZ já traz o resultado: não há polling no caminho
// novo. `consultar` e `cancelar` seguem o mesmo padrão em duas partes:
// o porteiro monta o pacote (consulta GET / SOAP consSitNFe, cancelamento
// com o evento assinado) e o app envia pelo processo principal.
//
// Só SP no protótipo. NFC-e (modelo 65) + NFS-e Nacional (DPS). NF-e modelo
// 55 (#409) continua fora do escopo.

import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { dataHoraLocalComFuso } from "./datas";
import { totaisIbsCbs } from "@/schemas/totaisIbsCbs";
import { aliquotaSimplesValida, tributosDoSimples, type AliquotasSimples } from "@/schemas/simplesNacional";
import { cnfProibido, problemaCfopCsosn, problemaPagamentosNfce } from "@/schemas/regrasNfce";
import {
  EsperaVencidaError,
  codigoTributacaoNacional,
  montarCorpoNFCe,
  montarCorpoNFSeNacional,
  type DadosEmissaoNFCe,
  type DadosEmissaoNFSe,
  type OpcoesEmissaoNFCe,
} from "./focusNfe";
import type { ConfiguracaoFiscalLoja } from "@/types/configuracao";
import type { NFCeCorpo, NFSeNacionalCorpo } from "@/types/focusNfe";
import type {
  EmissorNota,
  EnvioProprioGuardado,
  EnvelopeEmissorProprio,
  PacoteDeEnvioEmissorProprio,
  PacoteMtlsEmissorProprio,
  PedidoEmissorProprio,
  RespostaEmissorProprio,
} from "@/types/emissorProprio";

export class EmissorProprioError extends Error {
  constructor(
    message: string,
    public status?: number,
    public corpo?: unknown,
  ) {
    super(message);
    this.name = "EmissorProprioError";
  }
}

/**
 * A versão do leiaute da DPS que o protótipo manda. "1.02".
 *
 * Histórico: o protótipo travou em "1.00" por causa do #1300 (a Focus gerava
 * "1.01" e a homologação recusava com E1235, lido então como "o TVerNFSe só
 * aceita 1.00"). A homologação direta de 09/12/2026 desmentiu as duas
 * leituras: a SEFIN (SefinNacional_1.8.0) recusou versao="1.00" E
 * versao="1.01" no padrão TVerNFSe (E1235, "The Pattern constraint failed").
 * Desde 07/12/2026 a Produção Restrita só aceita a versão 1.02 (NT 009);
 * 1.00 e 1.01 são rejeitados com E1235. Os campos novos do 1.02 são
 * opcionais — uma DPS sem eles continua válida.
 */
export const VERSAO_DPS = "1.02" as const;

/** Trava global do finNFSe em produção (tpAmb 1). Desligada por padrão. */
export const FIN_NFSE_EM_PRODUCAO_PADRAO = false;

/**
 * Trava dos campos novos da NT 009 pro optante do Simples (Release de
 * 24/12/2026): `regApIBSCBSSN` (dentro de regTrib) e `cAtvSN` (dentro de
 * cServ). Desligada por padrão; a Focus não passa por aqui. Grupo e ORDEM
 * vêm do Anexo VI v1.04.02 da NT 009 (aba "LEIAUTE DPS_NFS-e - RT"):
 *   regTrib: opSimpNac, regApTribSN, regApIBSCBSSN, regEspTrib;
 *   cServ: cTribNac, cTribMun, cNBS, cAtvSN, cIntContrib, xDescServ.
 * O XSD publicado (Produção Restrita, 08/12/2026) ainda NÃO tem os dois
 * campos: até sair o da Release 4, a DPS com eles é recusada com E1235 em
 * qualquer ordem. Conferir com `--dry-run --xsd-dps=` antes de ligar.
 */
export const CAMPOS_NT009_SIMPLES_PADRAO = false;

/**
 * Trava do grupo do Simples na NFC-e (NT 2026.005: cAtivSN, gTribSN no lugar
 * do gIBSCBS e o total). Desligada por padrão: só o roteiro de homologação
 * usa, e o programa não liga em lugar nenhum.
 */
export const GRUPO_SIMPLES_NT2026005_PADRAO = false;

/** cAtivSN 01: revenda de mercadorias (Anexo I), o caso da peça. */
const ATIVIDADE_SN_REVENDA = "01";

/**
 * PERFIS do Simples Nacional pros campos novos da NT 009. Um perfil é um
 * conjunto de valores, NUNCA ligado a loja ou CNPJ: a loja que ESCOLHE o
 * perfil (`perfil_simples` no corpo) recebe os dois campos; sem escolha, a
 * trava recusa (não há perfil padrão). Resposta do contador da loja piloto, 16/12/2026:
 * "Simples Nacional · Anexo III · sem Fator R" → regApIBSCBSSN = 1 e
 * cAtvSN = 7. No Anexo VI v1.04.02, "a partir de 2027" é do grupo IBSCBS dos
 * optantes do Simples; as regras 319 e 455, que obrigam regApIBSCBSSN e
 * cAtvSN, não trazem data: o servidor pode exigir os dois quando a Release 4 entrar.
 */
export const PERFIS_SIMPLES: Readonly<Record<string, { nome: string; regApIBSCBSSN: number; cAtvSN: string }>> = {
  anexo3_sem_fator_r: {
    nome: "Simples Nacional · Anexo III · sem Fator R",
    regApIBSCBSSN: 1,
    cAtvSN: "7",
  },
};

/**
 * cIndOp pelo local da prestação (resposta do contador, 16/12/2026):
 * serviço prestado dentro do município do prestador → 050101; fora → 050102.
 * Só vale com a trava `campos_nt009_simples` ligada.
 * PERGUNTA ABERTA: o Anexo VII v1.03.00 fala em estabelecimento do fornecedor
 * (050101) x local diverso dele (050102), não em município (parametros, C22).
 */
export function cIndOpPorLocalDaPrestacao(
  municipioPrestador: number | string,
  municipioPrestacao: number | string,
): "050101" | "050102" {
  return String(municipioPrestacao) === String(municipioPrestador) ? "050101" : "050102";
}

/**
 * O que ainda falta parametrizar na DPS depois da autorização na
 * Produção Restrita (09/12/2026). A estrutura saiu do XSD ao vivo da
 * SEFAZ; o que está aqui é valor por serviço/regime, não posição de
 * elemento.
 */
export const DPS_PENDENCIAS_XSD: readonly string[] = [
  "CST/cClassTrib/cIndOp do IBS/CBS por serviço e regime (Anexos VII/VIII) — parametrizado pra 14.01 (CST 000/cClassTrib 000001, cNBS 120013110, cIndOp 050101 na tabela PARAMETRIZACAO_IBSCBS); outros serviços/regimes recusam sem linha na tabela",
  "cNBS por serviço — o montador só conhece a correlação oficial do 14.01 (140101 → 120013110); outros serviços precisam do código no corpo",
  "IM do prestador condicionada ao CNC do município (E0120) — o montador omite a IM (#948)",
  "indFinal e demais campos da reforma fora do corpo de hoje",
];

/**
 * O que falta confirmar no leiaute da NF-e 4.00 / NT 2025.002 antes do
 * primeiro envio real da NFC-e.
 */
export const NFCE_PENDENCIAS_XSD: readonly string[] = [
  "grupo IBSCBS da NFC-e (gIBSCBS/gCBS/gIBSUF/gIBSMun) contra a NT 2025.002",
  "grupos PIS/COFINS da NFC-e no Simples (o protótipo manda PISOutr/COFINSOutr CST 99 zerados)",
  "H1 autorizada em homologação (11/12/2026); falta provar as notas do programa (P1–P4: IBS/CBS com valor, IBSCBSTot, card)",
];

// ---------------------------------------------------------------------------
// TRAVA DE AMBIENTE — passo 0 do caminho (ver desenho, seção 3).
//
// "Se ambiente for produção, para sem emitir nada" — igual ao roteiro de
// homologação do #1297. São TRÊS travas, e só a terceira está no servidor:
//   1. aqui, no app, antes de montar qualquer coisa;
//   2. na Edge Function, antes de enviar (supabase/functions/emissor-proprio/);
//   3. por construção: a Edge Function só conhece endereço de homologação.
//
// Esconder o toggle na tela NÃO é trava — é só acabamento. A trava é esta
// função + a da Edge Function.
// ---------------------------------------------------------------------------

export interface CondicoesDoTeste {
  /** Vem de configuracoes_fiscais_loja.focus_nfe_ambiente (o mesmo campo que
   *  o modal já usa para o aviso de homologação/produção). */
  ambiente: "homologacao" | "producao";
  /** Vem do banco (rascunho-flag-teste.sql): só ligada no ssace-teste. */
  testeLiberado: boolean;
  // Sem condição de admin aqui, de propósito (correção da revisão de
  // alinhamento, 08/12/2026): quem pode emitir nota é quem tem
  // `ordens_servico` ou `notas_fiscais`, igual ao porteiro Focus
  // (`pode_usar_focus_nfe()`). O porteiro novo (`pode_usar_emissor_proprio()`,
  // conferido no servidor) é a única regra de permissão — a trava de admin
  // só existia no app e seria burlável chamando a função na mão.
}

export function emissorProprioPermitido(condicoes: CondicoesDoTeste): boolean {
  return condicoes.ambiente === "homologacao" && condicoes.testeLiberado;
}

/** Para antes de montar qualquer coisa, com a frase que a pessoa vai ler. */
export function travarSeNaoForTeste(condicoes: CondicoesDoTeste): void {
  if (condicoes.ambiente !== "homologacao") {
    throw new EmissorProprioError(
      "O emissor próprio só existe em homologação, no banco de teste. " +
        "Em produção, a nota sai pela Focus NFe.",
    );
  }
  if (!condicoes.testeLiberado) {
    throw new EmissorProprioError(
      "O emissor próprio não está liberado para esta loja. " +
        "Ele só está ligado no banco de teste.",
    );
  }
  // A permissão de emitir (ordens_servico ou notas_fiscais) é conferida no
  // servidor, pelo porteiro — não aqui, no app.
}

// ---------------------------------------------------------------------------
// TOGGLE — o padrão é sempre Focus. A escolha vive só na memória da janela
// (estado do React, no modal) e some quando o modal fecha. Não persiste no
// banco nem no computador: quem quer testar o Próprio escolhe de novo, de
// propósito, a cada vez.
// ---------------------------------------------------------------------------

export const EMISSOR_PADRAO: EmissorNota = "focus";

export function emissorEfetivo(
  escolhaDoToggle: EmissorNota,
  condicoes: CondicoesDoTeste,
): EmissorNota {
  // Qualquer condição falhando, volta para Focus — sem avisar com erro,
  // porque o toggle nem deveria estar visível nesse caso.
  if (escolhaDoToggle !== "proprio") return "focus";
  return emissorProprioPermitido(condicoes) ? "proprio" : "focus";
}

// ---------------------------------------------------------------------------
// REF — mesmo formato de hoje, com "-proprio" no meio, para uma nota de
// teste nunca ser confundida com uma nota Focus (nem na tela, nem no
// cancelamento).
// ---------------------------------------------------------------------------

const REF_PROPRIA = /^os\d+-(nfce|nfsen)-proprio-\d+$/;

export function montarRefPropria(numeroOrdem: number, tipo: "nfce" | "nfsen"): string {
  return `os${numeroOrdem}-${tipo}-proprio-${Date.now()}`;
}

export function refPropriaValida(ref: string): boolean {
  return REF_PROPRIA.test(ref.trim());
}

function tipoPelaRefPropria(ref: string): "nfce" | "nfsen" {
  return ref.includes("-nfsen-") ? "nfsen" : "nfce";
}

// ---------------------------------------------------------------------------
// XML — os montadores.
//
// Os valores vêm do corpo que já existe (montarCorpoNFCe /
// montarCorpoNFSeNacional). Aqui só muda o formato: JSON para a Focus vira
// XML para a SEFAZ. Os nomes das tags da DPS foram conferidos na lista de
// campos da Focus (campos.focusnfe.com.br/nfse_nacional/EmissaoDPSXml.html),
// que espelha o XSD; a ordem dos elementos é a do leiaute (indDest depois
// do tomador e antes do serviço, #1299).
// ---------------------------------------------------------------------------

function escaparXml(valor: string): string {
  return valor
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Texto livre no formato do TString (NF-e) e do TSString (DPS): só Latin-1
// imprimível, sem quebra de linha nem espaço nas pontas, no tamanho do campo.
// Fora disso o esquema recusa a nota (um emoji ou uma aspa curva no cadastro já
// bastam). O que já cabe no tipo sai como está.
const TEXTO_DO_ESQUEMA = /^[!-\u00ff](?:[ -\u00ff]*[!-\u00ff])?$/;

function textoNfe(valor: string | null | undefined, maximo: number): string {
  if (valor && valor.length <= maximo && TEXTO_DO_ESQUEMA.test(valor)) return valor;
  return (valor ?? "")
    .normalize("NFC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\s+/g, " ")
    .replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, "")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, maximo)
    .trim();
}

/** O mesmo, já escapado pra entrar no XML. */
const campoNfe = (valor: string | null | undefined, maximo: number) => escaparXml(textoNfe(valor, maximo));

// Caractere de controle que o XML 1.0 não aceita nem escapado.
// eslint-disable-next-line no-control-regex
const semControle = (texto: string) => texto.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");

// O tomador da DPS. Endereço cadastrado que não cabe no esquema recusa com
// frase: tirar o grupo calado mudaria o que a pessoa cadastrou.
function grupoTomador(corpo: NFSeNacionalCorpo): string {
  if (!corpo.cpf_tomador && !corpo.cnpj_tomador) return "";
  // O TSNomeRazaoSocial aceita qualquer caractere: só ponta, linha e tamanho.
  const nome = Array.from(semControle(corpo.razao_social_tomador ?? "").replace(/[\r\n\t]+/g, " ").trim())
    .slice(0, 300)
    .join("")
    .trim();
  if (!nome) {
    throw new EmissorProprioError("O nome do cliente está em branco: preencha no cadastro pra ele sair na nota.");
  }

  let endereco = "";
  const { logradouro_tomador: rua, bairro_tomador: bairroBruto, cep_tomador: cep } = corpo;
  if (rua !== undefined && bairroBruto !== undefined && cep !== undefined) {
    const logradouro = textoNfe(rua, 255);
    const bairro = textoNfe(bairroBruto, 60);
    const municipio = String(corpo.codigo_municipio_tomador ?? "");
    if (!logradouro || !bairro || !/^\d{8}$/.test(cep) || !/^\d{7}$/.test(municipio)) {
      throw new EmissorProprioError(
        "O endereço do cliente está incompleto para a nota: confira rua, bairro, CEP (8 números) " +
          "e o código do município (7 números).",
      );
    }
    endereco =
      `<end><endNac><cMun>${municipio}</cMun><CEP>${cep}</CEP></endNac>` +
      `<xLgr>${escaparXml(logradouro)}</xLgr>` +
      `<nro>${campoNfe(corpo.numero_tomador, 60) || "S/N"}</nro>` +
      `<xBairro>${escaparXml(bairro)}</xBairro></end>`;
  }

  // E-mail cortado ou sem um caractere é outro e-mail: recusa em vez de mexer.
  const email = (corpo.email_tomador ?? "").trim();
  if (email && (email.length > 80 || !TEXTO_DO_ESQUEMA.test(email))) {
    throw new EmissorProprioError("O e-mail do cliente não cabe na nota: confira no cadastro.");
  }

  return (
    `<toma>` +
    (corpo.cnpj_tomador
      ? `<CNPJ>${escaparXml(corpo.cnpj_tomador)}</CNPJ>`
      : `<CPF>${escaparXml(corpo.cpf_tomador as string)}</CPF>`) +
    `<xNome>${escaparXml(nome)}</xNome>` +
    endereco +
    (email ? `<email>${escaparXml(email)}</email>` : "") +
    `</toma>`
  );
}

function numeroCom2Casas(valor: number): string {
  return valor.toFixed(2);
}

/**
 * O identificador do infDPS (45 caracteres): "DPS" + código do município da
 * emissora (7) + tipo de inscrição (2 = CNPJ) + CNPJ do prestador (14) +
 * série da DPS (5, com zeros à esquerda) + número da DPS (15, com zeros).
 * Conferido no guia de implementação da SEFIN Nacional (o `Id` é validado —
 * número repetido é rejeitado como duplicado).
 */
export function idDoInfDps(corpo: NFSeNacionalCorpo): string {
  const municipio = String(corpo.codigo_municipio_emissora).padStart(7, "0");
  const cnpj = corpo.cnpj_prestador.replace(/\D/g, "").padStart(14, "0");
  const serie = String(corpo.serie_dps).padStart(5, "0");
  const numero = String(corpo.numero_dps).padStart(15, "0");
  return `DPS${municipio}2${cnpj}${serie}${numero}`;
}

// ---------------------------------------------------------------------------
// PARAMETRIZAÇÃO DO IBS/CBS — por (serviço cTribNac, regime do prestador).
//
// Decidido em 10/12/2026: o CST 410 era escolha SÓ de teste e está errado
// pra venda normal de serviço — 410 é "Imunidade e não incidência" e o
// 410001 é bonificação (LC 214/2025, art. 5º, §1º, I). Um serviço normal
// vendido com 410 declararia o serviço como não tributado. O padrão pro
// serviço normal é CST 000 + cClassTrib 000001 (tributação integral, sem
// benefício, LC 214 art. 4º), que vale em NF-e, NFC-e e NFS-e.
//
// ATENÇÃO — a DPS NÃO envia valores de IBS/CBS. Na DPS, o contribuinte
// só declara a situação tributária (CST + cClassTrib) dentro de
// <IBSCBS><valores><trib>; as alíquotas e os valores são calculados pelo
// Ambiente de Dados Nacional e voltam no <infNFSe> da NFS-e autorizada.
// O grupo gIBSCBS com valores (vBC, alíquotas, vIBS, vCBS) é da NF-e /
// NFC-e, não da DPS: mandar o grupo na DPS foi recusado pela SEFAZ em
// 10/12/2026 com E1235 ("The element 'valores' has invalid child element
// 'gIBSCBS'"). Por isso não existe cálculo de valores neste arquivo —
// nem alíquota de teste — e o montador só escreve CST/cClassTrib.
// ---------------------------------------------------------------------------

export interface ParametrizacaoIbsCbs {
  /** CST do IBS/CBS (3 dígitos). */
  cst: string;
  /** cClassTrib (6 dígitos, começa com o CST). */
  cClassTrib: string;
  /** cNBS do serviço (9 dígitos). */
  cNbs: string;
  /**
   * cIndOp da correlação oficial (Anexo VII) — o indicador da operação,
   * que diz onde a operação se considera ocorrida (art. 11 da LC 214/2025).
   * Pro 14.01 (manutenção de veículo, serviço físico sobre bem móvel no
   * estabelecimento do fornecedor) é 050101, com incidência no
   * estabelecimento do prestador — por isso o tomador e o endereço dele
   * NÃO são obrigatórios (diferente do 100301, residual "demais serviços",
   * com incidência no domicílio do adquirente, que exige tomador com
   * endereço nacional — E0239/E0187 em 10/12/2026). O montador emite o
   * cIndOp da tabela por padrão; o corpo pode sobrescrever.
   */
  cIndOp?: string;
}

export type RegimePrestadorIbsCbs = "simples" | "normal";

/**
 * A tabela de parametrização do IBS/CBS. A chave é `${cTribNac}|${regime}`.
 * A classificação do serviço (CST/cClassTrib/cNBS) não depende do regime
 * do prestador — o regime muda o regTrib, não o imposto do serviço — então
 * o 14.01 tem linha pros dois regimes. Outro serviço sem linha recusa
 * (não chuta): o código certo é com a contabilidade da loja.
 */
export const PARAMETRIZACAO_IBSCBS: Readonly<Record<string, ParametrizacaoIbsCbs>> = {
  // 14.01 (manutenção/conservação de veículos), Simples Nacional ME/EPP.
  "140101|simples": { cst: "000", cClassTrib: "000001", cNbs: "120013110", cIndOp: "050101" },
  // 14.01, regime normal.
  "140101|normal": { cst: "000", cClassTrib: "000001", cNbs: "120013110", cIndOp: "050101" },
};

/**
 * O regime do prestador pro IBS/CBS, a partir do opSimpNac do corpo.
 * opSimpNac 2 (MEI) e 3 (ME/EPP) = optante do Simples Nacional; 1 (e 0) =
 * não optante (regime normal). É a mesma convenção do montarCorpoNFSeNacional
 * (src/lib/focusNfe.ts: 3 = optante ME/EPP, 1 = não optante).
 */
export function regimePrestadorIbsCbs(opSimpNac: number | undefined): RegimePrestadorIbsCbs {
  return opSimpNac === 2 || opSimpNac === 3 ? "simples" : "normal";
}

/** A linha da tabela pro (serviço, regime). Sem linha, recusa com erro claro. */
export function parametrizacaoIbsCbs(
  cTribNac: string,
  regime: RegimePrestadorIbsCbs,
): ParametrizacaoIbsCbs {
  const linha = PARAMETRIZACAO_IBSCBS[`${cTribNac}|${regime}`];
  if (!linha) {
    throw new EmissorProprioError(
      `Sem parametrização de IBS/CBS para o serviço ${cTribNac} no regime ${regime}. ` +
        "A nota não foi enviada: confira o CST/cClassTrib/cNBS com a contabilidade da loja.",
    );
  }
  return linha;
}

/**
 * CSTs do IBS/CBS conhecidos da tabela oficial (IT 2025.002 v1.71).
 * A DPS só declara o CST + cClassTrib — não há grupo de valores nem
 * cálculo por CST (ver o cabeçalho desta seção) — então a única validação
 * aqui é o CST existir na tabela: CST fora dela recusa com erro claro, em
 * vez de sair com uma declaração que a SEFAZ vai recusar.
 */
const CST_IBSCBS_CONHECIDOS = new Set([
  "000",
  "010",
  "200",
  "220",
  "400",
  "410",
  "510",
  "550",
]);

/** Recusa CST do IBS/CBS fora da tabela oficial. CST conhecido passa. */
export function validarCstIbsCbs(cst: string): void {
  if (!CST_IBSCBS_CONHECIDOS.has(cst)) {
    throw new EmissorProprioError(
      `CST ${cst} do IBS/CBS sem regra conhecida na tabela oficial (IT 2025.002). ` +
        "A nota não foi enviada: confira o CST com a contabilidade da loja.",
    );
  }
}

/**
 * Monta o XML da DPS (NFS-e Nacional) a partir do corpo que já existe.
 *
 * As lições estão cravadas no montador, não na memória de quem chama:
 * - versao="1.02" SEMPRE (Produção Restrita só aceita 1.02 desde 07/12/2026; 1.00/1.01 = E1235);
 * - <indDest> SEMPRE presente (#1299, NT 009 — sem ele a DPS é recusada);
 * - a ordem dos elementos é a do leiaute 1.02 restrita, provada na
 *   homologação em 09/12/2026 (H2/H3 autorizados): tpAmb, verAplic e
 *   finNFSe (só restrita), regTrib dentro do prestador, serv com
 *   locPrest/cServ, valores com vServPrest/trib e o grupo IBSCBS.
 *
 * O que NÃO vai, de propósito: a inscrição municipal do prestador (#948 — o
 * Ambiente Nacional recusa a DPS com IM quando o município não tem as
 * informações complementares no CNC; erro E0120) e os valores de IBS/CBS —
 * a DPS só declara CST/cClassTrib; os valores são calculados pela SEFAZ e
 * voltam na NFS-e autorizada (mandar o grupo de valores foi recusado com
 * E1235 em 10/12/2026). O CST/cClassTrib segue a parametrização por
 * (serviço, regime) — o padrão pro 14.01 é CST 000/cClassTrib 000001; o
 * 410 (sem incidência) só vai quando o corpo traz explícito.
 */
export function montarDpsXml(corpo: NFSeNacionalCorpo): string {
  // A `versao` do corpo é a do caminho da Focus ("1.00" desde o #1300) e
  // NÃO manda no XML próprio: a DPS própria é sempre 1.02 (NT 009, o
  // leiaute autorizado na homologação) e o montador escreve a versão no
  // XML por conta própria. O campo é ignorado de propósito — antes do
  // #1300 o corpo nem trazia versão e o montador recusava qualquer
  // versão diferente de 1.02; depois do merge, o corpo que vem de
  // montarCorpoNFSeNacional sempre traz "1.00" e a recusa quebraria a
  // emissão de verdade (emitirNFSePeloProprio usa esse mesmo corpo).
  const corpoComVersao = corpo as NFSeNacionalCorpo & {
    indicador_destinatario?: 0 | 1;
    tp_ambiente?: 1 | 2;
    ver_aplicacao?: string;
    fin_nfse_em_producao?: boolean;
    campos_nt009_simples?: boolean;
    perfil_simples?: string;
    reg_ap_ibscbs_sn?: number;
    c_atv_sn?: string;
    codigo_nbs?: string;
    codigo_indicador_operacao_ibscbs?: string;
    situacao_tributaria_ibscbs?: string;
    classificacao_tributaria_ibscbs?: string;
  };
  const indDest = corpoComVersao.indicador_destinatario ?? 0;
  // Ambiente e aplicação: o protótipo só emite em homologação (trava de
  // ambiente), então o padrão é a Produção Restrita (tpAmb 2). O corpo pode
  // trazer os dois quando a parametrização existir.
  const tpAmb = corpoComVersao.tp_ambiente ?? 2;
  const verAplic = corpoComVersao.ver_aplicacao ?? "SSACE";
  // NT 009, finNFSe: o esquema pede o campo (o de produção também). Em
  // produção (tpAmb 1) ele só vai com a trava ligada, e a trava nasce
  // DESLIGADA (decisão: depende da confirmação do leiaute de produção e do
  // contador; docs/emissor-proprio-parametros.md, item NT-2). Nenhum caminho
  // do programa liga isto hoje, e a Focus não passa por aqui.
  const finNfseEmProducao = corpoComVersao.fin_nfse_em_producao ?? FIN_NFSE_EM_PRODUCAO_PADRAO;
  // Campos novos do Simples (trava): só ME/EPP (opSimpNac 3). MEI (2) e não
  // optante (1) são PROIBIDOS de mandar (Anexo VI v1.04.02, regras 320 e 456).
  // Valores do perfil (PERFIS_SIMPLES); o corpo pode sobrescrever; perfil
  // desconhecido recusa.
  const camposNt009 =
    (corpoComVersao.campos_nt009_simples ?? CAMPOS_NT009_SIMPLES_PADRAO) &&
    corpo.codigo_opcao_simples_nacional === 3;
  // NÃO existe perfil padrão: o perfil vale pra loja que o escolheu, e só.
  if (camposNt009 && !corpoComVersao.perfil_simples) {
    throw new EmissorProprioError(
      "O perfil do Simples (regApIBSCBSSN/cAtvSN) não foi escolhido para esta loja. " +
        "A nota não foi enviada: o contador da loja diz qual perfil vale.",
    );
  }
  const perfilSimples = corpoComVersao.perfil_simples ? PERFIS_SIMPLES[corpoComVersao.perfil_simples] : undefined;
  if (camposNt009 && !perfilSimples) {
    throw new EmissorProprioError(
      `Perfil do Simples "${corpoComVersao.perfil_simples}" desconhecido. A nota não foi enviada: confira o perfil com o contador da loja.`,
    );
  }
  const regApIbscbsSn = corpoComVersao.reg_ap_ibscbs_sn ?? perfilSimples?.regApIBSCBSSN;
  const cAtvSn = corpoComVersao.c_atv_sn ?? perfilSimples?.cAtvSN;
  // IBS/CBS: a parametrização por (serviço, regime) é a tabela
  // PARAMETRIZACAO_IBSCBS. O corpo pode trazer CST/cClassTrib/cNBS/cIndOp
  // explícitos (ex.: 410/410001 pra bonificação, sem incidência) — sem
  // eles, vale a linha da tabela. Sem linha, recusa (não chuta). O padrão
  // pro 14.01 é CST 000/cClassTrib 000001 (tributação integral), decidido
  // em 10/12/2026: o 410 era só de teste e é imunidade/não incidência,
  // errado pra venda normal de serviço.
  const regime = regimePrestadorIbsCbs(corpo.codigo_opcao_simples_nacional);
  const param = parametrizacaoIbsCbs(corpo.codigo_tributacao_nacional_iss, regime);
  const cstIbsCbs = corpoComVersao.situacao_tributaria_ibscbs ?? param.cst;
  const cClassTribIbsCbs = corpoComVersao.classificacao_tributaria_ibscbs ?? param.cClassTrib;
  // O cClassTrib tem que começar com o CST (IT 2025.002) — se não bater,
  // a SEFAZ recusa com 1024; melhor recusar aqui, com a frase certa.
  if (!cClassTribIbsCbs.startsWith(cstIbsCbs)) {
    throw new EmissorProprioError(
      `cClassTrib ${cClassTribIbsCbs} não bate com o CST ${cstIbsCbs} do IBS/CBS (os 3 primeiros dígitos têm que ser iguais). ` +
        "A nota não foi enviada: confira o CST/cClassTrib com a contabilidade da loja.",
    );
  }
  // CST fora da tabela oficial recusa aqui, antes de montar o XML.
  validarCstIbsCbs(cstIbsCbs);
  // cIndOp: obrigatório quando há tributação IBS/CBS declarada — a SEFAZ
  // recusa com E0860 sem ele (10/12/2026, H2/H3 com CST 000). Vem do
  // corpo, senão da tabela (14.01 → 050101). O 050101 é o serviço físico
  // sobre bem móvel no estabelecimento do fornecedor (o veículo é
  // consertado na loja) — incidência no prestador, então tomador e
  // endereço NÃO são obrigatórios. O 100301 (residual, incidência no
  // domicílio do adquirente) foi tentado antes e caiu em E0239/E0187
  // porque exige tomador com endereço nacional. A homologação de
  // 09/12/2026 autorizou sem cIndOp porque o CST 410 (não incidência)
  // não exige cIndOp.
  // Com a trava dos campos novos ligada, o cIndOp varia pelo local da
  // prestação (050101 dentro do município, 050102 fora). Desligada, nada muda.
  const cIndOp =
    corpoComVersao.codigo_indicador_operacao_ibscbs ??
    (camposNt009
      ? cIndOpPorLocalDaPrestacao(corpo.codigo_municipio_emissora, corpo.codigo_municipio_prestacao)
      : param.cIndOp);
  // NBS: obrigatória quando há IBS/CBS declarado (E0322). Vem do corpo,
  // senão da tabela (14.01 → 120013110).
  const cNbs = corpoComVersao.codigo_nbs ?? param.cNbs;
  const tomador = grupoTomador(corpo);
  // O grupo trib: tribISSQN + tpRetISSQN sempre; a alíquota só fora do
  // Simples (mandar alíquota no Simples sem retenção é recusado, E0625);
  // o totTrib é obrigatório — pTotTribSN para o optante do Simples com
  // percentual informado, indTotTrib 0 para o não optante.
  const trib =
    `<trib><tribMun>` +
    `<tribISSQN>${corpo.tributacao_iss}</tribISSQN>` +
    `<tpRetISSQN>${corpo.tipo_retencao_iss}</tpRetISSQN>` +
    (corpo.percentual_aliquota_relativa_municipio !== undefined
      ? `<pAliq>${numeroCom2Casas(corpo.percentual_aliquota_relativa_municipio)}</pAliq>`
      : "") +
    `</tribMun>` +
    (corpo.percentual_total_tributos_simples_nacional !== undefined
      ? `<totTrib><pTotTribSN>${numeroCom2Casas(corpo.percentual_total_tributos_simples_nacional)}</pTotTribSN></totTrib>`
      : `<totTrib><indTotTrib>0</indTotTrib></totTrib>`) +
    `</trib>`;
  return (
    // A DPS vai sozinha (gzip + base64) para a SEFIN, que exige a declaração
    // de codificação UTF-8 (erro E1229 sem ela). A declaração fica fora do
    // infDPS, então não entra na assinatura.
    // A ordem dos filhos do infDPS é a do leiaute 1.02 restrita, provada na
    // homologação em 09/12/2026 (H2/H3 autorizados): tpAmb, dhEmi, verAplic,
    // serie, nDPS, dCompet, tpEmit, finNFSe (só restrita), cLocEmi, prest com
    // regTrib, toma, indDest, serv, valores e IBSCBS.
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${VERSAO_DPS}">` +
    `<infDPS Id="${idDoInfDps(corpo)}">` +
    `<tpAmb>${tpAmb}</tpAmb>` +
    `<dhEmi>${escaparXml(corpo.data_emissao)}</dhEmi>` +
    `<verAplic>${escaparXml(verAplic)}</verAplic>` +
    `<serie>${corpo.serie_dps}</serie>` +
    `<nDPS>${corpo.numero_dps}</nDPS>` +
    `<dCompet>${escaparXml(corpo.data_competencia)}</dCompet>` +
    `<tpEmit>${corpo.emitente_dps}</tpEmit>` +
    (tpAmb === 2 || finNfseEmProducao ? `<finNFSe>0</finNFSe>` : "") +
    `<cLocEmi>${corpo.codigo_municipio_emissora}</cLocEmi>` +
    `<prest><CNPJ>${escaparXml(corpo.cnpj_prestador)}</CNPJ>` +
    `<regTrib><opSimpNac>${corpo.codigo_opcao_simples_nacional}</opSimpNac>` +
    (corpo.regime_tributario_simples_nacional !== undefined
      ? `<regApTribSN>${corpo.regime_tributario_simples_nacional}</regApTribSN>`
      : "") +
    (camposNt009 ? `<regApIBSCBSSN>${regApIbscbsSn}</regApIBSCBSSN>` : "") +
    `<regEspTrib>${corpo.regime_especial_tributacao}</regEspTrib>` +
    `</regTrib></prest>` +
    tomador +
    // indDest é OBRIGATÓRIO e vem logo depois do tomador e antes do
    // serviço (#1299). 0 = o destinatário é o próprio tomador.
    `<indDest>${indDest}</indDest>` +
    `<serv><locPrest><cLocPrestacao>${corpo.codigo_municipio_prestacao}</cLocPrestacao></locPrest>` +
    `<cServ><cTribNac>${escaparXml(corpo.codigo_tributacao_nacional_iss)}</cTribNac>` +
    (cNbs ? `<cNBS>${escaparXml(cNbs)}</cNBS>` : "") +
    (camposNt009 ? `<cAtvSN>${escaparXml(String(cAtvSn))}</cAtvSN>` : "") +
    // A descrição aceita quebra de linha, mas o "\r" quebraria a assinatura
    // (o leitor do assinador não normaliza o fim de linha).
    `<xDescServ>${escaparXml(semControle(corpo.descricao_servico).replace(/\r\n?/g, "\n"))}</xDescServ>` +
    `</cServ></serv>` +
    `<valores><vServPrest><vServ>${numeroCom2Casas(corpo.valor_servico)}</vServ></vServPrest>` +
    trib +
    `</valores>` +
    `<IBSCBS>` +
    (cIndOp ? `<cIndOp>${escaparXml(cIndOp)}</cIndOp>` : "") +
    `<valores><trib><CST>${escaparXml(cstIbsCbs)}</CST><cClassTrib>${escaparXml(cClassTribIbsCbs)}</cClassTrib></trib></valores>` +
    `</IBSCBS>` +
    `</infDPS></DPS>`
  );
}

// ---------------------------------------------------------------------------
// NFC-e (modelo 65) — montador do XML da NFe 4.00.
//
// A chave de acesso (44 dígitos) segue a regra da SEFAZ: cUF + AAMM + CNPJ +
// modelo + série + número + tipo de emissão + código numérico + DV (módulo 11).
// Só SP no protótipo (cUF 35). O QR Code não sai aqui: o porteiro monta no
// envio, com o CSC/ID Token do cofre.
// ---------------------------------------------------------------------------

const CODIGO_UF_SP = "35";

function digitoVerificadorChave(chaveSemDv: string): string {
  let soma = 0;
  let peso = 2;
  for (let i = chaveSemDv.length - 1; i >= 0; i--) {
    soma += Number(chaveSemDv[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto === 0 || resto === 1 ? "0" : String(11 - resto);
}

/** A chave de acesso da NFC-e (44 dígitos), com o DV calculado. */
export function chaveNfce(
  cnpjEmitente: string,
  dataEmissao: string,
  serie: number,
  numero: number,
  codigoNumerico: number,
): string {
  const anoMes = dataEmissao.slice(2, 4) + dataEmissao.slice(5, 7);
  const base =
    CODIGO_UF_SP +
    anoMes +
    cnpjEmitente.replace(/\D/g, "").padStart(14, "0") +
    "65" +
    String(serie).padStart(3, "0") +
    String(numero).padStart(9, "0") +
    "1" +
    String(codigoNumerico).padStart(8, "0");
  return base + digitoVerificadorChave(base);
}

/**
 * O cNF é aleatório (o esquema pede "número aleatório"). Tirado do mesmo
 * relógio do nNF, os dois saíam iguais sempre que o 9º dígito era zero.
 */
function codigoNumericoAleatorio(numeroNota: number): number {
  const sorteio = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(sorteio);
    const codigo = sorteio[0] % 100_000_000;
    if (!cnfProibido(String(codigo).padStart(8, "0"), numeroNota)) return codigo;
  }
}

// CSOSN que o montador sabe escrever no grupo ICMS da NFC-e. Outro CSOSN
// para a emissão com erro claro, em vez de sair com o grupo errado — o
// código certo do produto é com a contabilidade da loja, e o protótipo não
// chuta grupo de ICMS.
const GRUPO_ICMS_POR_CSOSN: Record<string, string> = {
  "102": "ICMSSN102",
  "500": "ICMSSN500",
};

// Textos que a SEFAZ exige em homologação (tpAmb 2) na NFC-e: rejeições 373
// (1º item) e 598 (nome do destinatário).
const DESCRICAO_ITEM_1_HOMOLOGACAO =
  "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
const NOME_DESTINATARIO_HOMOLOGACAO =
  "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";

export interface OpcoesNfceXml {
  serie: number;
  numero: number;
  /** Liga o grupo do Simples (ver `GRUPO_SIMPLES_NT2026005_PADRAO`). */
  grupoSimples?: boolean;
  /** Obrigatórias com o grupo ligado. */
  aliquotasSimples?: AliquotasSimples;
}

// Totais do IBS/CBS (NT 2025.002). Diferimento, devolução e crédito presumido
// não existem na venda de balcão: vão zerados, o esquema pede todos.
function grupoIbsCbsTot(itens: NFCeCorpo["items"]): string {
  const t = totaisIbsCbs(itens);
  const zero = "<vDif>0.00</vDif><vDevTrib>0.00</vDevTrib>";
  const credito = "<vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus>";
  return (
    `<IBSCBSTot><vBCIBSCBS>${t.base}</vBCIBSCBS>` +
    `<gIBS><gIBSUF>${zero}<vIBSUF>${t.ibsUf}</vIBSUF></gIBSUF>` +
    `<gIBSMun>${zero}<vIBSMun>${t.ibsMun}</vIBSMun></gIBSMun>` +
    `<vIBS>${t.ibs}</vIBS>${credito}</gIBS>` +
    `<gCBS>${zero}<vCBS>${t.cbs}</vCBS>${credito}</gCBS></IBSCBSTot>`
  );
}

function grupoIbsCbs(item: NFCeCorpo["items"][number]): string {
  return (
    `<gIBSCBS><vBC>${item.ibs_cbs_base_calculo}</vBC>` +
    `<gIBSUF><pIBSUF>${item.ibs_uf_aliquota}</pIBSUF><vIBSUF>${item.ibs_uf_valor}</vIBSUF></gIBSUF>` +
    `<gIBSMun><pIBSMun>${item.ibs_mun_aliquota}</pIBSMun><vIBSMun>${item.ibs_mun_valor}</vIBSMun></gIBSMun>` +
    // Ordem do esquema NT 2025.002: vBC, gIBSUF, gIBSMun, vIBS, gCBS.
    `<vIBS>${(Number(item.ibs_uf_valor) + Number(item.ibs_mun_valor)).toFixed(2)}</vIBS>` +
    `<gCBS><pCBS>${item.cbs_aliquota}</pCBS><vCBS>${item.cbs_valor}</vCBS></gCBS>` +
    `</gIBSCBS>`
  );
}

function grupoTribSn(valores: { ibs: string; cbs: string }, aliquotas: AliquotasSimples): string {
  return (
    `<gTribSN><gIBSSN><pIBSSN>${aliquotas.ibs.toFixed(4)}</pIBSSN><vIBSSN>${valores.ibs}</vIBSSN></gIBSSN>` +
    `<gCBSSN><pCBSSN>${aliquotas.cbs.toFixed(4)}</pCBSSN><vCBSSN>${valores.cbs}</vCBSSN></gCBSSN></gTribSN>`
  );
}

// vBCIBSCBS é obrigatório no esquema e soma os gIBSCBS, que aqui não vão.
function grupoIbsCbsTotSimples(total: { ibs: string; cbs: string }): string {
  return (
    `<IBSCBSTot><vBCIBSCBS>0.00</vBCIBSCBS>` +
    `<gTribSN><vIBSSN>${total.ibs}</vIBSSN><vCBSSN>${total.cbs}</vCBSSN></gTribSN></IBSCBSTot>`
  );
}

export function montarNfceXml(
  corpo: NFCeCorpo,
  configuracaoFiscal: ConfiguracaoFiscalLoja,
  opcoes: OpcoesNfceXml,
): string {
  if ((configuracaoFiscal.uf ?? "").toUpperCase() !== "SP") {
    throw new EmissorProprioError(
      "O emissor próprio, no protótipo, só emite para loja de SP (Araraquara).",
    );
  }
  const razaoSocial = textoNfe(configuracaoFiscal.razao_social, 60);
  if (!razaoSocial) {
    throw new EmissorProprioError(
      "Razão social da loja não configurada — cadastre em Configurações → Dados fiscais da loja.",
    );
  }
  const inscricaoEstadual = (configuracaoFiscal.inscricao_estadual ?? "").replace(/\D/g, "");
  if (!inscricaoEstadual) {
    throw new EmissorProprioError(
      "Inscrição estadual da loja não configurada — cadastre em Configurações → Dados fiscais da loja.",
    );
  }
  const codigoMunicipio = (configuracaoFiscal.codigo_municipio ?? "").replace(/\D/g, "");
  if (!codigoMunicipio) {
    throw new EmissorProprioError(
      "Código do município da loja não configurado — cadastre em Configurações → Dados fiscais da loja.",
    );
  }
  // Os grupos de ICMS daqui são os do Simples (CSOSN, CRT 1).
  if (configuracaoFiscal.regime_tributario !== "simples_nacional") {
    throw new EmissorProprioError(
      "O emissor próprio, no protótipo, só emite NFC-e de loja do Simples Nacional.",
    );
  }
  const logradouro = textoNfe(configuracaoFiscal.rua, 60);
  const bairro = textoNfe(configuracaoFiscal.bairro, 60);
  const cidade = textoNfe(configuracaoFiscal.cidade, 60);
  const cep = (configuracaoFiscal.cep ?? "").replace(/\D/g, "");
  if (!logradouro || !bairro || !cidade || cep.length !== 8) {
    throw new EmissorProprioError(
      "Endereço da loja incompleto (rua, bairro, cidade e CEP de 8 números) — " +
        "cadastre em Configurações → Dados fiscais da loja.",
    );
  }
  const nomeFantasia = textoNfe(configuracaoFiscal.nome_fantasia, 60);
  const telefone = (configuracaoFiscal.telefone ?? "").replace(/\D/g, "");
  const problemaPagamentos = problemaPagamentosNfce(corpo.formas_pagamento, corpo.valor_total);
  if (problemaPagamentos) throw new EmissorProprioError(problemaPagamentos);
  // E02-20 (220).
  if (corpo.cnpj_destinatario === corpo.cnpj_emitente) {
    throw new EmissorProprioError(
      "O cliente está com o CNPJ da própria loja, e a SEFAZ não aceita a loja como destinatária. " +
        "Confira o cadastro do cliente. A nota não foi enviada.",
    );
  }
  // CRT 1 sem regime regular (o único caso que o montador escreve).
  let simples: ReturnType<typeof tributosDoSimples> | null = null;
  if (opcoes.grupoSimples ?? GRUPO_SIMPLES_NT2026005_PADRAO) {
    const aliquotas = opcoes.aliquotasSimples;
    if (!aliquotaSimplesValida(aliquotas?.ibs) || !aliquotaSimplesValida(aliquotas?.cbs)) {
      throw new EmissorProprioError(
        "Faltam as alíquotas efetivas de IBS e CBS do Simples Nacional (a contabilidade informa). " +
          "A nota não foi enviada.",
      );
    }
    simples = tributosDoSimples(corpo.items.map((i) => i.ibs_cbs_base_calculo), aliquotas as AliquotasSimples);
  }
  const informacoes = textoNfe(corpo.informacoes_adicionais_contribuinte, 5000);
  const codigoNumerico = codigoNumericoAleatorio(opcoes.numero);
  // O corpo (que é o da Focus) traz a data em UTC com milésimos
  // ("...T15:30:00.123Z"); o XML da SEFAZ pede o horário local com fuso, sem
  // milésimos ("...T12:30:00-03:00"), e o AAMM da chave é o do mesmo relógio.
  const dhEmi = dataHoraLocalComFuso(new Date(corpo.data_emissao));
  const chave = chaveNfce(
    corpo.cnpj_emitente,
    dhEmi,
    opcoes.serie,
    opcoes.numero,
    codigoNumerico,
  );

  // Ordem do leiaute NFe 4.00: o documento vem ANTES do nome. O nome e a
  // descrição do 1º item têm texto fixo porque o montador só emite em
  // homologação (tpAmb 2); o dia em que houver produção, os dois voltam a
  // sair do cadastro.
  const dest = corpo.cpf_destinatario || corpo.cnpj_destinatario
    ? `<dest>` +
      (corpo.cnpj_destinatario
        ? `<CNPJ>${escaparXml(corpo.cnpj_destinatario)}</CNPJ>`
        : `<CPF>${escaparXml(corpo.cpf_destinatario as string)}</CPF>`) +
      `<xNome>${NOME_DESTINATARIO_HOMOLOGACAO}</xNome>` +
      `<indIEDest>9</indIEDest></dest>`
    : "";

  const itens = corpo.items
    .map((item, indice) => {
      const csosn = item.icms_situacao_tributaria.trim();
      const problema = problemaCfopCsosn(item.descricao, csosn, item.cfop);
      if (problema) throw new EmissorProprioError(problema);
      const grupoIcms = GRUPO_ICMS_POR_CSOSN[csosn];
      if (!grupoIcms) {
        throw new EmissorProprioError(
          `A peça "${item.descricao}" usa o CSOSN ${csosn}, ` +
            "que o emissor próprio ainda não sabe escrever no XML da NFC-e. " +
            "A nota não foi enviada: confira o código com a contabilidade da loja.",
        );
      }
      const ncm = item.codigo_ncm.replace(/\D/g, "");
      if (ncm.length !== 8) {
        throw new EmissorProprioError(
          `A peça "${item.descricao}" está com o NCM incompleto: ele tem 8 dígitos. A nota não foi enviada.`,
        );
      }
      return (
        `<det nItem="${indice + 1}"><prod>` +
        `<cProd>${campoNfe(item.codigo_produto, 60)}</cProd>` +
        `<cEAN>SEM GTIN</cEAN>` +
        `<xProd>${indice === 0 ? DESCRICAO_ITEM_1_HOMOLOGACAO : campoNfe(item.descricao, 120)}</xProd>` +
        `<NCM>${ncm}</NCM>` +
        `<CFOP>${escaparXml(item.cfop)}</CFOP>` +
        `<uCom>${campoNfe(item.unidade_comercial, 6) || "UN"}</uCom>` +
        `<qCom>${item.quantidade_comercial}</qCom>` +
        `<vUnCom>${item.valor_unitario_comercial}</vUnCom>` +
        `<vProd>${item.valor_bruto}</vProd>` +
        `<cEANTrib>SEM GTIN</cEANTrib>` +
        `<uTrib>${campoNfe(item.unidade_tributavel, 6) || "UN"}</uTrib>` +
        `<qTrib>${item.quantidade_tributavel}</qTrib>` +
        `<vUnTrib>${item.valor_unitario_tributavel}</vUnTrib>` +
        `<indTot>1</indTot>` +
        (simples ? `<cAtivSN>${ATIVIDADE_SN_REVENDA}</cAtivSN>` : "") +
        `</prod><imposto>` +
        // O total (vTotTrib) precisa ser a soma dos itens (rejeição 685).
        (item.valor_total_tributos ? `<vTotTrib>${item.valor_total_tributos}</vTotTrib>` : "") +
        `<ICMS><${grupoIcms}><orig>${escaparXml(item.icms_origem)}</orig>` +
        `<CSOSN>${csosn}</CSOSN></${grupoIcms}></ICMS>` +
        `<PIS><PISOutr><CST>99</CST><vBC>0.00</vBC><pPIS>0.00</pPIS><vPIS>0.00</vPIS></PISOutr></PIS>` +
        `<COFINS><COFINSOutr><CST>99</CST><vBC>0.00</vBC><pCOFINS>0.00</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS>` +
        `<IBSCBS><CST>${escaparXml(item.ibs_cbs_situacao_tributaria)}</CST>` +
        `<cClassTrib>${escaparXml(item.ibs_cbs_classificacao_tributaria)}</cClassTrib>` +
        (simples ? grupoTribSn(simples.itens[indice], opcoes.aliquotasSimples as AliquotasSimples) : grupoIbsCbs(item)) +
        `</IBSCBS>` +
        `</imposto></det>`
      );
    })
    .join("");
  const pagamentos = corpo.formas_pagamento
    .map((pagamento) => {
      const tPag = pagamento.forma_pagamento;
      // Cartão e pix pedem o grupo card; o programa não
      // conversa com a maquininha, então é sempre "não integrado" (2).
      return (
        `<detPag><tPag>${escaparXml(tPag)}</tPag>` +
        `<vPag>${pagamento.valor_pagamento}</vPag>` +
        (["03", "04", "17"].includes(tPag) ? "<card><tpIntegra>2</tpIntegra></card>" : "") +
        `</detPag>`
      );
    })
    .join("");

  return (
    `<NFe xmlns="http://www.portalfiscal.inf.br/nfe">` +
    `<infNFe Id="NFe${chave}" versao="4.00">` +
    `<ide><cUF>${CODIGO_UF_SP}</cUF><cNF>${String(codigoNumerico).padStart(8, "0")}</cNF>` +
    `<natOp>${campoNfe(corpo.natureza_operacao, 60)}</natOp><mod>65</mod>` +
    `<serie>${opcoes.serie}</serie><nNF>${opcoes.numero}</nNF>` +
    `<dhEmi>${dhEmi}</dhEmi><tpNF>1</tpNF><idDest>1</idDest>` +
    `<cMunFG>${codigoMunicipio}</cMunFG><tpImp>4</tpImp><tpEmis>1</tpEmis>` +
    `<cDV>${chave.slice(-1)}</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal>` +
    `<indPres>1</indPres><procEmi>0</procEmi><verProc>SSACE</verProc></ide>` +
    `<emit><CNPJ>${escaparXml(corpo.cnpj_emitente)}</CNPJ>` +
    `<xNome>${escaparXml(razaoSocial)}</xNome>` +
    (nomeFantasia ? `<xFant>${escaparXml(nomeFantasia)}</xFant>` : "") +
    `<enderEmit><xLgr>${escaparXml(logradouro)}</xLgr>` +
    `<nro>${campoNfe(configuracaoFiscal.numero, 60) || "S/N"}</nro>` +
    `<xBairro>${escaparXml(bairro)}</xBairro>` +
    `<cMun>${codigoMunicipio}</cMun><xMun>${escaparXml(cidade)}</xMun>` +
    `<UF>SP</UF><CEP>${cep}</CEP>` +
    `<cPais>1058</cPais>` +
    (/^\d{6,14}$/.test(telefone) ? `<fone>${telefone}</fone>` : "") +
    `</enderEmit><IE>${inscricaoEstadual}</IE><CRT>1</CRT></emit>` +
    dest +
    itens +
    `<total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS>` +
    `<vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST>` +
    `<vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet>` +
    `<vProd>${corpo.valor_produtos}</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg>` +
    `<vDesc>${corpo.valor_desconto}</vDesc><vII>0.00</vII><vIPI>0.00</vIPI>` +
    `<vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS>` +
    `<vOutro>0.00</vOutro><vNF>${corpo.valor_total}</vNF>` +
    (corpo.valor_total_tributos ? `<vTotTrib>${corpo.valor_total_tributos}</vTotTrib>` : "") +
    `</ICMSTot>${simples ? grupoIbsCbsTotSimples(simples.total) : grupoIbsCbsTot(corpo.items)}</total>` +
    `<transp><modFrete>${escaparXml(corpo.modalidade_frete)}</modFrete></transp>` +
    `<pag>${pagamentos}</pag>` +
    (informacoes ? `<infAdic><infCpl>${escaparXml(informacoes)}</infCpl></infAdic>` : "") +
    // Sem infNFeSupl (QR Code): o porteiro monta no envio, com o CSC do cofre.
    `</infNFe></NFe>`
  );
}

// ---------------------------------------------------------------------------
// ASSINATURA — NÃO PRONTA NO APP (é feita na Edge Function).
//
// O app não assina o XML (XMLDSig, enveloped, sobre o infDPS/infNFe). Quem assina é a Edge Function, com o certificado do cofre
// (segredos_emissor_proprio_loja, ver desenho, seção 2.2). Este esboço recusa de propósito:
// é melhor falhar dizendo "não implementado" do que mandar XML sem assinar
// para a SEFAZ.
// ---------------------------------------------------------------------------

export function assinarXml(_xml: string): string {
  // O parâmetro existe pela assinatura (quem chama passa o XML), mas o
  // esboço recusa antes de usar: o `void` é para o lint não reclamar.
  void _xml;
  throw new EmissorProprioError(
    "Assinatura com certificado A1 ainda não implementada. " +
      "Sem ela, nenhuma nota sai pelo emissor próprio.",
  );
}

// ---------------------------------------------------------------------------
// CHAMADA AO PORTEIRO — espelha pedirAoPorteiro() de focusNfe.ts.
// O envelope é o mesmo, para o app tratar os dois emissores do mesmo jeito.
// ---------------------------------------------------------------------------

async function pedirAoPorteiroProprio(
  lojaId: string,
  pedido: Omit<PedidoEmissorProprio, "loja_id">,
): Promise<EnvelopeEmissorProprio> {
  const { data, error } = await supabase.functions.invoke("emissor-proprio", {
    body: { loja_id: lojaId, ...pedido },
  });

  if (error) {
    if (error instanceof FunctionsHttpError) {
      const resposta = error.context as Response;
      const corpo = (await resposta.json().catch(() => null)) as { erro?: string } | null;
      if (corpo?.erro) throw new EmissorProprioError(corpo.erro, resposta.status, corpo);
      // Sem o corpo do porteiro, um 404 quer dizer que a função nem existe
      // neste Supabase — é o passo de publicar o porteiro que faltou.
      if (resposta.status === 404) {
        throw new EmissorProprioError(
          "A emissão de teste ainda não foi ativada neste banco: falta publicar o porteiro do " +
            "emissor próprio (a função emissor-proprio) no Supabase. Avise quem cuida do sistema.",
          404,
        );
      }
      throw new EmissorProprioError(
        `O porteiro do emissor próprio respondeu com erro ${resposta.status}.`,
        resposta.status,
      );
    }
    throw new EmissorProprioError(
      "Não consegui falar com o servidor para emitir a nota de teste. Confira a internet e tente de novo.",
    );
  }
  return data as EnvelopeEmissorProprio;
}

// Quando o porteiro RECUSA (em vez de repassar), o corpo é { erro, motivo }.
// `motivo` é o que o código confere; `erro` é a frase pra pessoa ler.
export function motivoDaRecusaPropria(erro: unknown): string | null {
  if (!(erro instanceof EmissorProprioError)) return null;
  const corpo = erro.corpo as { motivo?: unknown } | null | undefined;
  return typeof corpo?.motivo === "string" ? corpo.motivo : null;
}

async function chamarEmissorProprio<T>(
  lojaId: string,
  pedido: Omit<PedidoEmissorProprio, "loja_id">,
): Promise<T> {
  const envelope = await pedirAoPorteiroProprio(lojaId, pedido);
  const dados = envelope.dados ?? null;
  if (!envelope.ok) {
    throw new EmissorProprioError(
      (dados as { mensagem?: string } | null)?.mensagem ??
        `O emissor próprio retornou erro ${envelope.status}`,
      envelope.status,
      dados,
    );
  }
  return dados as T;
}

function aguardar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// ENVIO mTLS — o transporte do emissor próprio (09/12/2026).
//
// O porteiro (`preparar`) valida, assina e devolve o pacote pronto; quem
// faz o POST mTLS é o processo principal do Electron, pela ponte
// `emissorMtlsEnviar` (ver electron/main.ts e electron/preload.ts), que é
// quem tem o `https` do Node.js. O certificado e a chave vivem só em
// memória — nunca vão para disco, log ou repositório — e o processo
// principal só aceita os dois hosts de homologação da SEFAZ.
//
// A interpretação da resposta é ESPELHO do porteiro (e do script de
// homologação): duplicação pequena, documentada nos três lugares — o
// porteiro continua sendo a referência do leiaute. Se a SEFAZ mudar o
// formato, os três mudam juntos.
// ---------------------------------------------------------------------------

/** O que a ponte IPC devolve: o status e o corpo cru da SEFAZ, como texto. */
export interface RespostaMtlsEmissor {
  status: number;
  corpoTexto: string;
}

function textoEntreXml(xml: string, tag: string): string {
  return xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] ?? "";
}

/** A mensagem de erro da SEFAZ, lida dos campos que ela costuma usar. */
export function mensagemDeErroSefaz(dados: unknown, status: number): string {
  if (dados && typeof dados === "object") {
    const d = dados as Record<string, unknown>;
    for (const campo of ["message", "mensagem", "erro", "error", "descricao", "detail"]) {
      if (typeof d[campo] === "string" && (d[campo] as string).trim()) return d[campo] as string;
    }
  }
  return `A SEFAZ recusou a nota (HTTP ${status}).`;
}

/**
 * Interpreta a resposta da SEFIN Nacional ao POST /SefinNacional/nfse.
 * 201 + chaveAcesso → autorizado; outro status → EmissorProprioError com
 * a mensagem da SEFAZ. Espelho do porteiro.
 */
export function interpretarRespostaNfsePropria(
  status: number,
  corpoTexto: string,
): RespostaEmissorProprio {
  let dados: unknown = null;
  try {
    dados = JSON.parse(corpoTexto) as unknown;
  } catch {
    // Corpo não-JSON: segue com null, e a mensagem genérica abaixo vale.
  }
  if (status === 201) {
    const chaveAcesso =
      dados && typeof dados === "object" && typeof (dados as Record<string, unknown>).chaveAcesso === "string"
        ? ((dados as Record<string, unknown>).chaveAcesso as string)
        : null;
    if (!chaveAcesso) {
      throw new EmissorProprioError(
        "A SEFAZ autorizou, mas a resposta veio sem a chave de acesso. Nada foi registrado.",
        status,
        dados,
      );
    }
    return { status: "autorizado", chave_nfe: chaveAcesso, chaveAcesso };
  }
  throw new EmissorProprioError(mensagemDeErroSefaz(dados, status), status, dados);
}

/**
 * Interpreta o retEnviNFe (SOAP) da SEFAZ-SP. 100/150 com protocolo e
 * chave → autorizado; outro cStat → EmissorProprioError com o xMotivo;
 * 103 (assíncrono) ou sem protocolo → erro. Espelho de
 * interpretarRespostaAutorizacaoNfce() do porteiro.
 */
export function interpretarRespostaNfcePropria(
  corpoTexto: string,
  statusHttp: number,
): RespostaEmissorProprio {
  // O cStat do lote (104) vem antes; o da nota é o de dentro do protNFe.
  const prot = corpoTexto.match(/<protNFe[\s>][\s\S]*?<\/protNFe>/)?.[0] ?? corpoTexto;
  const cStat = textoEntreXml(prot, "cStat");
  const xMotivo = textoEntreXml(prot, "xMotivo");
  if (cStat === "100" || cStat === "150") {
    const nProt = textoEntreXml(corpoTexto, "nProt");
    const chNFe = textoEntreXml(corpoTexto, "chNFe");
    if (!nProt || !chNFe) {
      throw new EmissorProprioError(
        "A SEFAZ autorizou, mas a resposta veio sem o protocolo. Nada foi registrado.",
        statusHttp,
      );
    }
    return {
      status: "autorizado",
      chave_nfe: chNFe,
      protocolo: nProt,
      status_sefaz: cStat,
      mensagem_sefaz: xMotivo,
    };
  }
  if (cStat === "103") {
    throw new EmissorProprioError(
      "A SEFAZ respondeu com recibo (modo assíncrono) — o emissor próprio só aceita a " +
        "resposta síncrona. Nada foi registrado.",
      statusHttp,
    );
  }
  if (cStat) {
    // B09-10 e B09-40: a SEFAZ tolera 5 minutos de diferença.
    const relogio =
      cStat === "703" || cStat === "704"
        ? " Confira a data, a hora e o fuso do relógio do computador (a diferença aceita é de 5 minutos) e emita de novo."
        : "";
    throw new EmissorProprioError(
      (xMotivo
        ? `A SEFAZ recusou a NFC-e (${cStat}): ${xMotivo}`
        : `A SEFAZ recusou a NFC-e (cStat ${cStat}).`) + relogio,
      statusHttp,
    );
  }
  throw new EmissorProprioError(
    `A SEFAZ respondeu sem o esperado (HTTP ${statusHttp}).`,
    statusHttp,
  );
}

/**
 * O XML de um campo gzip+base64 da resposta da SEFIN Nacional (a NFSe
 * no 201, `nfseXmlGZipB64`; o evento registrado, `eventoXmlGZipB64`).
 * Devolve null quando a resposta não traz o campo ou a decodificação
 * falha — quem chama decide o que fazer sem ele.
 */
export async function decodificarCampoGzipBase64(
  corpoTexto: string,
  campo: string,
): Promise<string | null> {
  let dados: unknown = null;
  try {
    dados = JSON.parse(corpoTexto) as unknown;
  } catch {
    return null;
  }
  const b64 =
    dados && typeof dados === "object" ? (dados as Record<string, unknown>)[campo] : null;
  if (typeof b64 !== "string" || !b64) return null;
  try {
    const binario = atob(b64);
    const bytes = Uint8Array.from(binario, (c) => c.charCodeAt(0));
    if (typeof DecompressionStream === "undefined") return null;
    const fluxo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(fluxo).text();
  } catch {
    return null;
  }
}

/**
 * O XML da NFSe autorizada, que a SEFIN devolve no 201 como
 * `nfseXmlGZipB64` (o XML gzip + base64). Devolve null quando a resposta
 * não traz o campo ou a decodificação falha — quem chama guarda, nesse
 * caso, o DPS assinado que foi enviado (ver emitirNFSePeloProprio).
 */
export async function decodificarNfseAutorizada(corpoTexto: string): Promise<string | null> {
  return decodificarCampoGzipBase64(corpoTexto, "nfseXmlGZipB64");
}

/**
 * O procNFe da NFC-e autorizada: a NFe assinada que foi enviada + o
 * protNFe que a SEFAZ devolveu no retEnviNFe. Sem protNFe na resposta
 * (não devia acontecer numa autorização), devolve o XML assinado.
 */
export function montarProcNfce(xmlAssinado: string, corpoSoap: string): string {
  const protNFe = corpoSoap.match(/<protNFe[\s>][\s\S]*?<\/protNFe>/)?.[0] ?? null;
  if (!protNFe) return xmlAssinado;
  const nfe = xmlAssinado.replace(/^\s*<\?xml[^?]*\?>\s*/, "");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">` +
    nfe +
    protNFe +
    `</nfeProc>`
  );
}

/**
 * Interpreta a consulta da NFS-e Nacional (GET /nfse/{chave}). 200 com
 * a NFSe (o mesmo gzip+base64 do 201) → autorizado, com o XML para
 * guardar; 404 → a SEFAZ não encontrou a nota. Espelho do porteiro.
 */
export async function interpretarRespostaConsultaNfsePropria(
  status: number,
  corpoTexto: string,
  chave: string,
): Promise<RespostaEmissorProprio> {
  if (status === 404) {
    throw new EmissorProprioError(
      "A SEFAZ não encontrou essa nota — ela pode não ter sido enviada, ou a chave está errada.",
      status,
    );
  }
  if (status !== 200) {
    let dados: unknown = null;
    try {
      dados = JSON.parse(corpoTexto) as unknown;
    } catch {
      // Corpo não-JSON: segue com null, e a mensagem genérica abaixo vale.
    }
    throw new EmissorProprioError(mensagemDeErroSefaz(dados, status), status, dados);
  }
  const xml = await decodificarNfseAutorizada(corpoTexto);
  if (!xml || !xml.includes(chave)) {
    throw new EmissorProprioError(
      "A consulta voltou sem o XML da nota. Nada foi registrado.",
      status,
    );
  }
  return { status: "autorizado", chave_nfe: chave, chaveAcesso: chave, xmlAutorizado: xml };
}

/**
 * Interpreta a consulta de protocolo da NFC-e (retConsSitNFe, SOAP).
 * cStat 100 → autorizado, com a chave e o protocolo; 101 → cancelada
 * (o mesmo status que a Focus devolve — a tela trata igual); outro
 * cStat → erro com o xMotivo. Espelho do porteiro.
 */
export function interpretarRespostaConsultaNfcePropria(
  corpoTexto: string,
  statusHttp: number,
): RespostaEmissorProprio {
  const cStat = textoEntreXml(corpoTexto, "cStat");
  const xMotivo = textoEntreXml(corpoTexto, "xMotivo");
  // 150 = autorizada fora do prazo; 101 e 151 = cancelada (151: fora do prazo).
  if (["100", "150", "101", "151"].includes(cStat)) {
    const nProt = textoEntreXml(corpoTexto, "nProt");
    const chNFe = textoEntreXml(corpoTexto, "chNFe");
    if (!chNFe) {
      throw new EmissorProprioError(
        "A SEFAZ respondeu à consulta sem a chave da nota. Nada foi registrado.",
        statusHttp,
      );
    }
    return {
      status: cStat === "100" || cStat === "150" ? "autorizado" : "cancelado",
      chave_nfe: chNFe,
      protocolo: nProt || undefined,
      status_sefaz: cStat,
      mensagem_sefaz: xMotivo,
    };
  }
  if (cStat) {
    throw new EmissorProprioError(
      xMotivo
        ? `A SEFAZ recusou a consulta da NFC-e (${cStat}): ${xMotivo}`
        : `A SEFAZ recusou a consulta da NFC-e (cStat ${cStat}).`,
      statusHttp,
    );
  }
  throw new EmissorProprioError(
    `A SEFAZ respondeu sem o esperado (HTTP ${statusHttp}).`,
    statusHttp,
  );
}

/**
 * Interpreta o registro do evento de cancelamento da NFS-e Nacional
 * (POST /nfse/{chave}/eventos). 200/201 com o evento registrado
 * (`eventoXmlGZipB64`, com o 101101) → cancelado. Espelho do porteiro.
 */
export async function interpretarRespostaEventoNfsePropria(
  status: number,
  corpoTexto: string,
  chave: string,
): Promise<RespostaEmissorProprio> {
  if (status !== 200 && status !== 201) {
    let dados: unknown = null;
    try {
      dados = JSON.parse(corpoTexto) as unknown;
    } catch {
      // Corpo não-JSON: segue com null, e a mensagem genérica abaixo vale.
    }
    throw new EmissorProprioError(mensagemDeErroSefaz(dados, status), status, dados);
  }
  const xml = await decodificarCampoGzipBase64(corpoTexto, "eventoXmlGZipB64");
  if (!xml || !xml.includes("101101") || !xml.includes(chave)) {
    throw new EmissorProprioError(
      "O cancelamento voltou sem o evento registrado. Confira a nota antes de tentar de novo.",
      status,
    );
  }
  return { status: "cancelado", chave_nfe: chave, chaveAcesso: chave };
}

/**
 * Interpreta a recepção do evento de cancelamento da NFC-e
 * (retEnvEvento, SOAP). cStat 135 → evento registrado e vinculado, a
 * nota está cancelada; outro cStat → erro com o xMotivo. Espelho do
 * porteiro.
 */
export function interpretarRespostaEventoNfcePropria(
  corpoTexto: string,
  statusHttp: number,
): RespostaEmissorProprio {
  // O 1º cStat do retEnvEvento é o do LOTE (128); o do cancelamento está
  // dentro do retEvento.
  const evento = corpoTexto.match(/<retEvento[\s>][\s\S]*?<\/retEvento>/)?.[0] ?? corpoTexto;
  const cStat = textoEntreXml(evento, "cStat");
  const xMotivo = textoEntreXml(evento, "xMotivo");
  // 155 = cancelamento homologado fora do prazo: a nota está cancelada.
  if (cStat === "135" || cStat === "155") {
    const chNFe = textoEntreXml(corpoTexto, "chNFe");
    if (!chNFe) {
      throw new EmissorProprioError(
        "A SEFAZ registrou o cancelamento, mas a resposta veio sem a chave da nota.",
        statusHttp,
      );
    }
    return { status: "cancelado", chave_nfe: chNFe, status_sefaz: cStat, mensagem_sefaz: xMotivo };
  }
  if (cStat) {
    throw new EmissorProprioError(
      xMotivo
        ? `A SEFAZ recusou o cancelamento da NFC-e (${cStat}): ${xMotivo}`
        : `A SEFAZ recusou o cancelamento da NFC-e (cStat ${cStat}).`,
      statusHttp,
    );
  }
  throw new EmissorProprioError(
    `A SEFAZ respondeu sem o esperado (HTTP ${statusHttp}).`,
    statusHttp,
  );
}

function pacoteMtlsValido(pacote: unknown): pacote is PacoteMtlsEmissorProprio {
  if (typeof pacote !== "object" || pacote === null) return false;
  const p = pacote as Record<string, unknown>;
  // O corpo pode ser vazio (a consulta da NFS-e é um GET, sem corpo); o
  // resto tem que vir preenchido — e o método, quando vem, é GET ou POST.
  if (p.metodo !== undefined && p.metodo !== "GET" && p.metodo !== "POST") return false;
  if (typeof p.corpo !== "string") return false;
  return ["certificadoPem", "chavePem", "url", "contentType"].every(
    (campo) => typeof p[campo] === "string" && (p[campo] as string).length > 0,
  );
}

function pacoteDeEnvioValido(pacote: unknown): pacote is PacoteDeEnvioEmissorProprio {
  if (!pacoteMtlsValido(pacote)) return false;
  const p = pacote as PacoteDeEnvioEmissorProprio;
  return (
    typeof p.xmlAssinado === "string" &&
    p.xmlAssinado.length > 0 &&
    typeof p.corpo === "string" &&
    p.corpo.length > 0
  );
}

/** Pede o pacote pronto ao porteiro (`preparar`) e confere se veio inteiro. */
async function prepararEnvio(
  lojaId: string,
  pedido: Omit<PedidoEmissorProprio, "loja_id">,
): Promise<PacoteDeEnvioEmissorProprio> {
  const pacote = await chamarEmissorProprio<PacoteDeEnvioEmissorProprio>(lojaId, pedido);
  if (!pacoteDeEnvioValido(pacote)) {
    throw new EmissorProprioError(
      "O porteiro devolveu um pacote de envio incompleto — a nota não foi enviada. Tente de novo.",
    );
  }
  return pacote;
}

/** Pede o pacote mTLS ao porteiro (`consultar`/`cancelar`) e confere se veio inteiro. */
async function pedirPacoteMtls(
  lojaId: string,
  pedido: Omit<PedidoEmissorProprio, "loja_id">,
): Promise<PacoteMtlsEmissorProprio> {
  const pacote = await chamarEmissorProprio<PacoteMtlsEmissorProprio>(lojaId, pedido);
  if (!pacoteMtlsValido(pacote)) {
    throw new EmissorProprioError(
      "O porteiro devolveu um pacote incompleto — nada foi enviado. Tente de novo.",
    );
  }
  return pacote;
}

/** Manda o pacote pronto pelo mTLS, na ponte do processo principal. */
async function enviarPacotePorMtls(
  pacote: PacoteMtlsEmissorProprio,
): Promise<RespostaMtlsEmissor> {
  const ponte = typeof window !== "undefined" ? window.sakuraApp?.emissorMtlsEnviar : undefined;
  if (!ponte) {
    throw new EmissorProprioError(
      "O envio pelo emissor próprio só funciona no programa instalado — o navegador não faz " +
        "mTLS. Abra o SSACE no computador da loja para emitir a nota de teste.",
    );
  }
  return ponte({
    metodo: pacote.metodo,
    url: pacote.url,
    corpo: pacote.corpo,
    contentType: pacote.contentType,
    certificadoPem: pacote.certificadoPem,
    chavePem: pacote.chavePem,
  });
}

// O mesmo padrão do `aguardarAutorizacao()` de focusNfe.ts: a emissão é
// assíncrona do lado da SEFAZ — consulta até sair de "processando", e se a
// espera vencer sai com a `ref` (EsperaVencidaError), nunca com erro comum,
// para ninguém emitir de novo e duplicar a nota.
//
// O caminho novo de emissão NÃO usa esta espera: o POST mTLS é síncrono e
// a resposta da SEFAZ já traz o resultado. Ela continua exportada para o
// fluxo de conferência manual ("Conferir de novo"), que pode voltar a
// consultar em loop — e para não perder o padrão Focus de espera.
export async function aguardarAutorizacaoPropria(
  consultar: () => Promise<RespostaEmissorProprio>,
  ref: string,
  tentativas: number,
): Promise<RespostaEmissorProprio> {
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
      if (motivoDaRecusaPropria(erro)) break;
    }
    if (i < tentativas - 1) await aguardar(intervaloMs);
  }
  const motivo = ultimaFalha
    ? "Não consegui conferir se a nota de teste saiu (a internet ou o servidor falhou). A nota já foi " +
      "enviada e pode sair autorizada"
    : "A SEFAZ está demorando mais que o normal pra responder. A nota de teste já foi enviada e " +
      "deve sair autorizada em instantes";
  throw new EsperaVencidaError(
    `${motivo} — não emita de novo. Espere um pouco e clique em "Conferir de novo": quando ` +
      "ela sair, o sistema registra aqui.",
    ref,
  );
}

// ---------------------------------------------------------------------------
// NOTA DUPLICADA — a resposta que se perde.
//
// O envio é síncrono, mas a internet pode cair DEPOIS de a SEFAZ autorizar e
// ANTES de a resposta chegar (ou o computador desligar no meio). Tratar isso
// como erro comum devolvia o "Confirmar emissão", e emitir de novo daria duas
// notas pra mesma venda. Regra: quem não sabe se a nota saiu não emite outra.
// O que identifica a nota é guardado antes do envio (`aoEnviar`), e
// `conferirEnvioProprio` pergunta à SEFAZ por ela.
// ---------------------------------------------------------------------------

export interface OpcoesEnvioProprio {
  /** Chamado com a nota pronta, logo ANTES do envio: é a hora de guardar. */
  aoEnviar?: (ref: string, envio: EnvioProprioGuardado) => void;
}

/** A chave da NFC-e (44 dígitos) ou o Id da DPS, lidos do XML que vai ser enviado. */
function identificadorDaNota(xml: string): string {
  return (
    xml.match(/<infNFe\b[^>]*\sId="NFe(\d{44})"/)?.[1] ??
    xml.match(/<infDPS\b[^>]*\sId="(DPS\d{42})"/)?.[1] ??
    ""
  );
}

// Falhas que acontecem antes de qualquer byte da nota sair: sem rede, ou o
// servidor não provou que é a SEFAZ. Só estas voltam a oferecer a emissão. O
// Electron escreve "self signed" sem o hífen do Node.
const A_NOTA_NAO_SAIU =
  /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|self[- ]signed certificate|unable to verify the first certificate|unable to get (?:local )?issuer certificate|certificate has expired|Hostname\/IP does not match|envio não permitido|Endereço de envio inválido/i;

/** A SEFAZ respondeu, mas a resposta não diz se a nota foi autorizada? */
function respostaNaoDizSeSaiu(tipo: "nfce" | "nfsen", { status, corpoTexto }: RespostaMtlsEmissor): boolean {
  const semCerteza = status >= 500 || status === 408;
  // Recusa da SEFIN é sempre 4xx: 2xx que não deu pra ler é nota que pode ter saído.
  if (tipo === "nfsen") return semCerteza || status < 400;
  const prot = corpoTexto.match(/<protNFe[\s>][\s\S]*?<\/protNFe>/)?.[0] ?? corpoTexto;
  const cStat = textoEntreXml(prot, "cStat");
  if (!cStat) return semCerteza || status < 400;
  if (cStat === "100" || cStat === "150") {
    return !textoEntreXml(corpoTexto, "nProt") || !textoEntreXml(corpoTexto, "chNFe");
  }
  // 103 e 105: o lote ficou na fila. 104 aqui: a parte da nota não veio inteira.
  // 204: esta mesma nota já está lá.
  return ["103", "104", "105", "204"].includes(cStat);
}

async function enviarNota<T>(
  tipo: "nfce" | "nfsen",
  ref: string,
  pacote: PacoteDeEnvioEmissorProprio,
  interpretar: (envio: RespostaMtlsEmissor) => T,
): Promise<{ envio: RespostaMtlsEmissor; resposta: T }> {
  const semResposta = (motivo: string) =>
    new EsperaVencidaError(
      `${motivo} A nota foi enviada e pode ter saído: não emita de novo. ` +
        'Clique em "Conferir de novo" pra perguntar à SEFAZ.',
      ref,
    );
  let envio: RespostaMtlsEmissor;
  try {
    envio = await enviarPacotePorMtls(pacote);
  } catch (erro) {
    if (erro instanceof EmissorProprioError) throw erro; // sem a ponte: nada saiu
    const texto = erro instanceof Error ? erro.message : String(erro);
    if (A_NOTA_NAO_SAIU.test(texto)) throw erro;
    throw semResposta("A conexão com a SEFAZ caiu antes da resposta.");
  }
  try {
    const resposta = interpretar(envio);
    return { envio, resposta };
  } catch (erro) {
    if (!respostaNaoDizSeSaiu(tipo, envio)) throw erro;
    throw semResposta(erro instanceof Error ? erro.message : "A SEFAZ respondeu sem o esperado.");
  }
}

// Quanto esperar pra acreditar em "essa nota não existe": o pedido pode ainda
// estar sendo processado. A SEFAZ recusa NFC-e com mais de 5 minutos de atraso
// (B09-40, 704); o dobro dá folga.
const ESPERA_PRA_DIZER_QUE_NAO_SAIU_MS = 10 * 60_000;

function notaNaoEncontrada(ref: string, agora: number): RespostaEmissorProprio {
  const enviadaEm = Number(ref.split("-").pop());
  if (!(agora - enviadaEm >= ESPERA_PRA_DIZER_QUE_NAO_SAIU_MS)) {
    return { status: "processando_autorizacao", ref };
  }
  return {
    status: "erro_autorizacao",
    ref,
    mensagem_sefaz: "A SEFAZ respondeu que essa nota não chegou lá. Nenhuma nota saiu: pode emitir de novo.",
  };
}

/**
 * Pergunta à SEFAZ por uma nota enviada cuja resposta se perdeu. Autorizada,
 * volta pronta pra registrar, com o XML. Só diz "pode emitir de novo" quando a
 * SEFAZ nega que a nota existe, e só depois da espera acima; qualquer outra
 * dúvida é erro, e a nota continua pendente.
 */
export async function conferirEnvioProprio(
  ref: string,
  lojaId: string,
  guardado: EnvioProprioGuardado,
  agora = Date.now(),
): Promise<RespostaEmissorProprio> {
  if (!refPropriaValida(ref)) throw new EmissorProprioError("Referência da nota de teste inválida.");
  const { identificador, xmlAssinado } = guardado;

  if (tipoPelaRefPropria(ref) === "nfce") {
    const pacote = await pedirPacoteMtls(lojaId, { acao: "consultar", tipo: "nfce", ref, chave: identificador });
    const envio = await enviarPacotePorMtls(pacote);
    // 217: a nota não consta na base da SEFAZ.
    if (textoEntreXml(envio.corpoTexto, "cStat") === "217") return notaNaoEncontrada(ref, agora);
    const resposta = interpretarRespostaConsultaNfcePropria(envio.corpoTexto, envio.status);
    if (resposta.chave_nfe !== identificador) {
      throw new EmissorProprioError("A SEFAZ respondeu sobre outra nota. Nada foi registrado.", envio.status);
    }
    return {
      ...resposta,
      ref,
      serie: String(Number(identificador.slice(22, 25))),
      numero: String(Number(identificador.slice(25, 34))),
      xmlAutorizado: montarProcNfce(xmlAssinado, envio.corpoTexto),
    };
  }

  const pacote = await pedirPacoteMtls(lojaId, { acao: "consultar", tipo: "nfsen", ref, dps: identificador });
  const envio = await enviarPacotePorMtls(pacote);
  // Só vale o 404 que a própria SEFIN escreveu (com código de erro): um 404 de
  // endereço errado ou de servidor no caminho não prova que a nota não saiu.
  if (envio.status === 404 && /"codigo"\s*:\s*"E\d+"/i.test(envio.corpoTexto)) {
    return notaNaoEncontrada(ref, agora);
  }
  const chave = envio.status === 200 ? envio.corpoTexto.match(/"chaveAcesso"\s*:\s*"(?:NFS)?(\w{50})"/)?.[1] : undefined;
  if (!chave) {
    throw new EmissorProprioError(
      `Não consegui confirmar na SEFAZ se a nota saiu (HTTP ${envio.status}). Não emita de novo.`,
      envio.status,
    );
  }
  const resposta = await consultarPeloProprio(ref, lojaId, chave);
  return { ...resposta, ref, numero: String(Number(identificador.slice(-15))) };
}

// ---------------------------------------------------------------------------
// VALIDAÇÕES REAPROVEITADAS — as mesmas de focusNfe.ts, com as mesmas
// mensagens: orçamento não emite, sem NCM não emite, documento do tomador
// conferido (este último já vem dentro de montarCorpoNFSeNacional, que joga
// erro antes de montar o corpo).
// ---------------------------------------------------------------------------

// Orçamento (#379) não tem número de OS e nunca emite nota: a nota é da
// venda, e orçamento ainda não é venda.
function numeroParaNotaPropria(ordem: { numero: number | null; status?: string }): number {
  if (ordem.numero === null || ordem.status === "orcamento" || ordem.status === "recusado") {
    throw new EmissorProprioError(
      "Orçamento não emite nota fiscal: aprove o orçamento (ele vira OS) e fature antes.",
    );
  }
  return ordem.numero;
}

// ---------------------------------------------------------------------------
// EMITIR / CONSULTAR / CANCELAR
//
// O fluxo novo é síncrono (09/12/2026): `preparar` no porteiro → POST
// mTLS pelo processo principal → a resposta da SEFAZ já traz o resultado,
// interpretada aqui. Nada de polling de `consultar` no caminho de emissão
// (o porteiro nem implementa `consultar`). O que falta para funcionar de
// verdade: o certificado A1 de teste no cofre e a Edge Function publicada
// — sem eles, o porteiro para na recusa e nada é enviado à SEFAZ.
// ---------------------------------------------------------------------------

const MENSAGEM_SEM_TOKEN =
  "Token do Focus NFe não configurado — cadastre em Configurações → Dados fiscais da loja.";

export async function emitirNFCePeloProprio(
  dados: DadosEmissaoNFCe,
  condicoes: CondicoesDoTeste,
  opcoes: OpcoesEmissaoNFCe & OpcoesEnvioProprio = {},
): Promise<RespostaEmissorProprio> {
  // Trava 1: no app, antes de montar qualquer coisa.
  travarSeNaoForTeste(condicoes);
  const { configuracaoFiscal, ordem } = dados;
  const numero = numeroParaNotaPropria(ordem);
  if (!configuracaoFiscal.focus_nfe_configurado) throw new EmissorProprioError(MENSAGEM_SEM_TOKEN);
  // Nenhuma nota sai sem NCM (#655): a tela já avisa antes, e esta é a
  // última trava, antes de pedir qualquer coisa ao porteiro.
  const semNcm = dados.itens.find((item) => !item.peca.ncm?.trim());
  if (semNcm) {
    throw new EmissorProprioError(
      `A peça "${semNcm.peca.descricao}" está sem NCM no cadastro: preencha pra sair na nota.`,
    );
  }

  const lojaId = configuracaoFiscal.loja_id;
  const ref = montarRefPropria(numero, "nfce");
  // Sem destinatário = o mesmo corpo de `montarDestinatarioNFCe(null)`: só o
  // cliente sai da nota; itens, pagamentos e totais são os mesmos.
  const corpo = montarCorpoNFCe(opcoes.semDestinatario ? { ...dados, cliente: null } : dados);
  // Numeração da NFC-e no protótipo: os últimos 9 dígitos do instante. Não
  // é a numeração de verdade — a numeração por loja/serie tem que vir do
  // servidor antes do primeiro envio real (risco R7 do levantamento: DPS
  // duplicada = recusa; sem a Focus, quem conta somos nós).
  const numeroNota = Number(String(Date.now()).slice(-9));
  const xml = montarNfceXml(corpo, configuracaoFiscal, { serie: 1, numero: numeroNota });

  const pacote = await prepararEnvio(lojaId, { acao: "preparar", tipo: "nfce", ref, xml });
  opcoes.aoEnviar?.(ref, { identificador: identificadorDaNota(xml), xmlAssinado: pacote.xmlAssinado });
  const { envio, resposta } = await enviarNota("nfce", ref, pacote, (e) =>
    interpretarRespostaNfcePropria(e.corpoTexto, e.status),
  );
  // O XML para guardar: o procNFe (NFe assinada + protocolo da SEFAZ).
  return { ...resposta, ref, numero: String(numeroNota), serie: "1", xmlAutorizado: montarProcNfce(pacote.xmlAssinado, envio.corpoTexto) };
}

export async function emitirNFSePeloProprio(
  dados: DadosEmissaoNFSe,
  condicoes: CondicoesDoTeste,
  opcoes: OpcoesEnvioProprio = {},
): Promise<RespostaEmissorProprio> {
  // Trava 1: no app, antes de montar qualquer coisa.
  travarSeNaoForTeste(condicoes);
  const { configuracaoFiscal, ordem } = dados;
  const numero = numeroParaNotaPropria(ordem);
  if (!configuracaoFiscal.focus_nfe_configurado) throw new EmissorProprioError(MENSAGEM_SEM_TOKEN);
  if (!configuracaoFiscal.codigo_municipio) {
    throw new EmissorProprioError(
      "Código do município da loja não configurado — cadastre em Configurações → Dados " +
        "fiscais da loja, seção \"Emissão de NFS-e\".",
    );
  }
  // Em branco vale o 14.01; só o formato estranho para a nota.
  if (!codigoTributacaoNacional(configuracaoFiscal.item_lista_servico || "14.01")) {
    throw new EmissorProprioError(
      "Item da lista de serviços (LC 116) da loja não configurado ou fora do formato \"14.01\" — " +
        "cadastre em Configurações → Dados fiscais da loja, seção \"Emissão de NFS-e\".",
    );
  }
  // A loja do Simples não manda a alíquota (ver `montarCorpoNFSeNacional`),
  // então só a de fora do Simples precisa dela cadastrada.
  if (configuracaoFiscal.regime_tributario !== "simples_nacional" && !configuracaoFiscal.aliquota_iss) {
    throw new EmissorProprioError(
      "Alíquota do ISS não configurada — cadastre em Configurações → Dados fiscais da loja, " +
        "seção \"Emissão de NFS-e\". Sem ela a nota sairia com ISS zerado.",
    );
  }

  const lojaId = configuracaoFiscal.loja_id;
  const agora = new Date();
  const ref = montarRefPropria(numero, "nfsen");
  // Número da DPS: os milissegundos desde 1970 (13 dígitos; o campo aceita
  // 15). Não se repete na mesma loja, que é o que o Ambiente Nacional confere
  // (série + número + município + CNPJ) — mesma regra do caminho Focus.
  const numeroDps = agora.getTime();
  const corpo = montarCorpoNFSeNacional(dados, { agora, numeroDps });
  // O montador garante versao="1.02" e indDest presente por conta própria:
  // o protótipo NÃO depende do PR #1300/#1299 (que ainda não está na main).
  const xml = montarDpsXml(corpo);

  const pacote = await prepararEnvio(lojaId, { acao: "preparar", tipo: "nfsen", ref, xml });
  opcoes.aoEnviar?.(ref, { identificador: identificadorDaNota(xml), xmlAssinado: pacote.xmlAssinado });
  const { envio, resposta } = await enviarNota("nfsen", ref, pacote, (e) =>
    interpretarRespostaNfsePropria(e.status, e.corpoTexto),
  );
  // O XML para guardar: a NFSe autorizada que a SEFIN devolveu no 201;
  // sem ela, o DPS assinado que foi enviado (o registro continua valendo,
  // com a chave nas colunas da tabela).
  const xmlAutorizado = (await decodificarNfseAutorizada(envio.corpoTexto)) ?? pacote.xmlAssinado;
  return { ...resposta, ref, numero: String(numeroDps), xmlAutorizado };
}

/**
 * Consulta a nota na SEFAZ, em duas partes como a emissão: o porteiro
 * monta o pacote de consulta (GET /nfse/{chave} na NFS-e, SOAP
 * consSitNFe na NFC-e) e o app envia pelo processo principal. A chave
 * vem do registro da nota — sem ela no pedido, o porteiro lê da tabela.
 */
export async function consultarPeloProprio(
  ref: string,
  lojaId: string,
  chave?: string,
): Promise<RespostaEmissorProprio> {
  if (!refPropriaValida(ref)) {
    throw new EmissorProprioError("Referência da nota de teste inválida.");
  }
  const tipo = tipoPelaRefPropria(ref);
  const pacote = await pedirPacoteMtls(lojaId, {
    acao: "consultar",
    tipo,
    ref,
    ...(chave ? { chave } : {}),
  });
  const envio = await enviarPacotePorMtls(pacote);
  if (tipo === "nfsen") {
    // A chave da consulta é a do pedido — ou a que está no endereço do
    // pacote (GET /nfse/{chave}), que o porteiro montou.
    const chaveConsulta = chave ?? pacote.url.split("/").pop() ?? "";
    return interpretarRespostaConsultaNfsePropria(envio.status, envio.corpoTexto, chaveConsulta);
  }
  return interpretarRespostaConsultaNfcePropria(envio.corpoTexto, envio.status);
}

export async function cancelarPeloProprio(
  ref: string,
  justificativa: string,
  lojaId: string,
  opcoes: { chave?: string; protocolo?: string } = {},
): Promise<RespostaEmissorProprio> {
  if (!refPropriaValida(ref)) {
    throw new EmissorProprioError("Referência da nota de teste inválida.");
  }
  const tipo = tipoPelaRefPropria(ref);
  const pacote = await pedirPacoteMtls(lojaId, {
    acao: "cancelar",
    tipo,
    ref,
    justificativa,
    ...(opcoes.chave ? { chave: opcoes.chave } : {}),
    ...(opcoes.protocolo ? { protocolo: opcoes.protocolo } : {}),
  });
  const envio = await enviarPacotePorMtls(pacote);
  if (tipo === "nfsen") {
    const chaveCancelada = opcoes.chave ?? pacote.url.split("/nfse/")[1]?.split("/")[0] ?? "";
    return interpretarRespostaEventoNfsePropria(envio.status, envio.corpoTexto, chaveCancelada);
  }
  return interpretarRespostaEventoNfcePropria(envio.corpoTexto, envio.status);
}

/**
 * Baixa o XML guardado de uma nota do emissor próprio (o que o
 * salvarArquivoEmitido subiu para o Storage). O DANFE o emissor próprio
 * ainda não guarda — o porteiro recusa com `sem_arquivo`.
 */
export async function baixarPeloProprio(
  ref: string,
  lojaId: string,
  arquivo: "xml" | "danfe",
): Promise<Blob> {
  if (!refPropriaValida(ref)) {
    throw new EmissorProprioError("Referência da nota de teste inválida.");
  }
  const envelope = await pedirAoPorteiroProprio(lojaId, {
    acao: "baixar",
    tipo: tipoPelaRefPropria(ref),
    ref,
    arquivo,
  });
  if (!envelope.ok || !envelope.conteudo_base64) {
    throw new EmissorProprioError(
      `Não foi possível baixar o arquivo da nota (HTTP ${envelope.status})`,
      envelope.status,
    );
  }
  const bytes = Uint8Array.from(atob(envelope.conteudo_base64), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: envelope.tipo_conteudo ?? "application/octet-stream" });
}

// Tipos do formato de requisição/resposta da API do Focus NFe. Baseado nos
// exemplos oficiais do repositório github.com/FocusNFe/javascript (NFCe/v2 e
// NFSe/v2) — os campos do corpo da requisição (NFCeCorpo/NFSeCorpo) são
// exatos, confirmados contra esses exemplos. Os campos da resposta
// (RespostaFocusNfe) que vêm sem asterisco de dúvida abaixo (status,
// status_sefaz, mensagem_sefaz, chave_nfe, numero, serie,
// caminho_xml_nota_fiscal, caminho_danfe) foram confirmados pra NFC-e — e,
// desde as emissões reais de NFS-e em produção (notas 10, 11 e 15), também
// pra NFS-e: a Focus NFe reusa o mesmo formato de resposta pros dois
// documentos, e o XML da NFS-e chegou e foi salvo por esse mesmo caminho.
//
// Destinatário pessoa jurídica na NFC-e: os nomes de campo abaixo
// (`cnpj_destinatario` e `indicador_inscricao_estadual_destinatario`) foram
// confirmados pelo suporte da Focus NFe em 03/09/2026 — não são chute. Junto
// veio a regra de que a inscrição estadual do destinatário NÃO deve ser
// enviada nesse caso, por isso não existe campo `inscricao_estadual_destinatario`
// aqui (ver PROJETO_STATUS.md, seção 8, item 1).

export interface RespostaFocusNfe {
  ref?: string;
  status: string;
  status_sefaz?: string;
  mensagem_sefaz?: string;
  mensagem?: string;
  erros?: { mensagem?: string; campo?: string }[];
  numero?: string;
  serie?: string;
  chave_nfe?: string;
  // Só no emissor próprio: a chave de acesso da NFS-e Nacional (o
  // `chaveAcesso` que a SEFIN devolve no 201) e o protocolo de
  // autorização da NFC-e (o `nProt` do retEnviNFe). A Focus não devolve
  // nenhum dos dois — por isso são opcionais.
  chaveAcesso?: string;
  protocolo?: string;
  caminho_xml_nota_fiscal?: string;
  caminho_danfe?: string;
  caminho_xml_cancelamento?: string;
  codigo_verificacao?: string;
  url?: string;
  // Só no emissor próprio: o XML da nota autorizada, pronto para guardar
  // no Storage (ver salvarArquivoEmitido, em lib/notasFiscais.ts). Na
  // NFS-e é a NFSe que a SEFIN devolve no 201 (o nfseXmlGZipB64
  // decodificado); na NFC-e é o procNFe (a NFe assinada + o protNFe da
  // resposta SOAP). Quando a SEFAZ não devolver o documento completo, é
  // o XML assinado que foi enviado — o registro continua valendo, com a
  // chave e o protocolo nas colunas da tabela.
  xmlAutorizado?: string;
  // Só na NFS-e Nacional: o endereço público do PDF (DANFSe). O programa
  // copia pra `caminho_danfe` na consulta (ver consultarNFSe).
  url_danfse?: string;
}

export interface ItemNFCe {
  numero_item: string;
  codigo_ncm: string;
  codigo_produto: string;
  descricao: string;
  quantidade_comercial: string;
  quantidade_tributavel: string;
  cfop: string;
  valor_unitario_comercial: string;
  valor_unitario_tributavel: string;
  valor_bruto: string;
  unidade_comercial: string;
  unidade_tributavel: string;
  icms_origem: string;
  icms_situacao_tributaria: string;
  icms_aliquota: string;
  icms_base_calculo: string;
  icms_modalidade_base_calculo: string;
  // Reforma Tributária (IBS/CBS) — valores confirmados com a contabilidade da
  // loja (Lucrare) pro período de transição de 2026, ver PROJETO_STATUS.md
  // seção 8, item 1: alíquotas ainda zeradas nessa fase, mas os campos
  // precisam ser enviados explicitamente (não dá pra omitir).
  ibs_cbs_situacao_tributaria: string;
  ibs_cbs_classificacao_tributaria: string;
  ibs_cbs_base_calculo: string;
  cbs_aliquota: string;
  cbs_valor: string;
  ibs_uf_aliquota: string;
  ibs_uf_valor: string;
  ibs_mun_aliquota: string;
  ibs_mun_valor: string;
  ibs_valor_total: string;
  // Tributos aproximados da linha (Lei 12.741/2012, #1040), texto com 2 casas
  // como no exemplo oficial da Focus (FocusNFe/php, nfce/v2/autorizar.php).
  // Só vai quando a loja do Simples informa a alíquota das peças.
  valor_total_tributos?: string;
}

export interface FormaPagamentoNFCe {
  forma_pagamento: string;
  valor_pagamento: string;
}

export interface NFCeCorpo {
  natureza_operacao: string;
  data_emissao: string;
  tipo_documento: string;
  presenca_comprador: string;
  consumidor_final: string;
  finalidade_emissao: string;
  cnpj_emitente: string;
  nome_destinatario: string;
  // Um dos dois, nunca os dois juntos: pessoa física manda `cpf_destinatario`,
  // pessoa jurídica manda `cnpj_destinatario` + o indicador de IE abaixo com
  // "9" (não contribuinte). Venda de balcão sem cliente identificado vai com
  // os três vazios/ausentes — é o "consumidor não identificado", válido na
  // NFC-e até o limite de valor da UF (em geral R$ 10.000,00).
  cpf_destinatario?: string;
  cnpj_destinatario?: string;
  indicador_inscricao_estadual_destinatario?: string;
  informacoes_adicionais_contribuinte?: string;
  // Tributos aproximados da nota inteira (vTotTrib dos totais, Lei 12.741/2012,
  // #1040): a soma do `valor_total_tributos` dos itens. Só vai com a alíquota.
  valor_total_tributos?: string;
  valor_produtos: string;
  valor_desconto: string;
  valor_total: string;
  forma_pagamento: string;
  icms_valor_total: string;
  modalidade_frete: string;
  items: ItemNFCe[];
  formas_pagamento: FormaPagamentoNFCe[];
}

export interface EnderecoNFSe {
  logradouro: string;
  numero: string;
  complemento?: string;
  bairro: string;
  codigo_municipio: string;
  uf: string;
  cep: string;
}

export interface NFSeCorpo {
  data_emissao: string;
  prestador: {
    cnpj: string;
    inscricao_municipal: string;
    codigo_municipio: string;
  };
  tomador: {
    cnpj?: string;
    cpf?: string;
    razao_social: string;
    email?: string;
    endereco?: EnderecoNFSe;
  };
  servico: {
    aliquota: number;
    discriminacao: string;
    iss_retido: string;
    item_lista_servico: string;
    codigo_tributario_municipio?: string;
    codigo_cnae: string;
    valor_servicos: number;
  };
}

// NFS-e pelo Padrão Nacional (#837), caminho `/v2/nfsen` da Focus NFe. O
// corpo é "achatado" (sem os objetos prestador/tomador/servico). Os nomes
// dos campos foram conferidos na documentação da Focus NFe em 29/10/2026:
// https://doc.focusnfe.com.br/reference/emitir_dps_nacional e a lista
// completa em https://campos.focusnfe.com.br/nfse_nacional/EmissaoDPSXml.html
// (ver docs/pendencias-e-futuro.md). Os números seguem o exemplo oficial (código
// IBGE e opções como número; CNPJ, CPF e CEP como texto de dígitos).
export interface NFSeNacionalCorpo {
  // Versão do leiaute da DPS Nacional. A Focus gera `1.01` por padrão (XSD
  // `DPS_v1.01.xsd`), mas o datatype `TVerNFSe` só aceita `1.00` e a
  // homologação recusa com E1235 ("The value '1.01' is invalid ...").
  // Enviamos `1.00` explícito pra forçar a versão válida.
  versao: "1.00";
  data_emissao: string;
  data_competencia: string;
  serie_dps: number;
  numero_dps: number;
  emitente_dps: number;
  codigo_municipio_emissora: number;
  cnpj_prestador: string;
  inscricao_municipal_prestador?: string;
  codigo_opcao_simples_nacional: number;
  regime_tributario_simples_nacional?: number;
  regime_especial_tributacao: number;
  cpf_tomador?: string;
  cnpj_tomador?: string;
  razao_social_tomador?: string; // só com CPF/CNPJ: sem documento a nota sai sem tomador
  email_tomador?: string;
  logradouro_tomador?: string;
  numero_tomador?: string;
  bairro_tomador?: string;
  codigo_municipio_tomador?: number;
  cep_tomador?: string;
  // indDest (#1299): obrigatório no infDPS desde a NT 009 (vem logo depois do
  // tomador e antes do serviço). 0 = o destinatário é o próprio tomador.
  indicador_destinatario: 0 | 1;
  codigo_municipio_prestacao: number;
  codigo_tributacao_nacional_iss: string;
  descricao_servico: string;
  valor_servico: number;
  tributacao_iss: number;
  tipo_retencao_iss: number;
  percentual_aliquota_relativa_municipio?: number;
  // pTotTribSN: percentual aproximado dos tributos do Simples (grupo totTrib).
  percentual_total_tributos_simples_nacional?: number;
}

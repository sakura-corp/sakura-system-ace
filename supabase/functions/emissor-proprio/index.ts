// Edge Function do Supabase — o "porteiro" do emissor próprio (frente C,
// só teste). Espelha supabase/functions/focus-nfe/index.ts: sem nenhum
// `import`, de propósito — o mesmo arquivo roda no Supabase (Deno) e no
// teste do Vitest (index.test.ts), que injeta um `fetch` de mentira.
//
// As 5 conferências do porteiro Focus, adaptadas (ver desenho, seção 2.1):
//   1. quem pede está logado e pode fazer aquilo naquela loja
//      (`pode_usar_emissor_proprio()`, chamada COMO O OPERADOR, com as
//      mesmas regras da `pode_usar_focus_nfe()`);
//   2. emitir: o CNPJ do DPS é o CNPJ da loja (lido do DPS/XML, antes de
//      assinar — não há mais corpo JSON da Focus);
//   3. cancelar: a nota está registrada como emitida PELO EMISSOR PRÓPRIO
//      por esta loja (o marcador é o infixo "-proprio-" da `ref`, conferido
//      em validarPedido — a coluna `emissor` em notas_fiscais_arquivos ainda
//      não existe; quando existir, somar `&emissor=eq.proprio` à consulta);
//   4. baixar: o arquivo é o que o emissor próprio guardou/gerou para aquela
//      `ref` — nunca um endereço mandado por quem pede;
//   5. o ambiente vem do cadastro da loja, E a liberação do teste vem do
//      banco. E só existe endereço de HOMOLOGAÇÃO no código: não há
//      endereço de produção para onde enviar, mesmo que as travas falhem.
//
// A resposta tem o mesmo envelope do porteiro Focus:
//   • 200 com { ok, status, dados } — o porteiro repassou, e `status` é o
//     da SEFAZ;
//   • outro código com { erro, motivo } — o porteiro recusou.
//
// O QUE FALTA (não esconder): a assinatura com o certificado A1 (assinarXml()
// recusa com "não implementado"), o cancelamento/consulta reais contra a
// SEFAZ e o registro da nota com o marcador de emissor. Sem a assinatura,
// a função recusa tudo no 501 sem_assinatura — que é o comportamento seguro.
// Nenhum XML sem assinar chega perto da SEFAZ.

export type AcaoPorteiroProprio = "emitir" | "consultar" | "cancelar" | "baixar";
export type TipoNotaPropria = "nfce" | "nfsen";

export interface Ambiente {
  env: (nome: string) => string | undefined;
  fetch: typeof fetch;
}

// ATENÇÃO: lista só de HOMOLOGAÇÃO, de propósito. Não existe entrada de
// produção aqui — nem como endereço, nem como caminho.
//
// Endereços conferidos em 09/12/2026:
// - NFC-e (SEFAZ-SP, homologação): portal oficial da SEFAZ-SP
//   (portal.fazenda.sp.gov.br/servicos/nfce/Paginas/WebServices.aspx):
//   NFeAutorizacao4, NFeRetAutorizacao4, NFeConsultaProtocolo4,
//   NFeRecepcaoEvento4 e NFeStatusServico4 em
//   homologacao.nfce.fazenda.sp.gov.br/ws/*.asmx (SOAP, versão 4.00).
// - NFS-e Nacional (SEFIN Nacional, Produção Restrita): POST
//   /SefinNacional/nfse com { dpsXmlGZipB64 } (DPS assinada, gzip + base64),
//   via mTLS com o certificado A1; consulta GET /SefinNacional/nfse/{chave};
//   cancelamento POST /SefinNacional/nfse/{chave}/eventos. Conferido em duas
//   implementações independentes que já rodaram o ciclo em produção restrita;
//   confirmar no Swagger oficial
//   (sefin.producaorestrita.nfse.gov.br/API/SefinNacional/docs/index)
//   antes do primeiro envio real.
export const HOSTS_SEFAZ_HOMOLOGACAO: Record<string, string> = {
  nfsen: "sefin.producaorestrita.nfse.gov.br",
  nfce: "homologacao.nfce.fazenda.sp.gov.br",
};

export const CAMINHOS_SEFAZ_HOMOLOGACAO: Record<string, Record<string, string>> = {
  nfsen: {
    emitir: "/SefinNacional/nfse",
    consultar: "/SefinNacional/nfse/",
    eventos: "/SefinNacional/nfse/",
  },
  nfce: {
    autorizacao: "/ws/NFeAutorizacao4.asmx",
    retAutorizacao: "/ws/NFeRetAutorizacao4.asmx",
    consultaProtocolo: "/ws/NFeConsultaProtocolo4.asmx",
    recepcaoEvento: "/ws/NFeRecepcaoEvento4.asmx",
    statusServico: "/ws/NFeStatusServico4.asmx",
  },
};

const HOSTS_PERMITIDOS = new Set(Object.values(HOSTS_SEFAZ_HOMOLOGACAO));

/** O endereço de homologação de um serviço, ou null se não for permitido. */
export function enderecoSefaz(tipo: TipoNotaPropria, servico: string): string | null {
  const host = HOSTS_SEFAZ_HOMOLOGACAO[tipo];
  const caminho = CAMINHOS_SEFAZ_HOMOLOGACAO[tipo]?.[servico];
  if (!host || !caminho || !HOSTS_PERMITIDOS.has(host)) return null;
  return `https://${host}${caminho}`;
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A `ref` própria: os<numero>-<tipo>-proprio-<timestamp>. Só letra, número,
// hífen e sublinhado: nada de barra, ponto ou interrogação que mudasse o
// endereço. Uma ref da Focus (sem "-proprio") NÃO passa aqui.
const REF_PROPRIA_VALIDA = /^os\d+-(nfce|nfsen)-proprio-\d+$/;

/** A versão do leiaute da DPS que o porteiro aceita (#1300). */
export const VERSAO_DPS_ACEITA = "1.00";

function responder(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function recusar(status: number, motivo: string, erro: string): Response {
  return responder(status, { erro, motivo });
}

function soDigitos(valor: unknown): string {
  return typeof valor === "string" ? valor.replace(/\D/g, "") : "";
}

interface Pedido {
  loja_id: string;
  acao: AcaoPorteiroProprio;
  tipo: TipoNotaPropria;
  ref: string;
  xml?: string;
  justificativa?: string;
  arquivo?: "xml" | "danfe";
}

/** Confere o formato do pedido. Devolve o pedido limpo ou a frase do erro. */
export function validarPedido(bruto: unknown): Pedido | string {
  if (typeof bruto !== "object" || bruto === null) return "Pedido vazio ou mal formado.";
  const p = bruto as Record<string, unknown>;

  if (typeof p.loja_id !== "string" || !UUID.test(p.loja_id)) return "Loja não informada.";
  if (p.acao !== "emitir" && p.acao !== "consultar" && p.acao !== "cancelar" && p.acao !== "baixar") {
    return "Ação desconhecida.";
  }
  if (p.tipo !== "nfce" && p.tipo !== "nfsen") return "Tipo de nota desconhecido.";
  if (typeof p.ref !== "string" || !REF_PROPRIA_VALIDA.test(p.ref)) {
    return "Referência da nota de teste inválida.";
  }

  const pedido: Pedido = { loja_id: p.loja_id, acao: p.acao, tipo: p.tipo, ref: p.ref };

  if (p.acao === "emitir") {
    if (typeof p.xml !== "string" || p.xml.trim() === "") {
      return "A nota chegou sem o DPS/XML.";
    }
    // NFS-e Nacional vai como DPS; NFC-e vai como XML da NFe. O campo é o
    // mesmo (`xml`); o que muda é a raiz que o porteiro confere.
    if (p.tipo === "nfsen" && !p.xml.includes("<DPS")) {
      return "A nota chegou sem o DPS.";
    }
    if (p.tipo === "nfce" && !p.xml.includes("<NFe")) {
      return "A nota chegou sem o XML da NFC-e.";
    }
    pedido.xml = p.xml;
  }
  if (p.acao === "cancelar") {
    const justificativa = typeof p.justificativa === "string" ? p.justificativa.trim() : "";
    if (justificativa.length < 15 || justificativa.length > 255) {
      return "A justificativa do cancelamento precisa ter de 15 a 255 caracteres.";
    }
    pedido.justificativa = justificativa;
  }
  if (p.acao === "baixar") {
    if (p.arquivo !== "xml" && p.arquivo !== "danfe") return "Arquivo desconhecido.";
    pedido.arquivo = p.arquivo;
  }
  return pedido;
}

/** O CNPJ do emitente/prestador dentro do DPS/XML. */
export function cnpjDoDps(dpsXml: string): string {
  // O DPS da NFS-e Nacional traz o prestador como <prest><CNPJ>...</CNPJ>.
  // A NFC-e (modelo 65) traz <emit><CNPJ>...</CNPJ>. Vale o primeiro que aparecer.
  const achado = dpsXml.match(/<(?:prest|emit)>\s*<CNPJ>(\d{14})<\/CNPJ>/);
  return achado ? achado[1] : "";
}

/** A versão do leiaute dentro do DPS/XML. Tem que ser "1.00" (#1300). */
export function versaoDoDps(dpsXml: string): string {
  return dpsXml.match(/<DPS[^>]*versao="([^"]+)"/)?.[1] ?? "";
}

/** O indDest tem que estar presente no DPS (#1299). */
export function temIndDest(dpsXml: string): boolean {
  return /<indDest>[01]<\/indDest>/.test(dpsXml);
}

/** A versão do leiaute dentro do XML da NFC-e. Tem que ser "4.00". */
export function versaoDoNfce(nfceXml: string): string {
  return nfceXml.match(/<infNFe[^>]*versao="([^"]+)"/)?.[1] ?? "";
}

/** O modelo dentro do XML da NFC-e. Tem que ser "65". */
export function modeloDoNfce(nfceXml: string): string {
  return nfceXml.match(/<mod>(\d+)<\/mod>/)?.[1] ?? "";
}

/**
 * ASSINATURA — NÃO IMPLEMENTADA.
 * Aqui entraria: ler o certificado A1 do cofre (segredos_emissor_proprio_loja),
 * assinar o XML (XMLDSig enveloped, RSA-SHA256, sobre o infDPS/infNFe, com o
 * certificado em <KeyInfo>) e devolver o XML assinado — com o prólogo UTF-8
 * prependido depois de assinar. Sem certificado não há emissão — e este
 * rascunho recusa em vez de mandar XML sem assinar.
 */
export function assinarXml(_xml: string): string {
  throw new Error("Assinatura com certificado A1 ainda não implementada.");
}

export async function atender(req: Request, amb: Ambiente): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return recusar(405, "metodo", "Use POST.");

  const supabaseUrl = amb.env("SUPABASE_URL");
  const anonKey = amb.env("SUPABASE_ANON_KEY");
  const serviceKey = amb.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return recusar(500, "configuracao", "Configuração do Supabase incompleta nesta função.");
  }

  const autorizacao = req.headers.get("Authorization") ?? "";
  if (!autorizacao.startsWith("Bearer ")) {
    return recusar(401, "sem_login", "Sessão inválida — faça login de novo.");
  }

  let bruto: unknown;
  try {
    bruto = await req.json();
  } catch {
    return recusar(400, "pedido", "Pedido vazio ou mal formado.");
  }
  const pedido = validarPedido(bruto);
  if (typeof pedido === "string") return recusar(400, "pedido", pedido);

  // ---- 1. quem pede pode? (como o próprio operador) -----------------------
  const permissao = await amb.fetch(`${supabaseUrl}/rest/v1/rpc/pode_usar_emissor_proprio`, {
    method: "POST",
    headers: { apikey: anonKey, Authorization: autorizacao, "Content-Type": "application/json" },
    body: JSON.stringify({ p_loja_id: pedido.loja_id, p_acao: pedido.acao }),
  });
  if (permissao.status === 401) {
    return recusar(401, "sem_login", "Sessão inválida — faça login de novo.");
  }
  // A função pode_usar_emissor_proprio() ainda NÃO EXISTE no banco (só o
  // esboço em rascunho-flag-teste.sql, não rodado): o PostgREST responde 404
  // e o porteiro recusa tudo com 403 e motivo claro — nunca deixa passar.
  if (permissao.status === 404) {
    return recusar(
      403,
      "funcao_permissao_ausente",
      "A regra de permissão do emissor próprio ainda não existe neste banco — " +
        "o porteiro recusa tudo até ela ser criada.",
    );
  }
  if (!permissao.ok || (await permissao.json()) !== true) {
    return recusar(
      403,
      "sem_permissao",
      pedido.acao === "cancelar"
        ? "Você não tem permissão para cancelar nota fiscal nesta loja (precisa do módulo Notas Fiscais)."
        : "Você não tem permissão para usar a emissão de nota fiscal nesta loja.",
    );
  }

  // ---- o que só o servidor sabe: CNPJ, ambiente e liberação do teste ------
  const comoServidor = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const lerTabela = async (caminho: string): Promise<Record<string, unknown>[] | null> => {
    const r = await amb.fetch(`${supabaseUrl}/rest/v1/${caminho}`, { headers: comoServidor });
    return r.ok ? ((await r.json()) as Record<string, unknown>[]) : null;
  };

  const loja = encodeURIComponent(pedido.loja_id);
  const fiscais = await lerTabela(
    `configuracoes_fiscais_loja?loja_id=eq.${loja}&select=cnpj,focus_nfe_ambiente`,
  );
  if (fiscais === null) {
    return recusar(502, "banco", "Não consegui ler os dados fiscais da loja agora. Tente de novo em instantes.");
  }

  const cnpjLoja = soDigitos(fiscais[0]?.cnpj);
  if (cnpjLoja.length !== 14) {
    return recusar(
      409,
      "sem_cnpj",
      "O CNPJ da loja não está cadastrado — preencha em Configurações → Dados fiscais da loja.",
    );
  }

  // ---- 5. trava de ambiente (a que vale) ----------------------------------
  // O ambiente vem do cadastro da loja, não do pedido. A liberação do teste
  // é lida à parte: a coluna emissor_proprio_teste_habilitado ainda NÃO
  // EXISTE no banco — se a leitura falhar, a loja não está liberada e o
  // porteiro recusa (fail-closed), em vez de quebrar com 502.
  const ambiente = fiscais[0]?.focus_nfe_ambiente === "producao" ? "producao" : "homologacao";
  const flag = await lerTabela(
    `configuracoes_fiscais_loja?loja_id=eq.${loja}&select=emissor_proprio_teste_habilitado`,
  );
  const testeLiberado = flag !== null && flag[0]?.emissor_proprio_teste_habilitado === true;
  if (ambiente !== "homologacao" || !testeLiberado) {
    return recusar(
      403,
      "producao",
      "O emissor próprio só funciona em homologação, no banco de teste. " +
        "Em produção, a nota sai pela Focus NFe.",
    );
  }
  const host = HOSTS_SEFAZ_HOMOLOGACAO[pedido.tipo];
  if (!HOSTS_PERMITIDOS.has(host)) {
    return recusar(500, "configuracao", "Endereço de homologação da SEFAZ não configurado.");
  }

  // ---- 2. emitir -----------------------------------------------------------
  if (pedido.acao === "emitir") {
    const xml = pedido.xml as string;
    if (cnpjDoDps(xml) !== cnpjLoja) {
      return recusar(403, "outra_empresa", "Essa nota não é desta loja — o CNPJ não bate com o cadastro.");
    }
    if (pedido.tipo === "nfsen") {
      // Lição do #1300, conferida também no servidor: o porteiro não confia
      // no app. Versão diferente de "1.00" não vai para a SEFAZ.
      if (versaoDoDps(xml) !== VERSAO_DPS_ACEITA) {
        return recusar(400, "versao_dps", "A DPS precisa estar na versão 1.00 do leiaute.");
      }
      // Lição do #1299, conferida também no servidor.
      if (!temIndDest(xml)) {
        return recusar(400, "sem_inddest", "A DPS precisa do indDest (destinatário).");
      }
    } else {
      if (versaoDoNfce(xml) !== "4.00") {
        return recusar(400, "versao_nfce", "A NFC-e precisa estar na versão 4.00 do leiaute.");
      }
      if (modeloDoNfce(xml) !== "65") {
        return recusar(400, "modelo_nfce", "O emissor próprio só emite NFC-e (modelo 65).");
      }
    }
    // Assinatura real: NÃO IMPLEMENTADA — este rascunho para aqui, de
    // propósito, em vez de mandar XML sem assinar para a SEFAZ.
    try {
      assinarXml(xml);
    } catch {
      return recusar(
        501,
        "sem_assinatura",
        "A assinatura com certificado A1 ainda não está pronta. Nenhuma nota foi enviada.",
      );
    }
    // Quando a assinatura existir, o envio é daqui para frente:
    // - NFS-e Nacional: POST https://<host>/SefinNacional/nfse com
    //   { dpsXmlGZipB64 } (XML assinado, gzip + base64), via mTLS com o A1;
    //   201 devolve { chaveAcesso, nfseXmlGZipB64 }.
    // - NFC-e: SOAP no /ws/NFeAutorizacao4.asmx, via mTLS com o A1.
    return responder(200, { ok: false, status: 501, dados: null });
  }

  // ---- 3. cancelar: só nota emitida PELO EMISSOR PRÓPRIO por esta loja ----
  if (pedido.acao === "cancelar") {
    // O marcador de emissor, hoje, é o infixo "-proprio-" da `ref` — só refs
    // próprias passam em validarPedido, então uma ref da Focus nunca chega
    // aqui. A coluna `emissor` em notas_fiscais_arquivos ainda não existe;
    // quando existir, somar `&emissor=eq.proprio` a esta consulta.
    const tipoNaTabela = pedido.tipo === "nfce" ? "nfe" : "nfse";
    const registradas = await lerTabela(
      `notas_fiscais_arquivos?loja_id=eq.${loja}&focus_nfe_ref=eq.${encodeURIComponent(pedido.ref)}` +
        `&tipo=eq.${tipoNaTabela}&select=id`,
    );
    if (registradas === null) {
      return recusar(502, "banco", "Não consegui conferir a nota agora. Tente de novo em instantes.");
    }
    if (registradas.length === 0) {
      return recusar(
        404,
        "nota_desconhecida",
        "Essa nota não está registrada como emitida pelo emissor próprio nesta loja — não dá pra cancelar por aqui.",
      );
    }
    // Cancelamento real contra a SEFAZ de homologação: NÃO IMPLEMENTADO.
    // NFS-e Nacional é o evento 101101 (POST /SefinNacional/nfse/{chave}/eventos);
    // NFC-e é o evento de cancelamento no /ws/NFeRecepcaoEvento4.asmx.
    return recusar(501, "sem_cancelamento", "O cancelamento pelo emissor próprio ainda não está pronto.");
  }

  // ---- consultar / baixar --------------------------------------------------
  // Consultar a SEFAZ de homologação e baixar o XML/DANFE do registro:
  // NÃO IMPLEMENTADOS neste protótipo. A consulta usaria o mesmo endereço
  // de homologação acima (GET /SefinNacional/nfse/{chave} na NFS-e;
  // NFeConsultaProtocolo4 na NFC-e); o download só serviria o arquivo
  // guardado para aquela `ref` (conferência 4 — nunca um endereço mandado
  // por quem pede).
  return recusar(501, "nao_implementado", "Esta ação do emissor próprio ainda não está pronta.");
}

// No Supabase (Deno), sobe o servidor. No teste (Node), `Deno` não existe e
// só a função `atender` é usada.
declare const Deno: {
  env: { get(nome: string): string | undefined };
  serve(tratar: (req: Request) => Promise<Response>): void;
};

if (typeof Deno !== "undefined") {
  Deno.serve((req) =>
    atender(req, { env: (nome) => Deno.env.get(nome), fetch: (...args) => fetch(...args) }).catch(
      (erro: unknown) =>
        recusar(
          500,
          "inesperado",
          erro instanceof Error ? erro.message : "Erro inesperado no porteiro do emissor próprio.",
        ),
    ),
  );
}

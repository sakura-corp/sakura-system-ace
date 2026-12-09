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
// O QUE FALTA (não esconder): o cancelamento/consulta reais contra a
// SEFAZ e o registro da nota com o marcador de emissor. A assinatura
// XMLDSig existe, e o envio da DPS (NFS-e Nacional, mTLS) e o envio SOAP
// da NFC-e existem — mas o Edge Runtime (Deno) não oferece mTLS que
// funcione (`Deno.createHttpClient` falha por dentro, conferido em
// homologação 09/12/2026), então o `emitir` devolve 501 `sem_mtls`
// neste runtime. O caminho que funciona é o `preparar`: o porteiro
// valida, assina e devolve o pacote pronto (XML assinado, certificado e
// chave em PEM, endereço da SEFAZ e corpo pronto), e quem chama — o app
// SSACE, em Node.js, ou o script de homologação — faz o POST mTLS com
// `https` e interpreta a resposta da SEFAZ. A NFC-e ainda trava no
// `sem_csc` enquanto não houver CSC/ID Token de homologação no cofre —
// o porteiro nunca envia XML sem QR Code. Sem certificado no cofre, a
// função recusa no 501 sem_assinatura — nenhum XML sem assinar chega
// perto da SEFAZ.

// O envio (mTLS) NÃO acontece no Edge Runtime: o Supabase Edge (Deno)
// não oferece `Deno.createHttpClient` que funcione — ele falha por dentro
// ("Cannot read properties of undefined (reading 'bind')", conferido em
// homologação 09/12/2026). Por isso o porteiro tem DUAS ações de emissão:
//
// • `emitir`: assina e envia (só funciona num runtime com mTLS —
//   mantida por compatibilidade; neste runtime devolve 501 `sem_mtls`).
// • `preparar`: valida, assina e devolve o pacote pronto para o envio —
//   o XML assinado, o certificado e a chave (PEM), o endereço da SEFAZ e
//   o corpo pronto. Quem chama (o app SSACE, em Node.js, ou o script de
//   homologação, também Node.js) faz o POST mTLS com `https` e interpreta
//   a resposta da SEFAZ. O certificado é do próprio emissor (a chave da
//   loja, no cofre, lida só pelo service_role) e só é devolvido a quem
//   está logado e tem permissão de emitir naquela loja — o mesmo controle
//   do `emitir`. A chave é usada em memória por quem chama e descartada;
//   nunca vai para disco, log ou repositório.
export type AcaoPorteiroProprio = "emitir" | "preparar" | "consultar" | "cancelar" | "baixar";
export type TipoNotaPropria = "nfce" | "nfsen";

export interface Ambiente {
  env: (nome: string) => string | undefined;
  fetch: typeof fetch;
  /**
   * Cria um fetch que apresenta o certificado do cliente (mTLS) — Deno.
   * O certificado e a chave chegam em PEM; o `cert`/`key` do
   * Deno.createHttpClient aceitam X.509 v3 RSA (o A1 é RSA 2048).
   * Null = o ambiente não oferece mTLS. `{ ok: false }` = tentou criar o
   * cliente e falhou — e o `erro` diz o motivo (nunca o certificado, a
   * chave ou a senha), para o porteiro devolver o motivo no `sem_mtls`
   * em vez de engolir a causa.
   */
  clienteMtls?: (certPem: string, chavePem: string) => ResultadoMtls | null;
}

/** O resultado de tentar criar o cliente mTLS. */
export type ResultadoMtls =
  | { ok: true; fetch: typeof fetch; fechar?: () => void }
  | { ok: false; erro: string };

/**
 * O `clienteMtls` do Deno: cria o cliente UMA VEZ por chamada com
 * Deno.createHttpClient({ cert, key }) e devolve o motivo quando falha —
 * API inexistente no runtime, certificado ou chave recusados. O motivo é
 * só a mensagem do erro: nenhum segredo passa por aqui.
 */
export function clienteMtlsDeno(certPem: string, chavePem: string): ResultadoMtls {
  if (typeof Deno === "undefined" || typeof Deno.createHttpClient !== "function") {
    return {
      ok: false,
      erro: "Deno.createHttpClient não existe neste ambiente (o runtime não oferece mTLS).",
    };
  }
  try {
    const cliente = Deno.createHttpClient({ cert: certPem, key: chavePem });
    return { ok: true, fetch: cliente.fetch.bind(cliente), fechar: () => cliente.close() };
  } catch (erro) {
    return {
      ok: false,
      erro: erro instanceof Error ? erro.message : "falha ao criar o cliente mTLS.",
    };
  }
}

/**
 * Pede o cliente mTLS ao ambiente (`amb.clienteMtls`) e transforma
 * qualquer falha — função ausente, null, `{ ok: false }` ou exceção —
 * num `{ ok: false, erro }` com o motivo. O envio (DPS ou NFC-e) usa
 * sempre este caminho, para o `sem_mtls` carregar a causa.
 */
export function obterClienteMtls(
  amb: Ambiente,
  certPem: string,
  chavePem: string,
): ResultadoMtls {
  if (!amb.clienteMtls) {
    return { ok: false, erro: "o ambiente não oferece um cliente mTLS." };
  }
  try {
    const resultado = amb.clienteMtls(certPem, chavePem);
    if (resultado === null) {
      return { ok: false, erro: "o ambiente não oferece um cliente mTLS." };
    }
    return resultado;
  } catch (erro) {
    return {
      ok: false,
      erro: erro instanceof Error ? erro.message : "falha ao criar o cliente mTLS.",
    };
  }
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
export const VERSAO_DPS_ACEITA = "1.02";

function responder(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function recusar(status: number, motivo: string, erro: string, detalhe?: string): Response {
  return responder(status, {
    erro,
    motivo,
    ...(detalhe ? { detalhe } : {}),
  });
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
  if (
    p.acao !== "emitir" &&
    p.acao !== "preparar" &&
    p.acao !== "consultar" &&
    p.acao !== "cancelar" &&
    p.acao !== "baixar"
  ) {
    return "Ação desconhecida.";
  }
  if (p.tipo !== "nfce" && p.tipo !== "nfsen") return "Tipo de nota desconhecido.";
  if (typeof p.ref !== "string" || !REF_PROPRIA_VALIDA.test(p.ref)) {
    return "Referência da nota de teste inválida.";
  }

  const pedido: Pedido = { loja_id: p.loja_id, acao: p.acao, tipo: p.tipo, ref: p.ref };

  // `preparar` é a emissão em duas partes: valida e assina aqui, e quem
  // chama faz o envio mTLS (o Edge Runtime não oferece mTLS). O XML tem
  // as mesmas exigências do `emitir`.
  if (p.acao === "emitir" || p.acao === "preparar") {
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

// ---------------------------------------------------------------------------
// ASSINATURA XMLDSig (enveloped, RSA-SHA256, C14N inclusiva).
//
// O porteiro lê o certificado A1 e a chave do cofre
// (segredos_emissor_proprio_loja, só o service_role lê) e assina o XML
// antes de enviar — o app NUNCA vê o certificado. O cofre guarda o
// certificado em DER e a chave em PKCS#8 DER (extraídos do .pfx uma vez,
// fora daqui): a função não sabe abrir PKCS#12, e o WebCrypto não tem
// 3DES — então o .pfx + senha ficam no cofre só como origem, e o que a
// função usa é o material já extraído.
//
// O arquivo continua sem `import`, de propósito: o mesmo arquivo roda no
// Supabase (Deno) e no teste do Vitest (index.test.ts). Tudo aqui é
// TypeScript puro + WebCrypto (crypto.subtle) + CompressionStream.
//
// Parâmetros (Manual Integrado da NFS-e Nacional / NT 009):
// - Canonicalização: C14N inclusiva, sem comentários
//   (http://www.w3.org/TR/2001/REC-xml-c14n-20010315).
// - Assinatura: RSA-SHA256
//   (http://www.w3.org/2001/04/xmldsig-more#rsa-sha256).
// - Digest: SHA-256 (http://www.w3.org/2001/04/xmlenc#sha256).
// - Transforms da referência: enveloped-signature, depois C14N.
// - KeyInfo: só o certificado final (X509Certificate, DER em base64).
// - A assinatura usa o namespace padrão (sem prefixo).
// ---------------------------------------------------------------------------

function base64ParaBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesParaBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ParaArrayBuffer(b64: string): ArrayBuffer {
  return base64ParaBytes(b64).buffer as ArrayBuffer;
}

async function sha256Base64(dados: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", dados as unknown as BufferSource);
  return bytesParaBase64(new Uint8Array(digest));
}

/** DER em base64 -> PEM com o rótulo dado. */
export function derB64ParaPem(b64: string, rotulo: string): string {
  const limpo = b64.replace(/\s/g, "");
  const linhas = limpo.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${rotulo}-----\n${linhas.join("\n")}\n-----END ${rotulo}-----`;
}

// --- XML mínimo: parser + C14N inclusiva (sem comentários) ---
//
// Só o necessário para o XML que o montador gera: elementos sem prefixo,
// atributos com aspas, texto, refs de entidade. Sem DTD, PI, CDATA ou
// comentário — o montador não gera nenhum deles. O parser resolve as
// entidades (o texto canônico é o texto decodificado, re-escapado pela
// regra da C14N) e acompanha o namespace padrão em vigor em cada elemento.

type NoXml =
  | { tipo: "texto"; texto: string }
  | {
      tipo: "elemento";
      nome: string;
      atributos: Array<{ nome: string; valor: string }>;
      filhos: NoXml[];
      /** O namespace padrão em vigor neste elemento (herdado do ancestral). */
      nsPadrao: string | null;
    };

type ElementoXml = Extract<NoXml, { tipo: "elemento" }>;

const ENTIDADES_XML: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodificarEntidades(texto: string): string {
  return texto.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (_m, ref: string) => {
    if (ref.startsWith("#x") || ref.startsWith("#X")) {
      return String.fromCodePoint(parseInt(ref.slice(2), 16));
    }
    if (ref.startsWith("#")) {
      return String.fromCodePoint(parseInt(ref.slice(1), 10));
    }
    return ENTIDADES_XML[ref] ?? `&${ref};`;
  });
}

/** Parser mínimo de XML. Devolve o elemento raiz. */
export function parseXml(xml: string): ElementoXml {
  let pos = 0;
  const raiz: NoXml[] = [];
  const pilha: Array<{ no: ElementoXml; nsPadrao: string | null }> = [];
  let nsAtual: string | null = null;

  const empilharTexto = (texto: string) => {
    if (texto === "") return;
    const alvo = pilha.length ? pilha[pilha.length - 1].no.filhos : raiz;
    alvo.push({ tipo: "texto", texto: decodificarEntidades(texto) });
  };

  while (pos < xml.length) {
    const lt = xml.indexOf("<", pos);
    if (lt === -1) {
      empilharTexto(xml.slice(pos));
      break;
    }
    if (lt > pos) empilharTexto(xml.slice(pos, lt));
    if (xml.startsWith("<!--", lt)) {
      const fim = xml.indexOf("-->", lt + 4);
      if (fim === -1) throw new Error("XML mal formado: comentário sem fim.");
      pos = fim + 3;
      continue;
    }
    if (xml.startsWith("<?", lt)) {
      const fim = xml.indexOf("?>", lt + 2);
      if (fim === -1) throw new Error("XML mal formado: PI sem fim.");
      pos = fim + 2;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt) || xml.startsWith("<!", lt)) {
      throw new Error("XML com CDATA ou DTD não suportado pelo assinador.");
    }
    const gt = xml.indexOf(">", lt);
    if (gt === -1) throw new Error("XML mal formado: tag sem fim.");
    const dentro = xml.slice(lt + 1, gt);
    if (dentro.startsWith("/")) {
      const nome = dentro.slice(1).trim();
      const topo = pilha.pop();
      if (!topo || topo.no.nome !== nome) {
        throw new Error(`XML mal formado: fechamento de <${nome}> sem abertura.`);
      }
      nsAtual = pilha.length ? pilha[pilha.length - 1].nsPadrao : null;
      pos = gt + 1;
      continue;
    }
    const autoFechada = dentro.endsWith("/");
    const corpo = autoFechada ? dentro.slice(0, -1) : dentro;
    const mNome = corpo.match(/^\s*([^\s/>]+)/);
    if (!mNome) throw new Error("XML mal formado: tag sem nome.");
    const nome = mNome[1];
    const atributos: Array<{ nome: string; valor: string }> = [];
    let nsDoElemento = nsAtual;
    const resto = corpo.slice(mNome[0].length);
    const reAttr = /([^\s=/>]+)\s*=\s*("[^"]*"|'[^']*')/g;
    let mAttr: RegExpExecArray | null;
    while ((mAttr = reAttr.exec(resto)) !== null) {
      const nomeAttr = mAttr[1];
      const valorBruto = mAttr[2].slice(1, -1);
      if (nomeAttr === "xmlns") {
        // Declaração de namespace: vira o ns em vigor, não atributo comum.
        nsDoElemento = decodificarEntidades(valorBruto);
      } else if (!nomeAttr.includes(":")) {
        atributos.push({ nome: nomeAttr, valor: decodificarEntidades(valorBruto) });
      }
      // xmlns:prefixo não existe no XML do montador; ignora.
    }
    const elemento: ElementoXml = {
      tipo: "elemento",
      nome,
      atributos,
      filhos: [],
      nsPadrao: nsDoElemento,
    };
    const alvo = pilha.length ? pilha[pilha.length - 1].no.filhos : raiz;
    alvo.push(elemento);
    if (!autoFechada) {
      pilha.push({ no: elemento, nsPadrao: nsDoElemento });
      nsAtual = nsDoElemento;
    }
    pos = gt + 1;
  }
  if (pilha.length) throw new Error("XML mal formado: tag sem fechamento.");
  const elementoRaiz = raiz.find((n): n is ElementoXml => n.tipo === "elemento");
  if (!elementoRaiz) throw new Error("XML sem elemento raiz.");
  return elementoRaiz;
}

function escaparTextoC14n(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r/g, "&#13;");
}

function escaparAtributoC14n(valor: string): string {
  return valor
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#9;")
    .replace(/\n/g, "&#10;")
    .replace(/\r/g, "&#13;");
}

/**
 * C14N inclusiva, sem comentários, do nó dado. `nsRenderizados` carrega os
 * namespaces já declarados num ancestral da saída: o ápice rende o seu
 * (o namespace em vigor, herdado de fora da subárvore, tem que aparecer
 * nele), e os descendentes não repetem.
 */
export function canonicalizar(no: NoXml, nsRenderizados: Set<string>): string {
  if (no.tipo === "texto") return escaparTextoC14n(no.texto);
  let saida = `<${no.nome}`;
  const nsNovos = new Set(nsRenderizados);
  if (no.nsPadrao !== null && !nsNovos.has(no.nsPadrao)) {
    saida += ` xmlns="${escaparAtributoC14n(no.nsPadrao)}"`;
    nsNovos.add(no.nsPadrao);
  }
  const atributos = [...no.atributos].sort((a, b) => (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0));
  for (const attr of atributos) {
    saida += ` ${attr.nome}="${escaparAtributoC14n(attr.valor)}"`;
  }
  saida += ">";
  for (const filho of no.filhos) saida += canonicalizar(filho, nsNovos);
  saida += `</${no.nome}>`;
  return saida;
}

function encontrarElemento(no: NoXml, nome: string): ElementoXml | null {
  if (no.tipo === "elemento") {
    if (no.nome === nome) return no;
    for (const filho of no.filhos) {
      const achado = encontrarElemento(filho, nome);
      if (achado) return achado;
    }
  }
  return null;
}

export interface CredenciaisAssinatura {
  /** Certificado X.509 em DER, base64 (vai para o KeyInfo). */
  certificadoDerB64: string;
  /** Chave privada em PKCS#8 DER, sem criptografia, base64. */
  chavePkcs8DerB64: string;
}

const NS_XMLDSIG = "http://www.w3.org/2000/09/xmldsig#";
const ALG_C14N = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const ALG_RSA_SHA256 = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
const ALG_SHA256 = "http://www.w3.org/2001/04/xmlenc#sha256";
const ALG_ENVELOPED = "http://www.w3.org/2000/09/xmldsig#enveloped-signature";

/**
 * Assina o XML (DPS ou NFC-e) com XMLDSig enveloped e devolve o XML com o
 * <Signature> como último filho do infDPS/infNFe. O digest é calculado
 * sobre o elemento ANTES de inserir a assinatura (o transform
 * enveloped-signature a removeria de qualquer jeito), e a assinatura é
 * sobre o SignedInfo canonicalizado.
 */
export async function assinarXml(xml: string, cred: CredenciaisAssinatura): Promise<string> {
  const ehDps = xml.includes("<infDPS");
  const nomeElemento = ehDps ? "infDPS" : "infNFe";
  const idMatch = xml.match(new RegExp(`<${nomeElemento}[^>]*\\sId="([^"]+)"`));
  if (!idMatch) throw new Error(`Não achei o Id do ${nomeElemento} no XML.`);
  const id = idMatch[1];

  const raiz = parseXml(xml);
  const alvo = encontrarElemento(raiz, nomeElemento);
  if (!alvo) throw new Error(`Não achei o elemento ${nomeElemento} no XML.`);

  const canonAlvo = canonicalizar(alvo, new Set());
  const digest = await sha256Base64(new TextEncoder().encode(canonAlvo));

  // O SignedInfo já é escrito na forma canônica (tags explícitas, um
  // atributo por elemento, xmlns no ápice) — o parse + canonicalizar
  // abaixo é a conferência de que ele é, de fato, a própria C14N.
  const signedInfo =
    `<SignedInfo xmlns="${NS_XMLDSIG}">` +
    `<CanonicalizationMethod Algorithm="${ALG_C14N}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="${ALG_RSA_SHA256}"></SignatureMethod>` +
    `<Reference URI="#${id}">` +
    `<Transforms>` +
    `<Transform Algorithm="${ALG_ENVELOPED}"></Transform>` +
    `<Transform Algorithm="${ALG_C14N}"></Transform>` +
    `</Transforms>` +
    `<DigestMethod Algorithm="${ALG_SHA256}"></DigestMethod>` +
    `<DigestValue>${digest}</DigestValue>` +
    `</Reference></SignedInfo>`;

  const canonSignedInfo = canonicalizar(parseXml(signedInfo), new Set());
  const chave = await crypto.subtle.importKey(
    "pkcs8",
    base64ParaArrayBuffer(cred.chavePkcs8DerB64),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const assinatura = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    chave,
    new TextEncoder().encode(canonSignedInfo),
  );
  const assinaturaB64 = bytesParaBase64(new Uint8Array(assinatura));

  const signature =
    `<Signature xmlns="${NS_XMLDSIG}">${signedInfo}` +
    `<SignatureValue>${assinaturaB64}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${cred.certificadoDerB64}</X509Certificate></X509Data></KeyInfo></Signature>`;

  const fechamento = `</${nomeElemento}>`;
  const idx = xml.lastIndexOf(fechamento);
  if (idx === -1) throw new Error(`Não achei o fechamento de ${nomeElemento} no XML.`);
  // A Signature é irmã do infDPS/infNFe (filha da raiz DPS/NFe), não filha
  // dele: o esquema da SEFAZ recusa Signature dentro do infDPS (E1235 na
  // homologação de 09/12/2026). O digest é sobre o infDPS sem a assinatura
  // de qualquer jeito, então a posição não muda a criptografia.
  const fim = idx + fechamento.length;
  return xml.slice(0, fim) + signature + xml.slice(fim);
}

/** Lê o certificado e a chave do cofre (só o service_role lê). Null = sem certificado. */
async function lerSegredo(
  lojaId: string,
  supabaseUrl: string,
  serviceKey: string,
  fetchFn: typeof fetch,
): Promise<CredenciaisAssinatura | null> {
  const url =
    `${supabaseUrl}/rest/v1/segredos_emissor_proprio_loja?loja_id=eq.${encodeURIComponent(lojaId)}` +
    `&select=certificado_der_base64,chave_privada_pkcs8_base64`;
  const r = await fetchFn(url, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!r.ok) return null;
  const linhas = (await r.json().catch(() => null)) as Array<Record<string, unknown>> | null;
  const linha = linhas?.[0];
  const cert = typeof linha?.certificado_der_base64 === "string" ? linha.certificado_der_base64 : "";
  const chave = typeof linha?.chave_privada_pkcs8_base64 === "string" ? linha.chave_privada_pkcs8_base64 : "";
  if (!cert || !chave) return null;
  return { certificadoDerB64: cert, chavePkcs8DerB64: chave };
}

async function gzipBase64(texto: string): Promise<string> {
  const stream = new Blob([new TextEncoder().encode(texto)])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  return bytesParaBase64(new Uint8Array(buf));
}

function mensagemDeErroSefaz(dados: unknown, status: number): string {
  if (dados && typeof dados === "object") {
    const d = dados as Record<string, unknown>;
    for (const campo of ["message", "mensagem", "erro", "error", "descricao", "detail"]) {
      if (typeof d[campo] === "string" && (d[campo] as string).trim()) return d[campo] as string;
    }
  }
  return `A SEFAZ recusou a nota (HTTP ${status}).`;
}

/**
 * Envia a DPS assinada à SEFIN Nacional (Produção Restrita) por mTLS com o
 * A1. O Deno não tem fetch com certificado de cliente; o caminho é o
 * Deno.createHttpClient({ cert, key }) — sem ele, não há envio. Quando o
 * cliente não sai, o 501 `sem_mtls` carrega o motivo em `erro` e `detalhe`
 * (nunca o certificado, a chave ou a senha).
 */
async function enviarDpsAssinada(
  xmlAssinado: string,
  cred: CredenciaisAssinatura,
  amb: Ambiente,
): Promise<{ status: number; dados: unknown }> {
  const cliente = obterClienteMtls(
    amb,
    derB64ParaPem(cred.certificadoDerB64, "CERTIFICATE"),
    derB64ParaPem(cred.chavePkcs8DerB64, "PRIVATE KEY"),
  );
  if (!cliente.ok) {
    return {
      status: 501,
      dados: {
        motivo: "sem_mtls",
        erro: `mTLS não disponível neste ambiente: ${cliente.erro} Nenhuma nota foi enviada.`,
        detalhe: cliente.erro,
      },
    };
  }
  const url = enderecoSefaz("nfsen", "emitir");
  if (!url) {
    return {
      status: 500,
      dados: { motivo: "configuracao", erro: "Endereço de homologação não configurado." },
    };
  }
  const dpsXmlGZipB64 = await gzipBase64(xmlAssinado);
  try {
    const r = await cliente.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dpsXmlGZipB64 }),
    });
    // O corpo é lido aqui dentro: o cliente só fecha depois dele.
    const dados = await r.json().catch(() => null);
    return { status: r.status, dados };
  } catch (erro) {
    return {
      status: 502,
      dados: {
        motivo: "sefaz_fora",
        erro: `Não consegui falar com a SEFAZ: ${erro instanceof Error ? erro.message : "falha de rede"}.`,
      },
    };
  } finally {
    cliente.fechar?.();
  }
}

// ---------------------------------------------------------------------------
// NFC-e — QR Code (infNFeSupl) e envio SOAP (NFeAutorizacao4).
//
// O QR Code da NFC-e exige o CSC/ID Token: sem ele, não há QR Code — e
// sem QR Code o porteiro NÃO envia (fail-closed, `sem_csc`). O CSC vive
// no cofre (segredos_emissor_proprio_loja, csc_codigo + csc_id), lido
// numa consulta separada: se a leitura falhar (coluna ausente, linha
// vazia), o resultado é "sem CSC", e o caminho da NFS-e não é afetado.
// ---------------------------------------------------------------------------

/** O CSC/ID Token de homologação da NFC-e, lido do cofre. Null = sem CSC. */
export interface CscHomologacao {
  codigo: string;
  id: string;
}

async function lerCsc(
  lojaId: string,
  supabaseUrl: string,
  serviceKey: string,
  fetchFn: typeof fetch,
): Promise<CscHomologacao | null> {
  const url =
    `${supabaseUrl}/rest/v1/segredos_emissor_proprio_loja?loja_id=eq.${encodeURIComponent(lojaId)}` +
    `&select=csc_codigo,csc_id`;
  let r: Response;
  try {
    r = await fetchFn(url, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    });
  } catch {
    return null;
  }
  if (!r.ok) return null;
  const linhas = (await r.json().catch(() => null)) as Array<Record<string, unknown>> | null;
  const linha = linhas?.[0];
  const codigo = typeof linha?.csc_codigo === "string" ? linha.csc_codigo : "";
  const id = typeof linha?.csc_id === "string" ? linha.csc_id : "";
  if (!codigo || !id) return null;
  return { codigo, id };
}

async function sha1Hex(texto: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(texto));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

/** A chave de acesso (44 dígitos) dentro do Id do infNFe. */
export function chaveDaNfce(xmlAssinado: string): string {
  return xmlAssinado.match(/<infNFe[^>]*\sId="NFe(\d{44})"/)?.[1] ?? "";
}

// URLs do QR Code e da consulta pública da NFC-e em HOMOLOGAÇÃO (portal
// oficial da SEFAZ-SP, servicos/nfce/Paginas/WebServices.aspx): a
// homologação usa o host www.homologacao.nfce.fazenda.sp.gov.br.
const URL_QRCODE_NFCE_HOMOLOGACAO = "https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode";
const URL_CONSULTA_NFCE_HOMOLOGACAO = "https://www.homologacao.nfce.fazenda.sp.gov.br/consulta";

/**
 * Monta o <infNFeSupl> (QR Code) da NFC-e, padrão NF-e 4.00, e o insere
 * como último filho da NFe — DEPOIS da assinatura, que cobre só o
 * infNFe. O QR Code é `chave|2|tpAmb|idCSC|hash`, com o hash = SHA-1
 * (hex, maiúsculo) da chave + CSC. Null = sem chave no XML.
 */
export async function montarInfNFeSupl(
  xmlAssinado: string,
  csc: CscHomologacao,
): Promise<string | null> {
  const chave = chaveDaNfce(xmlAssinado);
  if (!chave) return null;
  const hash = await sha1Hex(`${chave}${csc.codigo}`);
  const qrCode = `${URL_QRCODE_NFCE_HOMOLOGACAO}?p=${chave}|2|2|${csc.id}|${hash}`;
  const supl =
    `<infNFeSupl><qrCode>${qrCode}</qrCode>` +
    `<urlChave>${URL_CONSULTA_NFCE_HOMOLOGACAO}</urlChave></infNFeSupl>`;
  const fechamento = "</NFe>";
  const idx = xmlAssinado.lastIndexOf(fechamento);
  if (idx === -1) return null;
  return xmlAssinado.slice(0, idx) + supl + xmlAssinado.slice(idx);
}

/**
 * O envelope SOAP 1.2 do NFeAutorizacao4 (síncrono, indSinc=1): o XML
 * assinado — já com o infNFeSupl — dentro do enviNFe.
 */
export function envelopeAutorizacaoNfce(xmlComQr: string): string {
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ` +
    `xmlns:xsd="http://www.w3.org/2001/XMLSchema" ` +
    `xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">` +
    `<soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4">` +
    `<enviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">` +
    `<idLote>1</idLote><indSinc>1</indSinc>${xmlComQr}</enviNFe>` +
    `</nfeDadosMsg></soap12:Body></soap12:Envelope>`
  );
}

function textoEntre(xml: string, tag: string): string {
  return xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] ?? "";
}

/**
 * Envia a NFC-e assinada (com QR Code) à SEFAZ-SP de homologação, via
 * mTLS com o mesmo cliente da DPS. 100/150 (autorizado) → 200 com a
 * chave e o protocolo; qualquer outro cStat → `recusa_sefaz` com o
 * xMotivo da SEFAZ; sem cliente mTLS → 501 `sem_mtls` com o motivo.
 */
async function enviarNfceAssinada(
  xmlComQr: string,
  cred: CredenciaisAssinatura,
  amb: Ambiente,
): Promise<{ status: number; dados: unknown }> {
  const cliente = obterClienteMtls(
    amb,
    derB64ParaPem(cred.certificadoDerB64, "CERTIFICATE"),
    derB64ParaPem(cred.chavePkcs8DerB64, "PRIVATE KEY"),
  );
  if (!cliente.ok) {
    return {
      status: 501,
      dados: {
        motivo: "sem_mtls",
        erro: `mTLS não disponível neste ambiente: ${cliente.erro} Nenhuma nota foi enviada.`,
        detalhe: cliente.erro,
      },
    };
  }
  const url = enderecoSefaz("nfce", "autorizacao");
  if (!url) {
    return {
      status: 500,
      dados: { motivo: "configuracao", erro: "Endereço de homologação não configurado." },
    };
  }
  try {
    const r = await cliente.fetch(url, {
      method: "POST",
      headers: {
        "Content-Type":
          'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote"',
      },
      body: envelopeAutorizacaoNfce(xmlComQr),
    });
    // O corpo é lido aqui dentro: o cliente só fecha depois dele.
    const texto = await r.text().catch(() => "");
    return interpretarRespostaAutorizacaoNfce(texto, r.status);
  } catch (erro) {
    return {
      status: 502,
      dados: {
        motivo: "sefaz_fora",
        erro: `Não consegui falar com a SEFAZ: ${erro instanceof Error ? erro.message : "falha de rede"}.`,
      },
    };
  } finally {
    cliente.fechar?.();
  }
}

/** Interpreta o retEnviNFe (SOAP) da SEFAZ-SP. */
function interpretarRespostaAutorizacaoNfce(
  texto: string,
  statusHttp: number,
): { status: number; dados: unknown } {
  const cStat = textoEntre(texto, "cStat");
  const xMotivo = textoEntre(texto, "xMotivo");
  if (cStat === "100" || cStat === "150") {
    const nProt = textoEntre(texto, "nProt");
    const chNFe = textoEntre(texto, "chNFe");
    if (!nProt || !chNFe) {
      return {
        status: 502,
        dados: {
          motivo: "sefaz_fora",
          erro: "A SEFAZ autorizou, mas a resposta veio sem o protocolo. Nada foi registrado.",
        },
      };
    }
    return { status: 200, dados: { chave: chNFe, protocolo: nProt, cStat, xMotivo } };
  }
  if (cStat === "103") {
    // Lote recebido, resposta assíncrona (só acontece com indSinc=0):
    // o porteiro só aceita a resposta síncrona.
    return {
      status: 502,
      dados: {
        motivo: "sefaz_fora",
        erro: "A SEFAZ respondeu com recibo (modo assíncrono) — o porteiro só aceita a resposta síncrona. Nada foi registrado.",
      },
    };
  }
  if (cStat) {
    return {
      status: 502,
      dados: {
        motivo: "recusa_sefaz",
        erro: xMotivo
          ? `A SEFAZ recusou a NFC-e (${cStat}): ${xMotivo}`
          : `A SEFAZ recusou a NFC-e (cStat ${cStat}).`,
      },
    };
  }
  return {
    status: 502,
    dados: {
      motivo: "sefaz_fora",
      erro: `A SEFAZ respondeu sem o esperado (HTTP ${statusHttp}).`,
    },
  };
}

/**
 * Valida o XML da emissão, assina com o A1 do cofre e (na NFC-e) monta
 * o QR Code. É o trecho comum de `emitir` e `preparar`: a diferença é
 * só o que acontece depois — `emitir` envia por mTLS, `preparar`
 * devolve o pacote pronto para quem chama enviar. Devolve o XML assinado
 * e o segredo, ou a resposta de recusa (já pronta para retornar).
 */
async function prepararEmissao(
  pedido: Pedido,
  cnpjLoja: string,
  supabaseUrl: string,
  serviceKey: string,
  fetchFn: typeof fetch,
): Promise<{ xmlAssinado: string; segredo: CredenciaisAssinatura } | Response> {
  const xml = pedido.xml as string;
  if (cnpjDoDps(xml) !== cnpjLoja) {
    return recusar(403, "outra_empresa", "Essa nota não é desta loja — o CNPJ não bate com o cadastro.");
  }
  if (pedido.tipo === "nfsen") {
    // Lição do #1300, conferida também no servidor: o porteiro não confia
    // no app. Versão diferente de "1.02" não vai para a SEFAZ
    // — desde 07/12/2026 a Produção Restrita só aceita 1.02 (1.00/1.01 = E1235
    // no padrão TVerNFSe; homologação direta de 09/12/2026).
    if (versaoDoDps(xml) !== VERSAO_DPS_ACEITA) {
      return recusar(400, "versao_dps", "A DPS precisa estar na versão 1.02 do leiaute.");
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
  // Assinatura com o A1 da loja (do cofre, só o service_role lê). Sem
  // certificado no cofre não há assinatura — e o porteiro recusa em vez
  // de mandar XML sem assinar para a SEFAZ.
  const segredo = await lerSegredo(pedido.loja_id, supabaseUrl, serviceKey, fetchFn);
  if (!segredo) {
    return recusar(
      501,
      "sem_assinatura",
      "A assinatura com certificado A1 ainda não está pronta. Nenhuma nota foi enviada.",
    );
  }
  let xmlAssinado: string;
  try {
    xmlAssinado = await assinarXml(xml, segredo);
  } catch {
    return recusar(
      501,
      "sem_assinatura",
      "Não consegui assinar a nota com o certificado da loja. Nenhuma nota foi enviada.",
    );
  }
  // NFC-e: QR Code (infNFeSupl). Sem CSC no cofre não há QR Code — e sem
  // QR Code o porteiro NÃO envia: recusa com `sem_csc` antes de qualquer
  // chamada à SEFAZ.
  if (pedido.tipo === "nfce") {
    const csc = await lerCsc(pedido.loja_id, supabaseUrl, serviceKey, fetchFn);
    if (!csc) {
      return recusar(
        501,
        "sem_csc",
        "Sem CSC/ID Token de homologação da NFC-e — a SEFAZ-SP ainda não forneceu. Nenhuma nota foi enviada.",
      );
    }
    const xmlComQr = await montarInfNFeSupl(xmlAssinado, csc);
    if (!xmlComQr) {
      return recusar(400, "pedido", "A NFC-e chegou sem a chave de acesso (Id do infNFe).");
    }
    return { xmlAssinado: xmlComQr, segredo };
  }
  return { xmlAssinado, segredo };
}

/**
 * O pacote pronto para o envio mTLS — o que o `preparar` devolve para
 * quem chama enviar (o app, em Node.js, ou o script de homologação).
 * O corpo já vem pronto: na NFS-e é o JSON `{ dpsXmlGZipB64 }` (o XML
 * assinado, gzip + base64); na NFC-e é o envelope SOAP do
 * NFeAutorizacao4 (síncrono). O certificado e a chave vêm em PEM, que
 * é o que o `https` do Node.js aceita em `cert`/`key`. Quem chama só
 * faz o POST no `url` com o `corpo` e o `contentType`, e interpreta a
 * resposta da SEFAZ. Null = endereço de homologação não configurado.
 */
export interface PacoteDeEnvio {
  xmlAssinado: string;
  certificadoPem: string;
  chavePem: string;
  url: string;
  corpo: string;
  contentType: string;
  tipo: TipoNotaPropria;
  ref: string;
}

export async function montarPacoteDeEnvio(
  pedido: Pedido,
  xmlAssinado: string,
  segredo: CredenciaisAssinatura,
): Promise<PacoteDeEnvio | null> {
  const certificadoPem = derB64ParaPem(segredo.certificadoDerB64, "CERTIFICATE");
  const chavePem = derB64ParaPem(segredo.chavePkcs8DerB64, "PRIVATE KEY");
  if (pedido.tipo === "nfsen") {
    const url = enderecoSefaz("nfsen", "emitir");
    if (!url) return null;
    const dpsXmlGZipB64 = await gzipBase64(xmlAssinado);
    return {
      xmlAssinado,
      certificadoPem,
      chavePem,
      url,
      corpo: JSON.stringify({ dpsXmlGZipB64 }),
      contentType: "application/json",
      tipo: pedido.tipo,
      ref: pedido.ref,
    };
  }
  const url = enderecoSefaz("nfce", "autorizacao");
  if (!url) return null;
  return {
    xmlAssinado,
    certificadoPem,
    chavePem,
    url,
    corpo: envelopeAutorizacaoNfce(xmlAssinado),
    contentType:
      'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote"',
    tipo: pedido.tipo,
    ref: pedido.ref,
  };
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
  // `preparar` é parte da emissão: a permissão conferida é a de `emitir`
  // (a função do banco só conhece emitir/consultar/cancelar/baixar).
  const acaoPermissao = pedido.acao === "preparar" ? "emitir" : pedido.acao;
  const permissao = await amb.fetch(`${supabaseUrl}/rest/v1/rpc/pode_usar_emissor_proprio`, {
    method: "POST",
    headers: { apikey: anonKey, Authorization: autorizacao, "Content-Type": "application/json" },
    body: JSON.stringify({ p_loja_id: pedido.loja_id, p_acao: acaoPermissao }),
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

  // ---- 2. emitir / preparar ------------------------------------------------
  // `emitir` assina e envia (só funciona num runtime com mTLS — neste
  // runtime devolve 501 `sem_mtls`). `preparar` assina e devolve o pacote
  // pronto para quem chama enviar por mTLS em Node.js. O trecho comum
  // (validar, assinar, QR Code) está em prepararEmissao.
  if (pedido.acao === "emitir" || pedido.acao === "preparar") {
    const preparado = await prepararEmissao(pedido, cnpjLoja, supabaseUrl, serviceKey, amb.fetch);
    if (preparado instanceof Response) return preparado;
    const { xmlAssinado, segredo } = preparado;
    if (pedido.acao === "preparar") {
      const pacote = await montarPacoteDeEnvio(pedido, xmlAssinado, segredo);
      if (!pacote) {
        return recusar(500, "configuracao", "Endereço de homologação da SEFAZ não configurado.");
      }
      return responder(200, { ok: true, status: 200, dados: pacote });
    }
    // NFC-e: envio SOAP ao NFeAutorizacao4.
    if (pedido.tipo === "nfce") {
      const envio = await enviarNfceAssinada(xmlAssinado, segredo, amb);
      if (envio.status === 200) {
        const dados = envio.dados as { chave: string; protocolo: string; cStat: string; xMotivo: string };
        return responder(200, {
          ok: true,
          status: 200,
          dados: {
            chave: dados.chave,
            protocolo: dados.protocolo,
            cStat: dados.cStat,
            xMotivo: dados.xMotivo,
          },
        });
      }
      const dados = envio.dados as { motivo: string; erro: string; detalhe?: string };
      if (envio.status === 501) {
        return recusar(501, dados.motivo, dados.erro, dados.detalhe);
      }
      const statusRecusa = envio.status >= 400 && envio.status < 600 ? envio.status : 502;
      return recusar(statusRecusa, dados.motivo, dados.erro);
    }
    // NFS-e Nacional: POST /SefinNacional/nfse com { dpsXmlGZipB64 } (XML
    // assinado, gzip + base64), via mTLS com o A1. 201 devolve
    // { chaveAcesso, nfseXmlGZipB64 }.
    const envio = await enviarDpsAssinada(xmlAssinado, segredo, amb);
    if (envio.status === 501) {
      const dados = envio.dados as { motivo: string; erro: string; detalhe?: string };
      return recusar(501, dados.motivo, dados.erro, dados.detalhe);
    }
    if (envio.status === 201) {
      const dados = (envio.dados ?? {}) as { chaveAcesso?: unknown };
      return responder(200, {
        ok: true,
        status: 201,
        dados: { chaveAcesso: typeof dados.chaveAcesso === "string" ? dados.chaveAcesso : null },
      });
    }
    const statusRecusa = envio.status >= 400 && envio.status < 600 ? envio.status : 502;
    return recusar(statusRecusa, "recusa_sefaz", mensagemDeErroSefaz(envio.dados, envio.status));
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
  createHttpClient(opcoes: { cert?: string; key?: string }): {
    fetch: typeof fetch;
    close(): void;
  };
};

if (typeof Deno !== "undefined") {
  Deno.serve((req) =>
    atender(req, {
      env: (nome) => Deno.env.get(nome),
      fetch: (...args) => fetch(...args),
      clienteMtls: clienteMtlsDeno,
    }).catch(
      (erro: unknown) =>
        recusar(
          500,
          "inesperado",
          erro instanceof Error ? erro.message : "Erro inesperado no porteiro do emissor próprio.",
        ),
    ),
  );
}

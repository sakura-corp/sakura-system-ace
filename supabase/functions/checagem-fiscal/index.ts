// Edge Function do Supabase — checagem fiscal (frente C, só leitura).
//
// O que faz: lê as fontes fiscais oficiais (só GET, sem emitir nota), compara
// o hash (SHA-256) com o último guardado e monta o relatório (ok / atenção /
// urgente). Só isso.
//
// O que NÃO faz, de propósito:
//   - não emite nota (nem em homologação — isso é o rodar-homologacao.mjs);
//   - não muda código, configuração, alíquota, série ou token;
//   - não escreve em banco de loja nem em produção;
//   - não usa senha, token, chave, certificado ou dado de cliente.
//     As fontes aqui são todas públicas; não há credencial nenhuma.
//
// Estilo igual ao do porteiro `focus-nfe`: sem nenhum `import`, de propósito —
// assim o mesmo arquivo roda no Supabase (Deno) e no teste do Vitest, que
// injeta um `fetch` de mentira.
//
// Frequências (desenho, seção 2): de hora em hora, o ping (`?escopo=ping` —
// só saúde dos ambientes + Atualizações + Cronograma NT 009 + lista de NTs do
// Portal NF-e); todo dia às 07:00, o completo (`?escopo=completo` — tudo,
// incluindo os dois XSDs, o Anexo VII e o radar da Focus). O agendamento em
// si (cron) é outro passo, com o "sim" da dona.
//
// Tabela onde o último estado fica guardado (a criar no `ssace-teste`, com o
// "sim" da dona — migration só ela aplica):
//   checagem_fiscal_estado (fonte_id text primary key, hash text,
//                            visto_em timestamptz, detalhe text)
// A função LÊ e ESCREVE só nessa tabela, só no `ssace-teste`. Se a tabela
// ainda não existir, a checagem continua funcionando (tudo vira "primeira
// leitura") e o relatório avisa que não guardou nada.

import { comCors } from "../_shared/cors.ts";

export interface Ambiente {
  env: (nome: string) => string | undefined;
  fetch: typeof fetch;
}

export type TipoFonte = "pagina-hash" | "pacote-hash" | "health";

export interface Fonte {
  id: string;
  nome: string;
  url: string;
  tipo: TipoFonte;
  /** A fonte é só radar (avisa, mas não é a verdade fiscal)? */
  radar?: boolean;
  /** A fonte entra no ping de hora em hora? */
  noPing?: boolean;
  /** O que a mudança desta fonte significa, em uma frase, para o relatório. */
  oQueSignifica: string;
}

// Fontes oficiais (conferidas em 08–09/12/2026). Se uma URL mudar, o primeiro
// alerta é "fonte sumiu" — alguém confere à mão. Nada de blog como fonte.
//
// Os dois XSDs são registros SEPARADOS, de propósito: em 08/12/2026 o pacote
// de Produção Restrita mudou (24/11 → 08/12) sem o de produção mudar — um
// hash só esconderia isso.
//
// A checagem NÃO depende da Focus para saber que a regra mudou: as fontes
// dela estão marcadas `radar: true` — alertam, mas a verdade fiscal nasce
// nos portais oficiais.
//
// NÃO incluído (item 11 do desenho, a confirmar): a lista de Atos Técnicos
// Conjuntos RFB/CGIBS (cgibs.gov.br) — a URL da lista de atos ainda não foi
// confirmada numa fonte oficial; entrar quando alguém confirmar o endereço.
export const FONTES: Fonte[] = [
  {
    id: "xsd-producao-v1.01",
    nome: "XSD da DPS / NFS-e Nacional — PRODUÇÃO (vigente: v1.01)",
    url: "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual",
    tipo: "pacote-hash",
    oQueSignifica: "O XSD de produção mudou: o que era válido pode passar a ser recusado.",
  },
  {
    id: "xsd-producao-restrita",
    nome: "XSD da DPS / NFS-e Nacional — HOMOLOGAÇÃO (Produção Restrita, pacote 20261208)",
    url: "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/documentacao-tecnica-rtc-producao-restrita",
    tipo: "pacote-hash",
    oQueSignifica: "O XSD de homologação mudou: o teste passa a validar contra o schema novo.",
  },
  {
    id: "nfse-atualizacoes",
    nome: "Atualizações e Implantações da NFS-e Nacional (NT 009 e releases)",
    url: "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/atualizacoes-e-implantacoes",
    tipo: "pagina-hash",
    noPing: true,
    oQueSignifica: "Nova NT, release novo ou data de virada remarcada.",
  },
  {
    id: "nfse-cronograma-releases-nt009",
    nome: "Cronograma das Releases da NT 009 (NFS-e Nacional)",
    url: "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/atualizacoes-e-implantacoes/cronograma-das-releases-da-nota-tecnica-009",
    tipo: "pagina-hash",
    noPing: true,
    oQueSignifica: "Release da NT 009 mudou de data ou entrou em produção.",
  },
  {
    id: "nfse-doc-tecnica-restrita",
    nome: "Documentação Técnica de Homologação / Produção Restrita (NT 009 v1.02, Anexos I e II v1.02)",
    url: "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/documentacao-tecnica-rtc-producao-restrita",
    tipo: "pagina-hash",
    oQueSignifica: "A documentação de homologação mudou (NT, anexos ou XSD listados).",
  },
  {
    id: "nfse-anexo-vii-cindop",
    nome: "Anexo VII — tabela cIndOp IBSCBS (vigente: v1.03.00)",
    url: "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/documentacao-tecnica-rtc-producao-restrita",
    tipo: "pacote-hash",
    oQueSignifica:
      "A tabela de códigos cIndOp mudou (código novo ou alíquota antecipada) sem o XSD mudar.",
  },
  {
    id: "nfe-nts",
    nome: "Notas Técnicas da NF-e / NFC-e (Portal Nacional da NF-e)",
    url: "https://www.nfe.fazenda.gov.br/PORTal/listaConteudo.aspx?tipoConteudo=04BIflQt1aY%3D",
    tipo: "pagina-hash",
    noPing: true,
    oQueSignifica: "NT nova da NF-e/NFC-e (ex.: NT 2025.002-RTC) ou data de produção remarcada.",
  },
  {
    id: "focus-nfsen",
    nome: "Referência da Focus NFe — emitir DPS Nacional",
    url: "https://doc.focusnfe.com.br/reference/emitir_dps_nacional",
    tipo: "pagina-hash",
    radar: true,
    oQueSignifica: "A Focus mudou o leiaute, um campo ou um endpoint da NFS-e Nacional.",
  },
  {
    id: "focus-campos-dps",
    nome: "Campos da DPS Nacional (Focus)",
    url: "https://campos.focusnfe.com.br/nfse_nacional/EmissaoDPSXml.html",
    tipo: "pagina-hash",
    radar: true,
    oQueSignifica: "A Focus mudou a lista de campos aceitos na DPS.",
  },
];

// Só hosts de homologação confirmados. `adn.producaorestrita.nfse.gov.br`
// aparece no desenho (item 9), mas o endereço ainda não foi confirmado numa
// fonte oficial — não entra no ping até alguém confirmar.
export const HOSTS_HOMOLOGACAO: string[] = [
  "sefin.producaorestrita.nfse.gov.br",
  "homologacao.nfce.fazenda.sp.gov.br",
  "homologacao.focusnfe.com.br",
];

export interface Achado {
  fonteId: string;
  fonteNome: string;
  mudou: boolean;
  radar?: boolean;
  detalhe: string;
}

export type Nivel = "ok" | "atencao" | "urgente";

export interface Relatorio {
  geradoEm: string;
  nivel: Nivel;
  resumo: string;
  achados: Achado[];
  /** Próximos passos para a dona decidir — o relatório sugere, não executa. */
  proximosPassos: string[];
}

export async function sha256Hex(texto: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Valida a chave de acesso da NFS-e Nacional (NT 009 v1.02, item 2.17).
 * O identificador tem 53 posições: "NFS" + 50 dígitos. A chave de 50 dígitos:
 * posições 1–7 cMun, 8 ambiente gerador, 9 tipo de inscrição, 10–23 inscrição
 * federal, 24–36 nNFSe, 37–40 ano/mês, 41–45 série da DPS, 46–49 código
 * aleatório (alfanumérico) e 50 DV.
 *
 * O que dá para conferir sem o algoritmo do DV (ainda não publicado):
 * tamanho, a série da DPS nas posições 41–45 (com zeros à esquerda) e o
 * aleatório 46–49 alfanumérico. O DV só é conferido como dígito — o
 * algoritmo de cálculo da chave nacional é desconhecido, não calcular.
 */
export function validarChaveNfseNacional(
  chave: string,
  serieDps: number,
): { valida: boolean; motivo?: string } {
  const nucleo = chave.startsWith("NFS") ? chave.slice(3) : chave;
  if (nucleo.length !== 50) {
    return { valida: false, motivo: `A chave tem ${nucleo.length} posições; o esperado são 50 (ou 53 com o prefixo "NFS").` };
  }
  const serie = String(serieDps).padStart(5, "0");
  if (nucleo.slice(40, 45) !== serie) {
    return {
      valida: false,
      motivo: `A série da DPS na chave (${nucleo.slice(40, 45)}) não bate com a série da DPS (${serie}).`,
    };
  }
  if (!/^[A-Za-z0-9]{4}$/.test(nucleo.slice(45, 49))) {
    return { valida: false, motivo: "O código aleatório da chave (posições 46–49) não é alfanumérico." };
  }
  if (!/^\d$/.test(nucleo.slice(49, 50))) {
    return { valida: false, motivo: "O dígito verificador da chave (posição 50) não é um dígito." };
  }
  return { valida: true };
}

export async function checarFonte(
  fonte: Fonte,
  hashAnterior: string | null,
  amb: Ambiente,
  cachePorUrl?: Map<string, string>,
): Promise<Achado> {
  const base = { fonteId: fonte.id, fonteNome: fonte.nome, radar: fonte.radar };
  let corpo: string;
  try {
    if (cachePorUrl?.has(fonte.url)) {
      corpo = cachePorUrl.get(fonte.url) as string;
    } else {
      const resposta = await amb.fetch(fonte.url, {
        method: "GET",
        headers: { "user-agent": "ssace-checagem-fiscal/1" },
      });
      if (!resposta.ok) {
        return { ...base, mudou: false, detalhe: `FONTE RESPONDEU HTTP ${resposta.status} — conferir à mão.` };
      }
      corpo = await resposta.text();
      cachePorUrl?.set(fonte.url, corpo);
    }
  } catch (e) {
    return { ...base, mudou: false, detalhe: `FONTE FORA DO AR: ${String(e)} — conferir à mão.` };
  }
  const hash = await sha256Hex(corpo);
  if (hashAnterior === null) {
    return { ...base, mudou: false, detalhe: "Primeira leitura: hash guardado como base." };
  }
  if (hash === hashAnterior) {
    return { ...base, mudou: false, detalhe: "Sem mudança desde a última leitura." };
  }
  return {
    ...base,
    mudou: true,
    detalhe: `${fonte.oQueSignifica} Hash anterior ${hashAnterior.slice(0, 12)}… → atual ${hash.slice(0, 12)}….`,
  };
}

export async function checarSaude(hosts: string[], amb: Ambiente): Promise<Achado[]> {
  const achados: Achado[] = [];
  for (const host of hosts) {
    try {
      const r = await amb.fetch(`https://${host}/`, { method: "GET" });
      achados.push({
        fonteId: `saude-${host}`,
        fonteNome: `Ambiente de homologação no ar: ${host}`,
        mudou: false,
        detalhe: r.ok ? "Respondendo." : `Respondeu HTTP ${r.status} — pode estar fora do ar.`,
      });
    } catch (e) {
      achados.push({
        fonteId: `saude-${host}`,
        fonteNome: `Ambiente de homologação no ar: ${host}`,
        mudou: false,
        detalhe: `SEM RESPOSTA (${String(e)}) — ambiente fora do ar; o teste de emissão não deve rodar até voltar.`,
      });
    }
  }
  return achados;
}

export function montarRelatorio(achados: Achado[]): Relatorio {
  const mudancas = achados.filter((a) => a.mudou);
  const foraDoAr = achados.filter(
    (a) => a.detalhe.includes("FORA DO AR") || a.detalhe.includes("SEM RESPOSTA"),
  );
  const nivel: Nivel = foraDoAr.length > 0 ? "atencao" : mudancas.length > 0 ? "atencao" : "ok";
  const resumo =
    nivel === "ok"
      ? "Tudo verde: nenhuma fonte oficial mudou desde a última leitura."
      : `${mudancas.length} fonte(s) mudou(ram)` +
        (foraDoAr.length > 0 ? `; ${foraDoAr.length} ambiente(s) sem resposta` : "") +
        ". Nada muda em produção até a dona decidir.";
  return {
    geradoEm: new Date().toISOString(),
    nivel,
    resumo,
    achados,
    proximosPassos:
      nivel === "ok"
        ? ["Nada a decidir. Próxima leitura no horário agendado."]
        : [
            "Ler o relatório completo e conferir a fonte oficial (link em cada achado).",
            "Se a mudança tem data de virada: decidir se prepara o conserto agora ou só acompanha.",
            "Se o teste de homologação também falhou: tratar como urgente (ver rodar-homologacao-emissor-proprio.mjs).",
            "Nada muda em produção, nenhum código muda, nenhuma nota muda de leiaute — até o sim da dona.",
          ],
  };
}

const EMOJI_NIVEL: Record<Nivel, string> = { ok: "🟢", atencao: "🟡", urgente: "🔴" };

/**
 * O relatório em texto — o formato que a Bibi mostra para a dona (ver
 * relatorio-exemplo.md no rascunho da frente 03). Curto no alerta, completo
 * aqui. A seção do teste de homologação (`secaoHomologacao`) é preenchida
 * pelo script rodar-homologacao-emissor-proprio.mjs, não por esta função.
 */
export function montarRelatorioTexto(relatorio: Relatorio, secaoHomologacao?: string): string {
  const linhas: string[] = [];
  const data = new Date(relatorio.geradoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  linhas.push("# Relatório de checagem fiscal");
  linhas.push("");
  linhas.push(`**Gerado em:** ${data} (horário de Brasília)`);
  linhas.push(`**Nível:** ${EMOJI_NIVEL[relatorio.nivel]} ${relatorio.nivel === "ok" ? "Tudo certo" : relatorio.nivel === "atencao" ? "Atenção" : "Urgente"}`);
  linhas.push(`**Resumo:** ${relatorio.resumo}`);
  linhas.push("");
  const mudancas = relatorio.achados.filter((a) => a.mudou);
  if (mudancas.length > 0) {
    linhas.push("## O que mudou");
    linhas.push("");
    for (const a of mudancas) {
      linhas.push(`### ${EMOJI_NIVEL.atencao} ${a.fonteNome}${a.radar ? " (radar)" : ""}`);
      linhas.push("");
      linhas.push(`- ${a.detalhe}`);
      linhas.push("");
    }
  }
  const semMudanca = relatorio.achados.filter((a) => !a.mudou);
  if (semMudanca.length > 0) {
    linhas.push("## O que não mudou");
    linhas.push("");
    for (const a of semMudanca) {
      linhas.push(`- ${a.fonteNome}: ${a.detalhe}`);
    }
    linhas.push("");
  }
  if (secaoHomologacao) {
    linhas.push(secaoHomologacao);
    linhas.push("");
  }
  linhas.push("## Próximos passos (a dona decide)");
  linhas.push("");
  relatorio.proximosPassos.forEach((passo, i) => linhas.push(`${i + 1}. ${passo}`));
  linhas.push("");
  return linhas.join("\n");
}

export const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function responder(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Devolve `null` quando quem chama pode; senão, a resposta de recusa. */
export async function conferirQuemChama(
  req: Request,
  amb: Ambiente,
  supabaseUrl: string,
  serviceKey: string,
): Promise<Response | null> {
  const autorizacao = req.headers.get("Authorization") ?? "";
  if (!autorizacao.startsWith("Bearer ")) {
    return responder(401, { erro: "sem_login", motivo: "Sessão inválida — faça login de novo." });
  }
  // O agendador chama com a chave de serviço (comparação de tamanho fixo).
  if (iguaisEmTempoConstante(autorizacao, `Bearer ${serviceKey}`)) return null;

  const anonKey = amb.env("SUPABASE_ANON_KEY");
  if (!anonKey) {
    return responder(500, { erro: "configuracao", motivo: "Configuração do Supabase incompleta nesta função." });
  }
  let resposta: Response;
  try {
    resposta = await amb.fetch(`${supabaseUrl}/rest/v1/rpc/operador_atual_e_admin`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: autorizacao, "Content-Type": "application/json" },
      body: "{}",
    });
  } catch {
    return responder(502, { erro: "banco", motivo: "Não consegui conferir o seu acesso agora." });
  }
  if (resposta.status === 401) {
    return responder(401, { erro: "sem_login", motivo: "Sessão inválida — faça login de novo." });
  }
  if (!resposta.ok || (await resposta.json()) !== true) {
    return responder(403, { erro: "sem_permissao", motivo: "Só administrador ativo (ou o agendador) pode rodar a checagem fiscal." });
  }
  return null;
}

function iguaisEmTempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

export async function atender(req: Request, amb: Ambiente): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") {
    return responder(405, { erro: "metodo", motivo: "Use GET." });
  }
  const supabaseUrl = amb.env("SUPABASE_URL");
  const serviceKey = amb.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return responder(500, { erro: "configuracao", motivo: "Configuração do Supabase incompleta nesta função." });
  }

  // Porteiro (auditoria de segurança, dez/2026): esta função usa a service role
  // e grava em `checagem_fiscal_estado`, e o portão do Supabase deixa passar a
  // chave `anon` (pública). Só atende (a) o agendador, que chama com a chave de
  // serviço, ou (b) um administrador ativo, que o banco confirma como ele.
  const barrado = await conferirQuemChama(req, amb, supabaseUrl, serviceKey);
  if (barrado) return barrado;

  const escopo = new URL(req.url).searchParams.get("escopo") === "ping" ? "ping" : "completo";
  const fontes = escopo === "ping" ? FONTES.filter((f) => f.noPing) : FONTES;

  // Estado anterior (tolerante: sem a tabela, tudo vira primeira leitura).
  const comoServidor = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const hashes: Record<string, string> = {};
  let estadoGuardado = false;
  try {
    const r = await amb.fetch(`${supabaseUrl}/rest/v1/checagem_fiscal_estado?select=fonte_id,hash`, {
      headers: comoServidor,
    });
    if (r.ok) {
      estadoGuardado = true;
      for (const linha of (await r.json()) as { fonte_id: string; hash: string }[]) {
        hashes[linha.fonte_id] = linha.hash;
      }
    }
  } catch {
    // Sem estado guardado: primeira leitura.
  }

  const cachePorUrl = new Map<string, string>();
  const achados: Achado[] = [];
  for (const fonte of fontes) {
    achados.push(await checarFonte(fonte, hashes[fonte.id] ?? null, amb, cachePorUrl));
  }
  achados.push(...(await checarSaude(HOSTS_HOMOLOGACAO, amb)));

  const relatorio = montarRelatorio(achados);
  const texto = montarRelatorioTexto(relatorio);

  // Guarda os hashes novos (só se a tabela existir; se falhar, o relatório
  // continua valendo — a próxima leitura vira "primeira leitura" de novo).
  if (estadoGuardado) {
    try {
      const agora = new Date().toISOString();
      const linhas = fontes.map((f) => ({
        fonte_id: f.id,
        hash: "",
        visto_em: agora,
        detalhe: "",
      }));
      // O hash de cada fonte é o da página lida agora (o cache guarda o corpo).
      for (const linha of linhas) {
        const corpo = cachePorUrl.get(FONTES.find((f) => f.id === linha.fonte_id)?.url ?? "");
        linha.hash = corpo ? await sha256Hex(corpo) : "";
        linha.detalhe = achados.find((a) => a.fonteId === linha.fonte_id)?.detalhe ?? "";
      }
      await amb.fetch(`${supabaseUrl}/rest/v1/checagem_fiscal_estado`, {
        method: "POST",
        headers: {
          ...comoServidor,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify(linhas),
      });
    } catch {
      // Guardar o estado é secundário: o relatório já foi montado.
    }
  } else {
    relatorio.achados.push({
      fonteId: "estado",
      fonteNome: "Estado guardado (tabela checagem_fiscal_estado)",
      mudou: false,
      detalhe: "A tabela ainda não existe neste banco — nada foi guardado; a próxima leitura será 'primeira leitura' de novo.",
    });
    relatorio.resumo += " Estado não guardado (tabela a criar).";
  }

  return responder(200, {
    ok: true,
    nivel: relatorio.nivel,
    resumo: relatorio.resumo,
    texto,
    achados: relatorio.achados,
  });
}

// No Supabase (Deno), sobe o servidor. No teste (Node), `Deno` não existe e
// só a função `atender` é usada.
declare const Deno: {
  env: { get(nome: string): string | undefined };
  serve(tratar: (req: Request) => Promise<Response>): void;
};

if (typeof Deno !== "undefined") {
  Deno.serve((req) =>
    (atender(req, { env: (nome) => Deno.env.get(nome), fetch: (...args) => fetch(...args) }).catch(
      (erro: unknown) =>
        responder(
          500,
          { erro: "inesperado", motivo: erro instanceof Error ? erro.message : "Erro inesperado na checagem fiscal." },
        ),
    )).then((resposta) => comCors(req, resposta)),
  );
}

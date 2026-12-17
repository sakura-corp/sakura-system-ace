// Testes da checagem fiscal (Vitest, fetch de mentira).
// Prova que a checagem compara hash, distingue mudança de fora-do-ar e não
// depende de rede, SEFAZ ou certificado. Valores FICTÍCIOS.

import { describe, expect, it, vi } from "vitest";
import {
  FONTES,
  HOSTS_HOMOLOGACAO,
  atender,
  checarFonte,
  checarSaude,
  montarRelatorio,
  montarRelatorioTexto,
  sha256Hex,
  validarChaveNfseNacional,
  type Ambiente,
  type Fonte,
} from "./index";

function ambienteDeMentira(paginas: Record<string, string | number>): Ambiente {
  const fetchFalso = vi.fn(async (url: string) => {
    const conteudo = paginas[String(url)];
    if (conteudo === undefined) return { ok: false, status: 404, text: async () => "" };
    if (typeof conteudo === "number") {
      return { ok: false, status: conteudo, text: async () => "" };
    }
    return { ok: true, status: 200, text: async () => conteudo, json: async () => [] };
  });
  return {
    env: (nome: string) =>
      nome === "SUPABASE_URL"
        ? "https://exemplo.supabase.co"
        : nome === "SUPABASE_SERVICE_ROLE_KEY"
          ? "service-de-mentira"
          : undefined,
    fetch: fetchFalso as unknown as typeof fetch,
  };
}

const COM_SERVICO = { Authorization: "Bearer service-de-mentira" };

const FONTE_EXEMPLO: Fonte = {
  id: "fonte-exemplo",
  nome: "Fonte de exemplo",
  url: "https://exemplo.gov.br/pagina",
  tipo: "pagina-hash",
  oQueSignifica: "A fonte mudou.",
};

describe("fontes — os dois XSDs são registros separados", () => {
  it("tem xsd-producao-v1.01 e xsd-producao-restrita como fontes distintas", () => {
    const ids = FONTES.map((f) => f.id);
    expect(ids).toContain("xsd-producao-v1.01");
    expect(ids).toContain("xsd-producao-restrita");
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("tem as 3 fontes novas: cronograma NT 009, doc técnica de homologação e Anexo VII", () => {
    const ids = FONTES.map((f) => f.id);
    expect(ids).toContain("nfse-cronograma-releases-nt009");
    expect(ids).toContain("nfse-doc-tecnica-restrita");
    expect(ids).toContain("nfse-anexo-vii-cindop");
  });

  it("as fontes da Focus são só radar", () => {
    const radar = FONTES.filter((f) => f.radar);
    expect(radar.map((f) => f.id).sort()).toEqual(["focus-campos-dps", "focus-nfsen"]);
    const oficiais = FONTES.filter((f) => !f.radar);
    expect(oficiais.length).toBeGreaterThan(0);
  });

  it("o ping de hora em hora só inclui Atualizações, Cronograma e NTs do Portal NF-e", () => {
    const ping = FONTES.filter((f) => f.noPing).map((f) => f.id).sort();
    expect(ping).toEqual(["nfe-nts", "nfse-atualizacoes", "nfse-cronograma-releases-nt009"]);
  });

  it("os hosts de saúde são só de homologação", () => {
    // A lista exata: produção restrita (homologação da NFS-e), homologação
    // da NFC-e em SP e homologação da Focus. Nada de produção.
    expect(HOSTS_HOMOLOGACAO).toEqual([
      "sefin.producaorestrita.nfse.gov.br",
      "homologacao.nfce.fazenda.sp.gov.br",
      "homologacao.focusnfe.com.br",
    ]);
  });
});

describe("validarChaveNfseNacional — chave da NT 009 v1.02", () => {
  // Chave de teste (50 dígitos): cMun 3500000, amb 2, tipo 2, inscrição
  // 12345678000195, nNFSe 0000000000001, aamm 2612, série 00001, aleatório
  // AB12, DV 7. Valores FICTÍCIOS.
  const CHAVE = "350000022123456780001950000000000001261200001AB127";

  it("aceita a chave de 50 dígitos com a série certa", () => {
    expect(validarChaveNfseNacional(CHAVE, 1)).toEqual({ valida: true });
  });

  it("aceita a chave com o prefixo NFS (53 posições)", () => {
    expect(validarChaveNfseNacional(`NFS${CHAVE}`, 1)).toEqual({ valida: true });
  });

  it("recusa quando a série da DPS na chave não bate com a série da DPS", () => {
    const resultado = validarChaveNfseNacional(CHAVE, 2);
    expect(resultado.valida).toBe(false);
    expect(resultado.motivo).toMatch(/série da DPS/);
  });

  it("recusa quando o aleatório (46–49) não é alfanumérico", () => {
    const ruim = `${CHAVE.slice(0, 45)}AB!2${CHAVE.slice(49)}`;
    expect(validarChaveNfseNacional(ruim, 1).valida).toBe(false);
  });

  it("recusa chave com tamanho errado", () => {
    expect(validarChaveNfseNacional("123", 1).valida).toBe(false);
  });
});

describe("checarFonte — comparação de hash", () => {
  it("primeira leitura: hash guardado como base, sem mudança", async () => {
    const amb = ambienteDeMentira({ "https://exemplo.gov.br/pagina": "conteúdo v1" });
    const achado = await checarFonte(FONTE_EXEMPLO, null, amb);
    expect(achado.mudou).toBe(false);
    expect(achado.detalhe).toMatch(/Primeira leitura/);
  });

  it("hash igual: sem mudança", async () => {
    const amb = ambienteDeMentira({ "https://exemplo.gov.br/pagina": "conteúdo v1" });
    const hash = await sha256Hex("conteúdo v1");
    const achado = await checarFonte(FONTE_EXEMPLO, hash, amb);
    expect(achado.mudou).toBe(false);
  });

  it("hash diferente: mudou, com o significado da fonte no detalhe", async () => {
    const amb = ambienteDeMentira({ "https://exemplo.gov.br/pagina": "conteúdo v2" });
    const hash = await sha256Hex("conteúdo v1");
    const achado = await checarFonte(FONTE_EXEMPLO, hash, amb);
    expect(achado.mudou).toBe(true);
    expect(achado.detalhe).toMatch(/A fonte mudou/);
  });

  it("fonte fora do ar: não é mudança, é aviso para conferir à mão", async () => {
    const amb = ambienteDeMentira({ "https://exemplo.gov.br/pagina": 500 });
    const achado = await checarFonte(FONTE_EXEMPLO, "hash-antigo", amb);
    expect(achado.mudou).toBe(false);
    expect(achado.detalhe).toMatch(/HTTP 500/);
  });

  it("duas fontes na mesma URL usam um só GET (cache por URL)", async () => {
    const fetchFalso = vi.fn(async () => ({ ok: true, status: 200, text: async () => "mesma página" }));
    const amb: Ambiente = {
      env: () => undefined,
      fetch: fetchFalso as unknown as typeof fetch,
    };
    const cache = new Map<string, string>();
    await checarFonte(FONTE_EXEMPLO, null, amb, cache);
    await checarFonte({ ...FONTE_EXEMPLO, id: "outra-fonte" }, null, amb, cache);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe("checarSaude — ping sem emitir", () => {
  it("host respondendo: 'Respondendo.'", async () => {
    const amb = ambienteDeMentira({ "https://sefin.producaorestrita.nfse.gov.br/": "ok" });
    const achados = await checarSaude(["sefin.producaorestrita.nfse.gov.br"], amb);
    expect(achados[0].detalhe).toBe("Respondendo.");
  });

  it("host sem resposta: aviso, não falha do teste", async () => {
    const amb: Ambiente = {
      env: () => undefined,
      fetch: (async () => {
        throw new Error("network down");
      }) as unknown as typeof fetch,
    };
    const achados = await checarSaude(["sefin.producaorestrita.nfse.gov.br"], amb);
    expect(achados[0].detalhe).toMatch(/SEM RESPOSTA/);
  });
});

describe("montarRelatorio + montarRelatorioTexto — o formato que a Bibi mostra", () => {
  it("tudo verde: nível ok e texto sem seção de mudança", () => {
    const relatorio = montarRelatorio([
      { fonteId: "a", fonteNome: "Fonte A", mudou: false, detalhe: "Sem mudança desde a última leitura." },
    ]);
    expect(relatorio.nivel).toBe("ok");
    const texto = montarRelatorioTexto(relatorio);
    expect(texto).toMatch(/# Relatório de checagem fiscal/);
    expect(texto).toMatch(/Tudo verde/);
    expect(texto).not.toMatch(/## O que mudou/);
    expect(texto).toMatch(/## O que não mudou/);
    expect(texto).toMatch(/## Próximos passos/);
  });

  it("fonte mudou: nível atenção e texto com a seção de mudança", () => {
    const relatorio = montarRelatorio([
      { fonteId: "a", fonteNome: "Fonte A", mudou: true, detalhe: "A fonte mudou. Hash anterior abc… → atual def…." },
    ]);
    expect(relatorio.nivel).toBe("atencao");
    const texto = montarRelatorioTexto(relatorio);
    expect(texto).toMatch(/## O que mudou/);
    expect(texto).toMatch(/Fonte A/);
    expect(texto).toMatch(/Nada muda em produção/);
  });
});

describe("atender — a função completa", () => {
  it("GET sem estado guardado: 200, nível ok e aviso de que nada foi guardado", async () => {
    const paginas: Record<string, string> = {};
    for (const f of FONTES) paginas[f.url] = `conteúdo de ${f.id}`;
    for (const h of HOSTS_HOMOLOGACAO) paginas[`https://${h}/`] = "ok";
    // A tabela de estado ainda não existe: o GET dela responde 404.
    const amb = ambienteDeMentira(paginas);
    const resposta = await atender(new Request("https://funcao.exemplo/?escopo=completo", { headers: COM_SERVICO }), amb);
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { ok: boolean; nivel: string; texto: string };
    expect(corpo.ok).toBe(true);
    expect(corpo.nivel).toBe("ok");
    expect(corpo.texto).toMatch(/# Relatório de checagem fiscal/);
  });

  it("escopo=ping: só as fontes do ping são lidas", async () => {
    const fetchFalso = vi.fn(async (url: string) => {
      if (String(url).includes("checagem_fiscal_estado")) {
        return { ok: false, status: 404, text: async () => "", json: async () => [] };
      }
      return { ok: true, status: 200, text: async () => "conteúdo", json: async () => [] };
    });
    const amb: Ambiente = {
      env: (nome: string) =>
        nome === "SUPABASE_URL" ? "https://exemplo.supabase.co" : nome === "SUPABASE_SERVICE_ROLE_KEY" ? "service-de-mentira" : undefined,
      fetch: fetchFalso as unknown as typeof fetch,
    };
    const resposta = await atender(new Request("https://funcao.exemplo/?escopo=ping", { headers: COM_SERVICO }), amb);
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { achados: { fonteId: string }[] };
    const ids = corpo.achados.map((a) => a.fonteId);
    expect(ids).toContain("nfse-atualizacoes");
    expect(ids).toContain("nfse-cronograma-releases-nt009");
    expect(ids).not.toContain("xsd-producao-v1.01");
    expect(ids).not.toContain("focus-nfsen");
  });

  it("POST é recusado (a checagem só lê)", async () => {
    const amb = ambienteDeMentira({});
    const resposta = await atender(new Request("https://funcao.exemplo/", { method: "POST", headers: COM_SERVICO }), amb);
    expect(resposta.status).toBe(405);
  });
});

describe("porteiro da checagem fiscal (quem chama)", () => {
  function comRpc(resposta: () => Response | Promise<Response>) {
    const chamadas: string[] = [];
    const amb: Ambiente = {
      env: (nome: string) =>
        ({ SUPABASE_URL: "https://exemplo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-de-mentira", SUPABASE_ANON_KEY: "anon" })[nome],
      fetch: (async (url: string) => {
        chamadas.push(String(url));
        if (String(url).includes("/rpc/operador_atual_e_admin")) return resposta();
        return { ok: false, status: 404, text: async () => "", json: async () => [] };
      }) as unknown as typeof fetch,
    };
    return { amb, chamadas };
  }
  const pedido = (auth?: string) =>
    new Request("https://funcao.exemplo/?escopo=ping", { headers: auth ? { Authorization: auth } : {} });

  it("sem Authorization: 401, sem tocar em nada", async () => {
    const { amb, chamadas } = comRpc(() => Response.json(true));
    expect((await atender(pedido(), amb)).status).toBe(401);
    expect(chamadas).toHaveLength(0);
  });

  it("a chave anon pública (o banco diz que não é admin): 403, sem ler nenhuma fonte", async () => {
    const { amb, chamadas } = comRpc(() => Response.json(false));
    expect((await atender(pedido("Bearer chave-anon-publica"), amb)).status).toBe(403);
    expect(chamadas.filter((c) => !c.includes("/rpc/"))).toHaveLength(0);
  });

  it("admin ativo (o banco diz verdadeiro) passa", async () => {
    const { amb } = comRpc(() => Response.json(true));
    expect((await atender(pedido("Bearer jwt-do-admin"), amb)).status).toBe(200);
  });

  it("o agendador (chave de serviço) passa sem perguntar ao banco", async () => {
    const { amb, chamadas } = comRpc(() => Response.json(false));
    expect((await atender(pedido("Bearer service-de-mentira"), amb)).status).toBe(200);
    expect(chamadas.some((c) => c.includes("/rpc/"))).toBe(false);
  });

  it("JWT vencido (401 do banco) vira 401; banco fora do ar, 502", async () => {
    expect((await atender(pedido("Bearer velho"), comRpc(() => new Response("{}", { status: 401 })).amb)).status).toBe(401);
    expect(
      (await atender(pedido("Bearer x"), comRpc(() => { throw new Error("rede"); }).amb)).status,
    ).toBe(502);
  });
});

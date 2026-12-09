// Testes do porteiro do emissor próprio (Vitest, fetch de mentira).
// Espelham supabase/functions/focus-nfe/index.test.ts: o teste injeta um
// `fetch` falso no lugar do Supabase e da SEFAZ, e prova que o porteiro
// recusa quando deve — sem rede, sem SEFAZ, sem certificado.
// Valores FICTÍCIOS.

import { describe, expect, it, vi } from "vitest";
import {
  atender,
  cnpjDoDps,
  enderecoSefaz,
  modeloDoNfce,
  temIndDest,
  validarPedido,
  versaoDoDps,
  versaoDoNfce,
  type Ambiente,
} from "./index";

const LOJA_ID = "00000000-0000-0000-0000-000000000000";
// CNPJ FICTÍCIO, só para o teste.
const CNPJ_LOJA = "12345678000195";
const DPS_DE_TESTE =
  `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.00"><infDPS>` +
  `<prest><CNPJ>${CNPJ_LOJA}</CNPJ></prest>` +
  `<toma><CNPJ>${CNPJ_LOJA}</CNPJ><xNome>Cliente Exemplo</xNome></toma>` +
  `<indDest>0</indDest></infDPS></DPS>`;
const NFCE_DE_TESTE =
  `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe1" versao="4.00">` +
  `<ide><mod>65</mod></ide><emit><CNPJ>${CNPJ_LOJA}</CNPJ></emit></infNFe></NFe>`;

// Monta um `fetch` de mentira: o RPC de permissão responde o que o teste
// mandar, e as leituras de tabela respondem com a loja que o teste mandar.
// Conta quantas vezes a SEFAZ foi chamada — tem que ser ZERO nos recusados.
function ambienteDeMentira(opcoes: {
  pode?: boolean | "funcao-ausente";
  ambienteLoja?: "homologacao" | "producao";
  testeLiberado?: boolean;
  flagExiste?: boolean;
  cnpjLoja?: string;
  notaRegistrada?: boolean;
}): { amb: Ambiente; chamadasSefaz: () => number } {
  let chamadasSefaz = 0;
  const fetchFalso = vi.fn(async (url: string) => {
    const texto = String(url);
    if (
      texto.includes("sefin.producaorestrita.nfse.gov.br") ||
      texto.includes("homologacao.nfce.fazenda.sp.gov.br")
    ) {
      chamadasSefaz++;
    }
    if (texto.includes("/rpc/pode_usar_emissor_proprio")) {
      if (opcoes.pode === "funcao-ausente") {
        return { ok: false, status: 404, json: async () => null };
      }
      return { ok: true, status: 200, json: async () => opcoes.pode ?? true };
    }
    if (texto.includes("configuracoes_fiscais_loja") && texto.includes("emissor_proprio_teste_habilitado")) {
      // A coluna ainda não existe no banco: o PostgREST responde 400 e o
      // porteiro trata como "não liberado" (fail-closed), não como erro.
      if (opcoes.flagExiste === false) {
        return { ok: false, status: 400, json: async () => null };
      }
      return {
        ok: true,
        status: 200,
        json: async () => [{ emissor_proprio_teste_habilitado: opcoes.testeLiberado ?? true }],
      };
    }
    if (texto.includes("configuracoes_fiscais_loja")) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            cnpj: opcoes.cnpjLoja ?? CNPJ_LOJA,
            focus_nfe_ambiente: opcoes.ambienteLoja ?? "homologacao",
          },
        ],
      };
    }
    if (texto.includes("notas_fiscais_arquivos")) {
      return {
        ok: true,
        status: 200,
        json: async () => (opcoes.notaRegistrada ? [{ id: "nota-1" }] : []),
      };
    }
    return { ok: false, status: 404, json: async () => null };
  });
  const amb: Ambiente = {
    env: (nome: string) =>
      nome === "SUPABASE_URL"
        ? "https://exemplo.supabase.co"
        : nome === "SUPABASE_ANON_KEY"
          ? "anon-de-mentira"
          : nome === "SUPABASE_SERVICE_ROLE_KEY"
            ? "service-de-mentira"
            : undefined,
    fetch: fetchFalso as unknown as typeof fetch,
  };
  return { amb, chamadasSefaz: () => chamadasSefaz };
}

function pedidoEmitir(
  ref = "os18-nfsen-proprio-1700000000000",
  xml: string = DPS_DE_TESTE,
  tipo: "nfce" | "nfsen" = "nfsen",
) {
  return new Request("https://funcao.exemplo/", {
    method: "POST",
    headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
    body: JSON.stringify({ loja_id: LOJA_ID, acao: "emitir", tipo, ref, xml }),
  });
}

describe("enderecoSefaz — só homologação existe no código", () => {
  it("a NFS-e Nacional vai para a SEFIN de produção restrita", () => {
    expect(enderecoSefaz("nfsen", "emitir")).toBe(
      "https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse",
    );
  });

  it("a NFC-e vai para a SEFAZ-SP de homologação", () => {
    expect(enderecoSefaz("nfce", "autorizacao")).toBe(
      "https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx",
    );
  });

  it("serviço desconhecido não tem endereço", () => {
    expect(enderecoSefaz("nfsen", "producao")).toBeNull();
  });
});

describe("validarPedido — a ref própria", () => {
  it("aceita a ref com -proprio e o DPS", () => {
    const pedido = validarPedido({
      loja_id: LOJA_ID,
      acao: "emitir",
      tipo: "nfsen",
      ref: "os18-nfsen-proprio-1700000000000",
      xml: DPS_DE_TESTE,
    });
    expect(typeof pedido).not.toBe("string");
  });

  it("aceita a ref própria da NFC-e com o XML da NFe", () => {
    const pedido = validarPedido({
      loja_id: LOJA_ID,
      acao: "emitir",
      tipo: "nfce",
      ref: "os18-nfce-proprio-1700000000000",
      xml: NFCE_DE_TESTE,
    });
    expect(typeof pedido).not.toBe("string");
  });

  it("recusa a ref da Focus (sem -proprio) — nota Focus não entra por aqui", () => {
    expect(
      validarPedido({
        loja_id: LOJA_ID,
        acao: "emitir",
        tipo: "nfsen",
        ref: "os18-nfsen-1700000000000",
        xml: DPS_DE_TESTE,
      }),
    ).toBe("Referência da nota de teste inválida.");
  });

  it("recusa ref com barra ou ponto", () => {
    expect(
      validarPedido({
        loja_id: LOJA_ID,
        acao: "emitir",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-../../x",
        xml: DPS_DE_TESTE,
      }),
    ).toBe("Referência da nota de teste inválida.");
  });

  it("recusa emitir sem XML e com XML do tipo errado", () => {
    expect(
      validarPedido({ loja_id: LOJA_ID, acao: "emitir", tipo: "nfsen", ref: "os18-nfsen-proprio-1" }),
    ).toBe("A nota chegou sem o DPS/XML.");
    expect(
      validarPedido({
        loja_id: LOJA_ID,
        acao: "emitir",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1",
        xml: NFCE_DE_TESTE,
      }),
    ).toBe("A nota chegou sem o DPS.");
  });
});

describe("DPS/NFC-e — leitura do XML no servidor", () => {
  it("lê o CNPJ do prestador", () => {
    expect(cnpjDoDps(DPS_DE_TESTE)).toBe(CNPJ_LOJA);
    expect(cnpjDoDps(NFCE_DE_TESTE)).toBe(CNPJ_LOJA);
  });

  it("lê a versão 1.00 e recusa 1.01", () => {
    expect(versaoDoDps(DPS_DE_TESTE)).toBe("1.00");
    expect(versaoDoDps(DPS_DE_TESTE.replace('versao="1.00"', 'versao="1.01"'))).toBe("1.01");
  });

  it("confere que o indDest está presente", () => {
    expect(temIndDest(DPS_DE_TESTE)).toBe(true);
    expect(temIndDest(DPS_DE_TESTE.replace("<indDest>0</indDest>", ""))).toBe(false);
  });

  it("lê a versão 4.00 e o modelo 65 da NFC-e", () => {
    expect(versaoDoNfce(NFCE_DE_TESTE)).toBe("4.00");
    expect(modeloDoNfce(NFCE_DE_TESTE)).toBe("65");
  });
});

describe("atender — produção recusa e a SEFAZ nunca é chamada", () => {
  it("ambiente produção: 403 motivo producao, zero chamadas à SEFAZ", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ ambienteLoja: "producao" });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(403);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("producao");
    expect(chamadasSefaz()).toBe(0);
  });

  it("flag de teste desligada: 403, mesmo em homologação", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ testeLiberado: false });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(403);
    expect(chamadasSefaz()).toBe(0);
  });

  it("coluna da flag ainda não existe no banco: 403, não 502", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ flagExiste: false });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(403);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("producao");
    expect(chamadasSefaz()).toBe(0);
  });

  it("sem permissão: 403 sem_permissao, antes de ler qualquer dado da loja", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ pode: false });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(403);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_permissao");
    expect(chamadasSefaz()).toBe(0);
  });

  it("função pode_usar_emissor_proprio não existe no banco: 403 com motivo claro", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ pode: "funcao-ausente" });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(403);
    const corpo = (await resposta.json()) as { motivo: string; erro: string };
    expect(corpo.motivo).toBe("funcao_permissao_ausente");
    expect(corpo.erro).toMatch(/ainda não existe neste banco/);
    expect(chamadasSefaz()).toBe(0);
  });

  it("CNPJ do DPS diferente do CNPJ da loja: 403 outra_empresa", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ cnpjLoja: "11111111000191" });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(403);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("outra_empresa");
    expect(chamadasSefaz()).toBe(0);
  });

  it("DPS com versão 1.01: 400 versao_dps, sem enviar nada", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({});
    const resposta = await atender(
      pedidoEmitir(
        "os18-nfsen-proprio-1700000000000",
        DPS_DE_TESTE.replace('versao="1.00"', 'versao="1.01"'),
      ),
      amb,
    );
    expect(resposta.status).toBe(400);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("versao_dps");
    expect(chamadasSefaz()).toBe(0);
  });

  it("DPS sem indDest: 400 sem_inddest, sem enviar nada", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({});
    const resposta = await atender(
      pedidoEmitir(
        "os18-nfsen-proprio-1700000000000",
        DPS_DE_TESTE.replace("<indDest>0</indDest>", ""),
      ),
      amb,
    );
    expect(resposta.status).toBe(400);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_inddest");
    expect(chamadasSefaz()).toBe(0);
  });

  it("NFC-e com modelo errado: 400 modelo_nfce", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({});
    const resposta = await atender(
      pedidoEmitir(
        "os18-nfce-proprio-1700000000000",
        NFCE_DE_TESTE.replace("<mod>65</mod>", "<mod>55</mod>"),
        "nfce",
      ),
      amb,
    );
    expect(resposta.status).toBe(400);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("modelo_nfce");
    expect(chamadasSefaz()).toBe(0);
  });
});

describe("atender — homologação com tudo certo chega até a assinatura", () => {
  it("homologação + flag ligada + permissão: para no 501 sem_assinatura (nada enviado)", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({});
    const resposta = await atender(pedidoEmitir(), amb);
    // A assinatura ainda não existe: o protótipo para aqui de propósito.
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_assinatura");
    expect(chamadasSefaz()).toBe(0);
  });

  it("NFC-e em homologação também para na assinatura", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({});
    const resposta = await atender(
      pedidoEmitir("os18-nfce-proprio-1700000000000", NFCE_DE_TESTE, "nfce"),
      amb,
    );
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_assinatura");
    expect(chamadasSefaz()).toBe(0);
  });
});

describe("atender — cancelar e consultar", () => {
  it("cancelar nota não registrada: 404 nota_desconhecida", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: false });
    const pedido = new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({
        loja_id: LOJA_ID,
        acao: "cancelar",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1700000000000",
        justificativa: "Nota de teste, cancelada na homologação.",
      }),
    });
    const resposta = await atender(pedido, amb);
    expect(resposta.status).toBe(404);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("nota_desconhecida");
  });

  it("cancelar nota registrada: para no 501 sem_cancelamento", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: true });
    const pedido = new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({
        loja_id: LOJA_ID,
        acao: "cancelar",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1700000000000",
        justificativa: "Nota de teste, cancelada na homologação.",
      }),
    });
    const resposta = await atender(pedido, amb);
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_cancelamento");
  });

  it("consultar: 501 nao_implementado (a consulta real ainda não existe)", async () => {
    const { amb } = ambienteDeMentira({});
    const pedido = new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({
        loja_id: LOJA_ID,
        acao: "consultar",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1700000000000",
      }),
    });
    const resposta = await atender(pedido, amb);
    expect(resposta.status).toBe(501);
  });
});

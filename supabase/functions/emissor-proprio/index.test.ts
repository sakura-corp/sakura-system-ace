// Testes do porteiro do emissor próprio (Vitest, fetch de mentira).
// Espelham supabase/functions/focus-nfe/index.test.ts: o teste injeta um
// `fetch` falso no lugar do Supabase e da SEFAZ, e prova que o porteiro
// recusa quando deve — sem rede, sem SEFAZ, sem certificado.
// Valores FICTÍCIOS.

import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import {
  assinarXml,
  atender,
  canonicalizar,
  chaveDaNfce,
  chaveValida,
  clienteMtlsDeno,
  dataHoraBrasilia,
  enderecoSefaz,
  CAMINHOS_SEFAZ_HOMOLOGACAO,
  HOSTS_SEFAZ_HOMOLOGACAO,
  envelopeAutorizacaoNfce,
  envelopeConsultaProtocoloNfce,
  envelopeRecepcaoEventoNfce,
  montarEventoCancelamentoNfce,
  montarInfNFeSupl,
  montarInfNFeSuplV3,
  montarPacoteDeCancelamento,
  montarPacoteDeConsulta,
  montarPacoteDeEnvio,
  montarPedRegEventoCancelamento,
  parseXml,
  validarPedido,
  type Ambiente,
  type CredenciaisAssinatura,
  type CscHomologacao,
  type PacoteDeEnvio,
  type PacoteMtls,
} from "./index";
import CASOS from "../../../scripts/casos-homologacao-emissor-proprio.json";
import { prepararXml } from "../../../scripts/rodar-homologacao-emissor-proprio.mjs";

const LOJA_ID = "00000000-0000-0000-0000-000000000000";
// CNPJ FICTÍCIO, só para o teste.
const CNPJ_LOJA = "12345678000195";
const DPS_DE_TESTE =
  `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infDPS Id="DPS350000021234567800019500001000000000000001">` +
  `<tpAmb>2</tpAmb><prest><CNPJ>${CNPJ_LOJA}</CNPJ></prest>` +
  `<toma><CNPJ>${CNPJ_LOJA}</CNPJ><xNome>Cliente Exemplo</xNome></toma>` +
  `<indDest>0</indDest></infDPS></DPS>`;
const NFCE_DE_TESTE =
  `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe1" versao="4.00">` +
  `<ide><mod>65</mod><tpAmb>2</tpAmb></ide><emit><CNPJ>${CNPJ_LOJA}</CNPJ></emit></infNFe></NFe>`;
// Chave de acesso FICTÍCIA da NFS-e Nacional, 50 dígitos.
const CHAVE_NFSE_TESTE = `352000012${CNPJ_LOJA}${"1".repeat(27)}`;
// Chave de acesso FICTÍCIA com o código aleatório alfanumérico (posições
// 46–49 com letras), como a chave real devolvida pela SEFIN no H2 em
// 10/12/2026 — é válida e o porteiro não pode recusá-la.
const CHAVE_NFSE_LETRAS_TESTE = `352000012${CNPJ_LOJA}${"1".repeat(22)}AB123`;
// Chave de acesso FICTÍCIA, 44 dígitos (CNPJ fictício de teste): a NFC-e
// que vai ao envio SOAP precisa do Id com a chave, para o QR Code.
const CHAVE_NFCE_TESTE = "35261212345678000195650010000000011000000011";
const NFCE_DE_TESTE_COM_CHAVE =
  `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe${CHAVE_NFCE_TESTE}" versao="4.00">` +
  `<ide><mod>65</mod><tpAmb>2</tpAmb></ide><emit><CNPJ>${CNPJ_LOJA}</CNPJ></emit></infNFe></NFe>`;
// CSC/ID Token FICTÍCIOS, só para o teste do QR Code.
const CSC_TESTE: CscHomologacao = { codigo: "0123456789ABCDEF0123456789ABCDEF", id: "1" };

// Chave + certificado de TESTE, gerados só para este arquivo (openssl,
// autoassinado, CN "Teste Emissor Proprio", CNPJ fictício de teste).
// Não é credencial real: não assina nada de verdade, e expira em 1 ano.
const CERT_TESTE_DER_B64 =
  "MIIDczCCAlugAwIBAgIUNl8STRTCymzhQ1/JsaPk2k5gkj4wDQYJKoZIhvcNAQELBQAwSTEeMBwGA1UEAwwVVGVzdGUgRW1pc3NvciBQcm9wcmlvMQ4wDAYDVQQKDAVUZXN0ZTEXMBUGA1UEBRMOMTIzNDU2NzgwMDAxOTUwHhcNMjYxMjA5MTkwMDIwWhcNMjcxMjA5MTkwMDIwWjBJMR4wHAYDVQQDDBVUZXN0ZSBFbWlzc29yIFByb3ByaW8xDjAMBgNVBAoMBVRlc3RlMRcwFQYDVQQFEw4xMjM0NTY3ODAwMDE5NTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAN0eVvLrr784jgfKMRV8uv6I+GwZ/FwgOOnWIK3cAr1hpifeKDbmv3Wl5z0j2cmAZwhkHcDXcTYT3RZHKPu3SIit+EC+jLRvuZgWk571HVvkE/yUBL/bOWUHdlf/nm2Mcw/o2cANdqc976SpL2fmPsB6Uo3WJmREKlAVLoBTjY9xuc0gaXGs06XgqiPj+9HXeJknYl7kibCllZ/H3I6I6i5Oxw0VOSOQBwVd/Jy/1k5UcFX9hhJB2RXGMYc84i2PQPTiYFAjQ0RymV8k1I6CX2udWUPp1McaSiyB4wDvgXSfVAY0ZyG31+pYp8Bzhc5w/6U+fAUsM4Dv5IK4PLcKvCcCAwEAAaNTMFEwHQYDVR0OBBYEFFSdHyJZi2xJTPwoOH6tXoldai6vMB8GA1UdIwQYMBaAFFSdHyJZi2xJTPwoOH6tXoldai6vMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAHocaWTmnHf/MDpaxt/Uo9W5xda1F14RoYTuCeO7oXyKG57HFICQyDeNcCBorGYcNH3Q64kR4UNgl3dQbCgXRHX9A9mUUnTmBuhip8PpdxfZiDJUPmUnvVDkWXiGs69igF4kV95gvRMb/TcEm2CykOkSkeMZygV4dKTQwaWmhDOTZb6OnumjPAcXS21/g6qy3RytG8f1m/F7yzZqx0oUJyBmFYS7Yblse4wYa+yvQf8HVXsiL/ACU3R/yGAc9iIg7cJ6gCChWd4ArYsW8Xjz2IbhM1um3LKjtKpFDKyh8X8xtnsfI3aPbzyaVVCgNc+/IdziIlqanlh5oEovG0ACQ8M=";
const CHAVE_TESTE_PKCS8_B64 =
  "MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQDdHlby66+/OI4HyjEVfLr+iPhsGfxcIDjp1iCt3AK9YaYn3ig25r91pec9I9nJgGcIZB3A13E2E90WRyj7t0iIrfhAvoy0b7mYFpOe9R1b5BP8lAS/2zllB3ZX/55tjHMP6NnADXanPe+kqS9n5j7AelKN1iZkRCpQFS6AU42PcbnNIGlxrNOl4Koj4/vR13iZJ2Je5ImwpZWfx9yOiOouTscNFTkjkAcFXfycv9ZOVHBV/YYSQdkVxjGHPOItj0D04mBQI0NEcplfJNSOgl9rnVlD6dTHGkosgeMA74F0n1QGNGcht9fqWKfAc4XOcP+lPnwFLDOA7+SCuDy3CrwnAgMBAAECggEAFvM+CWhEAqq/NyNvH8X6mfj5IS3l9GFAdv4gwIWG3/AsMOl32WbuyqpltgIBafmCotYoA8AjbH5NorElGac8MeTYpk5WHVOWpaimOXKYfFVPwRX96N87SvdQ0Fu5g7D3BQOL4klOHkKpRmPBsLIu+NxZXYZeJWcGe0Rk4gXfZLAIJ9H8vv4GO6wpZxU1bGOaPB2y20m7UYj2Z3phm1r+vdsZZcqNKPbbR5TCh7bddV2o/fxp5irCUWU63DwryNqR0kt4D4KdQPMtNWOCEybdruOohWjJNVDSA2BkmcewFTrrn/Ci+XzjsBaUoHbM+VjPnVW3IraMclXd8eGqMt/DkQKBgQD7FJ4Wasd5u6MrbiA6tHAlcP9glF0Tkw6tQBhNpdVDsICqrlUKH0sVOqFuHnDDN0X63Gr+/Ocej4Lel23KCVnIggiPemyn+1g5b+kU/2H/nNYA/y0din5K1G/6LZ/MAmAcZcMisu9Bzz7k3hOHFzldjP/sY85Sd+i/n1uUdVtLUQKBgQDhc2/kqBbaB6fuLQaoHxo8vkQouAWcMTY88SdEE0aWKDqdoCf21UzVGPjbOdrJyxkiPuchHUu03ft02oGfLNUxgvqlL2jvyu2FNAwXUwaGcWyypYXjvIRwJDZdvRB/422SAZ5wWr3g+07GU4I7kOgZZHMBstqTqw9mlVWEIB3B9wKBgCw+5OD0bjSQkV+M55cQxxaCBC7j1kclyhdTzTSZvaxRBUuOryO6ggO6sknyiVKNggKEJ0LKFHx5M8nAC7Pn0++WoqWOIGm1zEVK6Fsv6fgejkPcs/mZt0m+iAEhWyCbZo56jFmoCKujNuUkEXLj79MBjvP8XpZ/1P83uO6/g5gRAoGAZdtKnUrX8C9vTmsnS8OpjfIER0VEu5l8QLJPJDF1PZf1S4u1Io6hxNEgdaNA1tSciV1T/SEIODHmTpf94hVWSKU9am3uAhBzmS+3mr4W/5y1GE0yHX7pcuTZbyZhEvaEZWe31lkY2lGP+Ih4GUNRqU85qnXMzNSHA7jKRwRfjWcCgYAbLwXLLyJ5IoATOYZNEW1RcVm46hVJ48OM5LuxW5qud6+/JodVQY/ccdM3a2q2AQLhCGgi5NNAf+kk1LMzQ5nUJBwMNAX0goXwT5GhCN9ujTdhm7Ce+kNKjENT+MW38OsFtZKsAadR2tDRY/SWJY2Ny+nFYSwWzPXBtlFBJeVOEg==";
const CHAVE_PUBLICA_TESTE_SPKI_B64 =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA3R5W8uuvvziOB8oxFXy6/oj4bBn8XCA46dYgrdwCvWGmJ94oNua/daXnPSPZyYBnCGQdwNdxNhPdFkco+7dIiK34QL6MtG+5mBaTnvUdW+QT/JQEv9s5ZQd2V/+ebYxzD+jZwA12pz3vpKkvZ+Y+wHpSjdYmZEQqUBUugFONj3G5zSBpcazTpeCqI+P70dd4mSdiXuSJsKWVn8fcjojqLk7HDRU5I5AHBV38nL/WTlRwVf2GEkHZFcYxhzziLY9A9OJgUCNDRHKZXyTUjoJfa51ZQ+nUxxpKLIHjAO+BdJ9UBjRnIbfX6linwHOFznD/pT58BSwzgO/kgrg8twq8JwIDAQAB";

const SEGREDO_TESTE: CredenciaisAssinatura = {
  certificadoDerB64: CERT_TESTE_DER_B64,
  chavePkcs8DerB64: CHAVE_TESTE_PKCS8_B64,
};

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
  chaveRegistrada?: string;
  storagePath?: string;
  xmlGuardado?: string | null;
  segredo?: CredenciaisAssinatura | null;
  csc?: CscHomologacao | null | "falha";
  clienteMtls?: Ambiente["clienteMtls"];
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
    if (texto.includes("segredos_emissor_proprio_loja")) {
      // A leitura do CSC é separada da leitura do certificado: sem CSC
      // (linha vazia) o porteiro para no sem_csc — e a falta do CSC nunca
      // derruba a leitura do certificado (o caminho da NFS-e).
      if (texto.includes("csc_codigo")) {
        if (opcoes.csc === "falha") return { ok: false, status: 500, json: async () => null };
        if (!opcoes.csc) {
          return { ok: true, status: 200, json: async () => [{ csc_codigo: "", csc_id: "" }] };
        }
        return {
          ok: true,
          status: 200,
          json: async () => {
            const { codigo, id } = opcoes.csc as CscHomologacao;
            return [{ csc_codigo: codigo, csc_id: id }];
          },
        };
      }
      // Sem certificado no cofre: o porteiro para no 501 sem_assinatura.
      // O PostgREST devolve os nomes das colunas do banco.
      if (!opcoes.segredo) {
        return { ok: false, status: 404, json: async () => null };
      }
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            certificado_der_base64: opcoes.segredo?.certificadoDerB64,
            chave_privada_pkcs8_base64: opcoes.segredo?.chavePkcs8DerB64,
          },
        ],
      };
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
        json: async () =>
          opcoes.notaRegistrada
            ? [
                {
                  id: "nota-1",
                  chave_acesso: opcoes.chaveRegistrada ?? CHAVE_NFSE_TESTE,
                  storage_path: opcoes.storagePath ?? "nfse/2026-12/uuid-nfse-10.xml",
                },
              ]
            : [],
      };
    }
    if (texto.includes("/storage/v1/object/")) {
      if (opcoes.xmlGuardado === null) {
        return { ok: false, status: 404, json: async () => null };
      }
      const xml = opcoes.xmlGuardado ?? "<NFSe>guardada</NFSe>";
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new TextEncoder().encode(xml).buffer,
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
    clienteMtls: opcoes.clienteMtls,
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

  it("DPS com versão 1.00: 400 versao_dps, sem enviar nada", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({});
    const resposta = await atender(
      pedidoEmitir(
        "os18-nfsen-proprio-1700000000000",
        DPS_DE_TESTE.replace('versao="1.02"', 'versao="1.00"'),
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

describe("atender — cancelar e consultar (o pacote mTLS, como o preparar)", () => {
  function pedidoAcao(
    acao: "consultar" | "cancelar" | "baixar",
    extras: Record<string, unknown> = {},
    tipo: "nfce" | "nfsen" = "nfsen",
  ) {
    return new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({
        loja_id: LOJA_ID,
        acao,
        tipo,
        ref: `os18-${tipo}-proprio-1700000000000`,
        ...extras,
      }),
    });
  }

  it("cancelar nota não registrada: 404 nota_desconhecida", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: false });
    const resposta = await atender(
      pedidoAcao("cancelar", { justificativa: "Nota de teste, cancelada na homologação." }),
      amb,
    );
    expect(resposta.status).toBe(404);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("nota_desconhecida");
  });

  it("cancelar nota registrada sem certificado no cofre: 501 sem_assinatura", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: true });
    const resposta = await atender(
      pedidoAcao("cancelar", { justificativa: "Nota de teste, cancelada na homologação." }),
      amb,
    );
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_assinatura");
  });

  it("cancelar NFS-e: o pacote leva o evento 101101 assinado, gzip+base64, para o /eventos", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({
      notaRegistrada: true,
      segredo: SEGREDO_TESTE,
    });
    const resposta = await atender(
      pedidoAcao("cancelar", { justificativa: "Nota de teste, cancelada na homologação." }),
      amb,
    );
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { ok: boolean; dados: PacoteMtls };
    expect(corpo.ok).toBe(true);
    expect(corpo.dados.metodo).toBe("POST");
    expect(corpo.dados.url).toBe(
      `https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse/${CHAVE_NFSE_TESTE}/eventos`,
    );
    expect(corpo.dados.certificadoPem).toMatch(/^-----BEGIN CERTIFICATE-----/);
    const pedido = JSON.parse(corpo.dados.corpo) as { pedidoRegistroEventoXmlGZipB64: string };
    const eventoXml = gunzipSync(
      Buffer.from(pedido.pedidoRegistroEventoXmlGZipB64, "base64"),
    ).toString("utf8");
    expect(eventoXml).toContain(`<infPedReg Id="PRE${CHAVE_NFSE_TESTE}101101">`);
    expect(eventoXml).toContain("<cMotivo>9</cMotivo>");
    expect(eventoXml).toContain("<xMotivo>Nota de teste, cancelada na homologação.</xMotivo>");
    expect(eventoXml).toContain("<Signature");
    expect(chamadasSefaz()).toBe(0);
  });

  it("cancelar NFS-e com a chave no pedido (roteiro de homologação): não precisa do registro", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: false, segredo: SEGREDO_TESTE });
    const resposta = await atender(
      pedidoAcao("cancelar", {
        justificativa: "Nota de teste, cancelada na homologação.",
        chave: CHAVE_NFSE_TESTE,
      }),
      amb,
    );
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { dados: PacoteMtls };
    expect(corpo.dados.url).toContain(CHAVE_NFSE_TESTE);
  });

  it("cancelar NFC-e sem protocolo: 400 sem_protocolo, sem montar evento", async () => {
    const { amb } = ambienteDeMentira({
      notaRegistrada: true,
      chaveRegistrada: CHAVE_NFCE_TESTE,
      segredo: SEGREDO_TESTE,
    });
    const resposta = await atender(
      pedidoAcao(
        "cancelar",
        { justificativa: "Nota de teste, cancelada na homologação." },
        "nfce",
      ),
      amb,
    );
    expect(resposta.status).toBe(400);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_protocolo");
  });

  it("cancelar NFC-e com protocolo: o pacote leva o SOAP do NFeRecepcaoEvento4 com o 110111", async () => {
    const { amb } = ambienteDeMentira({
      notaRegistrada: true,
      chaveRegistrada: CHAVE_NFCE_TESTE,
      segredo: SEGREDO_TESTE,
    });
    const resposta = await atender(
      pedidoAcao(
        "cancelar",
        { justificativa: "Nota de teste, cancelada na homologação.", protocolo: "135260000000001" },
        "nfce",
      ),
      amb,
    );
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { ok: boolean; dados: PacoteMtls };
    expect(corpo.ok).toBe(true);
    expect(corpo.dados.url).toBe(
      "https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeRecepcaoEvento4.asmx",
    );
    expect(corpo.dados.corpo).toContain("NFeRecepcaoEvento4");
    expect(corpo.dados.corpo).toContain(`<infEvento Id="ID110111${CHAVE_NFCE_TESTE}01">`);
    expect(corpo.dados.corpo).toContain("<tpEvento>110111</tpEvento>");
    expect(corpo.dados.corpo).toContain("<nProt>135260000000001</nProt>");
    expect(corpo.dados.corpo).toContain("<Signature");
  });

  it("consultar NFS-e: o pacote é um GET no /nfse/{chave}", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({
      notaRegistrada: true,
      segredo: SEGREDO_TESTE,
    });
    const resposta = await atender(pedidoAcao("consultar"), amb);
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { ok: boolean; dados: PacoteMtls };
    expect(corpo.ok).toBe(true);
    expect(corpo.dados.metodo).toBe("GET");
    expect(corpo.dados.url).toBe(
      `https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse/${CHAVE_NFSE_TESTE}`,
    );
    expect(corpo.dados.corpo).toBe("");
    expect(corpo.dados.certificadoPem).toMatch(/^-----BEGIN CERTIFICATE-----/);
    expect(chamadasSefaz()).toBe(0);
  });

  // Saber se a NFS-e saiu quando a resposta do envio se perdeu.
  const DPS_DA_LOJA = `DPS35032082${CNPJ_LOJA}00001001798473600001`;

  it("consultar NFS-e pelo Id da DPS: GET no /dps/{id}, sem precisar do registro", async () => {
    const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE });
    const resposta = await atender(pedidoAcao("consultar", { dps: DPS_DA_LOJA }), amb);
    expect(resposta.status).toBe(200);
    const { dados } = (await resposta.json()) as { dados: PacoteMtls };
    expect(dados).toMatchObject({
      metodo: "GET",
      corpo: "",
      url: `https://sefin.producaorestrita.nfse.gov.br/SefinNacional/dps/${DPS_DA_LOJA}`,
    });
  });

  it("consultar pelo Id da DPS de outra empresa (ou de CPF): 403, sem ler o cofre", async () => {
    for (const dps of [DPS_DA_LOJA.replace(CNPJ_LOJA, "99888777000166"), DPS_DA_LOJA.replace("DPS35032082", "DPS35032081")]) {
      const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE });
      const resposta = await atender(pedidoAcao("consultar", { dps }), amb);
      expect(resposta.status).toBe(403);
      const urls = vi.mocked(amb.fetch).mock.calls.map((c) => String(c[0]));
      expect(urls.some((u) => u.includes("segredos_emissor_proprio_loja"))).toBe(false);
    }
  });

  it("Id da DPS fora do formato, em outra ação, em NFC-e ou junto da chave: 400", async () => {
    const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE });
    const casos = [
      pedidoAcao("consultar", { dps: `${DPS_DA_LOJA}/../nfse` }),
      pedidoAcao("consultar", { dps: 1 }),
      pedidoAcao("consultar", { dps: DPS_DA_LOJA, chave: CHAVE_NFSE_TESTE }),
      pedidoAcao("consultar", { dps: DPS_DA_LOJA }, "nfce"),
      pedidoAcao("cancelar", { dps: DPS_DA_LOJA, justificativa: "Nota de teste cancelada no teste." }),
    ];
    for (const caso of casos) expect((await atender(caso, amb)).status).toBe(400);
  });

  it("consultar NFC-e: o pacote é o SOAP consSitNFe", async () => {
    const { amb } = ambienteDeMentira({
      notaRegistrada: true,
      chaveRegistrada: CHAVE_NFCE_TESTE,
      segredo: SEGREDO_TESTE,
    });
    const resposta = await atender(pedidoAcao("consultar", {}, "nfce"), amb);
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { dados: PacoteMtls };
    expect(corpo.dados.url).toBe(
      "https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeConsultaProtocolo4.asmx",
    );
    expect(corpo.dados.corpo).toContain("<consSitNFe");
    expect(corpo.dados.corpo).toContain(`<chNFe>${CHAVE_NFCE_TESTE}</chNFe>`);
  });

  it("consultar nota não registrada e sem chave no pedido: 404 nota_desconhecida", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: false });
    const resposta = await atender(pedidoAcao("consultar"), amb);
    expect(resposta.status).toBe(404);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("nota_desconhecida");
  });

  it("consultar sem certificado no cofre: 501 sem_assinatura", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: true });
    const resposta = await atender(pedidoAcao("consultar"), amb);
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_assinatura");
  });
});

describe("atender — baixar (o XML guardado no Storage)", () => {
  function pedidoBaixar(arquivo: "xml" | "danfe") {
    return new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({
        loja_id: LOJA_ID,
        acao: "baixar",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1700000000000",
        arquivo,
      }),
    });
  }

  it("xml registrado: devolve o arquivo guardado, em base64", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: true });
    const resposta = await atender(pedidoBaixar("xml"), amb);
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as {
      ok: boolean;
      tipo_conteudo: string;
      conteudo_base64: string;
    };
    expect(corpo.ok).toBe(true);
    expect(corpo.tipo_conteudo).toBe("application/xml");
    expect(Buffer.from(corpo.conteudo_base64, "base64").toString("utf8")).toBe(
      "<NFSe>guardada</NFSe>",
    );
  });

  it("danfe: 404 sem_arquivo — o emissor próprio ainda não guarda o DANFE", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: true });
    const resposta = await atender(pedidoBaixar("danfe"), amb);
    expect(resposta.status).toBe(404);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_arquivo");
  });

  it("nota não registrada: 404 nota_desconhecida", async () => {
    const { amb } = ambienteDeMentira({ notaRegistrada: false });
    const resposta = await atender(pedidoBaixar("xml"), amb);
    expect(resposta.status).toBe(404);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("nota_desconhecida");
  });
});

describe("validarPedido — chave e motivo do cancelamento", () => {
  it("consultar com chave de tamanho errado recusa antes de qualquer leitura", () => {
    const resultado = validarPedido({
      loja_id: LOJA_ID,
      acao: "consultar",
      tipo: "nfsen",
      ref: "os18-nfsen-proprio-1700000000000",
      chave: "123",
    });
    expect(typeof resultado).toBe("string");
    expect(resultado).toMatch(/chave da nota/);
  });

  it("cancelar com cMotivo fora de 1, 2 ou 9 recusa", () => {
    const resultado = validarPedido({
      loja_id: LOJA_ID,
      acao: "cancelar",
      tipo: "nfsen",
      ref: "os18-nfsen-proprio-1700000000000",
      justificativa: "Nota de teste, cancelada na homologação.",
      cMotivo: 5,
    });
    expect(typeof resultado).toBe("string");
    expect(resultado).toMatch(/motivo do cancelamento/);
  });

  it("chaveValida: NFS-e 50 dígitos (com ou sem o prefixo NFS), NFC-e 44", () => {
    expect(chaveValida(CHAVE_NFSE_TESTE, "nfsen")).toBe(true);
    expect(chaveValida(`NFS${CHAVE_NFSE_TESTE}`, "nfsen")).toBe(true);
    expect(chaveValida(CHAVE_NFSE_TESTE, "nfce")).toBe(false);
    expect(chaveValida(CHAVE_NFCE_TESTE, "nfce")).toBe(true);
    expect(chaveValida(CHAVE_NFCE_TESTE, "nfsen")).toBe(false);
    expect(chaveValida("123", "nfsen")).toBe(false);
  });

  it("chaveValida: NFS-e aceita letras no código aleatório (posições 46–49)", () => {
    expect(chaveValida(CHAVE_NFSE_LETRAS_TESTE, "nfsen")).toBe(true);
    expect(chaveValida(`NFS${CHAVE_NFSE_LETRAS_TESTE}`, "nfsen")).toBe(true);
    // Letra fora do código aleatório continua inválida: nas posições 1–45
    // e no DV (posição 50).
    expect(chaveValida(`A${"1".repeat(49)}`, "nfsen")).toBe(false);
    expect(chaveValida(`${"1".repeat(49)}A`, "nfsen")).toBe(false);
    expect(chaveValida(CHAVE_NFSE_LETRAS_TESTE, "nfce")).toBe(false);
  });
});

describe("evento de cancelamento da NFS-e (e101101, Anexo II)", () => {
  it("o pedido tem o Id PRE+chave+101101, o autor, o motivo e a justificativa", () => {
    const xml = montarPedRegEventoCancelamento({
      chave: CHAVE_NFSE_TESTE,
      cnpjAutor: CNPJ_LOJA,
      cMotivo: 2,
      xMotivo: "Serviço não prestado, nota de teste.",
      agora: new Date("2026-12-09T10:00:00-03:00"),
    });
    expect(xml).toContain(`<?xml version="1.0" encoding="UTF-8"?>`);
    expect(xml).toContain(`<pedRegEvento versao="1.02"`);
    expect(xml).toContain(`<infPedReg Id="PRE${CHAVE_NFSE_TESTE}101101">`);
    expect(xml).toContain("<tpAmb>2</tpAmb>");
    expect(xml).toContain("<dhEvento>2026-12-09T10:00:00-03:00</dhEvento>");
    expect(xml).toContain(`<chNFSe>${CHAVE_NFSE_TESTE}</chNFSe>`);
    expect(xml).toContain(`<CNPJAutor>${CNPJ_LOJA}</CNPJAutor>`);
    // Ordem do esquema 1.02: o autor vem ANTES da chave (E1235 em
    // 10/12/2026 quando chNFSe vinha antes do CNPJAutor).
    expect(xml.indexOf(`<CNPJAutor>${CNPJ_LOJA}</CNPJAutor>`)).toBeLessThan(
      xml.indexOf(`<chNFSe>${CHAVE_NFSE_TESTE}</chNFSe>`),
    );
    expect(xml).toContain("<xDesc>Cancelamento de NFS-e</xDesc>");
    expect(xml).toContain("<cMotivo>2</cMotivo>");
    expect(xml).toContain("<xMotivo>Serviço não prestado, nota de teste.</xMotivo>");
  });

  it("a justificativa com & e < vai escapada, sem quebrar o XML", () => {
    const xml = montarPedRegEventoCancelamento({
      chave: CHAVE_NFSE_TESTE,
      cnpjAutor: CNPJ_LOJA,
      cMotivo: 9,
      xMotivo: "Erro & teste <duplicado>, nota de teste.",
      agora: new Date("2026-12-09T10:00:00-03:00"),
    });
    expect(xml).toContain("Erro &amp; teste &lt;duplicado&gt;");
    expect(() => parseXml(xml)).not.toThrow();
  });

  it("dataHoraBrasilia: o instante sai em -03:00, sem milissegundos nem Z", () => {
    expect(dataHoraBrasilia(new Date("2026-12-09T13:00:00.000Z"))).toBe(
      "2026-12-09T10:00:00-03:00",
    );
  });

  it("o pedido assinado leva a Signature com referência ao infPedReg", async () => {
    const xml = montarPedRegEventoCancelamento({
      chave: CHAVE_NFSE_TESTE,
      cnpjAutor: CNPJ_LOJA,
      cMotivo: 1,
      xMotivo: "Erro na emissão, nota de teste.",
      agora: new Date("2026-12-09T10:00:00-03:00"),
    });
    const assinado = await assinarXml(xml, SEGREDO_TESTE, "infPedReg");
    expect(assinado).toContain("<Signature");
    expect(assinado).toContain(`URI="#PRE${CHAVE_NFSE_TESTE}101101"`);
    // A assinatura é irmã do infPedReg, não filha dele.
    expect(assinado).toContain("</infPedReg><Signature");
  });

  it("montarPacoteDeCancelamento (NFS-e) assina e devolve o pacote do /eventos", async () => {
    const pacote = await montarPacoteDeCancelamento(
      {
        loja_id: LOJA_ID,
        acao: "cancelar",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1700000000000",
        justificativa: "Nota de teste, cancelada na homologação.",
      },
      CHAVE_NFSE_TESTE,
      CNPJ_LOJA,
      SEGREDO_TESTE,
    );
    expect(pacote).not.toBeNull();
    expect(pacote?.metodo).toBe("POST");
    expect(pacote?.url).toContain(`/nfse/${CHAVE_NFSE_TESTE}/eventos`);
    expect(pacote?.contentType).toBe("application/json");
  });

  it("montarPacoteDeConsulta (NFS-e) é um GET com a chave no endereço", async () => {
    const pacote = await montarPacoteDeConsulta(
      {
        loja_id: LOJA_ID,
        acao: "consultar",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1700000000000",
      },
      CHAVE_NFSE_TESTE,
      SEGREDO_TESTE,
    );
    expect(pacote).not.toBeNull();
    expect(pacote?.metodo).toBe("GET");
    expect(pacote?.url).toBe(
      `https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse/${CHAVE_NFSE_TESTE}`,
    );
    expect(pacote?.corpo).toBe("");
  });
});

describe("consulta e cancelamento da NFC-e (SOAP 4.00)", () => {
  it("envelopeConsultaProtocoloNfce: consSitNFe com a chave e tpAmb 2", () => {
    const envelope = envelopeConsultaProtocoloNfce(CHAVE_NFCE_TESTE);
    expect(envelope).toContain("<consSitNFe");
    // O webservice exige o nfeDadosMsg, como na autorização e no evento.
    expect(envelope).toContain(
      '<soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeConsultaProtocolo4"><consSitNFe',
    );
    expect(envelope).toContain("<tpAmb>2</tpAmb>");
    expect(envelope).toContain("<xServ>CONSULTAR</xServ>");
    expect(envelope).toContain(`<chNFe>${CHAVE_NFCE_TESTE}</chNFe>`);
  });

  it("montarEventoCancelamentoNfce: envEvento 110111 com nProt e xJust", () => {
    const xml = montarEventoCancelamentoNfce({
      chave: CHAVE_NFCE_TESTE,
      cnpjEmitente: CNPJ_LOJA,
      protocolo: "135260000000001",
      justificativa: "Nota de teste, cancelada na homologação.",
      agora: new Date("2026-12-09T10:00:00-03:00"),
    });
    expect(xml).toContain(`<infEvento Id="ID110111${CHAVE_NFCE_TESTE}01">`);
    expect(xml).toContain("<cOrgao>35</cOrgao>");
    expect(xml).toContain("<tpEvento>110111</tpEvento>");
    expect(xml).toContain("<descEvento>Cancelamento</descEvento>");
    expect(xml).toContain("<nProt>135260000000001</nProt>");
    expect(xml).toContain("<xJust>Nota de teste, cancelada na homologação.</xJust>");
    expect(() => parseXml(xml)).not.toThrow();
  });

  it("o evento da NFC-e assinado leva a Signature com referência ao infEvento", async () => {
    const xml = montarEventoCancelamentoNfce({
      chave: CHAVE_NFCE_TESTE,
      cnpjEmitente: CNPJ_LOJA,
      protocolo: "135260000000001",
      justificativa: "Nota de teste, cancelada na homologação.",
      agora: new Date("2026-12-09T10:00:00-03:00"),
    });
    const assinado = await assinarXml(xml, SEGREDO_TESTE, "infEvento");
    expect(assinado).toContain("<Signature");
    expect(assinado).toContain(`URI="#ID110111${CHAVE_NFCE_TESTE}01"`);
    expect(assinado).toContain("</infEvento><Signature");
  });

  it("envelopeRecepcaoEventoNfce: o evento assinado vai no NFeRecepcaoEvento4", () => {
    const envelope = envelopeRecepcaoEventoNfce("<envEvento>assinado</envEvento>");
    expect(envelope).toContain("NFeRecepcaoEvento4");
    expect(envelope).toContain("<envEvento>assinado</envEvento>");
  });
});

describe("envelopes SOAP da NFC-e — um XML só, sem declaração no meio", () => {
  const evento = () =>
    montarEventoCancelamentoNfce({
      chave: CHAVE_NFCE_TESTE,
      cnpjEmitente: CNPJ_LOJA,
      protocolo: "135260000000001",
      justificativa: "  Cliente desistiu\nda compra — “troca” 🚗  ",
      agora: new Date("2026-12-09T10:00:00-03:00"),
    });

  it("cancelamento: a declaração do evento assinado não vai para dentro do Body", async () => {
    const envelope = envelopeRecepcaoEventoNfce(await assinarXml(evento(), SEGREDO_TESTE, "infEvento"));
    expect(envelope.match(/<\?xml/g)).toHaveLength(1);
    expect(envelope).toContain('NFeRecepcaoEvento4"><envEvento versao="1.00"');
  });

  it("autorização: idem, se o XML chegar com declaração", () => {
    const envelope = envelopeAutorizacaoNfce(`<?xml version="1.0" encoding="UTF-8"?>${NFCE_DE_TESTE_COM_CHAVE}`);
    expect(envelope.match(/<\?xml/g)).toHaveLength(1);
  });

  it("xJust sai no formato do esquema: sem quebra de linha, ponta ou símbolo fora do Latin-1", () => {
    expect(evento()).toContain("<xJust>Cliente desistiu da compra - &quot;troca&quot;</xJust>");
  });

  it("justificativa que encolhe pra menos de 15 caracteres na limpeza é recusada", () => {
    const pedido = validarPedido({
      loja_id: "00000000-0000-0000-0000-000000000000",
      acao: "cancelar",
      tipo: "nfce",
      ref: "os18-nfce-proprio-1",
      protocolo: "135260000000001",
      justificativa: "erro 🚗🚗🚗🚗🚗🚗🚗",
    });
    expect(pedido).toMatch(/15 a 255/);
  });
});

describe("xMotivo do cancelamento da NFS-e no formato do TSMotivo", () => {
  const sujo = "  Serviço não prestado\r\n– cliente “desistiu” 🚗  ";
  const limpo = "Serviço não prestado - cliente &quot;desistiu&quot;";

  it("o evento sai sem ponta, quebra de linha ou símbolo fora do tipo", () => {
    const xml = montarPedRegEventoCancelamento({
      chave: "1".repeat(50),
      cnpjAutor: CNPJ_LOJA,
      cMotivo: 9,
      xMotivo: sujo,
      agora: new Date("2026-12-09T10:00:00-03:00"),
    });
    expect(xml).toContain(`<xMotivo>${limpo}</xMotivo>`);
  });

  it("o tamanho é conferido depois da limpeza", () => {
    const pedido = validarPedido({
      loja_id: "00000000-0000-0000-0000-000000000000",
      acao: "cancelar",
      tipo: "nfsen",
      ref: "os18-nfsen-proprio-1",
      justificativa: "erro 🚗🚗🚗🚗🚗🚗🚗",
    });
    expect(pedido).toMatch(/15 a 255/);
  });
});

describe("assinarXml — XMLDSig enveloped com a chave de teste", () => {
  function b64ParaBytes(b64: string): Uint8Array {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }

  function acharElemento(no: unknown, nome: string): Record<string, unknown> | null {
    const n = no as { tipo?: string; nome?: string; filhos?: unknown[] };
    if (n?.tipo === "elemento") {
      if (n.nome === nome) return n;
      for (const filho of n.filhos ?? []) {
        const achado = acharElemento(filho, nome);
        if (achado) return achado;
      }
    }
    return null;
  }

  it("assina o DPS: Signature irmã do infDPS (filha da raiz), digest e RSA verificam", async () => {
    const assinado = await assinarXml(DPS_DE_TESTE, SEGREDO_TESTE, "infDPS");
    expect(assinado).toContain('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">');
    expect(assinado.indexOf("<Signature")).toBeGreaterThan(assinado.indexOf("</infDPS>"));
    expect(assinado).toContain(`<X509Certificate>${CERT_TESTE_DER_B64}</X509Certificate>`);

    // O digest é o SHA-256 da C14N do infDPS sem a assinatura.
    const raizOriginal = parseXml(DPS_DE_TESTE);
    const infDpsOriginal = acharElemento(raizOriginal, "infDPS");
    const canonAlvo = canonicalizar(infDpsOriginal as never, new Set());
    const digestEsperado = Buffer.from(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonAlvo)),
    ).toString("base64");
    const digestNoXml = assinado.match(/<DigestValue>([^<]+)<\/DigestValue>/)?.[1];
    expect(digestNoXml).toBe(digestEsperado);

    // A assinatura RSA-SHA256 verifica sobre o SignedInfo canonicalizado.
    const raizAssinada = parseXml(assinado);
    const signature = acharElemento(raizAssinada, "Signature");
    const signedInfo = acharElemento(signature, "SignedInfo");
    const canonSignedInfo = canonicalizar(signedInfo as never, new Set());
    const assinaturaB64 = assinado.match(/<SignatureValue>([^<]+)<\/SignatureValue>/)?.[1] ?? "";
    const chavePublica = await crypto.subtle.importKey(
      "spki",
      b64ParaBytes(CHAVE_PUBLICA_TESTE_SPKI_B64),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const verifica = await crypto.subtle.verify(
      { name: "RSASSA-PKCS1-v1_5" },
      chavePublica,
      b64ParaBytes(assinaturaB64),
      new TextEncoder().encode(canonSignedInfo),
    );
    expect(verifica).toBe(true);

    // O SignedInfo literal já é a própria C14N (o assinador o escreve canônico).
    const signedInfoLiteral = assinado.slice(
      assinado.indexOf("<SignedInfo"),
      assinado.indexOf("</SignedInfo>") + "</SignedInfo>".length,
    );
    expect(signedInfoLiteral).toBe(canonSignedInfo);
  });

  it("assina a NFC-e (infNFe) com RSA-SHA1, como o esquema PL_009 exige", async () => {
    const assinado = await assinarXml(NFCE_DE_TESTE, SEGREDO_TESTE, "infNFe");
    expect(assinado).toContain('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">');
    expect(assinado.indexOf("<Signature")).toBeGreaterThan(assinado.indexOf("</infNFe>"));
    // SHA-256 aqui é rejeição 225 na SEFAZ (provado em 11/12/2026).
    expect(assinado).toContain('Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"');
    expect(assinado).toContain('Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"');
    expect(assinado).toContain("<DigestValue>");
    expect(assinado).toContain("<SignatureValue>");
  });
});

describe("atender — emitir com certificado no cofre", () => {
  function clienteMtlsDeMentira(respostaSefaz: { status: number; corpo: unknown; texto?: string }) {
    let chamadas = 0;
    let corpoEnviado: unknown = null;
    let fecharChamado = 0;
    const clienteMtls: Ambiente["clienteMtls"] = () => ({
      ok: true,
      fetch: (async (_url: string, init?: RequestInit) => {
        chamadas++;
        corpoEnviado = init?.body ?? null;
        return {
          ok: respostaSefaz.status >= 200 && respostaSefaz.status < 300,
          status: respostaSefaz.status,
          json: async () => respostaSefaz.corpo,
          text: async () => respostaSefaz.texto ?? JSON.stringify(respostaSefaz.corpo),
        };
      }) as typeof fetch,
      fechar: () => {
        fecharChamado++;
      },
    });
    return {
      clienteMtls,
      chamadas: () => chamadas,
      corpoEnviado: () => corpoEnviado,
      fecharChamado: () => fecharChamado,
    };
  }

  it("NFS-e: assina, envia por mTLS e volta 200 com a chave (fetch comum não chama a SEFAZ)", async () => {
    const mtls = clienteMtlsDeMentira({
      status: 201,
      corpo: { chaveAcesso: "NFS1234567890", nfseXmlGZipB64: "e30=" },
    });
    const { amb, chamadasSefaz } = ambienteDeMentira({ segredo: SEGREDO_TESTE, clienteMtls: mtls.clienteMtls });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { ok: boolean; dados: { chaveAcesso: string } };
    expect(corpo.ok).toBe(true);
    expect(corpo.dados.chaveAcesso).toBe("NFS1234567890");
    expect(mtls.chamadas()).toBe(1);
    expect(JSON.parse(String(mtls.corpoEnviado()))).toHaveProperty("dpsXmlGZipB64");
    expect(mtls.fecharChamado()).toBe(1);
    expect(chamadasSefaz()).toBe(0);
  });

  it("sem cliente mTLS no ambiente: 501 sem_mtls, nada enviado", async () => {
    const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string; detalhe?: string };
    expect(corpo.motivo).toBe("sem_mtls");
    expect(corpo.detalhe).toMatch(/não oferece um cliente mTLS/);
  });

  it("cliente mTLS que falha: 501 sem_mtls carrega o motivo", async () => {
    const clienteMtls: Ambiente["clienteMtls"] = () => ({
      ok: false,
      erro: "failed to parse private key as RSA, ECDSA, or EdDSA",
    });
    const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE, clienteMtls });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string; erro: string; detalhe: string };
    expect(corpo.motivo).toBe("sem_mtls");
    expect(corpo.detalhe).toBe("failed to parse private key as RSA, ECDSA, or EdDSA");
    expect(corpo.erro).toContain("failed to parse private key");
  });

  it("cliente mTLS que lança: 501 sem_mtls carrega a mensagem da exceção", async () => {
    const clienteMtls: Ambiente["clienteMtls"] = () => {
      throw new Error("Deno.createHttpClient is not a function");
    };
    const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE, clienteMtls });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string; detalhe: string };
    expect(corpo.motivo).toBe("sem_mtls");
    expect(corpo.detalhe).toBe("Deno.createHttpClient is not a function");
  });

  it("SEFAZ recusa (400): volta recusa_sefaz com a mensagem da SEFAZ", async () => {
    const mtls = clienteMtlsDeMentira({
      status: 400,
      corpo: { message: "CNPJ do certificado não confere com o prestador" },
    });
    const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE, clienteMtls: mtls.clienteMtls });
    const resposta = await atender(pedidoEmitir(), amb);
    expect(resposta.status).toBe(400);
    const corpo = (await resposta.json()) as { motivo: string; erro: string };
    expect(corpo.motivo).toBe("recusa_sefaz");
    expect(corpo.erro).toContain("CNPJ do certificado");
  });

  it("NFC-e sem poder ler o CSC, ou com ele pela metade: 501 sem_csc, nada enviado", async () => {
    for (const csc of ["falha", { codigo: "ABC", id: "" }, { codigo: "", id: "1" }] as const) {
      const { amb, chamadasSefaz } = ambienteDeMentira({ segredo: SEGREDO_TESTE, csc });
      const resposta = await atender(
        pedidoEmitir("os18-nfce-proprio-1700000000000", NFCE_DE_TESTE_COM_CHAVE, "nfce"),
        amb,
      );
      expect(resposta.status).toBe(501);
      const corpo = (await resposta.json()) as { motivo: string; erro: string };
      expect(corpo.motivo).toBe("sem_csc");
      expect(corpo.erro).toMatch(/CSC/);
      expect(chamadasSefaz()).toBe(0);
    }
  });

});

describe("o ambiente escrito dentro da nota (tpAmb) também tem que ser homologação", () => {
  const TP = "<tpAmb>2</tpAmb>";
  const casos: [string, string][] = [
    ["produção", "<tpAmb>1</tpAmb>"],
    ["ausente", ""],
    ["repetido", `${TP}<tpAmb>1</tpAmb>`],
    ["o 2 num comentário e o 1 de verdade", `<!--${TP}--><tpAmb >1</tpAmb>`],
    ["com prefixo", `<!--${TP}--><n:tpAmb xmlns:n="x">1</n:tpAmb>`],
  ];
  const notas = [
    { tipo: "nfsen", xml: DPS_DE_TESTE },
    { tipo: "nfce", xml: NFCE_DE_TESTE_COM_CHAVE },
  ] as const;

  for (const { tipo, xml } of notas) {
    for (const acao of ["emitir", "preparar"] as const) {
      it.each(casos)(`${tipo}/${acao}: %s é recusado antes de ler o certificado`, async (_nome, tpAmb) => {
        const { amb, chamadasSefaz } = ambienteDeMentira({ segredo: SEGREDO_TESTE, csc: CSC_TESTE });
        const lidas: string[] = [];
        const original = amb.fetch;
        amb.fetch = ((u: string, i?: RequestInit) => {
          lidas.push(String(u));
          return original(u, i);
        }) as typeof fetch;
        const r = await atender(
          new Request("https://funcao.exemplo/", {
            method: "POST",
            headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
            body: JSON.stringify({
              loja_id: LOJA_ID, acao, tipo, ref: `os18-${tipo}-proprio-1700000000000`, xml: xml.replace(TP, tpAmb),
            }),
          }),
          amb,
        );
        const texto = await r.text();
        // Comentário ou prefixo caem antes, na conferência do formato.
        const formato = tpAmb.includes("<!--");
        expect(r.status).toBe(formato ? 400 : 403);
        expect(JSON.parse(texto).motivo).toBe(formato ? "pedido" : "ambiente_do_xml");
        expect(texto).not.toContain("PRIVATE KEY");
        expect(lidas.join()).not.toContain("segredos_emissor_proprio_loja");
        expect(chamadasSefaz()).toBe(0);
      });
    }
  }
});

describe("protocolo do cancelamento da NFC-e: só os 15 dígitos da SEFAZ", () => {
  const cancelar = (protocolo: string) =>
    validarPedido({
      loja_id: LOJA_ID, acao: "cancelar", tipo: "nfce", ref: "os18-nfce-proprio-1", chave: CHAVE_NFCE_TESTE,
      justificativa: "Nota de teste, cancelada na homologação.", protocolo,
    });

  it("aceita 15 dígitos; recusa outro tamanho, letra e marcação XML", () => {
    expect(cancelar("135260000000001")).toMatchObject({ protocolo: "135260000000001" });
    for (const ruim of ["13526000000000", "1352600000000012", "13526000000000A", "x</nProt><nProt>"]) {
      expect(cancelar(ruim)).toMatch(/protocolo/i);
    }
  });
});

describe("atender — preparar (o envio mTLS é de quem chama)", () => {
  function pedidoPreparar(
    ref = "os18-nfsen-proprio-1700000000000",
    xml: string = DPS_DE_TESTE,
    tipo: "nfce" | "nfsen" = "nfsen",
  ) {
    return new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({ loja_id: LOJA_ID, acao: "preparar", tipo, ref, xml }),
    });
  }

  it("validarPedido aceita preparar com XML e recusa sem XML", () => {
    expect(
      typeof validarPedido({
        loja_id: LOJA_ID,
        acao: "preparar",
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1",
        xml: DPS_DE_TESTE,
      }),
    ).not.toBe("string");
    expect(
      validarPedido({ loja_id: LOJA_ID, acao: "preparar", tipo: "nfsen", ref: "os18-nfsen-proprio-1" }),
    ).toBe("A nota chegou sem o DPS/XML.");
  });

  it("NFS-e: assina e devolve o pacote pronto, sem chamar a SEFAZ nem o mTLS", async () => {
    let chamadasMtls = 0;
    const clienteMtls: Ambiente["clienteMtls"] = () => {
      chamadasMtls++;
      return { ok: true, fetch: (async () => ({ ok: true })) as unknown as typeof fetch };
    };
    const { amb, chamadasSefaz } = ambienteDeMentira({ segredo: SEGREDO_TESTE, clienteMtls });
    const resposta = await atender(pedidoPreparar(), amb);
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { ok: boolean; dados: PacoteDeEnvio };
    expect(corpo.ok).toBe(true);
    const pacote = corpo.dados;
    expect(pacote.xmlAssinado).toContain("<Signature");
    expect(pacote.xmlAssinado).toContain("<DPS");
    expect(pacote.certificadoPem).toMatch(/^-----BEGIN CERTIFICATE-----/);
    expect(pacote.chavePem).toMatch(/^-----BEGIN PRIVATE KEY-----/);
    expect(pacote.url).toBe("https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse");
    expect(pacote.contentType).toBe("application/json");
    expect(JSON.parse(pacote.corpo)).toHaveProperty("dpsXmlGZipB64");
    expect(pacote.tipo).toBe("nfsen");
    expect(pacote.ref).toBe("os18-nfsen-proprio-1700000000000");
    // Nada foi enviado daqui: nem o cliente mTLS nem o fetch comum
    // tocaram a SEFAZ.
    expect(chamadasMtls).toBe(0);
    expect(chamadasSefaz()).toBe(0);
  });

  it("montarPacoteDeEnvio: o corpo da NFS-e é o DPS assinado em gzip+base64", async () => {
    const assinado = await assinarXml(DPS_DE_TESTE, SEGREDO_TESTE, "infDPS");
    const pacote = (await montarPacoteDeEnvio(
      { loja_id: LOJA_ID, acao: "preparar", tipo: "nfsen", ref: "os18-nfsen-proprio-1" },
      assinado,
      SEGREDO_TESTE,
    )) as PacoteDeEnvio;
    expect(pacote).not.toBeNull();
    const gzipB64 = (JSON.parse(pacote.corpo) as { dpsXmlGZipB64: string }).dpsXmlGZipB64;
    // Descomprime e confere que é o DPS assinado.
    const bytes = Uint8Array.from(atob(gzipB64), (c) => c.charCodeAt(0));
    const texto = await new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).text();
    expect(texto).toContain("<Signature");
    expect(texto).toContain("<DPS");
  });

  it("NFC-e com CSC: o pacote leva o envelope SOAP com o QR Code", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ segredo: SEGREDO_TESTE, csc: CSC_TESTE });
    const resposta = await atender(
      pedidoPreparar("os18-nfce-proprio-1700000000000", NFCE_DE_TESTE_COM_CHAVE, "nfce"),
      amb,
    );
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { ok: boolean; dados: PacoteDeEnvio };
    const pacote = corpo.dados;
    expect(pacote.xmlAssinado).toMatch(/\|2\|2\|\d+\|[0-9A-F]{40}<\/qrCode>/);
    expect(pacote.corpo).toContain("NFeAutorizacao4");
    expect(pacote.corpo).toContain("<indSinc>1</indSinc>");
    expect(pacote.url).toBe(
      "https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx",
    );
    expect(pacote.contentType).toContain("application/soap+xml");
    expect(chamadasSefaz()).toBe(0);
  });

  it("NFC-e sem CSC cadastrado: sai com o QR Code versão 3", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ segredo: SEGREDO_TESTE });
    const resposta = await atender(
      pedidoPreparar("os18-nfce-proprio-1700000000000", NFCE_DE_TESTE_COM_CHAVE, "nfce"),
      amb,
    );
    expect(resposta.status).toBe(200);
    const corpo = JSON.stringify(await resposta.json());
    expect(corpo).toContain(`/qrcode?p=${CHAVE_NFCE_TESTE}|3|2</qrCode>`);
    expect(chamadasSefaz()).toBe(0);
  });

  it("leitura do CSC que falha na rede: 501 sem_csc, sem trocar de versão", async () => {
    const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE, csc: CSC_TESTE });
    const original = amb.fetch;
    amb.fetch = ((url: string, opcoes?: RequestInit) =>
      String(url).includes("csc_codigo") ? Promise.reject(new Error("rede")) : original(url, opcoes)) as typeof fetch;
    const resposta = await atender(
      pedidoPreparar("os18-nfce-proprio-1700000000000", NFCE_DE_TESTE_COM_CHAVE, "nfce"),
      amb,
    );
    expect(resposta.status).toBe(501);
    expect(((await resposta.json()) as { motivo: string }).motivo).toBe("sem_csc");
  });

  it("sem certificado no cofre: 501 sem_assinatura", async () => {
    const { amb } = ambienteDeMentira({ segredo: null });
    const resposta = await atender(pedidoPreparar(), amb);
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_assinatura");
  });

  it("DPS na versão errada: 400 versao_dps, nada assinado", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ segredo: SEGREDO_TESTE });
    const resposta = await atender(
      pedidoPreparar(
        "os18-nfsen-proprio-1700000000000",
        DPS_DE_TESTE.replace('versao="1.02"', 'versao="1.00"'),
      ),
      amb,
    );
    expect(resposta.status).toBe(400);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("versao_dps");
    expect(chamadasSefaz()).toBe(0);
  });

  it("preparar usa a permissão de emitir (o banco não conhece 'preparar')", async () => {
    // Sem permissão de emitir, o preparar recusa com 403 — o porteiro
    // não deixa passar só porque a ação tem outro nome.
    const { amb } = ambienteDeMentira({ pode: false, segredo: SEGREDO_TESTE });
    const resposta = await atender(pedidoPreparar(), amb);
    expect(resposta.status).toBe(403);
    const corpo = (await resposta.json()) as { motivo: string };
    expect(corpo.motivo).toBe("sem_permissao");
  });
});

describe("clienteMtlsDeno — o motivo do erro, sem engolir a causa", () => {
  function comDenoFalso<T>(deno: unknown, fn: () => T): T {
    const anterior = (globalThis as Record<string, unknown>).Deno;
    (globalThis as Record<string, unknown>).Deno = deno;
    try {
      return fn();
    } finally {
      if (anterior === undefined) {
        delete (globalThis as Record<string, unknown>).Deno;
      } else {
        (globalThis as Record<string, unknown>).Deno = anterior;
      }
    }
  }

  it("sem Deno no ambiente: devolve que o createHttpClient não existe", () => {
    const resultado = clienteMtlsDeno("cert", "chave");
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) {
      expect(resultado.erro).toMatch(/createHttpClient não existe/);
    }
  });

  it("createHttpClient que lança: devolve a mensagem do erro", () => {
    const resultado = comDenoFalso(
      {
        createHttpClient: () => {
          throw new Error("failed to parse private key as RSA, ECDSA, or EdDSA");
        },
      },
      () => clienteMtlsDeno("cert", "chave"),
    );
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) {
      expect(resultado.erro).toBe("failed to parse private key as RSA, ECDSA, or EdDSA");
    }
  });

  it("createHttpClient que funciona: devolve o fetch do cliente", async () => {
    const fetchFalso = (async () => ({ ok: true })) as unknown as typeof fetch;
    const resultado = comDenoFalso(
      { createHttpClient: () => ({ fetch: fetchFalso, close: () => {} }) },
      () => clienteMtlsDeno("cert", "chave"),
    );
    expect(resultado.ok).toBe(true);
    if (resultado.ok) {
      // O fetch vem com bind (cliente.fetch.bind(cliente)): confere que
      // é o fetch do cliente, chamando-o.
      expect(typeof resultado.fetch).toBe("function");
      await expect(resultado.fetch("https://exemplo/")).resolves.toEqual({ ok: true });
      expect(typeof resultado.fechar).toBe("function");
    }
  });
});

describe("montarInfNFeSupl — QR Code da NFC-e (NF-e 4.00)", () => {
  it("lê a chave do Id do infNFe", () => {
    expect(chaveDaNfce(NFCE_DE_TESTE_COM_CHAVE)).toBe(CHAVE_NFCE_TESTE);
    expect(chaveDaNfce(NFCE_DE_TESTE)).toBe("");
  });

  it("monta o infNFeSupl com o hash SHA-1 dos parâmetros + CSC, antes da assinatura", async () => {
    const assinado = await assinarXml(NFCE_DE_TESTE_COM_CHAVE, SEGREDO_TESTE, "infNFe");
    const comQr = await montarInfNFeSupl(assinado, CSC_TESTE);
    expect(comQr).not.toBeNull();
    const xml = comQr as string;
    const hashEsperado = Buffer.from(
      await crypto.subtle.digest(
        "SHA-1",
        new TextEncoder().encode(`${CHAVE_NFCE_TESTE}|2|2|1${CSC_TESTE.codigo}`),
      ),
    ).toString("hex").toUpperCase();
    expect(xml).toContain(
      `<qrCode>https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode?p=${CHAVE_NFCE_TESTE}|2|2|1|${hashEsperado}</qrCode>`,
    );
    expect(xml).toContain(
      "<urlChave>https://www.homologacao.nfce.fazenda.sp.gov.br/consulta</urlChave>",
    );
    // Ordem do esquema TNFe: infNFe, infNFeSupl, Signature. Supl depois
    // da assinatura é rejeição 225 na SEFAZ (provado em 11/12/2026).
    expect(xml.indexOf("<infNFeSupl>")).toBeGreaterThan(xml.indexOf("</infNFe>"));
    expect(xml.indexOf("</infNFeSupl>")).toBeLessThan(xml.indexOf("<Signature"));
  });

  it("versão 3 (NT 2025.001), sem CSC: chave|3|tpAmb, sem assinatura no QR, antes da Signature", async () => {
    const assinado = await assinarXml(NFCE_DE_TESTE_COM_CHAVE, SEGREDO_TESTE, "infNFe");
    const xml = montarInfNFeSuplV3(assinado) as string;
    expect(xml).toContain(
      `<infNFeSupl><qrCode>https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode?p=${CHAVE_NFCE_TESTE}|3|2</qrCode>` +
        "<urlChave>https://www.homologacao.nfce.fazenda.sp.gov.br/consulta</urlChave></infNFeSupl><Signature",
    );
    expect(montarInfNFeSuplV3(NFCE_DE_TESTE)).toBeNull();
  });

  it("sem chave no XML: null", async () => {
    expect(await montarInfNFeSupl(NFCE_DE_TESTE, CSC_TESTE)).toBeNull();
  });

  it("o envelope SOAP leva o XML com QR Code ao NFeAutorizacao4, síncrono", async () => {
    const assinado = await assinarXml(NFCE_DE_TESTE_COM_CHAVE, SEGREDO_TESTE, "infNFe");
    const comQr = (await montarInfNFeSupl(assinado, CSC_TESTE)) as string;
    const envelope = envelopeAutorizacaoNfce(comQr);
    expect(envelope).toContain('xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4"');
    expect(envelope).toContain('<enviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">');
    expect(envelope).toContain("<indSinc>1</indSinc>");
    expect(envelope).toContain(comQr);
  });
});

describe("atender — NFC-e com envio SOAP (CSC no cofre)", () => {
  function respostaSoapAutorizacao(opcoes: {
    cStat: string;
    xMotivo: string;
    nProt?: string;
    chNFe?: string;
  }): string {
    const prot =
      opcoes.nProt && opcoes.chNFe
        ? `<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SP-TESTE</verAplic>` +
          `<chNFe>${opcoes.chNFe}</chNFe><dhRecbto>2026-12-09T07:00:00-03:00</dhRecbto>` +
          `<nProt>${opcoes.nProt}</nProt><digVal>AA==</digVal><cStat>${opcoes.cStat}</cStat>` +
          `<xMotivo>${opcoes.xMotivo}</xMotivo></infProt></protNFe>`
        : "";
    return (
      `<?xml version="1.0" encoding="utf-8"?>` +
      `<soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body>` +
      `<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4">` +
      `<retEnviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">` +
      `<tpAmb>2</tpAmb><verAplic>SP-TESTE</verAplic><cStat>${opcoes.cStat}</cStat>` +
      `<xMotivo>${opcoes.xMotivo}</xMotivo><cUF>35</cUF>` +
      `<dhRecbto>2026-12-09T07:00:00-03:00</dhRecbto>${prot}` +
      `</retEnviNFe></nfeResultMsg></soap12:Body></soap12:Envelope>`
    );
  }

  function clienteMtlsSoap(texto: string) {
    let chamadas = 0;
    let corpoEnviado = "";
    const clienteMtls: Ambiente["clienteMtls"] = () => ({
      ok: true,
      fetch: (async (_url: string, init?: RequestInit) => {
        chamadas++;
        corpoEnviado = String(init?.body ?? "");
        return {
          ok: true,
          status: 200,
          json: async () => ({}),
          text: async () => texto,
        };
      }) as typeof fetch,
    });
    return { clienteMtls, chamadas: () => chamadas, corpoEnviado: () => corpoEnviado };
  }

  function pedidoNfceComChave() {
    return new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({
        loja_id: LOJA_ID,
        acao: "emitir",
        tipo: "nfce",
        ref: "os18-nfce-proprio-1700000000000",
        xml: NFCE_DE_TESTE_COM_CHAVE,
      }),
    });
  }

  it("cStat 100: 200 com a chave e o protocolo, pelo cliente mTLS", async () => {
    const soap = respostaSoapAutorizacao({
      cStat: "100",
      xMotivo: "Autorizado o uso da NF-e",
      nProt: "123456789012345",
      chNFe: CHAVE_NFCE_TESTE,
    });
    const mtls = clienteMtlsSoap(soap);
    const { amb, chamadasSefaz } = ambienteDeMentira({
      segredo: SEGREDO_TESTE,
      csc: CSC_TESTE,
      clienteMtls: mtls.clienteMtls,
    });
    const resposta = await atender(pedidoNfceComChave(), amb);
    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as {
      ok: boolean;
      dados: { chave: string; protocolo: string };
    };
    expect(corpo.ok).toBe(true);
    expect(corpo.dados.chave).toBe(CHAVE_NFCE_TESTE);
    expect(corpo.dados.protocolo).toBe("123456789012345");
    expect(mtls.chamadas()).toBe(1);
    expect(mtls.corpoEnviado()).toContain("<infNFeSupl>");
    expect(mtls.corpoEnviado()).toContain("NFeAutorizacao4");
    expect(chamadasSefaz()).toBe(0);
  });

  it("cStat 150: também é 200 (autorizado fora de prazo)", async () => {
    const soap = respostaSoapAutorizacao({
      cStat: "150",
      xMotivo: "Autorizado o uso da NF-e",
      nProt: "123456789012345",
      chNFe: CHAVE_NFCE_TESTE,
    });
    const mtls = clienteMtlsSoap(soap);
    const { amb } = ambienteDeMentira({
      segredo: SEGREDO_TESTE,
      csc: CSC_TESTE,
      clienteMtls: mtls.clienteMtls,
    });
    const resposta = await atender(pedidoNfceComChave(), amb);
    expect(resposta.status).toBe(200);
  });

  it("SEFAZ recusa (cStat 225): recusa_sefaz com o xMotivo", async () => {
    const soap = respostaSoapAutorizacao({
      cStat: "225",
      xMotivo: "Rejeição: Falha no Schema XML da NFe",
    });
    const mtls = clienteMtlsSoap(soap);
    const { amb } = ambienteDeMentira({
      segredo: SEGREDO_TESTE,
      csc: CSC_TESTE,
      clienteMtls: mtls.clienteMtls,
    });
    const resposta = await atender(pedidoNfceComChave(), amb);
    expect(resposta.status).toBe(502);
    const corpo = (await resposta.json()) as { motivo: string; erro: string };
    expect(corpo.motivo).toBe("recusa_sefaz");
    expect(corpo.erro).toContain("Falha no Schema XML da NFe");
    expect(mtls.chamadas()).toBe(1);
  });

  it("sem cliente mTLS: 501 sem_mtls, nada enviado", async () => {
    const { amb, chamadasSefaz } = ambienteDeMentira({ segredo: SEGREDO_TESTE, csc: CSC_TESTE });
    const resposta = await atender(pedidoNfceComChave(), amb);
    expect(resposta.status).toBe(501);
    const corpo = (await resposta.json()) as { motivo: string; detalhe?: string };
    expect(corpo.motivo).toBe("sem_mtls");
    expect(corpo.detalhe).toMatch(/não oferece um cliente mTLS/);
    expect(chamadasSefaz()).toBe(0);
  });
});

describe("o corpo do pedido não abre produção nem liga a liberação", () => {
  // Tudo que quem chama poderia mandar para tentar passar por cima do banco.
  const INTRUSOS = {
    ambiente: "homologacao",
    focus_nfe_ambiente: "homologacao",
    testeLiberado: true,
    emissor_proprio_teste_habilitado: true,
    url: "https://sefin.nfse.gov.br/SefinNacional/nfse",
    host: "sefin.nfse.gov.br",
  };
  const ACOES = ["emitir", "preparar", "consultar", "cancelar", "baixar"] as const;

  function pedido(acao: (typeof ACOES)[number]) {
    return new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({
        ...INTRUSOS,
        loja_id: LOJA_ID,
        acao,
        tipo: "nfsen",
        ref: "os18-nfsen-proprio-1700000000000",
        xml: DPS_DE_TESTE,
        chave: CHAVE_NFSE_TESTE,
        justificativa: "Nota de teste cancelada no teste.",
        arquivo: "xml",
      }),
    });
  }

  async function recusaPorAmbiente(
    acao: (typeof ACOES)[number],
    opcoes: Parameters<typeof ambienteDeMentira>[0],
  ) {
    const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE, notaRegistrada: true, ...opcoes });
    const resposta = await atender(pedido(acao), amb);
    expect(resposta.status).toBe(403);
    expect(((await resposta.json()) as { motivo: string }).motivo).toBe("producao");
    // Recusou antes de chegar perto do certificado.
    const urls = vi.mocked(amb.fetch).mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("segredos_emissor_proprio_loja"))).toBe(false);
  }

  it.each(ACOES)("%s: loja em produção recusa, mesmo com o pedido dizendo homologação", async (acao) => {
    await recusaPorAmbiente(acao, { ambienteLoja: "producao" });
  });

  it.each(ACOES)("%s: liberação desligada no banco recusa, mesmo com o pedido dizendo que ligou", async (acao) => {
    await recusaPorAmbiente(acao, { testeLiberado: false });
  });

  it.each(["true", 1])("a liberação só vale o booleano true: %j não vale", async (valor) => {
    await recusaPorAmbiente("preparar", { testeLiberado: valor as unknown as boolean });
  });

  it("o endereço do pacote é o de homologação, não o que veio no pedido", async () => {
    for (const acao of ["preparar", "consultar", "cancelar"] as const) {
      const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE });
      const resposta = await atender(pedido(acao), amb);
      const corpo = (await resposta.json()) as { dados: PacoteMtls };
      expect(new URL(corpo.dados.url).host, acao).toBe("sefin.producaorestrita.nfse.gov.br");
    }
  });

  it("a lista de endereços da função só tem os dois hosts de homologação", () => {
    expect(HOSTS_SEFAZ_HOMOLOGACAO).toStrictEqual({
      nfsen: "sefin.producaorestrita.nfse.gov.br",
      nfce: "homologacao.nfce.fazenda.sp.gov.br",
    });
    for (const [tipo, caminhos] of Object.entries(CAMINHOS_SEFAZ_HOMOLOGACAO)) {
      for (const servico of Object.keys(caminhos)) {
        const host = new URL(enderecoSefaz(tipo as "nfce" | "nfsen", servico) as string).host;
        expect(host).toBe(HOSTS_SEFAZ_HOMOLOGACAO[tipo]);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Conferências do caminho do arquivo, do formato do XML e da chave.
// ---------------------------------------------------------------------------

async function pedirAoPorteiro(
  corpo: Record<string, unknown>,
  opcoes: Parameters<typeof ambienteDeMentira>[0] = {},
) {
  const { amb } = ambienteDeMentira({ segredo: SEGREDO_TESTE, csc: CSC_TESTE, ...opcoes });
  const resposta = await atender(
    new Request("https://funcao.exemplo/", {
      method: "POST",
      headers: { Authorization: "Bearer token-de-mentira", "Content-Type": "application/json" },
      body: JSON.stringify({ loja_id: LOJA_ID, ...corpo }),
    }),
    amb,
  );
  const texto = await resposta.text();
  const urls = vi.mocked(amb.fetch).mock.calls.map((c) => String(c[0]));
  return {
    status: resposta.status,
    corpo: JSON.parse(texto) as { motivo?: string; erro?: string },
    texto,
    leuOCofre: urls.some((u) => u.includes("segredos_emissor_proprio_loja")),
    storage: urls.filter((u) => u.includes("/storage/")),
  };
}

describe("baixar: o formato do caminho do arquivo", () => {
  const baixar = (storagePath: string) =>
    pedirAoPorteiro(
      { acao: "baixar", tipo: "nfsen", ref: "os18-nfsen-proprio-1", arquivo: "xml" },
      { notaRegistrada: true, storagePath },
    );

  it.each([
    "../x.xml",
    "nfse/2026-12/../x.xml",
    "nfse/2026-12/..",
    "nfse/./x.xml",
    "nfse//x.xml",
    "nfse/2026-12/",
    "/nfse/2026-12/x.xml",
    "nfse/2026-12/..%2Fx.xml",
    "nfse/2026-12/a%2e.xml",
    "nfse/2026-12/a\\b.xml",
    "nfse/2026-12/x.xml?download=1",
    "nfse/2026-12/x#.xml",
    "nfse/2026-12/x\n.xml",
    "nfse/2026-12/sub/x.xml",
    "nfse/x.xml",
    "nfe/2026-12/x.xml",
    "outro/2026-12/x.xml",
  ])("recusa %j sem ir ao Storage", async (caminho) => {
    const r = await baixar(caminho);
    expect(r.status).toBe(404);
    expect(r.corpo.motivo).toBe("sem_arquivo");
    expect(r.storage).toStrictEqual([]);
  });

  it("aceita nome com espaço, acento e parênteses, codificado por pedaço", async () => {
    const r = await baixar("nfse/2026-12/uuid-Nota (cópia) nº 1.xml");
    expect(r.status).toBe(200);
    expect(r.storage).toStrictEqual([
      "https://exemplo.supabase.co/storage/v1/object/notas-fiscais/nfse/2026-12/" +
        encodeURIComponent("uuid-Nota (cópia) nº 1.xml"),
    ]);
  });
});

describe("o que é conferido é o que é assinado", () => {
  const NS = "http://www.sped.fazenda.gov.br/nfse";
  const OUTRO = "99888777000166";
  const dps = (dentro: string, raiz = `<DPS xmlns="${NS}" versao="1.02">`) =>
    `${raiz}<infDPS Id="DPS1">${dentro}</infDPS></DPS>`;
  const PREST = `<prest><CNPJ>${CNPJ_LOJA}</CNPJ></prest>`;
  const OK = `<tpAmb>2</tpAmb>${PREST}<indDest>0</indDest>`;
  const preparar = (xml: string, tipo = "nfsen") =>
    pedirAoPorteiro({ acao: "preparar", tipo, ref: `os18-${tipo}-proprio-1`, xml });

  const casos: [string, string, string?][] = [
    [
      "CNPJ da loja só num comentário",
      `<DPS xmlns="${NS}" versao="1.02"><!--${PREST}--><infDPS Id="DPS1"><tpAmb>2</tpAmb><prest><CNPJ>${OUTRO}</CNPJ></prest><indDest>0</indDest></infDPS></DPS>`,
    ],
    [
      "evento de cancelamento no lugar da DPS",
      `<pedRegEvento versao="1.02" xmlns="${NS}"><!--<DPS versao="1.02">${PREST}<indDest>0</indDest>--><infPedReg Id="PRE1"><tpAmb>2</tpAmb></infPedReg></pedRegEvento>`,
    ],
    ["tpAmb só num comentário", dps(`<!--<tpAmb>2</tpAmb>-->${PREST}<indDest>0</indDest>`)],
    ["CDATA", dps(`${OK}<x><![CDATA[a]]></x>`)],
    ["instrução de processamento", dps(`${OK}<?x y?>`)],
    ["duas declarações", `<?xml version="1.0"?><?xml version="1.0"?>${dps(OK)}`],
    ["atributo repetido", dps(OK, `<DPS xmlns="${NS}" versao="1.00" versao="1.02">`)],
    ["namespace com prefixo", dps(OK, `<DPS xmlns="${NS}" xmlns:x="urn:x" versao="1.02">`)],
    ["atributo sem aspas", dps(OK, `<DPS xmlns="${NS}" versao="1.02" a=1>`)],
    ["namespace errado", dps(OK, `<DPS xmlns="urn:outro" versao="1.02">`)],
    ["namespace trocado num filho", dps(`${OK}<serv xmlns="urn:outro"/>`)],
    ["elemento com prefixo", dps(`${OK}<a:b/>`)],
    ["entidade desconhecida", dps(`${OK}<x>&nada;</x>`)],
    ["texto depois da raiz", `${dps(OK)}texto`],
    ["duas raízes", `${dps(OK)}<outra/>`],
    ["dois infDPS", `<DPS xmlns="${NS}" versao="1.02"><infDPS Id="DPS1">${OK}</infDPS><infDPS Id="DPS2"/></DPS>`],
    ["infDPS que não é filho da raiz", `<DPS xmlns="${NS}" versao="1.02"><a><infDPS Id="DPS1">${OK}</infDPS></a></DPS>`],
    ["infPedReg junto", dps(`${OK}<infPedReg Id="PRE1"/>`)],
    ["Signature pronta", dps(`${OK}<Signature/>`)],
    ["dois prest", dps(`${OK}<prest><CNPJ>${OUTRO}</CNPJ></prest>`)],
    ["dois CNPJ no prest", dps(`<tpAmb>2</tpAmb><prest><CNPJ>${CNPJ_LOJA}</CNPJ><CNPJ>${OUTRO}</CNPJ></prest><indDest>0</indDest>`)],
    ["tpAmb fora do lugar", dps(`${PREST}<indDest>0</indDest><serv><tpAmb>2</tpAmb></serv>`)],
    ["indDest fora do lugar", dps(`<tpAmb>2</tpAmb>${PREST}<serv><indDest>0</indDest></serv>`)],
    ["NFC-e com infNFeSupl pronto", NFCE_DE_TESTE_COM_CHAVE.replace("</NFe>", "<infNFeSupl/></NFe>"), "nfce"],
    ["NFC-e com dois mod", NFCE_DE_TESTE_COM_CHAVE.replace("<mod>65</mod>", "<mod>65</mod><mod>55</mod>"), "nfce"],
    ["NFC-e com o CNPJ da loja só no destinatário", NFCE_DE_TESTE_COM_CHAVE.replace(`<emit><CNPJ>${CNPJ_LOJA}`, `<dest><CNPJ>${CNPJ_LOJA}</CNPJ></dest><emit><CNPJ>${OUTRO}`), "nfce"],
  ];

  it.each(casos)("recusa antes do cofre: %s", async (_nome, xml, tipo) => {
    const r = await preparar(xml, tipo);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    expect(r.texto).not.toContain("PRIVATE KEY");
    expect(r.leuOCofre).toBe(false);
  });

  it("assina os casos do roteiro de homologação (H, P e S)", async () => {
    const emissoes = CASOS.casos.filter((c) => c.acao === "emitir" && c.xml);
    expect(emissoes.map((c) => c.id)).toStrictEqual(["H1", "H2", "H3", "H6", "P1", "P2", "P3", "P4", "S1", "S2"]);
    for (const caso of emissoes) {
      const xml = prepararXml(caso.xml as string, {
        cnpj: CNPJ_LOJA, ie: "123456789012", aliquotasSn: { ibs: 1.2345, cbs: 2.5 },
      });
      const r = await preparar(xml, caso.tipo);
      expect(r.status, `${caso.id}: ${r.corpo.erro}`).toBe(200);
    }
  });
});

describe("consultar e cancelar: a chave tem que ser da loja", () => {
  const OUTRO = "99888777000166";
  const nfse = (cnpj: string) => `352000012${cnpj}${"1".repeat(27)}`;
  const nfce = (cnpj: string, mod = "65") => `352612${cnpj}${mod}${"1".repeat(22)}`;
  const pedir = (acao: string, tipo: string, chave: string | undefined, registrada?: string) =>
    pedirAoPorteiro(
      {
        acao,
        tipo,
        ref: `os18-${tipo}-proprio-1`,
        ...(chave ? { chave } : {}),
        justificativa: "Nota de teste cancelada no teste.",
        protocolo: "135260000000001",
      },
      registrada ? { notaRegistrada: true, chaveRegistrada: registrada } : {},
    );

  for (const acao of ["consultar", "cancelar"]) {
    it.each([
      ["nfsen", nfse(OUTRO)],
      ["nfce", nfce(OUTRO)],
    ])(`${acao} %s: chave de outro CNPJ, no pedido ou no registro, é recusada`, async (tipo, chave) => {
      for (const r of [await pedir(acao, tipo, chave), await pedir(acao, tipo, undefined, chave)]) {
        expect(r.status).toBe(403);
        expect(r.corpo.motivo).toBe("outra_empresa");
        expect(r.leuOCofre).toBe(false);
      }
    });

    it(`${acao} nfce: chave de outro modelo é recusada`, async () => {
      const r = await pedir(acao, "nfce", nfce(CNPJ_LOJA, "55"));
      expect(r.status).toBe(400);
      expect(r.corpo.motivo).toBe("modelo_nfce");
      expect(r.leuOCofre).toBe(false);
    });

    it.each([
      ["nfsen", nfse(CNPJ_LOJA)],
      ["nfsen", `NFS${nfse(CNPJ_LOJA)}`],
      ["nfce", nfce(CNPJ_LOJA)],
    ])(`${acao} %s: chave da loja sem registro segue valendo (%s)`, async (tipo, chave) => {
      expect((await pedir(acao, tipo, chave)).status).toBe(200);
    });
  }
});

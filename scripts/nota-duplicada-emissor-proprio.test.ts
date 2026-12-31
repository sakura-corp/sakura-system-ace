// A trava contra nota duplicada do emissor próprio: a resposta da SEFAZ se
// perde, e a mesma venda não pode virar duas notas. O porteiro é o de verdade;
// a SEFAZ e o banco são de mentira. Dados FICTÍCIOS.

import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CNPJ_DE_MENTIRA,
  LOJA_DE_MENTIRA,
  criarSefazDeMentira,
  pedirAoPorteiroDeMentira,
  type PedidoDeEnvio,
} from "./sefaz-de-mentira";
import type { ConfiguracaoFiscalLoja } from "@/types/configuracao";
import type { EnvioProprioGuardado } from "@/types/emissorProprio";
import type { Peca } from "@/types/peca";
import { conferirEnvioProprio, emitirNFCePeloProprio, emitirNFSePeloProprio } from "@/lib/emissorProprio";
import { EsperaVencidaError } from "@/lib/focusNfe";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    functions: {
      invoke: async (_nome: string, { body }: { body: unknown }) => {
        const { status, corpo } = await pedirAoPorteiroDeMentira(body);
        if (status !== 200) throw new Error(`porteiro: ${JSON.stringify(corpo)}`);
        return { data: corpo, error: null };
      },
    },
  },
}));

const MINUTO = 60_000;
const CONDICOES = { ambiente: "homologacao", testeLiberado: true } as const;
const configuracaoFiscal = {
  loja_id: LOJA_DE_MENTIRA, cnpj: CNPJ_DE_MENTIRA, razao_social: "Autocenter Exemplo (TESTE)", nome_fantasia: null,
  inscricao_estadual: "123456789", regime_tributario: "simples_nacional", cep: "14800000", rua: "Rua Exemplo",
  numero: "100", bairro: "Centro", cidade: "Araraquara", uf: "SP", telefone: null, focus_nfe_configurado: true,
  focus_nfe_ambiente: "homologacao", codigo_municipio: "3503208", item_lista_servico: "14.01",
  percentual_tributos_simples: 6,
} as unknown as ConfiguracaoFiscalLoja;
const ordem = { numero: 18 } as never;
const peca = {
  id: "p", codigo_interno: "9", descricao: "Peça de exemplo", unidade: "UN", ncm: "40111000", cfop_padrao: "5102",
  origem: "0", cst_ou_csosn: "102",
} as unknown as Peca;

type Guardar = (ref: string, envio: EnvioProprioGuardado) => void;
const EMITIR = {
  nfce: (aoEnviar?: Guardar) =>
    emitirNFCePeloProprio(
      { ordem, itens: [{ peca, quantidade: 1, precoUnitario: 80, desconto: 0 }], cliente: null as never, pagamentos: [{ formaPagamento: "dinheiro", valor: 80 }], configuracaoFiscal },
      CONDICOES,
      { aoEnviar },
    ),
  nfsen: (aoEnviar?: Guardar) =>
    emitirNFSePeloProprio(
      { ordem, discriminacao: "Serviço de exemplo", valorServicos: 150, cliente: { nome: "Consumidor", tipo_pessoa: "fisica", cpf_cnpj: null } as never, codigoMunicipioCliente: "3503208", configuracaoFiscal },
      CONDICOES,
      { aoEnviar },
    ),
};
const TIPOS = ["nfce", "nfsen"] as const;

/** O que a conexão faz com UM pedido. "Perdida" = a SEFAZ recebeu, e a resposta não chegou. */
const FALHAS = ["nenhuma", "sem internet", "cai antes de chegar", "resposta perdida", "erro 500 depois de receber", "resposta cortada"] as const;
type Falha = (typeof FALHAS)[number];

let sefaz: ReturnType<typeof criarSefazDeMentira>;
let falhas: Falha[];

function ponte(pedido: PedidoDeEnvio) {
  const falha = falhas.shift() ?? "nenhuma";
  if (falha === "sem internet") return Promise.reject(new Error("Não consegui falar com a SEFAZ: getaddrinfo ENOTFOUND sefaz"));
  if (falha === "cai antes de chegar") return Promise.reject(new Error("Não consegui falar com a SEFAZ: socket hang up"));
  const resposta = sefaz.receber(pedido);
  if (falha === "resposta perdida") return Promise.reject(new Error("A SEFAZ não respondeu em 30 segundos."));
  if (falha === "erro 500 depois de receber") return Promise.resolve({ status: 502, corpoTexto: "<html>Bad Gateway</html>" });
  if (falha === "resposta cortada") return Promise.resolve({ status: resposta.status, corpoTexto: resposta.corpoTexto.slice(0, 20) });
  return Promise.resolve(resposta);
}

beforeEach(() => {
  sefaz = criarSefazDeMentira();
  falhas = [];
  vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: ponte } });
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T15:00:00.000Z") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Emite e devolve o que ficou guardado antes do envio, mais o fim. */
async function emitir(tipo: (typeof TIPOS)[number]) {
  let guardado: { ref: string; envio: EnvioProprioGuardado } | null = null;
  const fim = await EMITIR[tipo]((ref, envio) => (guardado = { ref, envio })).catch((e: unknown) => e as Error);
  return { fim, guardado: guardado as unknown as { ref: string; envio: EnvioProprioGuardado } };
}

describe.each(TIPOS)("%s: a resposta se perde", (tipo) => {
  it.each(["resposta perdida", "erro 500 depois de receber", "resposta cortada", "cai antes de chegar"] as const)(
    "%s: vira nota pendente, com a referência, e não erro comum",
    async (falha) => {
      falhas = [falha];
      const { fim, guardado } = await emitir(tipo);
      expect(fim).toBeInstanceOf(EsperaVencidaError);
      expect((fim as EsperaVencidaError).ref).toBe(guardado.ref);
      expect((fim as Error).message).toMatch(/não emita de novo/);
    },
  );

  it("autorização cortada em QUALQUER ponto: ou é lida inteira, ou fica pendente", async () => {
    vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: async (p: PedidoDeEnvio) => { inteira = sefaz.receber(p); return inteira; } } });
    let inteira = { status: 0, corpoTexto: "" };
    await emitir(tipo);
    const { status, corpoTexto } = inteira;
    for (let corte = 0; corte < corpoTexto.length; corte += 3) {
      vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: async () => ({ status, corpoTexto: corpoTexto.slice(0, corte) }) } });
      const { fim } = await emitir(tipo);
      const certo = fim instanceof EsperaVencidaError || (!(fim instanceof Error) && fim.status === "autorizado");
      expect(certo, `corte em ${corte}: ${String(fim)}`).toBe(true);
    }
  });

  it("a nota saiu: conferir acha a MESMA nota, com número e XML pra registrar", async () => {
    falhas = ["resposta perdida"];
    const { guardado } = await emitir(tipo);
    expect(sefaz.valendo()).toHaveLength(1);
    const r = await conferirEnvioProprio(guardado.ref, LOJA_DE_MENTIRA, guardado.envio);
    const [nota] = sefaz.valendo();
    expect(r).toMatchObject({ status: "autorizado", ref: guardado.ref, chave_nfe: nota.chave });
    expect(r.numero).toMatch(/^[1-9]\d*$/);
    expect(r.xmlAutorizado).toContain(nota.chave);
    if (tipo === "nfce") expect(r.xmlAutorizado).toMatch(/<nfeProc.*<Signature.*<protNFe/s);
  });

  it("a nota não chegou: só libera depois da espera, nunca na hora", async () => {
    falhas = ["cai antes de chegar"];
    const { guardado } = await emitir(tipo);
    const conferir = () => conferirEnvioProprio(guardado.ref, LOJA_DE_MENTIRA, guardado.envio);
    expect((await conferir()).status).toBe("processando_autorizacao");
    vi.advanceTimersByTime(9 * MINUTO);
    vi.setSystemTime(Date.now());
    expect((await conferir()).status).toBe("processando_autorizacao");
    vi.setSystemTime(Date.now() + MINUTO);
    expect(await conferir()).toMatchObject({ status: "erro_autorizacao", mensagem_sefaz: expect.stringMatching(/pode emitir de novo/) });
  });

  it("relógio do computador atrasado depois do envio não libera", async () => {
    falhas = ["cai antes de chegar"];
    const { guardado } = await emitir(tipo);
    vi.setSystemTime(Date.now() - 60 * MINUTO);
    expect((await conferirEnvioProprio(guardado.ref, LOJA_DE_MENTIRA, guardado.envio)).status).toBe("processando_autorizacao");
  });

  it("consulta que falha não libera: é erro, e a nota segue pendente", async () => {
    falhas = ["resposta perdida"];
    const { guardado } = await emitir(tipo);
    vi.setSystemTime(Date.now() + 60 * MINUTO);
    for (const falha of FALHAS.filter((f) => f !== "nenhuma")) {
      falhas = [falha];
      await expect(conferirEnvioProprio(guardado.ref, LOJA_DE_MENTIRA, guardado.envio), falha).rejects.toThrow();
    }
  });

  it("sem internet, nada saiu: é erro comum, e dá pra emitir de novo", async () => {
    falhas = ["sem internet"];
    const { fim } = await emitir(tipo);
    expect(fim).not.toBeInstanceOf(EsperaVencidaError);
    expect(sefaz.notas.size).toBe(0);
  });

  // A primeira frase é a do Node; a segunda, sem hífen, a do Electron 44 (medidas nos dois).
  it.each([
    "self-signed certificate in certificate chain",
    "self signed certificate in certificate chain",
    "unable to verify the first certificate; if the root CA is installed locally, try running Node.js with --use-system-ca",
  ])("servidor que não prova que é a SEFAZ (#1436): nada saiu, é erro comum (%s)", async (frase) => {
    vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: async () => { throw new Error(`Não consegui falar com a SEFAZ: ${frase}`); } } });
    expect((await emitir(tipo)).fim).not.toBeInstanceOf(EsperaVencidaError);
  });

  it("o guardado é feito ANTES do envio: se o computador desligar no meio, a nota é achada", async () => {
    const ordemDosFatos: string[] = [];
    vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: (p: PedidoDeEnvio) => { ordemDosFatos.push("enviou"); return ponte(p); } } });
    await EMITIR[tipo](() => void ordemDosFatos.push("guardou"));
    expect(ordemDosFatos).toEqual(["guardou", "enviou"]);
  });

  it("não deu pra guardar: nem envia", async () => {
    const fim = await EMITIR[tipo](() => { throw new Error("sem espaço"); }).catch((e: unknown) => e as Error);
    expect((fim as Error).message).toBe("sem espaço");
    expect(sefaz.notas.size).toBe(0);
  });

  it("qualquer sequência de falhas: nunca duas notas pra mesma venda, e no fim sai uma só", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom(...FALHAS), { maxLength: 8 }), fc.array(fc.integer({ min: 0, max: 15 }), { maxLength: 8 }), async (sorteio, esperas) => {
        sefaz = criarSefazDeMentira();
        falhas = [...sorteio];
        let pendente: { ref: string; envio: EnvioProprioGuardado } | null = null;
        let registrada: string | undefined;
        // A regra da tela: com nota pendente só se confere; sem, se emite.
        for (let volta = 0; volta < 60 && !registrada; volta++) {
          vi.setSystemTime(Date.now() + (esperas[volta] ?? 3) * MINUTO + 1);
          if (pendente) {
            const r = await conferirEnvioProprio(pendente.ref, LOJA_DE_MENTIRA, pendente.envio).catch(() => null);
            if (r?.status === "autorizado") registrada = r.chave_nfe;
            else if (r && r.status !== "processando_autorizacao") pendente = null;
          } else {
            const { fim, guardado } = await emitir(tipo);
            if (fim instanceof EsperaVencidaError) pendente = guardado;
            else if (!(fim instanceof Error)) registrada = fim.chave_nfe;
          }
          expect(sefaz.valendo().length).toBeLessThanOrEqual(1);
        }
        expect(sefaz.valendo().map((n) => n.chave)).toEqual([registrada]);
      }),
      { numRuns: 60 },
    );
  });
});

describe("o que não prova que a nota não saiu", () => {
  it("NFS-e: 404 sem código da SEFIN (endereço errado, servidor no caminho) não libera, nem depois da espera", async () => {
    falhas = ["resposta perdida"];
    const { guardado } = await emitir("nfsen");
    vi.setSystemTime(Date.now() + 60 * MINUTO);
    for (const corpoTexto of ["", "<html>404</html>", '{"statusCode":404,"message":"Resource not found"}']) {
      vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: async () => ({ status: 404, corpoTexto }) } });
      await expect(conferirEnvioProprio(guardado.ref, LOJA_DE_MENTIRA, guardado.envio)).rejects.toThrow(/Não emita de novo/);
    }
  });

  it("NFC-e: resposta sobre outra nota não é registrada", async () => {
    const { guardado } = await emitir("nfce");
    const outra = guardado.envio.identificador.replace(/.$/, (d) => String((Number(d) + 1) % 10));
    vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: async () => ({ status: 200, corpoTexto: `<cStat>100</cStat><chNFe>${outra}</chNFe>` }) } });
    await expect(conferirEnvioProprio(guardado.ref, LOJA_DE_MENTIRA, guardado.envio)).rejects.toThrow(/outra nota/);
  });

  it("rejeição de verdade continua sendo erro comum: conserta e emite de novo", async () => {
    vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: async () => ({ status: 200, corpoTexto: "<cStat>104</cStat><protNFe><infProt><cStat>778</cStat><xMotivo>NCM inexistente</xMotivo></infProt></protNFe>" }) } });
    const { fim } = await emitir("nfce");
    expect(fim).not.toBeInstanceOf(EsperaVencidaError);
    expect((fim as Error).message).toMatch(/778/);
    vi.stubGlobal("window", { sakuraApp: { emissorMtlsEnviar: async () => ({ status: 400, corpoTexto: '{"erros":[{"Codigo":"E1235","Descricao":"esquema"}]}' }) } });
    expect((await emitir("nfsen")).fim).not.toBeInstanceOf(EsperaVencidaError);
  });
});

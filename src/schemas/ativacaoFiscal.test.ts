import { describe, expect, it } from "vitest";
import type { ConfiguracaoFiscalLoja } from "@/types/configuracao";
import {
  PASSOS_ATIVACAO_FISCAL,
  avisosAutomaticos,
  montarPassos,
  resumirAtivacao,
  validarPassoAtivacao,
} from "./ativacaoFiscal";

// #376: a lista dos passos da ativação fiscal, o resumo "X de 11" e os avisos
// que o programa consegue conferir sozinho. Nada aqui trava o programa.

const linha = (passo: string, situacao: string, extra: Record<string, unknown> = {}) => ({
  passo,
  situacao,
  responsavel: null,
  observacao: null,
  mudado_em: "2026-12-01T10:00:00Z",
  mudadoPorNome: null,
  ...extra,
});

const fiscalCompleto = {
  loja_id: "l1",
  cnpj: "12345678000190",
  inscricao_estadual: "123",
  inscricao_municipal: "456",
  regime_tributario: "simples_nacional",
  cep: "14800000",
  rua: "Rua A",
  numero: "10",
  bairro: "Centro",
  cidade: "Araraquara",
  uf: "SP",
  codigo_cnae: "4511101",
  codigo_municipio: "3503208",
  item_lista_servico: "14.01",
  aliquota_iss: 2,
} as unknown as ConfiguracaoFiscalLoja;

describe("passos da ativação fiscal", () => {
  it("são 13 itens e 11 números", () => {
    expect(PASSOS_ATIVACAO_FISCAL).toHaveLength(13);
    expect(new Set(PASSOS_ATIVACAO_FISCAL.map((p) => p.numero)).size).toBe(11);
    expect(PASSOS_ATIVACAO_FISCAL.map((p) => p.chave)[0]).toBe("documentos_emissor");
  });

  it("loja nova: tudo não começado, e os 3 do passo 9 não se aplicam", () => {
    const passos = montarPassos([]);
    expect(passos).toHaveLength(13);
    const do9 = passos.filter((p) => p.numero === 9);
    expect(do9).toHaveLength(3);
    expect(do9.every((p) => p.situacao === "nao_se_aplica")).toBe(true);
    const outros = passos.filter((p) => p.numero !== 9);
    expect(outros.every((p) => p.situacao === "nao_comecado")).toBe(true);
  });

  it("junta com as linhas do banco e ignora chave desconhecida", () => {
    const passos = montarPassos([
      linha("documentos_emissor", "feito", { responsavel: "sakura", observacao: "ok", mudadoPorNome: "Ana" }),
      linha("passo_que_nao_existe", "feito"),
    ]);
    expect(passos).toHaveLength(13);
    expect(passos[0]).toMatchObject({ situacao: "feito", responsavel: "sakura", observacao: "ok", mudadoPorNome: "Ana" });
  });

  it("o passo 5 diz que a tela nunca guarda o CSC", () => {
    expect(PASSOS_ATIVACAO_FISCAL.find((p) => p.numero === 5)!.explicacao).toMatch(/nunca guarda/i);
  });
});

describe("resumirAtivacao", () => {
  it("inicial: 0 de 11 feitos · 1 não se aplica", () => {
    const r = resumirAtivacao(montarPassos([]));
    expect(r).toMatchObject({ feitos: 0, naoSeAplica: 1, total: 11, completo: false });
    expect(r.texto).toBe("0 de 11 feitos · 1 não se aplica");
  });

  it("marcar o passo 1 feito: 1 de 11", () => {
    const r = resumirAtivacao(montarPassos([linha("documentos_emissor", "feito")]));
    expect(r.feitos).toBe(1);
    expect(r.texto).toBe("1 de 11 feitos · 1 não se aplica");
  });

  it("sem nenhum não se aplica, o texto não traz o pedaço", () => {
    const r = resumirAtivacao(
      montarPassos([
        linha("prefeitura_portal", "nao_comecado"),
        linha("prefeitura_rps", "nao_comecado"),
        linha("prefeitura_aliquota_mes", "nao_comecado"),
      ]),
    );
    expect(r.naoSeAplica).toBe(0);
    expect(r.texto).toBe("0 de 11 feitos");
  });

  it("grupo 9: um feito e os outros não se aplicam = feito", () => {
    const r = resumirAtivacao(montarPassos([linha("prefeitura_portal", "feito")]));
    expect(r.feitos).toBe(1);
    expect(r.naoSeAplica).toBe(0);
  });

  it("grupo 9: um feito e outro não começado = em andamento (não conta feito)", () => {
    const r = resumirAtivacao(
      montarPassos([
        linha("prefeitura_portal", "feito"),
        linha("prefeitura_rps", "nao_comecado"),
      ]),
    );
    expect(r.feitos).toBe(0);
    expect(r.naoSeAplica).toBe(0);
  });

  it("grupo 9 todo não começado/não se aplica = não começado", () => {
    const r = resumirAtivacao(montarPassos([linha("prefeitura_portal", "nao_comecado")]));
    expect(r.feitos).toBe(0);
    expect(r.naoSeAplica).toBe(0);
  });

  it("completo quando feitos + não se aplica = 11", () => {
    const linhas = PASSOS_ATIVACAO_FISCAL.filter((p) => p.numero !== 9).map((p) => linha(p.chave, "feito"));
    const r = resumirAtivacao(montarPassos(linhas));
    expect(r.feitos).toBe(10);
    expect(r.naoSeAplica).toBe(1);
    expect(r.completo).toBe(true);
  });
});

describe("avisosAutomaticos", () => {
  const base = { fiscal: fiscalCompleto, temToken: true, pecasIncompletas: 0 };

  it("tudo em ordem: nenhum aviso", () => {
    expect(avisosAutomaticos(base)).toEqual([]);
  });

  it("sem CNAE: avisa do CNAE", () => {
    const avisos = avisosAutomaticos({ ...base, fiscal: { ...fiscalCompleto, codigo_cnae: null } });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/CNAE/);
  });

  it("campo só com espaço conta como vazio", () => {
    const avisos = avisosAutomaticos({ ...base, fiscal: { ...fiscalCompleto, cnpj: "   " } });
    expect(avisos.join(" ")).toMatch(/CNPJ/);
  });

  it("endereço: um aviso só, dizendo o que falta", () => {
    const avisos = avisosAutomaticos({ ...base, fiscal: { ...fiscalCompleto, rua: null, uf: "" } });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/endereço/i);
    expect(avisos[0]).toMatch(/rua/i);
    expect(avisos[0]).toMatch(/UF/);
    expect(avisos[0]).not.toMatch(/bairro/i);
  });

  it("alíquota nula avisa; zero não", () => {
    expect(avisosAutomaticos({ ...base, fiscal: { ...fiscalCompleto, aliquota_iss: null } }).join(" ")).toMatch(/ISS/);
    expect(avisosAutomaticos({ ...base, fiscal: { ...fiscalCompleto, aliquota_iss: 0 } })).toEqual([]);
  });

  it("sem dados fiscais: um aviso só", () => {
    const avisos = avisosAutomaticos({ fiscal: null, temToken: true, pecasIncompletas: 0 });
    expect(avisos).toEqual(["Os dados fiscais desta loja ainda não foram preenchidos."]);
  });

  it("sem token e peças incompletas (singular e plural)", () => {
    expect(avisosAutomaticos({ ...base, temToken: false }).join(" ")).toMatch(/token/i);
    expect(avisosAutomaticos({ ...base, pecasIncompletas: 1 })[0]).toBe("1 peça sem NCM, CFOP ou CST/CSOSN.");
    expect(avisosAutomaticos({ ...base, pecasIncompletas: 5 })[0]).toBe("5 peças sem NCM, CFOP ou CST/CSOSN.");
  });
});

describe("validarPassoAtivacao", () => {
  it("observação vazia vira null; responsável vazio vira null", () => {
    const r = validarPassoAtivacao({ situacao: "feito", responsavel: "", observacao: "   " });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toEqual({ situacao: "feito", responsavel: null, observacao: null });
  });

  it("aceita responsável e observação", () => {
    const r = validarPassoAtivacao({ situacao: "em_andamento", responsavel: "loja", observacao: " ligar segunda " });
    expect(r.success && r.data.observacao).toBe("ligar segunda");
  });

  it("recusa observação com mais de 500 letras e situação desconhecida", () => {
    expect(validarPassoAtivacao({ situacao: "feito", responsavel: null, observacao: "a".repeat(501) }).success).toBe(false);
    expect(validarPassoAtivacao({ situacao: "talvez", responsavel: null, observacao: null }).success).toBe(false);
  });
});

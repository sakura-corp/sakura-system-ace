import { describe, expect, it } from "vitest";
import {
  BLOQUEIOS_DO_BANCO,
  MOTIVOS_PRONTOS_DA_LIBERACAO,
  REGRAS,
  conferir,
  liberacaoCobreItem,
  ehBloqueioDoBanco,
  ehTravaDoBanco,
  lerKm,
  ocorrenciasDaRegra,
  problemaDoMotivoDaLiberacao,
  seloDaLiberacao,
  type IdRegra,
  type ItemParaConferir,
  type OsParaConferir,
} from "./conferencia";
import { ultimoKmConhecido } from "./avisosOrdemServico";
import { MENSAGEM_PECA_PRECISA_CADASTRO, MENSAGEM_PECA_SEM_NCM } from "./faturamento";

function item(sobre: Partial<ItemParaConferir> = {}): ItemParaConferir {
  return {
    id: "i1",
    tipo: "peca",
    descricao: "Pneu 175/70 R14",
    peca_id: "p1",
    quantidade: 1,
    preco_unitario: 350,
    desconto: 0,
    prazo_garantia_dias: 90,
    ...sobre,
  };
}

/** Uma OS que passa em tudo: cada teste estraga só o que quer conferir. */
function os(sobre: Partial<OsParaConferir> = {}): OsParaConferir {
  return {
    tipo: "os",
    veiculo_id: "v1",
    km_entrada: 84_200,
    ultimo_km: 80_000,
    itens: [item()],
    ...sobre,
  };
}

const regrasDe = (o: OsParaConferir, id: IdRegra) => ocorrenciasDaRegra(id, o);

describe("lerKm", () => {
  it("número passa como está", () => {
    expect(lerKm(84_200)).toBe(84_200);
  });

  it("texto com ponto de milhar vale o mesmo que sem ponto", () => {
    expect(lerKm("84.200")).toBe(84_200);
    expect(lerKm("84200")).toBe(84_200);
    expect(lerKm(" 1.084.200 ")).toBe(1_084_200);
  });

  it("vazio, só espaço e nulo viram nulo", () => {
    expect(lerKm("")).toBeNull();
    expect(lerKm("   ")).toBeNull();
    expect(lerKm(null)).toBeNull();
    expect(lerKm(undefined)).toBeNull();
  });

  it("o que não é km inteiro vira nulo (vírgula, ponto fora do milhar, letra)", () => {
    expect(lerKm("84,5")).toBeNull();
    expect(lerKm("84.2")).toBeNull();
    expect(lerKm("abc")).toBeNull();
    expect(lerKm(Number.NaN)).toBeNull();
  });
});

describe("km_faltando (bloqueia)", () => {
  it("passa com km preenchida, inclusive escrita com ponto de milhar", () => {
    expect(regrasDe(os({ km_entrada: 84_200 }), "km_faltando")).toEqual([]);
    expect(regrasDe(os({ km_entrada: "84.200" }), "km_faltando")).toEqual([]);
  });

  it("pede a km quando está vazia, só espaço, zero ou não é número", () => {
    for (const km of [null, "", "   ", 0, "0", "abc"]) {
      const achou = regrasDe(os({ km_entrada: km }), "km_faltando");
      expect(achou, `km = ${JSON.stringify(km)}`).toHaveLength(1);
      expect(achou[0].frase).toBe("Falta a quilometragem. É ela que vale na garantia.");
    }
  });

  it("venda de balcão nunca pede km", () => {
    expect(regrasDe(os({ tipo: "venda_balcao", veiculo_id: null, km_entrada: null }), "km_faltando")).toEqual([]);
  });

  it("OS sem veículo não reclama da km (quem reclama é a regra do veículo)", () => {
    expect(regrasDe(os({ veiculo_id: null, km_entrada: null }), "km_faltando")).toEqual([]);
  });

  it("km menor que a última não bloqueia: só o aviso de campo aparece", () => {
    const o = os({ km_entrada: "6000", ultimo_km: 60_000 });
    expect(conferir(o, "encerrar").precisa).toEqual([]);
    expect(conferir(o, "campo").sugere.map((oc) => oc.regra)).toEqual(["km_menor"]);
  });
});

describe("os_sem_veiculo (bloqueia)", () => {
  it("passa com veículo", () => {
    expect(regrasDe(os(), "os_sem_veiculo")).toEqual([]);
  });

  it("reclama de OS sem veículo, com tipo 'os' ou sem tipo (banco antigo)", () => {
    for (const tipo of ["os", null, undefined] as const) {
      const achou = regrasDe(os({ tipo, veiculo_id: null }), "os_sem_veiculo");
      expect(achou, `tipo = ${String(tipo)}`).toHaveLength(1);
      expect(achou[0].frase).toContain("sem veículo");
    }
    expect(regrasDe(os({ veiculo_id: "" }), "os_sem_veiculo")).toHaveLength(1);
  });

  it("venda de balcão nunca pede veículo", () => {
    expect(regrasDe(os({ tipo: "venda_balcao", veiculo_id: null }), "os_sem_veiculo")).toEqual([]);
  });
});

describe("item_zerado (bloqueia)", () => {
  it("passa com item que vale alguma coisa (até um centavo)", () => {
    expect(regrasDe(os(), "item_zerado")).toEqual([]);
    expect(regrasDe(os({ itens: [item({ preco_unitario: 0.01 })] }), "item_zerado")).toEqual([]);
  });

  it("acusa cada item de valor zero ou negativo, pela ordem, com a descrição", () => {
    const o = os({
      itens: [
        item({ id: "a", descricao: "Alinhamento", tipo: "servico", preco_unitario: 0 }),
        item({ id: "b" }),
        item({ id: "c", descricao: "Válvula", preco_unitario: 10, desconto: 10 }),
        item({ id: "d", descricao: "Bico", preco_unitario: 10, desconto: 15 }),
      ],
    });
    const achou = regrasDe(o, "item_zerado");
    expect(achou.map((oc) => oc.itemId)).toEqual(["a", "c", "d"]);
    expect(achou[0].frase).toBe(
      '"Alinhamento" está por R$ 0,00. Confira o preço: item de graça precisa de liberação.',
    );
    expect(achou[0].campo).toBe("itens.preco_unitario");
  });

  it("compara em centavos: sobra de ponto flutuante não salva um item zerado", () => {
    // 3 × 0,1 − 0,3 dá 5,5e-17 no ponto flutuante, que é zero em centavos.
    const achou = regrasDe(os({ itens: [item({ quantidade: 3, preco_unitario: 0.1, desconto: 0.3 })] }), "item_zerado");
    expect(achou).toHaveLength(1);
    expect(achou[0].frase).not.toContain("-");
  });
});

describe("dado_fiscal_nota (bloqueia, só com NFC-e)", () => {
  const cadastradas = [
    { id: "p1", ncm: "40111000", descricao: "Pneu" },
    { id: "p2", ncm: "  ", descricao: "Câmara" },
  ];

  it("cala quando não vai emitir NFC-e, mesmo com peça avulsa", () => {
    expect(regrasDe(os({ itens: [item({ peca_id: null })] }), "dado_fiscal_nota")).toEqual([]);
  });

  it("cala quando quem chamou não mandou o cadastro das peças (dado que falta não acusa)", () => {
    const o = os({ emitir_nfce: true, itens: [item({ id: "a" })] });
    expect(regrasDe(o, "dado_fiscal_nota")).toEqual([]);
  });

  it("passa com peça cadastrada e NCM preenchido", () => {
    expect(regrasDe(os({ emitir_nfce: true, pecas_cadastradas: cadastradas }), "dado_fiscal_nota")).toEqual([]);
  });

  it("acusa peça avulsa e peça sem NCM, com as frases da nota; serviço não entra", () => {
    const o = os({
      emitir_nfce: true,
      pecas_cadastradas: cadastradas,
      itens: [
        item({ id: "a", descricao: "Peça do balcão", peca_id: null }),
        item({ id: "b", descricao: "Câmara 14", peca_id: "p2" }),
        item({ id: "c", tipo: "servico", descricao: "Montagem", peca_id: null }),
        item({ id: "d" }),
      ],
    });
    const achou = regrasDe(o, "dado_fiscal_nota");
    expect(achou.map((oc) => oc.itemId)).toEqual(["a", "b"]);
    expect(achou[0].frase).toBe(`"Peça do balcão": ${MENSAGEM_PECA_PRECISA_CADASTRO}`);
    expect(achou[1].frase).toBe(`"Câmara 14": ${MENSAGEM_PECA_SEM_NCM}`);
  });
});

describe("garantia_sem_prazo (confira)", () => {
  it("passa com prazo, inclusive zero dias escolhido de propósito", () => {
    expect(regrasDe(os(), "garantia_sem_prazo")).toEqual([]);
    expect(regrasDe(os({ itens: [item({ prazo_garantia_dias: 0 })] }), "garantia_sem_prazo")).toEqual([]);
  });

  it("aponta cada item sem prazo, dizendo o porquê", () => {
    const o = os({
      itens: [item({ id: "a", prazo_garantia_dias: null }), item({ id: "b", prazo_garantia_dias: undefined })],
    });
    const achou = regrasDe(o, "garantia_sem_prazo");
    expect(achou.map((oc) => oc.itemId)).toEqual(["a", "b"]);
    expect(achou[0].frase).toContain("garantia");
  });
});

describe("abaixo_do_custo (confira)", () => {
  it("cala quando o custo é desconhecido ou zero", () => {
    expect(regrasDe(os({ itens: [item({ preco_custo: undefined })] }), "abaixo_do_custo")).toEqual([]);
    expect(regrasDe(os({ itens: [item({ preco_custo: null })] }), "abaixo_do_custo")).toEqual([]);
    expect(regrasDe(os({ itens: [item({ preco_custo: 0 })] }), "abaixo_do_custo")).toEqual([]);
  });

  it("cala com preço igual ao custo (margem zero é escolha)", () => {
    expect(regrasDe(os({ itens: [item({ preco_custo: 350 })] }), "abaixo_do_custo")).toEqual([]);
  });

  it("cala com preço igual ao custo também em quantidade maior que 1 (conta em centavos)", () => {
    // 3 × 10,70 dá 32,0999… no ponto flutuante: sem centavos, isso virava "prejuízo".
    const igual = item({ quantidade: 3, preco_unitario: 10.7, desconto: 0, preco_custo: 10.7 });
    expect(regrasDe(os({ itens: [igual] }), "abaixo_do_custo")).toEqual([]);
  });

  it("avisa com um centavo abaixo do custo no total", () => {
    const abaixo = item({ quantidade: 3, preco_unitario: 100, desconto: 0.01, preco_custo: 100 });
    expect(regrasDe(os({ itens: [abaixo] }), "abaixo_do_custo")).toHaveLength(1);
  });

  it("compara o custo com o valor por unidade já com o desconto", () => {
    // 2 × 300 − 120 = 480, ou 240 a unidade: abaixo do custo de 250.
    const abaixo = item({ id: "a", quantidade: 2, preco_unitario: 300, desconto: 120, preco_custo: 250 });
    // 2 × 300 − 80 = 520, ou 260 a unidade: acima do custo.
    const acima = item({ id: "b", quantidade: 2, preco_unitario: 300, desconto: 80, preco_custo: 250 });
    const achou = regrasDe(os({ itens: [abaixo, acima] }), "abaixo_do_custo");
    expect(achou.map((oc) => oc.itemId)).toEqual(["a"]);
    expect(achou[0].frase).toContain("prejuízo");
  });

  it("não mostra o valor do custo na frase (desde a #366 o custo não aparece pra quem só vende)", () => {
    const abaixo = item({ quantidade: 1, preco_unitario: 200, desconto: 0, preco_custo: 250.37 });
    const [oc] = regrasDe(os({ itens: [abaixo] }), "abaixo_do_custo");
    expect(oc.frase).not.toContain("250,37");
  });

  it("cala com quantidade zero e com item zerado (esse já bloqueia por outra regra)", () => {
    expect(regrasDe(os({ itens: [item({ quantidade: 0, preco_custo: 10 })] }), "abaixo_do_custo")).toEqual([]);
    expect(regrasDe(os({ itens: [item({ preco_unitario: 0, preco_custo: 10 })] }), "abaixo_do_custo")).toEqual([]);
  });
});

describe("km_menor (sugere, no campo) — a mesma frase de hoje", () => {
  it("avisa com a frase de sempre, byte a byte", () => {
    const achou = regrasDe(os({ km_entrada: "6000", ultimo_km: 60_000 }), "km_menor");
    expect(achou.map((oc) => oc.frase)).toEqual([
      "Na última passagem deste veículo o KM era 60.000. Confira se não faltou um dígito — normalmente o KM só sobe.",
    ]);
  });

  it("cala sem km anterior, com campo vazio e quando o km subiu", () => {
    expect(regrasDe(os({ km_entrada: "6000", ultimo_km: null }), "km_menor")).toEqual([]);
    expect(regrasDe(os({ km_entrada: "", ultimo_km: 60_000 }), "km_menor")).toEqual([]);
    expect(regrasDe(os({ km_entrada: "61000", ultimo_km: 60_000 }), "km_menor")).toEqual([]);
  });

  it("orçamento recusado não conta como passagem: o km alto dele não dispara o aviso", () => {
    const ultimo = ultimoKmConhecido("v1", [{ id: "v1", km_atual: 50_000 }], [
      { id: "orc", veiculo_id: "v1", km_entrada: 999_999, data_abertura: "2026-03-12T12:00:00Z", status: "recusado" },
      { id: "os1", veiculo_id: "v1", km_entrada: 61_000, data_abertura: "2026-03-10T12:00:00Z", status: "faturada" },
    ]);
    expect(regrasDe(os({ km_entrada: "62000", ultimo_km: ultimo }), "km_menor")).toEqual([]);
  });
});

describe("peca_sem_custo (sugere, no campo) — a mesma frase de hoje", () => {
  it("avisa cada peça que a janela diz estar sem custo", () => {
    const achou = regrasDe(
      os({ itens: [item({ id: "a", sem_custo: true }), item({ id: "b", sem_custo: false }), item({ id: "c" })] }),
      "peca_sem_custo",
    );
    expect(achou.map((oc) => oc.itemId)).toEqual(["a"]);
    expect(achou[0].frase).toBe(
      "Esta peça está sem preço de custo cadastrado — a sobra desta OS e a comissão " +
        "vão sair maiores do que são de verdade. Dá pra cadastrar o custo em Estoque → Produtos.",
    );
  });
});

describe("estoque_negativo (sugere, no campo) — a mesma frase de hoje", () => {
  it("avisa quanto o estoque fica negativo", () => {
    const achou = regrasDe(os({ itens: [item({ quantidade_digitada: "5", saldo: 3 })] }), "estoque_negativo");
    expect(achou.map((oc) => oc.frase)).toEqual(["Saldo em estoque: 3. Lançando 5, o estoque fica negativo em 2."]);
  });

  it("cala quando o saldo cobre, quando não há quantidade digitada e em serviço", () => {
    expect(regrasDe(os({ itens: [item({ quantidade_digitada: "3", saldo: 3 })] }), "estoque_negativo")).toEqual([]);
    expect(regrasDe(os({ itens: [item({ saldo: 0 })] }), "estoque_negativo")).toEqual([]);
    expect(
      regrasDe(os({ itens: [item({ tipo: "servico", quantidade_digitada: "1" })] }), "estoque_negativo"),
    ).toEqual([]);
  });
});

describe("conferir", () => {
  it("OS certinha não tem nada pra conferir", () => {
    expect(conferir(os(), "encerrar")).toEqual({ precisa: [], valeConferir: [], maisValeConferir: 0, sugere: [] });
    expect(conferir(os(), "campo")).toEqual({ precisa: [], valeConferir: [], maisValeConferir: 0, sugere: [] });
  });

  it("separa o que precisa de liberação do que vale conferir, com regra, nível, campo e conserto", () => {
    const o = os({ km_entrada: "", itens: [item({ prazo_garantia_dias: null })] });
    const resultado = conferir(o, "encerrar");
    expect(resultado.precisa).toEqual([
      {
        regra: "km_faltando",
        nivel: "bloqueia",
        frase: "Falta a quilometragem. É ela que vale na garantia.",
        campo: "km_entrada",
        conserto: true,
      },
    ]);
    expect(resultado.valeConferir.map((oc) => [oc.regra, oc.nivel, oc.campo, oc.conserto, oc.itemId])).toEqual([
      ["garantia_sem_prazo", "confira", "itens.prazo_garantia_dias", false, "i1"],
    ]);
    expect(resultado.sugere).toEqual([]);
  });

  it("vale conferir com 5 ocorrências mostra 3, na ordem da tabela, e conta +2", () => {
    const o = os({
      itens: [
        item({ id: "a", prazo_garantia_dias: null, preco_custo: 400 }),
        item({ id: "b", prazo_garantia_dias: null }),
        item({ id: "c", prazo_garantia_dias: null, preco_custo: 400 }),
      ],
    });
    const resultado = conferir(o, "encerrar");
    expect(resultado.valeConferir.map((oc) => [oc.regra, oc.itemId])).toEqual([
      ["garantia_sem_prazo", "a"],
      ["garantia_sem_prazo", "b"],
      ["garantia_sem_prazo", "c"],
    ]);
    expect(resultado.maisValeConferir).toBe(2);
  });

  it("no campo só vêm as sugestões, sem limite; no encerrar elas não aparecem", () => {
    const o = os({
      km_entrada: "6000",
      ultimo_km: 60_000,
      itens: [
        item({ id: "a", sem_custo: true, quantidade_digitada: "9", saldo: 1 }),
        item({ id: "b", sem_custo: true }),
        item({ id: "c", sem_custo: true }),
      ],
    });
    const campo = conferir(o, "campo");
    expect(campo.precisa).toEqual([]);
    expect(campo.valeConferir).toEqual([]);
    expect(campo.sugere.map((oc) => [oc.regra, oc.itemId])).toEqual([
      ["km_menor", undefined],
      ["peca_sem_custo", "a"],
      ["peca_sem_custo", "b"],
      ["peca_sem_custo", "c"],
      ["estoque_negativo", "a"],
    ]);
    expect(conferir(o, "encerrar").sugere).toEqual([]);
  });

  it("venda de balcão sem veículo e sem km não precisa de liberação", () => {
    const venda = os({ tipo: "venda_balcao", veiculo_id: null, km_entrada: null, ultimo_km: null });
    expect(conferir(venda, "encerrar").precisa).toEqual([]);
  });
});

describe("a tabela", () => {
  // Um exemplo que dispara cada regra. É `Record<IdRegra, …>` de propósito:
  // regra nova sem exemplo não compila.
  const exemplo: Record<IdRegra, OsParaConferir> = {
    km_faltando: os({ km_entrada: "" }),
    os_sem_veiculo: os({ veiculo_id: null }),
    falta_preco: os({ itens: [item({ preco_unitario: 0, peca_id: null })] }),
    item_zerado: os({ itens: [item({ preco_unitario: 0 })] }),
    dado_fiscal_nota: os({ emitir_nfce: true, pecas_cadastradas: [], itens: [item()] }),
    garantia_sem_prazo: os({ itens: [item({ prazo_garantia_dias: null })] }),
    abaixo_do_custo: os({ itens: [item({ preco_custo: 400 })] }),
    km_menor: os({ km_entrada: "6000", ultimo_km: 60_000 }),
    peca_sem_custo: os({ itens: [item({ sem_custo: true })] }),
    estoque_negativo: os({ itens: [item({ quantidade_digitada: "2", saldo: 0 })] }),
  };

  it("tem as 10 regras, cada id uma vez só, nesta ordem", () => {
    expect(REGRAS.map((r) => r.id)).toEqual([
      "km_faltando",
      "os_sem_veiculo",
      "falta_preco",
      "item_zerado",
      "dado_fiscal_nota",
      "garantia_sem_prazo",
      "abaixo_do_custo",
      "km_menor",
      "peca_sem_custo",
      "estoque_negativo",
    ]);
    expect(new Set(REGRAS.map((r) => r.id)).size).toBe(REGRAS.length);
  });

  it("toda regra dispara com o seu exemplo e diz uma frase não vazia", () => {
    for (const regra of REGRAS) {
      const achou = regra.checa(exemplo[regra.id]);
      expect(achou.length, regra.id).toBeGreaterThan(0);
      for (const oc of achou) expect(oc.frase.trim(), regra.id).not.toBe("");
    }
  });

  it("toda regra aponta um campo pra a tela levar até ele", () => {
    for (const regra of REGRAS) expect(regra.campo.trim(), regra.id).not.toBe("");
  });

  it("os níveis e quandos são os combinados (nada de 'sugere' no encerrar nesta onda)", () => {
    const nivelQuando = Object.fromEntries(REGRAS.map((r) => [r.id, `${r.quando}/${r.nivel}`]));
    expect(nivelQuando).toEqual({
      km_faltando: "encerrar/bloqueia",
      os_sem_veiculo: "encerrar/bloqueia",
      falta_preco: "encerrar/bloqueia",
      item_zerado: "encerrar/bloqueia",
      dado_fiscal_nota: "encerrar/bloqueia",
      garantia_sem_prazo: "encerrar/confira",
      abaixo_do_custo: "encerrar/confira",
      km_menor: "campo/sugere",
      peca_sem_custo: "campo/sugere",
      estoque_negativo: "campo/sugere",
    });
  });

  it("BLOQUEIOS_DO_BANCO só tem ids que existem e são 'bloqueia'", () => {
    for (const id of BLOQUEIOS_DO_BANCO) {
      const regra = REGRAS.find((r) => r.id === id);
      expect(regra, id).toBeDefined();
      expect(regra?.nivel, id).toBe("bloqueia");
    }
  });
});

describe("o \"Liberar mesmo assim\" (#1108)", () => {
  it("ehBloqueioDoBanco: só as três que o banco trava", () => {
    expect(BLOQUEIOS_DO_BANCO.every((id) => ehBloqueioDoBanco(id))).toBe(true);
    expect(ehBloqueioDoBanco("garantia_sem_prazo")).toBe(false);
    expect(ehBloqueioDoBanco("constructor")).toBe(false);
  });

  it("os três motivos prontos, e todos cabem no tamanho que o banco aceita", () => {
    expect([...MOTIVOS_PRONTOS_DA_LIBERACAO]).toEqual(["odômetro quebrado", "carro guinchado", "cortesia"]);
    for (const motivo of MOTIVOS_PRONTOS_DA_LIBERACAO) expect(problemaDoMotivoDaLiberacao(motivo)).toBeNull();
  });

  it("o motivo: de 3 a 200 letras, sem contar os espaços das pontas (ck_liberacoes_motivo)", () => {
    expect(problemaDoMotivoDaLiberacao("")).toMatch(/pelo menos 3/);
    expect(problemaDoMotivoDaLiberacao("  ok  ")).toMatch(/pelo menos 3/);
    expect(problemaDoMotivoDaLiberacao("abc")).toBeNull();
    expect(problemaDoMotivoDaLiberacao("a".repeat(200))).toBeNull();
    expect(problemaDoMotivoDaLiberacao("a".repeat(201))).toMatch(/no máximo 200/);
  });
});

describe("seloDaLiberacao (#1108)", () => {
  const ontem = "2026-12-07T15:00:00.000Z";
  const hoje = "2026-12-08T15:00:00.000+00:00";

  it("pediu e ninguém liberou: esperando", () => {
    expect(seloDaLiberacao({ status: "em_andamento", liberacao_pedida_em: ontem }, [])).toBe("esperando_liberacao");
  });

  it("liberou depois do pedido: liberada", () => {
    expect(seloDaLiberacao({ status: "em_andamento", liberacao_pedida_em: ontem }, [{ criado_em: hoje }])).toBe(
      "liberada",
    );
  });

  it("pediu de novo depois de uma liberação (outra regra): esperando outra vez", () => {
    expect(seloDaLiberacao({ status: "em_andamento", liberacao_pedida_em: hoje }, [{ criado_em: ontem }])).toBe(
      "esperando_liberacao",
    );
  });

  it("OS encerrada nunca fica esperando; com liberação, mostra liberada", () => {
    expect(seloDaLiberacao({ status: "concluida", liberacao_pedida_em: ontem }, [])).toBeNull();
    expect(seloDaLiberacao({ status: "faturada", liberacao_pedida_em: null }, [{ criado_em: ontem }])).toBe("liberada");
  });

  it("sem pedido e sem liberação (ou banco antes da 0101, sem a coluna): nada", () => {
    expect(seloDaLiberacao({ status: "em_andamento" }, [])).toBeNull();
  });
});

describe("a liberação de item a zero vale só pro que ela cobriu (#1322, migration 0121)", () => {
  const item = { id: "a", tipo: "servico" as const, descricao: "Calibragem", peca_id: null, quantidade: 1, preco_unitario: 0 };
  const cobre = { a: { q: 1, b: 0, t: "servico" as const, d: "Calibragem", p: null } };

  it("o mesmo item continua coberto, mesmo depois de ligado à peça do cadastro", () => {
    expect(liberacaoCobreItem(cobre, item)).toBe(true);
    expect(liberacaoCobreItem(cobre, { ...item, peca_id: "peca-1" })).toBe(true);
  });

  it.each([
    ["item novo", { id: "b" }],
    ["mais quantidade", { quantidade: 4 }],
    ["desconto de 100% sobre valor maior", { preco_unitario: 80 }],
    ["virou outra coisa", { descricao: "Pneu" }],
    ["mudou o tipo", { tipo: "peca" as const }],
  ])("não cobre: %s", (_nome, mudanca) => {
    expect(liberacaoCobreItem(cobre, { ...item, ...mudanca })).toBe(false);
  });

  it("fichas juntadas depois de liberar continuam cobertas; peça que perdeu o cadastro, não", () => {
    const comPeca = { a: { q: 1, b: 0, t: "peca" as const, d: "Brinde", p: "velha" } };
    const brinde = { ...item, tipo: "peca" as const, descricao: "Brinde", peca_id: "nova" };
    expect(liberacaoCobreItem(comPeca, brinde)).toBe(true);
    expect(liberacaoCobreItem(comPeca, { ...brinde, peca_id: null })).toBe(false);
  });

  it("banco sem a 0121 (sem a coluna): vale pra OS toda, como antes", () => {
    expect(liberacaoCobreItem(undefined, { ...item, id: "b" })).toBe(true);
    expect(liberacaoCobreItem(null, { ...item, id: "b" })).toBe(true);
  });
});

describe("falta preço: peça sem cadastro a R$ 0,00 não se libera (#1322, decisão de 24/12)", () => {
  const peca: OsParaConferir["itens"][number] = {
    id: "a", tipo: "peca", descricao: "Peça da oficina", peca_id: null, quantidade: 1, preco_unitario: 0, desconto: 0,
  };
  const regras = (item: Partial<typeof peca>) =>
    conferir({ veiculo_id: "v", km_entrada: 100, itens: [{ ...peca, ...item }] }, "encerrar")
      .precisa.map((oc) => oc.regra)
      .filter((id) => id === "falta_preco" || id === "item_zerado");

  it.each([
    ["sem preço", {}, ["falta_preco"]],
    ["quantidade quebrada que dá zero", { quantidade: 0.1, preco_unitario: 0.01 }, ["falta_preco"]],
    ["com 1 centavo", { preco_unitario: 0.01 }, []],
    ["com preço e 100% de desconto", { preco_unitario: 50, desconto: 50 }, ["item_zerado"]],
    ["meio centavo que sobra, como no banco", { quantidade: 0.5, preco_unitario: 10.01, desconto: 5 }, []],
    ["do cadastro, a zero", { peca_id: "p1" }, ["item_zerado"]],
    ["serviço a zero", { tipo: "servico" as const }, ["item_zerado"]],
  ])("%s", (_nome, item, esperado) => {
    expect(regras(item)).toEqual(esperado);
  });

  it("o banco trava, mas ela não está entre as que se liberam", () => {
    expect(ehTravaDoBanco("falta_preco")).toBe(true);
    expect(ehBloqueioDoBanco("falta_preco")).toBe(false);
  });
});

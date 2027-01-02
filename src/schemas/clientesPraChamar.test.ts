import { describe, expect, it } from "vitest";
import { clientesSumidos, resumirPorCliente } from "./clientesSumidos";
import {
  DIAS_DE_DESCANSO,
  MAXIMO_NO_CARTAO,
  MESES_SEM_VIR,
  detalheDaPessoa,
  lerPedidoVerClientes,
  montarClientesPraChamar,
  textoDoRestante,
  type EntradaClientesPraChamar,
} from "./clientesPraChamar";
import { listaDeRetornos, referenciaDoRetorno, retornosPrevistos, somarDias, type OrdemParaRetorno } from "./retornos";
import { CLIENTE_CONSUMIDOR_ID } from "@/types/cliente";

const HOJE = "2026-11-20";
/** Meio-dia local: longe da meia-noite, pra o dia não mudar com o fuso. */
const instante = (dia: string) => new Date(`${dia}T12:00:00`).toISOString();

const servicos = [
  { id: "alin", descricao: "Alinhamento", intervalo_dias: 90, intervalo_km: null },
  { id: "oleo", descricao: "Troca de óleo", intervalo_dias: 100, intervalo_km: null },
];

function pessoa(id: string, extra: object = {}) {
  return { id, nome: `Cliente ${id}`, telefone: "(16) 99123-4567", nao_avisar: false, ...extra };
}

/** Uma OS faturada do cliente `c` (carro `v-<c>`), há `dias` dias. */
function os(c: string, dias: number, servicoId: string | null, extra: object = {}): OrdemParaRetorno {
  const quando = instante(somarDias(HOJE, -dias));
  return {
    id: `os-${c}-${dias}-${servicoId}`,
    numero: 1,
    tipo: "os",
    loja_id: "loja-a",
    cliente_id: c,
    status: "faturada",
    km_entrada: null,
    data_abertura: quando,
    data_fechamento: quando,
    veiculo_id: `v-${c}`,
    veiculo: { placa: "ABC1D23", marca: "Fiat", modelo: "Uno" },
    itens: [
      {
        id: `i-${c}-${dias}`,
        tipo: "servico",
        peca_id: null,
        servico_id: servicoId,
        descricao: "Serviço feito",
        quantidade: 1,
        preco_unitario: 100,
        desconto: 0,
      },
    ],
    ...extra,
  };
}

function entrada(parcial: Partial<EntradaClientesPraChamar<ReturnType<typeof pessoa>>>) {
  return {
    ordens: [],
    servicos,
    donos: new Map<string, string>(),
    clientes: [],
    avisosDeRetorno: new Map<string, string>(),
    chamadosDeSumido: new Map<string, string>(),
    lojaId: "loja-a",
    hoje: HOJE,
    ...parcial,
  };
}

const quem = (r: ReturnType<typeof montarClientesPraChamar>) => r.pessoas.map((p) => `${p.motivo}:${p.cliente.id}`);

describe("montarClientesPraChamar: quem entra", () => {
  it("traz o retorno vencido e quem sumiu, cada um com o seu motivo", () => {
    const r = montarClientesPraChamar(
      entrada({ clientes: [pessoa("a"), pessoa("b")], ordens: [os("a", 95, "alin"), os("b", 300, null)] }),
    );
    expect(quem(r)).toEqual(["retorno:a", "sumiu:b"]);
  });

  it("são as mesmas pessoas de Retornos e de Sumiram, em Clientes", () => {
    const clientes = ["a", "b", "c", "d", "e"].map((id) => pessoa(id));
    const ordens = [os("a", 95, "alin"), os("b", 85, "alin"), os("c", 10, "alin"), os("d", 300, null), os("e", 200, "oleo")];
    const r = montarClientesPraChamar(entrada({ clientes, ordens }));

    const retornos = listaDeRetornos(retornosPrevistos(ordens, servicos, HOJE), clientes, HOJE);
    const sumidos = clientesSumidos(clientes, resumirPorCliente(ordens), HOJE, MESES_SEM_VIR);
    const esperado = new Set([
      ...[...retornos.atrasados, ...retornos.estaSemana].map((x) => x.cliente.id),
      ...sumidos.map((x) => x.cliente.id),
    ]);
    expect(new Set(r.pessoas.map((p) => p.cliente.id))).toEqual(esperado);
    expect([...esperado].sort()).toEqual(["a", "b", "d", "e"]);
  });

  it("quem está nas duas listas aparece uma vez só, pelo retorno", () => {
    const r = montarClientesPraChamar(entrada({ clientes: [pessoa("a")], ordens: [os("a", 200, "alin")] }));
    expect(quem(r)).toEqual(["retorno:a"]);
  });

  it("dois serviços vencidos do mesmo cliente são uma linha só, a do mais atrasado", () => {
    const r = montarClientesPraChamar(
      entrada({ clientes: [pessoa("a")], ordens: [os("a", 120, "alin"), os("a", 110, "oleo")] }),
    );
    expect(r.pessoas).toHaveLength(1);
    expect(r.pessoas[0]).toMatchObject({ motivo: "retorno", retorno: { servicoId: "alin" } });
  });

  it("'não avisar' e Consumidor nunca entram, por nenhum dos motivos", () => {
    const r = montarClientesPraChamar(
      entrada({
        clientes: [pessoa("a", { nao_avisar: true }), pessoa("b", { nao_avisar: true }), pessoa(CLIENTE_CONSUMIDOR_ID)],
        ordens: [os("a", 95, "alin"), os("b", 300, null), os(CLIENTE_CONSUMIDOR_ID, 95, "alin"), os(CLIENTE_CONSUMIDOR_ID, 300, null)],
      }),
    );
    expect(r.pessoas).toEqual([]);
    expect(r.semTelefone).toBe(0);
  });

  it("o retorno é da loja que fez a última OS; o de outra loja não aparece aqui", () => {
    const dados = { clientes: [pessoa("a")], ordens: [os("a", 95, "alin", { loja_id: "loja-b" })] };
    expect(montarClientesPraChamar(entrada(dados)).pessoas).toEqual([]);
    expect(quem(montarClientesPraChamar(entrada({ ...dados, lojaId: "loja-b" })))).toEqual(["retorno:a"]);
  });

  it("quem sumiu é da loja da última visita: a outra loja não chama a mesma pessoa", () => {
    const dados = {
      clientes: [pessoa("a")],
      ordens: [os("a", 300, null, { loja_id: "loja-a" }), os("a", 400, null, { loja_id: "loja-b" })],
    };
    expect(quem(montarClientesPraChamar(entrada(dados)))).toEqual(["sumiu:a"]);
    expect(montarClientesPraChamar(entrada({ ...dados, lojaId: "loja-b" })).pessoas).toEqual([]);
  });

  it("carro que trocou de dono: chama o dono de hoje", () => {
    const r = montarClientesPraChamar(
      entrada({
        clientes: [pessoa("a"), pessoa("novo")],
        ordens: [os("a", 95, "alin")],
        donos: new Map([["v-a", "novo"]]),
      }),
    );
    expect(quem(r)).toEqual(["retorno:novo"]);
  });

  it("sem telefone que sirva não vira linha: é contado à parte, uma vez por pessoa", () => {
    const r = montarClientesPraChamar(
      entrada({
        clientes: [pessoa("a", { telefone: null }), pessoa("b", { telefone: "99123-4567" }), pessoa("c")],
        ordens: [os("a", 200, "alin"), os("b", 300, null), os("c", 95, "alin")],
      }),
    );
    expect(quem(r)).toEqual(["retorno:c"]);
    expect(r.semTelefone).toBe(2);
  });
});

describe("montarClientesPraChamar: quem já foi chamado não repete", () => {
  const ref = referenciaDoRetorno({ veiculoId: "v-a", servicoId: "alin" });
  const comRetorno = { clientes: [pessoa("a")], ordens: [os("a", 95, "alin")] };
  const sumido = { clientes: [pessoa("b")], ordens: [os("b", 300, null)] };

  it("retorno avisado depois da última OS sai; o aviso de antes dela não conta", () => {
    const avisado = (dias: number) =>
      montarClientesPraChamar(entrada({ ...comRetorno, avisosDeRetorno: new Map([[ref, instante(somarDias(HOJE, -dias))]]) }));
    expect(avisado(0).pessoas).toEqual([]);
    expect(avisado(60).pessoas).toEqual([]);
    expect(avisado(95).pessoas).toEqual([]); // no mesmo dia da OS
    expect(quem(avisado(96))).toEqual(["retorno:a"]);
  });

  it("sumido chamado depois da última visita sai; o chamado de antes dela não conta", () => {
    const chamado = (dias: number) =>
      montarClientesPraChamar(entrada({ ...sumido, chamadosDeSumido: new Map([["b", instante(somarDias(HOJE, -dias))]]) }));
    expect(chamado(0).pessoas).toEqual([]);
    expect(chamado(299).pessoas).toEqual([]);
    expect(quem(chamado(301))).toEqual(["sumiu:b"]);
  });

  it(`chamado por um serviço, o outro serviço do mesmo cliente espera ${DIAS_DE_DESCANSO} dias`, () => {
    const dois = { clientes: [pessoa("a")], ordens: [os("a", 120, "alin"), os("a", 110, "oleo")] };
    const avisado = (dias: number) =>
      montarClientesPraChamar(entrada({ ...dois, avisosDeRetorno: new Map([[ref, instante(somarDias(HOJE, -dias))]]) }));
    expect(avisado(DIAS_DE_DESCANSO - 1).pessoas).toEqual([]);
    expect(avisado(DIAS_DE_DESCANSO).pessoas[0]).toMatchObject({ motivo: "retorno", retorno: { servicoId: "oleo" } });
  });

  it("chamado como sumido, o retorno dele também descansa; e o contrário", () => {
    const ambos = { clientes: [pessoa("a")], ordens: [os("a", 200, "alin")] };
    const ontem = instante(somarDias(HOJE, -1));
    expect(montarClientesPraChamar(entrada({ ...ambos, chamadosDeSumido: new Map([["a", ontem]]) })).pessoas).toEqual([]);
    expect(montarClientesPraChamar(entrada({ ...ambos, avisosDeRetorno: new Map([[ref, ontem]]) })).pessoas).toEqual([]);
  });
});

describe("montarClientesPraChamar: quantos cabem", () => {
  const retorno = (n: number) => Array.from({ length: n }, (_, i) => `r${i}`);
  const sumiu = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);
  const montar = (r: number, s: number) =>
    montarClientesPraChamar(
      entrada({
        clientes: [...retorno(r), ...sumiu(s)].map((id) => pessoa(id)),
        ordens: [...retorno(r).map((id) => os(id, 95, "alin")), ...sumiu(s).map((id) => os(id, 300, null))],
      }),
    );
  const conta = (x: ReturnType<typeof montar>) => [
    x.pessoas.filter((p) => p.motivo === "retorno").length,
    x.pessoas.filter((p) => p.motivo === "sumiu").length,
    x.maisN,
  ];

  it.each([
    [10, 10, [3, 2, 15]],
    [10, 0, [5, 0, 5]],
    [0, 10, [0, 5, 5]],
    [4, 1, [4, 1, 0]],
    [1, 10, [1, 4, 6]],
    [2, 1, [2, 1, 0]],
  ])("%i retornos e %i sumidos", (r, s, esperado) => {
    const x = montar(r, s);
    expect(conta(x)).toEqual(esperado);
    expect(x.pessoas.length).toBeLessThanOrEqual(MAXIMO_NO_CARTAO);
  });

  it("diz se há gente de cada motivo, mesmo de quem não coube (é o que liga os links)", () => {
    expect(montar(1, 0)).toMatchObject({ temRetorno: true, temSumido: false });
    expect(montar(0, 1)).toMatchObject({ temRetorno: false, temSumido: true });
  });
});

describe("os textos e o pedido pra Clientes", () => {
  it("o retorno diz o serviço, o carro e o atraso; o sumido, a última visita e nunca o valor gasto", () => {
    const r = montarClientesPraChamar(
      entrada({ clientes: [pessoa("a"), pessoa("b")], ordens: [os("a", 95, "alin"), os("b", 300, null)] }),
    );
    expect(detalheDaPessoa(r.pessoas[0])).toBe("Alinhamento · Fiat Uno · 5 dias de atraso");
    expect(detalheDaPessoa(r.pessoas[1])).toBe("Última visita em 24/01/2026 · Serviço feito");
  });

  it("o pé junta quem não coube e quem está sem telefone", () => {
    expect(textoDoRestante({ maisN: 0, semTelefone: 0 })).toBe("");
    expect(textoDoRestante({ maisN: 3, semTelefone: 0 })).toBe("e mais 3");
    expect(textoDoRestante({ maisN: 0, semTelefone: 1 })).toBe("1 sem telefone que sirva pro WhatsApp");
    expect(textoDoRestante({ maisN: 3, semTelefone: 2 })).toBe("e mais 3 · 2 sem telefone que sirva pro WhatsApp");
  });

  it("lê só o pedido bem formado", () => {
    expect(lerPedidoVerClientes({ verClientes: "retornos" })).toBe("retornos");
    expect(lerPedidoVerClientes({ verClientes: "sumiram" })).toBe("sumiram");
    for (const ruim of [null, undefined, {}, { verClientes: "todos" }, { verClientes: 1 }, "retornos"])
      expect(lerPedidoVerClientes(ruim)).toBeNull();
  });
});

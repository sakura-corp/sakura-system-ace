import { describe, expect, it } from "vitest";
import {
  DIAS_CONTA_PAGAR_VENCENDO,
  DIAS_OS_PARADA,
  LIMITE_POR_TIPO,
  ORDEM_DAS_PENDENCIAS,
  limitarPorTipo,
  mensagemDaListaVazia,
  montarCentralDoDia,
  nomeDoMesAnterior,
  alcanceDaCentral,
  marcadoresDaCobranca,
  marcadoresDoCarroPronto,
  marcadoresDaContabilidade,
  mesDoPacote,
  contaDoPedido,
  fechamentoDoPedido,
  lerPedidoFecharCaixa,
  lerPedidoPagarConta,
  lerPedidoReceberConta,
  lerPedidoVerNota,
  notaDoPedido,
  MAXIMO_DE_ITENS_DO_CARTAO_DE_COMPRA,
  TEXTO_COMPRA_POUCO_HISTORICO,
  TEXTO_COMPRA_VAZIA,
  TITULO_DO_CARTAO_DE_COMPRA,
  contaComoPendencia,
  montarCartaoDeCompra,
  podarVistos,
  quantidadeComUnidade,
  textoDoItemDeCompra,
  textoDoTotalEstimado,
  type DadosDaCompra,
  type EntradaCentralDoDia,
  type EstadoDaCompra,
} from "./centralDoDia";
import { montarSugestaoCompra, type MovimentoParaConsumo, type PecaParaSugestao } from "./estoque";
import type { ContaPagar } from "@/types/contaPagar";
import type { ContaReceber } from "@/types/contaReceber";
import type { MovimentoCaixa } from "@/types/caixa";
import type { FechamentoCaixa } from "@/types/fechamentoCaixa";
import type { NotaFiscalArquivo } from "@/types/notaFiscal";
import type { OrdemServico } from "@/types/os";
import type { ModuloChave } from "@/types/operador";

// Meio-dia local: longe da meia-noite, pra o dia não mudar com o fuso.
function instante(dia: string, hora = "12:00:00"): string {
  return new Date(`${dia}T${hora}`).toISOString();
}

const todos = () => true;
// Os testes que não são do cartão de compra não querem ele na lista.
const dosOutros = (m: ModuloChave) => m !== "estoque";
const so = (...modulos: ModuloChave[]) => (m: ModuloChave) => modulos.includes(m);

function vazia(hoje: string): EntradaCentralDoDia {
  return {
    hoje,
    notasComErro: [],
    movimentos: [],
    fechamentos: [],
    contasReceber: [],
    ordens: [],
    contasPagar: [],
    compra: { estado: "carregando" },
  };
}

function ordem(parcial: Partial<OrdemServico>): OrdemServico {
  return {
    id: "os",
    numero: 1,
    tipo: "os",
    status: "em_andamento",
    data_abertura: instante("2026-11-01"),
    data_fechamento: null,
    cliente: { nome: "Cliente" },
    veiculo: { placa: "ABC1D23", marca: "Fiat", modelo: "Uno", cor: null, tipo: null },
    itens: [],
    ...parcial,
  } as unknown as OrdemServico;
}

function contaReceber(parcial: Partial<ContaReceber>): ContaReceber {
  return {
    id: "cr",
    cliente_id: "c1",
    descricao: "OS 1",
    valor: 100,
    vencimento: "2026-11-01",
    status: "pendente",
    cliente: { nome: "Cliente" },
    ...parcial,
  } as ContaReceber;
}

function contaPagar(parcial: Partial<ContaPagar>): ContaPagar {
  return {
    id: "cp",
    descricao: "Aluguel",
    valor: 1000,
    vencimento: "2026-11-05",
    status: "pendente",
    ...parcial,
  } as ContaPagar;
}

function pecaS(parcial: Partial<PecaParaSugestao>): PecaParaSugestao {
  return {
    id: "p1",
    descricao: "Pneu 175/70",
    unidade: "UN",
    estoque_minimo: 4,
    ativo: true,
    preco_venda: 100,
    criado_em: "2025-01-01T12:00:00.000Z",
    ...parcial,
  };
}

function dadosDeCompra(parcial: Partial<DadosDaCompra> = {}): DadosDaCompra {
  return {
    pecas: [],
    saldos: new Map(),
    movimentos: [],
    cotacoes: [],
    pedidos: [],
    pedidosParaPrazo: [],
    entradasDePedido: [],
    ...parcial,
  };
}

function saidaDeVenda(
  peca_id: string,
  dia: string,
  quantidade: number,
  motivo: "venda" | "uso_em_os" = "venda",
): MovimentoParaConsumo {
  return { peca_id, tipo: "saida", motivo, quantidade, criado_em: instante(dia), referencia: null };
}

const HOJE = "2026-11-20";

/** Sete peças abaixo do mínimo, sem preço: o cartão mostra 5 e conta 2. */
function seteAbaixoDoMinimo(): DadosDaCompra {
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  return dadosDeCompra({
    pecas: ids.map((id) => pecaS({ id, descricao: `Peça ${id}`, estoque_minimo: 10 })),
    saldos: new Map(ids.map((id, i) => [id, i + 1])),
  });
}

function pronta(dados: DadosDaCompra, vistos: readonly string[] | null = null): EstadoDaCompra {
  return { estado: "pronto", dados, vistos };
}

function movimento(dia: string): MovimentoCaixa {
  return { id: `m-${dia}`, data: instante(dia) } as MovimentoCaixa;
}

function fechamento(dia: string): FechamentoCaixa {
  return { id: `f-${dia}`, data: dia } as FechamentoCaixa;
}

function nota(parcial: Partial<NotaFiscalArquivo>): NotaFiscalArquivo {
  return {
    id: "n1",
    tipo: "nfe",
    origem: "automatica",
    numero: "12",
    status: "erro_autorizacao",
    criado_em: instante("2026-11-02"),
    ...parcial,
  } as NotaFiscalArquivo;
}

describe("montarCentralDoDia: a ordem", () => {
  it("põe um de cada tipo na ordem decidida pela dona (22/10)", () => {
    // Dia 3: ainda dentro da janela das notas (até 7) e do extrato (até 10).
    const entrada: EntradaCentralDoDia = {
      ...vazia("2026-11-03"),
      notasComErro: [nota({})],
      movimentos: [movimento("2026-11-02")],
      contasReceber: [contaReceber({ vencimento: "2026-11-01" })],
      ordens: [
        ordem({ id: "pronta", status: "concluida", data_fechamento: null }),
        ordem({ id: "parada", status: "em_andamento", data_abertura: instante("2026-10-30") }),
      ],
      contasPagar: [contaPagar({ vencimento: "2026-11-04" })],
      compra: pronta(dadosDeCompra({ pecas: [pecaS({})], saldos: new Map([["p1", 2]]) })),
    };

    const tipos = montarCentralDoDia(entrada, todos).map((p) => p.tipo);

    expect(tipos).toEqual(ORDEM_DAS_PENDENCIAS);
    expect(ORDEM_DAS_PENDENCIAS).toEqual([
      "nota_com_erro",
      "caixa_sem_fechar",
      "conta_receber_vencida",
      "carro_pronto",
      "conta_pagar_vencendo",
      "os_parada",
      "o_que_comprar",
      "contabilidade_notas",
      "contabilidade_extrato",
    ]);
  });

  it("dentro do mesmo tipo, a mais antiga vem primeiro", () => {
    const entrada: EntradaCentralDoDia = {
      ...vazia("2026-11-20"),
      contasReceber: [
        contaReceber({ id: "nova", vencimento: "2026-11-10" }),
        contaReceber({ id: "velha", vencimento: "2026-10-01" }),
      ],
    };
    const chaves = montarCentralDoDia(entrada, dosOutros).map((p) => p.chave);
    expect(chaves).toEqual(["conta_receber_vencida:velha", "conta_receber_vencida:nova"]);
  });

  it("lista vazia quando não há nada pendente (fora do dia 1 ao 10)", () => {
    expect(montarCentralDoDia(vazia("2026-11-20"), dosOutros)).toEqual([]);
  });
});

describe("montarCentralDoDia: os limites", () => {
  it("OS parada: só a partir de 3 dias sem mexer", () => {
    expect(DIAS_OS_PARADA).toBe(3);
    const hoje = "2026-11-20";
    const com = (dias: number) =>
      montarCentralDoDia(
        {
          ...vazia(hoje),
          ordens: [ordem({ data_abertura: instante(`2026-11-${20 - dias}`) })],
        },
        dosOutros,
      ).map((p) => p.tipo);
    expect(com(2)).toEqual([]);
    expect(com(3)).toEqual(["os_parada"]);
  });

  it("OS concluída ou faturada não é OS parada", () => {
    const entrada = {
      ...vazia("2026-11-20"),
      ordens: [
        ordem({ id: "f", status: "faturada", data_abertura: instante("2026-11-01") }),
        ordem({ id: "o", status: "orcamento", data_abertura: instante("2026-11-01") }),
      ],
    };
    expect(montarCentralDoDia(entrada, dosOutros)).toEqual([]);
  });

  it("conta a pagar: entra até 3 dias pra frente, e a vencida também", () => {
    expect(DIAS_CONTA_PAGAR_VENCENDO).toBe(3);
    const entrada = {
      ...vazia("2026-11-20"),
      contasPagar: [
        contaPagar({ id: "vencida", vencimento: "2026-11-18" }),
        contaPagar({ id: "dia3", vencimento: "2026-11-23" }),
        contaPagar({ id: "dia4", vencimento: "2026-11-24" }),
        contaPagar({ id: "paga", vencimento: "2026-11-21", status: "paga" }),
      ],
    };
    expect(montarCentralDoDia(entrada, dosOutros).map((p) => p.chave)).toEqual([
      "conta_pagar_vencendo:vencida",
      "conta_pagar_vencendo:dia3",
    ]);
  });

  it("conta a receber: só a vencida (a de hoje ainda não venceu) e só a pendente", () => {
    const entrada = {
      ...vazia("2026-11-20"),
      contasReceber: [
        contaReceber({ id: "ontem", vencimento: "2026-11-19" }),
        contaReceber({ id: "hoje", vencimento: "2026-11-20" }),
        contaReceber({ id: "recebida", vencimento: "2026-11-01", status: "recebido" }),
      ],
    };
    expect(montarCentralDoDia(entrada, dosOutros).map((p) => p.chave)).toEqual([
      "conta_receber_vencida:ontem",
    ]);
  });

  it("pacote da contabilidade: notas do dia 1 ao 7, extrato do dia 1 ao 10", () => {
    const tipos = (dia: string) =>
      montarCentralDoDia(vazia(`2026-11-${dia}`), dosOutros).map((p) => p.tipo);
    expect(tipos("01")).toEqual(["contabilidade_notas", "contabilidade_extrato"]);
    expect(tipos("07")).toEqual(["contabilidade_notas", "contabilidade_extrato"]);
    expect(tipos("08")).toEqual(["contabilidade_extrato"]);
    expect(tipos("10")).toEqual(["contabilidade_extrato"]);
    expect(tipos("11")).toEqual([]);
  });

  it("o pacote fala do mês anterior, inclusive na virada do ano", () => {
    const [notas] = montarCentralDoDia(vazia("2027-01-05"), dosOutros);
    expect(notas.titulo).toContain("dezembro");
  });

  it("carro pronto: OS concluída entra; faturada e venda de balcão não", () => {
    const entrada = {
      ...vazia("2026-11-20"),
      ordens: [
        ordem({ id: "pronta", status: "concluida" }),
        ordem({ id: "faturada", status: "faturada" }),
        ordem({ id: "balcao", status: "concluida", tipo: "venda_balcao" }),
      ],
    };
    expect(montarCentralDoDia(entrada, dosOutros).map((p) => p.chave)).toEqual([
      "carro_pronto:pronta",
    ]);
  });

  it("nota: só a que voltou com erro; autorizada, cancelada e manual não", () => {
    const entrada = {
      ...vazia("2026-11-20"),
      notasComErro: [
        nota({ id: "erro" }),
        nota({ id: "denegada", status: "denegado" }),
        nota({ id: "ok", status: "autorizado" }),
        nota({ id: "cancelada", status: "cancelado" }),
        nota({ id: "manual", origem: "manual", status: null }),
      ],
    };
    expect(montarCentralDoDia(entrada, dosOutros).map((p) => p.chave)).toEqual([
      "nota_com_erro:erro",
      "nota_com_erro:denegada",
    ]);
  });
});

describe("montarCentralDoDia: o caixa sem fechar", () => {
  it("avisa o caixa de ontem que teve movimento e não foi fechado", () => {
    const entrada = { ...vazia("2026-11-20"), movimentos: [movimento("2026-11-19")] };
    const [pendencia] = montarCentralDoDia(entrada, dosOutros);
    expect(pendencia.tipo).toBe("caixa_sem_fechar");
    expect(pendencia.titulo).toContain("ontem");
  });

  it("caixa fechado não aparece", () => {
    const entrada = {
      ...vazia("2026-11-20"),
      movimentos: [movimento("2026-11-19")],
      fechamentos: [fechamento("2026-11-19")],
    };
    expect(montarCentralDoDia(entrada, dosOutros)).toEqual([]);
  });

  it("dia sem movimento não é caixa sem fechar (a loja não abriu no domingo)", () => {
    expect(montarCentralDoDia(vazia("2026-11-16"), dosOutros)).toEqual([]);
  });

  it("na segunda, olha o sábado quando o domingo não teve movimento", () => {
    // 16/11/2026 é segunda.
    const entrada = { ...vazia("2026-11-16"), movimentos: [movimento("2026-11-14")] };
    const [pendencia] = montarCentralDoDia(entrada, dosOutros);
    expect(pendencia?.tipo).toBe("caixa_sem_fechar");
    expect(pendencia.titulo).toContain("14/11");
  });

  it("o movimento de hoje não conta: o dia ainda não acabou", () => {
    const entrada = { ...vazia("2026-11-20"), movimentos: [movimento("2026-11-20")] };
    expect(montarCentralDoDia(entrada, dosOutros)).toEqual([]);
  });

  it("usa o dia local, não o UTC: 22h30 do dia 19 ainda é dia 19", () => {
    // No Brasil, 22h30 do dia 19 já é dia 20 em UTC: cortando a data em UTC,
    // o movimento viraria "de hoje" e o aviso sumiria.
    const entrada = {
      ...vazia("2026-11-20"),
      movimentos: [{ id: "m", data: instante("2026-11-19", "22:30:00") } as MovimentoCaixa],
    };
    const pendencias = montarCentralDoDia(entrada, dosOutros);
    expect(pendencias.map((p) => p.chave)).toEqual(["caixa_sem_fechar:2026-11-19"]);
  });
});

describe("montarCentralDoDia: sem o módulo, a linha não aparece", () => {
  const cheia: EntradaCentralDoDia = {
    ...vazia("2026-11-03"),
    notasComErro: [nota({})],
    movimentos: [movimento("2026-11-02")],
    contasReceber: [contaReceber({})],
    ordens: [ordem({ id: "pronta", status: "concluida" }), ordem({ data_abertura: instante("2026-10-20") })],
    contasPagar: [contaPagar({ vencimento: "2026-11-04" })],
    compra: pronta(dadosDeCompra({ pecas: [pecaS({})], saldos: new Map([["p1", 0]]) })),
  };

  it.each([
    ["notas_fiscais", ["nota_com_erro", "contabilidade_notas"]],
    ["caixa", ["caixa_sem_fechar", "contabilidade_extrato"]],
    ["contas_receber", ["conta_receber_vencida"]],
    ["ordens_servico", ["carro_pronto", "os_parada"]],
    ["contas_pagar", ["conta_pagar_vencendo"]],
    ["estoque", ["o_que_comprar"]],
  ] as [ModuloChave, string[]][])("só com %s, só aparece %j", (modulo, esperado) => {
    const tipos = [...new Set(montarCentralDoDia(cheia, so(modulo)).map((p) => p.tipo))];
    expect(tipos).toEqual(esperado);
  });

  it("sem módulo nenhum, nada aparece", () => {
    expect(montarCentralDoDia(cheia, () => false)).toEqual([]);
  });
});

describe("alcanceDaCentral e a lista vazia", () => {
  it("quem tem todos os módulos vê tudo", () => {
    expect(alcanceDaCentral(todos)).toEqual({ mostra: true, parcial: false });
  });

  it("quem tem só alguns vê a central, marcada como parcial", () => {
    expect(alcanceDaCentral(so("caixa"))).toEqual({ mostra: true, parcial: true });
  });

  it("quem não tem nenhum não vê a central (nada de '0 pendências')", () => {
    expect(alcanceDaCentral(so("clientes")).mostra).toBe(false);
  });

  it("lista vazia diz 'nada pendente hoje', e diz quando é só do que a pessoa vê", () => {
    expect(mensagemDaListaVazia(false)).toBe("Nada pendente hoje.");
    expect(mensagemDaListaVazia(true)).toBe(
      "Nada pendente hoje nas áreas que você pode ver.",
    );
  });
});

describe("limitarPorTipo", () => {
  it(`mostra no máximo ${LIMITE_POR_TIPO} de cada tipo e conta o resto`, () => {
    const contas = Array.from({ length: LIMITE_POR_TIPO + 2 }, (_, i) =>
      contaReceber({ id: `c${i}`, vencimento: `2026-10-${String(i + 1).padStart(2, "0")}` }),
    );
    const pendencias = montarCentralDoDia(
      { ...vazia("2026-11-20"), contasReceber: contas, movimentos: [movimento("2026-11-19")] },
      dosOutros,
    );
    const { visiveis, escondidas } = limitarPorTipo(pendencias);
    expect(visiveis).toHaveLength(LIMITE_POR_TIPO + 1);
    expect(escondidas.get("conta_receber_vencida")).toBe(2);
    expect(escondidas.has("caixa_sem_fechar")).toBe(false);
  });
});

describe("os textos das linhas", () => {
  it("carro pronto: a idade é a da abertura (a OS não guarda quando foi concluída)", () => {
    const [p] = montarCentralDoDia(
      {
        ...vazia("2026-11-20"),
        ordens: [ordem({ status: "concluida", data_abertura: instante("2026-11-10"), data_fechamento: null })],
      },
      dosOutros,
    );
    expect(p.detalhe).toContain("OS aberta há 10 dias");
  });
});

describe("as mensagens de WhatsApp", () => {
  it("cobrança: vencimento no dia certo, sem cair no dia anterior pelo fuso", () => {
    const m = marcadoresDaCobranca(contaReceber({ vencimento: "2026-11-01", valor: 150 }), "Loja");
    expect(m.vencimento).toBe("01/11/2026");
    expect(m.cliente).toBe("Cliente");
    expect(m.loja).toBe("Loja");
  });

  it("carro pronto: total da OS pelos itens, e veículo pela marca e modelo", () => {
    const m = marcadoresDoCarroPronto(
      ordem({
        status: "concluida",
        numero: 7,
        itens: [
          { quantidade: 2, preco_unitario: 100, desconto: 10 },
        ] as unknown as OrdemServico["itens"],
      }),
      "Loja",
    );
    expect(m.veiculo).toBe("Fiat Uno");
    expect(m.placa).toBe("ABC1D23");
    expect(m.valor).toMatch(/190,00/);
  });
});

// O cartão de número do Início escreve "contra outubro" (visual novo, #990).
describe("nomeDoMesAnterior", () => {
  it("em novembro é outubro", () => {
    expect(nomeDoMesAnterior("2026-11-14")).toBe("outubro");
  });

  it("em janeiro é dezembro: dá a volta no ano", () => {
    expect(nomeDoMesAnterior("2027-01-03")).toBe("dezembro");
  });

  it("em março é fevereiro, mesmo no dia 31, que fevereiro não tem", () => {
    expect(nomeDoMesAnterior("2026-03-31")).toBe("fevereiro");
  });
});

describe("mesDoPacote (#383)", () => {
  it("é o mês anterior ao de hoje, no formato AAAA-MM", () => {
    expect(mesDoPacote("2026-11-05")).toBe("2026-10");
    expect(mesDoPacote("2026-03-01")).toBe("2026-02");
  });
  it("em janeiro volta pra dezembro do ano anterior", () => {
    expect(mesDoPacote("2027-01-03")).toBe("2026-12");
  });
});

describe("marcadoresDaContabilidade (#383)", () => {
  it("troca contador, loja e mês por extenso", () => {
    expect(marcadoresDaContabilidade("Marta", "Loja Centro", "2026-10")).toEqual({
      contador: "Marta",
      loja: "Loja Centro",
      mes: "outubro de 2026",
    });
  });
});

// Os botões da Central abrem o item exato (#856): o formato do pedido que vai
// no `state` da navegação, e o que a tela de destino faz com ele.

describe("o pedido da Central pra tela de destino (#856)", () => {
  it("lê só o pedido bem formado; o resto (nada, outro formato) é null", () => {
    expect(lerPedidoReceberConta({ receberContaId: "c1" })).toEqual({ receberContaId: "c1" });
    expect(lerPedidoReceberConta(null)).toBeNull();
    expect(lerPedidoReceberConta({ receberContaId: 3 })).toBeNull();
    expect(lerPedidoReceberConta({ pagarContaId: "c1" })).toBeNull();
    expect(lerPedidoPagarConta({ pagarContaId: "c2" })).toEqual({ pagarContaId: "c2" });
    expect(lerPedidoPagarConta({ pagarContaId: "" })).toBeNull();
    expect(lerPedidoFecharCaixa({ fecharCaixaDia: "2026-12-01" })).toEqual({ fecharCaixaDia: "2026-12-01" });
    expect(lerPedidoFecharCaixa({ fecharCaixaDia: "2026-12-01T03:00:00Z" })).toBeNull();
    expect(lerPedidoVerNota({ verNotaId: "n1", tipoDaNota: "nfse" })).toEqual({ verNotaId: "n1", tipoDaNota: "nfse" });
    expect(lerPedidoVerNota({ verNotaId: "n1", tipoDaNota: "nfx" })).toBeNull();
  });

  it("conta: abre a pendente; já quitada ou sumida vira aviso", () => {
    const contas = [
      { id: "a", status: "pendente" },
      { id: "b", status: "recebido" },
    ];
    expect(contaDoPedido(contas, "a", "recebida")).toEqual({ abrir: contas[0] });
    expect(contaDoPedido(contas, "b", "recebida")).toEqual({ aviso: "Essa conta já foi recebida." });
    expect(contaDoPedido([{ id: "p", status: "paga" }], "p", "paga")).toEqual({ aviso: "Essa conta já foi paga." });
    expect(contaDoPedido(contas, "z", "recebida")).toEqual({
      aviso: "Não achei essa conta: ela pode ter sido excluída.",
    });
  });

  it("caixa: abre o dia sem fechamento; o dia já fechado vira aviso", () => {
    expect(fechamentoDoPedido([], "2026-12-01", "2026-12-02")).toEqual({ abrir: "2026-12-01" });
    expect(fechamentoDoPedido([{ data: "2026-12-01" }], "2026-12-01", "2026-12-02")).toEqual({
      aviso: "O caixa de 01/12/2026 já foi fechado.",
    });
    // Um dia que ainda não chegou não se fecha (a janela também recusa).
    expect(fechamentoDoPedido([], "2026-12-03", "2026-12-02")).toEqual({
      aviso: "Não dá pra fechar um dia que ainda não chegou.",
    });
  });

  it("nota: abre a que existe; a sumida vira aviso", () => {
    const notas = [{ id: "n1" }];
    expect(notaDoPedido(notas, "n1")).toEqual({ abrir: notas[0] });
    expect(notaDoPedido(notas, "n9")).toEqual({ aviso: "Não achei essa nota: ela pode ter sido excluída." });
  });
});

describe("o cartão 'O que comprar esta semana' (#1103)", () => {
  const completa = (dados: DadosDaCompra) =>
    montarSugestaoCompra({ ...dados, hoje: HOJE }).filter((l) => l.quantidadeSugerida > 0);

  it("mostra no máximo 5 peças, na ordem da #1102, e conta o 'e mais N'", () => {
    expect(MAXIMO_DE_ITENS_DO_CARTAO_DE_COMPRA).toBe(5);
    const dados = seteAbaixoDoMinimo();
    const cartao = montarCartaoDeCompra(dados, HOJE);
    const naOrdemDaLista = completa(dados).map((l) => l.peca_id);

    expect(naOrdemDaLista).toHaveLength(7);
    expect(cartao.itens.map((i) => i.peca_id)).toEqual(naOrdemDaLista.slice(0, 5));
    expect(cartao.maisN).toBe(2);
    expect(cartao.idsDaLista).toEqual(naOrdemDaLista);
  });

  it("cada item traz o saldo, a quantidade a comprar e a unidade", () => {
    const cartao = montarCartaoDeCompra(seteAbaixoDoMinimo(), HOJE);
    const a = cartao.itens.find((i) => i.peca_id === "a");
    expect(a).toMatchObject({ descricao: "Peça a", unidade: "UN", saldo: 1, comprar: 9 });
  });

  it("a linha 'comprar 0' (o que já foi pedido cobre) fica fora do cartão", () => {
    const dados = dadosDeCompra({
      pecas: [pecaS({ id: "coberta", estoque_minimo: 4 }), pecaS({ id: "falta", descricao: "Falta", estoque_minimo: 4 })],
      saldos: new Map([["coberta", 1], ["falta", 1]]),
      pedidos: [{ status: "pendente", itens: [{ peca_id: "coberta", quantidade_pedida: 20, quantidade_recebida: 0 }] }],
    });
    const naLista = montarSugestaoCompra({ ...dados, hoje: HOJE });
    expect(naLista.find((l) => l.peca_id === "coberta")?.quantidadeSugerida).toBe(0);

    const cartao = montarCartaoDeCompra(dados, HOJE);
    expect(cartao.itens.map((i) => i.peca_id)).toEqual(["falta"]);
    expect(cartao.idsDaLista).toEqual(["falta"]);
  });

  it("\"não repor\" desta loja (#1111) tira a peça do cartão, e o resto segue na ordem", () => {
    const dados = seteAbaixoDoMinimo();
    const semAjuste = montarCartaoDeCompra(dados, HOJE);
    expect(semAjuste.idsDaLista).toContain("a");
    const cartao = montarCartaoDeCompra(
      { ...dados, ajustes: new Map([["a", { multiplo: null, nao_repor: true, maximo: null, minimo: null }]]) },
      HOJE,
    );
    expect(cartao.idsDaLista).not.toContain("a");
    expect(cartao.idsDaLista).toEqual(semAjuste.idsDaLista.filter((id) => id !== "a"));
    expect(cartao.itens.map((i) => i.peca_id)).not.toContain("a");
  });

  it("as linhas 'Estoque baixo' não existem mais: um cartão só, na mesma posição", () => {
    expect(ORDEM_DAS_PENDENCIAS).not.toContain("estoque_baixo");
    const lista = montarCentralDoDia(
      { ...vazia(HOJE), compra: pronta(seteAbaixoDoMinimo()) },
      todos,
    );
    const compras = lista.filter((p) => p.tipo === "o_que_comprar");
    expect(compras).toHaveLength(1);
    expect(compras[0].titulo).toBe(TITULO_DO_CARTAO_DE_COMPRA);
    expect(TITULO_DO_CARTAO_DE_COMPRA).toBe("O que comprar esta semana");
    expect(lista.some((p) => p.titulo.startsWith("Estoque baixo"))).toBe(false);
  });

  it("sem o módulo Estoque, o cartão não aparece (em nenhum estado)", () => {
    const estados: EstadoDaCompra[] = [
      pronta(seteAbaixoDoMinimo()),
      { estado: "carregando" },
      { estado: "erro", mensagem: "caiu" },
    ];
    for (const compra of estados) {
      expect(montarCentralDoDia({ ...vazia(HOJE), compra }, dosOutros)).toEqual([]);
    }
  });

  describe("o 'Visto'", () => {
    const dados = seteAbaixoDoMinimo();
    const todosOsIds = montarCartaoDeCompra(dados, HOJE).idsDaLista;
    const tem = (compra: EstadoDaCompra) =>
      montarCentralDoDia({ ...vazia(HOJE), compra }, todos).some((p) => p.tipo === "o_que_comprar");

    it("esconde o cartão quando todas as peças da lista já foram vistas", () => {
      expect(tem(pronta(dados, todosOsIds))).toBe(false);
    });

    it("peça nova na lista faz o cartão voltar", () => {
      expect(tem(pronta(dados, todosOsIds.slice(1)))).toBe(true);
    });

    it("nunca clicou ou a leitura falhou (null): o cartão aparece", () => {
      expect(tem(pronta(dados, null))).toBe(true);
    });

    it("um 'visto' guardado de outra lista não esconde um cartão vazio nem os estados de espera", () => {
      expect(tem(pronta(dadosDeCompra(), []))).toBe(true);
      expect(tem({ estado: "carregando" })).toBe(true);
      expect(tem({ estado: "erro", mensagem: "x" })).toBe(true);
    });
  });

  describe("zerado", () => {
    it("zerado há N dias: conta do último movimento da peça até hoje, e marca o zerado que vende", () => {
      const dados = dadosDeCompra({
        pecas: [pecaS({ id: "z", descricao: "Zerada", estoque_minimo: 4 })],
        saldos: new Map([["z", 0]]),
        movimentos: [
          saidaDeVenda("z", "2026-10-20", 3),
          saidaDeVenda("z", "2026-11-05", 2),
          saidaDeVenda("z", "2026-11-17", 1),
        ],
      });
      const [item] = montarCartaoDeCompra(dados, HOJE).itens;
      expect(item.saldo).toBe(0);
      expect(item.zeradoHaDias).toBe(3);
      expect(item.zeradoEVendendo).toBe(true);
    });

    it("movimento com dia depois de hoje (relógio adiantado) não conta pro 'zerado há'", () => {
      const dados = dadosDeCompra({
        pecas: [pecaS({ id: "z", estoque_minimo: 4 })],
        saldos: new Map([["z", 0]]),
        movimentos: [saidaDeVenda("z", "2026-11-10", 1), saidaDeVenda("z", "2026-11-25", 1)],
      });
      expect(montarCartaoDeCompra(dados, HOJE).itens[0].zeradoHaDias).toBe(10);
    });

    it("zerado sem nenhum movimento: não inventa os dias; e sem venda não é 'vendendo'", () => {
      const dados = dadosDeCompra({
        pecas: [pecaS({ id: "z", estoque_minimo: 4 })],
        saldos: new Map([["z", 0]]),
      });
      const [item] = montarCartaoDeCompra(dados, HOJE).itens;
      expect(item.zeradoHaDias).toBeNull();
      expect(item.zeradoEVendendo).toBe(false);
    });

    it("com saldo, os dias que dura vêm do ritmo (arredondados pra baixo) e não há 'zerado há'", () => {
      const dados = dadosDeCompra({
        pecas: [pecaS({ id: "v", estoque_minimo: 4 })],
        saldos: new Map([["v", 3]]),
        movimentos: Array.from({ length: 12 }, (_, i) =>
          saidaDeVenda("v", `2026-11-${String(i + 1).padStart(2, "0")}`, 2),
        ),
      });
      const linha = montarSugestaoCompra({ ...dados, hoje: HOJE })[0];
      const [item] = montarCartaoDeCompra(dados, HOJE).itens;
      expect(linha.diasRestantes).not.toBeNull();
      expect(item.diasQueDura).toBe(Math.floor(linha.diasRestantes as number));
      expect(item.zeradoHaDias).toBeNull();
      expect(item.zeradoEVendendo).toBe(false);
    });

    it("sem ritmo (pouco histórico), diasQueDura é nulo", () => {
      const [item] = montarCartaoDeCompra(seteAbaixoDoMinimo(), HOJE).itens;
      expect(item.diasQueDura).toBeNull();
    });
  });

  describe("pouco histórico", () => {
    it("com itens, só avisa quando TODAS as linhas têm pouco histórico", () => {
      expect(montarCartaoDeCompra(seteAbaixoDoMinimo(), HOJE).poucoHistorico).toBe(true);

      const comVenda = seteAbaixoDoMinimo();
      comVenda.movimentos = Array.from({ length: 12 }, (_, i) =>
        saidaDeVenda("a", `2026-11-${String(i + 1).padStart(2, "0")}`, 2),
      );
      expect(montarCartaoDeCompra(comVenda, HOJE).poucoHistorico).toBe(false);
    });

    it("sem itens, avisa quando não há nenhuma saída de consumo nos movimentos", () => {
      expect(montarCartaoDeCompra(dadosDeCompra(), HOJE).poucoHistorico).toBe(true);
      const soEntrada = dadosDeCompra({
        movimentos: [{ peca_id: "x", tipo: "entrada", motivo: "compra", quantidade: 5, criado_em: instante("2026-11-01") }],
      });
      expect(montarCartaoDeCompra(soEntrada, HOJE).poucoHistorico).toBe(true);
    });

    it("sem itens e com venda (ou uso em OS) registrada, 'tudo cobre' é verdade", () => {
      for (const motivo of ["venda", "uso_em_os"] as const) {
        const dados = dadosDeCompra({ movimentos: [saidaDeVenda("x", "2026-11-01", 1, motivo)] });
        const cartao = montarCartaoDeCompra(dados, HOJE);
        expect(cartao.itens).toEqual([]);
        expect(cartao.poucoHistorico).toBe(false);
      }
    });

    it("os textos fixos da issue", () => {
      expect(TEXTO_COMPRA_VAZIA).toBe("Nada pra comprar esta semana. Tudo cobre a próxima entrega.");
      expect(TEXTO_COMPRA_POUCO_HISTORICO).toBe(
        "Ainda tenho pouco histórico de venda; por enquanto uso o estoque mínimo.",
      );
    });
  });

  describe("total estimado", () => {
    it("soma o total de TODAS as linhas da lista (não só dos 5) e conta as sem preço", () => {
      const dados = seteAbaixoDoMinimo();
      // Cotação só pra 'a' (comprar 9) e 'g' (a 7ª: comprar 3); as outras ficam sem preço.
      dados.cotacoes = [
        { peca_id: "a", fornecedor_id: "f1", fornecedor_nome: "F", preco: 10.1, criado_em: "2026-11-01T12:00:00.000Z" },
        { peca_id: "g", fornecedor_id: "f1", fornecedor_nome: "F", preco: 0.2, criado_em: "2026-11-01T12:00:00.000Z" },
      ];
      const linhas = completa(dados);
      const esperado = Math.round(linhas.reduce((s, l) => s + (l.total ?? 0), 0) * 100) / 100;
      const cartao = montarCartaoDeCompra(dados, HOJE);
      expect(esperado).toBeGreaterThan(0);
      expect(cartao.totalEstimado).toBe(esperado);
      expect(cartao.semPreco).toBe(linhas.filter((l) => l.total === null).length);
      expect(cartao.semPreco).toBe(5);
    });

    it("soma em centavos, sem a sobra do ponto flutuante", () => {
      const dados = dadosDeCompra({
        pecas: [pecaS({ id: "a", estoque_minimo: 3 }), pecaS({ id: "b", descricao: "B", estoque_minimo: 3 })],
        saldos: new Map([["a", 0], ["b", 0]]),
        cotacoes: ["a", "b"].map((peca_id) => ({
          peca_id, fornecedor_id: "f", fornecedor_nome: "F", preco: 0.1, criado_em: "2026-11-01T12:00:00.000Z",
        })),
      });
      const linhas = completa(dados);
      expect(linhas.map((l) => l.total)).toEqual([0.3, 0.3]);
      expect(montarCartaoDeCompra(dados, HOJE).totalEstimado).toBe(0.6);
    });
  });

  describe("o total da capa", () => {
    const entrada = (compra: EstadoDaCompra) => ({ ...vazia(HOJE), compra });
    const conta = (compra: EstadoDaCompra) =>
      montarCentralDoDia(entrada(compra), todos).filter(contaComoPendencia).length;

    it("o cartão só conta quando está pronto e com itens", () => {
      expect(conta(pronta(seteAbaixoDoMinimo()))).toBe(1);
      expect(conta(pronta(dadosDeCompra()))).toBe(0);
      expect(conta({ estado: "carregando" })).toBe(0);
      expect(conta({ estado: "erro", mensagem: "x" })).toBe(0);
    });

    it("as outras pendências contam sempre", () => {
      const lista = montarCentralDoDia(
        { ...entrada({ estado: "carregando" }), contasReceber: [contaReceber({})] },
        todos,
      );
      expect(lista.filter(contaComoPendencia).map((p) => p.tipo)).toEqual(["conta_receber_vencida"]);
    });
  });

  describe("os textos", () => {
    const base = { peca_id: "p", descricao: "P", unidade: "UN", saldo: 6, comprar: 3, diasQueDura: 9, zeradoHaDias: null, zeradoEVendendo: false };

    it("'tem N · dura N dias' e a forma no singular", () => {
      expect(textoDoItemDeCompra(base)).toBe("tem 6 · dura 9 dias");
      expect(textoDoItemDeCompra({ ...base, saldo: 1, diasQueDura: 1 })).toBe("tem 1 · dura 1 dia");
      expect(textoDoItemDeCompra({ ...base, saldo: 1.5, diasQueDura: null })).toBe("tem 1,5");
    });

    it("'zerado há N dias' (e no singular)", () => {
      expect(textoDoItemDeCompra({ ...base, saldo: 0, diasQueDura: 0, zeradoHaDias: 3 })).toBe("zerado há 3 dias");
      expect(textoDoItemDeCompra({ ...base, saldo: 0, diasQueDura: 0, zeradoHaDias: 1 })).toBe("zerado há 1 dia");
      expect(textoDoItemDeCompra({ ...base, saldo: 0, diasQueDura: null, zeradoHaDias: null })).toBe("zerado");
    });

    it("a versão pro leitor de tela leva a unidade no saldo", () => {
      expect(textoDoItemDeCompra(base, "UN")).toBe("tem 6 unidades · dura 9 dias");
      expect(textoDoItemDeCompra({ ...base, saldo: 1.5, diasQueDura: null }, "L")).toBe("tem 1,5 litros");
      expect(textoDoItemDeCompra({ ...base, saldo: 0, zeradoHaDias: 3 }, "UN")).toBe("zerado há 3 dias");
    });

    it("o total estimado: valor, e quantas peças ficaram sem preço", () => {
      const cartao = (totalEstimado: number, semPreco: number, quantas: number) => ({
        itens: [], maisN: 0, totalEstimado, semPreco, poucoHistorico: false,
        idsDaLista: Array.from({ length: quantas }, (_, i) => `p${i}`),
      });
      expect(textoDoTotalEstimado(cartao(1234.5, 0, 3))).toMatch(/^total estimado R\$\s1\.234,50$/);
      expect(textoDoTotalEstimado(cartao(10, 2, 5))).toMatch(/^total estimado R\$\s10,00 \(2 sem preço\)$/);
      expect(textoDoTotalEstimado(cartao(10, 1, 5))).toMatch(/\(1 sem preço\)$/);
      expect(textoDoTotalEstimado(cartao(0, 4, 4))).toBe("nenhuma peça com preço pra somar");
    });

    it("quantidade com a unidade, pro leitor de tela", () => {
      expect(quantidadeComUnidade(6, "UN")).toBe("6 unidades");
      expect(quantidadeComUnidade(1, "UN")).toBe("1 unidade");
      expect(quantidadeComUnidade(2, null)).toBe("2 unidades");
      expect(quantidadeComUnidade(2, "")).toBe("2 unidades");
      expect(quantidadeComUnidade(1.5, "L")).toBe("1,5 litros");
    });
  });
});

describe("revisão da #1103", () => {
  it("o leitor de tela ouve a unidade por extenso, não a sigla", () => {
    expect(quantidadeComUnidade(14, "JG")).toBe("14 jogos");
    expect(quantidadeComUnidade(1, "JG")).toBe("1 jogo");
    expect(quantidadeComUnidade(2, "PAR")).toBe("2 pares");
    expect(quantidadeComUnidade(3, "L")).toBe("3 litros");
    expect(quantidadeComUnidade(2, "M2")).toBe("2 metros quadrados");
    expect(quantidadeComUnidade(5, "UN")).toBe("5 unidades");
    expect(quantidadeComUnidade(4, "GALAO")).toBe("4 GALAO");
  });

  it("o que acaba antes de um dia diz 'dura menos de 1 dia', nunca 'dura 0 dias'", () => {
    expect(textoDoItemDeCompra({ saldo: 1, diasQueDura: 0, zeradoHaDias: null })).toBe(
      "tem 1 · dura menos de 1 dia",
    );
  });

  it("o Visto só guarda as peças que ainda estão na lista: a que saiu e voltou é nova", () => {
    expect(podarVistos(["a", "b"], ["a"])).toEqual(["a"]);
    expect(podarVistos(["a", "b"], [])).toBeNull();
    expect(podarVistos(null, ["a"])).toBeNull();
    // segunda: viu [a, b]; terça: comprou tudo (lista vazia); quinta: a voltou.
    const terca = podarVistos(["a", "b"], []);
    const quinta = podarVistos(terca, ["a"]);
    expect(quinta).toBeNull();
  });
});

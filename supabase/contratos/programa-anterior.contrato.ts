// O CONTRATO DO PROGRAMA ANTERIOR (regra permanente: o banco atualiza sem esperar
// computador). Aqui roda o código DE VERDADE de cada versão suportada (o `src/lib`
// da tag dela), pela API (PostgREST), contra um banco com todas as migrations
// deste repositório. Quem roda: `npm run test:contratos`.
//
// Cada `contrato("nome", ...)` é um pedaço do balcão que não pode quebrar. A
// migration cita o nome no cabeçalho (`contrato-do-anterior:`), e o CI confere que
// ele existe. Nome novo entra aqui; nome citado não se apaga.
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";

const api = process.env.CONTRATO_API!;
const banco = process.env.CONTRATO_BANCO!;
const versao = process.env.CONTRATO_VERSAO!;

const mundo = vi.hoisted(() => ({ quem: "" }));

function cracha(sub: string): string {
  const parte = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${parte({ alg: "HS256", typ: "JWT" })}.${parte({ role: "authenticated", sub, iat: agora, exp: agora + 600 })}`;
  return `${corpo}.${createHmac("sha256", process.env.CONTRATO_SEGREDO!).update(corpo).digest("base64url")}`;
}

// O único pedaço trocado do programa: com quem ele fala. O resto é o de verdade.
vi.mock("@/lib/supabase", () => ({
  supabase: createClient("http://contrato.local", "anon", {
    accessToken: async () => cracha(mundo.quem),
    global: {
      fetch: async (entrada: RequestInfo | URL, opcoes?: RequestInit) => {
        const url = String(entrada instanceof Request ? entrada.url : entrada);
        if (url.includes("/storage/v1/")) return Response.json({ Key: "x", Id: "x" });
        return fetch(url.replace("http://contrato.local/rest/v1", api), opcoes);
      },
    },
  }),
  aoMudarARede: () => () => {},
  aoGravarNoBanco: () => () => {},
}));

const LOJA = "c0000000-0000-4000-8000-00000000000a";
const LOJA_VAZIA = "c0000000-0000-4000-8000-00000000000b";
const DONA = "c1000000-0000-4000-8000-000000000001";
const GERENTE = "c1000000-0000-4000-8000-000000000002";
const BALCAO = "c1000000-0000-4000-8000-000000000003";
const ESTOQUE = "c1000000-0000-4000-8000-000000000004";
const RH = "c1000000-0000-4000-8000-000000000005";
const MECANICO = "c1000000-0000-4000-8000-000000000006";
/** Tem Ordens de Serviço, mas não "Preço, desconto e aprovar orçamento". */
const AUXILIAR = "c1000000-0000-4000-8000-000000000007";
const CLIENTE = "c2000000-0000-4000-8000-000000000001";
const CARRO = "c3000000-0000-4000-8000-000000000001";
const OUTRO_CARRO = "c3000000-0000-4000-8000-000000000002";
const PNEU = "c4000000-0000-4000-8000-000000000001";
const ALINHAMENTO = "c5000000-0000-4000-8000-000000000001";
const VENDEDOR = "c6000000-0000-4000-8000-000000000001";

const os = await import("@/lib/ordensServico");
const pecas = await import("@/lib/pecas");
const servicos = await import("@/lib/servicos");
const caixa = await import("@/lib/caixa");
const lojas = await import("@/lib/lojas");
const notas = await import("@/lib/notasFiscais");
const configuracoes = await import("@/lib/configuracoes");
const comissoes = await import("@/lib/comissoesFechamentos");
const operador = await import("@/types/operador");
const { mensagemDeErro } = await import("@/lib/errors");
const { pecaVista } = await import("@/schemas/juntarPecas");
const { hojeLocal } = await import("@/lib/datas");

const contrato = it;
const como = (quem: string) => void (mundo.quem = quem);
/** A ficha como o formulário manda de volta: tudo, menos o que é do banco. */
function semId<T extends { id: string; criado_em: string }>(linha: T): Omit<T, "id" | "criado_em"> {
  const ficha: Partial<T> = { ...linha };
  delete ficha.id;
  delete ficha.criado_em;
  return ficha as Omit<T, "id" | "criado_em">;
}
/** Lê (ou arruma) o banco com os direitos do dono dele: o que a tela não veria. */
const noBanco = (sql: string) =>
  execFileSync("psql", [banco, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-Atc", sql], { encoding: "utf8" }).trim();

/** A versão deste programa já tem o campo do motivo do desconto (0.9.69 em diante)? */
const temMotivo = !["0.9.68"].includes(versao);
/** Já lê o custo no lugar novo, e confirma a alíquota pela função do banco (0.9.70 em diante)? */
const leCustoNoLugarNovo = !["0.9.68", "0.9.69"].includes(versao);
/**
 * A ficha como a TELA desta versão grava. Da 0.9.70 em diante, custo vazio é pedido de
 * apagar, e quem não vê o custo não manda o campo; antes, ele ia vazio e o banco guardava.
 */
function daTela<T extends object>(ficha: T, campo: keyof T, veCusto: boolean): T {
  return leCustoNoLugarNovo ? (operador.semMexerNoCustoEscondido(ficha, campo, veCusto) as T) : ficha;
}

type Item = Parameters<typeof os.adicionarItensOrdem>[1][number];
const servico = (mais: Partial<Item> = {}): Item =>
  ({ tipo: "servico", peca_id: null, servico_id: ALINHAMENTO, tecnico_id: null, descricao: "Alinhamento", quantidade: 1, preco_unitario: 80, desconto: 0, ...mais }) as Item;
const pneu = (mais: Partial<Item> = {}): Item =>
  ({ tipo: "peca", peca_id: PNEU, servico_id: null, tecnico_id: null, descricao: "Pneu Exemplo", quantidade: 1, preco_unitario: 100, desconto: 0, ...mais }) as Item;
const avulsa = (mais: Partial<Item> = {}): Item =>
  ({ tipo: "peca", peca_id: null, servico_id: null, tecnico_id: null, descricao: "Avulsa", quantidade: 1, preco_unitario: 50, desconto: 0, custo_unitario: 20, ...mais }) as Item;
/** O desconto como ESTA versão manda: com o motivo, se ela tem o campo. */
const comDesconto = (valor: number) => ({ desconto: valor, ...(temMotivo ? { desconto_motivo: "cliente antigo" } : {}) }) as Partial<Item>;

const cabecalho = { cliente_id: CLIENTE, veiculo_id: CARRO, km_entrada: 1000, descricao_problema: "Barulho", vendedor_id: VENDEDOR, origem: null, origem_detalhe: null };
const novaOs = (itens: Item[], quem = BALCAO) => (como(quem), os.criarOrdem(cabecalho, itens, quem, LOJA));
const itensDe = async (id: string) => (await os.listarOrdens(LOJA)).find((o) => o.id === id)!.itens!;
const pix = (valor: number) => [{ formaPagamento: "pix", valor }] as Parameters<typeof os.faturarOrdem>[1];
async function faturada(itens: Item[], total: number) {
  const o = await novaOs(itens);
  await os.concluirOrdem(o.id, BALCAO);
  await os.faturarOrdem({ ...o, status: "concluida" }, pix(total), 1, null, BALCAO, total);
  return o;
}

function conferirDesconto(ordemId: string, valor: number) {
  const [desconto, motivo, autor] = noBanco(
    `select desconto, coalesce(desconto_motivo, '-'), desconto_por from ordens_servico_itens where ordem_servico_id = '${ordemId}' and desconto > 0`,
  ).split("|");
  expect(Number(desconto)).toBe(valor);
  expect(autor).toBe(BALCAO);
  const pendencia = noBanco(`select operador_id, operador_nome, desconto from descontos_sem_motivo where ordem_servico_id = '${ordemId}' and resolvido_em is null`);
  if (temMotivo) {
    expect(motivo).toBe("cliente antigo");
    expect(pendencia).toBe("");
  } else {
    expect(motivo).toBe("-");
    expect(pendencia).toBe(`${BALCAO}|Operadora Exemplo|${valor.toFixed(2)}`);
  }
}

// --- O balcão ---------------------------------------------------------------

contrato("os-nova", async () => {
  const saldo = () => Number(noBanco(`select coalesce(sum(quantidade), 0) from estoque_movimentos where peca_id = '${PNEU}' and tipo = 'saida'`));
  const antes = saldo();
  const o = await novaOs([servico(), pneu({ quantidade: 2 }), avulsa()], MECANICO);
  expect(o.numero).toBeGreaterThan(0);
  expect(await itensDe(o.id)).toHaveLength(3);
  expect(saldo() - antes).toBe(2);
});

contrato("desconto-na-os-nova", async () => {
  const o = await novaOs([servico(comDesconto(8)), pneu()]);
  conferirDesconto(o.id, 8);
});

contrato("desconto-em-item-novo", async () => {
  const o = await novaOs([pneu()]);
  await os.adicionarItensOrdem(o.id, [servico(comDesconto(5))], BALCAO);
  conferirDesconto(o.id, 5);
});

contrato("desconto-ao-editar", async () => {
  const o = await novaOs([servico()]);
  const [item] = await itensDe(o.id);
  await os.editarItemOrdem(item, servico(comDesconto(7)), BALCAO);
  conferirDesconto(o.id, 7);
  // Um motivo que outro computador pôs não se perde quando este edita o preço.
  noBanco(`update ordens_servico_itens set desconto_motivo = 'cliente antigo' where id = '${item.id}'`);
  await os.editarItemOrdem(item, servico({ preco_unitario: 90, ...comDesconto(7) }), BALCAO);
  expect(noBanco(`select preco_unitario, desconto_motivo from ordens_servico_itens where id = '${item.id}'`)).toBe("90.00|cliente antigo");
});

contrato("desconto-em-branco-recusa", async () => {
  if (!temMotivo) return; // esta versão não tem o campo
  const o = await novaOs([pneu()]);
  await expect(os.adicionarItensOrdem(o.id, [servico({ desconto: 5, desconto_motivo: "" })], BALCAO)).rejects.toMatchObject({ code: "SKDES" });
  expect(noBanco(`select count(*) from descontos_sem_motivo where ordem_servico_id = '${o.id}'`)).toBe("0");
});

contrato("desconto-no-balcao", async () => {
  como(BALCAO);
  const { ordem } = await os.registrarVendaBalcao(
    { cliente_id: CLIENTE, vendedor_id: null },
    [pneu(comDesconto(10))],
    { pagamentos: pix(90), parcelas: 1, previsaoRecebimento: null },
    BALCAO,
    LOJA,
  );
  conferirDesconto(ordem.id, 10);
  expect(noBanco(`select o.status, c.valor from ordens_servico o join caixa_movimentos c on c.ordem_servico_id = o.id where o.id = '${ordem.id}'`)).toBe("faturada|90.00");
});

contrato("venda-de-balcao", async () => {
  como(BALCAO);
  const orcamento = await os.criarOrcamentoBalcao({ cliente_id: CLIENTE, vendedor_id: null }, [pneu()], "2030-01-01", BALCAO, LOJA);
  const completo = (await os.listarOrcamentos(LOJA)).find((o) => o.id === orcamento.id)!;
  const { ordem } = await os.virarVendaDoOrcamento(completo, { cliente_id: CLIENTE, vendedor_id: null }, { pagamentos: pix(100), parcelas: 1, previsaoRecebimento: null }, BALCAO);
  expect(noBanco(`select status from ordens_servico where id = '${ordem.id}'`)).toBe("faturada");
});

contrato("orcamento-aprovado", async () => {
  como(MECANICO);
  const o = await os.criarOrcamento(cabecalho, [servico(), avulsa()], "2030-01-01", MECANICO, LOJA);
  expect((await os.aprovarOrcamento(o, "Cliente Exemplo", MECANICO)).status).toBe("em_andamento");
  const recusado = await os.criarOrcamento(cabecalho, [servico()], "2030-01-01", MECANICO, LOJA);
  await os.recusarOrcamento(recusado.id, "preco" as never, MECANICO);
  await os.reabrirOrcamento(recusado, "Motivo da recusa: preço. Voltou.", "2030-02-01", MECANICO);
  expect(noBanco(`select status from ordens_servico where id = '${recusado.id}'`)).toBe("orcamento");
});

contrato("sem-permissao-comercial", async () => {
  const frase = /Preço, desconto e aprovar orçamento/;
  const erroDe = (feito: Promise<unknown>) => feito.then(() => "passou", mensagemDeErro);
  // Pelo preço do cadastro, o balcão continua: abre a OS, muda a quantidade e encerra.
  const o = await novaOs([pneu()], AUXILIAR);
  const [item] = await itensDe(o.id);
  await os.editarItemOrdem(item, pneu({ quantidade: 2 }), AUXILIAR);
  // Outro preço e desconto: recusa com a frase, e nada muda.
  expect(await erroDe(os.adicionarItensOrdem(o.id, [pneu({ preco_unitario: 90 })], AUXILIAR))).toMatch(frase);
  expect(await erroDe(os.editarItemOrdem(item, pneu({ quantidade: 2, ...comDesconto(5) }), AUXILIAR))).toMatch(frase);
  expect(noBanco(`select quantidade::int, preco_unitario, desconto from ordens_servico_itens where ordem_servico_id = '${o.id}'`)).toBe("2|100.00|0.00");
  await os.concluirOrdem(o.id, AUXILIAR);
  // Item com o desconto de outra pessoa: aumentar passa; diminuir recusa com a frase, e o resto da OS segue.
  const outra = await novaOs([pneu({ quantidade: 2 })]);
  noBanco(`update ordens_servico_itens set desconto = 10, desconto_motivo = 'cliente antigo' where ordem_servico_id = '${outra.id}'`);
  como(AUXILIAR);
  const [descontado] = await itensDe(outra.id);
  await os.editarItemOrdem(descontado, pneu({ quantidade: 3, ...comDesconto(10) }), AUXILIAR);
  expect(await erroDe(os.editarItemOrdem(descontado, pneu({ quantidade: 1, ...comDesconto(10) }), AUXILIAR))).toMatch(/Preço, desconto e aprovar orçamento.*diminuir a quantidade/);
  expect(noBanco(`select quantidade::int, preco_unitario, desconto from ordens_servico_itens where id = '${descontado.id}'`)).toBe("3|100.00|10.00");
  await os.adicionarItensOrdem(outra.id, [pneu()], AUXILIAR);
  await os.concluirOrdem(outra.id, AUXILIAR);
  expect(noBanco(`select status from ordens_servico where id = '${outra.id}'`)).toBe("concluida");

  const orcamento = await os.criarOrcamento(cabecalho, [pneu()], "2030-01-01", AUXILIAR, LOJA);
  const status = () => noBanco(`select status from ordens_servico where id = '${orcamento.id}'`);
  expect(await erroDe(os.aprovarOrcamento(orcamento, "Cliente Exemplo", AUXILIAR))).toMatch(frase);
  // Esta versão recusa gravando direto na tabela: a frase é a geral, também em português.
  expect(await erroDe(os.recusarOrcamento(orcamento.id, "preco" as never, AUXILIAR))).toMatch(/permissão/i);
  expect(status()).toBe("orcamento");
  como(BALCAO);
  await os.recusarOrcamento(orcamento.id, "preco" as never, BALCAO);
  como(AUXILIAR);
  expect(await erroDe(os.reabrirOrcamento(orcamento, "Voltou.", "2030-02-01", AUXILIAR))).toMatch(frase);
  expect(status()).toBe("recusado");
});

contrato("desfazer-orcamento", async () => {
  como(MECANICO);
  // O item com valor negativo é recusado, e o programa apaga o orçamento que criou.
  const antes = noBanco("select count(*) from ordens_servico");
  await expect(os.criarOrcamento(cabecalho, [servico({ preco_unitario: -1 })], "2030-01-01", MECANICO, LOJA)).rejects.toBeTruthy();
  expect(noBanco("select count(*) from ordens_servico")).toBe(antes);
});

contrato("encerrar-os", async () => {
  const o = await novaOs([servico()], MECANICO);
  await os.atualizarOrdem(o.id, { ...cabecalho, km_entrada: 1200 }, MECANICO);
  await os.concluirOrdem(o.id, MECANICO);
  expect(noBanco(`select status, km_entrada from ordens_servico where id = '${o.id}'`)).toBe("concluida|1200");
  // Peça avulsa sem preço: recusa com frase, nada muda, e pôr o preço resolve.
  const semPreco = await novaOs([avulsa({ preco_unitario: 0 })], MECANICO);
  const erro = await os.concluirOrdem(semPreco.id, MECANICO).catch((e: unknown) => e);
  expect(mensagemDeErro(erro)).toMatch(/^Esta OS não pode ser encerrada/);
  const [item] = await itensDe(semPreco.id);
  await os.editarItemOrdem(item, avulsa(), MECANICO);
  await os.concluirOrdem(semPreco.id, MECANICO);
});

contrato("liberar-item-zerado", async () => {
  const o = await novaOs([servico({ preco_unitario: 0 })], GERENTE);
  await expect(os.concluirOrdem(o.id, GERENTE)).rejects.toBeTruthy();
  await os.liberarConferencia(o.id, ["item_zerado"], "cortesia da casa");
  await os.concluirOrdem(o.id, GERENTE);
  expect(noBanco(`select status from ordens_servico where id = '${o.id}'`)).toBe("concluida");
});

contrato("faturar-os", async () => {
  const o = await faturada([servico(), pneu()], 180);
  expect(noBanco(`select o.status, c.valor from ordens_servico o join caixa_movimentos c on c.ordem_servico_id = o.id where o.id = '${o.id}'`)).toBe("faturada|180.00");
  // Quem não tem "Faturar e receber" lê o motivo em português, e nada é gravado.
  const outra = await novaOs([servico()], MECANICO);
  await os.concluirOrdem(outra.id, MECANICO);
  const erro = await os.faturarOrdem({ ...outra, status: "concluida" }, pix(80), 1, null, MECANICO, 80).catch((e: unknown) => e);
  expect(erro).toMatchObject({ message: expect.stringContaining("Faturar e receber") });
  expect(noBanco(`select status from ordens_servico where id = '${outra.id}'`)).toBe("concluida");
});

contrato("salvar-faturada", async () => {
  const o = await faturada([servico()], 80);
  await os.atualizarOrdem(o.id, { ...cabecalho, descricao_problema: "Anotação depois" }, BALCAO);
  expect(noBanco(`select descricao_problema from ordens_servico where id = '${o.id}'`)).toBe("Anotação depois");
  const erro = await os.atualizarOrdem(o.id, { ...cabecalho, veiculo_id: OUTRO_CARRO }, BALCAO).catch((e: unknown) => e);
  expect(mensagemDeErro(erro)).toBe("Esta OS já foi faturada e não dá mais pra mudar: veículo. Atualize a lista.");
});

contrato("cadastrar-peca-em-faturada", async () => {
  const o = await faturada([avulsa()], 50);
  const [item] = await itensDe(o.id);
  const id = await pecas.cadastrarPecaRapida({ descricao: "Avulsa cadastrada", ncm: "40111000", ativo: true } as never);
  expect(await os.cadastrarPecaDoItem(item.id, id, BALCAO)).toBe(true);
});

contrato("custo-da-avulsa-vai-pro-cadastro", async () => {
  // Nem o gerente vê o custo nesta versão: a ficha nasce sem ele, e o banco leva.
  for (const quem of [BALCAO, GERENTE]) {
    const o = await novaOs([avulsa({ custo_unitario: 40 })], quem);
    const [item] = await itensDe(o.id);
    const id = await pecas.cadastrarPecaRapida({ descricao: "Avulsa cadastrada", preco_custo: item.custo_unitario ?? null, ativo: true } as never);
    await os.cadastrarPecaDoItem(item.id, id, quem);
    como(GERENTE);
    expect((await caixa.buscarCustoDasOrdens([o.id])).get(o.id)).toEqual({ custo: 40, completo: true });
  }
});

contrato("desconto-maior-com-motivo-velho", async () => {
  const o = await novaOs([servico()]);
  const [item] = await itensDe(o.id);
  noBanco(`update ordens_servico_itens set desconto = 2, desconto_motivo = 'troco' where id = '${item.id}'`);
  await os.editarItemOrdem(item, servico(comDesconto(50)), BALCAO);
  const pendencia = noBanco(`select operador_id, desconto from descontos_sem_motivo where item_id = '${item.id}' and resolvido_em is null`);
  expect(pendencia).toBe(temMotivo ? "" : `${BALCAO}|50.00`);
});

// --- O custo ----------------------------------------------------------------

contrato("custo-das-ordens-sem-erro", async () => {
  const o = await novaOs([servico(), pneu(), avulsa()]);
  como(BALCAO); // não vê o custo: zero e incompleto, sem erro
  expect((await caixa.buscarCustoDasOrdens([o.id])).get(o.id)).toEqual({ custo: 0, completo: false });
  como(GERENTE); // vê: 12 do serviço + 60 do pneu + 20 da avulsa
  expect((await caixa.buscarCustoDasOrdens([o.id])).get(o.id)).toEqual({ custo: 92, completo: true });
});

contrato("custo-digitado-nao-se-perde", async () => {
  const o = await novaOs([avulsa({ custo_unitario: 20 })]);
  const guardado = () => noBanco(`select c.custo_unitario from ordens_servico_itens_custos c join ordens_servico_itens i on i.id = c.item_id where i.ordem_servico_id = '${o.id}'`);
  const [item] = await itensDe(o.id);
  expect(item.custo_unitario ?? null).toBeNull(); // o balcão não vê
  await os.editarItemOrdem(item, avulsa({ custo_unitario: null, preco_unitario: 55 }), BALCAO);
  como(GERENTE);
  await os.editarItemOrdem(item, avulsa({ custo_unitario: null, preco_unitario: 56 }), GERENTE);
  expect(guardado()).toBe("20.00");
});

contrato("comissoes-janela", async () => {
  const o = await faturada([avulsa()], 50);
  como(RH);
  const linha = (await os.listarOrdensParaComissoes(LOJA)).find((x) => x.id === o.id)!;
  expect(Number(linha.itens![0].custo_unitario)).toBe(20);
});

contrato("estoque-le-e-grava", async () => {
  for (const quem of [ESTOQUE, GERENTE]) {
    como(quem);
    const lida = (await pecas.listarPecas()).find((p) => p.id === PNEU)!;
    expect(lida.descricao).toMatch(/^Pneu Exemplo/);
    // Não vaza pra quem não vê, e não derruba a tela. Quem vê lê o de verdade, se a versão sabe onde.
    const veCusto = leCustoNoLugarNovo && quem === GERENTE;
    expect(lida.preco_custo).toBe(veCusto ? 60 : null);
    // Salvar a ficha sem mexer no custo: o guardado fica.
    const ficha = daTela(semId(lida), "preco_custo", veCusto);
    await pecas.atualizarPeca(PNEU, { ...ficha, descricao: "Pneu Exemplo 2" });
    expect(noBanco(`select preco_custo from pecas_custos where peca_id = '${PNEU}'`)).toBe("60.00");
  }
  como(MECANICO);
  expect((await pecas.listarPecasJanela()).find((p) => p.id === PNEU)!.sem_custo).toBe(false);
});

contrato("servicos-le-e-grava", async () => {
  como(ESTOQUE);
  const lido = (await servicos.listarServicos()).find((s) => s.id === ALINHAMENTO)!;
  expect(lido.custo).toBeNull();
  const ficha = semId(lido);
  await servicos.atualizarServico(ALINHAMENTO, { ...daTela(ficha, "custo", false), preco_padrao: 85 });
  expect(noBanco(`select custo from servicos_custos where servico_id = '${ALINHAMENTO}'`)).toBe("12.00");
  await servicos.criarServico({ ...ficha, descricao: "Rodízio Exemplo", custo: 9 });
  expect(noBanco("select c.custo from servicos_custos c join servicos s on s.id = c.servico_id where s.descricao = 'Rodízio Exemplo'")).toBe("9.00");
});

contrato("peca-da-nota", async () => {
  como(ESTOQUE);
  const criada = await pecas.criarPeca({ descricao: "Da nota", preco_custo: 44, ativo: true } as never);
  expect(noBanco(`select preco_custo from pecas_custos where peca_id = '${criada.id}'`)).toBe("44.00");
  const rapida = await pecas.cadastrarPecaRapida({ descricao: "Do XML", preco_custo: 55, ativo: true } as never);
  expect(noBanco(`select preco_custo from pecas_custos where peca_id = '${rapida}'`)).toBe("55.00");
});

contrato("juntar-pecas", async () => {
  // A que fica não tem custo; a que sai tem. O programa não vê nenhum dos dois.
  const [fica, sai] = [randomUUID(), randomUUID()];
  noBanco(`insert into pecas (id, descricao, preco_custo) values ('${fica}', 'Repetida A', null), ('${sai}', 'Repetida B', 33)`);
  como(GERENTE);
  const lidas = await pecas.buscarPecasPorIds([fica, sai]);
  const lado = async (id: string) => ({ ...(await pecas.resumoPecaParaJuntar(id)), peca: pecaVista(lidas.find((p) => p.id === id)!) });
  await pecas.juntarPecas(fica, sai, ["descricao"], { fica: await lado(fica), sai: await lado(sai) });
  expect(noBanco(`select p.descricao, c.preco_custo from pecas p join pecas_custos c on c.peca_id = p.id where p.id in ('${fica}', '${sai}')`)).toBe("Repetida B|33.00");
});

contrato("comissao-nao-grava-errada", async () => {
  const o = await faturada([pneu()], 100);
  como(RH);
  const pagamento = (ordemId: string, dia: string) => ({
    loja_id: LOJA, funcionario_id: VENDEDOR, funcionario_nome: "Vendedor Exemplo", periodo_inicio: dia, periodo_fim: dia,
    percentual: 10, valor_calculado: 10, valor_pago: 10, data_pagamento: dia, observacao: null,
    snapshot: [{ ordemId, numero: 1, papel: "vendedor" as const, comissao: 10 }],
  });
  const erro = await comissoes.registrarComissaoPaga(pagamento(o.id, "2026-01-01")).catch((e: unknown) => e);
  expect(mensagemDeErro(erro)).toMatch(/não enxerga mais o custo das peças e dos serviços/);
  // Sem peça nem serviço com custo no cadastro a conta está certa, e grava.
  const semCusto = await faturada([avulsa()], 50);
  como(RH);
  await comissoes.registrarComissaoPaga(pagamento(semCusto.id, "2026-01-02"));
  // O programa tira da conta a OS só de serviço sem custo, e ela nem vai no retrato:
  // o pagamento sairia MENOR. O banco olha as OS do período, e não só o retrato.
  await faturada([servico()], 80);
  como(RH);
  await expect(comissoes.registrarComissaoPaga(pagamento(semCusto.id, hojeLocal()))).rejects.toMatchObject({ hint: "comissao_sem_custo" });
});

// --- Notas, lojas e operadores ------------------------------------------------

contrato("nota-gravada-por-quem-tem-os", async () => {
  const o = await faturada([servico()], 80);
  como(BALCAO);
  await notas.enviarArquivo({ tipo: "nfse", competencia: `${hojeLocal().slice(0, 7)}-01`, arquivo: new File(["<x/>"], "n.xml"), ordemServicoId: o.id, operadorId: BALCAO, lojaId: LOJA });
  expect(noBanco(`select count(*) from notas_fiscais_arquivos where ordem_servico_id = '${o.id}'`)).toBe("1");
});

contrato("aliquota-recusa-com-erro", async () => {
  const mes = `${hojeLocal().slice(0, 7)}-01`;
  const confirmada = () => noBanco(`select competencia_aliquota_confirmada from configuracoes_fiscais_loja where loja_id = '${LOJA}'`);
  como(BALCAO);
  if (leCustoNoLugarNovo) {
    // Confirma pela função do banco, que grava só isso.
    await configuracoes.confirmarAliquotaCompetencia(LOJA, mes);
    expect(confirmada()).toBe(mes);
    noBanco(`update configuracoes_fiscais_loja set competencia_aliquota_confirmada = null where loja_id = '${LOJA}'`);
  } else {
    // Erro que a emissão engole (a nota já saiu), nunca silêncio.
    await expect(configuracoes.confirmarAliquotaCompetencia(LOJA, mes)).rejects.toMatchObject({ code: "42501" });
    expect(confirmada()).not.toBe(mes);
  }
  como(GERENTE);
  await configuracoes.confirmarAliquotaCompetencia(LOJA, mes);
  expect(confirmada()).toBe(mes);
});

contrato("so-consulta-ve-e-nao-grava", async () => {
  // Nesta versão os botões continuam ligados: a recusa do banco tem que chegar em português.
  // Sem ler o Estoque direto: a contraprova da 0120 quebra essa leitura, e só ela deve reprovar lá.
  const consulta = randomUUID();
  const o = await novaOs([servico()], MECANICO);
  noBanco(`insert into auth.users (id) values ('${consulta}');
    insert into operadores (id, usuario, nome, admin, dono, permissoes, permissoes_finas, ativo) values
      ('${consulta}', 'ct_consulta', 'Consulta Exemplo', false, false, array['painel','ordens_servico','estoque'], array['so_consulta'], true);
    insert into operador_lojas (operador_id, loja_id) values ('${consulta}', '${LOJA}')`);
  como(consulta);
  expect(await itensDe(o.id)).toHaveLength(1);

  const antes = noBanco("select (select count(*) from ordens_servico), (select count(*) from pecas)");
  const frase = 'Seu usuário é "Só consulta": pode ver, mas não grava.';
  const recusa = (acao: Promise<unknown>) => acao.then(() => "gravou", (e: unknown) => mensagemDeErro(e));
  expect(await recusa(novaOs([servico()], consulta))).toBe(frase);
  expect(await recusa(os.atualizarOrdem(o.id, { ...cabecalho, km_entrada: 9999 }, consulta))).toBe(frase);
  expect(await recusa(pecas.cadastrarPecaRapida({ descricao: "Não entra", ativo: true } as never))).toBe(frase);
  expect(noBanco("select (select count(*) from ordens_servico), (select count(*) from pecas)")).toBe(antes);
  expect(noBanco(`select km_entrada from ordens_servico where id = '${o.id}'`)).toBe("1000");

  // Tirou a chave: volta a gravar na hora.
  noBanco(`update operadores set permissoes_finas = '{}' where id = '${consulta}'`);
  await os.atualizarOrdem(o.id, { ...cabecalho, km_entrada: 1001 }, consulta);
  expect(noBanco(`select km_entrada from ordens_servico where id = '${o.id}'`)).toBe("1001");
});

contrato("vinculo-do-balconista", async () => {
  noBanco(`insert into operador_lojas (operador_id, loja_id) values ('${MECANICO}', '${LOJA_VAZIA}')`);
  como(GERENTE);
  await lojas.definirLojasDoOperador(MECANICO, [LOJA]);
  await expect(lojas.definirLojasDoOperador(DONA, [LOJA])).rejects.toThrow(/não pode tirar|Não deu pra tirar este operador da loja/);
  expect(noBanco(`select count(*) from operador_lojas where operador_id = '${DONA}'`)).toBe("2"); // recusou de verdade
  expect(noBanco(`select count(*) from operador_lojas where loja_id = '${LOJA_VAZIA}'`)).toBe("2");
});

contrato("excluir-loja-recusa-antes-de-apagar", async () => {
  const resta = () => noBanco(`select (select count(*) from depositos where loja_id = '${LOJA_VAZIA}'), (select count(*) from configuracoes_garantia where loja_id = '${LOJA_VAZIA}')`);
  como(GERENTE);
  const erro = await lojas.excluirLoja(LOJA_VAZIA).catch((e: unknown) => e);
  expect(erro).toMatchObject({ message: expect.stringContaining("Só o dono da empresa exclui uma loja") });
  expect(resta()).toBe("1|1");
  como(DONA);
  await lojas.excluirLoja(LOJA_VAZIA);
  expect(noBanco(`select count(*) from lojas where id = '${LOJA_VAZIA}'`)).toBe("0");
});

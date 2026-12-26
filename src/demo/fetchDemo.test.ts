import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { ENDERECO_DEMO, fetchDemo } from "./fetchDemo";
import { paraValoresFormulario, pecaFormSchema } from "../schemas/peca";
import { lerResumo } from "../schemas/juntarPecas";
import type { Peca } from "../types/peca";

// O modo demonstração não pode falar com rede nenhuma. Aqui o `fetch` de
// verdade é trocado por um que reprova o teste se for chamado: tudo que vai
// pro endereço de demonstração tem de ser respondido da memória.
const fetchDeVerdade = vi.fn(async (): Promise<Response> => {
  throw new Error("saiu pra rede");
});

beforeEach(() => {
  vi.stubGlobal("fetch", fetchDeVerdade);
  fetchDeVerdade.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

const novoCliente = () =>
  createClient(ENDERECO_DEMO, "demo", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchDemo },
  });

describe("fetch de demonstração", () => {
  it("o login aceita qualquer usuário", async () => {
    const { data, error } = await novoCliente().auth.signInWithPassword({ email: "x@y.z", password: "qualquer" });
    expect(error).toBeNull();
    expect(data.session?.access_token).toBeTruthy();
    expect(fetchDeVerdade).not.toHaveBeenCalled();
  });

  it("o filtro ilike casa por trecho, sem diferenciar maiúscula (#1020: nota já importada)", async () => {
    const cliente = novoCliente();
    const nenhum = await cliente
      .from("pedidos_compra")
      .select("numero")
      .ilike("observacao", "%chave 99999999999999999999999999999999999999999999%");
    expect(nenhum.error).toBeNull();
    expect(nenhum.data).toEqual([]);

    const { data: todos } = await cliente.from("clientes").select("nome");
    const nome = String((todos ?? [])[0]?.nome ?? "");
    const trecho = nome.slice(1, 4).toUpperCase();
    const { data: achados } = await cliente.from("clientes").select("nome").ilike("nome", `%${trecho}%`);
    expect((achados ?? []).length).toBeGreaterThan(0);
    expect((achados ?? []).every((c) => String(c.nome).toUpperCase().includes(trecho))).toBe(true);
  });

  it("lista com filtro e ordem", async () => {
    const { data, error } = await novoCliente()
      .from("clientes")
      .select("*")
      .in("id", ["c1", "c3", "c2"])
      .order("nome", { ascending: false });
    expect(error).toBeNull();
    const nomes = (data ?? []).map((c) => c.nome as string);
    expect(nomes.length).toBe(3);
    expect(nomes).toEqual([...nomes].sort().reverse());
    expect(fetchDeVerdade).not.toHaveBeenCalled();
  });

  it("maybeSingle devolve um objeto", async () => {
    const { data } = await novoCliente().from("clientes").select("*").eq("id", "c1").maybeSingle();
    expect(data?.id).toBe("c1");
  });

  it("rpc responde", async () => {
    const { data, error } = await novoCliente().rpc("loja_tem_token_focus_nfe");
    expect(error).toBeNull();
    expect(data).toBe(true);
  });

  // Sem esta função, o "Confirmar emissão" da nota saía calado (sem cliente)
  // em vez de mostrar o aviso de que nota não sai na demonstração.
  it("rpc cliente_e_veiculo_da_ordem devolve o cliente e o veículo da OS", async () => {
    const { data: ordem } = await novoCliente()
      .from("ordens_servico")
      .select("*")
      .eq("numero", 146)
      .maybeSingle();
    const { data, error } = await novoCliente().rpc("cliente_e_veiculo_da_ordem", {
      p_ordem_id: ordem.id,
    });
    expect(error).toBeNull();
    expect(data?.cliente?.id).toBe(ordem.cliente_id);
    expect(data?.cliente?.nome).toBeTruthy();
    if (ordem.veiculo_id) expect(data?.veiculo?.id).toBe(ordem.veiculo_id);
  });

  it("a nota fiscal diz que não sai no modo demonstração", async () => {
    const { error } = await novoCliente().functions.invoke("focus-nfe", { body: {} });
    expect(error).toBeTruthy();
    const corpo = await (error as unknown as { context: Response }).context.json();
    expect(corpo.erro).toBe("No modo demonstração não sai nota.");
    expect(corpo.motivo).toBe("demonstracao");
  });

  it("o que se grava aparece na leitura seguinte", async () => {
    const c = novoCliente();
    const { error } = await c.from("clientes").insert({ nome: "Cliente de Teste Gravado" });
    expect(error).toBeNull();
    const { data } = await c.from("clientes").select("*").eq("nome", "Cliente de Teste Gravado");
    expect(data?.length).toBe(1);
    expect(data?.[0].id).toBeTruthy();
    expect(data?.[0].criado_em).toBeTruthy();
    // e dá pra alterar e apagar
    await c.from("clientes").update({ nome: "Mudou" }).eq("id", data![0].id);
    const { data: depois } = await c.from("clientes").select("*").eq("id", data![0].id).single();
    expect(depois?.nome).toBe("Mudou");
    await c.from("clientes").delete().eq("id", data![0].id);
    const { data: fim } = await c.from("clientes").select("*").eq("id", data![0].id);
    expect(fim).toEqual([]);
    // o filtro vale: só a linha apagada saiu, as outras seguem lá
    const { data: restantes } = await c.from("clientes").select("*").eq("id", "c1");
    expect(restantes?.length).toBe(1);
  });

  // O filtro de leitura deixa passar o que não entende (pra dado de mentira
  // não precisar de toda coluna). Na gravação isso alteraria/apagaria TUDO:
  // lá, filtro desconhecido ou coluna que a linha não tem não casa.
  it("alterar com filtro que o banco de mentira não entende não mexe em tudo", async () => {
    const cliente = novoCliente();
    const { data: antes } = await cliente.from("clientes").select("*");
    await cliente.from("clientes").update({ nome: "TROCADO" }).gt("numero_que_nao_existe", 5);
    await cliente.from("clientes").update({ nome: "TROCADO" }).eq("coluna_que_nao_existe", "1");
    const { data: depois } = await cliente.from("clientes").select("*");
    expect(depois?.filter((c) => c.nome === "TROCADO")).toHaveLength(0);
    expect(depois).toHaveLength(antes!.length);
  });

  it("apagar com not.in tira só quem não está na lista", async () => {
    const cliente = novoCliente();
    const { data: antes } = await cliente.from("veiculos").select("*").eq("cliente_id", "c1");
    expect(antes!.length).toBeGreaterThan(1);
    const fica = antes![0].id;
    await cliente.from("veiculos").delete().eq("cliente_id", "c1").not("id", "in", `(${fica})`);
    const { data: depois } = await cliente.from("veiculos").select("*").eq("cliente_id", "c1");
    expect(depois!.map((v) => v.id)).toEqual([fica]);
    const { data: outros } = await cliente.from("veiculos").select("*").eq("cliente_id", "c2");
    expect(outros!.length).toBeGreaterThan(0);
  });

  it("cadastrar um login novo (signUp) cria um usuário novo, só na memória", async () => {
    const { data, error } = await novoCliente().auth.signUp({
      email: "novo@sakura.local",
      password: "qualquer",
    });
    expect(error).toBeNull();
    expect(data.user?.email).toBe("novo@sakura.local");
    expect(data.user?.id).toBeTruthy();
    expect(data.user?.id).not.toBe("20000000-0000-0000-0000-000000000001");
  });

  it("o total com head:true é o de antes da paginação", async () => {
    const c = novoCliente();
    const { count, data } = await c.from("clientes").select("*", { count: "exact", head: true });
    expect(data).toBeNull();
    const { data: pagina, count: total } = await c
      .from("clientes")
      .select("*", { count: "exact" })
      .range(0, 1);
    expect(pagina?.length).toBe(2);
    expect(count).toBeGreaterThan(2);
    expect(total).toBe(count);
  });

  it("endereço de fora vai pra rede de verdade", async () => {
    fetchDeVerdade.mockResolvedValueOnce(new Response("{}"));
    await fetchDemo("https://viacep.com.br/ws/14800000/json/");
    expect(fetchDeVerdade).toHaveBeenCalledTimes(1);
  });
});

describe("criar_ordem no modo demonstração (#1326)", () => {
  it("devolve a ordem com número e ela aparece na lista com os itens", async () => {
    const cliente = novoCliente();
    const { data, error } = await cliente.rpc("criar_ordem", {
      p_ordem: { id: "chave-demo", loja_id: "loja-demo", cliente_id: "c", status: "em_andamento" },
      p_itens: [{ tipo: "servico", descricao: "Serviço", quantidade: 1, preco_unitario: 10, desconto: 0 }],
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ id: "chave-demo", status: "em_andamento" });
    expect((data as { numero: number }).numero).toBeGreaterThan(0);
    const lista = await cliente.from("ordens_servico").select("*").eq("id", "chave-demo");
    expect(lista.data?.[0]?.itens).toHaveLength(1);
  });
});

// Prova de clique na 0.9.70: editar produto não salvava (CEST vazio contra o
// schema) e quatro RPCs faltando fingiam sucesso devolvendo null — desconto
// não persistia, OS não faturava e juntar repetidas não tinha prévia.
describe("defeitos da demonstração achados em prova de clique", () => {
  it("as peças de exemplo passam no schema do formulário (CEST preenchido)", async () => {
    const { data } = await novoCliente().from("pecas").select("*");
    expect(data!.length).toBeGreaterThanOrEqual(5);
    for (const peca of data!.slice(0, 5)) {
      expect(String(peca.cest)).toMatch(/^\d{7}$/);
      const valores = paraValoresFormulario(peca as unknown as Peca);
      expect(pecaFormSchema.safeParse(valores).success).toBe(true);
    }
  });

  it("editar_item_ordem persiste desconto/motivo em todas as leituras e acerta o estoque", async () => {
    const cliente = novoCliente();
    const saldoAntes = (await cliente.from("estoque_saldos").select("*").eq("peca_id", "p1")).data![0].saldo;
    const loja = (await cliente.from("lojas").select("*")).data![0].id;
    const { data: ordem } = await cliente.rpc("criar_ordem", {
      p_ordem: { id: "os-editar-demo", loja_id: loja, cliente_id: "c1", status: "em_andamento" },
      p_itens: [
        { tipo: "peca", peca_id: "p1", servico_id: null, tecnico_id: "f1", descricao: "Pneu 175/70 R14", quantidade: 2, preco_unitario: 389.9, desconto: 0 },
        { tipo: "peca", peca_id: null, servico_id: null, tecnico_id: "f1", descricao: "Peça avulsa", quantidade: 1, preco_unitario: 150, desconto: 0, custo_unitario: 100 },
      ],
    });
    const [itemPneu, itemAvulsa] = ordem.itens;

    const { error } = await cliente.rpc("editar_item_ordem", {
      p_item: itemPneu.id,
      p_patch: { tipo: "peca", peca_id: "p1", servico_id: null, tecnico_id: "f1", descricao: "Pneu 175/70 R14", quantidade: 3, preco_unitario: 389.9, desconto: 50, desconto_motivo: "cliente antigo" },
      p_operador: "operador-demo",
    });
    expect(error).toBeNull();

    const lida = (await cliente.from("ordens_servico").select("*").eq("id", "os-editar-demo")).data![0];
    expect(lida.itens[0]).toMatchObject({ quantidade: 3, desconto: 50, desconto_motivo: "cliente antigo" });
    const achatado = (await cliente.from("ordens_servico_itens").select("*").eq("id", itemPneu.id)).data![0];
    expect(achatado).toMatchObject({ quantidade: 3, desconto: 50, desconto_motivo: "cliente antigo" });
    const janelaCaixa = (await cliente.from("ordens_servico_caixa").select("*").eq("id", "os-editar-demo")).data![0];
    expect(janelaCaixa.itens[0]).toMatchObject({ quantidade: 3, desconto: 50 });

    // Quantidade 2 -> 3 numa OS aberta: sai mais uma do estoque.
    const movimentos = (await cliente.from("estoque_movimentos").select("*").eq("peca_id", "p1")).data!;
    const correcao = movimentos.find((m) => String(m.referencia).includes("(correção de item)"));
    expect(correcao).toMatchObject({ tipo: "saida", quantidade: 1 });
    const saldoDepois = (await cliente.from("estoque_saldos").select("*").eq("peca_id", "p1")).data![0].saldo;
    expect(saldoDepois).toBe(saldoAntes - 1);

    // Custo vazio no patch quer dizer "não mexa" (0118); apagar é a RPC à parte.
    await cliente.rpc("editar_item_ordem", {
      p_item: itemAvulsa.id,
      p_patch: { tipo: "peca", peca_id: null, servico_id: null, tecnico_id: "f1", descricao: "Peça avulsa", quantidade: 1, preco_unitario: 160, desconto: 0, custo_unitario: null },
      p_operador: "operador-demo",
    });
    let relida = (await cliente.from("ordens_servico").select("*").eq("id", "os-editar-demo")).data![0];
    expect(relida.itens[1]).toMatchObject({ preco_unitario: 160, custo_unitario: 100 });

    const limpeza = await cliente.rpc("limpar_custo_do_item", { p_item: itemAvulsa.id });
    expect(limpeza.error).toBeNull();
    relida = (await cliente.from("ordens_servico").select("*").eq("id", "os-editar-demo")).data![0];
    expect(relida.itens[1].custo_unitario).toBeNull();
    const avulsaAchatada = (await cliente.from("ordens_servico_itens").select("*").eq("id", itemAvulsa.id)).data![0];
    expect(avulsaAchatada.custo_unitario).toBeNull();
  });

  it("faturar_ordem fatura de verdade: caixa agora, conta a receber depois", async () => {
    const cliente = novoCliente();
    const criar = async (id: string) =>
      cliente.rpc("criar_ordem", {
        p_ordem: { id, loja_id: "loja-demo", cliente_id: "c1", status: "concluida" },
        p_itens: [{ tipo: "servico", servico_id: "s1", peca_id: null, tecnico_id: "f1", descricao: "Alinhamento e balanceamento", quantidade: 1, preco_unitario: 200, desconto: 0 }],
      });
    const faturar = (id: string, receberEm: string | null) =>
      cliente.rpc("faturar_ordem", {
        p_ordem: id,
        p_linhas: [{ forma: "pix", valor: 200, parcelas: 1 }],
        p_receber_em: receberEm,
        p_total_da_tela: 200,
        p_dia: "2026-12-25",
        p_forma_resumo: "Pix",
        p_operador: "operador-demo",
      });

    await criar("os-faturar-caixa");
    const { data, error } = await faturar("os-faturar-caixa", null);
    expect(error).toBeNull();
    expect(data).toMatchObject({ total_dos_itens: 200, valor_cobrado: 200 });
    const faturada = (await cliente.from("ordens_servico").select("*").eq("id", "os-faturar-caixa")).data![0];
    expect(faturada.status).toBe("faturada");
    expect(faturada.forma_pagamento).toBe("Pix");
    expect(faturada.data_fechamento).toBeTruthy();
    const caixa = (await cliente.from("caixa_movimentos").select("*").eq("ordem_servico_id", "os-faturar-caixa")).data!;
    expect(caixa).toHaveLength(1);
    expect(caixa[0]).toMatchObject({ tipo: "entrada", valor: 200 });
    expect((await cliente.from("contas_receber").select("*").eq("ordem_servico_id", "os-faturar-caixa")).data).toEqual([]);
    // A janela das comissões só tem faturada: a recém-faturada entra nela.
    expect((await cliente.from("ordens_servico_comissoes").select("*").eq("id", "os-faturar-caixa")).data).toHaveLength(1);

    // Faturar de novo recusa, como o banco.
    expect((await faturar("os-faturar-caixa", null)).error).toBeTruthy();

    await criar("os-faturar-receber");
    expect((await faturar("os-faturar-receber", "2027-01-15")).error).toBeNull();
    const aReceber = (await cliente.from("contas_receber").select("*").eq("ordem_servico_id", "os-faturar-receber")).data!;
    expect(aReceber).toHaveLength(1);
    expect(aReceber[0]).toMatchObject({ valor: 200, vencimento: "2027-01-15", status: "pendente" });
    expect((await cliente.from("caixa_movimentos").select("*").eq("ordem_servico_id", "os-faturar-receber")).data).toEqual([]);
    expect((await cliente.from("ordens_servico").select("*").eq("id", "os-faturar-receber")).data![0].status).toBe("faturada");
  });

  it("resumo_peca_para_juntar e juntar_pecas movem tudo pra peça que fica", async () => {
    const cliente = novoCliente();
    // A prévia de uma peça de exemplo já vem no formato que a tela lê.
    const resumoPneu = lerResumo((await cliente.rpc("resumo_peca_para_juntar", { p_peca: "p1" })).data);
    expect(resumoPneu.lojas_sem_acesso).toBe(0);
    expect(resumoPneu.movimentos).toBeGreaterThan(0);
    expect(resumoPneu.itens_os).toBeGreaterThan(0);
    expect(resumoPneu.estoque[0].saldo).toBeTypeOf("number");

    const loja = (await cliente.from("lojas").select("*")).data![0].id;
    const pecaBase = { descricao: "Filtro de óleo repetido", unidade: "UN", ncm: "84212300", cest: "0103700", cfop_padrao: "5405", origem: "0", cst_ou_csosn: "500", ativo: true };
    await cliente.from("pecas").insert([
      { ...pecaBase, id: "p-junta-fica", preco_custo: 10, preco_venda: 30 },
      { ...pecaBase, id: "p-junta-sai", preco_custo: 12, preco_venda: 30 },
    ]);
    await cliente.from("estoque_movimentos").insert([
      { id: "e-junta-fica", loja_id: loja, deposito_id: "d1", peca_id: "p-junta-fica", tipo: "entrada", quantidade: 4, motivo: "compra", referencia: "NF exemplo", criado_em: "2026-12-20T12:00:00.000Z" },
      { id: "e-junta-sai", loja_id: loja, deposito_id: "d1", peca_id: "p-junta-sai", tipo: "entrada", quantidade: 6, motivo: "compra", referencia: "NF exemplo", criado_em: "2026-12-20T12:00:00.000Z" },
    ]);
    await cliente.from("estoque_saldos").insert([
      { peca_id: "p-junta-fica", loja_id: loja, saldo: 4 },
      { peca_id: "p-junta-sai", loja_id: loja, saldo: 6 },
    ]);
    await cliente.from("contagens_estoque").insert({ id: "cg-junta", loja_id: loja, deposito_id: "d1", peca_id: "p-junta-sai", quantidade_contada: 6, saldo_sistema: 6, diferenca: 0 });
    await cliente.from("cotacoes_pecas").insert({ id: "ct-junta", peca_id: "p-junta-sai", fornecedor_id: "fo1", preco: 11 });
    await cliente.from("pedidos_compra_itens").insert({ id: "pi-junta", pedido_compra_id: "pc1", peca_id: "p-junta-sai", quantidade_pedida: 6, preco_unitario: 11, quantidade_recebida: 6 });
    await cliente.rpc("criar_ordem", {
      p_ordem: { id: "os-juntar-demo", loja_id: loja, cliente_id: "c1", status: "em_andamento" },
      p_itens: [{ tipo: "peca", peca_id: "p-junta-sai", servico_id: null, tecnico_id: "f1", descricao: "Filtro de óleo repetido", quantidade: 1, preco_unitario: 30, desconto: 0 }],
    });

    const resumoSai = lerResumo((await cliente.rpc("resumo_peca_para_juntar", { p_peca: "p-junta-sai" })).data);
    expect(resumoSai).toMatchObject({ movimentos: 1, itens_os: 1, os: 1, contagens: 1, itens_compra: 1, compras: 1, cotacoes: 1 });
    expect(resumoSai.estoque).toEqual([{ loja_id: loja, loja_nome: expect.any(String), saldo: 6 }]);

    const { error } = await cliente.rpc("juntar_pecas", {
      p_fica: "p-junta-fica",
      p_sai: "p-junta-sai",
      p_campos_da_que_sai: ["preco_custo"],
      p_esperado: { fica: { ...resumoPneu, peca: {} }, sai: { ...resumoSai, peca: {} } },
    });
    expect(error).toBeNull();

    expect((await cliente.from("pecas").select("*").eq("id", "p-junta-sai")).data).toEqual([]);
    const fica = (await cliente.from("pecas").select("*").eq("id", "p-junta-fica")).data![0];
    expect(fica.preco_custo).toBe(12); // campo escolhido da que sai
    expect((await cliente.from("estoque_movimentos").select("*").eq("peca_id", "p-junta-sai")).data).toEqual([]);
    expect((await cliente.from("estoque_movimentos").select("*").eq("peca_id", "p-junta-fica")).data).toHaveLength(2);
    expect((await cliente.from("estoque_saldos").select("*").eq("peca_id", "p-junta-fica")).data![0].saldo).toBe(10);
    expect((await cliente.from("estoque_saldos").select("*").eq("peca_id", "p-junta-sai")).data).toEqual([]);
    const ordem = (await cliente.from("ordens_servico").select("*").eq("id", "os-juntar-demo")).data![0];
    expect(ordem.itens[0].peca_id).toBe("p-junta-fica");
    expect((await cliente.from("contagens_estoque").select("*").eq("id", "cg-junta")).data![0].peca_id).toBe("p-junta-fica");
    expect((await cliente.from("cotacoes_pecas").select("*").eq("id", "ct-junta")).data![0].peca_id).toBe("p-junta-fica");
    expect((await cliente.from("pedidos_compra_itens").select("*").eq("id", "pi-junta")).data![0].peca_id).toBe("p-junta-fica");
  });
});

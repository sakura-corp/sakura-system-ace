import { carregarConfiguracaoDaLoja, carregarReposicoesDaLoja } from "./configuracaoEstoque";
import { buscarTudoEmPaginas } from "./paginacao";
import { dataHoraLocalComFuso, hojeLocal } from "./datas";
import { mensagemDeErro } from "./errors";
import { listarSaldos } from "./estoque";
import { listarPecas } from "./pecas";
import { criarPedido } from "./pedidosCompra";
import { supabase } from "./supabase";
import {
  diasParaLerORitmo,
  regrasDaLoja,
  type AjusteDaReposicao,
  type CotacaoParaSugestao,
  type FornecedorParaSugestao,
  type GrupoPorFornecedor,
  type MovimentoParaConsumo,
  type PecaParaSugestao,
  type PedidoParaPrazo,
  type PedidoParaSugestao,
  type RegrasDaLoja,
} from "@/schemas/estoque";

// A leitura e o "Gerar pedidos" da Sugestão de compra (#382, FN-07). A conta
// mora em src/schemas/estoque.ts; aqui só se busca e se grava.

export interface DadosDaSugestao {
  pecas: PecaParaSugestao[];
  saldos: Map<string, number>;
  movimentos: MovimentoParaConsumo[];
  cotacoes: CotacaoParaSugestao[];
  pedidos: PedidoParaSugestao[];
  /** Pedidos já recebidos (último ano): é deles que sai o prazo medido do fornecedor. */
  pedidosParaPrazo: PedidoParaPrazo[];
  /** Entradas "Pedido N" (último ano): o dia em que cada pedido recebido chegou. */
  entradasDePedido: MovimentoParaConsumo[];
  /** Os números da loja (#1111), já com o padrão onde ela não mexeu. */
  regras: RegrasDaLoja;
  /** O ajuste de cada peça nesta loja (#1111), por `peca_id`. */
  ajustes: Map<string, AjusteDaReposicao>;
  /** O prazo e o pedido mínimo cadastrados de cada fornecedor das cotações (#1111). */
  fornecedores: Map<string, FornecedorParaSugestao>;
}

// Pra medir o prazo olha-se um ano pra trás: dá pra pegar 5 pedidos recebidos
// mesmo de fornecedor que se compra pouco, sem ler o histórico inteiro.
const DIAS_PARA_MEDIR_O_PRAZO = 365;

/** `hoje` ("AAAA-MM-DD") menos `dias` dias, ainda como "AAAA-MM-DD" (conta em UTC, sem fuso). */
function diaAnterior(hoje: string, dias: number): string {
  const [ano, mes, dia] = hoje.split("-").map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia - dias));
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${dois(d.getUTCMonth() + 1)}-${dois(d.getUTCDate())}`;
}

/** Meia-noite local de `hoje` menos (dias - 1) dias, com o fuso no fim. */
function inicioDaJanela(hoje: string, dias: number): string {
  const [ano, mes, dia] = hoje.split("-").map(Number);
  return dataHoraLocalComFuso(new Date(ano, mes - 1, dia - (dias - 1), 0, 0, 0));
}

interface CotacaoLida {
  peca_id: string;
  fornecedor_id: string;
  preco: number;
  criado_em: string;
  fornecedor: {
    nome: string;
    ativo: boolean;
    prazo_entrega_dias?: number | null;
    pedido_minimo?: number | string | null;
  } | null;
}

export async function carregarDadosDaSugestao(
  lojaId: string,
  hoje: string,
): Promise<DadosDaSugestao> {
  // Os números da loja vêm primeiro (#1111): as semanas do ritmo dizem até
  // onde ler o movimento (e, com poucas semanas, o mês passado inteiro).
  const regras = regrasDaLoja(await carregarConfiguracaoDaLoja(lojaId));
  const desde = inicioDaJanela(hoje, diasParaLerORitmo(hoje, regras.semanasDoRitmo));
  // Pedidos e entradas começam no MESMO dia (hoje − 365, meia-noite local): com
  // dias diferentes, um pedido do primeiro dia entregue no mesmo dia ficava sem entrada.
  const diaDoPrazo = diaAnterior(hoje, DIAS_PARA_MEDIR_O_PRAZO);
  const desdeOPrazo = inicioDaJanela(hoje, DIAS_PARA_MEDIR_O_PRAZO + 1);

  const [pecas, saldos, movimentos, entradasDePedido, cotacoesLidas, pedidos, recebidos, reposicoes] = await Promise.all([
    listarPecas(),
    listarSaldos(lojaId),
    // UMA leitura de tudo que mexeu no estoque nas 12 semanas (ou nas da loja), de todos os tipos
    // e motivos (venda, uso em OS, compra, ajuste, devolução...). Precisa de
    // tudo porque o saldo de cada dia é reconstruído de trás pra frente a
    // partir do saldo de hoje: faltar um movimento erra o saldo de todos os dias
    // antes dele, e o dia zerado deixaria de sair da divisão. Quem separa o que
    // é consumo (e a devolução por correção de item de OS, 0071) é a conta em
    // src/schemas/estoque.ts. `referencia` vem junto por causa dessa devolução.
    buscarTudoEmPaginas((de, ate) =>
      supabase
        .from("estoque_movimentos")
        .select("peca_id, tipo, motivo, quantidade, criado_em, referencia")
        .eq("loja_id", lojaId)
        .gte("criado_em", desde)
        .order("criado_em", { ascending: true })
        .order("id", { ascending: true })
        .range(de, ate),
    ),
    // As entradas de recebimento de pedido ("Pedido <numero>", gravadas por
    // receberItensPedido), de um ano: o movimento não guarda o pedido nem a
    // data de recebimento, então a chegada do pedido é o dia dessa entrada.
    // Um ano e não 12 semanas porque o prazo olha os 5 últimos pedidos.
    buscarTudoEmPaginas((de, ate) =>
      supabase
        .from("estoque_movimentos")
        .select("peca_id, tipo, motivo, quantidade, criado_em, referencia")
        .eq("loja_id", lojaId)
        .eq("tipo", "entrada")
        .eq("motivo", "compra")
        .like("referencia", "Pedido %")
        .gte("criado_em", desdeOPrazo)
        .order("criado_em", { ascending: true })
        .order("id", { ascending: true })
        .range(de, ate),
    ),
    buscarTudoEmPaginas((de, ate) =>
      supabase
        .from("cotacoes_pecas")
        .select(
          "peca_id, fornecedor_id, preco, criado_em, " +
            "fornecedor:fornecedores(nome, ativo, prazo_entrega_dias, pedido_minimo)",
        )
        .order("criado_em", { ascending: true })
        .order("id", { ascending: true })
        .range(de, ate),
    ),
    buscarTudoEmPaginas((de, ate) =>
      supabase
        .from("pedidos_compra")
        .select("status, itens:pedidos_compra_itens(peca_id, quantidade_pedida, quantidade_recebida)")
        .eq("loja_id", lojaId)
        .in("status", ["pendente", "parcial"])
        .order("criado_em", { ascending: true })
        .order("id", { ascending: true })
        .range(de, ate),
    ),
    // Os recebidos do último ano, só com o que o prazo precisa (a observação deixa o prazo ignorar pedido de nota importada). Parcial,
    // pendente e cancelado não medem prazo (ainda não chegou tudo, ou nunca chega).
    buscarTudoEmPaginas((de, ate) =>
      supabase
        .from("pedidos_compra")
        .select("fornecedor_id, numero, data_pedido, status, observacao")
        .eq("loja_id", lojaId)
        .eq("status", "recebido")
        .gte("data_pedido", diaDoPrazo)
        .order("data_pedido", { ascending: true })
        .order("id", { ascending: true })
        .range(de, ate),
    ),
    carregarReposicoesDaLoja(lojaId),
  ]);

  // O prazo e o pedido mínimo (#1111) vêm junto da cotação: a sugestão só
  // compra de fornecedor com cotação, então são esses que importam.
  const fornecedores = new Map<string, FornecedorParaSugestao>();
  for (const c of cotacoesLidas as unknown as CotacaoLida[]) {
    if (!c.fornecedor || fornecedores.has(c.fornecedor_id)) continue;
    fornecedores.set(c.fornecedor_id, {
      prazo_entrega_dias: c.fornecedor.prazo_entrega_dias == null ? null : Number(c.fornecedor.prazo_entrega_dias),
      pedido_minimo: c.fornecedor.pedido_minimo == null ? null : Number(c.fornecedor.pedido_minimo),
    });
  }
  const ajustes = new Map<string, AjusteDaReposicao>(
    [...reposicoes].map(([pecaId, r]) => [
      pecaId,
      { multiplo: r.multiplo, nao_repor: r.nao_repor, maximo: r.maximo, minimo: r.minimo },
    ]),
  );

  return {
    pecas: pecas.map((p) => ({
      id: p.id,
      descricao: p.descricao,
      unidade: p.unidade,
      estoque_minimo: p.estoque_minimo,
      ativo: p.ativo,
      // A letra ABC da reposição pesa a venda pelo preço; sem preço a peça cai na letra C.
      preco_venda: p.preco_venda === null ? null : Number(p.preco_venda),
      // Peça criada há menos de 30 dias conta como "pouco histórico".
      criado_em: p.criado_em,
      // O "Pneus por medida" (#1110) junta as marcas da mesma medida.
      medida: p.medida ?? null,
      marca: p.marca ?? null,
    })),
    saldos,
    movimentos: movimentos as unknown as MovimentoParaConsumo[],
    entradasDePedido: entradasDePedido as unknown as MovimentoParaConsumo[],
    // A cotação que veio sem fornecedor fica fora. A de fornecedor inativo
    // vem marcada (#1110): ela é o custo da última compra, mas a conta
    // (src/schemas/estoque.ts) não sugere comprar dele nem avisa alta de preço.
    cotacoes: (cotacoesLidas as unknown as CotacaoLida[])
      .filter((c) => c.fornecedor !== null)
      .map((c) => ({
        peca_id: c.peca_id,
        fornecedor_id: c.fornecedor_id,
        fornecedor_nome: (c.fornecedor as { nome: string }).nome,
        preco: Number(c.preco),
        criado_em: c.criado_em,
        fornecedor_ativo: (c.fornecedor as { ativo: boolean }).ativo !== false,
      })),
    pedidos: pedidos as unknown as PedidoParaSugestao[],
    pedidosParaPrazo: recebidos as unknown as PedidoParaPrazo[],
    regras,
    ajustes,
    fornecedores,
  };
}

export interface ResultadoDoGerarPedidos {
  criados: { fornecedorNome: string; numero: number }[];
  /**
   * O fornecedor em que deu erro. O `criarPedido()` grava em partes (o pedido,
   * depois os itens, depois as cotações), então o pedido dele PODE ter ficado
   * gravado, inteiro ou sem itens: a tela manda conferir em vez de dizer "não
   * foi criado", senão a pessoa gera de novo e duplica.
   */
  comFalha: { fornecedorNome: string } | null;
  /** Os que vinham depois e nem foram tentados. */
  naoTentados: { fornecedorNome: string }[];
  erro: string | null;
}

/**
 * Um pedido por fornecedor, em fila. Para no primeiro erro e NÃO tenta de novo
 * sozinho: devolve quais foram criados e quais não (repetir poderia duplicar
 * um pedido que na verdade chegou a ser gravado).
 */
export async function gerarPedidosDaSugestao(
  grupos: readonly GrupoPorFornecedor[],
  lojaId: string,
  operadorId: string | null,
): Promise<ResultadoDoGerarPedidos> {
  const criados: ResultadoDoGerarPedidos["criados"] = [];
  for (let i = 0; i < grupos.length; i++) {
    const grupo = grupos[i];
    try {
      const pedido = await criarPedido(
        {
          fornecedor_id: grupo.fornecedor.id,
          data_pedido: hojeLocal(),
          observacao: "Gerado pela Sugestão de compra",
        },
        grupo.itens.map((item) => ({
          peca_id: item.peca_id,
          quantidade_pedida: item.quantidade,
          preco_unitario: item.preco,
        })),
        lojaId,
        operadorId,
      );
      criados.push({ fornecedorNome: grupo.fornecedor.nome, numero: pedido.numero });
    } catch (err) {
      return {
        criados,
        comFalha: { fornecedorNome: grupo.fornecedor.nome },
        naoTentados: grupos.slice(i + 1).map((g) => ({ fornecedorNome: g.fornecedor.nome })),
        erro: mensagemDeErro(err),
      };
    }
  }
  return { criados, comFalha: null, naoTentados: [], erro: null };
}

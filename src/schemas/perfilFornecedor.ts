import { diasEntre } from "@/lib/datas";
import type { ItemPedidoCompra } from "@/types/pedidoCompra";
import { semAcento } from "./buscaGlobal";
import { casaComABusca, resumoDasAtrasadas, type ContaDaLista } from "./contas";
import { arredondarCentavo, somar } from "./dinheiro";

/**
 * As contas de Fornecedores (#1098, visual da leva 8): a busca da lista e os
 * números do perfil. Conta de dinheiro nunca dentro de tela
 * (`docs/licoes.md`, item 49).
 *
 * **De quem é a conta a pagar** (#1229): desde a migration 0095 a conta
 * guarda o fornecedor (`fornecedor_id`, opcional): a nota XML grava sozinha e,
 * no lançamento à mão, a pessoa escolhe. As contas de antes não têm a coluna
 * preenchida (de propósito: adivinhar pelo nome por SQL erraria), então pra
 * elas vale a regra antiga, o NOME na descrição ("NF 123 — Pirelli (1/2)").
 * Validação incerta é aviso, nunca tranca (item 33).
 */

type FornecedorDaBusca = {
  nome: string;
  cnpj: string | null;
  telefone: string | null;
  cidade: string | null;
};

const soDigitos = (texto: string | null | undefined) => (texto ?? "").replace(/\D/g, "");

/**
 * A busca da lista: pelo nome, cidade, CNPJ ou telefone, sem ligar pra acento,
 * maiúscula nem pontuação ("12345678" acha "12.345.678/0001-90").
 */
export function fornecedorCasaComBusca(fornecedor: FornecedorDaBusca, busca: string): boolean {
  if (!busca.trim()) return true;
  if (casaComABusca([fornecedor.nome, fornecedor.cidade], busca)) return true;
  const digitos = soDigitos(busca);
  if (digitos.length < 3) return false;
  return soDigitos(fornecedor.cnpj).includes(digitos) || soDigitos(fornecedor.telefone).includes(digitos);
}

/** O nome como palavra inteira dentro da descrição ("ABC" não pega "ABCD"). */
function nomeNaDescricao(nome: string, descricao: string): boolean {
  const alvo = semAcento(nome.trim());
  if (!alvo) return false;
  const texto = semAcento(descricao);
  let de = texto.indexOf(alvo);
  while (de !== -1) {
    const antes = de === 0 ? "" : texto[de - 1];
    const depois = texto[de + alvo.length] ?? "";
    if (!/[a-z0-9]/.test(antes) && !/[a-z0-9]/.test(depois)) return true;
    de = texto.indexOf(alvo, de + 1);
  }
  return false;
}

/**
 * As contas a pagar deste fornecedor.
 *
 * 1. **Pelo id** (#1229, migration 0095): a conta com `fornecedor_id` é daquele
 *    fornecedor e de mais nenhum, diga a descrição o que disser. Nunca vai
 *    pelo nome.
 * 2. **Pelo nome, só de reserva**, nas contas SEM `fornecedor_id` (as antigas,
 *    de antes da coluna, e as lançadas à mão sem escolher): as que têm o nome
 *    dele na descrição. Quando dois nomes cabem ("Pirelli" e "Pirelli Pneus
 *    Ltda"), a conta fica com o mais comprido, que é o mais exato. Só dois
 *    fornecedores com o MESMO nome (cadastro duplicado) dividem essa conta.
 */
export function contasDoFornecedor<T extends { descricao: string; fornecedor_id?: string | null }>(
  contas: readonly T[],
  fornecedor: { id: string; nome: string },
  todos: ReadonlyArray<{ id: string; nome: string }>,
): T[] {
  return contas.filter((conta) => {
    if (conta.fornecedor_id) return conta.fornecedor_id === fornecedor.id;
    if (!nomeNaDescricao(fornecedor.nome, conta.descricao)) return false;
    const tamanho = semAcento(fornecedor.nome.trim()).length;
    return !todos.some(
      (outro) =>
        outro.id !== fornecedor.id &&
        semAcento(outro.nome.trim()).length > tamanho &&
        nomeNaDescricao(outro.nome, conta.descricao),
    );
  });
}

/** Quantos dias à frente contam como "vence logo" (hoje incluído). */
export const DIAS_DO_VENCE_LOGO = 7;

/**
 * Quanto a loja deve ao fornecedor: a soma das contas a pagar ainda abertas
 * ("pendente"), com o atrasado (vencimento antes de hoje) e o que vence logo
 * (de hoje até 7 dias) separados. `hoje` é o `hojeLocal()`.
 */
export function quantoDeve(contas: readonly ContaDaLista[], hoje: string) {
  const abertas = contas.filter((c) => c.status === "pendente");
  const logo = abertas.filter((c) => {
    const dias = diasEntre(hoje, c.vencimento);
    return dias >= 0 && dias <= DIAS_DO_VENCE_LOGO;
  });
  return {
    total: somar(abertas.map((c) => c.valor)),
    abertas: abertas.length,
    atrasado: resumoDasAtrasadas(abertas, hoje),
    venceLogo: { quantas: logo.length, total: somar(logo.map((c) => c.valor)) },
  };
}

export type ItemComprado = {
  pecaId: string;
  descricao: string;
  unidade: string | null;
  /** O que CHEGOU (recebido), não o que foi pedido. */
  quantidade: number;
  gasto: number;
  /** "AAAA-MM-DD" do pedido mais novo em que a peça chegou. */
  ultimaCompra: string;
};

type PedidoDoQueComprou = {
  status: string;
  data_pedido: string;
  itens?: ItemPedidoCompra[];
};

/**
 * O que a loja comprou do fornecedor: por peça, o que chegou (quantidade
 * recebida × preço), dos pedidos não cancelados. A peça que comprou mais
 * dinheiro vem primeiro.
 */
export function oQueComprou(pedidos: readonly PedidoDoQueComprou[]) {
  const porPeca = new Map<string, ItemComprado>();
  for (const pedido of pedidos) {
    if (pedido.status === "cancelado") continue;
    for (const item of pedido.itens ?? []) {
      if (item.quantidade_recebida <= 0) continue;
      const gasto = arredondarCentavo(item.quantidade_recebida * (item.preco_unitario ?? 0));
      const ja = porPeca.get(item.peca_id);
      if (ja) {
        ja.quantidade += item.quantidade_recebida;
        ja.gasto = somar([ja.gasto, gasto]);
        if (pedido.data_pedido > ja.ultimaCompra) ja.ultimaCompra = pedido.data_pedido;
      } else {
        porPeca.set(item.peca_id, {
          pecaId: item.peca_id,
          descricao: item.peca?.descricao ?? "Peça sem nome",
          unidade: item.peca?.unidade ?? null,
          quantidade: item.quantidade_recebida,
          gasto,
          ultimaCompra: pedido.data_pedido,
        });
      }
    }
  }
  const itens = [...porPeca.values()].sort((a, b) => b.gasto - a.gasto);
  return { itens, totalComprado: somar(itens.map((i) => i.gasto)) };
}

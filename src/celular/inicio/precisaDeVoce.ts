import { diaBrasileiro, hojeLocal } from "@/lib/datas";
import { montarCentralDoDia, somarDias } from "@/schemas/centralDoDia";
import { ocorrenciasDaRegra } from "@/schemas/conferencia";
import { DIAS_ORCAMENTO_VENCENDO } from "@/schemas/numerosDoMenu";
import { orcamentoVencido } from "@/schemas/orcamento";
import type { ContaPagar } from "@/types/contaPagar";
import type { ModuloChave } from "@/types/operador";
import { nomeDocumento, type OrdemServico } from "@/types/os";

/** Quantas linhas o Início mostra; o resto fica atrás do "Ver todas". */
export const LINHAS_NO_INICIO = 3;

/**
 * A ordem da lista. A conta vem antes do orçamento porque só cabem três linhas:
 * um orçamento velho, que ninguém responde, esconderia a conta vencida pra sempre.
 */
const ORDEM = ["carro_pronto", "falta_preco", "conta_pagar_vencendo", "orcamento_sem_resposta"] as const;
export type TipoDaLinha = (typeof ORDEM)[number];

interface Base {
  chave: string;
  /** De quem ou do quê. O motivo não se repete aqui: ele é a palavra do selo. */
  titulo: string;
  detalhe: string;
}
export type LinhaPrecisa =
  | (Base & { tipo: Exclude<TipoDaLinha, "conta_pagar_vencendo">; rota: string })
  | (Base & { tipo: "conta_pagar_vencendo"; conta: ContaPagar });

/** O endereço da OS no celular; com `itemId`, já no item (a tela é da #1347). */
export function rotaDaOS(ordemId: string, itemId?: string): string {
  return `/os/${ordemId}${itemId ? `?item=${encodeURIComponent(itemId)}` : ""}`;
}

const juntar = (...partes: (string | null | undefined)[]) => partes.filter(Boolean).join(" · ");

/** A OS aberta com peça sem cadastro e sem preço: a regra que trava o faturar (#1322). */
function faltaPreco(ordens: readonly OrdemServico[]): LinhaPrecisa[] {
  return ordens.flatMap((ordem) => {
    if (ordem.status !== "em_andamento" && ordem.status !== "concluida") return [];
    const itens = ordem.itens ?? [];
    const [primeira, ...outras] = ocorrenciasDaRegra("falta_preco", { ...ordem, itens });
    if (!primeira) return [];
    const peca = itens.find((i) => i.id === primeira.itemId)?.descricao;
    return [
      {
        tipo: "falta_preco" as const,
        chave: `falta_preco:${ordem.id}`,
        titulo: `${peca || "Peça sem descrição"}${outras.length > 0 ? ` e mais ${outras.length}` : ""}`,
        detalhe: juntar(nomeDocumento(ordem), ordem.cliente?.nome, ordem.veiculo?.placa),
        rota: rotaDaOS(ordem.id, primeira.itemId),
      },
    ];
  });
}

/** O orçamento que ninguém respondeu e venceu ou está vencendo: os mesmos do número do menu do PC (#1092). */
function orcamentosSemResposta(ordens: readonly OrdemServico[], hoje: string): LinhaPrecisa[] {
  const limite = somarDias(hoje, DIAS_ORCAMENTO_VENCENDO);
  return ordens
    .flatMap((o) => (o.status === "orcamento" && o.validade && o.validade <= limite ? [{ ordem: o, validade: o.validade }] : []))
    .sort((a, b) => a.validade.localeCompare(b.validade))
    .map(({ ordem, validade }) => ({
      tipo: "orcamento_sem_resposta" as const,
      chave: `orcamento_sem_resposta:${ordem.id}`,
      titulo: ordem.cliente?.nome ?? "Cliente",
      detalhe: juntar(
        nomeDocumento(ordem),
        ordem.veiculo?.placa,
        `${orcamentoVencido(validade, hoje) ? "venceu" : "vale até"} ${diaBrasileiro(validade).slice(0, 5)}`,
      ),
      rota: rotaDaOS(ordem.id),
    }));
}

/**
 * O "Precisa de você" do dono: carro pronto e conta a pagar saem da Central do
 * dia do PC, pra dizerem o mesmo. A OS pronta que está sem preço aparece uma
 * vez só, na falta de preço, que é o que trava ela.
 */
export function montarPrecisaDeVoce(
  { ordens, contasPagar, hoje = hojeLocal() }: { ordens: OrdemServico[]; contasPagar: ContaPagar[]; hoje?: string },
  temModulo: (modulo: ModuloChave) => boolean,
): LinhaPrecisa[] {
  const semPreco = temModulo("ordens_servico") ? faltaPreco(ordens) : [];
  const jaNaFalta = new Set(semPreco.map((l) => l.chave.slice("falta_preco:".length)));

  const daCentral = montarCentralDoDia(
    {
      hoje,
      ordens,
      contasPagar,
      notasComErro: [],
      movimentos: [],
      fechamentos: [],
      contasReceber: [],
      compra: { estado: "carregando" },
    },
    temModulo,
  ).flatMap((p): LinhaPrecisa[] => {
    const { chave } = p;
    if (p.tipo === "carro_pronto" && !jaNaFalta.has(p.ordem.id)) {
      const { ordem } = p;
      const detalhe = juntar(nomeDocumento(ordem), ordem.veiculo?.modelo, ordem.veiculo?.placa);
      return [{ tipo: p.tipo, chave, titulo: ordem.cliente?.nome ?? "Cliente", detalhe, rota: rotaDaOS(ordem.id) }];
    }
    if (p.tipo === "conta_pagar_vencendo")
      return [{ tipo: p.tipo, chave, titulo: p.conta.descricao, detalhe: p.detalhe, conta: p.conta }];
    return [];
  });

  const todas = [...daCentral, ...semPreco, ...(temModulo("ordens_servico") ? orcamentosSemResposta(ordens, hoje) : [])];
  return ORDEM.flatMap((tipo) => todas.filter((l) => l.tipo === tipo));
}

/**
 * As linhas do Início: a primeira de cada tipo antes da segunda de qualquer um.
 * Sem isto, três carros prontos esconderiam a OS que não fatura.
 */
export function linhasDoInicio(todas: readonly LinhaPrecisa[], quantas = LINHAS_NO_INICIO): LinhaPrecisa[] {
  const vez = new Map<TipoDaLinha, number>();
  return todas
    .map((linha) => {
      const n = vez.get(linha.tipo) ?? 0;
      vez.set(linha.tipo, n + 1);
      return { linha, n };
    })
    .sort((a, b) => a.n - b.n)
    .slice(0, quantas)
    .map(({ linha }) => linha);
}

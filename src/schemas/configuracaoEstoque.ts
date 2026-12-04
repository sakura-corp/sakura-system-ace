import { z } from "zod";
import { REGRAS_PADRAO_DA_LOJA } from "@/schemas/estoque";
import type { CamposDaConfiguracao, ConfiguracaoEstoqueLoja } from "@/types/configuracaoEstoque";

/**
 * O formulário da engrenagem do Comprar (#1111): os 7 números da loja. As
 * faixas são as MESMAS travas (`check`) da tabela `estoque_config_loja`
 * (migration 0095): o que o formulário aceita, o banco aceita. Campo vazio =
 * `null` = vale o padrão (`REGRAS_PADRAO_DA_LOJA`, em src/schemas/estoque.ts).
 * A conta que usa os números não mora aqui.
 */

export type ChaveDoCampo = keyof CamposDaConfiguracao;

export interface CampoDaEngrenagem {
  chave: ChaveDoCampo;
  /** Nome do campo (a folga tem três: um por letra). */
  rotulo: string;
  min: number;
  max: number;
  /** O padrão, como número (o que o campo vazio vale). */
  padrao: number;
}

export interface NumeroDaEngrenagem {
  id: string;
  titulo: string;
  /** O que o número faz, numa frase curta. */
  ajuda: string;
  unidade: string;
  campos: CampoDaEngrenagem[];
}

const P = REGRAS_PADRAO_DA_LOJA;

export const NUMEROS_DA_ENGRENAGEM: readonly NumeroDaEngrenagem[] = [
  {
    id: "prazo",
    titulo: "Prazo de entrega padrão",
    ajuda: "Quantos dias o fornecedor leva pra entregar quando não há prazo medido nem digitado nele.",
    unidade: "dias",
    campos: [{ chave: "prazo_padrao_dias", rotulo: "Prazo de entrega padrão", min: 0, max: 365, padrao: P.prazoPadraoEmDias }],
  },
  {
    id: "compra",
    titulo: "Compra a cada",
    ajuda: "De quantos em quantos dias você compra: a compra cobre esse tempo depois que chega.",
    unidade: "dias",
    campos: [{ chave: "dias_entre_compras", rotulo: "Compra a cada", min: 1, max: 365, padrao: P.diasDeCobertura }],
  },
  {
    id: "folga",
    titulo: "Folga por letra (A, B, C)",
    ajuda: "Dias a mais de estoque pra cada letra da Curva ABC: peça A pede mais segurança que C.",
    unidade: "dias",
    campos: [
      { chave: "folga_a", rotulo: "Folga da letra A", min: 0, max: 90, padrao: P.folgaPorLetra.A },
      { chave: "folga_b", rotulo: "Folga da letra B", min: 0, max: 90, padrao: P.folgaPorLetra.B },
      { chave: "folga_c", rotulo: "Folga da letra C", min: 0, max: 90, padrao: P.folgaPorLetra.C },
    ],
  },
  {
    id: "historico",
    titulo: "Semanas de histórico",
    ajuda: "Quantas semanas de venda a conta olha pra saber o ritmo de cada peça.",
    unidade: "semanas",
    campos: [{ chave: "semanas_historico", rotulo: "Semanas de histórico", min: 4, max: 52, padrao: P.semanasDoRitmo }],
  },
  {
    id: "parado",
    titulo: "Parado (dias sem saída)",
    ajuda: "Peça sem nenhuma saída há mais que isso aparece como dinheiro parado.",
    unidade: "dias",
    campos: [{ chave: "dias_parado", rotulo: "Parado (dias sem saída)", min: 7, max: 3650, padrao: P.diasSemSaida }],
  },
  {
    id: "sobrando",
    titulo: "Sobrando (meses de estoque)",
    ajuda: "Estoque que dura mais que isso, pelo ritmo de venda, aparece como sobrando.",
    unidade: "meses",
    campos: [{ chave: "meses_sobrando", rotulo: "Sobrando (meses de estoque)", min: 1, max: 60, padrao: P.diasDeSobra / 30 }],
  },
  {
    id: "alta",
    titulo: "Alerta de alta de preço",
    ajuda: "A cotação nova que vier tantos por cento ou mais acima da anterior entra em Preços.",
    unidade: "%",
    campos: [{ chave: "alta_preco_percentual", rotulo: "Alerta de alta de preço", min: 1, max: 100, padrao: P.altaMinimaEmPorcento }],
  },
];

const TODOS_OS_CAMPOS = NUMEROS_DA_ENGRENAGEM.flatMap((n) => n.campos);

/** Os campos do formulário são texto (o que a pessoa digitou); vazio = padrão. */
export type ValoresDaEngrenagem = Record<ChaveDoCampo, string>;

function campoOpcional(campo: CampoDaEngrenagem) {
  return z.string().refine((texto) => {
    const t = texto.trim();
    if (t === "") return true;
    if (!/^\d+$/.test(t)) return false;
    const n = Number(t);
    return n >= campo.min && n <= campo.max;
  }, `Use um número inteiro de ${campo.min} a ${campo.max}, ou deixe vazio pro padrão.`);
}

export const configuracaoEstoqueSchema = z.object(
  Object.fromEntries(TODOS_OS_CAMPOS.map((c) => [c.chave, campoOpcional(c)])) as Record<
    ChaveDoCampo,
    ReturnType<typeof campoOpcional>
  >,
);

/** Do que está no banco (ou nada) pro texto dos campos. */
export function valoresDaEngrenagem(config: ConfiguracaoEstoqueLoja | null): ValoresDaEngrenagem {
  return Object.fromEntries(
    TODOS_OS_CAMPOS.map((c) => [c.chave, config?.[c.chave] == null ? "" : String(config[c.chave])]),
  ) as ValoresDaEngrenagem;
}

/** Do texto dos campos pro que se grava: vazio vira `null` (volta ao padrão). */
export function camposParaGravar(valores: ValoresDaEngrenagem): CamposDaConfiguracao {
  return Object.fromEntries(
    TODOS_OS_CAMPOS.map((c) => {
      const t = valores[c.chave].trim();
      return [c.chave, t === "" ? null : Number(t)];
    }),
  ) as unknown as CamposDaConfiguracao;
}

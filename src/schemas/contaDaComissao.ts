// A comissão de UM funcionário como uma conta de 3 linhas (#1099), pro perfil:
//
//     Lucro gerado            R$ 1.000,00
//     × 5% = comissão            R$ 50,00
//     − Já pago                  R$ 20,00
//     = A pagar                  R$ 30,00
//
// **A regra da comissão não muda aqui.** As linhas são os números que a tabela
// de Comissões já mostrava (o `lucroTotal` e o `comissaoTotal` de
// `resumirComissoes`, e o pagamento registrado pro período de
// `pagamentoDoPeriodo`); a única conta nova é o "a pagar" (comissão − já pago),
// em centavos.
import type { ComissaoFechamento } from "@/types/comissaoFechamento";
import { totaisComissoes, type ComissaoFuncionario } from "./comissoes";
import { deCentavos, paraCentavos } from "./dinheiro";

export interface ContaDaComissao {
  /** O "Lucro gerado" da tabela (cada OS uma vez). */
  lucro: number;
  /** A % do cadastro; `null` = sem porcentagem (comissão zero). */
  percentual: number | null;
  /** O que a tabela chamava de "A pagar": a comissão do período. */
  comissao: number;
  /** O valor pago no pagamento registrado pra exatamente este período. */
  jaPago: number;
  /** Comissão − já pago. Negativo quando pagou mais do que deu. */
  aPagar: number;
  /** Já tem pagamento registrado pra este período. */
  pago: boolean;
  /** A parte da comissão que vem de dinheiro que o cliente ainda não pagou. */
  comissaoAReceber: number;
  /** Alguma OS dele tem item sem preço de custo (entra como lucro cheio). */
  temItemSemCusto: boolean;
  /**
   * Em quantas OS ele vendeu E fez o serviço: ali ganha a comissão dos dois
   * papéis, e por isso a comissão passa da % do lucro gerado.
   */
  osNosDoisPapeis: number;
}

export function contaDaComissao(
  linha: ComissaoFuncionario | undefined,
  pagamento: ComissaoFechamento | null,
  /** A % do cadastro, pra quem não tem OS no período (sem linha). */
  percentualDoCadastro: number | null = null,
): ContaDaComissao {
  const comissao = linha?.comissaoTotal ?? 0;
  const jaPago = pagamento?.valor_pago ?? 0;
  const vendeu = new Set(linha?.comoVendedor.ordens.map((o) => o.ordemId) ?? []);
  const nosDois = new Set(
    (linha?.comoTecnico.ordens ?? []).map((o) => o.ordemId).filter((id) => vendeu.has(id)),
  );
  const ordens = [...(linha?.comoVendedor.ordens ?? []), ...(linha?.comoTecnico.ordens ?? [])];

  return {
    lucro: linha?.lucroTotal ?? 0,
    percentual: linha ? linha.percentual : percentualDoCadastro,
    comissao,
    jaPago,
    aPagar: deCentavos(paraCentavos(comissao) - paraCentavos(jaPago)),
    pago: pagamento !== null,
    comissaoAReceber: linha ? totaisComissoes([linha]).comissaoAReceber : 0,
    temItemSemCusto: ordens.some((o) => o.itensSemCusto > 0),
    osNosDoisPapeis: nosDois.size,
  };
}

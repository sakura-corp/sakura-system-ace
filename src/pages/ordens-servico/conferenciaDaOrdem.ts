import type { OsParaConferir } from "@/schemas/conferencia";
import type { MapaCusto } from "@/schemas/metricasCaixa";
import type { OrdemServico } from "@/types/os";
import type { PecaJanela } from "@/types/peca";

/**
 * Monta, a partir da OS aberta na tela, o que a tabela de conferências
 * (`conferir`, #1105) lê no passo "conferir" (#1107).
 *
 * Só os itens já gravados: o "Encerrar e receber" só abre a lista com a OS
 * salva (com alteração sem salvar, ele espera o "Salvar"). A km e o veículo
 * vêm do formulário, que é onde o conserto na linha escreve.
 *
 * O que a tela não sabe, a regra não pode acusar (item 33 de
 * `docs/licoes.md`: dado que falta não vira bloqueio):
 * - custo: `preco_custo` fica undefined e o "abaixo do custo" cala;
 * - garantia: o "sem prazo" é só pro prazo que se SABE que está vazio, e que
 *   se conserta numa peça. Sem saber (a peça não está na lista), vai 0, que a
 *   regra lê como "escolheram sem garantia" e cala. Serviço também cala: o
 *   prazo dele é um só pra loja toda (Configurações), e quase nenhuma loja
 *   preencheu; acusaria todo serviço de toda OS, sem conserto na OS (#1107,
 *   achado da revisão; a dona decide se volta).
 * - nota fiscal: o passo ainda não sabe se vai sair NFC-e (isso é do passo da
 *   nota), então `emitir_nfce` fica de fora e a regra fiscal cala.
 */
export interface DadosDaConferencia {
  ordem: OrdemServico;
  /** Do formulário. */
  veiculoId: string;
  /** Do formulário, como foi digitado. */
  kmEntrada: string;
  pecas: PecaJanela[];
  /** Custo das peças do cadastro; null = quem está na tela não vê custo. */
  custoPeca: MapaCusto | null;
  custoServico: MapaCusto;
  /** "Ver custo e lucro" (#1327). */
  verCusto?: boolean;
}

/** Prazo que não se sabe: a regra "sem prazo" lê 0 como escolha e cala. */
const PRAZO_DESCONHECIDO = 0;

export function osParaConferir({
  ordem,
  veiculoId,
  kmEntrada,
  pecas,
  custoPeca,
  custoServico,
  verCusto = true,
}: DadosDaConferencia): OsParaConferir {
  const pecaPorId = new Map(pecas.map((peca) => [peca.id, peca]));
  return {
    tipo: ordem.tipo ?? null,
    veiculo_id: veiculoId.trim() || null,
    km_entrada: kmEntrada,
    itens: (ordem.itens ?? []).map((item) => {
      let prazo: number | null;
      let custo: number | null | undefined;
      if (item.tipo === "servico") {
        prazo = PRAZO_DESCONHECIDO;
        custo = item.servico_id ? custoServico.get(item.servico_id) : undefined;
      } else if (item.peca_id) {
        const peca = pecaPorId.get(item.peca_id);
        prazo = peca ? peca.prazo_garantia_dias : PRAZO_DESCONHECIDO;
        custo = custoPeca?.get(item.peca_id);
      } else {
        // Peça sem cadastro (#655): não tem prazo nenhum guardado, de verdade.
        prazo = null;
        // Banco ainda sem a 0118 manda o custo na linha: quem não vê, não usa.
        custo = verCusto ? item.custo_unitario : undefined;
      }
      return {
        id: item.id,
        tipo: item.tipo,
        descricao: item.descricao,
        peca_id: item.peca_id,
        quantidade: item.quantidade,
        preco_unitario: item.preco_unitario,
        desconto: item.desconto,
        prazo_garantia_dias: prazo,
        preco_custo: custo,
      };
    }),
  };
}

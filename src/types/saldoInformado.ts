/**
 * "Quanto tenho hoje" (#1177, tabela `saldos_informados`): o dinheiro que o
 * dono diz que a loja tem hoje (caixa + banco), uma linha por loja. É o ponto
 * de partida do saldo do cartão "Próximos 30 dias" de Relações.
 */
export interface SaldoInformado {
  loja_id: string;
  /** Em reais; pode ser negativo (conta no vermelho). */
  valor: number;
  /** "AAAA-MM-DD": o dia do calendário local em que o dono informou. */
  informado_em: string;
  atualizado_em: string | null;
}

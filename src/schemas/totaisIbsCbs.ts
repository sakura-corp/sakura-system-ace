// Totais de IBS/CBS da nota: a soma dos itens, em centavos.

export interface ValoresIbsCbsDoItem {
  ibs_cbs_base_calculo: string;
  ibs_uf_valor: string;
  ibs_mun_valor: string;
  cbs_valor: string;
}

const centavos = (valor: string) => Math.round(Number(valor) * 100);

export function totaisIbsCbs(itens: readonly ValoresIbsCbsDoItem[]) {
  const soma = (campo: keyof ValoresIbsCbsDoItem) =>
    itens.reduce((total, item) => total + centavos(item[campo]), 0);
  const uf = soma("ibs_uf_valor");
  const mun = soma("ibs_mun_valor");
  const texto = (total: number) => (total / 100).toFixed(2);
  return {
    base: texto(soma("ibs_cbs_base_calculo")),
    ibsUf: texto(uf),
    ibsMun: texto(mun),
    ibs: texto(uf + mun),
    cbs: texto(soma("cbs_valor")),
  };
}

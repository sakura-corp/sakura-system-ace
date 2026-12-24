// IBS/CBS do Simples Nacional na NFC-e (NT 2026.005): a conta, em centavos.

/** Alíquotas efetivas em %, informadas pela contabilidade. Não há padrão. */
export interface AliquotasSimples {
  ibs: number;
  cbs: number;
}

/** De 0 a 100 com até 4 casas (formato do esquema). */
export function aliquotaSimplesValida(valor: unknown): valor is number {
  return (
    typeof valor === "number" &&
    valor >= 0 &&
    valor <= 100 &&
    Math.abs(valor * 10_000 - Math.round(valor * 10_000)) < 1e-6
  );
}

const centavos = (valor: string) => Math.round(Number(valor) * 100);
const emReais = (total: number) => (total / 100).toFixed(2);

// Inteiros até a divisão (alíquota em décimos de milésimo), pra meio centavo
// arredondar pra cima.
const aplicar = (base: number, aliquota: number) =>
  Math.round((base * Math.round(aliquota * 10_000)) / 1_000_000);

export function tributosDoSimples(bases: readonly string[], aliquotas: AliquotasSimples) {
  const itens = bases.map((base) => ({
    ibs: aplicar(centavos(base), aliquotas.ibs),
    cbs: aplicar(centavos(base), aliquotas.cbs),
  }));
  return {
    itens: itens.map((i) => ({ ibs: emReais(i.ibs), cbs: emReais(i.cbs) })),
    total: {
      ibs: emReais(itens.reduce((s, i) => s + i.ibs, 0)),
      cbs: emReais(itens.reduce((s, i) => s + i.cbs, 0)),
    },
  };
}

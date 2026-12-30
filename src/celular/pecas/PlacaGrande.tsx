/**
 * A placa grande, pra bater o olho no pátio e no topo da OS. É a mesma
 * etiqueta do `LinkPlaca` do PC, mas não é botão: quem a põe num cartão
 * que se toca já tem o toque do cartão.
 *
 * `viaja` é o id da OS: com ele nas duas telas, a placa vai do cartão pro topo
 * do detalhe (`useNavegar`, em `navegacao.ts`).
 */
export function PlacaGrande({ placa, viaja }: { placa: string; viaja?: string }) {
  return (
    <span
      data-placa-grande
      data-viaja={viaja}
      className="inline-flex max-w-full flex-col overflow-hidden rounded-xl border border-linha-forte bg-placa align-top"
    >
      <span aria-hidden="true" className="block h-1.5 w-full bg-placa-faixa" />
      <span className="px-4 py-1.5 text-center font-titulo text-metrica font-bold tracking-[0.08em] text-texto [overflow-wrap:anywhere]">
        {placa}
      </span>
    </span>
  );
}

/**
 * A placa grande, pra bater o olho no pátio e no topo da OS. É a mesma
 * etiqueta do `LinkPlaca` do PC, mas não é botão: quem a põe num cartão
 * que se toca já tem o toque do cartão.
 */
export function PlacaGrande({ placa }: { placa: string }) {
  return (
    <span
      data-placa-grande
      className="inline-flex max-w-full flex-col overflow-hidden rounded-xl border border-linha-forte bg-placa align-top"
    >
      <span aria-hidden="true" className="block h-1.5 w-full bg-placa-faixa" />
      <span className="px-4 py-1.5 text-center font-titulo text-metrica font-bold tracking-[0.08em] text-texto [overflow-wrap:anywhere]">
        {placa}
      </span>
    </span>
  );
}

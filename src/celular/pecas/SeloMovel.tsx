import { Selo } from "@/components/Selo";

const DE_CELULAR =
  "h-auto! min-h-[1.875rem] min-w-0 max-w-full shrink! whitespace-normal! rounded-[0.9375rem]! py-1 [overflow-wrap:anywhere]";

/**
 * O selo do PC com 30 px, que quebra linha em vez de cortar (texto "Maior",
 * palavra comprida). Cor, ícone e a palavra obrigatória continuam sendo do
 * `Selo`; o `!` só vence a altura fixa e o "não quebra linha" dele.
 */
export const SeloMovel = (({ className = "", ...resto }) => (
  <Selo {...resto} className={`${DE_CELULAR} ${className}`} />
)) as typeof Selo;

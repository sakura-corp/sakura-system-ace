import { Chips } from "@/components/Chips";

const DE_TOQUE =
  "[&>button]:h-auto! [&>button]:min-h-11 [&>button]:min-w-11 [&>button]:max-w-full [&>button]:justify-center [&>button]:rounded-[1.375rem]! [&>button]:py-1.5 [&>button]:text-left [&>button]:[overflow-wrap:anywhere]";

/**
 * Os chips do PC com alvo de 44 px. Eles já descem pra outra linha em vez de
 * rolar de lado; aqui o nome comprido também quebra dentro do próprio chip.
 * A conta vai no nome: "Em andamento (8)".
 */
export const ChipsMoveis = (({ className = "", ...resto }) => (
  <Chips {...resto} className={`${DE_TOQUE} ${className}`} />
)) as typeof Chips;

import { useState } from "react";
import { Selo } from "@/components/Selo";

const DE_CELULAR =
  "h-auto! min-h-[1.875rem] min-w-0 max-w-full shrink! whitespace-normal! rounded-[0.9375rem]! py-1 [overflow-wrap:anywhere]";

/**
 * O selo do PC com 30 px, que quebra linha em vez de cortar (texto "Maior",
 * palavra comprida). Cor, ícone e a palavra obrigatória continuam sendo do
 * `Selo`; o `!` só vence a altura fixa e o "não quebra linha" dele.
 *
 * Quando o tipo ou a palavra troca, ele solta um anel. O `key` faz o anel
 * recomeçar a cada troca.
 */
export const SeloMovel = (({ className = "", ...resto }) => {
  const agora = `${resto.tipo} ${resto.palavra}`;
  const [antes, setAntes] = useState(agora);
  const [trocas, setTrocas] = useState(0);
  if (agora !== antes) {
    setAntes(agora);
    setTrocas(trocas + 1);
  }
  return (
    <Selo key={trocas} {...resto} className={`${DE_CELULAR} ${trocas > 0 ? "celular-selo-trocou" : ""} ${className}`} />
  );
}) as typeof Selo;

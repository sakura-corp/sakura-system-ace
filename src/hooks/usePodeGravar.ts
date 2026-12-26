import { createContext, useContext } from "react";

/**
 * Quem está logado pode gravar? `false` só pra quem é "Só consulta" (#1329).
 *
 * O padrão é `true`: fora do `AuthProvider` (a mostra das peças, os testes)
 * ninguém é "Só consulta". É comodidade da tela: quem recusa de verdade é o
 * banco.
 */
export const PodeGravarContext = createContext(true);

export function usePodeGravar(): boolean {
  return useContext(PodeGravarContext);
}

import { useState, type ReactNode } from "react";
import { GuardaContext } from "./useLeitura";

function Guarda({ children }: { children: ReactNode }) {
  const [guarda] = useState(() => new Map<string, unknown>());
  return <GuardaContext.Provider value={guarda}>{children}</GuardaContext.Provider>;
}

/**
 * O que já foi aberto neste celular, pra continuar legível sem conexão. Fica
 * **só na memória**: fechou o app, sumiu. Dado de cliente nunca vai pro disco.
 *
 * `dono` é a pessoa e a loja (`operador:loja`). Mudou, começa vazio: quem entra
 * depois não vê o que o anterior abriu.
 */
export function JaAberto({ dono, children }: { dono: string; children: ReactNode }) {
  return <Guarda key={dono}>{children}</Guarda>;
}

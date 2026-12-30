import { useEffect, useSyncExternalStore } from "react";
import { useConexao } from "@/hooks/useConexao";
import { buscarVersaoDoBanco } from "@/lib/schemaVersao";
import type { AvisoDaFaixa } from "./FaixaDeAvisos";

export const TEXTO_NAO_MUDA = "Sem conexão: dá pra ver, mas não pra mudar nada.";

let conferindo = false;
const ouvintes = new Set<() => void>();

function mudar(novo: boolean) {
  conferindo = novo;
  for (const ouvinte of [...ouvintes]) ouvinte();
}

function inscrever(ouvinte: () => void) {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

/** Pergunta ao banco agora, sem esperar os 30 s. Respondeu: o `useConexao` percebe sozinho. */
export function conferirConexao(): void {
  if (conferindo) return;
  mudar(true);
  void buscarVersaoDoBanco()
    .catch(() => null)
    .finally(() => mudar(false));
}

/**
 * O aviso da faixa enquanto não há conexão; `null` com ela. Vai sempre na frente
 * dos outros: é ele que explica os botões desligados.
 *
 * Aqui a queda desliga botões, e não só avisa como no PC. Por isso confere na
 * hora em que cai: um pedido que tropeçou sozinho não trava a tela por 30 s.
 */
export function useAvisoSemConexao(): AvisoDaFaixa | null {
  const { semConexao } = useConexao();
  const ocupada = useSyncExternalStore(inscrever, () => conferindo);
  useEffect(() => {
    if (semConexao) conferirConexao();
  }, [semConexao]);
  if (!semConexao) return null;
  return {
    id: "sem-conexao",
    tipo: "perigo",
    palavra: "Sem conexão",
    texto: "Sem conexão. Só dá pra ver o que já foi aberto neste celular.",
    acao: { rotulo: ocupada ? "Conferindo..." : "Tentar de novo", aoTocar: conferirConexao, ocupada },
  };
}

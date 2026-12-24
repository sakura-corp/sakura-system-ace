import { useCallback, useEffect, useRef } from "react";

/**
 * A chave da ordem que a janela aberta vai criar (#1326): o banco recusa a
 * mesma chave duas vezes, então repetir depois de uma resposta perdida não
 * duplica a ordem nem baixa o estoque de novo. Fechou a janela, chave nova.
 */
export function useChaveDaCriacao(janelaAberta: boolean): () => string {
  const chave = useRef<string | null>(null);
  useEffect(() => {
    if (!janelaAberta) chave.current = null;
  }, [janelaAberta]);
  return useCallback(() => (chave.current ??= crypto.randomUUID()), []);
}

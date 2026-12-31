import { createContext, useContext, useEffect, useReducer, useRef, useState } from "react";
import { useConexao } from "@/hooks/useConexao";
import { conferirConexao } from "../pecas/semConexao";

export const GuardaContext = createContext<Map<string, unknown> | null>(null);

export type Leitura<T> = { tentar: () => void } & (
  | { situacao: "carregando" }
  /** `falhou`: não deu pra atualizar agora; o `dado` é o de antes. */
  | { situacao: "pronta"; dado: T; falhou: boolean }
  /** Sem conexão, e isto nunca foi aberto neste celular. */
  | { situacao: "nunca_aberta" }
  | { situacao: "erro"; erro: unknown }
);

/** Quanto o esqueleto fica na tela antes de oferecer o "Tentar de novo". */
export const TEMPO_LIMITE_LEITURA_NA_TELA_MS = 15_000;

/**
 * A leitura de uma tela do celular. Com conexão, busca; o que já foi aberto
 * aparece na hora e se atualiza por trás. Sem conexão **não busca nada**: mostra
 * o que já foi aberto ou diz que nunca foi. Quando a conexão volta, busca.
 *
 * A `chave` diz o que é (`os:<id>`, `buscar:<texto>`): chave nova, leitura nova.
 */
export function useLeitura<T>(chave: string, buscar: () => Promise<T>): Leitura<T> {
  const guarda = useContext(GuardaContext);
  if (!guarda) throw new Error("useLeitura precisa do <JaAberto> em volta.");
  const { semConexao } = useConexao();
  const [falha, setFalha] = useState<{ chave: string; erro: unknown } | null>(null);
  const [, redesenhar] = useReducer((n: number) => n + 1, 0);
  const [tentativa, contarTentativa] = useReducer((n: number) => n + 1, 0);
  const buscarRef = useRef(buscar);
  useEffect(() => {
    buscarRef.current = buscar;
  });

  // Uma por chave. Só outra chave, outro dono ou sair da tela descarta a resposta:
  // com sinal fraco a conexão cai e volta no meio, e o dado que chegou vale.
  const daVez = useRef({ viva: false, pedidas: 0, gravada: 0 });
  useEffect(() => {
    const esta = { viva: true, pedidas: 0, gravada: 0 };
    daVez.current = esta;
    return () => {
      esta.viva = false;
      setFalha(null);
    };
  }, [chave, guarda]);

  useEffect(() => {
    if (semConexao) return;
    const esta = daVez.current;
    const vez = ++esta.pedidas;
    let acabou = false;
    const falhar = (erro: unknown) => {
      if (esta.viva && vez === esta.pedidas) setFalha({ chave, erro });
    };
    // O `rpc` não tem tempo limite no `supabase.ts`. Estourou: a tela diz, a
    // conexão é conferida, e a resposta, se ainda chegar, entra.
    const relogio = setTimeout(() => {
      if (acabou || !esta.viva) return;
      falhar(new TypeError("Failed to fetch"));
      conferirConexao();
    }, TEMPO_LIMITE_LEITURA_NA_TELA_MS);
    buscarRef
      .current()
      .then(
        (dado) => {
          if (!esta.viva || vez < esta.gravada) return;
          esta.gravada = vez;
          guarda.set(chave, dado);
          setFalha(null);
          redesenhar();
        },
        (erro: unknown) => {
          console.error("Leitura falhou:", erro);
          falhar(erro);
        },
      )
      .finally(() => {
        acabou = true;
        clearTimeout(relogio);
      });
  }, [chave, guarda, semConexao, tentativa]);

  function tentar() {
    if (semConexao) {
      conferirConexao();
      return;
    }
    setFalha(null);
    contarTentativa();
  }

  const falhou = falha?.chave === chave;
  if (guarda.has(chave)) return { situacao: "pronta", dado: guarda.get(chave) as T, falhou, tentar };
  if (semConexao) return { situacao: "nunca_aberta", tentar };
  if (falhou) return { situacao: "erro", erro: falha.erro, tentar };
  return { situacao: "carregando", tentar };
}

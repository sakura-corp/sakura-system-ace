import { createContext } from "react";

/**
 * O que o `Modal` oferece pra quem está dentro dele (#1125): os dois lugares do
 * rodapé fixo (a nota à esquerda e as ações à direita) e o aviso de que alguém
 * quer usar o rodapé (sem ninguém, a janela não desenha a faixa de baixo).
 * Quem usa é o `RodapeDaJanela`.
 */
export interface LugarDoRodape {
  nota: HTMLElement | null;
  acoes: HTMLElement | null;
  registrar: () => () => void;
}

export const RodapeDaJanelaContext = createContext<LugarDoRodape | null>(null);

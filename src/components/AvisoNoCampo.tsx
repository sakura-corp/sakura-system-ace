import { CircleAlert } from "lucide-react";
import { useCallback, useState } from "react";
import { Botao } from "./Botao";

/**
 * O aviso no campo (#1106): a peça única pra "confira isto" embaixo de um
 * campo, no lugar das frases soltas de cada tela.
 *
 *     KM de entrada
 *     ┌──────────────────────────────┐
 *     │                              │
 *     └──────────────────────────────┘
 *     ⓘ Confira: Falta a quilometragem. É ela que vale na garantia.
 *       [usar a última (84.200)]
 *
 * As regras (o plano de 17/11):
 * - **Colado embaixo do campo**, e ligado a ele por `aria-describedby`: quem
 *   chama põe o `id` deste aviso no campo, SÓ enquanto o aviso está na tela
 *   (apontar pra um id que não existe faz o leitor de tela ler vazio).
 * - **Aparece ao sair do campo**: nunca enquanto a pessoa digita, nem com a
 *   tela recém-aberta. Quem controla é o `useAvisoAoSair`, abaixo.
 * - **Ícone + palavra + cor** (`--color-atencao`), **sem vermelho**: vermelho
 *   é erro, o que impede de salvar (o `erro` do `CampoDoMolde`). Isto é
 *   conferência: a pessoa pode seguir.
 * - **Frase que diz o porquê e o que fazer**, e **no máximo um** botão
 *   pequeno de conserto.
 *
 * As frases vêm de `src/schemas/conferencia.ts` (a tabela da #1105): a tela
 * só decide QUANDO mostrar.
 */
export type AcaoDoAviso = { rotulo: string; aoClicar: () => void };

export function AvisoNoCampo({
  id,
  frase,
  acao,
}: {
  /** O id que o campo põe no `aria-describedby`. */
  id: string;
  frase: string;
  acao?: AcaoDoAviso;
}) {
  return (
    <div data-aviso-no-campo className="flex min-w-0 flex-col items-start gap-1.5 text-rotulo text-atencao">
      {/* O texto é o que o leitor de tela lê: só ele leva o id, e não o
          botão (senão "usar a última" entraria na descrição do campo). */}
      <p id={id} className="flex min-w-0 items-start gap-1.5">
        <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
        <span className="min-w-0">
          <span className="font-semibold">Confira:</span> {frase}
        </span>
      </p>
      {acao && (
        <Botao tamanho="pequeno" variante="secundario" className="ml-5.5" onClick={acao.aoClicar}>
          {acao.rotulo}
        </Botao>
      )}
    </div>
  );
}

/**
 * Quando o aviso pode aparecer: depois que a pessoa saiu do campo, e até ela
 * voltar a digitar nele. Espalhar `aoSair` no `onBlur` e `aoDigitar` no
 * `onChange` (junto com os do `register`, que também precisam rodar).
 *
 * `comecaVisivel`: pra um valor que chega pronto, sem ninguém digitar (o preço
 * que vem da peça escolhida). O padrão é escondido: campo que a pessoa ainda
 * vai preencher não avisa antes de ela passar por ele.
 */
export function useAvisoAoSair(comecaVisivel = false): {
  mostrar: boolean;
  aoSair: () => void;
  aoDigitar: () => void;
} {
  const [mostrar, setMostrar] = useState(comecaVisivel);
  const aoSair = useCallback(() => setMostrar(true), []);
  const aoDigitar = useCallback(() => setMostrar(false), []);
  return { mostrar, aoSair, aoDigitar };
}

// "Decidiu, não pergunta de novo" (#1106): o "não avisar de novo" fica neste
// computador (o localStorage do programa), por chave, ex.
// "abaixo_do_custo:<id da peça>" ou "km_menor:<id da OS>".
const PREFIXO = "ssace:aviso-dispensado:";

export function avisoDispensado(chave: string): boolean {
  try {
    return localStorage.getItem(PREFIXO + chave) === "1";
  } catch {
    // Sem como ler (armazenamento bloqueado): avisa, que é o lado seguro.
    return false;
  }
}

export function dispensarAviso(chave: string): void {
  try {
    localStorage.setItem(PREFIXO + chave, "1");
  } catch {
    // Sem como gravar: o aviso some só até fechar a tela, que já ajuda.
  }
}

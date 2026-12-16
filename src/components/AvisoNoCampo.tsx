import { CircleAlert } from "lucide-react";
import { useCallback, useEffect, useState, type RefObject } from "react";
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
 * - **Anunciado ao aparecer** (`role="status"`, #1294): o aviso surge no
 *   Tab que sai do campo, e esse mesmo Tab já passou do lugar do botão. Com
 *   botão, a frase diz o atalho ("Shift+Tab volta pro botão"). O foco NÃO
 *   pula sozinho pro botão: puxar o cursor sem a pessoa pedir atrapalha quem
 *   preenche depressa (a dona, 04/12).
 * - **Botão que some devolve o foco pro campo** (`focoVoltaPara`, #1294):
 *   sem isso, o navegador manda o foco pro topo da página quando o botão sai
 *   da tela, e quem usa o teclado perde o lugar.
 *
 * As frases vêm de `src/schemas/conferencia.ts` (a tabela da #1105): a tela
 * só decide QUANDO mostrar.
 */
export type AcaoDoAviso = {
  rotulo: string;
  aoClicar: () => void;
  /** O campo do aviso: o foco volta pra ele depois do clique. */
  focoVoltaPara?: RefObject<HTMLElement | null>;
  /**
   * Diz "(Shift+Tab volta pro botão)": só é verdade quando o botão vem LOGO
   * DEPOIS do campo (a km). Na linha da peça o aviso fica na primeira célula,
   * ANTES da quantidade e do preço, e o Shift+Tab levaria pro campo anterior:
   * lá, `false`. O padrão é `true`.
   */
  atalhoShiftTab?: boolean;
};

/** Põe o foco no campo. Usar ANTES de o botão sumir da tela. */
function devolverFoco(alvo: RefObject<HTMLElement | null> | undefined): void {
  alvo?.current?.focus();
}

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
  // O leitor de tela só anuncia com certeza o que MUDA dentro de uma região
  // "status" que já existe. A região nasce vazia e o texto entra no efeito,
  // logo depois: é o que dá pra fazer aqui sem mudar quando o aviso aparece
  // (quem chama só monta este componente com o aviso visível). Se o NVDA
  // ficar calado no PC, o caminho é a região sempre montada, como o
  // `AvisoQueSome`.
  const [anunciar, setAnunciar] = useState(false);
  useEffect(() => setAnunciar(true), []);

  return (
    <div data-aviso-no-campo className="flex min-w-0 flex-col items-start gap-1.5 text-rotulo text-atencao">
      <p role="status" className="flex min-w-0 items-start gap-1.5">
        {anunciar && (
          <>
            <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
            <span className="min-w-0">
              {/* Só a frase leva o id que o campo lê no `aria-describedby`:
                  nem o atalho (que fala do botão, não do campo) nem o botão
                  (senão "usar a última" entraria na descrição do campo). */}
              <span id={id}>
                <span className="font-semibold">Confira:</span> {frase}
              </span>
              {acao && acao.atalhoShiftTab !== false && <> (Shift+Tab volta pro botão)</>}
            </span>
          </>
        )}
      </p>
      {acao && (
        <Botao
          tamanho="pequeno"
          variante="secundario"
          className="ml-5.5"
          onClick={() => {
            // O foco vai pro campo ainda no clique: quando o React tira o
            // botão da tela, o foco já não está nele (senão iria pro topo).
            devolverFoco(acao.focoVoltaPara);
            acao.aoClicar();
          }}
        >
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

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PodeGravarContext, usePodeGravar } from "@/hooks/usePodeGravar";
import { AvisoNoTopo, type AvisoDoTopo } from "./Aviso";
import { BarraDeAcao, type Acao } from "./BarraDeAcao";
import { FaixaDeAvisos, type AvisoDaFaixa } from "./FaixaDeAvisos";
import { useAvisoSemConexao } from "./semConexao";

/**
 * O corpo de uma tela, dentro da `Casca`: o título, um aviso em faixa, o que
 * rola e, no pé, a barra de ação. A barra fica FORA do que rola, então o último
 * cartão sempre aparece inteiro acima dela; enquanto falta lista, um sinal diz
 * que há mais embaixo.
 *
 * Sem conexão, a tela vira só leitura (a dona, 11/12): a faixa diz isso, e todo
 * botão que `grava` aqui dentro desliga. Os campos vão dentro do `Campos`.
 */
export function Tela({
  titulo,
  avisos = [],
  aviso = null,
  acao,
  outra,
  children,
}: {
  titulo: string;
  avisos?: readonly AvisoDaFaixa[];
  /** A confirmação do que acabou de acontecer, com "Desfazer". */
  aviso?: AvisoDoTopo | null;
  /** A ação principal (a única laranja da tela). */
  acao?: Acao;
  outra?: Acao;
  children: ReactNode;
}) {
  const rolagemRef = useRef<HTMLDivElement>(null);
  const fimRef = useRef<HTMLDivElement>(null);
  const [temMais, setTemMais] = useState(false);
  const semConexao = useAvisoSemConexao();
  const podeGravar = usePodeGravar();

  useEffect(() => {
    if (!fimRef.current) return;
    const vigia = new IntersectionObserver(
      (entradas) => setTemMais(!entradas[entradas.length - 1].isIntersecting),
      { root: rolagemRef.current },
    );
    vigia.observe(fimRef.current);
    return () => vigia.disconnect();
  }, []);

  return (
    <PodeGravarContext.Provider value={podeGravar && !semConexao}>
      {/* A margem negativa desfaz o respiro do miolo da Casca: a barra encosta nas bordas. */}
      <div className="-m-4 flex h-[calc(100%+2rem)] flex-col">
        <AvisoNoTopo aviso={aviso} />
        <div className="relative min-h-0 flex-1">
          <div ref={rolagemRef} data-rolagem className="h-full overflow-y-auto overscroll-contain p-4">
            <div className="space-y-3">
              <h1 className="break-words text-titulo font-semibold text-texto">{titulo}</h1>
              <FaixaDeAvisos avisos={semConexao ? [semConexao, ...avisos] : avisos} />
              {children}
            </div>
            <div ref={fimRef} aria-hidden="true" className="h-px" />
          </div>
          {temMais && (
            <div
              aria-hidden="true"
              data-tem-mais
              className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-fundo to-transparent pb-2 pt-8"
            >
              <span className="inline-flex items-center gap-1 rounded-full border border-linha-forte bg-painel px-3 py-1 text-rotulo font-medium text-texto">
                <ChevronDown className="size-4 shrink-0" />
                Mais embaixo
              </span>
            </div>
          )}
        </div>
        {acao && <BarraDeAcao acao={acao} outra={outra} />}
      </div>
    </PodeGravarContext.Provider>
  );
}

import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Valor } from "@/components/Valor";
import { formatarMoeda } from "@/schemas/dinheiro";

/** Os cartões lado a lado; com o texto "Maior", um embaixo do outro. */
export function GradeDeNumeros({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-3">{children}</div>;
}

/**
 * O cartão de número no celular. Não tem o "?" do PC, que depende do mouse: o
 * cartão inteiro é o toque, e a explicação mora na folha que ele abre.
 *
 * O número encolhe pra caber na largura do cartão, nunca corta nem quebra no
 * meio. O valor vem pronto de quem chama: conta de dinheiro nunca é feita aqui.
 */
export function CartaoNumeroMovel({
  titulo,
  valor,
  formato = "dinheiro",
  variacao,
  semAcesso,
  aoTocar,
}: {
  titulo: string;
  valor: number;
  formato?: "dinheiro" | "contagem";
  /** A `Variacao` contra o período anterior. */
  variacao?: ReactNode;
  /** Sem a permissão: mostra "—" e esta frase, nunca um R$ 0,00. */
  semAcesso?: string;
  /** Abre a folha do número. Sem ele, o cartão não é botão. */
  aoTocar?: () => void;
}) {
  const contagem = valor.toLocaleString("pt-BR");
  // Letras do que aparece; o prejuízo ganha a seta e o sinal do `Valor`.
  const letras = formato === "dinheiro" ? formatarMoeda(Math.abs(valor)).length + (valor < 0 ? 3 : 0) : contagem.length;

  const miolo = (
    <>
      <span className="flex items-center gap-1 text-rotulo font-medium text-texto-2">
        <span className="min-w-0 flex-1 break-words">{titulo}</span>
        {aoTocar && <ChevronRight aria-hidden="true" className="size-4 shrink-0" />}
      </span>
      {semAcesso ? (
        <>
          <span className="mt-1 block font-titulo text-metrica font-bold text-texto-2">—</span>
          <span className="mt-1 block text-rotulo text-texto-2">{semAcesso}</span>
        </>
      ) : (
        <>
          <span
            data-numero
            className="mt-1 block whitespace-nowrap font-titulo font-bold leading-tight tracking-[-0.02em] tabular-nums text-texto"
            // 0,56 em é a largura média de uma letra do número nesta fonte, com folga.
            style={{ fontSize: `min(1.875rem, calc(100cqi / ${(letras * 0.56).toFixed(2)}))` }}
          >
            {formato === "dinheiro" ? <Valor valor={valor} /> : contagem}
          </span>
          {variacao && <span className="mt-1 block">{variacao}</span>}
        </>
      )}
    </>
  );

  // O `@container` fica por dentro do respiro: `100cqi` é a largura útil.
  const classes = "sakura-card flex w-full min-w-0 flex-col justify-start p-3.5 text-left";
  return aoTocar ? (
    <button type="button" onClick={aoTocar} className={`${classes} active:bg-passar`}>
      <span className="@container block w-full">{miolo}</span>
    </button>
  ) : (
    <div className={classes}>
      <span className="@container block w-full">{miolo}</span>
    </div>
  );
}

import { COR } from "@/components/graficos/tema";
import type { DiaDoGraficoDaPeca } from "@/schemas/estoque";

/**
 * O mini gráfico do "Por quê?" da tela Comprar (#1104): uma barra por dia
 * (quanto a peça vendeu) nos últimos 3 meses, com os dias em que ela estava
 * zerada marcados numa faixa embaixo. Os dias vêm prontos de
 * `diasDoGraficoDaPeca` (src/schemas/estoque.ts): aqui só se desenha.
 *
 * A cor nunca fala sozinha: a legenda em texto diz o que cada marca é, e o
 * desenho todo tem um resumo em `aria-label` pra quem não enxerga.
 */
const LARGURA_DA_BARRA = 3;
const ALTURA = 64;
const FAIXA_ZERADO = 6;
const ALTURA_UTIL = ALTURA - FAIXA_ZERADO - 3;

const UM_DECIMAL = { maximumFractionDigits: 1 } as const;

export function MiniGraficoDaPeca({ dias, unidade }: { dias: readonly DiaDoGraficoDaPeca[]; unidade: string | null }) {
  const total = dias.reduce((soma, d) => soma + d.vendido, 0);
  const zerados = dias.filter((d) => d.zerado).length;
  const maior = dias.reduce((m, d) => Math.max(m, d.vendido), 0);
  const largura = Math.max(1, dias.length) * LARGURA_DA_BARRA;
  const un = unidade ? ` ${unidade}` : "";
  const resumo = `Vendeu ${total.toLocaleString("pt-BR", UM_DECIMAL)}${un} em ${dias.length} dias; ${zerados} ${
    zerados === 1 ? "dia zerado" : "dias zerado"
  }`;

  return (
    <div className="min-w-0 space-y-1">
      <svg
        role="img"
        aria-label={resumo}
        viewBox={`0 0 ${largura} ${ALTURA}`}
        preserveAspectRatio="none"
        className="block h-16 w-full min-w-0 rounded-md"
      >
        <line x1={0} x2={largura} y1={ALTURA - FAIXA_ZERADO - 1.5} y2={ALTURA - FAIXA_ZERADO - 1.5} stroke={COR.grade} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {dias.map((d, i) => {
          const x = i * LARGURA_DA_BARRA;
          const altura = maior > 0 ? (d.vendido / maior) * ALTURA_UTIL : 0;
          return (
            <g key={d.dia}>
              {altura > 0 && (
                <rect x={x + 0.3} y={ALTURA_UTIL - altura} width={LARGURA_DA_BARRA - 0.6} height={altura} fill={COR.neutroForte} />
              )}
              {d.zerado && (
                <rect x={x} y={ALTURA - FAIXA_ZERADO} width={LARGURA_DA_BARRA} height={FAIXA_ZERADO} fill={COR.perigo} opacity={0.75} />
              )}
            </g>
          );
        })}
      </svg>
      <p className="text-rotulo text-texto-2">
        <span aria-hidden="true" style={{ color: COR.neutroForte }}>▮</span> vendido ·{" "}
        <span aria-hidden="true" style={{ color: COR.perigo }}>▬</span> dias zerado ({zerados})
      </p>
    </div>
  );
}

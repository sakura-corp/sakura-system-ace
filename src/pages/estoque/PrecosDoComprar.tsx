import { Selo } from "@/components/Selo";
import { formatarMoeda, formatarPercentual } from "@/schemas/dinheiro";
import type { AltaDePreco, MargemBaixa } from "@/schemas/estoque";

/**
 * A margem com 1 casa, arredondada PRA BAIXO: arredondar pro mais perto
 * mostraria "10,0%" numa margem de 9,99% (que está na lista por ser menor
 * que 10%) e "-0,0%" numa negativa por 1 centavo. O `round` em milionésimos
 * antes tira a cauda do ponto flutuante (0,07 × 1000 = 70,00000000000001).
 */
function margemEmTexto(margem: number): string {
  const milesimos = Math.floor(Math.round(margem * 1e6) / 1000);
  return formatarPercentual(milesimos / 10);
}

/**
 * A aba "Preços" do Comprar (#1110): o que subiu de preço e o que está com
 * margem baixa. Só aviso: nenhum preço muda sozinho, e por isso não há botão
 * de pedido (o laranja é do "Gerar pedido", na aba Sugestão). As contas e a
 * ordem vêm prontas de `altasDePreco` e `margensBaixas` (src/schemas/estoque.ts).
 */
export function PrecosDoComprar({ altas, margens }: { altas: readonly AltaDePreco[]; margens: readonly MargemBaixa[] }) {
  return (
    <div className="min-w-0 space-y-4">
      <p className="text-corpo text-texto-2">
        Subiu: a última cotação veio 10% ou mais acima da anterior do mesmo fornecedor. Margem: o preço de venda de
        hoje contra o custo da última compra. Só aviso: nenhum preço muda sozinho.
      </p>

      <section aria-labelledby="precos-subiu" className="sakura-card min-w-0">
        <header className="border-b border-linha px-4 py-3">
          <h2 id="precos-subiu" className="font-titulo text-corpo font-semibold text-texto">
            Subiu de preço
          </h2>
        </header>
        {altas.length === 0 ? (
          <p className="px-4 py-3 text-corpo text-texto-2">Nenhuma peça subiu 10% ou mais na última cotação.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="sakura-tabela min-w-[40rem]">
              <thead>
                <tr>
                  <th scope="col">Peça</th>
                  <th scope="col">Fornecedor</th>
                  <th scope="col" className="text-right">Antes</th>
                  <th scope="col" className="text-right">Agora</th>
                  <th scope="col" className="text-right">Diferença</th>
                </tr>
              </thead>
              <tbody>
                {altas.map((a) => (
                  <tr key={`${a.peca_id}-${a.fornecedor.id}`}>
                    <td className="min-w-0">
                      <span className="font-medium break-words">{a.descricao}</span>
                      {a.maisBarato && (
                        <p className="text-rotulo text-texto-2">
                          {a.maisBarato.fornecedor.nome} cobra {formatarMoeda(a.maisBarato.preco)}
                        </p>
                      )}
                    </td>
                    <td className="min-w-0 break-words">{a.fornecedor.nome}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">{formatarMoeda(a.antes)}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">{formatarMoeda(a.agora)}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">
                      +{formatarMoeda(a.diferenca)} (+{formatarPercentual(a.percentual * 100)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="precos-margem" className="sakura-card min-w-0">
        <header className="border-b border-linha px-4 py-3">
          <h2 id="precos-margem" className="font-titulo text-corpo font-semibold text-texto">
            Margem baixa
          </h2>
        </header>
        {margens.length === 0 ? (
          <p className="px-4 py-3 text-corpo text-texto-2">Nenhuma peça com margem abaixo de 10%.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="sakura-tabela min-w-[40rem]">
              <thead>
                <tr>
                  <th scope="col">Peça</th>
                  <th scope="col">Fornecedor</th>
                  <th scope="col" className="text-right">Custo</th>
                  <th scope="col" className="text-right">Venda</th>
                  <th scope="col" className="text-right">Margem</th>
                </tr>
              </thead>
              <tbody>
                {margens.map((m) => (
                  <tr key={m.peca_id} className={m.negativa ? "bg-perigo/[0.06]" : undefined}>
                    <td className="min-w-0 font-medium break-words">{m.descricao}</td>
                    <td className="min-w-0 break-words">{m.fornecedor.nome}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">{formatarMoeda(m.custo)}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">{formatarMoeda(m.venda)}</td>
                    <td className="text-right tabular-nums">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {m.negativa && <Selo tipo="perigo" palavra="Negativa" />}
                        <span className="whitespace-nowrap">{margemEmTexto(m.margem)}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

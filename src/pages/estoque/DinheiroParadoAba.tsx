import { CartaoNumero } from "@/components/CartaoNumero";
import { formatarMoeda } from "@/schemas/dinheiro";
import { formatarQuantidade } from "@/schemas/quantidade";
import {
  REGRAS_PADRAO_DA_LOJA,
  type DinheiroParado,
  type LinhaDinheiroParado,
  type RegrasDaLoja,
} from "@/schemas/estoque";

/**
 * A aba "Dinheiro parado" do Comprar (#1109): quanto está preso em peça que
 * não sai, e quais peças são. A conta é de `montarDinheiroParado`
 * (src/schemas/estoque.ts); aqui só se mostra.
 */
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "AAAA-MM-DD" -> "DD/MM/AAAA". */
function dataBR(dia: string): string {
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}

/** O nome da peça como link pro cadastro dela. */
export function LinkDaPeca({
  pecaId,
  descricao,
  onAbrirPeca,
}: {
  pecaId: string;
  descricao: string;
  onAbrirPeca?: (pecaId: string) => void;
}) {
  if (!onAbrirPeca) return <span className="min-w-0 font-medium break-words">{descricao}</span>;
  return (
    <button
      type="button"
      onClick={() => onAbrirPeca(pecaId)}
      className="min-h-6 min-w-0 rounded text-left font-medium break-words text-texto underline underline-offset-2 hover:text-texto-2"
    >
      {descricao}
    </button>
  );
}

function GrupoDeLinhas({
  id,
  titulo,
  linhas,
  onAbrirPeca,
}: {
  id: string;
  titulo: string;
  linhas: readonly LinhaDinheiroParado[];
  onAbrirPeca?: (pecaId: string) => void;
}) {
  return (
    <section aria-labelledby={id} className="sakura-card min-w-0">
      <header className="border-b border-linha px-4 py-3">
        <h2 id={id} className="font-titulo text-corpo font-semibold text-texto">
          {titulo}
        </h2>
      </header>
      {linhas.length === 0 ? (
        <p className="px-4 py-3 text-corpo text-texto-2">Nenhuma peça neste grupo.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="sakura-tabela min-w-[36rem]">
            <thead>
              <tr>
                <th scope="col">Peça</th>
                <th scope="col" className="text-right">Tem</th>
                <th scope="col">Última saída</th>
                <th scope="col" className="text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.peca_id}>
                  <td className="min-w-0">
                    <LinkDaPeca pecaId={l.peca_id} descricao={l.descricao} onAbrirPeca={onAbrirPeca} />
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    {formatarQuantidade(l.saldo)}
                    {l.unidade ? ` ${l.unidade}` : ""}
                  </td>
                  <td className="whitespace-nowrap tabular-nums">{l.ultimaSaida ? dataBR(l.ultimaSaida) : "nunca"}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    {l.valor === null ? "sem custo" : formatarMoeda(l.valor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AbaDinheiroParado({
  dinheiro,
  onAbrirPeca,
  regras = REGRAS_PADRAO_DA_LOJA,
}: {
  dinheiro: DinheiroParado;
  onAbrirPeca?: (pecaId: string) => void;
  /** Os números da loja (#1111): "parado" e "sobrando". Sem eles, o padrão. */
  regras?: RegrasDaLoja;
}) {
  const { diasSemSaida, diasDeSobra } = regras;
  const vazio = dinheiro.parado.length === 0 && dinheiro.sobrando.length === 0;
  const meses = Math.round(diasDeSobra / 30);

  if (vazio) {
    return (
      <p className="text-corpo text-texto-2">
        Nenhum dinheiro parado: tudo vendeu nos últimos {diasSemSaida} dias
      </p>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <div>
        <div className="max-w-sm">
          <CartaoNumero titulo="Dinheiro parado" destaque>
            {formatarMoeda(dinheiro.total)}
            {/* Fonte do corpo e espaçamento normal: na fonte do número, apertada, o
                espaço some e saía "em1peça" (visto na foto). */}
            <span className="ml-2 font-sans text-corpo font-normal tracking-normal text-texto-2">
              em {plural(dinheiro.pecasNoTotal, "peça", "peças")}
            </span>
          </CartaoNumero>
        </div>
        {dinheiro.semCusto > 0 && (
          <p className="mt-2 text-rotulo text-texto-2">
            {dinheiro.semCusto === 1
              ? "1 peça sem custo não entra no total."
              : `${dinheiro.semCusto} peças sem custo não entram no total.`}
          </p>
        )}
      </div>

      <GrupoDeLinhas
        id="grupo-dinheiro-parado"
        titulo={`Sem venda há mais de ${diasSemSaida} dias`}
        linhas={dinheiro.parado}
        onAbrirPeca={onAbrirPeca}
      />
      <GrupoDeLinhas
        id="grupo-dinheiro-sobrando"
        titulo={`Estoque pra mais de ${meses} meses`}
        linhas={dinheiro.sobrando}
        onAbrirPeca={onAbrirPeca}
      />

      <p className="text-corpo text-texto-2">Ideias: não recomprar, fazer promoção, devolver ao fornecedor.</p>
    </div>
  );
}

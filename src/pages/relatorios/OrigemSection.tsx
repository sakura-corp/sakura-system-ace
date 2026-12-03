import { ChevronRight } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { AvisoDeAtencao } from "@/components/Aviso";
import { mensagemDeErro } from "@/lib/errors";
import { listarClientesDaOrigem } from "@/lib/relatorios";
import { formatarMoeda, formatarPercentual } from "@/schemas/dinheiro";
import {
  origemPorPeriodo,
  type ClienteDaOrigem,
  type DetalheDaOrigem,
  type OrdemDaOrigem,
} from "@/schemas/origemRelatorio";
import type { PeriodoRelacoes } from "@/schemas/relacoes";

/**
 * A aba "De onde vieram" de Relações (#1022): quanto cada origem ("De onde
 * veio", #1021) trouxe de clientes novos, de vendas e de dinheiro no período,
 * e quantos orçamentos de cada origem viraram OS. Toda conta está em
 * `src/schemas/origemRelatorio.ts`; aqui só a tabela.
 *
 * As OS vêm da página (as mesmas do resto de Relações, já da loja certa). Os
 * clientes são buscados aqui, só pra quem tem o módulo Clientes: pros outros
 * o banco devolveria uma lista vazia, que pareceria "nenhum cliente novo".
 */
export function OrigemSection({
  ordens,
  periodo,
  podeVerClientes,
}: {
  ordens: readonly OrdemDaOrigem[];
  periodo: PeriodoRelacoes;
  podeVerClientes: boolean;
}) {
  const [clientes, setClientes] = useState<ClienteDaOrigem[] | null>(null);
  const [erroClientes, setErroClientes] = useState<string | null>(null);
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(() => new Set());

  // Os clientes são da empresa (não da loja): uma busca só, ao abrir a aba.
  // `ativo` descarta a resposta que chega depois de a aba fechar.
  useEffect(() => {
    if (!podeVerClientes) return;
    let ativo = true;
    listarClientesDaOrigem()
      .then((lista) => {
        if (ativo) setClientes(lista);
      })
      .catch((err) => {
        if (!ativo) return;
        console.error("Erro ao carregar os clientes da origem:", err);
        setErroClientes(mensagemDeErro(err));
      });
    return () => {
      ativo = false;
    };
  }, [podeVerClientes]);

  const resultado = useMemo(
    () => origemPorPeriodo({ ordens, clientes: podeVerClientes ? clientes : null, periodo }),
    [ordens, clientes, podeVerClientes, periodo],
  );
  const carregandoClientes = podeVerClientes && clientes === null && !erroClientes;

  function alternar(chave: string) {
    setAbertas((atual) => {
      const nova = new Set(atual);
      if (nova.has(chave)) nova.delete(chave);
      else nova.add(chave);
      return nova;
    });
  }

  function celulasDosNumeros(n: DetalheDaOrigem) {
    return (
      <>
        <td className="text-right text-texto">
          {n.clientesNovos === null ? (carregandoClientes ? "…" : "—") : n.clientesNovos}
        </td>
        <td className="text-right text-texto">{n.vendas}</td>
        <td className="whitespace-nowrap text-right text-texto">{formatarMoeda(n.totalVendido)}</td>
        <td className="whitespace-nowrap text-right text-texto">{formatarMoeda(n.ticketMedio)}</td>
        <td className="whitespace-nowrap text-right text-texto-2">{formatarPercentual(n.percentualDoTotal)}</td>
      </>
    );
  }

  return (
    <div className="space-y-6">
      <section id="origem-vendas" className="sakura-card min-w-0 overflow-hidden">
        <div className="space-y-1 px-[1.125rem] pt-5 pb-3">
          <h2 id="titulo-origem-vendas" className="font-titulo text-subtitulo font-semibold text-texto">
            Quanto cada origem trouxe
          </h2>
          <p className="text-corpo text-texto-2">
            Pela origem marcada em cada OS e venda. Clique numa origem pra ver qual anúncio ou quem indicou.
          </p>
        </div>
        {!podeVerClientes && (
          <p className="px-[1.125rem] pb-3 text-rotulo text-texto-2">
            Clientes novos aparece pra quem tem acesso a Clientes.
          </p>
        )}
        {erroClientes && (
          <div className="px-[1.125rem] pb-3">
            <AvisoDeAtencao>
              Não deu pra contar os clientes novos: {erroClientes}. As vendas abaixo estão certas.
            </AvisoDeAtencao>
          </div>
        )}
        <div className="min-w-0 overflow-x-auto">
          <table className="sakura-tabela" aria-labelledby="titulo-origem-vendas">
            <thead>
              <tr>
                <th scope="col">Origem</th>
                <th scope="col" className="text-right">
                  Clientes novos
                </th>
                <th scope="col" className="text-right">
                  Vendas
                </th>
                <th scope="col" className="text-right">
                  Total vendido
                </th>
                <th scope="col" className="text-right">
                  Ticket médio
                </th>
                <th scope="col" className="text-right">
                  % do total
                </th>
              </tr>
            </thead>
            <tbody>
              {resultado.linhas.map((linha) => {
                const chave = linha.origem ?? "";
                const aberta = abertas.has(chave);
                const temDetalhe = linha.detalhes.length > 0;
                const idDoDetalhe = `detalhe-origem-${chave || "nao-informado"}`;
                return (
                  <Fragment key={chave}>
                    <tr>
                      <th scope="row" className="font-medium text-texto">
                        {temDetalhe ? (
                          <button
                            type="button"
                            aria-expanded={aberta}
                            aria-controls={aberta ? linha.detalhes.map((_, i) => `${idDoDetalhe}-${i}`).join(" ") : undefined}
                            onClick={() => alternar(chave)}
                            className="-ml-1 flex min-h-8 items-center gap-1 rounded-md px-1 text-left font-medium text-texto hover:text-acao-clara"
                          >
                            <ChevronRight
                              aria-hidden="true"
                              className={`size-4 shrink-0 transition-transform ${aberta ? "rotate-90" : ""}`}
                            />
                            {linha.rotulo}
                          </button>
                        ) : (
                          <span className="pl-5">{linha.rotulo}</span>
                        )}
                      </th>
                      {celulasDosNumeros(linha)}
                    </tr>
                    {aberta &&
                      linha.detalhes.map((d, i) => (
                        <tr key={`${chave}-${i}`} id={`${idDoDetalhe}-${i}`} className="bg-fundo">
                          <th scope="row" className="pl-10! font-normal text-texto-2">
                            {d.rotulo}
                          </th>
                          {celulasDosNumeros(d)}
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
              <tr>
                <th scope="row" className="font-semibold text-texto">
                  <span className="pl-5">Total</span>
                </th>
                <td className="text-right font-semibold text-texto">
                  {resultado.clientesNovos === null ? (carregandoClientes ? "…" : "—") : resultado.clientesNovos}
                </td>
                <td className="text-right font-semibold text-texto">{resultado.vendas}</td>
                <td className="whitespace-nowrap text-right font-semibold text-texto">
                  {formatarMoeda(resultado.totalVendido)}
                </td>
                <td className="whitespace-nowrap text-right font-semibold text-texto">{formatarMoeda(resultado.ticketMedio)}</td>
                <td className="whitespace-nowrap text-right font-semibold text-texto-2">
                  {formatarPercentual(resultado.vendas > 0 ? 100 : 0)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="origem-orcamentos" className="sakura-card min-w-0 overflow-hidden">
        <div className="space-y-1 px-[1.125rem] pt-5 pb-3">
          <h2 id="titulo-origem-orcamentos" className="font-titulo text-subtitulo font-semibold text-texto">
            Orçamentos por origem
          </h2>
          <p className="text-corpo text-texto-2">
            Os orçamentos feitos no período e quantos viraram OS: mostra a origem que só pergunta preço.
          </p>
        </div>
        {resultado.orcamentos.length === 0 ? (
          <p className="px-[1.125rem] pb-5 text-corpo text-texto-2">Nenhum orçamento feito neste período.</p>
        ) : (
          <div className="min-w-0 overflow-x-auto">
            <table className="sakura-tabela" aria-labelledby="titulo-origem-orcamentos">
              <thead>
                <tr>
                  <th scope="col">Origem</th>
                  <th scope="col" className="text-right">
                    Feitos
                  </th>
                  <th scope="col" className="text-right">
                    Aprovados
                  </th>
                  <th scope="col" className="text-right">
                    Aprovados (%)
                  </th>
                </tr>
              </thead>
              <tbody>
                {resultado.orcamentos.map((o) => (
                  <tr key={o.origem ?? ""}>
                    <th scope="row" className="font-medium text-texto">
                      {o.rotulo}
                    </th>
                    <td className="text-right text-texto">{o.feitos}</td>
                    <td className="text-right text-texto">{o.aprovados}</td>
                    <td className="whitespace-nowrap text-right text-texto-2">
                      {formatarPercentual(o.percentualAprovados)}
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

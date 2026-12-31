import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { TipoDeSelo } from "@/components/Selo";
import { Botao } from "@/components/Botao";
import { Valor, Variacao } from "@/components/Valor";
import { CartaoNumeroMovel, Esqueleto, Folha, GradeDeNumeros, SeloMovel, Tela } from "@/celular/pecas";
import { useAuth } from "@/contexts/AuthContext";
import { useCargaMaisNova } from "@/hooks/useCargaMaisNova";
import { useRecarregarQuandoVoltar } from "@/hooks/useRecarregarQuandoVoltar";
import { buscarCustoDasOrdens, listarMovimentosCaixa } from "@/lib/caixa";
import { listarContasPagar } from "@/lib/contasPagar";
import { diaBrasileiro, diaLocal, hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { listarOrdens } from "@/lib/ordensServico";
import { mensagemDaListaVazia, nomeDoMesAnterior } from "@/schemas/centralDoDia";
import { custoDaOrdemPeloBanco, type CustoDoBanco } from "@/schemas/metricasCaixa";
import {
  ehOsAberta,
  janelaDoMesAteODia,
  mesmaJanelaNoMesAnterior,
  metricasDoPeriodo,
  MODULOS_QUE_LEEM_O_CAIXA,
  mostraBlocosDeOS,
  movimentosDaJanela,
  variacoesPorCartao,
} from "@/schemas/painelInicio";
import type { MovimentoCaixa } from "@/types/caixa";
import { CARTAO_METRICA_DESCRICAO, CARTAO_METRICA_LABEL } from "@/types/configuracao";
import type { ContaPagar } from "@/types/contaPagar";
import { podeVerCusto, temPermissao, type ModuloChave } from "@/types/operador";
import { FORMA_PAGAMENTO_LABEL, nomeDocumento, type OrdemServico } from "@/types/os";
import { linhasDoInicio, montarPrecisaDeVoce, type LinhaPrecisa, type TipoDaLinha } from "./precisaDeVoce";

/** Quantos recebimentos a folha mostra: ela responde "o que entrou por último", não é o Caixa. */
const ULTIMOS_RECEBIMENTOS = 10;

/** Voltar pro app busca de novo, mas não a cada piscada: a carga lê o histórico da loja. */
const INTERVALO_DA_VOLTA_MS = 60_000;

const SELO: Record<TipoDaLinha, { tipo: TipoDeSelo; palavra: string }> = {
  carro_pronto: { tipo: "ok", palavra: "Pronto" },
  falta_preco: { tipo: "perigo", palavra: "Falta preço" },
  orcamento_sem_resposta: { tipo: "atencao", palavra: "Sem resposta" },
  conta_pagar_vencendo: { tipo: "atencao", palavra: "A pagar" },
};

interface Dados {
  /** O dia e as permissões da carga: mudou um deles, os números não valem mais. */
  valemPara: string;
  movimentos: MovimentoCaixa[];
  custos: CustoDoBanco;
  ordens: OrdemServico[];
  contas: ContaPagar[];
}

type FolhaAberta = "ganho" | "recebido" | "todas" | { conta: ContaPagar } | null;

function Linhas({ linhas, aoTocar }: { linhas: LinhaPrecisa[]; aoTocar: (linha: LinhaPrecisa) => void }) {
  return (
    <ul className="divide-y divide-linha">
      {linhas.map((linha) => (
        <li key={linha.chave}>
          <button
            type="button"
            onClick={() => aoTocar(linha)}
            className="flex min-h-14 w-full items-center gap-2 py-2.5 text-left active:bg-passar"
          >
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <SeloMovel {...SELO[linha.tipo]} />{" "}
                <span className="min-w-0 break-words text-corpo font-semibold text-texto">{linha.titulo}</span>
              </span>{" "}
              <span className="mt-1 block break-words text-rotulo text-texto-2">{linha.detalhe}</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-texto-2" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Uma linha "nome: valor" das folhas. */
function Parcela({ nome, valor, forte = false }: { nome: string; valor: number; forte?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
      <dt className={forte ? "text-corpo font-bold text-texto" : "text-corpo text-texto-2"}>{nome}</dt>
      <dd className={`text-corpo tabular-nums ${forte ? "font-bold" : "font-medium"}`}>
        <Valor valor={valor} />
      </dd>
    </div>
  );
}

/**
 * O Início do dono no celular (#1343): os números do mês e o que precisa dele.
 * As contas são as do Início do PC (`schemas/painelInicio.ts`), pra as duas
 * telas dizerem o mesmo número; aqui só se busca e se mostra.
 */
export function Dono() {
  const { lojaAtual, operador } = useAuth();
  const navigate = useNavigate();
  const lojaId = lojaAtual?.id;
  const { comecar, dadosSaoDaLoja } = useCargaMaisNova(lojaId);
  const [guardados, setGuardados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [folha, setFolha] = useState<FolhaAberta>(null);

  const veCusto = podeVerCusto(operador);
  // Quem não lê o Caixa inteiro recebe do banco um pedaço, e o pedaço somado mente.
  const veCaixa = MODULOS_QUE_LEEM_O_CAIXA.some((m) => temPermissao(operador, m));
  const veOS = mostraBlocosDeOS((m) => temPermissao(operador, m));
  const veContas = temPermissao(operador, "contas_pagar");

  const hoje = hojeLocal();
  const acessos = [veCaixa, veCusto, veOS, veContas].join();
  // Os da loja anterior nunca aparecem com o nome da nova (#927). Os de outro dia
  // ou de outra permissão dariam um número errado com cara de certo.
  const dados = dadosSaoDaLoja && guardados?.valemPara === `${hoje} ${acessos}` ? guardados : null;
  const ultimaCarga = useRef(0);

  const carregar = useCallback(async () => {
    setErro(null);
    const carga = comecar(lojaId);
    if (!carga) return;
    ultimaCarga.current = Date.now();
    const valemPara = `${hojeLocal()} ${acessos}`;
    try {
      const [movimentos, ordens, contas] = await Promise.all([
        veCaixa ? listarMovimentosCaixa(carga.lojaId) : [],
        veOS ? listarOrdens(carga.lojaId) : [],
        veContas ? listarContasPagar(carga.lojaId) : [],
      ]);
      // Sem o custo o ganho sairia inflado: se falhar, a tela mostra o erro.
      const custos: CustoDoBanco =
        veCaixa && veCusto
          ? await buscarCustoDasOrdens(movimentos.flatMap((m) => (m.ordem_servico_id ? [m.ordem_servico_id] : [])))
          : new Map();
      if (!carga.aindaEhAtual()) return;
      setGuardados({ valemPara, movimentos, ordens, contas, custos });
      carga.gravou();
    } catch (err) {
      if (!carga.aindaEhAtual()) return;
      console.error("Erro ao carregar o Início do dono:", err);
      setErro(mensagemDeErro(err));
    }
  }, [comecar, lojaId, acessos, veCaixa, veOS, veContas, veCusto]);

  useEffect(() => {
    setFolha(null); // a folha aberta era da loja de antes
    void carregar();
  }, [carregar, hoje]);
  // No celular o app fica aberto por dias: quem volta quer os números de agora.
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState === "visible" && Date.now() - ultimaCarga.current >= INTERVALO_DA_VOLTA_MS) void carregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => document.removeEventListener("visibilitychange", aoVoltar);
  }, [carregar]);
  useRecarregarQuandoVoltar(erro !== null, () => void carregar());

  const resumo = useMemo(() => {
    if (!dados) return null;
    const [ano, mes, dia] = hoje.split("-").map(Number);
    const referencia = new Date(ano, mes - 1, dia);
    const janela = janelaDoMesAteODia(referencia);
    const custoDaOrdem = custoDaOrdemPeloBanco(dados.custos);
    const atual = metricasDoPeriodo(dados.movimentos, janela, custoDaOrdem);
    const anterior = metricasDoPeriodo(dados.movimentos, mesmaJanelaNoMesAnterior(referencia), custoDaOrdem);
    return {
      atual,
      variacoes: variacoesPorCartao(atual, anterior),
      recebimentos: movimentosDaJanela(dados.movimentos, janela)
        .filter((m) => m.tipo === "entrada")
        .sort((a, b) => b.data.localeCompare(a.data))
        .slice(0, ULTIMOS_RECEBIMENTOS),
      osAbertas: dados.ordens.filter(ehOsAberta).length,
      precisa: montarPrecisaDeVoce({ ordens: dados.ordens, contasPagar: dados.contas, hoje }, (m: ModuloChave) =>
        temPermissao(operador, m),
      ),
    };
  }, [dados, hoje, operador]);

  function abrirLinha(linha: LinhaPrecisa) {
    if (linha.tipo === "conta_pagar_vencendo") setFolha({ conta: linha.conta });
    else void navigate(linha.rota);
  }

  // No cartão, só a porcentagem: o nome do mês não cabe em 360 px e fica na folha.
  const variacao = (cartao: "lucro_mes" | "vendas_mes", onde: "cartao" | "folha") =>
    resumo && resumo.variacoes[cartao] !== null ? (
      <Variacao
        percentual={resumo.variacoes[cartao]}
        subirEBom
        comparadoCom="o mesmo período do mês passado"
        contra={onde === "folha" ? nomeDoMesAnterior(hoje) : undefined}
      />
    ) : undefined;

  return (
    <>
      <Tela
        titulo="Início"
        avisos={
          erro
            ? [
                {
                  id: "carga",
                  tipo: "perigo",
                  palavra: "Não carregou",
                  texto: erro,
                  acao: { rotulo: "Tentar de novo", aoTocar: () => void carregar() },
                },
              ]
            : []
        }
      >
        {!lojaId && <p className="text-corpo text-texto-2">Você ainda não está em nenhuma loja. Fale com quem administra.</p>}
        {!resumo && !erro && lojaId && <Esqueleto />}
        {resumo && (
          <>
            <GradeDeNumeros>
              {veCaixa && veCusto && (
                <CartaoNumeroMovel
                  titulo={CARTAO_METRICA_LABEL.lucro_mes}
                  valor={resumo.atual.lucro}
                  variacao={variacao("lucro_mes", "cartao")}
                  aoTocar={() => setFolha("ganho")}
                />
              )}
              {veCaixa && (
                <CartaoNumeroMovel
                  titulo={CARTAO_METRICA_LABEL.vendas_mes}
                  valor={resumo.atual.vendas}
                  variacao={variacao("vendas_mes", "cartao")}
                  aoTocar={() => setFolha("recebido")}
                />
              )}
              {veOS && (
                <CartaoNumeroMovel
                  titulo="OS abertas"
                  valor={resumo.osAbertas}
                  formato="contagem"
                  aoTocar={() => void navigate("/os")}
                />
              )}
            </GradeDeNumeros>

            {(veOS || veContas) && (
              <section aria-labelledby="precisa-de-voce" className="sakura-card px-4 py-3">
                <h2 id="precisa-de-voce" className="text-subtitulo font-semibold text-texto">
                  Precisa de você{resumo.precisa.length > 0 && ` (${resumo.precisa.length})`}
                </h2>
                {resumo.precisa.length === 0 ? (
                  <p className="mt-1 text-corpo text-texto-2">{mensagemDaListaVazia(!(veOS && veContas))}</p>
                ) : (
                  <Linhas linhas={linhasDoInicio(resumo.precisa)} aoTocar={abrirLinha} />
                )}
                {resumo.precisa.length > linhasDoInicio(resumo.precisa).length && (
                  <Botao variante="secundario" tamanho="grande" className="w-full" onClick={() => setFolha("todas")}>
                    Ver todas
                  </Botao>
                )}
              </section>
            )}
          </>
        )}
      </Tela>

      {resumo && veCaixa && veCusto && folha === "ganho" && (
        <Folha titulo={CARTAO_METRICA_LABEL.lucro_mes} aoFechar={() => setFolha(null)}>
          <dl className="divide-y divide-linha">
            <Parcela nome="Recebido" valor={resumo.atual.vendas} />
            <Parcela nome="Menos custos e saídas" valor={resumo.atual.custos} />
            <Parcela nome="Ganho" valor={resumo.atual.lucro} forte />
          </dl>
          {variacao("lucro_mes", "folha")}
          <p className="mt-3 text-corpo text-texto-2">{CARTAO_METRICA_DESCRICAO.lucro_mes}</p>
        </Folha>
      )}

      {resumo && folha === "recebido" && (
        <Folha titulo="Últimos recebimentos" aoFechar={() => setFolha(null)}>
          <dl className="mb-3 rounded-xl border border-linha-forte px-3">
            <Parcela nome="Total do mês" valor={resumo.atual.vendas} forte />
          </dl>
          {variacao("vendas_mes", "folha")}
          {resumo.recebimentos.length === 0 ? (
            <p className="text-corpo text-texto-2">Nada recebido neste mês ainda.</p>
          ) : (
            <ul className="divide-y divide-linha">
              {resumo.recebimentos.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-3">
                  <span className="min-w-0 flex-[1_1_9rem]">
                    <span className="block break-words text-corpo font-medium text-texto">
                      {m.ordem_servico?.cliente?.nome ?? m.descricao ?? "Entrada no caixa"}
                    </span>
                    <span className="block text-rotulo text-texto-2">
                      {[
                        diaBrasileiro(diaLocal(m.data)).slice(0, 5),
                        m.ordem_servico && nomeDocumento(m.ordem_servico),
                        m.forma_pagamento && (FORMA_PAGAMENTO_LABEL[m.forma_pagamento] ?? m.forma_pagamento),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="text-corpo font-semibold tabular-nums">
                    <Valor valor={m.valor} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Folha>
      )}

      {resumo && folha === "todas" && (
        <Folha titulo={`Precisa de você (${resumo.precisa.length})`} aoFechar={() => setFolha(null)}>
          <Linhas linhas={resumo.precisa} aoTocar={abrirLinha} />
        </Folha>
      )}

      {resumo && folha !== null && typeof folha === "object" && (
        <Folha titulo={folha.conta.descricao} descricao="Conta a pagar" aoFechar={() => setFolha(null)}>
          <dl className="divide-y divide-linha">
            <Parcela nome={`Vencimento em ${diaBrasileiro(folha.conta.vencimento)}`} valor={folha.conta.valor} forte />
          </dl>
          <p className="mt-3 text-corpo text-texto-2">Pra marcar como paga, use o programa do computador.</p>
        </Folha>
      )}
    </>
  );
}

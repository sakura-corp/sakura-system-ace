import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Botao } from "@/components/Botao";
import { Valor, Variacao } from "@/components/Valor";
import { useNavegar } from "@/celular/navegacao";
import { CartaoNumeroMovel, Esqueleto, Folha, GradeDeNumeros, PlacaGrande, SeloMovel, Tela } from "@/celular/pecas";
import { useAuth } from "@/contexts/AuthContext";
import { useCargaMaisNova } from "@/hooks/useCargaMaisNova";
import { useRecarregarQuandoVoltar } from "@/hooks/useRecarregarQuandoVoltar";
import { buscarCustoDasOrdens, listarMovimentosCaixa } from "@/lib/caixa";
import { hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { listarOrdens } from "@/lib/ordensServico";
import { nomeDoMesAnterior, osProntaPraRetirar } from "@/schemas/centralDoDia";
import { custoDaOrdemPeloBanco, type CustoDoBanco } from "@/schemas/metricasCaixa";
import {
  diasDesde,
  ehOsAberta,
  janelaDoMesAteODia,
  mesmaJanelaNoMesAnterior,
  metricasDoPeriodo,
  moduloQueFaltaAoCartao,
  mostraBlocosDeOS,
  rotuloDeIdade,
  variacoesPorCartao,
} from "@/schemas/painelInicio";
import type { MovimentoCaixa } from "@/types/caixa";
import { CARTAO_METRICA_DESCRICAO, CARTAO_METRICA_LABEL } from "@/types/configuracao";
import { MODULOS, podeVerCusto, temPermissao } from "@/types/operador";
import { ehVendaBalcao, type OrdemServico } from "@/types/os";

/** Pátio maior que isto mostra só os primeiros, e o "Ver todos os N carros". */
const CARROS_A_VISTA = 5;

/** Voltar pro app busca de novo, mas não a cada piscada: a carga lê o histórico da loja. */
const INTERVALO_DA_VOLTA_MS = 60_000;

interface Dados {
  /** O dia e as permissões da carga: mudou um deles, os números não valem mais. */
  valemPara: string;
  /** A hora da carga, "12:00": a tela diz quando a atualização falha. */
  hora: string;
  movimentos: MovimentoCaixa[];
  custos: CustoDoBanco;
  ordens: OrdemServico[];
}

/** Os mesmos carros e a mesma ordem do "No pátio agora" do PC: em serviço, depois prontos, o mais antigo antes. */
function carrosDoPatio(ordens: readonly OrdemServico[]) {
  const comCarro = ordens
    .filter((o) => !!o.veiculo && !ehVendaBalcao(o))
    .sort((a, b) => (a.data_abertura < b.data_abertura ? -1 : 1));
  return { emServico: comCarro.filter(ehOsAberta), prontos: comCarro.filter(osProntaPraRetirar) };
}

/** Uma linha "nome: valor" da folha. */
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

function CartaoDoCarro({ ordem, hoje, aoTocar }: { ordem: OrdemServico; hoje: Date; aoTocar: (cartao: HTMLElement) => void }) {
  const carro = [ordem.veiculo?.marca, ordem.veiculo?.modelo].filter(Boolean).join(" ");
  return (
    <button
      type="button"
      onClick={(e) => aoTocar(e.currentTarget)}
      className="sakura-card block w-full min-w-0 p-3.5 text-left active:bg-passar"
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <PlacaGrande placa={ordem.veiculo?.placa || "Sem placa"} viaja={ordem.id} />{" "}
        {ehOsAberta(ordem) ? (
          <SeloMovel tipo="info" palavra="Em serviço" />
        ) : (
          <SeloMovel tipo="ok" palavra="Pronto pra retirar" />
        )}
      </span>{" "}
      {carro && <span className="mt-2 block break-words text-corpo font-semibold text-texto">{carro}</span>}{" "}
      <span className="mt-1 block break-words text-rotulo text-texto-2">
        {[ordem.cliente?.nome, `No pátio ${rotuloDeIdade(diasDesde(ordem.data_abertura, hoje))}`].filter(Boolean).join(" · ")}
      </span>
    </button>
  );
}

/**
 * O Início de quem é "Só consulta" no celular (#1353): os números do mês e o
 * pátio, sem nada que grave. As contas são as do Início do PC
 * (`schemas/painelInicio.ts`); aqui só se busca e se mostra.
 */
export function Consulta() {
  const { lojaAtual, operador } = useAuth();
  const navigate = useNavigate();
  const { irPara } = useNavegar();
  const lojaId = lojaAtual?.id;
  const { comecar, dadosSaoDaLoja } = useCargaMaisNova(lojaId);
  const [guardados, setGuardados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [folha, setFolha] = useState<"vendas_mes" | "lucro_mes" | null>(null);
  const [todosOsCarros, setTodosOsCarros] = useState(false);

  // Os números são do módulo Início; o pátio, de Ordens de Serviço.
  const veNumeros = temPermissao(operador, "painel");
  const veOS = mostraBlocosDeOS((m) => temPermissao(operador, m));
  // Quem não lê o Caixa inteiro recebe do banco um pedaço, e o pedaço somado mente.
  const faltaModulo = moduloQueFaltaAoCartao("vendas_mes", (m) => temPermissao(operador, m));
  const veCaixa = veNumeros && !faltaModulo;
  const veGanho = veCaixa && podeVerCusto(operador);

  const [hoje, setHoje] = useState(hojeLocal);
  const acessos = [veCaixa, veGanho, veOS].join();
  // Os da loja anterior nunca aparecem com o nome da nova (#927). Os de outro dia
  // ou de outra permissão dariam um número errado com cara de certo.
  const dados = dadosSaoDaLoja && guardados?.valemPara === `${hoje} ${acessos}` ? guardados : null;
  const ultimaCarga = useRef(0);
  const lista = useRef<HTMLUListElement>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    const carga = comecar(lojaId);
    if (!carga) return;
    ultimaCarga.current = Date.now();
    const valemPara = `${hoje} ${acessos}`;
    const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    try {
      const [movimentos, ordens] = await Promise.all([
        veCaixa ? listarMovimentosCaixa(carga.lojaId) : [],
        veOS ? listarOrdens(carga.lojaId) : [],
      ]);
      // Sem o custo o ganho sairia inflado: se falhar, a tela mostra o erro.
      const custos: CustoDoBanco = veGanho
        ? await buscarCustoDasOrdens(movimentos.flatMap((m) => (m.ordem_servico_id ? [m.ordem_servico_id] : [])))
        : new Map();
      if (!carga.aindaEhAtual()) return;
      setGuardados({ valemPara, hora, movimentos, ordens, custos });
      carga.gravou();
    } catch (err) {
      if (!carga.aindaEhAtual()) return;
      console.error("Erro ao carregar o Início do Só consulta:", err);
      setErro(mensagemDeErro(err));
    }
  }, [comecar, lojaId, hoje, acessos, veCaixa, veGanho, veOS]);

  // O dia virou: trocar o `hoje` tira os números de ontem na hora e já busca os novos.
  const atualizar = useCallback(() => {
    const agora = hojeLocal();
    if (agora !== hoje) setHoje(agora);
    else void carregar();
  }, [hoje, carregar]);

  useEffect(() => {
    // O que estava aberto era da loja de antes.
    setFolha(null);
    setTodosOsCarros(false);
    void carregar();
  }, [carregar]);
  // No celular o app fica aberto por dias: quem volta quer os números de agora.
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState !== "visible") return;
      if (hojeLocal() !== hoje || Date.now() - ultimaCarga.current >= INTERVALO_DA_VOLTA_MS) atualizar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => document.removeEventListener("visibilitychange", aoVoltar);
  }, [atualizar, hoje]);
  useRecarregarQuandoVoltar(erro !== null, atualizar);

  // O "Ver todos" some ao ser tocado: sem isto, o foco se perderia.
  useEffect(() => {
    if (todosOsCarros) lista.current?.children[CARROS_A_VISTA]?.querySelector("button")?.focus({ preventScroll: true });
  }, [todosOsCarros]);

  const resumo = useMemo(() => {
    if (!dados) return null;
    const [ano, mes, dia] = hoje.split("-").map(Number);
    const referencia = new Date(ano, mes - 1, dia);
    const custoDaOrdem = custoDaOrdemPeloBanco(dados.custos);
    const atual = metricasDoPeriodo(dados.movimentos, janelaDoMesAteODia(referencia), custoDaOrdem);
    const anterior = metricasDoPeriodo(dados.movimentos, mesmaJanelaNoMesAnterior(referencia), custoDaOrdem);
    return {
      referencia,
      atual,
      variacoes: variacoesPorCartao(atual, anterior),
      osAbertas: dados.ordens.filter(ehOsAberta).length,
      patio: carrosDoPatio(dados.ordens),
    };
  }, [dados, hoje]);

  // No cartão, só a porcentagem: o nome do mês não cabe em 360 px e fica na folha.
  const variacao = (cartao: "vendas_mes" | "lucro_mes", contra?: string) =>
    resumo && resumo.variacoes[cartao] !== null ? (
      <Variacao
        percentual={resumo.variacoes[cartao]}
        subirEBom
        comparadoCom="o mesmo período do mês passado"
        contra={contra}
      />
    ) : undefined;

  const carros = resumo ? [...resumo.patio.emServico, ...resumo.patio.prontos] : [];
  const aVista = todosOsCarros ? carros : carros.slice(0, CARROS_A_VISTA);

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
                  texto: dados ? `${erro} Os números abaixo são das ${dados.hora}.` : erro,
                  acao: { rotulo: "Tentar de novo", aoTocar: atualizar },
                },
              ]
            : []
        }
      >
        {!lojaId && <p className="text-corpo text-texto-2">Você ainda não está em nenhuma loja. Fale com quem administra.</p>}
        {lojaId && !veNumeros && !veOS && (
          <p className="text-corpo text-texto-2">
            Seu usuário não vê os números da loja nem o pátio. Se precisar deles, fale com quem administra.
          </p>
        )}
        {!resumo && !erro && lojaId && (veNumeros || veOS) && <Esqueleto />}

        {resumo && veNumeros && (
          <GradeDeNumeros>
            <CartaoNumeroMovel
              titulo={CARTAO_METRICA_LABEL.vendas_mes}
              valor={resumo.atual.vendas}
              variacao={variacao("vendas_mes")}
              semAcesso={faltaModulo ? `Sem acesso a ${MODULOS.find((m) => m.chave === faltaModulo)?.label}` : undefined}
              aoTocar={faltaModulo ? undefined : () => setFolha("vendas_mes")}
            />
            {veGanho && (
              <CartaoNumeroMovel
                titulo={CARTAO_METRICA_LABEL.lucro_mes}
                valor={resumo.atual.lucro}
                variacao={variacao("lucro_mes")}
                aoTocar={() => setFolha("lucro_mes")}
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
        )}

        {resumo && veOS && (
          <section aria-labelledby="no-patio" className="space-y-3 pt-2">
            <div>
              <h2 id="no-patio" className="text-subtitulo font-semibold text-texto">
                No pátio agora{carros.length > 0 && ` (${carros.length})`}
              </h2>
              <p className="mt-0.5 text-corpo text-texto-2">
                {carros.length === 0
                  ? "Nenhum carro no pátio agora."
                  : `${resumo.patio.emServico.length} em serviço · ${resumo.patio.prontos.length} pronto${
                      resumo.patio.prontos.length === 1 ? "" : "s"
                    } pra retirar`}
              </p>
            </div>
            {carros.length > 0 && (
              <ul ref={lista} className="space-y-3">
                {aVista.map((ordem) => (
                  <li key={ordem.id}>
                    <CartaoDoCarro
                      ordem={ordem}
                      hoje={resumo.referencia}
                      aoTocar={(cartao) => irPara(`/os/${ordem.id}`, cartao)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {aVista.length < carros.length && (
              <Botao variante="secundario" tamanho="grande" className="w-full" onClick={() => setTodosOsCarros(true)}>
                {`Ver todos os ${carros.length} carros`}
              </Botao>
            )}
          </section>
        )}
      </Tela>

      {resumo && folha && (folha === "lucro_mes" ? veGanho : veCaixa) && (
        <Folha titulo={CARTAO_METRICA_LABEL[folha]} aoFechar={() => setFolha(null)}>
          <dl className="divide-y divide-linha">
            {folha === "lucro_mes" ? (
              <>
                <Parcela nome="Recebido" valor={resumo.atual.vendas} />
                <Parcela nome="Menos custos e saídas" valor={resumo.atual.custos} />
                <Parcela nome="Ganho" valor={resumo.atual.lucro} forte />
              </>
            ) : (
              <Parcela nome="Total do mês" valor={resumo.atual.vendas} forte />
            )}
          </dl>
          {variacao(folha, nomeDoMesAnterior(hoje))}
          <p className="mt-3 text-corpo text-texto-2">{CARTAO_METRICA_DESCRICAO[folha]}</p>
        </Folha>
      )}
    </>
  );
}

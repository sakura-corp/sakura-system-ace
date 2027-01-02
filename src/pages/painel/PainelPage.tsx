import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, CircleCheck, Wrench } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { AreaRolavel } from "@/components/AreaRolavel";
import { LinkBotao } from "@/components/Botao";
import { MiniCalendario, type EventoCalendario } from "@/components/MiniCalendario";
import { VeiculoIcone } from "@/components/VeiculoIcone";
import { Valor, Variacao } from "@/components/Valor";
import { CartaoNumero } from "@/components/CartaoNumero";
import { useAuth } from "@/contexts/AuthContext";
import { feriadosNacionais } from "@/lib/feriados";
import { useCargaMaisNova } from "@/hooks/useCargaMaisNova";
import { mensagemDeErro } from "@/lib/errors";
import { buscarCustoDasOrdens, listarMovimentosCaixa } from "@/lib/caixa";
import { listarClientes } from "@/lib/clientes";
import { formatarMoeda } from "@/schemas/dinheiro";
import { custoDaOrdemPeloBanco, type CustoDoBanco } from "@/schemas/metricasCaixa";
import {
  DIAS_PARA_ALERTAR_OS,
  contasVencendoAte,
  diasDesde,
  hojeAteAgora,
  janelaDoMesAteODia,
  movimentosDaJanela,
  mesmaJanelaNoMesAnterior,
  metricasDoPeriodo,
  MODULOS_QUE_LEEM_O_CAIXA,
  mostraBlocosDeOS,
  moduloQueFaltaAoCartao,
  rotuloDeIdade,
  type HojeAteAgora,
  valoresPorCartao,
  variacoesPorCartao,
  SUBIR_E_BOM,
} from "@/schemas/painelInicio";
import { chaveData, diasDoCalendario } from "@/lib/calendario";
import { listarContasPagar } from "@/lib/contasPagar";
import {
  buscarConfiguracaoFiscal,
  buscarConfiguracaoPainelInicio,
  confirmarAliquotaCompetencia,
  confirmarTributosDoMes,
} from "@/lib/configuracoes";
import { AvisoAliquotaCompetencia } from "@/components/AvisoAliquotaCompetencia";
import { CartaoClientesPraChamar } from "@/components/CartaoClientesPraChamar";
import { CentralDoDia } from "@/components/CentralDoDia";
import { nomeDoMesAnterior, osProntaPraRetirar } from "@/schemas/centralDoDia";
import { serieDoMesPorDia } from "@/schemas/serieDoMes";
import { avisoAliquotaCompetencia } from "@/schemas/aliquotaCompetencia";
import { avisoTributosDoMes, semAliquotaDeTributos } from "@/schemas/avisoTributos";
import { AvisoTributosDoMes } from "@/components/AvisoTributosDoMes";
import { listarOrdens } from "@/lib/ordensServico";
import {
  CARTAO_METRICA_DESCRICAO,
  CARTOES_INICIO_PADRAO,
} from "@/types/configuracao";
import type { CartaoMetrica, ConfiguracaoFiscalLoja } from "@/types/configuracao";
import type { Cliente } from "@/types/cliente";
import type { ContaPagar } from "@/types/contaPagar";
import type { MovimentoCaixa } from "@/types/caixa";
import { MODULOS, podeVerCusto, temPermissao, type ModuloChave } from "@/types/operador";
import type { OrdemServico } from "@/types/os";

const TITULO_CARTAO: Record<CartaoMetrica, string> = {
  vendas_mes: "Recebido no mês",
  custos_mes: "Custos do mês",
  lucro_mes: "Ganho do mês",
  ticket_medio_mes: "Ticket médio",
  contas_pagar_vencendo: "Contas a pagar vencendo",
};

/** Reconstrói a data a partir de "YYYY-MM-DD", sem fuso no meio do caminho. */
function dataDaChave(chave: string): Date {
  const [ano, mes, dia] = chave.split("-").map(Number);
  return new Date(ano, mes - 1, dia);
}

const SEM_MOVIMENTOS: MovimentoCaixa[] = [];
const SEM_ORDENS: OrdemServico[] = [];
const SEM_CLIENTES: Cliente[] = [];
const SEM_CONTAS: ContaPagar[] = [];
const SEM_CUSTOS: CustoDoBanco = new Map();

export function PainelPage() {
  const { lojaAtual, operador } = useAuth();
  // #927: só a carga mais nova mexe na tela; e se a da loja nova der erro, os
  // dados guardados (da loja anterior) não aparecem.
  const { comecar, dadosSaoDaLoja } = useCargaMaisNova(lojaAtual?.id);
  const [movimentosGuardados, setMovimentos] = useState<MovimentoCaixa[]>([]);
  const [ordensGuardadas, setOrdens] = useState<OrdemServico[]>([]);
  const [clientesGuardados, setClientes] = useState<Cliente[]>([]);
  // Custo de cada OS dos lançamentos, calculado pelo banco (`custo_das_ordens`):
  // o Início não lê o cadastro de peças (#366).
  const [custoGuardado, setCustoDasOrdens] = useState<CustoDoBanco>(() => new Map());
  const [contasGuardadas, setContas] = useState<ContaPagar[]>([]);
  const [cartoesGuardados, setCartoesConfig] = useState<CartaoMetrica[]>(CARTOES_INICIO_PADRAO);
  const [fiscalGuardada, setConfigFiscal] = useState<ConfiguracaoFiscalLoja | null>(null);
  const movimentos = dadosSaoDaLoja ? movimentosGuardados : SEM_MOVIMENTOS;
  const ordens = dadosSaoDaLoja ? ordensGuardadas : SEM_ORDENS;
  const clientes = dadosSaoDaLoja ? clientesGuardados : SEM_CLIENTES;
  const custoDasOrdens = dadosSaoDaLoja ? custoGuardado : SEM_CUSTOS;
  const contas = dadosSaoDaLoja ? contasGuardadas : SEM_CONTAS;
  const cartoesConfig = dadosSaoDaLoja ? cartoesGuardados : CARTOES_INICIO_PADRAO;
  const configFiscal = dadosSaoDaLoja ? fiscalGuardada : null;
  const [confirmandoAliquota, setConfirmandoAliquota] = useState(false);
  const [confirmandoTributos, setConfirmandoTributos] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  // Só o carregamento (não o erro da alíquota): é o que deixa a Central do
  // dia sem as OS, as contas e o Caixa.
  const [falhouCarregar, setFalhouCarregar] = useState(false);

  const hoje = new Date();
  // Data como texto ("2026-09-11") pra usar de dependência dos useMemo: um
  // `new Date()` é um objeto novo a cada render e faria tudo recalcular
  // sempre.
  const chaveDeHoje = chaveData(hoje);

  // Qual mês o calendário está mostrando — só ele anda com as setas ‹ ›. Os
  // cartões continuam sempre no mês corrente: "Recebido no mês" mudando junto com
  // a navegação do calendário seria uma armadilha.
  // Quem não tem Contas a Pagar não recebe conta nenhuma do banco (migration
  // 0061) — então nem pergunta, e o cartão diz "sem acesso" em vez de R$ 0,00.
  const podeVerContas = temPermissao(operador, "contas_pagar");
  // Mesma coisa pro Caixa (migration 0062) — e aqui com um cuidado a mais:
  // quem tem só OS recebe do banco um PEDAÇO do Caixa (os lançamentos de OS).
  // Pedir e somar esse pedaço daria "Recebido no mês" errado com cara de certo.
  const podeVerCaixa = MODULOS_QUE_LEEM_O_CAIXA.some((m) => temPermissao(operador, m));
  // "Custos do mês" e "Ganho do mês" são feitos do custo das peças (#1327).
  const verCusto = podeVerCusto(operador);

  // Os aniversários do calendário vêm do cadastro de clientes, que desde a
  // migration 0069 só responde a quem tem o módulo Clientes. Sem ele, o
  // calendário simplesmente não mostra aniversários.
  const podeVerClientes = temPermissao(operador, "clientes");

  // "OS abertas" e "Veículos no pátio" só existem pra quem tem o módulo OS
  // (#367): sem ele, o banco não devolve OS, e os dois blocos somem.
  const podeVerOS = mostraBlocosDeOS((m) => temPermissao(operador, m));

  const [mesVisivel, setMesVisivel] = useState(() => ({
    ano: hoje.getFullYear(),
    mes: hoje.getMonth(),
  }));

  useEffect(() => {
    async function carregar() {
      const carga = comecar(lojaAtual?.id);
      if (!carga) {
        if (!lojaAtual) setCarregando(false);
        return;
      }
      setErro(null);
      setFalhouCarregar(false);
      try {
        const [
          movimentosCarregados,
          ordensCarregadas,
          clientesCarregados,
          contasCarregadas,
          cartoesCarregados,
          fiscalCarregada,
        ] = await Promise.all([
          podeVerCaixa ? listarMovimentosCaixa(carga.lojaId) : Promise.resolve([]),
          podeVerOS ? listarOrdens(carga.lojaId) : Promise.resolve([]),
          podeVerClientes ? listarClientes() : Promise.resolve([]),
          podeVerContas ? listarContasPagar(carga.lojaId) : Promise.resolve([]),
          buscarConfiguracaoPainelInicio(carga.lojaId),
          buscarConfiguracaoFiscal(carga.lojaId),
        ]);
        // Sem o custo o lucro sairia inflado: se falhar, a tela mostra o erro.
        const custos = podeVerCaixa && verCusto
          ? await buscarCustoDasOrdens(
              movimentosCarregados.flatMap((m) => (m.ordem_servico_id ? [m.ordem_servico_id] : [])),
            )
          : new Map();
        if (!carga.aindaEhAtual()) return;
        setMovimentos(movimentosCarregados);
        setCustoDasOrdens(custos);
        setOrdens(ordensCarregadas);
        setClientes(clientesCarregados);
        setContas(contasCarregadas);
        setCartoesConfig(cartoesCarregados);
        setConfigFiscal(fiscalCarregada);
        carga.gravou();
      } catch (err) {
        if (!carga.aindaEhAtual()) return;
        console.error("Erro ao carregar painel:", err);
        setErro(mensagemDeErro(err));
        setFalhouCarregar(true);
      } finally {
        if (carga.aindaEhAtual()) setCarregando(false);
      }
    }
    carregar();
  }, [lojaAtual, comecar, podeVerContas, podeVerCaixa, podeVerClientes, podeVerOS, verCusto]);

  const avisoAliquota = avisoAliquotaCompetencia(configFiscal, hoje);

  async function handleConfirmarAliquota() {
    if (!lojaAtual) return;
    setConfirmandoAliquota(true);
    try {
      await confirmarAliquotaCompetencia(lojaAtual.id, avisoAliquota.competencia);
      setConfigFiscal(await buscarConfiguracaoFiscal(lojaAtual.id));
    } catch (err) {
      console.error("Erro ao confirmar a alíquota da competência:", err);
      setErro(mensagemDeErro(err));
    } finally {
      setConfirmandoAliquota(false);
    }
  }

  const avisoTributos = avisoTributosDoMes(configFiscal, hoje);

  async function handleConfirmarTributos() {
    if (!lojaAtual) return;
    setConfirmandoTributos(true);
    try {
      await confirmarTributosDoMes(lojaAtual.id, avisoTributos.competencia);
      setConfigFiscal(await buscarConfiguracaoFiscal(lojaAtual.id));
    } catch (err) {
      console.error("Erro ao confirmar os tributos do mês:", err);
      setErro(mensagemDeErro(err));
    } finally {
      setConfirmandoTributos(false);
    }
  }

  // Toda conta de dinheiro desta tela vive em `schemas/painelInicio.ts` e
  // `schemas/metricasCaixa.ts`, como função pura testada. Aqui é só ligar os
  // fios — é o Início que já mostrou faturamento no lugar de lucro uma vez
  // (PROJETO_STATUS.md, seção 6, item 40).
  const { valores, variacoes, series } = useMemo(() => {
    const referencia = dataDaChave(chaveDeHoje);
    const custoDaOrdem = custoDaOrdemPeloBanco(custoDasOrdens);

    const atual = metricasDoPeriodo(
      movimentos,
      janelaDoMesAteODia(referencia),
      custoDaOrdem,
    );
    const anterior = metricasDoPeriodo(
      movimentos,
      mesmaJanelaNoMesAnterior(referencia),
      custoDaOrdem,
    );

    // O fio de cada cartão: o acumulado do mês, dia a dia (`schemas/serieDoMes.ts`).
    // Sem dados pra um fio honesto, vem `null` e o cartão fica sem ele.
    // Só os lançamentos do mês entram na série: filtra uma vez, e não uma por cartão
    // (o Caixa traz o histórico inteiro da loja).
    const doMes = movimentosDaJanela(movimentos, janelaDoMesAteODia(referencia));
    const series = Object.fromEntries(
      cartoesConfig.map((chave) => [chave, serieDoMesPorDia(doMes, referencia, custoDaOrdem, chave)]),
    ) as Partial<Record<CartaoMetrica, number[] | null>>;

    return {
      valores: valoresPorCartao(atual, contasVencendoAte(contas, referencia)),
      variacoes: variacoesPorCartao(atual, anterior),
      series,
    };
  }, [movimentos, custoDasOrdens, contas, chaveDeHoje, cartoesConfig]);

  const patio = useMemo(() => colunasDoPatio(ordens), [ordens]);
  // A conta vive em `schemas/painelInicio.ts`; aqui só se mostra. Só existe
  // pra quem tem o módulo OS (sem ele `ordens` vem vazio e o cartão some).
  // O "agora" é o momento em que as OS chegaram: a comparação vai até este
  // mesmo horário nas semanas anteriores (decisão da dona, 01/12). O
  // `chaveDeHoje` refaz a conta quando o dia vira com a tela aberta: sem ele, o
  // cartão seguiria mostrando o "hoje" de ontem enquanto o resto já é o dia novo.
  const hojeAteAgoraDaLoja = useMemo(
    () => hojeAteAgora(ordens, new Date()),
    // O `chaveDeHoje` não entra na conta, só diz quando refazê-la (o dia virou).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ordens, chaveDeHoje],
  );

  // Os eventos cobrem TODA a grade visível (42 dias), não só o mês corrente:
  // é isso que faz uma conta que vence dia 1º já aparecer no dia 31, no
  // pedaço apagadinho do mês que vem.
  const eventosDoCalendario = useMemo(() => {
    const dias = diasDoCalendario(mesVisivel.ano, mesVisivel.mes);
    const chavesVisiveis = new Set(dias.map(chaveData));

    const feriadosPorData = new Map<string, string>();
    for (const anoVisivel of new Set(dias.map((d) => d.getFullYear()))) {
      for (const feriado of feriadosNacionais(anoVisivel)) {
        feriadosPorData.set(feriado.data, feriado.nome);
      }
    }

    const eventos: EventoCalendario[] = [];

    for (const dia of dias) {
      const chave = chaveData(dia);
      const feriado = feriadosPorData.get(chave);
      if (feriado) {
        eventos.push({ data: chave, tipo: "feriado", nome: feriado });
      }
      for (const cliente of clientes) {
        if (!cliente.data_nascimento) continue;
        const [, mesNascimento, diaNascimento] = cliente.data_nascimento
          .split("-")
          .map(Number);
        if (mesNascimento - 1 === dia.getMonth() && diaNascimento === dia.getDate()) {
          eventos.push({
            data: chave,
            tipo: "aniversario",
            nome: `Aniversário de ${cliente.nome}`,
          });
        }
      }
    }

    for (const conta of contas) {
      if (conta.status !== "pendente") continue;
      if (!chavesVisiveis.has(conta.vencimento)) continue;
      const vencida = conta.vencimento < chaveDeHoje;
      eventos.push({
        data: conta.vencimento,
        tipo: vencida ? "conta_vencida" : "conta_a_vencer",
        nome: `${vencida ? "Venceu" : "Vence"}: ${conta.descricao} (${formatarMoeda(conta.valor)})`,
      });
    }

    return eventos;
  }, [mesVisivel, clientes, contas, chaveDeHoje]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-titulo text-titulo font-bold text-texto">Início</h1>
        <p className="text-corpo text-texto-2">Visão geral da loja, em tempo real</p>
      </header>

      {erro && (
        <p className="rounded-xl bg-perigo/[0.13] px-4 py-3 text-corpo text-perigo">{erro}</p>
      )}

      {!carregando && (
        <AvisoAliquotaCompetencia
          aviso={avisoAliquota}
          confirmando={confirmandoAliquota}
          onConfirmar={handleConfirmarAliquota}
        />
      )}

      {!carregando && (
        <AvisoTributosDoMes
          aviso={avisoTributos}
          semAliquota={semAliquotaDeTributos(configFiscal)}
          // Configurações é só do administrador: os outros veem o aviso, sem o botão.
          onConfirmar={operador?.admin ? handleConfirmarTributos : undefined}
          confirmando={confirmandoTributos}
          linkConfiguracoes={operador?.admin ? "/configuracoes" : undefined}
        />
      )}

      {carregando ? (
        <p className="text-corpo text-texto-2">Carregando...</p>
      ) : (
        <>
          {/* O que precisa de atenção hoje (#454). Os cartões abaixo não mudam. */}
          <CentralDoDia
            ordens={ordens}
            contasPagar={contas}
            movimentos={movimentos}
            clientes={clientes}
            dadosIncompletos={falhouCarregar}
          />

          {/* Quem chamar de volta (#1473): oportunidade, por isso fora da Central. */}
          <CartaoClientesPraChamar clientes={clientes} />

          {/* O número em destaque (o "Hoje até agora") fica em cima à esquerda,
              onde o olho bate primeiro. Abaixo de 1280 px de janela ele ocupa a
              linha toda e os cartões vêm embaixo, sem espremer o número. */}
          <div
            className={`grid gap-4 ${podeVerOS ? "grid-cols-3 min-[1280px]:grid-cols-4" : "grid-cols-3"}`}
          >
            {podeVerOS && (
              <section
                aria-label="Hoje até agora"
                className="col-span-3 min-w-0 min-[1280px]:col-span-1"
              >
                <CartaoHojeAteAgora dados={hojeAteAgoraDaLoja} falhou={falhouCarregar} />
              </section>
            )}
            {cartoesConfig.map((chave) => {
              const semCusto = !verCusto && (chave === "custos_mes" || chave === "lucro_mes");
              return (
              <CartaoValor
                key={chave}
                titulo={TITULO_CARTAO[chave]}
                explicacao={CARTAO_METRICA_DESCRICAO[chave]}
                valor={valores[chave]}
                variacao={semCusto ? null : variacoes[chave]}
                fio={semCusto ? null : (series[chave] ?? null)}
                semAcessoA={moduloQueFaltaAoCartao(chave, (m) => temPermissao(operador, m))}
                semCusto={semCusto}
                subirEBom={SUBIR_E_BOM[chave]}
                mesAnterior={nomeDoMesAnterior(chaveDeHoje)}
              />
              );
            })}
          </div>

          {/* Só pra quem pode abrir Relações — pros outros, o link levava a
              uma tela que a permissão não deixa abrir. Fica junto dos números
              de que ele fala (e não dentro de "OS abertas", como no conceito). */}
          {temPermissao(operador, "relatorios") && (
            <div className="-mt-3 flex justify-end">
              <LinkBotao
                to="/relatorios"
                variante="fantasma"
                tamanho="pequeno"
                icone={<ArrowRight aria-hidden="true" />}
                className="flex-row-reverse"
              >
                Ver relações completas
              </LinkBotao>
            </div>
          )}

          {/* O pátio e o calendário na mesma grade: o calendário tem altura fixa,
              e o pátio estica até a altura dele (nada pula ao trocar de mês). */}
          <div
            className={
              podeVerOS ? "grid grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)] gap-4" : "grid grid-cols-1 gap-4"
            }
          >
            {podeVerOS && <NoPatioAgora colunas={patio} hoje={hoje} />}

            <MiniCalendario
              ano={mesVisivel.ano}
              mes={mesVisivel.mes}
              eventos={eventosDoCalendario}
              aoMudarMes={(ano, mes) => setMesVisivel({ ano, mes })}
            />
          </div>
        </>
      )}
    </div>
  );
}

/** A altura fixa de cada coluna do pátio; o que passa dela rola por dentro. */
const ALTURA_DA_COLUNA_DO_PATIO_PX = 240;

export interface ColunasDoPatio {
  emServico: OrdemServico[];
  prontos: OrdemServico[];
}

/**
 * Separa os carros do pátio nas duas colunas. "Em serviço" é a OS em andamento;
 * "Pronto pra retirar" é a concluída e não faturada (a mesma regra do
 * `carro_pronto` da Central do dia). Venda de balcão e OS sem veículo não têm
 * carro no pátio, e a faturada já foi embora. O mais antigo vem primeiro: é o que está esperando
 * há mais tempo.
 */
export function colunasDoPatio(ordens: readonly OrdemServico[]): ColunasDoPatio {
  const doPatio = ordens
    // Sem veículo não há carro no pátio (o bloco antigo "Veículos no pátio" já
    // tirava): sem isto, um serviço avulso aparecia como um carro "—".
    .filter((o) => o.tipo !== "venda_balcao" && !!o.veiculo)
    .sort((a, b) => (a.data_abertura < b.data_abertura ? -1 : 1));
  return {
    emServico: doPatio.filter((o) => o.status === "em_andamento"),
    prontos: doPatio.filter(osProntaPraRetirar),
  };
}

/**
 * "No pátio agora": junta o que eram a tabela "OS abertas" e o bloco "Veículos
 * no pátio" (a mesma lista duas vezes). Duas colunas com o nome em cima: a cor
 * nunca avisa sozinha, cada título tem ícone e palavra.
 */
function NoPatioAgora({ colunas, hoje }: { colunas: ColunasDoPatio; hoje: Date }) {
  const navigate = useNavigate();
  const vazio = colunas.emServico.length === 0 && colunas.prontos.length === 0;
  return (
    <section className="sakura-card flex min-w-0 flex-col p-4" aria-label="No pátio agora">
      <h2 className="mb-3 font-titulo text-subtitulo font-semibold text-texto">
        No pátio agora
      </h2>
      {vazio ? (
        <div className="flex flex-1 flex-col items-start justify-start gap-3 py-2">
          <p className="text-corpo text-texto-2">Nenhum carro no pátio agora</p>
          <LinkBotao to="/ordens-servico" variante="secundario" tamanho="pequeno">
            Abrir uma OS
          </LinkBotao>
        </div>
      ) : (
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-4">
          <ColunaDoPatio
            titulo="Em serviço"
            cor="text-info"
            icone={<Wrench aria-hidden="true" className="size-4 shrink-0" />}
            carros={colunas.emServico}
            semNenhum="Nenhum carro em serviço"
            hoje={hoje}
            aoAbrir={(id) => navigate("/ordens-servico", { state: { abrirOrdemId: id } })}
          />
          <ColunaDoPatio
            titulo="Pronto pra retirar"
            cor="text-ok"
            icone={<CircleCheck aria-hidden="true" className="size-4 shrink-0" />}
            carros={colunas.prontos}
            semNenhum="Nenhum carro pronto"
            hoje={hoje}
            aoAbrir={(id) => navigate("/ordens-servico", { state: { abrirOrdemId: id } })}
          />
        </div>
      )}
    </section>
  );
}

function ColunaDoPatio({
  titulo,
  cor,
  icone,
  carros,
  semNenhum,
  hoje,
  aoAbrir,
}: {
  titulo: string;
  cor: string;
  icone: React.ReactNode;
  carros: OrdemServico[];
  semNenhum: string;
  hoje: Date;
  aoAbrir: (ordemId: string) => void;
}) {
  const lista = (
    <ul className="space-y-2 pr-3">
      {carros.map((ordem) => (
        <li key={ordem.id}>
          <button
            type="button"
            onClick={() => aoAbrir(ordem.id)}
            className="flex min-h-14 w-full flex-col items-start gap-2 rounded-2xl border border-linha bg-fundo/40 p-2 text-left transition-colors duration-150 hover:border-linha-forte hover:bg-passar/50 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acao motion-reduce:transition-none"
          >
            <VeiculoIcone
              tipo={ordem.veiculo?.tipo ?? null}
              cor={ordem.veiculo?.cor}
              className="h-10 w-16 shrink-0"
            />
            <span className="w-full min-w-0">
              <span className="block break-words text-corpo font-semibold text-texto">
                {ordem.cliente?.nome ?? "—"}
              </span>
              <span className="block break-words text-rotulo text-texto-2">
                {ordem.veiculo?.placa ?? "—"}
                {(ordem.veiculo?.marca || ordem.veiculo?.modelo) &&
                  ` · ${[ordem.veiculo?.marca, ordem.veiculo?.modelo].filter(Boolean).join(" ")}`}
              </span>
              <span className="block text-rotulo">
                <Idade desde={ordem.data_abertura} hoje={hoje} prefixo="No pátio" />
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <section className="flex min-w-0 flex-col" aria-label={titulo}>
      <h3 className={`mb-2 flex items-center gap-2 text-rotulo font-semibold ${cor}`}>
        {icone}
        <span>{titulo}</span>
        <span className="rounded-full bg-passar px-2 text-meta font-semibold text-texto">
          {carros.length}
          <span className="sr-only"> carros</span>
        </span>
      </h3>
      <div style={{ height: ALTURA_DA_COLUNA_DO_PATIO_PX }}>
        {carros.length === 0 ? (
          <p className="text-rotulo text-texto-3">{semNenhum}</p>
        ) : (
          // Sempre dentro da área que rola: em tela estreita o carro fica em pé
          // e 2 ou 3 já passam da altura fixa (a barra só aparece se precisar).
          <AreaRolavel>{lista}</AreaRolavel>
        )}
      </div>
    </section>
  );
}

/**
 * O cartão de destaque do Início: o vendido hoje, com a comparação com um dia
 * comum da mesma semana, até este mesmo horário, escrita em palavras e seta
 * (cor nunca sozinha). Sem histórico, só o vendido. A conta é de `hojeAteAgora` (schemas); aqui só se mostra.
 */
function CartaoHojeAteAgora({ dados, falhou }: { dados: HojeAteAgora; falhou: boolean }) {
  const { direcao, frase } = dados;
  const Seta = direcao === "acima" ? ArrowUp : direcao === "abaixo" ? ArrowDown : ArrowRight;
  const cor =
    direcao === "acima" ? "text-ok" : direcao === "abaixo" ? "text-perigo" : "text-texto-2";
  return (
    <CartaoNumero
      titulo="Hoje até agora"
      explicacao="Quanto as OS abertas hoje já venderam, comparado com a média dos mesmos dias da semana nas últimas 4 semanas, até este mesmo horário (só dos dias em que a loja vendeu)."
      destaque
      className="h-full"
      // Carga que falhou não vira "R$ 0,00" com cara de certo: o cartão diz
      // que não leu (o mesmo jeito do "sem acesso" dos outros cartões).
      semAcesso={falhou ? "Não deu pra carregar as OS" : undefined}
      variacao={
        direcao && frase ? (
          <span
            data-direcao={direcao}
            className={`inline-flex items-start gap-1 text-rotulo font-semibold ${cor}`}
          >
            <Seta aria-hidden="true" className="mt-0.5 size-[13px] shrink-0" strokeWidth={2.5} />
            <span>
              {direcao === "abaixo" ? "−" : ""}
              {frase}
            </span>
          </span>
        ) : (
          // Sem direção: ou ainda não há semanas pra comparar, ou, cedo, um dia
          // comum ainda não tinha vendido até esta hora (a frase vem da conta).
          <span className="text-rotulo text-texto-2">
            {frase ?? "Ainda sem semanas anteriores pra comparar"}
          </span>
        )
      }
    >
      <Valor valor={dados.vendidoHoje} />
    </CartaoNumero>
  );
}

/**
 * "há 3 dias" em vez de "09/09" — a data crua obriga a contar nos dedos, e um
 * carro parado no pátio é dinheiro parado. A partir de
 * `DIAS_PARA_ALERTAR_OS` a cor muda, que é o que faz alguém agir.
 */
function Idade({
  desde,
  hoje,
  prefixo,
}: {
  desde: string;
  hoje: Date;
  prefixo?: string;
}) {
  const dias = diasDesde(desde, hoje);
  const alerta = dias >= DIAS_PARA_ALERTAR_OS;
  return (
    <span
      className={alerta ? "font-medium text-atencao" : "text-texto-2"}
      title={`Desde ${new Date(desde).toLocaleDateString("pt-BR")}`}
    >
      {prefixo ? `${prefixo} ` : ""}
      {rotuloDeIdade(dias)}
    </span>
  );
}

function CartaoValor({
  titulo,
  explicacao,
  valor,
  variacao,
  subirEBom,
  mesAnterior,
  semAcessoA,
  semCusto,
  fio,
}: {
  titulo: string;
  /** O fio de gráfico: o acumulado do mês, dia a dia. `null` = sem dados pra desenhar. */
  fio: number[] | null;
  explicacao: string;
  valor: number;
  variacao: number | null;
  subirEBom: boolean;
  /** "outubro": o nome do mês com que a variação compara, escrito no cartão. */
  mesAnterior: string;
  /** O módulo que o operador não tem — aí o cartão mostra "—", não R$ 0,00. */
  semAcessoA: ModuloChave | null;
  /** Falta "Ver custo e lucro": a frase no lugar do número. */
  semCusto: boolean;
}) {
  return (
    <CartaoNumero
      titulo={titulo}
      explicacao={explicacao}
      fio={fio}
      semAcesso={
        semAcessoA
          ? `Sem acesso a ${MODULOS.find((m) => m.chave === semAcessoA)?.label ?? semAcessoA}`
          : semCusto
            ? 'Só com "Ver custo e lucro"'
            : undefined
      }
      variacao={
        // Sem com o que comparar, o cartão fica sem a linha da variação (e não
        // com uma faixa vazia embaixo do número).
        variacao === null ? undefined : (
          <Variacao
            percentual={variacao}
            subirEBom={subirEBom}
            comparadoCom="o mesmo período do mês passado"
            contra={mesAnterior}
          />
        )
      }
    >
      <Valor valor={valor} />
    </CartaoNumero>
  );
}

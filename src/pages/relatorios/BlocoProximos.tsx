import { useEffect, useMemo, useState } from "react";
import { AvisoDeAtencao, AvisoDeErro } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import { CartaoNumero } from "@/components/CartaoNumero";
import { Chips } from "@/components/Chips";
import { Explicacao } from "@/components/Explicacao";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { CartaoDeGrafico, GraficoDegraus } from "@/components/graficos";
import { hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { formatarMoeda } from "@/schemas/dinheiro";
import {
  calcularFluxoProjetado,
  PERIODOS_FLUXO,
  PERIODO_FLUXO_PADRAO,
} from "@/schemas/fluxoProjetado";
import {
  formatarMoedaCurta,
  fraseDoFluxo,
  pontosDoFluxo,
  saldoAPartirDoInformado,
} from "@/schemas/relacoes";
import { textoDoAtualizado } from "@/schemas/saldoInformado";
import type { ContaPagar } from "@/types/contaPagar";
import type { ContaReceber } from "@/types/contaReceber";
import type { SaldoInformado } from "@/types/saldoInformado";
import { JanelaQuantoTenho } from "./JanelaQuantoTenho";
import { TabelaDoFluxo, ValorDoFluxo } from "./TabelaDoFluxo";

const OPCOES = PERIODOS_FLUXO.map((dias) => ({ valor: dias, nome: `${dias} dias` }));

const EXPLICACAO_DAS_CONTAS =
  "Entra: as contas a receber ainda não recebidas que vencem no período; as vencidas contam em hoje. Sai: as contas a pagar ainda não pagas que vencem no período, e as recorrentes que ainda não foram criadas; as vencidas contam em hoje.";
const EXPLICACAO = `${EXPLICACAO_DAS_CONTAS} O gráfico começa do zero hoje: mostra quanto falta cobrir, não o saldo do banco. Cartão a receber ainda não entra nesta conta.`;
const EXPLICACAO_COM_INFORMADO = `${EXPLICACAO_DAS_CONTAS} O gráfico começa do "quanto tenho hoje" que foi informado (caixa + banco) e, dia a dia, soma o que entra e tira o que sai. Cartão a receber ainda não entra nesta conta.`;

/**
 * "Próximos 30 dias" (o período é 7, 30, 60 ou 90): vai faltar dinheiro?
 * Quando? O saldo em degraus, a partir de hoje: do "quanto tenho hoje" que o
 * dono informou (#1177), ou, sem ele, do zero ("quanto falta cobrir"). É
 * projeção: não usa o período lá de cima. Toda conta vem de `schemas/` (o
 * fluxo e o saldo). Quem lê e grava o "quanto tenho hoje" é a página.
 */
export function BlocoProximos({
  contasPagar,
  contasReceber,
  carregando,
  erro,
  saldoInformado = null,
  erroSaldoInformado = null,
  podeInformarSaldo = false,
  aoSalvarSaldo,
  aoApagarSaldo,
  hoje,
  className,
}: {
  /** null = quem está usando não tem o módulo Contas a Pagar. */
  contasPagar: ContaPagar[] | null;
  /** null = quem está usando não tem o módulo Contas a Receber. */
  contasReceber: ContaReceber[] | null;
  carregando: boolean;
  erro: string | null;
  /** O "quanto tenho hoje" da loja; `null` = não informado (começa do zero). */
  saldoInformado?: SaldoInformado | null;
  /** Não deu pra ler o "quanto tenho hoje": o cartão segue do zero, com um aviso. */
  erroSaldoInformado?: string | null;
  /** Só o admin da loja informa, muda e apaga. */
  podeInformarSaldo?: boolean;
  /** Grava o valor em reais (a página põe o dia de hoje). Lança o erro do banco. */
  aoSalvarSaldo?: (valor: number) => Promise<void>;
  /** Apaga o valor da loja. Lança o erro do banco. */
  aoApagarSaldo?: () => Promise<void>;
  /** "AAAA-MM-DD"; só os testes passam. */
  hoje?: string;
  className?: string;
}) {
  const [dias, setDias] = useState<number>(PERIODO_FLUXO_PADRAO);
  const diaDeHoje = hoje ?? hojeLocal();
  const nome = `Próximos ${dias} dias`;

  const fluxo = useMemo(
    () => calcularFluxoProjetado({ contasPagar, contasReceber, hoje: diaDeHoje, dias }),
    [contasPagar, contasReceber, diaDeHoje, dias],
  );
  const valorInformado = saldoInformado?.valor ?? null;
  const saldo = useMemo(() => saldoAPartirDoInformado(fluxo, valorInformado), [fluxo, valorInformado]);
  const pontos = useMemo(() => (saldo ? pontosDoFluxo(saldo, fluxo) : null), [saldo, fluxo]);
  const [editando, setEditando] = useState(false);
  const [apagando, setApagando] = useState(false);
  const [erroAoApagar, setErroAoApagar] = useState<string | null>(null);
  // O erro de apagar é do valor daquela loja: trocou a loja (ou o valor), ele some.
  const lojaDoValor = saldoInformado?.loja_id;
  useEffect(() => setErroAoApagar(null), [lojaDoValor]);
  const { confirmar, janela: janelaDeConfirmar } = useConfirmar();

  async function apagar() {
    if (!aoApagarSaldo) return;
    const sim = await confirmar({
      acao: "Apagar o quanto tenho hoje",
      explicacao:
        "O gráfico volta a começar do zero e a mostrar quanto falta cobrir. Dá pra informar de novo quando quiser.",
      botao: "Apagar valor",
    });
    if (!sim) return;
    setApagando(true);
    setErroAoApagar(null);
    try {
      await aoApagarSaldo();
    } catch (err) {
      console.error("Erro ao apagar o quanto tenho hoje:", err);
      setErroAoApagar(mensagemDeErro(err));
    } finally {
      setApagando(false);
    }
  }

  // Sem conseguir ler o valor, não se oferece gravar por cima dele às cegas.
  const podeEditar = podeInformarSaldo && !!aoSalvarSaldo && !erroSaldoInformado;
  // A linha do "quanto tenho hoje": o valor e quando foi informado, ou o
  // convite pro admin informar. E as janelas (o cartão não tem <form>).
  const linhaDoSaldo = (
    <div className="mb-4 flex flex-col gap-2">
      {erroSaldoInformado ? (
        <AvisoDeAtencao className="text-rotulo">
          Não deu pra ler quanto a loja tem hoje: {erroSaldoInformado}. O gráfico começa do zero.
        </AvisoDeAtencao>
      ) : saldoInformado ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <p className="text-corpo text-texto">
            <span className="text-texto-2">Quanto tenho hoje: </span>
            <span className="font-semibold tabular-nums">{formatarMoeda(saldoInformado.valor)}</span>
            <span className="text-texto-2"> · {textoDoAtualizado(saldoInformado.informado_em, diaDeHoje)}</span>
          </p>
          {podeEditar && (
            <span className="flex flex-wrap items-center gap-1">
              <Botao grava variante="fantasma" tamanho="pequeno" onClick={() => setEditando(true)}>
                Mudar o valor
              </Botao>
              {aoApagarSaldo && (
                <Botao grava variante="fantasma" tamanho="pequeno" onClick={apagar} ocupado={apagando}>
                  Apagar o valor
                </Botao>
              )}
            </span>
          )}
        </div>
      ) : podeEditar ? (
        <div>
          <Botao grava variante="fantasma" tamanho="pequeno" onClick={() => setEditando(true)}>
            Informar quanto tenho hoje
          </Botao>
        </div>
      ) : null}
      {erroAoApagar && <AvisoDeErro className="text-rotulo">Não deu pra apagar o valor: {erroAoApagar}</AvisoDeErro>}
      {editando && aoSalvarSaldo && (
        <JanelaQuantoTenho atual={saldoInformado} aoSalvar={aoSalvarSaldo} aoFechar={() => setEditando(false)} />
      )}
      {janelaDeConfirmar}
    </div>
  );

  const chips = <Chips rotulo="Período do fluxo" opcoes={OPCOES} valor={dias} aoEscolher={setDias} />;

  if (carregando) {
    return (
      <CartaoDeGrafico id="proximos-30-dias" nome={nome} titulo="Carregando as contas..." className={className}>
        <div aria-hidden="true" className="h-[272px] animate-pulse rounded-xl bg-linha motion-reduce:animate-none" />
      </CartaoDeGrafico>
    );
  }

  if (erro) {
    return (
      <CartaoDeGrafico
        id="proximos-30-dias"
        nome={nome}
        titulo="Não deu pra projetar os próximos dias"
        className={className}
      >
        <AvisoDeErro>
          Não deu pra carregar as contas: {erro}. Confira a internet e abra Relações de novo.
        </AvisoDeErro>
      </CartaoDeGrafico>
    );
  }

  const acoes = (
    <>
      {chips}
      <Explicacao titulo={nome} texto={saldo?.comecouDoInformado ? EXPLICACAO_COM_INFORMADO : EXPLICACAO} />
    </>
  );

  // Sem acesso a um dos módulos não há saldo: o aviso fica no lugar do gráfico.
  if (!saldo || !pontos) {
    return (
      <CartaoDeGrafico
        id="proximos-30-dias"
        nome={nome}
        titulo="Falta acesso pra projetar o saldo"
        acoes={acoes}
        className={className}
        tabela={<TabelaDoFluxo fluxo={fluxo} hoje={diaDeHoje} />}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <CartaoNumero
            titulo="Entra"
            semAcesso={fluxo.totalEntra === null ? "Sem acesso a Contas a Receber" : undefined}
          >
            <ValorDoFluxo valor={fluxo.totalEntra} />
          </CartaoNumero>
          <CartaoNumero
            titulo="Sai"
            semAcesso={fluxo.totalSai === null ? "Sem acesso a Contas a Pagar" : undefined}
          >
            <ValorDoFluxo valor={fluxo.totalSai} />
          </CartaoNumero>
        </div>
        <p className="mt-4 text-rotulo text-texto-2">
          O gráfico do saldo precisa de Contas a Pagar e de Contas a Receber.
        </p>
      </CartaoDeGrafico>
    );
  }

  // Loja nova (ou conta nenhuma no período): sem nada a pagar nem a receber, o
  // gráfico seria uma reta no zero com um título que não diz nada.
  if (fluxo.totalEntra === 0 && fluxo.totalSai === 0) {
    return (
      <CartaoDeGrafico
        id="proximos-30-dias"
        nome={nome}
        titulo={`Nada previsto pra entrar nem sair nos próximos ${dias} dias`}
        acoes={acoes}
        className={className}
        tabela={<TabelaDoFluxo fluxo={fluxo} hoje={diaDeHoje} />}
      >
        {linhaDoSaldo}
        <p className="text-corpo text-texto-2">
          Quando você cadastrar contas a pagar e a receber, o saldo em degraus aparece aqui, com o dia mais apertado.
        </p>
      </CartaoDeGrafico>
    );
  }

  return (
    <CartaoDeGrafico
      id="proximos-30-dias"
      nome={nome}
      titulo={fraseDoFluxo(saldo)}
      acoes={acoes}
      className={className}
      tabela={<TabelaDoFluxo fluxo={fluxo} hoje={diaDeHoje} />}
    >
      {linhaDoSaldo}
      <p className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-corpo text-texto">
        <span>
          <span className="text-texto-2">Entra </span>
          <span className="font-semibold tabular-nums">{formatarMoeda(fluxo.totalEntra ?? 0)}</span>
        </span>
        <span>
          <span className="text-texto-2">Sai </span>
          <span className="font-semibold tabular-nums">{formatarMoeda(fluxo.totalSai ?? 0)}</span>
        </span>
      </p>
      <GraficoDegraus
        dias={pontos.dias}
        maisBaixo={pontos.maisBaixo}
        fim={pontos.fim}
        nomeDoSaldo={saldo.comecouDoInformado ? "Saldo a partir do que tenho hoje" : "Saldo a partir de hoje"}
        formatarCurto={formatarMoedaCurta}
      />
    </CartaoDeGrafico>
  );
}

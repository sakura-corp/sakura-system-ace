import { podeVerCusto } from "@/types/operador";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Botao } from "@/components/Botao";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { useAuth } from "@/contexts/AuthContext";
import { mensagemDeErro } from "@/lib/errors";
import { useCargaMaisNova } from "@/hooks/useCargaMaisNova";
import { buscarCustoDasOrdens, criarMovimentoCaixa, listarMovimentosCaixa } from "@/lib/caixa";
import { listarCategoriasCaixa } from "@/lib/categoriasCaixa";
import { diaAteHoje, diaComSentido, hojeLocal } from "@/lib/datas";
import { avisar } from "@/lib/avisoQueSome";
import { listarFechamentosCaixa } from "@/lib/fechamentoCaixa";
import { fechamentoDoPedido, lerPedidoFecharCaixa, type PedidoFecharCaixa } from "@/schemas/centralDoDia";
import type { CategoriaCaixa } from "@/types/categoriaCaixa";
import type { MovimentoCaixa, NovoMovimentoCaixa } from "@/types/caixa";
import type { FechamentoCaixa } from "@/types/fechamentoCaixa";
import type { CustoDoBanco } from "@/schemas/metricasCaixa";
import { DiarioSection } from "./DiarioSection";
import { Aviso } from "@/components/Aviso";

export function CaixaPage() {
  const { lojaAtual, operador } = useAuth();
  const verCusto = podeVerCusto(operador);
  const [dia, setDia] = useState(() => hojeLocal());
  // O que está no campo "Dia" enquanto a pessoa digita um ano (#1287): o
  // Chromium solta o ano pela metade ("0002", "0020", "0202"); o Caixa só
  // segue um dia com sentido, e o campo volta pro dia do Caixa ao sair dele.
  const [diaDigitando, setDiaDigitando] = useState<string | null>(null);
  const ultimaTecla = useRef("");
  // O dia que o Caixa mostrava quando a digitação começou: sair do campo
  // com o ano pela metade volta pra ele, não pra um dia intermediário que
  // a digitação soltou no caminho (clique a clique, 11/12/2026).
  const diaAntesDeDigitar = useRef<string | null>(null);
  const [movimentos, setMovimentos] = useState<MovimentoCaixa[]>([]);
  // Custo de cada OS que aparece nos lançamentos, calculado pelo banco
  // (`custo_das_ordens`): o Caixa não lê o cadastro de peças (#366).
  const [custoDasOrdens, setCustoDasOrdens] = useState<CustoDoBanco>(() => new Map());
  const [categorias, setCategorias] = useState<CategoriaCaixa[]>([]);
  const [fechamentos, setFechamentos] = useState<FechamentoCaixa[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  // Só a carga mais nova mexe na tela (#927).
  const { comecar, dadosSaoDaLoja } = useCargaMaisNova(lojaAtual?.id);
  const location = useLocation();
  const navigate = useNavigate();
  // O "Fechar o caixa" da Central do dia (#856): o pedido que chegou, e o dia
  // que a janela do fechamento deve abrir (depois de conferir os fechamentos).
  const [pedido, setPedido] = useState<PedidoFecharCaixa | null>(null);
  const [fechamentoPedido, setFechamentoPedido] = useState<string | null>(null);

  // `silencioso`: recarrega por baixo, sem trocar a página pelo esqueleto
  // (depois de lançar, o filtro e o dia escolhidos continuam onde estavam).
  async function carregar(silencioso = false) {
    const carga = comecar(lojaAtual?.id);
    if (!carga) {
      if (!lojaAtual) setCarregando(false);
      return;
    }
    if (!silencioso) setCarregando(true);
    setErro(null);
    try {
      const [movimentosCarregados, categoriasCarregadas] = await Promise.all([
        listarMovimentosCaixa(carga.lojaId),
        listarCategoriasCaixa(),
      ]);
      if (!carga.aindaEhAtual()) return;
      // Sem o custo o lucro sairia inflado: se falhar, a tela mostra o erro.
      // Sem "Ver custo e lucro" (#1327) o banco recusa: nem pergunta.
      const custos: CustoDoBanco = verCusto
        ? await buscarCustoDasOrdens(
            movimentosCarregados.flatMap((m) => (m.ordem_servico_id ? [m.ordem_servico_id] : [])),
          )
        : new Map();
      if (!carga.aindaEhAtual()) return;
      setMovimentos(movimentosCarregados);
      setCustoDasOrdens(custos);
      setCategorias(categoriasCarregadas);
      carga.gravou();
      // O fechamento vem à parte e não derruba a tela: num banco que ainda
      // não recebeu a migration 0058, a tabela não existe — o Caixa continua
      // funcionando e a faixa de "banco desatualizado" já explica o resto.
      try {
        const listaFechamentos = await listarFechamentosCaixa(carga.lojaId);
        if (!carga.aindaEhAtual()) return;
        setFechamentos(listaFechamentos);
      } catch (err) {
        if (!carga.aindaEhAtual()) return;
        console.error("Erro ao carregar fechamentos de caixa:", err);
        setFechamentos([]);
      }
    } catch (err) {
      if (!carga.aindaEhAtual()) return;
      console.error("Erro ao carregar caixa:", err);
      setErro(mensagemDeErro(err));
    } finally {
      if (carga.aindaEhAtual()) setCarregando(false);
    }
  }

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lojaAtual?.id]);

  // Guarda o pedido e limpa o `state` na hora (mesmo jeito da OS): voltar pra
  // esta tela depois não abre o fechamento de novo.
  useEffect(() => {
    const novo = lerPedidoFecharCaixa(location.state);
    if (!novo) return;
    setPedido(novo);
    navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  // Com o caixa e os fechamentos carregados: o dia ainda aberto vira o dia da
  // página e abre a janela do fechamento nele; o já fechado (outra pessoa
  // fechou) fica no caixa de hoje, com um aviso. Aviso, nunca tranca.
  useEffect(() => {
    if (!pedido || carregando) return;
    // A carga falhou: o pedido é esquecido (o "Tentar de novo" não abre o
    // fechamento de surpresa bem depois).
    if (erro) {
      setPedido(null);
      return;
    }
    if (!dadosSaoDaLoja) return;
    setPedido(null);
    const destino = fechamentoDoPedido(fechamentos, pedido.fecharCaixaDia, hojeLocal());
    if ("aviso" in destino) {
      avisar(destino.aviso);
      return;
    }
    setDia(destino.abrir);
    setFechamentoPedido(destino.abrir);
  }, [pedido, carregando, dadosSaoDaLoja, fechamentos, erro]);

  async function handleSalvar(movimento: NovoMovimentoCaixa) {
    if (!lojaAtual) return;
    // A pergunta "lançar depois do fechamento?" é feita antes de abrir a
    // janela do lançamento (DiarioSection), com a janela do programa.
    await criarMovimentoCaixa(movimento, lojaAtual.id);
    await carregar(true);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 items-center gap-4">
          <BotaoVoltar />
          <div className="min-w-0">
            <h1 className="font-titulo text-titulo font-bold text-texto">Caixa Diário</h1>
            <p className="text-corpo text-texto-2">O dia do caixa: o saldo, o que entrou e o que saiu</p>
          </div>
        </div>
        <label className="sakura-rotulo w-44">
          Dia
          {/* Não passa de hoje (#1258): um lançamento feito olhando um dia futuro
              entraria no caixa de hoje. O `max` segura o calendário, mas não a
              seta, que dá a volta pro ano 0001 (#1287). Dia futuro ou sem
              sentido vira hoje; só um ano sendo digitado espera terminar. */}
          <input
            type="date"
            value={diaDigitando ?? dia}
            max={hojeLocal()}
            onKeyDown={(e) => {
              ultimaTecla.current = e.key;
            }}
            onChange={(e) => {
              const escolhido = e.target.value;
              if (!escolhido) return;
              const hoje = hojeLocal();
              // Digitando, o campo espera terminar: o Chromium solta um dia
              // válido a cada segmento (mês, dia, ano pela metade), e seguir
              // cada um fazia o Caixa passear por dias intermediários — e
              // sair do campo com um dia futuro digitado caía num deles, em
              // vez de hoje (clique a clique, 11/12/2026). Quem decide é a
              // saída do campo, abaixo. Calendário e seta não são dígito:
              // valem na hora, com a trava de hoje.
              if (/^\d$/.test(ultimaTecla.current)) {
                if (diaDigitando === null) diaAntesDeDigitar.current = dia;
                setDiaDigitando(escolhido);
                return;
              }
              setDiaDigitando(null);
              diaAntesDeDigitar.current = null;
              setDia(diaAteHoje(escolhido, hoje));
            }}
            onBlur={() => {
              if (diaDigitando === null) return;
              const hoje = hojeLocal();
              if (diaComSentido(diaDigitando, hoje)) {
                setDia(diaDigitando);
              } else if (/^\d{4}-\d{2}-\d{2}$/.test(diaDigitando) && diaDigitando > hoje) {
                // Dia futuro digitado inteiro vira hoje (#1258).
                setDia(hoje);
              } else {
                // Ano pela metade: volta pro dia que o Caixa mostrava.
                setDia(diaAntesDeDigitar.current ?? dia);
              }
              setDiaDigitando(null);
              diaAntesDeDigitar.current = null;
            }}
            className="sakura-campo sakura-campo-filtro"
          />
        </label>
      </header>

      {erro && (
        <Aviso tipo="perigo" role="alert" className="text-corpo">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="min-w-0">{erro}</span>
            <Botao tamanho="pequeno" onClick={() => carregar()}>
              Tentar de novo
            </Botao>
          </div>
        </Aviso>
      )}

      {carregando ? (
        <EsqueletoDoCaixa />
      ) : !dadosSaoDaLoja || !lojaAtual ? null : (
        <DiarioSection
          dia={dia}
          lojaId={lojaAtual.id}
          movimentos={movimentos}
          custoDasOrdens={custoDasOrdens}
          verCusto={verCusto}
          categorias={categorias}
          fechamentos={fechamentos}
          podeDesfazer={operador?.admin === true}
          onSalvar={handleSalvar}
          onAtualizado={() => carregar(true)}
          aoVoltarPraHoje={() => setDia(hojeLocal())}
          fechamentoPedido={fechamentoPedido}
          aoAbrirFechamentoPedido={() => setFechamentoPedido(null)}
        />
      )}
    </div>
  );
}

function Barra({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-md bg-linha-forte motion-reduce:animate-none ${className}`} />;
}

/**
 * O lugar da página enquanto os dados chegam: o saldo, os três números, a
 * lista e a lateral, na altura dos de verdade (a tela não pula quando eles
 * aparecem).
 */
function EsqueletoDoCaixa() {
  return (
    <div role="status" aria-busy="true" className="@container">
      <p className="sr-only">Carregando o caixa...</p>
      <div aria-hidden="true" className="flex flex-col gap-6 @4xl:flex-row @4xl:items-start">
        <div className="@container min-w-0 flex-1 space-y-6">
          <div className="sakura-card h-40 p-6">
            <Barra className="h-3 w-24" />
            <Barra className="mt-4 h-9 w-56" />
            <Barra className="mt-4 h-3 w-32" />
          </div>
          <div className="grid grid-cols-1 gap-4 @xl:grid-cols-3">
            {[0, 1, 2].map((n) => (
              <div key={n} className="sakura-card h-20 px-4 py-3">
                <Barra className="h-3 w-24" />
                <Barra className="mt-3 h-5 w-28" />
              </div>
            ))}
          </div>
          <div className="sakura-card h-[26rem] p-6">
            <Barra className="h-5 w-48" />
            <Barra className="mt-6 h-4 w-full" />
            <Barra className="mt-4 h-4 w-full" />
            <Barra className="mt-4 h-4 w-full" />
          </div>
        </div>
        <div className="w-full space-y-6 @4xl:w-80 @4xl:shrink-0">
          <div className="sakura-card h-40 p-6">
            <Barra className="h-4 w-40" />
          </div>
          <div className="sakura-card h-40 p-6">
            <Barra className="h-4 w-32" />
          </div>
          <div className="sakura-card h-32 p-6">
            <Barra className="h-4 w-36" />
          </div>
        </div>
      </div>
    </div>
  );
}

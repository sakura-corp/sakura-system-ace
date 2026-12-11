import { useEffect, useMemo, useState } from "react";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { Chips } from "@/components/Chips";
import { LinkPlaca } from "@/components/LinkPlaca";
import { LinhaDeLista } from "@/components/molde/LinhaDeLista";
import { MoldeLista } from "@/components/molde/MoldeLista";
import { Selo } from "@/components/Selo";
import { useAuth } from "@/contexts/AuthContext";
import { diaBrasileiro, diaLocal, hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { listarItensComGarantia, type ItemGarantia } from "@/lib/garantias";
import { diasAteVencer, garantiaVencida, vencimentoDaGarantia } from "@/schemas/garantia";
import { temPermissao } from "@/types/operador";

type FiltroStatus = "todos" | "dentro_do_prazo" | "vencida";

/** Até quantos dias antes de vencer a garantia fica amarela ("Vence logo"). */
const DIAS_DE_VENCE_LOGO = 30;

type LinhaDaGarantia = {
  item: ItemGarantia;
  vencimento: string;
  vencida: boolean;
  /** Dias até vencer (0 no último dia; negativo depois de vencida). */
  dias: number;
};

/** "Vence hoje", "Vence amanhã", "Vence em 5 dias", "Venceu ontem", "Venceu há 12 dias". */
function quandoVence(dias: number): string {
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  if (dias > 1) return `Vence em ${dias} dias`;
  if (dias === -1) return "Venceu ontem";
  return `Venceu há ${-dias} dias`;
}

/**
 * O selo da garantia (visual novo, regra 4: cor, ícone e palavra). Verde =
 * dentro do prazo; amarelo = vence nos próximos 30 dias; vermelho = vencida.
 */
function SeloDaGarantia({ vencida, dias }: { vencida: boolean; dias: number }) {
  if (vencida) return <Selo tipo="perigo" palavra="Vencida" />;
  if (dias <= DIAS_DE_VENCE_LOGO) return <Selo tipo="atencao" palavra="Vence logo" />;
  return <Selo tipo="ok" palavra="Dentro do prazo" />;
}

function casaComABusca({ item }: LinhaDaGarantia, termo: string): boolean {
  if (!termo) return true;
  const alvo = [item.peca?.descricao, item.ordem?.cliente?.nome, item.ordem?.veiculo?.placa]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("pt-BR");
  return alvo.includes(termo.toLocaleLowerCase("pt-BR"));
}

export function GarantiasPage() {
  const [itens, setItens] = useState<ItemGarantia[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [filtroStatus, setFiltroStatus] = useState<FiltroStatus>("todos");
  const [busca, setBusca] = useState("");
  const { operador } = useAuth();
  // A ficha do veículo é de Clientes e de Ordens de Serviço; quem só tem
  // Garantias vê a placa como texto, em vez de um atalho que daria em
  // "sem permissão".
  const podeVerFicha =
    temPermissao(operador, "clientes") || temPermissao(operador, "ordens_servico");

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      setItens(await listarItensComGarantia());
    } catch (err) {
      console.error("Erro ao carregar garantias:", err);
      setErro(mensagemDeErro(err));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  // A conta do vencimento é a mesma da ficha do veículo (schemas/garantia.ts)
  // — em dia de calendário, valendo o último dia inteiro.
  //
  // A ordem (#1095; #1079, item 7): as que ainda valem primeiro, a que vence
  // MAIS CEDO em cima (é a que pode voltar pro balcão logo); as vencidas no
  // fim, a que venceu por último em cima.
  const linhas = useMemo<LinhaDaGarantia[]>(() => {
    const hoje = hojeLocal();
    return itens
      .map((item) => {
        const prazoDias = item.peca?.prazo_garantia_dias ?? 0;
        const dataFechamento = item.ordem?.data_fechamento ?? "";
        const vencimento = vencimentoDaGarantia(dataFechamento, prazoDias);
        return {
          item,
          vencimento,
          vencida: garantiaVencida(vencimento, hoje),
          dias: diasAteVencer(vencimento, hoje),
        };
      })
      .sort((a, b) => {
        if (a.vencida !== b.vencida) return a.vencida ? 1 : -1;
        return a.vencida
          ? b.vencimento.localeCompare(a.vencimento)
          : a.vencimento.localeCompare(b.vencimento);
      });
  }, [itens]);

  const termo = busca.trim();
  const visiveis = linhas.filter((linha) => {
    if (filtroStatus === "dentro_do_prazo" && linha.vencida) return false;
    if (filtroStatus === "vencida" && !linha.vencida) return false;
    return casaComABusca(linha, termo);
  });

  const quantasNoPrazo = linhas.filter((l) => !l.vencida).length;

  // A aba sem nada diz o que apareceria ali; a lista vazia de verdade diz
  // onde se define o prazo.
  let fraseDoVazio =
    "Nenhuma peça vendida com garantia cadastrada ainda. Defina o prazo de garantia no cadastro do produto (aba Estoque → Produtos).";
  if (linhas.length > 0 && filtroStatus === "dentro_do_prazo") fraseDoVazio = "Nenhuma garantia dentro do prazo.";
  if (linhas.length > 0 && filtroStatus === "vencida") fraseDoVazio = "Nenhuma garantia vencida.";

  function linhaDaGarantia({ item, vencimento, vencida, dias }: LinhaDaGarantia) {
    const veiculo = item.ordem?.veiculo;
    const fechamento = item.ordem?.data_fechamento;
    const produto = item.peca?.descricao ?? "Produto apagado";
    return (
      <LinhaDeLista
        nome={produto}
        descricao={`a garantia de ${produto}`}
        inicio={
          // A placa (o que o mecânico olha primeiro). Sem veículo na OS, a
          // palavra no mesmo lugar, pra os nomes ficarem alinhados.
          <span className="flex w-28 justify-start">
            {veiculo && podeVerFicha ? (
              <LinkPlaca veiculoId={veiculo.id} placa={veiculo.placa} />
            ) : veiculo ? (
              <span className="text-rotulo font-semibold tracking-[0.08em] text-texto">{veiculo.placa}</span>
            ) : (
              <span className="text-rotulo text-texto-2">Sem veículo</span>
            )}
          </span>
        }
        detalhe={[
          item.ordem?.cliente?.nome ?? "Sem cliente",
          // data_fechamento tem hora: o dia é o LOCAL (item 34), nunca o slice do texto.
          fechamento ? `OS fechada em ${diaBrasileiro(diaLocal(fechamento))}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        lado={
          <div className="flex items-center gap-4">
            {/* O destaque da linha: quando vence, contra hoje (com o dia embaixo). */}
            <span className="flex w-40 flex-col items-end text-right">
              <span className={`text-corpo font-semibold ${vencida ? "text-perigo" : "text-texto"}`}>
                {quandoVence(dias)}
              </span>
              <span className="text-rotulo text-texto-2 tabular-nums">{diaBrasileiro(vencimento)}</span>
            </span>
            <span className="flex w-36 justify-start">
              <SeloDaGarantia vencida={vencida} dias={dias} />
            </span>
          </div>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center gap-3">
        <BotaoVoltar />
        <div className="min-w-0">
          <h1 className="font-titulo text-titulo font-bold text-texto">Garantias</h1>
          <p className="text-corpo text-texto-2">
            Peças vendidas com prazo de garantia definido no cadastro. A que vence primeiro fica em cima.
          </p>
        </div>
      </header>

      <MoldeLista
        rotulo="Garantias"
        estado={carregando ? "carregando" : erro ? "erro" : "pronto"}
        itens={visiveis}
        chave={({ item }) => item.id}
        linha={linhaDaGarantia}
        limite={50}
        busca={
          linhas.length > 0
            ? {
                valor: busca,
                aoMudar: setBusca,
                rotulo: "Buscar garantia",
                dica: "Produto, cliente ou placa",
              }
            : undefined
        }
        filtros={
          linhas.length > 0 && (
            <Chips
              rotulo="Situação da garantia"
              valor={filtroStatus}
              aoEscolher={setFiltroStatus}
              opcoes={[
                { valor: "todos", nome: `Todos (${linhas.length})` },
                { valor: "dentro_do_prazo", nome: `Dentro do prazo (${quantasNoPrazo})` },
                { valor: "vencida", nome: `Vencidas (${linhas.length - quantasNoPrazo})` },
              ]}
            />
          )
        }
        vazio={{ frase: fraseDoVazio }}
        erro={erro ? { mensagem: erro, tentarDeNovo: carregar } : undefined}
      />
    </div>
  );
}

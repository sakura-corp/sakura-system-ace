import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { BotaoWhatsapp } from "@/components/BotaoWhatsapp";
import { Dica } from "@/components/Dica";
import { ErroDeCarga } from "@/components/ErroDeCarga";
import { LinkPlaca } from "@/components/LinkPlaca";
import { LinhaDeLista } from "@/components/molde/LinhaDeLista";
import { ESPERA_DO_ESQUELETO_MS, MoldeLista, type PropsDoMoldeLista } from "@/components/molde/MoldeLista";
import { LINHAS_POR_LISTA_DO_PERFIL, MoldePerfil } from "@/components/molde/MoldePerfil";
import { Selo } from "@/components/Selo";
import { Valor } from "@/components/Valor";
import { useAuth } from "@/contexts/AuthContext";
import { useDepoisDe } from "@/hooks/useDepoisDe";
import { diaBrasileiro, diaLocal, diasEntre, hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { buscarFichaDoCliente, type FichaDoCliente } from "@/lib/fichaCliente";
import {
  comprasDoCliente,
  contaAtrasada,
  contasRecebidas,
  dividaDoCliente,
  formasDePagamento,
  resumoDoCliente,
  type ContaDaFicha,
  type ContaRecebida,
  type OrdemDaFichaDoCliente,
  type PagamentoDaOrdem,
} from "@/schemas/fichaCliente";
import { formatarMoeda } from "@/schemas/dinheiro";
import { tempoDesde } from "@/schemas/fichaVeiculo";
import { nomeOrdem, totalOrdem } from "@/types/os";
import { ehConsumidor } from "@/types/cliente";
import { temPermissao } from "@/types/operador";
import { contaAbatidaNaCorrecao } from "@/schemas/trocaFaturada";
import { SeloDoStatusDaOrdem } from "./SeloDoStatusDaOrdem";

/**
 * A ficha do cliente (#393), no molde de perfil da leva 8 (#1097):
 *
 *     ← Voltar
 *     Carlos Eduardo Lima                              [Editar cliente]
 *     (16) 99000-1122  [WhatsApp]
 *
 *     ┌ Total comprado ───────┐ ┌ Última visita ┐ ┌ Veículos ┐ ┌ Deve ──────┐
 *     │ R$ 730,00             │ │ 20/11/2026    │ │ 1        │ │ R$ 550,00  │
 *     │ em 2 compras faturadas│ │ há 10 dias    │ │ [ABC1D23]│ │ ⚠ atrasado │
 *     └───────────────────────┘ └───────────────┘ └──────────┘ └────────────┘
 *
 *     O que comprou: placa · OS · selo · dia      Forma         Total
 *     (6 linhas + "Ver todos", a largura inteira)
 *     O que deve (6 + "Ver todos")      Contas a receber já pagas (6 + "Ver todos")
 *
 * "Como pagou" deixou de ser uma lista à parte (#1079, item 6): a forma e as
 * parcelas viraram a coluna "Forma" de "O que comprou". As contas já pagas,
 * que moravam em "Como pagou", seguem numa lista própria (nada some).
 *
 * Só lê: receber uma conta continua sendo em Contas a Receber. As contas
 * moram em `schemas/fichaCliente.ts`, e a leitura (que só pergunta ao banco o
 * que cada módulo deixa) em `lib/fichaCliente.ts`.
 *
 * Cada parte respeita o módulo dela, e sem ele mostra "—" com a frase do
 * porquê, nunca "R$ 0,00" como se fosse verdade:
 *   - o que comprou: com Clientes ou Ordens de Serviço (a rota já exige um dos dois);
 *   - a forma de pagamento (e o atalho pra OS): só com Ordens de Serviço;
 *   - o que deve, e as contas já recebidas: só com Contas a Receber;
 *   - o telefone e o "Editar cliente": só com Clientes.
 */
export function FichaClientePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { operador, lojaAtual, lojasDisponiveis } = useAuth();
  const [ficha, setFicha] = useState<FichaDoCliente | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  // Muda pra buscar de novo ("Tentar de novo").
  const [tentativa, setTentativa] = useState(0);

  const podeVerCadastro = temPermissao(operador, "clientes");
  const podeVerOS = temPermissao(operador, "ordens_servico");
  const podeVerContas = temPermissao(operador, "contas_receber");

  useEffect(() => {
    let cancelado = false;
    async function carregar() {
      if (!id) {
        setCarregando(false);
        return;
      }
      setCarregando(true);
      setErro(null);
      // Sem isto, um erro ao trocar de cliente deixaria o anterior na tela.
      setFicha(null);
      try {
        const lida = await buscarFichaDoCliente(id, {
          clientes: podeVerCadastro,
          ordens: podeVerOS,
          contasReceber: podeVerContas,
        });
        if (!cancelado) setFicha(lida);
      } catch (err) {
        console.error("Erro ao carregar a ficha do cliente:", err);
        if (!cancelado) setErro(mensagemDeErro(err));
      } finally {
        if (!cancelado) setCarregando(false);
      }
    }
    carregar();
    return () => {
      cancelado = true;
    };
  }, [id, podeVerCadastro, podeVerOS, podeVerContas, tentativa]);

  const hoje = hojeLocal();

  const dados = useMemo(() => {
    if (!ficha) return null;
    const { ordens, contas } = ficha;
    const lojas = new Set([...ordens.map((o) => o.loja_id), ...(contas ?? []).map((c) => c.loja_id)]);
    return {
      compras: comprasDoCliente(ordens),
      resumo: resumoDoCliente(ordens),
      // `null` = sem o módulo: a consulta nem foi feita.
      divida: contas ? dividaDoCliente(contas, hoje) : null,
      recebidas: contas ? contasRecebidas(contas) : null,
      // A forma de cada OS faturada, pela OS: vira a coluna "Forma".
      pagamentos: new Map(formasDePagamento(ordens).map((p) => [p.ordemId, p])),
      // Só mostra de qual loja é cada linha quando há mais de uma — numa
      // empresa de loja única, a informação só ocuparia espaço.
      variasLojas: lojas.size > 1,
    };
  }, [ficha, hoje]);

  const esqueletoVisivel = useDepoisDe(ESPERA_DO_ESQUELETO_MS, carregando);

  function abrirOrdem(ordemId: string) {
    // `voltarAoFechar`: o Voltar da OS traz de volta pra esta ficha.
    navigate("/ordens-servico", { state: { abrirOrdemId: ordemId, voltarAoFechar: true } });
  }

  function nomeDaLoja(lojaId: string): string {
    return lojasDisponiveis.find((l) => l.id === lojaId)?.nome ?? "outra loja";
  }

  // Só dá pra abrir a OS da loja ativa: a tela de OS lista a loja ativa.
  function podeAbrir(ordem: Pick<OrdemDaFichaDoCliente, "loja_id">): boolean {
    return podeVerOS && ordem.loja_id === lojaAtual?.id;
  }

  // Volta pelo histórico: a ficha é aberta de Clientes, da OS, de Contas a
  // Receber e da ficha do veículo, e o certo é voltar pra onde se estava.
  const voltar = () => navigate(-1);
  const acimaDoNome = (
    <div className="flex items-center gap-2 text-rotulo text-texto-2">
      <BotaoVoltar onClick={voltar} />
      {/* A palavra também volta, pra quem clica nela. O teclado e o leitor de
          tela já têm o botão (que se chama "Voltar"), então ela fica fora dos dois. */}
      <span aria-hidden="true" onClick={voltar} className="cursor-pointer hover:text-texto">
        Voltar
      </span>
    </div>
  );

  if (carregando || !ficha || !dados) {
    return (
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-2">
          {acimaDoNome}
          <h1 className="font-titulo text-titulo font-bold text-texto">Ficha do cliente</h1>
        </div>
        {carregando ? (
          <EsqueletoDoPerfil visivel={esqueletoVisivel} />
        ) : erro ? (
          <ErroDeCarga mensagem={erro} tentarDeNovo={() => setTentativa((n) => n + 1)} />
        ) : (
          <p className="text-corpo text-texto-2">
            Cliente não encontrado. Ele pode ter sido excluído do cadastro.
          </p>
        )}
      </div>
    );
  }

  const { cliente, veiculos } = ficha;
  const { resumo, divida, recebidas, pagamentos, variasLojas } = dados;
  const lojaDaLinha = (lojaId: string) => (variasLojas ? nomeDaLoja(lojaId) : null);

  function linhaDaCompra(ordem: OrdemDaFichaDoCliente) {
    const nome = nomeOrdem(ordem.numero, ordem.tipo);
    const abre = podeAbrir(ordem);
    const detalhe = [diaBrasileiro(diaLocal(ordem.data_abertura)), lojaDaLinha(ordem.loja_id)]
      .filter(Boolean)
      .join(" · ");
    return (
      <LinhaDeLista
        nome={nome}
        descricao={`a ${nome}`}
        aoAbrir={abre ? () => abrirOrdem(ordem.id) : undefined}
        detalhe={
          <>
            <span className="mr-2 inline-flex align-middle">
              <SeloDoStatusDaOrdem status={ordem.status} />
            </span>
            {detalhe}
            {/* Sem o atalho, a linha diria nada: diz por quê. */}
            {podeVerOS && !abre && (
              <>
                {" · "}
                <Dica texto="A lista de OS mostra só a loja ativa: troque de loja, embaixo à esquerda, pra abrir esta OS.">
                  <span className="cursor-default underline decoration-dotted" tabIndex={0}>
                    outra loja
                  </span>
                </Dica>
              </>
            )}
          </>
        }
        inicio={
          // O lugar da placa fica reservado em toda linha: os nomes batem em coluna.
          <div className="flex w-24 items-center">
            {ordem.veiculo_id ? (
              <LinkPlaca veiculoId={ordem.veiculo_id} placa={ordem.placa || "sem placa"} />
            ) : (
              <span className="text-rotulo text-texto-2">{ordem.placa || "—"}</span>
            )}
          </div>
        }
        lado={
          <div className="flex items-center gap-6">
            <ColunaDaLinha rotulo="Forma" largura="w-44">
              {/* Sem o módulo, a forma nem chega: "—" pareceria "não gravada". */}
              {podeVerOS ? textoDaForma(pagamentos.get(ordem.id)) : "sem acesso às OS"}
            </ColunaDaLinha>
            <ColunaDaLinha rotulo="Total" largura="w-28 text-right">
              <Valor valor={totalOrdem(ordem.itens ?? [])} />
            </ColunaDaLinha>
          </div>
        }
      />
    );
  }

  function linhaDaConta(conta: ContaDaFicha) {
    const atrasada = contaAtrasada(conta, hoje);
    return (
      <LinhaDeLista
        nome={conta.descricao}
        descricao={`a conta ${conta.descricao}`}
        detalhe={[`vence ${diaBrasileiro(conta.vencimento)}`, lojaDaLinha(conta.loja_id)].filter(Boolean).join(" · ")}
        lado={
          <div className="flex items-center gap-6">
            <div className="w-28">
              {atrasada ? <Selo tipo="perigo" palavra="Atrasada" /> : <Selo tipo="atencao" palavra="Pendente" />}
            </div>
            <div className="w-28 text-right font-medium text-texto">
              <Valor valor={conta.valor} />
            </div>
          </div>
        }
      />
    );
  }

  function linhaDaRecebida(conta: ContaRecebida) {
    // Conta zerada por uma correção (#1195): não entrou dinheiro, então nada de "recebida em" nem R$ 0,00.
    const abatida = contaAbatidaNaCorrecao(conta);
    return (
      <LinhaDeLista
        nome={conta.descricao}
        descricao={`a conta ${conta.descricao}`}
        detalhe={[
          abatida ??
            (conta.diaRecebimento ? `recebida em ${diaBrasileiro(conta.diaRecebimento)}` : "recebida"),
          lojaDaLinha(conta.loja_id),
        ]
          .filter(Boolean)
          .join(" · ")}
        lado={
          <div className="w-28 text-right font-medium text-texto">
            {!abatida && <Valor valor={conta.valor} />}
          </div>
        }
      />
    );
  }

  const semContas = "Você não tem acesso a Contas a Receber.";

  const comprou = (
    <SecaoDoPerfil
      titulo={`O que comprou (${dados.compras.length === 1 ? "1 OS ou venda" : `${dados.compras.length} OS e vendas`})`}
      estado="pronto"
      itens={dados.compras}
      chave={(o) => o.id}
      linha={linhaDaCompra}
      vazio={{ frase: "Ainda não tem nenhuma OS nem venda." }}
    />
  );
  const deve = (
    <SecaoDoPerfil
      titulo="O que deve"
      estado="pronto"
      itens={divida?.pendentes ?? []}
      chave={(c) => c.id}
      linha={linhaDaConta}
      vazio={{ frase: divida ? "Nenhuma conta a receber pendente." : semContas }}
    />
  );
  const pagas = (
    <SecaoDoPerfil
      titulo="Contas a receber já pagas"
      estado="pronto"
      itens={recebidas ?? []}
      chave={(c) => c.id}
      linha={linhaDaRecebida}
      vazio={{ frase: recebidas ? "Nenhuma conta recebida ainda." : semContas }}
    />
  );

  return (
    // As listas ficam fora do `MoldePerfil` (que põe 2 lado a lado): "O que
    // comprou" tem as colunas Forma e Total e precisa da largura inteira; as
    // duas de contas, curtas, vão lado a lado embaixo dela.
    <div className="@container flex w-full min-w-0 flex-col gap-8">
    <MoldePerfil
      nome={cliente.nome}
      acimaDoNome={acimaDoNome}
      detalhe={
        // Sem o módulo Clientes o telefone nem chega (migration 0068):
        // "sem telefone cadastrado" seria mentira, então a linha some.
        podeVerCadastro ? (
          <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>{cliente.telefone || "Sem telefone cadastrado"}</span>
            <BotaoWhatsapp
              telefone={cliente.telefone}
              texto={`Olá, ${cliente.nome}!`}
              titulo="Abrir a conversa com o cliente no WhatsApp"
            />
          </span>
        ) : undefined
      }
      acaoPrincipal={
        // O Consumidor final não se edita pela tela de Clientes (ela nem o
        // lista): o botão levaria a um "não achei esse cliente".
        podeVerCadastro && !ehConsumidor(cliente.id)
          ? {
              rotulo: "Editar cliente",
              aoClicar: () => navigate("/clientes", { state: { editarClienteId: cliente.id } }),
            }
          : undefined
      }
      numeroPrincipal={{
        rotulo: "Total comprado",
        valor: <Valor valor={resumo.totalComprado} />,
        explicacao:
          "A soma das OS e vendas de balcão já faturadas dele, com desconto e sem os juros do cartão — o mesmo 'Total' da lista de OS. OS ainda em andamento e orçamentos não entram.",
        comparacao:
          resumo.faturadas === 0
            ? "nenhuma compra faturada ainda"
            : `em ${resumo.faturadas} ${resumo.faturadas === 1 ? "compra faturada" : "compras faturadas"}`,
      }}
      numerosDeApoio={[
        {
          rotulo: "Última visita",
          valor: resumo.ultimaVisita ? diaBrasileiro(resumo.ultimaVisita) : "—",
          explicacao:
            "O dia mais recente em que ele passou pela loja com uma OS ou uma venda. Visitas são os dias diferentes (duas no mesmo dia contam como uma). Orçamento não conta.",
          detalhe: resumo.ultimaVisita
            ? `${tempoDesde(diasEntre(resumo.ultimaVisita, hoje))} · ${resumo.visitas} ${resumo.visitas === 1 ? "visita" : "visitas"}`
            : "ainda não passou pela loja",
        },
        {
          rotulo: "Veículos",
          valor: String(veiculos.length),
          detalhe:
            veiculos.length === 0 ? (
              "nenhum cadastrado"
            ) : (
              <span className="mt-1 flex flex-wrap gap-2">
                {veiculos.map((v) => (
                  <LinkPlaca key={v.id} veiculoId={v.id} placa={v.placa || "sem placa"} />
                ))}
              </span>
            ),
        },
        {
          rotulo: "Deve",
          valor: divida ? <Valor valor={divida.totalEmAberto} /> : "—",
          explicacao:
            "A soma das contas a receber dele ainda pendentes, em todas as lojas que você alcança. Atrasada é a que venceu antes de hoje. Pra receber, use Contas a Receber.",
          detalhe: !divida ? (
            semContas
          ) : divida.atrasadas > 0 ? (
            <Selo tipo="perigo" palavra={`${formatarMoeda(divida.totalAtrasado)} atrasado`} />
          ) : divida.pendentes.length === 0 ? (
            "Não deve nada"
          ) : (
            "Nada atrasado"
          ),
        },
      ]}
    />
      {comprou}
      <div className="grid min-w-0 grid-cols-1 gap-8 @5xl:grid-cols-2">
        {deve}
        {pagas}
      </div>
    </div>
  );
}

/**
 * Uma lista do perfil: o título e o `MoldeLista` com as 6 mais recentes e o
 * "Ver todos" (o mesmo desenho das listas de dentro do `MoldePerfil`).
 */
function SecaoDoPerfil<T>({
  titulo,
  ...lista
}: { titulo: string } & Pick<PropsDoMoldeLista<T>, "estado" | "itens" | "chave" | "linha" | "vazio">) {
  const idDoTitulo = useId();
  return (
    <section aria-labelledby={idDoTitulo} className="flex min-w-0 flex-col gap-4">
      <h2 id={idDoTitulo} className="text-subtitulo font-semibold text-texto">
        {titulo}
      </h2>
      <MoldeLista {...lista} rotulo={titulo} limite={LINHAS_POR_LISTA_DO_PERFIL} />
    </section>
  );
}

/** "Pix · 3x", "Pix · à vista"; sem a forma gravada (ou sem o módulo), "—": "à vista" seria palpite. */
function textoDaForma(pagamento: PagamentoDaOrdem | undefined): string {
  if (!pagamento?.forma) return "—";
  return `${pagamento.forma} · ${pagamento.parcelas && pagamento.parcelas > 1 ? `${pagamento.parcelas}x` : "à vista"}`;
}

/**
 * Uma coluna à direita da linha, com o rótulo pequeno em cima (a lista não
 * tem cabeçalho): a largura fixa faz as colunas baterem de uma linha pra outra.
 */
function ColunaDaLinha({ rotulo, largura, children }: { rotulo: string; largura: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 ${largura}`}>
      <span className="block text-meta text-texto-2">{rotulo}</span>
      {/* Quebra em vez de cortar: "Pix + Cartão de crédito · 3x" inteiro. */}
      <span className="block text-rotulo font-medium break-words text-texto">{children}</span>
    </div>
  );
}

/**
 * O lugar do perfil, reservado desde o primeiro instante (a tela não pula
 * quando os dados chegam); as barras só aparecem depois de 0,4 s.
 */
function EsqueletoDoPerfil({ visivel }: { visivel: boolean }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-8">
      <span role="status" className="sr-only">
        Carregando a ficha do cliente…
      </span>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="sakura-card h-32 px-5 py-4">
            {visivel && (
              <div data-esqueleto="" className="animate-pulse motion-reduce:animate-none">
                <div className="h-3 w-1/3 rounded-md bg-linha-forte" />
                <div className="mt-4 h-6 w-2/3 rounded-md bg-linha-forte" />
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="sakura-card h-64" />
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileText } from "lucide-react";
import { AreaRolavel } from "@/components/AreaRolavel";
import { Botao } from "@/components/Botao";
import { BotaoWhatsapp } from "@/components/BotaoWhatsapp";
import { Explicacao } from "@/components/Explicacao";
import { Selo, type TipoDeSelo } from "@/components/Selo";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { listarContasReceber } from "@/lib/contasReceber";
import { listarFechamentosCaixa } from "@/lib/fechamentoCaixa";
import { listarModelosWhatsapp, registrarMensagemAberta, textoDoModelo } from "@/lib/modelosWhatsapp";
import { buscarContatoContabilidade, type ContatoContabilidade } from "@/lib/contabilidade";
import { gerarPacoteContabilidade, listarNotasComErro, listarNotasDoMesParaPacote } from "@/lib/notasFiscais";
import { carregarDadosDaSugestao } from "@/lib/sugestaoCompra";
import { ErroDeCarga } from "@/components/ErroDeCarga";
import {
  TEXTO_COMPRA_POUCO_HISTORICO,
  alcanceDaCentral,
  contaComoPendencia,
  limitarPorTipo,
  marcadoresDaCobranca,
  marcadoresDaContabilidade,
  marcadoresDoCarroPronto,
  mensagemDaListaVazia,
  mesDoPacote,
  MAXIMO_DE_ITENS_DO_CARTAO_DE_COMPRA,
  montarCartaoDeCompra,
  montarCentralDoDia,
  podarVistos,
  quantidadeComUnidade,
  textoDoItemDeCompra,
  textoDoTotalEstimado,
  type CartaoDeCompra,
  type DadosDaCompra,
  type EstadoDaCompra,
  type EstadoDoCartaoDeCompra,
  type ItemDoCartaoDeCompra,
  type Pendencia,
  type PedidoFecharCaixa,
  type PedidoPagarConta,
  type PedidoReceberConta,
  type PedidoVerNota,
  type TipoPendencia,
} from "@/schemas/centralDoDia";
import { preencherModelo } from "@/schemas/whatsapp";
import type { MovimentoCaixa } from "@/types/caixa";
import type { Cliente } from "@/types/cliente";
import type { ContaPagar } from "@/types/contaPagar";
import type { ContaReceber } from "@/types/contaReceber";
import type { FechamentoCaixa } from "@/types/fechamentoCaixa";
import type { NotaFiscalArquivo } from "@/types/notaFiscal";
import { temPermissao, type ModuloChave } from "@/types/operador";
import type { OrdemServico } from "@/types/os";

/**
 * A Central do dia (#454): o que precisa de atenção hoje, no Início.
 *
 * A regra (o que entra, em que ordem, os limites) mora em
 * `schemas/centralDoDia.ts`; aqui só se busca o que falta e se desenha. As OS,
 * as contas a pagar, os lançamentos do Caixa e os clientes vêm do Início, que
 * já os busca pros blocos dele (cada um só pra quem tem o módulo). Os botões
 * só abrem a ação: quem confirma é a pessoa.
 */

/**
 * O selo de cada linha (regra 4: todo aviso tem ícone e palavra junto da cor).
 * Vermelho é problema (nota com erro, caixa aberto, conta vencida), amarelo é
 * atenção, verde é o que está pronto, cinza é o que não é urgência.
 */
const SELO_DO_TIPO: Record<TipoPendencia, { tipo: TipoDeSelo; palavra: string; icone?: LucideIcon }> = {
  nota_com_erro: { tipo: "perigo", palavra: "Com erro" },
  caixa_sem_fechar: { tipo: "perigo", palavra: "Sem fechar" },
  conta_receber_vencida: { tipo: "perigo", palavra: "Vencida" },
  carro_pronto: { tipo: "ok", palavra: "Pronto" },
  conta_pagar_vencendo: { tipo: "atencao", palavra: "A pagar" },
  os_parada: { tipo: "atencao", palavra: "Parada" },
  // O cartão de compra se desenha por conta própria (CartaoDeCompra); o selo é só da marca "Zerado".
  o_que_comprar: { tipo: "perigo", palavra: "Zerado" },
  contabilidade_notas: { tipo: "neutro", palavra: "Contador", icone: FileText },
  contabilidade_extrato: { tipo: "neutro", palavra: "Contador", icone: FileText },
};

/** A altura de cada linha e quantas cabem à vista: o cartão tem sempre 4 linhas (pedido da dona, 14/11). */
const ALTURA_DA_LINHA_PX = 56;
const LINHAS_A_VISTA = 4;
const ALTURA_DO_CARTAO_PX = ALTURA_DA_LINHA_PX * LINHAS_A_VISTA;

/** Pra onde vai o "e mais N" de cada tipo. */
const TELA_DO_TIPO: Record<TipoPendencia, string> = {
  nota_com_erro: "/notas-fiscais",
  caixa_sem_fechar: "/caixa",
  conta_receber_vencida: "/contas-receber",
  carro_pronto: "/ordens-servico",
  conta_pagar_vencendo: "/contas-pagar",
  os_parada: "/ordens-servico",
  o_que_comprar: "/estoque",
  contabilidade_notas: "/notas-fiscais",
  contabilidade_extrato: "/caixa",
};

const EXPLICACAO =
  "O que precisa de atenção hoje, do mais urgente pro menos: nota com problema, caixa sem " +
  "fechar, conta a receber vencida, carro pronto esperando o cliente, conta a pagar dos " +
  "próximos 3 dias, OS em andamento há 3 dias ou mais, o que comprar esta semana (as peças da Sugestão de compra) e, do dia 1 ao " +
  "10, o pacote da contabilidade. Cada linha só aparece pra quem tem o módulo dela. Os botões " +
  "abrem a tela certa (a conta, o dia do caixa ou a nota já abertos); nada é feito sozinho.";

const ALTURA_DO_ITEM_DE_COMPRA_PX = 52;

/**
 * O "Visto" do cartão de compra fica só neste computador (sem banco): os ids
 * das peças da lista no momento do clique. Ler ou gravar pode falhar (janela
 * privada, armazenamento bloqueado): leitura que falha = `null`, o cartão aparece.
 */
const chaveDoVisto = (lojaId: string) => `ssace:central:compra-vista:${lojaId}`;

function lerVistosDaCompra(lojaId: string): readonly string[] | null {
  try {
    const bruto = localStorage.getItem(chaveDoVisto(lojaId));
    if (bruto === null) return null;
    const lista: unknown = JSON.parse(bruto);
    return Array.isArray(lista) && lista.every((id) => typeof id === "string") ? lista : null;
  } catch {
    return null;
  }
}

function gravarVistosDaCompra(lojaId: string | undefined, ids: readonly string[] | null) {
  if (!lojaId) return;
  try {
    if (ids === null) localStorage.removeItem(chaveDoVisto(lojaId));
    else localStorage.setItem(chaveDoVisto(lojaId), JSON.stringify(ids));
  } catch {
    // Não guardou: o cartão some nesta sessão e volta quando a tela abrir de novo.
  }
}

/** O espaço do cartão enquanto carrega: do tamanho do cartão cheio, pra nada pular. */
function EsqueletoDoCartaoDeCompra() {
  const bloco = "rounded bg-texto/[0.08] animate-pulse motion-reduce:animate-none";
  return (
    <div data-cartao-de-compra-carregando aria-busy="true" className="px-5 py-3">
      <span className="sr-only">Carregando o que comprar esta semana…</span>
      <div aria-hidden="true">
        <div className={`${bloco} mb-2 h-6 w-48`} />
        {Array.from({ length: MAXIMO_DE_ITENS_DO_CARTAO_DE_COMPRA }, (_, i) => (
          <div
            key={i}
            data-esqueleto-do-item
            className="flex items-center gap-3"
            style={{ height: ALTURA_DO_ITEM_DE_COMPRA_PX }}
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className={`${bloco} h-4 w-2/5`} />
              <div className={`${bloco} h-3 w-1/4`} />
            </div>
            <div className={`${bloco} h-5 w-20 shrink-0`} />
          </div>
        ))}
        <div className={`${bloco} mt-2 h-8 w-full`} />
      </div>
    </div>
  );
}

function ItemDeCompra({ item }: { item: ItemDoCartaoDeCompra }) {
  return (
    <li
      data-item-de-compra
      className="flex items-center gap-3"
      style={{ height: ALTURA_DO_ITEM_DE_COMPRA_PX }}
    >
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 truncate text-corpo font-semibold text-texto" title={item.descricao}>
            {item.descricao}
          </p>
          {item.zeradoEVendendo && (
            <span className="shrink-0">
              <Selo tipo="perigo" palavra="Zerado" />
            </span>
          )}
        </div>
        {/* Pro leitor de tela o número leva a unidade ("tem 6 unidades"). */}
        <p className="truncate text-rotulo text-texto-2">
          <span aria-hidden="true">{textoDoItemDeCompra(item)}</span>
          <span className="sr-only">{textoDoItemDeCompra(item, item.unidade)}</span>
        </p>
      </div>
      <p className="shrink-0 text-corpo font-bold text-texto">
        <span aria-hidden="true">comprar {item.comprar.toLocaleString("pt-BR")}</span>
        <span className="sr-only">comprar {quantidadeComUnidade(item.comprar, item.unidade)}</span>
      </p>
    </li>
  );
}

/**
 * O cartão "O que comprar esta semana" (#1103): as primeiras peças da Sugestão
 * de compra, com o total e um botão pra lista inteira. Os estados: carregando
 * (esqueleto), erro (só o erro), vazio e pouco histórico (o texto da issue).
 */
function CartaoDeCompra({
  compra,
  detalhe,
  aoVisto,
  aoTentarDeNovo,
  aoVerALista,
}: {
  compra: EstadoDoCartaoDeCompra;
  /** O texto de vazio ou de pouco histórico, já escolhido pela regra. */
  detalhe: string;
  aoVisto: (ids: readonly string[]) => void;
  aoTentarDeNovo: () => void;
  aoVerALista: () => void;
}) {
  if (compra.estado === "carregando") return <EsqueletoDoCartaoDeCompra />;
  if (compra.estado === "erro") {
    return (
      <div className="px-5 py-3">
        <ErroDeCarga mensagem={compra.mensagem} tentarDeNovo={aoTentarDeNovo} />
      </div>
    );
  }
  const cartao: CartaoDeCompra = compra.cartao;
  const comItens = cartao.itens.length > 0;
  return (
    <div role="group" aria-labelledby="central-compra-titulo" className="px-5 py-3">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h3 id="central-compra-titulo" className="min-w-0 text-corpo font-bold text-texto">
          O que comprar esta semana
        </h3>
        {comItens && (
          <Botao
            variante="secundario"
            tamanho="pequeno"
            title="Esconde este cartão até entrar peça nova na lista"
            onClick={() => aoVisto(cartao.idsDaLista)}
          >
            Visto
          </Botao>
        )}
      </div>
      {!comItens ? (
        <p className="mt-1 text-corpo text-texto-2">{detalhe}</p>
      ) : (
        <>
          <ul className="mt-1">
            {cartao.itens.map((item) => (
              <ItemDeCompra key={item.peca_id} item={item} />
            ))}
          </ul>
          {cartao.poucoHistorico && (
            <p className="mt-1 text-rotulo text-texto-2">{TEXTO_COMPRA_POUCO_HISTORICO}</p>
          )}
          <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="min-w-0 text-rotulo text-texto-2">
              {cartao.maisN > 0 && <span className="font-semibold text-texto">e mais {cartao.maisN}</span>}
              {cartao.maisN > 0 && " · "}
              {textoDoTotalEstimado(cartao)}
            </p>
            <Botao tamanho="pequeno" onClick={aoVerALista}>
              Ver a lista
            </Botao>
          </div>
        </>
      )}
    </div>
  );
}

export function CentralDoDia({
  ordens,
  contasPagar,
  movimentos,
  clientes,
  dadosIncompletos = false,
}: {
  ordens: OrdemServico[];
  contasPagar: ContaPagar[];
  movimentos: MovimentoCaixa[];
  /** Pro telefone do WhatsApp; vazia pra quem não tem o módulo Clientes. */
  clientes: Cliente[];
  /**
   * O Início não conseguiu carregar as OS, as contas a pagar ou o Caixa. Aí a
   * lista não pode dizer "nada pendente": ela só não sabe.
   */
  dadosIncompletos?: boolean;
}) {
  const { lojaAtual, operador } = useAuth();
  const navigate = useNavigate();
  const pode = (m: ModuloChave) => temPermissao(operador, m);
  const podeNotas = pode("notas_fiscais");
  const podeCaixa = pode("caixa");
  const podeReceber = pode("contas_receber");
  const podeEstoque = pode("estoque");
  const podeClientes = pode("clientes");
  const podeOS = pode("ordens_servico");
  const podeFornecedores = pode("fornecedores");
  const alcance = alcanceDaCentral(pode);

  const [notas, setNotas] = useState<NotaFiscalArquivo[]>([]);
  const [fechamentos, setFechamentos] = useState<FechamentoCaixa[]>([]);
  const [contasReceber, setContasReceber] = useState<ContaReceber[]>([]);
  // O que comprar anda por conta própria: lê 12 semanas de movimento e o resto da
  // central não espera por ele.
  const [leituraDaCompra, setLeituraDaCompra] = useState<
    { estado: "carregando" } | { estado: "erro"; mensagem: string } | { estado: "pronto"; dados: DadosDaCompra }
  >({ estado: "carregando" });
  const [vistos, setVistos] = useState<readonly string[] | null>(null);
  const [recargaDaCompra, setRecargaDaCompra] = useState(0);
  const [modelos, setModelos] = useState<Record<string, string>>({});
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  // `undefined` = ainda não buscou; `null` = a loja não tem contato.
  const [contato, setContato] = useState<ContatoContabilidade | null | undefined>(undefined);
  const [pacote, setPacote] = useState<{ feitos: number; total: number } | null>(null);
  const [avisoPacote, setAvisoPacote] = useState<{ erro: boolean; texto: string } | null>(null);
  // A loja de agora: o pacote que termina depois de uma troca de loja não
  // mexe na tela da loja nova (mesmo padrão do #974).
  const lojaAtualRef = useRef(lojaAtual?.id);
  useEffect(() => {
    lojaAtualRef.current = lojaAtual?.id;
    setPacote(null);
    setAvisoPacote(null);
  }, [lojaAtual?.id]);

  useEffect(() => {
    // Troca de loja no meio da busca: a resposta atrasada da loja anterior
    // não pode sobrescrever a desta.
    let cancelado = false;
    async function carregar() {
      setErro(null);
      if (!lojaAtual || !alcance.mostra) {
        setCarregando(false);
        return;
      }
      setCarregando(true);
      try {
        const lojaId = lojaAtual.id;
        const [n, f, cr, m] = await Promise.all([
          podeNotas ? listarNotasComErro(lojaId) : Promise.resolve([]),
          podeCaixa ? listarFechamentosCaixa(lojaId, 10) : Promise.resolve([]),
          podeReceber ? listarContasReceber(lojaId) : Promise.resolve([]),
          (podeClientes && (podeReceber || podeOS)) || podeNotas
            ? // Sem os modelos da loja, vale o texto padrão: não derruba a lista.
              listarModelosWhatsapp(lojaId).catch((err) => {
                console.error("Erro ao carregar os modelos de WhatsApp:", err);
                return {};
              })
            : Promise.resolve({}),
        ]);
        if (cancelado) return;
        setNotas(n);
        setFechamentos(f);
        setContasReceber(cr);
        setModelos(m);
      } catch (err) {
        if (cancelado) return;
        console.error("Erro ao carregar a Central do dia:", err);
        setErro(mensagemDeErro(err));
      } finally {
        if (!cancelado) setCarregando(false);
      }
    }
    carregar();
    return () => {
      cancelado = true;
    };
  }, [lojaAtual, alcance.mostra, podeNotas, podeCaixa, podeReceber, podeClientes, podeOS]);

  // O que comprar esta semana: só com o módulo Estoque (sem ele a pessoa nem
  // chega a perguntar ao banco). Troca de loja no meio: a resposta atrasada
  // da loja anterior não pode aparecer na desta.
  const lojaDaCompraId = lojaAtual?.id;
  useEffect(() => {
    if (!lojaDaCompraId || !podeEstoque) return;
    let cancelado = false;
    setLeituraDaCompra({ estado: "carregando" });
    setVistos(lerVistosDaCompra(lojaDaCompraId));
    carregarDadosDaSugestao(lojaDaCompraId, hojeLocal())
      .then((dados) => {
        if (cancelado) return;
        // O "Visto" esquece as peças que saíram da lista (foram compradas):
        // se uma delas voltar depois, é peça nova e o cartão reaparece.
        const ids = montarCartaoDeCompra(dados, hojeLocal()).idsDaLista;
        const guardados = lerVistosDaCompra(lojaDaCompraId);
        const podados = podarVistos(guardados, ids);
        if (guardados !== null && (podados?.length ?? 0) !== guardados.length) {
          gravarVistosDaCompra(lojaDaCompraId, podados);
        }
        setVistos(podados);
        setLeituraDaCompra({ estado: "pronto", dados });
      })
      .catch((err) => {
        if (cancelado) return;
        console.error("Erro ao carregar o que comprar esta semana:", err);
        setLeituraDaCompra({ estado: "erro", mensagem: mensagemDeErro(err) });
      });
    return () => {
      cancelado = true;
    };
  }, [lojaDaCompraId, podeEstoque, recargaDaCompra]);

  const hoje = hojeLocal();
  const compra: EstadoDaCompra = useMemo(
    () => (leituraDaCompra.estado === "pronto" ? { ...leituraDaCompra, vistos } : leituraDaCompra),
    [leituraDaCompra, vistos],
  );
  const pendencias = useMemo(
    () =>
      montarCentralDoDia(
        {
          hoje,
          notasComErro: notas,
          movimentos: podeCaixa ? movimentos : [],
          fechamentos,
          contasReceber,
          ordens,
          contasPagar,
          compra,
        },
        (m) => temPermissao(operador, m),
      ),
    [hoje, notas, movimentos, podeCaixa, fechamentos, contasReceber, ordens, contasPagar, compra, operador],
  );

  // O contato da contabilidade só é buscado quando a linha do pacote está na
  // lista (dia 1 a 7, com o módulo Notas fiscais), e uma vez por loja.
  const lojaDoContatoId = lojaAtual?.id;
  const temLinhaDoPacote = pendencias.some((p) => p.tipo === "contabilidade_notas");
  useEffect(() => {
    if (!lojaDoContatoId || !temLinhaDoPacote) return;
    let cancelado = false;
    setContato(undefined);
    buscarContatoContabilidade(lojaDoContatoId)
      .then((c) => {
        if (!cancelado) setContato(c);
      })
      .catch((err) => {
        // Sem o contato, a linha cai no "cadastrar o contato": não derruba a lista.
        console.error("Erro ao carregar o contato da contabilidade:", err);
        if (!cancelado) setContato(null);
      });
    return () => {
      cancelado = true;
    };
  }, [lojaDoContatoId, temLinhaDoPacote]);

  if (!alcance.mostra) return null;

  async function gerarPacote() {
    if (!lojaAtual) return;
    const loja = { id: lojaAtual.id, nome: lojaAtual.nome };
    const lojaId = loja.id;
    const mesmaLoja = () => lojaAtualRef.current === lojaId;
    setAvisoPacote(null);
    setPacote({ feitos: 0, total: 0 });
    try {
      const mes = mesDoPacote(hoje);
      const doMes = await listarNotasDoMesParaPacote(lojaId, mes);
      if (!mesmaLoja()) return;
      // `aindaValido`: trocou de loja enquanto os PDFs vinham, o .zip da
      // loja anterior não baixa (revisão do #1003; a tela já se cuidava, o
      // download não).
      const { semPdf, baixado } = await gerarPacoteContabilidade({
        loja,
        notas: doMes,
        mes,
        aoProgredir: (feitos, total) => {
          if (mesmaLoja()) setPacote({ feitos, total });
        },
        aindaValido: mesmaLoja,
      });
      if (!baixado || !mesmaLoja()) return;
      setAvisoPacote({
        erro: false,
        texto:
          semPdf > 0
            ? `Pacote baixado. ${semPdf} nota${semPdf === 1 ? "" : "s"} sem PDF (o LEIA-ME diz quais).`
            : "Pacote baixado.",
      });
    } catch (err) {
      console.error("Erro ao gerar o pacote da contabilidade:", err);
      if (mesmaLoja()) setAvisoPacote({ erro: true, texto: mensagemDeErro(err) });
    } finally {
      if (mesmaLoja()) setPacote(null);
    }
  }

  const { visiveis, escondidas } = limitarPorTipo(pendencias);
  const telefoneDe = (clienteId: string | undefined) =>
    clientes.find((c) => c.id === clienteId)?.telefone ?? null;

  function abrirOS(ordem: OrdemServico) {
    navigate("/ordens-servico", { state: { abrirOrdemId: ordem.id } });
  }

  function acoes(p: Pendencia) {
    switch (p.tipo) {
      case "nota_com_erro":
        return ir("/notas-fiscais", "Ver a nota", {
          verNotaId: p.nota.id,
          tipoDaNota: p.nota.tipo,
        } satisfies PedidoVerNota);
      case "caixa_sem_fechar":
        return ir("/caixa", "Fechar o caixa", { fecharCaixaDia: p.dia } satisfies PedidoFecharCaixa, true);
      case "conta_receber_vencida":
        return (
          <>
            {/* Sem o módulo Clientes o telefone não chega: o botão diria
                "cadastro sem telefone", que é mentira, então some (igual a
                Contas a Receber). */}
            {podeClientes && (
              <BotaoWhatsapp
                telefone={telefoneDe(p.conta.cliente_id)}
                texto={preencherModelo(
                  textoDoModelo(modelos, "cobranca"),
                  marcadoresDaCobranca(p.conta, lojaAtual?.nome),
                )}
                rotulo="Cobrar"
                titulo="Abrir a conversa no WhatsApp com a cobrança pronta"
                aoAbrir={() => {
                  if (!lojaAtual) return;
                  registrarMensagemAberta(
                    lojaAtual.id,
                    "cobranca",
                    p.conta.id,
                    telefoneDe(p.conta.cliente_id),
                    operador?.id ?? null,
                  );
                }}
              />
            )}
            {ir("/contas-receber", "Receber", { receberContaId: p.conta.id } satisfies PedidoReceberConta, true)}
          </>
        );
      case "carro_pronto":
        return (
          <>
            {podeClientes && (
              <BotaoWhatsapp
                telefone={telefoneDe(p.ordem.cliente_id)}
                texto={preencherModelo(
                  textoDoModelo(modelos, "carro_pronto"),
                  marcadoresDoCarroPronto(p.ordem, lojaAtual?.nome),
                )}
                rotulo="Avisar"
                titulo="Abrir a conversa no WhatsApp avisando que o carro está pronto"
                aoAbrir={() => {
                  if (!lojaAtual) return;
                  registrarMensagemAberta(
                    lojaAtual.id,
                    "carro_pronto",
                    p.ordem.id,
                    telefoneDe(p.ordem.cliente_id),
                    operador?.id ?? null,
                  );
                }}
              />
            )}
            <Botao tamanho="pequeno" onClick={() => abrirOS(p.ordem)}>
              Abrir a OS
            </Botao>
          </>
        );
      case "conta_pagar_vencendo":
        return ir("/contas-pagar", "Pagar", { pagarContaId: p.conta.id } satisfies PedidoPagarConta, true);
      case "os_parada":
        return (
          <Botao tamanho="pequeno" onClick={() => abrirOS(p.ordem)}>
            Abrir a OS
          </Botao>
        );
      case "o_que_comprar":
        // O cartão se desenha sozinho (CartaoDeCompra), com o "Ver a lista" dele.
        return null;
      case "contabilidade_notas":
        // Com a coluna estreita (a janela de 1024, #1250), os dois botões não
        // cabem lado a lado com o texto: o do WhatsApp fica só com o ícone e o
        // link só com "cadastrar". O nome inteiro continua pro leitor de tela
        // e na dica. A linha não cresce: o cartão mostra sempre 4 (14/11).
        return (
          <>
            <Botao tamanho="pequeno" onClick={gerarPacote} disabled={pacote !== null} ocupado={pacote !== null}>
              {pacote === null
                ? "Gerar o pacote"
                : pacote.total > 0
                  ? `Buscando PDF ${pacote.feitos} de ${pacote.total}…`
                  : "Preparando..."}
            </Botao>
            {contato?.whatsapp ? (
              <BotaoWhatsapp
                telefone={contato.whatsapp}
                texto={preencherModelo(
                  textoDoModelo(modelos, "contabilidade"),
                  marcadoresDaContabilidade(contato.nome, lojaAtual?.nome, mesDoPacote(hoje)),
                )}
                rotulo="Abrir conversa"
                soIconeNoEstreito
                titulo="Abrir a conversa no WhatsApp com a mensagem pronta (o pacote .zip você anexa)"
                aoAbrir={() => {
                  if (!lojaAtual) return;
                  registrarMensagemAberta(
                    lojaAtual.id,
                    "contabilidade",
                    mesDoPacote(hoje),
                    contato.whatsapp,
                    operador?.id ?? null,
                  );
                }}
              />
            ) : contato === undefined || !operador?.admin ? null : (
              <button
                type="button"
                onClick={() => navigate("/configuracoes")}
                title="cadastrar o WhatsApp do contador"
                className="whitespace-nowrap text-rotulo font-medium text-texto underline underline-offset-2"
              >
                cadastrar <span className="@max-[30rem]:sr-only">o WhatsApp do contador</span>
              </button>
            )}
            {avisoPacote && (
              <p
                role={avisoPacote.erro ? "alert" : "status"}
                className={`basis-full text-right text-rotulo ${avisoPacote.erro ? "text-perigo" : "text-ok"}`}
              >
                {avisoPacote.texto}
              </p>
            )}
          </>
        );
      case "contabilidade_extrato":
        // O extrato é do banco, não do programa: não há tela que resolva.
        return null;
    }
  }

  // `state`: o pedido pra a tela de destino abrir o item exato (#856); o
  // formato de cada um mora em schemas/centralDoDia.ts.
  function ir(para: string, rotulo: string, state?: object, grava = false) {
    return (
      <Botao tamanho="pequeno" grava={grava} onClick={() => navigate(para, { state })}>
        {rotulo}
      </Botao>
    );
  }

  // A capa conta o que pede atenção: o cartão de compra só entra quando há o que comprar.
  const total = pendencias.filter(contaComoPendencia).length;
  const estadoDoCartao = pendencias.find((p) => p.tipo === "o_que_comprar")?.compra.estado;
  const compraCarregando = estadoDoCartao === "carregando";
  const compraComErro = estadoDoCartao === "erro";
  const semNada = !erro && !carregando && visiveis.length === 0 && !dadosIncompletos;
  const capaEmDia = !erro && !carregando && total === 0 && !dadosIncompletos && !compraCarregando && !compraComErro;

  return (
    <>
      <section
        className="sakura-card grid overflow-hidden md:grid-cols-[minmax(15rem,19rem)_minmax(0,1fr)]"
        aria-labelledby="central-do-dia-titulo"
      >
        {/* A capa: a marca, o total e o que ele quer dizer. O total é de TODAS as
            pendências, não só das linhas à vista: ninguém acha que só existem as 4. */}
        <div
          data-capa-central
          className="sakura-capa-central sakura-grao flex flex-col justify-between p-6"
          style={{ minHeight: ALTURA_DO_CARTAO_PX }}
        >
          <div className="relative z-[2] flex items-center justify-between gap-2">
            <h2
              id="central-do-dia-titulo"
              tabIndex={-1}
              className="text-meta font-bold uppercase tracking-[0.2em] text-texto"
            >
              Central do dia
            </h2>
            <Explicacao titulo="Central do dia" texto={EXPLICACAO} />
          </div>
          <div className="relative z-[2]">
            {erro ||
            carregando ||
            (total === 0 && (dadosIncompletos || compraCarregando || compraComErro)) ? (
              <p className="font-titulo text-capa font-extrabold">
                {carregando || (compraCarregando && !erro && !dadosIncompletos) ? "…" : "—"}
              </p>
            ) : capaEmDia ? (
              // Com só parte dos módulos a pessoa não sabe da loja inteira: a capa não afirma
              // "Tudo em dia" (a lista ao lado já diz "nas áreas que você pode ver").
              <p className="font-titulo text-capa-curto font-extrabold">
                {alcance.parcial ? "Nada pendente" : "Tudo em dia"}
              </p>
            ) : (
              <>
                <p data-total-da-central className="font-titulo text-capa font-extrabold">
                  {total}
                </p>
                <p className="mt-2 text-subtitulo font-semibold leading-snug">
                  {total === 1 ? "coisa pede" : "coisas pedem"} a sua atenção hoje
                </p>
              </>
            )}
          </div>
        </div>

        {/* @container: a linha do pacote da contabilidade encolhe os botões
            quando esta coluna fica estreita (#1250, ver acoes()). */}
        <div className="@container min-w-0" style={{ height: ALTURA_DO_CARTAO_PX }}>
          {erro ? (
            <p className="m-5 rounded-xl bg-perigo/[0.13] px-3 py-2 text-perigo">{erro}</p>
          ) : carregando ? (
            <p className="p-5 text-corpo text-texto-2">Carregando...</p>
          ) : semNada ? (
            <p className="flex h-full items-center px-6 text-corpo text-texto-2">
              {mensagemDaListaVazia(alcance.parcial)}
            </p>
          ) : visiveis.length === 0 ? null : (
            <AreaRolavel>
              <ul>
                {visiveis.map((p, i) => {
                  const ultimoDoTipo = visiveis[i + 1]?.tipo !== p.tipo;
                  const sobra = ultimoDoTipo ? escondidas.get(p.tipo) : undefined;
                  const selo = SELO_DO_TIPO[p.tipo];
                  if (p.tipo === "o_que_comprar") {
                    return (
                      <li key={p.chave} className="border-b border-linha last:border-b-0">
                        <CartaoDeCompra
                          compra={p.compra}
                          detalhe={p.detalhe}
                          aoVisto={(ids) => {
                            gravarVistosDaCompra(lojaAtual?.id, ids);
                            setVistos(ids);
                            // O botão some junto com o cartão: o foco vai pro
                            // título da Central, e não pro começo da página.
                            requestAnimationFrame(() =>
                              document.getElementById("central-do-dia-titulo")?.focus(),
                            );
                          }}
                          aoTentarDeNovo={() => setRecargaDaCompra((n) => n + 1)}
                          aoVerALista={() =>
                            // Direto pra Estoque > Comprar (#1104); sem Fornecedores, só o Estoque.
                            podeFornecedores
                              ? navigate("/estoque", { state: { vista: "comprar" } })
                              : navigate("/estoque")
                          }
                        />
                      </li>
                    );
                  }
                  return (
                    <li key={p.chave} className="border-b border-linha last:border-b-0">
                      <div
                        data-linha-da-central
                        className="flex items-center gap-3 px-5"
                        style={{ height: ALTURA_DA_LINHA_PX }}
                      >
                        <span className="w-[6.75rem] shrink-0">
                          <Selo tipo={selo.tipo} palavra={selo.palavra} icone={selo.icone} />
                        </span>
                        <div className="min-w-0 flex-1" title={`${p.titulo} — ${p.detalhe}`}>
                          <p className="truncate text-corpo font-semibold text-texto">{p.titulo}</p>
                          <p className="truncate text-rotulo text-texto-2">{p.detalhe}</p>
                        </div>
                        <div className="flex shrink-0 items-center justify-end gap-2 pr-2">
                          {acoes(p)}
                        </div>
                      </div>
                      {sobra ? (
                        <button
                          type="button"
                          onClick={() => navigate(TELA_DO_TIPO[p.tipo])}
                          className="mb-2 ml-[8.75rem] text-rotulo font-medium text-texto-2 underline-offset-2 hover:text-texto hover:underline"
                        >
                          e mais {sobra}…
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </AreaRolavel>
          )}
        </div>
      </section>

      {!erro && !carregando && dadosIncompletos && (
        <p className="rounded-xl bg-atencao/[0.12] px-3 py-2 text-rotulo text-atencao">
          Parte do Início não carregou: esta lista pode estar faltando coisa.
        </p>
      )}
    </>
  );
}

import { CircleX, FileUp, PackageCheck, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Botao } from "@/components/Botao";
import { Selo } from "@/components/Selo";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/contexts/AuthContext";
import { mensagemDeErro } from "@/lib/errors";
import { diaBrasileiro } from "@/lib/datas";
import { abrirConversaWhatsapp } from "@/lib/whatsapp";
import {
  listarModelosWhatsapp,
  registrarMensagemAberta,
  textoDoModelo,
} from "@/lib/modelosWhatsapp";
import { preencherModelo } from "@/schemas/whatsapp";
import { cancelarPedido, criarPedido, receberItensPedido } from "@/lib/pedidosCompra";
import type { RecebimentoItem } from "@/lib/pedidosCompra";
import type { Deposito } from "@/types/deposito";
import type { Fornecedor } from "@/types/fornecedor";
import type { NovoItemPedidoCompra, NovoPedidoCompra, PedidoCompra } from "@/types/pedidoCompra";
import { nomePedido, STATUS_PEDIDO_LABEL, totalPedido } from "@/types/pedidoCompra";
import type { PecaJanela } from "@/types/peca";
import { temPermissao } from "@/types/operador";
import { ImportarNotaFiscalXmlModal } from "./ImportarNotaFiscalXmlModal";
import { PedidoCompraForm } from "./PedidoCompraForm";
import { ReceberPedidoModal } from "./ReceberPedidoModal";
import { SELO_DO_PEDIDO } from "./seloDoPedido";
import { AcoesDaLinha } from "@/components/AcoesDaLinha";
import { AvisoDeAtencao, AvisoDeErro } from "@/components/Aviso";

interface PedidosCompraSectionProps {
  pedidos: PedidoCompra[];
  fornecedores: Fornecedor[];
  pecas: PecaJanela[];
  depositos: Deposito[];
  lojaId: string;
  operadorId: string | null;
  onRecarregar: () => Promise<void>;
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function PedidosCompraSection({
  pedidos,
  fornecedores,
  pecas,
  depositos,
  lojaId,
  operadorId,
  onRecarregar,
}: PedidosCompraSectionProps) {
  const [erro, setErro] = useState<string | null>(null);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [mostrarImportarXml, setMostrarImportarXml] = useState(false);
  const [pedidoRecebendo, setPedidoRecebendo] = useState<PedidoCompra | null>(null);
  // "Qual pedido chegou?": a janela de escolha do "Receber" do topo, quando há mais de um aberto.
  const [escolhendo, setEscolhendo] = useState(false);
  const { confirmar, janela } = useConfirmar();
  const { lojaAtual, operador } = useAuth();
  const [modelosWhatsapp, setModelosWhatsapp] = useState<Record<string, string>>({});

  // Carregado aqui, e não junto do resto da página, pra não deixar mais lenta
  // a aba "Cadastro" de quem só veio cadastrar fornecedor — mesma ideia da
  // aba Comissões.
  useEffect(() => {
    let cancelado = false;
    listarModelosWhatsapp(lojaId)
      .then((modelos) => {
        if (!cancelado) setModelosWhatsapp(modelos);
      })
      // O botão continua funcionando com o texto padrão se isso falhar — não
      // vale derrubar a tela de pedidos por causa de um modelo de mensagem.
      .catch((err) => console.error("Erro ao carregar modelos de WhatsApp:", err));
    return () => {
      cancelado = true;
    };
  }, [lojaId]);

  function textoDoPedido(pedido: PedidoCompra): string {
    const itens = (pedido.itens ?? [])
      .map(
        (item) =>
          `- ${item.quantidade_pedida}${item.peca?.unidade ? ` ${item.peca.unidade}` : "x"} ${
            item.peca?.descricao ?? "item"
          }`,
      )
      .join("\n");
    return preencherModelo(textoDoModelo(modelosWhatsapp, "pedido_compra"), {
      fornecedor: pedido.fornecedor?.nome,
      pedido: nomePedido(pedido.numero),
      itens: itens || "—",
      loja: lojaAtual?.nome,
    });
  }

  async function handleSalvar(pedido: NovoPedidoCompra, itens: NovoItemPedidoCompra[]) {
    await criarPedido(pedido, itens, lojaId, operadorId);
    setMostrarFormulario(false);
    await onRecarregar();
  }

  async function handleReceber(recebimentos: RecebimentoItem[]) {
    if (!pedidoRecebendo) return;
    await receberItensPedido(pedidoRecebendo, recebimentos, lojaId);
    setPedidoRecebendo(null);
    await onRecarregar();
  }

  const pedidosAbertos = pedidos.filter((p) => p.status === "pendente" || p.status === "parcial");

  // O "Receber" do topo: com um pedido só esperando, vai direto nele; com
  // vários, a pessoa diz qual chegou.
  function handleReceberDoTopo() {
    if (pedidosAbertos.length === 1) setPedidoRecebendo(pedidosAbertos[0]);
    else if (pedidosAbertos.length > 1) setEscolhendo(true);
  }

  function telefoneDoFornecedor(pedido: PedidoCompra): string | null {
    return fornecedores.find((f) => f.id === pedido.fornecedor_id)?.telefone || null;
  }

  // Mandar o pedido pro fornecedor é o gesto seguinte a criá-lo (antes era
  // copiado item por item na mão). Fica no "⋯": na linha, só o "Receber"
  // (revisão do #1228: 1 ação na linha, e em 1024 a tabela rolava de lado).
  // Faz o mesmo que o `BotaoWhatsapp`: abre a conversa e, se abriu, registra.
  async function handleEnviarWhatsapp(pedido: PedidoCompra) {
    const telefone = telefoneDoFornecedor(pedido);
    setErro(null);
    try {
      await abrirConversaWhatsapp(telefone, textoDoPedido(pedido));
      registrarMensagemAberta(lojaId, "pedido_compra", pedido.id, telefone, operadorId);
    } catch (err) {
      console.error("Erro ao abrir o WhatsApp:", err);
      setErro(mensagemDeErro(err));
    }
  }

  async function handleCancelar(pedido: PedidoCompra) {
    const sim = await confirmar({
      // "Cancelar o Pedido 3?" (antes saía "Cancelar o pedido Pedido 3?", visto no teste no PC).
      acao: "Cancelar o",
      item: nomePedido(pedido.numero),
      explicacao: "Isso não pode ser desfeito: o pedido deixa de esperar a chegada.",
      botao: "Cancelar pedido",
    });
    if (!sim) return;
    setErro(null);
    try {
      await cancelarPedido(pedido.id);
      await onRecarregar();
    } catch (err) {
      console.error("Erro ao cancelar pedido de compra:", err);
      setErro(mensagemDeErro(err));
    }
  }

  return (
    <div className="space-y-6">
      {janela}
      {!mostrarFormulario && !mostrarImportarXml && (
        // O próximo passo (Receber) é o único laranja e fica à esquerda, onde
        // o olho começa; Importar XML e Novo pedido ficam ao lado, sem laranja.
        <div className="flex flex-wrap items-center gap-3">
          <Botao
            grava
            variante="principal"
            tamanho="grande"
            icone={<PackageCheck />}
            onClick={handleReceberDoTopo}
            disabled={pedidosAbertos.length === 0}
            title={pedidosAbertos.length === 0 ? "Nenhum pedido esperando" : undefined}
          >
            Receber
          </Botao>
          <Botao grava icone={<FileUp />} onClick={() => setMostrarImportarXml(true)}>
            Importar XML de nota fiscal
          </Botao>
          <Botao
            grava
            icone={<Plus />}
            onClick={() => setMostrarFormulario(true)}
            disabled={fornecedores.length === 0 || pecas.length === 0}
          >
            Novo pedido
          </Botao>
          {pedidosAbertos.length === 0 && (
            <span className="text-rotulo text-texto-2">Nenhum pedido esperando chegar.</span>
          )}
        </div>
      )}

      {escolhendo && (
        <Modal titulo="Qual pedido chegou?" descricao="Escolha o pedido pra dar entrada no estoque." onFechar={() => setEscolhendo(false)}>
          <ul className="flex flex-col gap-2">
            {pedidosAbertos.map((pedido) => (
              <li key={pedido.id}>
                <button
                  type="button"
                  onClick={() => {
                    setEscolhendo(false);
                    setPedidoRecebendo(pedido);
                  }}
                  className="flex min-h-12 w-full min-w-0 items-center justify-between gap-4 rounded-lg border border-linha-forte px-4 py-2 text-left transition-colors hover:bg-passar motion-reduce:transition-none"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-corpo font-medium text-texto">
                      {nomePedido(pedido.numero)} — {pedido.fornecedor?.nome ?? "fornecedor"}
                    </span>
                    <span className="block text-rotulo text-texto-2">{diaBrasileiro(pedido.data_pedido)}</span>
                  </span>
                  <span className="shrink-0 text-corpo font-medium tabular-nums text-texto">
                    {formatarMoeda(totalPedido(pedido.itens ?? []))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {mostrarImportarXml && (
        <ImportarNotaFiscalXmlModal
          fornecedores={fornecedores}
          pecas={pecas}
          depositos={depositos}
          lojaId={lojaId}
          operadorId={operadorId}
          podeLancarContas={temPermissao(operador, "contas_pagar")}
          onFechar={() => setMostrarImportarXml(false)}
          onImportado={onRecarregar}
        />
      )}

      {fornecedores.length === 0 && (
        <AvisoDeAtencao>
          Cadastre ao menos um fornecedor na aba "Cadastro" antes de criar um pedido de compra.
        </AvisoDeAtencao>
      )}
      {fornecedores.length > 0 && pecas.length === 0 && (
        <AvisoDeAtencao>
          Cadastre ao menos um produto em Estoque → Produtos antes de criar um pedido de compra.
        </AvisoDeAtencao>
      )}

      {mostrarFormulario && (
        <PedidoCompraForm
          fornecedores={fornecedores}
          pecas={pecas}
          onSalvar={handleSalvar}
          onCancelar={() => setMostrarFormulario(false)}
        />
      )}

      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}

      {pedidos.length === 0 ? (
        <p className="text-corpo text-texto-2">Nenhum pedido de compra registrado ainda.</p>
      ) : (
        <div className="overflow-x-auto sakura-card">
          <table className="sakura-tabela">
            <thead>
              <tr>
                {/* Número e data numa coluna só: separados, em 1024 a tabela
                    rolava de lado e escondia o "⋯" (revisão do #1228). */}
                <th>Pedido</th>
                <th>Fornecedor</th>
                <th className="text-right">Total</th>
                <th>Status</th>
                <th className="relative">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pedidos.map((pedido) => {
                const selo = SELO_DO_PEDIDO[pedido.status];
                const aberto = pedido.status === "pendente" || pedido.status === "parcial";
                return (
                  <tr key={pedido.id}>
                    <td className="whitespace-nowrap">
                      <span className="block font-medium">{nomePedido(pedido.numero)}</span>
                      <span className="block text-rotulo text-texto-2 tabular-nums">
                        {diaBrasileiro(pedido.data_pedido)}
                      </span>
                    </td>
                    <td>{pedido.fornecedor?.nome ?? "—"}</td>
                    <td className="whitespace-nowrap text-right">
                      {formatarMoeda(totalPedido(pedido.itens ?? []))}
                    </td>
                    <td>
                      <Selo
                        tipo={selo.tipo}
                        palavra={STATUS_PEDIDO_LABEL[pedido.status]}
                        icone={selo.cancelado ? CircleX : undefined}
                      />
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Na linha fica só o próximo passo (Receber); mandar
                            pelo WhatsApp e cancelar, que não dá pra desfazer,
                            vão pro "⋯". */}
                        {aberto && (
                          <Botao
                            grava
                            variante="secundario"
                            tamanho="medio"
                            aria-label={`Receber — ${nomePedido(pedido.numero)}`}
                            onClick={() => setPedidoRecebendo(pedido)}
                          >
                            Receber
                          </Botao>
                        )}
                        <AcoesDaLinha
                          descricao={nomePedido(pedido.numero)}
                          acoes={
                            aberto
                              ? [
                                  {
                                    tipo: "menu",
                                    rotulo: "Enviar pelo WhatsApp",
                                    // Sem telefone não tem pra onde mandar.
                                    desabilitada: !telefoneDoFornecedor(pedido),
                                    aoClicar: () => void handleEnviarWhatsapp(pedido),
                                  },
                                  {
                                    tipo: "menu",
                                    rotulo: "Cancelar pedido",
                                    grava: true,
                                    perigosa: true,
                                    aoClicar: () => handleCancelar(pedido),
                                  },
                                ]
                              : []
                          }
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pedidoRecebendo && (
        <ReceberPedidoModal
          pedido={pedidoRecebendo}
          onConfirmar={handleReceber}
          onFechar={() => setPedidoRecebendo(null)}
        />
      )}
    </div>
  );
}

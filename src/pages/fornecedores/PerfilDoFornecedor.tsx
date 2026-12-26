import { Check, CircleX, TriangleAlert } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { AvisoDeErro } from "@/components/Aviso";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { BotaoWhatsapp } from "@/components/BotaoWhatsapp";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { LinhaDeLista, type ItemDoMais } from "@/components/molde/LinhaDeLista";
import { listaDoPerfil, MoldePerfil, type NumeroDoPerfil } from "@/components/molde/MoldePerfil";
import { Selo } from "@/components/Selo";
import { Valor } from "@/components/Valor";
import { useAuth } from "@/contexts/AuthContext";
import { diaBrasileiro, diasEntre } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { atualizarFornecedor, atualizarStatusFornecedor, excluirFornecedor } from "@/lib/fornecedores";
import { formatarMoeda } from "@/schemas/dinheiro";
import {
  contasDoFornecedor,
  DIAS_DO_VENCE_LOGO,
  oQueComprou,
  quantoDeve,
  type ItemComprado,
} from "@/schemas/perfilFornecedor";
import { formatarQuantidade } from "@/schemas/quantidade";
import type { ContaPagar } from "@/types/contaPagar";
import type { DadosDoFornecedor } from "@/schemas/fornecedor";
import type { Fornecedor } from "@/types/fornecedor";
import type { PedidoCompra } from "@/types/pedidoCompra";
import { nomePedido, STATUS_PEDIDO_LABEL, totalPedido } from "@/types/pedidoCompra";
import { cidadeEUf, enderecoDoFornecedor, frasePorQueNaoExcluiu } from "./contatoDoFornecedor";
import { FornecedorForm } from "./FornecedorForm";
import { SELO_DO_PEDIDO } from "./seloDoPedido";

/**
 * O perfil do fornecedor (#1098, molde de perfil da #1134): o que a pessoa vê
 * ao clicar no nome de um fornecedor.
 *
 *     ← Fornecedores
 *     Pirelli  [Inativo]                         [Editar fornecedor]  [⋯]
 *     12.345.678/0001-90 · Matão/SP
 *     (16) 99999-0000 [WhatsApp] · vendas@… · Rua …
 *
 *     ┌ Quanto a loja deve ───┐ ┌ Total comprado ┐ ┌ Pedidos em aberto ┐ ┌ Última compra ┐
 *     │ R$ 150,50             │
 *     │ ⚠ atrasado R$ 100,00 · vence em até 7 dias R$ 50,50
 *     └───────────────────────┘
 *
 *     Pedidos      O que comprou      Contas a pagar em aberto
 *
 * O número que decide é o quanto a loja deve: a soma das contas a pagar
 * abertas dele: as ligadas a ele (`fornecedor_id`, #1229) e, nas antigas sem
 * fornecedor, as que têm o nome dele na descrição (o "?" diz isso). Sem a permissão de Contas a Pagar
 * (`contas === null`), as contas nem são buscadas: o número grande vira o
 * total comprado. Nenhuma conta aqui: tudo vem de `schemas/perfilFornecedor`.
 */
export function PerfilDoFornecedor({
  fornecedor,
  fornecedores,
  pedidos,
  contas,
  hoje,
  onVoltar,
  onRecarregar,
}: {
  fornecedor: Fornecedor;
  /** Todos os fornecedores: a conta que cabe em dois nomes fica com o mais comprido. */
  fornecedores: Fornecedor[];
  /** Os pedidos da loja (todos os fornecedores): o perfil separa os dele. */
  pedidos: PedidoCompra[];
  /** As contas a pagar da loja, ou `null` quando quem usa não tem Contas a Pagar. */
  contas: ContaPagar[] | null;
  /** O `hojeLocal()`. */
  hoje: string;
  onVoltar: () => void;
  onRecarregar: () => Promise<void>;
}) {
  const { lojaAtual } = useAuth();
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const { confirmar, janela } = useConfirmar();

  const pedidosDele = useMemo(
    () =>
      pedidos
        .filter((p) => p.fornecedor_id === fornecedor.id)
        .sort((a, b) => b.data_pedido.localeCompare(a.data_pedido) || b.numero - a.numero),
    [pedidos, fornecedor.id],
  );
  const comprou = useMemo(() => oQueComprou(pedidosDele), [pedidosDele]);
  const contasAbertas = useMemo(
    () =>
      contas === null
        ? []
        : contasDoFornecedor(contas, fornecedor, fornecedores)
            .filter((c) => c.status === "pendente")
            .sort((a, b) => a.vencimento.localeCompare(b.vencimento)),
    [contas, fornecedor, fornecedores],
  );
  const deve = useMemo(() => quantoDeve(contasAbertas, hoje), [contasAbertas, hoje]);

  const pedidosEmAberto = pedidosDele.filter((p) => p.status === "pendente" || p.status === "parcial").length;
  const ultimoPedido = pedidosDele.find((p) => p.status !== "cancelado");

  async function salvar(novo: DadosDoFornecedor) {
    await atualizarFornecedor(fornecedor.id, novo);
    setEditando(false);
    await onRecarregar();
  }

  async function alternarStatus() {
    setErro(null);
    try {
      await atualizarStatusFornecedor(fornecedor.id, !fornecedor.ativo);
      await onRecarregar();
    } catch (err) {
      console.error("Erro ao atualizar status do fornecedor:", err);
      setErro(mensagemDeErro(err));
    }
  }

  async function excluir() {
    const sim = await confirmar({
      acao: "Excluir o fornecedor",
      item: fornecedor.nome,
      explicacao: "Ele sai do cadastro. Isso não tem volta: se só parou de comprar dele, prefira Inativar.",
      botao: "Excluir fornecedor",
    });
    if (!sim) return;
    setErro(null);
    try {
      await excluirFornecedor(fornecedor.id);
      onVoltar();
      await onRecarregar();
    } catch (err) {
      console.error("Erro ao excluir fornecedor:", err);
      setErro(frasePorQueNaoExcluiu(mensagemDeErro(err)));
    }
  }

  const outrasAcoes: ItemDoMais[] = [
    { rotulo: fornecedor.ativo ? "Inativar" : "Reativar", aoClicar: () => void alternarStatus(), grava: true },
    { rotulo: "Excluir fornecedor", grava: true, perigosa: true, aoClicar: () => void excluir() },
  ];

  const endereco = enderecoDoFornecedor(fornecedor);
  const cabecalho = [fornecedor.cnpj, cidadeEUf(fornecedor)].filter((p): p is string => !!p).join(" · ");
  const detalhe: ReactNode = (
    <span className="flex flex-col gap-2">
      {cabecalho && <span>{cabecalho}</span>}
      <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {fornecedor.telefone ? (
          <>
            <span className="tabular-nums">{fornecedor.telefone}</span>
            <BotaoWhatsapp
              telefone={fornecedor.telefone}
              texto={`Olá! Aqui é da ${lojaAtual?.nome ?? "loja"}.`}
              tamanho="medio"
              titulo="Abrir a conversa com o fornecedor no WhatsApp"
            />
          </>
        ) : (
          <span>sem telefone</span>
        )}
        {fornecedor.email && <span className="break-all">{fornecedor.email}</span>}
        {endereco && <span>{endereco}</span>}
      </span>
    </span>
  );

  const totalComprado: NumeroDoPerfil = {
    rotulo: "Total comprado",
    valor: <Valor valor={comprou.totalComprado} />,
    explicacao:
      "O que já chegou dos pedidos deste fornecedor (quantidade recebida × preço), sem contar os cancelados.",
  };
  const emAberto: NumeroDoPerfil = {
    rotulo: "Pedidos em aberto",
    valor: String(pedidosEmAberto),
    detalhe: pedidosEmAberto === 0 ? "nenhum esperando chegar" : "esperando chegar",
  };
  const ultima: NumeroDoPerfil = {
    rotulo: "Última compra",
    valor: ultimoPedido ? diaBrasileiro(ultimoPedido.data_pedido) : "nenhuma",
    detalhe: ultimoPedido ? nomePedido(ultimoPedido.numero) : "ainda sem pedido",
  };

  const quantoDevo: NumeroDoPerfil & { comparacao: ReactNode } = {
    rotulo: "Quanto a loja deve",
    valor: <Valor valor={deve.total} />,
    explicacao:
      "Soma das contas a pagar em aberto deste fornecedor: as ligadas a ele (escolhido na conta ou vindo da nota XML) e, nas contas antigas sem fornecedor, as que têm o nome dele na descrição.",
    comparacao:
      deve.abertas === 0 ? (
        <span className="inline-flex items-center gap-1 font-medium text-ok">
          <Check aria-hidden="true" className="size-4" /> nada em aberto
        </span>
      ) : (
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {deve.atrasado.quantas > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-perigo">
              <TriangleAlert aria-hidden="true" className="size-4" />
              atrasado {formatarMoeda(deve.atrasado.total)}
            </span>
          )}
          {deve.venceLogo.quantas > 0 && (
            <span className="font-medium text-atencao">
              vence em até {DIAS_DO_VENCE_LOGO} dias {formatarMoeda(deve.venceLogo.total)}
            </span>
          )}
          {deve.atrasado.quantas === 0 && deve.venceLogo.quantas === 0 && (
            <span>nada vence nos próximos {DIAS_DO_VENCE_LOGO} dias</span>
          )}
        </span>
      ),
  };

  const principal = contas === null ? totalComprado : quantoDevo;
  const apoio = contas === null ? ([emAberto, ultima] as const) : ([totalComprado, emAberto, ultima] as const);

  function linhaDoPedido(pedido: PedidoCompra) {
    const selo = SELO_DO_PEDIDO[pedido.status];
    return (
      <LinhaDeLista
        nome={nomePedido(pedido.numero)}
        detalhe={diaBrasileiro(pedido.data_pedido)}
        lado={
          <div className="flex items-center gap-4">
            <Valor valor={totalPedido(pedido.itens ?? [])} />
            <Selo
              tipo={selo.tipo}
              palavra={STATUS_PEDIDO_LABEL[pedido.status]}
              icone={selo.cancelado ? CircleX : undefined}
            />
          </div>
        }
      />
    );
  }

  function linhaDoItem(item: ItemComprado) {
    return (
      <LinhaDeLista
        nome={item.descricao}
        detalhe={`última compra ${diaBrasileiro(item.ultimaCompra)}`}
        lado={
          <div className="flex items-center gap-4">
            <span className="text-rotulo text-texto-2">
              {formatarQuantidade(item.quantidade)}
              {item.unidade ? ` ${item.unidade}` : ""}
            </span>
            <Valor valor={item.gasto} />
          </div>
        }
      />
    );
  }

  function linhaDaConta(conta: ContaPagar) {
    const dias = diasEntre(hoje, conta.vencimento);
    return (
      <LinhaDeLista
        nome={conta.descricao}
        detalhe={`vence em ${diaBrasileiro(conta.vencimento)}`}
        lado={
          <div className="flex items-center gap-4">
            {dias < 0 ? (
              <Selo tipo="perigo" palavra="Atrasada" />
            ) : dias <= DIAS_DO_VENCE_LOGO ? (
              <Selo tipo="atencao" palavra="Vence logo" />
            ) : null}
            <Valor valor={conta.valor} />
          </div>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      {janela}
      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}
      <MoldePerfil
        nome={fornecedor.nome}
        detalhe={detalhe}
        selo={fornecedor.ativo ? undefined : <Selo tipo="neutro" palavra="Inativo" />}
        acimaDoNome={
          <div className="flex items-center gap-2 text-rotulo text-texto-2">
            <BotaoVoltar onClick={onVoltar} />
            Fornecedores
          </div>
        }
        acaoPrincipal={{ rotulo: "Editar fornecedor", aoClicar: () => setEditando(true) }}
        outrasAcoes={outrasAcoes}
        numeroPrincipal={principal}
        numerosDeApoio={apoio}
        listas={[
          listaDoPerfil({
            titulo: "Pedidos",
            lista: {
              estado: "pronto",
              itens: pedidosDele,
              chave: (p: PedidoCompra) => p.id,
              linha: linhaDoPedido,
              vazio: { frase: "Ainda não há pedido de compra deste fornecedor." },
            },
          }),
          listaDoPerfil({
            titulo: "O que comprou",
            lista: {
              estado: "pronto",
              itens: comprou.itens,
              chave: (i: ItemComprado) => i.pecaId,
              linha: linhaDoItem,
              vazio: { frase: "Ainda não chegou nada deste fornecedor." },
            },
          }),
          ...(contas === null
            ? []
            : [
                listaDoPerfil({
                  titulo: "Contas a pagar em aberto",
                  lista: {
                    estado: "pronto",
                    itens: contasAbertas,
                    chave: (c: ContaPagar) => c.id,
                    linha: linhaDaConta,
                    vazio: { frase: "Nenhuma conta em aberto deste fornecedor." },
                  },
                }),
              ]),
        ]}
      />
      {editando && (
        <FornecedorForm fornecedorExistente={fornecedor} onSalvar={salvar} onCancelar={() => setEditando(false)} />
      )}
    </div>
  );
}

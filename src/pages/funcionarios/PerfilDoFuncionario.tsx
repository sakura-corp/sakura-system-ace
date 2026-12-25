import { Check } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Aviso, AvisoDeErro } from "@/components/Aviso";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { BotaoWhatsapp } from "@/components/BotaoWhatsapp";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { LinhaDeLista, type ItemDoMais } from "@/components/molde/LinhaDeLista";
import type { EstadoDaLista } from "@/components/molde/MoldeLista";
import { listaDoPerfil, MoldePerfil, type NumeroDoPerfil } from "@/components/molde/MoldePerfil";
import { Selo } from "@/components/Selo";
import { Valor } from "@/components/Valor";
import { useAuth } from "@/contexts/AuthContext";
import { registrarComissaoPaga } from "@/lib/comissoesFechamentos";
import { diaBrasileiro, diaLocal, hojeLocal, primeiroDiaDoMesLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import { atualizarFuncionario } from "@/lib/funcionarios";
import { mapaCustoPecas, mapaCustoServicos } from "@/schemas/metricasCaixa";
import { recebimentoDasOrdens, resumirComissoes, type OrdemDaComissao } from "@/schemas/comissoes";
import {
  compararComPagamento,
  jaPagoEmOutrosPeriodos,
  pagamentoDoPeriodo,
} from "@/schemas/comissoesPagas";
import { contaDaComissao, type ContaDaComissao } from "@/schemas/contaDaComissao";
import { formatarMoeda } from "@/schemas/dinheiro";
import type { ComissaoFechamento } from "@/types/comissaoFechamento";
import type { ContaReceber } from "@/types/contaReceber";
import type { Funcionario, NovoFuncionario, NovoFuncionarioFilho } from "@/types/funcionario";
import type { OrdemParaComissao } from "@/types/os";
import { nomeOrdem } from "@/types/os";
import type { Peca } from "@/types/peca";
import type { Servico } from "@/types/servico";
import { Divergencia, FraseDeAtencao } from "./ComissoesSection";
import { ReciboComissaoModal, RegistrarPagamentoModal } from "./ComissoesPagamentos";
import { montarPagamento, valorSugeridoDoPagamento } from "./pagamentoDaComissao";
import { useDesfazerPagamento } from "./useDesfazerPagamento";
import { FuncionarioForm } from "./FuncionarioForm";

/** O que o perfil precisa pra calcular a comissão (as mesmas 4 buscas da aba Comissões). */
export interface DadosDaComissao {
  ordens: OrdemParaComissao[];
  pecas: Peca[];
  servicos: Servico[];
  contasReceber: ContaReceber[];
}

/**
 * O perfil do funcionário (#1099, molde de perfil da #1134): o que aparece ao
 * clicar no nome de um funcionário.
 *
 *     ← Funcionários
 *     Ana Souza  [Inativo]                            [Pagar comissão]  [⋯]
 *     Mecânica · login @ana
 *     (16) 99999-0000 [WhatsApp] · ana@…
 *
 *     ┌ Comissão a pagar ──────────────┐ ┌ Vendeu ┐ ┌ Último pagamento ┐
 *     │ R$ 30,00                        │
 *     │ De [01/12] a [01/12]            │
 *     │ Lucro gerado       R$ 1.000,00  │
 *     │ × 5% = comissão       R$ 50,00  │
 *     │ − Já pago  ✓ Pago     R$ 20,00  │
 *     │ = A pagar             R$ 30,00  │
 *     └─────────────────────────────────┘
 *
 *     OS em que vendeu   Itens que executou   Pagamentos de comissão
 *
 * **A regra da comissão não muda** (é a de `resumirComissoes`, a mesma da
 * aba Comissões); a conta das 3 linhas vem de `schemas/contaDaComissao`.
 * Nenhuma conta de dinheiro aqui.
 */
export function PerfilDoFuncionario({
  funcionario,
  funcionarios,
  comissoes,
  estadoComissoes,
  pagamentos,
  lojaId,
  nomeLoja,
  podeDesfazer,
  onVoltar,
  onRecarregar,
  onPagamentosMudaram,
}: {
  funcionario: Funcionario;
  /** Todos: a regra precisa da % de cada um (a mesma entrada da aba Comissões). */
  funcionarios: Funcionario[];
  comissoes: DadosDaComissao | null;
  estadoComissoes: EstadoDaLista;
  pagamentos: ComissaoFechamento[];
  lojaId: string;
  nomeLoja: string;
  podeDesfazer: boolean;
  onVoltar: () => void;
  onRecarregar: () => Promise<void>;
  onPagamentosMudaram: () => Promise<void>;
}) {
  const { lojaAtual } = useAuth();
  const [de, setDe] = useState(primeiroDiaDoMesLocal());
  const [ate, setAte] = useState(hojeLocal());
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [pagandoOutroValor, setPagandoOutroValor] = useState(false);
  const [recibo, setRecibo] = useState<ComissaoFechamento | null>(null);
  const { confirmar, janela } = useConfirmar();
  const desfazer = useDesfazerPagamento(onPagamentosMudaram);
  // Clicar 2 vezes (ou Enter 2 vezes) não registra 2 pagamentos.
  const pagandoRef = useRef(false);

  const linhas = useMemo(
    () =>
      comissoes
        ? resumirComissoes({
            ordens: comissoes.ordens,
            funcionarios,
            custoPeca: mapaCustoPecas(comissoes.pecas),
            custoServico: mapaCustoServicos(comissoes.servicos),
            ...recebimentoDasOrdens(comissoes.contasReceber),
            de,
            ate,
          })
        : [],
    [comissoes, funcionarios, de, ate],
  );
  const linha = linhas.find((l) => l.funcionarioId === funcionario.id);
  const pagamento = pagamentoDoPeriodo(pagamentos, funcionario.id, de, ate);
  const conta = contaDaComissao(linha, pagamento, funcionario.comissao);
  const jaPagoEmOutros = linha && !pagamento ? jaPagoEmOutrosPeriodos(linha, pagamentos, de, ate) : null;
  const comparacao = pagamento ? compararComPagamento(linha, pagamento) : null;
  const pagamentosDele = useMemo(
    () =>
      pagamentos
        .filter((p) => p.funcionario_id === funcionario.id)
        .sort((a, b) => b.data_pagamento.localeCompare(a.data_pagamento) || b.criado_em.localeCompare(a.criado_em)),
    [pagamentos, funcionario.id],
  );

  const pronto = estadoComissoes === "pronto" && comissoes !== null;
  // Registrar pagamento só existe com OS no período e sem pagamento dele ainda
  // (o banco aceita um por funcionário e período). O laranja só com valor.
  const podeRegistrar = pronto && linha !== undefined && !pagamento;
  const podePagar = podeRegistrar && linha !== undefined && valorSugeridoDoPagamento(linha) > 0;

  async function salvar(dados: NovoFuncionario, filhos: NovoFuncionarioFilho[]) {
    await atualizarFuncionario(funcionario.id, dados, filhos);
    setEditando(false);
    await onRecarregar();
  }

  async function alternarStatus() {
    setErro(null);
    try {
      await atualizarFuncionario(funcionario.id, { ativo: !funcionario.ativo });
      await onRecarregar();
    } catch (err) {
      console.error("Erro ao atualizar status do funcionário:", err);
      setErro(mensagemDeErro(err));
    }
  }

  async function pagar() {
    if (!linha || pagandoRef.current) return;
    const valor = valorSugeridoDoPagamento(linha);
    const sim = await confirmar({
      acao: "Pagar a comissão de",
      item: `${funcionario.nome}: ${formatarMoeda(valor)}`,
      explicacao: (
        <div className="space-y-2">
          <p>
            Do período de {diaBrasileiro(de)} a {diaBrasileiro(ate)}, com a data de hoje. Pra outro valor ou
            outra data, use "Pagar outro valor" no ⋯.
          </p>
          {jaPagoEmOutros && jaPagoEmOutros.valor !== 0 && (
            <FraseDeAtencao>
              {formatarMoeda(jaPagoEmOutros.valor)} desse valor vem de OS que já entraram num pagamento anterior
              (OS {jaPagoEmOutros.numeros.join(", ")}). Confira pra não pagar duas vezes.
            </FraseDeAtencao>
          )}
        </div>
      ),
      botao: "Pagar comissão",
      tom: "normal",
    });
    if (!sim) return;
    pagandoRef.current = true;
    setErro(null);
    try {
      await registrarComissaoPaga(
        montarPagamento({
          lojaId,
          linha,
          de,
          ate,
          valorPago: valor,
          dataPagamento: hojeLocal(),
          observacao: null,
        }),
      );
      await onPagamentosMudaram();
    } catch (err) {
      console.error("Erro ao registrar pagamento de comissão:", err);
      setErro(mensagemDeErro(err));
    } finally {
      pagandoRef.current = false;
    }
  }

  const editarDados = { rotulo: "Editar dados", aoClicar: () => setEditando(true) };
  const outrasAcoes: ItemDoMais[] = [
    ...(podePagar ? [editarDados] : []),
    ...(podeRegistrar ? [{ rotulo: "Pagar outro valor", aoClicar: () => setPagandoOutroValor(true), grava: true }] : []),
    { rotulo: funcionario.ativo ? "Inativar" : "Reativar", aoClicar: () => void alternarStatus(), grava: true },
  ];

  const telefone = funcionario.celular || funcionario.telefone;
  const cabecalho = [funcionario.cargo, funcionario.operador?.usuario ? `login @${funcionario.operador.usuario}` : null]
    .filter((p): p is string => !!p)
    .join(" · ");
  const detalhe: ReactNode = (
    <span className="flex flex-col gap-2">
      {cabecalho && <span>{cabecalho}</span>}
      <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {telefone ? (
          <>
            <span className="tabular-nums">{telefone}</span>
            <BotaoWhatsapp
              telefone={telefone}
              texto={`Olá, ${funcionario.nome}! Aqui é da ${lojaAtual?.nome ?? "loja"}.`}
              tamanho="medio"
              titulo="Abrir a conversa com o funcionário no WhatsApp"
            />
          </>
        ) : (
          <span>sem telefone</span>
        )}
        {funcionario.email && <span className="break-all">{funcionario.email}</span>}
      </span>
    </span>
  );

  const vendeu: NumeroDoPerfil = {
    rotulo: "Vendeu no período",
    valor: pronto ? <Valor valor={linha?.vendidoTotal ?? 0} /> : "…",
    detalhe: pronto
      ? `${linha?.comoVendedor.ordens.length ?? 0} OS como vendedor`
      : undefined,
  };
  const ultimo = pagamentosDele[0];
  const ultimoPagamento: NumeroDoPerfil = {
    rotulo: "Último pagamento",
    valor: ultimo ? diaBrasileiro(ultimo.data_pagamento) : "nenhum",
    detalhe: ultimo ? formatarMoeda(ultimo.valor_pago) : "ainda sem pagamento de comissão",
  };

  function linhaDaOrdem(ordem: OrdemDaComissao) {
    return (
      <LinhaDeLista
        nome={nomeOrdem(ordem.numero, ordem.tipo)}
        detalhe={`${diaBrasileiro(diaLocal(ordem.data))} · ${ordem.cliente}`}
        lado={
          <div className="flex items-center gap-3">
            {ordem.aReceber && <Selo tipo="atencao" palavra="A receber" />}
            {ordem.itensSemCusto > 0 && <Selo tipo="atencao" palavra="Sem custo" />}
            <span className="text-right">
              <Valor valor={ordem.comissao} className="font-semibold" />
              <span className="block text-rotulo text-texto-2">comissão</span>
            </span>
          </div>
        }
      />
    );
  }

  function linhaDoPagamento(p: ComissaoFechamento) {
    return (
      <LinhaDeLista
        nome={`${diaBrasileiro(p.periodo_inicio)} a ${diaBrasileiro(p.periodo_fim)}`}
        descricao={`o pagamento de ${diaBrasileiro(p.periodo_inicio)} a ${diaBrasileiro(p.periodo_fim)}`}
        detalhe={`pago em ${diaBrasileiro(p.data_pagamento)}${p.observacao ? ` · ${p.observacao}` : ""}`}
        lado={<Valor valor={p.valor_pago} classeDeCor="text-ok" />}
        acao={{ rotulo: "Recibo", aoClicar: () => setRecibo(p) }}
        mais={
          podeDesfazer
            ? [{ rotulo: "Desfazer pagamento", grava: true, perigosa: true, aoClicar: () => void desfazer.desfazer(p) }]
            : []
        }
      />
    );
  }

  const estadoDasOrdens: EstadoDaLista = pronto ? "pronto" : estadoComissoes === "erro" ? "erro" : "carregando";
  const erroDasOrdens = { mensagem: "Não deu pra carregar as OS do período. Feche o perfil e abra de novo." };

  return (
    <div className="space-y-6">
      {janela}
      {desfazer.janela}
      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}
      {desfazer.erro && <AvisoDeErro>{desfazer.erro}</AvisoDeErro>}
      {pagamento && comparacao?.divergiu && (
        <Aviso tipo="atencao">
          <Divergencia pagamento={pagamento} comparacao={comparacao} />
        </Aviso>
      )}
      <MoldePerfil
        nome={funcionario.nome}
        detalhe={detalhe}
        selo={funcionario.ativo ? undefined : <Selo tipo="neutro" palavra="Inativo" />}
        acimaDoNome={
          <div className="flex items-center gap-2 text-rotulo text-texto-2">
            <BotaoVoltar onClick={onVoltar} />
            Funcionários
          </div>
        }
        acaoPrincipal={podePagar ? { rotulo: "Pagar comissão", grava: true, aoClicar: () => void pagar() } : editarDados}
        outrasAcoes={outrasAcoes}
        numeroPrincipal={{
          rotulo: "Comissão a pagar",
          valor: pronto ? <Valor valor={conta.aPagar} /> : "…",
          explicacao:
            "A comissão do período (a base da comissão das OS dele, venda − custo, na porcentagem do cadastro) menos o que já foi pago pra este mesmo período. Só OS já faturada, pela data do faturamento.",
          comparacao: (
            <ContaDasTresLinhas
              conta={conta}
              pronto={pronto}
              pagamento={pagamento}
              jaPagoEmOutros={jaPagoEmOutros?.valor ? jaPagoEmOutros : null}
              de={de}
              ate={ate}
              aoMudarDe={setDe}
              aoMudarAte={setAte}
            />
          ),
        }}
        numerosDeApoio={[vendeu, ultimoPagamento]}
        listas={[
          listaDoPerfil({
            titulo: "OS em que vendeu",
            lista: {
              estado: estadoDasOrdens,
              itens: linha?.comoVendedor.ordens ?? [],
              chave: (o: OrdemDaComissao) => `v-${o.ordemId}`,
              linha: linhaDaOrdem,
              vazio: { frase: "Não atendeu nenhuma OS faturada nesse período." },
              erro: erroDasOrdens,
            },
          }),
          listaDoPerfil({
            titulo: "Itens que executou",
            lista: {
              estado: estadoDasOrdens,
              itens: linha?.comoTecnico.ordens ?? [],
              chave: (o: OrdemDaComissao) => `t-${o.ordemId}`,
              linha: linhaDaOrdem,
              vazio: { frase: "Não foi marcado como técnico em nenhum item nesse período." },
              erro: erroDasOrdens,
            },
          }),
          listaDoPerfil({
            titulo: "Pagamentos de comissão",
            lista: {
              estado: pronto ? "pronto" : "carregando",
              itens: pagamentosDele,
              chave: (p: ComissaoFechamento) => p.id,
              linha: linhaDoPagamento,
              vazio: { frase: "Nenhum pagamento de comissão registrado ainda." },
            },
          }),
        ]}
      />

      {editando && (
        <FuncionarioForm funcionarioExistente={funcionario} onSalvar={salvar} onCancelar={() => setEditando(false)} />
      )}

      {pagandoOutroValor && linha && (
        <RegistrarPagamentoModal
          lojaId={lojaId}
          linha={linha}
          de={de}
          ate={ate}
          jaPago={jaPagoEmOutrosPeriodos(linha, pagamentos, de, ate)}
          onRegistrado={async () => {
            setPagandoOutroValor(false);
            await onPagamentosMudaram();
          }}
          onFechar={() => setPagandoOutroValor(false)}
        />
      )}

      {recibo && (
        <ReciboComissaoModal nomeLoja={nomeLoja} pagamento={recibo} onFechar={() => setRecibo(null)} />
      )}
    </div>
  );
}

/**
 * A conta, embaixo do número grande: lucro × % = comissão, − já pago, = a
 * pagar. Cada aviso que era uma faixa colorida virou uma frase embaixo da
 * linha de que fala (#1099).
 */
function ContaDasTresLinhas({
  conta,
  pronto,
  pagamento,
  jaPagoEmOutros,
  de,
  ate,
  aoMudarDe,
  aoMudarAte,
}: {
  conta: ContaDaComissao;
  pronto: boolean;
  pagamento: ComissaoFechamento | null;
  jaPagoEmOutros: { valor: number; numeros: number[] } | null;
  de: string;
  ate: string;
  aoMudarDe: (dia: string) => void;
  aoMudarAte: (dia: string) => void;
}) {
  const traco = <span className="text-texto-2">…</span>;
  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-corpo">
        <label className="flex items-center gap-2">
          De
          <span className="w-44">
            <input
              type="date"
              value={de}
              onChange={(e) => aoMudarDe(e.target.value)}
              className="sakura-campo sakura-campo-filtro"
            />
          </span>
        </label>
        <label className="flex items-center gap-2">
          a
          <span className="w-44">
            <input
              type="date"
              value={ate}
              onChange={(e) => aoMudarAte(e.target.value)}
              className="sakura-campo sakura-campo-filtro"
            />
          </span>
        </label>
      </div>

      <div
        role="group"
        aria-label="A conta da comissão"
        className="grid w-full max-w-xl grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-2 text-corpo tabular-nums"
      >
        <span className="text-texto-2">Base da comissão</span>
        <span data-linha="lucro" className="text-right text-texto">
          {pronto ? <Valor valor={conta.lucro} /> : traco}
        </span>
        {pronto && conta.temItemSemCusto && (
          <span className="col-span-2">
            <FraseDeAtencao>Tem item sem preço de custo: entra inteiro na base e a comissão sai maior. Confira antes de pagar.</FraseDeAtencao>
          </span>
        )}

        <span className="text-texto-2">
          {conta.percentual === null ? "Comissão (sem % cadastrada)" : `× ${conta.percentual}% = comissão`}
        </span>
        <span data-linha="comissao" className="text-right text-texto">
          {pronto ? <Valor valor={conta.comissao} /> : traco}
        </span>
        {conta.percentual === null && (
          <span className="col-span-2">
            <FraseDeAtencao>Sem porcentagem, a comissão fica em zero. Preencha "Comissão (%)" em Editar dados.</FraseDeAtencao>
          </span>
        )}
        {pronto && conta.osNosDoisPapeis > 0 && (
          <span className="col-span-2 text-rotulo text-texto-2">
            {conta.osNosDoisPapeis === 1
              ? "Em 1 OS vendeu e fez o serviço: ganha a comissão dos dois papéis."
              : `Em ${conta.osNosDoisPapeis} OS vendeu e fez o serviço: ganha a comissão dos dois papéis.`}
          </span>
        )}
        {pronto && conta.comissaoAReceber > 0 && (
          <span className="col-span-2">
            <FraseDeAtencao>
              {formatarMoeda(conta.comissaoAReceber)} dessa comissão vem de valor que o cliente ainda não pagou.
            </FraseDeAtencao>
          </span>
        )}

        <span className="flex flex-wrap items-center gap-2 text-texto-2">
          − Já pago
          {pagamento && <Selo tipo="ok" palavra={`Pago em ${diaBrasileiro(pagamento.data_pagamento)}`} />}
        </span>
        <span data-linha="ja-pago" className="text-right">
          {pronto ? (
            <Valor valor={conta.jaPago} classeDeCor={conta.pago ? "text-ok" : "text-texto"} />
          ) : (
            traco
          )}
        </span>
        {jaPagoEmOutros && (
          <span className="col-span-2">
            <FraseDeAtencao>
              {formatarMoeda(jaPagoEmOutros.valor)} já entrou num pagamento anterior (OS {jaPagoEmOutros.numeros.join(", ")}).
              Confira antes de pagar de novo.
            </FraseDeAtencao>
          </span>
        )}

        <span className="border-t border-linha pt-2 font-semibold text-texto">= A pagar</span>
        <span data-linha="a-pagar" className="border-t border-linha pt-2 text-right font-semibold">
          {pronto ? (
            conta.pago && conta.aPagar === 0 ? (
              <span className="inline-flex items-center gap-1 text-ok">
                <Check aria-hidden="true" className="size-4" /> {formatarMoeda(0)}
              </span>
            ) : (
              <Valor valor={conta.aPagar} />
            )
          ) : (
            traco
          )}
        </span>
      </div>
    </div>
  );
}

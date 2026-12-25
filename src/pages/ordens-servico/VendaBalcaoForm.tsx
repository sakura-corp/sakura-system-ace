import type { LucroPrevisto } from "@/schemas/ordemServico";
import { zodResolver } from "@hookform/resolvers/zod";
import { Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFieldArray, useForm, type UseFormRegister } from "react-hook-form";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { CampoOrigem } from "@/components/CampoOrigem";
import { Combobox } from "@/components/Combobox";
import { Dica } from "@/components/Dica";
import type { DadosVendaBalcao, PagamentoDaVenda } from "@/lib/ordensServico";
import { avisoPecaSemCusto, avisoSaldoInsuficiente } from "@/schemas/avisosOrdemServico";
import type { ResultadoDaBusca } from "@/schemas/buscaDeItens";
import { mensagemDeErro } from "@/lib/errors";
import type { MapaCusto } from "@/schemas/metricasCaixa";
import { previaDoDesconto, textoDoDesconto } from "@/schemas/ordemServico";
import { origemParaGravar, origemSugerida } from "@/schemas/origemCliente";
import {
  comoItensDaOrdem,
  itensDoOrcamento,
  incluirPeca,
  lucroPrevistoDaVenda,
  paraItensDaVenda,
  pecasDoOrcamento,
  totalDaVenda,
  totalDoItem,
  vendaBalcaoFormSchema,
  vendaVazia,
  type ItemVendaValues,
  type VendaBalcaoFormValues,
} from "@/schemas/vendaBalcao";
import { CLIENTE_CONSUMIDOR_ID, ehConsumidor } from "@/types/cliente";
import type { Cliente, NovoCliente } from "@/types/cliente";
import type { JurosParcela } from "@/types/configuracao";
import type { FuncionarioPublico } from "@/types/funcionario";
import { nomeDocumento, type ItemOS, type NovoItemOS, type OrdemServico } from "@/types/os";
import type { PecaJanela } from "@/types/peca";
import { Botao } from "@/components/Botao";
import { NovoClienteVendaModal } from "./CadastroRapidoModais";
import { FaturamentoCard } from "./FaturamentoCard";
import { CampoMotivoDoDesconto, PreviaDoDesconto, useAvisosDaLinha } from "./ItemOSRow";
import { BuscaDeItens } from "./campos/BuscaDeItens";
import { Campo } from "./campos/FormCompartilhado";
import {
  CLASSE_CAMPO_DA_LINHA,
  LinhaDeItem,
  TabelaDeItens,
} from "./campos/TabelaDeItens";
import { ApoioDoTotal, TotalGrande } from "./campos/TotalELucro";
import { useCustosDoLucro } from "./useCustosDoLucro";

/**
 * Venda de balcão (item FN-09 do guia, migration 0064): vender uma peça pra
 * quem não vai deixar o carro, numa tela só — passa o leitor, confere, recebe.
 *
 * Por baixo é uma ordem de serviço marcada como venda, então tudo que vem
 * depois (baixa de estoque, caixa, NFC-e, garantia) é o que já funciona na
 * OS. A tela é que é outra: sem veículo, sem KM, sem "em andamento".
 *
 * Duas etapas na mesma tela: as peças, e depois o pagamento (o mesmo
 * `FaturamentoCard` da OS). Enquanto o pagamento está aberto, as peças ficam
 * travadas — o total do pagamento é calculado quando ele abre, e uma peça a
 * mais depois disso deixaria os dois discordando (a mesma razão da trava de
 * OS faturada, PROJETO_STATUS.md §6 item 31). "Mudar as peças" destrava.
 *
 * Sem `onRegistrar` (quem não tem "Faturar e receber", #1321) a tela só guarda
 * orçamento: não há pagamento, e o Enter salva. Aí `orcamento` é a edição dele.
 */

interface VendaBalcaoFormProps {
  clientes: Cliente[];
  /**
   * Se quem usa tem o módulo Clientes. Sem ele, a lista vem pela janela
   * estreita (migration 0068), só com o nome — o CPF não chega aqui, mas a
   * nota o busca na hora de emitir. Padrão `true` (o comportamento de antes).
   */
  podeVerCadastro?: boolean;
  pecas: PecaJanela[];
  funcionarios: FuncionarioPublico[];
  funcionarioAtualId: string;
  saldoPorPeca: Map<string, number>;
  saldoCarregado: boolean;
  jurosParcelas: JurosParcela[];
  /** Sem esta função a tela não cobra: só o "Salvar orçamento". */
  onRegistrar?: (
    venda: DadosVendaBalcao,
    itens: NovoItemOS[],
    pagamento: PagamentoDaVenda,
  ) => Promise<void>;
  /**
   * Guarda a venda como orçamento (#888): o cliente perguntou o preço e não
   * levou. Mesmas regras da venda (exige peça; sem cliente, fica no
   * Consumidor), mas sem pagamento. Sem esta função, o botão não aparece.
   * Editando um orçamento, as primeiras linhas são as peças gravadas nele, na
   * ordem (`pecasDoOrcamento`), e depois as postas agora.
   */
  onSalvarOrcamento?: (venda: DadosVendaBalcao, itens: NovoItemOS[]) => Promise<void>;
  /**
   * "Virar venda" (#888): o orçamento de balcão que o cliente voltou pra
   * levar. As peças vêm dele e ficam travadas (preço e estoque são os do
   * orçamento); cliente, vendedor e origem continuam editáveis. Sem
   * `onRegistrar` é o "abrir o orçamento": as peças se corrigem e entram
   * novas; as gravadas não saem (o orçamento da OS também não tira item).
   */
  orcamento?: OrdemServico;
  /** A última forma de pagamento do cliente (#1106), pra sugerir no pagamento. */
  formaSugeridaDoCliente?: (clienteId: string) => string | null;
  /** Cadastra o cliente e devolve o id dele, já pra ficar escolhido. */
  onCadastrarCliente: (cliente: NovoCliente) => Promise<string>;
  onCancelar: () => void;
}

const ROTULO_CONSUMIDOR = "Consumidor (não se identificou)";

export function VendaBalcaoForm({
  clientes,
  podeVerCadastro = true,
  pecas,
  funcionarios,
  funcionarioAtualId,
  saldoPorPeca,
  saldoCarregado,
  jurosParcelas,
  onRegistrar,
  onSalvarOrcamento,
  orcamento,
  onCadastrarCliente,
  formaSugeridaDoCliente,
  onCancelar,
}: VendaBalcaoFormProps) {
  const pecasAtivas = useMemo(() => pecas.filter((peca) => peca.ativo), [pecas]);
  const [itensDoPagamento, setItensDoPagamento] = useState<NovoItemOS[] | null>(null);
  const [cadastrandoCliente, setCadastrandoCliente] = useState(false);
  const buscaRef = useRef<HTMLInputElement>(null);
  const [salvandoOrcamento, setSalvandoOrcamento] = useState(false);
  const [erroDoOrcamento, setErroDoOrcamento] = useState<string | null>(null);
  const soOrcamento = !onRegistrar;
  // Virando venda: as peças são as do orçamento e não mudam aqui.
  const pecasTravadas = !!orcamento && !soOrcamento;
  const pecasGravadas = pecasDoOrcamento(orcamento?.itens ?? []);

  const {
    register,
    control,
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<VendaBalcaoFormValues>({
    resolver: zodResolver(vendaBalcaoFormSchema),
    defaultValues: orcamento
      ? {
          cliente_id: orcamento.cliente_id,
          vendedor_id: orcamento.vendedor_id || funcionarioAtualId,
          origem: orcamento.origem ?? "",
          origem_detalhe: orcamento.origem_detalhe ?? "",
          itens: itensDoOrcamento(orcamento.itens ?? []),
        }
      : vendaVazia(funcionarioAtualId),
  });
  const { fields, remove, replace } = useFieldArray({ control, name: "itens" });

  const clienteId = watch("cliente_id");
  const vendedorId = watch("vendedor_id");
  const itens = watch("itens");
  const total = totalDaVenda(itens);
  const noPagamento = itensDoPagamento !== null;
  // O lucro previsto do rodapé (#1087): o mesmo hook da OS, sem OS aberta.
  const { custoPeca, calculando, verCusto } = useCustosDoLucro();
  const lucro: LucroPrevisto = verCusto
    ? lucroPrevistoDaVenda(itens, custoPeca)
    : { lucro: null, falta: "sem-permissao" };
  const clienteEscolhido = clientes.find((c) => c.id === clienteId);
  const nomeDoCliente = ehConsumidor(clienteId) ? "Consumidor" : (clienteEscolhido?.nome ?? "");
  const erroDosItens = errors.itens?.message ?? errors.itens?.root?.message;

  useEffect(() => {
    buscaRef.current?.focus();
  }, []);

  // A busca única entrega o resultado já escolhido (clique, Enter ou o
  // leitor de código de barras: o Enter dela PARA de subir, pelo motivo
  // explicado em `BuscaDeItens`). Aqui só vira linha da venda: repetida soma 1.
  function adicionar(escolha: ResultadoDaBusca) {
    const peca = pecasAtivas.find((p) => p.id === escolha.id);
    if (!peca) return;
    replace(incluirPeca(watch("itens"), peca));
  }

  // O que a venda grava no cliente, no vendedor e na origem: o mesmo pra
  // registrar e pra guardar como orçamento.
  function dadosDaVenda(valores: VendaBalcaoFormValues): DadosVendaBalcao {
    return {
      cliente_id: valores.cliente_id,
      vendedor_id: valores.vendedor_id || null,
      ...origemParaGravar(valores.origem, valores.origem_detalhe),
    };
  }

  async function salvarComoOrcamento(valores: VendaBalcaoFormValues) {
    if (!onSalvarOrcamento) return;
    setErroDoOrcamento(null);
    setSalvandoOrcamento(true);
    try {
      await onSalvarOrcamento(dadosDaVenda(valores), paraItensDaVenda(valores.itens));
    } catch (err) {
      console.error("Erro ao guardar o orçamento de balcão:", err);
      setErroDoOrcamento(mensagemDeErro(err));
      setSalvandoOrcamento(false);
    }
  }

  function irParaPagamento(valores: VendaBalcaoFormValues) {
    setItensDoPagamento(paraItensDaVenda(valores.itens));
  }

  async function cadastrarCliente(cliente: NovoCliente) {
    const id = await onCadastrarCliente(cliente);
    setValue("cliente_id", id, { shouldValidate: true });
    setCadastrandoCliente(false);
  }

  return (
    <>
      <form
        onSubmit={handleSubmit(soOrcamento ? salvarComoOrcamento : irParaPagamento)}
        className="space-y-6 sakura-card p-6 shadow-sm"
        aria-label={soOrcamento ? "Orçamento de balcão" : "Venda de balcão"}
      >
        <div className="flex items-center gap-3">
          <BotaoVoltar onClick={onCancelar} />
          <div>
            <h2 className="text-subtitulo font-semibold text-texto">
              {soOrcamento
                ? orcamento
                  ? nomeDocumento(orcamento)
                  : "Orçamento de balcão"
                : orcamento
                  ? `Virar venda — ${nomeDocumento(orcamento)}`
                  : "Venda de balcão"}
            </h2>
            <p className="text-rotulo text-texto-2">
              {soOrcamento
                ? 'Preço pra quem não vai deixar o carro. Não baixa estoque nem cobra: vira venda com quem tem "Faturar e receber".'
                : orcamento
                  ? "O cliente voltou e levou. As peças e os preços são os do orçamento; confira o cliente e receba."
                  : "Peça pra quem não vai deixar o carro. Baixa o estoque, lança no caixa e emite a NFC-e."}
            </p>
          </div>
        </div>

        <fieldset disabled={noPagamento} className="space-y-6 disabled:opacity-70">
          <section className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1">
              <Campo label="Cliente" erro={errors.cliente_id?.message}>
                <Combobox
                  tamanho="filtro"
                  opcoes={[
                    { valor: CLIENTE_CONSUMIDOR_ID, rotulo: ROTULO_CONSUMIDOR },
                    ...clientes.map((cliente) => ({ valor: cliente.id, rotulo: cliente.nome })),
                  ]}
                  valor={clienteId}
                  onMudar={(valor) =>
                    setValue("cliente_id", valor || CLIENTE_CONSUMIDOR_ID, { shouldValidate: true })
                  }
                  placeholder="Consumidor ou um cliente"
                  desabilitado={noPagamento}
                  acaoExtra={{
                    rotulo: "+ Cadastrar cliente (CPF na nota)",
                    onAcionar: () => setCadastrandoCliente(true),
                  }}
                />
              </Campo>
              <p className="text-rotulo text-texto-2">
                {ehConsumidor(clienteId)
                  ? "A nota sai sem identificação. Se pedir CPF na nota, escolha ou cadastre o cliente."
                  : !podeVerCadastro
                    ? "A nota sai no CPF/CNPJ do cadastro dele, se tiver."
                    : clienteEscolhido?.cpf_cnpj
                      ? `A nota sai no ${clienteEscolhido.tipo_pessoa === "juridica" ? "CNPJ" : "CPF"} dele.`
                      : "Este cliente está sem CPF/CNPJ no cadastro — a nota sai sem identificação."}
              </p>
            </div>

            <Campo label="Vendedor">
              <Combobox
                tamanho="filtro"
                opcoes={funcionarios.map((funcionario) => ({
                  valor: funcionario.id,
                  rotulo: funcionario.nome,
                }))}
                valor={vendedorId}
                onMudar={(valor) => setValue("vendedor_id", valor)}
                opcaoVazia="Sem vendedor"
                placeholder="Selecione o vendedor"
                desabilitado={noPagamento}
              />
            </Campo>

            {/* "De onde veio" (#1021). No Consumidor começa em branco e fica
                só na venda; com um cliente, vem a origem dele. */}
            <CampoOrigem
              registroOrigem={register("origem")}
              registroDetalhe={register("origem_detalhe")}
              sugestao={origemSugerida(clienteEscolhido ?? { id: clienteId })}
              origemAtual={watch("origem")}
              onSugerir={(origem) => setValue("origem", origem)}
            />
          </section>

          <section className="space-y-4">
            {!pecasTravadas && (
              <BuscaDeItens
                pecas={pecasAtivas}
                saldoPorPeca={saldoPorPeca}
                saldoCarregado={saldoCarregado}
                desabilitado={noPagamento}
                onEscolher={adicionar}
                inputRef={buscaRef}
              />
            )}

            <TabelaDeItens
              comTecnico={false}
              vazio={fields.length === 0}
              textoVazio="Nenhuma peça ainda: passe o leitor ou procure a peça acima."
            >
              {fields.map((campo, indice) => {
                const item = itens[indice];
                const erros = errors.itens?.[indice];
                return (
                  <LinhaDaVenda
                    key={campo.id}
                    indice={indice}
                    item={item}
                    peca={pecasAtivas.find((p) => p.id === item?.peca_id)}
                    register={register}
                    saldo={saldoCarregado && item ? saldoPorPeca.get(item.peca_id) : undefined}
                    saldoCarregado={saldoCarregado}
                    custoPeca={custoPeca}
                    erroQuantidade={erros?.quantidade?.message}
                    erroDesconto={erros?.desconto?.message}
                    erroMotivo={erros?.desconto_motivo?.message}
                    gravada={pecasTravadas ? pecasGravadas[indice] : undefined}
                    fica={indice < pecasGravadas.length}
                    onRemover={() => remove(indice)}
                  />
                );
              })}
            </TabelaDeItens>
            {erroDosItens && <p className="text-rotulo text-perigo">{erroDosItens}</p>}
          </section>
        </fieldset>

        {/* Mesma barra grudada no rodapé da OS (e pelo mesmo motivo: com a
            venda cheia, o total não pode sair de vista). `sticky`, nunca
            `fixed` — ver o comentário em OrdemServicoForm. */}
        <div className="sticky bottom-0 z-10 -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-linha bg-janela px-4 py-3">
          <ApoioDoTotal lucro={lucro} calculando={calculando} />
          {/* Com o pagamento aberto (na janela, por cima), estes botões ficam
              atrás dela, sem clique (a janela trava o fundo). Continuam na
              tela de propósito: ao fechar a janela, o foco volta pro "Ir para
              o pagamento" que a abriu. "Mudar as peças" é o botão de desistir
              da própria janela. */}
          <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-2">
            <TotalGrande rotulo="Total" valor={total} />
            <div className="flex flex-wrap gap-3">
              <Botao variante="fantasma" tamanho="grande" onClick={onCancelar}>
                Cancelar
              </Botao>
              {onSalvarOrcamento && !orcamento && !soOrcamento && (
                <Botao
                  grava
                  variante="secundario"
                  tamanho="grande"
                  onClick={handleSubmit(salvarComoOrcamento)}
                  ocupado={salvandoOrcamento}
                >
                  Salvar como orçamento
                </Botao>
              )}
              <Botao variante="principal" tamanho="grande" type="submit" ocupado={salvandoOrcamento && soOrcamento}>
                {soOrcamento ? "Salvar orçamento" : "Ir para o pagamento"}
              </Botao>
            </div>
          </div>
        </div>
        {erroDoOrcamento && (
          <p role="alert" className="text-rotulo text-perigo">
            {erroDoOrcamento}
          </p>
        )}
      </form>

      {/* Fora do <form> das peças: o pagamento é outro <form>, e um dentro
          do outro é HTML inválido. Abre numa janela (visual novo, tarefa 7):
          as peças ficam travadas atrás dela, e "Mudar as peças" volta pra
          elas. */}
      {onRegistrar && itensDoPagamento && (
        <FaturamentoCard
          ordem={{
            numero: 0,
            tipo: "venda_balcao",
            cliente_id: clienteId,
            cliente: { nome: nomeDoCliente },
            itens: comoItensDaOrdem(itensDoPagamento),
          }}
          titulo="Pagamento da venda"
          descricao={nomeDoCliente}
          rotuloConfirmar="Confirmar venda"
          rotuloCancelar="Mudar as peças"
          formaSugerida={formaSugeridaDoCliente?.(clienteId) ?? null}
          jurosParcelas={jurosParcelas}
          onConfirmar={(pagamentos, parcelas, previsaoRecebimento) =>
            onRegistrar(
              dadosDaVenda(watch()),
              itensDoPagamento,
              { pagamentos, parcelas, previsaoRecebimento },
            )
          }
          onCancelar={() => setItensDoPagamento(null)}
        />
      )}

      {cadastrandoCliente && (
        <NovoClienteVendaModal
          onFechar={() => setCadastrandoCliente(false)}
          onCadastrar={cadastrarCliente}
        />
      )}
    </>
  );
}

/**
 * Uma linha da venda (#1106): componente à parte pra cada linha ter os seus
 * avisos no campo (`useAvisosDaLinha`, o mesmo da OS), que saem da frente
 * enquanto a pessoa digita e voltam ao sair do campo.
 */
function LinhaDaVenda({
  indice,
  item,
  peca,
  register,
  saldo,
  saldoCarregado,
  custoPeca,
  erroQuantidade,
  erroDesconto,
  erroMotivo,
  gravada,
  fica,
  onRemover,
}: {
  indice: number;
  item: ItemVendaValues | undefined;
  peca: PecaJanela | undefined;
  register: UseFormRegister<VendaBalcaoFormValues>;
  saldo: number | undefined;
  saldoCarregado: boolean;
  custoPeca: MapaCusto | null;
  erroQuantidade: string | undefined;
  erroDesconto: string | undefined;
  erroMotivo: string | undefined;
  /**
   * O item do orçamento, no "Virar venda" (#888): quantidade, preço e desconto
   * travados, e o motivo do desconto é o que já está gravado nele.
   */
  gravada: ItemOS | undefined;
  /** Peça já gravada no orçamento: corrige, mas não sai. */
  fica: boolean;
  onRemover: () => void;
}) {
  const nome = item?.descricao ?? "peça";
  const travada = !!gravada;
  // Com desconto, quem diz se o valor cabe na peça é a prévia, na hora (#1323).
  const previa = item ? previaDoDesconto(item) : null;
  const erroItem = erroQuantidade ?? (previa ? undefined : erroDesconto);
  const avisosDaLinha = useAvisosDaLinha({
    pecaId: item?.peca_id || null,
    descricao: item?.descricao ?? "",
    quantidade: item?.quantidade ?? "",
    preco: item?.preco_unitario ?? "",
    desconto: item?.desconto ?? "",
    custo: item?.peca_id ? (custoPeca?.get(item.peca_id) ?? null) : null,
    avisoEstoque: saldoCarregado && item ? avisoSaldoInsuficiente(item.quantidade, saldo) : null,
    avisoSemCusto: avisoPecaSemCusto(peca),
  });
  return (
    <LinhaDeItem
      comTecnico={false}
      tipo="peca"
      descricaoParaLeitor={nome}
      descricao={item?.descricao}
      avisos={
        <>
          {avisosDaLinha.avisos}
          {erroItem && <p className="text-rotulo text-perigo">{erroItem}</p>}
        </>
      }
      quantidade={
        <input
          type="number"
          step="0.01"
          min="0"
          aria-label={`Quantidade de ${nome}`}
          {...avisosDaLinha.campoQuantidade(register(`itens.${indice}.quantidade`))}
          readOnly={travada}
          className={CLASSE_CAMPO_DA_LINHA}
        />
      }
      preco={
        <input
          type="number"
          step="0.01"
          min="0"
          aria-label={`Preço de ${nome}`}
          {...avisosDaLinha.campoPreco(register(`itens.${indice}.preco_unitario`))}
          readOnly={travada}
          className={CLASSE_CAMPO_DA_LINHA}
        />
      }
      desconto={
        <input
          type="number"
          step="0.01"
          min="0"
          aria-label={`Desconto de ${nome}`}
          {...avisosDaLinha.campoDesconto(register(`itens.${indice}.desconto`))}
          readOnly={travada}
          className={CLASSE_CAMPO_DA_LINHA}
        />
      }
      total={item ? totalDoItem(item) : null}
      embaixo={
        previa &&
        (gravada ? (
          <div className="space-y-1">
            <p className="text-rotulo text-texto-2">{textoDoDesconto(gravada)}</p>
            <PreviaDoDesconto previa={previa} />
          </div>
        ) : (
          <CampoMotivoDoDesconto
            nome={nome}
            registro={register(`itens.${indice}.desconto_motivo`)}
            previa={previa}
            erro={erroMotivo}
          />
        ))
      }
      acao={
        travada || fica ? null : (
          <Dica texto="Tirar da venda">
            <Botao
              soIcone
              variante="fantasma"
              icone={<Trash2 />}
              aria-label={`Tirar ${nome} da venda`}
              onClick={onRemover}
            />
          </Dica>
        )
      }
    />
  );
}

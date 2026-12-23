import { Trash2 } from "lucide-react";
import { useId, useRef, useState, type ChangeEvent, type FocusEvent, type ReactNode } from "react";
import type { UseFormRegister, UseFormRegisterReturn, UseFormSetValue, UseFormWatch } from "react-hook-form";
import {
  AvisoNoCampo,
  avisoDispensado,
  dispensarAviso,
  useAvisoAoSair,
} from "@/components/AvisoNoCampo";
import { Combobox } from "@/components/Combobox";
import { avisoPecaSemCusto, avisoSaldoInsuficiente } from "@/schemas/avisosOrdemServico";
import { ocorrenciasDaRegra } from "@/schemas/conferencia";
import type { MapaCusto } from "@/schemas/metricasCaixa";
import {
  paraDisplayNumero,
  previaDoDesconto,
  TAMANHO_MAXIMO_MOTIVO,
  totalItensFormulario,
  type OrdemServicoFormValues,
} from "@/schemas/ordemServico";
import type { FuncionarioPublico } from "@/types/funcionario";
import type { TipoItemOS } from "@/types/os";
import type { PecaJanela } from "@/types/peca";
import type { Servico } from "@/types/servico";
import {
  AvisoDaLinha,
  BotaoAbrirItem,
  CLASSE_CAMPO_DA_LINHA,
  LinhaDeItem,
} from "./campos/TabelaDeItens";

interface ItemOSRowProps {
  index: number;
  register: UseFormRegister<OrdemServicoFormValues>;
  watch: UseFormWatch<OrdemServicoFormValues>;
  setValue: UseFormSetValue<OrdemServicoFormValues>;
  pecas: PecaJanela[];
  servicos: Servico[];
  funcionarios: FuncionarioPublico[];
  /**
   * Saldo em estoque por peça (id da peça → saldo da loja). Chega vazio
   * enquanto a consulta de movimentações não voltou — nesse meio-tempo os
   * avisos ficam calados, que é melhor que anunciar "estoque zerado" pra
   * tudo enquanto carrega.
   */
  saldoPorPeca: Map<string, number>;
  saldoCarregado: boolean;
  /**
   * Só o orçamento (#655): a peça pode ser digitada sem estar no cadastro
   * ("peça avulsa"), com custo opcional. OS comum e balcão continuam só com
   * peça do cadastro.
   */
  permitePecaAvulsa?: boolean;
  /**
   * O custo das peças do cadastro, pra avisar "abaixo do custo" (#1106). Só
   * chega pra quem tem o módulo Estoque (`useCustosDoLucro`): sem ele, null, e
   * o aviso cala (o custo nunca sai da janela de peças, #366).
   */
  custoPeca?: MapaCusto | null;
  onRemover: () => void;
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * Embaixo do desconto (#1323): de quanto por quanto o item fica, antes de
 * salvar; ou, em vermelho, por que esse desconto não pode. Usada também pela
 * correção do item já lançado (`ItemExistenteRow`).
 */
export function PreviaDoDesconto({ previa }: { previa: ReturnType<typeof previaDoDesconto> }) {
  if (!previa) return null;
  if (previa.problema !== null) return <p className="text-rotulo text-perigo">{previa.problema}</p>;
  return (
    <p className="text-rotulo tabular-nums text-texto-2">
      {`De ${formatarMoeda(previa.de)} por ${formatarMoeda(previa.por)}`}
    </p>
  );
}

/**
 * O motivo do desconto e a prévia, embaixo da linha (#1323). Usado pela OS e
 * pela venda de balcão. O `erro` (falta o motivo) só aparece quando o valor do
 * desconto cabe no item: uma frase vermelha por vez.
 */
export function CampoMotivoDoDesconto({
  nome,
  registro,
  previa,
  erro,
}: {
  nome: string;
  registro: UseFormRegisterReturn;
  previa: NonNullable<ReturnType<typeof previaDoDesconto>>;
  erro?: string;
}) {
  return (
    <div className="space-y-1 rounded-xl bg-poco p-3">
      <label className="sakura-rotulo">
        Motivo do desconto
        <input
          type="text"
          maxLength={TAMANHO_MAXIMO_MOTIVO}
          placeholder="Por exemplo: cliente antigo"
          aria-label={`Motivo do desconto de ${nome}`}
          {...registro}
          className="sakura-campo"
        />
      </label>
      <PreviaDoDesconto previa={previa} />
      {erro && previa.problema === null && <p className="text-rotulo text-perigo">{erro}</p>}
    </div>
  );
}

function numeroDoCampo(valor: string | undefined): number {
  const numero = Number(valor ?? "");
  return Number.isFinite(numero) ? numero : 0;
}

/**
 * Os avisos de uma linha de peça (#1106), na peça `AvisoNoCampo`: o estoque
 * que fica negativo, a peça sem custo e a peça abaixo do custo (com "não
 * avisar de novo pra esta peça", guardado neste computador). Saem da frente
 * enquanto a pessoa digita a quantidade, o preço ou o desconto, e voltam ao
 * sair do campo. Usado pela OS e pela venda de balcão.
 */
export function useAvisosDaLinha({
  pecaId,
  descricao,
  quantidade,
  preco,
  desconto,
  custo,
  avisoEstoque,
  avisoSemCusto,
}: {
  pecaId: string | null;
  descricao: string;
  quantidade: string;
  preco: string;
  desconto: string;
  /** Custo da unidade; null = não se sabe (o aviso de abaixo do custo cala). */
  custo: number | null;
  avisoEstoque: string | null;
  avisoSemCusto: string | null;
}) {
  const linha = useAvisoAoSair(true);
  const idEstoque = useId();
  const idSemCusto = useId();
  const idAbaixo = useId();
  const [dispensadoAgora, setDispensadoAgora] = useState<string | null>(null);
  // Pra onde o foco volta depois de "não avisar de novo" (#1294): o preço.
  const campoPrecoRef = useRef<HTMLInputElement | null>(null);
  const chave = pecaId ? `abaixo_do_custo:${pecaId}` : null;
  const dispensado = chave != null && (dispensadoAgora === chave || avisoDispensado(chave));

  // A conta (e a frase) é da tabela de conferências (#1105), em centavos.
  const abaixo =
    custo != null && !dispensado
      ? (ocorrenciasDaRegra("abaixo_do_custo", {
          veiculo_id: null,
          km_entrada: null,
          itens: [
            {
              id: "linha",
              tipo: "peca",
              descricao,
              peca_id: pecaId,
              quantidade: numeroDoCampo(quantidade),
              preco_unitario: numeroDoCampo(preco),
              desconto: numeroDoCampo(desconto),
              preco_custo: custo,
            },
          ],
        })[0]?.frase ?? null)
      : null;

  const estoque = linha.mostrar ? avisoEstoque : null;
  const semCusto = linha.mostrar ? avisoSemCusto : null;
  const abaixoVisivel = linha.mostrar ? abaixo : null;

  function juntar(...ids: (string | false | null)[]) {
    const lista = ids.filter(Boolean).join(" ");
    return lista || undefined;
  }

  /** Junta os do `register` com os do aviso (os dois precisam rodar). */
  function campo(
    registro: UseFormRegisterReturn,
    descrito: string | undefined,
    guardarEm?: { current: HTMLInputElement | null },
  ) {
    return {
      ...registro,
      ref: (el: HTMLInputElement | null) => {
        registro.ref(el);
        if (guardarEm) guardarEm.current = el;
      },
      onChange: (e: ChangeEvent<HTMLInputElement>) => {
        linha.aoDigitar();
        return registro.onChange(e);
      },
      onBlur: (e: FocusEvent<HTMLInputElement>) => {
        linha.aoSair();
        return registro.onBlur(e);
      },
      "aria-describedby": descrito,
    };
  }

  const avisos: ReactNode = (
    <>
      {estoque && <AvisoNoCampo id={idEstoque} frase={estoque} />}
      {semCusto && <AvisoNoCampo id={idSemCusto} frase={semCusto} />}
      {abaixoVisivel && (
        <AvisoNoCampo
          id={idAbaixo}
          frase={abaixoVisivel}
          acao={
            chave
              ? {
                  rotulo: "não avisar de novo pra esta peça",
                  aoClicar: () => {
                    dispensarAviso(chave);
                    setDispensadoAgora(chave);
                  },
                  focoVoltaPara: campoPrecoRef,
                  // O botão fica antes dos campos da linha (TabelaDeItens).
                  atalhoShiftTab: false,
                }
              : undefined
          }
        />
      )}
    </>
  );

  return {
    avisos,
    campoQuantidade: (registro: UseFormRegisterReturn) => campo(registro, juntar(estoque && idEstoque)),
    campoPreco: (registro: UseFormRegisterReturn) =>
      campo(registro, juntar(semCusto && idSemCusto, abaixoVisivel && idAbaixo), campoPrecoRef),
    campoDesconto: (registro: UseFormRegisterReturn) => campo(registro, juntar(abaixoVisivel && idAbaixo)),
  };
}

/**
 * Uma linha de item NOVO da OS (ainda não gravado), na tabela de itens
 * (#1087). Quantidade, preço, desconto e técnico se editam na linha; o resto
 * (trocar tipo e peça/serviço, descrição, custo, saldo) fica no "Abrir o
 * item". Item sem cadastro já nasce aberto, pra digitar a descrição.
 */
export function ItemOSRow({
  index,
  register,
  watch,
  setValue,
  pecas,
  servicos,
  funcionarios,
  saldoPorPeca,
  saldoCarregado,
  permitePecaAvulsa = false,
  custoPeca = null,
  onRemover,
}: ItemOSRowProps) {
  const tipo = watch(`itens.${index}.tipo`);
  const pecaId = watch(`itens.${index}.peca_id`);
  const servicoId = watch(`itens.${index}.servico_id`);
  const descricao = watch(`itens.${index}.descricao`);
  const item = watch(`itens.${index}`);
  const idDoTecnico = useId();

  const servicoEhAvulso = tipo === "servico" && !servicoId;
  const pecaEhAvulsa = permitePecaAvulsa && tipo === "peca" && !pecaId;
  const [aberto, setAberto] = useState(servicoEhAvulso || pecaEhAvulsa);

  function aoMudarTipo(novoTipo: TipoItemOS) {
    setValue(`itens.${index}.tipo`, novoTipo);
    setValue(`itens.${index}.peca_id`, "");
    setValue(`itens.${index}.servico_id`, "");
    setValue(`itens.${index}.descricao`, "");
    setValue(`itens.${index}.preco_unitario`, "");
    setValue(`itens.${index}.custo_unitario`, "");
  }

  function aoMudarPeca(novaPecaId: string) {
    const peca = pecas.find((p) => p.id === novaPecaId);
    setValue(`itens.${index}.peca_id`, novaPecaId);
    setValue(`itens.${index}.custo_unitario`, "");
    setValue(`itens.${index}.descricao`, peca?.descricao ?? "");
    setValue(`itens.${index}.preco_unitario`, paraDisplayNumero(peca?.preco_venda ?? 0));
  }

  function aoMudarServico(novoServicoId: string) {
    const servico = servicos.find((s) => s.id === novoServicoId);
    setValue(`itens.${index}.servico_id`, novoServicoId);
    setValue(`itens.${index}.descricao`, servico?.descricao ?? "");
    setValue(`itens.${index}.preco_unitario`, paraDisplayNumero(servico?.preco_padrao ?? 0));
  }

  const textoPecaVazia = permitePecaAvulsa ? "Peça sem cadastro (digitar abaixo)" : "Selecione a peça";
  const nome = descricao || "item novo";
  const totalItem = item ? totalItensFormulario([item]) : 0;

  // Os dois avisos de peça (item TL-08 do guia). Nenhum deles impede de
  // salvar: o balcão não pode parar por causa de cadastro incompleto — a
  // regra é avisar enquanto ainda é barato consertar. As frases em si são
  // funções puras testadas em `schemas/avisosOrdemServico.ts`.
  const pecaEscolhida = tipo === "peca" ? pecas.find((p) => p.id === pecaId) : undefined;
  const saldoDaPeca = pecaEscolhida ? saldoPorPeca.get(pecaEscolhida.id) : undefined;
  const avisoEstoque =
    pecaEscolhida && saldoCarregado
      ? avisoSaldoInsuficiente(item?.quantidade ?? "", saldoDaPeca)
      : null;
  const avisoCusto = avisoPecaSemCusto(pecaEscolhida);
  const semDescricao = (servicoEhAvulso || pecaEhAvulsa) && descricao.trim() === "";

  // O custo da unidade, quando se sabe: a peça avulsa do orçamento tem o
  // digitado; a do cadastro, o do Estoque (só pra quem vê custo).
  const custoAvulsa = item?.custo_unitario?.trim() ? Number(item.custo_unitario) : null;
  const custoDaLinha =
    tipo !== "peca"
      ? null
      : pecaEhAvulsa
        ? Number.isFinite(custoAvulsa) ? custoAvulsa : null
        : pecaId
          ? (custoPeca?.get(pecaId) ?? null)
          : null;
  const avisosDaLinha = useAvisosDaLinha({
    pecaId: tipo === "peca" && pecaId ? pecaId : null,
    descricao,
    quantidade: item?.quantidade ?? "",
    preco: item?.preco_unitario ?? "",
    desconto: item?.desconto ?? "",
    custo: custoDaLinha,
    avisoEstoque,
    avisoSemCusto: avisoCusto,
  });

  // O motivo (#1323) aparece assim que há desconto, sem precisar abrir o item.
  const previa = item ? previaDoDesconto(item) : null;
  const doDesconto = previa && (
    <CampoMotivoDoDesconto
      nome={nome}
      registro={register(`itens.${index}.desconto_motivo`)}
      previa={previa}
    />
  );

  const detalhe = aberto && (
    <div className="space-y-3 rounded-xl bg-poco p-3">
      <div className="flex min-w-0 flex-wrap gap-3">
        <label className="sakura-rotulo w-32 shrink-0">
          Tipo
          <select
            value={tipo}
            onChange={(e) => aoMudarTipo(e.target.value as TipoItemOS)}
            className="sakura-campo"
          >
            <option value="peca">Peça</option>
            <option value="servico">Serviço</option>
          </select>
        </label>

        <div className="sakura-rotulo min-w-0 flex-1 basis-64">
          {tipo === "peca" ? "Peça do cadastro" : "Serviço do cadastro"}
          {tipo === "peca" ? (
            <Combobox
              opcoes={pecas.map((peca) => ({ valor: peca.id, rotulo: peca.descricao }))}
              valor={pecaId}
              onMudar={aoMudarPeca}
              opcaoVazia={textoPecaVazia}
              placeholder={textoPecaVazia}
            />
          ) : (
            <Combobox
              opcoes={servicos.map((servico) => ({ valor: servico.id, rotulo: servico.descricao }))}
              valor={servicoId}
              onMudar={aoMudarServico}
              opcaoVazia="Serviço avulso (digitar abaixo)"
              placeholder="Serviço avulso (digitar abaixo)"
            />
          )}
        </div>
      </div>

      {servicoEhAvulso && (
        <input
          type="text"
          placeholder="Descrição do serviço"
          aria-label="Descrição do serviço"
          {...register(`itens.${index}.descricao`)}
          className="sakura-campo"
        />
      )}

      {pecaEhAvulsa && (
        <div className="flex min-w-0 flex-wrap gap-3">
          <input
            type="text"
            placeholder="Descrição da peça"
            aria-label="Descrição da peça"
            {...register(`itens.${index}.descricao`)}
            className="sakura-campo min-w-0 flex-1 basis-64"
          />
          <label className="sakura-rotulo w-44 shrink-0">
            Custo (opcional)
            <input
              type="number"
              min="0"
              step="0.01"
              {...register(`itens.${index}.custo_unitario`)}
              className="sakura-campo tabular-nums"
            />
          </label>
        </div>
      )}

      {/* O saldo só aparece aqui quando NÃO há aviso de estoque: o aviso já
          começa dizendo o saldo, e mostrar os dois seguidos era a mesma
          informação repetida em duas linhas coladas. */}
      {pecaEscolhida && saldoCarregado && !avisoEstoque && (
        <p className="text-rotulo text-texto-2">
          {`Saldo em estoque: ${(saldoDaPeca ?? 0).toLocaleString("pt-BR")}${
            pecaEscolhida.unidade ? ` ${pecaEscolhida.unidade}` : ""
          }`}
        </p>
      )}
    </div>
  );

  return (
    <LinhaDeItem
      comTecnico
      tipo={tipo}
      descricaoParaLeitor={nome}
      descricao={descricao || <span className="text-texto-2">Sem descrição ainda</span>}
      avisos={
        <>
          {avisosDaLinha.avisos}
          {semDescricao && (
            <AvisoDaLinha>Escreva a descrição: item sem descrição não é salvo.</AvisoDaLinha>
          )}
        </>
      }
      quantidade={
        <input
          type="number"
          min="0.01"
          step="0.01"
          aria-label={`Quantidade de ${nome}`}
          {...avisosDaLinha.campoQuantidade(register(`itens.${index}.quantidade`))}
          className={CLASSE_CAMPO_DA_LINHA}
        />
      }
      preco={
        <input
          type="number"
          min="0"
          step="0.01"
          aria-label={`Preço de ${nome}`}
          {...avisosDaLinha.campoPreco(register(`itens.${index}.preco_unitario`))}
          className={CLASSE_CAMPO_DA_LINHA}
        />
      }
      desconto={
        <input
          type="number"
          min="0"
          step="0.01"
          aria-label={`Desconto de ${nome}`}
          {...avisosDaLinha.campoDesconto(register(`itens.${index}.desconto`))}
          className={CLASSE_CAMPO_DA_LINHA}
        />
      }
      tecnico={
        <div className="flex min-w-0 items-center gap-2 xl:block">
          <label htmlFor={idDoTecnico} className="shrink-0 text-meta text-texto-2 xl:sr-only">
            Técnico
          </label>
          <Combobox
            id={idDoTecnico}
            className="min-w-0 flex-1"
            opcoes={funcionarios.map((funcionario) => ({
              valor: funcionario.id,
              rotulo: funcionario.nome,
            }))}
            valor={watch(`itens.${index}.tecnico_id`)}
            onMudar={(v) => setValue(`itens.${index}.tecnico_id`, v)}
            opcaoVazia="Sem técnico definido"
            placeholder="Sem técnico definido"
          />
        </div>
      }
      total={totalItem}
      acao={<BotaoAbrirItem aberto={aberto} nome={nome} aoClicar={() => setAberto((a) => !a)} />}
      noMenu={[
        {
          tipo: "menu",
          rotulo: "Tirar da OS",
          icone: <Trash2 />,
          perigosa: true,
          // Item novo, ainda não salvo: sem janela de confirmação, é desfeito só
          // tirando (e buscando de novo).
          aoClicar: onRemover,
        },
      ]}
      embaixo={
        doDesconto || detalhe ? (
          <div className="space-y-2">
            {doDesconto}
            {detalhe}
          </div>
        ) : null
      }
    />
  );
}

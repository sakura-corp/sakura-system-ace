import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Abas } from "@/components/Abas";
import { AvisoDeCerto, AvisoDeErro } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import { CartaoNumero } from "@/components/CartaoNumero";
import { Chips } from "@/components/Chips";
import { JanelaDeConfirmar, type PedidoDeConfirmar } from "@/components/JanelaDeConfirmar";
import { Selo } from "@/components/Selo";
import { hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import {
  carregarDadosDaSugestao,
  gerarPedidosDaSugestao,
  type DadosDaSugestao,
  type ResultadoDoGerarPedidos,
} from "@/lib/sugestaoCompra";
import { formatarMoeda, somar } from "@/schemas/dinheiro";
import {
  agruparPorFornecedor,
  diasDoGraficoDaPeca,
  contarCadastroAArrumar,
  lerQuantidadeDigitada,
  montarDinheiroParado,
  montarSugestaoCompra,
  totalDaLinha,
  type GrupoPorFornecedor,
  type LinhaSugestaoCompra,
  type PecaAArrumar,
  type PecaParaDinheiroParado,
} from "@/schemas/estoque";
import { AbaDinheiroParado, LinkDaPeca } from "./DinheiroParadoAba";
import { MiniGraficoDaPeca } from "./MiniGraficoDaPeca";

/**
 * A tela "Comprar" do Estoque (#1104): a Sugestão de compra, que antes morava
 * numa aba de Fornecedores, em blocos por fornecedor. Uma pergunta: "quanto
 * comprar e de quem?". A conta é a da #1102 (src/schemas/estoque.ts); aqui só
 * se mostra, se deixa a pessoa mudar a quantidade e se gera o pedido.
 */
interface Props {
  lojaId: string;
  operadorId: string | null;
  /** Avisa a página que há pedidos novos (a tela de Fornecedores recarrega a aba de pedidos). */
  onPedidosCriados?: () => void;
  /**
   * O custo de cada peça (peca_id -> preco_custo), pra conta do dinheiro
   * parado. Sem ele (a página ainda não tem, ou a carga dela falhou), a tela
   * diz que não sabe: mapa vazio faria toda peça parecer "sem custo".
   */
  custos?: ReadonlyMap<string, number | null>;
  /**
   * O dia da última venda de cada peça, no histórico inteiro. Sem ele, a tela
   * diz que não sabe: mapa vazio faria toda peça antiga parecer "parada".
   */
  ultimaSaida?: ReadonlyMap<string, string>;
  /** Qual aba abre primeiro. */
  abaInicial?: AbaDoComprar;
  /** Abre o cadastro da peça. */
  onAbrirPeca?: (pecaId: string) => void;
}

export type AbaDoComprar = "sugestao" | "parado";

type Filtro = "agora" | "acabar" | "zerados" | "poucoHistorico" | "todos";

const UM_DECIMAL = { minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;
const compararNomes = new Intl.Collator("pt-BR").compare;

type Confirmacao = { tipo: "bloco"; fornecedorId: string } | { tipo: "todos" };

function juntarComE(partes: string[]): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
}
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "AAAA-MM-DD" -> "DD/MM/AAAA". */
function dataBR(dia: string): string {
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}

// A mesma regra do grupo 0 do `montarSugestaoCompra`: saldo zero e vendeu nas
// 12 semanas. Não pelo ritmo, que é 0 na peça nova e no pouco histórico.
const zeradoEVendendo = (l: LinhaSugestaoCompra) => l.saldo <= 0 && l.explicacao.dozeSemanas.vendido > 0;

function passaNoFiltro(l: LinhaSugestaoCompra, filtro: Filtro): boolean {
  switch (filtro) {
    case "agora":
      // A quantidade SUGERIDA, e não a digitada: apagar o número pra digitar
      // outro não pode fazer a linha sumir no meio da digitação.
      return l.quantidadeSugerida > 0;
    case "acabar":
      return l.saldo > 0;
    case "zerados":
      return l.saldo <= 0;
    case "poucoHistorico":
      return l.explicacao.poucoHistorico !== null;
    default:
      return true;
  }
}

interface Bloco {
  id: string;
  nome: string;
  linhas: LinhaSugestaoCompra[];
}

export function ComprarSection({
  lojaId,
  operadorId,
  onPedidosCriados,
  custos,
  ultimaSaida,
  abaInicial = "sugestao",
  onAbrirPeca,
}: Props) {
  const navigate = useNavigate();
  const [dados, setDados] = useState<DadosDaSugestao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // O que a pessoa mudou nas quantidades, por peça. Quem não mexeu usa a sugerida.
  const [editadas, setEditadas] = useState<Record<string, string>>({});
  const [filtro, setFiltro] = useState<Filtro>("agora");
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(new Set());
  const [confirmando, setConfirmando] = useState<Confirmacao | null>(null);
  const [gerando, setGerando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoDoGerarPedidos | null>(null);
  const [aba, setAba] = useState<AbaDoComprar>(abaInicial);
  const [arrumarAberto, setArrumarAberto] = useState(false);
  // Quem pede outra aba (o link dos Relatórios) com a tela já aberta.
  useEffect(() => setAba(abaInicial), [abaInicial]);

  // A loja da última carga pedida: se a pessoa trocar de loja no meio, a
  // resposta da loja antiga chega depois e não pode tomar o lugar da nova
  // (o mesmo da #903, #927 e #967).
  const lojaDaCarga = useRef(lojaId);
  // A loja que está na tela agora: o "Gerar pedido" que termina depois de a
  // pessoa trocar de loja não pode recarregar (nem mostrar) a loja antiga.
  const lojaNaTela = useRef(lojaId);
  lojaNaTela.current = lojaId;
  // Trava contra o segundo clique antes de o React redesenhar o botão desligado
  // (o `gerando` é estado, e estado só muda no próximo desenho).
  const criando = useRef(false);

  /** @returns se a lista nova chegou (falso se deu erro ou se a loja mudou). */
  async function carregar(): Promise<boolean> {
    const loja = lojaId;
    lojaDaCarga.current = loja;
    setErro(null);
    try {
      const novos = await carregarDadosDaSugestao(loja, hojeLocal());
      if (lojaDaCarga.current !== loja) return false;
      setDados(novos);
      setEditadas({});
      setAbertas(new Set());
      return true;
    } catch (err) {
      if (lojaDaCarga.current !== loja) return false;
      console.error("Erro ao carregar a sugestão de compra:", err);
      setErro(mensagemDeErro(err));
      return false;
    }
  }

  useEffect(() => {
    setDados(null);
    setResultado(null);
    setConfirmando(null);
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lojaId]);

  // O dia da conta fica fixo até a próxima carga (o mesmo dia da lista e do gráfico).
  const hoje = useMemo(() => hojeLocal(), [dados]); // eslint-disable-line react-hooks/exhaustive-deps
  const linhas = useMemo(() => (dados ? montarSugestaoCompra({ ...dados, hoje }) : []), [dados, hoje]);

  // As peças da carga com o custo que a página mandou (fora do mapa = sem custo).
  const pecasComCusto = useMemo<PecaParaDinheiroParado[] | null>(
    () =>
      dados && custos
        ? dados.pecas.map((p) => ({
            ...p,
            preco_custo: custos.get(p.id) ?? null,
          }))
        : null,
    [dados, custos],
  );
  const dinheiroParado = useMemo(
    () =>
      dados && pecasComCusto && ultimaSaida
        ? montarDinheiroParado({
            pecas: pecasComCusto,
            saldos: dados.saldos,
            movimentos: dados.movimentos,
            ultimaSaida,
            hoje,
          })
        : null,
    [dados, pecasComCusto, ultimaSaida, hoje],
  );
  const aArrumar = useMemo(
    () =>
      dados && pecasComCusto
        ? contarCadastroAArrumar({
            pecas: pecasComCusto,
            saldos: dados.saldos,
            cotacoes: dados.cotacoes,
          })
        : null,
    [dados, pecasComCusto],
  );

  // null = o que foi digitado não dá pra pedir (a tela marca e trava o gerar).
  function quantidadeDa(l: LinhaSugestaoCompra): number | null {
    return l.peca_id in editadas ? lerQuantidadeDigitada(editadas[l.peca_id]) : l.quantidadeSugerida;
  }

  /** Os pedidos de um conjunto de linhas, com as quantidades que a pessoa deixou. */
  function gruposDe(doConjunto: readonly LinhaSugestaoCompra[]): GrupoPorFornecedor[] {
    return agruparPorFornecedor(
      doConjunto.map((l) => ({
        peca_id: l.peca_id,
        descricao: l.descricao,
        quantidade: quantidadeDa(l) ?? 0,
        fornecedor: l.fornecedor,
        preco: l.preco,
      })),
    );
  }

  const todosOsGrupos = useMemo(
    () => gruposDe(linhas),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- gruposDe só lê `editadas`
    [linhas, editadas],
  );
  const invalidasNoTodo = linhas.filter((l) => l.fornecedor !== null && quantidadeDa(l) === null).length;

  const contagem: Record<Filtro, number> = {
    agora: linhas.filter((l) => passaNoFiltro(l, "agora")).length,
    acabar: linhas.filter((l) => passaNoFiltro(l, "acabar")).length,
    zerados: linhas.filter((l) => passaNoFiltro(l, "zerados")).length,
    poucoHistorico: linhas.filter((l) => passaNoFiltro(l, "poucoHistorico")).length,
    todos: linhas.length,
  };

  // Os blocos só com as linhas que o filtro deixa ver; por nome, e o "sem fornecedor" no fim.
  // Dentro do bloco, a ordem é a que a conta já deu (zerada e vendendo, depois
  // o que vai faltar; e a letra A primeiro em cada grupo): não se reordena aqui.
  const { blocos, semFornecedor } = useMemo(() => {
    const porFornecedor = new Map<string, Bloco>();
    const sem: Bloco = { id: "sem-fornecedor", nome: "Sem fornecedor cotado", linhas: [] };
    for (const l of linhas) {
      if (!passaNoFiltro(l, filtro)) continue;
      if (!l.fornecedor) {
        sem.linhas.push(l);
        continue;
      }
      const atual = porFornecedor.get(l.fornecedor.id) ?? { id: l.fornecedor.id, nome: l.fornecedor.nome, linhas: [] };
      atual.linhas.push(l);
      porFornecedor.set(l.fornecedor.id, atual);
    }
    const lista = Array.from(porFornecedor.values()).sort((a, b) => compararNomes(a.nome, b.nome));
    return { blocos: lista, semFornecedor: sem.linhas.length > 0 ? sem : null };
  }, [linhas, filtro]);

  const itensDoTodo = todosOsGrupos.reduce((n, g) => n + g.itens.length, 0);
  const totalDoTodo = somar(todosOsGrupos.map((g) => g.total));
  const zeradosQueVendem = linhas.filter(zeradoEVendendo).length;

  // O que a janela de confirmar está perguntando agora, e os pedidos que ela criaria.
  const gruposDaConfirmacao: GrupoPorFornecedor[] = (() => {
    if (!confirmando) return [];
    if (confirmando.tipo === "todos") return todosOsGrupos;
    const doBloco = blocos.find((b) => b.id === confirmando.fornecedorId);
    return doBloco ? gruposDe(doBloco.linhas) : [];
  })();

  function pedidoDeConfirmar(): PedidoDeConfirmar | null {
    if (!confirmando || gruposDaConfirmacao.length === 0) return null;
    const total = somar(gruposDaConfirmacao.map((g) => g.total));
    if (confirmando.tipo === "bloco") {
      const g = gruposDaConfirmacao[0];
      return {
        acao: "Gerar o pedido de",
        item: g.fornecedor.nome,
        explicacao: (
          <p>
            Vai criar 1 pedido com {plural(g.itens.length, "item", "itens")}, no total de {formatarMoeda(total)}.
          </p>
        ),
        botao: "Gerar pedido",
        tom: "normal",
      };
    }
    const n = gruposDaConfirmacao.length;
    return {
      acao: "Gerar",
      item: plural(n, "pedido", "pedidos"),
      explicacao: (
        <p>
          Vai criar {plural(n, "pedido", "pedidos")}, no total de {formatarMoeda(total)}:{" "}
          {juntarComE(
            gruposDaConfirmacao.map(
              (g) => `${g.fornecedor.nome} (${plural(g.itens.length, "item", "itens")}, ${formatarMoeda(g.total)})`,
            ),
          )}
          .
        </p>
      ),
      botao: `Gerar ${plural(n, "pedido", "pedidos")}`,
      tom: "normal",
    };
  }

  async function criar(grupos: GrupoPorFornecedor[]) {
    if (criando.current || grupos.length === 0) return;
    criando.current = true;
    const loja = lojaId;
    setGerando(true);
    try {
      const r = await gerarPedidosDaSugestao(grupos, loja, operadorId);
      if (lojaNaTela.current !== loja) return;
      setResultado(r);
      // Recarrega SEMPRE, com erro ou sem: o `criarPedido()` grava em partes,
      // então até o fornecedor que falhou pode ter ficado gravado. E o gerar só
      // destrava depois da recarga (o `gerando` segue ligado).
      onPedidosCriados?.();
      const recarregou = await carregar();
      // Se a recarga falhou, a lista na tela é a de ANTES dos pedidos (com o
      // "já pedido" zerado): gerar de novo dali duplicaria tudo. Ela sai da
      // tela, e só volta com um "Tentar de novo" que dê certo.
      if (!recarregou && lojaNaTela.current === loja) setDados(null);
    } finally {
      criando.current = false;
      setGerando(false);
    }
  }

  function alternarPorQue(pecaId: string) {
    setAbertas((antes) => {
      const novo = new Set(antes);
      if (!novo.delete(pecaId)) novo.add(pecaId);
      return novo;
    });
  }

  // O aviso do que o gerar fez. `listaAtualizada` é falso quando a recarga
  // falhou: aí não se pode dizer que a lista abaixo está em dia.
  function avisoDoResultado(listaAtualizada: boolean) {
    if (!resultado) return null;
    const Aviso = resultado.erro ? AvisoDeErro : AvisoDeCerto;
    return (
      <Aviso>
        {resultado.criados.length > 0 && (
          <>
            <p className="font-medium">Pedidos criados:</p>
            <ul className="list-inside list-disc">
              {resultado.criados.map((c) => (
                <li key={c.numero}>
                  Pedido {c.numero} — {c.fornecedorNome}
                </li>
              ))}
            </ul>
          </>
        )}
        {resultado.erro && (
          <>
            {resultado.comFalha && (
              <p className="mt-2 font-medium">
                {resultado.comFalha.fornecedorNome}: deu erro, e o pedido pode ter ficado gravado (inteiro ou sem
                itens). Confira na aba Pedidos de compra antes de gerar de novo.
              </p>
            )}
            {resultado.naoTentados.length > 0 && (
              <p className="mt-2 font-medium">
                Não foram tentados: {resultado.naoTentados.map((n) => n.fornecedorNome).join(", ")}
              </p>
            )}
            <p>{resultado.erro}</p>
            <p>
              Nada foi repetido sozinho.
              {listaAtualizada && " A lista abaixo já foi atualizada com o que ficou pedido."}
            </p>
          </>
        )}
      </Aviso>
    );
  }

  // Erro de leitura: SÓ o erro (e o resultado do gerar, se acabou de gerar).
  if (erro && !dados) {
    return (
      <div className="space-y-4">
        {avisoDoResultado(false)}
        <AvisoDeErro>
          <p>Não deu pra carregar a sugestão de compra: {erro}</p>
          {resultado && (
            <p className="mt-1">
              A lista some até carregar de novo, pra não pedir em dobro o que acabou de ser pedido.
            </p>
          )}
        </AvisoDeErro>
        <Botao onClick={() => carregar()}>Tentar de novo</Botao>
      </div>
    );
  }
  if (!dados) return <Esqueleto />;

  const janela = pedidoDeConfirmar();

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="mr-auto min-w-0 text-corpo text-texto-2">
          Quem decide é você. <span className="whitespace-nowrap">Conta de {dataBR(hoje)}</span>
        </p>
        {aArrumar && aArrumar.total > 0 && (
          <button
            type="button"
            aria-expanded={arrumarAberto}
            aria-controls="cadastro-a-arrumar"
            onClick={() => setArrumarAberto((v) => !v)}
            className="min-h-6 rounded text-corpo font-medium text-texto underline underline-offset-2 hover:text-texto-2"
          >
            {plural(aArrumar.total, "peça", "peças")} com cadastro a arrumar
          </button>
        )}
        {aba === "sugestao" && linhas.length > 0 && (
          <Botao
            onClick={() => setConfirmando({ tipo: "todos" })}
            disabled={gerando || invalidasNoTodo > 0 || todosOsGrupos.length === 0}
          >
            Gerar todos
          </Botao>
        )}
      </div>

      {aArrumar && aArrumar.total > 0 && arrumarAberto && (
        <div id="cadastro-a-arrumar" className="sakura-card min-w-0 space-y-3 p-4">
          <GrupoAArrumar titulo="Saldo negativo" pecas={aArrumar.saldoNegativo} onAbrirPeca={onAbrirPeca} />
          <GrupoAArrumar titulo="Sem custo" pecas={aArrumar.semCusto} onAbrirPeca={onAbrirPeca} />
          <GrupoAArrumar titulo="Sem nenhuma cotação" pecas={aArrumar.semCotacao} onAbrirPeca={onAbrirPeca} />
        </div>
      )}

      {avisoDoResultado(true)}

      <Abas
        rotulo="Partes do Comprar"
        ativa={aba}
        aoEscolher={setAba}
        prefixoId="aba-comprar"
        painel="painel-comprar"
        abas={[
          { valor: "sugestao", nome: "Sugestão" },
          { valor: "parado", nome: "Dinheiro parado" },
        ]}
      />

      <div role="tabpanel" id="painel-comprar" aria-labelledby={`aba-comprar-${aba}`} className="min-w-0 space-y-4">
        {aba === "parado" &&
          (dinheiroParado ? (
            <AbaDinheiroParado dinheiro={dinheiroParado} onAbrirPeca={onAbrirPeca} />
          ) : (
            <AvisoDeErro>
              Não deu pra ler o custo e as vendas das peças, e sem eles o dinheiro parado sairia errado. Saia do Comprar
              e entre de novo no Estoque pra carregar.
            </AvisoDeErro>
          ))}

        {aba === "sugestao" &&
          (linhas.length === 0 ? (
            <p className="text-corpo text-texto-2">Nenhuma peça precisa de compra agora.</p>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <CartaoNumero titulo="A comprar">
                  {formatarMoeda(totalDoTodo)}
                  <span className="ml-2 text-corpo font-normal text-texto-2">
                    {plural(itensDoTodo, "item", "itens")}
                  </span>
                </CartaoNumero>
                <CartaoNumero titulo="Zerados que vendem">{zeradosQueVendem}</CartaoNumero>
              </div>

              <Chips
                rotulo="Mostrar"
                valor={filtro}
                aoEscolher={setFiltro}
                opcoes={[
                  { valor: "agora", nome: `Pedir agora (${contagem.agora})` },
                  { valor: "acabar", nome: `Vai acabar (${contagem.acabar})` },
                  { valor: "zerados", nome: `Zerados (${contagem.zerados})` },
                  {
                    valor: "poucoHistorico",
                    nome: `Pouco histórico (${contagem.poucoHistorico})`,
                  },
                  { valor: "todos", nome: `Todos (${contagem.todos})` },
                ]}
              />

              {invalidasNoTodo > 0 && (
                <AvisoDeErro>
                  {invalidasNoTodo === 1 ? "1 linha tem" : `${invalidasNoTodo} linhas têm`} quantidade que não dá pra
                  pedir (use número sem sinal, com até 2 casas, ex.: 3 ou 2,5). Corrija pra gerar os pedidos.
                </AvisoDeErro>
              )}

              {blocos.length === 0 && !semFornecedor ? (
                <div className="flex flex-wrap items-center gap-3 text-corpo text-texto-2">
                  <p>Nenhuma peça neste filtro.</p>
                  <Botao tamanho="pequeno" onClick={() => setFiltro("todos")}>
                    Ver todas
                  </Botao>
                </div>
              ) : (
                <div className="space-y-4">
                  {blocos.map((b) => {
                    const grupo = gruposDe(b.linhas)[0];
                    const invalidas = b.linhas.filter((l) => quantidadeDa(l) === null).length;
                    const prazo = b.linhas[0].explicacao.prazo;
                    const idTitulo = `bloco-comprar-${b.id}`;
                    return (
                      <section key={b.id} aria-labelledby={idTitulo} className="sakura-card min-w-0">
                        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-linha px-4 py-3">
                          <div className="mr-auto min-w-0">
                            <h2 id={idTitulo} className="font-titulo text-corpo font-semibold text-texto">
                              {b.nome}
                            </h2>
                            <p className="text-rotulo text-texto-2">
                              entrega em {plural(prazo.dias, "dia", "dias")} ({prazo.medido ? "medido" : "padrão"})
                            </p>
                          </div>
                          <p className="text-corpo font-semibold tabular-nums text-texto">
                            {formatarMoeda(grupo?.total ?? 0)}
                          </p>
                          <Botao
                            variante="principal"
                            onClick={() =>
                              setConfirmando({
                                tipo: "bloco",
                                fornecedorId: b.id,
                              })
                            }
                            disabled={gerando || invalidas > 0 || !grupo}
                          >
                            Gerar pedido
                          </Botao>
                        </header>
                        <TabelaDoBloco
                          linhas={b.linhas}
                          pedivel
                          editadas={editadas}
                          quantidadeDa={quantidadeDa}
                          aoEditar={(pecaId, texto) =>
                            setEditadas((antes) => ({
                              ...antes,
                              [pecaId]: texto,
                            }))
                          }
                          abertas={abertas}
                          aoAlternar={alternarPorQue}
                          dados={dados}
                          hoje={hoje}
                        />
                      </section>
                    );
                  })}

                  {semFornecedor && (
                    <section aria-labelledby="bloco-comprar-sem-fornecedor" className="sakura-card min-w-0">
                      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-linha px-4 py-3">
                        <div className="mr-auto min-w-0">
                          <h2
                            id="bloco-comprar-sem-fornecedor"
                            className="font-titulo text-corpo font-semibold text-texto"
                          >
                            {semFornecedor.nome}
                          </h2>
                          <p className="text-rotulo text-texto-2">
                            Sem preço de fornecedor não dá pra gerar pedido. Registre uma cotação pra elas entrarem.
                          </p>
                        </div>
                        <Botao
                          onClick={() =>
                            navigate("/fornecedores", {
                              state: { aba: "pedidos" },
                            })
                          }
                        >
                          Cotar em Fornecedores
                        </Botao>
                      </header>
                      <TabelaDoBloco
                        linhas={semFornecedor.linhas}
                        pedivel={false}
                        editadas={editadas}
                        quantidadeDa={quantidadeDa}
                        aoEditar={() => {}}
                        abertas={abertas}
                        aoAlternar={alternarPorQue}
                        dados={dados}
                        hoje={hoje}
                      />
                    </section>
                  )}
                </div>
              )}
            </>
          ))}
      </div>

      {janela && (
        <JanelaDeConfirmar
          pedido={janela}
          aoCancelar={() => setConfirmando(null)}
          aoConfirmar={() => {
            const grupos = gruposDaConfirmacao;
            setConfirmando(null);
            void criar(grupos);
          }}
        />
      )}
    </div>
  );
}

function GrupoAArrumar({
  titulo,
  pecas,
  onAbrirPeca,
}: {
  titulo: string;
  pecas: readonly PecaAArrumar[];
  onAbrirPeca?: (pecaId: string) => void;
}) {
  if (pecas.length === 0) return null;
  return (
    <div className="min-w-0">
      <h3 className="text-rotulo font-semibold text-texto-2">{titulo}</h3>
      <ul className="mt-1 space-y-1 text-corpo">
        {pecas.map((p) => (
          <li key={p.peca_id} className="min-w-0">
            <LinkDaPeca pecaId={p.peca_id} descricao={p.descricao} onAbrirPeca={onAbrirPeca} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Esqueleto() {
  return (
    <div aria-busy="true" className="space-y-4">
      <p className="sr-only">Carregando a sugestão de compra...</p>
      {[0, 1].map((i) => (
        <div key={i} className="sakura-card animate-pulse space-y-3 p-4 motion-reduce:animate-none">
          <div className="h-5 w-48 rounded bg-passar" />
          <div className="h-10 rounded bg-passar" />
          <div className="h-10 rounded bg-passar" />
        </div>
      ))}
    </div>
  );
}

function TabelaDoBloco({
  linhas,
  pedivel,
  editadas,
  quantidadeDa,
  aoEditar,
  abertas,
  aoAlternar,
  dados,
  hoje,
}: {
  linhas: readonly LinhaSugestaoCompra[];
  /** Falso no bloco "sem fornecedor": a quantidade é só informação. */
  pedivel: boolean;
  editadas: Record<string, string>;
  quantidadeDa: (l: LinhaSugestaoCompra) => number | null;
  aoEditar: (pecaId: string, texto: string) => void;
  abertas: ReadonlySet<string>;
  aoAlternar: (pecaId: string) => void;
  dados: DadosDaSugestao;
  hoje: string;
}) {
  return (
    <div className="overflow-x-auto">
      {/* Larguras fixas: as colunas de um bloco ficam embaixo das do bloco de cima. */}
      <table className="sakura-tabela min-w-[40rem] table-fixed">
        <colgroup>
          <col className="w-16" />
          <col />
          <col className="w-24" />
          <col className="w-24" />
          <col className="w-32" />
          <col className="w-32" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Letra</th>
            <th scope="col">Peça</th>
            <th scope="col" className="text-right">
              Tem
            </th>
            <th scope="col" className="text-right">
              Dura
            </th>
            <th scope="col" className="text-right">
              Comprar
            </th>
            <th scope="col" className="text-right">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => {
            const quantidade = quantidadeDa(l);
            const un = l.unidade ? ` ${l.unidade}` : "";
            const zerado = zeradoEVendendo(l);
            const aberta = abertas.has(l.peca_id);
            const idDoPorQue = `por-que-${l.peca_id}`;
            const texto = l.peca_id in editadas ? editadas[l.peca_id] : String(l.quantidadeSugerida);
            const mudou = pedivel && l.peca_id in editadas && lerQuantidadeDigitada(texto) !== l.quantidadeSugerida;
            const { poucoHistorico, vendasGrandes } = l.explicacao;
            return (
              <Fragment key={l.peca_id}>
                <tr className={zerado ? "bg-perigo/[0.06]" : undefined}>
                  <td className="font-semibold">{l.letra}</td>
                  <td className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 font-medium break-words">{l.descricao}</span>
                      {zerado && <Selo tipo="perigo" palavra="Zerado" />}
                    </div>
                    {l.jaPedido > 0 && <p className="text-rotulo text-texto-2">já pedido {l.jaPedido}</p>}
                    <button
                      type="button"
                      aria-expanded={aberta}
                      aria-controls={idDoPorQue}
                      aria-label={`Por quê? ${l.descricao}`}
                      onClick={() => aoAlternar(l.peca_id)}
                      className="mt-0.5 min-h-6 rounded text-rotulo font-medium text-texto-2 underline underline-offset-2 hover:text-texto"
                    >
                      Por quê?
                    </button>
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    {l.saldo}
                    {un}
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    {l.diasRestantes === null ? "—" : plural(Math.floor(l.diasRestantes), "dia", "dias")}
                  </td>
                  <td className="text-right">
                    {pedivel ? (
                      <>
                        <input
                          // Texto, e não "number": a caixa de número não aceita a vírgula
                          // do "2,5" (litro); quem confere é o lerQuantidadeDigitada.
                          type="text"
                          inputMode="decimal"
                          aria-label={`Quantidade de ${l.descricao}`}
                          value={texto}
                          aria-invalid={quantidade === null}
                          onChange={(e) => aoEditar(l.peca_id, e.target.value)}
                          className="sakura-campo sakura-campo-filtro h-10! w-24! px-2! text-right font-semibold tabular-nums"
                        />
                        {mudou && (
                          <p className="mt-1 text-rotulo text-texto-2">
                            você mudou de {l.quantidadeSugerida} pra {texto.trim() === "" ? "0" : texto.trim()}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="tabular-nums">
                        {l.quantidadeSugerida}
                        {un}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    {l.preco === null || quantidade === null || !pedivel
                      ? "—"
                      : formatarMoeda(totalDaLinha(quantidade, l.preco))}
                  </td>
                </tr>
                {aberta && (
                  <tr id={idDoPorQue}>
                    <td colSpan={6} className="pt-0! text-rotulo text-texto-2">
                      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                        <div className="min-w-0 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {poucoHistorico && <Selo tipo="neutro" palavra="Pouco histórico" />}
                            {vendasGrandes.length > 0 && <Selo tipo="atencao" palavra="Venda grande" />}
                          </div>
                          <p className="text-texto">{l.explicacao.frase}</p>
                          <p>Preço unitário: {l.preco === null ? "sem cotação" : formatarMoeda(l.preco)}</p>
                          <p>
                            mês passado: {l.explicacao.mesPassado.vendido.toLocaleString("pt-BR", UM_DECIMAL)}
                            {un} · média semanal: {l.explicacao.mediaSemanal.toLocaleString("pt-BR", UM_DECIMAL)}
                            {un}
                          </p>
                        </div>
                        <MiniGraficoDaPeca
                          unidade={l.unidade}
                          dias={diasDoGraficoDaPeca({
                            movimentos: dados.movimentos,
                            pecaId: l.peca_id,
                            saldoHoje: l.saldo,
                            criadaEm: dados.pecas.find((p) => p.id === l.peca_id)?.criado_em ?? "",
                            hoje,
                          })}
                        />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

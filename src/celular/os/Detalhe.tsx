import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ChevronRight } from "lucide-react";
import { useParams, useSearchParams } from "react-router-dom";
import { Aviso } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import type { TipoDeSelo } from "@/components/Selo";
import { Valor } from "@/components/Valor";
import { filaDeEnvios, useEnvios } from "@/celular/envio";
import { Esqueleto, Folha, PlacaGrande, SeloMovel, Tela, type AvisoDaFaixa } from "@/celular/pecas";
import { useAuth } from "@/contexts/AuthContext";
import { useCargaMaisNova } from "@/hooks/useCargaMaisNova";
import { useConexao } from "@/hooks/useConexao";
import { usePodeGravar } from "@/hooks/usePodeGravar";
import { useRecarregarQuandoVoltar } from "@/hooks/useRecarregarQuandoVoltar";
import { buscarCustoDasOrdens } from "@/lib/caixa";
import { buscarClienteEVeiculoDaOrdem } from "@/lib/clientes";
import { mensagemDeErro } from "@/lib/errors";
import { atualizarOrdem, listarOrdens, listarOrdensDoVeiculo } from "@/lib/ordensServico";
import { buscarPecasPorIds } from "@/lib/pecas";
import { listarServicos } from "@/lib/servicos";
import { avisoKmMenor, pecaSemCusto, ultimoKmConhecido } from "@/schemas/avisosOrdemServico";
import { lerKm } from "@/schemas/conferencia";
import { ehPecaAvulsa, lucroDaOrdemPeloBanco, TEXTO_CUSTO_NAO_INFORMADO } from "@/schemas/orcamento";
import { valorLiquidoDoItem } from "@/schemas/valorItem";
import { podeVerCusto, temPermissao, TEXTO_SO_CONSULTA } from "@/types/operador";
import { ehVendaBalcao, nomeDocumento, STATUS_LABEL, totalOrdem, type ItemOS, type OrdemServico, type StatusOS } from "@/types/os";

/** Lista maior que isto mostra só os primeiros, e o "Ver todos os N itens". */
const ITENS_A_VISTA = 4;

/** Voltar pro app busca de novo, mas não a cada piscada: a carga lê o histórico da loja. */
const INTERVALO_DA_VOLTA_MS = 60_000;

/** O mesmo teto da importação de clientes: acima disso é dedo que escorregou. */
const KM_MAXIMO = 2_000_000;

const TIPO_DO_SELO: Record<StatusOS, TipoDeSelo> = {
  orcamento: "neutro",
  recusado: "perigo",
  em_andamento: "info",
  concluida: "atencao",
  // Neutro: dizer "Finalizada" (verde) pede as notas fiscais, que esta tela não lê.
  faturada: "neutro",
};

const numero = (valor: number) => valor.toLocaleString("pt-BR");

/** Peça sem cadastro e sem preço: a OS não fatura até o balcão pôr (#1322). */
const faltaPreco = (item: ItemOS) => ehPecaAvulsa(item) && valorLiquidoDoItem({ ...item, desconto: 0 }) <= 0;

interface Dados {
  /** A OS e as permissões da carga: mudou um deles, o que está guardado não vale. */
  valemPara: string;
  /** `null`: a OS não está nesta loja. */
  ordem: OrdemServico | null;
  custo: { custo: number; completo: boolean } | undefined;
}

/** O custo de uma unidade; `null` é "não informado", nunca zero. */
async function buscarCustoDoItem(item: ItemOS): Promise<number | null> {
  if (item.tipo === "servico") {
    return (await listarServicos()).find((s) => s.id === item.servico_id)?.custo ?? null;
  }
  if (!item.peca_id) return item.custo_unitario ?? null;
  const [peca] = await buscarPecasPorIds([item.peca_id]);
  return peca && !pecaSemCusto(peca.preco_custo) ? peca.preco_custo : null;
}

function CustoDoItem({ item }: { item: ItemOS }) {
  const [custo, setCusto] = useState<number | null | "buscando" | "falhou">("buscando");
  useEffect(() => {
    let saiu = false;
    buscarCustoDoItem(item).then(
      (valor) => !saiu && setCusto(valor),
      (err: unknown) => {
        console.error("Erro ao buscar o custo do item:", err);
        if (!saiu) setCusto("falhou");
      },
    );
    return () => {
      saiu = true;
    };
  }, [item]);
  if (custo === "buscando") return <>Buscando...</>;
  if (custo === "falhou") return <>Não carregou</>;
  return custo === null ? <>{TEXTO_CUSTO_NAO_INFORMADO}</> : <Valor valor={custo} />;
}

function Linha({ nome, children }: { nome: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-2.5">
      <dt className="text-corpo text-texto-2">{nome}</dt>
      <dd className="min-w-0 break-words text-corpo font-semibold tabular-nums text-texto">{children}</dd>
    </div>
  );
}

function FolhaDoItem({
  item,
  vePreco,
  veCusto,
  aoFechar,
}: {
  item: ItemOS;
  vePreco: boolean;
  veCusto: boolean;
  aoFechar: () => void;
}) {
  return (
    <Folha titulo={item.descricao} descricao={item.tipo === "peca" ? "Peça" : "Serviço"} aoFechar={aoFechar}>
      {faltaPreco(item) && (
        <div className="mb-2">
          <SeloMovel tipo="perigo" palavra="Falta preço" />
        </div>
      )}
      <dl className="divide-y divide-linha">
        <Linha nome="Quantidade">{numero(item.quantidade)}</Linha>
        {item.tecnico?.nome && <Linha nome="Quem faz">{item.tecnico.nome}</Linha>}
        {vePreco && !faltaPreco(item) && (
          <>
            <Linha nome="Preço de cada">
              <Valor valor={item.preco_unitario} />
            </Linha>
            {item.desconto > 0 && (
              <Linha nome="Desconto">
                <Valor valor={item.desconto} />
              </Linha>
            )}
            <Linha nome="Total do item">
              <Valor valor={valorLiquidoDoItem(item)} />
            </Linha>
          </>
        )}
        {veCusto && (
          <Linha nome="Custo de cada">
            <CustoDoItem key={item.id} item={item} />
          </Linha>
        )}
      </dl>
    </Folha>
  );
}

/** O km da última passagem do carro, pela mesma conta do formulário do PC. `null`: não há anterior. */
function useUltimoKm(ordem: OrdemServico, veCadastro: boolean): number | null | "buscando" | "falhou" {
  const [ultimo, setUltimo] = useState<number | null | "buscando" | "falhou">(ordem.veiculo_id ? "buscando" : null);
  const { id, veiculo_id: veiculoId } = ordem;
  useEffect(() => {
    if (!veiculoId) return;
    let saiu = false;
    (async () => {
      const passagens = await listarOrdensDoVeiculo(veiculoId);
      let km = ultimoKmConhecido(veiculoId, [], passagens, id);
      // Carro que nunca passou por aqui: vale o km do cadastro, que é do módulo Clientes.
      if (km === null && veCadastro) km = (await buscarClienteEVeiculoDaOrdem(id)).veiculo?.km_atual ?? null;
      if (!saiu) setUltimo(km);
    })().catch((err: unknown) => {
      console.error("Erro ao buscar o km anterior:", err);
      if (!saiu) setUltimo("falhou");
    });
    return () => {
      saiu = true;
    };
  }, [id, veiculoId, veCadastro]);
  return ultimo;
}

function FolhaDoKm({
  ordem,
  semConexao,
  veCadastro,
  aoSalvar,
  aoFechar,
}: {
  ordem: OrdemServico;
  semConexao: boolean;
  veCadastro: boolean;
  aoSalvar: (km: number) => void;
  aoFechar: () => void;
}) {
  const formulario = useId();
  const idDoAviso = useId();
  const [texto, setTexto] = useState(ordem.km_entrada === null ? "" : String(ordem.km_entrada));
  const [erro, setErro] = useState<string | null>(null);
  const ultimoKm = useUltimoKm(ordem, veCadastro);

  const km = lerKm(texto);
  const aviso =
    km === 0
      ? "Com km 0 a OS não encerra: é a quilometragem que vale na garantia."
      : avisoKmMenor(km === null ? "" : String(km), typeof ultimoKm === "number" ? ultimoKm : null);

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (semConexao) return;
    if (texto.trim() === "") return setErro("Digite o km que está no painel do carro.");
    if (km === null || km > KM_MAXIMO) return setErro("Confira o km: só números, como 84200.");
    aoSalvar(km);
  }

  return (
    <Folha
      titulo="Quilometragem"
      descricao="O km que está no painel do carro."
      aoFechar={aoFechar}
      acao={{ rotulo: "Salvar", formulario, desligada: semConexao }}
    >
      <form id={formulario} onSubmit={enviar} className="space-y-3">
        <label className="sakura-rotulo">
          Km de entrada
          <input
            inputMode="numeric"
            autoComplete="off"
            disabled={semConexao}
            value={texto}
            aria-invalid={erro !== null}
            aria-describedby={erro || aviso ? idDoAviso : undefined}
            onChange={(e) => {
              setTexto(e.target.value);
              setErro(null);
            }}
            className="sakura-campo min-h-11"
          />
        </label>
        <div id={idDoAviso}>
          {erro ? (
            <Aviso tipo="perigo" role="alert">
              {erro}
            </Aviso>
          ) : (
            aviso && (
              <Aviso tipo="atencao" role="status">
                {aviso}
              </Aviso>
            )
          )}
        </div>
        {!semConexao && ultimoKm === "buscando" && (
          <p className="text-rotulo text-texto-2">Buscando o km da visita anterior...</p>
        )}
        {!semConexao && ultimoKm === "falhou" && (
          <p className="text-rotulo text-texto-2">Não deu pra comparar com o km da visita anterior. Dá pra salvar assim mesmo.</p>
        )}
        {semConexao && <p className="text-rotulo text-texto-2">Sem conexão: dá pra ver, mas não pra mudar nada.</p>}
      </form>
    </Folha>
  );
}

/** Se a fila desistir de esperar, o pedido pendurado não pode segurar os próximos envios desta OS. */
function ateDesistir<T>(pedido: Promise<T>, sinal: AbortSignal): Promise<T> {
  return Promise.race([
    pedido,
    new Promise<never>((_, desistir) => {
      sinal.addEventListener("abort", () => desistir(new Error("A resposta não chegou.")), { once: true });
    }),
  ]);
}

/**
 * Grava e lê de volta. A gravação que a permissão barra (ou numa OS apagada) não
 * volta com erro: muda zero linhas, e sem ler a tela diria "Salvo".
 */
async function gravarKm(ordemId: string, km: number, operadorId: string, gravou: () => Promise<boolean>) {
  await atualizarOrdem(ordemId, { km_entrada: km }, operadorId);
  if (!(await gravou())) {
    throw new Error("O km não ficou gravado. Seu acesso pode ter mudado, ou a OS foi apagada ou alterada em outro aparelho.");
  }
}

/**
 * O detalhe da OS no celular (#1347), no endereço `/os/:id`; com `?item=<id>`
 * já abre a folha daquele item. Daqui só se grava o km.
 *
 * Esconder preço e custo é só conforto: quem protege o dado é o banco.
 */
export function Detalhe() {
  const { id = "" } = useParams();
  const [busca] = useSearchParams();
  const item = busca.get("item");
  // Outra OS é outra tela: nada da anterior (folha aberta, carga a caminho) passa pra ela.
  return <DetalheDaOS key={`${id} ${item}`} id={id} itemInicial={item} />;
}

function DetalheDaOS({ id, itemInicial }: { id: string; itemInicial: string | null }) {
  const { lojaAtual, operador } = useAuth();
  const podeGravar = usePodeGravar();
  const { semConexao } = useConexao();
  const { envios, aviso } = useEnvios();
  const lojaId = lojaAtual?.id;
  const { comecar, dadosSaoDaLoja } = useCargaMaisNova(lojaId);

  const [guardados, setGuardados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [verTodos, setVerTodos] = useState(false);
  const [itemAberto, setItemAberto] = useState<string | null>(itemInicial);
  const [mudandoKm, setMudandoKm] = useState(false);

  const vePreco = temPermissao(operador, "os_comercial") || temPermissao(operador, "estoque");
  const veCusto = podeVerCusto(operador);
  const valemPara = `${id} ${veCusto}`;
  const dados = dadosSaoDaLoja && guardados?.valemPara === valemPara ? guardados : null;
  const ordem = dados?.ordem;
  const ultimaCarga = useRef(0);

  const carregar = useCallback(async () => {
    setErro(null);
    const carga = comecar(lojaId);
    if (!carga) return;
    ultimaCarga.current = Date.now();
    try {
      const achada = (await listarOrdens(carga.lojaId)).find((o) => o.id === id) ?? null;
      // Como no PC: se o custo falhar, a OS abre e a sobra diz que não sabe.
      const custos =
        achada && veCusto
          ? await buscarCustoDasOrdens([achada.id]).catch((err: unknown) => {
              console.error("Erro ao buscar o custo da OS:", err);
              return null;
            })
          : null;
      if (!carga.aindaEhAtual()) return;
      setGuardados({ valemPara: `${id} ${veCusto}`, ordem: achada, custo: custos?.get(achada?.id ?? "") });
      carga.gravou();
    } catch (err) {
      if (!carga.aindaEhAtual()) return;
      console.error("Erro ao carregar a OS:", err);
      setErro(mensagemDeErro(err));
    }
  }, [comecar, lojaId, id, veCusto]);

  // Salvou um envio desta OS: lê de novo. Pela fila, e não pelo `aoSalvar`, porque
  // quem saiu e voltou no meio do envio está em outra montagem da tela.
  const salvos = envios
    .filter((e) => e.pedido.grupo === id && e.estado === "salvo")
    .map((e) => e.id)
    .join();
  const jaLidos = useRef("");
  useEffect(() => {
    void carregar();
  }, [carregar]);
  useEffect(() => {
    const novo = salvos !== "" && salvos !== jaLidos.current;
    jaLidos.current = salvos;
    if (novo) void carregar();
  }, [salvos, carregar]);
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState === "visible" && Date.now() - ultimaCarga.current >= INTERVALO_DA_VOLTA_MS) void carregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => document.removeEventListener("visibilitychange", aoVoltar);
  }, [carregar]);
  useRecarregarQuandoVoltar(erro !== null, () => void carregar());

  function salvarKm(km: number) {
    if (!ordem || !operador) return;
    const { id: ordemId, veiculo_id: veiculoId } = ordem;
    setMudandoKm(false);
    // Com outro km a caminho, voltar pro de antes também é uma mudança.
    const pendente = envios.some((e) => e.pedido.grupo === ordemId && e.estado !== "salvo");
    if (km === ordem.km_entrada && !pendente) return;
    const gravou = async () =>
      (await listarOrdensDoVeiculo(veiculoId ?? "")).some((o) => o.id === ordemId && o.km_entrada === km);
    filaDeEnvios.por({
      grupo: ordemId,
      texto: `Km da ${nomeDocumento(ordem)}`,
      semEspera: true,
      enviar: (sinal) => ateDesistir(gravarKm(ordemId, km, operador.id, gravou), sinal),
      jaGravou: gravou,
    });
  }

  const avisos: AvisoDaFaixa[] = [];
  // Quando a `Tela` passar a avisar sozinha (#1339), este primeiro sai.
  if (semConexao) {
    avisos.push({
      id: "sem-conexao",
      tipo: "perigo",
      palavra: "Sem conexão",
      texto: dados ? "Sem conexão. Dá pra ver esta OS, mas não pra mudar nada." : "Sem conexão. Quando ela voltar, a OS abre sozinha.",
    });
  } else if (erro) {
    avisos.push({
      id: "carga",
      tipo: "perigo",
      palavra: "Não carregou",
      texto: erro,
      acao: { rotulo: "Tentar de novo", aoTocar: () => void carregar() },
    });
  }

  const itens = ordem?.itens ?? [];
  const aVista = verTodos ? itens : itens.slice(0, ITENS_A_VISTA);
  const itemDaFolha = itens.find((i) => i.id === itemAberto);
  const temCarro = Boolean(ordem?.veiculo_id) && !ehVendaBalcao(ordem);
  const mudaKm = podeGravar && temCarro && ordem?.status !== "faturada" && ordem?.status !== "recusado";
  const carro = [ordem?.veiculo?.marca, ordem?.veiculo?.modelo, ordem?.veiculo?.cor].filter(Boolean).join(" ");
  const { lucro: sobra } = lucroDaOrdemPeloBanco(itens, dados?.custo);

  return (
    <>
      <Tela
        titulo={ordem ? nomeDocumento(ordem) : "Ordem de serviço"}
        avisos={avisos}
        aviso={aviso}
        acao={
          mudaKm
            ? {
                rotulo: ordem?.km_entrada == null ? "Anotar o km" : "Mudar o km",
                aoTocar: () => setMudandoKm(true),
                desligada: semConexao,
              }
            : undefined
        }
      >
        {!lojaId && <p className="text-corpo text-texto-2">Você ainda não está em nenhuma loja. Fale com quem administra.</p>}
        {lojaId && !dados && !erro && !semConexao && <Esqueleto />}
        {dados && !ordem && (
          <p className="text-corpo text-texto-2">Não achei esta OS nesta loja. Ela pode ser de outra loja ou ter sido apagada.</p>
        )}
        {ordem && (
          <>
            <section aria-label="Resumo" className="sakura-card space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {ordem.veiculo && <PlacaGrande placa={ordem.veiculo.placa} viaja={ordem.id} />}
                <SeloMovel tipo={TIPO_DO_SELO[ordem.status]} palavra={STATUS_LABEL[ordem.status]} />
              </div>
              <div className="text-corpo text-texto">
                {carro && <p className="break-words font-semibold">{carro}</p>}
                <p className="break-words">{ordem.cliente?.nome ?? "Sem cliente"}</p>
                {temCarro && (
                  <p className="text-texto-2">
                    {ordem.km_entrada === null ? "Sem km anotado" : `${numero(ordem.km_entrada)} km`}
                  </p>
                )}
              </div>
              {vePreco && (
                <dl className="flex flex-wrap gap-x-8 gap-y-1 border-t border-linha pt-2">
                  <div>
                    <dt className="text-rotulo text-texto-2">Total</dt>
                    <dd className="text-subtitulo font-bold tabular-nums">
                      <Valor valor={totalOrdem(itens)} />
                    </dd>
                  </div>
                  {veCusto && (
                    <div>
                      <dt className="text-rotulo text-texto-2">Sobra</dt>
                      <dd className="text-subtitulo font-bold tabular-nums">
                        {sobra === null ? (
                          <span className="text-corpo font-medium">{TEXTO_CUSTO_NAO_INFORMADO}</span>
                        ) : (
                          <Valor valor={sobra} />
                        )}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </section>

            <section aria-labelledby="itens-da-os" className="sakura-card px-4 py-3">
              <h2 id="itens-da-os" className="text-subtitulo font-semibold text-texto">
                Itens{itens.length > 0 && ` (${itens.length})`}
              </h2>
              {itens.length === 0 && <p className="mt-1 text-corpo text-texto-2">Nenhuma peça ou serviço ainda.</p>}
              <ul className="divide-y divide-linha">
                {aVista.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setItemAberto(item.id)}
                      className="flex min-h-14 w-full items-center gap-2 py-2 text-left active:bg-passar"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-corpo font-medium text-texto">{item.descricao}</span>{" "}
                        <span className="text-rotulo text-texto-2">Quantidade: {numero(item.quantidade)}</span>
                      </span>{" "}
                      {faltaPreco(item) ? (
                        <SeloMovel tipo="perigo" palavra="Falta preço" />
                      ) : (
                        vePreco && (
                          <span className="text-corpo font-semibold tabular-nums">
                            <Valor valor={valorLiquidoDoItem(item)} />
                          </span>
                        )
                      )}
                      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-texto-2" />
                    </button>
                  </li>
                ))}
              </ul>
              {itens.length > aVista.length && (
                <Botao variante="secundario" tamanho="grande" className="mt-2 w-full" onClick={() => setVerTodos(true)}>
                  Ver todos os {itens.length} itens
                </Botao>
              )}
            </section>

            {!vePreco && (
              <p className="text-rotulo text-texto-2">O preço aparece só pra quem cuida do preço ou do estoque.</p>
            )}
            {vePreco && !veCusto && (
              <p className="text-rotulo text-texto-2">A sobra aparece só pra quem tem "Ver custo e lucro".</p>
            )}
            {!podeGravar && <p className="text-rotulo text-texto-2">{TEXTO_SO_CONSULTA}</p>}
          </>
        )}
      </Tela>

      {itemDaFolha && (
        <FolhaDoItem item={itemDaFolha} vePreco={vePreco} veCusto={vePreco && veCusto} aoFechar={() => setItemAberto(null)} />
      )}
      {ordem && mudaKm && mudandoKm && (
        <FolhaDoKm
          ordem={ordem}
          semConexao={semConexao}
          veCadastro={temPermissao(operador, "clientes")}
          aoSalvar={salvarKm}
          aoFechar={() => setMudandoKm(false)}
        />
      )}
    </>
  );
}

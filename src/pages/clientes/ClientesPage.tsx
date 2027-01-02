import { Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Botao } from "@/components/Botao";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { BotaoWhatsapp } from "@/components/BotaoWhatsapp";
import { Dica } from "@/components/Dica";
import { Chips } from "@/components/Chips";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { LinhaDeLista } from "@/components/molde/LinhaDeLista";
import { MoldeLista } from "@/components/molde/MoldeLista";
import { LinkCliente } from "@/components/LinkCliente";
import { useAuth } from "@/contexts/AuthContext";
import { useRecarregarQuandoVoltar } from "@/hooks/useRecarregarQuandoVoltar";
import { useListaPaginada } from "@/hooks/useListaPaginada";
import {
  atualizarCliente,
  buscarCliente,
  COLUNAS_DA_LISTA_DE_CLIENTES,
  criarCliente,
  excluirCliente,
  listarClientes,
  listarClientesPagina,
  type ColunaDaListaDeClientes,
} from "@/lib/clientes";
import { listarOrdensFaturadasDosClientes } from "@/lib/clientesSumidos";
import { diaBrasileiro, hojeLocal } from "@/lib/datas";
import { mensagemDeErro } from "@/lib/errors";
import {
  listarModelosWhatsapp,
  registrarMensagemAberta,
  textoDoModelo,
  ultimasMensagensPorReferencia,
} from "@/lib/modelosWhatsapp";
import {
  clientesSumidos,
  resumirPorCliente,
  type OrdemDoCliente,
} from "@/schemas/clientesSumidos";
import { formatarMoeda } from "@/schemas/dinheiro";
import { MODULOS_QUE_LEEM_O_CAIXA } from "@/schemas/painelInicio";
import { lerPedidoVerClientes, MESES_SEM_VIR } from "@/schemas/clientesPraChamar";
import { preencherModelo } from "@/schemas/whatsapp";
import type { Cliente, NovoCliente, VeiculoFormulario } from "@/types/cliente";
import { temPermissao } from "@/types/operador";
import { AvisoDeErro } from "@/components/Aviso";
import { ErroDeCarga } from "@/components/ErroDeCarga";
import { ClienteForm } from "./ClienteForm";
import { ImportarClientesModal } from "./ImportarClientesModal";
import { RetornosLista } from "./RetornosLista";
import { VeiculosDoClienteModal } from "./VeiculosDoClienteModal";

const ORDEM_PADRAO = { coluna: "nome" as const, crescente: true };

export function ClientesPage() {
  const { operador, lojaAtual } = useAuth();
  // A lista principal vem do banco uma página por vez, já ordenada e
  // filtrada lá (#373, TR-03.5).
  const lista = useListaPaginada<Cliente, ColunaDaListaDeClientes>({
    chave: "clientes",
    buscarPagina: listarClientesPagina,
    ordemPadrao: ORDEM_PADRAO,
    colunas: COLUNAS_DA_LISTA_DE_CLIENTES,
  });
  // A lista que não carregou (sem internet) busca de novo sozinha quando a
  // internet volta; a que está funcionando não pisca (#1017).
  useRecarregarQuandoVoltar(!!lista.erro, lista.recarregar);
  // O filtro "sumiram" ainda precisa de TODOS os clientes (cruza com as OS),
  // e só é buscado quando a pessoa liga a caixinha.
  const [todosClientes, setTodosClientes] = useState<Cliente[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<"novo" | Cliente | null>(null);
  // A ficha do cliente manda abrir a edição (state.editarClienteId); salvar ou
  // cancelar uma edição que veio de lá volta pra ficha.
  const [veioDaFicha, setVeioDaFicha] = useState(false);
  // Buscando o cliente que a ficha pediu pra editar: a tela espera nele, sem
  // a lista (um "Novo cliente" clicado no meio seria trocado pela edição).
  const [abrindoDaFicha, setAbrindoDaFicha] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { confirmar, janela: janelaDeConfirmar } = useConfirmar();
  const [veiculosDe, setVeiculosDe] = useState<Cliente | null>(null);
  const [importando, setImportando] = useState(false);

  // Filtro "clientes que sumiram" (FN-11). As ordens só são buscadas quando a
  // pessoa liga o filtro: a lista de clientes comum não precisa delas.
  const [soSumidos, setSoSumidos] = useState(false);
  // A lista de retornos (FN-06, #381) é outra visão, que busca os próprios dados.
  const [verRetornos, setVerRetornos] = useState(false);
  const [textoMeses, setTextoMeses] = useState(String(MESES_SEM_VIR));
  const [ordens, setOrdens] = useState<OrdemDoCliente[] | null>(null);
  const [carregandoSumidos, setCarregandoSumidos] = useState(false);
  const [modelosWhatsapp, setModelosWhatsapp] = useState<Record<string, string>>({});
  // Quando cada cliente foi chamado de volta pela última vez (a conversa foi
  // ABERTA; se a mensagem saiu, só quem mandou sabe) — tabela da migration 0052.
  const [ultimosChamados, setUltimosChamados] = useState<Map<string, string>>(new Map());

  // O total gasto segue a regra de quem enxerga o dinheiro da loja inteira: o
  // Caixa e Relações (migration 0062; a mesma lista que decide os cartões do
  // Início). Quem só cadastra cliente vê quem sumiu, mas não quanto gastou.
  const podeVerValores = MODULOS_QUE_LEEM_O_CAIXA.some((m) => temPermissao(operador, m));

  // Campo vazio ou "0" no meio da digitação não vira filtro de 0 meses:
  // vale o padrão até a pessoa terminar de digitar um número de verdade.
  const meses = Number(textoMeses) >= 1 ? Math.floor(Number(textoMeses)) : MESES_SEM_VIR;

  const sumidos = useMemo(
    () =>
      ordens ? clientesSumidos(todosClientes, resumirPorCliente(ordens), hojeLocal(), meses) : [],
    [todosClientes, ordens, meses],
  );

  async function carregarSumidos() {
    setCarregandoSumidos(true);
    setErro(null);
    try {
      const [clientes, ordensCarregadas] = await Promise.all([
        listarClientes(),
        listarOrdensFaturadasDosClientes(),
      ]);
      setTodosClientes(clientes);
      setOrdens(ordensCarregadas);
    } catch (err) {
      console.error("Erro ao carregar os clientes que sumiram:", err);
      setErro(mensagemDeErro(err));
      // Desmarca: com a caixinha marcada e a lista comum embaixo, pareceria
      // que todo cliente sumiu. Marcar de novo tenta outra vez.
      setSoSumidos(false);
    } finally {
      setCarregandoSumidos(false);
    }
  }

  // O texto do modelo e os "chamado em" são de cada LOJA (as ordens, não: o
  // cliente é da empresa). Trocar de loja na barra lateral com a tela aberta
  // precisa trazer os da loja nova, senão o botão misturaria o texto de uma
  // loja com o nome da outra.
  const lojaId = lojaAtual?.id;
  useEffect(() => {
    if (!soSumidos || !lojaId) return;
    let valendo = true;
    setModelosWhatsapp({});
    setUltimosChamados(new Map());
    Promise.all([
      listarModelosWhatsapp(lojaId),
      ultimasMensagensPorReferencia(lojaId, "cliente_sumido"),
    ])
      .then(([modelos, chamados]) => {
        if (!valendo) return;
        setModelosWhatsapp(modelos);
        setUltimosChamados(chamados);
      })
      .catch((err) => {
        console.error("Erro ao carregar os modelos de WhatsApp:", err);
        if (valendo) setErro(mensagemDeErro(err));
      });
    return () => {
      valendo = false;
    };
  }, [soSumidos, lojaId]);

  const visao: VisaoDaLista = soSumidos ? "sumiram" : verRetornos ? "retornos" : "todos";

  function handleVisao(nova: VisaoDaLista) {
    setVerRetornos(nova === "retornos");
    setSoSumidos(nova === "sumiram");
    if (nova === "sumiram" && ordens === null) carregarSumidos();
  }

  // O cartão "Clientes pra chamar" do Início (#1473) pede uma das duas listas: abre
  // nela e limpa o pedido, pra um F5 ou o "voltar" não trazer a lista de novo.
  const pedidoDoInicio = lerPedidoVerClientes(location.state);
  const pedidoDoInicioAtendido = useRef(false);
  useEffect(() => {
    if (!pedidoDoInicio || pedidoDoInicioAtendido.current) return;
    pedidoDoInicioAtendido.current = true;
    navigate(location.pathname, { replace: true, state: null });
    handleVisao(pedidoDoInicio);
    // handleVisao é recriada a cada render; o pedido é atendido uma vez só.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoDoInicio, navigate, location.pathname]);

  // Os quatro jeitos de ordenar vêm do banco: o `trocarOrdem` do hook inverte a
  // coluna que já está ordenada, e uma coluna nova começa crescente.
  function escolherOrdem(valor: string) {
    const [coluna, sentido] = valor.split("-") as [ColunaDaListaDeClientes, "asc" | "desc"];
    const crescente = sentido === "asc";
    if (lista.ordem.coluna !== coluna) {
      lista.trocarOrdem(coluna);
      if (!crescente) lista.trocarOrdem(coluna);
    } else if (lista.ordem.crescente !== crescente) {
      lista.trocarOrdem(coluna);
    }
  }

  function textoDoChamado(cliente: Cliente, veiculo: string | null): string {
    return preencherModelo(textoDoModelo(modelosWhatsapp, "cliente_sumido"), {
      cliente: cliente.nome,
      loja: lojaAtual?.nome,
      veiculo: veiculo || "carro",
    });
  }

  // A loja tem cliente (ou a pessoa está buscando): mostra a busca e o filtro.
  const temClientes = lista.total > 0 || lista.buscaDaTela !== "" || lista.busca !== "";

  // Depois de salvar ou excluir: a página atual da lista e, se o filtro
  // "sumiram" já foi usado, a lista completa dele também.
  async function carregar() {
    lista.recarregar();
    if (ordens !== null) {
      try {
        setTodosClientes(await listarClientes());
      } catch (err) {
        console.error("Erro ao recarregar os clientes:", err);
        setErro(mensagemDeErro(err));
      }
    }
  }

  // A ficha pediu pra editar um cliente: busca só ele no banco (a lista da tela
  // é paginada, ele pode não estar nela; baixar o cadastro inteiro pra achar
  // um era lento em loja grande), abre o formulário e limpa o pedido, pra não
  // abrir de novo a cada carga (mesmo jeito da OS, em OrdensServicoPage).
  const pedidoDaFicha = (location.state as { editarClienteId?: string } | null)?.editarClienteId;
  const pedidoAtendido = useRef<string | null>(null);
  useEffect(() => {
    if (!pedidoDaFicha || pedidoAtendido.current === pedidoDaFicha) return;
    pedidoAtendido.current = pedidoDaFicha;
    navigate(location.pathname, { replace: true, state: null });
    setAbrindoDaFicha(true);
    buscarCliente(pedidoDaFicha)
      .then((achado) => {
        if (!achado) {
          setErro("Não achei esse cliente. Ele pode ter sido excluído.");
          return;
        }
        setVeioDaFicha(true);
        setFormulario(achado);
      })
      .catch((err) => {
        console.error("Erro ao abrir o cliente pra editar:", err);
        setErro(mensagemDeErro(err));
      })
      .finally(() => setAbrindoDaFicha(false));
  }, [pedidoDaFicha, navigate, location.pathname]);

  function fecharFormulario() {
    setFormulario(null);
    if (veioDaFicha) {
      setVeioDaFicha(false);
      navigate(-1);
    }
  }

  async function handleSalvar(cliente: NovoCliente, veiculos: VeiculoFormulario[]) {
    if (formulario && formulario !== "novo") {
      await atualizarCliente(formulario.id, cliente, veiculos);
    } else {
      await criarCliente(cliente, veiculos);
    }
    // Veio da ficha: a tela volta pra ela, e recarregar esta lista seria
    // uma consulta jogada fora (a ficha busca o cliente de novo ao abrir).
    const voltaPraFicha = veioDaFicha;
    fecharFormulario();
    if (!voltaPraFicha) await carregar();
  }

  async function handleExcluir(cliente: Cliente) {
    const sim = await confirmar({
      acao: "Excluir o cliente",
      item: cliente.nome,
      explicacao: "Ele sai do cadastro, junto com os veículos. Isso não tem volta.",
      botao: "Excluir cliente",
    });
    if (!sim) return;
    setErro(null);
    try {
      await excluirCliente(cliente.id);
      await carregar();
    } catch (err) {
      console.error("Erro ao excluir cliente:", err);
      const mensagem = mensagemDeErro(err);
      setErro(
        mensagem.includes("ordens_servico")
          ? "Não é possível excluir esse cliente porque ele já tem Ordens de Serviço vinculadas."
          : mensagem,
      );
    }
  }

  function linhaDoCliente(cliente: Cliente) {
    return (
      <LinhaDeLista
        nome={cliente.nome}
        detalhe={detalheDoCliente(cliente)}
        aoAbrir={() => navigate(`/clientes/${cliente.id}`)}
        mais={[
          ...(cliente.veiculos && cliente.veiculos.length > 0
            ? [{ rotulo: "Ver veículos", aoClicar: () => setVeiculosDe(cliente) }]
            : []),
          { rotulo: "Editar", aoClicar: () => setFormulario(cliente) },
          { rotulo: "Excluir cliente", grava: true, perigosa: true, aoClicar: () => void handleExcluir(cliente) },
        ]}
      />
    );
  }

  if (abrindoDaFicha) {
    return (
      <p role="status" className="text-corpo text-texto-2">
        Abrindo o cadastro do cliente…
      </p>
    );
  }

  // Cadastro em página própria: com o formulário aberto, a tela é só ele.
  if (formulario) {
    return (
      // key: sem ela, trocar de cliente mantinha os valores do anterior
      // (defaultValues só valem na montagem); salvar gravava o cliente A por
      // cima do B (#969).
      <ClienteForm
        key={formulario === "novo" ? "novo" : formulario.id}
        clienteExistente={formulario === "novo" ? undefined : formulario}
        onSalvar={handleSalvar}
        onCancelar={fecharFormulario}
      />
    );
  }

  // Os filtros: a visão (Todos, Sumiram, Retornos), e ao lado dela o que
  // pertence a ela (a ordem da lista, ou os meses dos que sumiram).
  // Aberta pelo cartão do Início com a lista em erro: sem os filtros não haveria volta pra "Todos".
  const filtros = (temClientes || visao !== "todos") && (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      <Chips
        rotulo="Mostrar"
        valor={visao}
        aoEscolher={handleVisao}
        opcoes={[
          { valor: "todos", nome: "Todos" },
          { valor: "sumiram", nome: "Sumiram" },
          { valor: "retornos", nome: "Retornos" },
        ]}
      />
      {visao === "todos" && (
        <select
          aria-label="Ordenar"
          value={`${lista.ordem.coluna}-${lista.ordem.crescente ? "asc" : "desc"}`}
          onChange={(e) => escolherOrdem(e.target.value)}
          className="sakura-campo sakura-campo-filtro !h-10 !w-48"
        >
          <option value="nome-asc">Nome (A a Z)</option>
          <option value="nome-desc">Nome (Z a A)</option>
          <option value="cidade-asc">Cidade (A a Z)</option>
          <option value="cidade-desc">Cidade (Z a A)</option>
        </select>
      )}
      {visao === "sumiram" && (
        <label className="flex items-center gap-2 text-corpo text-texto-2">
          sem vir há mais de
          <input
            type="number"
            min="1"
            max="120"
            step="1"
            value={textoMeses}
            onChange={(e) => setTextoMeses(e.target.value)}
            aria-label="Meses sem vir"
            className="sakura-campo sakura-campo-filtro !w-20"
          />
          meses
        </label>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <BotaoVoltar />
          <div className="min-w-0">
            <h1 className="font-titulo text-titulo font-bold text-texto">Clientes</h1>
            <p className="text-corpo text-texto-2">Cadastro de clientes e veículos</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {operador?.admin && <Botao grava onClick={() => setImportando(true)}>Importar planilha</Botao>}
          <Botao grava variante="principal" tamanho="grande" icone={<Plus />} onClick={() => setFormulario("novo")}>
            Novo cliente
          </Botao>
        </div>
      </header>

      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}

      {visao !== "todos" && filtros}
      {soSumidos && (
        <p className="text-rotulo text-texto-2">
          Conta as OS e vendas de balcão faturadas das lojas que você acessa.
        </p>
      )}

      {soSumidos && carregandoSumidos ? (
        <p className="text-corpo text-texto-2">Carregando...</p>
      ) : verRetornos ? (
        <RetornosLista />
      ) : soSumidos && ordens ? (
        sumidos.length === 0 ? (
          <p className="text-corpo text-texto-2">
            Nenhum cliente sem vir há mais de {meses} {meses === 1 ? "mês" : "meses"}.
          </p>
        ) : (
          <div className="sakura-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="sakura-tabela">
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>Telefone</th>
                    <th>Última visita</th>
                    <th>Último serviço</th>
                    {podeVerValores && <th className="text-right">Total gasto</th>}
                    <th>
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sumidos.map(({ cliente, resumo }) => {
                    const ultimoChamado = ultimosChamados.get(cliente.id);
                    return (
                      <tr key={cliente.id}>
                        <td>
                          <LinkCliente clienteId={cliente.id} nome={cliente.nome} podeAbrir />
                        </td>
                        <td className="whitespace-nowrap">{cliente.telefone || "—"}</td>
                        <td className="whitespace-nowrap">{diaBrasileiro(resumo.ultimaVisita)}</td>
                        <td>{resumo.ultimoServico ?? "—"}</td>
                        {podeVerValores && (
                          <td className="whitespace-nowrap text-right font-medium text-texto">
                            {formatarMoeda(resumo.totalGasto)}
                          </td>
                        )}
                        <td className="whitespace-nowrap text-right">
                          <div className="flex items-center justify-end gap-3">
                            {ultimoChamado && (
                              <Dica texto="O sistema só sabe que a conversa foi aberta — se a mensagem foi mesmo enviada, só você sabe.">
                                <span className="cursor-default text-rotulo text-texto-2" tabIndex={0}>
                                  chamado em {new Date(ultimoChamado).toLocaleDateString("pt-BR")}
                                </span>
                              </Dica>
                            )}
                            <BotaoWhatsapp
                              telefone={cliente.telefone}
                              texto={textoDoChamado(cliente, resumo.veiculo)}
                              rotulo="Chamar"
                              titulo="Abrir a conversa no WhatsApp com a mensagem pronta pra chamar o cliente de volta"
                              aoAbrir={() => {
                                if (!lojaAtual) return;
                                registrarMensagemAberta(
                                  lojaAtual.id,
                                  "cliente_sumido",
                                  cliente.id,
                                  cliente.telefone ?? null,
                                  operador?.id ?? null,
                                ).then(() =>
                                  ultimasMensagensPorReferencia(lojaAtual.id, "cliente_sumido")
                                    .then(setUltimosChamados)
                                    .catch((err) => console.error("Erro ao recarregar os chamados:", err)),
                                );
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {/* Recarregar falhou com linhas na tela (#1017): elas ficam, e o
              erro com o "Tentar de novo" aparece em cima. Sem linhas, o erro
              é o do próprio molde. */}
          {lista.erro && lista.linhas.length > 0 && (
            <ErroDeCarga mensagem={lista.erro} tentarDeNovo={lista.recarregar} />
          )}
          <MoldeLista
            rotulo="Clientes"
            estado={
              lista.erro && lista.linhas.length === 0
                ? "erro"
                : lista.carregando && lista.linhas.length === 0
                  ? "carregando"
                  : "pronto"
            }
            erro={lista.erro ? { mensagem: lista.erro, tentarDeNovo: lista.recarregar } : undefined}
            itens={lista.linhas}
            chave={(cliente) => cliente.id}
            linha={linhaDoCliente}
            busca={
              temClientes
                ? {
                    valor: lista.busca,
                    aoMudar: lista.setBusca,
                    rotulo: "Buscar cliente",
                    dica: "Nome, telefone ou CPF/CNPJ",
                  }
                : undefined
            }
            filtros={filtros}
            vazio={{
              frase: "Nenhum cliente cadastrado ainda.",
              acao: { rotulo: "Novo cliente", grava: true, aoClicar: () => setFormulario("novo") },
            }}
          />
          {lista.total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-corpo text-texto-2">
                Mostrando {numero(lista.primeira)} a {numero(lista.ultima)} de {numero(lista.total)}
              </p>
              <div className="flex gap-2">
                <Botao onClick={lista.anterior} disabled={!lista.temAnterior}>
                  Anterior
                </Botao>
                <Botao onClick={lista.proxima} disabled={!lista.temProxima}>
                  Próxima
                </Botao>
              </div>
            </div>
          )}
        </div>
      )}

      {veiculosDe && (
        <VeiculosDoClienteModal cliente={veiculosDe} onFechar={() => setVeiculosDe(null)} />
      )}

      {importando && operador?.admin && (
        <ImportarClientesModal onFechar={() => setImportando(false)} onConcluido={carregar} />
      )}

      {janelaDeConfirmar}
    </div>
  );
}

function numero(n: number): string {
  return n.toLocaleString("pt-BR");
}

type VisaoDaLista = "todos" | "sumiram" | "retornos";

/** Telefone · cidade/UF · veículos: o que confirma de quem é a linha. */
function detalheDoCliente(cliente: Cliente): string {
  const cidade = cliente.cidade ? (cliente.uf ? `${cliente.cidade}/${cliente.uf}` : cliente.cidade) : null;
  // Sem placa, vale "marca modelo"; mais de 2 carros: o primeiro e quantos mais.
  const carros = (cliente.veiculos ?? [])
    .map((v) => v.placa || [v.marca, v.modelo].filter(Boolean).join(" "))
    .filter(Boolean);
  const veiculos = carros.length > 2 ? `${carros[0]} +${carros.length - 1}` : carros.join(", ");
  return [cliente.telefone, cidade, veiculos].filter(Boolean).join(" · ");
}

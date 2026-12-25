import { CircleX, Download, FileText, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Botao } from "@/components/Botao";
import { Combobox } from "@/components/Combobox";
import { Dica } from "@/components/Dica";
import { useConfirmar } from "@/components/JanelaDeConfirmar";
import { LinhaDeLista, type ItemDoMais } from "@/components/molde/LinhaDeLista";
import { MoldeLista } from "@/components/molde/MoldeLista";
import { Selo } from "@/components/Selo";
import { useAuth } from "@/contexts/AuthContext";
import { useCargaMaisNova } from "@/hooks/useCargaMaisNova";
import { avisar } from "@/lib/avisoQueSome";
import { mensagemDeErro } from "@/lib/errors";
import {
  baixarArquivo,
  baixarZipDoMes,
  enviarArquivo,
  excluirArquivo,
  gerarPacoteContabilidade,
  listarArquivos,
  listarOrdensParaNotas,
} from "@/lib/notasFiscais";
import { notaDoPedido } from "@/schemas/centralDoDia";
import { contaNosNumeros } from "@/schemas/orcamento";
import { NOTA_LABEL, situacaoDaNota } from "@/schemas/situacaoFiscal";
import type { NotaFiscalArquivo, TipoNotaFiscal } from "@/types/notaFiscal";
import { nomeOrdem, type OrdemParaNotas } from "@/types/os";
import { AvisoDeErro } from "@/components/Aviso";
import { CancelarNotaModal } from "./CancelarNotaModal";
import { nomeDaNota } from "./nomeDaNota";
import { NotaFiscalVisualModal } from "./NotaFiscalVisualModal";
import { VerDanfeModal } from "./VerDanfeModal";

// A situação da nota no selo do visual novo (#990): cor, ícone e palavra
// (regra 4). As palavras são as de sempre (`situacaoDaNota`); só a cor e o
// ícone são desta tela. Verde = autorizada (vale, nada a fazer); vermelho =
// cancelada ou recusada; azul = ainda processando lá fora; cinza = enviada à
// mão (o programa não acompanha a situação dela) ou sem situação.
function SeloDaNota({ arquivo }: { arquivo: NotaFiscalArquivo }) {
  const situacao = situacaoDaNota(arquivo);
  if (situacao.tom === "autorizada") return <Selo tipo="ok" palavra={situacao.rotulo} />;
  if (situacao.tom === "cancelada") return <Selo tipo="perigo" palavra={situacao.rotulo} icone={CircleX} />;
  if (situacao.tom === "manual") return <Selo tipo="neutro" palavra={situacao.rotulo} icone={Upload} />;
  const status = arquivo.status ?? "";
  if (STATUS_COM_ERRO.has(status)) return <Selo tipo="perigo" palavra={situacao.rotulo} />;
  if (status.startsWith("processando_")) return <Selo tipo="info" palavra={situacao.rotulo} />;
  return <Selo tipo="neutro" palavra={situacao.rotulo} />;
}

// As situações de nota com erro: a mesma lista da Central do dia
// (`STATUS_DE_NOTA_COM_ERRO`, em src/schemas/centralDoDia.ts, que não é
// exportada; sugestão no PR: exportar de lá e usar aqui).
const STATUS_COM_ERRO = new Set(["erro_autorizacao", "erro_cancelamento", "denegado"]);

// A linha de baixo da nota: a OS (ou a venda de balcão), o cliente e quem
// enviou (#876: o dono da loja procura pela OS). Na busca e em "Todos os
// meses", o mês vai junto, pra saber de onde a nota é.
function detalheDaNota(arquivo: NotaFiscalArquivo, comMes: boolean): string {
  const ordem = arquivo.ordem_servico;
  return [
    ordem?.numero != null ? nomeOrdem(ordem.numero, ordem.tipo) : null,
    ordem?.cliente?.nome ?? null,
    arquivo.operador?.nome ? `enviada por ${arquivo.operador.nome}` : null,
    comMes ? formatarCompetencia(arquivo.competencia) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** O que a busca olha: o número, o arquivo, a OS e o cliente. */
function casaComABusca(arquivo: NotaFiscalArquivo, termo: string): boolean {
  if (!termo) return true;
  const ordem = arquivo.ordem_servico;
  const alvo = [
    arquivo.numero,
    arquivo.nome_arquivo,
    ordem?.numero != null ? nomeOrdem(ordem.numero, ordem.tipo) : null,
    ordem?.cliente?.nome,
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("pt-BR");
  return alvo.includes(termo.toLocaleLowerCase("pt-BR"));
}

/** "Todos os meses" no filtro do mês. */
const TODOS_OS_MESES = "todos";

interface ArquivosSectionProps {
  tipo: TipoNotaFiscal;
  /**
   * A nota que a Central do dia pediu pra mostrar (#856): com a lista
   * carregada, vai pro mês dela e destaca a linha. Sumida: aviso.
   */
  notaPedidaId?: string | null;
}

function competenciaAtual(): string {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-01`;
}

function formatarCompetencia(competencia: string): string {
  const [ano, mes] = competencia.split("-");
  const data = new Date(Number(ano), Number(mes) - 1, 1);
  const texto = data.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

const SEM_ARQUIVOS: NotaFiscalArquivo[] = [];
const SEM_ORDENS: OrdemParaNotas[] = [];

export function ArquivosSection({ tipo, notaPedidaId = null }: ArquivosSectionProps) {
  const { operador, lojaAtual } = useAuth();
  // #927: só a carga mais nova mexe na tela; e se a da loja nova der erro, os
  // dados da loja anterior (guardados no estado) não aparecem.
  const { comecar, dadosSaoDaLoja } = useCargaMaisNova(lojaAtual?.id);
  const [arquivosGuardados, setArquivos] = useState<NotaFiscalArquivo[]>([]);
  const [ordensGuardadas, setOrdens] = useState<OrdemParaNotas[]>([]);
  const arquivos = dadosSaoDaLoja ? arquivosGuardados : SEM_ARQUIVOS;
  const ordens = dadosSaoDaLoja ? ordensGuardadas : SEM_ORDENS;
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  // O erro de CARREGAR a lista (mostrado pela própria lista, com "Tentar de
  // novo"), separado do erro de uma ação (enviar, baixar, excluir), que vai na
  // faixa vermelha em cima (revisão da #1095).
  const [erroDeCarga, setErroDeCarga] = useState<string | null>(null);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [competencia, setCompetencia] = useState(competenciaAtual());
  const [ordemServicoId, setOrdemServicoId] = useState("");
  const [arquivoSelecionado, setArquivoSelecionado] = useState<File | null>(null);
  const [arquivoVisualizando, setArquivoVisualizando] = useState<NotaFiscalArquivo | null>(null);
  const [arquivoCancelando, setArquivoCancelando] = useState<NotaFiscalArquivo | null>(null);
  const [arquivoDanfe, setArquivoDanfe] = useState<NotaFiscalArquivo | null>(null);
  // O mês da lista (a competência, "AAAA-MM"). `null` = o mais recente que tem nota.
  const [mesEscolhido, setMesEscolhido] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  // A nota em destaque (o pedido da Central do dia, #856), e o pedido já
  // atendido (cada pedido vale uma vez, mesmo com a lista recarregando).
  const [destacadaId, setDestacadaId] = useState<string | null>(null);
  const pedidoAtendido = useRef<string | null>(null);
  const { confirmar, janela } = useConfirmar();
  const [mesBaixando, setMesBaixando] = useState<string | null>(null);
  // O pacote pro contador (#383): de que mês, e quantos PDFs já vieram.
  const [pacote, setPacote] = useState<{ chave: string; feitos: number; total: number } | null>(
    null,
  );
  // A loja de agora (padrão do #974): o pacote que termina depois de uma
  // troca de loja não baixa nem mexe na tela da loja nova (revisão do #1003).
  const lojaAtualRef = useRef(lojaAtual?.id);
  useEffect(() => {
    lojaAtualRef.current = lojaAtual?.id;
    setPacote(null);
  }, [lojaAtual?.id]);

  async function carregar() {
    const carga = comecar(lojaAtual?.id);
    if (!carga) {
      if (!lojaAtual) setCarregando(false);
      return;
    }
    setCarregando(true);
    setErro(null);
    setErroDeCarga(null);
    try {
      const [listaArquivos, listaOrdens] = await Promise.all([
        listarArquivos(tipo, carga.lojaId),
        listarOrdensParaNotas(carga.lojaId),
      ]);
      if (!carga.aindaEhAtual()) return;
      setArquivos(listaArquivos);
      setOrdens(listaOrdens);
      carga.gravou();
    } catch (err) {
      if (!carga.aindaEhAtual()) return;
      console.error("Erro ao carregar notas fiscais:", err);
      setErroDeCarga(mensagemDeErro(err));
    } finally {
      if (carga.aindaEhAtual()) setCarregando(false);
    }
  }

  useEffect(() => {
    carregar();
    setMostrarFormulario(false);
    setMesEscolhido(null);
    setBusca("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo, lojaAtual?.id]);

  // Com a lista carregada: a nota pedida vai pro mês dela e fica destacada.
  // Sumida (excluída): fica a lista normal e um aviso, nunca tranca.
  useEffect(() => {
    if (!notaPedidaId || pedidoAtendido.current === notaPedidaId || carregando) return;
    // A carga falhou: o pedido é esquecido (o "Tentar de novo" não destaca de
    // surpresa uma nota bem depois).
    if (erroDeCarga) {
      pedidoAtendido.current = notaPedidaId;
      return;
    }
    if (!dadosSaoDaLoja) return;
    pedidoAtendido.current = notaPedidaId;
    const destino = notaDoPedido(arquivos, notaPedidaId);
    if ("aviso" in destino) {
      avisar(destino.aviso);
      return;
    }
    setDestacadaId(destino.abrir.id);
    setMesEscolhido(destino.abrir.competencia.slice(0, 7));
  }, [notaPedidaId, carregando, dadosSaoDaLoja, arquivos, erroDeCarga]);

  // A linha destacada vem pra vista (a lista pode ser comprida).
  useEffect(() => {
    if (!destacadaId) return;
    document.querySelector('[data-destacada="true"]')?.scrollIntoView?.({ block: "center" });
  }, [destacadaId]);

  async function handleEnviar(e: React.FormEvent) {
    e.preventDefault();
    if (!arquivoSelecionado || !operador || !lojaAtual) return;
    setErro(null);
    setEnviando(true);
    try {
      await enviarArquivo({
        tipo,
        competencia,
        arquivo: arquivoSelecionado,
        ordemServicoId: ordemServicoId || null,
        operadorId: operador.id,
        lojaId: lojaAtual.id,
      });
      setMostrarFormulario(false);
      setArquivoSelecionado(null);
      setOrdemServicoId("");
      avisar(`XML ${arquivoSelecionado.name} enviado`);
      await carregar();
    } catch (err) {
      console.error("Erro ao enviar XML:", err);
      setErro(mensagemDeErro(err));
    } finally {
      setEnviando(false);
    }
  }

  async function handleBaixar(arquivo: NotaFiscalArquivo) {
    try {
      await baixarArquivo(arquivo);
    } catch (err) {
      console.error("Erro ao baixar XML:", err);
      setErro(mensagemDeErro(err));
    }
  }

  async function handleBaixarMes(chave: string, arquivosDoMes: NotaFiscalArquivo[]) {
    setErro(null);
    setMesBaixando(chave);
    try {
      await baixarZipDoMes(arquivosDoMes, `${tipo}-${chave}.zip`);
    } catch (err) {
      console.error("Erro ao baixar os XMLs do mês:", err);
      setErro(mensagemDeErro(err));
    } finally {
      setMesBaixando(null);
    }
  }

  // Só as notas desta aba (o tipo) e deste mês: são as que a tela já tem.
  async function handlePacoteDoMes(chave: string, arquivosDoMes: NotaFiscalArquivo[]) {
    if (!lojaAtual) return;
    const loja = { id: lojaAtual.id, nome: lojaAtual.nome };
    const mesmaLoja = () => lojaAtualRef.current === loja.id;
    setErro(null);
    setPacote({ chave, feitos: 0, total: 0 });
    try {
      await gerarPacoteContabilidade({
        loja,
        notas: arquivosDoMes,
        mes: chave,
        tipo,
        aoProgredir: (feitos, total) => {
          if (mesmaLoja()) setPacote({ chave, feitos, total });
        },
        aindaValido: mesmaLoja,
      });
    } catch (err) {
      console.error("Erro ao montar o pacote pro contador:", err);
      if (mesmaLoja()) setErro(mensagemDeErro(err));
    } finally {
      if (mesmaLoja()) setPacote(null);
    }
  }

  async function handleExcluir(arquivo: NotaFiscalArquivo) {
    // Excluir aqui apaga só o registro e o XML guardados no sistema — não
    // desfaz nada na SEFAZ/prefeitura. Numa nota emitida pelo sistema e
    // ainda autorizada isso é quase sempre um engano: a nota continua
    // valendo lá fora, o XML (que precisa ser guardado por 5 anos) some, e a
    // OS volta a aparecer como "falta nota", convidando a emitir uma
    // segunda nota pra mesma venda. Quem quer desfazer a nota usa "Cancelar
    // nota", logo acima de "Excluir nota" no "Mais ações".
    const emitidaEValida = arquivo.origem === "automatica" && arquivo.status === "autorizado";
    // A janela do programa (#1132), e não o `confirm()` do Windows: diz qual
    // nota, começa no "Cancelar" e o clique duplo não exclui duas vezes.
    const sim = await confirmar({
      acao: "Excluir a nota",
      item: nomeDaNota(arquivo),
      explicacao: emitidaEValida ? (
        <div className="space-y-2">
          <p>
            Ela foi emitida por aqui e está <strong className="text-texto">autorizada</strong>.
            Excluir apaga só o registro no sistema: a nota continua valendo na SEFAZ/prefeitura, o
            XML sai do arquivo (a lei pede pra guardar por 5 anos) e a OS volta a aparecer como
            “falta nota”, o que pode acabar em duas notas pra mesma venda.
          </p>
          <p>Pra desfazer a nota de verdade, use “Cancelar nota”.</p>
        </div>
      ) : (
        "Apaga o registro e o XML guardados no sistema. Isso não tem volta."
      ),
      botao: "Excluir nota",
    });
    if (!sim) return;
    try {
      await excluirArquivo(arquivo);
      avisar(`Nota ${nomeDaNota(arquivo)} excluída`);
      await carregar();
    } catch (err) {
      console.error("Erro ao excluir XML:", err);
      setErro(mensagemDeErro(err));
    }
  }

  // Os meses que têm nota, do mais novo pro mais velho (a lista já vem nessa
  // ordem do banco). A lista abre no mais novo; "Todos os meses" tira o filtro.
  const meses: string[] = [];
  for (const arquivo of arquivos) {
    const chave = arquivo.competencia.slice(0, 7);
    if (!meses.includes(chave)) meses.push(chave);
  }
  const mes =
    mesEscolhido !== null && (mesEscolhido === TODOS_OS_MESES || meses.includes(mesEscolhido))
      ? mesEscolhido
      : (meses[0] ?? TODOS_OS_MESES);
  const termo = busca.trim();
  // A busca olha todos os meses: quem procura uma nota não sabe de que mês ela é.
  const visiveis = termo
    ? arquivos.filter((arquivo) => casaComABusca(arquivo, termo))
    : arquivos.filter((arquivo) => mes === TODOS_OS_MESES || arquivo.competencia.startsWith(mes));
  // O pacote do contador é de UM mês: só aparece com um mês escolhido e sem busca.
  const arquivosDoMes =
    mes !== TODOS_OS_MESES && !termo ? arquivos.filter((a) => a.competencia.startsWith(mes)) : [];
  const nomeDoMes = mes !== TODOS_OS_MESES ? formatarCompetencia(`${mes}-01`) : "";

  // O que vai na linha (visual novo, #990, e o pedido da dona de 15/11): à
  // vista, só o próximo passo de verdade, que é abrir a nota pra ver,
  // imprimir ou mandar pro cliente. Antes era "Ver DANFE", nome de quem
  // programa. O resto fica no "Mais ações", cada um dizendo o que faz e pra
  // quem. Nada saiu: "Versão para o cliente", "Baixar XML", "Cancelar nota" e
  // "Excluir nota" continuam lá (as mensagens de erro do PDF apontam pra
  // "Versão para o cliente" por esse nome, por isso ele ficou).
  function abrirANota(arquivo: NotaFiscalArquivo) {
    if (arquivo.origem === "automatica") setArquivoDanfe(arquivo);
    // Nota feita fora do programa não tem PDF guardado: o que dá pra mostrar
    // é o resumo montado do XML.
    else setArquivoVisualizando(arquivo);
  }

  // Nota cancelada não tem versão pro cliente (a dona, 20/11, revisão do
  // #1126): o registro dela é o XML. A feita fora só tinha o resumo do XML pra
  // abrir, então, cancelada, fica sem botão na linha.
  function podeAbrirANota(arquivo: NotaFiscalArquivo) {
    return arquivo.origem === "automatica" || arquivo.status !== "cancelado";
  }

  function rotuloDoBotaoDaLinha(arquivo: NotaFiscalArquivo) {
    if (arquivo.origem === "automatica" && arquivo.status === "autorizado") return "Nota do cliente";
    return "Ver a nota";
  }

  // A dica começa pelo nome do botão: abaixo de 1280 o botão é só o ícone, e
  // é a dica que diz o que ele é.
  function dicaDoBotaoDaLinha(arquivo: NotaFiscalArquivo) {
    const nome = rotuloDoBotaoDaLinha(arquivo);
    if (arquivo.origem !== "automatica") {
      return `${nome}: abre o resumo feito do XML (nota feita fora do programa), pra ver, imprimir ou mandar`;
    }
    if (arquivo.status === "autorizado") return `${nome}: abre o PDF da nota, pra ver, imprimir ou mandar`;
    return `${nome}: abre o PDF da nota`;
  }

  function maisAcoes(arquivo: NotaFiscalArquivo): ItemDoMais[] {
    const acoes: ItemDoMais[] = [];
    // Na nota feita fora, a "Versão para o cliente" já é o botão da linha. Na
    // cancelada, não tem.
    if (arquivo.origem === "automatica" && arquivo.status !== "cancelado") {
      acoes.push({
        rotulo: "Versão para o cliente (resumo do XML)",
        aoClicar: () => setArquivoVisualizando(arquivo),
      });
    }
    acoes.push({ rotulo: "Baixar o XML (pro contador)", aoClicar: () => handleBaixar(arquivo) });
    // "Cancelar nota" e "Excluir nota" ficam no fim do "⋯", em vermelho, longe
    // do botão da linha (o menu põe o perigoso por último).
    if (arquivo.origem === "automatica" && arquivo.status === "autorizado") {
      acoes.push({ rotulo: "Cancelar nota", grava: true, perigosa: true, aoClicar: () => setArquivoCancelando(arquivo) });
    }
    acoes.push({ rotulo: "Excluir nota", grava: true, perigosa: true, aoClicar: () => handleExcluir(arquivo) });
    return acoes;
  }

  function linhaDaNota(arquivo: NotaFiscalArquivo) {
    const rotulo = rotuloDoBotaoDaLinha(arquivo);
    return (
      <LinhaDeLista
        nome={nomeDaNota(arquivo)}
        descricao={`a nota ${arquivo.nome_arquivo}`}
        detalhe={detalheDaNota(arquivo, termo !== "" || mes === TODOS_OS_MESES)}
        lado={
          // Colunas de largura fixa (como em Contas): o selo e o botão batem de
          // uma linha pra outra, mesmo na nota que não tem o botão.
          <div className="flex items-center gap-4">
            <span className="flex w-36 justify-start">
              <SeloDaNota arquivo={arquivo} />
            </span>
            <span className="flex w-44 justify-end max-[1279px]:w-10">
              {podeAbrirANota(arquivo) && (
                <Dica texto={dicaDoBotaoDaLinha(arquivo)}>
                  <Botao
                    variante="secundario"
                    tamanho="medio"
                    icone={<FileText />}
                    aria-label={`${rotulo} — ${arquivo.nome_arquivo}`}
                    onClick={() => abrirANota(arquivo)}
                    // Abaixo de 1280 o botão fica só com o ícone (o nome segue
                    // na dica e pro leitor de tela). O `relative` segura o nome
                    // escondido (`sr-only` é absoluto) dentro do botão.
                    className="relative max-[1279px]:w-10 max-[1279px]:justify-center max-[1279px]:px-0"
                  >
                    <span className="max-[1279px]:sr-only">{rotulo}</span>
                  </Botao>
                </Dica>
              )}
            </span>
          </div>
        }
        mais={maisAcoes(arquivo)}
        destacada={arquivo.id === destacadaId}
      />
    );
  }

  return (
    <div className="space-y-4">
      {erro && <AvisoDeErro>{erro}</AvisoDeErro>}

      {!mostrarFormulario && (
        <div className="flex justify-end">
          <Dica texto="Pra guardar aqui uma nota feita fora do programa (pela contabilidade, por exemplo)">
            <Botao grava icone={<Upload />} onClick={() => setMostrarFormulario(true)}>
              Enviar XML
            </Botao>
          </Dica>
        </div>
      )}

      {mostrarFormulario && (
        <form onSubmit={handleEnviar} className="space-y-4 sakura-card p-6">
          <div>
            <h2 className="text-corpo font-semibold text-texto">Enviar o XML de uma nota feita fora</h2>
            <p className="text-rotulo text-texto-2">
              Fica guardado junto com as outras, no mês que você escolher. A lei pede guardar o XML
              por 5 anos.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <label className="sakura-rotulo">
              <span>
                Arquivo XML <span className="text-perigo">*</span>
              </span>
              <input
                type="file"
                accept=".xml,text/xml,application/xml"
                required
                onChange={(e) => setArquivoSelecionado(e.target.files?.[0] ?? null)}
                className="sakura-campo cursor-pointer py-2.5 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-passar file:px-3 file:py-1 file:text-rotulo file:font-medium file:text-texto"
              />
            </label>
            <label className="sakura-rotulo">
              <span>
                Mês de competência <span className="text-perigo">*</span>
              </span>
              <input
                type="month"
                required
                value={competencia.slice(0, 7)}
                onChange={(e) => setCompetencia(`${e.target.value}-01`)}
                className="sakura-campo"
              />
            </label>
            <label className="sakura-rotulo">
              <span>Ordem de Serviço relacionada (opcional)</span>
              <Combobox
                opcoes={ordens.filter(contaNosNumeros).map((ordem) => ({
                  valor: ordem.id,
                  rotulo: [
                    ordem.numero != null ? nomeOrdem(ordem.numero, ordem.tipo) : null,
                    ordem.cliente?.nome ?? "Cliente",
                    new Date(ordem.data_abertura).toLocaleDateString("pt-BR"),
                  ]
                    .filter(Boolean)
                    .join(" — "),
                }))}
                valor={ordemServicoId}
                onMudar={setOrdemServicoId}
                opcaoVazia="Nenhuma"
                placeholder="Nenhuma"
              />
            </label>
          </div>
          <div className="flex justify-end gap-3">
            <Botao variante="fantasma" onClick={() => setMostrarFormulario(false)}>
              Cancelar
            </Botao>
            <Botao type="submit" variante="principal" icone={<Upload />} ocupado={enviando}>
              {enviando ? "Enviando..." : "Enviar"}
            </Botao>
          </div>
        </form>
      )}

      <MoldeLista
        rotulo={`Notas ${tipo === "nfe" ? "das peças" : "dos serviços"}`}
        estado={carregando ? "carregando" : erroDeCarga ? "erro" : "pronto"}
        itens={visiveis}
        chave={(arquivo) => arquivo.id}
        linha={linhaDaNota}
        // A lista mostra 50 e guarda o resto no "Ver todos": a nota pedida pela
        // Central depois da 50ª ficaria escondida, então a lista já abre inteira.
        limite={visiveis.findIndex((a) => a.id === destacadaId) >= 50 ? undefined : 50}
        busca={
          arquivos.length > 0
            ? {
                valor: busca,
                aoMudar: setBusca,
                rotulo: "Buscar nota, em todos os meses",
                dica: "Número, cliente ou OS (todos os meses)",
              }
            : undefined
        }
        filtros={
          arquivos.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
              <select
                aria-label="Mês das notas"
                value={mes}
                onChange={(e) => setMesEscolhido(e.target.value)}
                disabled={termo !== ""}
                className="sakura-campo sakura-campo-filtro !h-10 !w-52"
              >
                {meses.map((chave) => (
                  <option key={chave} value={chave}>
                    {formatarCompetencia(`${chave}-01`)}
                  </option>
                ))}
                <option value={TODOS_OS_MESES}>Todos os meses</option>
              </select>
              {/* O pacote do contador, do mês escolhido (pedido da dona,
                  15/11: cada botão de baixar diz o que baixa e pra quem). */}
              {arquivosDoMes.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Dica
                    texto={`Baixa um .zip com os ${arquivosDoMes.length} XML de ${nomeDoMes.toLowerCase()}: o arquivo que o contador pede`}
                  >
                    <Botao
                      variante="secundario"
                      tamanho="medio"
                      icone={<Download />}
                      onClick={() => handleBaixarMes(mes, arquivosDoMes)}
                      disabled={mesBaixando !== null || pacote !== null}
                      ocupado={mesBaixando === mes}
                    >
                      {mesBaixando === mes ? "Preparando..." : "Baixar os XML do mês, pro contador"}
                    </Botao>
                  </Dica>
                  {/* O pacote pro contador (#383): XML e PDF de cada nota, e um
                      LEIA-ME com as que ficaram sem PDF. */}
                  <Dica
                    texto={`Baixa um .zip com o XML e o PDF de cada nota de ${nomeDoMes.toLowerCase()}, e um LEIA-ME com as que ficaram sem PDF`}
                  >
                    <Botao
                      variante="secundario"
                      tamanho="medio"
                      icone={<FileText />}
                      onClick={() => handlePacoteDoMes(mes, arquivosDoMes)}
                      disabled={mesBaixando !== null || pacote !== null}
                      ocupado={pacote?.chave === mes}
                    >
                      {pacote?.chave === mes
                        ? pacote.total > 0
                          ? `Buscando PDF ${pacote.feitos} de ${pacote.total}…`
                          : "Preparando..."
                        : "Pacote pro contador (XML e PDF)"}
                    </Botao>
                  </Dica>
                </div>
              )}
            </div>
          )
        }
        vazio={{
          frase: `Nenhuma nota ${tipo === "nfe" ? "das peças" : "dos serviços"} (${NOTA_LABEL[tipo]}) ainda. As emitidas pelo programa aparecem aqui sozinhas.`,
        }}
        erro={erroDeCarga ? { mensagem: erroDeCarga, tentarDeNovo: carregar } : undefined}
      />

      {arquivoVisualizando && (
        <NotaFiscalVisualModal
          arquivo={arquivoVisualizando}
          onFechar={() => setArquivoVisualizando(null)}
        />
      )}

      {arquivoDanfe && (
        <VerDanfeModal arquivo={arquivoDanfe} onFechar={() => setArquivoDanfe(null)} />
      )}

      {arquivoCancelando && (
        <CancelarNotaModal
          arquivo={arquivoCancelando}
          onFechar={() => setArquivoCancelando(null)}
          onCancelado={carregar}
        />
      )}

      {janela}
    </div>
  );
}

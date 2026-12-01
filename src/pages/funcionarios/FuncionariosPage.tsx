import { useEffect, useState } from "react";
import { Abas } from "@/components/Abas";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { useAuth } from "@/contexts/AuthContext";
import { listarComissoesPagas } from "@/lib/comissoesFechamentos";
import { listarContasReceber } from "@/lib/contasReceber";
import { mensagemDeErro } from "@/lib/errors";
import { useCargaMaisNova } from "@/hooks/useCargaMaisNova";
import { listarFuncionarios } from "@/lib/funcionarios";
import { listarOrdensParaComissoes } from "@/lib/ordensServico";
import { listarPecas } from "@/lib/pecas";
import { listarServicos } from "@/lib/servicos";
import type { ComissaoFechamento } from "@/types/comissaoFechamento";
import type { ContaReceber } from "@/types/contaReceber";
import type { Funcionario } from "@/types/funcionario";
import type { OrdemParaComissao } from "@/types/os";
import type { Peca } from "@/types/peca";
import type { Servico } from "@/types/servico";
import { ComissoesSection } from "./ComissoesSection";
import { Aviso } from "@/components/Aviso";
import { FuncionariosSection } from "./FuncionariosSection";
import { PerfilDoFuncionario } from "./PerfilDoFuncionario";

type Aba = "cadastro" | "comissoes";

export function FuncionariosPage() {
  const { lojaAtual, operador } = useAuth();
  const [aba, setAba] = useState<Aba>("cadastro");
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  // Dados que só a aba Comissões usa. Ficam separados de propósito: são 4
  // consultas (OS, peças, serviços, contas a receber) que não fazem falta
  // nenhuma pra quem só veio cadastrar funcionário, então só são buscadas
  // quando essa aba é aberta pela primeira vez.
  const [dadosComissoes, setDadosComissoes] = useState<{
    lojaId: string;
    ordens: OrdemParaComissao[];
    pecas: Peca[];
    servicos: Servico[];
    contasReceber: ContaReceber[];
  } | null>(null);
  const [carregandoComissoes, setCarregandoComissoes] = useState(false);
  const [erroComissoes, setErroComissoes] = useState(false);
  // O funcionário aberto no perfil, pelo id: depois de recarregar, o perfil pega o dado novo.
  const [perfilAberto, setPerfilAberto] = useState<string | null>(null);
  // A busca da lista fica aqui: voltar do perfil mantém o que foi digitado.
  const [buscaDaLista, setBuscaDaLista] = useState("");
  const [pagamentos, setPagamentos] = useState<ComissaoFechamento[]>([]);

  // Só a carga mais nova de cada busca mexe na tela (#927): os funcionários,
  // os dados de comissão e os pagamentos são três cargas, cada uma com a sua.
  const cargaFuncionarios = useCargaMaisNova(lojaAtual?.id);
  const cargaComissoes = useCargaMaisNova(lojaAtual?.id);
  const cargaPagamentos = useCargaMaisNova(lojaAtual?.id);
  const funcionariosNaTela = cargaFuncionarios.dadosSaoDaLoja ? funcionarios : [];
  const pagamentosNaTela = cargaPagamentos.dadosSaoDaLoja ? pagamentos : [];
  // Os dados de comissão da loja anterior não valem pra loja nova.
  const comissoesNaTela = dadosComissoes?.lojaId === lojaAtual?.id ? dadosComissoes : null;

  // À parte, e sem derrubar a aba: num banco que ainda não recebeu a
  // migration 0059, a tabela não existe — a comissão continua calculando e a
  // faixa de "banco desatualizado" explica o resto.
  async function carregarPagamentos() {
    const carga = cargaPagamentos.comecar(lojaAtual?.id);
    if (!carga) return;
    try {
      const lista = await listarComissoesPagas(carga.lojaId);
      if (!carga.aindaEhAtual()) return;
      setPagamentos(lista);
    } catch (err) {
      if (!carga.aindaEhAtual()) return;
      console.error("Erro ao carregar pagamentos de comissão:", err);
      setPagamentos([]);
    }
    carga.gravou();
  }

  async function carregar() {
    const carga = cargaFuncionarios.comecar(lojaAtual?.id);
    if (!carga) {
      if (!lojaAtual) setCarregando(false);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const lista = await listarFuncionarios(carga.lojaId);
      if (!carga.aindaEhAtual()) return;
      setFuncionarios(lista);
      carga.gravou();
    } catch (err) {
      if (!carga.aindaEhAtual()) return;
      console.error("Erro ao carregar funcionários:", err);
      setErro(mensagemDeErro(err));
    } finally {
      if (carga.aindaEhAtual()) setCarregando(false);
    }
  }

  useEffect(() => {
    // Outra loja, outro funcionário: o perfil aberto fecha (voltar pra loja
    // de antes mostra a lista, não reabre o perfil sozinho).
    setPerfilAberto(null);
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lojaAtual?.id]);

  // A aba Comissões e o perfil do funcionário (#1099) usam os mesmos dados.
  const precisaComissoes = aba === "comissoes" || perfilAberto !== null;

  useEffect(() => {
    async function carregarComissoes() {
      if (!precisaComissoes || !lojaAtual || comissoesNaTela) {
        // Sem busca nova: a que ainda anda (de outra loja, ou desta antes de
        // sair da aba) perde a vez. Senão, ir pra B e voltar pra A antes de a
        // B responder deixava a resposta da B por cima da A, e a aba presa em
        // "Carregando...". Fora da aba, ela recomeça ao voltar.
        cargaComissoes.comecar(lojaAtual?.id);
        setCarregandoComissoes(false);
        return;
      }
      const carga = cargaComissoes.comecar(lojaAtual.id);
      if (!carga) return;
      setCarregandoComissoes(true);
      setErroComissoes(false);
      setErro(null);
      try {
        const [ordens, pecas, servicos, contasReceber] = await Promise.all([
          listarOrdensParaComissoes(carga.lojaId),
          listarPecas(),
          listarServicos(),
          listarContasReceber(carga.lojaId),
        ]);
        if (!carga.aindaEhAtual()) return;
        setDadosComissoes({ lojaId: carga.lojaId, ordens, pecas, servicos, contasReceber });
        carga.gravou();
        await carregarPagamentos();
      } catch (err) {
        if (!carga.aindaEhAtual()) return;
        console.error("Erro ao carregar comissões:", err);
        setErroComissoes(true);
        setErro(mensagemDeErro(err));
      } finally {
        if (carga.aindaEhAtual()) setCarregandoComissoes(false);
      }
    }
    carregarComissoes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [precisaComissoes, lojaAtual?.id]);

  const funcionarioDoPerfil = perfilAberto
    ? funcionariosNaTela.find((f) => f.id === perfilAberto)
    : undefined;

  // O perfil só fica "pronto" com os dados de comissão E os pagamentos desta
  // loja na mão: sem os pagamentos, ofereceria "Pagar comissão" num período
  // já pago (revisão da #1099).
  const estadoDoPerfil =
    comissoesNaTela && !carregandoComissoes && cargaPagamentos.dadosSaoDaLoja
      ? "pronto"
      : erroComissoes && !carregandoComissoes
        ? "erro"
        : "carregando";

  // O perfil aberto toma o lugar das abas (o cabeçalho dele é o da ficha).
  // Sem esperar o `carregando`: recarregar depois de editar ou inativar não
  // desmonta o perfil (o período escolhido nele não se perde).
  if (funcionarioDoPerfil && lojaAtual && aba === "cadastro") {
    return (
      <div className="space-y-6">
        {erro && <Aviso tipo="perigo" role="alert">{erro}</Aviso>}
        <PerfilDoFuncionario
          funcionario={funcionarioDoPerfil}
          funcionarios={funcionariosNaTela}
          comissoes={comissoesNaTela}
          estadoComissoes={estadoDoPerfil}
          pagamentos={pagamentosNaTela}
          lojaId={lojaAtual.id}
          nomeLoja={lojaAtual.nome ?? ""}
          podeDesfazer={operador?.admin === true}
          onVoltar={() => setPerfilAberto(null)}
          onRecarregar={carregar}
          onPagamentosMudaram={carregarPagamentos}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center gap-3">
        <BotaoVoltar />
        <div>
          <h1 className="font-titulo text-titulo font-bold text-texto">Funcionários</h1>
          <p className="text-corpo text-texto-2">
            Técnicos, vendedores e demais funcionários — e quanto cada um tem de comissão a receber
          </p>
        </div>
      </header>

      {erro && <Aviso tipo="perigo" role="alert">{erro}</Aviso>}

      <Abas
        rotulo="Partes de Funcionários"
        ativa={aba}
        aoEscolher={setAba}
        abas={[
          { valor: "cadastro", nome: "Cadastro" },
          { valor: "comissoes", nome: "Comissões" },
        ]}
      />

      {aba === "cadastro" ? (
        carregando ? (
          <p className="text-corpo text-texto-2">Carregando...</p>
        ) : !lojaAtual ? (
          <Aviso tipo="atencao">
            Seu usuário não tem loja atribuída. Fale com o administrador.
          </Aviso>
        ) : (
          <FuncionariosSection
            funcionarios={funcionariosNaTela}
            lojaId={lojaAtual.id}
            aoAbrir={(f) => setPerfilAberto(f.id)}
            busca={buscaDaLista}
            aoBuscar={setBuscaDaLista}
            onRecarregar={carregar}
          />
        )
      ) : carregandoComissoes || !comissoesNaTela ? (
        <p className="text-corpo text-texto-2">Carregando...</p>
      ) : (
        <ComissoesSection
          ordens={comissoesNaTela.ordens}
          pecas={comissoesNaTela.pecas}
          servicos={comissoesNaTela.servicos}
          funcionarios={funcionariosNaTela}
          contasReceber={comissoesNaTela.contasReceber}
          lojaId={lojaAtual?.id ?? ""}
          nomeLoja={lojaAtual?.nome ?? ""}
          pagamentos={pagamentosNaTela}
          podeDesfazer={operador?.admin === true}
          onPagamentosMudaram={carregarPagamentos}
        />
      )}
    </div>
  );
}

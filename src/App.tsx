import { useEffect, useState, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AreaRolavel } from "./components/AreaRolavel";
import { AvisosQueSomem } from "./components/AvisoQueSome";
import { AvisoVersaoBanco } from "./components/AvisoVersaoBanco";
import { BuscaGlobal } from "./components/BuscaGlobal";
import { FaixaSemConexao } from "./components/FaixaSemConexao";
import { FaixaSoConsulta } from "./components/FaixaSoConsulta";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { PerfilNaoCarregou } from "./components/PerfilNaoCarregou";
import { AdminRoute, NenhumModuloLiberado, PermissaoRoute } from "./components/PermissaoRoute";
import { Sidebar } from "./components/Sidebar";
import { VersaoApp } from "./components/VersaoApp";
import { FaixaDemonstracao } from "./demo/FaixaDemonstracao";
import { useAuth } from "./contexts/AuthContext";
import { useEnterParaProximoCampo } from "./hooks/useEnterParaProximoCampo";
import { useLimparDataAoApagar } from "./hooks/useLimparDataAoApagar";
import { useNaoMexerNoNumeroSemDigitar } from "./hooks/useNaoMexerNoNumeroSemDigitar";
import { useSituacaoDoEsquema } from "./hooks/useSituacaoDoEsquema";
import { registrarEsteComputador } from "./lib/computadores";
import { conexaoConfigurada } from "./lib/conexao";
import { definirContextoDeErro } from "./lib/registrarErros";
import { AuditoriaPage } from "./pages/auditoria/AuditoriaPage";
import { CaixaPage } from "./pages/caixa/CaixaPage";
import { ClientesPage } from "./pages/clientes/ClientesPage";
import { ConexaoPage } from "./pages/conexao/ConexaoPage";
import { ConfiguracoesPage } from "./pages/configuracoes/ConfiguracoesPage";
import { DiagnosticoPage } from "./pages/diagnostico/DiagnosticoPage";
import { ContasPagarPage } from "./pages/contas-pagar/ContasPagarPage";
import { ContasReceberPage } from "./pages/contas-receber/ContasReceberPage";
import { EstoquePage } from "./pages/estoque/EstoquePage";
import { FornecedoresPage } from "./pages/fornecedores/FornecedoresPage";
import { FuncionariosPage } from "./pages/funcionarios/FuncionariosPage";
import { GarantiasPage } from "./pages/garantias/GarantiasPage";
import { LoginPage } from "./pages/login/LoginPage";
import { TrocarSenhaPage } from "./pages/login/TrocarSenhaPage";
import { NotasFiscaisPage } from "./pages/notas-fiscais/NotasFiscaisPage";
import { OrcamentosPage } from "./pages/ordens-servico/OrcamentosPage";
import { OrdensServicoPage } from "./pages/ordens-servico/OrdensServicoPage";
import { PainelPage } from "./pages/painel/PainelPage";
import { RelatoriosPage } from "./pages/relatorios/RelatoriosPage";
import { ServicosPage } from "./pages/servicos/ServicosPage";
import { FichaVeiculoPage } from "./pages/veiculos/FichaVeiculoPage";
import { FichaClientePage } from "./pages/clientes/FichaClientePage";
import { primeiraRotaPermitida } from "./schemas/primeiraRota";

// Se o operador não tiver permissão pro Início (o "/" padrão),
// manda ele direto pro primeiro módulo do menu que ele acessa, em vez de cair
// numa tela de "sem permissão" (#1016). Todo caminho que leva pro Início (o
// fim do login, o botão de voltar ao Início) passa por aqui.
export function PaginaInicial() {
  const { operador } = useAuth();
  if (!operador) return null;

  const rota = primeiraRotaPermitida(operador.permissoes, operador.admin);
  if (rota === "/") return <PainelPage />;
  if (rota) return <Navigate to={rota} replace />;
  return <NenhumModuloLiberado />;
}

/**
 * O invólucro que faz os blocos da tela entrarem (tarefa 5). O atributo
 * `data-entrando` só existe nos primeiros 0,8 s depois de trocar de rota: o
 * CSS só anima nesse tempo, então um bloco que aparece depois (o fim do
 * "Carregando", um formulário "Novo...") não repete a entrada.
 */
function TelaQueEntra({ children }: { children: ReactNode }) {
  const [entrando, setEntrando] = useState(true);
  useEffect(() => {
    const espera = window.setTimeout(() => setEntrando(false), 800);
    return () => window.clearTimeout(espera);
  }, []);
  return (
    <div className="sakura-tela" data-entrando={entrando ? "" : undefined}>
      {children}
    </div>
  );
}

function AppSemFaixa() {
  const { carregando, session, operador, lojaAtual } = useAuth();
  const localizacao = useLocation();
  useEnterParaProximoCampo();
  useLimparDataAoApagar();
  useNaoMexerNoNumeroSemDigitar();
  // Na primeira abertura deste computador ainda não se sabe de qual empresa é
  // este app — sem isso não há nem como fazer login.
  const [configurandoConexao, setConfigurandoConexao] =
    useState(!conexaoConfigurada());
  // "O banco desta empresa já recebeu as migrations que esta versão precisa?"
  // Só depois do login: a consulta exige sessão (item TR-05.7).
  const situacaoDoEsquema = useSituacaoDoEsquema(Boolean(session));

  // Sem isto, a pilha gravada em "erros.log" não diz em que tela nem com que
  // usuário o erro aconteceu — e é justamente isso que falta pra ela
  // significar alguma coisa dias depois (item TR-08.3).
  useEffect(() => {
    definirContextoDeErro({
      usuario: operador?.usuario,
      loja: lojaAtual?.nome,
    });
  }, [operador?.usuario, lojaAtual?.nome]);

  // Conta ao banco que este computador está aberto, em que versão e em que
  // loja (migration 0063) — é o que deixa o admin ver quem ficou pra trás e
  // o botão de atualizar os bancos saber quem esperar. Roda quando o login
  // termina de carregar, ao trocar de loja e a cada aviso de sessão (o
  // Supabase renova de tempos em tempos), o que mantém o "visto em" de um
  // computador que fica aberto o dia inteiro. Nunca trava nada: ver
  // lib/computadores.ts.
  useEffect(() => {
    if (carregando || !operador?.id) return;
    void registrarEsteComputador(lojaAtual?.id ?? null);
  }, [carregando, session, operador?.id, lojaAtual?.id]);

  if (configurandoConexao) {
    return (
      <>
        <ConexaoPage
          onCancelar={
            conexaoConfigurada()
              ? () => setConfigurandoConexao(false)
              : undefined
          }
        />
        <VersaoApp />
      </>
    );
  }

  if (carregando) {
    return (
      <div className="sakura-shell-bg flex h-screen items-center justify-center">
        <p className="text-corpo text-texto/90">Carregando...</p>
        <VersaoApp />
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <LoginPage onConfigurarConexao={() => setConfigurandoConexao(true)} />
        <VersaoApp />
      </>
    );
  }

  // Login feito, mas sem o perfil (erro ao carregar, ou sem cadastro): uma
  // tela com o "Sair", em vez do programa sem barra de saída (#752). O
  // desativado também para aqui: ele lê o próprio perfil, mas o banco não
  // entrega mais nada (0102), e as telas ficariam vazias ou carregando.
  if (!operador || operador.ativo === false) {
    return (
      <>
        <PerfilNaoCarregou />
        <VersaoApp />
      </>
    );
  }

  if (operador.deve_trocar_senha) {
    return (
      <>
        <TrocarSenhaPage />
        <VersaoApp />
      </>
    );
  }

  return (
    // O menu encosta na borda da janela, de cima a baixo (visual novo, seção
    // 7): sem a moldura de antes, sobram uns 36 px de largura pra tela mesmo
    // com o menu aberto, e 204 px com ele encolhido.
    <div className="sakura-shell-bg flex h-screen overflow-hidden">
      <VersaoApp />
      <AvisosQueSomem />
      <Sidebar />
      <main className="min-h-0 min-w-0 flex-1 p-4">
        <AreaRolavel className="p-4">
          <BuscaGlobal />
          <FaixaSemConexao />
          <FaixaSoConsulta />
          <AvisoVersaoBanco situacao={situacaoDoEsquema} />
          <ErrorBoundary>
            {/* Trocar de tela (tarefa 5): o `key` refaz o invólucro a cada rota, e
                o CSS (`.sakura-tela`) faz os blocos da tela entrarem. Ele não
                muda o layout (`display: contents`). */}
            <TelaQueEntra key={localizacao.pathname}>
            <Routes>
              <Route path="/" element={<PaginaInicial />} />
              {/* Sem AdminRoute de propósito: quem pede socorro é o balcão. */}
              <Route path="/diagnostico" element={<DiagnosticoPage />} />
              <Route
                path="/clientes"
                element={
                  <PermissaoRoute modulo="clientes">
                    <ClientesPage />
                  </PermissaoRoute>
                }
              />
              {/* A ficha do cliente (#393) abre como a do veículo: com
                  Clientes ou Ordens de Serviço. Cada parte dela respeita o
                  módulo próprio (Contas a Receber, Ordens de Serviço). */}
              <Route
                path="/clientes/:id"
                element={
                  <PermissaoRoute modulo={["clientes", "ordens_servico"]}>
                    <FichaClientePage />
                  </PermissaoRoute>
                }
              />
              {/* A ficha do veículo (FN-04) é tanto de Clientes quanto de
                  Ordens de Serviço: basta ter um dos dois. */}
              <Route
                path="/veiculos/:id"
                element={
                  <PermissaoRoute modulo={["clientes", "ordens_servico"]}>
                    <FichaVeiculoPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/estoque"
                element={
                  <PermissaoRoute modulo="estoque">
                    <EstoquePage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/fornecedores"
                element={
                  <PermissaoRoute modulo="fornecedores">
                    <FornecedoresPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/servicos"
                element={
                  <PermissaoRoute modulo="servicos">
                    <ServicosPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/ordens-servico"
                element={
                  <PermissaoRoute modulo="ordens_servico">
                    <OrdensServicoPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/orcamentos"
                element={
                  <PermissaoRoute modulo="ordens_servico">
                    <OrcamentosPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/caixa"
                element={
                  <PermissaoRoute modulo="caixa">
                    <CaixaPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/contas-pagar"
                element={
                  <PermissaoRoute modulo="contas_pagar">
                    <ContasPagarPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/contas-receber"
                element={
                  <PermissaoRoute modulo="contas_receber">
                    <ContasReceberPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/relatorios"
                element={
                  <PermissaoRoute modulo="relatorios">
                    <RelatoriosPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/garantias"
                element={
                  <PermissaoRoute modulo="garantias">
                    <GarantiasPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/notas-fiscais"
                element={
                  <PermissaoRoute modulo="notas_fiscais">
                    <NotasFiscaisPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/funcionarios"
                element={
                  <PermissaoRoute modulo="funcionarios">
                    <FuncionariosPage />
                  </PermissaoRoute>
                }
              />
              <Route
                path="/configuracoes"
                element={
                  <AdminRoute>
                    <ConfiguracoesPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/auditoria"
                element={
                  <AdminRoute>
                    <AuditoriaPage />
                  </AdminRoute>
                }
              />
            </Routes>
            </TelaQueEntra>
          </ErrorBoundary>
        </AreaRolavel>
      </main>
    </div>
  );
}

// A faixa da demonstração fica fora de todos os `return` acima de propósito:
// assim aparece também na tela de conexão, no login e na de carregando.
export default function App() {
  return (
    <>
      <FaixaDemonstracao />
      <AppSemFaixa />
    </>
  );
}

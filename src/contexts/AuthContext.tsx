import type { Session } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { buscarOperadorAtual, entrar, sair } from "@/lib/auth";
import { modoDemonstracao } from "@/lib/conexao";
import { listarLojasDoOperador } from "@/lib/lojas";
import { sairDeTodosOsAparelhos } from "@/lib/operadores";
import { sessaoFoiEncerrada } from "@/lib/sessaoEncerrada";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Loja } from "@/types/loja";
import { PodeGravarContext } from "@/hooks/usePodeGravar";
import { ehSoConsulta } from "@/types/operador";
import type { Operador } from "@/types/operador";

const CHAVE_LOJA_ATIVA = "sakura_loja_ativa_id";
// De quanto em quanto tempo conferir se este aparelho foi derrubado (#1400).
const INTERVALO_DE_CONFERIR_MS = 60_000;

/** Conteúdo igual mantém o MESMO objeto: quem depende dele não recarrega à toa. */
function manter<T>(atual: T, novo: T): T {
  return JSON.stringify(atual) === JSON.stringify(novo) ? atual : novo;
}

interface AuthContextValue {
  carregando: boolean;
  session: Session | null;
  operador: Operador | null;
  /**
   * Buscar o perfil do operador deu erro (rede, banco fora): o login existe,
   * mas o perfil não veio. Diferente de "sem cadastro", que não é erro (#752).
   */
  perfilFalhou: boolean;
  /** Busca o perfil de novo, sem fechar o programa (o "Tentar de novo"). */
  tentarCarregarPerfil: () => void;
  lojaAtual: Loja | null;
  lojasDisponiveis: Loja[];
  definirLojaAtual: (lojaId: string) => void;
  login: (usuario: string, senha: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Derruba o login deste operador em todo aparelho, este incluído (#1400). */
  sairDeTodos: () => Promise<void>;
  /** Este aparelho caiu por saída de todos ou senha trocada noutro (#1400). */
  sessaoEncerrada: boolean;
  recarregarOperador: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [operador, setOperador] = useState<Operador | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [perfilFalhou, setPerfilFalhou] = useState(false);
  // O processarSessao do efeito, pro "Tentar de novo" chamar (#752).
  const processar = useRef<(novaSessao: Session | null) => Promise<void>>(async () => {});
  // A abertura dispara duas buscas (getSession e o INITIAL_SESSION), e a
  // renovação do token outra: só a mais recente escreve, senão uma antiga
  // que falha depois apaga o perfil que a nova já carregou.
  const ultimaBusca = useRef(0);
  // De quem é o perfil já carregado. Outro aviso do mesmo usuário (voltar de
  // minimizada, crachá renovado) só atualiza por trás (#1417).
  const idCarregado = useRef<string | null>(null);
  const [sessaoEncerrada, setSessaoEncerrada] = useState(false);
  // Este aparelho está saindo de todos por vontade própria: não é "derrubado".
  const saindoDeTodos = useRef(false);
  const [lojasDisponiveis, setLojasDisponiveis] = useState<Loja[]>([]);
  const [lojaAtual, setLojaAtual] = useState<Loja | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setCarregando(false);
      return;
    }

    let ativo = true;

    // Cobre tanto a sessão inicial (ao abrir o app) quanto qualquer mudança
    // depois (login, logout, token renovado) com o mesmo fluxo. Enquanto o
    // perfil do operador (e as lojas dele) não estiver pronto, vale o
    // "carregando" — evita um instante em que a sessão já existe mas o perfil
    // ainda não, o que faria as telas piscarem "sem permissão". Com o perfil
    // deste usuário já na tela, não: "carregando" desmonta o programa e apaga
    // o que estava digitado (#1417).
    async function processarSessao(novaSessao: Session | null) {
      const minha = ++ultimaBusca.current;
      const valendo = () => ativo && minha === ultimaBusca.current;
      setSession(novaSessao);
      if (novaSessao) setSessaoEncerrada(false);
      setPerfilFalhou(false);
      if (!novaSessao) {
        idCarregado.current = null;
        setOperador(null);
        setLojasDisponiveis([]);
        setLojaAtual(null);
        setCarregando(false);
        return;
      }
      const porTras = idCarregado.current === novaSessao.user.id;
      if (!porTras) {
        idCarregado.current = null;
        setCarregando(true);
      }
      try {
        const perfil = await buscarOperadorAtual(novaSessao.user.id);
        if (!valendo()) return;
        setOperador((atual) => manter(atual, perfil));

        const lojas = perfil ? await listarLojasDoOperador(perfil.id) : [];
        if (!valendo()) return;
        setLojasDisponiveis((atual) => manter(atual, lojas));

        const idSalvo = window.localStorage.getItem(CHAVE_LOJA_ATIVA);
        const lojaSalva = lojas.find((loja) => loja.id === idSalvo);
        setLojaAtual((atual) => {
          // Por trás, a loja da tela só sai se deixou de ser do operador.
          const emUso = porTras ? lojas.find((loja) => loja.id === atual?.id) : undefined;
          return manter(atual, emUso ?? lojaSalva ?? lojas[0] ?? null);
        });
        idCarregado.current = novaSessao.user.id;
      } catch (err) {
        console.error("Erro ao carregar perfil do operador:", err);
        // Por trás, sem rede não se apaga o que já estava carregado.
        if (valendo() && !porTras) {
          setPerfilFalhou(true);
          setOperador(null);
          setLojasDisponiveis([]);
          setLojaAtual(null);
        }
      } finally {
        if (valendo()) setCarregando(false);
      }
    }

    processar.current = processarSessao;

    supabase.auth.getSession().then(({ data }) => {
      if (ativo) processarSessao(data.session);
    });

    const { data: assinatura } = supabase.auth.onAuthStateChange(
      (_evento, novaSessao) => {
        processarSessao(novaSessao);
      },
    );

    return () => {
      ativo = false;
      assinatura.subscription.unsubscribe();
    };
  }, []);

  // O aparelho derrubado (#1400): confere ao voltar pra janela e a cada minuto.
  // Preso ao usuário logado: deslogado não consulta, e a resposta atrasada de um
  // login anterior é jogada fora (`vivo`).
  const idLogado = session?.user.id;
  useEffect(() => {
    if (!isSupabaseConfigured || modoDemonstracao() || !idLogado) return;
    let vivo = true;
    let conferindo = false;
    const caiu = async () => (await sessaoFoiEncerrada()) && vivo;

    async function conferir() {
      if (conferindo || document.visibilityState === "hidden") return;
      conferindo = true;
      try {
        // Duas vezes antes de derrubar: o crachá pode ter sido renovado no meio.
        if (!(await caiu()) || !(await caiu()) || saindoDeTodos.current) return;
        try {
          // "local": o crachá daqui já não vale, e os outros não são com a gente.
          await supabase.auth.signOut({ scope: "local" });
        } catch (err) {
          console.error("Sessão encerrada: não consegui apagar o login:", err);
        }
        // Mesmo que o signOut falhe, a pessoa vai pra tela de entrada.
        await processar.current(null);
        setSessaoEncerrada(true);
      } finally {
        conferindo = false;
      }
    }

    const conferirAgora = () => void conferir();
    const relogio = window.setInterval(conferirAgora, INTERVALO_DE_CONFERIR_MS);
    window.addEventListener("focus", conferirAgora);
    document.addEventListener("visibilitychange", conferirAgora);
    return () => {
      vivo = false;
      window.clearInterval(relogio);
      window.removeEventListener("focus", conferirAgora);
      document.removeEventListener("visibilitychange", conferirAgora);
    };
  }, [idLogado]);

  function definirLojaAtual(lojaId: string) {
    const loja = lojasDisponiveis.find((l) => l.id === lojaId);
    if (!loja) return;
    setLojaAtual(loja);
    window.localStorage.setItem(CHAVE_LOJA_ATIVA, loja.id);
  }

  async function login(usuario: string, senha: string) {
    await entrar(usuario, senha);
  }

  async function logout() {
    await sair();
  }

  // Erro sobe pra tela mostrar, e este aparelho continua logado.
  async function sairDeTodos() {
    saindoDeTodos.current = true;
    try {
      await sairDeTodosOsAparelhos();
      await processar.current(null);
    } finally {
      saindoDeTodos.current = false;
    }
  }

  // Recarrega só o perfil do operador logado — usado depois de confirmar a
  // troca de senha obrigatória, pra `deve_trocar_senha` sair de `true` sem
  // precisar deslogar e logar de novo.
  async function recarregarOperador() {
    // Durante uma carga inteira não há o que recarregar: ela já traz o perfil.
    if (!session || idCarregado.current !== session.user.id) return;
    // Descarta a atualização por trás que começou antes e traria o perfil velho.
    const minha = ++ultimaBusca.current;
    const perfil = await buscarOperadorAtual(session.user.id);
    if (minha === ultimaBusca.current) setOperador(perfil);
  }

  return (
    <AuthContext.Provider
      value={{
        carregando,
        session,
        operador,
        perfilFalhou,
        tentarCarregarPerfil: () => void processar.current(session),
        lojaAtual,
        lojasDisponiveis,
        definirLojaAtual,
        login,
        logout,
        sairDeTodos,
        sessaoEncerrada,
        recarregarOperador,
      }}
    >
      <PodeGravarContext.Provider value={!ehSoConsulta(operador)}>{children}</PodeGravarContext.Provider>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const contexto = useContext(AuthContext);
  if (!contexto) {
    throw new Error("useAuth precisa ser usado dentro de um AuthProvider");
  }
  return contexto;
}

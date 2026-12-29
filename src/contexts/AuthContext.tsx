import type { Session } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { buscarOperadorAtual, entrar, sair } from "@/lib/auth";
import { modoDemonstracao } from "@/lib/conexao";
import { ehErroDeRede } from "@/lib/errors";
import { recarregarJanela } from "@/lib/janela";
import { listarLojasDoOperador } from "@/lib/lojas";
import { sairDeTodosOsAparelhos } from "@/lib/operadores";
import { sessaoFoiEncerrada } from "@/lib/sessaoEncerrada";
import {
  haviaSessaoAoAbrir,
  isSupabaseConfigured,
  sairDesteCelular,
  servidorResponde,
  sessaoSalva,
  supabase,
} from "@/lib/supabase";
import type { Loja } from "@/types/loja";
import { PodeGravarContext } from "@/hooks/usePodeGravar";
import { ehSoConsulta } from "@/types/operador";
import type { Operador } from "@/types/operador";

const CHAVE_LOJA_ATIVA = "sakura_loja_ativa_id";
// De quanto em quanto tempo conferir se este aparelho foi derrubado (#1400).
const INTERVALO_DE_CONFERIR_MS = 60_000;
// No celular cada toque confere, no máximo uma vez a cada 2 s (#1336).
const INTERVALO_ENTRE_TOQUES_MS = 2_000;
// O app de celular guarda a sessão (`SESSAO_FICA_SALVA`, em lib/supabase.ts).
const NO_CELULAR = import.meta.env.MODE === "celular";

/** Por que este aparelho voltou pra entrada sem a pessoa pedir. */
export type MotivoDaSaida = "encerrada" | "senha_redefinida" | "inativado";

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
  tentarCarregarPerfil: () => Promise<void>;
  /** Celular: há sessão guardada, mas sem internet não deu pra abrir (#1336). */
  semRede: boolean;
  lojaAtual: Loja | null;
  lojasDisponiveis: Loja[];
  definirLojaAtual: (lojaId: string) => void;
  login: (usuario: string, senha: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Derruba o login deste operador em todo aparelho, este incluído (#1400). */
  sairDeTodos: () => Promise<void>;
  /** Este aparelho caiu por saída de todos ou senha trocada noutro (#1400). */
  sessaoEncerrada: boolean;
  /** O motivo da queda, pra frase da tela de entrada do celular (#1336). */
  motivoDaSaida: MotivoDaSaida | null;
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
  const [motivoDaSaida, setMotivoDaSaida] = useState<MotivoDaSaida | null>(null);
  const [semRede, setSemRede] = useState(false);
  // A saída já tem dono (a pessoa pediu, ou a queda já tem motivo).
  const saindo = useRef(false);
  // Saiu antes de a abertura terminar: a resposta atrasada não vira "queda".
  const pediuPraSair = useRef(false);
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
      if (novaSessao) setMotivoDaSaida(null);
      setPerfilFalhou(false);
      setSemRede(false);
      if (!novaSessao) {
        // Sem internet, a sessão vencida não se renova, mas continua guardada.
        if (NO_CELULAR && sessaoSalva()) setSemRede(true);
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
        if (NO_CELULAR && perfil?.ativo === false) {
          await derrubar.current("inativado");
          return;
        }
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
          setSemRede(NO_CELULAR && ehErroDeRede(err));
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
      if (!ativo) return;
      processarSessao(data.session);
      // Abriu com sessão guardada e o servidor recusou: a pessoa precisa saber.
      if (NO_CELULAR && !data.session && haviaSessaoAoAbrir && !sessaoSalva() && !pediuPraSair.current) {
        setMotivoDaSaida((atual) => atual ?? "encerrada");
      }
    });

    const { data: assinatura } = supabase.auth.onAuthStateChange(
      (evento, novaSessao) => {
        processarSessao(novaSessao);
        // Ninguém pediu pra sair: o servidor recusou renovar a sessão.
        if (NO_CELULAR && evento === "SIGNED_OUT" && !saindo.current) {
          setMotivoDaSaida((atual) => atual ?? "encerrada");
        }
      },
    );

    return () => {
      ativo = false;
      assinatura.subscription.unsubscribe();
    };
  }, []);

  // Leva este aparelho pra entrada, com o motivo.
  const derrubar = useRef(async (motivo: MotivoDaSaida) => {
    if (saindo.current) return;
    saindo.current = true;
    try {
      // "local": o crachá daqui já não vale, e os outros não são com a gente.
      if (NO_CELULAR) await sairDesteCelular();
      else await supabase.auth.signOut({ scope: "local" });
    } catch (err) {
      console.error("Sessão encerrada: não consegui apagar o login:", err);
    }
    // Mesmo que o signOut falhe, a pessoa vai pra tela de entrada.
    await processar.current(null);
    setMotivoDaSaida(motivo);
    saindo.current = false;
  });

  // O aparelho derrubado (#1400): confere ao voltar pra janela e a cada minuto.
  // Preso ao usuário logado: deslogado não consulta, e a resposta atrasada de um
  // login anterior é jogada fora (`vivo`).
  const idLogado = session?.user.id;
  useEffect(() => {
    if (!isSupabaseConfigured || modoDemonstracao() || !idLogado) return;
    let vivo = true;
    let conferindo = false;
    let tocouNoMeio = false;
    let ultimoToque = 0;
    let esperaDoToque: number | undefined;
    const caiu = async () => (await sessaoFoiEncerrada()) && vivo;

    async function porQueCaiu(id: string): Promise<MotivoDaSaida | null> {
      // Duas vezes antes de derrubar: o crachá pode ter sido renovado no meio.
      const encerrada = (await caiu()) && (await caiu());
      // No PC, o desativado para na tela do `PerfilNaoCarregou`.
      if (!NO_CELULAR) return encerrada ? "encerrada" : null;
      // A própria linha continua legível pra quem caiu. Rede fora não derruba.
      const perfil = await buscarOperadorAtual(id).catch(() => null);
      if (perfil?.ativo === false) return "inativado";
      if (!encerrada) return null;
      return perfil?.deve_trocar_senha ? "senha_redefinida" : "encerrada";
    }

    async function conferir(id: string) {
      if (conferindo || document.visibilityState === "hidden") return;
      conferindo = true;
      try {
        // Saiu noutra aba do navegador: aqui também, sem inventar motivo.
        if (NO_CELULAR && !sessaoSalva() && !(await supabase.auth.getSession()).data.session) {
          if (vivo && !saindo.current) await processar.current(null);
          return;
        }
        const motivo = await porQueCaiu(id);
        if (motivo && vivo && !saindo.current) await derrubar.current(motivo);
      } finally {
        conferindo = false;
        if (tocouNoMeio && vivo) {
          tocouNoMeio = false;
          void conferir(id);
        }
      }
    }

    const conferirAgora = () => void conferir(idLogado);
    // Um toque nunca fica sem conferência: espera a vez, em vez de ser pulado.
    const aoTocar = () => {
      if (conferindo) tocouNoMeio = true;
      if (conferindo || esperaDoToque !== undefined) return;
      esperaDoToque = window.setTimeout(() => {
        esperaDoToque = undefined;
        ultimoToque = Date.now();
        conferirAgora();
      }, Math.max(0, ultimoToque + INTERVALO_ENTRE_TOQUES_MS - Date.now()));
    };
    if (NO_CELULAR) {
      // Ao abrir também: a sessão guardada pode ter caído com o app fechado.
      conferirAgora();
      document.addEventListener("click", aoTocar, true);
    }
    const relogio = window.setInterval(conferirAgora, INTERVALO_DE_CONFERIR_MS);
    window.addEventListener("focus", conferirAgora);
    document.addEventListener("visibilitychange", conferirAgora);
    return () => {
      vivo = false;
      window.clearInterval(relogio);
      window.clearTimeout(esperaDoToque);
      document.removeEventListener("click", aoTocar, true);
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
    saindo.current = true;
    pediuPraSair.current = true;
    try {
      await sair();
      // O `sairDesteCelular` não passa pelo aviso da biblioteca.
      if (NO_CELULAR) await processar.current(null);
    } finally {
      saindo.current = false;
    }
  }

  // O "Tentar de novo". No PC, busca o perfil outra vez.
  async function tentarCarregarPerfil() {
    if (!NO_CELULAR) return processar.current(session);
    const { data } = await supabase.auth.getSession();
    if (data.session || !sessaoSalva()) return processar.current(data.session);
    // Depois de falhar, a biblioteca passa 1 minuto sem tentar renovar. Abrir a
    // página de novo tenta na hora, e só com o servidor de volta: sem internet,
    // recarregar trocaria o app pela página de erro do navegador.
    if (await servidorResponde()) recarregarJanela();
  }

  // Erro sobe pra tela mostrar, e este aparelho continua logado.
  async function sairDeTodos() {
    saindo.current = true;
    try {
      await sairDeTodosOsAparelhos();
      await processar.current(null);
    } finally {
      saindo.current = false;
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
        tentarCarregarPerfil,
        semRede,
        lojaAtual,
        lojasDisponiveis,
        definirLojaAtual,
        login,
        logout,
        sairDeTodos,
        sessaoEncerrada: motivoDaSaida !== null,
        motivoDaSaida,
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

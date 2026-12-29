import { Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Aviso } from "@/components/Aviso";
import { Botao } from "@/components/Botao";
import { Logo } from "@/components/Logo";
import { useAuth, type MotivoDaSaida } from "@/contexts/AuthContext";
import { mensagemDeErro } from "@/lib/errors";
import { TelaDeEntrada } from "@/pages/login/TelaDeEntrada";

/** Cada motivo com a sua frase. O do aparelho desligado chega com a #1334. */
const FRASE_DO_MOTIVO: Record<MotivoDaSaida, string> = {
  encerrada: "Sua sessão foi encerrada (senha trocada ou saída de todos os aparelhos). Entre de novo. Se você recebeu uma senha nova, use ela.",
  senha_redefinida: "Sua senha foi redefinida. Entre com a senha nova que você recebeu.",
  inativado: "Seu usuário está desativado. Fale com o dono da loja.",
};

function fraseDoErro(erro: unknown): string {
  const codigo = (erro as { code?: unknown } | null)?.code;
  if (codigo === "invalid_credentials") return "Usuário ou senha errados. Confira e tente de novo.";
  if (codigo === "over_request_rate_limit") return "Muitas tentativas seguidas. Espere um pouco e tente de novo.";
  return mensagemDeErro(erro);
}

/** A entrada do app de celular (#1336): a senha uma vez só, e o app fica aberto. */
export function Entrar({ onConfigurarConexao }: { onConfigurarConexao: () => void }) {
  const { login, motivoDaSaida } = useAuth();
  const navigate = useNavigate();
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrando, setMostrando] = useState(false);
  const [esqueceu, setEsqueceu] = useState(false);
  const [entrando, setEntrando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const Olho = mostrando ? EyeOff : Eye;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEntrando(true);
    try {
      await login(usuario, senha);
      // Entrar = Início, e não a última tela de quem usou antes (#1191).
      navigate("/", { replace: true });
    } catch (err) {
      console.error("Erro ao entrar:", err);
      setErro(fraseDoErro(err));
    } finally {
      setEntrando(false);
    }
  }

  return (
    <TelaDeEntrada>
      <div className="sakura-vidro w-full max-w-[26rem] p-6">
        <Logo className="mb-6" />
        <h1 className="mb-6 text-center font-titulo text-botao-grande font-semibold text-texto">
          Entre com seu usuário e senha
        </h1>

        <form onSubmit={(e) => void enviar(e)} className="space-y-4">
          {motivoDaSaida && !erro && (
            <Aviso tipo="info" role="status">
              {FRASE_DO_MOTIVO[motivoDaSaida]}
            </Aviso>
          )}
          {erro && (
            <p role="alert" className="rounded-xl bg-perigo/15 px-4 py-2 text-corpo text-perigo">
              {erro}
            </p>
          )}

          <label className="sakura-rotulo">
            Usuário
            <input
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              className="sakura-campo min-h-11"
            />
          </label>

          <div>
            <label htmlFor="senha-do-celular" className="sakura-rotulo">
              Senha
            </label>
            <div className="relative">
              <input
                id="senha-do-celular"
                type={mostrando ? "text" : "password"}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                className="sakura-campo min-h-11 pr-12!"
              />
              <button
                type="button"
                aria-label={mostrando ? "Ocultar a senha" : "Mostrar a senha"}
                onClick={() => setMostrando(!mostrando)}
                className="absolute inset-y-0 right-0 grid w-11 place-items-center text-texto-2"
              >
                <Olho aria-hidden className="size-5" />
              </button>
            </div>
          </div>

          <Botao type="submit" variante="principal" tamanho="grande" ocupado={entrando} className="w-full">
            {entrando ? "Entrando..." : "Entrar"}
          </Botao>
        </form>

        <button
          type="button"
          aria-expanded={esqueceu}
          onClick={() => setEsqueceu(!esqueceu)}
          className="mx-auto mt-4 block min-h-11 px-3 text-rotulo text-texto-2 underline underline-offset-4"
        >
          Esqueci a senha
        </button>
        {esqueceu && (
          <p className="text-center text-rotulo text-texto-2">
            Quem redefine a senha é o dono da loja, no programa do computador, em Configurações → Operadores. Ele te
            passa uma senha nova, e o app pede pra você trocar ao entrar.
          </p>
        )}
        <button
          type="button"
          onClick={onConfigurarConexao}
          className="mx-auto block min-h-11 px-3 text-rotulo text-texto-2 underline underline-offset-4"
        >
          Configurar a conexão
        </button>
      </div>
    </TelaDeEntrada>
  );
}

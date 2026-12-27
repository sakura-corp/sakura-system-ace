import { useState } from "react";
import { Botao } from "@/components/Botao";
import { useAuth } from "@/contexts/AuthContext";
import { mensagemDeErro } from "@/lib/errors";

/** Quem está usando e o "Sair". Os Ajustes completos são a #1340. */
export function Conta() {
  const { operador, logout } = useAuth();
  const [saindo, setSaindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function sair() {
    setErro(null);
    setSaindo(true);
    try {
      await logout();
    } catch (err) {
      console.error("Erro ao sair:", err);
      setErro(mensagemDeErro(err));
      setSaindo(false);
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-titulo font-semibold text-texto">Sua conta</h1>
      <div className="sakura-card p-4">
        <p className="break-words text-corpo font-medium text-texto">{operador?.nome}</p>
        <p className="break-words text-rotulo text-texto-2">{operador?.usuario}</p>
      </div>
      {erro && (
        <p role="alert" className="rounded-xl bg-perigo/15 px-4 py-2 text-corpo text-perigo">
          {erro}
        </p>
      )}
      <Botao tamanho="grande" ocupado={saindo} onClick={() => void sair()} className="w-full">
        {saindo ? "Saindo..." : "Sair"}
      </Botao>
    </div>
  );
}

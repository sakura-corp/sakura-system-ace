import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { mensagemDeErro } from "@/lib/errors";
import type { Operador } from "@/types/operador";
import { AvisoDeErro } from "./Aviso";
import { Botao } from "./Botao";
import { useConfirmar } from "./JanelaDeConfirmar";
import { Modal } from "./Modal";

/**
 * A conta de quem está logado (#1400), aberta pelo nome no pé do menu:
 * Configurações é só do administrador, e sair dos próprios aparelhos é de
 * qualquer operador.
 */
export function MinhaConta({
  operador,
  onFechar,
}: {
  operador: Pick<Operador, "nome" | "usuario">;
  onFechar: () => void;
}) {
  const { sairDeTodos } = useAuth();
  const { confirmar, janela } = useConfirmar();
  const [saindo, setSaindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function pedirPraSair() {
    const sim = await confirmar({
      acao: "Sair de todos os aparelhos",
      explicacao: "Todos os aparelhos, inclusive este, vão pedir a senha de novo.",
      botao: "Sair de todos",
    });
    if (!sim) return;
    setErro(null);
    setSaindo(true);
    try {
      // Deu certo: a tela de entrada toma o lugar do programa inteiro.
      await sairDeTodos();
    } catch (err) {
      console.error("Erro ao sair de todos os aparelhos:", err);
      setErro(mensagemDeErro(err));
      setSaindo(false);
    }
  }

  return (
    <>
      {/* Saindo, a janela não fecha: o erro não teria onde aparecer. */}
      <Modal titulo="Minha conta" onFechar={saindo ? () => {} : onFechar}>
        <div className="space-y-4 text-corpo text-texto-2">
          <p>
            <span className="block font-semibold text-texto">{operador.nome}</span>@{operador.usuario}
          </p>
          {erro && <AvisoDeErro>{erro}</AvisoDeErro>}
          <p>
            Entrou num computador que não é seu, ou acha que alguém sabe a sua senha? Saia de todos e
            entre de novo só onde precisar.
          </p>
          <Botao variante="perigo" ocupado={saindo} onClick={() => void pedirPraSair()}>
            {saindo ? "Saindo…" : "Sair de todos os aparelhos"}
          </Botao>
        </div>
      </Modal>
      {janela}
    </>
  );
}

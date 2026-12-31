import { WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Botao } from "@/components/Botao";
import { useAuth } from "@/contexts/AuthContext";
import { useConexao } from "@/hooks/useConexao";
import { TelaDeEntrada } from "@/pages/login/TelaDeEntrada";

/**
 * Celular com a sessão guardada e sem internet (#1336): a pessoa continua
 * dentro, então nada de pedir a senha. Quando a conexão volta, abre sozinho.
 */
export function SemConexao() {
  const { tentarCarregarPerfil, logout } = useAuth();
  const { semConexao } = useConexao();
  const [ocupado, setOcupado] = useState<"tentando" | "saindo" | null>(null);
  const estavaSem = useRef(semConexao);

  async function fazer(oQue: "tentando" | "saindo", acao: () => Promise<void>) {
    setOcupado(oQue);
    try {
      await acao();
    } catch (err) {
      console.error("Sem conexão:", err);
    } finally {
      setOcupado(null);
    }
  }

  useEffect(() => {
    const voltou = estavaSem.current && !semConexao;
    estavaSem.current = semConexao;
    if (voltou) tentarCarregarPerfil().catch((err: unknown) => console.error("Sem conexão:", err));
    // Só a volta da rede dispara; a função muda a cada desenho da tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semConexao]);

  return (
    <TelaDeEntrada>
      <div className="sakura-vidro w-full max-w-[26rem] p-6 text-center">
        <WifiOff aria-hidden className="mx-auto mb-4 size-10 text-texto-2" />
        <div role="status">
          <h1 className="font-titulo text-botao-grande font-semibold text-texto">Sem conexão</h1>
          <p className="mt-2 text-corpo text-texto-2">
            Confira a internet deste celular. Você continua dentro: quando a conexão voltar, o app abre sem pedir a
            senha.
          </p>
        </div>
        <Botao
          variante="principal"
          tamanho="grande"
          grava={false}
          ocupado={ocupado === "tentando"}
          disabled={ocupado !== null}
          onClick={() => void fazer("tentando", tentarCarregarPerfil)}
          className="mt-6 w-full"
        >
          {ocupado === "tentando" ? "Tentando..." : "Tentar de novo"}
        </Botao>
        <Botao
          variante="fantasma"
          tamanho="grande"
          grava={false}
          disabled={ocupado === "saindo"}
          onClick={() => void fazer("saindo", logout)}
          className="mt-2 w-full"
        >
          {ocupado === "saindo" ? "Saindo..." : "Sair deste celular"}
        </Botao>
      </div>
    </TelaDeEntrada>
  );
}

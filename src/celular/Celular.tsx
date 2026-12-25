import { useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Botao } from "@/components/Botao";
import { Logo } from "@/components/Logo";
import { PerfilNaoCarregou } from "@/components/PerfilNaoCarregou";
import { NenhumModuloLiberado } from "@/components/PermissaoRoute";
import { useAuth } from "@/contexts/AuthContext";
import { conexaoConfigurada } from "@/lib/conexao";
import { LoginPage } from "@/pages/login/LoginPage";
import { TelaDeEntrada } from "@/pages/login/TelaDeEntrada";
import { TrocarSenhaPage } from "@/pages/login/TrocarSenhaPage";
import { Casca } from "./Casca";
import { Conta } from "./Conta";
import { lugaresDoOperador, type Lugar } from "./lugares";

/**
 * De qual oficina este celular é. Sem `aoVoltar`, de nenhuma ainda; com ele, a
 * pessoa veio do "Configurar a conexão" do login. Ligar e trocar é a #1334.
 */
function Oficina({ aoVoltar }: { aoVoltar?: () => void }) {
  return (
    <TelaDeEntrada>
      <div className="sakura-vidro w-full max-w-[26rem] p-8 text-center">
        <Logo className="mb-6" />
        <h1 className="font-titulo text-botao-grande font-semibold text-texto">
          {aoVoltar ? "Este celular já está ligado a uma oficina" : "Este celular ainda não está ligado à oficina"}
        </h1>
        <p className="mt-2 text-corpo text-texto-2">{aoVoltar ? "Se não for a sua, fale com quem administra a loja." : "Fale com quem administra a loja."}</p>
        {aoVoltar && (
          <Botao tamanho="grande" onClick={aoVoltar} className="mt-6 w-full">
            Voltar
          </Botao>
        )}
      </div>
    </TelaDeEntrada>
  );
}

/** Guarda o lugar de cada tela da onda 2; cada issue troca a sua. */
function EmConstrucao({ lugar }: { lugar: Lugar }) {
  return (
    <>
      <h1 className="text-titulo font-semibold text-texto">{lugar.titulo}</h1>
      <p className="mt-2 text-corpo text-texto-2">Esta tela ainda está sendo feita. Por enquanto, use o programa do computador.</p>
    </>
  );
}

/** O app de celular: decide o que aparece, na mesma ordem do `App.tsx` do PC. */
export function Celular() {
  const { carregando, session, operador, lojaAtual } = useAuth();
  const [vendoConexao, setVendoConexao] = useState(false);

  if (!conexaoConfigurada()) return <Oficina />;
  if (carregando) {
    return (
      <div className="sakura-shell-bg grid h-dvh place-items-center">
        <p className="text-corpo text-texto-2">Carregando...</p>
      </div>
    );
  }
  if (!session) {
    return vendoConexao ? (
      <Oficina aoVoltar={() => setVendoConexao(false)} />
    ) : (
      <LoginPage onConfigurarConexao={() => setVendoConexao(true)} />
    );
  }
  if (!operador) return <PerfilNaoCarregou />;
  if (operador.deve_trocar_senha) return <TrocarSenhaPage />;

  const lugares = lugaresDoOperador(operador);
  return (
    <Casca loja={lojaAtual?.nome ?? "Sakura System"} lugares={lugares}>
      <Routes>
        {lugares.map((lugar) => (
          <Route key={lugar.rota} path={lugar.rota} element={<EmConstrucao lugar={lugar} />} />
        ))}
        {lugares.length === 0 && <Route path="/" element={<NenhumModuloLiberado />} />}
        <Route path="/conta" element={<Conta />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Casca>
  );
}

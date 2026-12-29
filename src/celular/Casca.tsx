import { useRef, type ReactNode } from "react";
import { matchPath, NavLink, useLocation } from "react-router-dom";
import { CircleUserRound } from "lucide-react";
import type { Lugar } from "./lugares";
import { useEntradaDaTela } from "./navegacao";

interface CascaProps {
  loja: string;
  lugares: Lugar[];
  children: ReactNode;
}

const LUGAR_BASE =
  "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-meta font-medium";
const LUGAR_ATIVO = "text-acao-clara";
const LUGAR_PARADO = "text-texto-2";

/**
 * A casca do app de celular: topo, miolo que rola e barra de baixo. Só o miolo
 * rola, então o fim de uma lista nunca fica escondido atrás da barra. `dvh`, e
 * não `h-screen`: no Chrome do Android a barra de endereço entra e sai.
 *
 * O `data-tela` é quem ganha a entrada (`movimento.css`). O `key` na rota faz a
 * tela nascer de novo a cada troca, senão a animação não recomeça.
 */
export function Casca({ loja, lugares, children }: CascaProps) {
  const { pathname } = useLocation();
  const tela = useRef<HTMLDivElement>(null);
  useEntradaDaTela(tela);
  const aberto = lugares.findIndex(({ rota }) => matchPath({ path: rota, end: rota === "/" }, pathname));

  return (
    <div className="sakura-shell-bg flex h-dvh flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <header className="flex flex-none items-center gap-3 border-b border-linha bg-painel pb-2 pl-4 pr-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <img src={`${import.meta.env.BASE_URL}sakura-icon.svg`} alt="" className="h-8 w-8 flex-none" />
        <p className="min-w-0 flex-1 truncate font-titulo text-botao-grande font-semibold text-texto">{loja}</p>
        <NavLink
          to="/conta"
          aria-label="Sua conta"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-texto-2"
        >
          <CircleUserRound aria-hidden className="h-6 w-6" />
        </NavLink>
      </header>

      <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-4">
        <div key={pathname} ref={tela} data-tela className="contents">
          {children}
        </div>
      </main>

      {lugares.length > 0 && (
        <nav
          aria-label="Lugares do app"
          className="relative flex flex-none border-t border-linha bg-painel pb-[env(safe-area-inset-bottom)]"
        >
          <span
            aria-hidden="true"
            data-indicador
            className="absolute left-0 top-0 h-0.5 bg-acao-clara"
            style={{
              width: `${100 / lugares.length}%`,
              transform: `translateX(${Math.max(0, aberto) * 100}%)`,
              opacity: aberto < 0 ? 0 : 1,
            }}
          />
          {lugares.map(({ rota, rotulo, icone: Icone }) => (
            <NavLink
              key={rota}
              to={rota}
              end={rota === "/"}
              className={({ isActive }) => `${LUGAR_BASE} ${isActive ? LUGAR_ATIVO : LUGAR_PARADO}`}
            >
              <Icone aria-hidden className="h-6 w-6" />
              {rotulo}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}

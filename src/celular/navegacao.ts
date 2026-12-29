import { useLayoutEffect, useRef, type RefObject } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import "./movimento.css";

// Trocar de tela com movimento (#1333). O desenho mora no `movimento.css`; aqui
// fica só o que o CSS não sabe: pra que lado a tela entra e de onde a placa sai.
// "Reduzir movimento" é todo do CSS: sem animação, nada daqui aparece.

export type Sentido = "lado" | "entrar" | "voltar";

/** Os lugares da barra são o nível 1; o que se abre de dentro deles vem depois. */
const nivel = (rota: string) => Math.max(1, rota.split("/").filter(Boolean).length);

/** `pop`: a pessoa voltou pelo histórico (o voltar do Android). */
export function sentidoDa(de: string, para: string, pop: boolean): Sentido {
  if (nivel(para) > nivel(de)) return "entrar";
  if (nivel(para) < nivel(de) && (pop || de.startsWith(`${para}/`))) return "voltar";
  return "lado";
}

/**
 * Põe na página algo que só existe enquanto se mexe (a folha descendo, a placa
 * no caminho) e tira no fim. Ninguém toca nele, nem o leitor de tela o lê. Sem
 * animação, ou só com alguma em laço (que nunca acaba), sai na mesma hora.
 * `aoAcabar` roda sempre.
 */
export function enquantoSeMexe(elemento: HTMLElement, aoAcabar?: () => void) {
  elemento.setAttribute("inert", "");
  elemento.setAttribute("aria-hidden", "true");
  document.body.append(elemento);
  const acabar = () => {
    elemento.remove();
    aoAcabar?.();
  };
  const animacoes = (elemento.getAnimations?.({ subtree: true }) ?? []).filter(
    (a) => a.effect?.getComputedTiming().endTime !== Infinity,
  );
  if (animacoes.length === 0) return acabar();
  void Promise.allSettled(animacoes.map((a) => a.finished)).then(acabar);
}

/** Onde estava a placa da OS quando a pessoa tocou. */
let partida: { os: string; caixa: DOMRect } | null = null;

const placas = (raiz: ParentNode) => [...raiz.querySelectorAll<HTMLElement>("main [data-viaja]")];

/** Placa meio escondida pela barra passaria voando por cima dela: essa não viaja. */
function inteiraNaTela(placa: HTMLElement) {
  const caixa = placa.getBoundingClientRect();
  const miolo = placa.closest("main")!.getBoundingClientRect();
  return caixa.height > 0 && caixa.top >= miolo.top && caixa.bottom <= miolo.bottom;
}

function guardarPartida(origem: ParentNode) {
  const placa = placas(origem).find(inteiraNaTela);
  partida = placa ? { os: placa.dataset.viaja!, caixa: placa.getBoundingClientRect() } : null;
}

// O voltar do Android não passa pelo `voltar`. Aqui fora, e não num efeito, pra
// ouvir ANTES do roteador: quando ele ouve, a tela antiga já saiu da página.
window.addEventListener("popstate", () => guardarPartida(document));

/**
 * A mesma OS está na tela nova? Uma cópia da placa sai de onde estava e vai até
 * lá, por cima da tela que entra; a de verdade aparece quando ela chega.
 *
 * Não usa View Transitions: ela congela a tela enquanto troca, e num celular de
 * entrada isso custa de 1 a 3 quadros. Assim também não há nome pra repetir.
 */
function viajar() {
  // Troca rápida: a cópia da troca anterior ainda no caminho não fica por cima desta.
  document.querySelector("[data-placa-no-caminho]")?.remove();
  const saida = partida;
  partida = null;
  const chegada = saida && placas(document).find((p) => p.dataset.viaja === saida.os && inteiraNaTela(p));
  if (!chegada) return;
  const { left, top, width } = chegada.getBoundingClientRect();
  const copia = chegada.cloneNode(true) as HTMLElement;
  copia.removeAttribute("data-viaja");
  copia.dataset.placaNoCaminho = "";
  copia.style.cssText = `left:${left}px;top:${top}px;width:${width}px`;
  copia.style.setProperty("--de-x", `${saida.caixa.left - left}px`);
  copia.style.setProperty("--de-y", `${saida.caixa.top - top}px`);
  chegada.dataset.esperandoACopia = "";
  enquantoSeMexe(copia, () => delete chegada.dataset.esperandoACopia);
}

/** Abrir e fechar um detalhe com a placa viajando do cartão pro topo, e de volta. */
export function useNavegar() {
  const navigate = useNavigate();
  const { key } = useLocation();
  return {
    /** `origem`: o cartão tocado (`e.currentTarget`), de onde a placa sai. */
    irPara(rota: string, origem: ParentNode) {
      guardarPartida(origem);
      void navigate(rota);
    },
    /** Volta pra tela de antes; quem abriu o app já no detalhe cai em `rotaPai`. */
    voltar(rotaPai: string) {
      guardarPartida(document);
      void (key === "default" ? navigate(rotaPai, { replace: true }) : navigate(-1));
    },
  };
}

/** Quanto tempo a tela conta como "entrando": o último bloco da cascata acaba em 0,78 s. */
const ENTRANDO_MS = 800;

/**
 * Diz ao CSS, na tela que acabou de trocar, de que lado ela entra
 * (`data-entrando`). Some depois: um bloco que aparece mais tarde (o fim do
 * "Carregando") não repete a entrada. Direto no elemento, sem redesenhar.
 */
export function useEntradaDaTela(tela: RefObject<HTMLElement | null>) {
  const { pathname } = useLocation();
  const popRef = useRef(false);
  popRef.current = useNavigationType() === "POP";
  const rotas = useRef({ de: pathname, para: pathname });

  useLayoutEffect(() => {
    if (rotas.current.para !== pathname) rotas.current = { de: rotas.current.para, para: pathname };
    const elemento = tela.current;
    if (!elemento) return;
    const sentido = sentidoDa(rotas.current.de, pathname, popRef.current);
    if (sentido === "lado") partida = null;
    viajar(); // antes do `data-entrando`: mede a placa já no lugar dela
    elemento.dataset.entrando = sentido;
    const relogio = setTimeout(() => delete elemento.dataset.entrando, ENTRANDO_MS);
    return () => clearTimeout(relogio);
  }, [pathname, tela]);
}

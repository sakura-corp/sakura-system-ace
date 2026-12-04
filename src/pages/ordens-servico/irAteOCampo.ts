import type { Ocorrencia } from "@/schemas/conferencia";

/**
 * O "ir até o item" da lista de conferências (#1107): rola até o campo da
 * ocorrência, põe o cursor nele e destaca de leve por 2 s.
 *
 * Procura dentro da OS (`raiz`), pelo que a tela já marca:
 * - a km: o campo `km_entrada`;
 * - o veículo: o campo de escolher o veículo;
 * - um item gravado: a linha `[data-item-id]`. No preço, se ela tem
 *   "Editar", abre a edição e põe o cursor no preço; sem "Editar" (OS com
 *   nota, por exemplo), ou noutro campo, o foco fica na linha.
 *
 * Chamar depois de a janela fechar: o Modal devolve o foco a quem o abriu ao
 * fechar, e isso desfaria o foco daqui (por isso o `setTimeout` em quem chama).
 */
export const DESTAQUE_MS = 2000;
const CLASSES_DO_DESTAQUE = ["ring-2", "ring-acao", "ring-offset-2", "rounded-lg"];

export function irAteOCampo(raiz: HTMLElement | null, oc: Ocorrencia): void {
  if (!raiz) return;
  // O preço de um item gravado só aparece com a linha em edição: abre a
  // edição e procura de novo depois de a tela redesenhar (só abre: nada é
  // salvo sozinho).
  if (oc.itemId && oc.campo === "itens.preco_unitario") {
    const editar = botaoEditar(caixaDa(raiz.querySelector<HTMLElement>(seletorDoItem(oc.itemId))));
    if (editar) {
      editar.click();
      setTimeout(() => focar(raiz, oc), 0);
      return;
    }
  }
  focar(raiz, oc);
}

function focar(raiz: HTMLElement, oc: Ocorrencia) {
  const alvo = acharAlvo(raiz, oc);
  if (!alvo) return;
  const { elemento, foco } = alvo;
  const semMovimento = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  elemento.scrollIntoView?.({ block: "center", behavior: semMovimento ? "auto" : "smooth" });
  foco.focus({ preventScroll: true });
  destacar(elemento);
}

function seletorDoItem(itemId: string): string {
  return `[data-item-id="${CSS.escape(itemId)}"]`;
}

function botaoEditar(linha: HTMLElement | null): HTMLButtonElement | undefined {
  return Array.from(linha?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
    (botao) => botao.textContent?.trim() === "Editar" && !botao.disabled,
  );
}

function acharAlvo(raiz: HTMLElement, oc: Ocorrencia): { elemento: HTMLElement; foco: HTMLElement } | null {
  if (oc.itemId) {
    const linha = caixaDa(raiz.querySelector<HTMLElement>(seletorDoItem(oc.itemId)));
    if (!linha) return null;
    const preco =
      oc.campo === "itens.preco_unitario"
        ? linha.querySelector<HTMLElement>('input[name="preco_unitario"]')
        : null;
    const foco =
      preco ??
      linha.querySelector<HTMLElement>("input, button:not([disabled]), select") ??
      tornarFocavel(linha);
    return { elemento: linha, foco };
  }
  if (oc.campo === "km_entrada") {
    const km = raiz.querySelector<HTMLElement>('input[name="km_entrada"]');
    return km ? { elemento: km, foco: km } : null;
  }
  if (oc.campo === "veiculo_id") {
    // O Combobox do veículo (DetalhesFields): o texto de quando está vazio.
    const veiculo = raiz.querySelector<HTMLElement>('input[placeholder="Sem veículo vinculado"]');
    return veiculo ? { elemento: veiculo, foco: veiculo } : null;
  }
  return null;
}

/** O invólucro `contents` não tem caixa (não rola nem mostra o destaque): vale o de dentro. */
function caixaDa(elemento: HTMLElement | null): HTMLElement | null {
  if (elemento?.classList.contains("contents")) return elemento.firstElementChild as HTMLElement | null;
  return elemento;
}

function tornarFocavel(elemento: HTMLElement): HTMLElement {
  if (!elemento.hasAttribute("tabindex")) elemento.setAttribute("tabindex", "-1");
  return elemento;
}

function destacar(elemento: HTMLElement) {
  elemento.classList.add(...CLASSES_DO_DESTAQUE);
  setTimeout(() => elemento.classList.remove(...CLASSES_DO_DESTAQUE), DESTAQUE_MS);
}

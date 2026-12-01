// A medição de largura que roda DENTRO da página, pelo Playwright
// (scripts/varredura-largura-telas.mjs).
//
// O defeito que ela procura (#425): conteúdo mais largo que a janela que
// fica escondido, sem barra pra rolar até ele. Na lista de OS em 1366, os
// botões "Faturar" e "Fechamento" ficavam fora da tela, e não havia como
// chegar neles.
//
// Três perguntas:
//
// 1. A área da tela (o <main>) passa do lado direito da janela? Aconteceu
//    porque, numa linha flex, um item sem `min-w-0` cresce até a largura do
//    filho mais largo em vez de ficar do tamanho da janela.
// 2. Alguma caixa tem conteúdo mais largo do que ela e CORTA o resto sem dar
//    jeito de rolar? Isso é `overflow: hidden` (o `overflow-hidden
//    sakura-card` em volta das tabelas era o caso clássico) ou rolagem com a
//    barra escondida (a AreaRolavel esconde a barra nativa, e a dela só
//    rola na vertical). Texto com reticências (`truncate`) é corte de
//    propósito e fica de fora. Num campo vazio, conta a dica (placeholder)
//    que não cabe.
// 3. Alguma janela (modal) passa do lado direito da janela? E o fundo
//    escurecido dela cobre a tela inteira? Ele é fixo, mas encolhe se
//    herdar margem (a de um space-y-*, que deixava uma faixa sem escurecer)
//    ou se algum ancestral prender elementos fixos (backdrop-filter,
//    transform, contain).
// 4. Só nas telas que pedem (`semRolar`): alguma caixa precisa rolar de lado?
//    A lista de OS tem que caber inteira em 1366, sem rolar (#425): a barra
//    de rolar de lado fica no pé da tabela, e com a lista comprida ninguém
//    chega nela.
// 6. Uma lista de escolha (Combobox) aberta aparece inteira? Ela abria presa
//    dentro do corpo da janela, que rola: só o pedaço que cabia aparecia, e
//    o resto ficava escondido atrás do rodapé (#1236, categorias do Caixa).

export const MEDIR_LARGURA = ({ semRolar = false } = {}) => {
  const larguraJanela = document.documentElement.clientWidth;
  const FOLGA = 2; // arredondamento de subpixel não é defeito
  const achados = [];

  function caminho(elemento) {
    const partes = [];
    let atual = elemento;
    for (let i = 0; atual && i < 3; i++) {
      const classes = (atual.getAttribute("class") ?? "")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4)
        .join(".");
      partes.unshift(atual.tagName.toLowerCase() + (classes ? "." + classes : ""));
      atual = atual.parentElement;
    }
    return partes.join(" > ");
  }

  function visivel(elemento) {
    return elemento.getClientRects().length > 0;
  }

  const main = document.querySelector("main");
  if (main) {
    const direita = Math.round(main.getBoundingClientRect().right);
    if (direita > larguraJanela + FOLGA) {
      achados.push({
        tipo: "a área da tela passa da janela",
        caminho: caminho(main),
        excesso: direita - larguraJanela,
      });
    }
  }

  for (const elemento of document.querySelectorAll("body *")) {
    if (!(elemento instanceof HTMLElement) || !visivel(elemento)) continue;
    const excesso = elemento.scrollWidth - elemento.clientWidth;
    if (excesso <= FOLGA || elemento.clientWidth <= 1) continue;

    const estilo = getComputedStyle(elemento);
    const corta = estilo.overflowX === "hidden" || estilo.overflowX === "clip";
    const rolaSemBarra =
      (estilo.overflowX === "auto" || estilo.overflowX === "scroll") &&
      estilo.scrollbarWidth === "none";
    const rolaComBarra =
      (estilo.overflowX === "auto" || estilo.overflowX === "scroll") && !rolaSemBarra;
    if (corta && estilo.textOverflow === "ellipsis") continue;
    // Só a caixa de uma TABELA conta aqui: uma lista de opções aberta
    // (overflow-y-auto, que o navegador também calcula como auto na
    // horizontal) ou um campo de texto comprido não são a tela rolando.
    const caixaDeTabela = elemento.querySelector(":scope > table") !== null;
    if (rolaComBarra && semRolar && caixaDeTabela) {
      achados.push({
        tipo: "precisa rolar de lado (esta tela tem que caber inteira)",
        caminho: caminho(elemento),
        excesso,
      });
      continue;
    }
    if (!corta && !rolaSemBarra) continue;
    // Campo de texto rola por dentro desde sempre: um nome comprido digitado
    // nele não é defeito. Defeito é a DICA (placeholder) não caber no campo
    // vazio — foi assim que o "Sem técnico definido" virava "Ser" no item da
    // OS em 1024.
    if (
      (elemento instanceof HTMLInputElement || elemento instanceof HTMLTextAreaElement) &&
      elemento.value !== ""
    ) {
      continue;
    }

    achados.push({
      tipo: corta ? "conteúdo cortado sem rolagem" : "rola de lado, mas sem barra",
      caminho: caminho(elemento),
      excesso,
    });
  }

  const alturaJanela = document.documentElement.clientHeight;
  for (const fundo of document.querySelectorAll(".sakura-modal-fundo")) {
    if (!visivel(fundo)) continue;
    const r = fundo.getBoundingClientRect();
    const cobre =
      r.left <= FOLGA &&
      r.top <= FOLGA &&
      r.right >= larguraJanela - FOLGA &&
      r.bottom >= alturaJanela - FOLGA;
    if (!cobre) {
      achados.push({
        tipo: "o fundo da janela (modal) não cobre a tela inteira",
        caminho: caminho(fundo),
        // Quantos pixels faltam, no lado em que falta mais.
        excesso: Math.round(
          Math.max(r.left, r.top, larguraJanela - r.right, alturaJanela - r.bottom),
        ),
      });
    }
  }

  for (const dialogo of document.querySelectorAll("[role='dialog'], .sakura-modal")) {
    if (!visivel(dialogo)) continue;
    const direita = Math.round(dialogo.getBoundingClientRect().right);
    if (direita > larguraJanela + FOLGA) {
      achados.push({
        tipo: "a janela (modal) passa da tela",
        caminho: caminho(dialogo),
        excesso: direita - larguraJanela,
      });
    }
  }

  // 5. O fundo de degradê que "vaza" na borda (#1084). O fundo começa a ser
  //    desenhado por DENTRO da borda (background-origin padding-box), mas
  //    pinta por baixo dela também, e o degradê se repete como azulejo: na
  //    faixa de 1 px da borda aparecia o pedaço da mancha do lado oposto
  //    (risquinha laranja em cima e à esquerda do cartão do lucro, vermelha
  //    embaixo). O fundo de marca e a capa ficam sempre com
  //    `background-origin: border-box` e sem repetir. Só essas duas classes:
  //    o degradê da coluna fixa das tabelas é outra coisa (um esfumado que
  //    pode repetir sem aparecer).
  for (const elemento of document.querySelectorAll(".sakura-capa-central, .sakura-fundo-marca")) {
    if (!(elemento instanceof HTMLElement) || !visivel(elemento)) continue;
    const estilo = getComputedStyle(elemento);
    const borda = Math.max(
      parseFloat(estilo.borderTopWidth) || 0,
      parseFloat(estilo.borderRightWidth) || 0,
      parseFloat(estilo.borderBottomWidth) || 0,
      parseFloat(estilo.borderLeftWidth) || 0,
    );
    // Uma camada por degradê: todas têm que começar na borda e não repetir.
    const origens = estilo.backgroundOrigin.split(",").map((valor) => valor.trim());
    const repeticoes = estilo.backgroundRepeat.split(",").map((valor) => valor.trim());
    const vaza =
      origens.some((valor) => valor !== "border-box") ||
      repeticoes.some((valor) => valor !== "no-repeat");
    if (vaza) {
      achados.push({
        tipo: "o fundo de degradê repete e vaza na borda (background-origin/repeat)",
        caminho: caminho(elemento),
        excesso: borda,
      });
    }
  }

  // 6. A lista aberta do Combobox aparece inteira (#1236). Pergunta ao
  //    navegador o que está desenhado em cima, no meio e embaixo da lista: se
  //    não é a própria lista, ela está cortada (ou coberta) ali. É a pergunta
  //    de quem olha a tela, e pega qualquer causa (overflow de um ancestral,
  //    rodapé por cima, lista passando da janela).
  //    E pergunta se ela está COLADA no campo: a lista inteira, mas 40 px longe
  //    dele, foi o que a revisão achou com a barra própria do Windows.
  for (const lista of document.querySelectorAll("[data-combobox-lista]")) {
    if (!(lista instanceof HTMLElement) || !visivel(lista)) continue;
    // Escondida de propósito: o campo dela rolou pra fora da área visível.
    if (getComputedStyle(lista).visibility === "hidden") continue;
    const r = lista.getBoundingClientRect();
    const campo = lista.previousElementSibling;
    if (campo instanceof HTMLElement) {
      const c = campo.getBoundingClientRect();
      const vao = r.top >= c.bottom ? r.top - c.bottom : c.top - r.bottom;
      const longe = Math.max(Math.abs(vao), Math.abs(r.left - c.left));
      if (longe > 8) {
        achados.push({
          tipo: "a lista de escolha aberta não está colada no campo",
          caminho: caminho(lista),
          excesso: Math.round(longe),
        });
      }
    }
    const x = r.left + Math.min(12, r.width / 2);
    const pontos = [r.top + 3, r.top + r.height / 2, r.bottom - 3];
    const escondidos = pontos.filter((y) => {
      if (y < 0 || y >= alturaJanela || x < 0 || x >= larguraJanela) return true;
      const emCima = document.elementFromPoint(x, y);
      return !emCima || !lista.contains(emCima);
    });
    if (escondidos.length > 0) {
      achados.push({
        tipo: "a lista de escolha aberta aparece cortada",
        caminho: caminho(lista),
        // Quantos dos três pontos (em cima, no meio, embaixo) não aparecem.
        excesso: escondidos.length,
      });
    }
  }

  return achados;
};

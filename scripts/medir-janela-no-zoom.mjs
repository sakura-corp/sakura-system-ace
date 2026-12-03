// A medição das JANELAS (modal) no zoom de 125% do Windows, que roda DENTRO da
// página, pelo Playwright (scripts/varredura-largura-telas.mjs, #1125).
//
// O defeito que ela procura: numa tela de 1366 x 768 com o zoom de 125% (o
// notebook comum), sobram 1093 x 614 pontos pro programa, e menos ainda
// tirando a barra de tarefas. A janela "Emitir NFC-e" ficava mais alta que
// isso e o botão principal ("Emitir sem identificar o cliente") só aparecia
// rolando dentro dela (visto no PR #1124). A peça `Modal` já tem um rodapé
// que não rola (`rodape`); o defeito é a janela que põe os botões no fim do
// corpo, que rola.
//
// Três perguntas, pra cada janela aberta:
//
// 1. A janela inteira cabe na altura da tela (nada passa de cima ou de baixo)?
// 2. Se tem rodapé (`data-modal-rodape`), ele está inteiro à vista?
// 3. Sem rodapé: algum botão do corpo está escondido embaixo da parte que
//    aparece, só dá pra chegar nele rolando? É o caso do "Emitir NFC-e".
//    Botão no meio do conteúdo que aparece sem rolar não conta: o defeito é
//    o botão que a pessoa não vê. Botão numa linha de lista ou tabela (`li`,
//    `tr`) também não: ali cada linha é a ação, e a lista rola.

export const MEDIR_JANELA_NO_ZOOM = () => {
  const alturaTela = document.documentElement.clientHeight;
  const FOLGA = 2; // arredondamento de subpixel não é defeito
  const achados = [];

  function visivel(elemento) {
    return elemento.getClientRects().length > 0;
  }

  function nome(elemento) {
    return (elemento.getAttribute("aria-label") || elemento.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60);
  }

  for (const dialogo of document.querySelectorAll("[role='dialog']")) {
    if (!visivel(dialogo)) continue;
    const titulo = nome(dialogo.querySelector("h2") ?? dialogo);
    const caixa = dialogo.getBoundingClientRect();

    const passouEmbaixo = Math.round(caixa.bottom - alturaTela);
    const passouEmCima = Math.round(-caixa.top);
    if (passouEmbaixo > FOLGA || passouEmCima > FOLGA) {
      achados.push({
        tipo: "janela mais alta que a tela",
        caminho: `janela "${titulo}"`,
        excesso: Math.max(passouEmbaixo, passouEmCima),
      });
    }

    // `:scope >`: só o rodapé e o corpo DESTA janela. Uma janela aberta dentro
    // do corpo de outra (a "Peça parecida" dentro do "Cadastrar peça") tem os
    // dela, e o da de dentro viria primeiro.
    const rodape = dialogo.querySelector(":scope > [data-modal-rodape]");
    if (rodape) {
      const fundoDoRodape = Math.round(rodape.getBoundingClientRect().bottom - alturaTela);
      if (fundoDoRodape > FOLGA) {
        achados.push({
          tipo: "rodapé da janela fora da tela",
          caminho: `janela "${titulo}"`,
          excesso: fundoDoRodape,
        });
      }
      continue;
    }

    const corpo = dialogo.querySelector(":scope > [data-modal-corpo]");
    if (!corpo) continue;
    // Como a pessoa vê ao abrir: do começo. O último clique da cena pode ter
    // rolado o corpo até o botão, e aí ele pareceria à vista sem estar.
    corpo.scrollTop = 0;
    const fimDoQueAparece = Math.min(corpo.getBoundingClientRect().bottom, alturaTela);
    for (const botao of corpo.querySelectorAll("button")) {
      if (!visivel(botao)) continue;
      // Linha de uma lista ou tabela ("Qual pedido chegou?", os últimos
      // fechamentos do caixa): cada linha já é a ação, e rolar é o esperado.
      if (botao.closest("li, tr")) continue;
      const topo = botao.getBoundingClientRect().top;
      if (topo > fimDoQueAparece - FOLGA) {
        achados.push({
          tipo: "botão da janela só aparece rolando (falta o rodapé fixo)",
          caminho: `janela "${titulo}", botão "${nome(botao)}"`,
          excesso: Math.round(topo - fimDoQueAparece),
        });
      }
    }
  }

  return achados;
};

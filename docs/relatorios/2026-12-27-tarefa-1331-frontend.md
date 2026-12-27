# Relatório: tarefa #1331, chefe frontend

- **Tarefa**: #1331, as peças de toque da base visual aprovada
- **Chefe**: frontend
- **Data**: 2026-12-27
- **PR**: o que traz este arquivo
- **Jeito**: com ajudantes

## O que mudou
- `src/celular/pecas/`: `Tela`, `Folha`, `BarraDeAcao`, `FaixaDeAvisos`, `AvisoNoTopo`, `CartaoNumeroMovel`, `PlacaGrande`, `SeloMovel`, `ChipsMoveis`, `Esqueleto` e o texto secundário `#D4D4D8`. O selo, os chips, o botão e a caixa de aviso são os do PC por dentro.
- A mostra do celular, em `pecas.html?celular`: quatro telas de exemplo na casca de verdade.
- `src/galeria-de-pecas/conferir-celular.mjs`: mede o "Pronto quando" no navegador em menos de um minuto.
- README do visual, seção 14.

## O que cada agente fez
- **Sessão mãe**: planejou, escreveu testes, peças, mostra e roteiro, olhou as fotos e corrigiu os achados.
- **Ajudante revisor**: leu o diff do zero, montou o próprio teste no navegador e devolveu 9 achados. Todos foram tratados: 7 no código ou no roteiro e 2 no README (o voltar do Android e o `autoFocus`).

O explorador, o ajudante de escrever e o tester não foram chamados: as peças são pequenas, e a medição de 360 e 412 px virou roteiro.

## Modelos usados
- Planejar, escrever e testar: a própria sessão (`claude-opus-5-6`), esforço não medido.
- Revisão final: forte (`ajudante-forte`), esforço alto.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe** (via arquivo, até antes deste relatório): 60 de entrada, 264 mil de cache criado, 6,0 milhões de cache lido, 65 mil de saída.
- **Ajudantes**: 1 (forte, alto), 165 mil tokens (via aviso).
- **Sessões filhas**: nenhuma
- **`/goal`**: não mostrei o texto à pessoa; não sei se foi ligado.

## O que testei e VI reprovar
- **Foco**: a folha fechada pelo toque no fundo não devolvia o foco. O roteiro acusou nas 8 combinações, e o conserto zerou.
- **O roteiro**, com as peças quebradas de propósito: chip de 40 px, texto secundário escuro, sinal de "mais embaixo" desligado, selo sem altura e sem quebrar linha, dois botões laranja, duas faixas, foco perdido e aviso espremido. Acusou todos.
- **A barra em cima do último cartão** passou na primeira versão do roteiro, que media até o lugar errado. Corrigi a régua e aí ela reprovou.
- **Cinco testes** escritos a partir da revisão reprovaram antes do conserto: folha que o Esc escondia sem volta, teclado do aparelho, motivo do "Só consulta", botão da faixa e o aviso dentro da tela.

## O que passou sem eu ter visto reprovar
- 84 medidas no Chromium com toque: 360 e 412 px, dois temas, texto normal e "Maior" (125%). Nenhum problema.
- As checagens que entraram no roteiro depois da revisão (tema e letra da rodada, peça ausente, aviso sobre o cabeçalho, número pequeno) não foram quebradas de propósito.
- Os testes das peças que só falharam antes por o arquivo não existir.
- `typecheck`, `lint`, `contraste` e `build:celular`.

## Suíte completa neste PC: reprovou, igual à `main`
Rodei nos dois fusos antes dos consertos da revisão: 10 e 11 falhas em 5.865. Repeti os arquivos que falharam, na branch já consertada e na `main` pura: as mesmas 8 falhas nas duas. As outras passaram ao repetir. Depois dos consertos rodei só os testes das peças; a suíte inteira é o CI que confirma.

## O que ficou de fora
- **`contraste:telas` não percorre o celular.** Mudar isso é em `scripts/` e `site/ferramentas/`, fora da lista da tarefa. O roteiro novo usa a mesma medida, mas **não roda no CI**.
- **`contraste:telas` e `largura:telas` do PC**: não rodei aqui; rodam no CI.
- **Aparelho de verdade**: teclado do Android (há um teste simulado), voltar do Android e leitor de tela.
- **Login de cada papel**: nenhuma tela do app usa as peças ainda, então não há o que conferir com login. Fica pra cada tarefa da onda 2.
- **O "Desfazer" de 5 segundos** é da #1341; o movimento, da #1333; o tamanho do texto de verdade, da #1340.

## O que depende de alguém
- **A dona compara as fotos com o preview dela (versão 4).** Ele não está no repositório, e eu não o vi: segui o texto da tarefa. As fotos estão em `src/galeria-de-pecas/fotos-celular/`.
- **A dona libera uma linha em `src/celular/main.tsx`** (`import "./pecas/pecas.css";`), fora da lista. Sem ela, o texto secundário claro só começa a valer quando a primeira tela usar uma peça.
- **O "Depois de publicar" ainda não dá pra cumprir**, pelo mesmo motivo do login: não há tela nova no app.

## Onde parou
Terminei o que cabe à sessão.

## Como eu agi
- **O que a skill me ajudou a fazer**: quebrar de propósito, que mostrou a régua errada, e a revisão do zero, que lembrou a decisão "o aviso não cobre o cabeçalho", escrita só na #1350.
- **Onde eu errei ou tive que adivinhar**: fiz o aviso flutuante sem ler todas as tarefas que o usam. O 125% do texto "Maior" é palpite até a #1340.
- **O que faltou na skill**: nada novo.
- **Sugestão de ajuste (opcional)**: pôr uma cópia do preview aprovado onde a equipe alcance, porque as tarefas da onda 2 também o citam.

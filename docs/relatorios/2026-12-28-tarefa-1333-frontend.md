# Relatório: tarefa #1333, chefe frontend

- **Tarefa**: #1333, o movimento do app de celular
- **Chefe**: frontend
- **Data**: 2026-12-28
- **PR**: o que traz este arquivo
- **Jeito**: com ajudantes

## O que mudou
- `src/celular/movimento.css` e `src/celular/navegacao.ts`: a cascata, o detalhe deslizando, a placa viajando, o indicador da barra, a folha que sobe e desce, o anel do selo e o aviso.
- Ligados na `Casca`, na `Folha`, no `SeloMovel` e na `PlacaGrande`. Esses arquivos, a mostra, os testes e o README estavam fora da lista da tarefa; quem fez informou na sessão que a dona liberou todos, em resposta ao pedido registrado na tarefa.
- A mostra (`pecas.html?celular`) ganhou o caminho lista, detalhe e volta, e o `conferir-celular.mjs` mede o movimento.
- O `Aviso.tsx` não foi tocado: é da #1341.

## Uma escolha diferente do texto da tarefa
A tarefa pede a placa viajando com View Transitions "onde o navegador tiver", e também no máximo 1 quadro perdido numa CPU 4x mais lenta. As duas não cabem juntas: ela perdia de 1 a 3 quadros, porque congela a tela enquanto troca. A placa viaja com uma cópia animada em CSS. O caminho e o tempo são os pedidos, vale em qualquer navegador e não há nome de transição pra repetir.

## O que cada agente fez
- **Sessão mãe**: planejou, escreveu testes, código e roteiro, mediu e corrigiu.
- **Ajudante revisor**: leu o diff do zero, montou ensaios no navegador e achou 4 defeitos, todos consertados.

## Modelos usados
- Planejar, escrever e testar: a própria sessão (`claude-opus-5-6`), esforço não medido.
- Revisão final: forte (`ajudante-forte`), esforço alto.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe** (via arquivo, até antes deste relatório): 90 de entrada, 349 mil de cache criado, 8,3 milhões de cache lido, 86 mil de saída.
- **Ajudantes**: 1 (forte, alto), 134 mil tokens (via aviso).
- **Sessões filhas**: nenhuma
- **`/goal`**: não mostrei o texto à pessoa; não sei se foi ligado.

## O que testei e VI reprovar
- **Os movimentos, no navegador**: apaguei as regras de cinco movimentos, os dois blocos de "reduzir movimento" e pus uma segunda cópia da placa. O roteiro acusou 20 problemas.
- **Quadros perdidos**: a primeira versão, com View Transitions, foi reprovada pelo roteiro.
- **O voltar do Android**: a placa não viajava. Recoloquei o defeito e o roteiro acusou.
- **Nos testes**: nove quebras, cada uma numa cópia. Oito foram acusadas de primeira; a nona (`key` da tela) escapou, ganhou teste e aí foi acusada.
- **Da revisão**: a folha rolada que pulava pro topo ao descer foi vista reprovar no teste. O laço que prendia a folha na página também.

## O que passou sem eu ter visto reprovar
- 84 medidas de tela parada (contraste, alvo de toque, largura, foco) em 360 e 412 px, dois temas e dois tamanhos de texto.
- `typecheck`, `lint`, `contraste` e `build:celular`.
- O rádio que se desmarcava ao trocar uma folha por outra: quem viu no navegador foi o revisor. O teste confere só que a folha que sai perde o `name`.

## Quadros perdidos (CPU 4x mais lenta, 6 voltas)
| Gesto | Perdidos |
|---|---|
| Trocar de lugar | 2, 0, 0, 0, 0, 0 |
| Abrir a OS | 0, 0, 0, 0, 0, 0 |
| Voltar pra lista | 0, 0, 0, 1, 0, 0 |
| Ir pro Início | 0, 0, 0, 0, 0, 0 |

A primeira volta fica fora da régua, porque o navegador ainda está preparando a tela: a primeira troca depois de abrir perde de 2 a 4. É CPU simulada num PC, não um aparelho.

## Suíte completa neste PC: reprovou, igual à `main`
Rodei nos dois fusos antes dos consertos da revisão: 12 e 16 falhas em 5.891. Repeti os arquivos que falharam: sobraram 8, as mesmas 8 da `main` pura. Depois dos consertos rodei só os testes do celular (62, todos passando). A suíte inteira é o CI que confirma.

## O que ficou de fora
- **`contraste:telas` e `largura:telas`** não abrem no Windows (o script chama o `npx` de um jeito que só funciona no Linux). Rodam no CI.
- **A chave dos Ajustes** é da #1340. O app já obedece a `data-movimento="reduzido"`.
- **O roteiro do celular não roda no CI.**
- **Login de cada papel**: as telas do app ainda só dizem que estão sendo feitas. Fica pra cada tarefa da onda 2.
- **Aparelho de verdade** e leitor de tela.
- Um segundo aviso, no lugar do primeiro, troca só o texto, sem descer de novo. Mudar isso é no `Aviso.tsx` (#1341).

## O que depende de alguém
- **A dona compara o movimento com o preview dela.** Eu não vi o preview: segui os tempos da tarefa. São palpite meu a distância do deslize, a folha descendo em 0,24 s, o indicador em 0,3 s, o aviso em 0,28 s e o anel em 0,5 s.

## Onde parou
Terminei o que cabe à sessão.

## Como eu agi
- **O que a skill me ajudou a fazer**: ver reprovar. Foi assim que notei dois testes que passavam mesmo com o defeito.
- **Onde eu errei ou tive que adivinhar**: o meu roteiro media errado de três jeitos (roteador diferente do app, páginas abertas gastando CPU e React de desenvolvimento). Só achei porque fui atrás do número em vez de afrouxar o limite.
- **O que faltou na skill**: nada novo.
- **Sugestão de ajuste (opcional)**: a lista "Arquivos" das tarefas da onda 1 citar também quem usa o arquivo novo. Na #1331 e aqui, a tarefa parou por isso.

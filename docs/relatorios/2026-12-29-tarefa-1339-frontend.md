# Relatório: tarefa #1339, chefe frontend

- **Tarefa**: #1339, abertura, carregamento, sem conexão e erro
- **Chefe**: frontend
- **Data**: 2026-12-29
- **PR**: o que traz este arquivo (rascunho)
- **Jeito**: com ajudantes

## O que mudou
- `src/celular/abertura/`: a `Abertura` (some quando carrega; em 10 s diz a causa e dá as saídas), o `useLeitura` com o `JaAberto` (sem conexão, só o que já foi aberto, guardado só na memória) e o `CorpoDaLeitura` (esqueleto, erro, "nunca foi aberta" ou o dado).
- `src/celular/pecas/`: a `Tela` e a `BarraDeAcao` desligam o que grava quando a conexão cai; `Campos`, `NaoCarregou` e a faixa "Sem conexão" são novos; o `Esqueleto` ganhou os formatos do Início e do detalhe.
- `src/lib/conexao.ts`: os 10 s viraram constante, com o mesmo valor. O programa do PC não muda.

A causa sai de duas perguntas: ao banco da oficina e ao site do próprio app. Nada é perguntado a terceiros.

## O que cada agente fez
- **Sessão mãe**: planejou, escreveu, testou e consertou.
- **Ajudante revisor**: leu o diff do zero e devolveu 13 achados, nenhum grave. Oito foram consertados no código; os outros estão em "O que ficou de fora".

O explorador, o ajudante de escrever e o tester não foram chamados: a medição em 360 e 412 px virou roteiro.

## Modelos usados
- Planejar, escrever e testar: a própria sessão (`claude-opus-5-6`), esforço não medido.
- Revisão final: forte (`ajudante-forte`), esforço alto.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe**: não medido.
- **Ajudantes**: 1 (forte, alto), 174 mil tokens (via aviso).
- **Sessões filhas**: nenhuma
- **`/goal`**: não mostrei o texto à pessoa; não sei se foi ligado.

## O que testei e VI reprovar
- **17 defeitos plantados**, um por vez: causa trocada, chave recusada, pergunta sem tempo limite, causa vencida, "Tentar de novo" que não recomeça, busca sem conexão, dado no disco, dado de outra pessoa, botão e campo que não desligam, faixa no lugar errado, entre outros. Os testes reprovaram em todos.
- **Contraste**: o "Conferindo..." dava 3,76:1 no tema claro. A medida acusou, e o conserto zerou.

## O que passou sem eu ter visto reprovar
- 88 conferências no Chromium com toque, em 360 e 412 px, nos dois temas. O banco era de mentira, e a ligação no `Celular.tsx` foi feita só na memória. A abertura sumiu em 59 a 118 ms.
- `typecheck`, `lint` e `contraste`.

## Suíte completa neste PC: reprovou, por motivo fora da tarefa
Nos dois fusos, 14 e 15 falhas em 5.897. Quatro testes comparam texto com fim de linha do Windows. A maioria das outras passou do tempo, com o computador dividido com outra sessão. Os cinco arquivos de tela passaram ao repetir (75 de 75). Os dos ganchos do Git e o das regras de lint não repeti, nem comparei com a `main`. A suíte rodou antes dos consertos da revisão; depois deles, só os testes do celular. Quem confirma é o CI.

## O que ficou de fora
- **A ligação no app.** `src/celular/Celular.tsx` não está na lista da tarefa e está em uso pela #1336. Sem ela, nada disto aparece para quem usa.
- **"Digitar o endereço" e "Desligar este celular"** existem na tela, mas só aparecem quando houver o que chamar. Isso chega com a #1334.
- **As telas de OS e Buscar** são da onda 2. A prova usou telas de exemplo com as peças de verdade.
- **Login de cada papel no Supabase de teste**: depende da ligação.
- **A dica "Só consulta"** aparece ao passar o mouse num botão parado pela conexão. O conserto é no `src/components/Botao.tsx`, fora da lista.
- **Um tropeço de rede desliga os campos por um instante.** Agora a conferência é na hora, e não em 30 s, mas o teclado pode fechar. O comentário do `useConexao.ts` ("nunca tranca") deixou de valer no celular.
- **Cache do navegador**: o app não grava nada no disco, mas as leituras saem sem `no-store`. Conferir num Android antes de publicar; o conserto seria no `src/lib/supabase.ts`.
- **`contraste:telas` e `largura:telas`**: não rodam neste PC; rodam no CI, e só percorrem as telas do PC.

## O que depende de alguém
- **A dona libera** `Celular.tsx`, o teste dele e o `Botao.tsx`, para depois que o PR da #1336 for mesclado.
- **Uma tela só de sem conexão.** A #1336 traz outra, que manda conferir a internet mesmo quando é o servidor que caiu. A recomendação é ficar com a `Abertura`, que separa os dois casos.

## Onde parou
Falta a ligação. O trecho está na descrição do PR.

## Como eu agi
- **O que a skill me ajudou a fazer**: a revisão do zero achou uma causa vencida que os meus testes não cobriam.
- **Onde eu errei ou tive que adivinhar**: na prova, o banco de mentira respondia com o celular sem rede, e isso pareceu defeito do app. Um teste meu não reprovava com nada e saiu.
- **O que faltou na skill**: três tarefas seguidas da onda 1 (#1334, #1336 e esta) esbarraram no `Celular.tsx` fora da lista.
- **Sugestão de ajuste**: pôr `src/celular/Celular.tsx` e o teste dele na lista de toda tarefa da Leva 9 que cria tela.

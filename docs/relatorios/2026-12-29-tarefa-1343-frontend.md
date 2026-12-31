# Relatório: tarefa #1343, chefe frontend

- **Tarefa**: #1343, Início do dono no celular
- **Chefe**: frontend
- **Data**: 2026-12-29
- **PR**: o que traz este arquivo
- **Jeito**: com ajudantes

## O que mudou
- `src/celular/inicio/Dono.tsx`: Ganho do mês, Recebido no mês, OS abertas e o "Precisa de você", com as folhas do Ganho, do Recebido, de todas as pendências e da conta a pagar.
- `src/celular/inicio/precisaDeVoce.ts`: o que entra na lista e em que ordem.
- As contas do mês são as de `src/schemas/painelInicio.ts`, sem cópia. Carro pronto e conta a pagar vêm da Central do dia do PC.

## O que cada agente fez
- **Sessão mãe**: planejou, escreveu a tela, os testes e o roteiro no navegador, e corrigiu os achados.
- **Ajudante revisor**: leu o código do zero e provou cinco achados com sondas.

O explorador, o ajudante de escrever e o tester não foram chamados.

## Achados da revisão
- **Alta, corrigido**: o app aberto por dias não buscava de novo, e na virada do mês mostrava R$ 0,00. Agora busca ao voltar para o app (no máximo uma vez por minuto) e quando o dia muda.
- **Média, corrigido**: permissão ligada com a tela aberta mostrava ganho sem o custo até a carga terminar. O Início do PC tem o mesmo defeito, e não mexi nele.
- **Média, corrigido**: a conta vencida ficava sempre fora das 3 linhas. Ela passou para antes do orçamento.
- **Baixas, corrigidas**: tela em branco sem loja, folhas sem a trava dos cartões, HTML da folha do Recebido, a frase da lista vazia e testes fracos.

## Modelos usados
- Planejar, escrever e testar: a própria sessão (`claude-opus-5-6`), esforço não medido.
- Revisão final: forte (`ajudante-forte`), esforço alto.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe**: não medido: este PC não tem Python, que o comando do modelo usa.
- **Ajudantes**: 1 (forte, alto), 204 mil tokens (via aviso).
- **Sessões filhas**: nenhuma
- **`/goal`**: não mostrei o texto à pessoa; não sei se foi ligado.

## O que testei e VI reprovar
- 12 quebras de propósito, em cópias temporárias, na primeira versão da tela: cartão de ganho sem a permissão, dado da loja antiga, Caixa pedido sem o módulo, saída contada como recebimento, ganho trocado pelo recebido, OS abertas contando tudo, link sem o item, OS repetida, ordem das linhas, preço em orçamento, limite da validade e módulo do orçamento.
- 6 testes escritos antes do conserto dos achados da revisão.
- A medição no navegador reprovou a comparação com o mês anterior, que vazava do cartão. Ela foi para a folha.

## O que passou sem eu ter visto reprovar
- A resposta atrasada da loja antiga, o toque em "OS abertas" e os links de carro pronto e de orçamento.
- Contraste, alvo de 44 px e uma faixa de aviso por vez, no navegador.

- A suíte inteira neste Windows, nos dois fusos: 5.884 passam e 12 falham, nenhuma em arquivo desta tarefa. 4 são quebra de linha do Windows e 8 estouraram o tempo com a máquina cheia; repetindo só esses arquivos, 2 das 8 estouraram de novo. Vale o CI.

## O que ficou de fora
- **A ligação em `src/celular/Celular.tsx`**, que não está na lista de arquivos. Sem ela a tela não aparece no app. O roteiro no navegador fez a ligação só na memória.
- **A tela da OS**: nasce na #1347. O endereço combinado aqui é `/os/<id>?item=<item>`.
- **Pagar a conta pelo celular**: a folha mostra a conta e manda pagar no computador.
- **`contraste:telas` e `largura:telas`**: só percorrem telas do PC, que não mudaram. Valem os do CI.

## O que depende de alguém
- **A dona**: liberar `Celular.tsx` e o teste dele.
- **A dona, na revisão**: "orçamento sem resposta" é o vencido ou o que vence em 2 dias, igual ao número do menu do PC. Orçamento sem validade não entra.
- **No Supabase de teste**: entrar com o login de cada papel. Testei com o banco de demonstração, não com Supabase nem celular de verdade.

## Onde parou
Código da lista pronto. Falta a ligação no `Celular.tsx`, depois do sim.

## Como eu agi
- **O que a skill me ajudou a fazer**: a revisão do zero achou o defeito do app aberto por dias, que os meus testes não pegavam.
- **Onde eu errei ou tive que adivinhar**: copiei o jeito do PC de carregar uma vez só, sem pensar que o celular fica aberto. A ordem das linhas e a regra do orçamento foram escolha minha.
- **O que faltou na skill**: nada.
- **Sugestão de ajuste (opcional)**: tarefa que cria tela no celular já trazer `src/celular/Celular.tsx` na lista de arquivos. É a terceira que para por isso (#1334, #1336 e esta).

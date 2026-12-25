# Handoff da Leva 9 (24/12/2026, 21h20)

Pra quem abrir a próxima sessão da Leva 9. Ler inteiro antes de mexer na fila.

## O que entrou na `main` hoje

| PR | O que é | Tarefa | Migration |
|---|---|---|---|
| #1407 | relatório da #1320 corrigido | | |
| #1412 | importação mantém as letras do CNPJ novo | #992 | |
| #1416 | "Sair de todos os aparelhos" e entrada na hora no aparelho derrubado | #1400 | |
| #1420 | a tela não reinicia mais sozinha no meio da digitação | #1417 | |
| #1421 | excluir loja é só do dono, e a recusa não apaga nada | #1418 | 0109 |
| #1422 | arquivos de nota e configurações da loja protegidos | #1364, #1365 | 0110 |
| #1424 | funções internas fechadas, com trava pras próximas | #1396 | 0111 |
| #1426 | administrador da loja não tira o dono nem outro administrador | #1395 | 0112 |

Fechados sem mesclar, com o conteúdo aproveitado: #1383 (no #1411) e #1382 (no #1422).

## Autorização da dona (24/12)
- Push, PR, comentário e merge liberados pra fila da Leva 9: um de cada vez, com CI verde, revisão colada com a marca do painel e leitura de volta da `main`.
- **Parar e avisar, com prova**, se uma mudança de quem pode o quê quebrar loja em programa velho.
- **Só com o sim dela, pelo nome:** produção fora do fluxo do merge, publicar função ou versão, trava, dinheiro, cliente e apagar dado.
- O merge entrega: a rodada automática leva a migration sozinha pras lojas. Ela é marcada pras 9h e 18h, mas o GitHub tem atrasado de 1 a 6 horas.

## Onde estão as lojas agora
Na rodada das 15h23 de hoje, a loja estava na **0107**. **A rodada das 18h ainda não tinha rodado às 21h20** (o GitHub atrasa); a próxima sessão confere. A 0108 espera **2 computadores que ainda estão abaixo da 0.9.69**, e as 0109 a 0112 ficam atrás dela. Nada do que entrou hoje no banco chega antes de esses 2 computadores atualizarem. Não forçar: a 0108 recusaria todo desconto dado neles.

## A fila que sobra

**Ordem recomendada, provada num ensaio com tudo junto:** #1411, #1326, #1325, #1322, #1327, #1328. Dar o número na hora do merge.

### 1. #1411, faturar só com a permissão: espera quem o fez
Às 21h20 ninguém tinha mexido nele nem no #1414. O número 0109 foi usado. O **#1414**, apontado pra branch dele, já traz a `main` de hoje, a migration renumerada pra **0113** e os três ajustes pedidos na revisão. Falta:
- mesclar o #1414 na branch do #1411, CI 7/7, trocar 0109 por 0113 no título e na descrição;
- **a dona conferir em Configurações quem tem Ordens de Serviço e está sem "Faturar e receber"**, antes do merge. Essa pessoa para de faturar.

### 2. Preparos prontos, esperando o sim da dona pelo nome
Decisões e provas estão nos comentários de cada tarefa.

| Ordem | Tarefa | Branch | Nº na branch | Por que espera |
|---|---|---|---|---|
| 1 | #1326, criar e apagar OS | `claude/1326-criar-e-apagar-os` | 0118 e 0119 | mexe em estoque; decidir "dono" ou "administrador" |
| 2 | #1325, trava de status da OS | `claude/1325-trava-de-status` | 0115 | trava em toda gravação de OS |
| 4 | #1327, ver custo e lucro | `claude/1327-ver-custo` | 0116 e 0117 | muda de lugar o custo das peças avulsas |
| 5 | #1328, custo de peças e serviços | `claude/1328-custo-pecas-servicos` | 0120 e 0121 | muda quem vê o custo do cadastro |

**A branch da #1328 nasceu em cima do ensaio:** traz a fila inteira junto. Não mesclar direto: depois da #1327 na `main`, levar só os três commits dela pra uma branch nova.

### 3. #1322, item sem preço: PR #1427 (0114 na branch), a terceira a entrar
Pronta, CI 7/7 na repetição (a falha era do CI baixando a imagem do Postgres). Apontada pra branch do #1414. **Só depois do #1411 e da #1326.**

**Por que a #1326 vem antes da #1322 e da #1327:** as duas esperam a versão 0.9.70, e o atualizador de bancos para na primeira que espera. Se `criar_ordem` ficar atrás delas, o programa novo não cria OS até a loja inteira atualizar. Se a dona não quiser a #1326 agora, a #1322 pode entrar, mas aí a #1326 só sai numa versão depois da 0.9.70.

**Ensaio dos quatro com o #1411, nesta ordem e já com os números finais:** 63 de 63 testes de banco, 2728 células da matriz e `test:atualizar-bancos` ok. Na ordem dos números velhos, também os 3938 testes da área. Achou 2 choques, já consertados nas branches.

A branch `claude/ensaio-preparos-leva-9` é só consulta, nunca mesclar. Ela mostra os conflitos resolvidos e a numeração pronta: 0113 (#1411), 0114 e 0115 (#1326), 0116 (#1325), 0117 (#1322), 0118 e 0119 (#1327). O teste do conjunto, `testar-conjunto-da-os.sql`, deve ir com a última a entrar.

**Defeito do ensaio:** a renumeração em massa trocou um `0114` do código Pix em `src/schemas/pix.test.ts`, e esse teste reprova lá. As branches das tarefas estão certas. Ao renumerar, conferir caso a caso.

### 4. Depois
- #1329 (só consulta) depende da #1325 e da #1326.
- #1366 e #1370: código já na `main`; falta a conferência no banco de teste e fechar.

## Como juntar a `main` numa branch da fila
O conflito esperado é em `src/schemas/versaoEsquema.ts`, `docs/banco.md` e na instalação completa. Esta é gerada: rodar `npm run gerar-instalacao`, nunca resolver à mão. Depois: `test:sql`, `test:rls`, `test:atualizar-bancos` e `typecheck`.

## Versão 0.9.70: cuidados antes de publicar
- O programa da `main` usa funções das migrations 0109 e 0110: publicar só com todos os bancos nelas.
- Se a #1326 entrar, a versão também precisa da migration de `criar_ordem` em todos os bancos: sem ela não se cria OS.
- As migrations da #1322 e das trancas da #1327 e da #1328 declaram 0.9.70. Se a versão sair com outro número, trocar nas três e em `versaoEsquema.ts`.

## Testes à mão devidos (banco de teste ou PC)
Os passos estão em cada PR.
- #1416: "Sair de todos" com duas janelas.
- #1420: formulário aberto por mais de 1 hora; o texto continua lá.
- #1421: administrador não exclui loja; o dono exclui loja vazia.
- #1422: enviar, baixar e apagar um XML. É o que mais vale: o teste local imita o bucket.
- #1424: a conferência só leitura da descrição.
- #1426: tirar o dono da loja recusa; tirar balconista funciona.

## O que mais espera a dona
- **Atualizar os 2 computadores que estão abaixo da 0.9.69.** Eles seguram a 0108 e tudo que entrou hoje.
- #1328: duas decisões, com a recomendação, no último comentário da tarefa. A principal: o preço de compra em Fornecedores continua à vista de quem compra.
- #1322: confirmar que serviço grátis pede liberação com o motivo "cortesia". Já é assim desde a 0101.
- **Até a próxima versão, não usar "Excluir" em loja com movimento:** o programa atual apaga as configurações antes de recusar. Defeito antigo, já resolvido na `main`.

## Anotado, sem tarefa
- A NFC-e tira as letras do CNPJ do cliente (`src/lib/focusNfe.ts`): lido no código, não executado. É da frente de nota.
- Um administrador consegue ligar à loja dele um operador sem loja nenhuma. O programa não cria operador assim.

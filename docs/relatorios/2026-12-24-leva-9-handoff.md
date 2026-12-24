# Handoff da Leva 9 (24/12/2026, 17h45)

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
- O merge entrega: a rodada das 9h e das 18h leva a migration sozinha pras lojas.

## A fila que sobra

### 1. #1411, faturar só com a permissão: espera quem o fez
O número 0109 foi usado. O **#1414**, apontado pra branch dele, já traz a `main` de hoje, a migration renumerada pra **0113** e os três ajustes pedidos na revisão. Falta:
- mesclar o #1414 na branch do #1411, CI 7/7, trocar 0109 por 0113 no título e na descrição;
- **a dona conferir em Configurações quem tem Ordens de Serviço e está sem "Faturar e receber"**, antes do merge. Essa pessoa para de faturar.

### 2. #1322, item sem preço: PR #1427, migration 0114
Pronto, apontado pra branch do #1414. **Só depois do #1411:** ela espera a versão 0.9.70, e uma migration que espera versão segura todas as que vêm atrás. Quando o #1411 entrar, trocar a base pra `main` e juntar a `main`.

### 3. Preparos prontos, sem PR, esperando o sim da dona
Decisões e provas estão no último comentário de cada tarefa.

| Tarefa | Branch | Nº provisório | Por que espera |
|---|---|---|---|
| #1325, trava de status da OS | `claude/1325-trava-de-status` | 0115 | trava em toda gravação de OS; vem depois do #1411 |
| #1327, ver custo e lucro | `claude/1327-ver-custo` | 0116 e 0117 | muda de lugar o custo das peças avulsas |
| #1326, criar e apagar OS | `claude/1326-criar-e-apagar-os` | 0118 e 0119 | mexe em estoque; decidir "dono" ou "administrador" |

Os números mudam conforme a ordem em que ela liberar. Nenhum dos três foi ensaiado junto com os outros dois.

### 4. Depois
- #1328 (custo de peças e serviços) depende da #1327. #1329 (só consulta) depende da #1325 e da #1326.
- #1366 e #1370: código já na `main`; falta a conferência no banco de teste e fechar.

## Como juntar a `main` numa branch da fila
O conflito esperado é em `src/schemas/versaoEsquema.ts`, `docs/banco.md` e na instalação completa. Esta é gerada: rodar `npm run gerar-instalacao`, nunca resolver à mão. Depois: `test:sql`, `test:rls`, `test:atualizar-bancos` e `typecheck`.

## Versão 0.9.70: cuidados antes de publicar
- O programa da `main` usa funções das migrations 0109 e 0110: publicar só com todos os bancos nelas.
- Se a #1326 entrar, a versão também precisa da 0118 em todos os bancos: sem ela não se cria OS.
- A 0114 e a 0117 declaram 0.9.70. Se a versão sair com outro número, trocar nas duas e em `versaoEsquema.ts`.

## Testes à mão devidos (banco de teste ou PC)
Os passos estão em cada PR.
- #1416: "Sair de todos" com duas janelas.
- #1420: formulário aberto por mais de 1 hora; o texto continua lá.
- #1421: administrador não exclui loja; o dono exclui loja vazia.
- #1422: enviar, baixar e apagar um XML. É o que mais vale: o teste local imita o bucket.
- #1424: a conferência só leitura da descrição.
- #1426: tirar o dono da loja recusa; tirar balconista funciona.

## O que mais espera a dona
- #1322: confirmar que serviço grátis pede liberação com o motivo "cortesia". Já é assim desde a 0101.
- **Até a próxima versão, não usar "Excluir" em loja com movimento:** o programa atual apaga as configurações antes de recusar. Defeito antigo, já resolvido na `main`.

## Anotado, sem tarefa
- A NFC-e tira as letras do CNPJ do cliente (`src/lib/focusNfe.ts`): lido no código, não executado. É da frente de nota.
- Um administrador consegue ligar à loja dele um operador sem loja nenhuma. O programa não cria operador assim.

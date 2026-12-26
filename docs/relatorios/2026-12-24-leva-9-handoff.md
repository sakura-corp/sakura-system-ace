# Handoff da Leva 9 (24/12/2026, 23h30)

> **Superado em 25/12/2026.** A fila inteira entrou na `main` e nas lojas (0121), e o banco não espera mais
> computador (#1440). Vale só como história. O atual: `2026-12-25-handoff-0.9.70.md`.

Pra quem abrir a sessão dos merges. Ler inteiro antes de mexer na fila. Substitui o das 21h20.

## Em uma frase

A fila inteira está em PRs empilhados, revisada e provada no ensaio. **Nada dela entrou na `main`.** Falta o #1411, uma contagem na loja e o sim da dona na hora de cada merge.

## A fila, na ordem

| Ordem | PR | Tarefa | Migration | Espera |
|---|---|---|---|---|
| 1 | #1411, com o #1414 | #1321, faturar só com a permissão | 0113 | quem o fez aproveitar o #1414; a contagem na loja |
| 2 | #1431 | #1326, criar e apagar OS | 0114 e 0115 | o #1411 |
| 3 | #1432 | #1325, trava de status da OS | 0116 | a #1326 |
| 4 | #1433 | #1327, ver custo na OS | 0117 e 0118 | a #1325; a 0118 pede a 0.9.70 |
| 5 | #1434 | #1328, custo do cadastro | 0119 e 0120 | a #1327; a 0120 pede a 0.9.70 |
| 6 | #1427 | #1322, item sem preço | 0121 | a #1328; pede a 0.9.70 |

Cada PR aponta pra branch do anterior, e a revisão está colada em cada um, com a marca do painel.

**A #1322 foi pro fim:** não divide função nem tabela com a #1327 e a #1328, então não segura as duas.

## Regras da dona pra esta fila
- **Não mesclar na `main`, não aplicar migration e não publicar versão sem o sim dela, pelo nome, com ela presente.** Isto vale acima da autorização de merge que estava no handoff anterior.
- Antes de qualquer migration entrar: a contagem de quem tem Ordens de Serviço e está sem "Faturar e receber". A consulta está no último comentário do #1411. **Na loja, esperando a dona conferir.** No banco de teste deu 4 com Ordens de Serviço e 0 sem a permissão.
- O #1411 é de quem o fez: só apoio e revisão.

## Como mesclar a pilha
1. #1411 na `main`, com o #1414 dentro e a migration 0113.
2. No PR seguinte: trocar a base pra `main` e juntar a `main` na branch.
3. Conferir se o número da migration continua livre. Se mudou, trocar **só** nos arquivos da tarefa: há um `0114` que é do código do Pix.
4. Rodar `npm run gerar-instalacao`, nunca resolver a instalação à mão. Depois `test:sql`, `test:rls`, `test:atualizar-bancos` e `typecheck`.
5. CI 7/7 no commit novo, revisão nova colada com esse commit, o sim da dona e o merge. Ler a `main` de volta antes do próximo.

## O que mudou desde as 21h20

**Decisões da dona aplicadas:**
- #1326: só o **dono** apaga OS, não outro administrador.
- #1325: vendedor de OS faturada só o administrador corrige; a função antiga de faturar saiu da API; renomear uma função reconhecida pela trava reprova no teste.
- #1328: custo já gravado só troca quem vê o custo.
- #1322: peça sem cadastro a R$ 0,00 não fatura até ter preço, e **ninguém libera**.

**Furos achados pelos revisores, consertados e com teste que reprova sem o conserto:**
- #1326: o dono apagava OS que outro computador estava faturando; e o "desfazer" ignorava baixa de estoque.
- #1325: item entrava por baixo de um faturamento; e a peça de um item faturado era trocável por quem só tem o módulo. Na 0.9.69, faturada sem vendedor não salvaria nem a observação.
- #1327: quem não vê o custo conseguia zerar o custo de um item.
- #1322: a tela pedia liberação que o banco já aceitava.

**Prova do conjunto, com os seis juntos:** 65 de 65 testes de banco, 2728 células da matriz, `test:atualizar-bancos` ok e a suíte inteira do programa verde.

## Onde estão as lojas
Na rodada das 22h01, a loja continuava na **0107**: 2 computadores na 0.9.68 seguram a 0108, e as 0109 a 0112 ficam atrás dela. Cada um se atualiza ao fechar e abrir o programa. Não forçar: a 0108 recusaria todo desconto dado neles. O banco de teste está na 0106.

## Versão 0.9.70: cuidados antes de publicar
- O programa da `main` usa funções das migrations 0109 e 0110: publicar só com todos os bancos nelas.
- Com a #1326 na `main`, a versão também precisa da **0114** em todos os bancos: sem ela não se cria OS.
- As 0118, 0120 e 0121 declaram 0.9.70. Se a versão sair com outro número, trocar nas três e em `versaoEsquema.ts`.

## Testes à mão devidos (banco de teste ou PC)
Os passos estão em cada PR.
- #1416: "Sair de todos" com duas janelas.
- #1420: formulário aberto por mais de 1 hora; o texto continua lá.
- #1421: administrador não exclui loja; o dono exclui loja vazia.
- #1422: enviar, baixar e apagar um XML. É o que mais vale: o teste local imita o bucket.
- #1424: a conferência só leitura da descrição.
- #1426: tirar o dono da loja recusa; tirar balconista funciona.
- #1431 a #1434 e #1427: o roteiro por papel de cada tarefa, no banco de teste e no PC. Nada deles foi provado no Supabase real.

## O que espera a dona
- **A contagem na loja** (acima).
- **Fechar e abrir o programa nos 2 computadores** que estão na 0.9.68.
- O sim de cada merge, pelo nome.
- #1322, uma dúvida: ao **corrigir uma OS já faturada**, o administrador ainda consegue deixar a peça sem cadastro a R$ 0,00, com motivo e histórico. A regra vale ali também?
- **Até a próxima versão, não usar "Excluir" em loja com movimento:** o programa atual apaga as configurações antes de recusar. Já resolvido na `main`.

## Anotado, sem tarefa
- OS **aberta** com nota emitida ainda deixa trocar cliente e veículo. A #1325 só pedia travar os itens.
- Quem tem Estoque pode apagar uma peça sem uso e recriar com outro custo.
- Item com custo que vira serviço e volta a ser peça traz o custo antigo de volta.
- Faltam testes pra três ligações de tela da #1327: custo do serviço na OS, custo no cadastro da peça avulsa e o aviso de "sem custo" nela.
- A NFC-e tira as letras do CNPJ do cliente (`src/lib/focusNfe.ts`): lido no código, não executado.
- Um administrador consegue ligar à loja dele um operador sem loja nenhuma. O programa não cria operador assim.

## Depois da fila
- #1329 (só consulta) depende da #1325 e da #1326.
- #1366 e #1370: código já na `main`; falta a conferência no banco de teste e fechar.
- Branches que já serviram: `claude/ensaio-preparos-leva-9` e `claude/1328-custo-pecas-servicos`. Nunca mesclar.

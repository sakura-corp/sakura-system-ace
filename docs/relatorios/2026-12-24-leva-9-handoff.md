# Handoff da Leva 9 (24/12/2026)

Pra quem abrir a próxima sessão da Leva 9. Ler inteiro antes de mexer na fila.

## O que já entrou na `main` hoje
- #1407: relatório da #1320 corrigido.
- #1412: importação de clientes mantém as letras do CNPJ novo. Fecha a #992.
- #1416: botão "Sair de todos os aparelhos" e entrada na hora no aparelho derrubado. Fecha a #1400.
- #1383: fechado sem mesclar; tudo dele está na `main` ou no #1411.

## Autorização da dona (24/12)
- Push, PR, comentário e merge liberados pra fila da Leva 9, sem pedir um a um: um de cada vez, com CI verde, revisão colada com a marca do painel e leitura de volta da `main`.
- Vale também pros PRs com migration da fila abaixo. À tarde ela mandou seguir a fila sem esperar o #1411, na ordem segura.
- **Parar e avisar, com prova**, se uma mudança de quem pode o quê quebrar loja em programa velho.
- Continua reservado a ela: aplicar migration em produção fora do fluxo do merge, publicar função ou versão, apagar dado, dinheiro e cliente.
- O merge entrega: a rodada das 9h e das 18h leva a migration sozinha pras lojas.

## Primeiro de tudo: dois defeitos que a dona pôs na leva
Pegar logo, sem esperar o #1411, nesta ordem:

1. **#1418, segurança (prioridade 1):** administrador que não é o dono exclui loja sem movimento e leva o vínculo do dono junto. Conserto: excluir loja só pelo dono; inativar fica como está.
   - Já provado: num Postgres local, com a 0112 aplicada, o administrador da loja 1 excluiu a loja e o dono perdeu o vínculo.
   - Falta provar: o teste SQL reprovando antes; o dono ainda exclui loja vazia; a matriz de RLS; o que o programa velho mostra quando o banco recusa (erro ou silêncio).
   - Tem migration, e é a primeira da fila (0109).
   - **Cuidado provado no código:** `excluirLoja` apaga depósitos e configurações antes da loja. A recusa tem que vir antes disso, senão o programa velho limpa a loja e só então ouve "não".
2. **#1417 (prioridade 2):** minimizar e voltar remonta o programa e perde o que não tem rascunho. Conserto em `src/contexts/AuthContext.tsx`: só mostrar "carregando" quando muda o usuário. O #1416 mexe no mesmo arquivo: partir da `main` com ele.
   - Já provado: no navegador, com o evento disparado à mão.
   - Falta provar: que acontece no Windows (digitar, minimizar, voltar); o teste reprovando antes; que trocar de usuário e o aparelho derrubado continuam certos.
   - Sem migration: entra com CI verde, sem esperar a fila.

## A fila, nesta ordem

O #1411 espera quem o fez, então não segura mais os outros. Só a #1322 fica **depois** dele: ela espera a versão 0.9.70, e uma migration que espera versão segura todas as que vêm atrás.

| Ordem | Tarefa | Branch | Número |
|---|---|---|---|
| 1 | #1418, excluir loja só o dono | `claude/1418-excluir-loja-so-dono` | 0109 |
| 2 | #1382, bucket, arquivos de nota e configurações | `claude/1382-destravado` | 0110 |
| 3 | #1396, funções internas fechadas | `claude/1396-higiene-funcoes` | 0111 |
| 4 | #1395, parte 2: vínculo de loja | `claude/1395-vinculo-de-loja` | 0112 |
| 5 | #1411, faturar só com a permissão | a do próprio PR, mais o #1414 | hoje 0109; vira 0113 |
| 6 | #1322, item sem preço | `claude/1322-item-sem-preco` | hoje 0113; vira 0114 |

As branches de #1382, #1396, #1395 e #1322 estão revisadas; o estado de cada PR está no GitHub. O PR #1382 antigo continua aberto, com a versão velha: abrir um novo a partir da branch e fechar o antigo apontando pra ele.

### #1411: está com quem fez o PR
Falta:
- aproveitar os 3 commits do #1414 (CI 7/7; `git cherry-pick 5ee1e19 93302ef 05a9e45`);
- CI 7/7 no commit novo e descrição atualizada;
- **antes de a migration dele chegar nas lojas**, a dona conferir em Configurações quem tem Ordens de Serviço e está sem "Faturar e receber". Essa pessoa para de faturar.

### As outras: como fazer cada uma
1. Trazer a `main` nova pra branch. O conflito esperado é só em `src/schemas/versaoEsquema.ts` e na instalação completa, que é gerada: nunca resolver à mão.
2. Conferir na hora qual é o próximo número livre.
3. `npm run gerar-instalacao`, `test:sql`, `test:rls`, `test:atualizar-bancos` e `typecheck`.
4. PR, CI 7/7, revisão, merge e leitura de volta. Só então a próxima.

Antes da vez, o CI reprova só pelo buraco de numeração. É esperado.

**Se precisar renumerar**, o número aparece no nome da migration, no cabeçalho e na última linha dela, em `VERSAO_ESQUEMA_ESPERADA`, no teste SQL dela, em `docs/banco.md` e no `expectativas.csv`. Mais estes:
- 0110: `testar-atendimento-da-loja.sql`, `testar-contato-contabilidade.sql`, `testar-link-avaliacao.sql`, `testar-sessoes-validas.sql`, `src/lib/configuracoes.ts` e o teste dele.
- 0113: `MIGRATIONS_QUE_ESPERAM_OS_COMPUTADORES` e `conferencia.migration.test.ts`.

**Conflito de verdade, um só:** `OrdensServicoPage.fluxoLiberacao.test.tsx`, entre o #1411 e a #1322. Está resolvido em `claude/ensaio-fila-leva-9` (só consulta, nunca mesclar).

### Programa velho com banco novo

| Migration | O que acontece no 0.9.69 |
|---|---|
| do #1411 | Mostra os botões; o banco recusa com frase clara e nada fica pela metade. Espera a 0.9.69. |
| 0110 | Operador comum recebe erro ao confirmar a alíquota do mês; a nota sai e nada se apaga. Não espera versão. |
| 0111 | Nada muda. |
| 0112 | A recusa aparece com a frase antiga, incompleta. Não espera versão. |
| da #1322 | OS concluída com item sem preço não teria onde liberar. **Espera a 0.9.70** (número presumido: se a versão sair com outro, trocar na migration e em `versaoEsquema.ts`). |

## Prova do conjunto
Ensaio local com a 0109 a 0113 juntas, na ordem, mais o #1412 e o #1416: `test:sql` 57 de 57, `test:rls` 2684 células, `test:atualizar-bancos` "Tudo certo", `typecheck` limpo e suíte 5437 de 5437. **Não provado:** Supabase real e programa aberto no Windows.

## O que espera a dona
- Conferir quem está sem "Faturar e receber" (acima).
- #1322: confirmar que serviço grátis pede liberação com o motivo "cortesia". Já é assim desde a 0101; o texto da tarefa dizia o contrário.
- #1395: a branch deixa o administrador tirar da própria loja quem não é administrador. A proposta original tiraria dele esse poder com quem trabalha em duas lojas.
- #1416: teste em duas janelas no Supabase de teste. Os passos estão no PR.

## Anotado, sem tarefa
- A NFC-e tira as letras do CNPJ do cliente (`src/lib/focusNfe.ts`): lido no código, não executado. É da frente de nota.
- Quem só tem Ordens de Serviço consegue apagar uma OS faturada "a receber", e a conta fica solta: levar pra #1326.
- Um administrador consegue vincular à loja dele um operador sem loja nenhuma e passar a administrá-lo. O programa não cria operador assim.

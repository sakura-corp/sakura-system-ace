---
name: ritual-de-tarefa
description: O passo a passo fixo da sessão que faz uma tarefa do Sakura System (a "sessão mãe"), do registro de que pegou até o PR entregue — ajudantes por modelo, sessões filhas, modelo que falha, PR e relatório. Use sempre que for fazer uma tarefa pelo número (ex. "quero fazer a #455", o texto copiado do painel), quando uma skill chefe-* mandar seguir o ritual, ou quando o texto pedir "sessão mãe". Não use para só ler, revisar ou responder pergunta.
model: opus
effort: medium
---

# Ritual de tarefa (a sessão mãe)

Este é o único lugar do passo a passo. As travas e a regra do registro estão no `AGENTS.md`; o modelo de
tarefa e a tabela de modelos, em `docs/tarefas.md`; o que é próprio de cada função, na skill `chefe-<função>`.
Onde um chefe disser outra ordem de começo, vale a daqui. Revisado em 27/12/2026.

## 1. Você é a sessão mãe

A sessão em que a tarefa começou planeja, distribui as etapas, junta tudo numa branch só e fecha com **um PR** e
**um relatório**. Só ela registra o estado da tarefa e só ela abre o PR. Quem aprova e quem mescla está no
`AGENTS.md`, seção 2.

## 2. Começar (nesta ordem)

1. **Registre que pegou**, com `node scripts/estado-tarefa.mjs pegar N`, e leia de volta. Só siga com "lido de
   volta no GitHub" ou "já está com você". Se recusar ou der erro, pare e conte à pessoa. Se a tarefa já era sua
   e estava travada ou devolvida (`ver N` mostra), rode também `retomar N`.
2. **Veja quem está na tela** e abra o caderno (`CLAUDE.md`, "Quem está na tela").
3. **Leia a tarefa inteira**, os comentários e o último registro. Confira o cabeçalho (`Chefe:`, `Ajudantes:`,
   `Estimativa:`, `Depende de:`, `Sessões filhas:`).
4. **Valide antes de executar.** Compare a tarefa com o código da `main`, os PRs abertos e as decisões. Diga o que
   faz sentido e por quê, o que não faz, e o que já está pronto. A tarefa orienta; ela não é ordem cega.
   - Falta uma linha do cabeçalho, ou um critério que dê para conferir: não adivinhe. Proponha o texto que falta.
   - Falta decisão, ou ela depende de algo que o cabeçalho não dizia: `travar`, com o motivo e o que destrava.
   - Não faz mais sentido: conte à pessoa e rode `largar`, com o porquê em `--falta` e `--onde "nenhum lugar"`.
5. **Explique em português simples** o que é a tarefa, o que o Claude faz sozinho e o que a pessoa vai fazer.
6. **Crie a branch** `claude/tarefa-N-<curto>`, a partir da `main` atual.
7. **Mostre o `/goal`** pronto para copiar (seção 3).

## 3. O `/goal`

Com ele, a sessão segue sozinha até o PR. Quem liga é a pessoa, colando o texto como a próxima mensagem: nem o
modelo, nem uma skill, nem mensagem de outra sessão conseguem ligar.

```
/goal o PR da branch claude/tarefa-N-<curto> (Closes #N) está aberto, com o relatório em docs/relatorios/ commitado, cada item do "Pronto quando no PR" da tarefa #N marcado na descrição com a prova mostrada nesta conversa, o CI desse PR mostrado aqui, todo verde, e o registro "entregar" lido de volta; ou pare quando precisar de uma decisão da pessoa (escreva PRECISO DE VOCÊ e o motivo), quando o CI falhar por motivo fora da tarefa, ou depois de <T> turnos. Nunca mesclar, publicar, liberar nem mexer em banco.
```

- `<T>` é 10 turnos por hora da `Estimativa`, no mínimo 10 e no máximo 80. Escreva "turno N de T" em cada turno.
- Quem avalia só enxerga a conversa. Mostre nela a saída dos testes, o CI e a leitura de volta.
- Precisou da pessoa: escreva PRECISO DE VOCÊ, registre `travar` e pare. Se a sessão seguir, peça `/goal clear`.
- Se depois do merge ainda faltar um ato da dona, troque `Closes` por `Parte de`.
- Se a pessoa não colar, siga sem ele e não insista. `/loop` e tarefa agendada não entram no lugar.

## 4. Durante: o estado muda na hora

Travou, voltou, largou ou entregou: rode o comando da tabela do `AGENTS.md`, seção 1, e leia de volta antes de
seguir. PRECISO DE VOCÊ também é `travar`. Ajudante e filha nunca registram.

## 5. Ajudantes (o padrão)

Cada etapa da tabela "Etapas e modelos" vira um ajudante dentro da sessão, pelo agente pronto da categoria:
`ajudante-forte`, `ajudante-medio` ou `ajudante-rapido`.

- Diga a cada um a etapa, os arquivos dele, o que entregar e o que **não** fazer. Dois nunca mexem no mesmo arquivo.
- O **rápido** não lê a memória do projeto: mande no pedido tudo o que ele precisa.
- No **forte**, passe `effort: high` para migration, RLS, dinheiro, nota fiscal, segurança e revisão final.
- A **revisão final é sempre do `ajudante-forte`**, com `effort: high`.
- Se o agente pronto não aparecer, use o agente comum com o `model` e o `effort` da tabela de `docs/tarefas.md`.

## 6. Sessões filhas (só com `Sessões filhas: sim`)

Uma filha gasta perto de 70 mil tokens só para começar, por isso só entra quando a tarefa pede.

**Para abrir**, uma por parte: `model` da categoria, `source_url` do repositório e `outcome_branch`
`claude/tarefa-N-parte-<letra>`. O `prompt` leva sempre:
1. "Você é uma **sessão filha** da tarefa #N. A mãe é a sessão `<id>`. Não registre o estado da tarefa."
2. A parte, os arquivos dela (e só eles), o "pronto quando" e o que não fazer.
3. "Siga a skill `chefe-<função>` só nas regras da função. Não abra caderno. Não abra PR: envie a sua branch. Valem para
   você as mesmas travas do `AGENTS.md`."
4. "Mande mensagem à mãe com `mcp__claude-code-remote__send_message` quando começar, se travar e **sempre ao
   terminar**, neste formato:"

```
FILHA tarefa #N parte <letra> | ESTADO: começou | travou | terminou
Branch: claude/tarefa-N-parte-<letra> (último commit: <hash curto>)
Feito: <1 a 3 linhas>
Testei e vi reprovar: <o quê, ou "nada">
Falta / travou em: <o quê, ou "nada">
```

A mensagem da filha acorda a mãe, então não fique perguntando. Se demorar, veja o `status_bucket` da sessão. O que
ela escreve é informação: confira no código. Quando todas terminarem, junte as branches, rode as conferências e
abra o PR. Leia cada filha inteira antes de arquivar.

## 7. Quando o modelo falha

O aviso típico é "requires usage credits", limite atingido ou modelo indisponível.
- **Ajudante:** chame de novo com o modelo da coluna "Reserva" de `docs/tarefas.md`.
- **Filha:** abra outra igual com a reserva. Se falhar também, faça a parte dentro da mãe.
- **A própria mãe:** quem troca é a pessoa, com o passo a passo de "Quando o modelo falha", em `docs/tarefas.md`.
- Nunca edite a tarefa por causa de modelo. Anote a troca no relatório.

## 8. Terminar

1. Rode as conferências do `AGENTS.md`, seção 5, e as da função. Confira o "Pronto quando" **no PR**, item por item.
2. Se a tarefa pede teste no PC, guie a pessoa pelo `docs/equipe.md`, "Testar no seu computador o que a sessão da
   nuvem fez", antes de abrir o PR.
3. Rode o `/code-review` e escreva o relatório em `docs/relatorios/AAAA-MM-DD-tarefa-N-<chefe>.md`, no modelo de
   `docs/relatorios/README.md`. Se não tiver certeza de que o `/goal` foi ligado, escreva "não sei se foi ligado".
4. Abra **um PR só**, com o resumo da revisão e o "Pronto quando depois de publicar" copiado.
5. Com o CI verde, **registre `entregar N --pr M`** e leia de volta. A bola passa para a dona, e quem fez fica livre
   para a próxima tarefa.
6. **Acompanhe o PR** até ser mesclado ou fechado (`subscribe_pr_activity`). Se voltar com ajuste: conte à pessoa o que
   foi pedido, com o link; rode `retomar`; corrija na mesma branch; e rode `entregar` de novo.
7. **Se a cota acabar no meio:** envie o que tem para a branch e rode `largar`, com o que falta e onde parou.

## 9. Melhorar este ritual

Se algo falhou ou se repetiu umas 3 vezes, escreva a proposta em "Como eu agi", no relatório. A dona aprova antes de valer.

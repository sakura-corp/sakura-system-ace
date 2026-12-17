# Relatório: tarefa #993, chefe segurança

- **Tarefa**: #993, a marca do lote da importação não muda à mão, e o histórico do lote fica fixo
- **Chefe**: segurança
- **Data**: 2026-12-02
- **PR**: https://github.com/sakura-corp/sakura-system-ace/pull/1272
- **Jeito**: com ajudantes

## O que cada agente fez
- **Sessão mãe (chefe de segurança)**: leu a issue, a 0083, a lib da importação, o teste da importação e a matriz de RLS; escolheu o desenho (gatilhos); escreveu a migration 0095, o teste `testar-marca-do-lote.sql` e o comentário na matriz; provou o "reprova antes" pelo CI.
- **Ajudante revisor (forte)**: leu o diff do zero procurando caminho pra burlar os gatilhos ou fluxo que eles quebrassem. Achou 3 coisas (abaixo); as 3 foram conferidas no código antes de mexer.
- **Explorador e ajudante de backend**: não chamados. A leitura cabia em poucos arquivos e a migration é pequena; chamar ajudante só repetiria a mesma leitura.

## Modelos usados
- Planejar, ler, escrever a migration e o teste: sessão mãe, forte (Opus 5.5), esforço médio. A issue pedia o teste e a migration num ajudante forte; ficou na mãe pra não passar o mesmo contexto duas vezes.
- Revisão final: forte (`ajudante-forte`), esforço alto. Sem troca de modelo.

## Sessões filhas
- nenhuma (a issue diz `Sessões filhas: não`).

## Gasto
- **Uso da sessão mãe**: não medido (Claude do PC, PowerShell; não rodei a soma do arquivo).
- **Ajudantes**: 1 (revisor, forte, esforço alto): cerca de 158 mil tokens e 34 ferramentas (via aviso).
- **Sessões filhas**: nenhuma.
- **`/goal`**: não usei (não montei o texto na abertura; esqueci esse passo do ritual).

## O desenho (o porquê)
- **Gatilho em `clientes` e `veiculos`** recusa mudar `importacao_lote_id`: nem pra outro lote, nem de vazio pra preenchido, nem pra vazio, pra qualquer papel (até o dono do banco). Só deixa passar o `on delete set null` de um lote apagado pelo SQL Editor (a 0083 quer isso: "o cliente fica, perde só a marca").
- **Gatilho em `importacao_lotes`**: o lote nasce com a data de agora e sem "desfeito"; depois, só mudam os números e a marca de desfeito (uma vez, na hora, em nome de quem está logado); depois de desfeito, nada muda. Quem importou só vira vazio se o operador for apagado (a chave `on delete set null`).
- **Por que não policy por coluna nem função**: RLS não olha coluna, e `grant` por coluna reabre com um `grant all` futuro. Com o gatilho, a policy da 0083 continua dizendo QUEM e o gatilho diz O QUÊ. O programa não muda (nunca mexe na marca; no lote só grava os números), então não há janela entre o banco e a versão, e o `testar-importacao.sql` passa sem mudança.

## Achados
1. **O da issue (médio, consertado aqui)**: quem tem só o módulo Clientes conseguia gravar a marca de um lote num cliente feito à mão, e o "Desfazer" o apagaria. Caminho: `update clientes set importacao_lote_id = <lote>` pelo PostgREST, aceito pela policy de alteração da 0069. Registrado: esta tarefa e o PR #1272.
2. **Histórico inventado no nascimento (baixo, consertado aqui)**: achado do revisor. Um admin criava, pelo PostgREST, um lote com data antiga ou que já nascia "desfeito" (a policy de insert da 0083 só confere quem importou). Não apagava dado, mas mentia no histórico. O gatilho do lote passou a valer também no insert.
3. **Buraco na numeração (alto, consertado aqui)**: achado do revisor. Comecei na 0097 (a 0095 e a 0096 estão nos PRs abertos #1265 e #1268), e o teste "sem buraco na numeração" (`scripts/atualizar-bancos.test.ts`) reprova. Pior: o "Atualizar o banco" só aplica número maior que o do banco, então aplicar a 0097 antes das outras pularia as duas pra sempre. Agora é a **0095**, a mesma da #1265: quem mesclar depois renumera (como na #1185).
4. **O que fica (baixo, não consertado, é decisão)**: um admin ainda pode marcar um lote como "desfeito" sem desfazer (`update ... set desfeito_em = now(), desfeito_por = <ele mesmo>`). A decisão da issue deixa o programa marcar "desfeito"; o efeito é só o lote não poder mais ser desfeito pela tela (nada é apagado). Fechar isso seria tirar o update direto do "desfeito" e deixá-lo só pra `desfazer_importacao`. Fica pra dona decidir.
5. **Criar cadastro já com a marca (baixo, não consertado, fora da decisão)**: quem tem Clientes pode cadastrar um cliente novo já com a marca de um lote. O "Desfazer" apagaria só esse cadastro que a própria pessoa criou (e ela já pode apagá-lo). Sem dano a dado de outro.

## O que testei e VI reprovar
- `testar-marca-do-lote.sql` no CI **sem a migration** (commit `58e1512e`, rodada 46951921868, job "Matriz de RLS"): reprovou com `FALHOU 1a: <o operador só com Clientes> marcou um cliente feito à mão com o lote (o desfazer o apagaria)`, e foi o único dos 39 testes de migration a reprovar. É exatamente o defeito da issue. Depois da migration: ver a rodada seguinte, na descrição do PR.
- No PC, `atualizar-bancos.test.ts` reprovava com a 0097 (lido no código pelo revisor e confirmado ao renumerar: com a 0095 passam os 75 testes de numeração, versão e erros).

## O que passou sem eu ter visto reprovar
- O `testar-importacao.sql` (importar e desfazer) depois da migration: só vi passar.
- As exceções das chaves `on delete set null` (6a e 6b do teste): só vi passar.

## O que ficou de fora
- `docs/banco.md` sem a linha da 0095: o arquivo não está na lista da issue.
- `src/lib/errors.ts` sem texto novo: os gatilhos já recusam em português (como a `desfazer_importacao`), e a issue só pedia o texto se entrasse uma função nova.
- O teste no programa ("No PC de quem fez"): depende de a dona aplicar a migration no Supabase de teste.
- No PC, `src/schemas/gruposDre.test.ts` reprova por quebra de linha do Windows na 0088. Não é desta tarefa; no CI (Linux) passa.

## O que depende de alguém
- **A dona**: aplicar a 0095 no Supabase de teste (e depois nas lojas, antes da versão). Se a #1265 ou a #1268 entrarem antes, esta renumera (ou elas).
- **Quem testa no PC**: depois de a dona aplicar, o roteiro "No PC de quem fez" da issue (importar a planilha de exemplo, editar um importado, desfazer).
- **A dona**: decidir os achados 4 e 5 (ficaram como proposta).

## Onde parou
Terminei.

## Como eu agi
- **O que a skill me ajudou a fazer**: a regra "achado só vale com o caminho real" me fez conferir os achados do revisor no código antes de mexer; a lista de itens de `docs/licoes.md` me lembrou da trava que precisa enxergar a linha (item 72), que virou o `security definer` dos gatilhos.
- **Onde eu errei ou tive que adivinhar**: escolhi o número da migration pulando os que estão em PR aberto, sem saber que o teste proíbe buraco; o revisor pegou. Esqueci de montar o `/goal` na abertura. Não achei a sessão "Recepção 02/12" pra avisar.
- **O que faltou na skill**: dizer como provar "reprova antes" num PC Windows sem Postgres (aqui foi um commit só com o teste, no CI). E que o CI só roda em PR: o primeiro push sem PR não roda nada, e neste PR o GitHub só disparou depois de fechar e reabrir.
- **Sugestão de ajuste (opcional)**: no ritual, uma linha "migration nova usa o próximo número da `main`, mesmo que esteja em PR aberto; quem mescla depois renumera".

## Renumeração (05/12)
Pedido da dona na revisão de 04/12: a ordem ficou 0095 (#1265, já na `main`) → 0096 (#1268) → **0097 (esta)**. Trouxe a `main`, renomeei pra `0097_marca_do_lote_fixa.sql`, troquei o `insert into schema_versao` pra 97, o `VERSAO_ESQUEMA_ESPERADA` pra 97, o `\ir` e as checagens do `testar-marca-do-lote.sql`, e rodei `npm run gerar-instalacao`. Até a #1268 entrar, o teste "sem buraco na numeração" reprova (falta a 0096); depois de trazer a `main` de novo, ele passa. O código da migration não mudou.

## Rodada de 07/12 (chefe de segurança, de novo)
Pedido: a tarefa inteira de novo, com o PR já aberto e o código aprovado em 04/12. O que faltava era o que a recepção pediu e a regra nova da dona para a numeração.

**O que cada agente fez**
- **Sessão mãe**: leu a issue, o PR e os pareceres da recepção; pôs o `revoke execute` (commit `2a052a0a`); pôs `pg_temp` no `search_path` das 2 funções; renumerou a migration; rodou `typecheck`, `lint` e os testes do programa no PC.
- **Ajudante revisor (forte)**: leu o diff do zero contra a `main`. Confirmou que o gatilho continua disparando depois do `revoke` (o Postgres só confere o `execute` ao criar o gatilho), que o `proconfig` grava `search_path=public, pg_temp` como a checagem 7 espera, e que a migration segue idempotente. Achou 1 defeito de texto: o `expectativas.csv` ainda dizia "0095" (consertado).
- **Explorador e caçador de segredo**: não chamados. O diff desta rodada só tem SQL e números, sem variável de ambiente nem credencial.

**Achados desta rodada**
6. **Função de gatilho executável por qualquer um (baixo, consertado)**: achado da recepção. As 2 funções são `security definer` e tinham `execute` para `public`, `anon` e `authenticated`. Caminho real: chamar uma função de gatilho fora de um gatilho dá erro no Postgres, então não havia dano. É endurecimento. Agora tem `revoke execute`, e a checagem 7 confere com `has_function_privilege`.
7. **`pg_temp` fora do `search_path` (baixo, consertado)**: achado da recepção. Sem `pg_temp` no fim da lista, o Postgres procura tabela temporária **antes** de `public`, e o corpo das funções usa `importacao_lotes` e `operadores` sem schema. Caminho real: para tirar proveito, alguém precisa criar uma tabela temporária na mesma conexão, e o app (PostgREST) não roda SQL solto. É endurecimento. Agora fica `set search_path = public, pg_temp`, e a checagem 7 procura esse valor.

**Numeração**: pela regra da dona de 07/12 (as migrations da leva 8 entram na ordem de quem ficar pronto, cada uma com o próximo número livre da `main`), esta passou de 0097 pra **0096**. A `main` termina na 0095. Mudaram: o nome do arquivo, o `insert into schema_versao` (96), o `VERSAO_ESQUEMA_ESPERADA` (96), o `\ir` e as checagens do teste, o texto do `expectativas.csv` e a `instalacao-completa.sql` (gerada de novo). Se outra migration da leva entrar antes, esta renumera de novo.

**O que testei e VI reprovar**
- O teste "sem buraco na numeração" (`scripts/atualizar-bancos.test.ts`) reprovava no CI com a 0097 (a recepção registrou no PR). Com a 0096, passam os 40 testes do arquivo no PC.
- As checagens novas do `testar-marca-do-lote.sql` (revoke e `pg_temp`) **não vi reprovar**: o PC não tem Postgres, e elas rodam no CI. Fica a conferir na rodada do CI deste commit.

**O que ficou de fora**
- Os achados 4 e 5 seguem como proposta para a dona.
- `docs/banco.md` segue sem a linha da migration: não está na lista de arquivos da issue.
- As linhas antigas deste relatório falam em 0095 e 0097. Ficaram como estavam, porque contam o que aconteceu em cada dia.

**O que depende de alguém**
- **A dona**: aplicar a 0096 no Supabase de teste e decidir os achados 4 e 5. Mesclar é com a dona (tem migration).
- **Quem testa no PC**: o roteiro "No PC de quem fez" (importar, editar, desfazer), depois de a dona aplicar.

**Como eu agi**: a skill me fez conferir o caminho real dos 2 achados da recepção antes de mexer, e por isso eles ficaram registrados como baixa gravidade (endurecimento). Faltou na skill dizer o que fazer quando a tarefa já tem PR aberto e aprovado: aqui a tarefa virou "terminar o que a recepção pediu", não "fazer de novo".

## Rodada de 15/12 (chefe de segurança, o parecer de 14/12)
Pedido: a tarefa inteira de novo. O código já estava aprovado; o parecer de 14/12 pedia (1) varrer os textos "0095" e (2) o teste no PC.

**O que cada agente fez**
- **Sessão mãe**: leu a issue, o PR e os pareceres; trouxe a `main` (25 commits); varreu "0095"; aplicou a regra nova do `AGENTS.md` (#1298, sem nome de pessoa no público) nos arquivos do PR; rodou as checagens no PC; fez o teste no programa contra o `ssace-teste`.
- **Ajudantes**: nenhum. A varredura cabia em 6 arquivos, o diff desta rodada é só de comentários, e o teste no programa precisa de uma sessão com o navegador e o login.

**A varredura do "0095"** (critério 1 do parecer, um a um)
- Migration, teste SQL, `expectativas.csv` e o trecho da 0096 na `instalacao-completa.sql`: **nenhum** "0095" (nem "0097").
- Na `instalacao-completa.sql`, as 4 ocorrências de "0095" são da `0095_contas_pagar_fornecedor.sql` (#1229), que já está na `main`. Legítimas.
- Neste relatório, as linhas de 02/12 e 05/12 citam 0095 e 0097 porque contam o que aconteceu em cada dia (ver "Rodada de 07/12"). Legítimas.
- A `main` termina na 0095, então a 0096 segue certa.

**Nome de pessoa** (regra nova da `main`): a migration, a matriz e este relatório passaram a usar "a dona", "quem testa no PC" e "a recepção". Só comentários mudaram; `instalacao-completa.sql` gerada de novo. A cidade no cadastro de exemplo do teste SQL ficou: é a mesma dos 36 testes SQL da `main`.

**O teste no programa** (contra o `ssace-teste`, já na 96; login de administrador feito por quem testa no PC, o resto clicado pela sessão)
1. **Importar** `supabase/exemplo/importar-clientes-exemplo.csv`: lido como Latin-1; "21 cliente(s) e 20 veículo(s) entraram", 3 linhas com problema (as de propósito da planilha). Print: `tarefa-993/1-importou.jpg`.
2. **Editar** um importado (José Antônio Pereira, telefone para (16) 98888-7777) e salvar: salvou sem erro. Print: `tarefa-993/2-editou-telefone.jpg`.
3. **Mudar a marca à mão** (o ataque da issue), pelo cliente do Supabase do próprio programa, como administrador:
   - marcar um cliente feito à mão (Mariana Costa) com o lote: **recusado**, "A marca da importação não pode ser mudada…";
   - tirar a marca de um importado: **recusado**, mesma mensagem;
   - mudar a data do lote: **recusado**, "O histórico da importação não pode ser mudado…".
   Lido de novo depois: nada mudou.
4. **Desfazer**: "Saíram 21 cliente(s) e 20 veículo(s)". Sobraram os mesmos 16 de antes (15 na lista mais o "Consumidor"), nenhum com marca; a Mariana Costa ficou. Print: `tarefa-993/3-desfez.jpg`.

**O que testei e VI reprovar**
- O ataque da issue (item 3 acima) **reprova no banco de teste com a 0096**. O "reprova antes da migration" segue sendo a rodada do CI de 02/12 (commit `58e1512e`).
- As checagens do revoke e do `pg_temp` (checagem 7): ainda **não vi reprovar**; só passar no CI.

**O que ficou de fora**
- `docs/banco.md` sem a linha da 0096 (não está na lista da issue; pedido do parecer de 07/12 da recepção, fica pra dona dizer se entra aqui).
- Os achados 4 e 5: comportamento conhecido, aceito pela dona (07/12 e 14/12).

**O que depende de alguém**
- **A dona**: aprovar e mesclar (tem migration), primeira da fila (0096). Nada a aplicar: a 0096 já está no `ssace-teste`.

**Onde parou**: terminei.

**Como eu agi**: a skill me lembrou de conferir o caminho real, e por isso o teste no programa incluiu o ataque da issue, não só o roteiro feliz. O que tive que adivinhar: se a regra nova de nomes vale pros relatórios antigos (a `main` ainda tem 218 com nome); apliquei só nos arquivos deste PR. O login do Supabase de teste caiu por uns minutos (erro 526) e o programa mostrou "Sem conexão com a internet"; vale uma linha no caderno de testes. Não achei a sessão "Recepção 15/12" pra avisar.

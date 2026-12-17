# Relatório: tarefa #1195, chefe backend

- **Tarefa**: #1195, correção de valor mais firme (taxa no cartão, Receber com trava, várias contas, textos)
- **Chefe**: backend
- **Data**: 2026-12-03
- **PR**: https://github.com/sakura-corp/sakura-system-ace/pull/1280
- **Jeito**: com ajudantes

## O que cada agente fez
- **Sessão mãe** (chefe backend): leu a issue e planejou. Escreveu os testes antes do código e
  escreveu a migration (`testar-correcao-mais-firme.sql`, `0095`). Fez o código de `src/lib`
  (Receber pela função nova, taxa da maquininha depois da correção, mensagem do e-mail inválido),
  a marca do Caixa por `correcao_id` (`metricasCaixa.ts`), a versão do esquema, o
  `gerar-instalacao` e a documentação (`docs/banco.md`, `docs/modulos.md`).
- **Ajudante das telas** (médio): os textos e as telas, cada item com teste visto reprovar.
  - O aviso pra quem não é gerente e a #1184 citada no aviso de comissão.
  - A garantia com o valor pago menos a devolução (`valorPagoDaOrdem`).
  - "Abatida na correção da OS N" em Contas a Receber e na ficha do cliente
    (`contaAbatidaNaCorrecao`).
  - O usuário do operador recusa espaço, acento e símbolo antes de salvar (`src/schemas/operador.ts`).
- **Revisor** (forte, esforço alto): leu o diff do zero e deixou 6 achados (resumo no PR). O
  achado 2 foi corrigido com teste: a taxa agora usa o valor da Entrada lançada, não a conta
  refeita pelos totais. Os outros estão abaixo, em "O que ficou de fora".

## Modelos usados
- Ler a issue e planejar, migration, `src/lib`: forte (Opus 5.5), sessão mãe, esforço médio
- Regras e textos das telas: médio (Sonnet), esforço padrão
- Revisão do zero do diff: forte (Opus), esforço alto
- Nenhuma troca por falha. Os agentes prontos `ajudante-*` não apareceram (a sessão abriu num
  checkout antigo, sem `.claude/agents/`): usei o agente comum com o modelo da tabela.

## Sessões filhas
- nenhuma (a issue diz `Sessões filhas: não`)

## Gasto
- **Uso da sessão mãe** (arquivo, medido antes do relatório e do PR final): 107 respostas.
  Entrada 218, cache criado ~226 mil, cache lido ~21,6 milhões, saída ~86 mil.
- **Ajudantes** (arquivo):
  - telas: 40 respostas, cache criado ~94 mil, lido ~3,9 milhões, saída ~27 mil;
  - revisor: 37 respostas, cache criado ~161 mil, lido ~4,3 milhões, saída ~24 mil.
  - Pelo aviso de fim: telas 128 mil, revisor 164 mil.
- **Sessões filhas**: nenhuma
- **`/goal`**: não usei. O pedido veio pronto pra fazer até o PR, e eu não mostrei o texto do
  `/goal` na primeira mensagem (falha minha; ver "Como eu agi").

## O que testei e VI reprovar
- **Banco** (`supabase/scripts/testar-correcao-mais-firme.sql`): no 1º commit, só com o teste, o CI
  reprovou com `function "receber_conta_receber(...)" does not exist`. Com a migration, passou no CI
  ("Os 39 testes de migration passaram"). O teste cobre:
  - a forma de pagamento desconhecida recusada sem gravar nada;
  - a Entrada e a Devolução ligadas à linha do histórico;
  - as duas contas de correção pendentes, abatidas numa correção só, as duas no histórico;
  - o Receber de quem só tem Contas a Receber;
  - **receber uma conta que uma correção mudou no meio: recusado com SKMUD, sem lançar nada**;
  - receber de novo, a conta zerada, valor zero e sem permissão: recusados.
- **Programa**: os 10 testes novos de `src/lib`/`src/schemas` reprovaram aqui antes do código
  (taxa no cartão, Receber numa chamada só, marca pela ligação, e-mail em português). No CI,
  reprovaram no `typecheck`. Depois, todos passam.
- **Taxa pelo valor da Entrada** (achado 2 do revisor): o teste do meio centavo reprovou
  (`p_valor_bruto` 4,99 em vez de 5) e passou depois do conserto.
- **Telas** (relato do ajudante, conferido no diff): cada item com teste visto reprovar. Os testes
  da "Abatida…", do aviso #1184, do texto do gerente, da garantia e do usuário do operador.
  Na ficha, ele deixou o R$ 0,00 aparecer de propósito e o teste reprovou.

## O que passou sem eu ter visto reprovar
- O teste F16 (a Entrada da conta do faturamento não leva marca de correção) e o C3 (o lançamento
  do faturamento não fica marcado): reprovaram junto com o resto, porque a função não existia, mas
  não por quebrar essa regra de propósito.
- O preenchimento das ligações do que a `0092` já gravou (passo 5 da migration): **não tem teste**
  (achado 5 do revisor).

## O que ficou de fora
- **O aviso "a taxa da maquininha não foi guardada" não aparece na tela** (achado 1 do revisor).
  A função devolve `avisoTaxa`, mas mostrar exige uma linha em
  `src/pages/ordens-servico/OrdensServicoPage.tsx`, fora da lista de arquivos da issue. Pela regra,
  parei e deixei para a dona decidir.
- **Cruzamento de travas** (achado 3): se o Receber e uma correção da mesma OS se cruzarem no mesmo
  instante, o Postgres pode derrubar uma com "deadlock". Não sai dinheiro errado (tudo volta atrás),
  e a tela mostra a mensagem de travamento em vez do "atualize a tela". Travar a OS antes no
  Receber pediria permissão de OS a quem só tem Contas a Receber; não fiz.
- **Período de transição** (achado 4): uma loja ainda na versão anterior que receber uma "Diferença
  da correção" depois da migration grava a Entrada sem a ligação. Até a migration rodar de novo, o
  Caixa novo conta essa Entrada como venda (custo de novo no dia). Rodar a `0095` de novo depois que
  todas as lojas atualizarem resolve (está na migration e no `docs/banco.md`).
- **Conta do faturamento que a correção leva a R$ 0,00** (achado 6, pré-existente da #1182): fica
  "pendente" com zero e não dá pra receber. Não mexi (regra de acerto da #1182, fora do escopo).
- A diferença paga agora no **crédito é sempre à vista (1x)**: a janela não pergunta parcelas.
- Os passos "No PC de quem fez" do Pronto quando: só depois que a dona aplicar a migration no
  Supabase de teste.

## O que depende de alguém
- **A dona**:
  - aplicar a migration **`0095`** (sem `versao-minima-do-programa`; aplicar **antes** da versão do
    programa);
  - a `0095` também está nos PRs #1265 e #1272 (e a `0098`/`0097` nos #1268/#1279): quem entrar
    depois renumera, e a ordem é dela;
  - decidir o achado 1 (mostrar o aviso da taxa: uma linha fora da lista);
  - rodar a `0095` de novo depois que todas as lojas atualizarem (achado 4).
- **Quem testa no PC**, depois que a dona aplicar: os 4 testes "No PC de quem fez", com login de gerente.

## Onde parou
Terminei. O PR fica esperando a revisão da dona. A CI do último commit estava rodando quando este
relatório foi escrito.

## Como eu agi
- **O que a skill me ajudou a fazer**:
  - a regra "teste visto reprovar" me fez subir o teste de banco sozinho primeiro e ver o CI
    reprovar (não há Postgres neste PC);
  - a lista de arquivos da issue me fez parar no `OrdensServicoPage.tsx`.
- **Onde eu errei ou tive que adivinhar**:
  - escolhi `0098` pensando nos PRs abertos, e o teste do "Atualizar o banco" (sem buraco na
    numeração) reprovou: voltei pra `0095`;
  - não mostrei o `/goal` na primeira mensagem;
  - a "Recepção" do dia não estava nas sessões do PC, então não avisei ninguém;
  - neste PC (Node 26) os testes de tela só rodam com `NODE_OPTIONS=--no-experimental-webstorage`.
- **O que faltou na skill**:
  - dizer que o número da migration precisa ser o próximo da `main` (sem buraco), mesmo com PRs
    abertos usando ele;
  - dizer como avisar a Recepção no Claude do PC.
- **Sugestão de ajuste (opcional)**: na seção 3 da `chefe-backend`, "Migration nova": acrescentar
  "número = o próximo da `main` (o `atualizar-bancos.test.ts` reprova buraco); colidir com PR aberto
  é normal, quem entra depois renumera".

## Rodada do parecer de 14/12 (achados 1 a 5)
- **1. Receber a menos**: o banco recusa sem a escolha. "Continua a receber" (o que a janela já
  traz escolhido) deixa a própria conta pendente com o saldo e cria uma linha recebida
  (`recebimento_parcial`) com a Entrada; "Abater o restante" só com o clique, registrando quanto,
  quem e quando; a mais só com a caixinha marcada (`valor_excedente`). Por que a parte recebida é a
  linha nova, e não o saldo: a conta do faturamento é uma só por OS (índice da `0092`), e a correção
  da OS continua achando ela pendente com o saldo (caso H26/H27).
- **2. Taxa no Receber**: o Receber no cartão grava a taxa (o mesmo gravador do faturamento, que
  saiu de `ordensServico.ts` pra `taxasMaquininha.ts`); se falhar, a tela de Contas a Receber
  avisa. A tela da OS agora mostra o aviso da taxa da correção. Policies: quem só tem Contas a
  Receber lê a tabela de taxas e grava a taxa só de Entrada de conta a receber.
- **3. Operador**: vem do login nas duas funções (`receber_conta_receber` não recebe mais
  operador; o `p_operador` da correção é ignorado).
- **4. Forma**: o Receber aceita só as 6 formas que a janela oferece (as 4 da correção mais
  transferência e outro, que a tela de Contas a Receber já tinha); vazia recusa.
- **5. Conflito com a `main`**: resolvido no merge (a tela de Contas a Receber da `main`, com o
  filtro da OS da #1252, mais a conta "Abatida" deste PR). O teste "sem buraco na numeração"
  continua reprovando até a fila (`0096` a `0098`) entrar.
- **Visto reprovar**: cada teste novo (H1 a H28 no SQL; `contasReceber.test.ts`,
  `ReceberContaModal.test.tsx`, `ContasReceberPage.visual.test.tsx`,
  `OrdensServicoPage.avisoTaxa.test.tsx`, `contas.test.ts`) reprovou antes do conserto; no SQL,
  cada conserto desfeito de propósito (escolha a menos, excedente, forma, policy da taxa,
  operador) fez o teste certo reprovar.

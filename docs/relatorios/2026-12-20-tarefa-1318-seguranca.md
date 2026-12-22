# Relatório: tarefa #1318, chefe segurança

- **Tarefa**: #1318, L9 · Onda 0 · 0.3: "Sair de todos os aparelhos" e senha trocada derrubam a sessão
- **Chefe**: segurança
- **Data**: 2026-12-20
- **PR**: https://github.com/sakura-corp/sakura-system-ace/pull/1398
- **Jeito**: com ajudantes

## O que cada agente fez
- **Sessão mãe**: leu a issue e os comentários e planejou. Escreveu a migration 0103, a mudança na Edge Function `redefinir-senha-operador`, a função `sairDeTodosOsAparelhos` (com os testes escritos antes, vistos reprovando), o teste SQL e o papel novo na matriz de RLS. Também fez a quebra de propósito no CI, consertou 7 dos 10 achados do revisor e escreveu este relatório.
- **Explorador** (rápido): listou, no estado final das migrations, as policies, as funções `security definer` e as views que **não** passam pelas 7 funções de permissão. Achou o bucket de XML das notas (que já é a #1364), a view `estoque_saldos` e os ramos `id = auth.uid()`.
- **Revisor** (forte): fez a revisão adversarial do diff e trouxe 10 achados (abaixo). A sessão mãe conferiu cada um no código antes de mexer.

## Modelos usados
- Ler, planejar, escrever, provar e relatar: sessão mãe, forte (Opus 5.5), esforço baixo
- Achar os arquivos (policies e views fora das 7 funções): `ajudante-rapido`, esforço do agente
- Revisão final do diff: `ajudante-forte`, esforço alto
- Nenhuma troca de modelo.

## Sessões filhas
- nenhuma (a issue diz "Sessões filhas: não")

## Gasto
- **Uso da sessão mãe** (via arquivo, medido antes do commit deste relatório): 102 respostas; entrada 208, cache criado 231 mil, cache lido 20,4 milhões, saída 90 mil.
- **Ajudantes** (via arquivo): explorador rápido, 11 respostas, cache criado 91 mil, cache lido 712 mil, saída 21 mil. Revisor forte, 49 respostas, cache criado 177 mil, cache lido 6,1 milhões, saída 50 mil.
- **Sessões filhas**: nenhuma
- **`/goal`**: não usei. A tarefa veio pedida inteira na primeira mensagem, então não mostrei o texto do `/goal` pra colar. Erro meu: o ritual manda mostrar.

## O que foi feito
- **Migration 0103** (número provisório, renumerar no merge):
  - coluna nova `operadores.sessoes_validas_desde`;
  - as 7 funções de permissão (e a view `estoque_saldos`, que filtra à mão) recusam o crachá (token) com `iat` anterior a essa hora;
  - 3 funções gravam a hora: `sair_de_todos_os_aparelhos` (o próprio operador), `encerrar_minhas_outras_sessoes` (depois da troca da própria senha) e `encerrar_sessoes_do_operador` (só a função de serviço);
  - um gatilho impede mudar a hora pela API, e o operador cadastrado pela API já nasce com ela.
- **Edge Function**: a ação "redefinir" grava a hora antes de trocar a senha, e de novo depois. A ação "confirmar-troca" grava a hora do crachá de quem chama.
- **Programa** (`src/lib/operadores.ts`):
  - `sairDeTodosOsAparelhos()` faz 3 passos: `signOut('others')`, depois o banco, depois sai deste aparelho;
  - `confirmarTrocaSenha()` renova o crachá antes de confirmar.
- **Tolerância**: a regra é `to_timestamp(iat) >= hora`. O crachá do mesmo segundo, emitido antes da fração, é recusado (lado seguro). As duas horas vêm do servidor (o `now()` do banco e o `iat` do servidor de login), então o relógio do aparelho não entra na conta.

## Achados (da revisão e do explorador)
1. **Alta, consertado**: a matriz reprovaria com o operador a mais no cenário. O CI mostrou as 22 células, todas de +1 em `operadores` e `operador_lojas`, e o `expectativas.csv` foi atualizado com elas. Registro: PR.
2. **Média, consertado**: a view `estoque_saldos` (0073) não passava pela trava. Um crachá velho lia o saldo da loja. Agora tem a mesma conferência, e a matriz prova (o `login_velho_a` lê 0). Registro: PR.
3. **Média, consertado**: no "confirmar-troca", um PC que entrou com a senha temporária **depois** deste continuava valendo até 1 hora. Agora o crachá é renovado antes de gravar a hora. Registro: PR.
4. **Baixa a média, consertado**: as janelas de corrida em "sair de todos" e em "redefinir", quando um aparelho renova o crachá no meio. Mudei a ordem dos passos e a "redefinir" grava a hora 2 vezes. Registro: PR.
5. **Média, consertado**: 4 das 7 funções nunca eram testadas com crachá velho. Agora o teste chama as 7 direto, com o crachá de 1 s antes e de 1 s depois. Registro: PR.
6. **Baixa, fica de fora (arquivo fora da lista)**: o PC aberto vê listas vazias na hora, mas só mostra a tela de login quando a renovação do crachá falha, em até ~1 hora. Também não há botão "Sair de todos os aparelhos" em nenhuma tela. Registro: pergunta no PR.
7. **Baixa, consertado**: um crachá já morto chamava `sair_de_todos_os_aparelhos` e derrubava o dono em laço. Agora exige crachá válido.
8. **Baixa, consertado**: dava pra apagar e recriar o operador pela API com a hora nula. Agora o gatilho de INSERT grava `now()`.
9. **Baixa, consertado**: `sessao_do_operador_vale` usa `create or replace`, sem drop. Toda policy passa por ela, e o drop no meio de uma reaplicação fora de transação derrubaria as lojas por um instante.
10. **Baixa, no roteiro**: a Edge Function nova só pode ser publicada **depois** da 0103 aplicada.

Também fora da tarefa, e anotados no PR:
- o bucket `notas-fiscais` aberto (já é a #1364; ele também não passa pela trava de crachá);
- `registrar_computador` (0063), que só confere `ativo`;
- a leitura da própria linha em `operadores` e `operador_lojas`.

Nenhuma credencial encontrada; a varredura de segredo do CI passou.

## O que testei e VI reprovar
- **Quebra de propósito no CI**: na branch `claude/tarefa-1318-quebrado-de-proposito`, a `sessao_do_operador_vale` devolvia sempre verdadeiro. O `test:sql` reprovou com `FALHOU (B1): crachá 1 s antes leu 1 arquivo(s), esperado 0` (run 50709173672).
- **Teste do programa**: os 3 testes de `sairDeTodosOsAparelhos` e os 2 de `confirmarTrocaSenha` reprovaram antes do código (a função não existia, a ordem estava errada) e passaram depois.
- **Matriz**: reprovou as 22 células do operador a mais antes de eu atualizar o CSV.
- **Sem a quebra** (run 50713063510): a matriz conferiu as **2684 células** (11 papéis), e a coluna `login_velho_a` bateu com a do `inativo_a` em todas. O `test:sql` passou os **48** testes, inclusive o `testar-sessoes-validas.sql`.

## O que passou sem eu ter visto reprovar
- As seções novas do teste SQL (de J a L: crachá morto, as 7 funções uma a uma e o cadastro pela API) passaram de primeira. Não quebrei de propósito cada uma delas.
- A Edge Function não tem teste automático (o `index.ts` não roda fora do Supabase). Ela foi conferida por leitura.

## O que ficou de fora
- **O botão "Sair de todos os aparelhos" e a tela de login na hora** no PC aberto: os dois mexem em arquivos fora da lista da issue ("parar e perguntar à dona"). A função `sairDeTodosOsAparelhos` está pronta pra eles.
- **O passo 1 da issue**: conferir no `ssace-teste` se a troca de senha já derruba a sessão velha. Não tenho acesso ao banco. Pela leitura do servidor de login do Supabase (de memória, sem confirmar), ele apaga a renovação dos outros aparelhos, mas o crachá que já está na mão vale até 1 hora. Por isso a issue não encolhe.
- **No Windows, 8 testes de outras partes falham** (os ganchos do git, conexão, grupos do DRE e uma regra de lint). Não têm relação com esta tarefa; no CI (Linux) passam.

## O que depende de alguém
- **A Sofia**:
  - aplicar a 0103 no `ssace-teste` (renumerada na hora do merge);
  - publicar a Edge Function **depois** da migration;
  - decidir o botão e a tela de login na hora;
  - mesclar.
- **Quem testa no PC**: seguir o roteiro de ensaio do PR, com cada papel da matriz.

## Onde parou
Terminei. O PR está aberto e não foi mesclado.

## Como eu agi
- **O que a skill me ajudou a fazer**:
  - a regra "achado só vale se o caminho for real" me fez rastrear a renovação do crachá, que sozinha desfazia o "sair de todos" em 1 hora;
  - a matriz de RLS deu a prova mais forte, com um papel a mais e todas as células.
- **Onde eu errei ou tive que adivinhar**:
  - um script de edição em JavaScript trocou `$$` por `$` (o `replace` do JS trata `$$` como especial), e a instalação quebrou no CI;
  - adivinhei o comportamento do servidor de login do Supabase ao trocar a senha (não dá pra provar sem banco);
  - não mostrei o `/goal`.
- **O que faltou na skill**: um jeito de rodar o `test:sql` e a matriz no Windows. Sem Postgres local, cada tentativa custou uma rodada inteira de CI (~10 min).
- **Sugestão de ajuste (opcional)**: no ritual, dizer que a "quebra de propósito" pode ir numa branch descartável com `workflow_dispatch`, sem sujar o PR. Funcionou bem aqui.

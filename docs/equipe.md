# Como contribuir com o SSACE

Guia curto de contribuição ao `sakura-corp/sakura-system-ace` (repositório **público**). O manual
completo da equipe — onboarding, acessos, roteiros passo a passo e as histórias de cada regra —
está no repositório privado `caranovavidanova/sakura-corp` (arquivo `EQUIPE.md`). Nada pessoal, de acesso ou
de preço entra neste repositório: ele é público, e apagar depois não resolve (fica no histórico
do Git). Regras completas: seção 0 do `PROJETO_STATUS.md`.

## O trabalho, em resumo

- **Escopo**: o programa das lojas, sempre contra o **Supabase de teste**
  (`docs/supabase-de-teste.md`), nunca o banco de uma loja.
- **Uma branch e um PR por tarefa**, com `Closes #N` na descrição. Commits pequenos, mensagem em
  português dizendo o que mudou.
- **Todo PR espera a aprovação da responsável pelo projeto**; revisão de colega não é exigida
  (`docs/revisao-cruzada.md`). Antes de pedir a revisão, rodar o `/code-review` e colar o resumo
  no PR (a revisão gasta a cota de quem fez).
- **Nunca mesclar** um PR (nem o próprio), nem mexer direto na `main`. Exceção: o plantão de
  documentação, descrito no manual completo.
- **Não publicar, não liberar versão, nem disparar o "Atualizar o banco".** Não rodar SQL nem
  migration em Supabase de loja, de produção **nem de teste**: migration nova vai no PR e a
  responsável aplica (regra única: `docs/supabase-de-teste.md`, "Quem aplica migration").
- **Não mexer em versão publicada, tag, secret, cofre (environment), regra do repositório
  (ruleset) nem configuração**, nem por um workflow novo ou modificado.
- **Não mexer no "Onde parou"** do `PROJETO_STATUS.md` (é da responsável pelo projeto). O
  andamento vai na descrição do PR.
- **Não adicionar à sessão o repositório privado da empresa.**
- **Fora do código, um passo por vez**: onde clicar, o que deve aparecer, esperar confirmar antes
  do próximo. Programar e ajustar código é com o Claude; o resto, a pessoa faz guiada.
- **Quando a tarefa disser o nome ou o número**: ler a issue inteira, explicar em português
  simples o que ela é, o que o Claude vai fazer sozinho e o que a pessoa vai precisar fazer, e só
  então começar.

## Primeiro dia (técnico)

- **Pré-requisitos**: Git, **Node.js 22** (22.12 ou mais nova da linha 22, a mesma do CI) e
  GitHub CLI. No Windows, também o **Visual C++ Redistributable** (x64, do site da Microsoft):
  sem ele o `npm install` pode parar no Electron com `ERR_DLOPEN_FAILED`.
- **Clonar** (não baixar como ZIP): `gh repo clone sakura-corp/sakura-system-ace`.
- `npm install` na pasta (na primeira vez demora uns minutos). Isso também liga as **travas de
  segredo** do Git (`.githooks/`), que barram uma chave antes de ela sair do computador.
- Criar o **`.env`** copiando o `.env.example` (`copy .env.example .env` no PowerShell;
  `cp .env.example .env` no Git Bash e no Mac). As chaves do Supabase de teste chegam por canal
  privado — ver o manual completo. **O `.env` nunca vai pro GitHub**: o `.gitignore` já ignora ele.
- `npm run dev` abre o programa; entrar com o **login de teste**. Se aparecer a tela pedindo o
  endereço do Supabase, o `.env` ficou errado: **não preencher nada**, voltar ao passo do `.env`.
- No Windows (PowerShell), se aparecer *"a execução de scripts foi desabilitada neste sistema"*,
  trocar `npm` por **`npm.cmd`** em todos os comandos.
- No Mac o programa abre igual, mas é feito pra Windows (impressora, instalador, atualização
  automática): o que só funcionar no Windows vai anotado na descrição do PR.
- **Primeira tarefa de quem entra**: montar o próprio caderno (`segundo-cerebro`) — roteiro no
  manual completo.

## Começar uma tarefa

1. Abrir o Claude **dentro da pasta do repositório** e dizer só o nome ou o número da tarefa.
2. O Claude confere quem é, abre o caderno da pessoa, lê a issue inteira e os comentários, e
   explica em português simples: o que é a tarefa, o que ele faz sozinho e o que a pessoa vai
   precisar fazer.
3. O nome da pessoa na tarefa (responsável) quem põe é o `pegar`, que o Claude roda **antes do passo
   2** (`docs/tarefas.md`): sem isso, as horas da tarefa não contam pra ela no painel.
4. `git pull` na `main`, criar a **branch da tarefa** e programar, seguindo a seção 3 do
   `PROJETO_STATUS.md` e o `docs/estrutura.md`. Antes de mexer num módulo, ler o que o
   `docs/modulos.md` diz dele.
5. Rodar as conferências (abaixo), conferir o "Pronto quando" da tarefa item por item, abrir o
   PR e avisar a responsável pelo projeto, que aprova. **Não mescla.**
6. Se ela pedir mudança: ajustar na mesma branch, rodar as conferências de novo, enviar e pedir
   a revisão de novo. CI vermelho: ler o erro, consertar e enviar — nunca desligar ou pular um
   teste pra ficar verde.

## Conferências antes do PR

| Comando | O que confere |
|---|---|
| `npm run typecheck` | os tipos do TypeScript |
| `npm run lint` | as regras de escrita do código |
| `npm run test:fusos` | os testes automáticos, rodados em dois fusos horários (pega erro de dia de calendário) |
| `npm run contraste` | o contraste das cores, pelo código |
| `npm run contraste:telas` e `npm run largura:telas` | quando a tarefa mexe numa tela: abrem o programa e medem cor e largura de verdade |

Mudou alguma coisa do Electron (`electron/`)? Também `npm run test:electron`. O painel tem as
conferências dele (manual do escritório).

## Testar no próprio PC o que a sessão da nuvem fez

A sessão do botão "Começar com o Claude" roda na nuvem: escreve o código e abre o PR, mas não
alcança o seu computador. A sessão diz **qual caso é** (A ou B), **o nome exato da branch** e o que
rodar ou clicar. **Um passo por vez**; em qualquer passo, se aparecer *error*, *fatal* ou *would
be overwritten*, **não apague nada**: copie a mensagem pra sessão e espere.

1. Abrir o terminal e ir pra pasta do projeto (`cd sakura-system-ace`). Pra colar no Git Bash:
   **botão direito → Paste** (o `Ctrl+V` não cola ali).
2. Trazer a branch: `git fetch origin` e `git switch <branch>` (deve aparecer *"Switched to a new
   branch"*). Se o nome não mudar ou aparecer *"fatal: only one reference expected"*, o comando
   chegou embaralhado ao colar: **digite à mão**.
3. `npm install` (na primeira vez demora uns minutos; no PowerShell, `npm.cmd install`).
4. **Caso A, só testes automáticos**: não precisa do banco de teste nem do `.env`. Rode o comando
   que a sessão disser. Se a tarefa pede **ver reprovar**: primeiro `git switch main`, `git pull`
   e o comando (devem aparecer os testes reprovando); depois `git switch <branch>` e o comando de
   novo, tudo passando.
5. **Caso B, abrir o programa**: precisa do banco de teste (`.env` do "Primeiro dia", acima).
   `npm run dev`, entrar com o **login de teste** e seguir o roteiro curto que a sessão mandou, um
   passo por vez. **Teste de permissão é sempre com o login do perfil, nunca com o seu**: o seu vê
   tudo, e o teste passaria sem provar nada. Pra fechar: `Ctrl+C` no terminal.
6. Levar o resultado pro PR: mandar o print ou o texto **pra conversa com a sessão da nuvem**;
   ela põe na descrição do PR e no relatório. Antes de mandar o print, conferir que **não aparece
   o `.env`, a chave, o endereço do Supabase nem o login ou senha de teste**.
7. Voltar pra `main`: `git switch main`.

## As três portas

Tudo entra por uma delas, e por nenhuma outra.

1. **Ideia solta** (um vídeo, um print, um "e se…"): digite `/ideia`. Vira uma issue curta com a
   etiqueta `ideia`, lida na revisão do mês. Ideia sobre empresa, dinheiro, preço, sócios, dado
   pessoal ou senha não entra aqui: leve direto à responsável pelo projeto.
2. **Planejar**: só a responsável pelo projeto, com o Claude, pela skill `nova-tarefa`. Exceção,
   só nos projetos secundários: lá, com a proposta aprovada, quem guia também escreve as tarefas
   (ver o manual completo).
3. **Fazer**: o botão "Começar com o Claude" do painel.

## Tamanho da leva

- A leva tem **só as tarefas que cabem no tempo de revisar**; quando acaba, congela, todo mundo
  testa e só então vem a próxima.
- O teste no programa de verdade fica pro **dia de teste do fim de semana**: o PR entra no meio
  da semana com o CI verde e a revisão do Claude. Por isso o "Pronto quando (depois de publicar)"
  do PR precisa dizer exatamente o que testar.
- **Antes de abrir o PR, testar no próprio PC** o que a tarefa pede em "No PC de quem fez" e
  anotar no PR o que viu. Tudo que for testado sai da lista dela.
- **Um PR pequeno por tarefa**: uma tarefa que cresceu demais vira duas, em vez de um PR enorme.
- PR esperando revisão **não é atraso de ninguém**: é o ritmo combinado.

## Sessão na nuvem (resumo)

- Conta do GitHub e conta do Claude: as da Sakura. Ligar o GitHub ao Claude em
  https://claude.ai/connect-github; **não instalar nada na organização** (já instalado).
- Ambiente `sakura`, **Network access Total**, **variáveis e segredos sempre vazios**, setup
  script vazio. Abrir a sessão com o repositório `sakura-corp/sakura-system-ace` e o modo **Auto**,
  se aparecer.
- **Acompanhar o próprio PR** logo depois de abrir: a revisão, os comentários e o resultado do CI
  chegam sozinhos na sessão. **`/code-review` é obrigatório antes de abrir o PR**, grande ou
  pequeno: consertar o que for de verdade e **colar o resumo no PR**.
- App do Claude no celular, mesma conta, notificações ligadas: avisa quando termina, quando o CI
  do PR muda ou quando precisa de você.
- **Não ligar** rotina agendada nem conferência automática dos PRs dos outros. Exceção: as
  rotinas do escritório que a tarefa mandar ligar.

## O que nunca fazer (e a quem perguntar)

As regras completas são as da seção 0 do `PROJETO_STATUS.md`. Em resumo, **nunca**:
- **mesclar** um PR (nem o próprio), nem mexer direto na `main`. Exceção: o plantão de
  documentação, descrito no manual completo;
- **publicar ou liberar** versão, nem disparar o "Atualizar o banco";
- **rodar SQL ou migration** em Supabase de loja, de produção **nem no de teste**. Migration nova
  vai no PR e a responsável aplica;
- usar o banco de uma loja (o `.env` aponta **só** pro Supabase de teste);
- mexer em versão publicada, tag, secret, cofre (environment), regra do repositório (ruleset) ou
  configuração, nem por um workflow novo ou modificado;
- pôr no repositório **senha, chave, token, certificado**, nome civil, CPF, endereço, preço ou
  dado de cliente de verdade. **O repositório é público**: qualquer pessoa lê, e apagar depois não
  resolve. As travas de segredo do Git barram as chaves conhecidas, mas não pegam tudo;
- mexer no "Onde parou" do `PROJETO_STATUS.md` (é da responsável pelo projeto);
- adicionar à sessão o repositório privado da empresa.

**Dúvida, ou a tarefa pede alguma dessas coisas?** Para e pergunta à **responsável pelo projeto**
— o contato está no manual completo. Dúvida sobre o código, o Claude responde; dúvida sobre **o
que** a tarefa quer, é com ela.

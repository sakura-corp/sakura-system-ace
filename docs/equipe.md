# Guia da equipe

Este guia é para **pessoas**. As regras que o Claude segue estão no `AGENTS.md`, e o Claude já lê sozinho. Contas,
convites, contatos e o papel de cada um estão no manual da equipe, no `sakura-corp/escritorio`
(`docs/manual-da-equipe.md`), que é privado. Revisado em 27/12/2026.

## Começar uma tarefa

1. Abra a tarefa no **Twin**, o painel da equipe, e toque em **Copiar prompt pro Claude**.
2. Abra o Claude no repositório `sakura-corp/sakura-system-ace` e cole.
3. A primeira coisa que ele faz é **registrar que você pegou**. Em segundos, a tarefa aparece com você no Twin.
4. Ele lê a tarefa, diz o que faz sentido e o que não faz, e explica o que vai precisar de você.

Sem o painel, diga só o número: "quero fazer a tarefa #455". Dá no mesmo.

**Você não atualiza painel.** Se a tarefa travar, se você precisar parar ou se o PR ficar pronto, é o Claude quem
registra. Vai parar no meio? Diga "vou parar aqui", e ele grava o que falta e onde ficou.

## Do seu lado

- **Clicar, testar e olhar** é com você, sempre guiado, um passo por vez. Programar é com o Claude.
- **O PR pronto espera a dona**, e isso não é atraso seu. Enquanto ela não revisa, pegue a próxima tarefa.
- **Ela pediu ajuste?** O Claude conta o que foi pedido, corrige no mesmo PR e devolve.
- **A tarefa pede publicar, mexer em banco ou em senha?** Isso é da dona. O Claude para e explica.
- **Dúvida sobre o que a tarefa quer** é com a dona: o Claude escreve a mensagem, você só copia e manda. Dúvida sobre
  o código, o Claude responde.

## Ideia nova

Digite `/ideia` e conte. Ela fica guardada e é lida na revisão do mês. Assunto de empresa, dinheiro, preço ou senha
não entra aqui, porque este repositório é público: fale direto com a dona. Quem escreve as tarefas está em
`docs/tarefas.md`.

## Primeiro dia (técnico)

- Instale o **Git**, o **Node.js 22** (22.12 ou mais nova da linha 22) e o **GitHub CLI**. No Windows, também o **Visual
  C++ Redistributable** x64, do site da Microsoft: sem ele o `npm install` pode parar com `ERR_DLOPEN_FAILED`.
- Entre no GitHub com `gh auth login`. É essa conta que diz ao painel quem pegou a tarefa.
- Clone, sem baixar como ZIP: `gh repo clone sakura-corp/sakura-system-ace`.
- Rode `npm install` na pasta. Ele também liga as travas que barram uma senha antes de ela sair do computador.
- Crie o `.env`: `copy .env.example .env` no PowerShell, ou `cp .env.example .env` no Git Bash e no Mac. As chaves do
  **banco de teste** chegam por canal privado e vão só nesse arquivo, nunca na conversa nem no GitHub.
- Rode `npm run dev` e entre com o seu login de teste. Se aparecer a tela pedindo o endereço do Supabase, o `.env`
  ficou errado: não preencha nada e volte ao passo dele.
- No PowerShell, se aparecer "a execução de scripts foi desabilitada", troque `npm` por `npm.cmd`.
- No Mac o programa abre igual, mas é feito para Windows. O que só funcionar no Windows vai anotado no PR.
- **A primeira tarefa** é montar o seu caderno. O roteiro está no manual da equipe.

## Sessão na nuvem

- Use a conta do Claude e a do GitHub da empresa. Ligue uma à outra em https://claude.ai/connect-github. **Não
  instale nada na organização**, porque já está instalado.
- Ambiente `sakura`, com **Network access Total** e variáveis, segredos e setup script **vazios**.
- Antes da primeira mensagem, escolha o repositório e o modo **Auto**, se aparecer.
- No celular, use o app do Claude com a mesma conta e as notificações ligadas.
- Não ligue rotina agendada nem conferência automática dos PRs dos outros, a não ser que a tarefa peça.

## Testar no seu computador o que a sessão da nuvem fez

A nuvem escreve o código, mas não alcança o seu computador. A sessão diz se é o **caso A** (só testes) ou o **caso B**
(abrir o programa) e o nome da branch. Se aparecer *error*, *fatal* ou *would be overwritten*, **não apague nada**:
copie a mensagem para a sessão e espere.

1. Abra o terminal e vá para a pasta (`cd sakura-system-ace`). No Git Bash, cole com o **botão direito → Paste**.
2. Traga a branch: `git fetch origin` e depois `git switch <branch>`. O nome no fim da linha tem que mudar. Se aparecer
   *"only one reference expected"*, o comando colou embaralhado: digite à mão.
3. Rode `npm install`.
4. **Caso A:** rode o comando que a sessão disser. Não precisa de `.env`. Se a tarefa pede **ver reprovar**, primeiro
   `git switch main`, `git pull` e o comando, que deve reprovar; depois volte à branch e rode de novo, que deve passar.
5. **Caso B:** rode `npm run dev`, entre com o login de teste e siga o roteiro. Para fechar, `Ctrl+C` no terminal.
6. Mande o print ou o texto **para a conversa**, e o Claude põe no PR. Antes, confira que não aparece o `.env`, chave,
   endereço do Supabase, login nem senha.
7. Volte para a `main`: `git switch main`.

### Teste de permissão

Teste sempre com o **login do perfil**, nunca com o seu, porque o seu vê tudo e o teste passaria sem provar nada.

1. Com o seu login, abra **Configurações → + Novo operador**.
2. Use o seu nome e o perfil no usuário (ex.: `fulano-caixa`) e uma senha qualquer que você não use em mais nada.
3. Marque **só** os módulos que o teste pede e a loja `Autocenter Exemplo (TESTE)`. "Administrador" fica desmarcado.
4. Saia e entre com o login novo.

Não mexa nos logins dos outros e não salve token de nota fiscal nesse banco.

## O ritmo

- A leva tem só o que cabe no tempo de revisar. Quando acaba, todo mundo testa, e só então vem a próxima.
- **Teste no seu PC antes do PR** o que a tarefa pede em "No PC de quem fez". O que você testar sai da lista da dona.
- O que só dá para ver na loja fica para o dia de teste do fim de semana, com os passos exatos no PR.
- Tarefa que cresceu demais vira duas.

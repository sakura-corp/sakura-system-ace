# Operação: rodar, instalar, publicar, backup

> Parte da memória do projeto. O índice é o `PROJETO_STATUS.md` (carrega sozinho em toda sessão);
> este arquivo só é aberto quando o assunto pede. Os números de seção e de item citados aqui
> ("item 33 da seção 6") continuam valendo: a seção 6 é `docs/licoes.md`, a 5 é `docs/banco.md`,
> a 7 é `docs/modulos.md`, a 8 é `docs/pendencias-e-futuro.md` e a 9 é `docs/operacao.md`.

## 9. Como rodar e operar

### Rodar no computador

```bash
git clone https://github.com/sakura-corp/sakura-system-ace.git
cd sakura-system-ace
npm install
cp .env.example .env   # VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY (a chave anon/publishable)
npm run dev            # abre o programa no Electron, com DevTools
```

O `.env` só vale no `npm run dev`; o programa instalado pede a conexão na primeira abertura (seção
7). **Quem é da equipe não usa o banco de verdade** (`docs/supabase-de-teste.md`); o painel nem
usa banco.

### Mostrar o sistema a um cliente: o modo demonstração (FN-14, #384)

Abre o programa inteiro com **dados inventados** (a "Auto Center Modelo"), com a faixa
"MODO DEMONSTRAÇÃO · nada aqui é de verdade" no topo, **sem falar com banco nenhum** nem com a
Focus NFe. Pra apresentar sem abrir a Pneus Amigão.

- **No programa instalado**: num computador **sem** banco configurado (um notebook só pra isso), a
  tela de conexão aparece. Digitar `demo` no endereço → "Entrar na demonstração". Não pede chave e
  não grava nada. Vale até fechar o programa: ao abrir de novo, volta pra tela de conexão. No
  computador da loja a tela de conexão só abre pelo "Configurar a conexão" do login, e lá a dica
  "digite demo" não aparece; quem souber a palavra ainda entra (com a faixa no topo, e o que
  salvar some ao fechar).
- **Em desenvolvimento**: `npm run dev:demo` abre já em demonstração, mesmo com o `.env`.
- **O que dá pra fazer**: andar por todas as telas, abrir e salvar OS, faturar. O que se salva fica
  só na memória e some ao fechar. **Emitir nota** só mostra o aviso "No modo demonstração não sai
  nota."; as outras funções do servidor (ler nota de entrada com IA, redefinir senha) mostram que
  na demonstração aquilo não funciona. Cadastrar operador também dá certo só na memória.
- **Como funciona**: o cliente do Supabase é criado com um `fetch` de mentira (`src/demo/fetchDemo.ts`)
  que responde da memória (`src/demo/dados.ts`, os mesmos dados das imagens do site). A CSP do
  programa não muda. O `npm run test:electron` prova que nada vai pra `*.supabase.co` nem pra Focus.
  O que não passa pelo Supabase continua como sempre: a busca de CEP vai ao ViaCEP, e o
  Diagnóstico confere a internet (e mostra o "banco" como fora do ar).

### Em que versão está o banco de cada empresa

**Hoje só existe uma empresa, a loja piloto, na `0121`** (25/12/2026; o número certo de agora está na
última rodada do workflow). Migration entra **pelo workflow "Atualizar o banco de todas as empresas"** (abaixo), nunca
colada à mão no SQL Editor. Pra saber a versão de um banco: a tabela `schema_versao`, a tela de
Diagnóstico ou um ensaio do botão.

**A ordem de sempre**: primeiro o banco, depois a versão do programa (a versão nova pode ler coluna
que só existe depois da migration). Desde 25/12/2026 não há exceção: **nenhuma migration espera
computador**. O banco se atualiza minutos depois do merge, e o programa anterior continua funcionando
porque o CI provou isso antes (`docs/estrutura.md`, "Migration").

**Mesclar um PR com migration é aplicar nas lojas.** Ela pede o "sim" da dona para aquele PR (`AGENTS.md`, seção 2).

**Se um dia precisar colar algo à mão** (migration antiga num banco anterior à `0055`, ou uma Edge
Function): mandar o link `raw.githubusercontent.com/...` e pedir pra ela conferir a **última
linha** antes do Run. Copiar da pré-visualização da conversa cortou a `0057` na linha 100, e o
Postgres recusou com `unterminated dollar-quoted string` (nada foi aplicado).

### Validar uma migration nova (aqui na sessão, antes do PR)

O ambiente da sessão tem Postgres. `supabase/scripts/stub-supabase-local.sql` cria os schemas
`auth` e `storage` e as permissões que o Supabase dá sozinho, inclusive pra simular login e testar
RLS: `set local role authenticated` + `set local "request.jwt.claim.sub"`, **dentro de uma
transação** (fora dela o `set local` não pega e o teste roda como superusuário, que ignora RLS).

```bash
service postgresql start
sudo -u postgres psql -c "alter user postgres password 'postgres'"
npm run test:rls   # a matriz de RLS: obrigatória se a migration mexe em policy
npm run test:sql   # os supabase/scripts/testar-*.sql
```

O `testar-*.sql` novo termina com `raise notice 'TODAS AS CHECAGENS PASSARAM'` (sem a frase, o
runner reprova) e testa **as duas metades**: o que a migration recusa e o que ela ainda precisa
deixar passar. No Windows dela nada disso roda; no CI roda sozinho.

### Instalar uma empresa nova

**O passo a passo completo é o `supabase/instalacao/INSTALAR-LOJA-NOVA.md`**, o checklist que ela
segue ao vender. Não reescrever aqui; o essencial pra uma sessão entender:

- **Banco**: colar **um arquivo só**, `supabase/instalacao/instalacao-completa.sql`, no SQL Editor.
  Ele é gerado das migrations por `npm run gerar-instalacao`, e o `npm test` reprova se estiver
  atrasado. Colar as migrations uma por uma foi abandonado: pular uma não dá erro na hora, só quebra
  depois, na tela.
- **Auth, dois passos manuais** (também documentados na `0007_operadores.sql`):
  1. Authentication → Sign In / Providers: "Enable email provider" **ligado** e "Confirm email"
     **desligado** (os e-mails são inventados; ninguém confirmaria).
  2. Criar o primeiro admin (Authentication → Users → Add user) e rodar o `insert` comentado no fim
     da `0007`, com o "User UID" gerado, **e o vínculo em `operador_lojas`** (item 37 da seção 6: é
     o erro mais fácil de cometer).
     **E marcar esse admin como dono** (desde a 0102): `update operadores set dono = true where id =
     '<User UID>';`. Sem dono, nenhum admin rebaixa, desativa nem troca a senha de outro admin, ninguém exclui loja, e
     o campo `dono` não muda pelo programa, só por SQL.
- **Edge Functions**: `redefinir-senha-operador` e `focus-nfe` (abaixo). A `ler-notas-fiscais`
  **não** vai nas lojas novas (decisão de 27/09).
- **Backup e botão**: mais um bloco no `BACKUP_EMPRESAS`, **nos dois cofres** (abaixo).
- **Computadores**: instalar pelo `SakuraSystem-Setup.exe` e colar URL e chave do projeto na tela
  de conexão.
- **Nota fiscal**: o playbook do item 1 da seção 8, que é a parte demorada (SEFAZ, prefeitura e a
  contabilidade do cliente).

### Publicar uma Edge Function (a pegadinha do nome)

Painel do projeto → **Edge Functions** → **"Deploy a new function"** → **"Via Editor"** → digitar o
nome (ex: `focus-nfe`) **no campo "Function name" ANTES de clicar em Deploy** → apagar o exemplo,
colar todo o `supabase/functions/<nome>/index.ts` → **Deploy function**.

**Funções com mais de um arquivo** (desde dez/2026): `ler-notas-fiscais` (`porteiro.ts`),
`redefinir-senha-operador` (`regras.ts`) e todas as que importam de `supabase/functions/_shared/`
(CORS). Colar só o `index.ts` **não basta**: a função publicada falharia ao carregar o import. Publicar
pela linha de comando (`supabase functions deploy <nome>`, que leva os arquivos junto) ou, no editor
do painel, criar também os arquivos importados com o mesmo nome e caminho.

**`verify_jwt`**: `supabase/config.toml` é a referência de qual função exige JWT (todas: sim). Ao
publicar pelo editor do painel, deixar ligado o interruptor "Verify JWT" de cada função. Ele aceita
qualquer JWT do projeto, inclusive a chave `anon`; o porteiro de dentro da função é quem confere o
operador. A `checagem-fiscal` só atende a chave de serviço (o agendador) ou um administrador ativo.

**O campo "Name" das configurações é só um apelido**: renomear ali não muda o endereço ("Your slug
and endpoint URL will remain the same"). Função publicada com o nome errado tem que ser **apagada e
recriada**. Na dúvida, conferir o endereço nos exemplos de `curl` da tela.

- **`redefinir-senha-operador`**: sem secret (usa as chaves que o Supabase injeta). Teste:
  Configurações → Operadores → "Redefinir senha" → entrar com a senha temporária → aparece "Crie
  uma senha nova".
- **`focus-nfe`** (o porteiro, `TR-04.2`): sem secret (o token vem do cofre no banco). **Tem que
  estar publicada antes de a loja emitir nota.** Conferir: Configurações → Dados fiscais mostra
  "✓ Já existe um token cadastrado" com o campo vazio. Se aparecer:
  - "falta publicar o porteiro" → a função não foi publicada, ou saiu com outro nome;
  - "Token do Focus NFe não configurado" → a loja não tem token: colar em Configurações → Dados
    fiscais;
  - "Você não tem permissão..." → o operador não tem o módulo Ordens de Serviço nem Notas Fiscais
    (cancelar exige Notas Fiscais).
- **`ler-notas-fiscais`** (o "Importar por foto"): **desligado no programa desde 25/09**, a pedido
  dela (`IMPORTAR_POR_FOTO_LIGADO` em `ProdutosSection.tsx`; seção 7, Estoque). Religar é decisão
  dela, e exige o secret `ANTHROPIC_API_KEY` na função (chave criada em `console.anthropic.com`).

**A parte 2 do `TR-04.2`** (tarefa #368): a migration `0070` apaga a cópia antiga do token, que
ficava na tabela de configurações (era o que permitiria voltar pra antes da `v0.9.41` sem parar a
emissão). A condição, uma nota emitida e outra cancelada pelo porteiro, foi cumprida em 28/09
(NFS-e 22). A `0070` declara `-- versao-minima-do-programa: 0.9.41`: depois dela, **voltar pra
`v0.9.40` ou antes para a emissão de nota** (aquelas versões leem o token da coluna, que fica
vazia). Antes de rodar, ela copia pro cofre o token que porventura só exista na coluna, então
nenhuma loja perde a emissão. A coluna em si só sai numa versão seguinte ("Voltar uma versão").
**Atenção**: o botão só espera computador que se registra (tabela `computadores`, `0063`), e um
programa parado na `v0.9.40` é velho demais pra se registrar. Antes de aplicar a `0070` numa
empresa, conferir à mão que nenhum computador dela ficou abaixo da `v0.9.41`.

### Backup do banco (`TR-12.1`)

Todo dia às 3h, o `backup-banco.yml` tira uma cópia do banco de **cada empresa**, cifrada, e guarda
**em dois lugares fora do Supabase**: o repositório privado de backups da empresa (o nome está no secret `BACKUP_REPO`; anexo
de release) e o Cloudflare R2. Ficam **30 diárias + a primeira de cada um dos últimos 12 meses**.
Dentro de cada cópia: o schema `public` com as permissões, `auth.users` (senão ninguém entra no
banco restaurado) e os XMLs das notas fiscais. A chave que **abre** não está no GitHub (está no
Bitwarden dela).

**Pra que, se o Supabase já faz backup**: o Pro guarda só os **últimos 7 dias**.

**Restaurar**: `RESTAURAR-BACKUP.md`. A primeira tabela manda **não** usar backup na maioria dos
casos: "apaguei uma OS sem querer" se resolve na Auditoria, em minutos.

#### Os secrets: nos cofres (Settings → Environments)

Desde 30/09/2026, em **cofres**, não soltos no repositório. O cofre **`backup`** abre só pra
`main`, sem aprovação (o backup roda sozinho), e guarda os 8 abaixo. O cofre **`lojas`** abre só
pra `main` **e espera a aprovação dela**: é o do Release, do Liberar e da rodada manual do
Atualizar bancos, e guarda uma cópia do `BACKUP_EMPRESAS`. O cofre **`lojas-automatico`** abre
só pra `main`, sem aprovação: é o da rodada automática dos bancos (9h e 18h), que só entrega o
que já foi mesclado, e guarda outra cópia do `BACKUP_EMPRESAS`. **Trocar o `BACKUP_EMPRESAS`
é trocar nos três.** Os valores estão no Bitwarden dela, pasta "Sakura System".

| Nome | O que é |
|---|---|
| `BACKUP_CHAVE_PUBLICA` | a chave **pública** do `age` (`age1...`). Só fecha o cadeado |
| `BACKUP_REPO` | `<dono>/<repositório privado de backups>` (nome no cofre de senhas) |
| `BACKUP_REPO_TOKEN` | token fine-grained do GitHub, **Contents: Read and write**, só nesse repositório |
| `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` (sem o bucket no fim) |
| `R2_BUCKET` | `ssace-backups` |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | do token R2 (**Object Read & Write**, só nesse bucket) |
| `BACKUP_EMPRESAS` | a lista de empresas, modelo abaixo |

```json
[
  {
    "nome": "pneus-amigao",
    "banco": "postgresql://postgres.<ref>:<senha>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres",
    "supabase_url": "https://<ref>.supabase.co",
    "service_role_key": "<a chave service_role, NÃO a anon>"
  }
]
```

**Empresa nova = mais um bloco**, nos dois cofres. Cinco armadilhas, todas já vividas (item 67 da
seção 6):
1. **Conexão do "Session pooler"**, não a "Direct" (IPv6, que o runner não tem) nem a
   "Transaction" (não aguenta o `pg_dump`). Settings → Database → Connection string.
2. **Senha do banco só com letras e números**: símbolo quebra a linha de conexão, e o erro não fala
   em senha. "Reset database password" **não derruba a loja** (que entra pela chave `anon`).
3. **`service_role` e `anon` começam as duas com `eyJ`.** Trocar uma pela outra dá "Bucket not
   found". O job confere e avisa.
4. **A caixa de editar secret no GitHub aparece SEMPRE VAZIA.** Editar é digitar tudo de novo;
   colar um pedaço substitui a lista inteira. Montar no Bloco de Notas e colar pronto.
5. **`supabase_url` é só `https://<código>.supabase.co`**, sem nada depois. Com `/rest/v1/` ou uma
   barra, o Storage responde `PGRST125 "Invalid path"`. O job já corta isso sozinho, com aviso.

**Conferir uma vez por mês** (5 minutos): Actions → **Backup do banco** está verde? E baixar a cópia
mais recente e **abrir** (parte 1 do `RESTAURAR-BACKUP.md`). Se uma rodada falhar, o GitHub manda
e-mail: **não é spam**, é o único aviso.

#### Cópia na hora, antes de juntar peças repetidas pela primeira vez (tarefa #656)

Juntar peças (Estoque → "Juntar peças repetidas") **apaga a peça que sai** depois de passar o
histórico dela pra que fica. A função é tudo ou nada e a Auditoria guarda a peça apagada inteira,
mas não existe botão de "desjuntar". Por isso, **na primeira vez em cada empresa** (decisão da
Sofia, 19/10/2026), a cópia de segurança vem **antes**, e não a da madrugada:

1. **Ensaiar no Supabase de teste** (`docs/supabase-de-teste.md`): cadastrar duas peças repetidas
   de propósito, com movimento, contagem e OS nas duas, e juntar pela tela. Conferir que o estoque
   ficou somado e a peça repetida sumiu.
2. Actions → **"Backup do banco"** → **"Run workflow"** (na `main`) → **"Run workflow"**. Esperar
   ficar **verde** (uns minutos; roda todas as empresas).
3. Conferir que a cópia **abre** (parte 1 do `RESTAURAR-BACKUP.md`): é a de agora, com a data de
   hoje.
4. Só então juntar as peças repetidas de verdade, **um par por vez**, conferindo a frase da prévia
   antes de confirmar.

Deu errado depois? Primeiro a **Auditoria** (a peça que sumiu está lá inteira, em "excluir", e cada
item de OS que trocou de peça); a cópia é o último recurso (`RESTAURAR-BACKUP.md`).

### Atualizar o banco de todas as empresas

O botão que roda, no banco de **cada empresa**, as migrations que faltam (como funciona por dentro:
item 11 da seção 8). Usa o `BACKUP_EMPRESAS`: empresa que está no backup está aqui.

**Roda sozinho todo dia às 9h e às 18h** (Brasília), aplicando o que já foi mesclado na `main`
(cofre `lojas-automatico`, sem aprovação — o merge foi a decisão). Nunca força computador
atrasado: loja segurando migration (⏸) recebe sozinha na rodada seguinte à atualização do
programa. Toda rodada guarda o artefato `estado-bancos.json` (quem está em dia, quem segura o
quê), pro painel/Bibi lerem sem raspar a página. Rodada repetida sem migration faltando só
confere e diz que está em dia.

**Pra rodar na mão** (uns 2 minutos, pelo navegador) — ensaiar, aplicar na hora ou forçar
atrasados, sempre com a aprovação dela no cofre `lojas`:
1. `github.com/sakura-corp/sakura-system-ace` → **Actions** → **"Atualizar o banco de todas as
   empresas"**.
2. **"Run workflow"**, modo **`ensaiar`** → **"Run workflow"**. A rodada manual para em
   **"Waiting"**: clicar nela → **"Review deployments"** → marcar **`lojas`** → **"Approve and
   deploy"** (toda rodada manual pede, até o ensaio; a automática das 9h/18h não pede).
   Disparada por API, avisar a ela que precisa aprovar.
3. Bolinha verde → a tabela mostra cada empresa, a versão, o que falta e se passaria. **O ensaio
   não muda nada.**
4. Tudo "✅ passaria" → rodar de novo com **`aplicar`**. No fim, a versão de cada banco.

**Se aparecer ❌:**
- **"não tem a tabela schema_versao"** → banco antes da `0055`: rodar à mão, em ordem, até a
  `0055`. Daí pra frente o botão cuida.
- **"parou na 00NN: ..."** → aquela migration não passa naquele banco, quase sempre por causa de um
  dado dele. Nada mudou em banco nenhum. É conversa, não é pra forçar.
- **"lock timeout"** → a tabela estava ocupada pela loja. Nada mudou; rodar mais tarde (de noite).
- **"MAIS NOVO que a última migration deste código"** → rodado de outra branch. Escolher `main` em
  "Use workflow from".
- **Empresa que não aparece** → falta o bloco dela no `BACKUP_EMPRESAS` do cofre `lojas`.

- **"Pré-voo da 0113: N operador(es)..."** → alguém que fatura está sem "Faturar e receber". Marcar a
  permissão em Configurações → Operadores e rodar de novo.
- **"o CI deste commit da main ainda não está verde"** → nada foi feito, e não precisa fazer nada: a
  rodada acontece sozinha quando ele passar.

### Onde as versões moram (desde a `0.9.51`)

As versões (instalador, `.blockmap` e `latest.yml`) moram no **`sakura-corp/ssace-versoes`**, um
repositório **público e só de versões**, criado em 08/10/2026. **Só ela escreve lá**: a equipe
tem escrita no código, mas não nas versões. Antes, quem tinha escrita no código conseguia publicar
sem a aprovação dela (item 78 da seção 6). É também o que deixa o código fechar um dia sem quebrar
a atualização automática (item 21).

- **Onde o programa procura**: `build.publish` do `package.json`. Da `0.9.51` em diante, no
  `ssace-versoes`.
- **A chave `TOKEN_VERSOES`**, no cofre `lojas`: chave de granulação fina (fine-grained) da conta
  dela, só pro `ssace-versoes`, com só **Contents: Read and write**. O Release e o Liberar usam
  essa chave pro endereço novo. Ela está no Bitwarden ("GitHub: chave ssace-versoes-publicar").
  **Vence em 09/10/2027.** Pra renovar: em `github.com/settings/personal-access-tokens`, abrir a
  `ssace-versoes-publicar` e clicar em "Regenerate token"; colar a nova no Bitwarden e no cofre
  (Settings → Environments → `lojas` → `TOKEN_VERSOES` → editar). Chave vencida ou sem permissão
  de escrita não estraga nada: o Release para no primeiro passo (ele cria e apaga um ramo de
  mentira no `ssace-versoes` pra provar que a chave escreve), e o Liberar diz que não conseguiu
  consultar, com a mensagem do GitHub.
- **NUNCA criar a `TOKEN_VERSOES` fora do cofre** (em Settings → Secrets and variables → Actions).
  Lá fora, qualquer workflow de qualquer branch recebe a chave, e o furo do item 78 volta. O teste
  só confere que os workflows da `main` não pedem a chave fora do cofre; onde ela mora, só a tela
  do GitHub mostra.
- **Cada versão ganha um commit no `ssace-versoes`** (o arquivo `VERSAO.txt`, com o número e o
  commit do código), e a tag aponta pra ele. O GitHub data a release pelo commit da tag, e é
  nessa ordem que o canal de teste enxerga as versões. Não apagar nem reescrever esse histórico.
- **Rodar o Release de novo não mexe numa versão que já está inteira** (com o `latest.yml`) num
  endereço: só completa o que estiver pela metade. Uma build nova não é idêntica byte a byte, e
  trocar o instalador de uma versão que as lojas estão baixando quebraria a conferência delas.
- **O endereço antigo** (`sakura-system-ace`) **continua recebendo cópia** de cada versão,
  porque os computadores até a `0.9.50` só procuram lá. A cópia é o que leva eles até a `0.9.51`,
  e da `0.9.51` em diante eles passam a procurar no endereço novo. Ela para quando o código fechar:
  esvaziar o `ENDERECO_ANTIGO` **nos dois lugares**, no `release.yml` (`""`) e no
  `scripts/liberar-versao.mjs` (o teste confere que batem). **Antes de fechar**, conferir em
  Configurações → "Computadores desta empresa", em cada empresa, que nenhum computador está
  abaixo da `0.9.51`. Senão ele fica parado pra sempre e só volta reinstalando à mão.
- **Liberar uma versão de antes da `0.9.51`** mexe só no endereço antigo. É o jeito de **segurar**
  os computadores que ainda procuram lá, se a `0.9.51` sair ruim: liberar a `0.9.50` faz ela
  voltar a ser a versão deles (os que já passaram pra `0.9.51` não voltam; ver "Voltar uma
  versão").
- **O link de baixar o instalador** (o site e o `INSTALAR-LOJA-NOVA.md`) é o do endereço novo
  desde 08/10, quando a `0.9.51` foi liberada. Antes disso, o endereço novo não tinha versão
  liberada e o link daria 404. O link antigo continua funcionando enquanto houver a cópia.

### Publicar uma versão nova (canal de teste)

**Só existe um jeito, desde 30/09/2026**, e é o mesmo pra ela e pra mim:
1. Subir o `"version"` do `package.json` (e rodar `npm install` pra sincronizar o
   `package-lock.json`) → PR → mesclar na `main`. **Sempre antes de disparar**: sem isso, o build
   atualiza a release **anterior** em vez de criar outra.
2. Disparar o **Release** na `main`: pela tela (Actions → Release → Run workflow) ou por API
   (`mcp__github__actions_run_trigger`, `method: "run_workflow"`, `workflow_id: "release.yml"`,
   `ref: "main"`). A rodada **para em "Waiting" até ela aprovar** (cofre `lojas`): avisar.
   **Pelo celular**, o app do GitHub não mostra o botão "Review deployments": mandar ela abrir o
   link da rodada no **Safari** (ou no computador), e avisar pra **não tocar em "Cancelar
   workflow"**, que é o único botão que o app mostra ali (aconteceu em 1º/10/2026).
3. Conferir com `mcp__github__get_release_by_tag` (`owner: "sakura-corp"`, `repo:
   "ssace-versoes"`, `tag: "vX.Y.Z"`; a sessão pode precisar do `add_repo` pra ler esse
   repositório) até aparecerem o `.exe` **e** o `latest.yml` (10 a 15 minutos, porque sobe nos
   dois endereços). `prerelease: true` é o certo: é o canal de teste.

A tag nasce dentro do workflow, com o número do `package.json`. Não existe mais publicar por
`git push` de tag nem pela tela `releases/new` (os dois já causaram incidentes, seção 7,
"Empacotamento"). O ruleset `versões` impede mudar ou apagar `v*`. **Número de versão que já
circulou nunca se reusa**: cada leva que precisa chegar no programa instalado ganha número novo.

**Como o workflow publica** (desde 17/09): o electron-builder só **builda** (`--publish never`); o
`gh` sobe **arquivo por arquivo**, conferindo o tamanho, e o `latest.yml` **por último**. A ordem é
a trava: o `latest.yml` é o anúncio, e anunciar antes do instalador deixou a `v0.9.38` pela metade
e o canal de todas as lojas quebrado (item 66 da seção 6). Não inverter e não juntar num comando só.
Desde a `0.9.51`, isso roda **duas vezes**: primeiro no `ssace-versoes`, depois no endereço antigo
(ver "Onde as versões moram"). Se o novo falha, o antigo nem recebe.

**Se o build falhar, NÃO concluir que nada foi publicado.** Conferir a release: precisa ter
`SakuraSystem-Setup.exe` **e** `latest.yml`. Sem o `latest.yml`, o canal está quebrado mesmo com a
release parecendo normal (sintoma: `releases/latest/download/latest.yml` dá 404). O conserto é
**rodar o Release de novo** (ele completa o que faltar, sem queimar número). Daqui da sessão não dá
pra mexer em release nem subir arquivo.

O instalador aparece em `github.com/sakura-corp/ssace-versoes/releases` (até a `0.9.50`, só em
`github.com/sakura-corp/sakura-system-ace/releases`). O Windows avisa
"editor desconhecido" (sem certificado pago): "Mais informações → Executar assim mesmo". O
`VITE_SUPABASE_*` **não** vai no build: embutido, o instalador de um cliente apontaria pro banco de
outra empresa.

### Liberar uma versão pra todas as lojas (`TR-09.1`)

**Depois de liberar**: num PR, trocar `supabase/contratos/janela.json` pras 2 últimas versões
liberadas. É contra elas que o CI prova cada migration (o `npm test` reprova se a janela ficar pra trás).

Toda versão nasce no **canal de teste**; as outras lojas ficam na anterior até ela **liberar**.
Liberar não refaz nada: é a mesma versão, só muda quem recebe. **Nunca liberar sem ela pedir**:
decidir que uma versão rodou o bastante é justamente a decisão que o canal devolve a ela.

**Quem fica em qual canal** (Configurações → "Atualizações deste computador", só admin): **teste**
é só o computador dela; **normal** é todo o resto, o Balcão da Pneus Amigão incluído (passou pro
normal em 23/10/2026, pra versão publicada não chegar na loja antes do dia de teste: ver
`docs/jeito-de-trabalhar.md`, "Testar de uma vez"). Computador novo já nasce normal.

**Pra liberar** (2 minutos): Actions → **"Liberar versão para todas as lojas"** → "Run workflow",
escrever a versão (ex: `v0.9.47`) → aprovar em "Review deployments" → `lojas` → "Approve and
deploy". Verde: "✅ vX.Y.Z liberada para todas as lojas", e as lojas recebem ao abrir o programa.
Por API: `workflow_id: "liberar-versao.yml"`, `ref: "main"`, `inputs: { "versao": "vX.Y.Z" }`.

**Vermelho = nada foi liberado.** Antes, ele confere que a versão está inteira (instalador,
`latest.yml` e a impressão digital batendo). Quase sempre o conserto é rodar o Release de novo
naquela versão e liberar outra vez.

**Os dois endereços**: libera primeiro no `ssace-versoes` (a versão tem que estar lá) e depois no
endereço antigo, se ela estiver lá também. O resumo da rodada lista onde liberou. Se o novo deu
certo e o antigo falhou, rodar o Liberar de novo com a mesma versão (liberar duas vezes não
estraga nada).

**Quando liberar**: depois de uns dias no teste sem reclamação. Correção urgente pode sair publicada
e liberada em seguida, sabendo que aí o teste não protegeu nada. **Uma versão pode ficar no teste
pra sempre**: se a seguinte corrige, libera-se direto a seguinte.

### O app de celular: onde mora, teste, lojas e voltar (#1332)

O celular é um site que se instala, na **Cloudflare Pages** (projeto `sakura-celular`). Ele anda junto
com o programa do computador, nos **mesmos dois botões**, sem aprovação a mais:

| Botão | O que acontece com o celular | Endereço |
|---|---|---|
| **Release** | monta o app, guarda o pacote na versão (`SakuraSystem-Celular.tar.gz`, no `ssace-versoes`) e põe **só no teste** | `https://teste.sakura-celular.pages.dev` |
| **Liberar versão** | pega **o mesmo pacote** da versão e põe **nas lojas** | o domínio próprio (tipo `app.`) |

- **Voltar uma versão**: rodar o Liberar com a versão boa anterior. No celular isso desfaz de verdade,
  até em quem já tinha a nova (no computador, não: ver "Voltar uma versão").
- **Quem está com a versão antiga** recebe a nova na próxima abertura: o Pages manda o celular
  perguntar toda vez se a página mudou. Com o app aberto na hora da troca, só ao abrir de novo.
  **Não criar regra de cache** ("Cache Rules") pra esse domínio na Cloudflare: ela segura a versão velha.
- **Que versão está no ar**: abrir `/versao.json` no fim do endereço. Os dois botões conferem isso
  sozinhos e ficam vermelhos se o site não responder a versão certa.
- **Vermelho no passo do celular**: o programa do computador **já foi** publicado ou liberado; só o
  celular ficou pra trás. Resolver o que a mensagem diz e rodar de novo com a mesma versão.
- **Vermelho em "Montar o app de celular"** (no Release): aí **nada** foi publicado, nem o programa do
  computador. Ou o app não monta, ou apareceu uma chave no pacote; a mensagem diz qual.
- **Amarelo (aviso)**: faltam as chaves no cofre, ou a versão é de antes do app de celular. Nos dois
  casos o celular fica como estava.
- **O pacote é público** e não leva chave nenhuma, nem a conexão de uma empresa: a proteção é o login e
  as travas do banco. O Release procura chave no pacote antes de publicar e para se achar.

**Ligar pela primeira vez** (só ela; até lá os dois botões avisam e pulam o celular):
1. No computador, num terminal comum e com a conta da Cloudflare da empresa:
   `npx wrangler@4.177.0 login` e depois
   `npx wrangler@4.177.0 pages project create sakura-celular --production-branch main`. **Não pedir pra
   uma IA rodar**: o wrangler percebe e cria outra coisa (um Worker). O `main` importa: é o ramo das
   lojas, e o botão se recusa a subir se for outro. **Anotar o endereço que ele mostrar**: se
   `sakura-celular.pages.dev` já tiver dono, vem outro, e é ele que vale em tudo aqui. Se o projeto precisar de outro nome,
   trocar `PROJETO_DO_CELULAR` no `release.yml` **e** no `liberar-versao.yml`.
2. Na Cloudflare, criar uma chave de API só com **Account → Cloudflare Pages → Edit**, só nessa conta.
   Pôr no cofre `lojas` (Settings → Environments → `lojas`) os segredos `CLOUDFLARE_API_TOKEN` e
   `CLOUDFLARE_ACCOUNT_ID`. **Nunca fora do cofre**, pelo mesmo motivo da `TOKEN_VERSOES`.
3. Rodar o Release de uma versão nova e abrir o endereço de teste no celular.
4. No projeto, "Custom domains" → "Set up a custom domain" → o endereço `app.` escolhido. Se o
   domínio já estiver na mesma conta, a Cloudflare cria o CNAME sozinha. Se o DNS ficar fora, criar à
   mão, **só depois** desse passo, apontando pro endereço do item 1: na ordem contrária dá erro 522.
5. Pra cliente só entrar pelo domínio próprio: em "Bulk Redirects", mandar `sakura-celular.pages.dev`
   pro domínio próprio, com **"Include subdomains" desligado**, senão o endereço de teste pode ir junto.

**Antes do primeiro Liberar com celular**: o app ainda não mostra o aviso de operador desativado
(`docs/onde-parou.md`).

**Termos e limites do plano grátis** (lidos em 28/12/2026):
- **Uso comercial**: os termos não falam dele diretamente, nem pra proibir. Mas proíbem **receber ou processar dado de cartão de
  crédito** num site do plano grátis e revender o acesso ao serviço da Cloudflare, e ela pode suspender
  ou encerrar o plano grátis sem aviso. Termos atualizados valem a partir de 15/01/2027: reler.
- **Banda**: a página de limites não traz número de banda, e a de preços diz que pedido de arquivo
  parado (o nosso caso) é ilimitado. Vídeo e arquivo grande não podem ir por ali.
- **Tamanho**: até 20 mil arquivos por site e 25 MB por arquivo; o app tem uns 20 arquivos.
- Fontes: `developers.cloudflare.com/pages/platform/limits`,
  `developers.cloudflare.com/pages/functions/pricing` e `cloudflare.com/terms`.

### Voltar uma versão (quando a que saiu está ruim)

> **Ainda não ensaiado numa release de verdade** (escrito em 13/09/2026). Ensaiar é decisão dela,
> num dia calmo.

**O `electron-updater` só anda pra frente** (`allowDowngrade` desligado de propósito): apagar a
release ruim não desfaz nada em quem já atualizou. Por isso, duas metades:

1. **Estancar** (quem ainda não pegou): como a versão nasce no teste, normalmente só chegou em dois
   computadores. Se foi liberada, rodar o **Liberar com a versão boa anterior**: ela volta a ser a
   de todas as lojas. Apagar a release **e a tag** (lugares separados no GitHub) tira a versão
   também do teste, mas apaga o registro: só se ela for perigosa. **Liberar uma versão de antes
   da `0.9.51`** mexe só no endereço antigo: segura quem ainda procura lá, mas não tem efeito em
   quem já está na `0.9.51` ou acima (eles procuram no `ssace-versoes`). Pra esses, o caminho é
   o 2, abaixo.
2. **Desfazer** (quem já pegou): **publicar uma versão NOVA com o código da antiga**. Se a `0.9.35`
   saiu ruim e a `0.9.34` era boa: `git revert` do que a `0.9.35` trouxe (ou
   `git checkout v0.9.34 -- .`), `package.json` na `0.9.36`, PR, merge, Release. A loja recebe a
   `0.9.36`, que por dentro é a `0.9.34`.
   - **Emergência, uma máquina só**: baixar o instalador da release boa e instalar por cima. O
     `conexao.json`, o `erros.log` e o `atualizacoes.log` ficam em
     `%APPDATA%\Sakura System - AutoCenter Edition\` e sobrevivem. Releases antes da `v0.9.22` têm
     o instalador com o número no nome.

**O banco não volta junto**: migration rodada continua rodada. O código antigo vai rodar em cima do
banco novo, e isso só funciona porque migration **acrescenta**, nunca tira. Daí a regra:

> **Migration nunca tira nem renomeia coluna em uso na mesma versão que passa a usar a nova**
> (13/09/2026). Troca de coluna vira duas versões: **v1** acrescenta a nova e escreve nas duas;
> **v2**, só depois de todas as lojas atualizadas, remove a velha. A única exceção do passado, a
> `0033` (tirou o `id` das configurações ao trocar pra `loja_id`), só deu certo porque havia uma
> loja e uma máquina, e é por isso que três migrations anteriores precisam de guarda (item 36 da
> seção 6).

### O que a sessão do Claude não consegue fazer no GitHub (visto em 08/10/2026)

- **Apagar branch**: o Git da sessão recusa (erro 403), mesmo uma só.
- **Criar repositório na organização**: recusado (403, "Resource not accessible by integration").
- **Mexer numa release ou subir arquivo nela** (ver "Publicar uma versão nova").

O caminho: ela faz pelo site, guiada um passo de cada vez (foi assim que nasceu o
`ssace-versoes`). Quando é coisa demais pra fazer à mão, um **botão de uso único**: um workflow
que ela dispara e aprova no cofre `lojas`, e que sai do código depois de usado. Foi assim que
saíram 132 branches de uma vez (PR #449). Não procurar outro jeito de contornar a recusa.

## 11. Trabalhando de outro computador

Código no GitHub e banco no Supabase: dá pra continuar de qualquer computador com internet. Em
cada computador novo: Git, **Node 22** (a versão do CI) e, no Windows, o Visual C++
Redistributable (sem ele o `npm ci` para na instalação do Electron, visto em 21/11/2026). Depois:

```bash
git clone https://github.com/sakura-corp/sakura-system-ace.git
cd sakura-system-ace
npm ci
npm run dev
```

**O `npm run dev` é sempre contra o `ssace-teste`, nunca contra o banco de uma loja.** O endereço e
a chave anon saem do painel do `ssace-teste` (passo a passo em `docs/supabase-de-teste.md`, Passos
7 e 8) e vão no `.env` ou na tela **Configurar a conexão** do programa; o endereço de banco nenhum
fica escrito aqui. Até 21/11/2026 esta seção trazia o endereço do banco de uma loja, e um
computador novo configurado por ela entrou no banco da loja em vez do de teste.

**Programa instalado no mesmo computador**: desde a #1157, o `npm run dev` guarda a conexão (e o
resto: canal, identidade do computador, logs, login) numa pasta só dele,
`%APPDATA%\sakura-system-autocenter-dev`; o programa instalado continua na
`%APPDATA%\sakura-system-autocenter`. Trocar a conexão num não mexe mais no outro. Antes da #1157
os dois dividiam a pasta: num computador que já usou as duas coisas, conferir em **Configurar a
conexão** pra qual banco o programa instalado aponta.

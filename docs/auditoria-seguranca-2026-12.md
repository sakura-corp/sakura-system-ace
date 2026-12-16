# Auditoria de segurança do SSACE antes de vender (dezembro de 2026)

> Frente 3 da coordenação das Levas 8 e 9. Feita por leitura do código no `main` de 16/12/2026
> (migrations 0001 a 0096, as 5 Edge Functions, `electron/`, os 7 workflows) e do histórico do Git
> (1.357 commits, de 25/07/2026 em diante). **Nenhum banco foi tocado, nenhuma migration aplicada.**
> Sem nome de pessoa nem de loja; **nenhum valor de segredo** aparece aqui.

## Resumo

| Gravidade | Quantidade |
|---|---|
| Crítica | **0** |
| Alta | **7** |
| Média | **5** |
| Baixa | **7** |

**Nenhuma crítica**: o isolamento entre lojas está de pé (a matriz de RLS mostra `2,1,1,0,0` nas tabelas por
loja: o dono vê as duas, quem é da loja A vê a A, órfão e deslogado não veem nada), e **não há segredo vivo
no código nem no histórico** (seção "O que foi conferido e está bom").

**Os achados mais graves**
1. Nº 4: o admin de **qualquer** loja redefine a senha de **qualquer** operador, inclusive o dono (Edge Function com service role). Corrigido no PR https://github.com/sakura-corp/sakura-system-ace/pull/1361.
2. Nº 8: o admin só da loja A edita, inativa ou apaga o dono (A e B) direto na tabela `operadores`. Issue https://github.com/sakura-corp/sakura-system-ace/issues/1370.
3. Nº 2: qualquer operador da loja, mesmo só de Caixa, grava os dados fiscais da loja (CNPJ, ambiente de emissão, regime). Issue https://github.com/sakura-corp/sakura-system-ace/issues/1365.
4. Nº 1: o bucket das notas fiscais deixa **qualquer logado** (inativo, sem módulo) ler e apagar XML e PDF de todas as lojas da empresa. Issue https://github.com/sakura-corp/sakura-system-ace/issues/1364.

Obs. sobre a gravidade do Nº 1: pela régua ("ler dado de outra loja") caberia Crítica; ficou **Alta**
porque o banco é um por empresa, então "outra loja" é sempre da mesma empresa.

## Achados

Legenda de "Issue/PR": **PR** = conserto já aberto; **#N** = issue que já existia (só citada); **novo** = issue criada
por esta auditoria. Linhas de arquivo são do `main` antes dos PRs desta auditoria.

| Nº | Gravidade | arquivo:linha | O que é | Como explorar (1 linha) | O que fazer | Issue/PR |
|---|---|---|---|---|---|---|
| 1 | Alta | `supabase/migrations/0023_notas_fiscais_xml.sql:17-21` | A policy do bucket `notas-fiscais` só exige `auth.uid() is not null`: sem loja, sem módulo, sem `ativo`. | Login de balconista (ou de inativo) + chave `anon` do app: `storage.from('notas-fiscais').list()/download()/remove()` em todos os arquivos. | Policy por loja (1º pedaço do caminho) e por módulo, com `operador_tem_permissao()`. É migration: vira issue. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1364 |
| 2 | Alta | `supabase/migrations/0033_configuracoes_por_loja.sql:60` (e `:35`, `:85`, `:112`; `0052:45,81`; `0082`; `0085`; `0094`) | `configuracoes_fiscais_loja` e as outras `configuracoes_*_acesso_por_loja` são `for all` com só `operador_tem_acesso_loja()`: qualquer operador da loja grava. O Pix (0081) e a taxa da maquininha (0089) já fazem certo (escrita só do admin). | Balconista só de Caixa dá `update configuracoes_fiscais_loja set focus_nfe_ambiente='producao', cnpj=...` pela API. A matriz prova: `expectativas.csv:321` (`insert` = 1 para `caixa_a`). | Separar leitura e escrita: escrita com `operador_e_admin_da_loja()`, como na 0081. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1365 |
| 3 | Alta | `supabase/migrations/0032_loja_id_tabelas_por_loja.sql:112` | `notas_fiscais_arquivos` só confere acesso à loja, sem módulo: o balconista de Caixa lê e **apaga** os registros das notas. | `delete from notas_fiscais_arquivos` com login de balconista (`expectativas.csv:239-242`, `caixa_a` = 1). | Exigir o módulo de notas ou de OS nas 4 policies. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1364 |
| 4 | Alta | `supabase/functions/redefinir-senha-operador/index.ts:88-99` | A função usa a service role (ignora RLS) e só confere "chamador é admin ativo", **sem** ver se o alvo é de uma loja dele. O banco tem a regra certa para editar operador (`operador_administra()`, 0031:130), a função não a repete. | Admin só da loja A chama `acao: "redefinir"` com o id do dono (A e B), recebe a senha temporária e entra como ele. | Regra mais estrita (todas as lojas do alvo; admin só por quem tem lojas a mais; nunca a própria). **Feito**, no mesmo PR, depois da revisão. O mesmo furo no banco é o Nº 8. | **PR** https://github.com/sakura-corp/sakura-system-ace/pull/1361 |
| 5 | Alta | `supabase/functions/ler-notas-fiscais/index.ts:74` | A função não confere quem chama; depende só do portão do Supabase, que aceita qualquer JWT do projeto, **inclusive a chave `anon`** (pública, dentro de todo computador instalado). O comentário do arquivo diz "autenticado, com o login do operador": o código não faz isso. | Com a chave `anon`, `POST /functions/v1/ler-notas-fiscais` em laço com PDFs grandes: gasta o crédito da Anthropic da empresa. | Porteiro: `operador_tem_permissao('estoque')` como o operador que chamou. **Feito** (sem migration). Republicar a função. | **PR** https://github.com/sakura-corp/sakura-system-ace/pull/1358 |
| 6 | Alta | `supabase/migrations/0031_lojas_e_operador_lojas.sql:77-85`; `src/contexts/AuthContext.tsx:61-80`; `src/lib/auth.ts:31-42` | **Operador inativo.** `operador_tem_acesso_loja()` não confere `ativo` (as outras `operador_e_admin_da_loja` `:91-104` e `operador_administra` `:130-143` **já** conferem, e `operador_tem_permissao` também, 0054:39). O app não barra o login de inativo (só carrega o perfil) e a sessão do Supabase Auth continua válida até vencer. O que o inativo ainda faz: lê e **grava** as `configuracoes_*`, `whatsapp_mensagens`, `notas_fiscais_arquivos`, o bucket de notas, categorias e serviços. As tabelas com `operador_tem_permissao` (clientes, OS, caixa, estoque, RH...) já devolvem 0 para ele. | Operador demitido e inativado continua com o computador logado, ou faz novo login com a mesma senha, e lê as configurações fiscais e as notas. | `ativo = true` em `operador_tem_acesso_loja()`; derrubar a sessão ao inativar. Coberto. **Correção de texto da #1317**: só falta em **uma** função, não em três. | #1317 e #1318 (mais o Nº 1 e o Nº 7, novos) |
| 7 | Média | `supabase/migrations/0016_categorias_e_garantia.sql:18`; `0020_categorias_caixa.sql`; `0029_categorias_servicos.sql`; `0015_rls_exige_login.sql:40` (`servicos`); `0007_operadores.sql:31`; `0031:42,67` (`lojas`, `operador_lojas`) | Policies `for all using (auth.uid() is not null)`: qualquer logado, **inativo incluído**, sem módulo, altera categorias e serviços (preço) e lê a lista de operadores com permissões e lojas. A matriz marca como "decisão de produto" (`2,2,2,2,0`); a #1328 cuida só de `servicos`. | Inativo ou balconista troca o preço do serviço ou renomeia/apaga uma categoria de caixa (os relatórios mudam). | `operador_ativo_com_loja()` (já existe, 0068) no lugar de `auth.uid() is not null`; escrita só com o módulo dono. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1366 (e #1328 para `servicos`) |
| 8 | Alta | `supabase/migrations/0031_lojas_e_operador_lojas.sql:130-145` (`operador_administra`) e `:183-193` (`operadores_atualizacao_admins`, `operadores_exclusao_admins`) | `operador_administra()` só exige **uma loja em comum**. O admin só da loja A, que divide a A com o dono (A e B), edita, inativa ou **apaga** a linha do dono em `operadores`; também edita a si mesmo e outro admin da mesma loja. Não há a trava do último admin. | Admin da A: `update operadores set ativo=false` (ou `admin=false`, ou `delete`) na linha do dono. | Regra: todas as lojas do alvo entre as do chamador; se o alvo é admin, o chamador precisa de lojas a mais; ninguém altera o próprio `admin`/`ativo`/`permissoes`. É migration: issue. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1370 (relacionada: #1317) |
| 9 | Média | `supabase/functions/checagem-fiscal/index.ts:360-376` e **não existe** `supabase/config.toml` | A `checagem-fiscal` usa a service role e atende qualquer GET sem conferir quem chama. A opção `verify_jwt` de cada função não está versionada: a segurança depende de como cada uma foi publicada. | Se publicada sem `verify_jwt`, qualquer pessoa na internet dispara a checagem e grava em `checagem_fiscal_estado`. Com `verify_jwt`, a chave `anon` basta. | `supabase/config.toml` com `verify_jwt` declarado e porteiro na `checagem-fiscal`. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1367 |
| 10 | Média | `package.json:87-90` (`win`, sem certificado) e `:97-102` (`publish`) | O instalador do Windows **não é assinado** e a atualização automática confere o hash contra o `latest.yml` do **mesmo** repositório de versões. Quem publicar uma release ali (token ou conta comprometida) manda código para todas as lojas, e o programa instalado não desconfia. Já está bom: `Release` e `Liberar versão` esperam a aprovação da dona; o token só vive no cofre `lojas`. | Roubo do `TOKEN_VERSOES` ou da conta com escrita no repositório de versões, release com instalador trocado. | 2FA e acesso mínimo no repositório de versões, token com permissão mínima, assinar (#377) e fixar o editor no programa. | #377 (assinatura, só o aviso) + novo: https://github.com/sakura-corp/sakura-system-ace/issues/1368 |
| 11 | Média | (fora do repositório) | O **CSC de produção da NFC-e** apareceu inteiro num print de conversa em 06/11 e a troca segue **pendente** (item no topo da lista). Não está no repositório público, mas é credencial com poder de assinar nota. | Quem tiver o print gera NFC-e como a loja (com o certificado também). | Trocar no portal da SEFAZ e cadastrar na Focus. | #1011 (aberta desde 11/11) |
| 12 | Média | `supabase/migrations/0040_auditoria.sql`, `0053_auditoria_completa.sql` | A trilha de auditoria registra **escrita**, nunca leitura. Com Clientes e OS abertos por operador de confiança, o vazamento de lista de clientes não deixa rastro. | Operador exporta a lista de clientes e ninguém sabe. | Registrar leitura sensível (já está planejado). | #756 |
| 13 | Baixa | `supabase/migrations/0008:13`, `0031:77,91,111,130`, `0054:39` | As 6 funções de permissão são `security definer` com EXECUTE para PUBLIC (as demais do projeto fazem `revoke ... from public, anon`). Devolvem falso para `anon`. | Nenhum hoje (só efeito se alguém acrescentar efeito colateral). | `revoke` e `grant ... to authenticated`. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1369 |
| 14 | Baixa | `.github/workflows/ci.yml:53,88,132` (e os outros 5) | `actions/checkout@v7`, `setup-node@v7`, `cache@v6` presos por **tag**, não por commit. O `revisao-claude.yml:116` já prende por commit. São ações oficiais do GitHub. | Tag movida num comprometimento da ação. | Prender por commit nos outros. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1369 |
| 15 | Baixa | `supabase/functions/redefinir-senha-operador/index.ts:70` (`confirmar-troca`) | Qualquer logado limpa a marca "deve trocar a senha" sem ter trocado. | Operador com senha temporária pula a troca obrigatória. | Conferir a troca ou aceitar o risco por escrito. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1369 |
| 16 | Baixa | `supabase/functions/redefinir-senha-operador/index.ts:33` | A senha temporária saía de `Math.random()`. | Previsível com amostras suficientes (10 caracteres, 54 símbolos). | `crypto.getRandomValues`. **Feito** junto do Nº 4. | **PR** https://github.com/sakura-corp/sakura-system-ace/pull/1361 |
| 17 | Baixa | `supabase/functions/*/index.ts` (CORS) | As 5 funções respondem `Access-Control-Allow-Origin: *`. O login vai em cabeçalho (não em cookie), então o risco é baixo. | Página de terceiro chama a função com um token roubado (já teria o token). | Fechar ao que o app usa. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1367 |
| 18 | Baixa | `RESTAURAR-BACKUP.md:31` e outros documentos | O repositório é público e cita o endereço de uma conta pessoal e o nome do repositório privado de backup, contra a regra "sem nome de pessoa no que é público". | Mapeia onde ficam as cópias (todas cifradas, ver abaixo). | Trocar por papel. | novo: https://github.com/sakura-corp/sakura-system-ace/issues/1369 |
| 19 | Baixa | `supabase/functions/emissor-proprio/index.ts:1432-1470` | O emissor próprio é fail-closed (a função `pode_usar_emissor_proprio()` **ainda não existe**: o porteiro recusa tudo, e só roda em homologação). Quando a função do banco for criada, ela precisa conferir `ativo` e acesso à loja como a da Focus. | Nenhum hoje. | Ao criar `pode_usar_emissor_proprio()`, copiar `pode_usar_focus_nfe()` (0057:151) e testar com inativo. | nota (sem issue) |

> **Já coberto** pelas issues da Leva 9 Onda 0 e **não** repetido aqui: papéis e matriz (#1316), inativo (#1317),
> sair de todos os aparelhos (#1318), permissões finas (#1319), faturar numa transação e com permissão
> (#1320, #1321), item sem preço (#1322), desconto com limite (#1323, #1324), trava de status da OS (#1325),
> apagar OS só o dono (#1326), custo e lucro (#1327, #1328), só consulta de verdade (#1329).

## O que foi conferido e está bom

**1. RLS (estado final, 0001 a 0096).** Todas as tabelas de negócio têm RLS ligada; nenhuma sem policy (as que
não têm policy em algum comando estão em `lacunas-de-proposito.csv`, de propósito e por escrito). `using (true)`
só sobrou em `schema_versao` (leitura de versão, harmless). As views `*_janela` e `ordens_servico_*` rodam
com os direitos do dono, mas o filtro (loja + módulo + `ativo`) está **dentro** delas e o `revoke` tira a escrita.
Todas as funções `security definer` do projeto têm `set search_path = public` (as 32 funções `security definer` das migrations), e as de
efeito (fechar caixa, juntar peças, importação, token da Focus...) fazem `revoke ... from public, anon`. O cofre do token
da Focus (`segredos_fiscais_loja`) não tem policy de propósito: só o porteiro lê, com a service role.

**2. Edge Functions.** `focus-nfe` e `emissor-proprio` conferem o operador **pelo banco**, como ele
(`pode_usar_focus_nfe`), e só então usam a service role; o token nunca volta para a tela; hosts da Focus em lista fechada.
Nenhum arquivo do app (`src/`, `electron/`, `scripts/`) usa a `service_role`; o app só tem a chave `anon`/publicável,
que é pública por desenho.

**3. Segredos no código e no histórico** (1.357 commits). Varridos, sem imprimir valor: JWT (`eyJ...`), `sk-ant-`,
`sk-`, `ghp_`, `github_pat_`, `sb_secret_`, `sbp_`, `xox*`, `AKIA*`, blocos `PRIVATE KEY`, e arquivos `.env`, `.pfx`, `.p12`,
`.pem`, `conexao.json`, `.dev.vars` já commitados. Resultado: **nenhum segredo vivo**. Os 3 acertos de formato são
fixtures de teste (`sk-ant-api03-NAO...`, `sb_publishable_...` em `diagnostico.test.ts`, chave privada
"fictícia" nos testes do emissor) e `.env.example` está vazio. **O que a varredura não pega**: as 3 credenciais de
texto comum que vazaram em agosto (CSC, token e senha do portal da prefeitura) não têm formato; foram trocadas em
19/10 (#505) e o histórico continua público, então a segurança delas depende da troca ter valido (a do CSC de produção é
o Nº 11). O CI varre a árvore atual com `--no-git` (por decisão registrada em `docs/licoes.md`, item 50).

**4. Backup** (`.github/workflows/backup-banco.yml`, `RESTAURAR-BACKUP.md`). O dump sai **cifrado com `age`** por
chave pública (`:344`), a chave privada fica fora do repositório (no computador da dona e num cofre de senhas); vai
para um repositório privado e para um bucket R2; a retenção é por script testado (`scripts/retencao-backup.mjs`); a
senha do banco é mascarada (`::add-mask::`, `:190`), sem `set -x`; os segredos moram no ambiente `backup`
(`:55`), e `permissions: contents: read`. **Risco que sobra**: perder a chave privada deixa as cópias ilegíveis para
sempre (documentado), e "o ambiente `backup` só abre na `main`" é configuração do painel do GitHub, não dá para
conferir por código (Nº 18, item 5 da issue de higiene).

**5. Electron** (`electron/main.ts`). `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
`webSecurity: true` (`:467-470`, e de novo na janela do PDF `:648-651`); CSP por cabeçalho; `will-navigate` e
`window.open` bloqueados (`:480`, `:492`); `shell.openExternal` só com `https` e `wa.me` ou lista fechada (`:363-372`);
todo IPC confere que a chamada veio da tela do app (`:90`, `:100`); nenhum canal aceita caminho de arquivo ou comando;
o envio com certificado (`emissor:mtls-enviar`) só fala com a lista fechada de hosts da SEFAZ de homologação
(`:753`); `fuses` ligados no `afterPack` (`RunAsNode` desligado, só carrega do `app.asar`, `scripts/ligar-fuses.mjs:64-74`).
O que sobra é a assinatura e a integridade da atualização (Nº 10).

**6. Workflows do CI.** Sem `pull_request_target`; `permissions: contents: read` no CI (e `{}` na revisão do
Claude, com `contents: read` e `pull-requests: write` só no job); nenhum `${{ github.event... }}` entra direto em
`run:` (tudo passa por `env:`); os 3 que mexem com banco e versão (`release`, `liberar-versao`, `atualizar-bancos`) e o backup
esperam o ambiente com aprovação; a revisão do Claude só roda a pedido de quem escreve no repositório, recusa PR de fork
e lê as regras da `main`, não do PR. Os segredos nunca chegam a PR de fork (o `pull_request` não os entrega).

## Entregas desta auditoria

- PR do documento: este arquivo, branch `claude/auditoria-seguranca-dez`.
- PRs de conserto (um por assunto, com teste que reprovou antes): `ler-notas-fiscais` (PR 1358) e `redefinir-senha-operador` (PR 1361).
- Issues novas: https://github.com/sakura-corp/sakura-system-ace/issues/1370, https://github.com/sakura-corp/sakura-system-ace/issues/1364, https://github.com/sakura-corp/sakura-system-ace/issues/1365, https://github.com/sakura-corp/sakura-system-ace/issues/1366, https://github.com/sakura-corp/sakura-system-ace/issues/1367, https://github.com/sakura-corp/sakura-system-ace/issues/1368, https://github.com/sakura-corp/sakura-system-ace/issues/1369.
- **Não feito de propósito**: nenhuma migration (toda mudança de banco virou issue, para não furar a fila da Leva 8), nenhum merge, nenhum
  secret ou configuração de serviço alterados.

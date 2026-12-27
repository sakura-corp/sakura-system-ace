# O jeito de trabalhar com o Claude: as gavetas (aprovado por ela em 14/10/2026)

> Parte da memória do projeto. O índice é o `PROJETO_STATUS.md`. Abrir ao mexer em skill,
> gatilho, tarefa agendada ou no jeito de organizar as sessões, e na revisão do mês (R1).

## A ideia

**Ela abre o app, diz o assunto, e o Claude já sabe tudo, já sabe fazer, não consegue fazer
besteira e avisa o que falta**, sem ela precisar repetir, lembrar ou conferir.

**A direção (Sofia, 17/10)**: não somos *vibecoders*, somos ***agentic engineers***: a gente define
o método, as regras e a conferência, e os agentes executam, construindo produto completo, com todas
as camadas, pra vender de verdade. Daí três metas:
- **fluxos padronizados pros sócios**: a mesma entrada, o mesmo formato de tarefa e o mesmo ritual
  pra todo mundo. O jeito solto de uma sessão de planejamento dela (muitos prints e mensagens) **não
  vira padrão**;
- **tudo o mais atualizável e "se melhorando sozinho" possível**, sempre do jeito seguro: o agente
  mede e propõe, ela aprova (trancas, publicação e banco nunca mudam sozinhos);
- **memória e tokens primeiro**: o que otimiza o fluxo vem antes de qualquer outra coisa.

O plano que desdobra isso (memória, tokens, entrada única, pós-venda, segurança, próximos projetos)
está **no privado**: `planos/2026-10-17-memoria-e-fluxos.md` do `caranovavidanova/sakura-corp`.
Os itens são citados pelo código (A1, A2…). O A1 (índice em até 15 KB) foi feito em 17/10.

Até 14/10 a memória fazia tudo isso sozinha. Agora cada coisa vai pra **gaveta certa**:

| Gaveta | O que guarda | Onde fica |
|---|---|---|
| **Memória** (o que o Claude sabe) | decisões, lições, quem ela é, como o projeto é | `PROJETO_STATUS.md` + `docs/` (continua igual) |
| **Skills** (o que ele sabe fazer) | as receitas que se repetem | `.claude/skills/`, cada uma lida só quando é usada |
| **Trancas** (o que não pode acontecer) | as regras que não podem depender de o Claude lembrar | gatilhos em `.claude/settings.json`, CI, regras do GitHub |
| **Afazeres** (o que falta fazer) | o que depende dela e as datas | tarefas no GitHub (as da empresa no privado) + o resumo da segunda |
| **Ver** | o que está acontecendo, de um jeito visual | a sala da Sakura no painel, e o que vier |

## Onde trabalhar e como usar as sessões (14/10)

- **A base é o app do Claude no desktop (Windows)**, e o celular é o controle remoto. Ela já
  trabalhava assim; quase não abre o VS Code nem o PowerShell.
- **As sessões do SSACE continuam na nuvem por padrão.** Uma sessão **no PC dela** fica pra
  quando for preciso ver o programa funcionando, testar ou mexer em arquivos dela. Antes de o
  Claude no PC abrir e clicar no SSACE: o **Supabase de teste** (ninguém testa no banco da Pneus
  Amigão).
- **Uma sessão por assunto.** Acabou o assunto, fecha (o `/fechar` da #471, quando existir). Não
  precisa de sessão de "continuação": a memória faz a ponte. Passou de uns **30 a 40% de
  contexto** (o número no canto direito do app), fecha e abre outra.
- **Por quê**: a cada mensagem o Claude relê a conversa inteira. Sessão parada não custa nada;
  sessão comprida gasta o limite e trabalha pior. Em 14/10, 21 das 75 sessões na nuvem passavam
  de 500 mil tokens.
- **Modelo por tarefa**: o mais forte onde o erro custa caro (nota, dinheiro, migration,
  publicação); o mais rápido pra só ler e resumir. A tabela das categorias (forte, médio, rápido), com o
  modelo de reserva quando um falha, está em `docs/tarefas.md` (17/10).
- **Trabalho de noite, sem ela** (17/10, quando ela pediu "adianta tudo enquanto eu durmo"):
  - listar os repositórios **sem filtro**: filtrar pelo nome dela (`caranovavidanova`) esconde os da
    organização `sakura-corp` (este e o `ssace-versoes`), e o SSACE ficou de fora na primeira tentativa;
  - o `ssace-versoes` **não se mexe** (é por onde a atualização chega nas lojas);
  - **não pegar tarefa de leva** (é da equipe) nem a de uma sessão mãe que ela deixou rodando: conferir
    no GitHub se ela ainda está aberta antes de contar com isso (o status escrito envelhece);
  - tudo em **branch de rascunho, sem mesclar**; o resultado vai **na conversa** (relatório mandado como
    arquivo pra ela), nunca só numa pasta da sessão, que ela não vê.

## Referência nova

Vale para vídeo, print, repositório, artigo ou produto que alguém queira aproveitar. A ficha fica **no arquivo da
frente** que vai usar, numa seção "Referências", para quem abrir a frente achar sem procurar. Aqui no repositório
público, sem estratégia da empresa: essas fichas moram no privado.

| Campo | O que escrever |
|---|---|
| **Caminho** | o link ou o arquivo exato |
| **Tipo** | visual, fluxo, texto, código ou ferramenta |
| **Estado** | guardada, em prova, em uso ou descartada (com o porquê) |
| **Dono** | o papel de quem decide se ela entra |
| **Gatilho** | o fato que dá para observar e que faz ela sair de "guardada" (ex.: "três fotos seguidas sem leitura") |
| **Prova pequena** | o menor teste que diz se presta, antes de construir |
| **Trava** | o que não pode acontecer durante a prova |
| **Não copiar** | o que ela tem que não serve para nós (marca, custo, dado, complexidade, licença) |

Uma linha por referência. Faltou o gatilho ou a prova pequena: ela fica em "guardada" e ninguém começa.

## Testar de uma vez, no fim de semana (23/10/2026)

**Por quê**: testar cada versão antes do próximo PR gastava o limite dela todo dia (o limite
renova a cada 7 dias; em 23/10, primeiro dia da semana, já estava em 13 a 14%).

- **Durante a semana**: PR da equipe entra na `main` com o CI verde e uma revisão do Claude dela
  (código, "Pronto quando", relatório; aprovação e merge pelo `AGENTS.md`, seção 2). **Ela não testa** pra aprovar o próximo.
- **Quem fez testa antes do PR**: no próprio PC, no Supabase de teste, guiado pelo Claude, o que
  a tarefa pede em "No PC de quem fez" (`docs/tarefas.md`). Pra ela sobra **o mínimo**: só o que
  não dá pra ver fora da loja (impressora, nota de verdade, o `.exe`), já em passos exatos.
- **Publicar** pro canal de teste pode ser a qualquer hora: só o **PC dela** recebe. O **Balcão** da
  Pneus Amigão fica no canal **normal** (decidido em 23/10), então nada chega na loja sem ela liberar. Quando
  o teste precisa da loja (a impressora é a do Balcão), o Balcão volta pro canal de teste **só
  no dia de teste** e depois volta pro normal.
- **No fim de semana**: um dia de teste com tudo o que juntou (a lista sai dos "Pronto quando
  (depois de publicar)" dos PRs da semana) e **um Liberar só** no fim.
- **Migration não espera o dia de teste**: entra nas lojas minutos depois do merge (regra permanente,
  25/12/2026). O que a segura é o PR ficar aberto.
- Uma versão que precisa sair **sozinha** (como o Electron 40, #385) continua num número só dela;
  o teste dela vai pro mesmo dia.
- **Revisão em nome da Sofia é sempre decisiva** (Sofia, 11/11/2026): "Aprovar" (com o que falta,
  ex.: o teste no PC) ou "Pedir mudança", **nunca só um comentário**. O painel só conta essas duas pra
  dizer com quem está a bola; um comentário solto deixa a tarefa em "Em revisão", como se faltasse algo
  dela (escritorio#119 melhora o caso do commit que só mexe no relatório).
- **Antes de dizer que um PR não andou**, olhar **todos** os commits desde a última revisão, não só o
  último: em 11/11 o último do #1003 era só o relatório, e o conserto pedido estava no anterior.

## Como usar o `/fechar` e o aviso de conversa comprida (S1 + A3)

**O `/fechar`** (`.claude/skills/fechar/SKILL.md`): digitar `/` mostra ele na lista; ou dizer "vamos
fechar". Ele junta **o que foi decidido, o que ficou aberto e o que vai ser anotado (e onde)** e
**para pra ela conferir**; só depois grava nos arquivos de `docs/`, troca o `docs/onde-parou.md` (o marco
antigo vira uma linha no topo de `docs/historico.md`), faz o commit e o PR (merge: `AGENTS.md`, seção 2), e termina com a
frase "Abra uma sessão nova e diga: …". Se quem fecha é da equipe, ele não mexe no "Onde parou" nem
mescla.

**O aviso** (`scripts/aviso-conversa-comprida.mjs`, ligado em `.claude/settings.json` como gatilho
`UserPromptSubmit`): a cada mensagem ele mede o tamanho da conversa pela última resposta do Claude
no histórico. Passando do limite, avisa o Claude, **uma vez só por sessão**, pra sugerir o `/fechar`.
- **Mudar o limite**: no topo do script, `LIMITE_PERCENTUAL` (hoje 35) e `JANELA_TOKENS` (hoje
  1.000.000, a janela das sessões na nuvem, que mostram `max_tokens` de 1 milhão). Se o app mostrar uma porcentagem diferente da que o aviso
  diz, ajustar a `JANELA_TOKENS`.
- **Testar com o limite baixado** (sem mexer no arquivo): `SSACE_AVISO_LIMITE_PERCENTUAL=1` e
  `SSACE_AVISO_PASTA=<pasta qualquer>` na frente do comando; o teste `npm test --
  scripts/aviso-conversa-comprida` já faz isso.
- **Limite do que foi provado**: o script e o formato do histórico foram provados rodando de verdade;
  que o app dispara o gatilho a cada mensagem e entrega o texto ao Claude é comportamento do Claude
  Code, não foi visto de dentro do app. Conferir na primeira sessão comprida de verdade e, se não
  aparecer, avisar (a lição vira item de `docs/licoes.md`).

## A varredura geral (04/11/2026)

Com cota sobrando antes do reset, ela pediu "olha todos os cantinhos e procura pendências". O que
funcionou: **6 ajudantes só de leitura em paralelo**, um por canto (código, docs, banco e
automações, as issues, o escritório com o caderno, o privado), cada um devolvendo um relatório por
gravidade; depois **um PR por repositório** (docs), as tarefas novas, o fechamento das já feitas
(com a prova no comentário) e um PR de código pequeno com `/code-review`. Nada publicado. Repetir
quando sobrar cota; o resultado de 04/11 está nas #868 e #886.

## A madrugada de cota sobrando (05/11/2026)

> **O que mudou em 26/12/2026:** nenhuma sessão mescla sem a dona presente (`AGENTS.md`, seção 2). De madrugada, os PRs
> ficam prontos e abertos, esperando por ela. O resto do método vale.

Com a cota da semana sobrando perto da renovação, ela pediu pra "queimar os tokens" tirando
coisinhas chatas do futuro enquanto dormia. Funcionou assim (lista na #934, ~30 PRs mesclados):
- **Antes de ela dormir, perguntar tudo de uma vez**: a lista, se abre o
  privado, o que fazer se sobrar tempo. Depois, ninguém pergunta nada.
- **Uma coordenadora leve** (só coordena, não programa) e **uma sessão filha por tarefa ou lote**,
  todas com a tag `madrugada-<data>`. Cada filha recebe as regras da madrugada no topo (`Second
  brain: não precisa`, `Closes #N`, `/code-review high`, PR aberto com o CI verde, sem mesclar) e manda
  **uma** mensagem final pra coordenadora.
- **No máximo 4 ou 5 filhas ao mesmo tempo, com "high"**: 9 de uma vez com "max" gastaram o
  limite de 5h em ~25 min, e tudo parou por horas. Abrir as próximas conforme as primeiras acabam.
- **Ficam abertos pro teste dela**: o que é grande (Electron, versão grande de biblioteca), o que
  tem migration e o que é ambíguo (PR rascunho com opções). **Conferir a numeração das migrations
  entre os PRs abertos**: em 05/11 quatro PRs disputavam dois números.
- **Lembretes** (`send_later`): um no meio da madrugada e outro logo depois que o limite de 5h
  renova, pra retomar com "continue de onde parou" as filhas que pararam.
- **Fora das levas da equipe** e longe de PR aberto dela. No fim: arquivar tudo, um resumo curto
  e a lista do que saiu da fila do Tiago.

## O aviso das pendências no começo da sessão (28/10/2026)

Pedido da Sofia, depois de o painel travar o Tiago numa tarefa de 22/10 que ele tinha esquecido no
nome dele (#699): logo depois de conferir quem é (seção 0 do `PROJETO_STATUS.md`, aqui e no
escritório), o Claude avisa em poucas linhas o que está pendente no nome da pessoa. Sem gancho nem
rotina: o gancho da sessão na nuvem não alcança o GitHub, e uma rotina diária gastaria cota mesmo
sem sessão. É aviso, nunca tranca.

## A lista (todas aprovadas em 14/10)

**A fila** (uma sessão por item, cada uma com a sua tarefa no GitHub):
1. ~~**T1**: segredo barrado antes de sair do computador~~ **feita e provada em 15/10** ([#470](https://github.com/sakura-corp/sakura-system-ace/issues/470), fechada): push protection + ganchos do git + gatilho do Claude (`docs/licoes.md`, item 50).
2. ~~**S1 + A3**: a skill `/fechar` e o aviso de conversa comprida~~ **feitos** ([#471](https://github.com/sakura-corp/sakura-system-ace/issues/471)); como usar, logo abaixo.
3. **A1 + A2**: o que depende dela vira tarefa, e o resumo da segunda de manhã: [#472](https://github.com/sakura-corp/sakura-system-ace/issues/472). **A1 feita em 16/10** (parte pública: etiqueta `sofia`; os da empresa ficam no privado); **A2 feita** (o resumo, ver A2 abaixo).
4. O resto, aos poucos. **Cada item só vira tarefa no GitHub quando chegar a vez dele**, pra não
   encher a lista à toa.

### Memória
- **M1.** O formato continua: índice pequeno que carrega sozinho + `docs/` abertos quando o
  assunto pede.
- **M2.** Saem dela, aos poucos: as receitas (viram skills), as regras (viram trancas) e as
  listas de afazeres (viram tarefas). O "Onde parou" fica curto.
- **M3.** Corrigir o que envelheceu: **feito em 14/10** (a antiga seção 1 do índice, hoje no caderno da Sofia).
- **M4.** As preferências novas: **feito em 14/10** (idem).
- **M5.** O índice em até 15 KB (17/10): a seção 1 saiu do índice, e em 18/10 foi pro caderno da Sofia
  (#608) e o "Onde parou" tem no máximo 8 linhas.

### Skills (o `/gerar-modulo` já existe)
| # | Skill | O que faz |
|---|---|---|
| S1 | `/fechar` | fim de sessão (#471) — **feita**, ver "Como usar o `/fechar` e o aviso" |
| S2 | `/nova-tarefa` | tarefa no **modelo único** de `docs/tarefas.md` — **rascunho de 17/10**, junto com a skill `ritual-de-tarefa` (sessão mãe) |
| S3 | `/publicar` | publica no canal de teste e, quando ela pedir, libera, com o link da rodada |
| S4 | `/atualizar-bancos` | ensaia e aplica a migration em todas as empresas |
| S5 | `/nova-migration` | as regras da seção 3 do índice |
| S6 | `/validar` | as conferências antes de mesclar, e a revisão de código em PR grande |
| S7 | `/mensagem` | texto pra outra pessoa: curto, informal e completo (caderno da Sofia, `mensagens.md`) |
| S8 | `/comparar-visual` | mudança de aparência em 2 ou 3 versões numa página, pra ela escolher |
| S9 | `/loja-nova` | o roteiro da loja nova, do contrato à primeira venda com nota e ao acompanhamento dos 30 dias (aponta pros documentos, não copia) — **rascunho de 18/10**, #590 |
| S10 | `/faxina-memoria` | a faxina da memória |
| S11 | `/ideia` | guarda uma ideia solta numa issue curta com a etiqueta `ideia` (só guarda; barra empresa/preço, sócios, dado pessoal e credencial; print só em texto) — **18/10**, #568 |
| S12 | `/coordenar` | a **sessão coordenadora**: toca 2 ou mais tarefas independentes de uma vez, abrindo uma sessão por tarefa e sendo a ponte com ela; não programa — **rascunho de 18/10**, #573 |
| S13 | `/entrevista` | **dispara sozinha** quando chega uma ideia ou plano ainda aberto ("estou pensando em…"), e não em defeito, ajuste pequeno nem pedido já fechado (#586); antes de planejar: o Claude pergunta em rodadas curtas, com a recomendação em cada pergunta, até fechar todas as pontas, e entrega as decisões prontas pra `nova-tarefa` — **18/10**, #578; aprovada (sem o "RASCUNHO") na #586 (adaptada do `mattpocock/skills`, MIT) |
| S14 | `/teste-primeiro` | **dispara sozinha** sempre que for escrever ou mudar código com comportamento testável, e não em mudança só de texto, documentação ou aparência (#586); o teste antes do código, uma fatia por vez, visto reprovar pelo motivo certo; os chefes de código usam ao escrever código — **18/10**, #578; aprovada (sem o "RASCUNHO") na #586 (adaptada do `mattpocock/skills`, MIT) |
| S15 | `/diagnostico` | **dispara sozinha** num defeito de causa ainda desconhecida ("não funciona", "às vezes some"), e não quando o conserto é óbvio e de uma linha (#586); achar a causa de um defeito antes de consertar: um comando que reproduz, hipóteses com previsão, teste de regressão e limpeza; os chefes de código usam ao investigar defeito — **18/10**, #578; aprovada (sem o "RASCUNHO") na #586 (adaptada do `mattpocock/skills`, MIT) |

**S3, S4 e S5 rodam sempre no modelo mais forte.**

**As três portas** (18/10, #568): **ideia solta** → `/ideia`; **planejar** (só a Sofia) →
`nova-tarefa`; **fazer** (todo mundo) → copiar o texto da tarefa no painel. Nenhuma outra.

**Quando usar a `/coordenar`** (18/10, #573): com **2 ou mais tarefas independentes** que ela quer
tocar ao mesmo tempo, só a Sofia por enquanto. Pra uma tarefa só, ou curta, uma sessão direta sai
mais barato (cada sessão nova gasta perto de 70 mil tokens só pra começar). Não é uma quarta porta:
as tarefas continuam sendo escritas com a `nova-tarefa`.

Como as skills funcionam:
- **Não precisa decorar**: o Claude reconhece pelo pedido, e digitar `/` mostra a lista.
- **`description` curta (até ~3 linhas, umas 300 a 400 letras)**: ela carrega em toda sessão; o corpo só carrega quando a skill é usada. Diz a situação de usar e a de não usar (18/10, #586).
- **Skill nova só com a aprovação dela**: quando algo se repetir umas 3 vezes, o Claude propõe.
- **Skill que "evolui sozinha" (16/10)**: o agente só **propõe** a skill nova ou a mudança, e ela
  aprova antes. A proposta natural é a revisão do mês (R1). Mexer em trancas (publicar, liberar,
  banco, regras do repositório) nunca é sozinho. Os agentes do Escritório: `docs/painel.md` do `sakura-corp/escritorio`.
- **Quando uma skill falhar**, ou ela corrigir o Claude no meio de uma, a skill é consertada na
  hora, como as lições.

### Os chefes por função (rascunho de 17/10, a Sofia ainda aprova)
Cinco skills, uma por função, em `.claude/skills/chefe-<função>/`: `chefe-frontend`,
`chefe-backend` (backend e dados), `chefe-seguranca`, `chefe-marketing` (marketing e conteúdo) e
`chefe-tester`. Só são acionadas quando o texto da tarefa pede "você é o chefe de <função>" (o
painel monta esse texto a partir da etiqueta `chefe:<função>`). O chefe chama ajudantes dentro da
própria sessão e termina com PR aberto e relatório; nunca mescla nem publica. Manual para quem
trabalha: `docs/equipe.md`, "Começar uma tarefa". Evolução dessas skills é proposta e
entra na revisão do mês (R1).
**Relatórios e revisor (17/10)**: cada chefe grava o relatório da tarefa em `docs/relatorios/`
(formato em `docs/relatorios/README.md`) e a skill `revisor-de-chefes` lê essa pasta e propõe
melhorias nas skills dos chefes, **sempre em PR aberto** para a Sofia aprovar. Sob demanda: abrir uma
sessão e escrever "use a skill revisor-de-chefes" (pode dizer o chefe, a tarefa ou o período).

### Trancas
Já existiam em 14/10:
- o CI (tipos, lint, fusos, contraste, telas, Electron, permissões, migrations, `gitleaks`);
- a `main` protegida;
- o cofre `lojas`;
- as versões no `ssace-versoes`.

As novas:
- **T1.** Segredo barrado antes de sair do computador (#470): **feita e provada em 15/10** (o 1º teste numa sessão nova falhou e levou aos ganchos do git; o 2º passou).
- **T2.** As regras da equipe (seção 0 do índice) viram configuração: o Claude deles fica
  impedido de publicar, liberar, mexer em banco ou adicionar o repositório privado. Com o Claude
  Team, isso se trava de um lugar só.
- **T3.** As regras de código da seção 3 do índice que ainda são só texto viram lint (o `??` no
  `import.meta.env`, o `toISOString().slice`, o `window.prompt`): **feita em 05/11/2026** (#873),
  as três são erro no `npm run lint` (`eslint.config.js`; o que o lint não pega do `??` está no
  item 8 de `docs/licoes.md`).
- **T4.** Um aviso automático se o índice da memória passar de **15 KB** (era 30 KB; baixou em 17/10, no A1 do plano de memória): **feita em 17/10**, um passo do CI ("Tamanho do índice da memória") que só avisa, nunca reprova; a skill `fechar` também mede.

### Afazeres
- **A1.** O que depende dela vira tarefa no GitHub (#472): **feita a parte pública em 16/10**. Os itens do sistema e da loja são tarefas com a etiqueta `sofia` (busca `label:sofia`); os da empresa continuam no repositório privado e na lista de `docs/pendencias-e-futuro.md`, só pelo nome.
- **A2.** O resumo da segunda de manhã (#472): **criado em 17/10** como tarefa agendada, toda segunda às **9h29** (Brasília), com aviso no celular; só lê. **Fixado no modelo Opus em 17/10**, pra não falhar por falta de crédito de outro modelo. Pra mudar o horário ou desligar, pedir na sessão (a tarefa se chama "Resumo de segunda"). **Pausada em 04/11/2026** (a da conta pessoal já estava; #625 fechada): o resumo agora é o do escritório, logo abaixo.
  **A versão pelos créditos da API** (escritorio#17, 28/10/2026): o workflow `resumo-de-segunda.yml`, no `sakura-corp/escritorio`, roda no mesmo horário (e à mão, pelo botão "Run workflow"), no Sonnet, chamando a API direto (a ação do Claude Code não aceita os créditos), e sai como uma issue com a etiqueta `resumo` lá, marcando a Sofia (o aviso chega pelo app do GitHub); a da semana anterior é fechada. Lê o `sakura-system-ace` e o `escritorio`, **nunca** o privado da empresa. **É o resumo que vale desde 04/11/2026**: a rotina antiga foi pausada e a #625 fechada. Detalhe e travas: `docs/decisoes.md` do escritório.
- **A5.** A conferência automática dos PRs da equipe: **criada em 20/10 e desligada no mesmo dia** (Sofia). A tarefa agendada "Conferir PRs novos da equipe" está pausada, não apagada. **Como ficou**: o GitHub avisa a Sofia do pedido de revisão, e ela pede "confere o PR #N" na sessão em que estiver. Essa sessão confere e chama `subscribe_pr_activity` no PR, então fica sabendo na hora quando ela mescla e confere a issue, o CI da `main` e a publicação na Cloudflare. **Os avisos de um PR chegam a uma sessão só**: a que chamou o `subscribe_pr_activity` por último. As funções que a equipe liga na sessão dela estão em `docs/equipe.md`, "As funções da sessão que valem a pena". **Desde 28/10 (escritorio#16)**: quem é da equipe escreve `@claude revisa` no PR e o Claude deixa a revisão ali mesmo, pelos créditos da API (Sonnet, uma chamada só, uns US$ 0,05 por revisão; `.github/workflows/revisao-claude.yml` e `.github/scripts/revisao-claude.sh`); a sessão da Sofia só lê o que ele achou. A revisão só vê as regras da `main` e o diff, então não substitui o `/code-review` de PR grande. Só por pedido; em todo PR, só se ela quiser depois.
- **A3.** O aviso de conversa comprida (#471): **feito**, ver "Como usar o `/fechar` e o aviso".
- **A6.** **O escritório** (Sofia, 27/10/2026): a reunião com agentes, a Recepção e a **caixa da Sofia** (uma rotina na cota do Tiago junta o que espera por ela, e ela só responde). O plano e o andamento moram no repositório privado `sakura-corp/escritorio` (seção 2 do índice de lá); o Tiago lidera. A regra que vem com ele: **a cota da Sofia é a mais escassa**, então tudo que puder rodar na cota da equipe roda lá.
- **A4.** Arquivar as sessões antigas que estiverem seguras: **depois** (ela, 14/10). O Claude
  confere quais têm trabalho fora do GitHub e mostra a lista antes de arquivar.

### Reavaliar
- **R1.** **Uma vez por mês**, uma sessão agendada traz uma proposta curta: quais skills foram
  usadas e quais nunca; o que se repetiu e ainda não é skill; onde o Claude errou; que ferramenta
  nova vale testar. **A revisão do mês inclui rodar o `revisor-de-chefes`** (relatórios em
  `docs/relatorios/`), cujo PR aberto entra nesta mesma proposta. Ela aprova ou corta. **Ferramenta vista em vídeo entra aqui**, e passa pelo
  filtro "isso tira trabalho de verdade?".

### Ver
- **V1.** Testar um visualizador pronto (Pixel Agents e parecidos): só numa sessão no PC, e
  **depois de ler o código** (eles leem as sessões, e as sessões têm coisa sensível). Eles só
  enxergam sessões que rodam no PC.
- **V2.** Um mod no app do Claude, um painel ao lado da conversa com as sessões e o que cada uma
  está fazendo.
- **V3.** **A sala da Sakura**, no painel: **já está na leva 0**, tarefas **#467** (com dados de
  exemplo, a 3ª) e **#468** (ao vivo, a última). Detalhe em `docs/painel.md` do `sakura-corp/escritorio`.

## Outra coisa combinada: arrumar o PC dela (depois)

Os arquivos do PC dela estão bagunçados, e ela não sabe se tem a pasta do projeto lá. O plano,
numa sessão própria **no PC**:
1. **inventário**: nada se mexe, só uma lista;
2. **decidir juntas** como fica;
3. **arrumar**: o Claude move com a aprovação dela e **não apaga nada** (o que parecer lixo vai
   pra uma pasta "Revisar").

Os cuidados:
- não mexer na instalação do SSACE nem em pasta de sistema;
- antes de mover uma pasta ligada ao GitHub, conferir se ela tem trabalho que não subiu;
- documento pessoal pode ser organizado, mas **nunca vai pra memória**.

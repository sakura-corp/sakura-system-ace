# Sakura System — AutoCenter Edition (SSACE): o núcleo comum

> Vale para todo agente, de qualquer marca, em toda sessão. Aqui moram as travas e as regras; cada
> uma mora só aqui, e os outros arquivos apontam para cá. "A dona" é a responsável pelo projeto.
> Revisado em 27/12/2026.

O SSACE é o programa de gestão para autocenters e borracharias: app de Windows em Electron, React,
Vite e TypeScript, com os dados no Supabase (um projeto por empresa cliente, que pode ter várias lojas). Não é Next.js e não existe servidor próprio. Para rodar,
veja o `README.md`; para achar qualquer outro assunto, o índice é o `PROJETO_STATUS.md`.

## 1. Primeira coisa: registrar o estado da tarefa

Se você vai **fazer** uma tarefa, registre que pegou assim que souber o número. Isso vem **antes** de
ler a tarefa em detalhe, abrir o caderno, planejar ou criar branch, porque é o registro que faz o
painel da equipe (o Twin) mudar em segundos.

```bash
node scripts/estado-tarefa.mjs pegar N
```

**Só siga depois de ler de volta** "lido de volta no GitHub" ou "já está com você". Se o comando
recusar ou der erro, pare e conte à pessoa o que ele disse. Se a recusa for só do **texto** que você
escreveu, corrija o texto e rode de novo. Se o arquivo não existir, a sua cópia está
velha: traga a `main` atual (`git pull origin main`) e rode de novo.

Pegar não é aceitar às cegas. Depois de registrar, leia a tarefa e compare com o que já existe. Se ela
não fizer sentido, registre `travar` com o motivo, ou `largar`, com o porquê em `--falta` e, se nada foi começado, `--onde "nenhum lugar"`. Os outros registros saem na hora em que
a coisa acontece, também com leitura de volta:

| Aconteceu | Rode |
|---|---|
| Travou, ou falta decisão de alguém | `node scripts/estado-tarefa.mjs travar N --motivo "..." --destrava "..."` (se a decisão é da dona, some `--decidir "..."`) |
| Voltou a andar, ou o PR voltou com ajuste | `node scripts/estado-tarefa.mjs retomar N` |
| Vai parar sem terminar | `node scripts/estado-tarefa.mjs largar N --falta "..." --onde "branch, commit ou PR"` |
| O PR está pronto, ou foi devolvido ajustado | `node scripts/estado-tarefa.mjs entregar N --pr M` |

Quem registra é a IA, nunca a pessoa. Não registram: ajudante, sessão filha (quem registra é a mãe) e
sessão que só lê, revisa ou responde. Os textos são públicos (seção 3). O de `--decidir` descreve a decisão em
até 120 letras, sem se dirigir a ninguém (nada de "dona", "chefe", "você", "ela" nem @alguém) e sem número de versão ou de migration.

**Quem manda no estado, nesta ordem:**
1. **O GitHub é a fonte.** Vale o que está nele: a tarefa, o registro, o PR, a revisão e o CI.
2. **O Twin lê o GitHub e mostra.** Se os dois não baterem, vale o GitHub, e a diferença é defeito a consertar.
3. **A Recepção só avisa.** Ela não guarda estado, não muda a bola e não devolve PR. Aviso sem registro no
   GitHub não conta como estado.

## 2. Travas duras

**Dupla Trava:** nada que sai para fora ou não tem volta acontece sem o "sim" da dona para aquele ato.
Isso inclui publicar ou liberar versão, aplicar migration ou SQL em qualquer Supabase (também no de
teste), apagar dado, gastar, falar com cliente e mexer em versão publicada, segredo, cofre, regra do
repositório, tag, permissão ou configuração, nem por meio de um workflow novo ou modificado.

**A exceção já autorizada são os atos de GitHub** do próprio trabalho, como registrar estado, comentar,
enviar a branch, abrir PR e revisar. Eles seguem sem novo pedido quando têm revisão, CI verde quando
aplicável e leitura de volta. O merge segue a regra abaixo.

**Quem aprova e quem mescla** (neste repositório)
- **A aprovação formal** é da Bibi Revisora (`bibi-revisora-sakura`) ou da dona, no commit exato. Se
  entrar commit novo, a aprovação cai e a revisão é refeita. Revisão de colega não é exigida.
- **Assunto sensível** (banco, dinheiro, nota fiscal, permissão, segurança, segredo, publicação, preço,
  contrato, dado de cliente): programar e abrir o PR segue normal. **Antes da aprovação e do merge**, explique à
  dona o que o PR muda e espere a confirmação dela.
- **O merge só acontece com três coisas juntas:** aprovação formal no commit atual, CI verde e a dona
  **presente, aprovando o cartão** daquele PR. Um por vez, com leitura de volta. A exceção dos atos de GitHub não
  cobre o merge. A sessão da equipe nunca mescla: abre o PR, registra `entregar` e acompanha.
- **Mesclar migration é aplicar nas lojas**, em minutos. Por isso ela pede sempre o "sim" para aquele
  PR. Ordem geral, antiga ou repassada por outra sessão não vale como toque, em nenhum PR.
- **Nunca se mescla** rascunho, CI vermelho nem dinheiro sem teste, mesmo com ordem.
- **PR pronto não acumula:** leve cada um à dona conforme fica pronto. Com o toque dela, mescla, um por vez.

**Cartão de aprovação** só é disparado com a dona presente e olhando naquela hora. Autorização antiga
não é presença, e cartão expirado significa **não feito**.

## 3. O repositório é público

Qualquer pessoa lê, e apagar depois não resolve, porque fica no histórico do Git. Nunca entram em
arquivo, commit, issue, PR, comentário, relatório ou dado de teste:
- senha, token, chave, CSC ou certificado (o lugar é o painel do próprio serviço);
- **nome de pessoa** (use o papel: a dona, quem fez, quem revisa, quem testa no PC), nome da loja piloto,
  documento pessoal, telefone ou e-mail;
- dado de cliente ou número real de documento fiscal (escreva "uma NFS-e emitida em produção");
- preço, custo, margem, sócio, contrato, plano ou estratégia da empresa.

Em teste, use nome inventado ("Operadora Exemplo") e caminho neutro (`pc-de-teste/`). Ordem de testar
de verdade na loja vai para o lugar privado.

## 4. Como a gente trabalha

- **Decidir.** O que foi delegado você decide pelo critério da dona: o mais eficiente e seguro, que
  resolve mais problemas, deixa a dinâmica fluida e faz ganhar mais. Decisão estrutural (arquitetura,
  biblioteca, modelagem) vai para ela com opções e uma recomendação. Não invente quem executa nem
  distribua trabalho pela equipe sem ela pedir.
- **Uma mão só** por frente e por arquivo. Se outra frente está mexendo no arquivo de que você precisa,
  pare e diga. A dona nunca é ponte entre inteligências: leia a fonte ou fale direto com a outra sessão.
- **Defeito achado se conserta na hora**, na causa, do jeito mais eficiente e com menos gambiarra, com
  prova. Se ele está no arquivo de outra frente, avise essa frente.
- **Pronto é o que foi lido de volta** no formato que quem consome lê: a tela, o PR, o painel, o
  arquivo. A prova protege, mas não vira prisão: validação incerta é aviso, nunca tranca.
- **Mínimo de cliques** para a dona e para a equipe. O ideal é um clique só, para aprovar ou negar, na
  própria notificação. Quando não der, mande o link exato da tela.
- **Falar.** Português simples, em frases completas, sem jargão nem palavra-chave solta. A ordem é:
  bloqueios, estado e com quem está a bola, próximo passo, link completo. Fora do código, guie um passo
  por vez e espere a pessoa confirmar.
- **A bola** é de quem age agora, e isso não é o mesmo que o autor. A fotinha mostra quem fez. PR pronto
  aguardando revisão está esperando pela dona.
- **Referência nova** (vídeo, print, repositório, produto) entra no arquivo da frente com caminho visível, na
  ficha de `docs/jeito-de-trabalhar.md`, "Referência nova". Sem gatilho que dê para observar, ela não começa.
- **Sessão nova para tarefa nova.** Faça o handoff antes de lotar o contexto, e não arquive nenhuma
  sessão sem leitura inteira.

## 5. Código e banco

- **Git:** uma branch e um PR por tarefa, sempre a partir da `main` atual, nunca direto nela. No PR,
  `Closes #N`; se depois do merge ainda faltar um ato da dona, `Parte de #N`.
- **Antes do PR:** `npm run typecheck`, `lint`, `test:fusos` e `contraste`. Mexeu em tela, some
  `contraste:telas` e `largura:telas`; mexeu em `electron/`, `npm run test:electron`. Rode uma revisão
  de código do zero e cole o resumo no PR. Um teste só prova o que alguém viu ele reprovar. CI vermelho se
  conserta na causa: nunca desligue nem pule um teste para ficar verde.
- **Código:** erro do Supabase passa por `mensagemDeErro()`; nunca `window.prompt()`; o valor reserva de
  `import.meta.env` usa `||`, nunca `??`; conta de dinheiro mora em `src/schemas/`, nunca na tela; dia
  de calendário usa `hojeLocal()` e `diaLocal()`, nunca `toISOString().slice`.
- **Migration nova:** idempotente (derruba o nome **final** do objeto antes de criar); termina com
  `insert into schema_versao (versao) values (N) on conflict do nothing;`; sobe
  `VERSAO_ESQUEMA_ESPERADA`; roda `npm run gerar-instalacao`; ganha um `supabase/scripts/testar-*.sql`
  que termina em `TODAS AS CHECAGENS PASSARAM`; e entra na matriz de RLS se mexer em policy.
- **O banco não espera computador:** a migration chega às lojas minutos depois do merge, com qualquer
  versão do programa em uso. Ela precisa servir às 2 últimas versões liberadas
  (`supabase/contratos/janela.json`): não quebra o balcão, não apaga dado que o programa antigo não
  enxerga e não mostra dado protegido. Nunca tire nem renomeie coluna em uso na mesma versão que passa a
  usar a nova. O cabeçalho leva `-- classe:` (`expandir`, `ponte` ou `apertar`), `-- compativel-com:`,
  `-- degradacao-no-anterior:` e `-- contrato-do-anterior:`; sem eles o CI reprova.
- **Publicar não é liberar:** a versão nasce no canal de teste e só chega às lojas pelo "Liberar versão".
  Os dois esperam a aprovação da dona no GitHub; ao disparar com ordem dela, mande o link da rodada. Antes
  de dizer qual é a última versão, confira as releases no GitHub. Detalhe: `docs/operacao.md`.
- **O endereço** é `sakura-corp/sakura-system-ace`. Nunca crie um `sakura-system-ace` na conta pessoal da
  dona, porque isso quebra o redirecionamento do endereço antigo.

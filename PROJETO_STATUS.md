# Sakura System — AutoCenter Edition — Índice do projeto

> ## ⛔ NENHUMA CREDENCIAL, E NADA PESSOAL OU DE PREÇO, NESTE REPOSITÓRIO
>
> O repositório é **público** (precisa ser, pro auto-update funcionar — `docs/licoes.md`, item 21).
> Tudo que está aqui qualquer pessoa lê, e apagar depois não resolve: fica no histórico do Git.
> - **Senha, token, chave, CSC, certificado**: o lugar é o painel do próprio serviço. O CSC da SEFAZ,
>   o token do Giap e a senha do portal da prefeitura já vazaram por aqui (trocados em 19/10, #505).
> - **Assuntos da empresa e pessoais** (sócios e porcentagens, abertura do CNPJ, preço, custo por
>   loja, margem, plano de equipe): vão no repositório **privado** `caranovavidanova/sakura-corp`.
>   Uma loja cliente não pode ler a margem dela aqui. Não é carregado sozinho: quando o assunto for
>   empresa, sócios ou preço, adicionar esse repositório à sessão (`add_repo`) e ler lá.

## 0. Antes de tudo (ler antes de tudo)

**Conferir quem está trabalhando**: a conta do GitHub da sessão
(`mcp__github__get_me`, ou `gh api user --jq .login`) ou o e-mail do Git (`git config user.email`).
Se não der pra saber, perguntar.

**Abrir o caderno de quem está trabalhando**: o repositório privado `<usuário>/segundo-cerebro`
(no Claude do PC, que não tem `add_repo`: a pasta `segundo-cerebro` na pasta do usuário, a que o
Obsidian abre), só o da própria pessoa, e seguir o `CLAUDE.md` de lá, **a não ser que a tarefa diga
`Second brain: não precisa`** (`docs/tarefas.md`). **Vale mesmo quando a primeira mensagem é uma
pergunta curta**: abrir antes de responder. Se não abrir (não existe ainda, ou a sessão não
alcança): avisar, dizer se dá ou não pra fazer a tarefa sem ele e **perguntar se a pessoa quer
seguir**. É aviso, nunca tranca.

**Quem é quem, papéis e as regras da equipe saíram deste arquivo.** O manual completo está no repositório privado `caranovavidanova/sakura-corp` (arquivo `EQUIPE.md`); o resumo de como contribuir está em
`docs/equipe.md`; as fichas das pessoas estão no caderno `pessoas/`; as decisões de negócio do
SSACE estão no caderno `projetos/ssace-decisoes.md`; os assuntos da empresa, no caderno `empresa/`.
O aviso de pendências no começo da sessão está no caderno (`jeito/sessao-e-memoria.md`).

## Como esta memória funciona

Este arquivo é **o índice**: carrega sozinho em toda sessão (`CLAUDE.md` importa ele), então fica
em **até 15 KB** (o CI avisa se passar). O resto mora em `docs/` e **só é aberto quando o assunto
pede**:

| Arquivo | O que tem | Abrir quando |
|---|---|---|
| `docs/decisoes.md` | o projeto, regras pra empresa e loja nova, identidade visual, **tabela de decisões técnicas** | antes de qualquer decisão estrutural |
| `docs/estrutura.md` | pastas, padrão de código, **padrão de formulário** (react-hook-form + zod) | antes de criar arquivo/módulo novo |
| `docs/banco.md` | as migrations, cada tabela, multi-loja, RLS | antes de mexer em banco/migration |
| `docs/licoes.md` | as dívidas técnicas e os **padrões de bug** já vividos | ao investigar bug, e antes de mexer em área sensível |
| `docs/modulos.md` | estado de cada tela/módulo hoje | antes de mexer num módulo |
| `docs/pendencias-e-futuro.md` | **"O que depende dela"**; o que não existe; a parte fiscal (playbook por loja nova) | ao planejar, e quando ela perguntar "o que falta?" |
| `docs/operacao.md` | rodar, instalar empresa nova, **publicar/liberar**, backup, atualizar bancos, voltar versão | ao publicar, rodar migration ou instalar loja |
| `docs/historico.md` | estado do Git e os "onde parou" antigos, do mais novo pro mais velho | quando precisar do detalhe de um marco |
| `docs/visao.md` e `docs/comparativo-anexar.md` (moram no `sakura-corp/escritorio`, privado) | **pra onde o SSACE vai** e o concorrente Anexar × o que temos. **Plano e estratégia novos nascem no escritório**, nunca aqui: este repositório é público (decidido em 11/11/2026) | ao planejar funcionalidade nova, falar do futuro ou de venda (abrir o escritório com `add_repo`; se a sessão não alcança, seguir sem e avisar) |
| `docs/jeito-de-trabalhar.md` | **o método com o Claude**: skills, trancas, afazeres, a fila | ao mexer em skill, gatilho ou tarefa agendada, e na revisão do mês |
| `docs/tarefas.md` | **o modelo único de tarefa**, as etiquetas, **a tabela de modelos** e o que fazer quando o modelo falha | ao escrever ou começar uma tarefa, e quando uma sessão falhar por modelo ou crédito |
| `docs/projetos-secundarios.md` | **os projetos secundários**: o fluxo da proposta, quem faz o quê, as etiquetas | quando o assunto for projeto secundário ou proposta |
| `docs/equipe.md` | **o guia curto de como contribuir** (o manual completo está no privado `caranovavidanova/sakura-corp`, arquivo `EQUIPE.md`) | quando quem trabalha não é a responsável pelo projeto |
| `docs/supabase-de-teste.md` | **o banco de teste da equipe** e os dados de exemplo | ao mexer no banco de teste ou em `supabase/exemplo/` |
| `docs/painel.md` | aviso: o painel da equipe mora no `sakura-corp/escritorio` | ao procurar o painel |
| `MELHORIAS.md` | o guia de melhorias (TR-/TL-/FN-), 227 KB | só quando ela citar um item |

**Referências antigas continuam valendo**: "item 33 da seção 6" é `docs/licoes.md`; a seção 5 é
`docs/banco.md`, a 7 `docs/modulos.md`, a 8 `docs/pendencias-e-futuro.md`, a 9 `docs/operacao.md`.
A seção 1 de antes de 18/10 (e o arquivo que nasceu dela em 17/10) está no caderno da responsável pelo projeto.

**Como manter**: ao fim de cada sessão (skill `fechar`), **substituir** o "Onde parou" lá embaixo
por um novo de **no máximo 8 linhas** e mover o antigo pro topo dos marcos em `docs/historico.md`.
O detalhe vai pra tarefa (issue/PR) ou pro `docs/` certo, nunca aqui; **o que depende dela vira
tarefa com a etiqueta `sofia`**. Preferência nova de quem trabalha vai pro caderno da pessoa (seção 1),
nunca aqui.

## 1. Como trabalhar com quem está na tela (o jeito de cada um mora no caderno da pessoa)

1. **Português simples, sempre em português**, sem jargão: ninguém aqui precisa saber programar
   pra entender a resposta.
2. **Fora do código, um passo por vez**: onde clicar, o que deve aparecer, e esperar a pessoa
   confirmar antes do próximo.
3. **Decisão estrutural** (arquitetura, biblioteca, modelagem): opções + recomendação, e esperar
   o "sim" da responsável pelo projeto. Construir em etapas pequenas, mostrando funcionando.
4. **O caderno de quem está trabalhando**: o repositório privado `<usuário>/segundo-cerebro`, na
   conta do GitHub da própria pessoa (o da responsável pelo projeto: `caranovavidanova/segundo-cerebro`). É o
   `CLAUDE.md` de lá que diz o jeito da pessoa; quando abrir está na seção 0. O que mudou no jeito
   dela é proposto no fim da sessão (skill `fechar`) e gravado direto lá, sem PR, depois do "confere".

## 2. O projeto em um parágrafo

**Sakura System** é uma linha de sistemas de gestão por nicho. O primeiro é o **SSACE — Sakura
System AutoCenter Edition**, pra autocenters/borracharias: app desktop Windows (Electron + React +
Vite + TypeScript + Tailwind v4), dados no Supabase (um projeto por empresa cliente; uma empresa
pode ter várias lojas). Fase atual: preparar a venda pra outras empresas (fase 2). Detalhe em
`docs/decisoes.md`.

## 3. Regras que valem em toda sessão (o resto está em `docs/decisoes.md` e `docs/estrutura.md`)

- **Git**: branch de trabalho → PR → **mesclar direto na `main`**, sem esperar aprovação (até existir
  uma v1.0). **Só com ordem escrita da responsável pelo projeto** (seção 0); os outros abrem o PR e
  param. Depois, dizer a ela em português simples o que mudou e o que ela precisa fazer.
- **Migration nova**: idempotente (dropar o nome **final** do objeto antes de criar); termina com
  `insert into schema_versao (versao) values (N) on conflict do nothing;`; sobe
  `VERSAO_ESQUEMA_ESPERADA`; rodar `npm run gerar-instalacao`; ganha um
  `supabase/scripts/testar-*.sql` (termina em `TODAS AS CHECAGENS PASSARAM`) e entra na matriz de
  RLS se mexer em policy. Nunca tirar/renomear coluna em uso na mesma versão que passa a usar a nova.
- **Ordem de subir**: migration **antes** da versão. O workflow "Atualizar o banco de todas as
  empresas" roda **sozinho quando o CI da `main` fica verde** (e, de reserva, às 9h e às 18h de
  Brasília) — **mesclar migration é aplicar nas lojas**. Na mão continua existindo
  (ensaiar, aplicar na hora). Passo a passo em `docs/operacao.md`.
- **O banco não espera computador** (regra permanente da dona, 25/12/2026). Migration mesclada com o CI
  verde vai pras lojas em minutos, com qualquer versão do programa em uso. Então toda migration nova
  serve pro programa **anterior** (as 2 últimas versões liberadas, `supabase/contratos/janela.json`):
  não quebra no balcão, não apaga dado que ele não enxerga e não mostra dado protegido. No cabeçalho:
  `-- classe:` (`expandir`, `ponte` ou `apertar`), `-- compativel-com:`, `-- degradacao-no-anterior:` e
  `-- contrato-do-anterior:`. O CI reprova sem isso, e com `versao-minima-do-programa`, que acabou.
- **Publicar ≠ liberar**: versão nasce no canal de teste; só chega nas lojas pelo workflow
  "Liberar versão para todas as lojas". **Teste de fim de semana** (23/10;
  `docs/jeito-de-trabalhar.md`): no meio da semana, PR entra com CI verde e revisão do Claude. Não publicar nem liberar sem pedido dela. Desde 30/09 o
  Release, o Liberar e a rodada **manual** do Atualizar bancos **esperam a aprovação dela no
  GitHub** (cofre `lojas`): depois de disparar, avisar que ela precisa aprovar, **já com o link
  direto da rodada** (08/10: "cadê o link"). A rodada automática dos bancos usa o cofre
  `lojas-automatico` (só a `main`, sem aprovação), porque só entrega o que já foi mesclado.
- **Antes de dizer qual é a última versão**, conferir as releases reais no GitHub — este arquivo já
  errou isso.
- **Código**: erro do Supabase → `mensagemDeErro()`; nunca `window.prompt()`; fallback de
  `import.meta.env` com `||`, nunca `??`; conta de dinheiro nunca dentro de tela (`src/schemas/`);
  dia de calendário com `hojeLocal()`/`diaLocal()`, nunca `toISOString().slice`.
- **Validar antes de mesclar**: `npm run typecheck`/`lint`/`test:fusos`/`contraste`; tela mexida →
  olhar renderizada (`contraste:telas` e `largura:telas`); mudança de Electron → `npm run
  test:electron`. **PR grande: uma revisão de código do zero antes de mesclar** (`/code-review`;
  em 03/10 ela achou 2 problemas reais que os testes não pegavam), conferindo cada ponto antes de
  mexer, porque a revisão também erra. Teste só prova o que se viu
  ele reprovar (quebrar de propósito).
- **Validação incerta é aviso, nunca tranca** (`docs/licoes.md`, item 33).
- **Rascunho que só existe no computador da sessão se perde**: quando a sessão fica parada, o
  container pode ser desligado. O que ela ainda vai revisar vai pro repositório antes de ela sair.
- **Endereço**: `sakura-corp/sakura-system-ace` desde 29/09/2026. **Nunca criar um repositório
  `sakura-system-ace` na conta pessoal dela** (quebra o redirecionamento do endereço antigo).

## 4. Onde parou (no máximo 8 linhas; os anteriores estão em `docs/historico.md`)

### 25/12/2026: o banco não espera mais computador, e a fila entrou
- **Handoff da 0.9.70**: `docs/relatorios/2026-12-25-handoff-0.9.70.md`. Ler antes de publicar.
- **#1440 mesclado; lojas na 0121** (da 0107, numa rodada só). Programa liberado: 0.9.69.
- **Até a 0.9.70**: custo do cadastro vazio na tela; Lucratividade, DRE e comissão sem esse custo; pagamento de comissão pode ser recusado. Nenhum custo se perdeu.
- **Próximo**: publicar e liberar a 0.9.70 (#1445); depois, trocar `supabase/contratos/janela.json`.
- **Depende dela**: o sim da 0.9.70 (#1445), o banco de teste na 0121 (#1446) e o balcão (#1413, L2 e L7).
- **Aberto**: a tela da fila de descontos sem motivo (#1447).

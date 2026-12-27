# SSACE: o índice da memória

> **Nenhuma credencial, e nada pessoal, de cliente ou de preço, neste repositório: ele é público.** A
> regra inteira está no `AGENTS.md`, seção 3. Os assuntos da empresa moram no repositório privado dela,
> que só entra na sessão com autorização da dona.

Este arquivo só diz **onde cada coisa está**. Ele carrega sozinho em toda sessão, então não guarda
regra (`AGENTS.md`), nem estado (`docs/onde-parou.md`), nem história (`docs/historico.md`). O limite é
15 KB, e o CI avisa se passar. Revisado em 27/12/2026.

## Onde está cada coisa (abrir só quando o assunto pedir)

| Arquivo | O que tem | Abrir quando |
|---|---|---|
| `AGENTS.md` | as travas, o registro da tarefa, quem aprova e mescla, código e banco | já carregou |
| `CLAUDE.md` | só o que é do Claude: caderno, sessões, ferramentas | já carregou, se você é o Claude |
| `docs/onde-parou.md` | o estado do projeto, com data | ao retomar uma frente, planejar ou publicar |
| skill `ritual-de-tarefa` | o passo a passo da sessão que faz uma tarefa | ao fazer uma tarefa, depois de registrar que pegou |
| `docs/tarefas.md` | o modelo de tarefa, as etiquetas, a tabela de modelos | ao escrever tarefa, ou quando um modelo falha |
| `docs/equipe.md` | o guia para pessoas: primeiro dia, testar no PC, a quem perguntar | ao guiar alguém da equipe |
| `docs/decisoes.md` | as decisões técnicas e a identidade visual | antes de decisão estrutural |
| `docs/estrutura.md` | pastas, padrão de código e de formulário | antes de criar arquivo ou módulo |
| `docs/banco.md` | as migrations, cada tabela, multi-loja, RLS | antes de mexer no banco |
| `docs/modulos.md` | como está cada tela | antes de mexer num módulo |
| `docs/licoes.md` | os padrões de bug já vividos e as dívidas | ao investigar bug ou mexer em área sensível |
| `docs/operacao.md` | rodar, instalar empresa, publicar, liberar, backup, voltar versão | ao publicar, aplicar migration ou instalar loja |
| `docs/supabase-de-teste.md` | o banco de teste e quem aplica migration | ao testar com banco |
| `docs/pendencias-e-futuro.md` | o que falta e a parte fiscal por loja nova | ao planejar, ou em "o que falta?" |
| `docs/revisao-cruzada.md` | como gravar uma revisão que o painel lê | ao revisar um PR |
| `docs/painel.md` | qual é o painel vivo e onde ele mora | ao procurar o painel |
| `docs/jeito-de-trabalhar.md` | o método com o Claude: skills, gatilhos, rotinas | ao mexer em skill, gatilho ou rotina |
| `docs/projetos-secundarios.md` | o fluxo dos projetos secundários | quando o assunto for um deles |
| `docs/historico.md` | os marcos, do mais novo para o mais velho | quando precisar da data de um marco |
| `MELHORIAS.md` | o guia de melhorias (227 KB) | só quando alguém citar um item dele |

A visão do produto e o comparativo com o concorrente ficam no `sakura-corp/escritorio`, que é privado.
Plano e estratégia novos nascem lá, nunca aqui.

## Endereços antigos (continuam valendo)

Skills, comentários no código e automações citam seções pelo número. Leia assim:

| Citação | Hoje é |
|---|---|
| seção 0, "quem está trabalhando" e o caderno | `CLAUDE.md`, "Quem está na tela" |
| seção 0, limites e papéis da equipe | `AGENTS.md`, seção 2 |
| seção 1, como trabalhar com a pessoa | `AGENTS.md`, seção 4, e o caderno da pessoa |
| seção 3, "Regras que valem em toda sessão" | `AGENTS.md`, seção 5 |
| seção 4, "Onde parou" | `docs/onde-parou.md` |
| seção 5 · seção 6 e seus itens | `docs/banco.md` · `docs/licoes.md` |
| seção 7 · seção 8 · seção 9 | `docs/modulos.md` · `docs/pendencias-e-futuro.md` · `docs/operacao.md` |

## Como manter

Cada regra mora num lugar só; os outros apontam. Detalhe de módulo, migration ou bug vai para o `docs/`
certo. No fim da sessão da dona, a skill `fechar` troca o `docs/onde-parou.md`. O andamento de cada
tarefa fica no registro dela, no GitHub, e nunca aqui.

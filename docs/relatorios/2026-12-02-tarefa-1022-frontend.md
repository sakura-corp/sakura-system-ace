# Relatório: tarefa #1022, chefe frontend

- **Tarefa**: #1022, Relações: aba "De onde vieram" (quanto cada origem trouxe)
- **Chefe**: frontend
- **Data**: 2026-12-02
- **PR**: (o link está na descrição do PR que traz este arquivo)
- **Jeito**: com ajudantes

## O que cada agente fez
- **Revisor (ajudante forte)**: leu o diff do zero, sem receber a minha conclusão. Achou 1 defeito real (o total arredondava OS por OS e podia ficar 1 centavo diferente do Vendido do Resumo; corrigido) e 2 detalhes (o `aria-controls` apontava só pra primeira linha do detalhe, corrigido; e os clientes da demonstração sem origem, que deixei assim, ver "O que ficou de fora").
- **Explorador, construtor de tela e conferidor visual**: não chamei. A sessão mãe já tinha lido os arquivos e era mais barato fazer direto do que explicar tudo a um ajudante.

## Modelos usados
- Plano, conta em `src/schemas/`, consulta, tela, dados de exemplo e conferência: sessão mãe, forte (Opus 5.5), esforço baixo.
- Revisão final do diff: ajudante forte (Opus 5.5), esforço padrão do ajudante.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe** (arquivo, medido antes do PR e deste relatório): 113 respostas; entrada 238, cache criado 209.258, cache lido 21.996.132, saída 70.602.
- **Ajudantes**: 1 (o revisor, Opus 5.5). Pelo arquivo: 23 respostas; entrada 46, cache criado 110.925, cache lido 2.153.975, saída 9.485. Pelo aviso: 112.761 tokens, 23 ferramentas.
- **Sessões filhas**: nenhuma
- **`/goal`**: não usei

## O que testei e VI reprovar
- **A conta** (`origemRelatorio.test.ts`): antes de a função existir, o arquivo de teste reprovou. Depois quebrei de propósito 4 vezes e os testes pegaram todas: orçamento contado como venda, soma sem desconto (outro jeito de somar o total), detalhe sem juntar maiúscula e minúscula, e o "Não informado" sem aparecer sempre.
- **Os centavos** (a correção do revisor): o teste novo, com 3 OS de 1,5 × R$ 33,33, reprovou antes do conserto (a aba dava 150,00 e o Resumo 149,98) e passou depois.
- **A consulta** (`relatorios.test.ts`): os 3 testes novos reprovaram antes de a função existir.
- **A tela**: quebrei 3 vezes e os testes pegaram todas: buscar os clientes sem ter o módulo Clientes (2 testes reprovaram), o detalhe sempre aberto e a aba ignorando o período lá de cima.

## O que passou sem eu ter visto reprovar
- O teste da troca de loja (#927) continua passando. A aba usa as OS que a página já carrega, com a mesma proteção.
- Os orçamentos por origem: o teste passou de primeira.
- `typecheck` e `lint` passaram; nos arquivos mexidos, o lint não deu nenhum aviso.
- Os testes de Relações, da conta, da consulta e do modo demonstração passaram nos dois fusos, São Paulo e UTC (89 de 89).
- A foto da aba em 1366, nos temas escuro e claro (`docs/relatorios/tarefa-1022/`): nada passou da janela e o detalhe do Google apareceu juntando as duas escritas do anúncio.
- `largura:telas` e `contraste:telas` passaram nas 101 telas, inclusive na cena nova `36e-relacoes-de-onde-vieram` (largura em 1024, 1280, 1366, 1536 e 1600; contraste nos dois temas). Rodei no Windows com o contorno do `npx` (ver "Como eu agi").

## O que ficou de fora
- **"Vendas" usa a regra do Vendido, e não só as OS faturadas.** A issue fala em "faturadas", mas também pede que a soma bata com o total das outras abas e proíbe criar outro jeito de somar. O Vendido de Relações conta toda OS que não é orçamento, pela data de abertura. Segui o Vendido.
- **O total soma o valor de cada item, e não o `vendidoDaOrdem`.** O `vendidoDaOrdem` arredonda cada OS e o Resumo não; com ele, a soma podia ficar 1 centavo diferente.
- **Duas mudanças fora da lista de arquivos**, num commit separado pra ser fácil de recusar: `site/ferramentas/cenas.mjs` (a cena da aba nova; sem ela `contraste:telas` e `largura:telas` não olham a aba) e `src/demo/dados.ts` (origem em 5 OS da demonstração; sem ela a aba só mostraria "Não informado").
- Os clientes da demonstração ficaram sem origem: eles foram cadastrados há meses, então não aparecem como "clientes novos" no período de qualquer jeito.
- **`test:fusos` completo neste PC**: deu vermelho (11 falhas em São Paulo, 96 em UTC), quase todas por estouro de tempo de 5 s em telas que não mexi, com a máquina sobrecarregada. Outras falhas (`gruposDre`, `checar-segredos`, `regras-de-lint`) são do fim de linha do Windows (CRLF): o `gruposDre` reprova também na `main` pura nesta pasta. Quem decide é o CI, no Linux.

## O que depende de alguém
- **A Sofia**: rodar o `supabase/exemplo/dados-de-exemplo.sql` no banco de teste pra a origem de exemplo entrar (o trecho novo é a seção 9i; só preenche origem vazia e, sem a migration 0093, só avisa e segue). E aprovar ou recusar o commit das duas mudanças fora da lista.
- **Teste no PC** (caso B: abrir o programa; `docs/equipe.md`, "Testar no seu computador o que a sessão da nuvem fez"), branch `claude/tarefa-1022-de-onde-vieram`: o roteiro é o "No PC de quem fez" da issue. Quem faz é o Claude (o Tiago só digita o login do Supabase de teste). Não foi feito nesta sessão.

## Onde parou
Terminei.

## Como eu agi
- **O que a skill me ajudou a fazer**: a regra "conta de dinheiro nunca na tela" me fez tirar o ticket médio geral e a "% aprovados" da tela e levar pro `src/schemas/`. A revisão com olhar de fora achou o centavo que os testes com valor redondo não pegavam.
- **Onde eu errei ou tive que adivinhar**: no começo usei o `vendidoDaOrdem` achando que era "o total da OS que já existe", mas ele arredonda OS por OS e o Resumo não. Também adivinhei que "faturadas" na issue queria dizer o mesmo que o Vendido.
- **O que faltou na skill**: as varreduras de tela (`contraste:telas`, `largura:telas`) não rodam no Windows: o `spawn("npx")` não acha o `npx.cmd`. Contornei com um arquivo temporário fora do repositório. A sessão de outra tarefa usava a mesma pasta, então trabalhei num worktree separado (`git worktree`).
- **Sugestão de ajuste (opcional)**: na skill, dizer que tarefa que mexe em tela nova inclui a cena em `site/ferramentas/cenas.mjs` (senão as varreduras passam sem olhar a tela), e que a lista de arquivos da issue deveria trazer esse arquivo.

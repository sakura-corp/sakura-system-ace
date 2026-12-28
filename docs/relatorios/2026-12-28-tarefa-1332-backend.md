# Relatório: tarefa #1332, chefe backend

- **Tarefa**: #1332, hospedagem, canal de teste e "Liberar versão" do celular
- **Chefe**: backend
- **Data**: 2026-12-28
- **PR**: o que traz este arquivo
- **Jeito**: com ajudantes

## O que cada agente fez
- **Sessão mãe**: leu, planejou, escreveu os passos do `release.yml` e do `liberar-versao.yml` e a seção
  nova do `docs/operacao.md`, e testou.
- **Ajudante de leitura** (web): leu os limites, os preços e os termos da Cloudflare Pages.
- **Ajudante revisor** (forte): revisou o diff do zero. Nada grave; 6 achados, 5 corrigidos e 1 para decidir.

## Modelos usados
- Planejar, escrever e testar: forte (Opus 5.6). Não chamei o médio nem o explorador: eram três arquivos.
- Ler os termos: o agente `web-fetch`, sem escolher modelo.
- Revisão final: forte (`ajudante-forte`), esforço alto.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe**: não medido: o comando do modelo pede Python, que não há neste PC.
- **Ajudantes**: 2; leitura da web, uns 74 mil tokens; revisor, uns 143 mil (via aviso).
- **Sessões filhas**: nenhuma
- **`/goal`**: não usei

## O que testei e VI reprovar
Os passos foram tirados dos próprios workflows e rodados com `gh`, `npx` e `curl` falsos (26 conferências).
Quebrei de propósito e a bancada reprovou:
- Release subindo no ramo das lojas em vez do teste;
- sem conferir se o ramo de produção do projeto é o `main`;
- sem conferir de fora a versão que está no ar;
- sem conferir se o pacote é o da versão pedida;
- deixando a `TOKEN_VERSOES` visível para o wrangler.

No passo de montar, plantei quatro tipos de chave no pacote, e ele parou nos quatro.

## O que passou sem eu ter visto reprovar
- Voltar versão, versão sem pacote, sem chave no cofre, GitHub fora do ar e Cloudflare recusando.
- O pacote de verdade não tem chave nenhuma.
- Celular com a versão antiga: no servidor local do próprio Pages, abri a versão antiga, troquei os
  arquivos e abri de novo; veio a nova. Sem rolagem para o lado em 360 e 412 px.
- `typecheck`, `lint` (0 erros) e `contraste`.
- `test:fusos`: 5860 passam e 11 falham neste PC. Nenhuma vem da mudança. As que repeti na `main` limpa
  falharam lá também (arquivos com CRLF e tempo esgotado), menos as 3 de `conexao.test.ts`, que passam sem
  o `.env` local. O CI é quem confirma.

## O que ficou de fora
- **Nada foi testado na Cloudflare de verdade**: o projeto e as chaves ainda não existem.
- `contraste:telas` não roda neste Windows (`spawn npx ENOENT`); fica para o CI. Nenhuma tela mudou.
- Entrar com o login de cada papel: a tarefa não muda tela, e o app ainda não se liga à oficina (#1334).
- **Teste no repositório** para estes passos: a tarefa só deixa mexer em três arquivos. A bancada ficou fora,
  e o comando está repetido nos dois workflows.
- A anotação no plano da Leva 9: não achei o plano nos repositórios que a sessão alcança. Os termos e os
  limites estão no `docs/operacao.md`, sem valor de custo.

## O que depende de alguém
- **A dona**, antes do merge: confirmar, porque mexe em publicação e em segredo.
- **A dona**, depois: ligar a Cloudflare, pelo passo a passo do `docs/operacao.md`. Até lá os botões avisam e
  pulam o celular.
- **A dona**, para decidir:
  - o plano grátis proíbe receber dado de cartão de crédito no site. Isso pesa se o app um dia cobrar;
  - se o celular não montar, o Release para antes de publicar o programa do computador. O conserto é o CI
    montar o celular em todo PR (`ci.yml`, fora da lista);
  - se quer o comando num arquivo só, com teste no CI (também fora da lista).
- **Antes do primeiro Liberar com celular**: falta no app o aviso de operador desativado.

## Onde parou
Terminei.

## Como eu agi
- **O que a skill me ajudou a fazer**: quebrar de propósito cada conferência.
- **Onde eu errei ou tive que adivinhar**: deixei a chave das versões visível para o wrangler, e a revisão pegou.
  O nome `sakura-celular` fui eu que escolhi.
- **O que faltou na skill**: ela proíbe mexer em workflow, e esta tarefa pede justamente isso. Segui a tarefa,
  que lista os dois arquivos.
- **Sugestão de ajuste (opcional)**: trocar por "mexer em workflow só quando a tarefa lista o arquivo".

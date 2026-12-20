# Relatório: tarefa #1317, chefe segurança

- **Tarefa**: #1317, L9 · Onda 0 · 0.2: operador inativo perde o acesso na hora
- **Chefe**: segurança
- **Data**: 2026-12-18
- **PR**: o conserto é o https://github.com/sakura-corp/sakura-system-ace/pull/1377 (já existia, de outra sessão). Este relatório vem num PR à parte, só de documento. O ensaio de CI foi o rascunho #1394, fechado sem mesclar.
- **Jeito**: com ajudantes

## O que cada agente fez
- **Sessão mãe**: leu a issue e os comentários e viu que o conserto já estava pronto no PR #1377, com 3 revisões do Claude aprovando. Por isso não abriu um conserto em dobro: revisou e provou. Montou um ramo de ensaio com o #1377 e a `main` de hoje mesclada, rodou o CI inteiro, fez a quebra de propósito e fechou o ensaio. Conferiu por leitura os achados do revisor, abriu 2 issues, comentou no #1377 e escreveu este relatório.
- **Revisor** (forte): leu a migration 0102, os testes SQL, a tela e as policies de todas as migrations com olhar de atacante (só leitura, sem Postgres). Trouxe 8 achados; a sessão mãe conferiu os de gravidade média.

## Modelos usados
- Ler a issue, planejar, provar e relatar: sessão mãe, forte (Opus 5.5), esforço baixo
- Revisão adversarial: ajudante forte (`ajudante-forte`), esforço do ajudante

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe**: não medido (sessão no PC; não rodei o script do modelo)
- **Ajudantes**: 1, o revisor forte, com cerca de 123 mil tokens e 29 chamadas, pelo aviso de fim
- **Sessões filhas**: nenhuma
- **`/goal`**: não usei

## Achados
1. **Média, furo da regra nova: loja de fachada.** Registro: #1395 e um comentário no #1377. Um admin cria uma loja (`lojas_insercao_admins`, 0031:151) e se vincula a ela (`operador_lojas_insercao`, 0034:31, que vale pra loja sem ninguém). Com isso fica com "lojas a mais" que outro admin da mesma loja, e `operador_administra()` (0102:136-162) passa a dar verdadeiro. Ele então inativa, rebaixa ou apaga o colega. A Edge Function `redefinir-senha-operador`, **que já está na `main`**, usa a mesma regra (`regras.ts:61-65`): por ela o admin troca a senha do colega e entra como ele. Conferi por leitura, sem rodar.
2. **Média, já existia: o admin da loja tira o dono da loja.** Registro: #1395. `operador_lojas_exclusao` (0034:51) só pede que quem apaga seja admin da loja, e a matriz confirma (o admin_a apaga a linha do admin_ab). O dono perde a loja e deixa de administrar quem trabalha nela. Isso contorna a regra nova e o gatilho do último admin.
3. **Média, trava de uso: decisão da dona.** Registro: comentário no #1377. Numa empresa de 1 loja com 2 admins, nenhum dos dois rebaixa nem inativa o outro pelo programa. Na tela (`ConfiguracoesPage.tsx:254-255`), dar ao admin todas as lojas do dono grava as lojas antes do resto. A gravação fica pela metade e o dono perde o controle desse admin.
4. **Baixa.** Registro: comentário no #1377. O gatilho do último admin não pega um `update` em lote dos 2 únicos admins (isso só acontece por SQL direto). Ele também não filtra loja desativada. E o programa antigo, com o banco na 0102, mostra "salvo" quando a RLS barra a gravação.
5. **Média, fora da tarefa: `expurgar_auditoria`.** Registro: #1396. Ela só tem `revoke ... from public`. No Supabase, `authenticated` recebe EXECUTE direto, então qualquer logado poderia apagar a auditoria com mais de 6 meses. É **suspeita forte**: falta conferir no banco de teste (a dona).
6. O bucket `notas-fiscais` aberto a qualquer logado já era conhecido: é a #1364.

Nenhuma credencial encontrada; a varredura de segredo do CI passou.

## O que testei e VI reprovar
- **Quebra de propósito no CI** (ensaio #1394): tirei o `and o.ativo = true` de `operador_tem_acesso_loja()`. A "Matriz de RLS" reprovou as **24 células do `inativo_a`** (arquivos de nota, WhatsApp, juros, as `configuracoes_*`, `depositos` e `funcionarios_publico`). Esperado 0, aconteceu 1. Run 50364254357.
- **Sem a quebra**, no mesmo ramo, o CI deu **7/7 verdes** (run 50360717978). A matriz conferiu 2440 células, e o `test:sql` passou 47/47, inclusive `testar-operador-inativo.sql` e `testar-quem-administra-quem.sql`. No próprio #1377 esses dois **nunca tinham rodado no CI**, porque o passo de antes caía no buraco de numeração.
- Com a `main` de hoje, a 0102 virou o próximo número livre. O vermelho do #1377 some ao trazer a `main`.

## O que passou sem eu ter visto reprovar
- Os testes SQL `testar-operador-inativo.sql` e `testar-quem-administra-quem.sql`. Eu os vi passar no CI. Vê-los reprovar não deu: o passo deles só roda depois da matriz, que já caiu com a quebra. Quem viu reprovar foi a sessão do #1377 (está na descrição dele).
- A tela (`operadores.test.ts`, `lojas.operador.test.ts`): verde no CI, sem quebra minha.

## O que ficou de fora
- Consertar os achados. É proposta: as issues ficaram com a etiqueta `rascunho`, e o #1377 é de outra sessão.
- Rodar SQL em qualquer máquina minha: este Windows não tem Postgres, então a prova foi pelo CI.
- O ensaio com dono, balconista e inativo no `ssace-teste` (o "No PC" da issue). Ele depende de a dona aplicar a migration.

## O que depende de alguém
- **A dona**: decidir o achado 3 (como marcar o dono) antes de aplicar a 0102. Conferir se a loja tem 2 admins e se o dono está ligado a todas as lojas (o aviso já está no #1377). Aprovar ou recusar os rascunhos #1395 e #1396. Rodar no `ssace-teste` a conferência da #1396.
- **Quem mexer no #1377**: trazer a `main` (a 0102 fica com esse número).

## Onde parou
Terminei. Não achei a sessão "Recepção 18/12", então os avisos de começo e de fim não foram mandados.

## Como eu agi
- **O que a skill me ajudou a fazer**: a regra "achado só vale se o caminho for real" me fez conferir cada achado médio na linha antes de registrar. E "achado é issue ou comentário, não conserto silencioso" me levou a não mexer no PR de outra sessão.
- **Onde eu errei ou tive que adivinhar**: a tarefa já tinha PR pronto e a skill não diz o que fazer nesse caso. Adivinhei: revisar e provar, sem duplicar. Também perdi tempo pra ler o log de um job com a rodada ainda em andamento (`gh run view --log-failed` só funciona no fim; serve `gh api --allow-escape-sequences .../jobs/<id>/logs`).
- **O que faltou na skill**: um passo "a tarefa já tem PR aberto? então revise esse PR e prove por CI (ramo de ensaio com a `main` + quebra de propósito), sem abrir um conserto em dobro".
- **Sugestão de ajuste (opcional)**: pôr esse passo na seção 2 da skill.

## Continuação (19/12): o dono explícito
A dona decidiu no #1377 marcar o dono de forma explícita (achado 3). Fiz isso no próprio #1377, com o Tiago pedindo pra terminar tudo que não fosse dela:
- Trouxe a `main`. A 0102 ganhou a coluna `operadores.dono` (um por empresa, sempre admin, não muda pela API). `operador_administra()` passou a usar o dono: ele alcança todos, e os outros admins só alcançam quem não é admin. A Edge Function `redefinir-senha-operador` ficou com a mesma regra. Na `docs/operacao.md`, a instalação nova agora marca o dono.
- **Vi reprovar**: o teste SQL novo deu `FALHOU (Z1) loja de fachada` antes do conserto, e o vitest da regra de senha reprovou 4 casos antes. Depois: CI 7/7, `test:sql` 47/47, matriz com 2440 células.
- **Revisor** (forte, 2ª rodada): pegou um erro meu. Numa edição feita com o `String.replace` do Node, seis `$$` viraram `$` (o `$$` na troca vale como um cifrão só), e a migration nem rodava. Também apontou a troca de senha e a instalação sem dono. Corrigi os três.
- Com isso, a parte "loja de fachada" da #1395 fica resolvida no #1377. Na #1395 sobra o admin da loja apagar o vínculo de outra pessoa, inclusive do dono.
- **Como eu agi (lição)**: pra trocar texto com `$` dentro, usar `split/join` ou uma função na troca, nunca `replace` com texto puro. Vale anotar em `docs/licoes.md`, se a dona aprovar.

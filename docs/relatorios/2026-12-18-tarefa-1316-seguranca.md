# Relatório: tarefa #1316, chefe segurança

- **Tarefa**: #1316, L9 · Onda 0 · 0.1: matriz de RLS com os papéis da oficina
- **Chefe**: segurança
- **Data**: 2026-12-18
- **PR**: https://github.com/sakura-corp/sakura-system-ace/pull/1392 (conferência). O trabalho de código já entrou pelo #1359.
- **Jeito**: com ajudantes

## O que cada agente fez
- **Sessão mãe**: leu a issue e o comentário de plano, viu que o código já tinha entrado pelo #1359 (CI todo verde lá) e conferiu na `main` os dois números do "Pronto quando". Também provou no CI que quebrar uma expectativa reprova: um commit com a quebra, CI vermelho, commit desfazendo. Por último escreveu este relatório.
- **Revisor** (forte): leu o #1359 do zero (cenário, motor, runner e números do CSV contra as policies). Confirmou o que o PR prometia e achou que os furos do `inativo_a` e do `consulta_a` são **maiores** do que o PR descreveu (achados 1 e 2).
- Explorador e caçador de segredo: não chamei. Os arquivos já vinham apontados na issue, e este PR não traz valor nenhum além deste relatório.

## Modelos usados
- Planejar, conferir e escrever: forte (claude-opus-5-5), esforço baixo
- Revisão do #1359: forte (ajudante-forte), esforço padrão
- Nenhuma troca por falha.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe**: não medido (sessão no PC; não rodei o script do modelo)
- **Ajudantes**: 1, pelo aviso de fim: revisor ~96 mil tokens, 20 ferramentas
- **Sessões filhas**: nenhuma
- **`/goal`**: não usei

## Checklist do "Pronto quando"
- [x] `npm run test:rls` verde no CI com os 5 papéis novos: job "Matriz de RLS" do #1359 passou (10 papéis, 2240 células).
- [x] `mecanico_a` **apaga** OS hoje: `ordens_servico,delete` = 1 na coluna dele, na `main`.
- [x] `inativo_a` ainda lê `notas_fiscais_arquivos`: `select` = 1 na coluna dele, na `main`.
- [x] Quebrar de propósito reprova o CI: ver abaixo.
- [x] `typecheck`, `lint`, `test` e CI verdes: no #1359.
- [ ] **No PC de quem fez**: **não deu**. O `test:rls` precisa de Postgres e `psql`, e este Windows não tem nenhum dos dois (nem WSL nem Docker). O próprio `rodar.mjs` avisa que no Windows não roda. A quebra de propósito foi feita no CI no lugar.

## Achados (segurança)
1. **O furo do operador inativo é maior do que o #1359 descreveu.** Gravidade: média, porque o conserto já está planejado. Caminho real: `operador_tem_acesso_loja()` (`supabase/migrations/0031_lojas_e_operador_lojas.sql:77-88`) só olha o vínculo com a loja, sem `ativo`. Por isso o `inativo_a` ainda lê e grava em `whatsapp_mensagens`, `configuracoes_whatsapp` e `configuracoes_juros_parcelas`. Também insere nas `configuracoes_*` de garantia, avaliação, contabilidade, atendimento, fiscais da loja e painel inicial, grava no catálogo (`categorias*`, `servicos`) e lê `depositos` e `funcionarios_publico`. São 24 células além das de notas, conferidas no CSV da `main`. A #1317 (0.2) já põe `ativo = true` dentro dessa função, então o conserto cobre tudo. Só fica o aviso: o diff do CSV dela vai mudar bem mais que `notas_fiscais_arquivos`. Registro: este relatório, a descrição do PR e um comentário na #1317.
2. **Quem tem a loja grava nas configurações da loja sem precisar de módulo.** Gravidade: média. Caminho real: as policies dessas tabelas só pedem a loja (exemplo: `0052_modelos_whatsapp.sql:45-48`, `0033_configuracoes_por_loja.sql:112-115`). Assim o `mecanico_a`, o `pecas_a` e o `consulta_a` criam e apagam `configuracoes_whatsapp` e inserem em `configuracoes_fiscais_loja`. O `caixa_a` já fazia isso antes do #1359. A #1329 (0.14) não cita essas tabelas. Registro: este relatório, a descrição do PR e um comentário na #1329. Decidir se entra na 0.14 ou vira issue própria é com a dona.
3. **O runner pode pular um papel sem avisar.** Gravidade: baixa (não acontece hoje). Caminho real: em `supabase/testes-rls/rodar.mjs`, perto da linha 274, `if (!resultado) continue;`. Um papel que esteja em `PAPEIS` mas falte em `teste_rls.papeis` (`matriz.sql`) passaria todas as células sem rodar. Hoje os 10 papéis estão nas duas listas. Registro: só este relatório e o PR; é proposta, não consertei (fora dos arquivos da tarefa).

## O que testei e VI reprovar
- No PR #1392, o primeiro commit trocou `ordens_servico,delete` do `mecanico_a` de 1 pra 0. O job "Matriz de RLS" reprovou apontando só essa célula (`esperado 0, aconteceu 1`). O commit seguinte devolveu o CSV igual ao da `main`.

## O que passou sem eu ter visto reprovar
- Os outros números do CSV. Conferi por amostra, junto com o revisor, contra as policies. Não rodei a matriz em Postgres local.
- `estoque_movimentos` insert = 1 para `mecanico_a` e `atendimento_a` (sem módulo de estoque). Deve ser a OS dando baixa de peça, mas a policy não foi aberta.

## O que ficou de fora
- Rodar o `test:rls` no PC (não há Postgres).
- Conserto do achado 3: o `rodar.mjs` está fora da lista de arquivos desta tarefa.
- Nenhuma policy mudou, como a issue pede.

## O que depende de alguém
- **Quem confere a entrega** (pela issue): aceitar a prova no CI no lugar do teste no PC, ou rodar num Linux com Postgres, e fechar a #1316.
- **A dona**: decidir onde entra o achado 2 (na 0.14 ou numa issue nova).
- Nenhuma credencial, cofre ou ruleset precisa mudar.

## Onde parou
Terminei.

## Como eu agi
- **O que a skill me ajudou a fazer**: a regra "achado só vale se o caminho for real" me fez conferir no CSV e na função antes de registrar o que o revisor trouxe.
- **Onde eu errei ou tive que adivinhar**: a issue ainda estava aberta, mas o código já tinha entrado. Tive que deduzir que meu trabalho era conferir e fechar o "Pronto quando". Também dei ao revisor a pasta da cópia já com a quebra de propósito, sem avisar, e ele estranhou.
- **O que faltou na skill**: o que fazer quando a tarefa chega com o código já mesclado (só conferir? PR só com relatório?). Faltou também um caminho pro "No PC" quando o teste não roda no Windows.
- **Sugestão de ajuste (opcional)**: no modelo de tarefa, o "No PC de quem fez" não deveria pedir `test:rls` no Windows; o CI com a quebra de propósito é a prova equivalente.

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
- [x] **No PC de quem fez** (Windows, depois do "pode" de quem testa): instalei o Postgres 16 em zip oficial, só numa pasta temporária, sem serviço nem administrador. A cópia estava igual à `main` (3650cc2). Resultado: `✓ Matriz de RLS conferida: 61 tabelas e views × 4 comandos × 10 papéis = 2440 células`. Com o `delete` de OS do `mecanico_a` trocado de 1 pra 0, reprovou só nessa célula (`esperado 0, aconteceu 1`); depois desfiz a troca. A `main` já tem 61 tabelas, contra 56 no #1359.
  - Pra rodar no Windows foi preciso um ajuste **só na hora de executar** (arquivo fora do repositório, carregado com `node --require`). Ele põe o endereço do banco no fim de cada chamada ao `psql` e troca `\r\n` por `\n` na saída. O teste e os números não mudam. Ver o achado 4.

## Achados (segurança)
1. **O furo do operador inativo é maior do que o #1359 descreveu.** Gravidade: média, porque o conserto já está planejado. Caminho real: `operador_tem_acesso_loja()` (`supabase/migrations/0031_lojas_e_operador_lojas.sql:77-88`) só olha o vínculo com a loja, sem `ativo`. Por isso o `inativo_a` ainda lê e grava em `whatsapp_mensagens`, `configuracoes_whatsapp` e `configuracoes_juros_parcelas`. Também insere nas `configuracoes_*` de garantia, avaliação, contabilidade, atendimento, fiscais da loja e painel inicial, grava no catálogo (`categorias*`, `servicos`) e lê `depositos` e `funcionarios_publico`. São 24 células além das de notas, conferidas no CSV da `main`. A #1317 (0.2) já põe `ativo = true` dentro dessa função, então o conserto cobre tudo. Só fica o aviso: o diff do CSV dela vai mudar bem mais que `notas_fiscais_arquivos`. Registro: este relatório, a descrição do PR e um comentário na #1317.
2. **Quem tem a loja grava nas configurações da loja sem precisar de módulo.** Gravidade: média. Caminho real: as policies dessas tabelas só pedem a loja (exemplo: `0052_modelos_whatsapp.sql:45-48`, `0033_configuracoes_por_loja.sql:112-115`). Assim o `mecanico_a`, o `pecas_a` e o `consulta_a` criam e apagam `configuracoes_whatsapp` e inserem em `configuracoes_fiscais_loja`. O `caixa_a` já fazia isso antes do #1359. A #1329 (0.14) não cita essas tabelas. Registro: este relatório, a descrição do PR e um comentário na #1329. Decidir se entra na 0.14 ou vira issue própria é com a dona.
3. **O runner pode pular um papel sem avisar.** Gravidade: baixa (não acontece hoje). Caminho real: em `supabase/testes-rls/rodar.mjs`, perto da linha 274, `if (!resultado) continue;`. Um papel que esteja em `PAPEIS` mas falte em `teste_rls.papeis` (`matriz.sql`) passaria todas as células sem rodar. Hoje os 10 papéis estão nas duas listas. Registro: só este relatório e o PR; é proposta, não consertei (fora dos arquivos da tarefa).
4. **O `test:rls` não roda no Windows por dois detalhes do `rodar.mjs`.** Gravidade: baixa (não é furo; atrapalha o "No PC" das tarefas). Caminho real: `function psql` em `supabase/testes-rls/rodar.mjs` (perto da linha 78) passa o endereço do banco **antes** das opções. O `psql` do Windows ignora o que vem depois do endereço, então nem o `create database` roda. Além disso, a saída do Windows vem com `\r\n`: na leitura das sondas (perto da linha 233), o `\r` fica no campo de erro, e as 2440 células reprovam como "a sonda deu erro". Proposta: passar o endereço por último (ou com `-d`) e cortar o `\r` da saída; com isso, a frase "no Windows NÃO roda" do topo do arquivo pode sair. Registro: este relatório e o PR; não consertei (fora dos arquivos da tarefa).

## O que testei e VI reprovar
- No PR #1392, o primeiro commit trocou `ordens_servico,delete` do `mecanico_a` de 1 pra 0. O job "Matriz de RLS" reprovou apontando só essa célula (`esperado 0, aconteceu 1`). O commit seguinte devolveu o CSV igual ao da `main`.
- No PC (Windows), a mesma troca reprovou do mesmo jeito, só nessa célula. Antes, a cópia igual à `main` tinha passado nas 2440 células.

## O que passou sem eu ter visto reprovar
- Os outros números do CSV. Conferi por amostra, junto com o revisor, contra as policies. A matriz inteira passou no PC, mas só vi reprovar a célula trocada.
- `estoque_movimentos` insert = 1 para `mecanico_a` e `atendimento_a` (sem módulo de estoque). Deve ser a OS dando baixa de peça, mas a policy não foi aberta.

## O que ficou de fora
- Consertos dos achados 3 e 4: o `rodar.mjs` está fora da lista de arquivos desta tarefa.
- Nenhuma policy mudou, como a issue pede.

## O que depende de alguém
- **Quem confere a entrega** (pela issue): fechar a #1316. O teste no PC já foi feito.
- **A dona**: decidir se o achado 4 (fazer o `test:rls` rodar no Windows) vira tarefa.
- **A dona**: decidir onde entra o achado 2 (na 0.14 ou numa issue nova).
- Nenhuma credencial, cofre ou ruleset precisa mudar.

## Onde parou
Terminei.

## Como eu agi
- **O que a skill me ajudou a fazer**: a regra "achado só vale se o caminho for real" me fez conferir no CSV e na função antes de registrar o que o revisor trouxe.
- **Onde eu errei ou tive que adivinhar**: a issue ainda estava aberta, mas o código já tinha entrado. Tive que deduzir que meu trabalho era conferir e fechar o "Pronto quando". Também dei ao revisor a pasta da cópia já com a quebra de propósito, sem avisar, e ele estranhou.
- **O que faltou na skill**: o que fazer quando a tarefa chega com o código já mesclado (só conferir? PR só com relatório?). Faltou também um caminho pro "No PC" quando o teste não roda no Windows.
- **Sugestão de ajuste (opcional)**: enquanto o achado 4 não for consertado, o "No PC de quem fez" com `test:rls` no Windows precisa do Postgres em zip e do ajuste de execução descrito acima. Vale citar isso na skill, ou consertar o `rodar.mjs`.

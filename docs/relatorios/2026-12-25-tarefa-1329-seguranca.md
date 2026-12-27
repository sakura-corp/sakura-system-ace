# Relatório: tarefa #1329, chefe seguranca

- **Tarefa**: #1329, "Só consulta" de verdade (Leva 9, item 0.14)
- **Chefe**: seguranca
- **Data**: 2026-12-25
- **PR**: https://github.com/sakura-corp/sakura-system-ace/pull/1442
- **Jeito**: com ajudantes

## O que mudou
Quem tem a caixinha **"Só consulta"** vê o que os módulos dele deixam e não grava nada, nem pela API. O administrador passa sempre.

- **Banco (`0123`)**, em três camadas:
  1. as regras de escrita perguntam `operador_pode_alterar(modulo)`;
  2. um gatilho em cada tabela segura também as funções que passam por cima dessas regras;
  3. emitir e cancelar nota são recusados antes de chegar à função da internet.
- **Programa**: faixa no topo e botões de gravar desligados, com a mesma frase do banco.

## O que cada agente fez
- **Sessão mãe**: plano, migration, teste SQL, matriz, documentação, peças centrais da tela (faixa, botão, contexto) e a conferência das telas na demonstração.
- **Ajudante médio (telas)**: marcou os botões de gravar em todas as telas e escreveu os testes delas.
- **Ajudante forte (revisão final)**: tentou furar a trava do banco e comparou o antes e o depois de quem não é só consulta.

## Modelos usados
- Plano, migration e testes SQL: forte (`claude-opus-5-6`), na sessão mãe; a issue previa ajudante forte pra migration.
- Telas: médio (`claude-sonnet-5-6`), esforço padrão do agente.
- Revisão final: forte (`claude-opus-5-6`), esforço alto.
- Achar os arquivos: a mãe fez, sem ajudante rápido. Nenhuma troca por falha.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe** (arquivo, medido antes do PR): entrada 112; cache criado 407.006; cache lido 11.051.440; saída 71.717.
- **Ajudantes**: 2.
  - telas, médio: 280.471 (aviso); no arquivo, cache criado 277.488, cache lido 7.454.283, saída 42.578;
  - revisão, forte, alto: 254.467 (aviso); no arquivo, cache criado 250.180, cache lido 2.759.604, saída 38.431.
- **Sessões filhas**: nenhuma
- **`/goal`**: não sei se foi ligado (a coordenadora confere). A sessão não mostrou o texto dele.

## Achados
| Gravidade | O que | Onde ficou |
|---|---|---|
| Alta, era o buraco da tarefa | o só consulta gravava em 33 casos da matriz, mais pelas funções e pela nota fiscal | fechado neste PR |
| Alta, criado aqui e consertado aqui | perfil sem a lista de permissões derrubava a entrada do programa; os testes de login pegaram | consertado, com teste |
| Baixa | função que começa com `select ... for update` recusa dizendo "não foi encontrada" ou "já foi aprovado", sem a frase. Não grava nada. Só aparece em programa antigo ou pela API | aceito, escrito na migration e em `docs/banco.md` |
| Baixa | sem login (`anon`), a escrita dá outro texto de erro; já não gravava | aceito |
| Baixa, já existia | `ler-notas-fiscais` só pede Estoque: o só consulta com esse módulo ainda pode gastar leitura por IA pela API. Não grava | proposta: decidir se entra em outra issue |
| Baixa, já existia | `registrar_computador` aceita sobrescrever o registro de outro computador, se a pessoa souber o id | proposta: outra issue |

## O que testei e VI reprovar
- **Migration**: 36 quebras de propósito. 33 reprovam. As outras 3 (regras de `funcionario_filhos`) não têm efeito: a própria migration conserta logo abaixo.
- **A revisão achou 2 casos que o teste não via.** Tabela particionada sem gatilho: corrigido, e agora reprova.
- **Telas**: com a trava desligada, 7 testes novos reprovam.
- **Entrada no programa**: 16 testes de login reprovaram com o meu defeito e passaram com o conserto.

## O que passou sem eu ter visto reprovar
- Matriz de RLS: 2.860 células, 0 divergentes (já com o #1440).
- Comparação de quem não é só consulta: 4.095 combinações, iguais, fora o texto de erro do `anon`.
- A regra por cima dos PRs #1441 e #1440.
- 13 telas e uma OS aberta, olhadas na demonstração com um operador só consulta.

## O que ficou de fora
- **Login de verdade no `ssace-teste`**: precisa da migration aplicada, e só a dona aplica.
- **5 testes SQL não rodam no banco local deste PC** (`busca-global`, `criar-ordem`, `faturar-ordem-transacao`, `faturar-permissao`, `porteiro-focus-nfe`). Falham igual na `main` limpa; quem confere é o CI.
- **3 dos 5.801 testes do programa falharam neste PC.** `liberar-versao` e `gruposDre` são o fim de linha do Windows. `EstoquePage.estoqueInicial` falhou na rodada pesada e passou 3 de 3 sozinho.
- **Função futura que limpe a chave em `operadores`**: o teste não pega, porque essa tabela fica sem o gatilho de propósito.
- `emissor-proprio`: a pergunta `pode_usar_emissor_proprio` ainda não existe no banco. Quando nascer, tem que recusar o só consulta (anotado em `docs/banco.md`).
- Aplicar com a loja em uso não foi medido. A migration trava 53 tabelas de uma vez, por instantes: melhor com pouco movimento.

## O que depende de alguém
- **A dona, antes de mesclar**: ver em Configurações quem está com "Só consulta" marcada. Essa pessoa para de gravar quando a migration chegar.
- **Quem mescla**: desde o #1440, mesclar com migration já aplica nas lojas, sem esperar computador. O #1440 entrou depois de este PR abrir; a migration ganhou o cabeçalho novo (classe `apertar`), o contrato `so-consulta-ve-e-nao-grava` e a contraprova dele. O contrato só roda no CI: passou na 0.9.68 e na 0.9.69, e a contraprova reprovou como devia.
- **A dona**: aplicar no `ssace-teste`, e depois o ensaio com o login de cada papel (roteiro no PR).

## Onde parou
Terminei.

## Como eu agi
- **O que a skill me ajudou a fazer**: procurar o caminho que não passa pela RLS (funções e nota fiscal), e não só trocar as regras.
- **Onde eu errei ou tive que adivinhar**:
  - mexi na raiz do programa e só rodei os testes de login no fim; o defeito teria aparecido antes;
  - a issue lista só migration e `expectativas.csv`, e manda perguntar antes de mexer fora disso. O item 2 dela pede os botões do PC, então segui sem perguntar;
  - usei o gatilho no lugar de reescrever cerca de 20 funções: cobre também as que nascerem;
  - não avisei a Recepção: a ferramenta não existe nesta sessão.
- **O que faltou na skill**: o que fazer quando dois PRs abertos querem o mesmo número de migration.
- **Sugestão de ajuste (opcional)**: usar sempre o próximo número livre da `main`, pra o CI rodar, e escrever a ordem no PR.

## Atualização de 26/12/2026: virou `0123`
A `0122` (#1324) entrou na `main`; esta foi renumerada e a `main` veio junto.
- **As duas regras juntas**: matriz com 2.860 células, 0 divergentes. Sem a `0123`, 33 reprovam. Com as duas na ordem trocada, 2 reprovam.
- **Programa anterior**: 30 de 30 contratos na 0.9.68, na 0.9.69 e na 0.9.70 (a 0.9.70 à parte: a janela do repositório ainda é 0.9.68 e 0.9.69). A contraprova `0123-sem-gatilho` reprova como deve.
- **Furo de teste achado e fechado**: `testar-comercial.sql` reaplicava a `0122` por cima da `0123` e media um banco que loja nenhuma tem. Agora reaplica a `0123` em seguida. Com a `0123` estragada de propósito, o teste antigo passava e o novo reprova.
- **Os 5 testes SQL que não rodavam no PC** rodaram aqui: 67 de 67. Programa: 5.822 de 5.822.

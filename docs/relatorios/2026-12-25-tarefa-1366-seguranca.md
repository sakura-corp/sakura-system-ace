# Relatório: tarefa #1366, chefe seguranca

- **Tarefa**: #1366, policies abertas a qualquer logado
- **Chefe**: seguranca
- **Data**: 2026-12-25
- **PR**: https://github.com/sakura-corp/sakura-system-ace/pull/1444
- **Jeito**: sessão direta

## O que mudou
O conserto já estava na `main` (migration 0102, #1377). Este PR **não tem migration**: confere o que foi entregue e acrescenta o teste que a issue listava e não existia, `supabase/scripts/testar-policies-abertas.sql`. Ele prova três coisas:

1. nas 7 tabelas, o dono desligado e quem tinha todos os módulos não leem nem gravam nada, fora a leitura da própria linha; religados, voltam na hora;
2. o operador ativo comum lê o que o menu e a troca de loja precisam;
3. trava pro futuro: policy nova que libere "qualquer logado" reprova no CI.

## O que cada agente fez
- nenhum ajudante. A issue previa backend e tester, mas a migration e as linhas da matriz já estavam prontas; sobrou um arquivo de teste.

## Modelos usados
- Tudo na sessão mãe: forte (`claude-opus-5-6`), esforço baixo.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe** (arquivo, medido antes do PR): entrada 32; cache criado 138.706; cache lido 1.909.117; saída 21.245.
- **Ajudantes**: nenhum
- **Sessões filhas**: nenhuma
- **`/goal`**: não usei

## Achados
| Gravidade | O que | Onde ficou |
|---|---|---|
| Média, era o buraco da tarefa | qualquer logado, até desligado, lia e alterava os catálogos | já fechado pela 0102 (#1377); agora com teste próprio |
| Nenhum furo novo | das 179 policies instaladas, só `schema_versao` é aberta, de propósito (é o número da versão) | trava no teste |
| Baixa, documentação | `docs/banco.md`, na parte de RLS da 0031, ainda diz que as tabelas compartilhadas usam `auth.uid() is not null` e que a leitura de `operadores` está aberta. A 0102 mudou as duas | fora da lista de arquivos da issue: proposta |

**Diferença do "Pronto quando"**: o desligado ainda lê a própria linha em `operadores` e `operador_lojas`. É de propósito (o programa explica o bloqueio com ela) e a dona já aceitou na issue.

## O que testei e VI reprovar
- **31 quebras de propósito** no banco, em cópias descartáveis. O teste novo reprova 29: leitura aberta em cada uma das 7 tabelas, a `for all` antiga de volta, insert aberto, funções sem conferir o ativo, leitura fechada demais e 6 formas de policy nova aberta.
- As outras 2 (`operador_tem_permissao` e `operador_administra` sem conferir o ativo) ficam seguras por uma segunda camada nestas 7 tabelas. Outros testes que já existem as pegam: `testar-fornecedores-permissao` e `testar-quem-administra-quem`. Conferi os dois reprovando.

## O que passou sem eu ter visto reprovar
- Matriz de RLS: 2.860 células, 0 divergentes.
- O teste novo em cima dos PRs #1441 e #1442: passa nos dois.
- `typecheck` e `lint`: limpos.

## O que ficou de fora
- **Login de verdade com um operador desligado no `ssace-teste`**: a dona pediu na issue. Precisa de alguém digitar a senha.
- **4 testes SQL não rodam no banco local deste PC** (`busca-global`, `criar-ordem`, `faturar-ordem-transacao`, `porteiro-focus-nfe`): dependem do `psql`, de conexão extra ou de acento. Este PR não mexe neles; quem confere é o CI.
- **Policy que chama uma função `operador_*()` escrita errado**: a trava olha a chamada, não o que a função faz. Isso é da matriz e dos testes de cada módulo.

## O que depende de alguém
- **Quem está no PC**: o login do teste acima. Depois, fechar a #1366.
- **A dona**: aprovar o PR e dizer se o texto velho do `docs/banco.md` pode ser corrigido.

## Onde parou
Terminei a parte do PR. Falta o login de verdade.

## Como eu agi
- **O que a skill me ajudou a fazer**: provar o caminho real em vez de confiar no "já entregou".
- **Onde eu errei ou tive que adivinhar**:
  - procurei um Postgres na pasta inteira do usuário, e demorou;
  - o PR diz "Parte de #1366", não "Closes", porque falta a conferência com login;
  - não avisei a Recepção: não havia sessão "Recepção 25/12" aberta.
- **O que faltou na skill**: o que fazer quando outra tarefa já entregou o conserto.
- **Sugestão de ajuste (opcional)**: nesse caso, conferir com quebra de propósito e só acrescentar a prova que falta.

# Relatório: tarefa #1321, chefe segurança

- **Tarefa**: #1321, faturar e receber só com a permissão (L9 · onda 0 · 0.6)
- **Chefe**: segurança
- **Data**: 2026-12-23
- **PR**: https://github.com/sakura-corp/sakura-system-ace/pull/1411
- **Jeito**: com ajudantes

## O que cada agente fez
- **Sessão mãe**: partiu do #1383 (parado numa `main` antiga), trouxe os 2 commits dele, renumerou pra `0109` (hoje `0113`), adaptou à `0105` nova e às `0106` a `0108`, consertou os defeitos abaixo, fez as quebras de propósito e este relatório.
- **Ajudante revisor** (só leu): leu o diff do zero e trouxe 5 achados. Leu a primeira versão; o que mudou depois foi conferido pela mãe e pelo CI, sem segunda leitura.
- As etapas "achar os arquivos", "migration" e "ajustar o PC" não foram pra ajudante: a mãe fez. O tester e o backend do cabeçalho também não tiveram ajudante próprio.

## Achados
| Gravidade | O que era | Caminho até a falha | Onde ficou |
|---|---|---|---|
| Alta | Sem a permissão sumia também o botão "Nova ordem de serviço" (vinha do #1383) | mecânico abre Ordens de Serviço e não consegue abrir OS | consertado, com teste |
| Média | A `0105` deu `os_faturar` também a quem só tem Caixa; a porta nova só olhava a chave | operador só de Caixa criaria, pela API, conta a receber de uma OS | consertado: as 4 policies exigem o módulo OS **e** a chave (I1) |
| Média | Venda de balcão gravada direto, sem orçamento, não era barrada | baixava o estoque e o faturar era recusado depois | consertado no gatilho (F6) |
| Média | Quem não tem a chave perde a entrada do orçamento de balcão na tela | o botão "Venda de balcão" é o único caminho pra "Salvar como orçamento" | a dona decidiu em 24/12: pode fazer orçamento; feito no #1414 |
| Baixa | O botão continua "Encerrar e receber" pra quem não recebe | a tela é a `OrdemServicoForm.tsx`, fora da lista da issue | de fora; ao encerrar, um aviso diz quem termina |

## Modelos usados
- Planejar, escrever e testar: forte (Opus 5.6); esforço da sessão, não conferido.
- Revisão final: forte (Opus 5.6), esforço alto.
- Não trocou de modelo.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe** (via arquivo, medido antes de abrir o PR): 50 de entrada, 240.665 de cache criado, 4.691.986 de cache lido, 36.650 de saída.
- **Ajudantes**: 1 (Opus 5.6, alto). Via arquivo: 28 de entrada, 239.826 de cache criado, 2.279.233 de cache lido, 20.102 de saída. Via aviso: 242.942 tokens, 34 ferramentas.
- **Sessões filhas**: nenhuma.
- **`/goal`**: não mostrei o texto na primeira mensagem; não sei se foi ligado (a coordenadora confere).

## O que testei e VI reprovar
- **Botão "Nova ordem de serviço"**: o teste reprovou com a tela do #1383 e passou com o conserto.
- **Matriz de RLS** contra o banco sem a migration (na época `0109`) ([rodada 51491817847](https://github.com/sakura-corp/sakura-system-ace/actions/runs/51491817847)): `mecanico_a` e `consulta_a` inseriam em `caixa_movimentos` e `contas_receber` (1, e o esperado é 0).
- **Banco, 10 quebras de propósito** ([rodada 51492939089](https://github.com/sakura-corp/sakura-system-ace/actions/runs/51492939089)), cada uma estraga uma regra e roda o teste inteiro. As 10 reprovaram:

| Quebra | Reprovou em |
|---|---|
| sem o gatilho | caso A1, pela RLS do Caixa (a segunda barreira), e não pela frase da permissão |
| gatilho sem olhar o `insert` | A3b |
| porta do Caixa só com o módulo OS | A4 |
| porta de Contas a Receber só com o módulo OS | A5 |
| taxa do cartão só com o módulo OS | G1 |
| datas do cartão só com o módulo OS | caso G2: passou da RLS e parou na chave estrangeira |
| aprovar orçamento de balcão sem a chave | F1 |
| gravar venda de balcão sem a chave | F6 |
| Contas a Receber só com a chave, sem o módulo OS | I1 |
| tirar o ramo do módulo Caixa | caso do vizinho (Entrada avulsa de quem só tem Caixa) |

## O que passou sem eu ter visto reprovar
- O aviso ao encerrar a OS sem a permissão (teste novo, escrito depois do código).
- O operador inativo não faturar (D1), o administrador faturar (C2) e o aviso com a contagem de operadores no fim da migration.

## O que ficou de fora
- Ensaio no programa com o Supabase de teste: a `0113` precisa ser aplicada lá pela dona. Não abri o programa; as telas foram conferidas pelos testes de componente e pelos jobs de contraste e largura do CI.
- O rótulo "Encerrar e receber" (achado baixo).
- O resto da #1325 (trava de status): só a parte "faturada não volta" entrou aqui.

## O que depende de alguém
- **A dona**: revisar e mesclar; aplicar a `0113` (depois da `0112`); antes de ligar, conferir em Configurações quem está sem "Faturar e receber", porque quem foi cadastrado depois da `0105` só tem a permissão se alguém marcou a caixinha.

## Depois da revisão (24 e 25/12)
A dona devolveu com dois ajustes. Outra sessão fez os dois no #1414; esta sessão leu o código dele, juntou na branch com a `main` do dia e conferiu de novo.
- **OS faturada não volta** por nenhuma conta de API, nem a do admin (casos J1 a J3). Não havia trava; o teste do #1414 reprovou antes do conserto, segundo o PR dele. Não repeti essa quebra.
- **Orçamento de balcão sem a permissão**: a tela cria, abre, edita e salva, sem pagamento e sem "Virar venda".
- **O aviso da migration** conta só quem tem Ordens de Serviço.
- **Número**: a migration virou `0113`, porque `0109` a `0112` entraram na `main` antes. As provas acima são da versão antiga, com o número antigo.

## Onde parou
Terminei; falta a dona revisar.

## Como eu agi
- **O que a skill me ajudou a fazer**: a exigência de seguir o caminho real até a falha levou ao botão perdido e à porta de Contas a Receber.
- **Onde eu errei ou tive que adivinhar**: o teste SQL herdado criava OS sem veículo, e a conferência da `0101` recusava antes da regra. Só vi no CI. Não mostrei o `/goal` no começo. Comecei sem avisar a Recepção: a sessão mãe foi quem abriu esta.
- **O que faltou na skill**: o que fazer quando já existe um PR antigo da mesma tarefa (aproveitar, substituir, quem fecha).
- **Sugestão de ajuste (opcional)**: no passo 2 do ritual, procurar PR aberto que cite a issue antes de começar.

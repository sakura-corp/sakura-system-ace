# Relatório: tarefa #1198, chefe frontend

- **Tarefa**: #1198, um nome só pra conta do "Lucro" (Caixa, OS e Comissões)
- **Chefe**: frontend
- **Data**: 2026-12-03
- **PR**: o desta branch (`claude/tarefa-1198-nome-do-lucro`)
- **Jeito**: com ajudantes

**Estado: passos 1 e 2 feitos, o passo 3 espera a Sofia.** A issue proíbe trocar o nome antes
de ela escolher. Este PR por enquanto só tem este relatório, com a tabela e a proposta. Com o
"sim" dela, a troca dos textos entra neste mesmo PR.

## Passo 1: cada lugar que mostra "Lucro" e a conta que ele faz

No sistema, "Lucro" é o nome de **5 contas diferentes**:

| Conta | O que ela faz | De onde parte |
|---|---|---|
| **A** | entradas do caixa − saídas do caixa − custo das OS que receberam no período (o custo inteiro, uma vez por OS). Entram os lançamentos avulsos, a quebra/sobra de caixa e a devolução da correção (#1182) | do que **entrou** |
| **B** | por OS: venda (preço × qtd − desconto) − custo das peças e dos serviços | do que foi **vendido** |
| **C** | por item ou por cliente: venda − custo, das OS **abertas** no período | do que foi **vendido** (é a "Sobra das OS" da tela Relações) |
| **D** | por OS **faturada** no período: venda − custo, **sem os serviços que não têm custo cadastrado** | do que foi **vendido** |
| **E** | DRE: resultado bruto − despesas operacionais, por mês | mistura vendido com despesas pagas |

| Lugar | Texto hoje | Conta |
|---|---|---|
| Caixa, número de apoio (`DiarioSection.tsx:257`) e o "?" dele | **Lucro do dia** | A |
| Caixa, rodapé da coluna "Lucro" (`DiarioSection.tsx:390`) | o total | A (**não** é a soma da coluna, ver abaixo) |
| Caixa, coluna por linha (`DiarioSection.tsx:317`) | **Lucro** | B, repartida entre os pagamentos da OS no dia |
| Início, cartão (`PainelPage.tsx:66`, `configuracao.ts:96`) e o "?" | **Lucro do mês** | A (dia 1º até hoje) |
| WhatsApp, "Resumo pro dono" (`whatsapp.ts:168`) | **Lucro:** | A (hoje, o dia fechado ou o mês) |
| Lista de OS (`OrdensServicoPage.tsx:258`) | **lucro R$ X** | B |
| Rodapé da OS e da venda de balcão (`TotalELucro.tsx`) | **lucro previsto** | B |
| Comissões, cartão (`ComissoesSection.tsx:164`) e o "?" | **Lucro do período** | D |
| Comissões, coluna por funcionário (`ComissoesSection.tsx:272`) e o aviso do #876 | **Lucro gerado** | D |
| Comissões, detalhe (`ComissoesSection.tsx:427, 444`) | "R$ X de lucro", coluna **Lucro** | D |
| Recibo da comissão (`reciboComissao.ts:59`) | "(X% sobre o lucro)" | D |
| Relações, Curva ABC (`BlocoCurvaABC.tsx:34, 105, 190`) e a frase do Pareto (`relacoes.ts:638`) | **Por lucro**, coluna **Lucro**, "do lucro" | C |
| DRE (`dre.ts:316`) | **Lucro operacional** | E |
| Avisos (`avisosOrdemServico.ts:150`, `juntarPecas.ts:186`) | "o lucro desta OS e a comissão…" | texto sobre B e D |
| Configurações fiscais (`configuracao.ts:82-83`) | Lucro Presumido / Lucro Real | regime tributário: nome da lei, **não muda** |

Fora da lista: o `graficosVendas.ts` (gráfico Vendas × Custos × Lucro) não é usado por nenhuma tela, e
a `GaleriaDePecas` é só a vitrine de componentes.

Os achados do comentário de 25/11 batem com o código: avulso e quebra de caixa entram na conta A
porque são lançamentos de caixa. A devolução ao cliente **ligada à correção** também entra; a
linha do avulso mostra "—" porque a coluna é a conta B, mas o rodapé é a conta A.

## Passo 2: os nomes propostos (a Sofia escolhe)

A regra de 17/11 já tem nome pra duas dessas contas. Pra B e C, a recomendação é **usar a palavra
que já existe**, não inventar outra. Nome novo só pra A e D.

| Conta | Recomendação | Outra opção | Onde muda |
|---|---|---|---|
| **A** | **Ganho** ("Ganho do dia", "Ganho do mês", "Ganho:" no WhatsApp) | "Rendeu" ("Rendeu no dia") | Caixa, Início, WhatsApp |
| **B** | **Sobra** ("sobra R$ X" na lista de OS, "sobra prevista" no rodapé). É a "Sobra das OS" de uma OS só | "Ganho na OS" (mas aí a palavra "Ganho" faria duas contas) | lista e rodapé da OS, venda de balcão, coluna do Caixa |
| **C** | **Sobra** ("Por sobra", coluna "Sobra", "da sobra"). É a mesma "Sobra das OS" da página | (não precisa) | Curva ABC |
| **D** | **Base da comissão** ("Base da comissão no período", coluna "Base da comissão", "X% sobre a base") | "Sobra das faturadas" | Comissões e recibo |
| **E** | **manter "Lucro operacional"** (nome contábil do DRE, que o contador reconhece) | "Sobrou no mês" (mas não bate com o "Sobrou" das Relações) | DRE |

Por que "Ganho" pra A: é palavra de balcão ("quanto ganhei hoje?"), não está nas 6, e não se
confunde com o "Saldo" do caixa, que não tira o custo das peças. "Margem" não aparece.

**Ponto pra ela decidir junto**: no Caixa, a coluna por linha (conta B) e o rodapé dela (conta A)
ficam com nomes diferentes ("Sobra" e "Ganho"). A proposta é escrever "Ganho do dia" no rodapé,
pra ele não parecer a soma da coluna. É só texto; a conta não muda.

## O que cada agente fez
- Ajudante explorador (só leu): achou cada "Lucro" visível e seguiu cada um até a conta em
  `src/schemas/`. Eu conferi no código as três contas que decidem a proposta (A, a repartição da
  coluna do Caixa e o filtro das Comissões).

## Modelos usados
- Planejar e conferir: sessão mãe, forte (Opus 5.5), esforço baixo.
- Mapear as contas: Explore, rápido-médio (Sonnet), esforço padrão. Os agentes prontos
  (`ajudante-*`) não apareceram: a sessão abriu numa cópia antiga do projeto, sem a pasta
  `.claude/agents/`.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe**: não medido (sessão no PC, sem o arquivo de uso à mão).
- **Ajudantes**: 1 (Sonnet), cerca de 144 mil tokens, pelo aviso de fim.
- **Sessões filhas**: nenhuma.
- **`/goal`**: não usei. A tarefa para por natureza na escolha da Sofia.

## O que testei e VI reprovar
- Nada ainda: nenhum código mudou.

## O que passou sem eu ter visto reprovar
- Nada rodado localmente. O CI do PR roda sobre um PR só de documentação.

## O que ficou de fora
- **O passo 3 (trocar os textos e os "?")**: espera a escolha da Sofia, como a issue manda.
  Depois do "sim", rodar `typecheck`, `lint`, `contraste:telas`, `largura:telas` e os testes de
  `src/schemas/` sem mexer neles; os testes de tela que procuram "Lucro" vão mudar.
- O `graficosVendas.ts` parece código parado (nenhuma tela usa). Fica pra outra tarefa, se ela
  quiser.

## O que depende de alguém
- **Sofia**: aprovar a tabela e escolher um nome pra A, B/C, D e E (ou dizer "concordo com a
  recomendação").

## Como eu agi
- A skill ajudou a separar o que é meu (texto) do que não é (conta, banco).
- Adivinhei uma coisa: a issue diz "sem repetir as 6 palavras", e eu li como "o nome novo não pode
  ser uma das 6 **pra outra conta**". Onde a conta é a própria "Sobra das OS", a proposta usa
  essa palavra. Se não era isso, a outra opção da tabela vale.
- Faltou na skill: dizer o que fazer quando a cópia local do projeto está velha. Aqui, abri uma
  pasta nova (`git worktree`) a partir da `main` atual, sem mexer nas alterações que estavam na
  outra branch.

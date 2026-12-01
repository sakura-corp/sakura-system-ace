# Relatório: tarefa #1097, chefe frontend

- **Tarefa**: #1097, Visual leva 8 (trilha C): Clientes, a lista e o perfil do cliente no molde novo
- **Chefe**: frontend
- **Data**: 2026-11-30
- **PR**: https://github.com/sakura-corp/sakura-system-ace/pull/1241
- **Jeito**: com ajudantes

## O que cada agente fez
- **Sessão mãe**: leu a issue e planejou; fez o perfil do cliente (`FichaClientePage.tsx`), o selo da OS (`SeloDoStatusDaOrdem.tsx`) e os testes deles; tirou as fotos, rodou as varreduras e aplicou os acertos da revisão.
- **Ajudante médio (construtor de tela)**: fez a lista no molde de lista e o cadastro em página própria (`ClientesPage.tsx`, `ClienteForm.tsx`, `campos/`), os testes e as cenas da lista no `cenas.mjs`.
- **Ajudante forte (revisor)**: leu o diff do zero. Não achou defeito grave e apontou 6 pontos, todos conferidos no código. 5 foram corrigidos; o sexto (a lista inteira baixada pra achar um cliente) foi corrigido em parte, ver "O que ficou de fora".
- **Explorador rápido**: não chamei. A mãe já tinha os arquivos abertos, e seria só gasto.

## Modelos usados
- Ler e planejar, perfil: sessão mãe, forte, esforço médio
- A lista e o cadastro: `ajudante-medio`, esforço padrão do agente
- Revisão final: `ajudante-forte`, esforço alto
- Nenhuma troca por falha de modelo.

## Sessões filhas
- nenhuma (a issue diz `Sessões filhas: não`)

## Gasto
- **Uso da sessão mãe** (via arquivo, medido antes deste relatório): 70 respostas; entrada 138, cache criado 216.579, cache lido 14.668.969, saída 52.483.
- **Ajudantes** (via aviso): médio, cerca de 164 mil tokens e 36 ferramentas; forte, cerca de 181 mil tokens e 29 ferramentas.
- **Sessões filhas**: nenhuma.
- **`/goal`**: não sei se foi ligado (mostrei o texto na primeira mensagem; a coordenadora confere).

## O que testei e VI reprovar
- **Perfil (escritos antes do código, 9 reprovaram)**:
  - mostra 6 compras e o "Ver todos (9)" mostra as 9;
  - "O que comprou" tem a coluna "Forma" ("Cartão de crédito · 3x", "Pix · à vista") e a lista "Como pagou" não existe mais;
  - o total comprado é o número grande, "em 2 compras faturadas";
  - a placa da compra abre a ficha do veículo;
  - clicar na OS abre a OS, e a OS de outra loja diz "outra loja";
  - "Editar cliente" leva pra edição em Clientes;
  - o erro ao carregar tem "Tentar de novo".
- **Selo da OS**: "Recusado" na cor perigo, igual à lista de OS. Reprovou com o código antigo (cinza) e passou com o novo.
- **Lista (ajudante, 5 reprovaram antes)**:
  - telefone, cidade e placa embaixo do nome;
  - excluir pela janela de confirmar com o nome;
  - "Novo cliente" abre a página e a lista some;
  - `editarClienteId` abre a edição daquele cliente;
  - "Ordenar: Nome (Z a A)" manda a ordem certa pro banco.

## O que passou sem eu ter visto reprovar
- O teste "sem o módulo de OS, a coluna diz 'sem acesso às OS'" (escrito junto com o acerto).
- A espera "Abrindo o cadastro do cliente…" quando a ficha pede a edição: sem teste próprio.
- Os testes antigos adaptados ao jeito novo (chips, linhas da lista, foco no Nome).
- `npm run typecheck` limpo e `npm run lint` sem erro (3 avisos antigos, em arquivos que não mexi).
- `test:fusos`: 3835 testes passando nos dois fusos.
  - Na primeira rodada, 3 testes de `conexao.test.ts` caíram. A causa era o `.env` de mentira que criei pras fotos, que fica fora do Git.
  - Tirei o arquivo e passaram.
- `contraste`: sem achado.
- `contraste:telas`: 96 telas nos dois temas, nenhuma reprovação.
- `largura:telas`: 96 telas de 1024 a 1600, nada passando da janela.
- **Fotos em 1024 e 1600**, olhadas: a lista, o cadastro em página própria e o perfil. Também foram fotografadas as cenas de veículos, sumidos, retornos e a janela do veículo; essas passaram sem erro no passeio, mas não abri as imagens uma a uma.

## O que ficou de fora
- **A edição pela ficha ainda baixa a lista inteira** (`listarClientes()`) pra achar um cliente.
  - Agora a tela espera com "Abrindo o cadastro do cliente…", e um "Novo cliente" clicado no meio não se perde mais.
  - Buscar só aquele cliente pede uma função nova em `src/lib/clientes.ts`, que está fora da lista de arquivos da issue.
- **O selo "Faturada" na ficha** continua verde. Na lista de OS ele é amarelo quando falta nota e vira "Finalizada" verde quando não falta.
  - A ficha não lê as notas fiscais, e ler pede mexer em `src/lib/fichaCliente.ts` (fora da lista).
  - O "Recusado" ficou igual ao da lista (vermelho).
- **"Ver todos"** e não "Ver todas": o texto é do molde comum (#1085), igual em todas as telas.
- **A tabela dos clientes que sumiram e a lista de Retornos** continuam como estavam. Mudou só o jeito de ligar, que agora são chips.
- **A folha "o que cada tela precisa ter" (#990)** não está no repositório, como nas outras tarefas da leva. Conferi pela lista "Nesta tela" e pelos critérios da issue.

## O que depende de alguém
- **Sofia**: revisar e mesclar o PR.
- **Pessoa no PC**, caso B de `docs/equipe.md` ("Testar no seu computador o que a sessão da nuvem fez"), branch `claude/trusting-mccarthy-45ss9y`, no Supabase de teste:
  1. Em Clientes, a lista mostra o detalhe embaixo do nome, e "Novo cliente" abre o cadastro em página própria.
  2. Abrir um cliente com mais de 6 compras: aparecem 6 e o "Ver todos".
  3. Clicar na placa abre o veículo.
  4. Na ficha, "Editar cliente" abre a edição; salvar volta pra ficha.

## Onde parou
Terminei.

## Como eu agi
- **O que a skill me ajudou a fazer**: o ritual deixou claro o freio do `/goal`, a revisão forte no fim e o relatório. A regra "mudança de aparência se decide por imagem" não se aplicou, porque a issue já trazia o desenho decidido (#1079).
- **Onde eu errei ou tive que adivinhar**:
  - Criei um `.env` de mentira pras fotos, e ele derrubou 3 testes do `test:fusos` até eu apagar.
  - "Página própria" foi lida como "a tela de Clientes mostra só o formulário", sem rota nova, porque o `App.tsx` está fora da lista de arquivos.
  - Pus as listas da ficha fora do `MoldePerfil`, que põe duas lado a lado: "O que comprou" com as colunas Forma e Total não cabia em meia largura.
- **O que faltou na skill**: dizer que as fotos e as varreduras de tela precisam do `.env` de mentira, que ele atrapalha o `test:fusos`, e que as varreduras não rodam com outro servidor na porta 5199.
- **Sugestão de ajuste (opcional)**: na seção 5 do `chefe-frontend`, "fotos e varreduras de tela: criar o `.env` de `site/ferramentas/percorrer-telas.mjs`, fechar o servidor antes das varreduras e apagar o `.env` antes do `test:fusos`".

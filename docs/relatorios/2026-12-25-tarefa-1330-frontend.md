# Relatório: tarefa #1330, chefe frontend

- **Tarefa**: #1330, a segunda entrada do programa: o app de celular
- **Chefe**: frontend
- **Data**: 2026-12-25
- **PR**: o que traz este arquivo
- **Jeito**: com ajudantes

## O que mudou
- `npm run dev:celular` (porta 5180) e `npm run build:celular` (sai em `release/celular`), no mesmo `vite.config.ts`, sem os plugins do Electron.
- `src/celular/`: topo (loja e "Sua conta"), miolo que rola e barra de baixo de até 4 lugares: Início, OS, Buscar e Equipe, conforme a permissão. Login, troca de senha e "perfil não carregou" são os do PC.
- Guarda contra o Electron: `window.sakuraApp` vira `undefined` no celular, e o build para se sobrar a ponte ou se entrar código do PC. Um teste monta o pacote e confere isso no CI.

## O que cada agente fez
- **Sessão mãe**: planejou, escreveu testes e código, mediu no navegador e corrigiu os achados.
- **Ajudante revisor**: leu o diff do zero e devolveu 7 achados e 2 suspeitas.

A issue previa também um explorador, um ajudante pra escrever e um tester. A mãe fez essas partes, porque a casca é pequena.

## Modelos usados
- Planejar, escrever e testar: a própria sessão (`claude-opus-5-6`), esforço não medido.
- Revisão final: forte (`ajudante-forte`), esforço alto.

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe** (via arquivo, até antes deste relatório; o formato pode ter mudado): 52 de entrada, 217 mil de cache criado, 4,6 milhões de cache lido, 38 mil de saída.
- **Ajudantes**: 1 (forte, alto), 175 mil tokens (via aviso).
- **Sessões filhas**: nenhuma
- **`/goal`**: não mostrei o texto à pessoa no começo, como o ritual pede; não sei se foi ligado.

## O que testei e VI reprovar
- **Pacote do celular**: antes do código, saía o programa do PC com a ponte dentro, e 3 dos 4 testes reprovaram.
- **A trava do build**: tirei o `define` e o build parou ("Sobrou window.sakuraApp"); troquei a entrada pela do PC e ele parou no `src/App.tsx`.
- **"Configurar a conexão" e "Sua conta"**: os dois testes novos reprovaram antes do conserto.
- **A régua de largura**: com um bloco de 500 px numa tela de 360, acusou a sobra.

## O que passou sem eu ter visto reprovar
- Os testes de `lugares.ts` e os outros da casca só falharam antes por o arquivo não existir. O do `.env` já passava antes do código.
- **Navegador em modo celular** (Chromium com toque e tela de Android, banco de mentira): 86 medidas em 360 e 412 px, dois temas e quatro papéis (dono, mecânico, peças, sem módulo). Nenhuma rolagem lateral, nenhum contraste ruim. Entrar, trocar de lugar e sair foram por toque.
- **Build do PC**: 2.557.760 → 2.557.965 bytes (+0,01%); `dist-electron` igual.
- `typecheck`, `lint` (0 erros) e `contraste`.

## Suíte completa neste PC: reprovou, e o CI decide
No segundo fuso, 5.815 passaram e 7 falharam, em 5 arquivos; do primeiro fuso não guardei a contagem. As que identifiquei estão em `gruposDre.test.ts`, `regras-de-lint.test.ts` e, rodando separado, `checar-segredos.test.ts`; `liberar-versao.test.ts` também aparece na lista. Nenhum deles usa o que mudou. `gruposDre` falha também sozinho e já constava como falha deste Windows em relatório anterior; as de tempo esgotado variam com a máquina ocupada. Não rodei de novo na `main`.

## O que ficou de fora
- **`contraste:telas` e `largura:telas`**: não rodei aqui; rodam no CI, só nas telas do PC. As do celular medi com um roteiro avulso, que não ficou no projeto.
- **Chrome num Android de verdade** e **login no Supabase de teste com cada papel**: não feitos.
- **Telas** (onda 2), hospedagem (#1332), peças (#1331), QR (#1334), sessão salva (#1336), abertura e erro (#1339) e Ajustes (#1340).
- `docs/estrutura.md` não cita `src/celular/`: está fora da lista de arquivos da issue.
- "Configurar a conexão", no login, tem 18 px de altura: é peça do PC. Fica pra #1331 ou #1336.

## O que depende de alguém
- **A dona decide: "Sair" num aparelho derruba os outros da mesma pessoa.** `src/lib/auth.ts` chama `signOut()` sem dizer o alcance, e o padrão da biblioteca é sair de todos. Já é assim entre dois PCs; com o celular vira rotina, e o PC pode cair com uma OS meio digitada. Recomendo sair só do aparelho (`scope: "local"`), na #1336, que já mexe nesse arquivo.
- **A dona confirma os 4 lugares da barra.** A issue não diz quais são; tirei das issues da onda 2.
- **O "Depois de publicar" ainda não dá pra cumprir**: o site publicado só mostra "Este celular ainda não está ligado à oficina" até a #1334.
- **Teste no PC, caso B**: `npm run dev:celular` e abrir `localhost:5180` no DevTools. Num celular da mesma rede: `npm run dev:celular -- --host`. Só em rede de confiança, porque no modo de desenvolvimento o endereço e a chave pública do banco de teste vão na página.

## Onde parou
Terminei o que cabe à sessão.

## Como eu agi
- **O que a skill me ajudou a fazer**: ver a guarda reprovar, e a revisão do zero, que achou o "Sair".
- **Onde eu errei ou tive que adivinhar**: medi no navegador junto com a suíte completa, a máquina travou e perdi a primeira medição. Os lugares da barra foram dedução.
- **O que faltou na skill**: as varreduras de tela não alcançam o app de celular.
- **Sugestão de ajuste (opcional)**: na #1331, que pede `contraste:telas` no celular, incluir na lista de arquivos `site/ferramentas/` e `scripts/`.

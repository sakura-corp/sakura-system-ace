# Relatório: tarefa #1436, chefe backend

- **Tarefa**: #1436, a conferência do certificado da SEFAZ; e, a pedido da dona na mesma frente, o ensaio do serviço, a trava dos campos de peças e o preparo da #369
- **Chefe**: backend
- **Data**: 2026-12-28
- **Jeito**: sessão direta

## O que cada agente fez
- nenhum

## Modelos usados
- tudo na sessão mãe; esforço não medido

## Sessões filhas
- nenhuma

## Gasto
- **Uso da sessão mãe**: não medido
- **`/goal`**: não usei

## O que testei e VI reprovar
- **#1436, no Node e no Electron de verdade**: com `NODE_TLS_REJECT_UNAUTHORIZED=0`, um servidor falso recebia a NFC-e e a NFS-e. Depois do conserto, não recebe; com certificado bom, o envio passa.
- **Nota duplicada, clicando na tela** (programa de verdade no navegador, SEFAZ de mentira): no código de antes, resposta perdida e "Confirmar emissão" de novo davam **2 notas** para a mesma venda, nos dois tipos. Agora dá 1.
- **Achado da revisão independente, que eu não tinha visto**: fechar a janela com o porteiro ainda preparando e confirmar de novo dava **2 notas**; fechar durante o envio registrava a mesma nota **2 vezes**. Reproduzi os dois clicando no commit anterior; no novo, 1 nota e 1 registro.
- **Reserva no banco**: 5 quebras de propósito, todas reprovadas. O teste também achou um erro no desenho: nota autorizada com atraso não conseguia ser guardada.
- Resposta cortada no meio, frase de certificado do Electron (diferente da do Node), computador que não deixa guardar e pendência de teste em loja que foi para produção.

## O que passou sem eu ter visto reprovar
- O ensaio H2 a H7: a peça nova é o teste, não o código.
- O evento de cancelamento do H7 passou no esquema oficial (`pedRegEvento_v1.02.xsd`), conferido à mão nesta sessão.
- O teste de que nada no programa liga os campos novos.

## O que ficou de fora
- **Os campos de peças já estavam atrás de trava** (#1425). Aqui entrou só o teste que impede alguém de ligar sem perceber.
- A reserva no banco não é migration e nenhum programa a chama.
- Nada foi enviado ao governo, publicado, aplicado ou ligado.

## O que depende de alguém
- A lista completa, separada por quem responde: `docs/emissor-proprio-parametros.md`, seção 4.
- **Quem testa no PC**: H1 a H5 e P1 a P6, e o teste da resposta perdida (`docs/emissor-proprio-homologacao.md`, seção 1d), depois de o porteiro ser publicado no banco de teste.
- **A dona**: o sim para publicar o porteiro no banco de teste.

## Como eu agi
- A tarefa listava três arquivos. O teste do Electron entrou em `scripts/testar-electron.mjs`, porque o envio do programa não é exportado e só ali dava para provar o caminho de verdade.

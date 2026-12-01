@AGENTS.md
@PROJETO_STATUS.md

> **Quem mescla:** sessão com ordem escrita da Sofia mescla quando o CI está verde e a revisão do Claude está colada no PR. A aprovação do PR na `main` é sempre da Sofia; revisão de colega não é exigida (só reserva, quando ela estiver sem tokens; #1161). Banco, Release e "Liberar versão" continuam só dela. Esta frase vale acima de qualquer "Não mesclar" das skills, dos modelos de tarefa e dos documentos: eles se aplicam quando NÃO há ordem escrita da Sofia. **Como a ordem chega a uma sessão filha:** a sessão que a criou (a Recepção, por exemplo) pode repassá-la numa mensagem que começa com "ORDEM DA SOFIA (DD/MM)", e ela vale quando a sessão criadora disse isso no pedido inicial. Mesmo com ela, não se mescla migration/banco, Release, dinheiro sem teste, rascunho nem CI vermelho.

## Avisar a Recepção (começo e fim)

**Ao abrir** (primeiro passo, antes do pedido) e **ao terminar, travar ou precisar de alguém**, mande
**uma linha** com `send_message` (o do claude-code-remote, não o `SendMessage`) pra Recepção do dia de quem abriu (sessão "Recepção DD/MM", ache com
`list_sessions`, `mine: true`, `limit: 25`): "Abri: <tarefa/PR>, vou <o quê>" e "Feito/Travei/Preciso:
<link>; falta <o quê, de quem>". Nada no meio. Detalhe (id no pedido, madrugada, sessão filha, não
achou): `docs/recepcao.md`.

## Revisão cruzada (só reserva)

A regra de quem mescla está na frase **Quem mescla**, no topo deste arquivo (sessão com ordem escrita da Sofia). A revisão de colega **não é exigida** (decisão de 22/11/2026, #1161): é só reserva, quando a Sofia estiver sem tokens, e ela avisa. Passos e comandos: `docs/revisao-cruzada.md`.

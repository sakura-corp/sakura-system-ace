# Como gravar uma revisão que o painel lê

> Quem aprova e quem mescla está no `AGENTS.md`, seção 2. Aqui fica só o jeito de gravar. O nome do arquivo
> é antigo e continua porque outros textos apontam para cá. Revisado em 27/12/2026.

## O que decide

- **PR de outra conta:** use a revisão oficial do GitHub, "Approve" ou "Request changes", com o texto dentro.
  Vale a da Bibi Revisora ou a da dona. Comentário solto não decide nada.
- **PR da própria conta da dona:** o GitHub não deixa a conta aprovar o próprio PR. A aprovação formal é da
  Bibi Revisora. Para registrar a decisão da dona, use os dois comentários abaixo.

## Os dois comentários, nesta ordem

1. O texto da revisão, num comentário normal: o que confere, os achados e o que falta.
2. **O marcador, sozinho, em outro comentário**, pela conta da dona, com o commit inteiro (40 letras):

```text
<!-- painel:revisao=aprovada commit=SHA -->
<!-- painel:revisao=devolvida commit=SHA -->
```

Use só uma das duas linhas. O commit sai daqui:

```bash
gh api repos/sakura-corp/sakura-system-ace/pulls/N --jq .head.sha
```

- Marcador junto do texto, citado, editado ou de outra conta **não vale**, e o painel mostra um aviso.
- Falta mudar algo antes de mesclar: `devolvida`. Não falta: `aprovada`. "Aprovada com ressalva" não existe.
- Entrou commit novo: refaça a revisão, com o commit novo.

## A reserva: revisão de colega

Não é exigida. Só entra quando a dona avisar que está sem cota, e ela diz quem revisa. O colega escreve o que
testou e o que viu. A revisão dele ajuda, mas não substitui a aprovação formal.

**O plantão:** entre o "plantão ligado" e o "plantão desligado" da dona, a pessoa que ela indicou pode mesclar PR
**só de documentação** (`.md`), com CI verde e revisão do Claude colada. Programa, banco e workflow, nunca.
 O rótulo `esperando-revisao` marca o PR; "assignee" nunca é usado
para revisão, porque o painel o usa para dizer com quem está a tarefa.

---
name: Tarefa (modelo único)
about: Tarefa pra um chefe fazer. Formato e regras em docs/tarefas.md. Quem cria está em docs/tarefas.md.
title: ""
labels: []
---

Chefe: <frontend | backend | seguranca | marketing | tester>
Ajudantes: <outro chefe (para quê), ou "nenhum">
Estimativa: <N> h
Depende de: <#número, #número, ou "nada">
Sessões filhas: não
Prioridade: <opcional: 1, 2, 3… (1 é a mais importante); apague a linha se não tiver ordem>

## Pra que serve
<uma ou duas frases>

## Decisões já tomadas
- <...>

## O que fazer
1. <passo, com o arquivo>

## Arquivos
- `<caminho>`: <o que muda>
<mexer fora desta lista: parar e perguntar à dona>

## Etapas e modelos
| Etapa | Quem | Modelo | Por quê |
|---|---|---|---|
| Ler a issue e planejar | sessão mãe | forte | <...> |
| Revisão final do diff | ajudante revisor | forte | <...> |

## Pronto quando
**No PR** (a sessão prova):
- [ ] <...>
- [ ] `typecheck`, `lint` e o CI verdes

**Depois de publicar** (a dona confere):
- [ ] <... ou "nada">

## Não fazer
- <...>

---
Segue o ritual da skill `ritual-de-tarefa` (sessão mãe, modelos, relatório). Não mesclar (merge: `AGENTS.md`, seção 2).

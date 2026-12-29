# Documentação do Poup

O que está aqui, e quando ler cada coisa.

| Documento | O que é |
| --- | --- |
| [PLAN.md](PLAN.md) | O plano vivo. Descreve o que **existe** hoje e o que está no backlog. É o primeiro a ler, e o que se atualiza quando algo passa a existir. |
| [REVISAO-PROJETO.md](REVISAO-PROJETO.md) | Revisão de 19/08/2026: o que o código realmente fazia contra o que o plano dizia. A regra escrita no topo do `PLAN.md` nasceu daqui. |
| [MCP.md](MCP.md) | O servidor MCP: como conectar o Claude ao Poup, as ferramentas e como os tokens funcionam. |
| [WIDGETS.md](WIDGETS.md) | A API de widgets (`/api/widgets`): rotas só de leitura para widgets de tela inicial, com o token do MCP. |
| [Widget Android](../apps/widget-android/README.md) | O app nativo que põe o resumo do Poup. na tela inicial: instalar, compilar e assinar. |
| [kanban.md](kanban.md) | O estado atual em colunas (feito, fazendo, a fazer), espelho do quadro do Poup. no To Do Kanban. Atualizado a cada entrega. |
| [DESIGN-CORRECTIONS.md](DESIGN-CORRECTIONS.md) | Notas de design acumuladas — decisões visuais e as correções que as motivaram. |
| [historico/](historico/) | Planos de fases já concluídas. Ficam para explicar por que as coisas são como são, não para serem executados de novo. |
| [superpowers/](superpowers/) | Specs de design e planos de implementação, um par por feature. Gerados pelo fluxo de trabalho e nomeados por data. |

## Por que os planos não moram na raiz

A raiz de um repositório é onde se procura como rodar o projeto, não o que se
pretendia construir. Plano é documentação com data de validade: vale enquanto a
feature não existe, e depois vira histórico. Os dois estados vivem aqui.

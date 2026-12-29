# Kanban do Poup.

Estado atual do projeto em colunas, espelho do quadro **Poup.** no To Do Kanban.
Atualize este arquivo a cada entrega; o quadro é atualizado a partir dele.
Etiquetas entre colchetes. O detalhe do que existe está em [PLAN.md](PLAN.md).

_Última atualização: 28/12/2026._

## Backlog

- Pendências do plano (a tabela "Backlog" do `PLAN.md`, 12 itens) [Feature]
- Testes automatizados em rotas, pipeline e telas [Testes]
- Unificar os dois sistemas de ícone (`Icons.tsx` e `lucide-react`) [Refatoração, Design/UI]
- Dinheiro trafega como `number` nos DTOs [Refatoração]

## A fazer

- Conferir a API de widgets com um token real (rotas no ar; só o 401 sem token foi testado em produção) [Testes]

## Fazendo

- (nada)

## Em revisão

- Widget para Android em `apps/widget-android` ([README](../apps/widget-android/README.md)): 1.0 funcionando no aparelho com token real; falta conferir a 1.1 (orçamentos e transações no tamanho alto) e o merge [Feature, Design/UI]

## Concluído

- Planejamento do app e as 16 telas [Documentação, Design/UI]
- Identidade visual [Design/UI]
- DESIGN.md e DEVELOPMENT_PLAN.md v2 [Documentação]
- Tela de cartões (`/cartoes` e `/cartoes/:id`) [Feature]
- Navegação web com barra inferior [Melhoria, Design/UI]
- Build de produção falhando [Bug, Infra]
- Regras de pagamento da fatura [Melhoria]
- Servidor MCP somente leitura (`/api/mcp`) [Feature, Integração]
- OAuth para conectar o Claude [Feature, Integração]
- Erro de tipagem no build da Vercel [Bug]
- Alertas de gastos [Feature]
- API de widgets em `/api/widgets` ([WIDGETS.md](WIDGETS.md)) [Feature, Integração]

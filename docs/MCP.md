# Servidor MCP — conectar o Poup ao Claude

O Poup expõe um servidor [MCP](https://modelcontextprotocol.io) em `/api/mcp`.
Com ele, o Claude (Claude Code, ou qualquer cliente MCP) lê as finanças de quem
gerou o token e ajuda a analisar gastos, achar onde economizar e planejar
investimentos.

**Só leitura.** Nenhuma ferramenta altera dados. Categorizar, editar e
sincronizar continuam sendo coisas do app.

## Como conectar

### Claude no celular, no claude.ai ou no desktop — só o link

1. No Claude, adicione um **conector personalizado** com o link do servidor:

   ```
   https://SEU-DOMINIO/api/mcp
   ```

   O link também aparece, com botão de copiar, em **Perfil → Conectar ao
   Claude**.
2. O Claude abre o Poup no navegador. Entre com sua conta (se já não estiver)
   e toque em **Permitir acesso**.
3. Pronto. A autorização aparece na lista do Perfil e pode ser revogada ali.

Por baixo, é o OAuth 2.1 que a especificação de autorização do MCP define: o
Claude descobre o servidor de autorização sozinho, registra-se, e a pessoa só
vê a tela de login e a de permissão.

### Claude Code (terminal) — token pessoal

1. Em **Perfil → Conectar ao Claude**, dê um nome ao token e clique em
   **Gerar token**.
2. Copie o comando que aparece (o token só é mostrado uma vez) e rode:

   ```bash
   claude mcp add --transport http poup https://SEU-DOMINIO/api/mcp \
     --header "Authorization: Bearer poup_..."
   ```

   Para deixar disponível em qualquer pasta, acrescente `--scope user`. Sem o
   `--header`, o Claude Code também segue o fluxo OAuth acima.
3. Confira com `claude mcp list` e peça, por exemplo: *"Use o Poup e analise
   meus últimos 6 meses: onde estou gastando demais e quanto consigo investir
   por mês?"*. Também há o prompt pronto `/mcp__poup__analise_financeira`.

Para cortar qualquer acesso, revogue na mesma tela; ele para de funcionar na
hora.

## Ferramentas

| Ferramenta | O que devolve |
| --- | --- |
| `visao_geral` | Membros, saldos, cartões, resumo do mês atual e dos últimos 3 meses. Ponto de partida. |
| `listar_contas` | Contas com saldo, tipo, limite (cartões) e última sincronização. |
| `listar_categorias` | Categorias, tipo (fixa/variável), orçamento e marcação das de sistema. |
| `buscar_transacoes` | Transações filtradas por mês (competência) ou intervalo de datas, tipo, categoria, conta, texto, valor e pessoa, com paginação. |
| `detalhar_transacao` | Uma transação e, se parcelada, todas as parcelas com situação. |
| `resumo_do_periodo` | Receitas, despesas, saldo, taxa de poupança, despesas por categoria (fixas e variáveis) e série mensal. Os mesmos números dos relatórios. |
| `evolucao_por_categoria` | Despesa (ou receita) por categoria mês a mês, com média e variação. |
| `gastos_por_estabelecimento` | Despesas agrupadas por comerciante, com total, quantidade e ticket médio. |
| `recorrencias_e_assinaturas` | Assinaturas, contas e receitas que se repetem todo mês. |
| `parcelamentos_em_aberto` | Compras parceladas ainda correndo e o compromisso mensal dos próximos meses. |
| `listar_cartoes` | Cartões com limite, fatura aberta, fatura fechada e próximas faturas. |
| `fatura_do_cartao` | Uma fatura com todas as compras. |
| `projecao_do_mes` | Receitas e despesas estimadas de um mês (padrão: o próximo). |
| `orcamentos` | Orçamentos do mês e quanto já foi gasto. |
| `metas` | Metas de economia, progresso e ritmo mensal necessário. |

Os números seguem a mesma régua do app: totais por **competência** (a compra no
cartão conta no mês da compra, cada parcela no seu mês), e transferência entre
contas, pagamento de fatura e compra estornada ficam fora dos totais.

## Como funciona

- **Onde está.** `apps/api/src/modules/mcp/`. As ferramentas reaproveitam os
  serviços das telas (`listTransactions`, `getReportSummary`, `listCards`...),
  para que o número que o Claude vê seja o mesmo que a pessoa vê no app. As
  consultas que nenhuma tela faz (por estabelecimento, evolução por categoria,
  parcelamentos, recorrências) moram em `consultas.ts`.
- **Escopo.** O servidor é montado a cada requisição com o `Scope` do dono do
  token: ele enxerga o próprio espaço (e o parceiro, se houver conta conjunta)
  e nada além. Cada pessoa com conta no Poup gera o próprio token.
- **Sem sessão.** Transporte *Streamable HTTP* sem `sessionId` e com resposta
  JSON: cabe numa função serverless da Vercel, que não guarda estado entre
  requisições nem segura stream aberto.
- **Tokens.** Formato `poup_` + 32 bytes aleatórios (o refresh token do OAuth
  usa `poupr_`, e por isso nunca passa como token de acesso). O banco guarda só o
  SHA-256 (`ApiToken.tokenHash`) e os primeiros caracteres, para a lista. O
  token autentica `/api/mcp` e a API de widgets (`/api/widgets`, só
  leitura; veja [WIDGETS.md](WIDGETS.md)) — não abre o resto da API, e o JWT de
  sessão não abre nenhum dos dois. Máximo de 10 por usuário. `lastUsedAt` é atualizado no
  máximo uma vez por hora.
- **OAuth.** `oauth.service.ts` e `oauth.routes.ts`. O `/api/mcp` responde
  401 com `WWW-Authenticate: Bearer resource_metadata=...`; os metadados ficam
  em `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728) e
  `/.well-known/oauth-authorization-server` (RFC 8414). Registro dinâmico em
  `/api/oauth/register` (RFC 7591), clientes sempre públicos; `/authorize`
  valida o pedido e leva à tela `/oauth/autorizar` do app, que faz login e
  pergunta; `/token` troca o código (PKCE S256 obrigatório, uso único, 10
  minutos) e renova. O token de acesso dura 1 hora e é uma linha de
  `ApiToken` com `clientId`; o refresh token dura 90 dias e rotaciona a cada
  uso. Até 10 autorizações vivas por pessoa; passou, sai a mais antiga.
- **Roteamento.** `/.well-known/*` é reescrito para a função no
  `vercel.json`, passa pelo proxy do Vite em dev e fica fora do fallback do
  service worker. `/api/mcp` e `/api/oauth` são montados fora do router da API,
  com CORS aberto: são chamados por clientes de qualquer origem e não usam
  cookie. `PUBLIC_APP_URL`, se definida, fixa a origem anunciada nos
  metadados; sem ela, vale a da requisição.
- **Tipos.** `server.registerTool` com schema zod leva o `tsc` a minutos de
  inferência (os tipos do SDK cruzam zod 3 e 4); o helper `registrar` em
  `mcp.server.ts` tipa os argumentos com um `z.infer` simples e registra sem os
  generics do SDK. Não troque de volta sem medir o tempo do `tsc`.

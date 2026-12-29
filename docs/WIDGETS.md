# API de widgets

Rotas pequenas, só de leitura, para widgets de tela inicial (Scriptable no
iPhone, KWGT no Android, Atalhos e afins). Cada rota devolve um JSON enxuto, já
somado, pronto para desenhar. Os números são os mesmos do app e do MCP, porque
vêm dos mesmos serviços.

**Base:** `https://SEU-DOMINIO/api/widgets`

Para Android já existe um widget pronto, que usa `/resumo`, `/orcamentos` e `/transacoes`:
[`apps/widget-android`](../apps/widget-android/README.md).

## Autenticação

O mesmo token pessoal do MCP: em **Perfil → Conectar ao Claude**, dê um nome
(por exemplo, "Widget do celular") e toque em **Gerar token**. Mande no
cabeçalho:

```
Authorization: Bearer poup_...
```

- O token lê as suas finanças (e as do parceiro, com conta conjunta). Ele já lia
  tudo isto pelo MCP, então a API de widgets não abre nada novo.
- Nunca vai na URL: endereço com segredo acaba em log, histórico e captura de
  tela. Sem o cabeçalho, a resposta é `401`.
- Para cortar o acesso, revogue o token no Perfil. Para de funcionar na hora.
- O widget do app do Claude **não** serve aqui: ele não aceita dados financeiros
  nem API com chave. Use um app de widget que mande cabeçalho.

## Atualizar

Toda resposta sai com `Cache-Control: private, no-store` e com `atualizadoEm`
(ISO 8601). Basta chamar de novo para ter o número de agora; o botão de
atualizar do widget é só repetir a requisição.

## Convenções

- Valores em reais, número com até duas casas. `valor` é sempre positivo; o
  sentido está em `tipo` (`receita`/`despesa`).
- Meses `AAAA-MM`, datas `AAAA-MM-DD`. "Hoje" e "mês atual" são contados no
  fuso de Brasília.
- Totais por **competência**: a compra no cartão conta no mês da compra, cada
  parcela no seu mês. Transferência entre contas, pagamento de fatura e compra
  estornada ficam fora dos totais.
- `pessoa` (opcional, só com conta conjunta): id do membro para filtrar. Sem
  ele, soma o espaço inteiro.
- Erros: `{ "error": "mensagem" }` com o status HTTP (400 parâmetro inválido,
  401 token, 403 pessoa fora da conta, 404 cartão não encontrado).

## Rotas

| Rota | Parâmetros | O que devolve |
| --- | --- | --- |
| `GET /resumo` | `mes` | Tudo de um widget grande numa chamada: saldo total, entradas/saídas/saldo do mês, faturas abertas, total a pagar, próximo vencimento, orçamentos estourados. |
| `GET /saldo` | | Saldo total (contas que entram no saldo) e cada conta, sem os cartões. |
| `GET /mes` | `mes`, `pessoa` | Entradas, saídas, saldo, taxa de poupança, fixas e variáveis, comparação com o mês anterior e as 6 maiores categorias. |
| `GET /historico` | `meses` (1–24, padrão 6), `mes` (último mês), `pessoa` | Série mensal de entradas, saídas e saldo, para gráfico. |
| `GET /cartoes` | | Cada cartão com limite, fatura aberta, fatura fechada, `diasParaVencer` e próximas faturas; totais e o próximo vencimento. |
| `GET /cartoes/:cartao/fatura` | `mes` (mês do vencimento), `limite` (padrão 10) | Uma fatura (aberta, sem `mes`) e as compras mais recentes dela. `:cartao` aceita o id ou o nome. |
| `GET /transacoes` | `limite` (1–50, padrão 10), `tipo`, `mes`, `pessoa` | As últimas transações, sem pagamento de fatura. |
| `GET /orcamentos` | `mes` | Cada orçamento com limite, gasto, restante, percentual e status (`ok`, `warning`, `exceeded`). |
| `GET /metas` | | Metas com alvo, acumulado, progresso, prazo e ritmo mensal necessário. |
| `GET /parcelamentos` | `limite`, `meses`, `pessoa` | Parcelados em aberto, valor restante e compromisso dos próximos meses. |
| `GET /assinaturas` | `pessoa` | Cobranças e receitas que se repetem todo mês. |
| `GET /projecao` | `mes` (padrão: o próximo), `pessoa` | Entradas e saídas estimadas do mês e o saldo previsto. |
| `GET /` | | A lista destas rotas. |

### Exemplo: `GET /resumo`

```json
{
  "atualizadoEm": "2026-12-28T23:50:00.000Z",
  "saldoTotal": 1234.56,
  "mes": { "mes": "2026-12", "entradas": 4000, "saidas": 2750.3, "saldo": 1249.7, "taxaDePoupanca": 31.2 },
  "cartoes": {
    "totalFaturasAbertas": 980.4,
    "totalAPagar": 1500,
    "proximoVencimento": { "cartao": "Nubank", "mes": "2027-01", "valor": 1500, "restante": 1500, "status": "CLOSED", "fechamento": "2026-12-28", "vencimento": "2027-01-05", "diasParaVencer": 8 },
    "itens": [{ "id": "…", "nome": "Nubank", "faturaAberta": 980.4, "vencimento": "2027-02-05", "limiteDisponivel": 3500 }]
  },
  "orcamentos": { "estourados": 1, "emAlerta": 2 }
}
```

(Valores de exemplo.)

### Exemplo de chamada

```bash
curl -H "Authorization: Bearer $POUP_TOKEN" https://SEU-DOMINIO/api/widgets/resumo
```

No Scriptable:

```js
const req = new Request("https://SEU-DOMINIO/api/widgets/resumo");
req.headers = { Authorization: "Bearer " + Keychain.get("poup_token") };
const dados = await req.loadJSON();
```

Guarde o token no Keychain (ou no cofre do app de widget), não no código.

## Como funciona

- **Onde está.** `apps/api/src/modules/widgets/`. As rotas chamam os serviços
  das telas (`getReportSummary`, `listCards`, `listBudgets`...) e as consultas
  do MCP (`consultas.ts`), com os formatadores de `mcp.server.ts`.
- **Montagem.** `app.use("/api/widgets", widgetsRouter)`, fora do router da API
  e do seu CORS restrito, como o `/api/mcp`: quem chama é app de widget, de
  qualquer origem, sem cookie. O JWT de sessão do app não abre estas rotas.
- **Datas.** `widgets.datas.ts` conta hoje, mês e dias para vencer no fuso de
  Brasília, com teste em `widgets.datas.test.ts`.

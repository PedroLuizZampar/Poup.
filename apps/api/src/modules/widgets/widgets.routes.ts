import { NextFunction, Request, Response, Router } from "express";
import { z } from "zod";
import type { CreditBillDTO, CreditCardDTO } from "@poup/shared";
import { resolveScope, type Scope } from "../../lib/scope";
import { NotFoundError } from "../../lib/errors";
import { asyncHandler } from "../../middleware/errorHandler";
import { listAccounts } from "../accounts/accounts.service";
import { listBudgets } from "../budgets/budgets.service";
import { listGoals } from "../goals/goals.service";
import { getCardDetail, listCards } from "../cards/cards.service";
import { getProjection } from "../projection/projection.service";
import { getReportSummary } from "../reports/reports.service";
import { listTransactions } from "../transactions/transactions.service";
import { autenticarToken } from "../mcp/tokens.service";
import { corsAberto } from "../mcp/oauth.routes";
import { membrosDoEspaco, parcelamentosEmAberto, recorrencias } from "../mcp/consultas";
import {
  arredondar,
  formatarFatura,
  formatarLadoDaProjecao,
  formatarTransacao,
  soDia,
} from "../mcp/mcp.server";
import { diasAte, mesAnterior, mesNoFuso, variacao } from "./widgets.datas";

/**
 * API de widgets, em `/api/widgets`.
 *
 * Rotas GET, só leitura, com respostas pequenas e prontas para desenhar: um
 * widget de tela inicial (Scriptable, KWGT, Atalhos) tem pouca memória, pouco
 * tempo e nenhuma vontade de somar transações. Os números são os mesmos do app
 * e do MCP, porque vêm dos mesmos serviços.
 *
 * Autenticação: o mesmo token `poup_...` do MCP, gerado em Perfil → Conectar ao
 * Claude, no cabeçalho `Authorization: Bearer`. Ele já lê tudo isto pelo MCP,
 * então aceitá-lo aqui não abre nada novo. Nunca por query string: endereço com
 * segredo vai parar em log, histórico e captura de tela.
 *
 * Sem cache (`no-store`): dado financeiro não fica em proxy, e o botão de
 * atualizar do widget sempre traz o número de agora.
 */
export const widgetsRouter = Router();
widgetsRouter.use(corsAberto);

async function requireWidgetToken(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : null;
  const userId = token ? await autenticarToken(token) : null;
  if (!userId) {
    res.setHeader("WWW-Authenticate", 'Bearer realm="poup-widgets"');
    res.status(401).json({
      error:
        "Token do Poup ausente, inválido ou vencido. Gere um em Perfil → Conectar ao Claude e mande no cabeçalho Authorization: Bearer.",
    });
    return;
  }
  req.userId = userId;
  next();
}

widgetsRouter.use(asyncHandler(requireWidgetToken));
widgetsRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

// ---------------------------------------------------------------------------
// Parâmetros
// ---------------------------------------------------------------------------

const MES = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "mes deve estar no formato AAAA-MM");

const consultaSchema = z.object({
  mes: MES.optional(),
  pessoa: z.string().min(1).optional(),
  meses: z.coerce.number().int().min(1).max(24).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
  tipo: z.enum(["receita", "despesa"]).optional(),
});

type Consulta = z.infer<typeof consultaSchema>;

/**
 * Cada rota recebe o escopo do dono do token e a consulta já validada, e
 * devolve o corpo. Todo corpo leva `atualizadoEm`, para o widget mostrar a
 * idade do dado.
 */
function rota(fn: (scope: Scope, q: Consulta, req: Request) => Promise<Record<string, unknown>>) {
  return asyncHandler(async (req, res) => {
    const q = consultaSchema.parse(req.query);
    const scope = await resolveScope(req.userId!);
    const corpo = await fn(scope, q, req);
    res.json({ atualizadoEm: new Date().toISOString(), ...corpo });
  });
}

// ---------------------------------------------------------------------------
// Peças
// ---------------------------------------------------------------------------

const ROTULO_DO_TIPO: Record<string, string> = {
  CHECKING: "corrente",
  SAVINGS: "poupanca",
  CREDIT: "cartao",
  INVESTMENT: "investimento",
};

async function saldo(scope: Scope) {
  const contas = await listAccounts(scope);
  const noSaldo = contas.filter((c) => !c.excludedFromBalance && c.type !== "CREDIT");
  return {
    saldoTotal: arredondar(noSaldo.reduce((s, c) => s + c.balance, 0)),
    contas: contas
      .filter((c) => c.type !== "CREDIT")
      .map((c) => ({
        id: c.id,
        nome: c.name,
        instituicao: c.institutionName,
        tipo: ROTULO_DO_TIPO[c.type] ?? c.type.toLowerCase(),
        saldo: c.balance,
        entraNoSaldo: !c.excludedFromBalance,
        ultimaSincronizacao: c.lastSyncedAt,
      })),
  };
}

async function mes(scope: Scope, q: Consulta) {
  const alvo = q.mes ?? mesNoFuso();
  const [atual, anterior] = await Promise.all([
    getReportSummary(scope, { month: alvo, owner: q.pessoa }),
    getReportSummary(scope, { month: mesAnterior(alvo), owner: q.pessoa }),
  ]);
  return {
    mes: alvo,
    entradas: atual.income,
    saidas: atual.expense,
    saldo: atual.balance,
    taxaDePoupanca: atual.savingsRate,
    saidasFixas: atual.byKind.fixed.amount,
    saidasVariaveis: atual.byKind.variable.amount,
    transacoes: atual.transactionCount,
    semCategoria: atual.uncategorizedCount,
    mesAnterior: {
      mes: mesAnterior(alvo),
      entradas: anterior.income,
      saidas: anterior.expense,
      saldo: anterior.balance,
    },
    variacaoPercentual: {
      entradas: variacao(atual.income, anterior.income),
      saidas: variacao(atual.expense, anterior.expense),
    },
    maioresCategorias: atual.byCategory.slice(0, 6).map((c) => ({
      categoria: c.categoryName,
      valor: c.amount,
      percentual: c.percentage,
    })),
  };
}

function faturaCurta(f: CreditBillDTO) {
  return {
    mes: f.month,
    valor: f.amount,
    restante: f.remaining,
    status: f.status,
    fechamento: soDia(f.closingDate),
    vencimento: soDia(f.dueDate),
    diasParaVencer: diasAte(f.dueDate),
  };
}

function cartaoCurto(c: CreditCardDTO, nomes: Map<string, string>) {
  return {
    id: c.accountId,
    nome: c.name,
    instituicao: c.institutionName,
    ...(nomes.size > 1 ? { pessoa: nomes.get(c.ownerUserId) ?? c.ownerUserId } : {}),
    limite: c.limit
      ? {
          total: c.limit.total,
          usado: c.limit.used,
          disponivel: c.limit.available,
          percentualUsado: c.limit.percentage,
        }
      : null,
    faturaAberta: faturaCurta(c.openBill),
    faturaFechada: c.closedBill ? faturaCurta(c.closedBill) : null,
    proximasFaturas: c.upcoming.map((f) => ({ mes: f.month, valor: f.amount })),
    comprometidoTotal: c.committedTotal,
  };
}

async function cartoes(scope: Scope) {
  const [lista, membros] = await Promise.all([listCards(scope), membrosDoEspaco(scope)]);
  const nomes = new Map(membros.map((m) => [m.id, m.name]));
  const itens = lista.map((c) => cartaoCurto(c, nomes));
  return {
    totalFaturasAbertas: arredondar(lista.reduce((s, c) => s + c.openBill.amount, 0)),
    totalAPagar: arredondar(lista.reduce((s, c) => s + (c.closedBill?.remaining ?? 0), 0)),
    cartoes: itens,
  };
}

/** A fatura que vence primeiro e ainda tem algo a pagar. */
function proximoVencimento(itens: ReturnType<typeof cartaoCurto>[]) {
  const candidatos = itens.flatMap((c) =>
    [c.faturaFechada, c.faturaAberta]
      .filter((f): f is NonNullable<typeof f> => !!f && f.restante > 0 && f.vencimento !== null)
      .map((f) => ({ cartao: c.nome, ...f }))
  );
  candidatos.sort((a, b) => (a.vencimento! < b.vencimento! ? -1 : 1));
  return candidatos[0] ?? null;
}

async function orcamentos(scope: Scope, q: Consulta) {
  const lista = await listBudgets(scope, q.mes);
  return {
    mes: q.mes ?? mesNoFuso(),
    estourados: lista.filter((o) => o.status === "exceeded").length,
    emAlerta: lista.filter((o) => o.status === "warning").length,
    orcamentos: lista.map((o) => ({
      categoria: o.categoryName,
      limite: o.monthlyLimit,
      gasto: o.spent,
      restante: arredondar(o.monthlyLimit - o.spent),
      percentual: o.percentage,
      status: o.status,
    })),
  };
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------

/** Tudo o que um widget grande mostra, numa chamada só. */
widgetsRouter.get(
  "/resumo",
  rota(async (scope, q) => {
    const [s, m, c, o] = await Promise.all([
      saldo(scope),
      mes(scope, q),
      cartoes(scope),
      orcamentos(scope, { mes: q.mes }),
    ]);
    return {
      saldoTotal: s.saldoTotal,
      mes: {
        mes: m.mes,
        entradas: m.entradas,
        saidas: m.saidas,
        saldo: m.saldo,
        taxaDePoupanca: m.taxaDePoupanca,
      },
      cartoes: {
        totalFaturasAbertas: c.totalFaturasAbertas,
        totalAPagar: c.totalAPagar,
        proximoVencimento: proximoVencimento(c.cartoes),
        itens: c.cartoes.map((k) => ({
          id: k.id,
          nome: k.nome,
          faturaAberta: k.faturaAberta.valor,
          vencimento: k.faturaAberta.vencimento,
          limiteDisponivel: k.limite?.disponivel ?? null,
        })),
      },
      orcamentos: { estourados: o.estourados, emAlerta: o.emAlerta },
    };
  })
);

widgetsRouter.get("/saldo", rota((scope) => saldo(scope)));

widgetsRouter.get("/mes", rota((scope, q) => mes(scope, q)));

widgetsRouter.get(
  "/historico",
  rota(async (scope, q) => {
    const meses = q.meses ?? 6;
    const fim = q.mes ?? mesNoFuso();
    const r = await getReportSummary(scope, { month: fim, history: meses, owner: q.pessoa });
    return {
      meses: r.monthly.map((x) => ({
        mes: x.month,
        entradas: x.income,
        saidas: x.expense,
        saldo: arredondar(x.income - x.expense),
      })),
    };
  })
);

widgetsRouter.get(
  "/cartoes",
  rota(async (scope) => {
    const c = await cartoes(scope);
    return { ...c, proximoVencimento: proximoVencimento(c.cartoes) };
  })
);

widgetsRouter.get(
  "/cartoes/:cartao/fatura",
  rota(async (scope, q, req) => {
    const alvo = String(req.params.cartao).trim().toLowerCase();
    const lista = await listCards(scope);
    const cartao =
      lista.find((c) => c.accountId === req.params.cartao) ??
      lista.find((c) => c.name.toLowerCase() === alvo) ??
      lista.find((c) => `${c.institutionName} ${c.name}`.toLowerCase().includes(alvo));
    if (!cartao) throw new NotFoundError("Cartão não encontrado. Veja os ids em /api/widgets/cartoes.");

    const [d, membros] = await Promise.all([
      getCardDetail(scope, cartao.accountId, q.mes),
      membrosDoEspaco(scope),
    ]);
    const nomes = new Map(membros.map((m) => [m.id, m.name]));
    const limite = q.limite ?? 10;
    return {
      cartao: { id: d.card.accountId, nome: d.card.name, instituicao: d.card.institutionName },
      fatura: { ...formatarFatura(d.bill), diasParaVencer: diasAte(d.bill.dueDate) },
      totalDeCompras: d.transactions.length,
      compras: d.transactions.slice(0, limite).map((t) => {
        const f = formatarTransacao(t, nomes);
        return {
          data: f.data,
          descricao: f.descricao,
          valor: f.valor,
          tipo: f.tipo,
          categoria: f.categoria,
          ...("parcela" in f ? { parcela: f.parcela } : {}),
        };
      }),
    };
  })
);

widgetsRouter.get(
  "/transacoes",
  rota(async (scope, q) => {
    const [linhas, membros] = await Promise.all([
      listTransactions(scope, {
        type: q.tipo === "receita" ? "INCOME" : q.tipo === "despesa" ? "EXPENSE" : undefined,
        owner: q.pessoa,
        month: q.mes,
        excludeBillPayments: true,
        limit: q.limite ?? 10,
      }),
      membrosDoEspaco(scope),
    ]);
    const nomes = new Map(membros.map((m) => [m.id, m.name]));
    return {
      transacoes: linhas.map((t) => {
        const f = formatarTransacao(t, nomes);
        return {
          data: f.data,
          descricao: f.descricao,
          valor: f.valor,
          tipo: f.tipo,
          conta: f.conta,
          categoria: f.categoria,
          ...("parcela" in f ? { parcela: f.parcela } : {}),
          ...("pessoa" in f ? { pessoa: f.pessoa } : {}),
        };
      }),
    };
  })
);

widgetsRouter.get("/orcamentos", rota((scope, q) => orcamentos(scope, q)));

widgetsRouter.get(
  "/metas",
  rota(async (scope) => {
    const metas = await listGoals(scope);
    return {
      metas: metas.map((g) => ({
        nome: g.name,
        alvo: g.targetAmount,
        acumulado: g.currentAmount,
        faltam: g.remainingAmount,
        progresso: g.progress,
        prazo: soDia(g.targetDate),
        porMesNecessario: g.monthlyPaceNeeded,
      })),
    };
  })
);

widgetsRouter.get(
  "/parcelamentos",
  rota(async (scope, q) => {
    const p = await parcelamentosEmAberto(scope, q.pessoa);
    return {
      quantidade: p.quantidade,
      valorRestanteTotal: p.valorRestanteTotal,
      compromissoPorMes: p.compromissoPorMes.slice(0, q.meses ?? 6),
      parcelamentos: p.parcelamentos.slice(0, q.limite ?? 10),
    };
  })
);

widgetsRouter.get(
  "/assinaturas",
  rota(async (scope, q) => ({ recorrencias: await recorrencias(scope, q.pessoa) }))
);

widgetsRouter.get(
  "/projecao",
  rota(async (scope, q) => {
    const p = await getProjection(scope, q.mes, new Date(), q.pessoa);
    const lado = (l: Parameters<typeof formatarLadoDaProjecao>[0]) => {
      const f = formatarLadoDaProjecao(l);
      return { total: f.total, jaLancado: f.jaLancado };
    };
    return {
      mes: p.month,
      entradas: lado(p.income),
      saidasFixas: lado(p.fixedExpense),
      saidasVariaveis: lado(p.variableExpense),
      saidaTotal: p.expenseTotal,
      saldo: p.balance,
    };
  })
);

/** O índice: o que existe aqui, para quem monta o widget. */
widgetsRouter.get("/", (_req, res) => {
  res.json({
    rotas: [
      "/api/widgets/resumo",
      "/api/widgets/saldo",
      "/api/widgets/mes",
      "/api/widgets/historico",
      "/api/widgets/cartoes",
      "/api/widgets/cartoes/:cartao/fatura",
      "/api/widgets/transacoes",
      "/api/widgets/orcamentos",
      "/api/widgets/metas",
      "/api/widgets/parcelamentos",
      "/api/widgets/assinaturas",
      "/api/widgets/projecao",
    ],
    documentacao: "docs/WIDGETS.md no repositório do Poup",
  });
});

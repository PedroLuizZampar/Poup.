import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type {
  CreditBillDTO,
  CreditCardDTO,
  ProjectionSideDTO,
  TransactionDTO,
} from "@poup/shared";
import { ZodError } from "zod";
import { AppError } from "../../lib/errors";
import type { Scope } from "../../lib/scope";
import { listAccounts } from "../accounts/accounts.service";
import { listCategories } from "../categories/categories.service";
import { listBudgets } from "../budgets/budgets.service";
import { listGoals } from "../goals/goals.service";
import { listCards, getCardDetail } from "../cards/cards.service";
import { getProjection } from "../projection/projection.service";
import { getReportSummary } from "../reports/reports.service";
import {
  getTransactionById,
  listInstallments,
  listTransactions,
} from "../transactions/transactions.service";
import {
  chaveDoMes,
  evolucaoPorCategoria,
  fimDoMes,
  gastosPorEstabelecimento,
  inicioDoMes,
  membrosDoEspaco,
  parcelamentosEmAberto,
  recorrencias,
} from "./consultas";

/**
 * O servidor MCP de um usuario.
 *
 * Montado a cada requisicao, com o escopo ja resolvido: nao ha como uma
 * ferramenta esquecer de filtrar pelo dono, porque nenhuma recebe outro escopo.
 * Todas as ferramentas so leem — o MCP existe para analise, e mexer na
 * categoria de uma transacao continua sendo coisa do app.
 *
 * As respostas sao JSON compacto e enxuto de proposito: sem logos em base64,
 * sem ids que o modelo nao vai usar, datas cortadas no dia. Cada byte aqui e
 * contexto que o modelo deixa de ter para pensar.
 */

const INSTRUCOES = `Servidor MCP do Poup, app de finanças pessoais. Dá acesso somente leitura às finanças do usuário (e do parceiro, se houver conta conjunta).

Convenções:
- Valores em reais (BRL). "valor" é sempre positivo; o sentido está em "tipo" (receita/despesa).
- Meses no formato AAAA-MM; datas AAAA-MM-DD.
- "Competência" é o mês em que a transação conta: compra no cartão conta no mês da compra, e cada parcela no mês seguinte ao da anterior. Totais, relatórios e orçamentos usam competência; o filtro por intervalo de datas usa a data real.
- Transferência entre contas e pagamento de fatura NÃO são gasto nem receita: ficam fora de todos os totais (a despesa já foi contada nas compras do cartão). Compras estornadas ("compensadas") também.
- Categorias têm um tipo: "fixa" (aluguel, assinatura) ou "variavel".
- Com conta conjunta, o parâmetro "pessoa" filtra um membro (id vindo de visao_geral); sem ele, soma o espaço inteiro.

Para começar uma análise, chame visao_geral. Depois aprofunde com resumo_do_periodo, evolucao_por_categoria, gastos_por_estabelecimento, recorrencias_e_assinaturas, parcelamentos_em_aberto, cartões e faturas, e buscar_transacoes para ver linhas específicas.`;

export const arredondar = (v: number) => Math.round(v * 100) / 100;

function responder(dados: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(dados) }] };
}

function falhar(mensagem: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: mensagem }] };
}

/**
 * Erro esperado (404, mes invalido) volta como resultado de ferramenta com
 * `isError`, que o modelo le e corrige. Erro inesperado sobe e vira erro do
 * protocolo — e vai para o log, como os 500 da API.
 */
function ferramenta<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return responder(await fn(args));
    } catch (err) {
      if (err instanceof AppError) return falhar(err.message);
      if (err instanceof ZodError) return falhar(err.issues.map((i) => i.message).join("; "));
      console.error("[mcp]", err);
      throw err;
    }
  };
}

class ParametroInvalidoError extends AppError {
  constructor(message: string) {
    super(message, 400);
  }
}

// ---------------------------------------------------------------------------
// Parametros comuns
// ---------------------------------------------------------------------------

// Funcoes, e nao constantes: o mesmo objeto zod usado em dois campos vira um
// `$ref` no JSON Schema publicado, e ha cliente MCP que nao resolve `$ref`.
const MES = () =>
  z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês deve estar no formato AAAA-MM");
const DIA = () =>
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data deve estar no formato AAAA-MM-DD");
const PESSOA = () =>
  z
    .string()
    .optional()
    .describe(
      "Só com conta conjunta: id do membro (veja visao_geral) para filtrar as transações dele. Omita para somar todos."
    );

const LEITURA = { readOnlyHint: true, openWorldHint: false } as const;

// ---------------------------------------------------------------------------
// Formatacao
// ---------------------------------------------------------------------------

export const soDia = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null);

export function formatarTransacao(t: TransactionDTO, nomes: Map<string, string>) {
  return {
    id: t.id,
    data: soDia(t.date),
    competencia: t.competenceDate.slice(0, 7),
    descricao: t.description,
    valor: t.amount,
    tipo: t.type === "INCOME" ? "receita" : "despesa",
    conta: t.accountName,
    categoria: t.categoryName,
    ...(t.installmentIndex && t.installmentTotal
      ? { parcela: `${t.installmentIndex}/${t.installmentTotal}` }
      : {}),
    ...(t.dueDate ? { vencimento: soDia(t.dueDate) } : {}),
    ...(t.note ? { nota: t.note } : {}),
    ...(t.isRecurring ? { recorrente: true } : {}),
    ...(t.compensationId ? { estornada: true } : {}),
    ...(nomes.size > 1 ? { pessoa: nomes.get(t.ownerUserId) ?? t.ownerUserId } : {}),
  };
}

export function formatarFatura(f: CreditBillDTO) {
  return {
    mes: f.month,
    fechamento: soDia(f.closingDate),
    vencimento: soDia(f.dueDate),
    valor: f.amount,
    origemDoValor: f.amountSource === "INSTITUTION" ? "banco" : "soma das compras",
    status: f.status,
    pago: f.paidAmount,
    pagoEm: soDia(f.paidAt),
    restante: f.remaining,
    compras: f.transactionCount,
    ...(f.projectedInstallments.length > 0
      ? {
          parcelasPrevistas: f.projectedInstallments.map((p) => ({
            descricao: p.description,
            valor: p.amount,
            parcela: `${p.installmentIndex}/${p.installmentTotal}`,
          })),
        }
      : {}),
  };
}

export function formatarCartao(c: CreditCardDTO, nomes: Map<string, string>, detalhado: boolean) {
  return {
    id: c.accountId,
    nome: c.name,
    instituicao: c.institutionName,
    ...(nomes.size > 1 ? { pessoa: nomes.get(c.ownerUserId) ?? c.ownerUserId } : {}),
    diaDeFechamento: c.closingDay,
    diaDeVencimento: c.dueDay,
    limite: c.limit
      ? {
          total: c.limit.total,
          usado: c.limit.used,
          disponivel: c.limit.available,
          percentualUsado: c.limit.percentage,
        }
      : null,
    faturaAberta: formatarFatura(c.openBill),
    faturaFechada: c.closedBill ? formatarFatura(c.closedBill) : null,
    ...(detalhado
      ? { proximasFaturas: c.upcoming.map(formatarFatura) }
      : {
          proximasFaturas: c.upcoming.map((f) => ({ mes: f.month, valor: f.amount })),
        }),
    comprometidoTotal: c.committedTotal,
    pagamentoMinimo: c.minimumPayment,
    ultimaSincronizacao: c.lastSyncedAt,
  };
}

export function formatarLadoDaProjecao(lado: ProjectionSideDTO) {
  const grupo = { RECURRING: "recorrentes", INSTALLMENTS: "parcelas", AVERAGE: "media" } as const;
  return {
    total: lado.total,
    jaLancado: lado.postedTotal,
    grupos: lado.groups.map((g) => ({
      tipo: grupo[g.kind],
      total: g.total,
      itens: g.items.map((i) => ({
        descricao: i.label,
        categoria: i.categoryName,
        valor: i.amount,
        jaLancado: i.postedAmount,
        estimado: i.estimatedAmount,
        ...(i.note ? { obs: i.note } : {}),
      })),
    })),
  };
}

const mesAtual = (agora = new Date()) => chaveDoMes(agora);

// ---------------------------------------------------------------------------
// Servidor
// ---------------------------------------------------------------------------

export async function criarServidorMcp(scope: Scope): Promise<McpServer> {
  const server = new McpServer(
    { name: "poup", title: "Poup — finanças pessoais", version: "1.0.0" },
    { instructions: INSTRUCOES }
  );

  /**
   * `server.registerTool` direto, com o schema em zod, leva o compilador a
   * minutos de inferencia (os tipos do SDK cruzam zod 3 e 4). Aqui o tipo dos
   * argumentos sai de um `z.infer` simples, e o registro em si passa sem
   * generics — o SDK valida os argumentos em runtime do mesmo jeito.
   */
  function registrar<S extends z.ZodRawShape>(
    nome: string,
    config: { title: string; description: string; inputSchema: S },
    fn: (args: z.infer<z.ZodObject<S>>) => Promise<unknown>
  ): void {
    const registrarSemTipos = server.registerTool.bind(server) as unknown as (
      nome: string,
      config: Record<string, unknown>,
      cb: (args: z.infer<z.ZodObject<S>>) => Promise<CallToolResult>
    ) => void;
    registrarSemTipos(nome, { ...config, annotations: LEITURA }, ferramenta(fn));
  }

  const membros = await membrosDoEspaco(scope);
  const nomes = new Map(membros.map((m) => [m.id, m.name]));

  /** Aceita o id ou o nome (sem diferenciar maiusculas) da categoria. */
  async function resolverCategoria(valor?: string): Promise<string | undefined> {
    if (!valor) return undefined;
    const categorias = await listCategories(scope.householdId);
    const alvo = valor.trim().toLowerCase();
    const achada =
      categorias.find((c) => c.id === valor) ??
      categorias.find((c) => c.name.toLowerCase() === alvo) ??
      categorias.find((c) => c.name.toLowerCase().includes(alvo));
    if (!achada) {
      throw new ParametroInvalidoError(
        `Categoria "${valor}" não encontrada. Use listar_categorias para ver as disponíveis.`
      );
    }
    return achada.id;
  }

  /** Aceita o id ou o nome da conta. */
  async function resolverConta(valor?: string): Promise<string | undefined> {
    if (!valor) return undefined;
    const contas = await listAccounts(scope);
    const alvo = valor.trim().toLowerCase();
    const achada =
      contas.find((c) => c.id === valor) ??
      contas.find((c) => c.name.toLowerCase() === alvo) ??
      contas.find((c) => `${c.institutionName} ${c.name}`.toLowerCase().includes(alvo));
    if (!achada) {
      throw new ParametroInvalidoError(
        `Conta "${valor}" não encontrada. Use listar_contas para ver as disponíveis.`
      );
    }
    return achada.id;
  }

  // -------------------------------------------------------------------------
  registrar(
    "visao_geral",
    {
      title: "Visão geral",
      description:
        "Ponto de partida: quem faz parte da conta, saldos das contas, cartões (fatura aberta, limite), " +
        "e o resumo do mês atual (receitas, despesas, taxa de poupança, maiores categorias).",
      inputSchema: {},
    },
    (async () => {
      const [contas, cartoes, resumo] = await Promise.all([
        listAccounts(scope),
        listCards(scope),
        getReportSummary(scope, { period: "current", history: 3 }),
      ]);

      const noSaldo = contas.filter((c) => !c.excludedFromBalance && c.type !== "CREDIT");
      return {
        hoje: new Date().toISOString().slice(0, 10),
        membros,
        saldoEmContas: arredondar(noSaldo.reduce((s, c) => s + c.balance, 0)),
        contas: contas.map((c) => ({
          id: c.id,
          nome: c.name,
          instituicao: c.institutionName,
          tipo: c.type,
          saldo: c.balance,
          ...(c.excludedFromBalance ? { foraDoSaldo: true } : {}),
        })),
        cartoes: cartoes.map((c) => ({
          id: c.accountId,
          nome: c.name,
          faturaAberta: { mes: c.openBill.month, valor: c.openBill.amount, vencimento: soDia(c.openBill.dueDate) },
          faturaFechada: c.closedBill
            ? { mes: c.closedBill.month, restante: c.closedBill.remaining, vencimento: soDia(c.closedBill.dueDate) }
            : null,
          limiteDisponivel: c.limit?.available ?? null,
          comprometidoTotal: c.committedTotal,
        })),
        mesAtual: {
          mes: mesAtual(),
          receitas: resumo.income,
          despesas: resumo.expense,
          saldo: resumo.balance,
          taxaDePoupanca: resumo.savingsRate,
          despesasFixas: resumo.byKind.fixed.amount,
          despesasVariaveis: resumo.byKind.variable.amount,
          transacoesSemCategoria: resumo.uncategorizedCount,
          maioresCategorias: resumo.byCategory.slice(0, 8).map((c) => ({
            categoria: c.categoryName,
            valor: c.amount,
            percentual: c.percentage,
          })),
        },
        ultimosMeses: resumo.monthly.map((m) => ({
          mes: m.month,
          receitas: m.income,
          despesas: m.expense,
          saldo: arredondar(m.income - m.expense),
        })),
      };
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "listar_contas",
    {
      title: "Listar contas",
      description:
        "Todas as contas conectadas (corrente, poupança, cartão de crédito, investimento) com saldo, " +
        "instituição e data da última sincronização.",
      inputSchema: {},
    },
    (async () => {
      const contas = await listAccounts(scope);
      return contas.map((c) => ({
        id: c.id,
        nome: c.name,
        instituicao: c.institutionName,
        tipo: c.type,
        saldo: c.balance,
        foraDoSaldo: c.excludedFromBalance,
        ...(c.type === "CREDIT"
          ? {
              limite: c.customCreditLimit ?? c.creditLimit,
              limiteDisponivel: c.availableCreditLimit,
              diaDeFechamento: c.creditCardClosingDay,
              diaDeVencimento: c.creditCardDueDay,
            }
          : {}),
        ultimaSincronizacao: c.lastSyncedAt,
      }));
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "listar_categorias",
    {
      title: "Listar categorias",
      description:
        "As categorias do usuário, com o tipo (fixa/variável) e o orçamento mensal, quando houver. " +
        "Categorias de sistema (transferência, pagamento de fatura, sem categoria) vêm marcadas.",
      inputSchema: {},
    },
    (async () => {
      const [categorias, orcamentos] = await Promise.all([
        listCategories(scope.householdId),
        listBudgets(scope),
      ]);
      const limitePorCategoria = new Map(orcamentos.map((o) => [o.categoryId, o.monthlyLimit]));
      return categorias.map((c) => ({
        id: c.id,
        nome: c.name,
        tipoDeGasto: c.kind === "FIXED" ? "fixa" : "variavel",
        ...(c.systemKey ? { sistema: c.systemKey } : {}),
        ...(limitePorCategoria.has(c.id) ? { orcamentoMensal: limitePorCategoria.get(c.id) } : {}),
      }));
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "buscar_transacoes",
    {
      title: "Buscar transações",
      description:
        "Lista transações com filtros. Use 'mes' (por competência) ou 'de'/'ate' (pela data real). " +
        "Categoria e conta aceitam id ou nome. Por padrão deixa de fora os pagamentos de fatura. " +
        "Ordenadas da mais recente para a mais antiga; pagine com 'limite' e 'pular'.",
      inputSchema: {
        mes: MES().optional().describe("Mês de competência, AAAA-MM."),
        de: DIA().optional().describe("Data inicial (inclusive), AAAA-MM-DD. Ignorada se 'mes' for informado."),
        ate: DIA().optional().describe("Data final (inclusive), AAAA-MM-DD."),
        tipo: z.enum(["receita", "despesa"]).optional(),
        categoria: z.string().optional().describe("Id ou nome da categoria."),
        semCategoria: z.boolean().optional().describe("Só as transações ainda sem categoria."),
        conta: z.string().optional().describe("Id ou nome da conta."),
        busca: z.string().optional().describe("Texto na descrição ou na nota."),
        valorMinimo: z.number().min(0).optional(),
        valorMaximo: z.number().min(0).optional(),
        incluirPagamentosDeFatura: z.boolean().optional(),
        pessoa: PESSOA(),
        limite: z.number().int().min(1).max(1000).optional().describe("Padrão 200, máximo 1000."),
        pular: z.number().int().min(0).optional().describe("Quantas pular, para paginar."),
      },
    },
    (async (a) => {
      const limite = a.limite ?? 200;
      const pular = a.pular ?? 0;
      const [categoryId, accountId] = await Promise.all([
        a.semCategoria ? undefined : resolverCategoria(a.categoria),
        resolverConta(a.conta),
      ]);

      const linhas = await listTransactions(scope, {
        month: a.mes,
        startDate: a.mes ? undefined : a.de,
        endDate: a.mes ? undefined : a.ate,
        type: a.tipo === "receita" ? "INCOME" : a.tipo === "despesa" ? "EXPENSE" : undefined,
        categoryId,
        uncategorized: a.semCategoria,
        accountId,
        search: a.busca,
        minAmount: a.valorMinimo,
        maxAmount: a.valorMaximo,
        owner: a.pessoa,
        excludeBillPayments: !a.incluirPagamentosDeFatura,
        // Um a mais que o pedido: e o que diz, sem contar tudo, se ha outra pagina.
        limit: pular + limite + 1,
      });

      const pagina = linhas.slice(pular, pular + limite);
      const somar = (tipo: string) =>
        arredondar(pagina.filter((t) => t.type === tipo).reduce((s, t) => s + t.amount, 0));

      return {
        quantidade: pagina.length,
        temMais: linhas.length > pular + limite,
        somaDespesasNaPagina: somar("EXPENSE"),
        somaReceitasNaPagina: somar("INCOME"),
        transacoes: pagina.map((t) => formatarTransacao(t, nomes)),
      };
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "detalhar_transacao",
    {
      title: "Detalhar transação",
      description:
        "Uma transação pelo id e, se for compra parcelada, todas as parcelas com situação (paga, em aberto, prevista).",
      inputSchema: { id: z.string().min(1) },
    },
    (async ({ id }) => {
      const t = await getTransactionById(scope, id);
      if (!t) throw new ParametroInvalidoError("Transação não encontrada.");
      const parcelas = t.purchaseKey ? await listInstallments(scope, id) : null;
      return {
        transacao: formatarTransacao(t, nomes),
        ...(parcelas && parcelas.installments.length > 0
          ? {
              parcelamento: {
                total: parcelas.total,
                pago: parcelas.paidTotal,
                parcelas: parcelas.installments.map((p) => ({
                  parcela: `${p.installmentIndex}/${p.installmentTotal}`,
                  valor: p.amount,
                  competencia: p.competenceDate.slice(0, 7),
                  vencimento: soDia(p.dueDate),
                  status: p.status,
                  pagaEm: soDia(p.paidAt),
                  ...(p.projected ? { prevista: true } : {}),
                })),
              },
            }
          : {}),
      };
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "resumo_do_periodo",
    {
      title: "Resumo do período",
      description:
        "Receitas, despesas, saldo, taxa de poupança e despesas por categoria (fixas e variáveis) de um mês " +
        "ou período, mais a série mensal de receitas e despesas. São os mesmos números dos relatórios do app.",
      inputSchema: {
        mes: MES().optional().describe("Um mês específico, AAAA-MM. Tem precedência sobre 'periodo'."),
        periodo: z
          .enum(["mes_atual", "3m", "6m", "ano", "tudo"])
          .optional()
          .describe("3m/6m: os últimos meses incluindo o atual; ano: o ano corrente. Padrão: mes_atual."),
        historicoMeses: z
          .number()
          .int()
          .min(1)
          .max(24)
          .optional()
          .describe("Tamanho da série mensal (até 24). Padrão: o próprio período."),
        pessoa: PESSOA(),
      },
    },
    (async (a) => {
      const periodos = { mes_atual: "current", "3m": "3m", "6m": "6m", ano: "year", tudo: "all" } as const;
      const r = await getReportSummary(scope, {
        month: a.mes,
        period: a.periodo ? periodos[a.periodo] : undefined,
        history: a.historicoMeses,
        owner: a.pessoa,
      });
      const categoria = (c: (typeof r.byCategory)[number]) => ({
        categoriaId: c.categoryId,
        categoria: c.categoryName,
        valor: c.amount,
        percentual: c.percentage,
        transacoes: c.transactionCount,
      });
      return {
        inicio: soDia(r.start),
        fimExclusivo: soDia(r.end),
        receitas: r.income,
        despesas: r.expense,
        saldo: r.balance,
        taxaDePoupanca: r.savingsRate,
        transacoes: r.transactionCount,
        transacoesSemCategoria: r.uncategorizedCount,
        despesasFixas: {
          total: r.byKind.fixed.amount,
          percentual: r.byKind.fixed.percentage,
          categorias: r.byKind.fixed.categories.map(categoria),
        },
        despesasVariaveis: {
          total: r.byKind.variable.amount,
          percentual: r.byKind.variable.percentage,
          categorias: r.byKind.variable.categories.map(categoria),
        },
        serieMensal: r.monthly.map((m) => ({
          mes: m.month,
          receitas: m.income,
          despesas: m.expense,
          saldo: arredondar(m.income - m.expense),
        })),
      };
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "evolucao_por_categoria",
    {
      title: "Evolução por categoria",
      description:
        "Despesa (ou receita) de cada categoria mês a mês, com média mensal e variação entre a primeira e a " +
        "segunda metade da janela. Bom para achar o que cresceu.",
      inputSchema: {
        meses: z.number().int().min(2).max(24).optional().describe("Quantos meses. Padrão 6."),
        ate: MES().optional().describe("Último mês da janela, AAAA-MM. Padrão: o mês atual."),
        tipo: z.enum(["despesa", "receita"]).optional().describe("Padrão: despesa."),
        pessoa: PESSOA(),
      },
    },
    ((a) =>
      evolucaoPorCategoria(scope, {
        ate: a.ate ?? mesAtual(),
        meses: a.meses ?? 6,
        owner: a.pessoa,
        tipo: a.tipo === "receita" ? "INCOME" : "EXPENSE",
      })
    )
  );

  // -------------------------------------------------------------------------
  registrar(
    "gastos_por_estabelecimento",
    {
      title: "Gastos por estabelecimento",
      description:
        "Agrupa as despesas por estabelecimento/comerciante (normalizando a descrição do extrato) e ordena pelo " +
        "total: onde o dinheiro está indo, com quantidade de compras e ticket médio. Por competência.",
      inputSchema: {
        mes: MES().optional().describe("Um mês, AAAA-MM."),
        mesInicial: MES().optional().describe("Início da janela, AAAA-MM (com mesFinal)."),
        mesFinal: MES().optional().describe("Fim da janela, inclusive, AAAA-MM."),
        categoria: z.string().optional().describe("Id ou nome da categoria."),
        conta: z.string().optional().describe("Id ou nome da conta."),
        tipo: z.enum(["despesa", "receita"]).optional().describe("Padrão: despesa."),
        top: z.number().int().min(1).max(200).optional().describe("Quantos devolver. Padrão 30."),
        pessoa: PESSOA(),
      },
    },
    (async (a) => {
      const primeiro = a.mes ?? a.mesInicial ?? a.mesFinal ?? mesAtual();
      const ultimo = a.mes ?? a.mesFinal ?? mesAtual();
      if (primeiro > ultimo) throw new ParametroInvalidoError("mesInicial depois de mesFinal.");
      const [categoryId, accountId] = await Promise.all([
        resolverCategoria(a.categoria),
        resolverConta(a.conta),
      ]);
      const r = await gastosPorEstabelecimento(scope, {
        inicio: inicioDoMes(primeiro),
        fim: fimDoMes(ultimo),
        owner: a.pessoa,
        categoryId,
        accountId,
        tipo: a.tipo === "receita" ? "INCOME" : "EXPENSE",
      });
      const top = a.top ?? 30;
      return {
        de: primeiro,
        ate: ultimo,
        total: r.total,
        transacoes: r.quantidade,
        estabelecimentosDistintos: r.estabelecimentos.length,
        estabelecimentos: r.estabelecimentos.slice(0, top),
      };
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "recorrencias_e_assinaturas",
    {
      title: "Recorrências e assinaturas",
      description:
        "Cobranças que se repetem todo mês (assinaturas, mensalidades, contas) e receitas recorrentes (salário), " +
        "detectadas nos últimos 13 meses, com valor médio, última cobrança e próxima prevista.",
      inputSchema: { pessoa: PESSOA() },
    },
    ((a) => recorrencias(scope, a.pessoa))
  );

  // -------------------------------------------------------------------------
  registrar(
    "parcelamentos_em_aberto",
    {
      title: "Parcelamentos em aberto",
      description:
        "Compras parceladas que ainda têm parcelas a pagar: valor da parcela, quantas faltam, valor restante, " +
        "quando termina, e o compromisso mensal somado dos próximos meses.",
      inputSchema: { pessoa: PESSOA() },
    },
    ((a) => parcelamentosEmAberto(scope, a.pessoa))
  );

  // -------------------------------------------------------------------------
  registrar(
    "listar_cartoes",
    {
      title: "Cartões de crédito",
      description:
        "Os cartões de crédito com limite (total, usado, disponível), fatura aberta, fatura fechada a vencer, " +
        "próximas faturas com parcelas já agendadas e o total comprometido.",
      inputSchema: {},
    },
    (async () => {
      const cartoes = await listCards(scope);
      return cartoes.map((c) => formatarCartao(c, nomes, true));
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "fatura_do_cartao",
    {
      title: "Fatura do cartão",
      description:
        "Uma fatura de um cartão com todas as compras dela. Sem 'mes', a fatura aberta. " +
        "O 'mes' de uma fatura é o mês do vencimento.",
      inputSchema: {
        cartao: z.string().min(1).describe("Id ou nome do cartão (veja listar_cartoes)."),
        mes: MES().optional().describe("Mês do vencimento da fatura, AAAA-MM."),
      },
    },
    (async (a) => {
      const accountId = await resolverConta(a.cartao);
      const d = await getCardDetail(scope, accountId!, a.mes);
      return {
        cartao: { id: d.card.accountId, nome: d.card.name, instituicao: d.card.institutionName },
        fatura: formatarFatura(d.bill),
        compras: d.transactions.map((t) => formatarTransacao(t, nomes)),
      };
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "projecao_do_mes",
    {
      title: "Projeção do mês",
      description:
        "Estimativa de receitas e despesas de um mês (padrão: o próximo): recorrências, parcelas já assumidas e " +
        "média das categorias, separando o que já foi lançado do que é estimativa.",
      inputSchema: {
        mes: MES().optional().describe("AAAA-MM. Padrão: o próximo mês."),
        pessoa: PESSOA(),
      },
    },
    (async (a) => {
      const p = await getProjection(scope, a.mes, new Date(), a.pessoa);
      return {
        mes: p.month,
        mesesDeBase: p.baseMonths,
        receitas: formatarLadoDaProjecao(p.income),
        despesasFixas: formatarLadoDaProjecao(p.fixedExpense),
        despesasVariaveis: formatarLadoDaProjecao(p.variableExpense),
        despesaTotal: p.expenseTotal,
        saldo: p.balance,
      };
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "orcamentos",
    {
      title: "Orçamentos",
      description: "Os orçamentos mensais por categoria e quanto já foi gasto de cada um no mês.",
      inputSchema: { mes: MES().optional().describe("AAAA-MM. Padrão: o mês atual.") },
    },
    (async (a) => {
      const orcamentos = await listBudgets(scope, a.mes);
      return {
        mes: a.mes ?? mesAtual(),
        orcamentos: orcamentos.map((o) => ({
          categoria: o.categoryName,
          limite: o.monthlyLimit,
          gasto: o.spent,
          percentual: o.percentage,
          status: o.status,
        })),
      };
    })
  );

  // -------------------------------------------------------------------------
  registrar(
    "metas",
    {
      title: "Metas",
      description:
        "As metas de economia: valor alvo, quanto já foi acumulado (saldo da conta vinculada), prazo e o ritmo " +
        "mensal necessário para chegar lá.",
      inputSchema: {},
    },
    (async () => {
      const metas = await listGoals(scope);
      return metas.map((g) => ({
        nome: g.name,
        alvo: g.targetAmount,
        acumulado: g.currentAmount,
        faltam: g.remainingAmount,
        progresso: g.progress,
        prazo: soDia(g.targetDate),
        porMesNecessario: g.monthlyPaceNeeded,
        conta: g.accountName,
      }));
    })
  );

  // -------------------------------------------------------------------------
  // Mesmo motivo do `registrar`: com os generics do SDK o compilador nao termina.
  const registrarPrompt = server.registerPrompt.bind(server) as unknown as (
    nome: string,
    config: Record<string, unknown>,
    cb: (args: { meses?: string }) => {
      messages: { role: "user"; content: { type: "text"; text: string } }[];
    }
  ) => void;

  registrarPrompt(
    "analise_financeira",
    {
      title: "Análise financeira completa",
      description:
        "Roteiro para uma análise das finanças: para onde o dinheiro vai, onde dá para economizar e quanto sobra para investir.",
      argsSchema: {
        meses: z.string().optional().describe("Quantos meses analisar (padrão 6)."),
      },
    },
    ({ meses }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Faça uma análise completa das minhas finanças usando as ferramentas do Poup, olhando os últimos ${meses || "6"} meses.

1. Comece por visao_geral e resumo_do_periodo para ter receitas, despesas e taxa de poupança.
2. Use evolucao_por_categoria para ver o que cresceu, e gastos_por_estabelecimento para ver onde o dinheiro vai de fato.
3. Levante recorrencias_e_assinaturas (assinaturas esquecidas, reajustes) e parcelamentos_em_aberto (quanto da renda futura já está comprometida).
4. Olhe os cartões (listar_cartoes) e a projeção do próximo mês.
5. Conclua com: os 3 a 5 maiores vazamentos, com valores; metas de corte realistas por categoria; quanto dá para investir por mês com segurança (reserva de emergência antes de investimento de risco); e um plano curto de ação.

Seja específico, com números, e aponte transações concretas quando ajudar.`,
          },
        },
      ],
    })
  );

  return server;
}

import type {
  CategoryDTO,
  ProjectionDTO,
  ProjectionSideDTO,
  ReportCategoryTotalDTO,
  ReportKindTotalDTO,
  ReportSummaryDTO,
} from "@poup/shared";

/** O que a tela de Relatórios desenha — o resumo do período ou a projeção. */
export type RelatorioExibido = Pick<
  ReportSummaryDTO,
  "income" | "expense" | "expenseCount" | "savingsRate" | "byKind"
>;

const arredondar = (v: number) => Math.round(v * 100) / 100;

function porCategoria(
  lado: ProjectionSideDTO,
  kind: ReportKindTotalDTO["kind"],
  total: number,
  categorias: Record<string, CategoryDTO>
): ReportKindTotalDTO {
  const grupos = new Map<string, ReportCategoryTotalDTO>();

  for (const item of lado.groups.flatMap((g) => g.items)) {
    const chave = item.categoryId ?? "__sem__";
    const cat = item.categoryId ? categorias[item.categoryId] : undefined;
    const atual = grupos.get(chave) ?? {
      categoryId: item.categoryId,
      categoryName: cat?.name ?? item.categoryName ?? "Sem categoria",
      categoryIcon: cat?.icon ?? null,
      categoryColorKey: cat?.colorKey ?? null,
      categoryKind: kind,
      amount: 0,
      percentage: 0,
      transactionCount: 0,
    };
    atual.amount += item.amount;
    atual.transactionCount += 1;
    grupos.set(chave, atual);
  }

  const fatia = (v: number) => (total > 0 ? (v / total) * 100 : 0);
  const categories = [...grupos.values()]
    .map((c) => ({ ...c, amount: arredondar(c.amount), percentage: fatia(c.amount) }))
    .sort((a, b) => b.amount - a.amount);

  return {
    kind,
    amount: lado.total,
    percentage: fatia(lado.total),
    transactionCount: categories.reduce((s, c) => s + c.transactionCount, 0),
    categories,
  };
}

/**
 * A projeção no formato do relatório: o mesmo painel de fixas × variáveis e a
 * mesma distribuição por categoria, só que do próximo mês.
 *
 * Por categoria, e não por item: a conta recorrente, a parcela e a média de
 * uma mesma categoria viram uma linha só — é a leitura que o relatório faz do
 * mês que passou, e a projeção é para ser comparada com ela.
 */
export function projecaoComoRelatorio(
  p: ProjectionDTO,
  categorias: Record<string, CategoryDTO>
): RelatorioExibido {
  const fixed = porCategoria(p.fixedExpense, "FIXED", p.expenseTotal, categorias);
  const variable = porCategoria(p.variableExpense, "VARIABLE", p.expenseTotal, categorias);
  const income = p.income.total;

  return {
    income,
    expense: p.expenseTotal,
    expenseCount: fixed.transactionCount + variable.transactionCount,
    // Pontos percentuais, como o relatório: 0 quando não há receita prevista.
    savingsRate: income > 0 ? ((income - p.expenseTotal) / income) * 100 : 0,
    byKind: { fixed, variable },
  };
}

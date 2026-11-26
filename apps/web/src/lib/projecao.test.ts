import { describe, expect, it } from "vitest";
import type { CategoryDTO, ProjectionDTO, ProjectionItemDTO } from "@poup/shared";
import { projecaoComoRelatorio } from "./projecao";

const item = (o: Partial<ProjectionItemDTO>): ProjectionItemDTO => ({
  key: Math.random().toString(),
  label: "x",
  categoryId: null,
  categoryName: null,
  amount: 0,
  postedAmount: 0,
  estimatedAmount: 0,
  note: null,
  ...o,
});

const cat = (id: string, name: string): CategoryDTO => ({
  id,
  name,
  icon: "car",
  colorKey: "cat-3",
  kind: "FIXED",
  systemKey: null,
});

describe("projecaoComoRelatorio", () => {
  const p: ProjectionDTO = {
    month: "2026-12",
    baseMonths: ["2026-08", "2026-09", "2026-10"],
    income: { total: 2000, postedTotal: 0, groups: [] },
    fixedExpense: {
      total: 1300,
      postedTotal: 0,
      groups: [
        { kind: "RECURRING", total: 1000, items: [item({ categoryId: "carro", categoryName: "Carro", amount: 1000 })] },
        { kind: "AVERAGE", total: 300, items: [item({ categoryId: "carro", categoryName: "Carro", amount: 300 })] },
      ],
    },
    variableExpense: {
      total: 200,
      postedTotal: 0,
      groups: [
        {
          kind: "AVERAGE",
          total: 200,
          items: [item({ categoryId: "comb", categoryName: "Combustível", amount: 150 }), item({ amount: 50 })],
        },
      ],
    },
    expenseTotal: 1500,
    balance: 500,
  };

  const r = projecaoComoRelatorio(p, { carro: cat("carro", "Carro") });

  it("junta a recorrencia e a media da mesma categoria numa linha so", () => {
    expect(r.byKind.fixed.categories).toEqual([
      expect.objectContaining({ categoryId: "carro", amount: 1300, transactionCount: 2, categoryIcon: "car" }),
    ]);
    expect(r.byKind.fixed.percentage).toBeCloseTo(86.67, 1);
  });

  it("as variaveis por categoria, da maior para a menor, com a sem categoria", () => {
    expect(r.byKind.variable.categories.map((c) => [c.categoryName, c.amount])).toEqual([
      ["Combustível", 150],
      ["Sem categoria", 50],
    ]);
  });

  it("os totais e a taxa de economia prevista", () => {
    expect(r).toMatchObject({ income: 2000, expense: 1500, expenseCount: 4 });
    expect(r.savingsRate).toBe(25);
  });
});

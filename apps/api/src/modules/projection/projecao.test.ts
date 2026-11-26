import { describe, expect, it } from "vitest";
import { mesesDeBase, montarProjecao, proximoMes, type LinhaDaProjecao } from "./projecao";

const agora = new Date("2026-11-26T12:00:00Z");
let seq = 0;

function linha(
  data: string,
  valor: number,
  over: Partial<LinhaDaProjecao> & { competencia?: string } = {}
): LinhaDaProjecao {
  const { competencia, ...resto } = over;
  return {
    id: `tx-${++seq}`,
    accountId: "conta",
    userId: "ana",
    type: "EXPENSE",
    description: "MERCADO",
    amount: valor,
    date: new Date(`${data}T12:00:00Z`),
    competence: new Date(`${competencia ?? data}T12:00:00Z`),
    categoryId: "mercado",
    categoryName: "Mercado",
    categoryKind: "FIXED",
    isRecurring: false,
    installmentIndex: null,
    installmentTotal: null,
    ...resto,
  };
}

const grupo = (lado: { groups: { kind: string }[] }, kind: string) =>
  lado.groups.find((g) => g.kind === kind) as any;

describe("meses", () => {
  it("o proximo mes e os tres fechados antes do atual", () => {
    expect(proximoMes(agora)).toBe("2026-12");
    expect(proximoMes(new Date("2026-12-15T12:00:00Z"))).toBe("2027-01");
    expect(mesesDeBase(agora)).toEqual(["2026-08", "2026-09", "2026-10"]);
  });
});

describe("montarProjecao", () => {
  it("assinatura nao lancada entra pela media; o gasto variavel pela media de 3 meses", () => {
    const netflix = (d: string) =>
      linha(d, 55.9, { description: "NETFLIX.COM", categoryId: "assin", categoryName: "Assinaturas" });
    const p = montarProjecao({
      linhas: [
        netflix("2026-08-12"),
        netflix("2026-09-12"),
        netflix("2026-10-12"),
        netflix("2026-11-12"),
        linha("2026-08-03", 300),
        linha("2026-09-03", 600),
        linha("2026-10-03", 900),
      ],
      parcelasPrevistas: [],
      mes: "2026-12",
      agora,
    });

    expect(p.baseMonths).toEqual(["2026-08", "2026-09", "2026-10"]);
    const rec = grupo(p.fixedExpense, "RECURRING");
    expect(rec.items).toHaveLength(1);
    expect(rec.items[0]).toMatchObject({ label: "NETFLIX.COM", amount: 55.9, postedAmount: 0, note: "todo dia 12" });

    const varia = grupo(p.fixedExpense, "AVERAGE");
    expect(varia.items).toEqual([
      expect.objectContaining({ categoryName: "Mercado", amount: 600, estimatedAmount: 600, postedAmount: 0 }),
    ]);
    expect(p.fixedExpense.total).toBe(655.9);
    expect(p.balance).toBe(-655.9);
  });

  it("assinatura de cartao comprada em novembro nao conta como lancada em dezembro", () => {
    // Compra no dia 6, depois do fechamento: cai na fatura de dezembro, mas
    // conta em novembro. Para dezembro, e a recorrencia que estima a proxima.
    const google = (d: string) => linha(d, 23.99, { description: "GOOGLE ONE", accountId: "cartao" });
    const p = montarProjecao({
      linhas: [google("2026-08-06"), google("2026-09-06"), google("2026-10-06"), google("2026-11-06")],
      parcelasPrevistas: [],
      mes: "2026-12",
      agora,
    });
    const [item] = grupo(p.fixedExpense, "RECURRING").items;
    expect(item).toMatchObject({ amount: 23.99, postedAmount: 0, note: "todo dia 6" });
    expect(p.fixedExpense.postedTotal).toBe(0);
  });

  it("o variavel ja lancado acima da media vale o lancado", () => {
    const p = montarProjecao({
      linhas: [linha("2026-10-03", 100), linha("2026-11-20", 250, { competencia: "2026-12-01" })],
      parcelasPrevistas: [],
      mes: "2026-12",
      agora,
    });
    // So outubro tem dado: a media e sobre um mes, nao sobre tres.
    const [item] = grupo(p.fixedExpense, "AVERAGE").items;
    expect(item).toMatchObject({ amount: 250, estimatedAmount: 100, postedAmount: 250 });
  });

  it("parcelas lancadas e previstas entram no grupo proprio e saem da media", () => {
    const parcela = (d: string, i: number, comp: string) =>
      linha(d, 200, {
        description: "LOJA X",
        installmentIndex: i,
        installmentTotal: 3,
        competencia: comp,
      });
    const p = montarProjecao({
      linhas: [parcela("2026-09-20", 1, "2026-10-01"), parcela("2026-09-20", 2, "2026-11-01")],
      parcelasPrevistas: [{ description: "LOJA X", amount: 200, installmentIndex: 3, installmentTotal: 3 }],
      mes: "2026-12",
      agora,
    });
    const parc = grupo(p.fixedExpense, "INSTALLMENTS");
    expect(parc.items).toEqual([
      expect.objectContaining({ label: "LOJA X", amount: 200, postedAmount: 0, note: "parcela 3/3 · prevista" }),
    ]);
    expect(grupo(p.fixedExpense, "AVERAGE")).toBeUndefined();
  });

  it("salario recorrente vira receita fixa", () => {
    const salario = (d: string, v: number) =>
      linha(d, v, { type: "INCOME", description: "SALARIO EMPRESA", categoryId: "sal", categoryName: "Salário" });
    const p = montarProjecao({
      linhas: [salario("2026-08-05", 5000), salario("2026-09-05", 5000), salario("2026-10-05", 5200), salario("2026-11-05", 5200)],
      parcelasPrevistas: [],
      mes: "2026-12",
      agora,
    });
    const rec = grupo(p.income, "RECURRING");
    expect(rec.items[0]).toMatchObject({ label: "SALARIO EMPRESA", note: "todo dia 5" });
    // Media das tres ultimas.
    expect(rec.items[0].amount).toBe(5133.33);
    expect(grupo(p.income, "AVERAGE")).toBeUndefined();
    expect(p.balance).toBe(5133.33);
  });

  it("despesa de categoria variavel vai para as variaveis; a parcela dela fica nas fixas", () => {
    const variavel = { categoryId: "comb", categoryName: "Combustível", categoryKind: "VARIABLE" as const };
    const p = montarProjecao({
      linhas: [
        linha("2026-10-03", 380, variavel),
        linha("2026-10-04", 1000, { ...variavel, type: "INCOME", description: "VENDA" }),
        linha("2026-11-20", 100, {
          ...variavel,
          description: "PNEU",
          installmentIndex: 2,
          installmentTotal: 2,
          competencia: "2026-12-01",
        }),
      ],
      parcelasPrevistas: [],
      mes: "2026-12",
      agora,
    });
    expect(grupo(p.fixedExpense, "AVERAGE")).toBeUndefined();
    expect(grupo(p.fixedExpense, "INSTALLMENTS").total).toBe(100);
    expect(p.variableExpense.groups.map((g) => g.kind)).toEqual(["AVERAGE"]);
    expect(p.variableExpense.total).toBe(380);
    expect(p.expenseTotal).toBe(480);
    expect(grupo(p.income, "AVERAGE").total).toBe(1000);
    expect(p.balance).toBe(520);
  });

  it("variavel vai so pela media dos mesmos meses de base, sem recorrencia", () => {
    // Um gasto igual todo mes, numa categoria variavel: nas fixas viraria
    // recorrencia; aqui entra pela media, junto com o resto da categoria.
    const mercado = (d: string, v: number, desc = "MERCADO X") =>
      linha(d, v, { description: desc, categoryKind: "VARIABLE" });
    const p = montarProjecao({
      linhas: [
        mercado("2026-08-10", 200),
        mercado("2026-09-10", 200),
        mercado("2026-10-10", 200),
        mercado("2026-11-10", 200),
        mercado("2026-09-20", 300, "PADARIA"),
        // Fora da base (julho): nao entra na media.
        mercado("2026-07-10", 5000, "TV"),
      ],
      parcelasPrevistas: [],
      mes: "2026-12",
      agora,
    });
    expect(p.variableExpense.groups).toHaveLength(1);
    const [item] = grupo(p.variableExpense, "AVERAGE").items;
    // (200 + 500 + 200) / 3
    expect(item).toMatchObject({ categoryName: "Mercado", amount: 300, postedAmount: 0 });
    expect(p.fixedExpense.groups).toEqual([]);
  });

  it("parcela prevista herda a categoria das parcelas lancadas da mesma compra", () => {
    const p = montarProjecao({
      linhas: [
        linha("2026-09-18", 200, {
          description: "OFICINA",
          categoryId: "mec",
          categoryName: "Mecânico",
          categoryKind: "VARIABLE",
          installmentIndex: 1,
          installmentTotal: 4,
        }),
      ],
      parcelasPrevistas: [{ description: "OFICINA", amount: 200, installmentIndex: 4, installmentTotal: 4 }],
      mes: "2026-12",
      agora,
    });
    const [item] = grupo(p.fixedExpense, "INSTALLMENTS").items;
    expect(item).toMatchObject({ categoryId: "mec", categoryName: "Mecânico", postedAmount: 0 });
  });

  it("sem historico nenhum, a projecao fica vazia", () => {
    const p = montarProjecao({ linhas: [], parcelasPrevistas: [], mes: "2026-12", agora });
    expect(p.income.groups).toEqual([]);
    expect(p.fixedExpense.groups).toEqual([]);
    expect(p.variableExpense.groups).toEqual([]);
    expect(p.balance).toBe(0);
  });
});

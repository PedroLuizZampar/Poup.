import { describe, expect, it } from "vitest";
import {
  montarCartao,
  prepararCartao,
  situacaoNaFatura,
  type ContaDoCartao,
  type LinhaDoCartao,
} from "./montagem";

// Fecha dia 3, vence dia 10. Hoje: 25/11/2026 — a fatura de novembro fechou em
// 3/11 e venceu em 10/11; a de dezembro esta aberta e fecha em 3/12.
const hoje = new Date("2026-11-25T15:00:00Z");

const conta: ContaDoCartao = {
  id: "cartao-1",
  userId: "ana",
  name: "Nubank",
  institutionName: "Nubank",
  institutionImageUrl: null,
  customImageUrl: null,
  dueDay: 10,
  closingDay: 3,
  creditLimit: 5000,
  availableCreditLimit: 3000,
  customCreditLimit: null,
  minimumPayment: null,
  balance: 1200,
  lastSyncedAt: null,
};

const compra = (data: string, valor: number, billMonth: string | null = null): LinhaDoCartao => ({
  type: "EXPENSE",
  amount: valor,
  date: new Date(`${data}T12:00:00Z`),
  billMonth,
});

describe("montarCartao", () => {
  it("a fatura aberta e a que fecha depois de hoje", () => {
    const cartao = montarCartao({ conta, linhas: [], faturas: [], hoje });
    expect(cartao.openBill.month).toBe("2026-12");
    expect(cartao.openBill.status).toBe("OPEN");
    expect(cartao.openBill.closingDate.slice(0, 10)).toBe("2026-12-03");
    expect(cartao.openBill.dueDate.slice(0, 10)).toBe("2026-12-10");
  });

  it("soma as compras da fatura aberta e abate o estorno", () => {
    const cartao = montarCartao({
      conta,
      linhas: [
        compra("2026-11-10", 100, "2026-12"),
        compra("2026-11-20", 50.5, "2026-12"),
        { type: "INCOME", amount: 20, date: new Date("2026-11-21T00:00:00Z"), billMonth: "2026-12" },
        compra("2026-10-20", 999, "2026-11"),
      ],
      faturas: [],
      hoje,
    });
    expect(cartao.openBill.amount).toBe(130.5);
    expect(cartao.openBill.transactionCount).toBe(3);
  });

  it("linha sem billMonth cai pela data e pelo calendario", () => {
    const cartao = montarCartao({
      conta,
      linhas: [compra("2026-11-25", 80), compra("2026-12-05", 40)],
      faturas: [],
      hoje,
    });
    expect(cartao.openBill.amount).toBe(80);
    expect(cartao.upcoming.map((f) => [f.month, f.amount])).toEqual([["2027-01", 40]]);
  });

  it("parcelas futuras viram faturas futuras e entram no comprometido", () => {
    const cartao = montarCartao({
      conta,
      linhas: [compra("2026-11-10", 100, "2026-12"), compra("2026-11-10", 100, "2027-01"), compra("2026-11-10", 100, "2027-02")],
      faturas: [],
      hoje,
    });
    expect(cartao.upcoming.map((f) => f.month)).toEqual(["2027-01", "2027-02"]);
    expect(cartao.upcoming.every((f) => f.status === "FUTURE")).toBe(true);
    expect(cartao.committedTotal).toBe(300);
  });

  it("entre o fechamento e o vencimento, a fatura anterior aparece como fechada", () => {
    // 5/12: a de dezembro fechou em 3/12 e vence em 10/12.
    const cartao = montarCartao({
      conta,
      linhas: [compra("2026-11-20", 300, "2026-12")],
      faturas: [],
      hoje: new Date("2026-12-05T12:00:00Z"),
    });
    expect(cartao.openBill.month).toBe("2027-01");
    expect(cartao.closedBill).toMatchObject({ month: "2026-12", status: "CLOSED", amount: 300 });
  });

  it("fechada com o total do banco usa o total do banco", () => {
    const cartao = montarCartao({
      conta,
      linhas: [compra("2026-11-20", 300, "2026-12")],
      faturas: [
        {
          dueDate: new Date("2026-12-10T00:00:00Z"),
          closingDate: new Date("2026-12-03T00:00:00Z"),
          totalAmount: 312.4,
          paidAt: null,
          paidAmount: null,
        },
      ],
      hoje: new Date("2026-12-05T12:00:00Z"),
    });
    expect(cartao.closedBill).toMatchObject({ amount: 312.4, amountSource: "INSTITUTION" });
  });

  it("fatura paga nao aparece como fechada", () => {
    const cartao = montarCartao({
      conta,
      linhas: [],
      faturas: [
        {
          dueDate: new Date("2026-12-10T00:00:00Z"),
          closingDate: new Date("2026-12-03T00:00:00Z"),
          totalAmount: 312.4,
          paidAt: new Date("2026-12-04T00:00:00Z"),
          paidAmount: 312.4,
        },
      ],
      hoje: new Date("2026-12-05T12:00:00Z"),
    });
    expect(cartao.closedBill).toBeNull();
  });

  it("o limite vem da instituicao", () => {
    const cartao = montarCartao({ conta, linhas: [], faturas: [], hoje });
    expect(cartao.limit).toMatchObject({ total: 5000, used: 2000, available: 3000, percentage: 40 });
  });

  it("sem limite informado nem digitado, nao ha limite", () => {
    const cartao = montarCartao({
      conta: { ...conta, creditLimit: null, availableCreditLimit: null },
      linhas: [],
      faturas: [],
      hoje,
    });
    expect(cartao.limit).toBeNull();
  });

  it("sem fechamento informado, estima uma semana antes do vencimento", () => {
    const cartao = montarCartao({ conta: { ...conta, closingDay: null }, linhas: [], faturas: [], hoje });
    expect(cartao.closingDay).toBe(3);
    expect(cartao.closingDayEstimated).toBe(true);
  });
});

/**
 * O cartao do Inter como esta no banco de teste em 26/11/2026. O conector nao
 * manda `creditData`, so manda a parcela quando ela e lancada, e o
 * `billForecastDate` dele discorda da fatura a que a linha foi vinculada. O
 * app do banco mostrava R$ 333,99 de limite comprometido.
 */
describe("montarCartao: Inter real", () => {
  const hojeInter = new Date("2026-11-26T12:00:00Z");
  const inter: ContaDoCartao = {
    ...conta,
    dueDay: 10, // padrao: o Inter nao informa
    closingDay: null,
    creditLimit: null,
    availableCreditLimit: null,
    customCreditLimit: 1000,
    balance: 333.99,
  };
  const faturas = [
    { pluggyBillId: "out", dueDate: new Date("2026-10-12T00:00:00Z"), closingDate: new Date("2026-10-05T00:00:00Z"), totalAmount: 0, paidAt: null, paidAmount: null },
    { pluggyBillId: "nov", dueDate: new Date("2026-11-12T00:00:00Z"), closingDate: new Date("2026-11-05T00:00:00Z"), totalAmount: 333.99, paidAt: new Date("2026-11-07T00:00:00Z"), paidAmount: 333.99 },
  ];
  const l = (data: string, valor: number, bm: string, bill: string | null, extra: Partial<LinhaDoCartao> = {}): LinhaDoCartao => ({
    type: "EXPENSE", amount: valor, date: new Date(`${data}T12:00:00Z`), billMonth: bm, pluggyBillId: bill, ...extra,
  });
  const parcela = (i: number) => ({
    purchaseKey: "carro",
    purchaseDate: new Date("2026-09-18T18:56:00Z"),
    installmentIndex: i,
    installmentTotal: 3,
    description: "OFICINA",
  });
  const linhas: LinhaDoCartao[] = [
    l("2026-09-05", 23.99, "2026-09", "out"),
    l("2026-09-18", 200, "2026-10", "out", parcela(1)),
    l("2026-10-04", 23.99, "2026-10", "nov"),
    l("2026-10-12", 110, "2026-10", "nov"),
    l("2026-10-18", 200, "2026-11", "nov", parcela(2)),
    l("2026-11-06", 23.99, "2026-12", null),
    l("2026-11-12", 110, "2026-12", null),
  ];
  const pagamentos = [
    { date: new Date("2026-10-03T12:00:00Z"), amount: 223.99 },
    { date: new Date("2026-11-07T12:00:00Z"), amount: 333.99 },
  ];

  const montado = () => prepararCartao({ conta: inter, linhas, faturas, pagamentos, hoje: hojeInter });

  it("o calendario vem das faturas do banco: fecha dia 5, vence dia 12", () => {
    const { card } = montado();
    expect([card.closingDay, card.dueDay, card.closingDayEstimated]).toEqual([5, 12, false]);
  });

  it("a fatura aberta inclui a parcela 3/3 que o conector ainda nao mandou", () => {
    const { card } = montado();
    expect(card.openBill.month).toBe("2026-12");
    expect(card.openBill.amount).toBe(333.99);
    // Cai na fatura de dezembro, mas conta em novembro: compra de setembro, 3/3.
    expect(card.openBill.projectedInstallments).toMatchObject([
      { installmentIndex: 3, amount: 200, month: "2026-12", competenceMonth: "2026-11" },
    ]);
  });

  it("o limite usado e o saldo do banco", () => {
    expect(montado().card.limit).toMatchObject({ total: 1000, used: 333.99, available: 666.01, usageSource: "BALANCE" });
  });

  it("a linha vinculada a uma fatura conta na fatura dela, e nao na previsao do conector", () => {
    const { fatura } = montado();
    expect(fatura("2026-10").amount).toBe(223.99);
    expect(fatura("2026-11").amount).toBe(333.99);
  });

  it("as duas faturas passadas aparecem pagas — com ou sem paidAt da Pluggy", () => {
    const { fatura } = montado();
    expect(fatura("2026-10")).toMatchObject({ status: "PAID", paidAmount: 223.99 });
    expect(fatura("2026-11")).toMatchObject({ status: "PAID", paidAmount: 333.99 });
  });
});

describe("montarCartao: em que fatura o pagamento aparece", () => {
  it("cada pagamento fica na fatura que quitou, e nao na do dia em que caiu", () => {
    const conta2: ContaDoCartao = { ...conta, closingDay: 5, dueDay: 12 };
    const { mesDoPagamento } = prepararCartao({
      conta: conta2,
      linhas: [
        { type: "EXPENSE", amount: 223.99, date: new Date("2026-09-18T12:00:00Z"), billMonth: "2026-10" },
        { type: "EXPENSE", amount: 333.99, date: new Date("2026-10-18T12:00:00Z"), billMonth: "2026-11" },
      ],
      faturas: [],
      pagamentos: [
        // Adiantado, antes do fechamento de 05/10.
        { id: "pg-out", date: new Date("2026-10-03T12:00:00Z"), amount: 223.99 },
        // Depois do fechamento de 05/11: cai no periodo de dezembro, quita novembro.
        { id: "pg-nov", date: new Date("2026-11-07T12:00:00Z"), amount: 333.99 },
      ],
      hoje: new Date("2026-11-26T12:00:00Z"),
    });
    expect(mesDoPagamento.get("pg-out")).toBe("2026-10");
    expect(mesDoPagamento.get("pg-nov")).toBe("2026-11");
  });
});

describe("situacaoNaFatura", () => {
  const venc = "2026-11-12T00:00:00.000Z";

  it("parcela de fatura quitada pela montagem e paga, mesmo sem paidAt do banco", () => {
    expect(situacaoNaFatura({ status: "PAID", dueDate: venc, paidAt: "2026-11-07T03:00:00.000Z" })).toEqual({
      status: "PAID",
      dueDate: venc,
      paidAt: "2026-11-07T03:00:00.000Z",
    });
  });

  it("fatura vencida sem pagamento deixa a parcela vencida", () => {
    expect(situacaoNaFatura({ status: "PAST", dueDate: venc, paidAt: null }).status).toBe("OVERDUE");
  });

  it("aberta ou fechada a vencer e em aberto; futura e prevista", () => {
    expect(situacaoNaFatura({ status: "OPEN", dueDate: venc, paidAt: null }).status).toBe("OPEN");
    expect(situacaoNaFatura({ status: "CLOSED", dueDate: venc, paidAt: null }).status).toBe("OPEN");
    expect(situacaoNaFatura({ status: "FUTURE", dueDate: venc, paidAt: null }).status).toBe("FORECAST");
  });
});

describe("Inter real: as parcelas da compra em 3x pelas faturas montadas", () => {
  // O caso do print: a 1/3 aparecia "venceu 13/10" (vencimento pelo dia 10 da
  // conta, sem o pagamento de 03/10), e a 3/3 nem aparecia.
  const hojeInter = new Date("2026-11-26T12:00:00Z");
  const inter: ContaDoCartao = { ...conta, dueDay: 10, closingDay: null, creditLimit: null, availableCreditLimit: null };
  const faturas = [
    { pluggyBillId: "out", dueDate: new Date("2026-10-12T00:00:00Z"), closingDate: new Date("2026-10-05T00:00:00Z"), totalAmount: 0, paidAt: null, paidAmount: null },
    { pluggyBillId: "nov", dueDate: new Date("2026-11-12T00:00:00Z"), closingDate: new Date("2026-11-05T00:00:00Z"), totalAmount: 333.99, paidAt: new Date("2026-11-07T00:00:00Z"), paidAmount: 333.99 },
  ];
  const compra = new Date("2026-09-18T18:56:00Z");
  const parcela = (i: number, data: string, bm: string, bill: string): LinhaDoCartao => ({
    type: "EXPENSE", amount: 200, date: new Date(`${data}T12:00:00Z`), billMonth: bm, pluggyBillId: bill,
    purchaseKey: "carro", purchaseDate: compra, installmentIndex: i, installmentTotal: 3, description: "OFICINA",
  });
  const linhas = [
    { type: "EXPENSE" as const, amount: 23.99, date: new Date("2026-09-05T12:00:00Z"), billMonth: "2026-09", pluggyBillId: "out" },
    parcela(1, "2026-09-18", "2026-10", "out"),
    parcela(2, "2026-10-18", "2026-11", "nov"),
  ];
  const p = prepararCartao({
    conta: inter,
    linhas,
    faturas,
    pagamentos: [
      { date: new Date("2026-10-03T12:00:00Z"), amount: 223.99 },
      { date: new Date("2026-11-07T12:00:00Z"), amount: 333.99 },
    ],
    hoje: hojeInter,
  });

  it("a 1/3 e paga pelo credito de 03/10, e o vencimento e o do dia 12", () => {
    const s = situacaoNaFatura(p.fatura("2026-10"));
    expect(s.status).toBe("PAID");
    expect(s.paidAt?.slice(0, 10)).toBe("2026-10-03");
    // 12/10 e feriado: o vencimento anda para o dia util seguinte.
    expect(s.dueDate.slice(0, 10)).toBe("2026-10-13");
    expect(situacaoNaFatura(p.fatura("2026-11")).dueDate.slice(0, 10)).toBe("2026-11-12");
  });
});

/**
 * O pagamento adiantado, como a Pluggy o mandou em 28/11/2026: a fatura de
 * dezembro (fecha 05/12) paga em 26/11, com a 3/3 de R$ 200 ainda so prevista.
 */
describe("fatura aberta paga antes de fechar", () => {
  const hojeInter = new Date("2026-11-28T18:00:00Z");
  const inter: ContaDoCartao = { ...conta, dueDay: 12, closingDay: 5, creditLimit: 1400, availableCreditLimit: 1400 };
  const nov = {
    pluggyBillId: "nov",
    dueDate: new Date("2026-11-12T00:00:00Z"),
    closingDate: new Date("2026-11-05T00:00:00Z"),
    totalAmount: 333.99,
    paidAt: new Date("2026-11-07T00:00:00Z") as Date | null,
    paidAmount: 333.99 as number | null,
  };
  const linhas: LinhaDoCartao[] = [
    {
      type: "EXPENSE", amount: 200, date: new Date("2026-10-18T03:00:00Z"), billMonth: "2026-11", pluggyBillId: "nov",
      purchaseKey: "carro", purchaseDate: new Date("2026-09-18T18:56:00Z"), installmentIndex: 2, installmentTotal: 3, description: "OFICINA",
    },
    { type: "EXPENSE", amount: 133.99, date: new Date("2026-10-12T00:20:00Z"), billMonth: "2026-10", pluggyBillId: "nov" },
    { type: "EXPENSE", amount: 23.99, date: new Date("2026-11-06T10:54:00Z"), billMonth: "2026-12" },
    { type: "EXPENSE", amount: 110, date: new Date("2026-11-12T12:21:00Z"), billMonth: "2026-12" },
  ];
  const nova = (amount: number): LinhaDoCartao => ({
    type: "EXPENSE", amount, date: new Date("2026-11-27T12:00:00Z"), billMonth: "2026-12",
  });
  const pgNov = { id: "pg-nov", date: new Date("2026-11-07T03:00:00Z"), amount: 333.99 };
  const pgDez = { id: "pg-dez", date: new Date("2026-11-26T03:00:00Z"), amount: 333.99 };

  it("fica paga, sai do comprometido e guarda o pagamento", () => {
    const { card, mesDoPagamento } = prepararCartao({ conta: inter, linhas, faturas: [nov], pagamentos: [pgNov, pgDez], hoje: hojeInter });
    expect(card.openBill).toMatchObject({ month: "2026-12", status: "PAID", amount: 333.99, paidAmount: 333.99, remaining: 0 });
    expect(card.openBill.paidAt?.slice(0, 10)).toBe("2026-11-26");
    expect(card.committedTotal).toBe(0);
    expect(mesDoPagamento.get("pg-nov")).toBe("2026-11");
    expect(mesDoPagamento.get("pg-dez")).toBe("2026-12");
  });

  it("sem o pagamento, segue aberta e inteira", () => {
    const { card } = prepararCartao({ conta: inter, linhas, faturas: [nov], pagamentos: [pgNov], hoje: hojeInter });
    expect(card.openBill).toMatchObject({ status: "OPEN", paidAmount: null, remaining: 333.99 });
  });

  it("compra nova depois do pagamento reabre so a diferenca", () => {
    const { card } = prepararCartao({ conta: inter, linhas: [...linhas, nova(50)], faturas: [nov], pagamentos: [pgNov, pgDez], hoje: hojeInter });
    expect(card.openBill).toMatchObject({ status: "OPEN", amount: 383.99, paidAt: null, paidAmount: 333.99, remaining: 50 });
    expect(card.committedTotal).toBe(50);
  });

  it("ao fechar, o total do banco ja vem sem o adiantado, e a diferenca continua a pagar", () => {
    const dez = { pluggyBillId: "dez", dueDate: new Date("2026-12-12T00:00:00Z"), closingDate: new Date("2026-12-05T00:00:00Z"), totalAmount: 50, paidAt: null, paidAmount: null };
    const montar = (pagamentos: typeof pgNov[]) =>
      prepararCartao({
        // 133,99 + 200 da 3/3 (agora lancada) + 50 = 383,99; menos 333,99 adiantados = 50.
        conta: inter, linhas: [...linhas, nova(250)], faturas: [nov, dez], pagamentos, hoje: new Date("2026-12-08T12:00:00Z"),
      });
    expect(montar([pgNov, pgDez]).card.closedBill).toMatchObject({ status: "CLOSED", amount: 50, remaining: 50 });
    const resto = { id: "pg-resto", date: new Date("2026-12-07T12:00:00Z"), amount: 50 };
    expect(montar([pgNov, pgDez, resto]).fatura("2026-12").status).toBe("PAID");
  });

  it("pagamento atrasado quita a fatura vencida, e nao adianta a aberta", () => {
    const semPagamento = { ...nov, paidAt: null, paidAmount: null };
    const { card, fatura } = prepararCartao({ conta: inter, linhas, faturas: [semPagamento], pagamentos: [pgDez], hoje: hojeInter });
    expect(fatura("2026-11").status).toBe("PAID");
    expect(card.openBill.status).toBe("OPEN");
  });
});

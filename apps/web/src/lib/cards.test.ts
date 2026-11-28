import { describe, expect, it } from "vitest";
import type { CreditBillDTO, CreditCardDTO } from "@poup/shared";
import { calendarioDaFatura, diasAte, prazo, proximasFaturas, statusDoLimite } from "./cards";

const agora = new Date(2026, 10, 25, 22, 30); // 25/11/2026, 22h30 local

const fatura = (over: Partial<CreditBillDTO>): CreditBillDTO => ({
  month: "2026-12",
  closingDate: "2026-12-03T00:00:00.000Z",
  dueDate: "2026-12-10T00:00:00.000Z",
  amount: 100,
  amountSource: "TRANSACTIONS",
  status: "OPEN",
  paidAt: null,
  paidAmount: null,
  remaining: over.amount ?? 100,
  transactionCount: 1,
  projectedInstallments: [],
  ...over,
});

describe("cards", () => {
  it("conta dias por calendario, sem a hora atrapalhar", () => {
    expect(diasAte("2026-11-26T00:00:00.000Z", agora)).toBe(1);
    expect(diasAte("2026-11-25T00:00:00.000Z", agora)).toBe(0);
  });

  it("escreve o prazo como gente", () => {
    expect(prazo("2026-11-25T00:00:00.000Z", agora)).toBe("hoje");
    expect(prazo("2026-11-26T00:00:00.000Z", agora)).toBe("amanhã");
    expect(prazo("2026-12-03T00:00:00.000Z", agora)).toBe("em 8 dias");
    expect(prazo("2026-11-23T00:00:00.000Z", agora)).toBe("há 2 dias");
  });

  it("frase da fatura aberta", () => {
    expect(calendarioDaFatura(fatura({}), agora)).toBe("Fecha em 8 dias (03/12) · vence 10/12");
  });

  it("fatura aberta ja paga diz quando foi paga e quando fecha", () => {
    const paga = fatura({ status: "PAID", paidAt: "2026-11-24T03:00:00.000Z", remaining: 0 });
    expect(calendarioDaFatura(paga, agora)).toBe("Paga em 24/11 · fecha 03/12");
    expect(calendarioDaFatura(paga, new Date(2026, 11, 5))).toBe("Paga em 24/11");
  });

  it("frase da fatura fechada", () => {
    expect(calendarioDaFatura(fatura({ status: "CLOSED" }), new Date(2026, 11, 5))).toBe(
      "Fechou 03/12 · vence em 5 dias (10/12)"
    );
  });

  it("cor do limite", () => {
    expect(statusDoLimite({ percentage: 40 })).toBe("ok");
    expect(statusDoLimite({ percentage: 80 })).toBe("warning");
    expect(statusDoLimite({ percentage: 100 })).toBe("exceeded");
  });
});

describe("proximasFaturas", () => {
  const cartao = (id: string, over: Partial<CreditCardDTO>): CreditCardDTO =>
    ({
      accountId: id,
      name: id,
      openBill: fatura({ month: "2026-12", amount: 300 }),
      closedBill: null,
      upcoming: [],
      ...over,
    }) as CreditCardDTO;

  it("soma por mes entre cartoes, em ordem, e pula fatura zerada", () => {
    const r = proximasFaturas([
      cartao("inter", {
        closedBill: fatura({ month: "2026-11", amount: 120, status: "CLOSED" }),
        upcoming: [fatura({ month: "2027-01", amount: 50, status: "FUTURE" })],
      }),
      cartao("nubank", {
        openBill: fatura({ month: "2026-12", amount: 80.1 }),
        upcoming: [fatura({ month: "2027-02", amount: 0, status: "FUTURE" })],
      }),
    ]);
    expect(r).toEqual([
      { month: "2026-11", amount: 120, status: "CLOSED", accountId: "inter", isOpen: false },
      { month: "2026-12", amount: 380.1, status: "OPEN", accountId: null, isOpen: false },
      { month: "2027-01", amount: 50, status: "FUTURE", accountId: "inter", isOpen: false },
    ]);
  });

  it("o mes da fatura aberta de um cartao so abre sem parametro", () => {
    const [r] = proximasFaturas([cartao("inter", {})]);
    expect(r).toMatchObject({ accountId: "inter", isOpen: true });
  });

  it("fatura ja paga fica de fora, e a paga em parte entra pelo que falta", () => {
    const paga = cartao("a", { openBill: fatura({ amount: 300, status: "PAID", remaining: 0 }) });
    expect(proximasFaturas([paga])).toEqual([]);
    const parcial = cartao("b", { openBill: fatura({ amount: 300, paidAmount: 250, remaining: 50 }) });
    expect(proximasFaturas([parcial])[0].amount).toBe(50);
  });
});

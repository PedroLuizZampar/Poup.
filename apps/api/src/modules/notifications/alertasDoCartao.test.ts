import { describe, expect, it } from "vitest";
import type { CreditBillDTO, CreditCardDTO } from "@poup/shared";
import { alertasDoCartao } from "./alertasDoCartao";

const fatura = (over: Partial<CreditBillDTO> = {}): CreditBillDTO => ({
  month: "2026-12",
  closingDate: "2026-12-03T00:00:00.000Z",
  dueDate: "2026-12-10T00:00:00.000Z",
  amount: 0,
  amountSource: "TRANSACTIONS",
  status: "OPEN",
  paidAt: null,
  paidAmount: null,
  remaining: over.amount ?? 0,
  transactionCount: 0,
  projectedInstallments: [],
  ...over,
});

const cartao = (over: Partial<CreditCardDTO> = {}): CreditCardDTO => ({
  accountId: "c1",
  name: "Nubank",
  institutionName: "Nubank",
  institutionImageUrl: null,
  customImageUrl: null,
  ownerUserId: "ana",
  dueDay: 10,
  closingDay: 3,
  closingDayEstimated: false,
  limit: null,
  institutionBalance: 0,
  minimumPayment: null,
  openBill: fatura({ month: "2027-01" }),
  closedBill: null,
  upcoming: [],
  committedTotal: 0,
  lastSyncedAt: null,
  ...over,
});

describe("alertasDoCartao", () => {
  it("fatura fechada longe do vencimento avisa que fechou", () => {
    const alertas = alertasDoCartao(
      cartao({ closedBill: fatura({ status: "CLOSED", amount: 450 }) }),
      new Date("2026-12-04T10:00:00Z")
    );
    expect(alertas).toHaveLength(1);
    expect(alertas[0].title).toBe("Fatura de dezembro do Nubank fechou");
    expect(alertas[0].link).toBe("/cartoes/c1");
  });

  it("perto do vencimento avisa com o dia no titulo e o prazo no corpo", () => {
    const [alerta] = alertasDoCartao(
      cartao({ closedBill: fatura({ status: "CLOSED", amount: 450 }), minimumPayment: 67.5 }),
      new Date("2026-12-09T10:00:00Z")
    );
    expect(alerta.title).toBe("Fatura de dezembro do Nubank vence dia 10/12");
    expect(alerta.body).toContain("amanhã");
    expect(alerta.body).toContain("Pagamento mínimo");
    expect(alerta.severity).toBe("ERROR");
  });

  it("o titulo nao muda de um dia para o outro", () => {
    const card = cartao({ closedBill: fatura({ status: "CLOSED", amount: 450 }) });
    const ontem = alertasDoCartao(card, new Date("2026-12-07T10:00:00Z"))[0].title;
    const hoje = alertasDoCartao(card, new Date("2026-12-08T10:00:00Z"))[0].title;
    expect(hoje).toBe(ontem);
  });

  it("fatura fechada zerada nao avisa", () => {
    expect(alertasDoCartao(cartao({ closedBill: fatura({ status: "CLOSED", amount: 0 }) }), new Date())).toEqual([]);
  });

  it("limite acima de 80% avisa", () => {
    const limit = { total: 1000, used: 850, available: 150, percentage: 85, limitSource: "INSTITUTION", usageSource: "INSTITUTION" } as const;
    const [alerta] = alertasDoCartao(cartao({ limit }), new Date());
    expect(alerta.title).toBe("Limite do Nubank acima de 80%");
    expect(alerta.severity).toBe("WARNING");
  });

  it("limite esgotado e erro", () => {
    const limit = { total: 1000, used: 1010, available: -10, percentage: 101, limitSource: "INSTITUTION", usageSource: "INSTITUTION" } as const;
    const [alerta] = alertasDoCartao(cartao({ limit }), new Date());
    expect(alerta.title).toBe("Limite do Nubank esgotado");
    expect(alerta.severity).toBe("ERROR");
  });

  it("limite folgado nao avisa", () => {
    const limit = { total: 1000, used: 100, available: 900, percentage: 10, limitSource: "INSTITUTION", usageSource: "INSTITUTION" } as const;
    expect(alertasDoCartao(cartao({ limit }), new Date())).toEqual([]);
  });
});

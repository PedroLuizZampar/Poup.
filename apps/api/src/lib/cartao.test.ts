import { describe, expect, it } from "vitest";
import {
  diaDeFechamentoEfetivo,
  diaDeFechamentoDoBanco,
  faturaDoDia,
  fechamentoDaFatura,
  resumoDoLimite,
} from "./cartao";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("fechamentoDaFatura", () => {
  it("fecha no mesmo mes quando o fechamento vem antes do vencimento", () => {
    expect(fechamentoDaFatura("2026-12", 3, 10)?.toISOString().slice(0, 10)).toBe("2026-12-03");
  });

  it("fecha no mes anterior quando o fechamento vem depois do vencimento", () => {
    expect(fechamentoDaFatura("2026-12", 28, 5)?.toISOString().slice(0, 10)).toBe("2026-11-28");
  });

  it("atravessa a virada do ano", () => {
    expect(fechamentoDaFatura("2027-01", 28, 5)?.toISOString().slice(0, 10)).toBe("2026-12-28");
  });

  it("limita o dia 31 ao fim de fevereiro", () => {
    expect(fechamentoDaFatura("2027-02", 31, 10)?.toISOString().slice(0, 10)).toBe("2027-01-31");
    expect(fechamentoDaFatura("2027-03", 31, 10)?.toISOString().slice(0, 10)).toBe("2027-02-28");
  });
});

describe("faturaDoDia", () => {
  // Fecha dia 3, vence dia 10.
  it("compra antes do fechamento cai na fatura do mes", () => {
    expect(faturaDoDia(dia("2026-11-02"), 3, 10)).toBe("2026-11");
  });

  it("compra no dia do fechamento ja vai para a fatura seguinte", () => {
    expect(faturaDoDia(dia("2026-11-03"), 3, 10)).toBe("2026-12");
  });

  it("compra depois do fechamento vai para a fatura seguinte", () => {
    expect(faturaDoDia(dia("2026-11-25"), 3, 10)).toBe("2026-12");
  });

  // Fecha dia 28, vence dia 5: a fatura de dezembro fecha em 28 de novembro.
  it("com fechamento no mes anterior, antes dele a compra vence no mes seguinte", () => {
    expect(faturaDoDia(dia("2026-11-25"), 28, 5)).toBe("2026-12");
  });

  it("com fechamento no mes anterior, depois dele a compra anda dois meses", () => {
    expect(faturaDoDia(dia("2026-11-29"), 28, 5)).toBe("2027-01");
  });
});

describe("diaDeFechamentoEfetivo", () => {
  it("usa o informado", () => {
    expect(diaDeFechamentoEfetivo(3, 10)).toEqual({ dia: 3, estimado: false });
  });

  it("sem informado, estima uma semana antes do vencimento", () => {
    expect(diaDeFechamentoEfetivo(null, 10)).toEqual({ dia: 3, estimado: true });
  });

  it("a estimativa volta para o mes anterior quando o vencimento e no comeco", () => {
    expect(diaDeFechamentoEfetivo(null, 5)).toEqual({ dia: 28, estimado: true });
  });
});

describe("diaDeFechamentoDoBanco", () => {
  it("tira o dia do balanceCloseDate", () => {
    expect(diaDeFechamentoDoBanco({ creditData: { balanceCloseDate: "2026-11-03" } } as any)).toBe(3);
  });

  it("a fatura mais recente vence a data da conta", () => {
    expect(
      diaDeFechamentoDoBanco({ creditData: { balanceCloseDate: "2026-11-03" } } as any, {
        closingDate: new Date("2026-11-05T00:00:00Z"),
      })
    ).toBe(5);
  });

  it("nulo quando a Pluggy nao manda", () => {
    expect(diaDeFechamentoDoBanco({ creditData: null } as any)).toBeNull();
    expect(diaDeFechamentoDoBanco({ creditData: { balanceCloseDate: "lixo" } } as any)).toBeNull();
  });
});

describe("resumoDoLimite", () => {
  it("o usado vem da instituicao: limite menos disponivel", () => {
    expect(
      resumoDoLimite({ creditLimit: 5000, availableCreditLimit: 3200, customCreditLimit: null, comprometido: 900 })
    ).toEqual({
      total: 5000,
      usado: 1800,
      disponivel: 3200,
      percentual: 36,
      fonteDoLimite: "INSTITUTION",
      fonteDoUso: "INSTITUTION",
    });
  });

  it("sem disponivel informado, estima pelo que o app conhece", () => {
    const r = resumoDoLimite({ creditLimit: 2000, availableCreditLimit: null, customCreditLimit: null, comprometido: 500 });
    expect(r).toMatchObject({ usado: 500, disponivel: 1500, percentual: 25, fonteDoUso: "ESTIMATED" });
  });

  it("o limite manual troca o total e mantem o uso da instituicao", () => {
    const r = resumoDoLimite({ creditLimit: 5000, availableCreditLimit: 4000, customCreditLimit: 8000, comprometido: 0 });
    expect(r).toMatchObject({ total: 8000, usado: 1000, disponivel: 7000, fonteDoLimite: "MANUAL", fonteDoUso: "INSTITUTION" });
  });

  it("sem limite nenhum nao ha resumo", () => {
    expect(resumoDoLimite({ creditLimit: null, availableCreditLimit: null, customCreditLimit: null, comprometido: 100 })).toBeNull();
  });

  it("estourado passa de 100% e o disponivel fica negativo", () => {
    const r = resumoDoLimite({ creditLimit: 1000, availableCreditLimit: -150, customCreditLimit: null, comprometido: 0 });
    expect(r).toMatchObject({ usado: 1150, disponivel: -150, percentual: 115 });
  });
});

import { describe, expect, it } from "vitest";
import { diasAte, hojeNoFuso, mesAnterior, mesNoFuso, variacao } from "./widgets.datas";

describe("datas dos widgets", () => {
  it("conta o dia em Brasília, não em UTC", () => {
    // 01/01 às 01h UTC ainda é 31/12 às 22h em Brasília.
    const agora = new Date("2027-01-01T01:00:00Z");
    expect(hojeNoFuso(agora)).toBe("2026-12-31");
    expect(mesNoFuso(agora)).toBe("2026-12");
  });

  it("volta um mês, virando o ano", () => {
    expect(mesAnterior("2027-01")).toBe("2026-12");
    expect(mesAnterior("2026-12")).toBe("2026-11");
  });

  it("conta os dias até a data", () => {
    const agora = new Date("2026-12-28T15:00:00Z");
    expect(diasAte("2026-12-28", agora)).toBe(0);
    expect(diasAte("2027-01-05T03:00:00.000Z", agora)).toBe(8);
    expect(diasAte("2026-12-20", agora)).toBe(-8);
    expect(diasAte(null, agora)).toBeNull();
  });

  it("calcula a variação, sem base devolve null", () => {
    expect(variacao(150, 100)).toBe(50);
    expect(variacao(80, 100)).toBe(-20);
    expect(variacao(10, 0)).toBeNull();
  });
});

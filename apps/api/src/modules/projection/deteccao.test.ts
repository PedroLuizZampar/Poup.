import { describe, expect, it } from "vitest";
import { detectarRecorrencias, type LinhaRecorrente } from "./deteccao";

const agora = new Date("2026-11-25T12:00:00Z");
let seq = 0;

const linha = (data: string, valor: number, descricao = "NETFLIX.COM", over: Partial<LinhaRecorrente> = {}): LinhaRecorrente => ({
  id: `tx-${++seq}`,
  accountId: "cartao",
  userId: "ana",
  description: descricao,
  amount: valor,
  date: new Date(`${data}T12:00:00Z`),
  categoryId: null,
  isRecurring: false,
  ...over,
});

describe("detectarRecorrencias", () => {
  it("tres meses seguidos, mesmo valor e dia: assinatura", () => {
    const [r] = detectarRecorrencias(
      [linha("2026-08-12", 55.9), linha("2026-09-12", 55.9), linha("2026-10-13", 55.9), linha("2026-11-12", 55.9)],
      agora
    );
    expect(r).toMatchObject({ occurrences: 4, averageAmount: 55.9, confirmed: false });
    expect(r.nextDate.toISOString().slice(0, 10)).toBe("2026-12-12");
  });

  it("descricoes com id de transacao diferente caem no mesmo grupo", () => {
    const r = detectarRecorrencias(
      [linha("2026-09-05", 20, "SPOTIFY 123456"), linha("2026-10-05", 20, "SPOTIFY 987654"), linha("2026-11-05", 20, "SPOTIFY 555555")],
      agora
    );
    expect(r).toHaveLength(1);
  });

  it("dois meses so ainda nao e assinatura", () => {
    expect(detectarRecorrencias([linha("2026-10-12", 55.9), linha("2026-11-12", 55.9)], agora)).toEqual([]);
  });

  it("mercado varias vezes por mes nao e assinatura", () => {
    const mercado = ["2026-09-03", "2026-09-17", "2026-10-02", "2026-10-20", "2026-11-04", "2026-11-18"].map((d) =>
      linha(d, 200, "SUPERMERCADO BOM PRECO")
    );
    expect(detectarRecorrencias(mercado, agora)).toEqual([]);
  });

  it("valor que varia muito nao e assinatura", () => {
    expect(
      detectarRecorrencias([linha("2026-09-10", 40, "POSTO"), linha("2026-10-10", 180, "POSTO"), linha("2026-11-10", 90, "POSTO")], agora)
    ).toEqual([]);
  });

  it("assinatura que parou de cobrar sumiu", () => {
    expect(
      detectarRecorrencias([linha("2026-05-12", 30), linha("2026-06-12", 30), linha("2026-07-12", 30)], agora)
    ).toEqual([]);
  });

  it("um mes de buraco quebra a sequencia: so conta a mais recente", () => {
    const r = detectarRecorrencias(
      [linha("2026-06-12", 30), linha("2026-07-12", 30), linha("2026-08-12", 30), linha("2026-10-12", 30), linha("2026-11-12", 30)],
      agora
    );
    expect(r).toEqual([]);
  });

  it("marcada pelo usuario aparece mesmo com pouca historia", () => {
    const [r] = detectarRecorrencias([linha("2026-11-02", 1500, "ALUGUEL", { isRecurring: true })], agora);
    expect(r).toMatchObject({ confirmed: true, occurrences: 1 });
  });

  it("contas diferentes sao recorrencias diferentes", () => {
    const r = detectarRecorrencias(
      [
        ...["2026-09-12", "2026-10-12", "2026-11-12"].map((d) => linha(d, 55.9)),
        ...["2026-09-12", "2026-10-12", "2026-11-12"].map((d) => linha(d, 55.9, "NETFLIX.COM", { accountId: "outro" })),
      ],
      agora
    );
    expect(r).toHaveLength(2);
  });
});

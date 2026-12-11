import { describe, expect, it } from "vitest";
import {
  agruparPorEstabelecimento,
  mesesAte,
  resumirParcelamentos,
  type LinhaDeGasto,
  type LinhaDeParcela,
} from "./consultas";

const gasto = (descricao: string, valor: number, data = "2026-11-10", categoria = "Alimentação"): LinhaDeGasto => ({
  description: descricao,
  amount: valor,
  date: new Date(`${data}T12:00:00Z`),
  categoryName: categoria,
});

describe("agruparPorEstabelecimento", () => {
  it("junta o mesmo comerciante com cidade e id diferentes na descricao", () => {
    const grupos = agruparPorEstabelecimento([
      gasto("IFOOD *IFD SAO PAULO 1234", 40),
      gasto("IFOOD *IFD BARUERI 9876", 60, "2026-11-12"),
      gasto("UBER *TRIP HELP.UBER.COM", 20),
    ]);

    expect(grupos).toHaveLength(2);
    expect(grupos[0]).toMatchObject({
      total: 100,
      quantidade: 2,
      ticketMedio: 50,
      percentual: 83.33,
      primeiraData: "2026-11-10",
      ultimaData: "2026-11-12",
      categorias: ["Alimentação"],
    });
    expect(grupos[1]).toMatchObject({ estabelecimento: "UBER *TRIP HELP.UBER.COM", total: 20 });
  });

  it("ordena pelo total, e nao pela quantidade", () => {
    const grupos = agruparPorEstabelecimento([
      gasto("PADARIA BOM PAO", 10),
      gasto("PADARIA BOM PAO", 10),
      gasto("PADARIA BOM PAO", 10),
      gasto("LOJA DE ELETRONICOS", 900),
    ]);
    expect(grupos.map((g) => g.estabelecimento)).toEqual(["LOJA DE ELETRONICOS", "PADARIA BOM PAO"]);
  });

  it("descricao que a normalizacao esvazia ainda vira um grupo", () => {
    const grupos = agruparPorEstabelecimento([gasto("PIX 12345", 15)]);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].total).toBe(15);
  });

  it("sem linhas, sem grupos", () => {
    expect(agruparPorEstabelecimento([])).toEqual([]);
  });
});

const agora = new Date("2026-11-20T12:00:00Z");

const parcela = (
  compra: string,
  indice: number,
  total: number,
  competencia: string,
  valor = 100
): LinhaDeParcela => ({
  purchaseKey: compra,
  description: `COMPRA ${compra}`,
  amount: valor,
  installmentIndex: indice,
  installmentTotal: total,
  competenceDate: new Date(`${competencia}-01T00:00:00Z`),
  purchaseDate: new Date("2026-08-05T12:00:00Z"),
  date: new Date("2026-08-05T12:00:00Z"),
  accountName: "Nubank",
  categoryName: "Casa",
});

describe("resumirParcelamentos", () => {
  it("conta as parcelas que faltam chegar pelo valor da ultima conhecida", () => {
    // 4 de 10 lancadas, a 4a em novembro: faltam a 4a (deste mes) e mais 6.
    const [p] = resumirParcelamentos(
      [
        parcela("tv", 1, 10, "2026-08"),
        parcela("tv", 2, 10, "2026-09"),
        parcela("tv", 3, 10, "2026-10"),
        parcela("tv", 4, 10, "2026-11"),
      ],
      agora
    );

    expect(p).toMatchObject({
      totalDeParcelas: 10,
      ultimaParcelaConhecida: 4,
      parcelasRestantes: 7,
      valorRestante: 700,
      valorTotalDaCompra: 1000,
      terminaEm: "2027-05",
      dataDaCompra: "2026-08-05",
    });
  });

  it("parcelas futuras ja lancadas contam pelo valor real", () => {
    // O conector mandou as 3 de uma vez.
    const [p] = resumirParcelamentos(
      [
        parcela("sofa", 1, 3, "2026-10", 300),
        parcela("sofa", 2, 3, "2026-11", 300),
        parcela("sofa", 3, 3, "2026-12", 300),
      ],
      agora
    );
    expect(p).toMatchObject({ parcelasRestantes: 2, valorRestante: 600, terminaEm: "2026-12" });
  });

  it("compra quitada some da lista", () => {
    const resultado = resumirParcelamentos(
      [parcela("fone", 1, 2, "2026-08"), parcela("fone", 2, 2, "2026-09")],
      agora
    );
    expect(resultado).toEqual([]);
  });

  it("ordena pelo valor restante", () => {
    const resultado = resumirParcelamentos(
      [parcela("pouco", 9, 10, "2026-11", 50), parcela("muito", 1, 12, "2026-11", 200)],
      agora
    );
    expect(resultado.map((p) => p.descricao)).toEqual(["COMPRA muito", "COMPRA pouco"]);
  });
});

describe("mesesAte", () => {
  it("atravessa a virada do ano", () => {
    expect(mesesAte("2027-02", 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

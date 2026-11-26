import { describe, expect, it } from "vitest";
import { detectarTransferenciasDoCasal, palavrasDoNome, type CandidatoDoCasal } from "./transfersCasal";

const membros = [
  { id: "ana", name: "Ana Paula Souza" },
  { id: "bento", name: "Bento Lima" },
];

const tx = (over: Partial<CandidatoDoCasal> & { id: string }): CandidatoDoCasal => ({
  userId: "ana",
  accountType: "CHECKING",
  amount: 150,
  type: "EXPENSE",
  date: new Date("2026-11-20T10:00:00Z"),
  description: "PIX ENVIADO",
  transferPairId: null,
  ...over,
});

describe("palavrasDoNome", () => {
  it("tira acento, caixa e palavras curtas", () => {
    expect(palavrasDoNome("Ana Paula de Souza")).toEqual(["ana", "paula", "souza"]);
  });
});

describe("detectarTransferenciasDoCasal", () => {
  it("pareia o Pix quando a saida cita quem recebeu", () => {
    const saida = tx({ id: "s", description: "PIX ENVIADO - BENTO LIMA" });
    const entrada = tx({ id: "e", userId: "bento", type: "INCOME", description: "PIX RECEBIDO" });
    expect(detectarTransferenciasDoCasal([saida], [entrada], membros)).toEqual([{ aId: "s", bId: "e" }]);
  });

  it("pareia quando a entrada cita quem mandou", () => {
    const saida = tx({ id: "s", description: "PIX ENVIADO" });
    const entrada = tx({ id: "e", userId: "bento", type: "INCOME", description: "PIX RECEBIDO ANA P SOUZA" });
    expect(detectarTransferenciasDoCasal([entrada], [saida], membros)).toEqual([{ aId: "e", bId: "s" }]);
  });

  it("sem nome nenhum, nao pareia: valor e data nao bastam entre duas pessoas", () => {
    const saida = tx({ id: "s", description: "PIX ENVIADO" });
    const entrada = tx({ id: "e", userId: "bento", type: "INCOME", description: "PIX RECEBIDO" });
    expect(detectarTransferenciasDoCasal([saida], [entrada], membros)).toEqual([]);
  });

  it("nome dentro de outra palavra nao conta", () => {
    // "anapolis" contem "ana", mas nao e a Ana.
    const saida = tx({ id: "s", userId: "bento", description: "PIX ENVIADO ANAPOLIS LTDA" });
    const entrada = tx({ id: "e", userId: "ana", type: "INCOME", description: "PIX RECEBIDO" });
    expect(detectarTransferenciasDoCasal([saida], [entrada], membros)).toEqual([]);
  });

  it("valor diferente nao pareia", () => {
    const saida = tx({ id: "s", description: "PIX ENVIADO BENTO" });
    const entrada = tx({ id: "e", userId: "bento", type: "INCOME", amount: 149.9 });
    expect(detectarTransferenciasDoCasal([saida], [entrada], membros)).toEqual([]);
  });

  it("mais de um dia de distancia nao pareia", () => {
    const saida = tx({ id: "s", description: "PIX ENVIADO BENTO" });
    const entrada = tx({ id: "e", userId: "bento", type: "INCOME", date: new Date("2026-11-22T10:00:00Z") });
    expect(detectarTransferenciasDoCasal([saida], [entrada], membros)).toEqual([]);
  });

  it("a mesma pessoa nao e o casal", () => {
    const saida = tx({ id: "s", description: "PIX ENVIADO BENTO" });
    const entrada = tx({ id: "e", userId: "ana", type: "INCOME" });
    expect(detectarTransferenciasDoCasal([saida], [entrada], membros)).toEqual([]);
  });

  it("empate nao decide", () => {
    const saida = tx({ id: "s", description: "PIX ENVIADO BENTO" });
    const e1 = tx({ id: "e1", userId: "bento", type: "INCOME" });
    const e2 = tx({ id: "e2", userId: "bento", type: "INCOME" });
    expect(detectarTransferenciasDoCasal([saida], [e1, e2], membros)).toEqual([]);
  });

  it("cartao de credito fica de fora", () => {
    const saida = tx({ id: "s", description: "PIX ENVIADO BENTO", accountType: "CREDIT" });
    const entrada = tx({ id: "e", userId: "bento", type: "INCOME" });
    expect(detectarTransferenciasDoCasal([saida], [entrada], membros)).toEqual([]);
  });
});

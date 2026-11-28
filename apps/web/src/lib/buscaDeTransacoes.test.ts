import { describe, expect, it } from "vitest";
import type { TransactionDTO } from "@poup/shared";
import { buscarTransacoes, indexarTransacoes } from "./buscaDeTransacoes";

const tx = (id: string, description: string, note: string | null = null) =>
  ({ id, description, note }) as TransactionDTO;

const indice = indexarTransacoes([
  tx("a", "FARMÁCIA SÃO JOÃO"),
  tx("b", "pereira amp bacarin lt maringa       bra"),
  tx("c", "Pix enviado", "presente da Ana"),
]);

const ids = (termo: string) => buscarTransacoes(indice, termo).map((t) => t.id);

describe("buscarTransacoes", () => {
  it("ignora acento e caixa, dos dois lados", () => {
    expect(ids("farmacia sao")).toEqual(["a"]);
    expect(ids("MARINGÁ")).toEqual(["b"]);
  });

  it("procura tambem na observacao", () => {
    expect(ids("presente")).toEqual(["c"]);
  });

  it("espacos repetidos nao atrapalham", () => {
    expect(ids("maringa bra")).toEqual(["b"]);
    expect(ids("  pix   enviado ")).toEqual(["c"]);
  });

  it("nao emenda a descricao com a observacao", () => {
    expect(ids("enviado presente")).toEqual([]);
  });

  it("termo vazio devolve tudo, na ordem", () => {
    expect(ids("   ")).toEqual(["a", "b", "c"]);
  });
});

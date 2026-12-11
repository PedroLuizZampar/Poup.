import { describe, expect, it } from "vitest";
import { gerarToken, hashDoToken, pareceToken, prefixoVisivel, TOKEN_PREFIX } from "./tokens.service";

describe("tokens do MCP", () => {
  it("gera tokens com o prefixo e o formato que a autenticacao aceita", () => {
    const token = gerarToken();
    expect(token.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(pareceToken(token)).toBe(true);
  });

  it("nunca gera o mesmo token duas vezes", () => {
    const tokens = new Set(Array.from({ length: 200 }, gerarToken));
    expect(tokens.size).toBe(200);
  });

  it("o hash e deterministico e nao contem o token", () => {
    const token = gerarToken();
    expect(hashDoToken(token)).toBe(hashDoToken(token));
    expect(hashDoToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDoToken(token)).not.toContain(token.slice(TOKEN_PREFIX.length));
  });

  it("o prefixo visivel nao entrega o token", () => {
    const token = gerarToken();
    const prefixo = prefixoVisivel(token);
    expect(token.startsWith(prefixo)).toBe(true);
    expect(prefixo.length).toBeLessThan(token.length / 3);
  });

  it("recusa o que nao tem cara de token antes de ir ao banco", () => {
    expect(pareceToken("eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiIxIn0.abc")).toBe(false);
    expect(pareceToken("poup_curto")).toBe(false);
    expect(pareceToken(`poup_${"a".repeat(42)}!`)).toBe(false);
    expect(pareceToken("")).toBe(false);
  });
});

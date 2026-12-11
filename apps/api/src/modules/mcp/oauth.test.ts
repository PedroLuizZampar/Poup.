import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pkceConfere, redirectUriValido, urlDeRetorno } from "./oauth.service";

describe("redirectUriValido", () => {
  it("aceita HTTPS, como o callback do Claude", () => {
    expect(redirectUriValido("https://claude.ai/api/mcp/auth_callback")).toBe(true);
  });

  it("aceita HTTP so no proprio computador", () => {
    expect(redirectUriValido("http://localhost:33418/callback")).toBe(true);
    expect(redirectUriValido("http://127.0.0.1:8080/cb")).toBe(true);
    expect(redirectUriValido("http://exemplo.com/cb")).toBe(false);
  });

  it("recusa esquemas estranhos, fragmento e lixo", () => {
    expect(redirectUriValido("javascript:alert(1)")).toBe(false);
    expect(redirectUriValido("https://claude.ai/cb#frag")).toBe(false);
    expect(redirectUriValido("nao e url")).toBe(false);
  });
});

describe("pkceConfere", () => {
  const verifier = "a".repeat(43) + "-._~B9";
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  it("confere o par S256", () => {
    expect(pkceConfere(verifier, challenge)).toBe(true);
  });

  it("recusa verifier errado ou fora do formato", () => {
    expect(pkceConfere("b".repeat(49), challenge)).toBe(false);
    expect(pkceConfere("curto", createHash("sha256").update("curto").digest("base64url"))).toBe(false);
  });
});

describe("urlDeRetorno", () => {
  it("acrescenta parametros sem perder os que ja existiam, e pula os ausentes", () => {
    const url = new URL(urlDeRetorno("https://app.exemplo/cb?x=1", { code: "abc", state: undefined }));
    expect(url.searchParams.get("x")).toBe("1");
    expect(url.searchParams.get("code")).toBe("abc");
    expect(url.searchParams.has("state")).toBe(false);
  });
});

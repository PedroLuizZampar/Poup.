import { createHash, randomBytes } from "node:crypto";
import type { OAuthAuthorizationInfoDTO } from "@poup/shared";
import { prisma } from "../../prisma";
import { gerarToken, hashDoToken, prefixoVisivel } from "./tokens.service";

/**
 * OAuth 2.1 do servidor MCP — o que a especificacao de autorizacao do MCP pede
 * para um cliente que so recebeu o link (`/api/mcp`):
 *
 * 1. O `/api/mcp` responde 401 apontando para os metadados do recurso
 *    (RFC 9728), que apontam para o servidor de autorizacao (RFC 8414).
 * 2. O cliente se registra sozinho (RFC 7591) e recebe um `client_id`.
 * 3. Manda a pessoa para `/api/oauth/authorize`, que leva a tela de
 *    consentimento do app; la ela entra com a conta dela e permite.
 * 4. O cliente troca o codigo por token em `/api/oauth/token`, provando com
 *    PKCE (S256) que e o mesmo que iniciou o fluxo.
 *
 * Todo cliente e publico (sem segredo): o cliente MCP roda em lugar que nao
 * guarda segredo, e o PKCE e o que protege a troca do codigo.
 *
 * O token de acesso e uma linha de `ApiToken`, como o token pessoal: o
 * `/api/mcp` autentica os dois do mesmo jeito, e a lista do Perfil revoga os
 * dois do mesmo jeito.
 */

export const ESCOPO = "financas:leitura";

const DURACAO_DO_CODIGO_MS = 10 * 60 * 1000;
export const DURACAO_DO_ACESSO_S = 60 * 60;
const DURACAO_DA_RENOVACAO_MS = 90 * 24 * 60 * 60 * 1000;

/** Teto de autorizacoes OAuth vivas por pessoa. Passou, sai a mais antiga. */
const MAX_AUTORIZACOES_POR_USUARIO = 10;

const MAX_REDIRECTS_POR_CLIENTE = 10;

/** Erro no formato do OAuth (`{ error, error_description }`). */
export class OAuthError extends Error {
  constructor(
    public readonly code: string,
    public readonly description: string,
    public readonly status = 400
  ) {
    super(description);
  }
}

// ---------------------------------------------------------------------------
// Regras puras
// ---------------------------------------------------------------------------

/**
 * Para onde um codigo pode ser mandado: HTTPS, ou HTTP so no proprio
 * computador (clientes de desktop recebem o codigo num servidor local). Sem
 * fragmento — o codigo vai na query, e um `#` o esconderia do servidor.
 */
export function redirectUriValido(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  if (url.protocol === "http:") {
    return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  }
  return false;
}

/** PKCE S256: base64url(sha256(verifier)) tem de ser o challenge. */
export function pkceConfere(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  return createHash("sha256").update(verifier).digest("base64url") === challenge;
}

/** A URL de retorno com os parametros acrescentados, preservando os que ja tinha. */
export function urlDeRetorno(redirectUri: string, params: Record<string, string | undefined>): string {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) url.searchParams.set(k, v);
  }
  return url.toString();
}

function gerarRefreshToken(): string {
  return "poupr_" + randomBytes(32).toString("base64url");
}

// ---------------------------------------------------------------------------
// Registro dinamico (RFC 7591)
// ---------------------------------------------------------------------------

export async function registrarCliente(body: unknown) {
  const entrada = (body ?? {}) as Record<string, unknown>;
  const uris = entrada.redirect_uris;

  if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECTS_POR_CLIENTE) {
    throw new OAuthError("invalid_redirect_uri", "Informe de 1 a 10 redirect_uris.");
  }
  for (const uri of uris) {
    if (typeof uri !== "string" || !redirectUriValido(uri)) {
      throw new OAuthError(
        "invalid_redirect_uri",
        `redirect_uri não aceito: ${String(uri)}. Use HTTPS, ou HTTP em localhost.`
      );
    }
  }

  const nomeInformado = typeof entrada.client_name === "string" ? entrada.client_name.trim() : "";
  const nome = (nomeInformado || "Cliente MCP").slice(0, 80);

  const cliente = await prisma.oAuthClient.create({
    data: { name: nome, redirectUris: uris as string[] },
  });

  return {
    client_id: cliente.id,
    client_id_issued_at: Math.floor(cliente.createdAt.getTime() / 1000),
    client_name: cliente.name,
    redirect_uris: cliente.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: ESCOPO,
  };
}

// ---------------------------------------------------------------------------
// Pedido de autorizacao
// ---------------------------------------------------------------------------

export interface PedidoDeAutorizacao {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  state?: string;
  scope?: string;
  resource?: string;
}

/**
 * Valida o pedido em duas etapas, como o OAuth manda:
 *
 * - Cliente ou redirect_uri invalidos: `tipo: "pagina"`. **Nao** se redireciona
 *   — mandar um erro (ou um codigo) para um endereco que o cliente nao
 *   registrou e exatamente o que um atacante quer.
 * - O resto (sem PKCE, response_type errado): `tipo: "redirecionar"`, com o
 *   erro na URL de retorno, que ja se sabe ser do cliente.
 */
export async function validarPedido(p: PedidoDeAutorizacao): Promise<
  | { ok: true; cliente: { id: string; name: string }; redirectUri: string }
  | { ok: false; tipo: "pagina"; mensagem: string }
  | { ok: false; tipo: "redirecionar"; url: string }
> {
  if (!p.client_id) return { ok: false, tipo: "pagina", mensagem: "client_id ausente." };

  const cliente = await prisma.oAuthClient.findUnique({ where: { id: p.client_id } });
  if (!cliente) return { ok: false, tipo: "pagina", mensagem: "Cliente não registrado." };

  // Com um redirect so registrado, o pedido pode omiti-lo; com varios, nao.
  const redirectUri =
    p.redirect_uri ?? (cliente.redirectUris.length === 1 ? cliente.redirectUris[0] : undefined);
  if (!redirectUri || !cliente.redirectUris.includes(redirectUri)) {
    return { ok: false, tipo: "pagina", mensagem: "redirect_uri não registrado para este cliente." };
  }

  const erro = (code: string, descricao: string) => ({
    ok: false as const,
    tipo: "redirecionar" as const,
    url: urlDeRetorno(redirectUri, { error: code, error_description: descricao, state: p.state }),
  });

  if (p.response_type !== "code") {
    return erro("unsupported_response_type", "Só o response_type=code é aceito.");
  }
  if (!p.code_challenge || p.code_challenge_method !== "S256") {
    return erro("invalid_request", "PKCE obrigatório, com code_challenge_method=S256.");
  }

  return { ok: true, cliente: { id: cliente.id, name: cliente.name }, redirectUri };
}

export async function infoDoPedido(p: PedidoDeAutorizacao): Promise<OAuthAuthorizationInfoDTO> {
  const v = await validarPedido(p);
  if (!v.ok) {
    throw new OAuthError(
      "invalid_request",
      v.tipo === "pagina" ? v.mensagem : "Pedido de autorização inválido."
    );
  }
  return { clientName: v.cliente.name, redirectHost: new URL(v.redirectUri).host };
}

/**
 * A resposta da pessoa na tela de consentimento. Devolve para onde o
 * navegador vai: com o codigo, se ela permitiu; com `access_denied`, se nao.
 */
export async function decidirPedido(
  userId: string,
  p: PedidoDeAutorizacao,
  aprovado: boolean,
  emissor: string,
  agora: Date = new Date()
): Promise<string> {
  const v = await validarPedido(p);
  if (!v.ok) {
    if (v.tipo === "redirecionar") return v.url;
    throw new OAuthError("invalid_request", v.mensagem);
  }

  if (!aprovado) {
    return urlDeRetorno(v.redirectUri, {
      error: "access_denied",
      error_description: "A pessoa não autorizou o acesso.",
      state: p.state,
      iss: emissor,
    });
  }

  const codigo = randomBytes(32).toString("base64url");
  await prisma.oAuthAuthorizationCode.create({
    data: {
      codeHash: hashDoToken(codigo),
      clientId: v.cliente.id,
      userId,
      redirectUri: v.redirectUri,
      codeChallenge: p.code_challenge!,
      scope: ESCOPO,
      expiresAt: new Date(agora.getTime() + DURACAO_DO_CODIGO_MS),
    },
  });

  // Faxina oportunista dos codigos vencidos; nao ha cron numa funcao serverless.
  void prisma.oAuthAuthorizationCode
    .deleteMany({ where: { expiresAt: { lt: agora } } })
    .catch(() => undefined);

  return urlDeRetorno(v.redirectUri, { code: codigo, state: p.state, iss: emissor });
}

// ---------------------------------------------------------------------------
// Endpoint de token
// ---------------------------------------------------------------------------

function respostaDeToken(acesso: string, renovacao: string) {
  return {
    access_token: acesso,
    token_type: "Bearer",
    expires_in: DURACAO_DO_ACESSO_S,
    refresh_token: renovacao,
    scope: ESCOPO,
  };
}

export async function trocarCodigo(
  params: { code?: string; redirect_uri?: string; client_id?: string; code_verifier?: string },
  agora: Date = new Date()
) {
  if (!params.code || !params.client_id || !params.code_verifier) {
    throw new OAuthError("invalid_request", "code, client_id e code_verifier são obrigatórios.");
  }

  const codigo = await prisma.oAuthAuthorizationCode.findUnique({
    where: { codeHash: hashDoToken(params.code) },
    include: { client: { select: { name: true } } },
  });
  if (!codigo) throw new OAuthError("invalid_grant", "Código inválido ou já usado.");

  // Uso unico, decidido pelo banco: de duas trocas simultaneas, so uma apaga.
  const { count } = await prisma.oAuthAuthorizationCode.deleteMany({ where: { id: codigo.id } });
  if (count === 0) throw new OAuthError("invalid_grant", "Código inválido ou já usado.");

  if (codigo.expiresAt <= agora) throw new OAuthError("invalid_grant", "Código vencido.");
  if (codigo.clientId !== params.client_id) {
    throw new OAuthError("invalid_grant", "Código emitido para outro cliente.");
  }
  if (params.redirect_uri !== undefined && params.redirect_uri !== codigo.redirectUri) {
    throw new OAuthError("invalid_grant", "redirect_uri diferente do usado na autorização.");
  }
  if (!pkceConfere(params.code_verifier, codigo.codeChallenge)) {
    throw new OAuthError("invalid_grant", "code_verifier não confere.");
  }

  const acesso = gerarToken();
  const renovacao = gerarRefreshToken();

  await prisma.apiToken.create({
    data: {
      userId: codigo.userId,
      clientId: codigo.clientId,
      name: codigo.client.name,
      tokenHash: hashDoToken(acesso),
      prefix: prefixoVisivel(acesso),
      expiresAt: new Date(agora.getTime() + DURACAO_DO_ACESSO_S * 1000),
      refreshTokenHash: hashDoToken(renovacao),
      refreshExpiresAt: new Date(agora.getTime() + DURACAO_DA_RENOVACAO_MS),
    },
  });

  await aposentarExcedentes(codigo.userId);
  return respostaDeToken(acesso, renovacao);
}

export async function renovarToken(
  params: { refresh_token?: string; client_id?: string },
  agora: Date = new Date()
) {
  if (!params.refresh_token) {
    throw new OAuthError("invalid_request", "refresh_token é obrigatório.");
  }

  const row = await prisma.apiToken.findUnique({
    where: { refreshTokenHash: hashDoToken(params.refresh_token) },
    select: { id: true, clientId: true, refreshExpiresAt: true },
  });
  if (!row || !row.clientId) throw new OAuthError("invalid_grant", "Refresh token inválido.");
  if (params.client_id && params.client_id !== row.clientId) {
    throw new OAuthError("invalid_grant", "Refresh token de outro cliente.");
  }
  if (row.refreshExpiresAt && row.refreshExpiresAt <= agora) {
    throw new OAuthError("invalid_grant", "Refresh token vencido. Conecte de novo.");
  }

  const acesso = gerarToken();
  const renovacao = gerarRefreshToken();

  // Rotacao com o hash antigo no filtro: de duas renovacoes com o mesmo
  // refresh token, so a primeira acha a linha.
  const { count } = await prisma.apiToken.updateMany({
    where: { id: row.id, refreshTokenHash: hashDoToken(params.refresh_token) },
    data: {
      tokenHash: hashDoToken(acesso),
      prefix: prefixoVisivel(acesso),
      expiresAt: new Date(agora.getTime() + DURACAO_DO_ACESSO_S * 1000),
      refreshTokenHash: hashDoToken(renovacao),
      refreshExpiresAt: new Date(agora.getTime() + DURACAO_DA_RENOVACAO_MS),
    },
  });
  if (count === 0) throw new OAuthError("invalid_grant", "Refresh token já usado.");

  return respostaDeToken(acesso, renovacao);
}

/** Mantem so as autorizacoes OAuth mais recentes de cada pessoa. */
async function aposentarExcedentes(userId: string) {
  const excedentes = await prisma.apiToken.findMany({
    where: { userId, clientId: { not: null } },
    orderBy: { createdAt: "desc" },
    skip: MAX_AUTORIZACOES_POR_USUARIO,
    select: { id: true },
  });
  if (excedentes.length > 0) {
    await prisma.apiToken.deleteMany({ where: { id: { in: excedentes.map((e) => e.id) } } });
  }
}

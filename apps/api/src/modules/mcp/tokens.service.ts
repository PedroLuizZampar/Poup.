import { createHash, randomBytes } from "node:crypto";
import type { ApiTokenDTO, CreateApiTokenResponse } from "@poup/shared";
import { prisma } from "../../prisma";
import { BadRequestError, NotFoundError } from "../../lib/errors";

/**
 * Tokens pessoais do servidor MCP.
 *
 * O formato `poup_<43 caracteres>` tem um prefixo fixo de proposito: e o que
 * permite a um scanner de segredos (o do GitHub, por exemplo) reconhecer um
 * token vazado num commit, e a quem le um `.mcp.json` saber de onde ele veio.
 */
export const TOKEN_PREFIX = "poup_";

/** Quantos caracteres do comeco do token ficam visiveis na lista. */
const TAMANHO_DO_PREFIXO_VISIVEL = TOKEN_PREFIX.length + 6;

/** Um teto, para que um script errado nao encha a tabela. */
export const MAX_TOKENS_POR_USUARIO = 10;

/**
 * Atualizar `lastUsedAt` a cada chamada seria uma escrita por ferramenta
 * chamada — e uma analise pede dezenas. Uma vez por hora basta para a pessoa
 * saber se o token ainda esta em uso.
 */
const INTERVALO_DE_ULTIMO_USO_MS = 60 * 60 * 1000;

export class ApiTokenNotFoundError extends NotFoundError {
  constructor() {
    super("Token não encontrado");
  }
}

export function gerarToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function hashDoToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function prefixoVisivel(token: string): string {
  return token.slice(0, TAMANHO_DO_PREFIXO_VISIVEL);
}

/** So o formato: quem decide se o token vale e o banco. */
export function pareceToken(valor: string): boolean {
  return /^poup_[A-Za-z0-9_-]{43}$/.test(valor);
}

function paraDTO(row: {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  clientId: string | null;
}): ApiTokenDTO {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    origin: row.clientId ? "oauth" : "personal",
  };
}

export async function listarTokens(userId: string): Promise<ApiTokenDTO[]> {
  const rows = await prisma.apiToken.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(paraDTO);
}

export async function criarToken(userId: string, nome: string): Promise<CreateApiTokenResponse> {
  // So os pessoais contam: os de OAuth tem teto proprio, em `oauth.service`.
  const existentes = await prisma.apiToken.count({ where: { userId, clientId: null } });
  if (existentes >= MAX_TOKENS_POR_USUARIO) {
    throw new BadRequestError(
      `Você já tem ${MAX_TOKENS_POR_USUARIO} tokens. Revogue um que não usa mais antes de criar outro.`
    );
  }

  const token = gerarToken();
  const row = await prisma.apiToken.create({
    data: {
      userId,
      name: nome.trim(),
      tokenHash: hashDoToken(token),
      prefix: prefixoVisivel(token),
    },
  });

  return { token, apiToken: paraDTO(row) };
}

export async function revogarToken(userId: string, id: string): Promise<void> {
  // `deleteMany` com o dono no filtro: o id sozinho nao prova posse.
  const { count } = await prisma.apiToken.deleteMany({ where: { id, userId } });
  if (count === 0) throw new ApiTokenNotFoundError();
}

/**
 * De quem e este token, ou `null` se ele nao vale.
 *
 * O formato e checado antes de ir ao banco: um JWT de sessao colado no lugar
 * errado, ou lixo qualquer, nao custa uma consulta.
 */
export async function autenticarToken(
  token: string,
  agora: Date = new Date()
): Promise<string | null> {
  if (!pareceToken(token)) return null;

  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: hashDoToken(token) },
    select: { id: true, userId: true, lastUsedAt: true, expiresAt: true },
  });
  if (!row) return null;
  // O token de OAuth vence em uma hora; quem renova e o refresh token.
  if (row.expiresAt && row.expiresAt <= agora) return null;

  const velho =
    !row.lastUsedAt || agora.getTime() - row.lastUsedAt.getTime() > INTERVALO_DE_ULTIMO_USO_MS;
  if (velho) {
    await prisma.apiToken
      .update({ where: { id: row.id }, data: { lastUsedAt: agora } })
      // Falhar ao anotar o uso nao e motivo para recusar o acesso.
      .catch(() => undefined);
  }

  return row.userId;
}

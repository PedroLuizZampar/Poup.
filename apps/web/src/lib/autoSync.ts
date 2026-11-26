import type { ItemDTO } from "@poup/shared";

/**
 * Quando o app sincroniza sozinho.
 *
 * O sync roda no servidor, com as credenciais Pluggy do dono, dentro do teto de
 * sessenta segundos de uma funcao serverless — e por isso nao ha agendador do
 * lado de la: varrer todos os usuarios numa execucao so nao cabe. Quem dispara e
 * o app do dono, ao abrir, quando ha motivo:
 *
 * - o webhook marcou a conexao como pendente (transacao nova, ou a Pluggy
 *   atualizou o item sozinha); ou
 * - a ultima sincronizacao tem mais de `VELHO_MS`.
 *
 * Conexao com erro de login fica de fora: sincronizar de novo nao resolve, so
 * repete o erro — quem resolve e o dono, no Perfil.
 */

/** A partir de quanto tempo sem sincronizar o app sincroniza ao abrir. */
export const VELHO_MS = 6 * 60 * 60 * 1000;

/** Intervalo minimo entre duas tentativas automaticas, entre abas e recargas. */
export const INTERVALO_MINIMO_MS = 30 * 60 * 1000;

const STATUS_SEM_SOLUCAO = new Set(["LOGIN_ERROR"]);

export function precisaSincronizar(
  items: Pick<ItemDTO, "ownerUserId" | "hasPendingSync" | "lastSyncedAt" | "status">[],
  userId: string,
  agora: number,
  ultimaTentativa: number | null
): boolean {
  if (ultimaTentativa !== null && agora - ultimaTentativa < INTERVALO_MINIMO_MS) return false;

  return items.some((item) => {
    if (item.ownerUserId !== userId) return false;
    if (STATUS_SEM_SOLUCAO.has(item.status)) return false;
    if (item.hasPendingSync) return true;
    if (!item.lastSyncedAt) return true;
    return agora - new Date(item.lastSyncedAt).getTime() > VELHO_MS;
  });
}

const CHAVE = (userId: string) => `poup:autosync:${userId}`;

export function ultimaTentativa(userId: string): number | null {
  const bruto = localStorage.getItem(CHAVE(userId));
  const n = bruto ? Number(bruto) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function registrarTentativa(userId: string, agora: number): void {
  localStorage.setItem(CHAVE(userId), String(agora));
}

/**
 * Os alertas que dependem do calendario (fatura vencendo amanha) mudam sem
 * sync nenhum. Uma checagem por dia basta: a deduplicacao do servidor cuida do
 * resto.
 */
const CHAVE_CHECAGEM = (userId: string) => `poup:alertcheck:${userId}`;

export function checagemDeHojeFeita(userId: string, hoje: string): boolean {
  return localStorage.getItem(CHAVE_CHECAGEM(userId)) === hoje;
}

export function registrarChecagem(userId: string, hoje: string): void {
  localStorage.setItem(CHAVE_CHECAGEM(userId), hoje);
}

import { describe, expect, it } from "vitest";
import { INTERVALO_MINIMO_MS, precisaSincronizar, VELHO_MS } from "./autoSync";

const agora = Date.UTC(2026, 10, 25, 12);
const item = (over: Partial<{ ownerUserId: string; hasPendingSync: boolean; lastSyncedAt: string | null; status: string }> = {}) => ({
  ownerUserId: "ana",
  hasPendingSync: false,
  lastSyncedAt: new Date(agora - 60_000).toISOString(),
  status: "UPDATED",
  ...over,
});

describe("precisaSincronizar", () => {
  it("conexao recente e sem aviso nao sincroniza", () => {
    expect(precisaSincronizar([item()], "ana", agora, null)).toBe(false);
  });

  it("aviso do webhook sincroniza", () => {
    expect(precisaSincronizar([item({ hasPendingSync: true })], "ana", agora, null)).toBe(true);
  });

  it("conexao velha sincroniza", () => {
    const velha = new Date(agora - VELHO_MS - 1).toISOString();
    expect(precisaSincronizar([item({ lastSyncedAt: velha })], "ana", agora, null)).toBe(true);
  });

  it("conexao do parceiro nao conta: sincronizar e com o dono", () => {
    expect(precisaSincronizar([item({ ownerUserId: "bento", hasPendingSync: true })], "ana", agora, null)).toBe(false);
  });

  it("erro de login nao se resolve sincronizando de novo", () => {
    expect(precisaSincronizar([item({ status: "LOGIN_ERROR", hasPendingSync: true })], "ana", agora, null)).toBe(false);
  });

  it("respeita o intervalo minimo entre tentativas", () => {
    const recente = agora - INTERVALO_MINIMO_MS + 1000;
    expect(precisaSincronizar([item({ hasPendingSync: true })], "ana", agora, recente)).toBe(false);
  });
});

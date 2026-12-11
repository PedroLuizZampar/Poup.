import React, { FormEvent, useEffect, useState } from "react";
import type { ApiTokenDTO } from "@poup/shared";
import { createMcpToken, fetchMcpTokens, revokeMcpToken } from "../../lib/api";
import { Card } from "../ui/Card";
import { Field } from "../ui/Field";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { useConfirm } from "../ui/ConfirmDialog";
import { KeyIcon, TrashIcon, CheckIcon } from "../icons/Icons";
import { formatDateTime } from "../../lib/format";

/** O endereço do MCP nesta instalação: a própria origem, que é onde a API atende. */
export function enderecoDoMcp(origem: string): string {
  return `${origem.replace(/\/$/, "")}/api/mcp`;
}

/** O comando que registra o Poup no Claude Code. */
export function comandoDoClaudeCode(origem: string, token: string): string {
  return `claude mcp add --transport http poup ${enderecoDoMcp(origem)} --header "Authorization: Bearer ${token}"`;
}

/**
 * Tokens de acesso do servidor MCP: é o que deixa o Claude (Claude Code, por
 * exemplo) ler as finanças da pessoa para analisá-las. Só leitura.
 *
 * O token aparece uma vez, logo depois de criado, junto com o comando pronto
 * para colar — a API só guarda o hash, então depois disso não há como mostrá-lo.
 */
export function ConectarClaudeSection() {
  const [tokens, setTokens] = useState<ApiTokenDTO[] | null>(null);
  const [nome, setNome] = useState("Claude Code");
  const [criando, setCriando] = useState(false);
  const [revogando, setRevogando] = useState<string | null>(null);
  const [novo, setNovo] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<"token" | "comando" | "link" | null>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const origem = typeof window !== "undefined" ? window.location.origin : "";

  useEffect(() => {
    fetchMcpTokens()
      .then(setTokens)
      .catch(() => setTokens([]));
  }, []);

  async function handleCriar(e: FormEvent) {
    e.preventDefault();
    if (!nome.trim()) return;
    try {
      setCriando(true);
      const { token, apiToken } = await createMcpToken(nome.trim());
      setNovo(token);
      setTokens((atual) => [apiToken, ...(atual ?? [])]);
    } catch (err: any) {
      toast.error(err.message || "Não foi possível gerar o token.");
    } finally {
      setCriando(false);
    }
  }

  async function handleRevogar(token: ApiTokenDTO) {
    const ok = await confirm({
      title: "Revogar token",
      message: `Quem usa "${token.name}" perde o acesso na hora. Não há como desfazer.`,
      confirmText: "Revogar",
      danger: true,
    });
    if (!ok) return;

    try {
      setRevogando(token.id);
      await revokeMcpToken(token.id);
      setTokens((atual) => (atual ?? []).filter((t) => t.id !== token.id));
      toast.success("Token revogado.");
    } catch (err: any) {
      toast.error(err.message || "Não foi possível revogar o token.");
    } finally {
      setRevogando(null);
    }
  }

  async function copiar(texto: string, qual: "token" | "comando" | "link") {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(qual);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie à mão.");
    }
  }

  return (
    <section id="claude" className="scroll-mt-20">
      <Card variant="panel">
        <div>
          <h2 className="font-display font-bold text-base md:text-lg text-text-primary">
            Conectar ao Claude
          </h2>
          <p className="text-xs text-text-secondary mt-0.5 leading-relaxed max-w-prose">
            Deixe o Claude ler suas transações, categorias, faturas e relatórios pelo MCP e te
            ajudar a economizar. O acesso é só de leitura: o Claude não altera nada no app.
          </p>
        </div>

        {/* O caminho do celular e do claude.ai: só o link. O resto (registro,
            login, permissão) o próprio cliente conduz pelo OAuth. */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-text-secondary">
            No app do Claude (celular, web ou desktop)
          </span>
          <p className="text-xs text-text-secondary leading-relaxed max-w-prose">
            Adicione um conector personalizado com este link. O Claude vai abrir o Poup para você
            entrar e permitir o acesso — não precisa de token.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <code className="flex-1 block text-xs break-all p-3 rounded-tile bg-surface-alt/50 border border-border text-text-primary select-all">
              {enderecoDoMcp(origem)}
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void copiar(enderecoDoMcp(origem), "link")}
              iconLeft={copiado === "link" ? <CheckIcon className="w-3.5 h-3.5" /> : undefined}
              className="self-start sm:self-center shrink-0"
            >
              {copiado === "link" ? "Copiado" : "Copiar link"}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-text-secondary">No Claude Code (terminal)</span>
          <p className="text-xs text-text-secondary leading-relaxed max-w-prose">
            Gere um token e rode o comando que aparece.
          </p>
        </div>

        {novo && (
          <div className="flex flex-col gap-3 p-4 rounded-card border border-primary/40 bg-primary-soft/40">
            <p className="text-xs font-semibold text-text-primary">
              Copie agora: este token não aparece de novo.
            </p>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold text-text-secondary">
                No terminal, para o Claude Code:
              </span>
              <code className="block text-[11px] leading-relaxed break-all p-3 rounded-tile bg-surface border border-border text-text-primary select-all">
                {comandoDoClaudeCode(origem, novo)}
              </code>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void copiar(comandoDoClaudeCode(origem, novo), "comando")}
                  iconLeft={copiado === "comando" ? <CheckIcon className="w-3.5 h-3.5" /> : undefined}
                >
                  {copiado === "comando" ? "Copiado" : "Copiar comando"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void copiar(novo, "token")}
                  iconLeft={copiado === "token" ? <CheckIcon className="w-3.5 h-3.5" /> : undefined}
                >
                  {copiado === "token" ? "Copiado" : "Copiar só o token"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setNovo(null)}>
                  Já copiei
                </Button>
              </div>
            </div>

            <p className="text-[11px] text-text-secondary leading-relaxed">
              Endereço do servidor: <span className="font-medium text-text-primary">{enderecoDoMcp(origem)}</span>.
              Outros clientes MCP usam o mesmo endereço com o cabeçalho{" "}
              <span className="font-medium text-text-primary">Authorization: Bearer &lt;token&gt;</span>.
              Trate o token como uma senha.
            </p>
          </div>
        )}

        <form onSubmit={handleCriar} className="flex flex-col sm:flex-row sm:items-end gap-3">
          <Field id="mcp-token-nome" label="Nome do token" className="flex-1">
            <Input
              id="mcp-token-nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              maxLength={60}
              placeholder="Claude Code no notebook"
            />
          </Field>
          <Button
            type="submit"
            variant="primary"
            loading={criando}
            disabled={!nome.trim()}
            iconLeft={<KeyIcon className="w-4 h-4" />}
          >
            Gerar token
          </Button>
        </form>

        {tokens && tokens.length > 0 && (
          <div className="flex flex-col gap-2">
            {tokens.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 p-3 rounded-tile bg-surface-alt/50 border border-border"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text-primary truncate">{t.name}</p>
                  <p className="text-[11px] text-text-secondary tnum">
                    {t.origin === "oauth" ? "autorizado pelo app" : `${t.prefix}…`} ·{" "}
                    {t.origin === "oauth" ? "em" : "criado em"} {formatDateTime(t.createdAt)} ·{" "}
                    {t.lastUsedAt ? `usado em ${formatDateTime(t.lastUsedAt)}` : "nunca usado"}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={revogando === t.id}
                  onClick={() => void handleRevogar(t)}
                  iconLeft={<TrashIcon className="w-3.5 h-3.5" />}
                  className="shrink-0 hover:!bg-error-soft hover:!text-error hover:!border-border"
                >
                  Revogar
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}

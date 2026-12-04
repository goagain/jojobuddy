"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/LocaleProvider";
import type { PublicApiToken } from "@/lib/token-store";

/** Create and revoke the personal access tokens AI clients use to reach /api/mcp. */
export function AccessTokens() {
  const { t } = useI18n();
  const [tokens, setTokens] = useState<PublicApiToken[]>([]);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [endpoint, setEndpoint] = useState("/api/mcp");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const response = await fetch("/api/tokens");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? t("operationFail"));
    setTokens(payload.tokens ?? []);
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("operationFail"));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    setEndpoint(`${window.location.origin}/api/mcp`);
    void run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function create() {
    await run(async () => {
      const response = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? t("operationFail"));
      setCreated(payload.token);
      setName("");
      await reload();
    });
  }

  async function revoke(id: string) {
    if (!window.confirm(t("mcpRevokeConfirm"))) return;
    await run(async () => {
      const response = await fetch(`/api/tokens/${id}`, { method: "DELETE" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? t("deleteFail"));
      setCreated(null);
      await reload();
    });
  }

  const command = `claude mcp add --transport http jojobuddy ${endpoint} --header "Authorization: Bearer ${created}"`;

  return (
    <section className="panel mb-4">
      <p className="display text-[11px] tracking-[0.3em] kicker">MCP</p>
      <h2 className="mb-1 text-xl font-black">{t("mcpTitle")}</h2>
      <p className="mb-3 text-sm muted">{t("mcpHint")}</p>
      <p className="mb-3 text-xs font-bold">
        {t("mcpEndpoint")} <code className="font-mono break-all">{endpoint}</code>
      </p>
      {error ? <p className="mb-3 text-sm font-bold text-rose-700">{error}</p> : null}
      <form
        className="field-row"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <input
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          placeholder={t("mcpTokenName")}
          aria-label={t("mcpTokenName")}
        />
        <button type="submit" disabled={busy || !name.trim()} className="btn btn-violet disabled:opacity-50">
          {t("mcpCreate")}
        </button>
      </form>
      {created ? (
        <div className="nested mt-3 space-y-2 px-3 py-2">
          <p className="text-sm font-bold">{t("mcpCreatedOnce")}</p>
          <code className="block font-mono text-xs break-all select-all">{created}</code>
          <p className="text-xs font-bold">{t("mcpClaudeCommand")}</p>
          <code className="block font-mono text-xs break-all select-all">{command}</code>
        </div>
      ) : null}
      <ul className="mt-3 space-y-2">
        {tokens.map((token) => (
          <li key={token.id} className="nested flex items-center justify-between gap-3 px-3 py-2">
            <span>
              <span className="block text-sm font-black">
                {token.name} <span className="font-mono text-[11px] muted">{token.hint}</span>
              </span>
              <span className="block text-[11px] muted">
                {t("mcpExpires", { date: token.expiresAt.slice(0, 10) })} ·{" "}
                {token.lastUsedAt
                  ? t("mcpLastUsed", { date: token.lastUsedAt.slice(0, 10) })
                  : t("mcpNeverUsed")}
              </span>
            </span>
            <button
              type="button"
              disabled={busy}
              className="text-xs font-bold text-rose-700"
              onClick={() => void revoke(token.id)}
            >
              {t("mcpRevoke")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

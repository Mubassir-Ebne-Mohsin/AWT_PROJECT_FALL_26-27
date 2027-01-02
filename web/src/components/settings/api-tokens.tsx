"use client";

import { useCallback, useEffect, useState } from "react";
import {
  PAT_SCOPES,
  createPersonalAccessToken,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
  type CreatedPersonalAccessToken,
  type PatScope,
  type PersonalAccessTokenItem,
} from "@/lib/api/account";
import { dateText } from "@/lib/report-presentation";

const SCOPE_LABELS: Record<PatScope, { label: string; detail: string }> = {
  "designs:read": { label: "Designs: Read", detail: "List and inspect architectures, templates, and component catalog." },
  "designs:write": { label: "Designs: Write", detail: "Fork, create, and patch designs with optimistic locking." },
  "simulation:run": { label: "Simulation: Run", detail: "Run stateless previews, full simulations, limit sweeps, and diagnosis." },
  "region-lab:read": { label: "Region Lab: Read", detail: "Read multi-region profiles, experiments, and run comparisons." },
  "region-lab:write": { label: "Region Lab: Write", detail: "Fork, patch, and execute Region Lab multi-region runs." },
};

const EXPIRY_OPTIONS = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
  { value: "", label: "No expiration" },
] as const;

type Notice = { ok: boolean; text: string } | null;

function tokenStatus(item: PersonalAccessTokenItem): "Active" | "Revoked" | "Expired" {
  if (item.revokedAt) return "Revoked";
  if (item.expiresAt && new Date(item.expiresAt).getTime() <= Date.now()) return "Expired";
  return "Active";
}

export function ApiTokensSettings() {
  const [tokens, setTokens] = useState<PersonalAccessTokenItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<PatScope[]>([...PAT_SCOPES]);
  const [expiry, setExpiry] = useState<string>("90");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedPersonalAccessToken | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTokens(await listPersonalAccessTokens());
    } catch {
      setNotice({ ok: false, text: "Could not load personal access tokens right now." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function toggleScope(scope: PatScope) {
    setScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setNotice({ ok: false, text: "Give this token a short name (for example, Codex Local)." });
      return;
    }
    if (scopes.length === 0) {
      setNotice({ ok: false, text: "Select at least one scope for the token." });
      return;
    }
    setCreating(true);
    setNotice(null);
    setCopied(false);
    try {
      const minted = await createPersonalAccessToken({
        name: trimmed,
        scopes,
        expiresInDays: expiry ? Number(expiry) : null,
      });
      setCreated(minted);
      setName("");
      setTokens((prev) => [minted, ...prev]);
      setNotice({ ok: true, text: "Personal access token created. Copy it now — it will not be shown again." });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not create personal access token.";
      setNotice({ ok: false, text: msg });
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: string) {
    if (revokingId) return;
    setRevokingId(id);
    setNotice(null);
    try {
      await revokePersonalAccessToken(id);
      const now = new Date().toISOString();
      setTokens((prev) => prev.map((t) => (t.id === id ? { ...t, revokedAt: now } : t)));
      if (created?.id === id) setCreated(null);
      setNotice({ ok: true, text: "Token revoked immediately." });
    } catch {
      setNotice({ ok: false, text: "Could not revoke this token. Try again." });
    } finally {
      setRevokingId(null);
    }
  }

  async function copyCreatedToken() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.token);
      setCopied(true);
    } catch {
      setNotice({ ok: false, text: "Clipboard access was blocked — select and copy the token manually." });
    }
  }

  return (
    <section className="panel stack r2-pad" aria-label="API & MCP Access Tokens" data-testid="api-tokens-section">
      <div className="stack" style={{ gap: 4 }}>
        <h3 className="h3">API &amp; MCP Access Tokens</h3>
        <p className="hint">
          Create scoped <code>sf_pat_…</code> tokens for Codex, Claude Code, Google Antigravity, or Gemini MCP clients.
          Tokens are hashed with Argon2 and can never access AI endpoints, admin controls, or password/token management.
        </p>
      </div>

      {created && (
        <div
          className="panel stack r2-pad"
          role="status"
          data-testid="pat-created-banner"
          style={{ borderColor: "var(--accent, currentColor)", gap: 10 }}
        >
          <p className="small">
            <strong>Copy your new token for &ldquo;{created.name}&rdquo; now:</strong>
          </p>
          <code
            data-testid="pat-secret-value"
            style={{
              display: "block",
              padding: "8px 10px",
              wordBreak: "break-all",
              fontSize: 12,
              background: "var(--surface-2, rgba(127,127,127,0.1))",
              borderRadius: 6,
            }}
          >
            {created.token}
          </code>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-primary" type="button" onClick={() => void copyCreatedToken()} data-testid="pat-copy-btn">
              {copied ? "Copied" : "Copy token"}
            </button>
            <button className="btn" type="button" onClick={() => setCreated(null)}>
              Done
            </button>
          </div>
        </div>
      )}

      <form className="stack" onSubmit={handleCreate} noValidate aria-label="Create personal access token">
        <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="stack" style={{ gap: 4, flex: "1 1 220px" }}>
            <label htmlFor="pat-name">Token name</label>
            <input
              id="pat-name"
              className="r2-input"
              type="text"
              maxLength={80}
              placeholder="e.g. Codex Local MCP"
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-testid="pat-name-input"
            />
          </div>
          <div className="stack" style={{ gap: 4, minWidth: 150 }}>
            <label htmlFor="pat-expiry">Expiration</label>
            <select
              id="pat-expiry"
              className="r2-input"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              data-testid="pat-expiry-select"
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <fieldset className="stack" style={{ border: 0, padding: 0, gap: 6 }}>
          <legend className="small muted">Allowed scopes</legend>
          {PAT_SCOPES.map((scope) => (
            <label key={scope} className="row tight" style={{ alignItems: "flex-start", gap: 8 }}>
              <input
                type="checkbox"
                checked={scopes.includes(scope)}
                onChange={() => toggleScope(scope)}
                style={{ marginTop: 3 }}
              />
              <span>
                <strong>{SCOPE_LABELS[scope].label}</strong>{" "}
                <span className="small muted">— {SCOPE_LABELS[scope].detail}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="row">
          <button className="btn btn-primary" type="submit" disabled={creating} data-testid="pat-create-btn">
            {creating ? "Creating…" : "Create token"}
          </button>
        </div>

        {notice && (
          <p className={notice.ok ? "hint" : "m16-warn"} role={notice.ok ? "status" : "alert"} data-testid="pat-notice">
            {notice.text}
          </p>
        )}
      </form>

      <div className="stack" style={{ gap: 8 }}>
        <h4 className="small muted" style={{ margin: 0 }}>
          Your tokens ({tokens.length})
        </h4>
        {loading ? (
          <p className="small muted">Loading tokens…</p>
        ) : tokens.length === 0 ? (
          <p className="small muted">No personal access tokens yet.</p>
        ) : (
          <ul className="r2-list" data-testid="pat-list">
            {tokens.map((item) => {
              const status = tokenStatus(item);
              return (
                <li
                  key={item.id}
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    padding: "10px 0",
                    borderTop: "1px solid var(--line, rgba(127,127,127,0.2))",
                    flexWrap: "wrap",
                  }}
                >
                  <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                    <div className="row tight" style={{ gap: 8, flexWrap: "wrap" }}>
                      <strong>{item.name}</strong>
                      <code className="small muted">sf_pat_{item.prefix}_…</code>
                      <span className="small muted">[{status}]</span>
                    </div>
                    <p className="small muted" style={{ margin: 0 }}>
                      Scopes: {item.scopes.join(", ")} · Created {dateText(item.createdAt)}
                      {item.lastUsedAt ? ` · Last used ${dateText(item.lastUsedAt)}` : " · Never used"}
                      {item.expiresAt ? ` · Expires ${dateText(item.expiresAt)}` : ""}
                    </p>
                  </div>
                  {status === "Active" && (
                    <button
                      className="btn btn-danger"
                      type="button"
                      disabled={revokingId === item.id}
                      onClick={() => void handleRevoke(item.id)}
                      data-testid={`pat-revoke-${item.prefix}`}
                    >
                      {revokingId === item.id ? "Revoking…" : "Revoke"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

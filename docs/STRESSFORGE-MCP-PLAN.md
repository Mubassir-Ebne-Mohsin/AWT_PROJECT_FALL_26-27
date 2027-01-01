# StressForge MCP Server — Architecture & Implementation Plan

## 1. Objective
Expose StressForge's deterministic queueing engine (`reference-port-v1`), Region Lab multi-region simulator, and NestJS REST API via a zero-dependency **Model Context Protocol (MCP)** server (`mcp/`) so **Codex**, **Claude Code**, **Google Antigravity**, and **Gemini** can run closed-loop architecture optimization (**Inspect → Diagnose → Fork → Stateless Preview Loop → Patch → Durable Verify → Compare**) and hand the user a clickable `http://localhost:3000/designs/<id>` or `http://localhost:3000/region-lab/<id>` URL.

## 2. Hard Design Invariants
1. **Single source of truth:** Thin adapter over StressForge `/v1` HTTP endpoints—never touches Postgres directly and never duplicates simulation math.
2. **Static tool list at startup:** Zero mid-session `notifications/tools/list_changed` mutations (avoids Codex CLI's stale-tool refresh bug).
3. **Zero AI quota burn:** Never invokes `/v1/ai/*` endpoints. Scoped PATs are hard-blocked from `/v1/ai/*`, `/v1/admin/*`, and `/v1/auth/tokens`.
4. **Non-destructive by default:** Exploratory search runs statelessly via `POST /v1/simulation/preview` or `POST /v1/region-lab/validate`; durable changes fork first and enforce `expectedRevision` optimistic locking.
5. **Anti-reward-hacking Pareto scoring:** Every simulation is evaluated against explicit SLO constraints (`maxP95Ms`, `maxUtilization`, `maxErrorRate`) AND a deterministic complexity/over-provisioning penalty so agents cannot cheat with 50× replicas.
6. **8 GB RAM & throttle safety:** `concurrency = 1` FIFO semaphore on all compute endpoints + hard per-session budgets (`maxPreviews`, `maxDurableRuns`, `maxMutations`) + compact `~350-token` digests by default.

## 3. Implemented MCP Surface (`mcp/`)
- **Resources (3):** `stressforge://catalog/components`, `stressforge://catalog/templates`, `stressforge://region-lab/profiles`
- **Core Design Tools (9):** `sf_list_designs`, `sf_get_design`, `sf_diagnose_design`, `sf_preview_candidate`, `sf_what_if`, `sf_fork_or_create`, `sf_apply_patch`, `sf_run_and_verify`, `sf_compare_revisions`
- **Region Lab Tools (7):** `rl_list_experiments`, `rl_get_experiment`, `rl_validate_scenario`, `rl_fork_or_create`, `rl_apply_patch`, `rl_run_and_verify`, `rl_compare_runs`
- **Prompts (2):** `optimize_architecture`, `optimize_region_experiment`

## 4. Scoped Personal Access Tokens (`sf_pat_...`)
- **Migration & Entity:** `1797600000000-PersonalAccessTokens.ts`, `PersonalAccessToken` (`argon2`-hashed secrets with indexed 12-hex prefix lookup).
- **JWT-only Management API:** `POST /v1/auth/tokens`, `GET /v1/auth/tokens`, `DELETE /v1/auth/tokens/:id`.
- **Scopes:** `designs:read`, `designs:write`, `simulation:run`, `region-lab:read`, `region-lab:write`.
- **Guard Enforcement:** `AuthGuard` validates `sf_pat_...` tokens, checks revocation/expiry/suspension, enforces per-route scope mapping, and blocks PAT access to `/v1/auth/*` (except `GET /v1/auth/me`), `/v1/admin/*`, and `/v1/ai/*`.

## 5. Transports & Client Setup
- **Local `stdio` (`mcp/src/stdio.mjs`):** Best for Codex CLI, Claude Code, Google Antigravity, and Gemini CLI on your machine. Supports `STRESSFORGE_PAT` (preferred) or local `STRESSFORGE_EMAIL` + `STRESSFORGE_PASSWORD`.
- **Streamable HTTP (`mcp/src/http.mjs`, `pnpm start:http`):** Exposes `POST /mcp`, `DELETE /mcp`, and `GET /healthz` on `http://localhost:8787/mcp` with `Mcp-Session-Id` isolation, `Origin` validation, `1 MB` payload cap, and per-caller `Authorization: Bearer sf_pat_...` passthrough for remote/cloud clients.
- Print drop-in client configs anytime with:
  ```powershell
  Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\mcp'
  pnpm print-config
  ```

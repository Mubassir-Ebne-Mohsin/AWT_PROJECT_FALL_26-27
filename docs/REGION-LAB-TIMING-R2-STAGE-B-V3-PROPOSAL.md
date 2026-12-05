# Region-Lab Timing Feasibility R2 — Stage B V3 Proposed Packet

> **Status:** `proposed-not-approved-not-executable` (source-only review artifact).  
> **Authorization:** `stageBCompilationAndNativeAuthorized: false`, `stageCPhysicalCampaignAuthorized: false`, `attemptsAuthorized: 0`, `r2ConsumptionLedgerMustRemainAbsent: true`.  
> **Stage 8 Status:** Remains **incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).

## 1. What Stage B V3 Resolves Over V2

Stage B V3 ([timing-feasibility-r2-stage-b-v3.proposed.json](../calibration/region-lab/timing-feasibility-r2-stage-b-v3.proposed.json)) supersedes V2 (`4965b613...`, preserved untouched) after addressing all four Codex V2 review items (`R1`–`R4`) across sequential reviewed checkpoints:

- **R1 / R1a (Accepted by Codex `dee0b619...`):** Exact wire-protocol compatibility with pinned `timing-r2-win32-job-broker-v3.cs` (`cfbade5b...`) and strict raw-Buffer `Array.isArray(reply.remainingPids)` schema validation in `timing-r2-win32-broker-client-v3.mjs` (`1a6974e5...`, untouched in R3/R4).
- **R2 / R2a / R2b (Accepted by Codex `0dd953e3...`):** Anchored `DeadlineTimers` scheduling, cancellable watchdogs, separated expiry/abort -> immutable shared 5,000ms cleanup join -> finalization, and strict affirmative/negative cleanup-hook proof preservation in `timing-r2-stage-b-runner.mjs`.
- **R3 (This checkpoint):** Wired deferred Stage B CLI (`timing-feasibility-r2-stage-b.mjs`) enforcing exact Stage B authorization, packet-to-receipt hash match, full 30-file transitive Stage B source-closure pin verification, compiler pin/flag verification, R2-ledger-absent checks, and routing to Builds #1–#2 + Phases 1–3 with partial evidence persistence on build failure, host-gate block, timeout, or unexpected phase throw.
- **R4 (This checkpoint):** All 10 source-derived Phase 3 native fixture adapters (`timing-r2-stage-b-fixtures.mjs`) with transport-level observed child launch (`13`) and pre-launch rejected RPC (`6`) accounting (never substituting expected counts), check order/identity verification, immediate stop-on-first-failure, and authentic affirmative/negative `onAbort(ctx)` cleanup proofs derived from owned broker shutdown state.

## 2. Exact Command After Separate Owner Stage B Authorization

Only after explicit owner authorization activating `approval.timing-feasibility-r2.json` for Stage B (binding `stageBPacketSha256` to the exact SHA-256 of `timing-feasibility-r2-stage-b-v3.proposed.json`):

```powershell
node --max-old-space-size=192 calibration/region-lab/timing-feasibility-r2-stage-b.mjs --build-and-validate calibration/region-lab/timing-feasibility-r2-stage-b-v3.proposed.json
```

Until then, the CLI fails closed with exit code `2` and `TIMING_R2_STAGE_B_NOT_AUTHORIZED`, leaving zero Stage B binaries and zero R2 consumption ledger.

## 3. Unchanged Build, Host, Containment, and Margin Gates

- **Compiler:** Pinned Framework x64 `csc.exe` (`46809206...`), `/nologo /target:exe /platform:x64 /optimize+ /warnaserror+ /debug-`, `/deterministic` strictly forbidden, zero warnings/stderr, one-build-and-freeze policy, `30,000ms` per-target build watchdog.
- **Host & Wall-Clock Budgets:** `>= 2048 MiB` free RAM pre-phase, `>= 1536 MiB` available during phase, `>= 4` logical CPUs, AC Online required for Phases 1–2, `60,000ms` per-phase watchdog, `180,000ms` total post-build native validation watchdog, `5,000ms` immutable shared cleanup cutoff, `192 MiB` Node heap cap.
- **Sufficient-Margin Gate (Phases 1–2, unchanged):** `session_first <= 600ms`, `session_subsequent max <= 400ms`, `session_subsequent p95 <= 250ms`, `Phase 2 dual-sampler max <= 500ms`, `0` overlaps, `0` operational failures, `0` unresolved containers, and `10/10` Phase 3 checks passing with verified observed counts (`13` child launches, `6` pre-launch rejected RPCs).
- **Exclusive Output Directory (when authorized):** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v3-run-20261201/`.
- **Scope Boundary:** Stage B NEVER runs Stage C 9-cell physical measurements and NEVER creates `timing-feasibility-r2-attempt-consumed.json`.

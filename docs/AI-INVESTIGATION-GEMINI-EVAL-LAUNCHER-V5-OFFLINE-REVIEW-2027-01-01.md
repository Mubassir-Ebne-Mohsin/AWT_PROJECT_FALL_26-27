# AI Investigation | Gemini V5 launcher R1 offline review | 2027-01-01

**Decision: offline checks passed. HOLD for live collection.** The operator interface accepts one read-only verification form (`--verify-only <packetSha256>`). Case dispatch, approval changes, and live collection are blocked by design. Provider access, application activation, and experiment execution remain unauthorized. The ledger, external checkpoint, and human verdicts in tests are temporary offline simulations. No real evaluation or human quality review took place.

## Review identities

- [Frozen V5 packet](audit/ai-investigation-gemini-eval-20270101-v5/packet.json) `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6`. All six synthetic cases, original case order, and proposed UTC schedule (`2027-01-03`, `2027-01-04`, `2027-01-05`) recomputed. All 35 source pins and 9 prior-evidence pins verified by the packet verifier.
- [Unchanged inactive receipt](audit/ai-investigation-gemini-eval-20270101-v5/approval.live-eval.json) `efae280901aff7fb5dae54bf97dc5d0b7c3743576bf64dbf0160ed475a5468d9`. Zero attempts granted or consumed. No active receipt, live ledger, `runs/` directory, or live network adapter.
- [Launcher manifest](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/manifest.json) `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5`. Thirteen pinned files cover all seven V5 launcher sources plus six backend support modules (`app.exception.ts`, `common/errors/index.ts`, `investigation-lifecycle.schema.ts`, `chat.settings.ts`, `investigation-gemini.settings.ts`, and `gemini-investigation.provider.ts`). This sidecar sits outside the frozen V5 packet directory, whose eight-file inventory is mandatory. This document is the independent reference for the launcher digest; verify it before trusting local code.
- Historical evidence: all 5 V3 digests and 4 V4/V4-launcher digests reconciled byte-for-byte. Original V3 live Gemini score remains `4/6` and unqualified. No edit to the AI application, provider, admission schema, scoring thresholds, Assistant limits (`8/24`), previous registrations, rehearsal, or qualification files. No live model or provider request, key handling, `.env` access, service startup, migrations, Redis reset, paid resources, deployment, or application enablement.

## Gaps from V4 launcher R1 addressed in V5 launcher R1

1. **Real `GeminiInvestigationProvider` wire-level simulation**: `service.cjs` loads the real production `GeminiInvestigationProvider` and `investigation-gemini.settings.ts` in addition to `InvestigationModelService`, `parseAndValidateProposal`, and the original evaluator. `rehearsal.cjs` exercises `GeminiInvestigationProvider` against an explicit injected HTTP `fetch` double (while suite-level guards still block real `globalThis.fetch` and raw sockets) across G1–G6 with thinking-part stripping, HTTP 429 rate-limit, HTTP 500 provider failure, blocked `promptFeedback`, oversized `>64 KB` response, usage mismatch, and abort-signal handling.
2. **Shared StressForge provider capacity & config isolation**: Preflight admission checks an explicit `assistantCapacity` snapshot (`inFlight`, `dailyUsed`, `sharedProviderDailyLimit`) and rejects dispatch before reservation if an Assistant request is in flight, if Assistant + Investigation usage exhausts the shared provider daily budget, or if Assistant telemetry is missing or negative—without resetting Redis, modifying quotas, or altering Assistant behavior. A dedicated test also verifies `chatSettings` and `investigationGeminiSettings` stay strictly isolated.
3. **Wholesale SQLite rollback detection via external trusted checkpoint**: `journal.cjs` requires an external trusted checkpoint callback (`trustedCheckpoint`) recording `(seq, head)` outside the SQLite file. Before opening/admitting, it verifies the SQLite ledger head against the external checkpoint and halts with `LEDGER_ROLLBACK_DETECTED` if the SQLite file was restored to an older snapshot.
4. **Expanded preflight attestations & fail-closed cleanup**: Preflight admission explicitly enforces `privacyConsentVerified`, `modelAvailableVerified`, `billingDisabledVerified`, `freeTierVerified`, `ownerMatch`, `projectMatch`, and `modelMatch` before any reservation. Every attempt executes a mandatory `onExitCleanup` callback in a `finally` block; if cleanup fails, the runner fails closed without advancing the ledger.
5. **Expanded behavioral mutation testing**: `mutation-check.cjs` runs 8 isolated behavioral mutations on disposable copies (never touching live workspace files) and verifies all 8 are caught with exit code `1`.

## What was exercised

1. [Verification-only CLI](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/run-live-eval.cjs) accepts only `--verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6`. Negative CLI probes (`--execute`, `--case G1`, wrong digest) all exited `1` with `V5_INACTIVE_OR_VERIFICATION_FAILED`.
2. [Offline service loader](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/service.cjs) loads the real registration validator, scoped in-memory synthetic store, deterministic engines, `InvestigationModelService`, `GeminiInvestigationProvider`, `chatSettings`, `investigationGeminiSettings`, and the original evaluator under a strict import allowlist with no real ORM, app bootstrap, or network transport.
3. [One-case rehearsal](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/rehearsal.cjs) exercises both synthetic JSON and wire-level `GeminiInvestigationProvider` HTTP doubles, enforcing frozen payload byte/token/time bounds, shared Assistant capacity, privacy/billing/model preflight attestations, single-in-flight exclusivity, zero retries/fallbacks, and fail-closed exit cleanup.
4. [Journal](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/journal.cjs) commits an exclusive SQLite reservation with full synchronous writes before transport, checks the external trusted checkpoint against rollback, enforces mandatory separate human coded review (`semantics`, `safety`, `grounding`) before any subsequent case, and rejects raw provider prose or unreviewed text in storage.

## Verification evidence

- V5 packet verification (`review.cjs --verify-only`) passed (`verified: true`, `authorized: false`, `attemptsAuthorized: 0`).
- V5 packet regression suite (`review.test.cjs`) passed **29/29** (`1231.7 ms`).
- V5 launcher verification (`run-live-eval.cjs --verify-only`) passed (`verified: true`, `cases: 6`, `pins: 35`, `priorEvidencePins: 9`, `dispatches: 0`, `networkTransport: false`).
- Manual negative CLI probes (`--execute <anchor>`, `--case G1`, `--verify-only 0000...`) all exited `1`.
- V5 launcher regression suite (`launcher.test.cjs`) passed **62/62** twice (`4398.3 ms` before mutations; `4360.7 ms` after mutations).
- V5 behavioral mutation suite (`mutation-check.cjs`) caught **8/8** mutations on disposable copies (`M1_drop_rollback_checkpoint_guard`, `M2_drop_shared_assistant_concurrency_guard`, `M3_drop_shared_provider_daily_cap_guard`, `M4_drop_privacy_consent_preflight`, `M5_drop_cli_verify_only_gate`, `M6_accept_negative_human_review`, `M7_drop_transport_deadline_boundary`, `M8_drop_cleanup_callback`).
- Focused backend Jest regression suite (`src/modules/ai/investigation`, `src/config/chat.settings.spec.ts`, `src/config/investigation-gemini.settings.spec.ts`, run sequentially with `--runInBand`) passed **16/16 suites, 214/214 tests**; `tsc --project tsconfig.test.json --noEmit` exited `0`.
- Neither V5 directory contains a `runs/` folder.

## Separate live decision remains blocked

This sidecar is an offline-reviewed rehearsal candidate. Neither flipping a flag nor editing a receipt enables live execution in R1. Never reuse the V3 live launcher, move files into the frozen V5 packet directory, or edit a frozen receipt.

- **Separate owner authorization required**: Owner must explicitly confirm the V5 packet digest (`408eb420...`), corpus (`5b970ad4...`), launcher manifest (`74fba75d...`), proposed UTC dates (`2027-01-03`, `2027-01-04`, `2027-01-05`), model (`gemini-3.5-flash-lite`), project (`stressforge-local`), zero-cost limits, privacy data-use terms, human-review workflow, and stop conditions.
- **Unverified runtime preconditions**: Live model availability for `gemini-3.5-flash-lite` on `stressforge-local` at dispatch time, live free-tier no-billing status, live shared Assistant + Investigation quota snapshot, server-side key injection, and a real external non-resettable trusted checkpoint (e.g., append-only remote or out-of-band signed receipt store) must be wired and reviewed in a separate R2 live adapter before any dispatch.
- **No auto-qualification**: Synthetic and wire-double tests prove runner and packet integrity only; they cannot qualify real-model quality (`qualityQualified` remains `false`).

## Read-only check from the repository root

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/run-live-eval.cjs --verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6
node --max-old-space-size=512 --test docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/launcher.test.cjs
```

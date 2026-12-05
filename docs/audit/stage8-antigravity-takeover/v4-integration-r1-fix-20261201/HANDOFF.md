# Checkpoint 1 Handoff (Antigravity -> Codex Review): V4 Integration Finding R1 Fix

- **Date:** 2026-12-01
- **Status:** `READY_FOR_CODEX_CHECKPOINT_REVIEW`
- **Implementation owner:** Antigravity (sole Stage 8 implementation owner per `docs/ANTIGRAVITY-STAGE8-SOLE-OWNER-TAKEOVER-2026-12-01.md`)
- **Reviewer:** Codex (checkpoint review only)
- **Repository HEAD:** `f22701d` (all Stage 8 / V4 work local and uncommitted; zero commit/push)
- **Execution class:** **SYNTHETIC ONLY** — zero native broker/worker OS workloads, zero physical host preflight, zero 9-cell timing screen, zero SQL/database work, zero `.env` reads, zero package installs, zero binary rebuilds.
- **Stage 8 status:** **Incomplete** (latest full reported accuracy result remains 29 passed, 9 failed, 4 inconclusive of 42).

---

## 1. Scope Fixed (Re-Review Finding R1)

Addressed the narrow P1 duplicate-scope rollback identity defect reported in `docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW.md` (`SHA-256: 5ce4d1908ac711eee66240c6a017a59d34a39542a0141a775a4c278513335b7a`):

1. **Identity-bound rollback unregistration on BOTH parent and worker paths (`calibration/region-lab/lib/timing-r1-integration-v4.mjs:33-63`):**
   - Wrapped `opts.onPreResume` in `TimingBrokerSessionV4` so `registeredBinding` (`{ scopeId, containerId, pid, identityToken }`) is recorded **only if** this launch's `onPreResume` actually succeeded.
   - In `onRollback`, before calling `this.coordinator.unregisterVerified(opts.scopeId, info.proof)`, require ALL of:
     - `existing = this.coordinator.containers.get(opts.scopeId)` is present,
     - `registeredBinding` is non-null (so pre-`onPreResume` or failed-`onPreResume` rollbacks can never delete a live container),
     - `info?.scopeId === opts.scopeId`, `typeof info?.containerId === 'string'`,
     - `existing.containerId === info.containerId && existing.containerId === registeredBinding.containerId`,
     - `existing.pid === info.pid && existing.pid === registeredBinding.pid`,
     - `existing.identityToken === registeredBinding.identityToken`,
     - `info?.rolledBack === true && info?.verified === true && isVerifiedExitProof(info.proof)`.
2. **Pre-launch worker duplicate coordinator scope rejection (`calibration/region-lab/lib/timing-r1-integration-v4.mjs:130`):**
   - Added `&& !this.coordinator.containers.has(message.scopeId)` to the `broker-launch` scope guard so a worker launch colliding with a live coordinator scope fails closed with `TIMING_R1_RESOURCE_SCOPE` **before** reserving `inFlight` or issuing any `broker.launch` call.
   - Even under a TOCTOU race where a parent container registers under `scopeId` while a worker's `broker.launch` is already in flight, the identity-bound `onRollback` guard preserves the live parent container untouched in `coordinator.containers`.
3. **Updated static source inventory (`calibration/region-lab/lib/timing-r1-harness-v4.mjs:23-35`):**
   - Added the 3 new R1 verification artifacts (`timing-r1-integration-v4-r1-fix.test.mjs`, `run-r1-fix-checks.cjs`, `mutant-loader.mjs`) to `TIMING_SOURCE_ALLOWLIST_V4` (now **39 pinned files**).

### Honest Assessment of Unchanged Non-Blocking P3 Notes
Per takeover instructions ("do not silently widen the task or claim them fixed without tests"), the two non-blocking P3 notes from `ANTIGRAVITY-V4-CORRECTION-REREVIEW.md` were **deliberately left unchanged** in this surgical checkpoint:
- **R2 (P3):** `ResourceBrokerProxyV4.terminateContainer` / `verifyContainerExited` (`timing-r1-integration-v4.mjs:198-207`) still filter `NaN` deadline inputs to `null` (normal `GuardedHostSamplerV3` callers pass finite numbers or `null`).
- **R3 (P3):** `coordinator.closePorts()` remains a no-op until `session.close()` closes `session.ports`.

---

## 2. Changed & Added Files (Exact SHA-256 Hashes)

| File | Role | Pre-Edit Baseline SHA-256 | Current SHA-256 |
|---|---|---|---|
| `calibration/region-lab/lib/timing-r1-integration-v4.mjs` | Modified (R1 fix) | `f74fe593d6e25dbe1f21455384801d3f492c5f03c1f2aef1019694be86b5edeb` | `2644c7f7c9036999764e06693cc5a5db1b22ed2313d14b098af4dc7b4696231b` |
| `calibration/region-lab/lib/timing-r1-harness-v4.mjs` | Modified (39-file allowlist) | `47d128b07cde0f64059ac991e23e7172bcbb424bd80927858820d8a928b38f1e` | `0d23c3087ee2402f0fa5198f6c8ac17f99271d70fb1c43fceb5864e55947735d` |
| `calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs` | NEW (5 R1 regressions) | — | `9fd019fa89ba1504d9f69bf19ccae9e70296b6f817b768ffbbbae603d195c400` |
| `docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/run-r1-fix-checks.cjs` | NEW (audit runner) | — | `3f6eef4535599eda25461f5fa6e924b75e1eb44f826f43f7fe5ae709b70c8624` |
| `docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/mutant-loader.mjs` | NEW (ESM loader) | — | `f553d56310ec623888053efafb4df395dbb4325dfd78f023dd24d18d3ef8b956` |

### Archived Pre-Edit Baselines & Exclusive Audit Outputs
- `docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/baseline/01-timing-r1-integration-v4.mjs`: `f74fe593d6e25dbe1f21455384801d3f492c5f03c1f2aef1019694be86b5edeb`
- `docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/baseline/02-timing-r1-harness-v4.mjs`: `47d128b07cde0f64059ac991e23e7172bcbb424bd80927858820d8a928b38f1e`
- **Retained initial test-only failure:** `docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/verification.json` (`SHA-256: 706de32ff18f00022fda0c528c9d0953aa1cc11a50add83f1e7c4a06afd1cf22`) — 106/107 passed; Test 3 in `timing-r1-integration-v4-r1-fix.test.mjs:244` failed because `liveFirst.verifyExited({})` already calls `coordinator.unregisterVerified(...)` internally, so a redundant manual second `unregisterVerified` call returned `false`. Fixed only the new test assertion to verify `calls.includes('verify:job-1')`, `unresolvedCount() === 0`, and `session.close().cleanupComplete === true` after `liveFirst.verifyExited({})`.
- **Final complete fresh verification:** `docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/verification-v2.json` (`SHA-256: f04751aff0dee2919e81b8b768da0290143952e5e221e9e862ed1344eb536468`) — **PASSED**.

---

## 3. Verification & Preservation Evidence (`verification-v2.json`)

- **Synthetic test suites (7 files, zero native workloads):** **107/107 PASS, 0 fail**
  - `timing-r1-core.test.mjs` (16), `timing-r1-host-sampler.test.mjs` (18), `timing-r1-harness-v3.test.mjs` (24), `timing-r1-win32-broker-v2.test.mjs` (18), `timing-r1-integration-v4.test.mjs` (14), `timing-r1-integration-v4-correction.test.mjs` (12), NEW `timing-r1-integration-v4-r1-fix.test.mjs` (5).
- **Deliberate in-memory AssertionError mutations:** **9/9 CAUGHT** (`status === 1` + `AssertionError`/`ERR_ASSERTION`):
  1. `R1 rollback identity guard reverted to scopeId-only (parent-vs-parent)` — caught
  2. `R1 rollback identity guard reverted to scopeId-only (worker-vs-parent TOCTOU)` — caught
  3. `R1 worker coordinator duplicate-scope precheck removed` — caught
  4. `cleanup short circuits after lock refusal` — caught
  5. `clean rollback retains busy slot` — caught
  6. `verified rollback keeps ghost coordinator entry` — caught
  7. `truncated output accepted` — caught
  8. `query deadline no longer capped` — caught
  9. `valid foreign container mismatch accepted` — caught
- **Syntax & scoped ESLint:** 3/3 changed/new ESM files clean (`0` errors).
- **Preservation verified:**
  - All **64** frozen/prior hashes (including frozen broker binary `3981d195...`, C# source `145b476f...`, adapter-v2 `324ac41d...`, V4 proposal `4f616fd8...`, V4 receipt `c5a8cb16...`, provenance `ae5ab963...`, V3 modules, 10 diagnostic sources, 22 saved PG artifacts) unchanged.
  - All **6** original reviewed V4 baseline snapshots + **4** unchanged V4 files + prior correction test (`525e4354...`) + prior correction audit (`ca8b6fd2...`) + **2** R1 pre-edit snapshots + both Antigravity review reports/evidence unchanged.
  - Deferred timing receipt (`calibration/region-lab/approval.timing-feasibility-r1.json`, `c43189f5...`): `measurementExecution: "deferred_pending_separate_authorization"`, `attemptsAuthorized: 0`, `attemptConsumed: false`.
- **Live source inventory:** `timingSourcesV4()` returns exact **39** pinned files recorded in `verification-v2.json`.

---

## 4. Call-Order & Cleanup Validity Summary (New R1 Regressions)
- **Worker -> Live Parent collision:** `calls = ['launch:parent-q1:job-1', 'resume:job-1']` unchanged after worker `broker-launch('parent-q1')` rejection (`TIMING_R1_RESOURCE_SCOPE`); zero broker launches attempted; live `job-1` retained (`unresolvedCount: 1`); `session.close()` fails closed (`cleanupComplete: false, unresolvedContainers: 1`).
- **Worker -> Live Parent TOCTOU race:** Rejected `job-1` terminates/verifies (`terminate:job-1`, `verify:job-1`); live parent `job-2` is never terminated/verified and stays in `coordinator.containers` (`unresolvedCount: 1`); `session.close()` fails closed (`cleanupComplete: false`).
- **Parent -> Live Parent duplicate scope:** Rejected `job-2` terminates/verifies (`terminate:job-2`, `verify:job-2`); live `job-1` stays registered (`unresolvedCount: 1`) until `liveFirst.verifyExited({})` executes (`verify:job-1` -> `unresolvedCount: 0` -> `session.close().cleanupComplete: true`).
- **Pre-`onPreResume` non-suspended rollback (`state: 'running'`):** Live `job-1` stays registered (`unresolvedCount: 1`, `session.close().cleanupComplete: false`).
- **Own-scope post-`onPreResume` rollback:** Verified rollback still clears own entry on both worker and parent paths (`cleanupComplete: true`), while negative proof still retains ownership (`unresolvedCount: 1`, `cleanupComplete: false`).

---

## 5. Current Verdict & Next Proposed Task
- **Current Checkpoint Verdict:** Synthetic R1 fix checkpoint is complete and ready for **Codex checkpoint review**.
- **Next proposed task (after Codex accepts Checkpoint 1):** **Checkpoint 2 — Timing-screen package checkpoint** (refresh the historical non-executable measurement draft into a NEW concrete final timing-screen package pinned to the verified 39-file source inventory, frozen broker binary, and 9 deterministic plans for Codex review and separate owner measurement authorization). No physical execution is authorized or started here.

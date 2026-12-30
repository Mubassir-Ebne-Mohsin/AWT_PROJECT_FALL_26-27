# Narrow Shutdown Early-Return Proof Fix Handoff (Win32 Broker V2)

- **Date:** 2026-11-30
- **Basis:** Narrow P1 finding in `docs/ANTIGRAVITY-WIN32-BROKER-V2-REVIEW.md`.
- **Repository HEAD:** `f22701d` (local/uncommitted; no commit/push).
- **Protocol / C# delta:** **NONE** — JS-only adapter & test fix. Prospective V4 proposal (`4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3`) and uncompiled C# 5 source (`145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8`) are unchanged byte-for-byte.
- **Native V2 compilation / execution:** **NOT compiled and NOT executed** (`timing-r1-win32-job-broker-v2.exe` absent).
- **Physical 9-cell timing screen:** **NOT executed / NOT authorized** (`approval.timing-feasibility-r1.json` remains `deferred_pending_separate_authorization`, `attemptsAuthorized: 0`, `attemptConsumed: false`).
- **Stage 8 status:** **INCOMPLETE**.

---

## 1. Updated & New Files (Exact SHA-256)

| Artifact | Path | SHA-256 |
|---|---|---|
| Corrected Node adapter (JS-only shutdown fix) | `calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs` | `8a0b94769d25c6ba9c24d9077f586f4d2c8a84911ca58d74263811d0d6ad3a80` |
| Expanded regression suite (18 tests: 16 prior + 2 focused shutdown tests) | `calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs` | `85d6e581983ab87e87687a5067a0f6f63d0cef53da16a7a0c02467f023a66d54` |
| Fresh exclusive verification runner | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/run-win32-broker-v2-shutdown-fix-checks.cjs` | `7bd650e0c2fdd3d01955bbe42c1659a0e1238beeb63e038bfa65ff6b94fb43cf` |
| Fresh immutable exclusive audit (`{ flag: 'wx' }`) | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-shutdown-fix-checks.json` | `b782a51f0645a806a26ffcd4fd5fd902c6746330b36c13dfcd1e5eb3c6018bfd` |

### Preserved Unchanged V4 / Prior V2 / Frozen V3 Hashes (Verified)
- Prospective V4 proposal: `4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3`
- Uncompiled C# broker V2 source: `145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8`
- Prior V2 audit JSON: `987f947d96e725b04c2e47e2cfbbd640862fe40781b336a103c78f8b6794a0ed`
- Frozen V3 binary: `04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871` (plus all 9 other frozen V3 broker files)

---

## 2. Exact Fix Summary

In `Win32JobBrokerClientV2.shutdown()` (`calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs`):
1. **Never-started client (`!this.child`):** Returns `{ ok: true, neverStarted: true, alreadyExited: false, inBudgetVerified: false, freshVerification: false, historicalInBudgetVerified: false, historicalShutdownProof: null, reason: 'BROKER_NEVER_STARTED' }`.
2. **Already-exited broker WITH cached valid in-budget proof (`this.exited && this.verifiedShutdownEvidence !== null`):** Returns explicitly identified immutable historical evidence (`ok: true, alreadyExited: true, inBudgetVerified: false, freshVerification: false, historicalInBudgetVerified: true, historicalShutdownProof, reason: 'PRIOR_VERIFIED_SHUTDOWN_CACHED'`) without claiming a fresh in-budget verification.
3. **Already-exited broker WITHOUT prior verified proof (`this.exited && this.verifiedShutdownEvidence === null`):** Evaluates remaining cleanup budget (`computeRemainingBudget`) and returns `{ ok: false, alreadyExited: true, exitCode, signal, inBudgetVerified: false, freshVerification: false, historicalInBudgetVerified: false, historicalShutdownProof: null, expiredBeforeShutdown, reason: ... }` — never inferring verification from `!this.protocolFault`, `exitCode === 0`, or process absence.
4. **Live `shutdown()` proof caching:** Freezes and caches `verifiedShutdownEvidence` (write-once) **only** when `completedAtMs < sharedEnd && !this.protocolFault && this.exited === true && this.exitCode === 0 && this.exitSignal === null && reply?.ok === true && reply?.shutdown === true && reply?.allVerifiedEmpty === true && reply?.inBudgetVerified !== false && (reply?.unresolvedCount === undefined || reply.unresolvedCount === 0)`.

---

## 3. Verification Results

- **Synthetic regression suite:** `18/18` PASS (`fail: 0`, zero OS processes):
  - **Test 17:** Reproduces Codex's exact counterexample (`exitCode = 1`, `now = 6000`, `deadline = 5000`, `protocolFault = null` -> `ok: false, inBudgetVerified: false, expiredBeforeShutdown: true, BROKER_EXITED_PROOF_UNAVAILABLE_AFTER_CUTOFF`), unexpected clean `exitCode = 0` without proof before cutoff (`ok: false, inBudgetVerified: false`), and never-started client (`neverStarted: true, inBudgetVerified: false`).
  - **Test 18:** Verifies repeat call after valid in-budget clean shutdown returns frozen historical proof with `inBudgetVerified: false, freshVerification: false, historicalInBudgetVerified: true`; verifies late shutdown (past cutoff), shutdown with `unresolvedCount: 1` / `allVerifiedEmpty: false`, and live abnormal exit (`exitCode: 1`) never claim `inBudgetVerified: true` and never cache historical proof.
- **In-memory assertion fault checks:** `7/7` CAUGHT with `AssertionError` (including new Fault #7 restoring `inBudgetVerified: !this.protocolFault` on `this.exited`, caught immediately by Test 17).
- **Syntax & scoped ESLint:** `node --check` exit `0`, ESLint `0` errors / `0` warnings.
- **Preservation:** `10` frozen diagnostic sources, `22` saved PG artifacts, `19` prior candidates, `9` V1, `9` V2, `10` V3 harness, `3` V2-proposal, `3` V3-proposal, `10` frozen V3 broker files, and `5` unchanged V4/prior-V2 files verified byte-identical.
- **Initial failures:** None on this narrow fix (passed cleanly on first run).

---

## 4. Next Step

Final narrow Codex review of this shutdown early-return fix, after which owner approval for exact prospective V4 packet `4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3` (single compilation/freeze of `timing-r1-win32-job-broker-v2.exe` + isolated controlled native V2 verification only) can be considered.

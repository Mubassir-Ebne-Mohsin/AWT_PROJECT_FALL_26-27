# Corrective Win32 Broker V2 Candidate & Prospective V4 Containment Protocol Delta Handoff

- **Date:** 2026-11-30
- **Basis:** Codex review in `docs/ANTIGRAVITY-WIN32-BROKER-NATIVE-REVIEW.md` (Findings 1–4).
- **Repository HEAD:** `f22701d` (local/uncommitted; no commit/push).
- **V4 Protocol Delta Status:** `proposed-not-approved-not-executable` (`SHA-256: 4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3`).
- **Native V2 Compilation / Execution:** **NOT compiled and NOT executed** (`timing-r1-win32-job-broker-v2.exe` absent; `FROZEN_BROKER_V2_BINARY_SHA = null`; pending Codex review and explicit owner approval of V4 protocol delta `4f616fd8...`).
- **Physical 9-cell timing screen:** **NOT executed / NOT authorized** (`approval.timing-feasibility-r1.json` remains `deferred_pending_separate_authorization`, `attemptsAuthorized: 0`, `attemptConsumed: false`).
- **Stage 8 status:** **INCOMPLETE**.

---

## 1. Submitted Files & Exact SHA-256 Hashes

| Artifact | Path | SHA-256 |
|---|---|---|
| Prospective V4 containment protocol delta JSON | `calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json` | `4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3` |
| V4 containment protocol proposal guide | `docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL-V4.md` | `86f7269b3b3e15c8d52695cef6d432fcaee38b2a5997c30524b6e2365336f087` |
| Corrective C# 5 Win32 Job-Object broker source (uncompiled) | `calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs` | `145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8` |
| Corrective Node parent broker client & `Win32JobContainmentBackendV2` | `calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs` | `2b9b2bc96fa63a40c120de86d6f6261ff7fa78402321d6f24f567c45ce442a1d` |
| Synthetic corrective regression suite (16 tests, zero OS processes) | `calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs` | `d43a83cf722c459acd409ae34c461fdcd828971dc6b3d9bd8b915e1f5ea51659` |
| Exclusive verification runner | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/run-win32-broker-v2-checks.cjs` | `4665e56d486b64a85f77f4ad0909a96db72df00a945a166b9f454049cef8da3e` |
| Immutable verification audit (`{ flag: 'wx' }`) | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-checks.json` | `987f947d96e725b04c2e47e2cfbbd640862fe40781b336a103c78f8b6794a0ed` |

---

## 2. How Each Codex Review Finding (1–4) Is Addressed

1. **[P1] True Pre-Resume Parent Ownership Protocol:**
   - Prospective V4 protocol expands `allowedControlCommands` from 6 to 7 by adding explicit `"resume"`.
   - `HandleLaunch` in `timing-r1-win32-job-broker-v2.cs` creates the Win32 Job Object, spawns `CREATE_SUSPENDED`, calls `AssignProcessToJobObject`, retains `ThreadHandle` / pipe handles inside `ActiveJobs` (`Suspended = true`), does **NOT** call `ResumeThread`, and replies `{ ok: true, state: "suspended", jobId, scopeId, pid, identityToken, preExecutionBound: true, survivesWorkerTermination: true }`.
   - `Win32JobContainmentBackendV2.launchContained` rejects any non-`suspended` reply fail-closed before calling `onPreResume`, runs `await onPreResume(binding)` while the child is suspended, rechecks the shared cleanup cutoff, and only then sends `{ type: "resume", jobId }` (`HandleResume` -> `ResumeThread` -> `{ ok: true, state: "running" }`).
   - Verified in synthetic Tests 2–5 (delayed registration, rejected registration, legacy non-suspended broker rejection, and cutoff expiry during delayed registration; zero `resume` calls and zero child execution before registration succeeds).

2. **[P1] Fail-Closed Verified Rollback (Never Fabricate `rolledBack: true`):**
   - `rollbackJobStrict` never discards `terminate`/`verify` errors or results and requires `termOk && !verifyError && !postExpired && isVerifiedExitProof(proof)` before emitting `rolledBack: true, verified: true`.
   - Failed `terminate`, negative/missing exit proof (`exited: false`, `verified: false`, `descendantsChecked: false`, non-empty `remainingPids`), thrown `terminate` RPC, thrown `verify` RPC, expired cleanup, or unverified failed-launch rollback all report `rolledBack: false, verified: false` and preserve unresolved ownership via `onUnresolved` + `backend.unresolvedRollbacks`.
   - Verified in synthetic Tests 6–9 (reproducing Codex Counterexample #2 as strict rejection regressions).

3. **[P1] Strict Shared Remaining Cleanup Budget Clamping:**
   - Native `timing-r1-win32-job-broker-v2.cs` adds `GetRemainingWaitMsLocked(MaxSingleWaitMs)` clamping `WaitForSingleObject` in `HandleTerminate`, rollback, and EVERY iteration of `HandleShutdown`, plus rechecks `IsCutoffExpiredLocked()` before every subsequent job and before/after proof queries (`HandleVerify` and `HandleShutdown`). Emergency `TerminateJobObject` + `CloseJobHandles` (`KILL_ON_JOB_CLOSE`) still runs on expiry without claiming `inBudgetVerified` or `allVerifiedEmpty`. Adds hardcoded `--mode=controlled-self-test` profile `test_slow_exit_for_cutoff` (forbidden in `--mode=power-query`).
   - Adapter `Win32JobBrokerClientV2` clamps every RPC timer to the remaining shared budget (`computeRemainingBudget`), refuses pre-expired RPCs with zero broker writes, invalidates late-arriving proofs (`lateAfterCutoff: true, exited: false, verified: false, reason: 'CLEANUP_PROOF_LATE_AFTER_CUTOFF'`), and enforces ONE single shared `sharedEnd` deadline across both `shutdown` RPC and process exit wait (never `2 * timeoutMs`).
   - Verified in synthetic Tests 10–12 + static C# 5 contract Test 16.

4. **[P2] Symmetric Immediate 4096-Byte Control Framing:**
   - Native `ReadBoundedLineImmediate` counts exact raw UTF-8 bytes (and rejects `\r`-flooding) and immediately rejects byte 4097 without waiting for `\n`/EOF, emitting `{"ok":false,"reason":"CONTROL_LINE_TOO_LARGE","fatal":true}`, running `EmergencyCleanupAllJobs()`, and exiting fail-closed.
   - Adapter `Win32JobBrokerClientV2.onStdoutData` operates on raw `Buffer` bytes (handling 1-byte fragmentation and split multi-byte UTF-8 accurately via `TextDecoder('utf-8', { fatal: true })`), enforces exact `<= 4096` UTF-8 bytes before `JSON.parse`, and immediately fails closed on oversized unterminated streams (8192 B), oversized complete frames (8226 B), multibyte `>4096` UTF-8 frames with JS `.length < 4096`, invalid UTF-8, and malformed JSON — clearing `rxBuf` to `0` bytes (`rxBufferedBytes === 0`), settling all pending RPCs/job waiters safely, invoking `onProtocolFault`, and destroying broker stdin (`KILL_ON_JOB_CLOSE`).
   - Verified in synthetic Tests 13–15 (reproducing Codex Counterexamples #3A and #3B as strict rejection regressions).

---

## 3. Verification Results, Fault Checks & Retained Initial Failures

- **Synthetic regression suite:** `16/16` PASS (`fail: 0`, zero OS processes spawned).
- **In-memory adapter assertion fault checks (`6/6` CAUGHT with `AssertionError`):**
  1. Removed `state !== 'suspended'` gate before `onPreResume` -> caught by Test 4.
  2. Fabricated `rolledBack: true` on unverified rollback -> caught by Test 7.
  3. Ignored post-receipt cutoff expiry on `verify` -> caught by Test 10.
  4. Used fresh `timeoutMs` instead of `sharedEnd` on `shutdown` exit wait -> caught by Test 12.
  5. Disabled 4096-byte unterminated receive frame cap -> caught by Test 14.
  6. Weakened V4 `proposalSha256` receipt equality check -> caught by Test 1.
- **Faulty V4 proposal variant checks (`6/6` CAUGHT with `AssertionError`):** removed `resume`, launch returning `running`, disabled verified rollback proof, disabled immediate oversize rejection, enabled physical timing campaign, re-enabled forbidden `/deterministic` compiler flag.
- **Syntax & scoped ESLint:** `node --check` exit `0` + ESLint `0` errors / `0` warnings on both `.mjs` files.
- **Preservation (byte-for-byte SHA-256 verified):** `10` frozen diagnostic sources, `22` saved PG artifacts, `19` prior candidates, `9` V1, `9` V2, `10` V3 harness, `3` V2-proposal, `3` V3-proposal, and **all `10` frozen V3 Win32 broker files** (`timing-r1-win32-job-broker.cs` `5e3a98fd...`, frozen `.exe` `04bee4e0...`, provenance `5fe83fa7...`, attempt-1 provenance `d42791b2...`, V3 native audit `6d4e1eed...`) untouched.
- **Retained initial failures fixed during verification:**
  1. Test 2 passed `{}` instead of `null` as `onChunk`; added `typeof onChunk === 'function'` guard in `adapter-v2.mjs` and passed `null` in Test 2.
  2. Tests 10–11 initially advanced virtual clock via `clock.advance()` which triggered the clamped 100ms RPC timer synchronously before the simulated late `emitJson` ran; split Test 10 into 10A (clamped timer firing at `<= 100ms`) + 10B (clock crossing cutoff as reply arrives on same turn -> `CLEANUP_PROOF_LATE_AFTER_CUTOFF`) and updated Test 11 similarly.
  3. Test 15 counted `8227` bytes including `\n` vs `8226` payload bytes; aligned assertion to exact `8226`-byte JSON payload + `\n`.
  4. Runner initially omitted `--test-reporter=tap`, then hit Windows `ENAMETOOLONG` when inlining mutated 20 KB source in `--import data:...`; switched to a tiny env-parameterized in-memory `registerHooks` loader (zero disk mutations).
  5. Fault #6 revealed Test 1 only tested the V3 receipt (which also lacked `brokerV2EngineeringApproved: true`) and did not yet test a receipt with `brokerV2EngineeringApproved: true` + mismatched `proposalSha256`; added that exact assertion to Test 1 and confirmed Fault #6 caught with `AssertionError`.

---

## 4. Honest Boundaries & Next Step

- This checkpoint provides **zero-process synthetic + static contract verification** of the corrective V2 candidate and submits the exact **prospective V4 containment protocol delta (`SHA-256: 4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3`)** for review before activation.
- It does **NOT** compile or execute `timing-r1-win32-job-broker-v2.exe`, does **NOT** replace or overwrite the frozen V3 binary (`04bee4e0...`), does **NOT** establish live native V2 OS containment yet, and does **NOT** execute or request the 9-cell physical timing screen.
- **Next step:** Codex review of the V4 protocol delta (`4f616fd8...`) and corrective V2 candidate, followed by explicit owner approval of V4 packet `4f616fd8...` to compile/freeze `timing-r1-win32-job-broker-v2.exe` once and run isolated controlled native V2 containment verification (before any V4 harness integration or separate physical timing authorization).

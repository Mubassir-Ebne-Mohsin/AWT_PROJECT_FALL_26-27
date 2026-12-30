# Region Lab Stage 8, M4 — Source-Only Corrections for Codex Re-Review Findings R1/F2 & R2/F4 (2026-12-06)

- **Milestone:** `S8-M4` (**ACTIVE**; Stage 8 remains **INCOMPLETE**)
- **Historical measured accuracy:** **29 passed, 9 failed, 4 inconclusive of 42** (unchanged)
- **Execution mode:** Solo, no subagents, **source-only** (`complete: false`, `physicalQualified: false`, `nativeCompiled: false`, `nativeExecuted: false`, `physicalAttempts: 0`)
- **Preservation:** **0** existing test files modified; **256/256** enumerated prior pins unchanged (**237/237** Codex prior union + **19/19** `source-inventory-v2.json` files + `source-inventory-v2.json` `10bf5628...` + `REVIEW3` `1b6d2287...`)
- **Fresh 18-file source inventory:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-r1-r2-20261206/source-inventory-v3.json` (SHA-256 `943a6f53c44b0b5d67c0565331008604dfa923ebef33b84ca769292952d7d05c`)
- **Audit summary:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-r1-r2-20261206/summary-v3.json`

---

## 1. Corrections Applied (Strictly Additive Versioned Stack)

To preserve all 237 prior union pins, all 19 reviewed `source-inventory-v2.json` files, and **zero** modifications to any existing test file (including frozen `pgcpu1-message-transport-v1.mjs`, `pgcpu1-typed-runtime-worker-v1.mjs`, `pgcpu1-acquisition-plan-v1.mjs`, `pgcpu1-acquisition-journal-v1.mjs`, `typed-host.test.mjs`, and `review-corrections.test.mjs`), both remaining P1 findings from `docs/CODEX-TYPED-HOST-F1-F5-REREVIEW-2026-12-06.md` were corrected strictly additively while retaining all now-closed F1, F3, and F5 guarantees:

### R1 / F2 — Declared, armed, observed, retained `pgctl-stop` normal shutdown
1. **Versioned normal-stop launch contract (`pgcpu1-normal-stop-profile-v1.mjs`):**
   - `buildNormalStopProfileV1` and `compileNormalStopContractV1({ plan, normalStop })` prospectively declare and pin `pgctl-stop` (`role: 'native-control'`, `maxInstances: 1`, `timeoutSeconds` in `1..3`, exact fixed command `"<pgctlStart.image>" -D "<plan.cluster.dataDir>" -m fast -t <timeoutSeconds> stop`, exact image/SHA-256/FileId/bytes/environment/dependencies matching `pgctl-start`) bound privately via WeakMap to the V1 plan with canonical `normalStopSha256`.
   - `validateNormalStopJournalV1` enforces the full 6-state ordered handshake (`PLAN_ARMED` -> `CREATED_SUSPENDED_CONTAINED` -> `IDENTITY_BOUND` -> `OWNERSHIP_READY` -> `RESUME_COMMITTED` -> `EXIT_OBSERVED`) within `[cleanupLockedMs, cutoffMs)` with zero identity/container reuse against pre-cleanup roots and `exitCode === 0`.
2. **Native C# 5 V6 (`pgcpu1-acquisition-kernel-v6.cs`, `pgcpu1-acquisition-private-host-v6.cs`):**
   - Removed ad-hoc `DeriveNormalShutdownProfile` and `RunBoundedNormalShutdown` (`using (HeldLaunch ...)`) completely.
   - `Bind()` validates and pins both the 6 V1 profiles and the declared `normalStop` profile + `normalStopSha256`, registering `Profiles["pgctl-stop"]` (`ProfileLimits["pgctl-stop"] = 1`).
   - `op == "create"` creates `pgctl-stop` suspended in its own Job via `HeldLaunch.CreateSuspended(Registry, Profiles["pgctl-stop"], ...)` ONLY when `normalControlFencedQpc == 0 && AdoptedPostgres != null && lockedCutoffQpc > 0`, retaining it in `Leases[key]` and `Registry` with **open handles** until `release`/`shutdown`.
   - `op == "stop-postgres"` (`mode: "normal"`) requires `normalStopLaunchKey` pointing to a retained `pgctl-stop` lease in `Leases`, checks `stopLease.TryExit(...)`, waits within remaining grace for postmaster/Job emptiness, executes safe fallback `StopUntil(dl)` ONLY if processes survive (never calling `Dispose()` and never deleting `postmaster.pid`), and returns `normalShutdownInvoked`, `normalShutdownExitCode`, `normalStopLaunchKey`, `normalStopIdentity`, and `fallbackJobTerminated`.
   - `op == "bootstrap-evidence"` iterates every `Registry.Snapshot()` entry (including `pgctl-stop`) while all handles are still live and open, confirming `Accounting().ActiveProcesses == 0` before `release` / `shutdown` disposes handles.
3. **Full JS lifecycle & sealed capture integration (`pipe-v7`, `provider-v7`, `capture-v4`, `lifecycle-v7`, `bridge-v4`, `session-v4`, `typed-parent-entry-v3`):**
   - `typed-parent-entry-v3.mjs` runs `pgctl-stop` through the full ordered `root('pgctl-stop', cutoff, { allowNormalStop: true, exitDeadlineMs: graceCutoffMs, tolerateExitTimeout: true, tolerateNonZero: true, frameCollector })` handshake (`acquisitionArm` -> `beginCreate` -> `created` -> `readHeldIdentity` -> `registerNative` -> `acquisitionBind` -> `image-start` -> `resume` -> `exit` -> `image-end`) before `stopOwnedPostgres({ mode: 'normal', normalStopLaunchKey })`.
   - If `pgctl-stop` times out at `graceCutoffMs` (`< cutoff`), `provider-v7` / `bridge-v4` return `{ timedOut: true }` without prematurely fencing the bridge/session so `stop-postgres` executes bounded fallback `StopUntil(cutoff)` within the original cutoff while retaining open handles for `rawJobEvidence` and `bootstrap-evidence`.
   - `TypedRuntimeCollectorV2.finalize()` validates `pgctl-stop`'s `start`/`module`/`exit` records with zero `UNBOUND_RECORD`.
   - `lifecycle-v7.finalize()` collects `pgctl-stop`'s `rawJobEvidence` BEFORE `bootstrap-evidence` and BEFORE `release`.
   - `capture-v4.seal(...)` verifies ALL raw TDH frames (including `pgctl-stop` — zero hidden events), verifies real bootstrap Job `totalProcesses === g.lifetimes.length + cleanupRoots.length + 1`, and joins `pgctl-stop`'s child Job limit history alongside frozen `reconcileCoverageGraphV2` and `validateActiveCapProofV3`.

### R2 / F4 — Identity-bound observed transport V2 wrapping actual `PgCpu1MessageTransport` V1
1. **`pgcpu1-message-transport-v2.mjs` (`PgCpu1ObservedMessageTransportV2`):**
   - Wraps the **actual frozen `PgCpu1MessageTransport` V1** class over an observed `MessagePort` proxy bound to `expectedIdentity`.
   - `beginExpectedClose({ identity, deadlineParentMs })` verifies identity and latches `preCloseFailure = true` if V1 had already failed or closed before expected close was armed (never cleared).
   - `observeAuthenticatedExit({ identity, exit, deadlineParentMs, clock })` verifies identity + exit record, calls V1 `inner.observeExit()` (settling/rejecting any pending RPCs as `'worker-exited'`), and **explicitly joins the port `'close'` event bounded by `deadlineParentMs`** — eliminating callback-ordering races across synchronous close, asynchronous close, and close-during-`worker.terminate()`.
   - Preserves `rawTransportFailed: raw.failed` honestly while exposing `genuineFailure` (`protocolFailure || unexpectedClose || preCloseFailure || portCloseJoinTimedOut || ...`), `closeClassification`, `portClosed`, and `unresolvedCount`. Unexpected early port close, `messageerror`, reply/protocol faults, pending/unconfirmed RPCs, and port-close join timeouts remain `failed: true` permanently.
2. **`pgcpu1-typed-runtime-worker-v2.mjs` + `session-v4.mjs` + `typed-parent-entry-v3.mjs`:**
   - `worker-v2` wires `PgCpu1ObservedMessageTransportV2` onto `ports.driver.port1`, arms `beginExpectedClose` before `worker.terminate()`, calls `observeAuthenticatedExit` on exit, and returns `transportSnapshot`.
   - `session-v4` and `typed-parent-entry-v3` require `transportEvidenceVerified === true && transportFailed === false && portClosed === true && unresolvedRpc === 0 && exitObserved === true && exitThreadId === threadId && [0, 1].includes(exitCode)`.

---

## 2. Verification & Honest Failure/Fix Record

- **ESM syntax (`node --check`):** **16/16** new `.mjs` files pass.
- **New regression suite (`calibration/region-lab/test/pgcpu1-typed-host-v3/r1-r2-corrections.test.mjs`):** **9/9 passed** (`0` failed, `0` cancelled), covering R1/F2 full ordered `pgctl-stop` lifecycle, premature-disposal failure, hanging-helper bounded fallback, `capture-v4` sealed TDH/Job join without hidden events, native V6 TEXT invariants, real `PgCpu1MessageTransport` V1 over EventEmitter ports (sync, async, during-terminate, unexpected early close, `messageerror`, pending RPC, join timeout, abnormal exit 7, missing exit), preserved F1/F3/F5 checks, and full 73s+5s coordinator cell replay.
- **Full combined offline suite (`combined-tests-v3.txt`):** **521/521 passed across all 19 files** (`0` failed, `0` cancelled, `0` skipped, `5.84 s`).
- **Source-fault mutation checker (`check-pgcpu1-typed-host-v3.mjs` -> `source-faults.json`):** **18/18 detected** (**16/16** JS behavioral verified with `node --check` + **2/2** native C# TEXT-only assertions; `0` missed, `0` timeouts, `0` cancelled, `0` import errors).
- **Enumerated prior pins (`prior-pins-enumerated.json`):** **256/256 unchanged** (`0` faults): all **237** Codex `prior-union.json` paths + all **19** `source-inventory-v2.json` files (`10bf5628...`) + `REVIEW3` (`1b6d2287...`).
- **Initial failures found & fixed (honest log):**
  1. Initial new-fixture wiring used `observer.start` instead of `observer.open`/`armBroker` and mismatched `createRuntimeThreadClientForTestV1` port shape (`2/9` -> fixed in new `v3/fixture.mjs`).
  2. Native V6 `doesNotMatch(/RunBoundedNormalShutdown/)` matched a `//` header comment (`3/9` -> stripped comments in `r1-r2-corrections.test.mjs`).
  3. Hanging `pgctl-stop` test exposed a **real integration defect**: `lease.exit` throwing on grace timeout fenced `bridge-v4` and `session-v4` before `stop-postgres` could run fallback `StopUntil(cutoff)` -> added `allowGraceTimeout` for `pgctl-stop` in `provider-v7`, `bridge-v4`, and `typed-parent-entry-v3`.
  4. `capture-v4` seal test exposed a **real bootstrap Job accounting discrepancy**: real Windows `selfJob.TotalProcesses` includes `pgctl-stop` (`g.lifetimes.length + cleanupRoots.length + 1`), exceeding frozen `validateActiveCapProofV3`'s `g.lifetimes.length + 1` -> updated `capture-v4.mjs` to enforce the exact real count and strict `< 1025` bound before projecting to frozen `validateActiveCapProofV3` for all remaining invariants.
  5. Initial mutation run detected **11/18** (`R1-01`, `R1-02`, `R1-03`, `R1-05`, `R1-06`, `R1-08`, `R2-07` survived due to missing negative tests or dual-branch masking) -> added focused negative/dishonest-host cases and `scope.heldWorkloadEvidenceConsistent === false` checks in `r1-r2-corrections.test.mjs` -> **18/18 detected**.

---

## 3. Exact 18-File Fresh Source Inventory (`source-inventory-v3.json`, SHA-256 `943a6f53c44b0b5d67c0565331008604dfa923ebef33b84ca769292952d7d05c`)

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `calibration/region-lab/native/pgcpu1-acquisition-kernel-v6.cs` | 35142 | `a4c35d6dda9128c4a8fd8cf74a024cc7085459ed4db8110a1a778e74b154b067` |
| `calibration/region-lab/native/pgcpu1-acquisition-private-host-v6.cs` | 34484 | `a082201d393cb81efd390d1d107db8a4ca7015d65971f9af8526820f1289f638` |
| `calibration/region-lab/lib/pgcpu1-normal-stop-profile-v1.mjs` | 8709 | `ab0508347c8b44943423c56b1e642c6eef546633c1542d34e64945cf21106549` |
| `calibration/region-lab/lib/pgcpu1-acquisition-private-pipe-v7.mjs` | 18162 | `fa2736beecd3c732233d2fd060806e789a9d8450d36d82003932a3d7c70b10f9` |
| `calibration/region-lab/lib/pgcpu1-acquisition-host-provider-v7.mjs` | 14746 | `3c0525bad20458e3846f278acb6cf6cff0a7dbb9a58f9a67b349b7e888732f88` |
| `calibration/region-lab/lib/pgcpu1-coverage-capture-v4.mjs` | 13016 | `ed9cd30338f857d38317dcb3154dce510cd2b030c7e6612ce3a7a752922cc150` |
| `calibration/region-lab/lib/pgcpu1-coverage-provider-lifecycle-v7.mjs` | 9887 | `bf1096287c6aeaaa3a0dec6b1c335f55e06e326c2f2a01dc20ff88ce840008bf` |
| `calibration/region-lab/lib/pgcpu1-observer-provider-bridge-v4.mjs` | 9051 | `b1623f443ebaa2e8fff147d438d427fea5a6c80fdb70ea7a26f956bb6e37b99b` |
| `calibration/region-lab/lib/pgcpu1-message-transport-v2.mjs` | 7150 | `4831f3e8ae49c04841039a5fd744a8f29ca7e3ee0bcf63129ef103369eef889c` |
| `calibration/region-lab/lib/pgcpu1-typed-runtime-worker-v2.mjs` | 10948 | `77c32aa685492c5286a5db8720fa2a4ede0056fd9564150b62f75cf63e8f87ee` |
| `calibration/region-lab/lib/pgcpu1-typed-campaign-session-v4.mjs` | 29753 | `5c006c996b0db56af974c5daa4c64fb5e1e6e30f6cce5f86a6d7f8722d1d7169` |
| `calibration/region-lab/lib/pgcpu1-typed-parent-entry-v3.mjs` | 37055 | `c6d12f6349733bbc562ca8fba0e0c2346357db46a1795973be2cf19653332563` |
| `calibration/region-lab/lib/pgcpu1-typed-campaign-result-v3.mjs` | 2515 | `af4906627d79b1330375c85fadf40b0727934973b3f4f593664fbbf76c2dba3e` |
| `calibration/region-lab/lib/pgcpu1-typed-campaign-cell-v4.mjs` | 3574 | `24a2a397367d47aebac79f37b85b74668d3b2e346485f1f0dfd10e290904974c` |
| `calibration/region-lab/lib/pgcpu1-observed-campaign-v5.mjs` | 11168 | `e9380e6bdb183bac5c563a0ddf481a3ceaa9daa4edbf07170e7b2f8b67a35b9e` |
| `calibration/region-lab/test/pgcpu1-typed-host-v3/fixture.mjs` | 40480 | `fefdbcdaa43b36ba899be16f5d215296ad71b63c8701e04913859d67fafb2b8d` |
| `calibration/region-lab/test/pgcpu1-typed-host-v3/r1-r2-corrections.test.mjs` | 38894 | `3b0fa4e6ca8aaa51cb18d2d1e931083ee60dc7233bc88ac5c5e3245bfd2fc0d4` |
| `calibration/region-lab/tools/check-pgcpu1-typed-host-v3.mjs` | 12448 | `3bbc74c49517c62853677d73b027dc08187869239d9ef67daf379928f25808cc` |

---

## 4. Next Step & Boundaries

- **Next:** Codex narrow independent re-review of R1/F2 and R2/F4 against `source-inventory-v3.json` (`943a6f53...`).
- **Boundaries honored:** No native compilation/loading/execution, no real Workers, no PostgreSQL/SQL, no ETW, no preflight, no receipt activation, no fitting, no measurements, no package acceptance, no commit, and no push. `S8-M4` remains **ACTIVE**; Stage 8 remains **INCOMPLETE**.

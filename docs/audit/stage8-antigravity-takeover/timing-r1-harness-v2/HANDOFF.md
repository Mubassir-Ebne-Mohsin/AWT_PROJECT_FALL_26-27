# Stage 8 Corrective Checkpoint Handoff — `timing-feasibility-r1` V2 Harness Engineering (Synthetic Only)

**Date:** 2026-11-30  
**HEAD:** `f22701d` (all changes local/uncommitted; no commit, push, SQL, physical timing probe, live Node worker, or real PowerShell process executed)  
**Approved packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`)  
**Authorization receipt:** `calibration/region-lab/approval.timing-feasibility-r1.json` (`engineering: true`, `measurementExecution: "deferred_pending_separate_authorization"`, `attemptsAuthorized: 0`, `attemptConsumed: false`)  
**Immutable audit artifact:** `docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/timing-r1-harness-v2-checks.json` (`SHA-256: bffb545e063d6c1ef48272bc4241e2e744ba468ab293de8d2960f7f86ecaff19`)

---

## 1. Resolution of Codex Blocking Review (`docs/ANTIGRAVITY-TIMING-R1-HARNESS-REVIEW-CHANGES.md`)

All 5 blocking findings and all 4 pre-run checklist items are addressed in a **separate versioned V2 candidate**, preserving all V1 sources, prior reviewed modules, tests, and evidence byte-for-byte:

1. **High #1 — Native descendant/exit proof fails closed & authorization before every spawn (`timing-r1-native-v2.mjs`):**
   - `createOwnedChildScopeV2` requires `receipt` and enforces `authorization(receipt, { physical: kind === 'physical' })` before any validation or spawn.
   - `child.on('error')` NEVER marks `rootClosed` or `rootExited`; close/exit and error states are tracked separately.
   - Real default proof path (without a verified containment provider) sets `treeBounded: false` and fails closed with `{ exited: false, verified: false, descendantsChecked: false, remainingPids: [child.pid], reason: 'DESCENDANT_PROOF_UNAVAILABLE' | 'ERROR_NOT_EXIT' }`; it never manufactures `exited: true, remainingPids: []`.
   - `terminateOwnedTree` runs tree termination FIRST (even if `rootClosed` is already true so surviving descendants are cleaned up without racing loss of the root process-tree identity), and only then kills the root handle if `!rootExited`.
   - Physical mode in `createOwnedChildScopeV2` and `GuardedHostSamplerV2` fails closed with `TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE` BEFORE spawning unless a verifiable OS containment provider (`treeBounded: true`, `survivesWorkerTermination: true`, `(pid, identityToken)` binding) is supplied.
2. **High #2 — Origin/generation-bound resource capture freshness (`timing-r1-collector-v2.mjs`):**
   - `commonResources` binds `sampleOrigin === resourceWorkerTimeOrigin`, `generation === resourceWorkerGeneration`, and `role === 'common'`; `parentResources` binds `parentTimeOrigin`, `parentSamplerGeneration`, and `role === 'parent'`.
   - Delivery freshness and final capture freshness use explicit origin-aligned epoch coordinates `(parentTimeOrigin + parentReceivedAt) - (sampleOrigin + memoryCapturedAt) <= 2000` and `(parentTimeOrigin + endParent) - (last.sampleOrigin + last.memoryCapturedAt) <= 2000` (never naive relative-clock subtraction across distinct origins).
   - Pre-anchor capture freshness is rechecked at anchor (after echo readiness and the begin/anchor handshake) on both the resource worker's single clock (`workerAnchorAt - pre.memoryCapturedAt <= 2000`) and origin-aligned epoch coordinates, aborting with `PREFLIGHT_STALE_AT_ANCHOR` if stale.
3. **High #3 — One immutable shared 5000 ms cleanup deadline + containment survival across worker termination (`timing-r1-collector-v2.mjs`, `timing-r1-workers-v2.mjs`, `timing-r1-native-v2.mjs`):**
   - `collectTimingCellV2` establishes one shared `cleanupDeadlineParent = cleanupStartParent + 5000` enforced across `parentSampler.close`, `workers.resource.close`, `workers.echo.close`, bounded worker `terminate()`, and parent-owned `OwnedContainmentRegistry.terminateAndVerifyAll`.
   - No new cleanup action starts after `cleanupDeadlineParent`; worker `terminate()` is never unbounded and never fakes `exited: true` on timeout.
   - Forced resource-worker termination invokes parent-owned `OwnedContainmentRegistry` cleanup inside the same 5000 ms budget so orphaned child trees are terminated and verified, while still marking cell `cleanupComplete: false` (`inconclusive`).
4. **Medium #4 — Approved worker-owned common-monitor schedule + disclosed anchor handshake (`timing-r1-workers-v2.mjs`, `timing-r1-collector-v2.mjs`):**
   - Resource worker owns periodic `DeadlineTimers` for ticks `1000..14000 ms` after a disclosed bounded `anchor`/`anchored` RPC combined with echo `begin`/`begun` inside the unchanged `<= 10 ms` `maxBeginHandshakeMs` budget.
   - Resource worker pushes `resource-sample` and `resource-skipped-tick` asynchronously; parent schedules ZERO timers and sends ZERO `sample` RPCs for common monitoring, and legacy `'sample'` commands are rejected with `UNKNOWN_MESSAGE_TYPE`.
5. **Medium #5 — Complete timer-chain preservation, lineage validation, and exact whole-record/byte accounting (`timing-r1-collector-v2.mjs`):**
   - Raw preserves every `arm` (including `targetParent`), `callback`, `cancel`, `cellEndTrace`, `unmappedTimerRecords`, and `timerLedgerSummary` without repairing raw records.
   - `validateTimingCellV2` validates kind/sequence/monotonic instants, exact initial (`max(0, target - armAt)`) and rearm (`max(1, ceil(target - armAt))`) requested delays, callback ordering, early-wakeup rearms, cancellation records on settled messaging roots, `cell-end` completion, and joins to `finalDispatchCallbackParent` / `clientTerminalParent` / `endParent`.
   - `countRawRecordsV2` accounts for every root plus every arm, callback, cancel, cell-end entry, unmapped record, resource sample, memory sample, skipped tick, and worker error against the approved `400,000` record and `64 MiB` (`67,108,864` byte) limits.
6. **Pre-run checklist items:**
   - `TIMING_SOURCE_ALLOWLIST_V2` explicitly pins 17 files including transitive local dependencies, pinned `pg-stability-native.mjs` reference, core/sampler/v2 test files, and the v2 verification runner.
   - `runTimingCampaignV2` attaches `authoritativeState` on post-registration/post-ledger exceptions and `timing-feasibility-v2.mjs` consults `readAuthoritativeRunState()` on disk so `started` and `attemptConsumed` are never misreported and partial evidence is preserved.
   - Raw-budget wording corrected to approved `64 MiB` (`67,108,864` bytes; smaller injected limits are used only in deterministic refusal tests).

---

## 2. Created V2 Files and SHA-256 Hashes

| File | SHA-256 |
| --- | --- |
| `calibration/region-lab/lib/timing-r1-native-v2.mjs` | `93fadb37ea3f89b53c5947728f2dfda7b4f7224fe67b61e0e85a1c079cea9aed` |
| `calibration/region-lab/lib/timing-r1-workers-v2.mjs` | `d678a4075cccda06d610a25d78d01d8444248ed45080bf8d2e43e20484e6e4f8` |
| `calibration/region-lab/lib/timing-r1-resource-worker-v2.mjs` | `2380e366c77654a05dac98fde1e099a009e50f4008c52bcc536026d859ef64fa` |
| `calibration/region-lab/lib/timing-r1-echo-worker-v2.mjs` | `5044a164de85bcc8bdd8227e78dc35669f038ef69e1aad539a55852b693ca5a9` |
| `calibration/region-lab/lib/timing-r1-collector-v2.mjs` | `a0f7701b17e1f4a75d39a16989c15b11e74243fd8f8e207c5d8b9157b03ff8f7` |
| `calibration/region-lab/lib/timing-r1-campaign-v2.mjs` | `1a3b9408787d614c998e03bf0fb3d16ec9bcb7a941d3218aea1936b354f15d8c` |
| `calibration/region-lab/timing-feasibility-v2.mjs` | `b7a7d0de4e390f08578041cf4c9d2cddb1568bcf58ac4c10aa8db3fe4adeea24` |
| `calibration/region-lab/test/timing-r1-harness-v2.test.mjs` | `242580ef340ef95613a5e48593c15f34481ccd2ed739b5c04a0aa21b9b313d21` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/run-timing-r1-harness-v2-checks.cjs` | `d46890b316adbb8a00608809d8bcf0c011a67a3630fa41c951540f6dee1825ea` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/timing-r1-harness-v2-checks.json` | `bffb545e063d6c1ef48272bc4241e2e744ba468ab293de8d2960f7f86ecaff19` |

---

## 3. Verification Results, Fault Checks & Retained Initial Failures

- **Reproduction command (fresh exclusive path required):**
  ```powershell
  node docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/run-timing-r1-harness-v2-checks.cjs . <fresh-nonexistent-output.json>
  ```
- **Synthetic test suite:** **72/72 passed** (`16` unchanged core + `18` unchanged sampler + `18` preserved v1 + `20` new v2 rejection/boundary tests; exact count `72` asserted, exit `0`).
- **Targeted in-memory fault checks (10/10 caught with `AssertionError`, exit `1`, zero disk mutations):**
  1. `native scope authorization guard removed` -> `AssertionError` (`/TIMING_R1_ENGINEERING_APPROVAL/` vs `TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE`)
  2. `default proof manufactures exited:true without containment` -> `AssertionError` (`actual: true` vs `expected: false`)
  3. `error event falsely marks rootClosed and rootExited` -> `AssertionError` (`actual: true` vs `expected: false`)
  4. `terminateOwnedTree skips tree kill when rootClosed` -> `AssertionError` (`actual: false` vs `expected: true`)
  5. `resource worker omits periodic worker-owned tick arming` -> `AssertionError` (`common: missing planned tick`, `actual: false` vs `expected: true`)
  6. `validator omits delivery capture-age freshness check` -> `AssertionError` (`actual: false` vs `expected: true`)
  7. `collector omits pre-anchor stale freshness recheck at anchor` -> `AssertionError` (`actual: null` vs `expected: 'PREFLIGHT_STALE_AT_ANCHOR'`)
  8. `validator omits timer-chain arm/callback validation` -> `AssertionError` (`actual: false` vs `expected: true`)
  9. `collector omits shared 5s cleanup deadline guard` -> `AssertionError` (`actual: false` vs `expected: true`)
  10. `campaign drops authoritativeState on post-ledger exception` -> `AssertionError` (`expected authoritativeState on post-ledger error`)
- **Syntax & scoped ESLint:** **8/8** new V2 ESM files clean (`syntaxStatus: 0`, `lint: []`).
- **Preservation verified byte-for-byte:** `10` frozen diagnostic sources, `22` saved PG measured artifacts, `19` prior reviewed candidates, `9` v1 harness candidate files, and v1 audit SHA-256 `91decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa`.
- **Retained initial failures & fixes:**
  1. Initial v2 test run failed 9/18 tests with `PREFLIGHT_RESOURCE_INVALID`: `GuardedHostSamplerV2` defaulted `systemRoot` to `process.env.SystemRoot` (`C:\WINDOWS` uppercase on Windows) while `makeSyntheticSampler` left `createOwnedChildScopeV2` at default `'C:/Windows'`, causing `FIXED_POWER_SPEC` mismatch; passed explicit `systemRoot: 'C:/Windows'` in the synthetic fixture.
  2. Second test run passed 16/18; Tests 14 & 17 failed because `VirtualClock` `'subms-early'` stepped `req - 0.01` then `+0.005`, settling in 2 rearms instead of exceeding `128`; updated fixture to `req - 0.9` with `0.005` rearm step to reliably hit `TIMING_R1_REARM_CAP`.
  3. Initial runner run passed 72/72 tests and 9/10 faults; Fault #10 exited `1` with `TypeError` instead of `AssertionError` when accessing `caught.authoritativeState.started` on `undefined`; strengthened Test 18 with `assert.ok(caught.authoritativeState, ...)`.
  4. Next runner run passed 72/72 tests and 10/10 faults; scoped ESLint flagged 4 unused variables in `timing-r1-harness-v2.test.mjs`; removed them and reran clean (exit `0`).

---

## 4. Limitations & Next Step

- **Synthetic limitations retained:** Synthetic containment providers and virtual clocks do **not** verify OS-level Windows child-tree containment, real Node `worker_threads` IPC/GC behavior, real PowerShell query overhead, or physical host timer feasibility (`<= 5 ms` p99 / `<= 50 ms` max).
- **Physical containment fail-closed note:** `GuardedHostSamplerV2` and `createOwnedChildScopeV2` intentionally refuse physical spawning (`TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE`) unless an OS-verifiable containment backend surviving worker termination (e.g., Windows Job Object handle) is integrated and reviewed; no PID-only fallback is fabricated.
- **Next step:** Codex review of this V2 corrective engineering checkpoint. Do **not** run or request authorization for the physical timing screen yet. **Stage 8 remains incomplete.**

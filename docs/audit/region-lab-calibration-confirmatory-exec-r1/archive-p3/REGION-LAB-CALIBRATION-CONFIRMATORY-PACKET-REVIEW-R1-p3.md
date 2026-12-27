# STRESSFORGE — Region Lab Confirmatory Runner Remediation & Inactive Packet P3 Review (`R1-P3`)

**Date:** 2026-12-26  
**Status:** **INACTIVE / BLOCKED** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p3`  
**Packet SHA-256:** `7a18405163a4d879285125d0771ba1d406d361990bd38e82363cfc46b8363f09`  
**Main Approval Receipt (INACTIVE):** `a3ff1cce855e9123ec0b93f9f04672004b436999e1af211ff3a097e085058eb0` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`)  
**Supersedes:** P2 packet `rl-sv-confirmatory-r1-p2` (`3816544dc2dda1bb4221f6849a2eca49ad2e7da9a2221998763fd68a50c6bbc1`, archived under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p2/`, manifest `2cd3744914e033bf86e8964cd90f20e6c819257c3105abc4800eae963cbc6321`)

No live execution, engine simulations, physical captures, drift probes, native compilation/loading, live launcher wiring/invocation, real attempt consumption, receipt activation, gate changes, commits, or pushes were performed.

---

## 1. Before / After Reproduction of Both P2 Defects

Both P2 defects were reproduced pre-fix against the unmodified P2 modules in disposable temporary stores and retained in `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p2-defects.json` (`f3067be3afa3b241c3f236453bd4209879562bb2608cbfff3d506c0423f215c0`):

| Defect | Before (P2 unmodified) | After (P3 fixed) |
|---|---|---|
| **A. Empty-store false completion** | Supplying `retainedRoleKeys = new Set(all252Keys)` on an empty store with a throwing engine returned `status: 'VERIFIED_COMPLETED'`, `stopReason: 'ALL_252_RECORDS_COMPLETE'`, `attemptConsumed: true`, `skippedCount: 252`, `processedCount: 0`, `persistedRecordCount: 0`, `engineCalls: 0`. | Rejected preflight with `RETAINED_ROLE_KEYS_MISMATCH_DISK`, `attemptConsumed: false`, `engineCalls: 0`, attempt file absent, rejected transcript isolated under `process-evidence/rejected/` (Test 13). |
| **B. Unsupported 22 ms storage assumption** | `buildConfirmatoryPhysicalPlan()` admitted `C=20, V=20` (`totalUnits: 26`, `maxRateRps: 40`) without verifying 64 MiB storage. Static P2 estimate reported `59.37 MiB` at `22 ms` and `64.20 MiB` at `20 ms`. | No hard-coded 22 ms cutoff; actual locked 4x fits are re-verified against all 8 fitting segments, C/V rates are derived separately, exact 18 held-out plans are generated, and full execution-order storage admission runs before `heldout-1` (and before subsequent batches/offline slots) using actual disk bytes. `25/25`, `22/22`, `20/20`, `20/25`, and `25/20` ms admit inside 64 MiB; `15/15` ms rejects preflight with `shortfallBytes: 5,442,185` while preserving all fit evidence and leaving `attempt.heldout-1.json` absent (Tests 17, 19, 20). |

### Why P2 Static Estimates Differed from P3 Exact Execution-Order Bounds

1. **Serialized `plan.json` size:** Exact compact JSON uses actual numbers (e.g., constant `C` has 2-char `targetMs: 20` and 1-char `stubTargetMs: 5` ≈ `83 B/arrival`), whereas P2's static formula charged `115 B/arrival + 2,048 B/capture` (`~3.11 MB` higher at `22 ms`, `~3.38 MB` higher at `20 ms`).
2. **Transient overlap timing:** P2 added `maxSingleCaptureRoots × 405 × 2 + 65,536 B` on top of the post-study persistent total (after all 26 captures *and* all 252 offline records), triple-counting the largest capture's rows and overlapping capture-26 transient `stdout` with post-study offline records.

### P2 Write-Boundary Enforcement Audit vs P3

| Bound | P2 enforcement | P3 enforcement |
|---|---|---|
| `405 B` row ceiling (`RULES.maxRowBytes = 2,048 B` preserved) | Helper only (unused by writer) | Enforced in `writePhysicalCollection()` and `createBoundedStdoutWriter().writeRow()` |
| `115 B` arrival & exact `plan.json` size | Not enforced at write time | Enforced in `generateConfirmatoryCapturePlan()` and `writePhysicalPlan()` |
| `83 B` monitor & `700`-sample cap | Helper only (unused by writer) | Enforced in `writeMonitorLog()` |
| `4,096 B` collection header cap | Not enforced at write time | Enforced in `writePhysicalCollection()` |
| `65,536 B` metadata/invocation cap | Not enforced at write time | Enforced across `consumeUnitAttemptAtomic()` + `writeProcessTranscript()` |
| Transient `stdout.ndjson` line/byte cap & verified disposal | Not enforced at write time | Enforced in `createBoundedStdoutWriter()` (`disposeAfterVerifiedCommit()` re-reads & checks `sha256File(collectionPath)` before unlinking) |
| Cumulative multi-unit batch growth | Not enforced (looped against unchanged `currentBytes`) | Enforced via `admitFittingPhaseStorage()` and `verifyAndAdmitRemainingStudyStorage()` |
| `16,384 B` offline record cap (`RULES.maxResultBytes = 2 MiB` preserved) | Enforced in `writeOfflineRecord()` | Enforced in `writeOfflineRecord()` + `scanAndVerifyPersistedOfflineStore()` |

---

## 2. Persisted-Record Verification Procedure (Phase 2)

1. **Canonical plan derivation:** `validateOfflinePlanBeforeAttempt()` independently reconstructs the exact 252-role map (`6 × 42`: `180` `fit-4x-pooled` incl. `36` primary + `72` `1x/2x` ablation) from pinned `REGISTERED_PRIMARY_SEEDS` / `REGISTERED_DIAGNOSTIC_SEEDS` and verifies batch IDs, `workHash`, `planHash`, zero duplicates, zero unexpected/missing roles, and all role flags.
2. **Predecessor reconciliation:** `offline-1` must follow approved `heldout-3` continuation evidence; `offline-2` must follow approved `offline-1` continuation evidence AND verifies on-disk `attempts/attempt.offline-1.json` + `process-evidence/offline-1.process-transcript.json` hashes match `priorBatchEvidence` (and `processedRoleKeys`/`processedCount` match the disk store).
3. **Disk-only scan (`scanAndVerifyPersistedOfflineStore`):** uses `lstatSync` to reject symlinks, junctions, subdirectories, and stray/temp files under `records/` and `admitted/`. Verifies canonical 24-hex filenames, JSON parse, `format === 'RL_SV_CONFIRMATORY_OFFLINE_RECORD_R1'`, `version`, `packetSha256`, role membership, zero duplicates, exact role fields/flags, `fitHash`, `slotId`, `recordHash`, byte caps (`<= 16,384 B` and `<= 2 MiB`), and terminal status invariants (`SUCCESS` requires 64-hex `inputHash` + non-null `metrics` + `errorCode === null`; `ERROR` requires non-empty `errorCode`).
4. **Caller `retainedRoleKeys` demoted:** never trusted as authority. If supplied for compatibility, it must strictly equal `initialDiskScan.retainedRoleKeys` or preflight rejects with `RETAINED_ROLE_KEYS_MISMATCH_DISK` before `consumeUnitAttemptAtomic()`.
5. **Fresh `offline-1` rule:** rejects any pre-existing record or admitted marker (`FRESH_OFFLINE_1_HAS_UNSUPPORTED_RECORDS`).
6. **Admitted-but-interrupted lifecycle:** before calling `enginePredict(entry)`, an exclusive (`wx`) marker (`<= 512 B`) is written under `admitted/`. It is cleared *only* after the durable `SUCCESS` or `ERROR` record commits. An orphaned marker classifies the role as `UNRESOLVED_INTERRUPTED`, never auto-retried, and blocks study completion (`INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED`).
7. **Finalization re-read:** after the loop exits, `scanAndVerifyPersistedOfflineStore()` re-reads the entire disk store and derives truthful state flags: `all252OutcomesRetained`, `all252Succeeded`, `studyCompletionState` (`ALL_252_OUTCOMES_RETAINED_ALL_SUCCESS`, `ALL_252_OUTCOMES_RETAINED_WITH_ERRORS`, `INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED`, `PARTIAL_RETAINED`), and `slotCleanPartialInvocation`. `stopReason: 'ALL_252_RECORDS_COMPLETE'` is emitted *only* when `all252OutcomesRetained === true`. Offline slots always emit `confirmatoryNumericalAccepted: false`, `releaseAccepted: false`, `productionCalibrated: false`.

---

## 3. Exact Execution-Order Per-Scenario Storage Bounds (Unchanged 64 MiB Cap)

Cap: **`67,108,864 B` (`64.00 MiB`)**. All scenarios start from `0 B` and simulate `fit-1`, `fit-2`, `heldout-1`, `heldout-2`, `heldout-3` in exact balanced order, then `252` offline records (`16,384 B` + `512 B` admitted marker + `65,536 B` failure reserve), then `2` offline slot invocations (`65,536 B` metadata + atomic tmp + failure reserve).

| Scenario (`C/V` ms) | Fit roots | Held-out roots | Total roots | Fit plan bytes | Held-out plan bytes | Final persistent (B / MiB) | Peak bytes / MiB | Headroom / Shortfall (B) | Peak step | Admitted? |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|:---:|
| **25/25** | 10,307 | 75,041 | 85,348 | 851,858 | 6,229,681 | 47,852,095 / 45.64 | **47,983,167 / 45.76** | +19,125,697 | `offline-slot-2:meta` | **YES** |
| **22/22** | 10,307 | 85,251 | 95,558 | 851,858 | 7,079,371 | 52,836,835 / 50.39 | **52,967,907 / 50.51** | +14,140,957 | `offline-slot-2:meta` | **YES** |
| **20/20** | 10,307 | 93,795 | 104,102 | 851,858 | 7,789,927 | 57,007,711 / 54.37 | **57,138,783 / 54.49** | +9,970,081 | `offline-slot-2:meta` | **YES** |
| **20/25** | 10,307 | 84,390 | 94,697 | 851,858 | 6,935,081 | 52,343,840 / 49.92 | **52,474,912 / 50.04** | +14,633,952 | `offline-slot-2:meta` | **YES** |
| **25/20** | 10,307 | 84,446 | 94,753 | 851,858 | 7,084,527 | 52,515,966 / 50.08 | **52,647,038 / 50.21** | +14,461,826 | `offline-slot-2:meta` | **YES** |
| **15/15** | 10,307 | 125,047 | 135,354 | 851,858 | 10,395,185 | 72,270,029 / 68.92 | **72,551,049 / 69.19** | **−5,442,185** | `heldout/V/0.80/3:capture` | **NO** |

*(Comparison: unchanged `RULES.maxRowBytes = 2,048 B` dual-copy at `22 ms` is `373.46 MiB`; single-copy is `186.73 MiB`; schema-bound dual-copy is `90.26 MiB` at `22 ms` — all infeasible inside `64 MiB`.)*

### Assumptions Still Awaiting Proof or Owner Sign-Off

1. **Owner sign-off on Option C's two storage-policy terms:** (a) single persistent row copy in compact canonical `collection.json` (verifying & discarding transient `stdout.ndjson` after atomic commit), and (b) schema-derived reservation ceilings (`405 B/row`, `115 B/arrival`, `83 B/monitor × 700`, `16,384 B` per 2-node offline record, `65,536 B` metadata/invocation, `512 B` admitted marker, `65,536 B` failure reserve) while keeping `64 MiB`, `RULES.maxRowBytes = 2,048 B`, and `RULES.maxResultBytes = 2 MiB` unchanged.
2. **Real-engine offline record serialization proof:** actual 2-node confirmatory engine records remain bounded by `16,384 B` (supported by `8,183 B` max across 912 real `followup-r1` records, enforced at write time by `writeOfflineRecord()`, pending verification on the first live wired confirmatory offline record).
3. **Live V6 launcher wiring & OS-level stdout bounding:** the fail-closed stub in `run-confirmatory-offline.mjs` must be wired in a separate reviewed source-only change so physical stdout pipes stream strictly through `createBoundedStdoutWriter()` before committing `collection.json`.
4. **Separate explicit execution authorization** per standalone batch/continuation transition (all authorizations currently `false`/`0`).

---

## 4. Regression, Mutation & Preservation Results

- **Syntax (`node --check`):** **10/10** `.mjs` files PASS.
- **Confirmatory runner tests:** [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap) (`f75ccf5ecc13635ba401f21ac461e9d729d2fa7db3bb72ae70fd48fc241bb47a`) — **20/20 PASS** (`69.9 s`).
  - *Initial failure retained per `AGENTS.md`:* `review-p3-run1.tap` (`dea09cb8c1244fb3f845e574e4ed1735a6dcaf05e68bf2386c06f38f0e5224b4`, **18/20**) failed Tests 17 and 20 because empty/minimal synthetic stores lacked realistic fit-phase bytes (`~5.39 MiB`), making `15/15` held-out captures alone `63.80 MiB <= 64 MiB`. Fixed both tests to populate actual fit-phase persistent bytes (no production weakening).
  - *Obsolete assertion update per `AGENTS.md`:* Test 7 previously passed `retainedRoleKeys` on an empty store (exact Defect A); updated to run `offline-1` → persisted disk records → `offline-2` resume.
- **Behavioral code mutations:** [mutations.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json) (`913f12c508bf414e2fbfa33ba9a98a7c0dd184a9d9c7f628156c58121fb3b36b`) — **25/25 `BEHAVIORAL`** (`baselinePassed: true`, `syntaxOk: true`, bounded concurrency 3; `RM_01`–`RM_25` all caught by targeted TAP tests).
- **Design verifier & mutations:** `verify-design.mjs` read-only **27/27** positive checks PASS, **45/45** invalid-design regressions REJECTED, **14/14** design mutations intact (`e8d2c3ce...`), `design.json` unchanged (`a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`).
- **Preservation:** **599/599** protected files + **1/1** external qualified V6 DLL (`dc936f93...`, hash only) + **21/21** `v9` packet pins (`353f304e...`) + **6/6** Pass 3 helpers + **912** retained follow-up records + `empirical-analysis.json` (`267a4f27...`) intact; `attempt.slot-3.json` absent; confirmatory `runs/` absent; all 4 archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`, `archive-p2`) verified.

### Fresh INACTIVE P3 Packet & Receipts

| Artifact | SHA-256 |
|---|---|
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json` (`25` pinned files) | `7a18405163a4d879285125d0771ba1d406d361990bd38e82363cfc46b8363f09` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/approval.confirmatory.json` (INACTIVE) | `a3ff1cce855e9123ec0b93f9f04672004b436999e1af211ff3a097e085058eb0` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `a704821636c5540d2f0f183e3b8264fa2375cbf55700673081eba2581866f25b` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `8250e6f095d6bb88e50f7a0107cb821ae6f23cc71ee71feabda71fcd4b67fc13` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `3971d7e2dfbd86e5e52401facee41c1e996bf3708d954d7a1c43e9a5bc059f42` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `090a844ab28ed86d2b930e69a253b78fc4fc16bc7cf4923f09f5efebb7430996` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `5a97c4ba5dff572cf0321119e74d29e882e8a96384d5ebb945eaa88cf4259da6` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `399ef797511d1477e26546d1fa8b1d0afef214ef7843f9408a72e33a58273c83` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/verification.json` | `2e5c57aa715d3fb2cc28a86bf28b0677465d44a42a58cf00ec31d69baa3440c4` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p2-defects.json` | `f3067be3afa3b241c3f236453bd4209879562bb2608cbfff3d506c0423f215c0` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p2/manifest.json` | `2cd3744914e033bf86e8964cd90f20e6c819257c3105abc4800eae963cbc6321` |

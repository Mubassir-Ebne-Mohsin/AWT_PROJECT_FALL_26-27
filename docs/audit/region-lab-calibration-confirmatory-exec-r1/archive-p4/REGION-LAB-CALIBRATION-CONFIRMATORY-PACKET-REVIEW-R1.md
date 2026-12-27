# STRESSFORGE — Region Lab Confirmatory Runner Remediation & Inactive Packet P4 Review (`R1-P4`)

**Date:** 2026-12-26  
**Status:** **INACTIVE / BLOCKED** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p4`  
**Packet SHA-256:** `12fd5f8f6da46dee5dcf17d6c0db31814d01078dddba52b13fc353dfaa675aa6`  
**Main Approval Receipt (INACTIVE):** `b774375f55e8fbcc72abe2c5e789878d8f2385a07b0a07989a2620d3b37c0525` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`)  
**Supersedes:** P3 packet `rl-sv-confirmatory-r1-p3` (`7a18405163a4d879285125d0771ba1d406d361990bd38e82363cfc46b8363f09`, archived under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p3/`, manifest `e67f5680b9283cd7b481a421994ef113a783353bd6999f376da79560934a06b0`)

No real predictions, engine simulations, physical execution, captures, drift probes, native compilation/loading, live launcher wiring/invocation, external/model calls, real receipt activation, real attempt consumption, storage-policy approval, gate changes, commits, or pushes were performed.

---

## 1. Before / After Reproduction of Both P3 Blockers

Both blockers were reproduced pre-fix to the exact byte against untouched P3 source in disposable temporary stores and retained in `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p3-blockers.json` (`3856f6c9bfefb80586b1426fa57294dc9230d0c5c7270a42ac30326cf8099469`):

| Blocker | Before (P3 untouched) | After (P4 fixed) |
|---|---|---|
| **1. Storage admission trusts caller-supplied fit means** | With `5,600,000 B` retained on disk and 15/15 ms C/V segments: original fits projected **`72,496,216 B`** (`admitted: false`, shortfall `5,387,352 B`). Mutating only `lockedFitC.totalMeanMs = 25` and `lockedFitV.totalMeanMs = 25` while keeping original `fitHash` values projected **`47,928,334 B`** (`admitted: true`). | `loadAndVerifyPersistedFitSegments()` always loads all 8 fit segments from durable `fit-1`/`fit-2` attempts, verified transcripts, and exact capture file SHA-256 hashes; independently reconstructs both 4x pooled fits; rejects any caller hash or canonical fit-body mismatch (`LOCKED_FIT_C_BODY_MISMATCH`, `LOCKED_FIT_V_BODY_MISMATCH`, `LOCKED_FIT_C_HASH_MISMATCH`); generates all 18 held-out plans strictly from reconstructed fits; verifies exact canonical ordered batch fields before consuming any held-out attempt; and dispatches only the canonical admitted units (Tests 21, 22). |
| **2. Offline resume skips prior `storeRecordsHash`** | Two synthetic `SUCCESS` records retained from `offline-1`. Changing `metrics.p95Ms: 50 → 99` and recomputing `recordHash` (`d0c27875...` ≠ `c0f38046...`) while keeping attempt/transcript/continuation unchanged caused `offline-2` to return `status: 'VERIFIED_COMPLETED'`, `stopReason: 'INSUFFICIENT_TIME_RESERVE'`, `attemptConsumed: true`, `skippedCount: 2`, `processedCount: 0`. | `offline-2` preflight requires valid 64-hex `priorTx.storeRecordsHash` (count-only fallback removed), `processedRoleKeys`, exact outcome counts, and exact `priorTx.storeRecordsHash === initialDiskScan.storeRecordsHash` (`PRIOR_STORE_RECORDS_HASH_MISMATCH`) under exclusive `study.lock.json` ownership. Mid-invocation tampering fails finalization with `RETAINED_SUBSET_MUTATED_MID_INVOCATION`. Invalid preflight yields `REJECTED_PREFLIGHT`, `attemptConsumed: false`, zero dispatch, no `attempt.offline-2.json`, and prior evidence preserved (Tests 23, 24). |

### Fix Source Locations

- `calibration/region-lab/pilots/service-variability-confirmatory-r1/contract.mjs`: added `STUDY_LOCK_MAX_BYTES = 512`.
- `calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs`:
  - `acquireStudyLock()` / `hasStudyLock()` (exclusive `wx` `study.lock.json` `<= 512 B`, owner-checked release).
  - `loadAndVerifyPersistedFitSegments()` (durable `fit-1`/`fit-2` attempts, verified transcripts, non-symlink `lstatSync`, exact capture file SHA-256 verification, 8-segment completeness, independent `buildLockedPooledFit` reconstruction).
  - `verifyAndAdmitRemainingStudyStorage()` (mandatory disk fit provenance, full canonical fit-body verification, plan derivation strictly from reconstructed fits, separated immutable `planIdentityHash` vs dynamic `admissionHash`, `+512 B` lock peak accounting).
  - `scanAndVerifyPersistedOfflineStore()` (enriched `storeRecordsHash` covering `{ roleKey, status, recordHash, slotId, invocationId, fitHash, inputHash, errorCode }`).
- `calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs`:
  - `verifyPredecessorOnDisk()` (non-symlink `lstatSync`, attempt/transcript SHA-256, schema, `packetSha256`, `executionMode`, `status === 'VERIFIED_COMPLETED'`, `error === null`).
  - `runConfirmatoryPhysicalBatch()` (exclusive `studyLock`, mandatory persisted fit admission for held-out, `planIdentityHash` continuity across `heldout-1 → 2 → 3`, exact canonical ordered batch validation, dispatch of canonical admitted units only, transcript records `packetSha256`/`planIdentityHash`/`admissionHash`/`lockedFitCHash`/`lockedFitVHash`).
  - `runConfirmatoryOfflineSlot()` (exclusive `studyLock`, mandatory `priorTx.storeRecordsHash` + `processedRoleKeys` + outcome counts reconciliation with count-only fallback removed, retained-outcome check before skipping, post-loop original retained-subset revalidation against `initialDiskScan.storeRecordsHash`, `packetSha256` recorded in transcript).

---

## 2. Exact Execution-Order Storage Scenario Table (Unchanged 64 MiB Cap)

Cap: **`67,108,864 B` (`64.00 MiB`)**. Compared with P3, every scenario's `peakBytes` increases by **exact `+512 B`** to account for the exclusive `study.lock.json` held during each invocation; `finalPersistentBytes` is unchanged because `study.lock.json` is unlinked on release.

| Scenario (`C/V` ms) | Fit + held-out roots | Fit + held-out plan bytes | Final persistent (B / MiB) | Peak bytes / MiB (Δ vs P3) | Headroom / Shortfall (B) | Peak step | Admitted? |
|---|---:|---:|---:|---:|---:|---|:---:|
| **25/25** | 10,307 + 75,041 | 851,858 + 6,229,681 | 47,852,095 / 45.64 | **47,983,679 / 45.76** (+512) | +19,125,185 | `offline-slot-2:meta` | **YES** |
| **22/22** | 10,307 + 85,251 | 851,858 + 7,079,371 | 52,836,835 / 50.39 | **52,968,419 / 50.51** (+512) | +14,140,445 | `offline-slot-2:meta` | **YES** |
| **20/20** | 10,307 + 93,795 | 851,858 + 7,789,927 | 57,007,711 / 54.37 | **57,139,295 / 54.49** (+512) | +9,969,569 | `offline-slot-2:meta` | **YES** |
| **20/25** | 10,307 + 84,390 | 851,858 + 6,935,081 | 52,343,840 / 49.92 | **52,475,424 / 50.04** (+512) | +14,633,440 | `offline-slot-2:meta` | **YES** |
| **25/20** | 10,307 + 84,446 | 851,858 + 7,084,527 | 52,515,966 / 50.08 | **52,647,550 / 50.21** (+512) | +14,461,314 | `offline-slot-2:meta` | **YES** |
| **15/15** | 10,307 + 125,047 | 851,858 + 10,395,185 | 72,270,029 / 68.92 | **72,551,561 / 69.19** (+512) | **−5,442,697** | `heldout/V/0.80/3:capture` | **NO** |

### Proven vs Conditional Storage Assumptions

- **Proven offline:** exact deterministic arrival counts and serialized `plan.json` sizes from `design.json` seeds; Zod-validated worst-case compact bounds (`405 B/row`, `115 B/arrival`, `83 B/monitor × 700`); write-boundary enforcement for collection rows, `4,096 B` headers, monitors, `65,536 B` invocation metadata, `512 B` lock, `512 B` admitted markers, `16,384 B` offline records, and bounded `stdout` with verified-hash disposal; exact `+512 B` lock peak accounting; cumulative execution-order admission from durable on-disk fit evidence.
- **Conditional (still pending qualification / owner sign-off):** (1) owner sign-off on Option C's single persistent row copy + schema-derived reservation bounds (unchanged `64 MiB`, `RULES.maxRowBytes = 2,048 B`, `RULES.maxResultBytes = 2 MiB`); (2) live qualification that real 2-node confirmatory offline engine records stay `<= 16,384 B` (enforced at write time; supported by `8,183 B` max across 912 `followup-r1` records); (3) OS pipe bounding during live V6 physical `stdout` streaming into `createBoundedStdoutWriter()`; (4) no hard-kill recovery of stale `study.lock.json` (by design fails closed pending manual review).

---

## 3. Regression, Mutation & Preservation Results

- **Syntax (`node --check`):** **10/10** `.mjs` files PASS.
- **Offline tests:** [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap) (`9fd43cfe4da7ac6806fefa2c5e5b7daf7b78f093fac9c040ea6a148b874174af`) — **24/24 PASS** (`88.7 s`).
  - *Initial failure retained per `AGENTS.md`:* `review-p4-run1.tap` (`afd30c5c96f3ed415f88514572eb512de7f3c47c436a87e02ba2dcba7966a540`, **23/24**: single `tmpDir` typo in Test 24's `finally` block).
  - *Approved fixture adjustment per `AGENTS.md`:* Tests 17, 18, 19, and 20 now call `persistSyntheticFitPhase()` to write genuine synthetic `fit-1`/`fit-2` evidence on disk before held-out admission (because P4 Blocker 1 strictly forbids caller-only fit provenance).
- **Behavioral code mutations:** [mutations.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json) (`b5a20c15f28e3f34c1e030a2c05bdcf75f3ee3922377568c43070da196462af9`) — **32/32 `BEHAVIORAL`** (`baselinePassed: true`, `syntaxOk: true`, bounded concurrency 3; `RM_01`–`RM_32` all caught by targeted TAP tests).
- **Design verifier & mutations:** `verify-design.mjs` read-only **27/27** positive checks PASS, **45/45** invalid-design regressions REJECTED, **14/14** design mutations intact (`e8d2c3ce...`), `design.json` unchanged (`a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`).
- **Preservation:** **599/599** protected files + **1/1** external qualified V6 DLL (`dc936f93...`, hash only) + **21/21** `v9` packet pins (`353f304e...`) + **6/6** Pass 3 helpers + **912** retained follow-up records + `empirical-analysis.json` (`267a4f27...`) intact; `attempt.slot-3.json` absent; confirmatory `runs/` absent; all 5 archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`, `archive-p2`, `archive-p3`) verified.

### Fresh INACTIVE P4 Packet & Receipts

| Artifact | SHA-256 |
|---|---|
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json` (`26` pinned files) | `12fd5f8f6da46dee5dcf17d6c0db31814d01078dddba52b13fc353dfaa675aa6` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/approval.confirmatory.json` (INACTIVE) | `b774375f55e8fbcc72abe2c5e789878d8f2385a07b0a07989a2620d3b37c0525` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `8d644f9b9a95b93aefda7606251e8a36899ada8b2d66b01d2773a3c7195fdf81` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `1bbe9dfbc59716ce792248e66a623319bca48e7f949a91af8a7f40ea393210cb` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `534ba81f4018d891a8b7c64e7f9d6b6f6273b6143319e7f581c15e31b2e328b2` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `ee3a7652d8600b11c8f6dc2a0844a69579646cfc50ac45522e7c273b05ba8432` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `6f10c84b6ed10368f4ee1530c64a38d6b164df93f66a7c1f94c7599780d6275b` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `0674d4316cbe41e8d74440d86ae60f3ecb38ecb0ce6cd43c490003a9af705fe1` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/verification.json` | `7e0341ab949bb44bb096f4f86073ce9fd11d98d2cfb0ec959af9d57ebca85891` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p3-blockers.json` | `3856f6c9bfefb80586b1426fa57294dc9230d0c5c7270a42ac30326cf8099469` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p3/manifest.json` | `e67f5680b9283cd7b481a421994ef113a783353bd6999f376da79560934a06b0` |

---

## 4. Remaining Blockers

1. **Option C owner sign-off** (single persistent row copy + schema-derived reservation bounds under unchanged `64 MiB` cap and 27 rules).
2. **Offline-record size qualification** confirming real 2-node confirmatory engine records stay `<= 16,384 B`.
3. **Live V6 launcher wiring** (replacing the fail-closed stub in `run-confirmatory-offline.mjs` and piping physical `stdout` through `createBoundedStdoutWriter()`).
4. **Independent review of inactive P4 packet** and **separate explicit owner execution authorization** per standalone batch/continuation transition (all authorizations currently `false`/`0`).

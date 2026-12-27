# STRESSFORGE — Region Lab Confirmatory Runner Remediation & Inactive Packet P5 Review (`R1-P5`)

**Date:** 2026-12-26  
**Status:** **INACTIVE P5 — READY FOR INDEPENDENT REVIEW** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p5`  
**Packet SHA-256:** `3919b55766504ee1c643d150081a8743234c088761c8ce4ed8595b4258c2d73a`  
**Main Approval Receipt (INACTIVE):** `77b6669a59aa4b842ecdc4c6c3bbe3ef4ad3040508514e3e7dc2a052f43dbf6f` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`)  
**Supersedes:** P4 packet `rl-sv-confirmatory-r1-p4` (`12fd5f8f6da46dee5dcf17d6c0db31814d01078dddba52b13fc353dfaa675aa6`, archived under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p4/`, manifest `a7ae5544ce0c6d5c6c82d364ebbd266e7f1c0ef0cb8008650ccdcde6d721e2db`)

No predictions, engine simulations, physical execution, captures, drift probes, native compilation/loading, live V6 launcher wiring/invocation, external/model calls, real receipt activation, real attempt consumption, storage-policy approval, gate changes, commits, or pushes were performed.

---

## 1. Before / After Reproduction of Both P4 Blockers

All three exact P4 failure paths were reproduced pre-fix against untouched P4 source in disposable temporary directories and persisted in `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p4-blockers.json` (`d5c911c133a2714d7ac068059cf8b5e628b9bb12b5060c856e030f6688172dfe`):

| Blocker | Before (P4 untouched) | After (P5 fixed) |
|---|---|---|
| **A. Durable finalization & continuation (physical `fit-1 → fit-2`)** | Injecting a `5,001 ms` transcript write caused `fit-1` to return `FAILED` / `POST_ACK_WALL_ALLOWANCE_EXCEEDED:5001` while `fit-1.process-transcript.json` on disk claimed `VERIFIED_COMPLETED` / `error: null`. `fit-2` accepted that transcript with a matching synthetic continuation receipt (`VERIFIED_COMPLETED`, `attemptConsumed: true`). | Worker transcripts are strictly provisional (`format: RL_SV_CONFIRMATORY_TRANSCRIPT_R1`, `transcriptAuthority: WORKER_PROVISIONAL`, `eligibleForContinuation: false`). Authoritative continuation & fit reconstruction both delegate to `verifyAuthoritativeUnitCompletion()`, requiring a valid `attempt` + clean provisional `transcript` + independent `finalization.json` (`FINALIZED_VERIFIED`, `eligibleForContinuation: true`, `transcriptWriteElapsedMs <= 5000`, self-hash + bound attempt/transcript hashes) + absent `finalization-conflict.json` (Tests 25–26). |
| **A. Durable finalization & continuation (offline `offline-1 → offline-2`)** | Same `5,001 ms` transcript write on `offline-1` returned `FAILED`, persisted `VERIFIED_COMPLETED` on disk, and allowed `offline-2` to consume its attempt (`VERIFIED_COMPLETED`, `attemptConsumed: true`). | Same `finalizeConfirmatoryUnitInvocation()` + `verifyAuthoritativeUnitCompletion()` gate blocks `offline-2` with `attemptConsumed: false` and zero engine calls — including combined faults (`5,001 ms` + `IO_ERROR` / `ENOSPC`), slow `finalization.json` write, interrupted rename, and post-rename timing overrun (Tests 25–26). |
| **B. Single-copy bounded stdout disposal (`createBoundedStdoutWriter`)** | Writing 1 valid row to stdout, closing the writer, committing an empty collection (`rows: []`) for `fit/C/1`, and supplying its genuine SHA-256 (`451223c4...`) caused `disposeAfterVerifiedCommit()` to return `disposed: true` and delete the only raw stdout copy. | `createBoundedStdoutWriter()` loops on short writes, tracks O(1) incremental `rawFileHasher` and `orderedRowStreamHasher` SHA-256 digests, checks raw disk size on `close()`, and verifies canonical store-owned `captures/<unit>.collection.json` path, safe ancestor chain, non-symlink `lstatSync`, closed raw file integrity/size/hash, committed collection hash, JSON parse, unit/packet identity, exact `rows.length === linesWritten` (distinct from `expectedRootCount`), and ordered row-by-row canonical digest before unlinking (preserving raw stdout on every failure; Test 27). |

---

## 2. Blocker A Finalization State Machine & Timing Boundary

1. **Worker Provisional Transcript (`process-evidence/<unit>.process-transcript.json`):**
   - Written with `status: 'PROVISIONAL_PENDING_FINALIZATION'` (or `'FAILED'`), `workerOutcome: 'WORKER_CLEAN_PENDING_FINALIZATION'` (or `'FAILED'`), `transcriptAuthority: 'WORKER_PROVISIONAL'`, and **`eligibleForContinuation: false`** (ALWAYS `false` — never sufficient alone for continuation or fit reconstruction).
   - `transcriptWriteElapsedMs = clock.nowMs() - postAckStartMs` is checked against `CONFIRMATORY_LIMITS.supervisorAckAllowanceMs` (`5,000 ms`, inclusive: `4,999` PASS, `5,000` PASS, `5,001` FAIL).
   - Overrun or worker failure **short-circuits directly to `FAILED`** without attempting `FINALIZED_VERIFIED` (independently verified by Test 25a's `finWriteAttempts === 1` and mutation `RM_33`).
2. **Independent Finalization Record (`process-evidence/<unit>.finalization.json`):**
   - Written exclusively (`FINALIZATION_RECORD_ALREADY_EXISTS`) via `writeAtomicBuffer()` with `preCommitDeadlineCheck()` running inside the `try` block immediately BEFORE `fsOps.renameSync(tmpPath, absPath)`.
   - If the `finalization.json` write exceeds `5,000 ms` total post-ack time or throws an I/O/byte-cap error, `tmpPath` is unlinked before rename and `finalization.json` is NEVER published as `FINALIZED_VERIFIED`.
3. **Final Rename Timing & Outer Post-Exit Boundary (`finalization-conflict.json` + `verifyCompletedUnitForContinuation()`):**
   - Immediately after `renameSync` returns, `totalPostAckElapsedMs = clock.nowMs() - postAckStartMs` is re-measured. Any clock regression or overrun `> 5,000 ms` writes a best-effort `finalization-conflict.json` (`REVOKED_OVER_BUDGET`) and returns `status: 'FAILED'`, `eligibleForContinuation: false`, `finalizationSha256: null`.
   - Even if writing `finalization-conflict.json` fails, `verifyCompletedUnitForContinuation()` (the independent outer post-exit verifier) checks `invocationResult.status === 'VERIFIED_COMPLETED'`, `invocationResult.finalizationSha256`, `outerObservedPostAckElapsedMs <= 5,000 ms`, and the full on-disk quartet.
   - Live-mode `verifyContinuationApproval()` requires both `priorFinalizationSha256` (64-hex) and `priorOuterObservedPostAckMs <= 5,000 ms`.
4. **Unified Predecessor Consumer Enforcement:**
   - Both `verifyPredecessorOnDisk()` in `runner.mjs` and `loadAndVerifyPersistedFitSegments()` in `storage-store.mjs` call the same `verifyAuthoritativeUnitCompletion()` helper.

### Exact P4 → P5 Source Diff Summary

- `calibration/region-lab/pilots/service-variability-confirmatory-r1/contract.mjs`: added `TRANSCRIPT_FORMAT`, `FINALIZATION_RECORD_FORMAT`, `FINALIZATION_CONFLICT_FORMAT`.
- `calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs`: added `preCommitDeadlineCheck` in `writeAtomicBuffer`; cumulative `getInvocationMetadataBytes` covering `attempt`, `transcript`, `finalization`, `finalization-conflict`, and `rejected`; added `writeFinalizationRecord`, `writeFinalizationConflict`, `verifyAuthoritativeUnitCompletion`; updated `loadAndVerifyPersistedFitSegments` to delegate to `verifyAuthoritativeUnitCompletion` (preserving `FIT_ATTEMPT_MISSING:<batch>` and including `finalizationSha256` in `fitEvidenceHash`); hardened `createBoundedStdoutWriter` with short-write loop, O(1) incremental raw/row-order SHA-256 digests, and full `fsOps`-based pre-unlink verification.
- `calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs`: added `finalizeConfirmatoryUnitInvocation` and exported `verifyCompletedUnitForContinuation`; wired both physical and offline runners through the unified finalizer and `verifyAuthoritativeUnitCompletion`; tightened live `verifyContinuationApproval` (`priorFinalizationSha256` + `priorOuterObservedPostAckMs <= 5000`); wired optional `outcome.stdoutWriter` verified disposal in `runConfirmatoryPhysicalBatch`.

---

## 3. Exact Execution-Order Storage Scenario Table (Unchanged 64 MiB Cap)

Cap: **`67,108,864 B` (`64.00 MiB`)**. All new P5 metadata files (`finalization.json` + optional `finalization-conflict.json`) are counted cumulatively inside the unchanged `65,536 B` per-invocation metadata cap (`getInvocationMetadataBytes`), so P5 has a **0-byte peak delta vs P4** (`+512 B` vs P3 for `study.lock.json`).

| Scenario (`C/V` ms) | Fit + held-out roots | Final persistent (B / MiB) | Peak bytes / MiB (Δ vs P4) | Headroom / Shortfall (B) | Peak step | Admitted? |
|---|---:|---:|---:|---:|---|:---:|
| **25/25** | 10,307 + 75,041 | 47,852,095 / 45.64 | **47,983,679 / 45.76** (0) | +19,125,185 | `offline-slot-2:meta` | **YES** |
| **22/22** | 10,307 + 85,251 | 52,836,835 / 50.39 | **52,968,419 / 50.51** (0) | +14,140,445 | `offline-slot-2:meta` | **YES** |
| **20/20** | 10,307 + 93,795 | 57,007,711 / 54.37 | **57,139,295 / 54.49** (0) | +9,969,569 | `offline-slot-2:meta` | **YES** |
| **20/25** | 10,307 + 84,390 | 52,343,840 / 49.92 | **52,475,424 / 50.04** (0) | +14,633,440 | `offline-slot-2:meta` | **YES** |
| **25/20** | 10,307 + 84,446 | 52,515,966 / 50.08 | **52,647,550 / 50.21** (0) | +14,461,314 | `offline-slot-2:meta` | **YES** |
| **15/15** | 10,307 + 125,047 | 72,270,029 / 68.92 | **72,551,561 / 69.19** (0) | **−5,442,697** | `heldout/V/0.80/3:capture` | **NO** |

---

## 4. Regression, Sequential Mutation & Preservation Results

- **Syntax (`node --check`):** **7/7** confirmatory pilot modules PASS.
- **Offline tests:** [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap) (`a07646d6527eeb8fd1a2cb81c4ab47867ec504eae19cbbbe7cea7ddcc677f050`) — **28/28 PASS** (`0` fail, `0` cancelled, `0` skipped, `95.7 s`, `--max-old-space-size=256 --test-concurrency=1`).
  - *Note per `AGENTS.md`:* Test 23c's synthetic fixture re-binds `offline-1.finalization.json` after mutating `offline-1.process-transcript.json` so `MISSING_HASH`/`MALFORMED_HASH` continue verifying `PRIOR_STORE_RECORDS_HASH_MISSING_OR_INVALID` independently of the new finalization hash guard (tested directly in Tests 25–26).
  - *Test 25a tightened after initial mutation run:* asserts `finWriteAttempts === 1` on `5,001 ms` transcript overrun so `RM_33` proves the early short-circuit independently of downstream `preCommitDeadlineCheck` defense-in-depth.
- **Sequential behavioral mutations:** [mutations.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json) (`42eb59033570bc518865efea2ef1ae057af0e6182df89f4907922d46ad8d6377`) — **40/40 `BEHAVIORAL`** (`SEQUENTIAL_TARGETED_WITH_FULL_FALLBACK`, `concurrency: 1`, `oldSpaceMiB: 256`, `baselinePassed: true` in `95,820 ms`, `survivorsCount: 0`, `syntaxErrorCount: 0`, `timeoutCount: 0`, `infrastructureErrorCount: 0`).
  - *Initial run retained per `AGENTS.md`:* `mutations-p5-run1.json` (`006ea4d3f37596c2e80a4ca8e444459357c03d5f102acc389e2688ed88099211`, **39/40**: `RM_33` escaped solely because downstream `preCommitDeadlineCheck` blocked `FINALIZED_VERIFIED`; `RM_20` was caught in `FULL_FALLBACK` by Test 22, so its targeted pattern was updated to `^22\.`).
- **Design verifier & mutations:** `verify-design.mjs` read-only **27/27** positive checks PASS, `design.json` unchanged (`a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`), design mutations **14/14** (`e8d2c3ce5260c0cf078aa22bccfdff3e2df37c7e5e26eee74e158d9d854274f4`).
- **Preservation:** **599/599** protected files + **1/1** external qualified V6 DLL (`dc936f93...`, hash only) + **21/21** `v9` packet pins (`353f304e...`) + **6/6** Pass 3 helpers + **912** retained follow-up records + `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`) intact; `attempt.slot-3.json` absent; confirmatory `runs/` absent; all **6** archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`, `archive-p2`, `archive-p3`, `archive-p4`) verified with `badCount: 0`.

### Fresh INACTIVE P5 Packet & Receipts

| Artifact | SHA-256 |
|---|---|
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json` (`27` pinned files) | `3919b55766504ee1c643d150081a8743234c088761c8ce4ed8595b4258c2d73a` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/approval.confirmatory.json` (INACTIVE) | `77b6669a59aa4b842ecdc4c6c3bbe3ef4ad3040508514e3e7dc2a052f43dbf6f` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `31d446dca090c4bed7debba7620cb7eab28b6242a5eb5ffe213abb567fb11d02` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `81fbc7b321035065bb56b3e7e2ba2424a27d9f0b9c01cced6ab31bda611d5d7d` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `b3e8e0cecef89dfd814581a19e0092efecfdeac4a600aed6f7f91f76be53037a` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `ce05e90069487dd4a4e261b10dd2124a2121302335ff121111483352defd5ac1` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `75222519fd129ac16d03888d5ffc2e4a8829f6d5c3ae2ef375f4bb88d0ffafd7` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `79e43a9f8fbdce5e0ab2cb0636e10243ba959dd3da50b34015c6e24ae0c2b193` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/verification.json` | `4f6aa76f8a18830de5634614b41c5dec92d9b1f71a4cc2196098193641da27e2` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p4-blockers.json` | `d5c911c133a2714d7ac068059cf8b5e628b9bb12b5060c856e030f6688172dfe` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p4/manifest.json` | `a7ae5544ce0c6d5c6c82d364ebbd266e7f1c0ef0cb8008650ccdcde6d721e2db` |

---

## 5. Remaining Blockers

1. **Independent review of inactive P5 packet** (`rl-sv-confirmatory-r1-p5`).
2. **Option C owner sign-off** (single persistent row copy + schema-derived reservation bounds under unchanged `64 MiB` cap and 27 rules).
3. **Offline-record size qualification** confirming real 2-node confirmatory engine records stay `<= 16,384 B`.
4. **Live V6 launcher wiring** (replacing the fail-closed stub in `run-confirmatory-offline.mjs` and piping physical `stdout` through `createBoundedStdoutWriter()`).
5. **Separate explicit owner execution authorization** per standalone batch and continuation transition (all authorizations currently `false`/`0`).

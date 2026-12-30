# Region Lab Calibration Follow-Up Offline Executor Packet Review R9 (INACTIVE)

**Date:** 2026-12-26  
**Status:** `INACTIVE_PACKET_R9_VERIFIED_OFFLINE` (Shared-clock phase timing separating startup, preflight, work/verify, and post-ack finalization while counting the full invocation toward 300 s / 900 s limits + invocation-owned transcripts + exact 912-role reconciliation + live synthetic rejection + owner-approved continuation receipts; **NO `binding.verify()` caching added**; `authorized: false`, `attemptsAuthorized: 0`, `newOfflinePredictionsAuthorized: false`; **ZERO** real predictions, empirical analyses, physical probes, native loads, commits, or pushes)  
**Packet:** `docs/audit/region-lab-calibration-followup-exec-r1/packet.json` (`353f304e07410e852582e25cc829b40572d976933c665efc6f0419f1ca1c13c2`, `packetId: rl-sv-followup-offline-exec-r9`, **21** pinned files, supersedes archived `packet-r8.json` `b2feb143d269da5ffc680a3bcf28759781aeb66c3703b1fd3526d1ce9c9b2d24` and r1–r7)  
**Inactive Main Receipt:** `docs/audit/region-lab-calibration-followup-exec-r1/approval.followup-offline.json` (`1723df1b82fae02ed816073ff99b1262c0f4720f796c8dd84ae2377fe703e02b`)  
**Inactive Continuation Templates:**
- `docs/audit/region-lab-calibration-followup-exec-r1/continuation.slot-1-to-2.json` (`9d3c02d263d74efc883d51160726afad1b959ffedfd1fd2128cb26909b91fea0`, `templateOnly: true`, `authorized: false`, `ownerApproved: false`)
- `docs/audit/region-lab-calibration-followup-exec-r1/continuation.slot-2-to-3.json` (`a6b88132b654e37d13dacad03db26a362ecd9c4303b6e58fde1136c1101dc8e2`, `templateOnly: true`, `authorized: false`, `ownerApproved: false`)

**Bound Study Identity:** `studyId: "screen-r1"`, `boundStudyDirRel: "docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1"`  
**Pinned Design:** `d6b1da79d4701c5bd333c842901c051d162605f1ed728b429783bee716e8a1c8`  
**Rules Hash:** `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` (all 27 R1/R2 rules unchanged)  
**Preservation Hash:** `1707b0ecf2f6928404776e16f6c3f792318c8c5ce716cebb6afe36d9efeddb75`

## 1. Reproduced v8 Timing Bug (Before vs After)

Before editing any source file, Codex's reproduced v8 startup-timing bug was confirmed against archived v8 (`packet-r8.json`, `b2feb143d269da5ffc680a3bcf28759781aeb66c3703b1fd3526d1ce9c9b2d24`) and saved to `docs/audit/region-lab-calibration-followup-exec-r1/repro-v8-startup-timing.json` (`599971ad8f04b0267d78eb13d5c904b1c764c55ba8c2b636bf9eea8b77898885`):

- **Before (v8):** Simulating `5,001 ms` of startup before `runSupervisedOfflineSlot()` started with `0 ms` delay after `supervisor-ack.json` produced `exitCode: 0`, `actualAckWriteMs: 0`, `parentWallElapsedMs: 5001`, yet `prepareContinuationProposal()` rejected with **`POST_ACK_WALL_ALLOWANCE_EXCEEDED`** because subtracting parent wall time from the child's post-preflight timer charged startup and preflight against the 5-second post-ack allowance.
- **After (v9):**
  - **Single shared monotonic clock domain:** In live mode, `runCapturedSlotProcess()` captures `parentOriginNs = process.hrtime.bigint()`, passes `--parent-origin-ns` and `--parent-start-ms` to `slot-child-entry.mjs`, and constructs `createMonotonicHrClock(parentOriginNs)` in the child (using OS monotonic clock origin shared across both processes).
  - **Separate phase timestamps persisted in `supervisor-ack.json` and `process-transcript.json`:**
    - `startupElapsedMs = childStartMs - parentStartMs`
    - `preflightElapsedMs = preflightDoneMs - childStartMs`
    - `workAndVerifyElapsedMs = beforeAckClockMs - preflightDoneMs`
    - `postAckAndExitElapsedMs = parentEndMs - beforeAckClockMs`
  - **Exact invariant checks in `verifyCompletedSlotEvidence()`:**
    - Verifies clock domain equality (`|ack.parentStartMs - t.parentStartMs| <= 1e-6 ms`), monotonic phase ordering (`parentStartMs <= childStartMs <= preflightDoneMs <= beforeAckClockMs <= parentEndMs`), and exact phase sums.
    - Checks **only** `postAckAndExitElapsedMs <= 5000 ms` (`POST_ACK_WALL_ALLOWANCE_EXCEEDED`).
    - Counts the **full invocation** (`startupElapsedMs + preflightElapsedMs + workAndVerifyElapsedMs + postAckAndExitElapsedMs === parentWallElapsedMs`, and `ack.accountedInvocationElapsedMs === elapsedAfterWorkerAndVerifyMs + 5000`) toward the unchanged **300,000 ms** per-invocation and **900,000 ms** cumulative limits.

## 2. Exact v9 Module & Audit SHA-256 Hashes (Verified Against `verification.json`)

| File | SHA-256 |
| --- | --- |
| `calibration/region-lab/pilots/service-variability-followup-exec-r1/fs-store.mjs` | `e6d7d5788730cea1218f8ab753c9c83c746c400a62f724d22d5fb44a825af6a9` |
| `calibration/region-lab/pilots/service-variability-followup-exec-r1/receipt-gate.mjs` | `3a0c699194c0d5083db2594805ee06aa6a335c65f207722a7a6c331d2faa9bcb` |
| `calibration/region-lab/pilots/service-variability-followup-exec-r1/exec-controller.mjs` | `7a1cc3eec141d88c0cabcee15988565c9a0fa3523afeb0d1e32aaabde54551e2` |
| `calibration/region-lab/pilots/service-variability-followup-exec-r1/offline-executor.mjs` | `8c53c2d3269678d63c562c5d6b77cddfba19dd96f1cea49bc427aec8c6f075b3` |
| `calibration/region-lab/pilots/service-variability-followup-exec-r1/slot-supervisor.mjs` | `1e7665dca1e25cbcc250e502d5046ceb25523cc557b1cdacef2dd40b8497ae69` |
| `calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs` | `2907ec562511d47dca88afd673e9e500af963abf068e321ef40165c6fa566021` |
| `calibration/region-lab/pilots/service-variability-followup-exec-r1/exec.test.mjs` | `92febcd85a7f3ce17e8374fdd8f3aba06045039ef6fb4ca2e48f82b22f1d2f6e` |
| `docs/audit/region-lab-calibration-followup-exec-r1/run-offline-screen.mjs` | `1d48f3d6cf97ab0d83effce19f96c7c9fa484ebdd5a2c19118fd5754af9faf5e` |
| `docs/audit/region-lab-calibration-followup-exec-r1/slot-child-entry.mjs` | `f677de879d083d614dda2c06d2ea443b6999bb0648326bcd529c6934566c921f` |
| `docs/audit/region-lab-calibration-followup-exec-r1/verify-slot-outcome.mjs` | `91cce977d597509fbd5f66ec5262a6b20267aa11f3dc2de42fefd89478207213` |
| `docs/audit/region-lab-calibration-followup-exec-r1/build-packet.mjs` | `4574103b32cb4f6fa4b848669728da1d1d6e1ff67897357d6849e1cfd63f8cee` |
| `docs/audit/region-lab-calibration-followup-exec-r1/mutation-check.mjs` | `b8977a20159d95c3f910d40918999acda456743944b95166fb09ec86f12e3aa1` |
| `docs/audit/region-lab-calibration-followup-exec-r1/repro-v8-startup-timing.json` | `599971ad8f04b0267d78eb13d5c904b1c764c55ba8c2b636bf9eea8b77898885` |
| `docs/audit/region-lab-calibration-followup-exec-r1/review.tap` | `c21f69f873ed63ffdc3dc96ec7ec9b64a28d6ef9e52a4e69c68d0a6a1b80ca0b` |
| `docs/audit/region-lab-calibration-followup-exec-r1/mutations.json` | `e5eff910d600acfdab195fe352fb810c8d3b5d7966fb31873a5e05ff3763dc49` |
| `docs/audit/region-lab-calibration-followup-exec-r1/verification.json` | `c83ed2c4399b66e4dc293c20f695b8006e7c2e7b2def4cb848b82b8c6bb23b98` |

Archived prior evidence under `docs/audit/region-lab-calibration-followup-exec-r1/`: complete r1–r8 packets, receipts, continuation templates (r6–r8), TAP logs, mutation reports, and verification JSONs.

## 3. Verification Results

- **JS syntax (`node --check`):** **12/12 PASS**.
- **Exec suite (`review.tap`):** **20/20 PASS** on the first run (`186.5 s`), including:
  - **Test 20a (Paired pass case):** `5,001 ms` startup + `2,000 ms` preflight + `10,000 ms` work + `0 ms` post-ack **PASSES** `prepareContinuationProposal()`, records exact phase breakdown (`parentWallElapsedMs: 17001`, `verifiedInvocationElapsedMs: 22001`), and Slot 2 resumes with `priorElapsedMs: 22001`.
  - **Test 20b (Paired fail cases):** `5,001 ms` post-ack overrun with `0 ms` startup blocks continuation in both child (`SUPERVISOR_ACK_ALLOWANCE_EXCEEDED` → `PROCESS_EXIT_NONZERO:1`) and parent (`POST_ACK_WALL_ALLOWANCE_EXCEEDED`).
  - **Test 20c (Full-invocation 300 s / 900 s limits):** `20 s` startup + `10 s` preflight + `266 s` work (`+5 s` allowance = `301 s > 300 s`) rejects with `INVOCATION_WALL_BUDGET_EXCEEDED`; cumulative 900 s accounting includes startup and preflight across Slots 1 → 2 → 3.
- **Unchanged Pass 3 suite:** `service-variability-followup-r1/followup.test.mjs` **10/10 PASS** (`5.4 s`).
- **Disposable-copy code mutations (`mutations.json`):** `baselinePassed: true`, **36/36 detected** (`EM_01`–`EM_36`, `35m 53s` at bounded concurrency `4`, adding `EM_35_STARTUP_CHARGED_TO_POST_ACK_ALLOWANCE` and `EM_36_STARTUP_EXCLUDED_FROM_300S_BUDGET`).
- **Preservation (`verification.json`):** **599/599** protected files + **1/1** external qualified V6 DLL (`dc936f93...`) + **6/6** unchanged Pass 3 modules + **21/21** pinned packet files; main receipt and both continuation templates ALL INACTIVE; `runs/` absent; `bindingVerifyCachingAdded: false`; `newPredictionsExecuted: 0`; `physicalExecuted: false`; `productionCalibrated: false`.

## 4. Remaining Blockers & Disclosures

- **No authorization active** and no execution command provided.
- **All registered safety limits unchanged:** `300000 ms`, `3/900000 ms`, `75000 ms`, `64 MiB`, `3211264`, `256 MiB`, `45000 ms`, `2097152`, `3145728`, `concurrency: 1`, `automaticRetry: false`.
- **Residual trust assumption:** Host OS and local filesystem are trusted against local write compromise.
- **Junction test sandbox note:** Real `fs.symlinkSync(..., 'junction')` returned `EPERM` inside the Windows sandbox (`review-r2-run1.tap`); redirected-parent rejection is verified via an injected `fsOps` spy while real `assertAncestorChainSafe` ran on `node:fs` in Tests 1–8 and 10–20.
- **Heap flag caveat:** `--max-old-space-size=256` bounds V8 old-space only, not total process RSS.
- **Known untouched historical limitation:** `calibration/region-lab/pilots/service-variability-campaign-r2/campaign.test.mjs:366` remains unmodified and expected to fail after the completed authorized campaign.

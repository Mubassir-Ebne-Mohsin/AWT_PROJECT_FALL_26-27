# STRESSFORGE — Region Lab Confirmatory Runner Remediation & Inactive Packet P2 Review (`R1-P2`)

**Date:** 2026-12-26  
**Status:** **INACTIVE / BLOCKED** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p2`  
**Packet SHA-256:** `3816544dc2dda1bb4221f6849a2eca49ad2e7da9a2221998763fd68a50c6bbc1`  
**Main Approval Receipt (INACTIVE):** `01dae4416db2e2f044cfa961a733f3ecd1435a8f26a66941ba4c4ed61d4b4c38` (`authorized: false`, `attemptsAuthorized: 0`, `optionCStoragePolicyApproved: false`)  
**Supersedes:** P1 packet `rl-sv-confirmatory-r1-blocked-p1` (`e65f0c915f2ca4cfe3a3f8d40eeac9f1291f9080f2c12239c02bd62dc3029eae`, archived under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p1/`, manifest `c3cd0e83da01c32e3f92713b30eba0a513d35f0ca16974b3`)

No live predictions, physical captures, drift probes, native compilation/loading, receipt activation, gate changes, commits, or pushes were performed.

---

## 1. Pre-Fix Reproduction of Codex's Three P1 Runner Defects

All three defects reported against P1 were reproduced against the unmodified P1 modules before any edits and retained in `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p1-runner-defects.json` (`9e82e16dc758259c17880cbb254ea5270662c05607d08151fe82448fd6c3dbee`):

| # | Defect | Pre-fix P1 reproduction | P2 fix |
|---|---|---|---|
| **1** | **Scoring accepts repeated seed (`evaluator.mjs`)** | Passing `[2382576471, 2382576471, 2382576471]` with only **12** unique M/D records returned `candidateDPassCount: 54`, `totalCandidateDChecks: 54`, `confirmatoryNumericalAccepted: true`. | `contract.mjs` pins `REGISTERED_PRIMARY_SEEDS = [2382576471, 511051075, 2371402243]` and `REGISTERED_DIAGNOSTIC_SEEDS` (verified against `design.json`). `evaluator.mjs` enforces 3 distinct registered seeds (`PRIMARY_SEED_DUPLICATE`, `PRIMARY_SEEDS_NOT_REGISTERED`), independently enumerates and validates all **36 distinct primary M/D records** (status & identity fields) *before* scoring the 18 held-out captures, and requires `distinctPrimaryRecordsValidCount === 36` for `studyComplete` and `confirmatoryNumericalAccepted`. |
| **2** | **Offline runner trusts declared `totalUniqueRecords: 252` (`runner.mjs`)** | Passing `{ totalUniqueRecords: 252, batches: [{ batchId: 'offline-1', records: [{ roleKey: 'fake' }] }] }` consumed `attempt.offline-1.json` (`attemptConsumed: true`, `status: 'VERIFIED_COMPLETED'`). | Added `validateOfflinePlanBeforeAttempt()` called inside preflight *before* `consumeUnitAttemptAtomic()`. Independently builds the exact 252 canonical role map (`180` `fit-4x-pooled` incl. `36` primary + `72` `1x/2x` ablation) and verifies exact 6 batches × 42 records, `batchId`, `workHash`, `planHash`, zero duplicates, zero unexpected/missing roles, and field/flag equality. Rejections write only under `process-evidence/rejected/` with `attemptConsumed: false`. |
| **3** | **Offline runner skips `heldout-3 → offline-1` continuation approval (`runner.mjs`)** | Calling `runConfirmatoryOfflineSlot({ slotId: 'offline-1' })` with no `continuationReceipt` or `priorBatchEvidence` consumed `attempt.offline-1.json` (`attemptConsumed: true`). | `runConfirmatoryOfflineSlot()` enforces exact predecessor mapping (`offline-1 ← heldout-3`, `offline-2 ← offline-1`), `priorBatchEvidence`, and `verifyContinuationApproval()` inside preflight *before* `consumeUnitAttemptAtomic()`. Also tightened `runConfirmatoryPhysicalBatch()` with exact predecessor validation (`fit-1 ← null`, `fit-2 ← fit-1`, `heldout-1 ← fit-2`, `heldout-2 ← heldout-1`, `heldout-3 ← heldout-2`). Added 6th inactive continuation template `continuation.offline-1-to-offline-2.json`. |

---

## 2. Option C Schema-Derived Storage Bound Proof (Unchanged 64 MiB Cap)

All calculations preserve `CONFIRMATORY_LIMITS.maxCumulativeStudyBytes = 67,108,864 B` (`64.00 MiB`) and all 27 unchanged R1/R2 rules (`R2_RULES_SHA256 = 475226cd...`).

### Schema-Proven Compact JSON Ceilings (Zod-Validated)

- **`rootSchema` row** (12 fields, worst IEEE-754 finite float `1.1111111111111112e-100`, `id: 19999`, `'UNRESOLVED'`, compact canonical JSON + `\n`): **`405 B/row`** (observed max in `campaign-r2`: `295 B`; runtime hard ceiling remains `RULES.maxRowBytes = 2,048 B`).
- **`plan.arrivals[i]` entry** (compact canonical JSON + `,`): **`115 B/arrival`**.
- **`monitorSchema` sample** (compact canonical JSON + `\n`): **`83 B/sample`** (`700` samples/capture cap covers `350 s / 500 ms` > `265 s` max capture + `30 s` cleanup).
- **2-node confirmatory offline record** (`RL_SV_CONFIRMATORY_R1` fixed graph schema): **`16,384 B/record`** (`16 KiB`; observed max across all **912** `followup-r1` records: `8,183 B`, min `8,083 B`, mean `8,123 B`; enforced via `store.writeOfflineRecord()` as `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED`; engine hard ceiling remains `RULES.maxResultBytes = 2 MiB`).
- **Headers & metadata**: `4,096 B` capture header + `2,048 B` plan header per capture; `65,536 B` metadata/attempts/transcripts per standalone invocation (`× 7` max invocations = `458,752 B`).
- **Peak single-capture transient write overhead**: `maxSingleCaptureRoots × 405 × 2 + 65,536 B` (covers simultaneous transient `stdout.ndjson` + atomic `.tmp` before verified commit and cleanup).

### Exact Deterministic Root Counts & Comparison Across Mean Floors

Fit arrival counts are **exact and deterministic** from `design.json` seeds at `5 rps` (`20 s + 240 s`): **`10,307` roots** total across 8 fit captures (`max single: 1,326` in `fit/V/1`). Held-out arrival counts are exact deterministic sums across the 18 `design.json` held-out seeds (`20 s + 189 s` C / `20 s + 190 s` V) at `rateRps = (rho × 1000) / totalMeanMsFloor`:

| Scenario / `totalMeanMsFloor` | Total 26 roots | Max single capture | Persistent single-copy (MiB) | Transient peak (MiB) | Option C peak single-copy (MiB) | Headroom vs 64 MiB | Option C fits? | Schema dual-copy (MiB) | Dual-copy fits? |
|---|---:|---:|---:|---:|---:|---:|:---:|---:|:---:|
| **25.5 ms** | 83,886 | 6,720 | 47.57 | 5.25 | **52.82** | +11.18 | YES | 79.97 | NO |
| **25.0 ms** (nominal target `20 + 5 ms`) | 85,348 | 6,845 | 48.29 | 5.35 | **53.64** | +10.36 | YES | 81.26 | NO |
| **24.0 ms** | 88,457 | 7,100 | 49.83 | 5.55 | **55.38** | +8.62 | YES | 84.00 | NO |
| **23.0 ms** | 91,950 | 7,398 | 51.57 | 5.78 | **57.34** | +6.66 | YES | 87.08 | NO |
| **22.0 ms** (**Option C registered floor**, −12%) | 95,558 | 7,706 | 53.36 | 6.02 | **59.37** | +4.63 | **YES** | 90.26 | NO |
| **20.0 ms** | 104,102 | 8,470 | 57.59 | 6.61 | 64.20 | −0.20 | NO | 97.80 | NO |

By contrast, unchanged generic ceilings remain infeasible inside `64 MiB` at the `22.0 ms` floor:
- Unchanged `RULES.maxRowBytes = 2,048 B` **dual-copy** (`collection.json` + `stdout.ndjson`): **`373.46 MiB`** (INFEASIBLE)
- Unchanged `RULES.maxRowBytes = 2,048 B` **single-copy**: **`186.73 MiB`** (INFEASIBLE)
- Generic offline envelope (`252 × 3 MiB`): **`756.00 MiB`** (INFEASIBLE)
- Schema-bound `405 B/row` **dual-copy**: **`90.26 MiB`** at `22.0 ms` / **`81.26 MiB`** at `25.0 ms` (INFEASIBLE)

End-to-end reservation proof (Test 12): in a disposable temporary store at the `22.0 ms` floor (`95,558` roots + `7` invocations metadata + `252` offline records at `16,384 B`), `store.reserveForPhysicalUnit()` admitted the **26th capture**, `store.reserveForOfflineUnit()` admitted the **252nd offline record**, total study bytes stayed strictly `<= 67,108,864 B`, an oversized offline record (`> 16,384 B`) threw `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED`, and an over-cap reservation (`headroom + 1`) threw `STORAGE_CAP_EXCEEDED`.

### Two Option C Policy Terms Requiring Explicit Owner Sign-Off

No silent gate or contract change was made. Activating Option C requires explicit owner approval for:
1. **Single persistent row copy:** persist raw capture rows once in compact canonical `collection.json` and verify/discard transient `stdout.ndjson` after atomic commit rather than retaining permanent dual copies.
2. **Schema-derived reservation bounds:** reserve storage using the fixed confirmatory schema ceilings (`405 B/row`, `115 B/arrival`, `83 B/monitor × 700`, `16,384 B` per 2-node offline record, `65,536 B` metadata/invocation, plus peak single-capture transient `stdout + .tmp` overhead) while keeping `RULES.maxRowBytes = 2,048 B`, `RULES.maxResultBytes = 2 MiB`, and the `64 MiB` cumulative cap unchanged.

---

## 3. Offline Tests, Behavioral Mutations & Packet Verification

- **Syntax (`node --check`):** **10/10** `.mjs` files PASS (`service-variability-confirmatory-r1/*` and `docs/audit/region-lab-calibration-confirmatory-exec-r1/*`).
- **Offline tests (`review.tap`, `f13448e4c316df5b002aff5d7ae0221d5e8b79830ddd2a7a54a9069137e6b048`):** **12/12 PASS** (covering Tests 1–8 plus new Tests 9–12 for repeated/unregistered/missing/mismatched primary records, forged/duplicate/tampered offline plans before attempt consumption, `heldout-3 → offline-1` & `offline-1 → offline-2` continuation enforcement before attempt consumption, and Option C end-to-end 26+252 storage reservation inside `64 MiB`).
- **Behavioral code mutations (`mutations.json`, `6840b52cf7cbd882ba19f8e3f05c8f327d405beace59264684cb94ea4e3642f8`):** **16/16 `BEHAVIORAL`** (`syntaxOk: true`, `baselinePassed: true`, every mutation caught by a targeted TAP test). Initial P2 run (`mutations-p2-run1.json`, `b6808fa1db2008a59cafc906a4b926448b4c467841b749a7252db40094f06f6a`) is retained (**15/16**: `RM_13` initially escaped because `totalCandidateDChecks === 54` masked relaxing `distinctPrimaryRecordsValidCount === 36`; refined `RM_13` to mutate the upfront missing/failed primary-record check directly).

### P2 Packet & Inactive Receipts

| Artifact | SHA-256 |
|---|---|
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json` (`24` pinned files) | `3816544dc2dda1bb4221f6849a2eca49ad2e7da9a2221998763fd68a50c6bbc1` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/approval.confirmatory.json` (INACTIVE) | `01dae4416db2e2f044cfa961a733f3ecd1435a8f26a66941ba4c4ed61d4b4c38` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `2149c7c5e5a54fac80c00f10aa7138b305a88bc1a562cc258d8bfdd9ca9e3ec9` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `e3726fa5d54313880de6278da85719c1b78d433d29862e4c92749f63df167912` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `b0772c8631f1d7e60d086fcbb606d186c9b29f855c3031dd3ee8e8949f847d90` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `9f059b370edaea31ac014cf33d2aa96410216f05176d66a14d12950743e4dda0` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `604716592d9b4616f3e0d6a71d5f872b478b07761ed07ed180f9541d10dcb91e` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `ee461ed9a613443fc942c5c49e9d3d57874ad0247ded04c2103cad60b0a796f4` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/verification.json` | `c42247573cad3b0dbb3bd0fd02ecdd8344de2becf1cf17dc7c3adaa67d833b9e` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p1-runner-defects.json` | `9e82e16dc758259c17880cbb254ea5270662c05607d08151fe82448fd6c3dbee` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p1/manifest.json` | `c3cd0e83da01c32e3f92713b30eba0a513d35f0ca16974b3` |

### Preservation Verification

- **Design verifier (`verify-design.mjs`):** **27/27** positive checks PASS, **45/45** invalid designs REJECTED, `design.json` unchanged (`a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`).
- **Protected baseline:** **599/599** protected files + **1/1** external qualified V6 DLL (`dc936f93...`) + **21/21** `v9` packet pins (`353f304e...`) + **6/6** Pass 3 helpers + **912** retained follow-up records + `empirical-analysis.json` (`267a4f27...`) intact; `attempt.slot-3.json` absent; confirmatory `runs/` absent; all three archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`) verified.

---

## 4. Remaining Blockers Before Any Live Execution

1. **Owner sign-off on Option C's two storage-policy terms** (single persistent row copy + schema-derived reservation bounds under the unchanged `64 MiB` cap and 27 rules).
2. **Live V6 physical launcher wiring** (replacing the fail-closed stub in `run-confirmatory-offline.mjs` only in a subsequent reviewed source-only change after Option C sign-off).
3. **Separate explicit owner execution authorization** per standalone batch/continuation transition (all authorizations currently `false`/`0`).

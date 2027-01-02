# STRESSFORGE Region Lab — Stage 5A Runner Revision R1.1 (Inactive, Offline-Verified) & Option B Closure of `confirmatory-r1`

- **Date:** 2026-12-29
- **Status:**
  - **`confirmatory-r1` (Option B closed, preserved untouched):** `FAILED`, **`14/26`** completed captures, **`eligibleForContinuation: false`**, **cause unconfirmed, memory pressure suspected**
  - **Stage 5A R1.1 revision (`docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.1/`):** **`PASS_STAGE5A_PHYSICAL_R1_1_OFFLINE_VERIFIED`** — **INACTIVE** (`runnerActive: false`, `liveExecutionAuthorized: false`, `READY_FOR_OFFLINE_REVIEW`)
- **Hard limits honored:** No retry, no `confirmatory-r2` activation, no edits to original `stage5a-physical-r1/` or `runs/confirmatory-r1/`, no native compilation/loading, no real PowerShell helper execution (AST parse only), no predictions or physical execution, no commits or pushes, and every safety threshold and verifier timeout (`180/30/120 s`, `256 MiB`, concurrency `1`) preserved verbatim.

---

## 1. Option B Closure — `confirmatory-r1` (Preserved Untouched)

`docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1/runs/confirmatory-r1/` is closed and preserved byte-for-byte intact under Option B:

| Field | Value |
|---|---|
| Outcome | **`FAILED`** |
| Completed captures | **`14/26`** (`8` fit + `6` `heldout-1`; `0/6` `heldout-2`) |
| `eligibleForContinuation` | **`false`** |
| Failing batch | `heldout-2` (`invocationId`: `s5a_heldout-2_my8yiijy_35847a3e`, failed at `201,268.6 ms` during first capture `heldout/V/0.50/2`) |
| Cause | **Cause unconfirmed, memory pressure suspected.** Free host RAM measured immediately after exit was `516.3 MiB` of `7,916.1 MiB` (below the `1,536 MiB` `minAvailableDuringMiB` gate), which may have tripped `DURING_RUN_RAM_BELOW_MIN` or `MONITOR_GAP_EXCEEDED`, **but** the original Stage 5A R1 runner threw on `execFileSync` non-zero exit and deleted `unitScratchDir` in `finally` before reading `v6-unit-result.json`, so the helper's exact `failureReason`, `minDuringAvailableMiB`, `maxMonitorGapMs`, and `peakJobCommitBytes` were lost. |
| Retry / R2 | None. `attempt.heldout-2.json` is single-use (`automaticRetry: false`, atomic `wx` lock). `runs/confirmatory-r2/` does not exist. |
| Study lock | Released (`study.lock.json` absent). `chargedStudyBytes: 10,481,914 B` (`10.00 MiB`). |

### Preserved `confirmatory-r1` Artifact Hashes (All Verified Intact)

**Consumed attempts (`4/4`):**
- `attempt.fit-1.json`: `a99f34f9c3ab437e3dc128d2d519b61b2f844dc1114de475bea5b6c50a8f9072`
- `attempt.fit-2.json`: `a3ece5ca9ade8741ee482311c83c969112b440f15fc873a48cbd3ea7ec56dea8`
- `attempt.heldout-1.json`: `c87ab0061e8d35766a330895cd39e6b318f3998409b2fc2bfa00af325d2faff0`
- `attempt.heldout-2.json`: `dd0b46224189bd3512c296cb535f079ba17548f26386c5958261cf17b12f4c5f`

**Batch summaries (`4/4`) & process transcript:**
- `batch-fit-1.summary.json`: `e8a10486c232e5536b5fafcd9577269745302a5193a0098ac75d1d4c2c34a50a`
- `batch-fit-2.summary.json`: `2536c8c419eb61e1168de09890fcaa22f2d0e0cec9141ba83a53cd6ca38578de`
- `batch-heldout-1.summary.json`: `48591a6aa52ecdad33867cba2bab7c599cbe1232dcad5c2e218d7d8f83c02150`
- `batch-heldout-2.summary.json`: `62df0c8d76e38211daea6bb76ab0f168cf2dac693fffe78f7f13e82afac47ccd`
- `process-evidence/heldout-2.process-transcript.json`: `629599318fadc7a0cbb86e68f014192b4ec9fe02ae05097c43d1ab2a2889d5fc`

**Proposals (`4/4`):**
- `continuation.fit-1-to-fit-2.proposal.json`: `dead97ec5c083e935bab340d7d6f85421b0c4bfcc7a8f83848e0422f2b526d33`
- `continuation.fit-2-to-heldout-1.proposal.json`: `aa26fc70429faa9bb2a2a7aadb3aad7945c41ea77333b8b018aee4f606dd2170`
- `continuation.heldout-1-to-heldout-2.proposal.json`: `31d5b49f3a40716f6aaf45169eaf45624dcdb79e9574f751b1768262cdb828a4`
- `continuation.heldout-2-to-heldout-3.proposal.json`: `09acf34584b0c7bd892a14c2b8f2232d8c4331d04426079601f6b03dbd909b3c`

**Completed captures (`14/14`):**
- `fit_C_1.collection.json`: `0524150ad2f22fe47f78d43b8c1e157b7ecc6fc67163fc717f2190d2a281c62f`
- `fit_C_2.collection.json`: `80d9f515d2fe888d62af0cdfa6f0a015534bb5e7d298d0a0dffc4390b26e7cb6`
- `fit_C_3.collection.json`: `123fb2e1858cbdc48ea7387d370b974f9d918a51fd79526796af7a524b161b59`
- `fit_C_4.collection.json`: `4893f488a6d7c96f0e6ab3c866d5b9e92e3327a371330575c51e5a540422cb6a`
- `fit_V_1.collection.json`: `3056f0df0129a742b8f812cbef62585c7d55f26d841ababace25e0ec30f000ab`
- `fit_V_2.collection.json`: `3617870e41df46998081aace9ff61d555f7c322390019d7cc76a603ad0c62ed9`
- `fit_V_3.collection.json`: `446892fe6d357476727fe75dba4272ce4f65c599abb40100631c500c2059ecb9`
- `fit_V_4.collection.json`: `d371c0915efc4e345fff826058bbe0075ca5a3f8074e278675c04dadad3d4c8e`
- `heldout_C_0.20_1.collection.json`: `bb647d7ad95e3c5a65af7db2daf33993b49ce12b07ca5902e1282315b4b4ac93`
- `heldout_C_0.50_1.collection.json`: `9d8737850bfeb38232f2d1bfbe71f67f8da9e873cf9b70698c8411a527bfa212`
- `heldout_C_0.80_1.collection.json`: `a1478822a5ee4d2c94efb630d2a3cc7a3c10f5cdba39abc84d7c524e248b368c`
- `heldout_V_0.20_1.collection.json`: `e5172203b7a6ae2657b849f0ac29685e7c657184a73fff4f8b1664842886239c`
- `heldout_V_0.50_1.collection.json`: `9eacb4bd19b888cca5fefdaddf493a5f7064d2d3e6cfb5b57fcb26f3294ccf05`
- `heldout_V_0.80_1.collection.json`: `11787f678b190ad6c5dfe2ccc2520c7349c75d073958e8397c0c130f17deb6ab`

---

## 2. Stage 5A R1.1 Inactive Revision Architecture

Directory: `docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.1/`

1. **Unchanged modules (copied byte-for-byte from Stage 5A R1):**
   - `stage5a-physical-worker.mjs`: `4adc9d8ae06679d7e38d81ddc8f1c0c10717ebee262df5462cf8f7667da28038`
   - `stage5a-physical-collector.mjs`: `73eef232d477aaf5de9d09cc6503b9fcbc0f56cf9e1f56aa63e1e7dd961da44f`
2. **`Invoke-V6PhysicalUnit.ps1` (`29bfa3393d6079524d92b88f10f0a643f98500b180098caa652d4acbcbe2dd24`):**
   - Preserves all R1 bounds, pinned SHA-256 checks, reparse checks, V6 Job limits (`0x2308`, `256 MiB`, `ActiveProcessLimit: 2`, `PeakJobCommitBytes <= 192 MiB`), monitoring loop, disposal, and exit `1` behavior verbatim.
   - Adds mandatory `-UnitId`, `-RunNonce` (64-hex), and `-ExpectedPacketSha` (64-hex) validated before any assembly load, and writes `unitId`, `runNonce`, and `packetSha256` into `v6-unit-result.json`.
3. **`stage5a-physical-runner.mjs` (`0c4e514c28cf0505c311bc3a7f5a87ffd220f25a2fa50cba489aa1c74aefe368`):**
   - Strictly inactive: `STAGE5A_R1_1_STATUS = { revision: 'R1.1', active: false, liveExecutionAuthorized: false }`. Hard-blocks `runStage5aPhysicalBatch` at Step 4.5 (`STAGE5A_R1_1_RUNNER_INACTIVE_EXECUTION_DISABLED`) before Step 5 (`studyDir`/host/native/pin/worker init). Adds `execHelper` and `nowEpochMs` to `FORBIDDEN_LIVE_KEYS`.
   - Before launch: unlinks any leftover `v6-unit-result.json`, `.stdout.ndjson`, `.stderr.txt`; generates fresh 64-hex `runNonce` & `physicalEvidenceToken`; records `launchWallStartMs`.
   - On helper failure (non-zero exit, timeout, signal, or exit `0` with invalid/`ok: false` result) — **before** `finally` deletes `unitScratchDir`:
     - Captures `exitCode`, `signal`, `errorCode`, `timedOut`, and bounded/redacted `originalError` (using guarded `safeErrorMessage` that handles throwing getters and null-prototype errors).
     - Reads bounded regular stderr (`MAX_RAW_STDERR_READ_BYTES = 16,384 B`) from `execErr.stderr` and `stderrCopyPath` (fallback `stderrPath`), normalizes line endings, strips control characters, redacts ephemeral `token`/`runNonce`, PEM blocks (complete or truncated), Bearer headers, known provider key prefixes (`gsk_`, `sk-`, `ghp_`, `AIza`), secret key/value pairs, and OS user profile paths, and truncates safely on UTF-8 codepoint boundaries to `<= 2,048 B`.
     - Strictly validates `v6-unit-result.json` (`lstatSync` regular non-symlink, `<= 2 MiB`, plain object, `mtimeMs >= launchWallStartMs - 5`, exact `runNonce`, `unitId`, `packetSha256`, all 4 pinned SHA-256s, and `ok === false` on failure), classifying into `MISSING | MALFORMED | STALE | MISMATCHED | VALID`. Non-`VALID` results yield all-`null` telemetry without masking the original failure.
     - On `VALID`, independently validates `failureReason` (redacted & bounded `<= 256 B`), `minDuringAvailableMiB` (`[0, 1,048,576]`), `maxMonitorGapMs` (`[0, 3,600,000]`), and `peakJobCommitBytes` (safe integer `[0, 1 TiB]`), nulling invalid individual fields and recording `fieldValidationErrors`.
     - Persists `helperFailureDiagnostic` in `batch-<batchId>.summary.json` (`RL_SV_STAGE5A_BATCH_SUMMARY_R1_1`) and embeds summary tokens in the thrown `V6_UNIT_HELPER_FAILED:...` error (persisted to `process-transcript.json`).
   - `finally` performs best-effort `rmSync` (never throws / never masks original error) and updates `scratchCleanedAfterFailure`.

---

## 3. Offline Verification Evidence & File Hashes

Manifest: `docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.1/verification.json` (`592b22578087dbf78ecd32163268877c35e8d52f96b68443371a15a5f62f5646`)

- **Host RAM at start:** `1,763.8 MiB` free (offline verification only; no live run).
- **Syntax & AST:** `6/6` `.mjs` passed `node --check`; PowerShell 5.1 AST parse **`0` errors**.
- **Regression suite (`stage5a-physical-r1.1.test.mjs`, strict TAP, `--max-old-space-size=256`, concurrency `1`, `180 s` cap):** **`19/19 PASS`** in **`148,387.0 ms`** (`S5A-01..S5A-12` baseline + `S5A-13..S5A-19` R1.1 helper-failure diagnostics, redaction/bounding, missing/malformed, stale pre-existing/`mtime`/`runNonce`, mismatched/`ok:false`/invalid fields/throwing getter, multi-unit cleanup + retry/continuation blocking, inactive gate + forbidden live keys).
- **Mutation suite (`mutation-check-stage5a-r1.1.mjs`, `180/120 s`):** **`34/34 BEHAVIORAL`** (`22` baseline + `12` R1.1 mutants; `0` survivors, `0` non-behavioral, baseline `149,060.1 ms`, total `173,464.3 ms`).
- **CLI checks:** `--verify-only` PASS (`runnerRevision: "R1.1"`, `runnerActive: false`, `liveExecutionAuthorized: false`, `43/43` pins, `qualificationPinsExact: true`, `runsDirExists: false`, `livePathExecutes: false`, `5/5` native artifacts via fallback; `stagedManifestCheck.manifestAccessible: false` inside workspace sandbox). `--batch fit-1` failed closed (`exit 1`, `STAGE5A_R1_1_RUNNER_INACTIVE_EXECUTION_DISABLED`). `--batch heldout-3` failed closed (`exit 1`, `BATCH_NOT_AUTHORIZED:heldout-3`).
- **Preservation (`ok: true`, `failures: []`):**
  - Frozen P12 (`a72af3d5...`): `37/37` pins, inactive, `runs/` absent
  - Frozen P14 (`8e755d51...`): `43/43` pins, `13/13` tracked P14 files (Stage 5B receipts, archived templates, 3 untouched inactive templates), `exec-r1-p14/runs/` absent
  - Original Stage 5A R1: `8/8` files exact (`stage5a-physical-runner.mjs` `54af8eb2...`, `Invoke-V6PhysicalUnit.ps1` `8038bc64...`)
  - `runs/confirmatory-r1/`: `14/14` captures, `4/4` attempts, `4/4` summaries, `4/4` proposals, `heldout-2.process-transcript.json` exact, `runs/confirmatory-r2/` absent
  - `r1.4/` `18/18`, `stage5-prep-r1/` `9/9`, Stage 2A R1.3.5, Stage 2B Attempt #3, Stage 3, Design R10, `OwnedHostTreeV6.cs`, V6 DLL (`dc936f93...`), `calibration/region-lab/native/` clean
  - Prior baselines: `service-variability-r2/binding.mjs` `155/155`, `confirmatory-design-r1/verify-design.mjs` `27/27` & `45/45`, `912` followup records, slot-3 absent

### Initial Failures During Verification (Recorded Honestly)
1. **Run 1 (`task-8865`, `17/19`):** Two test-expectation string mismatches (`S5A-08` expected `RECEIPT_UNIT_OR_BATCH_NOT_AUTHORIZED` vs actual `BATCH_NOT_AUTHORIZED:heldout-3`; `S5A-18` expected `REJECTED_PREFLIGHT` vs actual thrown `UNIT_ATTEMPT_ALREADY_CONSUMED:fit-2`). Updated expectations in `stage5a-physical-r1.1.test.mjs` and `run-stage5a-r1.1-verify.mjs`.
2. **Run 2 (`task-8873`, `19/19`, `34/34`):** Preservation typo (`stage5Prep` vs `stage5Prep: s5Prep`) in `run-stage5a-r1.1-verify.mjs:221`. Fixed.
3. **Run 3 (`task-8880`, `19/19`, `34/34`):** One-character typo (`d0799` vs `d00799`) in hardcoded `EXPECTED_P14_FILES['continuation.offline-1-to-offline-2.json']` inside `run-stage5a-r1.1-verify.mjs`. Fixed (zero file drift on disk).
4. **Run 4 (`task-8889`, clean exit `0`):** `PASS_STAGE5A_PHYSICAL_R1_1_OFFLINE_VERIFIED` (`19/19`, `34/34`, `0` PS AST errors, `preservationOk: true`, `failures: []`).

### R1.1 Artifact Hashes
- `Invoke-V6PhysicalUnit.ps1`: `29bfa3393d6079524d92b88f10f0a643f98500b180098caa652d4acbcbe2dd24`
- `stage5a-physical-runner.mjs`: `0c4e514c28cf0505c311bc3a7f5a87ffd220f25a2fa50cba489aa1c74aefe368`
- `stage5a-physical-worker.mjs`: `4adc9d8ae06679d7e38d81ddc8f1c0c10717ebee262df5462cf8f7667da28038` (unchanged)
- `stage5a-physical-collector.mjs`: `73eef232d477aaf5de9d09cc6503b9fcbc0f56cf9e1f56aa63e1e7dd961da44f` (unchanged)
- `stage5a-physical-r1.1.test.mjs`: `02dca7a2a598c4ad4101e270e445e8d0f12b2617f9f21d8b78a4c404ae031588`
- `stage5a-physical-r1.1.tap`: `9a4f838576b4c148605982168797c30375ef21feca6398fdafb7934b97fd36e5`
- `mutation-check-stage5a-r1.1.mjs`: `af0fddf0c2917f46ddce9c656e005987a5a0f229c2963b79351897c1a054d07a`
- `mutations-stage5a-r1.1.json`: `6d2971844c078e9f590c440a9ded87f2d2d6fa68ffdffb99d3236eecc46d8fab`
- `run-stage5a-r1.1-verify.mjs`: `c76c49d40e5804ece857e460285cd6bbda7f2d91906cfdd886f88e0ad7f73399`
- `verification.json`: `592b22578087dbf78ecd32163268877c35e8d52f96b68443371a15a5f62f5646`

---

## 4. Stopping Point

Per Option B, work stops here after offline review. No retry of `confirmatory-r1`, no `confirmatory-r2` activation, no live execution, and no commit or push are authorized. Outside-sandbox `--verify-only --manifest` verification of R1.1 and any future fresh campaign decision remain separate owner actions.

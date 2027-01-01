# STRESSFORGE Region Lab — Stage 5A Runner Revision R1.2 (Inactive, No-WMI Monitor & Sample-Safe Polling) & `confirmatory-r2` Closure

- **Date:** 2026-12-30
- **Status:**
  - **`confirmatory-r2` (closed, preserved untouched):** **`FAILED`**, **`0/26`** completed captures, **`eligibleForContinuation: false`**, confirmed failure **`MONITOR_GAP_EXCEEDED:1262.67`** (not low RAM: `minDuringAvailableMiB: 3,053.949 MiB`, `peakJobCommitBytes: 60,350,464 B`).
  - **Stage 5A R1.2 revision (`docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2/`):** **`PASS_STAGE5A_PHYSICAL_R1_2_OFFLINE_VERIFIED`** — **INACTIVE** (`runnerActive: false`, `liveExecutionAuthorized: false`, `READY_FOR_OFFLINE_REVIEW`).
- **Hard limits honored:** No retry of `confirmatory-r2`, no `confirmatory-r3` activation, no edits to `r1/`, `r1.1/`, `r1.1-live/`, `confirmatory-r1/`, `confirmatory-r2/`, `exec-r1-p14/`, `exec-r2-p14/`, frozen P12, `r1.4/`, `stage5-prep-r1/`, or Stage 8/9 evidence; no native compilation/loading, no real `Invoke-V6PhysicalUnit.ps1` execution (AST parse only), no predictions or physical execution, no commits or pushes, and every safety threshold, sample cap, and timeout preserved verbatim.

---

## 1. Closure of `confirmatory-r2` (`fit-1`, Preserved Untouched)

Directory: `docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.1-live/runs/confirmatory-r2/`

| Field | Value |
|---|---|
| Outcome | **`FAILED`** |
| Completed captures | **`0/26`** (`fit/C/1` failed at `42,655.8 ms`) |
| `eligibleForContinuation` | **`false`** |
| Validated diagnostic (`resultStatus: "VALID"`) | **`failureReason`: `MONITOR_GAP_EXCEEDED:1262.67`**, `exitCode: 1`, `minDuringAvailableMiB: 3,053.949 MiB`, `maxMonitorGapMs: 1,262.67 ms`, `peakJobCommitBytes: 60,350,464 B` (`57.55 MiB <= 192 MiB`), `capturedBeforeScratchCleanup: true`, `scratchCleanedAfterFailure: true` |
| Root cause | Synchronous WMI RPC `Get-CimInstance -ClassName Win32_OperatingSystem` inside `Invoke-V6PhysicalUnit.ps1`'s monitoring loop. Even in `confirmatory-r1`'s 14 passing captures, WMI RPC inflated every `400 ms` wait to `~496 ms` (`maxGapMs: 512–592 ms`); a transient WMI stall during `confirmatory-r2` `fit/C/1` pushed the gap to `1,262.67 ms > 1,000 ms` despite `3,053.9 MiB` free RAM. |
| Study lock / retry | Released (`study.lock.json` absent). `attempt.fit-1.json` is single-use (`automaticRetry: false`). `runs/confirmatory-r3/` does not exist. |

### Preserved `confirmatory-r2` Artifact Hashes
- `attempts/attempt.fit-1.json`: `96933bd90742d4505ab9433a0f518bda0ceca669b817a40aa80fdf5d2b50b1c0`
- `process-evidence/fit-1.process-transcript.json`: `4a26f0075d5d0efb08459dc3be8d6198a2c1ad789d6539745eacaca88ff23cf4`
- `stage5a-summaries/batch-fit-1.summary.json`: `3c35263dca7f51d2d5cc84974d01484005a9dfed01473ad0dc096fb2de772b33`
- `stage5a-proposals/continuation.fit-1-to-fit-2.proposal.json`: `3aba68cb123a1a0a516f406cae3e80a79e10b5325d431ac1d50d5857b3cac906`
- `exec-r2-p14/approval.confirmatory.json`: `10faa91181b8d002ca3d3646b24ed73ee6002db6f090aff940cc01f646dda426`
- `stage5a-physical-r1.1-live/stage5a-physical-runner.mjs`: `ad2b48613ae3bac0a420a498c62c8bc4f2c8752efcf9708eff7a02459ac4f1bd`

---

## 2. Stage 5A R1.2 Changes (Source-Only, Inactive)

Directory: `docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2/`

1. **`Invoke-V6PhysicalUnit.ps1` (`a7db9f21b064a00131a2215c835ab6a13438583023a42913b37b3a261f55c4ac`):**
   - Replaces synchronous WMI RPC (`Get-CimInstance -ClassName Win32_OperatingSystem`) with built-in .NET Framework 4.0 GAC `Microsoft.VisualBasic.Devices.ComputerInfo.AvailablePhysicalMemory` (measured steady-state: **`0.1886 ms`** average over 100 calls, zero WMI RPC, zero C# compilation).
   - Updates default `[int]$MonitorIntervalMs = 450` (within unchanged `1..500 ms` bound).
   - **Why `450 ms` instead of `250 ms`:** `OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture = 700`. At `250 ms`, a `265 s` fit cell produces `~1,060` samples (exceeding the `700`-sample cap). At `450 ms`, a `265 s` fit cell produces `4 + floor(265000 / 450) = 592 <= 700` samples, and even the `300 s` hard wall ceiling produces `4 + floor(300000 / 450) = 670 <= 700` samples — while providing `~550 ms` of pure OS-scheduler headroom below the unchanged `MaxAllowedMonitorGapMs = 1,000.0 ms` ceiling.
   - Preserves all R1.1 bindings (`-UnitId`, `-RunNonce`, `-ExpectedPacketSha`), pinned SHA-256 checks, reparse checks, V6 Job limits (`0x2308`, `256 MiB`, `ActiveProcessLimit: 2`, `PeakJobCommitBytes <= 192 MiB`), `MinDuringMiB = 1536`, disposal, and exit `1` behavior verbatim.
2. **`stage5a-physical-runner.mjs` (`fe54ae85d56d03e2665b44c3a25abf5f81dbe51191c8476710367fd20d2ded0c`):**
   - Strictly inactive: `STAGE5A_R1_2_STATUS = { revision: 'R1.2', active: false, liveExecutionAuthorized: false }` (`STAGE5A_R1_2_RUNNER_INACTIVE_EXECUTION_DISABLED`).
   - Exports `STAGE5A_MONITOR_INTERVAL_MS = 450` and passes `'-MonitorIntervalMs', '450'` to `Invoke-V6PhysicalUnit.ps1`.
   - Supports `--p14-dir` in CLI args (still blocked by the inactive gate before Step 5).
   - Preserves 100% of R1.1's helper-failure diagnostic capture, validation, redaction, bounding, and cleanup logic (`format: 'RL_SV_STAGE5A_BATCH_SUMMARY_R1_2'`).
3. **Unchanged modules from R1 / R1.1:**
   - `stage5a-physical-worker.mjs`: `4adc9d8ae06679d7e38d81ddc8f1c0c10717ebee262df5462cf8f7667da28038`
   - `stage5a-physical-collector.mjs`: `73eef232d477aaf5de9d09cc6503b9fcbc0f56cf9e1f56aa63e1e7dd961da44f`

---

## 3. Offline Verification Evidence (`task-8980`, First Run Clean, Exit `0`)

Manifest: `docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2/verification.json` (`fbbfda794927a0d4413ed75acbf6a1d48a4adf476ca089ad1e1180dd728ea20f`)

- **Host RAM at start:** `1,812.1 MiB` free (offline verification only).
- **Syntax & AST:** `6/6` `.mjs` OK; PowerShell 5.1 AST parse **`0` errors**.
- **Tests (`stage5a-physical-r1.2.test.mjs`, strict TAP, `256 MiB`, concurrency `1`, `180 s` limit):** **`20/20 PASS`** (`134,210.8 ms`) — baseline `S5A-01..S5A-19` (with `S5A-06` enforcing `ComputerInfo.AvailablePhysicalMemory` present and `Get-CimInstance`/`Get-WmiObject` absent) + new `S5A-20` (verifying `STAGE5A_MONITOR_INTERVAL_MS === 450`, `<= 500`, `< 1000`, `<= 700` samples at `300 s`, and verbatim forwarding in `psArgs`).
- **Mutations (`mutation-check-stage5a-r1.2.mjs`, `180/120 s`):** **`36/36 BEHAVIORAL`** (`34` baseline + `2` R1.2 mutants: `r12-reintroduce-wmi-cim-in-ps1`, `r12-runner-monitor-interval-too-fast`; `0` survivors, `0` non-behavioral, baseline `125,727 ms`, total `146,367.2 ms`).
- **CLI checks:** `--verify-only` PASS (`runnerRevision: "R1.2"`, `runnerActive: false`, `liveExecutionAuthorized: false`, `43/43` pins, `5/5` native artifacts via fallback; `stagedManifestCheck.manifestAccessible: false` inside sandbox); `--batch fit-1` failed closed (`STAGE5A_R1_2_RUNNER_INACTIVE_EXECUTION_DISABLED`, exit `1`); `--batch heldout-3` failed closed (`BATCH_NOT_AUTHORIZED:heldout-3`, exit `1`).
- **Preservation (`ok: true`, `failures: []`):** P12 (`37/37`, inactive), P14 (`13/13` files + `43/43` pins), Stage 5A R1 (`8/8`), R1.1 (`3/3`), R1.1-live (`2/2`), `exec-r2-p14/approval.confirmatory.json`, `confirmatory-r1` (`14/14` captures + `4/4` attempts + `4/4` summaries + `4/4` proposals + transcript), `confirmatory-r2` (`4/4` files, `captures` empty, lock absent, `r3` absent), `r1.4/` (`18/18`), `stage5-prep-r1/` (`9/9`), Stage 2A/2B/3, Design R10, `OwnedHostTreeV6.cs`, V6 DLL, `calibration/region-lab/native/` clean, `binding.mjs` (`155/155`), `verify-design.mjs` (`27/27`, `45/45`), and `912` followup records (slot-3 absent).

### R1.2 Artifact Hashes
- `Invoke-V6PhysicalUnit.ps1`: `a7db9f21b064a00131a2215c835ab6a13438583023a42913b37b3a261f55c4ac`
- `stage5a-physical-runner.mjs`: `fe54ae85d56d03e2665b44c3a25abf5f81dbe51191c8476710367fd20d2ded0c`
- `stage5a-physical-worker.mjs`: `4adc9d8ae06679d7e38d81ddc8f1c0c10717ebee262df5462cf8f7667da28038`
- `stage5a-physical-collector.mjs`: `73eef232d477aaf5de9d09cc6503b9fcbc0f56cf9e1f56aa63e1e7dd961da44f`
- `stage5a-physical-r1.2.test.mjs`: `0d4ed18b4369d52550b16a8051ec71a1a81c82ae292efc9c42955d3fe5e9a20a`
- `stage5a-physical-r1.2.tap`: `82f1999cae7ede63e3cf86e9daadcf64e524fb1c865f9683976508eaa8791941`
- `mutation-check-stage5a-r1.2.mjs`: `88cec74241feea0193c13e0bd25dd0518c573abc8b0be18ba4178b7631019b20`
- `mutations-stage5a-r1.2.json`: `0ce2adf2d3a6a1243e047b0fdc2fb5748b5a5167389cb1cc40b2114bb60f82fc`
- `run-stage5a-r1.2-verify.mjs`: `f3a436b627dbe80e0ff8f1b458ea7de4edff29896069d5fa4282e48eda06b21d`
- `verification.json`: `fbbfda794927a0d4413ed75acbf6a1d48a4adf476ca089ad1e1180dd728ea20f`

---

## 4. Next Step

Run outside-sandbox `--verify-only --manifest` on R1.2, then separate owner authorization is required to prepare an isolated `exec-r3-p14/` + live R1.2 runner for fresh study `confirmatory-r3` Batch 1 (`fit-1` only). No retry or activation has been performed.

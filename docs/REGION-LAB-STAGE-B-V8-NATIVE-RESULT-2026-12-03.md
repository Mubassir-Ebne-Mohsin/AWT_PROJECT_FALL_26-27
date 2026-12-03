# Region Lab Stage B V8 — Native Build & Validation Result Report (2026-12-03)

**Status:** `STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN` (single authorized `S8-M2` attempt **CONSUMED**; **do not rerun**).  
**Milestone state:** `S8-M2` remains **ACTIVE — awaiting independent read-only evidence acceptance review** (Codex or owner-authorized isolated read-only reviewer) before closing `S8-M2` or starting `S8-M3`. **Stage 8 remains INCOMPLETE** (latest full simulator accuracy unchanged: `29 passed, 9 failed, 4 inconclusive of 42`; `stageCAuthorized: false`; R2 consumption ledger remains **ABSENT**).

---

## 1. Authoritative Run & Forensic Verification Hashes

- **Activated single-use receipt:** `calibration/region-lab/approval.timing-feasibility-r2-stage-b-v8.json` (`d5a52ab06af9007f68be52278919cca80bf86c6bf5d21b65d38c85e35f7f3c18`)
- **Stage B V8 packet:** `calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json` (`035a4fae09ca9ec0c46b9fd296c5d9a1400c6f0334b80cde2a2d02c47aaf360f`, 40-file closure `5c815552e98f801f5b80ac520c44d2aa5bc5a580a45885f18381761f7b784b9f`)
- **Run artifact directory (7 files, `176,326` bytes total):** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-run-20261203/`
  - `helper-v2-build-provenance.json` (`1,539 B`)
  - `broker-v5-build-provenance.json` (`1,519 B`)
  - `phase1-sequential-real-helper.json` (`35,696 B`)
  - `phase2-dual-sampler-real-helper.json` (`32,987 B`)
  - `phase3-controlled-fixtures-and-containment.json` (`13,637 B`)
  - `stage-b-validation-summary.json` (`90,769 B`)
  - `broker-v5-verify-diagnostics.json` (`179 B`)
- **Read-only offline forensic audit:** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-review-20261203/verified-result.json` (`5d13637bbb8e886f03cbf8a88d3adc56e2f2a9778b21cb650ee3e5ea81586787`), script `verify-v8-native-result.mjs`.

---

## 2. One-Build-and-Freeze Provenance & PE Binary Verification

Both targets compiled cleanly in a single pass with pinned Framework64 `csc.exe` (`eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3`, `14.8.10001.0`, `/nologo /platform:x64 /optimize+ /warnaserror+ /debug-`, zero `/deterministic`, `exitCode: 0`, empty `stdout` and `stderr`, source SHA stable after compile):

| Target | Output Binary | Target Flag | PE Machine & Subsystem | Frozen SHA-256 |
|---|---|---|---|---|
| Build #1 (`build_power_status_helper_v2`) | `calibration/region-lab/native/timing-r2-win32-power-status-v2.exe` | `/target:winexe` | `0x8664` (x64), `2` (`IMAGE_SUBSYSTEM_WINDOWS_GUI`) | `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91` |
| Build #2 (`build_job_broker_v5`) | `calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe` | `/target:exe` | `0x8664` (x64), `3` (`IMAGE_SUBSYSTEM_WINDOWS_CUI`) | `4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83` |

Binary-level PE header inspection independently confirms `timing-r2-win32-power-status-v2.exe` is an x64 Windows GUI subsystem executable (`IMAGE_SUBSYSTEM_WINDOWS_GUI`), eliminating implicit `conhost.exe` allocation on child launch.

---

## 3. Isolated Native Validation Results (Phases 1–3)

Total native validation elapsed after build-and-freeze: **`51,460.91 ms` (`51.46 s`)** vs `180,000 ms` watchdog (`totalWatchdogExceeded: false`, `unexpectedPhaseError: null`). Host pre-launch free RAM reported by Node: **`3,223 MiB`** (`12` logical CPUs, AC `Online`).

### 3.1 Margin Gate Summary (Recomputed Independently from Raw Samples)

| Frozen Margin Gate | Observed | Limit | Headroom Factor | Verdict |
|---|---:|---:|---:|---|
| Phase 1 session-first sample 0 | **`91.88 ms`** | `<= 600 ms` | **6.53×** | PASS |
| Phase 1 subsequent warm p95 (`n = 29`) | **`32.38 ms`** | `<= 250 ms` | **7.72×** | PASS |
| Phase 1 subsequent warm max (`n = 29`) | **`32.43 ms`** | `<= 400 ms` | **12.34×** | PASS |
| Phase 2 dual-sampler max (`n = 30`) | **`51.52 ms`** | `<= 500 ms` | **9.70×** | PASS |

### 3.2 Phase 1 — Sequential Real-Helper Cadence (`--mode=power-status-v2`)
- **Samples:** `30 / 30` valid, `30 / 30` AC `Online`, `30 / 30` `monotonicSubPhases: true`, `30 / 30` `cleanupComplete: true`.
- **Latency distribution:** sample 0 = `91.88 ms`; warm (`n = 29`) min `26.39 ms`, p50 `29.33 ms`, p90 `31.63 ms`, p95 `32.38 ms`, max `32.43 ms` (`0` exceedances above 250/400/500/800 ms).
- **Host & cleanup:** RAM `3,173.12–3,237.31 MiB` (min `>= 1,536 MiB`, sample 0 `>= 2,048 MiB`), `0` overlaps, `0` operational failures, `0` unresolved containers, `samplerClose.unverifiedQueries: 0`, `brokerShutdown.exitCode: 0`, `allVerifiedEmpty: true`.

### 3.3 Phase 2 — Dual-Sampler Concurrent Real-Helper (`--mode=power-status-v2`)
- **Samples:** `30 / 30` valid (`15` `common` + `15` `parent` on declared fixed schedule), `30 / 30` AC `Online`, `30 / 30` `monotonicSubPhases: true`, `30 / 30` `cleanupComplete: true`.
- **Latency distribution:** min `30.72 ms`, p50 `33.39 ms`, p90 `35.25 ms`, p95 `50.54 ms`, max `51.52 ms` (`0` exceedances above 250/400/500/800 ms).
- **Host & cleanup:** RAM `3,218.75–3,230.87 MiB`, `0` overlaps, `0` identity collisions, `0` operational failures, `0` unresolved containers, `commonClose.unverifiedQueries: 0`, `parentClose.unverifiedQueries: 0`, `brokerShutdown.exitCode: 0`, `allVerifiedEmpty: true`.

### 3.4 Phase 3 — Controlled Fixtures & Containment Suite (`10 / 10` Passed)
- **Counts verified:** `10 / 10` executed & passed, `13 / 13` expected child launches, `6 / 6` expected pre-launch rejected RPCs (`countsVerified: true`), `0` unresolved containers, `operationalAbort: false`.
- **Check-by-check verified outcomes:**
  1. `mode_isolation_production_rejects_test_profiles_and_hooks`: PASS (`0` launches, `5` pre-launch rejects, `PRODUCTION_MODE_ISOLATION_VERIFIED`)
  2. `helper_sha256_mismatch_fails_closed`: PASS (`0` launches, `1` pre-launch reject, `HELPER_BINARY_SHA256_MISMATCH`)
  3. `helper_unexpected_args_exit2`: PASS (`1` launch, `exitCode: 2`, `HELPER_UNEXPECTED_ARGS_EXIT2_VERIFIED`)
  4. `fixture_malformed_output_and_stderr`: PASS (`1` launch, `MALFORMED_AND_STDERR_REJECTED`)
  5. `fixture_oversize_output_1024b_cap`: PASS (`1` launch, `1024 B`, `outputBudgetExceeded: true`, `QUERY_OUTPUT_BUDGET`)
  6. `fixture_offline_and_unknown_tokens`: PASS (`2` launches, `OFFLINE_AND_UNKNOWN_GATES_VERIFIED`)
  7. `containment_pre_resume_and_assign_rollback`: PASS (`2` launches, `ASSIGN_TO_JOB_FAILED_ROLLED_BACK`, `PRE_RESUME_AND_ASSIGN_ROLLBACK_VERIFIED`)
  8. `containment_grandchild_and_no_breakaway`: PASS (`2` launches, `gcMatched: true`, `breakawayDenied: true`, `GRANDCHILD_AND_NO_BREAKAWAY_VERIFIED`)
  9. `containment_near_cutoff_multijob_clamping`: PASS (`2` launches, `cutoffBoundByParent: true`, `alreadyLocked: true`, `MULTIJOB_CLEANUP_CUTOFF_CLAMPING_VERIFIED`)
  10. `containment_4096b_framing_and_stdin_eof`: PASS (`2` launches, `CONTROL_LINE_TOO_LARGE` + `STDIN_EOF` emergency exit proofs both `ok: true, verified: true, assignedCount: 0, inBudget: true`)

### 3.5 Broker V5 Verify Diagnostics (`OWNED_QUERY_TERMINATED` Resolution)
- `broker-v5-verify-diagnostics.json`: **`count: 0`, `entries: []`**. Across all 60 real-helper queries (Phase 1 + Phase 2) plus all Phase 3 queries, **zero** initial `verify` replies failed with `OWNED_TREE_REMAINS` or `JOB_QUERY_FAILED`, confirming empirically that eliminating hidden `conhost.exe` creation via `/target:winexe` + direct `GetStdHandle`/`WriteFile` + `DETACHED_PROCESS` resolved the LP1-reproduced `H2_NON_ROOT_PROCESS_OBSERVED` failure without relaxing `OWNED_QUERY_TERMINATED` or any Stage B gate.

---

## 4. Preservation & Scope Integrity Verified

- **40 / 40** Stage B V8 source closure pins verified untouched (`5c815552...`).
- **49 / 49** frozen LP1/V7 source pins verified untouched (`aec963b1...`).
- **4 / 4** prior frozen binaries (`V1`, `V2`, `V7 helper f515a59e...`, `V7 Broker V4 2ccd7299...`) verified untouched.
- **5 / 5** LP1 physical observation evidence files (`ed54f416...`) and preserved live V7 receipt (`eecf342e...`) verified untouched.
- **R2 consumption ledger** (`calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json`): **ABSENT** (`r2LedgerAbsentVerified: true`).
- **Stage C / Stage 8:** `stageCAuthorized: false`, `stage8Complete: false`.

---

## 5. Next Required Step

1. **Independent read-only evidence acceptance review** (Codex when quota is available, or an owner-authorized isolated read-only subagent review) of the 7 saved run artifacts, 2 newly frozen V8 binaries, and `verified-result.json` (`5d13637b...`) to close **`S8-M2`**.
2. Only after `S8-M2` is independently accepted and the owner approves starting `S8-M3`: proceed to **`S8-M3`** (review and complete R2 physical measurement integration referencing the newly frozen V8 Helper V2 `78a85817...` and Broker V5 `4f472660...`).

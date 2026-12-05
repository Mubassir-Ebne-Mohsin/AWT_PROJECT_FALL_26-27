# Region-Lab Stage 8 M3 — Non-Executable `postgres-stability-r2` Bounded 18-Cell Diagnostic Packet

**Date:** 2026-12-03  
**Milestone:** `S8-M3` (ACTIVE — 9-cell V3 timing screen ACCEPTED `2dbddc94...`; remaining: bounded 18-cell PostgreSQL stability diagnostic; `S8-M4` WAITING; Stage 8 INCOMPLETE)  
**Authorization Status:** **NOT EXECUTABLE / NOT AUTHORIZED** (`executable: false`, `nativeExecutionAuthorized: false`, `attemptsAuthorized: 0`, `noGlobalTimerMutation: true`, `automaticRetry: false`).  
**Current Simulator Accuracy:** `29 passed, 9 failed, 4 inconclusive of 42` (unchanged).

---

## 1. Purpose & Reuse of Accepted M3 V3 Native Runtime (Zero Recompilation)

Revalidates and wires the frozen 18-cell `postgres-stability-r1` protocol (`1cec056d...`: `sleep` `SELECT pg_sleep(0.01)` vs `control` `SELECT 1`, rates `40/80/220` RPS, seeds `6011/6029/6047`, 5 s warmup + 10 s observation + 3 s drain, 5 s cooldown, ~6.8 min scheduled span) onto the **3 already-frozen, independently accepted M3 V3 native binaries** with **zero new C# code and zero compilation**:

1. **Frozen High-Res Pipe Pacer V1 (`c6919ec7...`, `/target:winexe` x64 GUI PE):** Replaces stock `setTimeout` via `PgR2NonEarlyTimerAdapter` injected into unmodified frozen `collectPgCell({ setTimer, clearTimer })`, guaranteeing `sentParent >= scheduledParent`, `<= 5 ms` send-lateness p99, `<= 50 ms` max, and `NtQueryTimerResolution` unchanged before/after every cell.
2. **Frozen Broker V5 (`4f472660...`) + Helper V2 (`78a85817...`, `/target:winexe`):** Replaces `r1`'s slow `powershell.exe` + `System.Windows.Forms` AC power polling with one parent-owned Job-Object-contained broker session per preflight/cell (`~30 ms`, zero `conhost.exe`, verified empty exit proof).
3. **Disposable Local PostgreSQL 17 (`C:/Program Files/PostgreSQL/17/bin`, `127.0.0.1:55470`, `sf_pgdiag`, `sf_pgdiag_r1`):** Reuses frozen `startPgDiagnosticCluster` with port-free pre-check BEFORE consuming the attempt, marked ownership file, bounded `fast`/`immediate` teardown, and `portFree()` post-check.

---

## 2. Additive Files (Zero Edits to Frozen `r1`/V1/V2/V3/V8/LP1 Files)

- `calibration/region-lab/lib/pg-stability-r2-binding.mjs`
- `calibration/region-lab/lib/pg-stability-r2-runtime.mjs`
- `calibration/region-lab/lib/pg-stability-r2-campaign.mjs`
- `calibration/region-lab/lib/pg-stability-r2-verifier.mjs`
- `calibration/region-lab/postgres-stability-r2.mjs`
- `calibration/region-lab/run-authorized-pg-stability-r2.ps1`
- `calibration/region-lab/pg-stability-r2-registration.pending.json`
- `calibration/region-lab/test/pg-stability-r2.test.mjs`

---

## 3. Exact Pinned Identities (Source-Only Prep)

| Artifact | Path | SHA-256 |
|---|---|---|
| R2 Diagnostic Packet (non-executable) | `calibration/region-lab/postgres-stability-r2.proposed.json` | `983cc55063e5276371d0f450783d4de8a30ed11c5dee59322d4abc72842c2502` |
| R2 Source Inventory (`39` entries) | *(computed inside packet)* | `d722ac7e5bc24d4dd747f26d4c5e01a7a811462a2814fb0d3d561bb77bef7aaf` |
| Inactive Activation Plan Draft | `docs/audit/region-lab-calibration-2026-11-28/pg-stability-r2-20261203/activation-plan.NOT-ACTIVE.json` | `3ddeb1f36c83b4d0ad5d86e9a828661ac0b10b7993768e5b9f055ae1b64a0f4a` |
| Proposed Run ID | `pg-stability-r2-20261203-screen1` | *(not created)* |
| Frozen Helper V2 (reused) | `calibration/region-lab/native/timing-r2-win32-power-status-v2.exe` | `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91` |
| Frozen Broker V5 (reused) | `calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe` | `4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83` |
| Frozen High-Res Pacer V1 (reused) | `calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.exe` | `c6919ec72e0d9d98b3edda9773c42f7e349e91bcf3c8a8cd8056be292faa8a93` |
| Parent `r1` Proposal (preserved) | `calibration/region-lab/postgres-stability-r1.proposed.json` | `1cec056df593e8dbd200391251bb274abb4e9f195ea59055ba815c1c0496974d` |

---

## 4. Source-Only Verification Summary

Audit directory: `docs/audit/region-lab-calibration-2026-11-28/pg-stability-r2-20261203/`
- **Tests (`pg-stability-r2.test.mjs`):** `6/6` passed (initial catches recorded and fixed: raw-byte `fileHash` import, `OwnedHostSamplerR2` 14-second physical tick ceiling replaced by direct bounded Broker V5 containment in `PgR2BrokerHostSampler`, `parsePowerStatusOutputV2` object contract, and IEEE-754 lag-1 drift in synthetic generator).
- **Mutations (`mutation-results.json`):** `8/8` caught, `allRestoredExactBytes: true`.
- **Offline Binding & CLI (`offline-verification.json`):** `2/2` positive (`--verify-packet`, PowerShell `-VerifyPacket`), `9/9` negative proposal/binding rejections, `2/2` fail-closed `--measure` checks, `9/9` preserved frozen pins intact, `3/3` forbidden artifacts (`approval.postgres-stability-r2.json`, `postgres-stability-r2-attempt-consumed.json`, run dir) confirmed **ABSENT**.

---

## 5. Prospective Owner Authorization Template (**NOT YET AUTHORIZED**)

> Do **not** execute until independent read-only review returns `ACCEPTED` and the owner explicitly authorizes activation and execution:

```text
I explicitly authorize activating the single-use postgres-stability-r2 receipt
calibration/region-lab/approval.postgres-stability-r2.json and registration
calibration/region-lab/pg-stability-r2-registration.pending.json from
activation-plan.NOT-ACTIVE.json (3ddeb1f36c83b4d0ad5d86e9a828661ac0b10b7993768e5b9f055ae1b64a0f4a)
pinned to packet 983cc55063e5276371d0f450783d4de8a30ed11c5dee59322d4abc72842c2502
(39-file inventory d722ac7e5bc24d4dd747f26d4c5e01a7a811462a2814fb0d3d561bb77bef7aaf)
and running one standalone 18-cell diagnostic of pg-stability-r2-20261203-screen1
(reusing the 3 frozen M3 V3 native binaries with zero recompilation, disposable local
PostgreSQL 17 on 127.0.0.1:55470, unchanged validity gates, no global Windows timer/power
changes, no automatic retry, no commit/push).
```

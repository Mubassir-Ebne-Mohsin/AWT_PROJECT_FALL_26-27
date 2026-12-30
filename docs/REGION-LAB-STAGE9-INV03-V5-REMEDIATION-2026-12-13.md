# INV-03 V5 Source Remediation — Inactive V5 Engineering Packet (`6458987d...`)

- **Date:** 2026-12-13 (Asia/Dhaka)
- **Author:** Antigravity (solo, no subagents, source-only)
- **Disposition:** **`SOURCE_CORRECTIONS_V5_PREPARED_NATIVE_BUILD_FREEZE_PENDING`**
- **Exact V5 Packet:** `docs/audit/s9-m6-inv03-v5-20261213/m6-containment-protocol.proposed.json`
- **V5 Packet SHA-256:** `6458987d20ab687d535a7b3d81c5b798c87827f471faa74a7a03a1ced45e291c` (`468` source pins, `4` frozen baselines)
- **Inactive Receipt SHA-256:** `800ab62442d9856e49535d17492f1bd1f744dcb719d87ab57cf6d81a0e548930` (`attemptsAuthorized: 0`)
- **Inactive Build Plan SHA-256:** `166d08691dc684cbe855f64c4049eea1ddbdc1ad09771e42fe453dfcb8eb2ad4` (`INV03_OWNED_HOST_TREE_BUILD_PLAN_V2`)
- **V5 `OwnedHostTree.cs` SHA-256:** `29b08ff11192e8261e2943d29b202775a7b51e67d69be693e210faad97acea43`
- **Authority & Safety State:** Receipt remains **INACTIVE**; zero native build/`Add-Type`/assembly load/native helper/Docker/PG/Redis/preflight/physical execution/commit/push occurred. V4 (`b19c7509...`, `468/468` pins), V3 (`d207c4bb...`, `465/465` pins), Stage 8, V20, V23, `INV-02`, and all backend/web sources remain byte-for-byte untouched.

---

## 1. Exact Fixes Applied for V4 Review Findings

### `V4-F1` (P1) — Eliminated `pg_isready` swallowed-timeout budget renewal & uncapped waits
- Added `Assert-WorkloadBudget`, `Invoke-DockerCode`, `Wait-OwnedPostgresReady`, and `Wait-OutageObserved` in `docs/audit/s9-m6-inv03-v5-20261213/Run-M6BackendAndContainment.ps1`:
  - `Wait-OwnedPostgresReady` checks `Assert-WorkloadBudget` (`$script:cleanupMode -or [DateTime]::UtcNow -ge $deadline`) before every poll and before sleeping, invokes `pg_isready` with `-AllowedCodes @(0,1,2) -TimeoutSeconds 5`, and **never** uses a bare `catch` that swallows timeout, deadline, or `$cleanupMode` exceptions.
  - `Assert-WorkloadBudget` refuses entering Jest, compilation, or Phase C once `$cleanupMode` is latched or `$deadline` is reached.
  - `Wait-OutageObserved` caps the 20 s DB-outage wait to `min(UtcNow + 20 s, $deadline)` and checks `Assert-WorkloadBudget` on every poll slice.

### `V4-F2` (P2) — Second `Clear-OwnedHostTrees` pass after container teardown in `finally`
- In `Run-M6BackendAndContainment.ps1` `finally`, `$cleanupErrors += @(Clear-OwnedHostTrees)` now executes **both before and after** `foreach ($name in $names) { Remove-Owned $name }`, ensuring any cleanup-phase host tree whose `Resume()` failed during `Remove-Owned` is explicitly terminated, joined, and closed before `Get-HostTreeProof`.

### `V4-F3` (P2) — Hardened `OwnedHostTree.cs`, `Run-Jest` `finally`, and `native-build-plan.inactive.json`
- **`OwnedHostTree.cs` (`StressForge.Inv03.HostV5`):**
  - Added `ValidRooted()` guarding `image`, `cwd`, `output`, and `error` against `null`/empty/`\0`/non-rooted paths, plus `string.IsNullOrEmpty(commandLine)`.
  - Added explicit `if (bytes.ToInt64() <= 0) throw Error("InitializeProcThreadAttributeList size");` before `Marshal.AllocHGlobal(bytes)`.
  - Added `|| timedOut` to `Resume()` (`disposed || resumed || timedOut || Stopwatch.GetTimestamp() >= cutoff`) closing the early-timer-tick race before resume.
- **`Run-Jest` `finally` (`Run-M6BackendAndContainment.ps1`):** Wrapped `$p.HasExited` in `try/catch` (`$exited=$false;try{$exited=$p.HasExited}catch{$exited=$false};if(-not $exited){Stop-OwnedProcess $p}`) so an accounting error never skips `Stop-OwnedProcess $p`.
- **`native-build-plan.inactive.json` (`INV03_OWNED_HOST_TREE_BUILD_PLAN_V2`):**
  - Pinned rooted `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (SHA-256 `eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3`) and `System.dll` (SHA-256 `5e61f29bfbd4737eb43ad0c2d89b578b378aa8104a23dcd6698f2cb3ee8d7d7a`) via read-only file hashing (zero execution).
  - Pinned `/noconfig /target:library /platform:x64 /optimize+ /reference:<System.dll>`, exact `sourceSha256` (`29b08ff1...`), immutable output path `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` (never overwriting Stage 8/V8 binaries), fresh V6 executable registration requirements, and **8 explicit native qualification cases** (x64 struct-size ABI `144`/`48`/`112`, atomic suspended Job assignment, failed `Resume()`, idle independent watchdog, multi-level grandchild termination after root exit, breakaway refusal, non-inherited Job handle / exclusive stdio capture, and unexpected parent death `KILL_ON_JOB_CLOSE`).

---

## 2. Offline Verification Evidence

| Check | Result | Notes |
| --- | --- | --- |
| `verify-m6-protocol.mjs --prepare` & `--verify-only` | **PASS** | `6458987d...`, `468/468` pins, `4/4` frozen baselines |
| `readiness.test.mjs` | **23/23 PASS** | `17` unsafe packet mutations rejected + V5 launcher/native/build-plan checks |
| `regressions.test.cjs` (`lifecycle-regressions.ps1`) | **7/7 PASS** | **`56/56`** PS5 fake-native lifecycle checks (`allTreesVerified: true`) + **`6/6`** injected faults detected (`R6`, `R7-root-only`, `R7-register`, `R7-proof`, `V5-F1`, `V5-F2`) |
| `faults-off03.mjs` (VM-only) | **11/11 PASS** | `sourceFilesNeverMutated: true`, `physicalRun: false` |
| Syntax & parser | **PASS** | `6/6` JS `node --check`, `3/3` PS5 AST parser (`0` errors) |
| Default review-only launcher | **PASS** | Exit `0`; zero Docker/services/host queries/native load |
| Native pending gate (`--check-approval`) | **PASS** | Fails closed with `NATIVE_BUILD_FREEZE_AND_QUALIFICATION_PENDING` |
| Prior packet preservation | **PASS** | V4 (`b19c7509...`, `468/468` pins) verified byte-identical |

> All `7` legacy R1–R5 guard functions (`Quote-Argument`, `Save-Json`, `Start-FailureCleanup`, `Inspect-Owned`, `Find-IntendedIds`, `Create-Owned`, `Remove-Owned`) remain AST-identical to V3/V4. Offline fake-native tests do **not** establish Win32 ABI or kernel qualification.

---

## 3. Next Step & Proposed Build/Freeze Authorization (Not Activated)

1. **Recommended Next Step:** Independent narrow re-review of inactive V5 packet `6458987d20ab687d535a7b3d81c5b798c87827f471faa74a7a03a1ced45e291c` (confirming `V4-F1..F3` closure and `INV03_OWNED_HOST_TREE_BUILD_PLAN_V2`).
2. **Proposed Owner Build/Freeze & Native Qualification Authorization (ONLY after narrow re-review accepts V5 — NOT authorized or executed now):**
   > *"I authorize a single-scope native build, freeze, and offline native qualification of `docs/audit/s9-m6-inv03-v5-20261213/OwnedHostTree.cs` (`29b08ff11192e8261e2943d29b202775a7b51e67d69be693e210faad97acea43`) per `INV03_OWNED_HOST_TREE_BUILD_PLAN_V2` (`166d08691dc684cbe855f64c4049eea1ddbdc1ad09771e42fe453dfcb8eb2ad4`), compiling with `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (`eca02e6b...`) to `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` and running the 8 bounded native qualification cases only. Exclusions: no overwriting of Stage 8/V8 binaries or V4/V5 packets, no Docker/PostgreSQL/Redis/Jest/INV-03 execution, no receipt activation, no commit or push. Passing native qualification produces a fresh inactive V6 executable packet for separate execution authorization."*

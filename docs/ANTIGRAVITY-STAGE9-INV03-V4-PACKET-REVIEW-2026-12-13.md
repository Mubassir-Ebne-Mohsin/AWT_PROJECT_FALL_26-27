# Independent Exact Review — V4 `INV-03` Engineering Packet (`b19c7509...`)

- **Date:** 2026-12-13 (Asia/Dhaka)
- **Reviewer:** Antigravity (solo, no subagents, review-only)
- **Verdict:** **`CHANGES_REQUIRED`** (`1` P1 blocker, `2` P2 findings)
- **Exact Packet Reviewed:** `docs/audit/s9-m6-inv03-v4-20261213/m6-containment-protocol.proposed.json`
- **Packet SHA-256:** `b19c7509370d8a784cad365173048086c74749c6aefea112ddb1d2c109cbd0d8` (exact match)
- **Separate Review Audit Directory:** `docs/audit/s9-m6-inv03-v4-review-20261213/`
- **Authority & Safety State:** Receipt remains **INACTIVE** (`ef0edf57...`, `attemptsAuthorized: 0`), `approval.active.json`/`.dll`/run directory absent, zero native compilation/`Add-Type`/assembly load/native helper/Docker/PG/Redis/preflight/measurement/commit/push occurred. Stage 8 remains **COMPLETE**; `M4-G2` and `M6` remain **OPEN**; Stage 9 remains **INCOMPLETE**; `productionCalibrated: false`.

---

## 1. Scope & Independent Offline Verification Results

All reported V4 offline evidence was independently re-verified read-only without mutating `docs/audit/s9-m6-inv03-v4-20261213/` or any repository source/test:

| Check | Result | Evidence |
| --- | --- | --- |
| V4 packet SHA-256 + `468` source pins + `4` frozen baselines | **PASS** (`468/468` pins, `4/4` baselines: Stage 8 `1baef714...`, V20 `50643b7d...`, V23 `e024c103...`, `INV-02` `run5` `21e8b1c6...`) | `verify-m6-protocol.mjs --verify-only` + independent Node streaming SHA-256 |
| V3 preservation (`d207c4bb...`) | **PASS** (`465/465` V3 pins byte-identical; backend sources/comparison semantics unchanged) | Independent Node SHA-256 check |
| Readiness suite (`readiness.test.mjs`) | **PASS** (`22/22`, including `17` unsafe packet mutations rejected) | `node --test .../readiness.test.mjs` |
| PS5 lifecycle suite (`lifecycle-regressions.ps1`, fake native/process APIs) | **PASS** (`42/42` baseline checks; `4/4` injected faults `R6`, `R7-root-only`, `R7-register`, `R7-proof` rejected) | `review-probes.json` (read-only copy writing only into review dir) |
| Containment source faults (`faults-off03.mjs`, VM-only) | **PASS** (`11/11` detected, `sourceFilesNeverMutated: true`) | `containment-faults-verify.json` |
| Syntax & parser checks | **PASS** (`6/6` JS `node --check`, `3/3` PS5 AST parser `0` errors) | `review-probes.json` |
| Default launcher review-only path | **PASS** (exit `0`, zero host/Docker/native actions) | `Run-M6BackendAndContainment.ps1` without `-Execute` |
| Native pending gate (`--check-approval` with exact path) | **PASS** (exit `1`, `NATIVE_BUILD_FREEZE_AND_QUALIFICATION_PENDING`) | `verify-m6-protocol.mjs --check-approval` |

> **Important boundary:** Static inspection and fake-process/VM tests do **not** establish Win32 ABI correctness, Windows 10+ `PROC_THREAD_ATTRIBUTE_JOB_LIST` kernel behavior, or native qualification of `OwnedHostTree.cs`.

---

## 2. Assessment of Review Scope Items 1–7

- **V3-R6 (Compiler deadline cap):** The compiler launch itself (`Run-M6BackendAndContainment.ps1:139-140` + `HostTrees.ps1:17-28,35-41,58-66`) now caps `-PhaseMs 240000` by the earlier of `240000 ms` and `$deadline`, rejects expired/zero budget before creation, forwards exact `$cutoff.Ticks` to `CreateSuspended`, and joins in bounded `500 ms` slices. **However**, **Finding `V4-F1` (P1)** shows a separate host-launcher path (`pg_isready` polling at lines `114` and `132`) that still bypasses and renews the original `$deadline` by `+120 s` via `$cleanupMode` and permits subsequent workload phases (including compilation) to run past `$deadline`.
- **V3-R7 (Host process-tree ownership & proof):** `OwnedHostTree.cs` and `HostTrees.ps1` cleanly replace wrapper-only `Start-Process`/`Kill`/`WaitForExit` on compiler, Jest, and Docker CLI calls: `PROC_THREAD_ATTRIBUTE_JOB_LIST` (`0x2000D`) establishes Job membership atomically at `CREATE_SUSPENDED` creation; `$script:hostTrees.Add($record)` runs before `$tree.Resume()`; `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (`0x2000`) is set without breakaway flags; Job handle is non-inherited and `PROC_THREAD_ATTRIBUTE_HANDLE_LIST` (`0x20002`) restricts inheritance strictly to `[stdin, stdout, stderr]`; `HasExited` requires both `RootExited` (`WaitForSingleObject(process, 0) == WAIT_OBJECT_0`) and `ActiveProcesses == 0` (`JobObjectBasicAccountingInformation` class `1`); unknown accounting throws rather than defaulting to zero and prevents `hostDescendantsVerifiedEmpty = $true`. **However**, **Finding `V4-F2` (P2)** shows a `finally` cleanup ordering gap for cleanup-phase `Resume()` failures, and **Finding `V4-F3` (P2)** identifies subtle `OwnedHostTree.cs` / `Run-Jest` edge cases.
- **Win32 declarations & struct layouts (`OwnedHostTree.cs` — static inspection only):**
  - `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` (lines 58–81): x64 sequential packing yields `64` (`BasicLimitInformation`) + `48` (`IO_COUNTERS`) + `32` (`4 × UIntPtr`) = `144` bytes — matches x64 Win32 ABI.
  - `Accounting` (`JOBOBJECT_BASIC_ACCOUNTING_INFORMATION`, line 241): `4 × long (32)` + `4 × uint (16)` = `48` bytes — matches x64 Win32 ABI for class `1`.
  - `STARTUPINFO` / `STARTUPINFOEX` (lines 83–111): `CharSet.Unicode`, sequential, `cb = Marshal.SizeOf(typeof(STARTUPINFOEX))` (`112` bytes on x64).
  - Attribute teardown order (lines 289–290): `DeleteProcThreadAttributeList(attrs)` executes before `Marshal.FreeHGlobal(attrs/handles/jobs)` — correct Win32 ordering.
  - Timer/disposal lock protocol (lines 284, 302–303): watchdog callback checks `!tree.disposed` inside `lock(tree.gate)` before calling `TerminateJobObject`, preventing use-after-close of `tree.job`.
  - C# 5 compatibility: confirmed zero C# 6+ syntax (`csc.exe` .NET 4.8 compatible).
  - Real runtime ABI/kernel behavior remains **unproven** until separately authorized build/freeze and native qualification.
- **Original R1–R5 & backend comparison semantics:** R1 (`Quote-Argument` empty argv), R3 (`Save-Json` BOM-free exclusive UTF-8), R4 (backend `region-results.service.ts` unchanged), and R5 (pre-RPC `create-intent-*` + conservative `Remove-Owned`) remain intact; **R2** (fixed cleanup deadline latch) is undermined by **Finding `V4-F1`** when a `pg_isready` timeout triggers `Start-FailureCleanup` inside a swallowed `try/catch`.

---

## 3. Exact Reproducible Findings

### `V4-F1` (P1 — BLOCKER): Swallowed `Invoke-Docker` timeouts/deadline errors in `pg_isready` loops renew workload budget by `+120 s` via `$cleanupMode` (violating V3-R6 & R2) and sleep `30 s` past `$deadline`; DB-outage wait loop also uncapped

- **Locations:**
  - `docs/audit/s9-m6-inv03-v4-20261213/Run-M6BackendAndContainment.ps1:110-111` (Phase B DB-outage wait)
  - `docs/audit/s9-m6-inv03-v4-20261213/Run-M6BackendAndContainment.ps1:114` (Phase B restarted PG readiness loop)
  - `docs/audit/s9-m6-inv03-v4-20261213/Run-M6BackendAndContainment.ps1:132` (initial PG readiness loop)
  - `docs/audit/s9-m6-inv03-v4-20261213/HostTrees.ps1:4-9,21-22,52,61-63`
- **Mechanism:**
  1. **Budget Renewal (`repro-f1a.json`):** At lines `114` and `132`, the readiness loop executes:
     `for($i=0;$i -lt 30;$i++){try{$null=Invoke-Docker -DockerArgs @('exec',..., 'pg_isready', ...);$ready=$true;break}catch{Start-Sleep -Seconds 1}}`
     When a `pg_isready` call hangs past `$deadline` (or its 120 s timeout), `Join-OwnedProcess` (`HostTrees.ps1:61,63`) calls `Stop-OwnedProcess`, which calls **`Start-FailureCleanup`** (`HostTrees.ps1:52` → `Run-M6BackendAndContainment.ps1:40`), latching `$script:cleanupMode = $true` and `$script:cleanupDeadline = [DateTime]::UtcNow.AddSeconds(120)` before throwing `'Host phase execution deadline exceeded'`. The bare `catch { Start-Sleep -Seconds 1 }` **swallows that exception**. On the next iteration, `Invoke-Docker` (`line 43`) and `Start-OwnedProcess` (`HostTrees.ps1:21`) switch to `$cleanupDeadline` (`+120 s`). If `pg_isready` succeeds on that retry, the loop sets `$ready = $true; break` and **continues executing subsequent workload phases (Phase A/B Jest, compiler, Phase C) inside `$cleanupMode = $true` with +120 s of renewed budget beyond the 900 s invocation limit**, while exhausting the one-shot `Start-FailureCleanup` latch before final teardown!
  2. **30-Second Overrun (`review-probes.json` Probe 1):** If `$deadline` is already expired before iteration `0`, `Invoke-Docker` throws `'Owned Docker deadline already exhausted'`, which the bare `catch` swallows 30 times, stalling **30.35 s past `$deadline`** (`originalDeadlineUtc: 13:59:40.79Z`, `postLoopUtc: 14:00:11.14Z`).
  3. **Uncapped 20-Second Outage Wait (`line 110-111`):** `$end = [DateTime]::UtcNow.AddSeconds(20)` is never capped by `$deadline`.
- **Offline Reproduction Evidence (`docs/audit/s9-m6-inv03-v4-review-20261213/repro-f1a.json`):**
  - Exact extracted line-132 `for` loop with fake `HostTreeFactory`:
    - Call 1 (`cleanupModeAtLaunch: false`, `msPastOriginalDeadline: 0`) hung past the 250 ms test `$deadline` → latched `cleanupMode = true` (`extraBudgetGrantedSeconds: 120.32`).
    - Call 2 (`cleanupModeAtLaunch: true`, `msPastOriginalDeadline: +120323.2 ms`) succeeded → `readyReturnedTrue: true` after `originalDeadlineAlreadyExpired: true`.
    - Subsequent `Start-OwnedProcess ... compile-isolated-dist.mjs -PhaseMs 240000` launched and succeeded with `subsequentCompilerAllowedPastOriginalDeadline: true` (`+120.32 s` past original `$deadline`).
- **Required Correction:**
  - Do not catch/swallow deadline, containment, or `$cleanupMode` failures in lines `114` and `132`: pass `-AllowedCodes @(0, 1)` (or check `[DateTime]::UtcNow -ge $deadline -or $script:cleanupMode` before each poll/sleep and immediately rethrow if `$script:cleanupMode` is latched or `$deadline` has expired; cap each `pg_isready` command to e.g. `-TimeoutSeconds 5`).
  - Cap line `110`'s `$end` to `min(UtcNow + 20 s, $deadline)`.
  - Add offline fake-tree regressions covering `pg_isready` deadline expiry and refusing workload execution once `$cleanupMode` is latched.

---

### `V4-F2` (P2): `Clear-OwnedHostTrees` runs only before `Remove-Owned` in `finally`, leaving cleanup-phase failed-`Resume()` host trees unkilled and undisposed until PowerShell exit

- **Locations:**
  - `docs/audit/s9-m6-inv03-v4-20261213/Run-M6BackendAndContainment.ps1:161-166`
  - `docs/audit/s9-m6-inv03-v4-20261213/HostTrees.ps1:25-27,67-70`
- **Mechanism:** In the outer `finally` block, line `162` calls `$cleanupErrors = @(Clear-OwnedHostTrees)` *before* line `163` runs `foreach ($name in $names) { try { Remove-Owned $name } catch { $cleanupErrors += $_.Exception.Message } }`. Each `Remove-Owned` invokes `Invoke-Docker` → `Start-OwnedProcess`, which registers the suspended tree (`HostTrees.ps1:26`) and calls `$tree.Resume()` (`HostTrees.ps1:27`). If `$tree.Resume()` fails during line `163`, the exception is caught into `$cleanupErrors` and `Clear-OwnedHostTrees` is never called again. While teardown correctly fails closed (`hostDescendantsVerifiedEmpty = false`), the suspended tree is never killed via `TerminateJobObject` or closed during `finally`.
- **Offline Reproduction Evidence (`docs/audit/s9-m6-inv03-v4-review-20261213/review-probes.json` Probe 2):**
  - `reproduced: true`, `treeKilled: false`, `treeClosed: false`, `hostDescendantsVerifiedEmpty: false`, `failsClosedOnTeardown: true`.
- **Required Correction:** Run `Clear-OwnedHostTrees` again after container teardown (line `163`) before `Get-HostTreeProof` (appending any errors to `$cleanupErrors`), and/or invoke `Stop-OwnedProcess` on `Resume()` failure inside `Start-OwnedProcess`. Add a regression for cleanup-phase `Resume()` failure.

---

### `V4-F3` (P2): Minor `OwnedHostTree.cs` / `Run-Jest` edge cases and under-specified `native-build-plan.inactive.json`

- **Locations:**
  - `docs/audit/s9-m6-inv03-v4-20261213/OwnedHostTree.cs:255,271,284,295`
  - `docs/audit/s9-m6-inv03-v4-20261213/Run-M6BackendAndContainment.ps1:118`
  - `docs/audit/s9-m6-inv03-v4-20261213/native-build-plan.inactive.json:9-23`
- **Issues identified by source inspection:**
  1. **Watchdog-vs-`Resume()` race (`OwnedHostTree.cs:284,295`):** `CreateSuspended` arms the `System.Threading.Timer` watchdog before returning for `Resume()`. If timer tick rounding fires `tree.timedOut = true; TerminateJobObject(tree.job, 124)` just before `Stopwatch.GetTimestamp() >= cutoff`, `Resume()` checks `disposed || resumed || Stopwatch.GetTimestamp() >= cutoff` without checking `timedOut`. Add `|| timedOut` to `Resume()`.
  2. **Input validation (`OwnedHostTree.cs:255,271`):** Guard `image`, `commandLine`, `cwd`, `output`, `error` against `null` and require rooted `output`/`error` paths (avoiding `NullReferenceException` when `commandLine == null`); check `bytes.ToInt64() <= 0` after the sizing call to `InitializeProcThreadAttributeList` before `Marshal.AllocHGlobal(bytes)`.
  3. **`Run-Jest` `finally` accounting rethrow (`Run-M6BackendAndContainment.ps1:118`):** `finally { if (-not $p.HasExited) { Stop-OwnedProcess $p } }` calls `$p.HasExited` (which invokes `ActiveProcesses`). If job accounting throws while Jest is active, line `118` rethrows before calling `Stop-OwnedProcess $p` (mitigated only by outer `finally`'s `Clear-OwnedHostTrees`). Guard `HasExited` or check `(Find-HostRecord $p).Verified` / wrap `HasExited` in `try/catch` so `Stop-OwnedProcess $p` always runs on abnormal exit.
  4. **Inactive build plan gaps (`native-build-plan.inactive.json:9-23`):**
     - **Toolchain provenance:** `"csc.exe"` is bare/unrooted; must pin the exact absolute compiler path (e.g. `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`), compiler file SHA-256 and version, explicit `/noconfig /reference:System.dll` (so implicit `csc.rsp` drift cannot alter compilation), and pinned `sourceSha256` inside the build plan itself.
     - **Output location & freezing:** `"outputProposed": "OwnedHostTree.dll"` is unrooted; must specify an explicit immutable repo-relative path (e.g. a dedicated versioned path outside frozen Stage 8/V8 binaries and outside V4's already-pinned directory) and require a fresh **V5** executable packet registration binding `binaryPath`, `binarySha256`, `frozen: true`, `qualified: true`, compiler SHA-256, and build transcript SHA-256.
     - **Missing native qualification cases:** Expand `mustFreezeBeforeQualification` to explicitly require: (a) x64 Win32 struct-size ABI assertions (`JOBOBJECT_EXTENDED_LIMIT_INFORMATION == 144`, `Accounting == 48`, `STARTUPINFOEX == 112`), (b) independent watchdog expiry firing while caller is idle/not polling (`TimedOut == true`, `ActiveProcesses == 0`), (c) multi-level child+grandchild termination after root exits early (`HasExited == false` until `Kill()` yields `ActiveProcesses == 0`), (d) breakaway refusal (`CREATE_BREAKAWAY_FROM_JOB` denied), and (e) non-inherited Job handle + exclusive `CREATE_NEW` stdio capture via `PROC_THREAD_ATTRIBUTE_HANDLE_LIST`.

---

## 4. Audit Artifacts & Next Task

- **Audit files written (all in `docs/audit/s9-m6-inv03-v4-review-20261213/`):**
  - `review-summary.json` — machine-readable verdict, pin counts, findings, and authority state
  - `review-probes.ps1` / `review-probes.json` — independent PS5 parser, 42-check/4-fault lifecycle verification, and `V4-F1B`/`V4-F2` reproductions
  - `repro-f1a.ps1` / `repro-f1a.json` — exact offline reproduction of `V4-F1A` (`+120.32 s` workload budget renewal past expired `$deadline`)
  - `run-containment-faults-readonly.mjs` / `containment-faults-verify.json` — independent `11/11` VM containment fault verification
- **Single Recommended Next Task:** Source-only V5 remediation fixing **`V4-F1` (P1)**, **`V4-F2` (P2)**, and **`V4-F3` (P2)** (including tightened `native-build-plan.inactive.json` with rooted toolchain/output/qualification criteria and new offline regressions), freezing a fresh inactive V5 engineering packet for narrow re-review **before** authorizing native build/freeze or qualification.
- **Unresolved Decisions / Schedule Note:** Keep V4 inactive and unbuilt; do not activate or execute `INV-03`. Native build/freeze + native qualification remain a separate engineering step before any executable `INV-03` registration.

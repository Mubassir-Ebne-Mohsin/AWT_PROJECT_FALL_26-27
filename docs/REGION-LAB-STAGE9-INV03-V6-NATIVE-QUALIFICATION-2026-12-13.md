# Stage 9 INV-03 V6 Native Build, Freeze, Bounded Qualification & Inactive Executable Proposal (2026-12-13)

**Status:** `NATIVE_BUILT_FROZEN_AND_QUALIFIED_V6_INACTIVE_AWAITING_EXECUTION_AUTHORIZATION`
**Author:** Antigravity (solo; no subagents)
**Scope:** Owner-authorized single-scope native build, freeze, and 8-case bounded native qualification of `docs/audit/s9-m6-inv03-v5-20261213/OwnedHostTree.cs` per `INV03_OWNED_HOST_TREE_BUILD_PLAN_V2`, followed by assembly and offline verification of a fresh **inactive** V6 executable packet under `docs/audit/s9-m6-inv03-v6-20261213/`.

> [!IMPORTANT]
> - `executionAuthorized: false` · `executedOnTargetHardware: false` · `productionCalibrated: false`
> - `approval.active.json` is **ABSENT**; `approval.inactive.json` authorizes **`0` attempts**.
> - Zero Docker, PostgreSQL, Redis, Jest E2E, or `INV-03` workload commands were executed.
> - Stage 8 (`1baef714...`, COMPLETE), V20 (`50643b7d...`), V23 (`e024c103...`), `INV-02` `run5` (`21e8b1c6...`), V4 (`b19c7509...`), and V5 (`6458987d...`) were verified byte-identical and untouched.
> - **M4-G2 and M6 remain OPEN; Stage 9 remains INCOMPLETE.**

---

## 1. Frozen Native Build Provenance

Compiled exactly once under `INV03_OWNED_HOST_TREE_BUILD_PLAN_V2` (`166d08691dc684cbe855f64c4049eea1ddbdc1ad09771e42fe453dfcb8eb2ad4`):

| Artifact | Path | Size (bytes) | SHA-256 |
| --- | --- | ---: | --- |
| Source (`OwnedHostTree.cs`) | `docs/audit/s9-m6-inv03-v5-20261213/OwnedHostTree.cs` | 17,546 | `29b08ff11192e8261e2943d29b202775a7b51e67d69be693e210faad97acea43` |
| Compiler (`csc.exe`) | `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` | — | `eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3` |
| Reference (`System.dll`) | `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.dll` | — | `5e61f29bfbd4737eb43ad0c2d89b578b378aa8104a23dcd6698f2cb3ee8d7d7a` |
| **Frozen Binary (`.dll`)** | `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` | 13,312 | `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20` |
| Build Transcript | `docs/audit/s9-m6-inv03-v5-native-qual-20261213/build-transcript.log` | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| Build Manifest | `docs/audit/s9-m6-inv03-v5-native-qual-20261213/build-manifest.json` | 917 | `e401320d0efe7c8b343c2d7fcd1d61baa9f81142a5182f5e261e323ad721534f` |

Compiler flags used: `/noconfig /target:library /platform:x64 /optimize+ /reference:C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.dll /out:calibration\region-lab\native\inv03-owned-host-tree-v5.dll docs\audit\s9-m6-inv03-v5-20261213\OwnedHostTree.cs` -> exit `0`, 0 bytes stdout/stderr (zero warnings, zero errors).

---

## 2. Bounded 8-Case Real-Windows Native Qualification (`8 / 8 PASS`)

Executed by `docs/audit/s9-m6-inv03-v5-native-qual-20261213/qualify-native-v5.ps1` (`accbe7dee4e8e5ac8e903dd22a5cafde292f729fec3c31b50e88226423d2edae`) against the frozen binary (`5c7402ea...`) and recorded in `docs/audit/s9-m6-inv03-v5-native-qual-20261213/native-qualification.json` (`b099d7bb6298ef8533e248af6d39061fdc72d0163fc3b6951880d60b198636de`):

| # | Case | Observed Real-Kernel Evidence | Verdict |
| --- | --- | --- | --- |
| 1 | `case1_x64_struct_abi` | `IntPtr.Size=8`, `JOBOBJECT_EXTENDED_LIMIT_INFORMATION=144`, `Accounting=48`, `STARTUPINFOEX=112`, `SECURITY_ATTRIBUTES=24`, `PROCESS_INFORMATION=24` | **PASS** |
| 2 | `case2_atomic_suspended_assignment` | Pre-resume `ActiveProcesses=1`, `RootExited=false`, `HasExited=false`, `0` stdout bytes; post-resume `ExitCode=0`, `ActiveProcesses=0`, `stdout="HELLO_V5"`, `CloseVerified()` clean | **PASS** |
| 3 | `case3_failed_resume_and_validation` | Expired-before-`Resume()` refused (`resumeRefused=true`), `4/4` invalid argument rejections (`ArgumentException`) | **PASS** |
| 4 | `case4_independent_watchdog_idle` | Independent native watchdog terminated idle process on absolute cutoff without caller polling (`timedOut=true`, `exitCode=124`, `ActiveProcesses=0`) | **PASS** |
| 5 | `case5_multilevel_descendants_early_root_exit` | Root exited early while detached child (`23076`) & detached grandchild (`10160`) stayed alive (`activeAfterRootExit=2`, `closeRefusedWhileLive=true`); `Kill()` terminated entire tree (`descendantsDeadAfterKill=true`, `ActiveProcesses=0`) | **PASS** |
| 6 | `case6_breakaway_refusal` | Child calling `CreateProcessW` with `CREATE_BREAKAWAY_FROM_JOB (0x01000000)` failed with `BREAKAWAY_OK=False;WIN32=5` (`ERROR_ACCESS_DENIED`) | **PASS** |
| 7 | `case7_non_inherited_job_and_exclusive_stdio` | Parent positive-control `QueryInformationJobObject` succeeded (`true`); child probing parent's Job handle rejected (`JOB_QUERY_EXC=SEHException` under strict invalid-handle check); `stderr` captured (`STDERR_CAPTURED_V5`); `CREATE_NEW` rejected pre-existing stdout and stderr (`ERROR_FILE_EXISTS=80`) | **PASS** |
| 8 | `case8_unexpected_parent_death_kill_on_close` | Mid-parent (`9788`) spawned child (`21820`, `aliveBeforeParentKill=true`) and was abruptly killed (`Stop-Process -Force`) without `Dispose`/`Kill`; child died automatically via `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (`deadAfterParentKill=true`) | **PASS** |

### Candid Diagnostic Note Observed During Qualification
In `OwnedHostTree.cs:267-270`, `CreateSuspended` opens `stdin`, `stdout`, and `stderr` sequentially before checking if any handle returned `INVALID_HANDLE_VALUE (-1)`. If `stdout` fails (`ERROR_FILE_EXISTS = 80`) and `stderr` then succeeds (`LastWin32Error = 0`), `CreateSuspended` still throws `Win32Exception("Create exclusive stdio files")` and closes all opened handles in `finally`, but `NativeErrorCode` reflects the last `CreateFileW` call (`0` instead of `80`). When `stderr` fails, `NativeErrorCode == 80`. No functional, safety, or handle-leak impact; documented transparently without altering the already-built/frozen V5 source or binary.

---

## 3. Fresh Inactive V6 Executable Packet (`docs/audit/s9-m6-inv03-v6-20261213/`)

| Item | Value |
| --- | --- |
| Format | `S9_M6_BACKEND_CONTAINMENT_PROTOCOL_V6` |
| Status | `INACTIVE_REVIEW_ONLY` (`executionAuthorized: false`, `executedOnTargetHardware: false`, `productionCalibrated: false`) |
| Protocol Path | `docs/audit/s9-m6-inv03-v6-20261213/m6-containment-protocol.proposed.json` |
| **Protocol SHA-256** | `0311c0b0b4c96cf992c1779b9ca2c071edfa9778f73981ceff2be45603f06c51` |
| Inactive Receipt Path | `docs/audit/s9-m6-inv03-v6-20261213/approval.inactive.json` (`attemptsAuthorized: 0`) |
| Inactive Receipt SHA-256 | `412b1374563180341327bcb109f5396588b7fb6b90ecdb868864b448d841f5cc` |
| Source & Native Pins | **472** pinned files + **4** frozen baselines (Stage 8, V20, V23, `INV-02` `run5`) |
| Native Host Tree Binding | `frozen: true`, `qualified: true`, `binaryPath: calibration/region-lab/native/inv03-owned-host-tree-v5.dll`, `binarySha256: 5c7402ea...`, `qualificationCasesPassed: 8/8` |
| V6 `HostTrees.ps1` Fix | Resolves repo-relative `binaryPath` against `$repository` before `Get-FileHash` and `[Reflection.Assembly]::LoadFile($binPath)` (.NET 4 `LoadFile` requires a rooted path) and checks `Test-Path`. |

### Offline V6 Verification Results (Zero Live Execution)
- `verify-m6-protocol.mjs --prepare` & `--verify-only`: **PASS** (`472/472` pins, `4/4` baselines, `nativeFrozen: true`, `nativeQualified: true`, `executionAuthorized: false`).
- `readiness.test.mjs`: **27 / 27 PASS** (rejects `21` unsafe protocol mutations including `native unfrozen`, `native unqualified`, tampered `binarySha256`/`qualificationSha256`/`sourceSha256`, plus all `16` prior rule/pin/image/scope mutations; confirms `approval.active.json`/attempt/run absent).
- `regressions.test.cjs`: **7 / 7 PASS** (`56` fake-native PS5 lifecycle checks + `6/6` injected faults `R6`, `R7-root-only`, `R7-register`, `R7-proof`, `V5-F1`, `V5-F2` detected).
- `faults-off03.mjs`: **11 / 11 VM containment faults detected** (`baselinePassed: true`, `sourceFilesNeverMutated: true`, `physicalRun: false`).
- Default review-only launcher (`Run-M6BackendAndContainment.ps1` without `-Execute`): **PASS** (`exit 0`, prints `Review only. No Docker, services, host queries, receipt activation or attempt.`).
- Missing active receipt check (`--check-approval` without `approval.active.json`): **FAILS CLOSED** (`exit 1`, `ENOENT`).
- `HostTrees.ps1` bad-hash guard: **REJECTED** (`Owned host library hash mismatch`).
- Preservation hashes verified byte-identical: Stage 8 (`1baef714...`), V20 (`50643b7d...`), V23 (`e024c103...`), `INV-02` `run5` (`21e8b1c6...`), V4 (`b19c7509...`), V5 (`6458987d...`).

---

## 4. Next Step & Authorization Boundary

Recommended next step (owner choice):
1. Optional narrow source-only review of the inactive V6 packet (`0311c0b0...`), **or**
2. Separate exact owner execution authorization to activate `docs/audit/s9-m6-inv03-v6-20261213/approval.active.json` for **one** standalone physical `INV-03` run (`s9-m6-backend-containment-run1`, isolated ports `5562`/`6396`, isolated containers `stressforge-s9-m6-run1-*`, `900 s` workload / `120 s` cleanup budget, zero automatic retry).

Do **not** treat a generic "Proceed" as permission to activate or execute `INV-03`.

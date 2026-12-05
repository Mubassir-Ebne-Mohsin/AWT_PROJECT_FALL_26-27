# Revised Prospective Method Addendum (V2): Windows OS Job-Object Containment for `timing-feasibility-r1`

**Status:** `proposed-not-approved-not-executable` (zero compilation, zero broker execution, zero physical timing run)  
**Revised exact proposal packet:** `calibration/region-lab/timing-feasibility-r1-win32-containment-v2.proposed.json`  
**Supersedes (preserved byte-for-byte):** `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json` (`SHA-256: 7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`)  
**Parent approved packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`)

## 1. Why V1 Was Revised (Codex V3 Review)

Codex's V3 review (`docs/ANTIGRAVITY-TIMING-R1-V3-REVIEW.md`) verified via a source-free option probe that Windows built-in .NET Framework 64-bit `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe` (`4.8.9221.0` for C# 5) rejects `/deterministic` with `fatal error CS2007`.

V2 preserves V1 and all V3 evidence byte-for-byte, fixes the compiler/build plan using verified supported flags, explicitly separates source/command provenance from rebuild byte identity, and defines the complete broker protocol, bounds, handle inheritance, monotonic cutoff enforcement, and closed controlled-test profiles.

## 2. Verified Installed Compiler & Provenance Policy

- **Selected compiler:** `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe`
  - **Version:** `Microsoft (R) Visual C# Compiler version 4.8.9221.0 for C# 5`
  - **SHA-256:** `46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00`
  - **Language:** Strict **C# 5** (`calibration/region-lab/native/timing-r1-win32-job-broker.cs`).
  - **Verified supported flags (source-free probe returns `CS2008`/`CS1562`, zero `CS2007`):**
    `["/nologo", "/target:exe", "/platform:x64", "/optimize+", "/warnaserror+", "/debug-"]`
  - **Explicitly forbidden flag:** `/deterministic` (unsupported by `csc.exe 4.8.9221.0`).
  - **Zero downloads/installs:** Produces a standalone single-file Win64 `.exe` using only built-in `kernel32.dll` P/Invoke and `.NET Framework 4.x` BCL (no `.runtimeconfig.json`, no `.deps.json`, no NuGet restore, no `dotnet` host wrapper).
- **Why installed Roslyn `csc.dll` (`10.0.301`, SHA-256 `db6584e0d66af6b5c7bbc7cc7c1d75eb47f9b50c8d629c6e537b710badc172d4`) was not selected:** Although Roslyn accepts `/deterministic`, running a `.NET 10` build requires SDK project/runtimeconfig/apphost or manual BCL reference assemblies and invokes `dotnet.exe` (which emits `ServiceController` access errors under restricted sandboxes).
- **Honest determinism & binary-freeze policy:**
  - `reproducibleSourceAndCommandProvenance: true`, `deterministicBinaryRebuilds: false` (Framework `csc.exe` embeds PE build timestamp and MVID, so rebuilds do not yield identical bytes).
  - After explicit owner approval, compile `timing-r1-win32-job-broker.exe` **once**, save the build log + compiler/source/binary hashes in an exclusive build-provenance audit record, **freeze the compiled `.exe` SHA-256** before controlled native tests and before registration, forbid silent rebuilds, and re-verify both `.cs` and frozen `.exe` SHA-256 hashes before and after every run.

## 3. Broker Protocol, Process Inventory, Kernel Guarantees & Closed Test Profiles

- **Process inventory delta:** `+1` hidden parent-owned `timing-r1-win32-job-broker.exe` per cell (and preflight). All parent timing/resource/byte/cleanup limits remain unchanged (`<= 5 ms` p99, `<= 50 ms` max, `2048/1536 MiB`, `>= 4` CPUs, `128` rearm cap, `5000 ms` shared cleanup, `64 MiB` raw, `400,000` records).
- **Bounded control protocol:** Line-delimited JSON over private parent `stdin`/`stdout` pipes (`shell: false`, `windowsHide: true`, scrubbed `TEMP`/`TMP`/`SystemRoot` env); max `4096` bytes per control request/response line; max `1024` bytes stdout+stderr per child job; max `2` concurrent in-flight Job Objects per broker (1 common + 1 parent); closed command set (`hello`, `set-cleanup-cutoff`, `launch`, `terminate`, `verify`, `shutdown`). Malformed/oversized lines fail closed without spawning.
- **Zero arbitrary-command escape hatch:**
  - `--mode=power-query` (only mode allowed during `--preflight` or `--measure`) allows **exclusively** `<SystemRoot>\System32\WindowsPowerShell\v1.0\powershell.exe` with the exact approved `POWER_COMMAND` args and rejects all test profiles and fault hooks.
  - `--mode=controlled-self-test` (forbidden in `--preflight`/`--measure`, isolated controlled tests only) allows **exclusively** three hardcoded in-broker profiles (`test_power_query_exact`, `test_spawn_grandchild_and_exit_root`, `test_breakaway_attempt`) plus `simulateAssignFailure` rollback fault hook — never arbitrary caller-supplied command strings.
- **Win32 Kernel Guarantees:**
  - `CreateJobObjectW` with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` ONLY (explicitly omitting `JOB_OBJECT_LIMIT_BREAKAWAY_OK` and `JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK`).
  - `CreateProcessW(CREATE_SUSPENDED | CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT)` with `PROC_THREAD_ATTRIBUTE_HANDLE_LIST` limiting inheritance strictly to the per-query stdout/stderr write pipes (never inheriting broker control pipes or Job handles).
  - `AssignProcessToJobObject` while suspended; atomic `TerminateProcess` + `CloseHandle` rollback on any assign/registration failure; `ResumeThread` only after assignment and parent registration succeed.
  - `TerminateJobObject` + `QueryInformationJobObject(JobObjectBasicProcessIdList)` + `WaitForSingleObject` for handle-bound exit proof; stdin EOF triggers immediate `TerminateJobObject` + handle close (`KILL_ON_JOB_CLOSE`) + broker exit.
- **Monotonic cleanup cutoff:** Broker locks a single immutable `Stopwatch` (`QueryPerformanceCounter`) cutoff tick on `set-cleanup-cutoff` and refuses new `launch`/`terminate`/`verify` operations once reached (never resetting on delayed messages).

## 4. Approval Scope Requested

Explicit owner approval is requested for **this exact revised addendum (engineering + isolated controlled native containment verification tests only)**. Approving this addendum does **not** authorize the 9-cell physical `timing-feasibility-r1` measurement campaign, which remains separately authorized only after reviewed native containment verification passes.

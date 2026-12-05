# Prospective Method Addendum Proposal: Windows OS Job-Object Containment for `timing-feasibility-r1`

**Status:** `proposed-not-approved-not-executable` (zero compilation, zero helper activation, zero physical measurement executed)  
**Exact proposal packet:** `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json`  
**Parent approved packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`)

## 1. Why an Exact Prospective Addendum Is Required

Codex's V2 review (`docs/ANTIGRAVITY-TIMING-R1-V2-NEXT-ENGINEERING.md`) requires a concrete Windows OS containment backend that:
1. Establishes containment **before** a child process can escape ownership (`CREATE_SUSPENDED` + Job Object assignment before resume, with atomic rollback on failure),
2. Provides **handle/identity-bound descendant exit proof** (never PID-only inference),
3. **Survives forced `worker.terminate()`** of the resource worker thread, and
4. Does not silently change the approved packet's process inventory or observation overhead.

Read-only verification of this Windows host confirmed:
- Stock Node.js v24 has no built-in Win32 Job Object or `CREATE_SUSPENDED` API.
- No C/C++ compiler (`cl.exe`, `gcc.exe`, `clang.exe`) is installed on this host, and package installation is forbidden.
- Windows' built-in 64-bit .NET Framework compiler `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (and `dotnet.exe`) IS installed natively on the OS with zero external dependencies.

Because adding even one tiny parent-owned Win32 Job-Object broker executable changes the approved packet's process inventory (`"No other process except bounded power queries spawned by existing readHost helper"`), this proposal requests **explicit owner engineering approval** before writing, compiling, or activating the helper. Until approved, `defaultWin32ContainmentBackendV3()` intentionally fails closed with `TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE`.

## 2. Proposed Bounded Win32 Job-Object Broker

- **Source & deterministic build:** Single audited C# source `calibration/region-lab/native/timing-r1-win32-job-broker.cs` compiled locally via `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:x64 /optimize+ /deterministic` to `timing-r1-win32-job-broker.exe` (both SHA-256 pinned in the V3/V4 source allowlist and `registration.json`). Zero npm or NuGet installs.
- **Process inventory delta:** `+1` hidden, parent-owned Win32 Job-Object broker process per cell (and preflight), started before anchor and closed inside the shared 5000 ms cleanup deadline.
- **Kernel guarantees:**
  - Per-query `CreateJobObjectW` with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
  - `CreateProcessW(CREATE_SUSPENDED | CREATE_NO_WINDOW)` restricted inside the broker itself to `<SystemRoot>\System32\WindowsPowerShell\v1.0\powershell.exe` with the exact approved `POWER_COMMAND` arguments and scrubbed `TEMP`/`TMP`/`SystemRoot` env.
  - `AssignProcessToJobObject` while suspended; on any failure, immediate `TerminateProcess` + `CloseHandle` rollback (zero leak).
  - `ResumeThread` only after kernel Job assignment AND parent `ParentContainmentCoordinatorV3` registration succeed.
  - `TerminateJobObject` + `QueryInformationJobObject(JobObjectBasicProcessIdList)` + `WaitForSingleObject` for handle-bound root and descendant exit proof.
  - Parent holds the broker handle directly; forced `worker.terminate()` cannot orphan any PowerShell child or descendant, and broker stdin EOF closes all Job handles (triggering kernel `KILL_ON_JOB_CLOSE`).
- **All thresholds and workloads unchanged:** `<= 5 ms` p99, `<= 50 ms` max, `2048/1536 MiB` RAM, `>= 4` CPUs, AC power, `128` rearm cap, `5000 ms` shared cleanup deadline, `64 MiB` raw budget, and exact `POWER_COMMAND` workload with all overhead included (never subtracted).

## 3. Approval Boundary

- Approving this proposal authorizes **engineering + controlled native containment verification tests only** (isolated from synthetic tests, with zero 9-cell physical timing campaign).
- Separate explicit owner authorization remains required before any physical 9-cell `timing-feasibility-r1` measurement attempt.

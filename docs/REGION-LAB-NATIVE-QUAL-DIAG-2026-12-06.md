# Region Lab Stage 8 (M4): Diagnostic Physical Native Qualification Report — FULL-STACK LIVE PASS (Phases A, B & C)

- **Date:** 2026-12-06 (Asia/Dhaka)
- **Author:** Antigravity (solo; zero subagents)
- **Authorization:** Owner-authorized diagnostic physical native qualification of all 3 native tools against an isolated disposable loopback PostgreSQL 17 cluster (`127.0.0.1:55470`; zero user data/services touched; no fitting or acceptance campaign).
- **Audit Directory:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-exposure-20261204/native-qual-diag-20261206/`
- **Outcome:** **FULL PHYSICAL NATIVE QUALIFICATION PASSED END-TO-END (`phase-c-full-live-qual.json`, SHA-256 `be2e6e39...`):** All 3 native tools (`runtime-thread-probe-v1.node`, `acquisition-v9.exe`, `typed-observer-v4.exe`) passed live together against disposable PostgreSQL 17 on Windows `26300.9974` — **35/35** held processes matched **100%** in live `Microsoft-Windows-Kernel-Process` ETW (`missingStartInEtw: []`, `missingExitInEtw: []`), **2,232/2,232** real TDH events captured & decoded with **`0` events lost** across **89 unique real Windows DLLs**, **5/5** Job held-descendant seals valid, SQL checksum oracle **`202810434377360` exact match**, and lossless `evidence-dag-v2` real multi-DLL sidecar sized at **`0.8832 MiB`** (`926,144` B — **18× below** the `16 MiB` stored budget)!
- **Program Status:** `S8-M4` remains **ACTIVE**; **Stage 8 remains INCOMPLETE**; historical measured accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**.

---

## 1. Live Physical Verifications Passed (Phases A, B, and C)

1. **N-API Native Thread Probe (`runtime-thread-probe-v1.node`, `5a15a28b...`) + Observer Cross-Verification (`phase-a-napi-probe.json`, `phase-c-full-live-qual.json`):**
   - Verified via `process.dlopen` on main thread & real `node:worker_threads` Worker (`10 MHz` QPC, `3/3` bad challenges rejected).
   - In Phase C, `typed-observer-v4.exe` (`RuntimeSnapshotV1.CheckThread`) independently verified BOTH main and Worker OS threads live (`heldAlive: true`).
2. **Real Host NTFS `imageFileId`, Volume Aliases & Windows Build (`phase-a-file-ids-and-aliases.json`, `phase-a-volume-aliases.json`, `phase-c-tdh-manifest-real.json`):**
   - Windows `26300.9974` (`buildSha256`: `bccaa7b62eda69e2d2d6e54c2d10ccc760d94429a3f82ac949f0b55da5cc1dca`), `C:` → `\Device\HarddiskVolume3`, `\SystemRoot` → `C:\Windows`.
   - Exact NTFS `imageFileId` & SHA-256 captured for all host/native/PG17/system binaries, including `C:\Windows\System32\conhost.exe` (`dd5c3514...`, `9265aa51:000a0000001b724e`) and `C:\Windows\System32\cmd.exe` (`ccd79a75...`, `9265aa51:00040000001b7e09`).
   - Verified every x64 Win32 ETW struct size & field offset against Windows SDK `10.0.26100.0` (`evntrace.h`/`evntcons.h`): `WNODE_HEADER=48`, `EVENT_TRACE_PROPERTIES=120`, `EVENT_HEADER=80`, `EVENT_RECORD=112`, `EVENT_TRACE_LOGFILEW=448`, offsets `8/28/400/424/168/396`.
3. **Full Combined Live Phase C (`phase-c-full-live-qual.json`, `be2e6e39...`) — ALL 3 NATIVE TOOLS + LIVE ETW + DISPOSABLE PG17:**
   - **Native Binaries Compiled Cleanly (0 errors, 0 warnings):**
     - `acquisition-v9.exe`: `62,976` B, SHA-256 `6bc9a44bbc344427826d11421b4745551e2537872b40d9e35ecdd65ca8596cb3`, `fid: 9265aa51:00050000001c659c`
     - `typed-observer-v4.exe`: `45,568` B, SHA-256 `4370218132d99f8dd13ecd19c8a1cf66fc260141ccdee3e260178382e99f43f7`, `fid: 9265aa51:00050000001c659a`
     - `runtime-thread-probe-v1.node`: `17,408` B, SHA-256 `5a15a28b8d33a7cac4c48d6636ad24a2baf3ee7cc31c3c8ca1bf9786683cf514`, `fid: 9265aa51:00730000000622e9`
   - **Live `Microsoft-Windows-Kernel-Process` ETW Capture (`typed-observer-v4.exe`, `obsClose.evidenceConsistent: true`):**
     - **2,232 / 2,232** real Windows ETW frames captured & decoded via `decodeTdhFrameV4`: `start: 35`, `exit: 35`, `module: 1,086`, `unload: 1,076` across **89 unique real Windows DLLs**.
     - All 4 live Windows `26300.9974` schemas (`1:4:1`, `5:0:0`, `6:0:0`, `2:2:2`) matched `phase-c-tdh-manifest-real.json` `TRACE_EVENT_INFO` bytes & SHA-256 **byte-for-byte** inside `TdhPropertyReaderV2.ReadMetadata()`.
     - **`eventsLost: 0`**, **`realtimeBuffersLost: 0`**, **`ignoredEvents: 0`**, **`faults: []`**, **`sourceFaults: []`**, `wireBytes: 3,366,819` (`3.21 MiB` < `8 MiB`).
     - Live module baselines: `node.exe` = **39 DLLs**, `acquisition-v9.exe` = **46 DLLs**.
   - **100% Exact Process Cross-Join (`acquisition-v9.exe` ↔ `typed-observer-v4.exe`):**
     - **`heldProcessCount: 35`**, **`missingStartInEtw: []`**, **`missingExitInEtw: []`**.
     - **5/5 valid `pgcpu1-held-descendant-page-v1` seals** (`allDescPagesValid: true`, zero `invalid-v2`):
       - `initdb-1`: `13` total, `12/12` captured alive (`conhost.exe` + `initdb.exe` re-exec + 5×`cmd.exe → postgres.exe`)
       - `pgctl-start-1`: `16` total, `15/15` captured alive (`conhost.exe` + `cmd.exe → postgres.exe` postmaster + aux backends + SQL backend `22460`)
       - `createdb-1`: `2` total, `1/1` captured alive (`conhost.exe`)
       - `power-helper-1`: `1` total, `0/0` (`"Online"`, `verified: true`)
       - `pgctl-stop-1`: `2` total, `1/1` captured alive (`conhost.exe`)
   - **Live SQL Checksum Oracle (`127.0.0.1:55470`) & Clean Shutdown:**
     - Checksum **`202810434377360` exact match** (`27.35 ms`, backend PID `22460`), `stopped: true`, **`fallbackJobTerminated: false`**, `pidFileAbsent: true`, `listenerAbsent: true`, `postmasterExited: true`, 5/5 releases clean (`acqPipeBytes: 260,402`, `acqStderr: ""`, `obsStderr: ""`).
   - **Real Windows Multi-DLL Sidecar Sizing (`encodeEvidenceDagV2` + `decodeEvidenceDagV2`):**
     - Complete raw + baseline + thread + Job + descendant + bootstrap JSON: **`1,834,174` B (`1.749 MiB`)**.
     - Lossless `evidence-dag-v2` gzipped sidecar: **`926,144` B (`904.44 KiB` = `0.8832 MiB`)**, `compressionRatio: 1.98×`, **`under16MiBBudget: true`** (`18×` headroom), **`dagRoundtripOk: true`**.

---

## 2. Six Real-Windows OS/ABI/CLR Findings Discovered & Resolved Additively

| ID | Status | Real-Windows Finding & Additive Resolution |
| :--- | :--- | :--- |
| **PQ-1** | **Fixed & Verified Live** | `.NET 4.0` `/target:winexe` throws `IOException` on `Console.set_InputEncoding` (`SetConsoleCP` without a console). Fixed using `Console.OpenStandardInput/Output()` in `host-v9.cs` & `etw-host-v4.cs`. |
| **PQ-2** | **Fixed & Verified Live** | Windows 11 (`26300.9974`) wraps desktop/terminal hosts (including Admin PowerShell) in a benign outer Job (`flags=0x2000 KILL_ON_JOB_CLOSE`, `activeLimit=0`). Fixed in `host-v9.cs` & `etw-host-v4.cs` via `QueryInformationJobObject(IntPtr.Zero, 9, ...)` failing closed (`OUTER_JOB_HAS_LIMITS`) on any active/CPU/memory limit (`0x030Fu`). |
| **PQ-3** | **Fixed & Verified Live** | Real Windows `Microsoft-Windows-Kernel-Process` (`phase-c-tdh-manifest-real.json`) has no `CommandLine` on `ID=1`, no `CreateTime` on `ID=5/6`, emits `\Device\HarddiskVolume3\...` / `\SystemRoot\...` NT paths, and defines keyword-`0x50` events `ID=15/27`. Fixed additively in `pgcpu1-tdh-schema-v3.mjs`, `pgcpu1-private-observer-rpc-v4.mjs`, `pgcpu1-tdh-evidence-emitter-v5.cs`, `pgcpu1-win32-etw-v6.cs`, and `pgcpu1-private-etw-host-v4.cs` (with per-callback full `ReadMetadata` pin + wire metadata dedup). |
| **PQ-4** | **Fixed & Verified Live** | Windows `pg_ctl.exe start` spawns `cmd.exe → postgres.exe` (keeping `cmd.exe` alive in the Job), and `initdb.exe` crashes (`0xC0000005`) without `COMSPEC` + `PATH` + `SystemDrive`. Fixed `AdoptHeldPostgres` in `kernel-v9.cs`/`host-v9.cs` using `postmaster.pid` + Job membership + image/FileId/SHA-256. |
| **PQ-5** | **Fixed & Verified Live** | Every console-subsystem PG17 CLI (`createdb.exe`, `pg_ctl.exe stop`, etc.) spawns `C:\Windows\System32\conhost.exe` inside its Job (`totalProcesses: 2`). Fixed by arming `HeldDescendantCaptureV2` on all console profiles (`spec.Id != "power-helper"`) in `kernel-v9.cs`/`host-v9.cs`; verified 5/5 valid seals live. |
| **PQ-6** | **Fixed & Verified Live** | Two real runtime facts caught live: (a) `EnableTraceEx2` on `Microsoft-Windows-Kernel-Process` requires an **elevated Administrator token** (`StartTraceW` succeeds under `Performance Log Users`, `EnableTraceEx2` returns `5` without elevation), and Windows ETW `FlushTimer = 1` delivers real-time buffers on a 1 s cadence; (b) `.NET 4.0` `JavaScriptSerializer.Deserialize<Dictionary<string, object>>()` (inherited from `V4`) deserializes JSON arrays as `ArrayList` rather than `object[]`, throwing `InvalidCastException` on the first live ETW event. Fixed with `DeserializeObject` + `IList` in `pgcpu1-tdh-evidence-emitter-v5.cs`. |

---

## 3. Next Steps Toward Closing Stage 8

1. **Wire the qualified additive native stack (TDH V3 / Observer V4 / Acquisition V9) into the versioned campaign & qualification manifest**, then resolve the remaining Stage 8 accuracy gaps (**worker occupancy, PostgreSQL timing, cache behavior, latency samples, saturation estimates**) — baseline historical accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**.
2. **Freeze and separately authorize a fresh Stage 8 acceptance campaign**, run it once, pass every required gate, independently audit the evidence, and close Stage 8.

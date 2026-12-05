# Prospective Engineering-Only Proposal: `timing-feasibility-r2`

- **Date:** 2026-12-01
- **Author:** Antigravity (sole Stage 8 implementation owner)
- **Proposal packet (non-executable):** `calibration/region-lab/timing-feasibility-r2.proposed.json`
- **Status:** `proposed-not-approved-not-executable` (`engineeringApprovalRequested: true`, `compilationOrNativeExecutionAuthorized: false`, `physicalExecution: false`, `attemptsAuthorized: 0`).
- **Context:** Follows consumed `timing-r1-20261201-screen1` (`report.json` `076ab7ea...`, ledger `09f2c813...`), Codex's diagnosis review `docs/CODEX-SCREEN1-DIAGNOSIS-REVIEW-2026-12-01.md` (`396fe1b0...`), and corrected diagnosis v2 `docs/REGION-LAB-TIMING-R1-SCREEN1-DIAGNOSIS-V2-2026-12-01.md` (`05ac1dfa...`).
- **Scope boundary:** Stage 8 remains **INCOMPLETE**. Historical simulator accuracy (`29 passed, 9 failed, 4 inconclusive of 42`) remains unchanged and separate. No code edits, compilation, native execution, physical preflight, measurements, threshold relaxation, receipt activation, ledger reset, commit, or push occurred.

---

## 1. Purpose & Narrow Method Delta

In `timing-r1-20261201-screen1`, the five completed host-sampler lifecycles (`callEnd - callStart` in `timing-r1-native-v3.mjs:812-828`) took `888.67–989.77 ms` (mean `951.36 ms`) on a `1000 ms` monitoring cadence, leaving `11.77–111.07 ms` headroom on completed ticks `1000–3000` before `sampleInFlight` remained `true` at Tick `5000` (`COMMON_MONITOR_OVERLAP`).

`timing-feasibility-r2` proposes one narrow engineering change while keeping the `1000 ms` cadence and **100% of all timing, resource, power, and cleanup gates unchanged**:

1. **Replace the Windows per-tick power-status child workload only:**
   - **R1 (preserved untouched):** `powershell.exe -NoProfile -NonInteractive -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()"`
   - **R2 candidate:** A tiny dedicated frozen x64 C# 5 executable (`calibration/region-lab/native/timing-r2-win32-power-status.exe`) that invokes `kernel32.dll!GetSystemPowerStatus` directly via P/Invoke, prints a single bounded ASCII/UTF-8 line (`Online\n`, `Offline\n`, or `Unknown\n`), and exits `0`. Zero `powershell.exe`, zero `System.Windows.Forms`, zero `Add-Type` JIT compilation, zero NuGet/npm installs, zero sidecar files.
2. **Introduce a new versioned Win32 Job Object broker (`v3`), preserving frozen `v2` untouched:**
   - `calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs` -> `timing-r2-win32-job-broker-v3.exe` (preserving `timing-r1-win32-job-broker-v2.exe` `3981d195...` untouched).
   - Production flag `--mode=power-status-v2` allows **exactly one fixed profile** (`power_status_v2_exact`): launching `timing-r2-win32-power-status.exe` with **zero CLI arguments** after verifying its pinned frozen SHA-256.
   - Keeps **1 parent-owned broker process** per preflight/cell (`0` worker-owned brokers), real `MessageChannel` from resource worker to parent containment coordinator, two-phase `CREATE_SUSPENDED -> onPreResume -> resume`, identity-bound fail-closed rollback, omitted breakaway flags, `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, 4096-byte symmetric control framing, 1024-byte child output budget, and single immutable hello-anchored `5000 ms` cleanup cutoff.
3. **Add monotonic sub-phase timestamps to R2 `commonResources`:**
   - Record `memoryCapturedAt`, `queryLaunchRequestedAt`, `queryResumedAt`, `queryCompletedAt`, `cleanupCompletedAt`, and `callEnd` inside `commonResources` (accounted in serialized byte budgets, zero extra OS calls) so future evidence cleanly partitions memory capture, contained child lifecycle, and exit verification/cleanup.
4. **Fresh R2 namespace, seed, receipt, and consumption ledger (zero reuse of R1):**
   - New JS modules `timing-r2-*.mjs` (all frozen `timing-r1` / V3 / V4 modules and existing tests preserved byte-for-byte).
   - Fresh arrival seed `9209` (`timing-feasibility-r2:9209:r:i`), fresh cell IDs `timer-r2-<mode>-<rps>-seed9209`, fresh run ID regex `^timing-r2-[a-z0-9-]{1,50}$`, fresh receipt path `calibration/region-lab/approval.timing-feasibility-r2.json`, and fresh exclusive consumption ledger `calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json`.

---

## 2. Explicit Honesty on Latency & Stage B Contingency (Addressing Codex R3)

- **No latency guarantee (`noPromisedLatencyGuarantee: true`):** This proposal makes **zero** claim that `timing-r2-win32-power-status.exe` will run in `10–30 ms` or carry "zero contention risk."
- Because `timing-r2-win32-power-status.exe` is still a separate x64 .NET Framework process spawned under a Win32 Job Object, its complete host-sampler lifecycle duration includes Win32 `CreateProcess`, .NET Framework CLR startup, `GetSystemPowerStatus`, broker IPC, and exit verification/cleanup.
- **Stage B empirical gate before any Stage C physical screen:** During separately authorized Stage B isolated controlled native tests, we will measure the actual complete host-sampler lifecycle duration (min/p50/p95/p99/max and sub-phase breakdown) across repeated sequential ticks at `1000 ms` cadence *without* running a 9-cell physical screen. If CLR process startup on this host still leaves insufficient headroom inside `1000 ms`, Stage C will **not** be requested; instead, a separate proposal (e.g., native non-CLR Win32 helper or reviewed in-broker query) would be submitted rather than relaxing cadence or gates.

---

## 3. Exact Helper & Parsing Contract (Conservative Fail-Closed Handling)

| Condition | Helper stdout | Helper stderr | Helper Exit Code | Sampler Interpretation |
|---|---|---|---|---|
| `GetSystemPowerStatus` returns non-zero & `ACLineStatus == 1` | `Online\n` | empty | `0` | `acPower = true` |
| `GetSystemPowerStatus` returns non-zero & `ACLineStatus == 0` | `Offline\n` | empty | `0` | `acPower = false` (**always invalidates**) |
| `GetSystemPowerStatus` returns non-zero & `ACLineStatus == 255` (or other byte) | `Unknown\n` | empty | `0` | `acPower = null` (unchanged R1 unknown-power rules) |
| `GetSystemPowerStatus` returns `0` (API failure) | empty | `ERROR:GET_SYSTEM_POWER_STATUS:<lastError>\n` | `1` | **Fail closed** (`HOST_QUERY_FAILED`) |
| Unexpected CLI args (`args.Length != 0`) | empty | `ERROR:UNEXPECTED_ARGS\n` | `2` | **Fail closed** (`HOST_QUERY_FAILED`) |
| Unhandled exception | empty | `ERROR:UNEXPECTED_EXCEPTION\n` | `3` | **Fail closed** (`HOST_QUERY_FAILED`) |
| Any other stdout token, trailing junk, non-empty stderr on exit `0`, output `> 1024 B`, timeout `> 5000 ms`, or unverified exit proof | — | — | — | **Fail closed** (`HOST_QUERY_FAILED` / `HOST_QUERY_OUTPUT_INVALID` / `QUERY_OUTPUT_BUDGET` / `HOST_QUERY_TIMEOUT` / `CLEANUP_INCOMPLETE`) |

- **No silent fallback:** Never fall back to `powershell.exe`, cached prior AC state, or mock `AC=true`.
- **No OS/timer tweaks:** No `timeBeginPeriod`, no priority boost, no busy-wait spinning.

---

## 4. Unchanged Gates & Limits (100% Preserved from R1)

- **Cadence & freshness:** `1000 ms` ticks (`0, 1000, ..., 14000 ms`), single in-flight sample guard, `2000 ms` capture freshness limit.
- **Resource & CPU gates:** `>= 2048 MiB` free RAM pre-cell, `>= 1536 MiB` available RAM during run, `>= 4` logical CPUs.
- **Timing gates:** `<= 5 ms` dispatch lateness p99 (both observation and full cohorts), `<= 50 ms` max dispatch lateness, `0` early sends, `rearmLimit = 128`, `>= 200` observation roots.
- **Cleanup & caps:** `5000 ms` single immutable hello-anchored shared cleanup cutoff, `5000 ms` host call/query timeout, `1024 B` child output budget, `64 MiB` max raw bytes per cell, `400,000` max records per cell, `151,000 ms` scheduled matrix.

---

## 5. Three Separate Permission Gates

1. **Stage A (Engineering + synthetic tests only):** Requires Codex review of this proposal and exact owner approval of `timing-feasibility-r2.proposed.json` SHA-256. Author new R2 JS modules, new C# 5 source files, synthetic tests, and fault checks. Zero compilation, zero native execution, zero physical preflight/screen.
2. **Stage B (Single build/freeze + isolated controlled native tests only):** Requires Codex review of Stage A and separate exact owner approval. Compile `timing-r2-win32-power-status.exe` and `timing-r2-win32-job-broker-v3.exe` ONCE with pinned Framework `csc.exe 4.8.9221.0` (`46809206...`), write exclusive build-provenance JSONs, freeze both binaries, and run isolated controlled native containment, parsing, fault, cleanup, and empirical lifecycle-duration measurements.
3. **Stage C (One 9-cell physical `timing-r2` screen only):** Requires Codex review of Stage B native evidence and finalized R2 package, plus separate exact owner measurement authorization with a brand-new `approval.timing-feasibility-r2.json` receipt, fresh `timing-r2-*` run ID, fresh seed `9209`, and fresh exclusive consumption ledger `timing-feasibility-r2-attempt-consumed.json`.

---

## 6. Documented Alternative Not Selected (Option B)

Retaining `powershell.exe + Add-Type System.Windows.Forms` while relaxing monitoring cadence from `1000 ms` to `1500 ms` is documented as **deferred / not selected**: it changes the experimental monitoring frequency relative to R1, does not reduce per-tick PowerShell/WinForms host work, and with observed `888.67–989.77 ms` complete lifecycles leaves narrow margin under the unchanged `2000 ms` final-capture freshness gate.

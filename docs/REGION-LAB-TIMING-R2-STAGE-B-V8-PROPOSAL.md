# Timing-Feasibility R2 — Stage B V8 source-only correction proposal

2026-12-03 (Asia/Dhaka). **Status:** non-executable proposed packet (`stageBCompilationAndNativeAuthorized=false`, `attemptsAuthorized=0`, `compiledBinaries=false`, `nativeExecuted=false`, `stageCPhysicalCampaignAuthorized=false`). **Stage 8: INCOMPLETE (`S8-M1` ACTIVE; `S8-M2`–`S8-M4` WAITING; latest complete full simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).**

---

## 1. Evidence basis for this correction

During the authorized LP1 physical observation (`lp1-native-observation-1`, manifest `ed54f416...`, report [REGION-LAB-LP1-NATIVE-OBSERVATION-1-RESULT-2026-12-03.md](REGION-LAB-LP1-NATIVE-OBSERVATION-1-RESULT-2026-12-03.md) `c873b79f...`), sample 20 (`job-20`, `rootPid: 12756`, `rootExited: true`) reproduced `SAMPLE_INVALID:OWNED_QUERY_TERMINATED` under clean host conditions (`2930.86`–`3081.96 MiB` RAM, 12 CPUs, 20/20 AC `Online`, 0 overlaps) with verified raw initial `verify` reply:

```json
{"reqId":61,"ok":true,"jobId":"job-20","exited":false,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":1,"remainingPids":[16588],"reason":"OWNED_TREE_REMAINS"}
```

This confirmed **`H2_NON_ROOT_PROCESS_OBSERVED`** (`16588 !== 12756`), refuting H1 (root-only rundown) and H3 (`JOB_QUERY_FAILED`) for that event. Because the zero-child power-status helper (`timing-r2-win32-power-status.exe`) was compiled as `/target:exe` (Console Subsystem, CUI) and spawned with `CREATE_NO_WINDOW`, Windows 10/11 allocates a hidden **`conhost.exe`** inside the Job Object whose asynchronous teardown can outlive the helper by ~1–2 ms.

---

## 2. Strictly additive Stage B V8 delta (all 49 frozen V7/LP1 sources & V7 binaries preserved)

Zero frozen files were modified. Seven additive files implement the surgical correction:

1. **`calibration/region-lab/native/timing-r2-win32-power-status-v2.cs`** (`abb69c3207d23fbf020279722b44f921d4d630034bb7c6ea3f95efccf67c5cc5`):
   - Compiled with **`/target:winexe`** (non-console Windows subsystem — zero `conhost.exe` allocation).
   - Writes directly to inherited stdout/stderr pipes via `kernel32.dll!GetStdHandle` + `WriteFile` with **zero `System.Console` calls** and zero child processes, preserving exact `"Online\n"` / `"Offline\n"` / `"Unknown\n"` / `ERROR:UNEXPECTED_ARGS\n` (exit 2) semantics.
2. **`calibration/region-lab/native/timing-r2-win32-job-broker-v5.cs`** (`4dff4f556704288fa35c03b356efa6395592f5343d2d0dc918486fb1debaf43d`):
   - `HelperBinaryName = "timing-r2-win32-power-status-v2.exe"`, `protocolVersion: 6`, `brokerVersion: 5`, `helperDetachedNoConsoleLaunch: true`, `remainingProcessImageTelemetrySupported: true`.
   - Uses **`DETACHED_PROCESS`** (`0x00000008`, instead of `CREATE_NO_WINDOW`) on all helper launches while keeping `CREATE_NO_WINDOW` for Phase 3 `powershell.exe` fixtures.
   - Adds strictly read-only, bounded (`<= 8` PIDs, basename `<= 128` chars, `<= 4096 B` frame cap, immediate `CloseHandle`) `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `QueryFullProcessImageNameW` (`remainingProcessImages`) and real `win32Error` on `JOB_QUERY_FAILED` in `HandleVerify`, **without altering `OWNED_QUERY_TERMINATED`, proof rules, forced termination, or any cutoff**.
3. **`calibration/region-lab/lib/timing-r2-win32-broker-client-v5.mjs`**: extends `Win32JobBrokerClientV4`, enforces V5 hello flags, retains full V4 immutable emergency cutoff clamping, and surfaces `remainingProcessImages` + `win32Error` (never coercing missing/null to `0`).
4. **`calibration/region-lab/lib/timing-r2-stage-b-v8-runner.mjs`**: enforces `/target:winexe` for Build #1 (`build_power_status_helper_v2`), `/target:exe` for Build #2 (`build_job_broker_v5`), pinned `csc.exe` SHA-256 (`eca02e6b...`), preserves all 4 prior frozen binaries (`V1`/`V2`/`V7`), and delegates Phases 1–3 and margin evaluation unchanged to frozen `timing-r2-stage-b-runner.mjs`.
5. **`calibration/region-lab/timing-feasibility-r2-stage-b-v8.mjs`** & **`calibration/region-lab/run-authorized-stage-b-v8.ps1`**: dedicated V8 CLI (`--verify-packet` non-native; `--build-and-validate` requires distinct absent V8 receipt `calibration/region-lab/approval.timing-feasibility-r2-stage-b-v8.json`) and standalone PowerShell launcher; persists exclusive `broker-v5-verify-diagnostics.json` alongside `stage-b-validation-summary.json`.
6. **`calibration/region-lab/test/timing-r2-stage-b-v8.test.mjs`**: 8 deterministic synthetic tests (`V8-1`–`V8-8`) using disposable in-memory receipts only (including non-synthetic Check 2 `pinnedDiskHelperBinarySha256` constructor split and scoped verify telemetry isolation).

---

## 3. Exact pinned identities & verification summary

- **Non-executable Stage B V8 packet:** `calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json`
  - **Packet SHA-256:** `035a4fae09ca9ec0c46b9fd296c5d9a1400c6f0334b80cde2a2d02c47aaf360f`
  - **40-file source closure inventory SHA-256:** `5c815552e98f801f5b80ac520c44d2aa5bc5a580a45885f18381761f7b784b9f` (`40` pinned files, `32` local ESM imports, `0` missing)
- **Compiler pin (unchanged):** `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe` (`eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3`, `14.8.10001.0`, `/deterministic` forbidden, `/warnaserror+` required)
- **Exclusive source-only verification audit:** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-20261203/stage-b-v8-verification-v2.json` (SHA-256 `1c181e7ba3fb937769348fe719eec01fbc5956b4c8931f94eac8681d44633330`, runner `verify-stage-b-v8.mjs`; earlier pre-review audit `stage-b-v8-verification.json` `755ea5ab...` preserved):
  - `4/4` ESM syntax checks + PowerShell parser (`PS_PARSE_OK`) + PowerShell `-VerifyPacket` PASS (`exitCode: 0`, `nativeExecuted: false`)
  - **`8/8`** Stage B V8 synthetic tests (`V8-1`–`V8-8`) PASS (including full synthetic Phases 1–3: 30 + 30 samples, 10/10 Phase 3 checks, 13 child launches, 6 pre-launch rejections, non-synthetic Check 2 constructor pin split, and scoped verify telemetry isolation)
  - **`12/12`** targeted packet + runtime/C# mutations (`V8M1`–`V8M12`) caught via AssertionError/error rejection with zero timeouts
  - **49/49** frozen V7/LP1 sources, **4/4** prior frozen binaries (`V1`/`V2`/`V7`), and **5/5** LP1 observation-1 evidence files (`manifest.json` + all 4 payload files) verified intact; V8 receipt, V8 `.exe` binaries, V8 run dir (`timing-r2-stage-b-v8-run-20261203/`), and R2 ledger all absent.

---

## 4. Unchanged Stage B Phases 1–3 gates & authorization boundary

All frozen Stage B gates remain identical: `>= 2048 MiB` pre-phase / `>= 1536 MiB` during-phase RAM, `>= 4` CPUs, AC `Online` for Phases 1–2, `<= 600 ms` first sample, `<= 400 ms` warm max, `<= 250 ms` warm p95, `<= 500 ms` dual-sampler max, 10/10 Phase 3 checks (13 launches, 6 pre-launch rejections), `0` overlaps, `0` operational failures, `0` unresolved containers, `60s` per-phase / `180s` total watchdogs, `5s` immutable cleanup cutoff, no automatic retry, no Stage C execution, and no R2 consumption ledger.

> **Not yet authorized:** Independent review of this Stage B V8 packet and separate explicit owner authorization (activating `calibration/region-lab/approval.timing-feasibility-r2-stage-b-v8.json`) are required before compiling Helper V2 + Broker V5 or executing native Phases 1–3 (`S8-M2`).

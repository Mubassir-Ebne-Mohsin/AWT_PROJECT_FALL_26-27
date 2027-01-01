# Region Lab Confirmatory — Stage 2B Windows OS Qualification (R1.3.5)

**Date:** 2026-12-29  
**Verdict:** `PASS_STAGE2B_WINDOWS_OS_QUALIFIED_DISPOSABLE`  
**`liveOsEnforcement`:** `VERIFIED_IN_DISPOSABLE_QUALIFICATION`  
**Frozen candidate:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/` (unchanged; `verification.json` `1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681`)  
**Frozen P12 status:** `INACTIVE` (`a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c`, `37/37` pins, `6/6` inactive templates, `attemptsAuthorized: 0`, `runs/` absent)  
**Deployment status:** `deployedToNativeDir: false` — zero binaries copied to `calibration/region-lab/native/`

## 1. Passing Qualification Evidence (Attempt #3 — Owner-Authorized)

Audit directory: `docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/`  
Verification manifest: `verification.json` (`2213ed9939718183281f507c28604add1862bf957e9a466dba4733638141a8d6`)

### 1.1 Win32CollectionPinHelper (`P-Q1..P-Q10`)

- **Verdict:** `PASS_STAGE2B_PIN_HELPER_QUALIFIED` (`10/10` real OS cases PASS, `0` failed, `1,710.2 ms`)
- **Result file:** `pin-helper-qual-result.json` (`0c11bc684ca975fd77b4ab170ebb7cfa32846058e4a620c6b8a289097813d962`)
- **Compiler:** `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (`eca02e6b...`), `/nologo /noconfig /nostdlib+ /target:exe /platform:x64 /optimize+ /checked+ /warn:4 /warnaserror+`, `mscorlib.dll` + `System.dll` only (`83.7 ms`, exit `0`, `0` warnings)
- **Built artifact (disposable temp only):** `C:\Users\mubas\AppData\Local\Temp\sf-s2b-a3-pin-build-cf4b0de78ae878db\Win32CollectionPinHelper.exe` (`16,384 B`, SHA-256 `c20fc0cbba33af73765d9ac60956215504cdf5463e617fd87e239f12a3b71065`)
- **Host monitor:** `duringGateOk: true` (`4` samples at `500 ms`, `minFreeMiB: 3,305.1 MiB >= 1,536 MiB`, `maxGapMsObserved: 507.1 ms <= 1,000 ms`, AC `Online`)
- **Cases passed on real Windows NTFS:** `P-Q1` (`CreateFileW(GENERIC_READ, FILE_SHARE_READ)`, paired Node `fd` `(dev, ino, size)` match, `DuplicateHandle` `hParentPin > 0`), `P-Q2`/`P-Q3`/`P-Q4` (real `EBUSY` sharing violations on unlink/rename/open with `0o444` cleared), `P-Q5` (`InvalidOperationException:REPARSE_POINT_FORBIDDEN`, `NEVER_DUPLICATED_VERIFIED_CLEAN`), `P-Q6` (dual-handle release, helper exit `0`, post-release write/unlink OK), `P-Q7` (Phase 1A helper kill preserves raw stdout, keeps `EBUSY`, `manualAuditRequired: true`, `cleanupOutcome: 'PIN_RELEASE_FAILED'` matching frozen R1.3.5), `P-Q8` (post-deletion uncertain unlink error reports `rawDeleted: null` and retains `storage-reservations/`), `P-Q9` (Phase 3 release failure not swallowed), `P-Q10` (real OS `EBUSY` survives helper death via `hParentPin`; both kill timings converge on `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED`).

### 1.2 V6WatchdogBroker (`W-Q1..W-Q25`)

- **Verdict:** `PASS_STAGE2B_V6_BROKER_QUALIFIED` (`25/25` PASS — `11/11` live OS + `14/14` Stage 2A R1.3.5 synthetic fault suite, `95,048.3 ms`)
- **Result file:** `v6-broker-qual-result.json` (`1f623a32c5e1e7a060bc4823f46be8cfb37844c613e8b2d804e1b4ab4bcfa1f2`)
- **Compiler:** strict `csc.exe` flags above (`76.7 ms`, exit `0`, `0` warnings)
- **Built artifact (disposable temp only):** `C:\Users\mubas\AppData\Local\Temp\sf-s2b-a3-broker-build-38334c91991b683d\V6WatchdogBroker.exe` (`21,504 B`, SHA-256 `97336b22d7e5fd7942c72acd51b5e9640daf7c627e8f7781e55fce818b3bfa0c`)
- **External qualified V6 DLL:** `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (unchanged)
- **Host monitor:** `duringGateOk: true` (`186` samples at `500 ms`, `minFreeMiB: 3,334.7 MiB >= 1,536 MiB`, `maxGapMsObserved: 580.8 ms <= 1,000 ms`, AC `Online`)
- **Live OS cases (`11/11`):** `W-Q1` (clean bounded exit, `ownedDirExistsAfter: false`, `0` kills), `W-Q2` (real hung worker killed at `45,213.8 ms` `ENGINE_WALL_EXCEEDED`, `workerDead: true`, `tempRemoved: true`, `brokerTerminationVerified: true`), `W-Q3` (root + surviving grandchild killed at `45,214.1 ms`, `active: 0`, `pids: []`, `tempRemoved: true`, `brokerTerminationVerified: true`), `W-Q4` (`ActiveProcessLimit=2` blocked 3rd concurrent process), `W-Q5` (`2,097,153 B` rejected with `FRAME_OVERSIZE`, `frame: null`), `W-Q6` (broker SIGKILL triggered kernel `KILL_ON_JOB_CLOSE`), `W-Q7` (`PeakJobCommitBytes: 36.62 MiB <= 192 MiB`), `W-Q8` (pre-launch `BINDING_UNVERIFIED` / post-cleanup `FINAL_BINDING_FAILED` on disposable copy), `W-Q10` (`C1..C5` order), `W-Q14` (all 5 V6 limits + DLL SHA-256 verified before `resume()`), `W-Q25` (`0` kills on clean confirmed exit).
- **Synthetic fault-injection cases (`14/14`):** `W-Q9, W-Q11..W-Q13, W-Q15..W-Q24` cross-referenced to verified Stage 2A R1.3.5 `stage2a-24` (`24/24 PASS`, `64/64 BEHAVIORAL` mutations, `verification.json` `1eb746bf...`).

## 2. Prior Attempts (Preserved Untouched — Zero R1.3.5 Source Defects)

Both prior attempts remain archived intact with `automaticRetry: false`:
- **Attempt #1** (`docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5/`): Both `.cs` files compiled cleanly on the first run (`Win32CollectionPinHelper.exe` `3591aa51...`, `V6WatchdogBroker.exe` `7e813168...`). Pin Helper passed `9/10` (`P-Q5` regex checked `err.message` instead of raw helper reply; blocking `execFileSync` in `runChildMode` caused `maxGapMs: 1,449.8 ms`). V6 Broker was interrupted mid-`W-Q2` (PID `19988` confirmed `DEAD:ESRCH` via `KILL_ON_JOB_CLOSE`).
- **Attempt #2** (`docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt2/`): Pin Helper passed `P-Q1..P-Q6`, while `P-Q7..P-Q10` timed out at `5,000 ms` because `Atomics.waitAsync` lacked a ref'd `keepAlive` timer in `pin-sync-worker.mjs`. V6 Broker passed `22/25` (`duringGateOk: true`, `maxGapMs: 578.7 ms`); `W-Q2`, `W-Q3`, `W-Q5` executed cleanly on OS but `live-broker-transport.mjs` reported `brokerTerminationVerified: false` because `isBrokerAlive()` only checked an async `!exited` flag and `killBroker()` did not wait for kernel exit.
- **Attempt #3** fixed only those two harness transport wrappers (`keepAlive` + `worker.on('exit')` in pin transport; kernel `isProcessAlive` + sync `waitForPidExitSync` in broker transport), producing `10/10` + `25/25` with zero changes to frozen R1.3.5.

## 3. Preservation & Hard Limits Verified

- Frozen Stage 2A R1.3..R1.3.5 `verification.json`, R1.3.5 `V6WatchdogBroker.cs` & `Win32CollectionPinHelper.cs`, Design R10 (`d84e6ad1...`), `OwnedHostTreeV6.cs` (`18a5d437...`), external V6 DLL (`dc936f93...`), `service-variability-r2/binding.mjs` (`155/155` files), `followup-exec-r1` (`912` records, `empirical-analysis.json`, slot-3 absent), and confirmatory `verify-design.mjs` (`27/27` checks, `45/45` invalid designs rejected) all verified intact.
- Frozen P12 remains untouched and inactive (`37/37` pins, `6/6` inactive templates, `attemptsAuthorized: 0`, `runs/` absent).
- No physical execution, no release/production promotion, no commit or push.

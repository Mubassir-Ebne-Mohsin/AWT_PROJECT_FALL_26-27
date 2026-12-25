# Region Lab calibration pilot — inactive `screen2` packet review (R3-v2 runtime adapter)

2026-12-25. Status: **RUNTIME ADAPTER IMPLEMENTED & OFFLINE-VERIFIED / INACTIVE `screen2` PACKET / REMAINING `node.exe` OS-CONTAINMENT DECISION REQUIRED**.

Preserves frozen `screen1` (`rl-sv-p1-r3-eng-screen1`, `7485da1e...`), R1 (`33/36`), R2 (`46/46`), Stage 8/9, legacy code/tests, and `STRESSFORGE_UPGRADE_ANALYSIS.md` byte-for-byte untouched. Zero native builds/loads, zero physical processes, zero receipt activations, zero launcher executions, zero `.env`/live calls, zero commits or pushes.

---

## 1. Packet Identity & Inactive Receipt

| Field | Value |
|---|---|
| Packet ID | `rl-sv-p1-r3-eng-screen2` |
| Supersedes | `rl-sv-p1-r3-eng-screen1` (`7485da1ea82eeda7325f7bd254b7f2d32450340ae28c2e2877265283f6367e66`) |
| Packet path | `docs/audit/region-lab-service-variability-r3-eng-v2/packet.json` |
| Packet SHA-256 | `35aa5f3f20d97e4ed0b424396df0dacaceef831eb717089d6d4955d2d4708102` |
| Receipt path | `docs/audit/region-lab-service-variability-r3-eng-v2/approval.engineering.json` |
| Inactive receipt SHA-256 | `d9961c4db6678b540db88c3e9b780da453d69083b18a873d3e65a67e8f69b1e7` |
| Receipt state | **`authorized: false`, `physicalExecutionAuthorized: false`, `attemptsAuthorized: 0`** |
| Baseline hash | `59b56cf3748406bf3398fe7f0baf92f0af594debb505c68ac7203cf50561423f` (`190` protected files + `2` frozen `.exe` + `2` frozen `.cs`) |
| Source pins | `18` files, digest `6d441597f7976d2b8d9ecd145d0d057f7037071f11730d412dd5348b99c31f44` |
| Rules digest | `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` (**27/27 equal to R1/R2**) |
| Launcher | `docs/audit/region-lab-service-variability-r3-eng-v2/Run-EngineeringQualification-v2.ps1` (AST parsed only; **not executed**) |
| Attempt ledger / `runs/` | **Absent** (`attemptExists: false`, `runsExists: false`) |

---

## 2. Implemented Runtime Adapter (`calibration/region-lab/pilots/service-variability-r3-eng-v2/`)

- **`broker-v5-adapter.mjs`:** Concrete injectable client speaking the exact frozen Broker v5 RPC wire protocol (`timing-r2-win32-job-broker-v5.cs:898-928`: `protocolVersion === 6`, `brokerVersion === 5`, `--mode=power-status-v2`, `--helper-sha256=78a85817...`, 4096-byte control cap, `hello` → `set-cleanup-cutoff` → `launch` → `resume` → `verify` → `shutdown`, `Online`/`Offline`/`Unknown` stdout parsing, `remainingProcessImages` / `win32Error` telemetry).
- **`worker-protocol.mjs`:** Concrete stdio JSON-lines protocol (`<= 4096 B` control lines, `<= 2048 B` row lines) driving monotonic `hrtime.bigint()` startup handshake (`rttNs <= 50_000_000`, `clockOffsetNs`), streaming row validation, duplicate/missing root detection, `WORKER_CRASH` / `CASE_STALL_TIMEOUT` / `HANDSHAKE_TIMEOUT`, and shutdown + cleanup proof.
- **`monitor-sampler.mjs`:** Concrete injectable `500 ms` phased monitor sampler (`prelaunch` → `handshake` → `running` → `persisting` → `cleanup` → `complete`) enforcing `monitorMaxGapMs = 1000`, `2048/1536 MiB` RAM floors, `descendants <= 1`, and slow-I/O persistence coverage.
- **`runtime-adapter.mjs`:** Wires Broker v5 + worker protocol + `500 ms` phased monitor + persistence directly into unchanged `service-variability-r3-eng/driver.mjs` and verifies cleanly through unchanged `verifier.mjs` (`verifyEngineeringBundle`).

---

## 3. Offline Verification Summary

| Check | Result |
|---|---|
| R3-v2 module syntax (`node --check`) | **5/5 PASS** + `packet-builder.mjs` PASS |
| PowerShell launcher AST (`ParseFile`) | **0 errors** (`357` tokens; **not executed**) |
| R3-v2 `run1.tap` (retained initial failure) | `18/19` (fake `sampleHost` in test did not advance clock between consecutive phases; fixed in `v2.test.mjs` only) |
| R3-v2 `run2.tap` (final suite) | **19/19 PASS** (exit 0, `1.1 s`) |
| Baseline-gated deliberate faults (`V2_F01`–`V2_F12`) | **12/12 detected** in disposable in-memory module copies |
| Protected baseline & frozen Win32 helpers | **190/190 files + 2/2 `.exe` + 2/2 `.cs` verified unchanged** |
| Packet cross-check (`verifyPacketStructure`) | **PASS** (`18` source pins, `4` cases, `142 s`) |
| Inactive receipt fail-closed (`verifyPacketAndReceipt`) | **REJECTED: `RECEIPT_NOT_AUTHORIZED`** |
| `STRESSFORGE_UPGRADE_ANALYSIS.md` | **Untouched** |

---

## 4. Remaining Material Blocker (Reported Honestly)

Inspecting `calibration/region-lab/native/timing-r2-win32-job-broker-v5.cs:602-608` confirmed a real constraint of the frozen binary:
- **`timing-r2-win32-job-broker-v5.exe` (`4f472660...`) strictly supports ONLY `--mode=power-status-v2` and `--mode=controlled-self-test-v2`.** It does **not** launch arbitrary `node.exe` workers.
- Therefore:
  - **OS-enforced Win32 Job Object containment** covers the pinned `power-status-v2.exe` AC-power helper.
  - **The `node.exe` fixture worker** does **not** yet have OS-level Job Object containment through Broker v5 (`nodeWorkerOsJobContainmentBound: false`); it relies on Node V8 `--max-old-space-size=192` + parent PID/descendant tracking.
  - `Run-EngineeringQualification-v2.ps1 -Execute` intentionally fails closed (`NODE_WORKER_OS_CONTAINMENT_DECISION_REQUIRED_BEFORE_PHYSICAL_EXECUTION`) until you choose how to resolve that boundary.

---

## 5. Exact Next Owner Decision

Choose one option before authorizing any physical execution:
1. **Option A (Strongest containment — recommended):** Authorize a small source-only task wrapping the `node.exe` worker inside the existing frozen Win32 Job host (`calibration/region-lab/native/inv03-owned-host-tree-v5.dll`, already compiled & proven in `W13-R8`) with fake-host offline tests and a refreshed inactive `screen3` packet.
2. **Option B (Explicitly accept Broker v5 power-helper scope only):** Explicitly approve wiring the real Node stdio launcher for `fixture-worker.mjs` with parent PID/descendant monitoring (accepting no Win32 Job Object around `node.exe`), then authorize a single physical `screen3` attempt.

*(No physical execution authorization is requested for `rl-sv-p1-r3-eng-screen2` until that containment boundary is decided.)*

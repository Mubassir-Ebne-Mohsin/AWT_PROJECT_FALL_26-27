# Region Lab calibration pilot — inactive engineering packet review R3

2026-12-25. Status: **SOURCE-ONLY VERIFIED / INACTIVE PACKET / NOT YET EXECUTION-READY**.

This packet prepares the bounded 4-case engineering qualification screen (`RL-SV-P1-R3-ENG-1`) and completes the 9-link semantic evidence-binding verifier. **It has NOT been activated, executed, or wired to a live physical Win32 Job/worker runtime adapter.** No physical measurements, services, containers, browsers, native builds, AI calls, or commits occurred.

---

## 1. Packet Identity & Receipt State

| Field | Value |
|---|---|
| Packet ID | `rl-sv-p1-r3-eng-screen1` |
| Packet path | `docs/audit/region-lab-service-variability-r3-eng/packet.json` |
| Packet SHA-256 | `7485da1ea82eeda7325f7bd254b7f2d32450340ae28c2e2877265283f6367e66` |
| Receipt path | `docs/audit/region-lab-service-variability-r3-eng/approval.engineering.json` |
| Inactive receipt SHA-256 | `5209a8b11f9b85eed53708c9d0801381d42bfe23a1acbbbe2b8906b6eaac4035` |
| Receipt state | **`authorized: false`, `physicalExecutionAuthorized: false`, `attemptsAuthorized: 0`** |
| Baseline hash | `7c9d8399bcf7a49f4d4743de31fe2c4b263add127294acca7cfee866eed1f7d9` (`172` protected files + `2` frozen prebuilt Win32 helpers) |
| Source pins | `13` files, digest `6f00a85e42314a38bda35cc20ff6a7ae3cc3ed897ea88ba82456eb4e5ba397a8` |
| Rules digest | `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` (**27/27 equal to R1/R2**) |
| Launcher | `docs/audit/region-lab-service-variability-r3-eng/Run-EngineeringQualification.ps1` (AST parsed only; **not executed**) |
| Verifier | `calibration/region-lab/pilots/service-variability-r3-eng/verifier.mjs` (`9` semantic links) |
| Attempt ledger / `runs/` | **Absent** (`attemptExists: false`, `runsExists: false`) |

---

## 2. Offline Verification Results

| Check | Result |
|---|---|
| Untouched R2 baseline suite (`pilot.test.mjs`) | **46/46 PASS** (exit 0, `60.5 s`) |
| R3 module syntax (`node --check`) | **7/7 PASS** + `packet-builder.mjs` PASS |
| PowerShell launcher AST parse (`ParseFile`) | **0 errors** (`337` tokens; launcher **not executed**) |
| R3 `run1.tap` (retained initial failure log) | `25/30` (5 test-fixture issues: Zod `too_big` regex, target `<= 200 ms` stub-timeout trace, idempotent fake ledger for `R3_F11`, mutable clone for `R3_F13`) |
| R3 `run2.tap` (final offline suite) | **30/30 PASS** (exit 0, `75.1 s`) |
| Baseline-gated deliberate faults (`R3_F01`–`R3_F16`) | **16/16 detected** in disposable in-memory module copies |
| Protected baseline & frozen Win32 helpers | **172/172 files + 2/2 `.exe` helpers verified unchanged** |
| Inactive packet cross-check (`verifyPacketStructure`) | **PASS** (`13` source pins, `4` cases, `142 s` total planned windows) |
| Inactive receipt fail-closed (`verifyPacketAndReceipt`) | **REJECTED: `RECEIPT_NOT_AUTHORIZED`** |
| `STRESSFORGE_UPGRADE_ANALYSIS.md` | **Untouched** |

All R1 (`33/36` checkpoint) and R2 (`46/46` checkpoint) sources, docs, and audit logs remain unmodified and hash-pinned inside `baseline.json`.

---

## 3. Remaining Material Blockers Before Execution

Do **not** treat this packet as execution-ready yet:
1. **`physicalRuntimeAdapterBound: false`:** `Run-EngineeringQualification.ps1` and `driver.mjs` intentionally stop before spawning any physical process (`PHYSICAL_RUNTIME_ADAPTER_NOT_WIRED_FOR_INACTIVE_PACKET`). The concrete Win32 runtime adapter connecting:
   - `calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe` (Job Object containment + process-tree verification)
   - `calibration/region-lab/native/timing-r2-win32-power-status-v2.exe` (AC power check)
   - Live `fixture-worker.mjs` stdio JSON-lines loop + real `process.hrtime.bigint()` handshake
   - Live `500 ms` monitor sampler covering `prelaunch` → `handshake` → `running` → `persisting` → `cleanup` → `complete`
   must be implemented, offline-tested with fake transports, and pinned in a refreshed packet before `-Execute` can be authorized.
2. **Physical timing, memory, and overhead remain unmeasured:** Real Windows timer resolution, GC/persistence jitter, and actual Job Object overhead have not been measured.
3. **Full 20-cell numerical campaign remains unscheduled:** This screen qualifies instrumentation only; numerical acceptance and `productionCalibrated` remain `false`.

---

## 4. Saved-Evidence Verification Procedure

Once a future separately authorized run completes, verify saved artifacts read-only (zero live execution):
- Engineering bundle: call `verifyEngineeringBundle(bundle, { expectedMode: 'PHYSICAL' })` in `calibration/region-lab/pilots/service-variability-r3-eng/verifier.mjs`.
- Future 18-cell campaign bundle: call `verifyCampaignBundle(bundle, { expectedProvenance: 'PHYSICAL' })` in the same verifier.
- Confirm `engineeringValid`, `numericalAccepted`, `releaseAccepted`, and `productionCalibrated: false` remain strictly separate.

---

## 5. Exact Next Owner Action

Because `physicalRuntimeAdapterBound` is still `false`, **do not activate `approval.engineering.json` yet.** The next bounded source-only task is:

> Prepare and offline-verify the concrete physical runtime adapter (Win32 Job broker v5 + power-status v2 + `fixture-worker.mjs` stdio JSON-lines entry + live 500 ms phased monitor sampler), wire it into a new inactive packet revision (`rl-sv-p1-r3-eng-screen2`), and re-run full review before authorizing physical execution.

*(No execution authorization statement is requested for `rl-sv-p1-r3-eng-screen1` because its runtime adapter is intentionally unbound.)*

# Stage 9 INV-03 V7 Inactive Executable Proposal (2026-12-15)

**Status:** `INACTIVE_QUALIFIED_EXECUTABLE_PROPOSAL_AWAITING_EXECUTION_AUTHORIZATION`
**Author:** Antigravity (solo; source-only)

> [!IMPORTANT]
> - `executionAuthorized: false` · `executedOnTargetHardware: false` · `productionCalibrated: false`
> - `approval.active.json` is **ABSENT**; `approval.inactive.json` authorizes **`0` attempts**.
> - Reuses the exact same already-frozen and 8/8-qualified native binary `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` (`5c7402ea...`) with **zero native rebuild**.
> - Preserves V6 (`0311c0b0...`), consumed failed V6 `run1` (`1165e1b6...`), V5 (`6458987d...`), V4 (`b19c7509...`), and all 4 frozen baselines (Stage 8, V20, V23, `INV-02`) untouched.
> - **Zero backend/web/E2E source edits** (`region-lab-s9-m6.e2e-spec.ts` unchanged; V7 uses its own isolated audit directory `docs/audit/s9-m6-inv03-v7-20261215/`).

## 1. Change from V6 to V7

1. **Fresh additive packet directory:** `docs/audit/s9-m6-inv03-v7-20261215/` (`format: S9_M6_BACKEND_CONTAINMENT_PROTOCOL_V7`), cleanly separated from preserved consumed V6 `run1`.
2. **Pre-consumption Docker Desktop Linux engine pipe guard (`Run-M6BackendAndContainment.ps1:22`):** Read-only Win32 named-pipe check `[IO.Directory]::GetFiles('\\.\pipe\') -notcontains '\\.\pipe\dockerDesktopLinuxEngine'` runs strictly **after** `if(-not $Execute)` and **before** `--consume`, preventing a stopped Docker Desktop daemon from consuming an authorized attempt without spawning any child process or touching Docker.

## 2. Exact V7 Identities & Offline Verification

| Artifact | Path | SHA-256 |
| --- | --- | --- |
| **V7 Protocol** | `docs/audit/s9-m6-inv03-v7-20261215/m6-containment-protocol.proposed.json` (`472` pins, `4` baselines) | `2d057c77b2c8f93b8915f20b80364613eece40965a8730162bc364fac67ccdb0` |
| Inactive Receipt | `docs/audit/s9-m6-inv03-v7-20261215/approval.inactive.json` (`attemptsAuthorized: 0`) | `7c7e43cf5d8df8dbb64d82c47f98754062b5e60fc371ec7e9f5606e28c0d33c1` |
| Frozen Qualified DLL | `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` (`8/8` qualification PASS `b099d7bb...`) | `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20` |

- `verify-m6-protocol.mjs --prepare` & `--verify-only`: **PASS** (`472/472` pins, `4/4` baselines, `nativeFrozen: true`, `nativeQualified: true`, `executionAuthorized: false`).
- `readiness.test.mjs`: **27 / 27 PASS** (`21` unsafe protocol mutations rejected + pre-consumption Docker Linux pipe check order verified + `approval.active.json`/attempt/run absent).
- `regressions.test.cjs`: **7 / 7 PASS** (`56` fake-native PS5 checks + `6/6` faults `R6`, `R7-root-only`, `R7-register`, `R7-proof`, `V5-F1`, `V5-F2`).
- `faults-off03.mjs`: **11 / 11 VM containment faults detected** (`sourceFilesNeverMutated: true`, `physicalRun: false`).
- Default review-only launcher: **PASS** (`exit 0`, zero Docker/host queries).
- Missing receipt `--check-approval`: **FAILS CLOSED** (`exit 1`, `ENOENT`).

## 3. Next Step

1. Start **Docker Desktop** and confirm Linux container mode is active (`docker info --format "{{.OSType}}"` -> `linux`).
2. Provide separate exact owner execution authorization to activate `docs/audit/s9-m6-inv03-v7-20261215/approval.active.json` for packet `2d057c77b2c8f93b8915f20b80364613eece40965a8730162bc364fac67ccdb0`, then execute V7 once standalone.

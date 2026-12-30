# Stage 9 INV-03 V6 Receipt Activation Record (2026-12-13)

**Status:** `ACTIVE_RECEIPT_READY_ATTEMPT_UNUSED`
**Author:** Antigravity (solo; no subagents)

## Verified Activation Identities

| Item | Path / Value | SHA-256 |
| --- | --- | --- |
| V6 Protocol | `docs/audit/s9-m6-inv03-v6-20261213/m6-containment-protocol.proposed.json` (`472` pins, `4` baselines) | `0311c0b0b4c96cf992c1779b9ca2c071edfa9778f73981ceff2be45603f06c51` |
| Active Receipt | `docs/audit/s9-m6-inv03-v6-20261213/approval.active.json` (`attemptsAuthorized: 1`) | `63d5d85068697f9bb343c1ee8fbe68adcff6800f01ed917f247de616b6472211` |
| Inactive Receipt (preserved) | `docs/audit/s9-m6-inv03-v6-20261213/approval.inactive.json` (`attemptsAuthorized: 0`) | `412b1374563180341327bcb109f5396588b7fb6b90ecdb868864b448d841f5cc` |
| Frozen Qualified Native DLL | `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` (`8/8` qualification PASS) | `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20` |
| Activation Verification | `docs/audit/s9-m6-inv03-v6-20261213/activation-verification.json` | — |
| Target Run ID | `s9-m6-backend-containment-run1` | — |

## Pre-Execution Verification
- `--verify-only`: **PASS** (`472/472` pins, `4/4` baselines, `nativeFrozen: true`, `nativeQualified: true`).
- `--check-approval`: **PASS** (`activeReceiptVerified: true`, `attemptConsumed: false`).
- Default review-only launcher (`Run-M6BackendAndContainment.ps1` without `-Execute`): **PASS**.
- `invocation-consumed.json`: **ABSENT** (`0` attempts consumed).
- `s9-m6-backend-containment-run1/`: **ABSENT** (`0` runs executed).
- Zero Docker, PostgreSQL, Redis, Jest, native rebuild, commit, or push actions were executed during activation.

## Owner Standalone Execution Instructions
Ensure:
1. AC power is connected (`Online`) and free RAM is `>= 2,048 MiB` (close unused apps/browsers).
2. Docker Desktop is running in **Linux container mode** (`docker info --format "{{.OSType}}"` -> `linux`) and the pinned images (`postgres:16-alpine`, `redis:7-alpine`, `node:22-bookworm-slim` by exact digest) are pullable/present.
3. Ports `5562` and `6396` are free (owner ports `3000`/`5001` and owner containers `stressforge-dev-*`/`sf-qa-p1-*` are untouched).

Run once in Windows PowerShell 5.1 (no retry if it fails; preserve all artifacts):

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\s9-m6-inv03-v6-20261213\Run-M6BackendAndContainment.ps1' -Execute
```

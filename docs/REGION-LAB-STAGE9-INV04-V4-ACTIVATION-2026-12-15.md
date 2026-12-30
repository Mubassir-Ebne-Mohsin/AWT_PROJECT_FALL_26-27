# Stage 9 INV-04 V4 Receipt Activation Record (2026-12-15)

**Status:** `ACTIVE_RECEIPT_READY_ATTEMPT_UNUSED`
**Author:** Antigravity (solo; no subagents)

## Verified Activation Identities

| Item | Path / Value | SHA-256 |
| --- | --- | --- |
| INV-04 V4 Packet | `docs/audit/s9-m7-inv04-v4-20261215/release-packet.proposed.json` (`1,231` source pins, `14` control pins) | `eccb82559fd0c54a7c5c49215666f17173285b3e30d9a8cc35c3ec35dcffcd6e` |
| Active Receipt | `docs/audit/s9-m7-inv04-v4-20261215/approval.active.json` (`attemptsAuthorized: 1`) | `229b4f7357e9123b9db52674f670e483fab8e4e505201ac865da4f5e79a1249c` |
| Inactive Receipt (preserved) | `docs/audit/s9-m7-inv04-v4-20261215/approval.inactive.json` (`attemptsAuthorized: 0`) | `263ea680cfbd69546a51c89b516a2a7d304e1bad3a97160741c8e3812e499914` |
| Frozen Qualified Native DLL | `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` | `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20` |
| Activation Verification | `docs/audit/s9-m7-inv04-v4-activation-20261215/activation-verification.json` | — |
| Target Run ID | `s9-m7-build-20261215-run1` (`buildOrder: ["api","web","proxy"]`, `18 min` work / `120 s` cleanup) | — |

## Pre-Execution Verification
- `registry.cjs --verify`: **PASS** (`eccb8255...`, `verified: true`).
- `registry.cjs --check-approval`: **PASS** (`activeReceiptVerified: true`, `attemptConsumed: false`).
- `Run-Release.ps1` review-only mode: **PASS**.
- `invocation-consumed.json`: **ABSENT** (`0` attempts consumed).
- `s9-m7-build-20261215-run1/`: **ABSENT**.
- `docs/audit/s9-m7-inv05-v4-20261215/approval.active.json`: **ABSENT** (`INV-05 V4` remains unbound/inactive).
- Zero host preflight, native loading, Docker, builds, commits, or pushes executed.

## Eligibility vs. Attempt Consumption
- **Attempt stays UNUSED** if any check fails *before* `Run-Release.ps1:24` (`--consume`): packet verification, active receipt check, AC `Online`, free RAM `>= 2,048 MiB`, logical CPUs `>= 4`, Docker Desktop Linux pipe (`\\.\pipe\dockerDesktopLinuxEngine`), or frozen DLL verification/load.
- **Attempt is CONSUMED** once `invocation-consumed.json` is written at `Run-Release.ps1:24`. Any failure after that point (mid-run RAM `< 2,048 MiB`, AC drop, 18-minute deadline, build error, or cleanup error) consumes the single attempt; preserve all evidence and do not retry.

## Standalone Windows PowerShell 5.1 Command (Owner-Executed Once)

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\deploy\stage9\Run-Release.ps1' -Packet 'docs\audit\s9-m7-inv04-v4-20261215\release-packet.proposed.json' -Execute
```

# Stage 9 `INV-05 V12` Owner-Authorized Receipt Activation (2026-12-15)

- **Scope:** Activated ONLY `docs/audit/s9-m7-inv05-v12-20261215/approval.active.json` for one standalone owner-executed `INV-05 V12` isolated release rehearsal (`s9-m7-rehearsal-20261215-run1`). Zero physical execution, zero attempt consumption, zero host preflight/native load/Docker/rehearsal/commit/push.
- **Stage 8:** `COMPLETE` (`1baef714...`, unchanged). **Stage 9:** `INCOMPLETE`. **`productionCalibrated: false`**.

## Verified Identities

| Artifact | Path / SHA-256 |
| --- | --- |
| Packet | `docs/audit/s9-m7-inv05-v12-20261215/release-packet.proposed.json` (`177035871e781d8f5dfae7faa7894e71206e4c087e67a3eb1254b8d694c8b6f5`) |
| Active receipt | `docs/audit/s9-m7-inv05-v12-20261215/approval.active.json` (`5b2039e702994b60898df8037c2613d04eaefa261412f5b86e5021db98cf3d42`, `attemptsAuthorized: 1`) |
| Preserved inactive receipt | `docs/audit/s9-m7-inv05-v12-20261215/approval.inactive.json` (`6d40afd9cf36ec11809f9a7bcbb4095cc1e16240e836a48c478c71e9f97ebb49`, `attemptsAuthorized: 0`) |
| Activation verification JSON | `docs/audit/s9-m7-inv05-v12-activation-20261215/activation-verification.json` (`9949be50d1160c97052d53a65ef1b295cf4c99bfd9f9201692eaba312bd790b5`) |
| `registry.cjs --verify` | PASS (`verified: true, physicalExecution: false`) |
| `registry.cjs --check-approval` | PASS (`activeReceiptVerified: true, attemptConsumed: false`) |
| `Run-Release.ps1` review-only | PASS (`verified: true, physicalExecution: false`) |
| Consumption / run state | `invocation-consumed.json` absent; `s9-m7-rehearsal-20261215-run1/` absent (`0` attempts consumed) |
| Exclusions preserved | `INV-05 V4` `approval.active.json` absent; `INV-04 V4–V6` & `INV-05 V5–V11` untouched |

## Standalone Windows PowerShell 5.1 Command (Owner Execution)

Close Antigravity/Codex to free RAM (`FreeMiB >= 2,048`, AC `Online`), confirm `docker info --format "{{.OSType}}"` returns `linux`, and run once:

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\deploy\stage9\Run-Release.ps1' -Packet 'docs\audit\s9-m7-inv05-v12-20261215\release-packet.proposed.json' -Execute
```

- Pre-consumption eligibility failures (RAM `< 2,048 MiB`, AC offline, Docker Linux engine stopped, port occupied) leave the single attempt **unused**.
- Any failure after `invocation-consumed.json` is written consumes the single attempt; preserve all output and do not retry.

# Stage 9 M7 — INV-05 V5 Receipt Activation (Attempt Unused — Owner Standalone Execution Pending)

**Date:** 2026-12-15  
**Scope:** Owner-authorized activation of ONLY `docs/audit/s9-m7-inv05-v5-20261215/approval.active.json` (zero host preflight, native loading, Docker, rehearsal, attempt consumption, commit, or push)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Exact Activated Authority

- **Packet:** `docs/audit/s9-m7-inv05-v5-20261215/release-packet.proposed.json`  
  **SHA-256:** `6fbe8350535e22059f80a1fc2f0809b437ff55f918ee003752f3f0b46b02a460`
- **Active Receipt:** `docs/audit/s9-m7-inv05-v5-20261215/approval.active.json`  
  **SHA-256:** `f4f46c47d60cda603742d140bfd132cd3c8aa85d790f88a05ac14556685ae0f7` (`status: ACTIVE`, `attemptsAuthorized: 1`)
- **Preserved Inactive Receipt:** `docs/audit/s9-m7-inv05-v5-20261215/approval.inactive.json`  
  **SHA-256:** `59bc3c6983a2606bdf6faa37d0885d8b14354b4df251ec85929ff0bd4a91ca4c` (`attemptsAuthorized: 0`)
- **Run ID:** `s9-m7-rehearsal-20261215-run1` (under `docs/audit/s9-m7-inv05-v5-20261215/`)
- **Bound `INV-04 V6` Immutable Images (`--no-build`):**
  - `api`: `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8`
  - `web`: `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d`
  - `proxy`: `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5`

## 2. Offline Verification Evidence

Saved to `docs/audit/s9-m7-inv05-v5-activation-20261215/activation-verification.json`:

- `registry.cjs --verify`: `PASS` (`verified: true`, `physicalExecution: false`)
- `registry.cjs --check-approval`: `PASS` (`activeReceiptVerified: true`, `attemptConsumed: false`)
- `Run-Release.ps1` review-only: `PASS` (`exit 0`, zero physical actions)
- `invocation-consumed.json`: **ABSENT** (`attemptsConsumed: 0`)
- `s9-m7-rehearsal-20261215-run1/`: **ABSENT**
- `INV-05 V4` (`08642be8...`): **UNTOUCHED & INACTIVE** (`approval.active.json` absent)

## 3. Owner Standalone Execution Command (Windows PowerShell 5.1)

Close Antigravity/Codex to free RAM, confirm Docker Desktop Linux engine is running, AC power is connected, `>= 2,048 MiB` RAM is free, and isolated ports `[5552, 6392, 5014, 15443, 15080, 5553]` are free, then run once:

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\deploy\stage9\Run-Release.ps1' -Packet 'docs\audit\s9-m7-inv05-v5-20261215\release-packet.proposed.json' -Execute
```

Do not retry on failure; preserve all output and return it for independent saved-evidence review.

# Region Lab Service-Variability Pilot — Inactive 20-Cell Campaign Packet Review (`RL-SV-P1-CAMPAIGN-2`)

**Status:** `INACTIVE_PREPARED` (source-only / offline verified; ZERO physical execution, ZERO DLL loading, ZERO receipt activation)

**Date:** 2026-12-25

## 1. Packet Identity & Fixes Over Consumed `r1`

Supersedes consumed `rl-sv-p1-campaign-r1` (`1c8e6b236a59f0a49cf1b57db06c68dbdfa9e0e81876363a924c90d94f5a767f`, `attempt.fit.json` `27a9eb02...`, `batch-fit-result.json` `57abd11d...`).

### Exact Fixes Applied
1. **`CELL_WALL_BUDGET_MS = 300000` (was `360000`):** Matches compiled `OwnedHostTreeV6.cs:257` `MaximumWorkMs = 300000` (`35 s` margin on `265,000 ms` `fit/*` cells; `~87 s` margin on `~213,000 ms` `heldout/*` cells).
2. **Strict `monitor.ndjson` schema fix:** Removed extra `phase` key from `Run-CalibrationCampaign-r2.ps1` `$monitorLines.Add(...)` calls so every line matches `service-variability-r2/contract.mjs` `monitorSchema = z.strictObject({ atMs, availableMiB, descendants })`.
3. **New offline `V6_CONTRACT_PARITY` test:** Directly parses `OwnedHostTreeV6.cs` constants, `packet.json`, `approval.campaign.json`, and `Run-CalibrationCampaign-r2.ps1` to verify timeout ceilings, Job limits, `node.exe` filename/hash, 4-entry `New-CaseEnv`, UTF-8 without BOM, and strict `monitorSchema` output.

| Field | Value |
| --- | --- |
| Packet ID | `rl-sv-p1-campaign-r2` |
| Campaign Version | `RL-SV-P1-CAMPAIGN-2` |
| Packet Path | `docs/audit/region-lab-service-variability-campaign-r2/packet.json` |
| `packetSha256` | `e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6` |
| Inactive Receipt Path | `docs/audit/region-lab-service-variability-campaign-r2/approval.campaign.json` |
| `inactiveReceiptSha256` | `a5e18ecc0a5130dc3c80a50263c68bcec60fce025492e3b5953a417d80883837` |
| `R2_RULES_SHA256` | `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` (all 27 R1/R2 rules unchanged) |
| Prerequisite `screen5` Packet / Result | `c182036b...` / `875d594d...` (`PASS`) |
| Qualified V6 DLL | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (`0x2308`, `256 MiB`, `ActiveProcessLimit=2`) |
| `node.exe` (`v24.14.1` x64) | `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f` |
| Frozen Power Helper | `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91` |
| `campaign-worker.mjs` | `2a4b8de94aefb4a07596eec3ac228efc9c842d357c84138fc33fcdc81766dfaa` |
| `campaign-evaluator.mjs` | `915da5a52aec8285ddec56b436c9b41bbc42eb06733a796562acd2775820782c` |
| `campaign-cli.mjs` | `5d597a15b32e015ff892bf518694e486ab8d4b9c2d275ad54420380c1966bc03` |
| `Run-CalibrationCampaign-r2.ps1` | `93dd915de81ffa04a1c55735f427ad80f1452d60a77e063e1d81b2b08e115fff` |
| Temp Working Directory Root | `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-campaign-r2-9c41a7e38b524d0fa6e1c3b72f89d014` (absent) |
| Protected Inventory | `b16a18017f82ce3d29f203dcadc18d254e29cc54c15f21b00d567800682a794c` (`224/224` verified) |

## 2. Resumable 4-Batch Schedule (~73 min total)

| Batch | Cells | Count | Est. Duration | Cell Timeout |
| --- | --- | --- | --- | --- |
| `fit` | `fit/C`, `fit/V` | 2 | ~9 min | `300000 ms` (`35 s` margin over `265 s`) |
| `heldout-1` | `heldout/C/0.20/1..3`, `heldout/C/0.50/1..3` | 6 | ~21 min | `300000 ms` (`~87 s` margin over `~213 s`) |
| `heldout-2` | `heldout/C/0.80/1..3`, `heldout/V/0.20/1..3` | 6 | ~21 min | `300000 ms` (`~87 s` margin over `~213 s`) |
| `heldout-3` | `heldout/V/0.50/1..3`, `heldout/V/0.80/1..3` | 6 | ~21 min | `300000 ms` (`~87 s` margin over `~213 s`) |

## 3. Offline Verification Summary

- **JS syntax checks (`node --check`):** 5/5 PASS.
- **PS5.1 AST parse (`Run-CalibrationCampaign-r2.ps1`):** `3339` tokens / `0` errors (never executed).
- **Offline test suite (`review.tap`):** **6/6 PASS** (`6.58 s`):
  - `BATCH_SCHEDULE` covers exact 20-cell `CELL_ORDER` across 4 batches.
  - UTF-8 BOM tolerance + `18 ms` hybrid spin kept simulated 16 ms coarse timer lag `< 2.0 ms`.
  - Full 20-cell offline dry-run passed (`108` predictions, `engineeringValid: true`, `numericalAccepted: true`, `releaseAccepted: false`, `productionCalibrated: false`).
  - CLI roundtrip (`--make-plan`, `--collect-cell`, `--freeze-fits`) passed with BOM-free JSON.
  - **8/8 deliberate faults (`C_F01`–`C_F08`)** rejected.
  - **`V6_CONTRACT_PARITY`** passed against real `OwnedHostTreeV6.cs` constants, `packet.json`, `approval.campaign.json`, `Run-CalibrationCampaign-r2.ps1` (4-entry env, UTF-8 no-BOM, strict `{ atMs, availableMiB, descendants }` monitor lines), and `monitorSchema`.
- **Preservation (`offline-verification.json`):** `224/224` protected files intact, `r1` packet/attempt/result intact, V5 & V6 intact, `v6CopiedToNative: false`, `authorized: false`, `attemptExists: false`, `runsExists: false`, `workingDirectoryExists: false`.

## 4. Separate Owner Authorization Statement (Choose Option A or B)

### Option A — Batch 1 (`fit` only, ~9 min) first (Recommended)

> I authorize activating `approval.campaign.json` for packet `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`) for **batch `fit` only** (`authorizedBatches: ["fit"]`, `attemptsAuthorized: 1`, `automaticRetry: false`) using the qualified V6 Win32 Job host (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`), frozen power helper (`78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`), and hybrid 18-ms monotonic wait under the unchanged 2048/1536-MiB RAM, 4-CPU, AC Online, 500/1000-ms monitor, 300000-ms cell / 30000-ms cleanup, and 64-MiB artifact gates. I understand failures after `attempt.fit.json` is created consume that batch attempt and `productionCalibrated` stays `false`.

### Option B — Full 4-batch campaign (`fit`, `heldout-1`, `heldout-2`, `heldout-3`, ~73 min total)

> I authorize activating `approval.campaign.json` for packet `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`) for **all 4 batches** (`authorizedBatches: ["fit", "heldout-1", "heldout-2", "heldout-3"]`, `attemptsAuthorized: 4`, one attempt per batch, `automaticRetry: false`) using the qualified V6 Win32 Job host (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`), frozen power helper (`78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`), and hybrid 18-ms monotonic wait under the unchanged 2048/1536-MiB RAM, 4-CPU, AC Online, 500/1000-ms monitor, 300000-ms cell / 30000-ms cleanup, and 64-MiB artifact gates. I understand failures after each `attempt.<batch>.json` is created consume that batch attempt, no V5 overwrite or native copy is permitted, and `productionCalibrated` stays `false`.

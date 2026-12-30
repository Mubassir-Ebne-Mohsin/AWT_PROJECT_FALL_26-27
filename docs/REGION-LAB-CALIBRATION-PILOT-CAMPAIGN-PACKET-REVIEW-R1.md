# Region Lab Service-Variability Pilot — Inactive 20-Cell Campaign Packet Review (`RL-SV-P1-CAMPAIGN-1`)

**Status:** `INACTIVE_PREPARED` (source-only / offline verified; ZERO physical execution, ZERO DLL loading, ZERO receipt activation)

**Date:** 2026-12-25

## 1. Packet Identity & Pinned Hashes

| Field | Value |
| --- | --- |
| Packet ID | `rl-sv-p1-campaign-r1` |
| Campaign Version | `RL-SV-P1-CAMPAIGN-1` |
| Base R2 Version | `RL-SV-P1-R2-OFFLINE-1` |
| Packet Path | `docs/audit/region-lab-service-variability-campaign-r1/packet.json` |
| `packetSha256` | `1c8e6b236a59f0a49cf1b57db06c68dbdfa9e0e81876363a924c90d94f5a767f` |
| Inactive Receipt Path | `docs/audit/region-lab-service-variability-campaign-r1/approval.campaign.json` |
| `inactiveReceiptSha256` | `9dac77c53c32525dbfb50bf3da59d4eb793c5a610fb36fe46d76c5f0a79d0096` |
| `R2_RULES_SHA256` | `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` (all 27 R1/R2 rules unchanged) |
| Prerequisite `screen5` Packet | `c182036bf7b18cbe0f3906824763ae68a9ace1e1e72adb75b9f9b838c3f0f9ac` (`PASS`) |
| Prerequisite `screen5` Result | `875d594d69c90dad079e132c65e8aa95015e654d7e0fed130f19cd6cb641d89d` |
| Qualified V6 DLL | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (`0x2308`, `256 MiB`, `ActiveProcessLimit=2`) |
| V6 Qualification Packet / Result | `78821455f3786ed9d38cfc70d68173c8de692de4aa9172dbcae198b0a5e17886` / `c50286fddae5f7470c821431e1bfa15dd1d152791f33143bcf0ee3cf3ce59311` |
| `node.exe` (`v24.14.1` x64) | `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f` |
| Frozen Power Helper | `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91` |
| `campaign-worker.mjs` | `3311dcca52a6305559c706529cb52cae3f8eacfe621d5335afc81a1f9e3c20f3` |
| `campaign-evaluator.mjs` | `80c8749c1c9ffd93fe207e2846c58c403bb0cb781a33cd897f41feb28daa37df` |
| `campaign-cli.mjs` | `5d597a15b32e015ff892bf518694e486ab8d4b9c2d275ad54420380c1966bc03` |
| `Run-CalibrationCampaign-r1.ps1` | `2ac60723a871176944bd6ccaeee70a84d8b6b5a56b2b8307599a848ada102268` |
| Temp Working Directory Root | `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-campaign-r1-f4b8e21c9d0347a6b2e5c8f10a7d392b` (absent at review) |
| Protected Inventory | `b16a18017f82ce3d29f203dcadc18d254e29cc54c15f21b00d567800682a794c` (224/224 verified) |

## 2. Resumable 4-Batch Execution Schedule (~73 min total)

To avoid running a monolithic 73-minute Windows PowerShell invocation on an 8 GiB laptop, the 20-cell `CELL_ORDER` is split into 4 bounded resumable batches. Each batch performs its own prelaunch RAM/CPU/AC gate, creates its own atomic single-attempt ledger (`attempt.<batch>.json`, zero automatic retry), runs inside qualified V6 Win32 Job objects, and cleans up its temp directory.

| Batch | Cells | Count | Est. Duration | Post-Batch Action |
| --- | --- | --- | --- | --- |
| `fit` | `fit/C`, `fit/V` | 2 | ~9 min | Verifies captures and freezes `fit-C.json` and `fit-V.json` via `fitPhysicalService()` |
| `heldout-1` | `heldout/C/0.20/1..3`, `heldout/C/0.50/1..3` | 6 | ~21 min | Requires frozen `fit-C.json` and `fit-V.json` + `-RunId` |
| `heldout-2` | `heldout/C/0.80/1..3`, `heldout/V/0.20/1..3` | 6 | ~21 min | Requires frozen `fit-C.json` and `fit-V.json` + `-RunId` |
| `heldout-3` | `heldout/V/0.50/1..3`, `heldout/V/0.80/1..3` | 6 | ~21 min | Evaluates all 20 cells & 108 M/D predictions (`3` seeds: `314159, 271828, 161803`) into `campaign-report.json` |

## 3. Unchanged Host, Timing, & Safety Contract

- **Prelaunch / during-run RAM:** `>= 2048 MiB` / `>= 1536 MiB`
- **Logical CPUs:** `>= 4`
- **AC Power:** `Online` via pinned `timing-r2-win32-power-status-v2.exe`
- **Monitoring:** `500 ms` target interval / `<= 1000 ms` max gap (`WaitForExit(400)` cadence, strictly increasing `atMs`, `descendants = max(0, ActiveProcesses - 1)`)
- **Handshake RTT:** `<= 50 ms` (bracketing ONLY `$tree.Resume()`)
- **Timing Strategy:** hybrid `setTimeout` + `18 ms` monotonic `hrtime.bigint()` wait (`DEFAULT_PHYSICAL_SPIN_WINDOW_MS = 18`), `timerP99Ms <= 5 ms`, `timerMaxMs <= 50 ms`
- **Budgets:** `360000 ms` cell wall timeout, `30000 ms` cleanup timeout, `64 MiB` total artifact cap
- **UTF-8 no-BOM:** `$utf8NoBom = New-Object System.Text.UTF8Encoding($false)` in PS5.1 + BOM-stripping `parseWorkerInputText` in worker
- **Zero auto-retry & separate statuses:** `automaticRetry: false`, `releaseAccepted: false`, `productionCalibrated: false` (even if all 20 cells and numerical criteria pass, no profile is auto-promoted).

## 4. Offline Verification Summary

- **JS syntax checks (`node --check`):** 5/5 PASS (`campaign-worker.mjs`, `campaign-evaluator.mjs`, `campaign-cli.mjs`, `campaign.test.mjs`, `packet-builder.mjs`).
- **PS5.1 AST parse (`Run-CalibrationCampaign-r1.ps1`):** `3367` tokens / `0` errors (NEVER executed).
- **Offline test suite (`review.tap`):** **5/5 PASS** (`6.35 s`; initial `run1.tap` 4/5 retained — test fixture omitted `type: 'capture'`, fixed in test only).
  - `BATCH_SCHEDULE` covers exact 20-cell `CELL_ORDER` across 4 resumable batches.
  - `campaign-worker.mjs` handles UTF-8 BOM and holds simulated 16 ms coarse timer lag `< 2.0 ms` using `18 ms` hybrid spin.
  - End-to-end 20-cell offline dry-run passes evaluation (`108` predictions, `engineeringValid: true`, `numericalAccepted: true`, `productionCalibrated: false`, `releaseAccepted: false`).
  - CLI `--make-plan`, `--collect-cell`, and `--freeze-fits` pass offline with BOM-free JSON.
  - **8/8 baseline-gated behavioral deliberate faults (`C_F01`–`C_F08`) rejected:** synthetic-as-physical, wrong V6 DLL/Job flags, surviving descendants, held-out cell passed to fit, app-only rate omitting stub mean, tampered `captureHash`/mutated row, generator lag (`> 5 ms`), and `productionCalibrated` immutability.
- **Preservation check (`offline-verification.json`):** `224/224` protected files intact, V5 DLL (`5c7402ea...`) & V6 DLL (`dc936f93...`) intact, `v6CopiedToNative: false`, `authorized: false`, `attemptExists: false`, `runsExists: false`, `workingDirectoryExists: false`.

## 5. Separate Owner Authorization Statement (Choose Option A or B)

To execute physically, reply with **one** of the exact statements below. Do **not** run any batch until its receipt is explicitly activated.

### Option A — Batch 1 (`fit` only, ~9 min) first (Recommended)

> I authorize activating `approval.campaign.json` for packet `rl-sv-p1-campaign-r1` (`1c8e6b236a59f0a49cf1b57db06c68dbdfa9e0e81876363a924c90d94f5a767f`) for **batch `fit` only** (`authorizedBatches: ["fit"]`, `attemptsAuthorized: 1`, `automaticRetry: false`) using the qualified V6 Win32 Job host (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`), frozen power helper (`78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`), and hybrid 18-ms monotonic wait under the unchanged 2048/1536-MiB RAM, 4-CPU, AC Online, 500/1000-ms monitor, 360000-ms cell / 30000-ms cleanup, and 64-MiB artifact gates. I understand failures after `attempt.fit.json` is created consume that batch attempt and `productionCalibrated` stays `false`.

### Option B — Full 4-batch campaign (`fit`, `heldout-1`, `heldout-2`, `heldout-3`, ~73 min total)

> I authorize activating `approval.campaign.json` for packet `rl-sv-p1-campaign-r1` (`1c8e6b236a59f0a49cf1b57db06c68dbdfa9e0e81876363a924c90d94f5a767f`) for **all 4 batches** (`authorizedBatches: ["fit", "heldout-1", "heldout-2", "heldout-3"]`, `attemptsAuthorized: 4`, one attempt per batch, `automaticRetry: false`) using the qualified V6 Win32 Job host (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`), frozen power helper (`78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`), and hybrid 18-ms monotonic wait under the unchanged 2048/1536-MiB RAM, 4-CPU, AC Online, 500/1000-ms monitor, 360000-ms cell / 30000-ms cleanup, and 64-MiB artifact gates. I understand failures after each `attempt.<batch>.json` is created consume that batch attempt, no V5 overwrite or native copy is permitted, and `productionCalibrated` stays `false`.

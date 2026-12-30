# Region Lab Calibration Campaign `r1` Batch `fit` Result — FAIL (Attempt Consumed)

**Date:** 2026-12-25  
**Status:** `FAIL` (`attemptConsumed: true`, `automaticRetry: false`, `releaseAccepted: false`, `productionCalibrated: false`)  
**Packet:** `rl-sv-p1-campaign-r1` (`1c8e6b236a59f0a49cf1b57db06c68dbdfa9e0e81876363a924c90d94f5a767f`)  
**Run ID:** `campaign-r1-20261225T084637Z`

## 1. Execution Summary

- Inactive receipt archived to `docs/audit/region-lab-service-variability-campaign-r1/approval.campaign.inactive.archive.json` (`9dac77c5...`).
- Activated `docs/audit/region-lab-service-variability-campaign-r1/approval.campaign.json` for batch `fit` only (`authorizedBatches: ["fit"]`, `attemptsAuthorized: 1`, `automaticRetry: false`).
- Initial sandboxed call hit Windows sandbox `Get-CimInstance` access denial pre-ledger (verified `attempt.fit.json`, temp dir, and `runs/` absent).
- Single authorized run outside sandbox executed in `326.414 ms` and failed closed cleanly with zero retries and zero child processes launched (`cells: []`).

| Metric | Value |
| --- | --- |
| `prelaunchAvailableMiB` | `2839.078` (`>= 2048` PASS) |
| `minDuringAvailableMiB` | `2839.078` (`>= 1536` PASS) |
| `logicalCpus` | `12` (`>= 4` PASS) |
| `acStatus` | `Online` (PASS) |
| `totalDurationMs` | `326.414` |
| `tempDirectoryRemoved` (`fit`) | `true` (`fitTempDirAbsent: true`; empty parent `tempRoot` remains) |
| `attempt.fit.json` SHA-256 | `27a9eb0230864635b679016d08dc86ed7d6347a1264d451339ce3c83532f6d28` |
| `batch-fit-result.json` SHA-256 | `57abd11d5f7a64d0c412caa20ea45385b067a83a61588596d143670f46d4f976` |

## 2. Exact Root Cause

```text
Exception calling "CreateSuspended" with "10" argument(s): "Invalid owned launch contract"
```

Read-only inspection of `calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs`:
- Line 257: `public const int MaximumWorkMs = 300000;` (5 minutes)
- Line 366: `if (workTimeoutMs < 1 || workTimeoutMs > MaximumWorkMs || ...)` throws `ArgumentException("Invalid owned launch contract")`

`campaign-evaluator.mjs` / `packet.json` set `CELL_WALL_BUDGET_MS = 360000` (6 minutes), exceeding the compiled V6 DLL's hard `MaximumWorkMs = 300000` ceiling by `60,000 ms`. Because the check fired synchronously inside `OwnedTree.CreateSuspended()`, no worker process started and no physical measurements were recorded.

Actual cell window durations fit comfortably inside V6's `300,000 ms` limit:
- `fit/C`, `fit/V`: `20,000 + 240,000 + 5,000 = 265,000 ms` (**35 s margin** under `300,000 ms`)
- `heldout/*`: `~20,000 + 188,000 + 5,000 = ~213,000 ms` (**~87 s margin** under `300,000 ms`)

## 3. Post-Run Preservation Check

- `packetShaMatch`: `true` (`1c8e6b236a59f0a49cf1b57db06c68dbdfa9e0e81876363a924c90d94f5a767f`)
- `protectedFilesVerified`: `224/224` (`protectedFilesFailed: []`)
- `v5DllIntact`: `true` (`5c7402ea...`)
- `v6DllIntact`: `true` (`dc936f93...`)
- `v6CopiedToNative`: `false`
- `fitTempDirAbsent`: `true` (note: empty parent folder `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-campaign-r1-f4b8e21c9d0347a6b2e5c8f10a7d392b` remains; left untouched)

## 4. Next Step (No Retry of `r1`)

Do **not** retry `rl-sv-p1-campaign-r1` (`1c8e6b23...`). On owner approval, prepare a fresh additive inactive `campaign-r2` packet (`rl-sv-p1-campaign-r2`) that:
1. Sets `CELL_WALL_BUDGET_MS = 300000` (matching `OwnedHostTreeV6.MaximumWorkMs = 300000`).
2. Adds an offline regression test asserting `cellWallTimeoutMs <= 300000` and `cleanupTimeoutMs <= 30000` (and verifying `fit/*` window `265,000 ms < 300,000 ms`).
3. Uses a fresh unique temp root and leaves `r1` evidence preserved untouched.
4. Requests fresh separate owner authorization before executing `r2` batch `fit`.

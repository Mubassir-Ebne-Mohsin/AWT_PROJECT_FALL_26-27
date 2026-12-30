# Region Lab Calibration Campaign `r2` Batch `heldout-2` Result — PASS (`14/20` Campaign Cells Complete)

**Date:** 2026-12-25  
**Status:** `PASS` (`attemptConsumed: true`, `automaticRetry: false`, `releaseAccepted: false`, `productionCalibrated: false`)  
**Packet:** `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`)  
**Run ID:** `campaign-r2-20261225T094536Z`  
**Total Duration:** `1,296,168.52 ms` (`21m 36s`)

*(Note: initial run hit pre-ledger `PRELAUNCH_RAM_BELOW_2048:1851.15` leaving attempt unused; cleared on retry after freeing host RAM.)*

## 1. Host, Containment, & Cleanup Summary

| Metric | Value | Gate |
| --- | --- | --- |
| `prelaunchAvailableMiB` | `2563.07` | `>= 2048` PASS |
| `minDuringAvailableMiB` | `2270.75` | `>= 1536` PASS |
| `logicalCpus` | `12` | `>= 4` PASS |
| `acStatus` | `Online` | `Online` PASS |
| `limitsFlags` | `0x2308` (`256 MiB`, `ActiveProcessLimit=2`) | exact match PASS |
| `peakJobCommitBytes` | `3,694,592–3,702,784` (`3.52–3.53 MiB`) | `<= 256 MiB` PASS |
| `activeAfter` / `pidsAfter` | `0` / `0` (all 6 cells) | `0` / `0` PASS |
| `tempDirectoryRemoved` (`heldout-2`) | `true` (`heldout2TempDirAbsent: true`) | PASS |
| `totalRunMiB` (`14/20` cells) | `34.918 MiB` (`29.082 MiB` left) | `<= 64 MiB` PASS |

## 2. Per-Cell Physical Metrics (`22,661/22,661` Successes, `failures: []`)

| Cell | Successes | Throughput (rps) | `p50` (ms) | `p95` (ms) | `timerP99` / `timerMax` (ms) | Handshake RTT (ms) | `maxMonitorGap` (ms) | `captureHash` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `heldout/C/0.80/1` | `6163/6163` | `32.608` | `55.777` | `188.336` | `1.022` / `9.572` | `1.737` | `608` | `8645429a...` |
| `heldout/C/0.80/2` | `5943/5943` | `31.444` | `52.046` | `171.584` | `1.132` / `7.642` | `0.079` | `594` | `491f0ffb...` |
| `heldout/C/0.80/3` | `6029/6029` | `31.899` | `54.710` | `181.182` | `1.105` / `10.629` | `0.076` | `601` | `d06b67fa...` |
| `heldout/V/0.20/1` | `1526/1526` | `8.032` | `24.071` | `75.065` | `1.743` / `6.894` | `0.079` | `599` | `2b837e0b...` |
| `heldout/V/0.20/2` | `1462/1462` | `7.695` | `23.457` | `71.649` | `1.578` / `7.071` | `0.057` | `602` | `78a395dd...` |
| `heldout/V/0.20/3` | `1538/1538` | `8.095` | `23.826` | `70.803` | `1.468` / `7.227` | `0.078` | `612` | `991556d9...` |

All 6 cells: `failed: 0`, `unresolved: 0`, `failures: []`, `exitCode: 0`.

## 3. Exact `heldout-3` Artifact Size Projection

- Current `totalRunMiB` (`14/20` cells): **`34.918 MiB`** (`29.082 MiB` remaining under `64 MiB` cap)
- Measured `V`-family bytes/root (`heldout/V/0.20/1..3`): **`866.7 bytes/root`** (mean `1665.7` roots at `ρ = 0.20`)
- Projected `heldout-3` (`3 × V/0.50` + `3 × V/0.80`): **`26.05 MiB`** → cumulative **`60.96 MiB`** (conservative upper bound: **`26.85 MiB`** → cumulative **`61.76 MiB`**)
- Expected headroom under `64.00 MiB`: **`~2.24–3.04 MiB`** (PASS; no packet modification needed, keep monitoring in mind).

## 4. Post-Run Preservation Check

- `packetShaMatch`: `true` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`)
- `protectedFilesVerified`: `224/224` (`protectedFilesFailed: []`)
- `r1` evidence intact: `r1PacketIntact: true`, `r1AttemptIntact: true`, `r1ResultIntact: true`
- `v5DllIntact`: `true`, `v6DllIntact`: `true`, `v6CopiedToNative`: `false`
- `heldout2TempDirAbsent`: `true`

## 5. Next Step — Separate Owner Authorization for Final Batch `heldout-3`

Batch `heldout-3` (`heldout/V/0.50/1..3`, `heldout/V/0.80/1..3`, **~21.5 min**) completes all **20/20** campaign cells and automatically runs the authoritative 108-prediction evaluation (`campaign-report.json`).

> I authorize updating `approval.campaign.json` for packet `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`) to execute the final **batch `heldout-3`** against run `campaign-r2-20261225T094536Z` (`authorizedBatches: ["fit", "heldout-1", "heldout-2", "heldout-3"]`, `attemptsAuthorized: 4`, one attempt per batch, `automaticRetry: false`) under all unchanged V6/RAM/CPU/AC/monitor/300000-ms/64-MiB gates. I understand failures after `attempt.heldout-3.json` is created consume that batch attempt, no V5 overwrite or native copy is permitted, and `productionCalibrated` stays `false`.

# Region Lab Calibration Campaign `r2` Batch `fit` Result — PASS (`fit-C` & `fit-V` Frozen)

**Date:** 2026-12-25  
**Status:** `PASS` (`attemptConsumed: true`, `automaticRetry: false`, `releaseAccepted: false`, `productionCalibrated: false`)  
**Packet:** `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`)  
**Run ID:** `campaign-r2-20261225T094536Z`  
**Total Duration:** `533,298.588 ms` (`8m 55s`)

## 1. Host, Containment, & Cleanup Summary

| Metric | Value | Gate |
| --- | --- | --- |
| `prelaunchAvailableMiB` | `2643.961` | `>= 2048` PASS |
| `minDuringAvailableMiB` | `2342.238` | `>= 1536` PASS |
| `logicalCpus` | `12` | `>= 4` PASS |
| `acStatus` | `Online` | `Online` PASS |
| `limitsFlags` | `0x2308` (`256 MiB`, `ActiveProcessLimit=2`) | exact match PASS |
| `peakJobCommitBytes` | `3,694,592` (`3.52 MiB`) | `<= 256 MiB` PASS |
| `activeAfter` / `pidsAfter` | `0` / `0` (both cells) | `0` / `0` PASS |
| `tempDirectoryRemoved` (`fit`) | `true` (`fitTempDirAbsent: true`) | PASS |
| `maxMonitorGapMs` | `611` (`fit/C`), `600` (`fit/V`) | `<= 1000` PASS |
| `monitorSamples` | `526` (`fit/C`), `527` (`fit/V`) | `<= 2000` PASS |

## 2. Physical Cell Metrics & Frozen Fits

### `fit/C` (`1172/1172` successes, `failures: []`, `exitCode: 0`, `266.19 s`)
- `captureHash`: `193301f71e2150b31fe5aaebaa2e29f0d816e4b298a17e878fe738c14e5ad8b5`
- `fitHash` (`fit-C.json`): `c04a6fe31c20231856a933483905f92fce4654bfb934653892b6a76fa1015ee1`
- App service: `meanMs: 20.151`, `sdMs: 0.644`, `cv: 0.0320`
- Stub service: `stubMeanMs: 5.043`, `stubSdMs: 0.193`, `stubCv: 0.0382`
- Total / observed hold: `totalMeanMs: 25.195` / `observedHoldMeanMs: 25.195`
- Latency & timer: `p50Ms: 25.039`, `p95Ms: 41.495`, `timerP99Ms: 1.230` (`<= 5`), `timerMaxMs: 7.379` (`<= 50`), `handshakeRttMs: 1.942` (`<= 50`)
- Derived held-out window (`heldoutDurationMs(fitC)`): `189,000 ms` (`~214 s` total per cell)

### `fit/V` (`1217/1217` successes, `failures: []`, `exitCode: 0`, `266.24 s`)
- `captureHash`: `c3a8aec5a670645110be078d67e00683f1923aeee13a7d6735e1994981148b5b`
- `fitHash` (`fit-V.json`): `0e546211b28a8ce545a39f0ad20f24cd182d9255e0a8556b8a1d95e4a91eec7f`
- App service: `meanMs: 20.236`, `sdMs: 14.658`, `cv: 0.7243`
- Stub service: `stubMeanMs: 5.043`, `stubSdMs: 0.230`, `stubCv: 0.0457`
- Total / observed hold: `totalMeanMs: 25.279` / `observedHoldMeanMs: 25.279`
- Latency & timer: `p50Ms: 23.035`, `p95Ms: 66.088`, `timerP99Ms: 1.431` (`<= 5`), `timerMaxMs: 9.096` (`<= 50`), `handshakeRttMs: 0.079` (`<= 50`)
- Derived held-out window (`heldoutDurationMs(fitV)`): `190,000 ms` (`~215 s` total per cell)

## 3. Post-Run Preservation Check

- `packetShaMatch`: `true` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`)
- `protectedFilesVerified`: `224/224` (`protectedFilesFailed: []`)
- `r1` evidence intact: `r1PacketIntact: true`, `r1AttemptIntact: true`, `r1ResultIntact: true`
- `v5DllIntact`: `true`, `v6DllIntact`: `true`, `v6CopiedToNative`: `false`
- `fitTempDirAbsent`: `true`

## 4. Next Step — Separate Owner Authorization for Held-Out Batches

Reply with **one** of the statements below to continue against frozen run **`campaign-r2-20261225T094536Z`** (`fit-C.json` `c04a6fe3...`, `fit-V.json` `0e546211...`):

### Option A — Batch `heldout-1` only (~21.5 min)
> I authorize updating `approval.campaign.json` for packet `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`) to execute **batch `heldout-1` only** against run `campaign-r2-20261225T094536Z` (`authorizedBatches: ["fit", "heldout-1"]`, `attemptsAuthorized: 2`, one attempt per batch, `automaticRetry: false`) under all unchanged V6/RAM/CPU/AC/monitor/300000-ms/64-MiB gates. I understand failures after `attempt.heldout-1.json` is created consume that batch attempt and `productionCalibrated` stays `false`.

### Option B — All 3 remaining held-out batches (`heldout-1`, `heldout-2`, `heldout-3`, ~64 min total)
> I authorize updating `approval.campaign.json` for packet `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`) to execute **batches `heldout-1`, `heldout-2`, and `heldout-3` sequentially** against run `campaign-r2-20261225T094536Z` (`authorizedBatches: ["fit", "heldout-1", "heldout-2", "heldout-3"]`, `attemptsAuthorized: 4`, one attempt per batch, `automaticRetry: false`) under all unchanged V6/RAM/CPU/AC/monitor/300000-ms/64-MiB gates. I understand failures after each `attempt.<batch>.json` is created consume that batch attempt, no V5 overwrite or native copy is permitted, and `productionCalibrated` stays `false`.

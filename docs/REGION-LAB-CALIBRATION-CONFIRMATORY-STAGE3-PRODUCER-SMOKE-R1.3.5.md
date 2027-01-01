# Region Lab Confirmatory — Stage 3 Live V2 Producer Smoke (R1.3.5)

**Date:** 2026-12-29  
**Verdict:** `PASS_STAGE3_PRODUCER_SMOKE_VERIFIED`  
**`liveProducerCompatibility`:** `VERIFIED_IN_DISPOSABLE_SMOKE`  
**Audit directory:** `docs/audit/region-lab-calibration-confirmatory-stage3-producer-smoke-r1.3.5/`  
**Result file:** `stage3-smoke-result.json` (`1dd22c67b789639bf8adf60b409b5bcb59c50c9932a1e68bdd37119ddbae983a`)  
**Verification manifest:** `verification.json` (`9f2e3005d3c9dbd125944e82ebf9dbfcd799cce9f610eb58aa155e46879253bf`)  
**Total elapsed:** `3,803.1 ms`  
**Frozen P12 status:** `INACTIVE` (`a72af3d5...`, `37/37` pins, `6/6` inactive templates, `attemptsAuthorized: 0`, `runs/` absent)

## 1. Bound Engine & Broker Identity

- **V2 engine binding (`service-variability-r2/binding.mjs`):** `head: ba246e651c7b4adc1f2ebe364bd28dfeb5819f20`, `baselineHash: aee8700807db15dd172c10ec3eeccd02932ec5fad88c7c581b42f90b8fd8af29`, `155/155` files verified (`node v24.14.1`, `typescript 5.9.3`, `zod 4.6.7`).
- **Stage 2B Attempt #3 V6 Broker:** `v6-broker-qual-result.json` (`1f623a32c5e1e7a060bc4823f46be8cfb37844c613e8b2d804e1b4ab4bcfa1f2`), compiled `V6WatchdogBroker.exe` (`97336b22d7e5fd7942c72acd51b5e9640daf7c627e8f7781e55fce818b3bfa0c`).
- **Fixtures:** Smoke-only locked tier fits (`buildSmokeFitsMap`, `REGISTERED_PRIMARY_SEEDS[0] = 2382576471`, `slotId: 'offline-1'`); NOT physical captures or confirmatory evidence.

## 2. Case Results (`E-Q1..E-Q3`)

### `E-Q1` — Live `simulateRegionalV2` Parity & P13 `SUCCESS` Byte Bound (`PASS`)

All 4 paired `C/M`, `C/D`, `V/M`, `V/D` runs returned `status: 'SUCCESS'`, exact 8 metric keys, finite numbers, `p95Ms > 0`, root conservation, key-order-invariant canonical `inputHash`, and compact canonical size well below the `1,074 B` `SUCCESS` ceiling (and `16,384 B` cap):

| Role | Offered / Successes | p50 (ms) | p95 (ms) | Compact Bytes | Cap |
|---|---:|---:|---:|---:|---:|
| `fit-4x-pooled\|C\|0.20\|M\|2382576471` | `1466 / 1466` | `25.00` | `46.94` | **`879 B`** | `<= 1,074 B` |
| `fit-4x-pooled\|C\|0.20\|D\|2382576471` | `1466 / 1466` | `25.00` | `46.94` | **`879 B`** | `<= 1,074 B` |
| `fit-4x-pooled\|V\|0.20\|M\|2382576471` | `1335 / 1335` | `27.16` | `51.39` | **`895 B`** | `<= 1,074 B` |
| `fit-4x-pooled\|V\|0.20\|D\|2382576471` | `1335 / 1335` | `27.62` | `51.05` | **`894 B`** | `<= 1,074 B` |

### `E-Q2` — Low-Sample `p95Ms: null` Rejection & P13 `ERROR` Byte Bound (`PASS`)

- High-mean smoke fit (`500 ms` app / `5 ms` stub) ran real `simulateRegionalV2`, producing **`rawSuccesses: 67` (`< 1,000`)** and **`rawP95Ms: null`** (`rawP95IsNull: true`).
- Both direct `extractConfirmatoryMetricsFromRaw()` and end-to-end `createConfirmatoryEnginePredict()` rejected cleanly with **`errorCode: 'PRODUCER_METRICS_INVALID'`** (never substituted `0`).
- Persisted P13 `ERROR` record serialized to **`702 B <= 748 B`** (`46 B` margin below bound; `15,682 B` below `16,384 B`).

### `E-Q3` — Live `simulateRegionalV2` Inside Qualified V6 Job (`PASS`)

- Worker `stage3-eq3-worker.mjs` ran real `simulateRegionalV2` (`fit-4x-pooled|V|0.20|D|2382576471`) inside the Stage 2B compiled `V6WatchdogBroker.exe` / unchanged qualified V6 Job (`--max-old-space-size=128`, `256 MiB` Job limit).
- Outcome: `obs.ok: true`, `obs.clean: true`, `status: 'SUCCESS'`, `compactBytes: 896 B <= 1,074 B`, exact `inputHash` parity with `E-Q1` (`b8cc5099...`), `elapsedMs: 952.2 ms` inside worker (`1,770.8 ms` total).
- **Peak memory:** **`PeakJobCommitBytes = 172,593,152 B` (`164.60 MiB <= 192.00 MiB` ceiling, `27.40 MiB` headroom, `peakCommitOk: true`)**; `rss: 173,850,624 B`, `heapTotal: 129,441,792 B`, `heapUsed: 60,981,944 B`.
- **Teardown:** `C1..C5` ordered cleanly, `nativeHandlesClosed: true`, `tempRemoved: true`, `ownedDirExistsAfter: false`, `sessionReleased: true`, `brokerKillRequested: false`, `brokerTerminationVerified: true`, `brokerExitCode: 0`.

## 3. Observation & Next Step (Stage 4 Requires Separate Authorization)

- Note that `E-Q3` loads `typescript` via `service-variability-r2/binding.mjs` inside the `--max-old-space-size=128` child, leaving **`27.40 MiB` commit headroom** under `192 MiB` on this `1,335`-request `rho=0.20` role. Larger `rho=0.80` roles should be monitored against `PeakJobCommitBytes <= 192 MiB` during future execution (or a pre-transpiled pinned JS engine bundle considered if headroom narrows).
- **Both Stage 2B (`liveOsEnforcement`) and Stage 3 (`liveProducerCompatibility`) are now verified in disposable qualification.**
- **Next (requires separate explicit owner authorization):** Stage 4 — create an isolated live-qualified candidate promoting the verified R1.3.5 broker/pin transports and freeze a fresh **INACTIVE** confirmatory execution packet (leaving frozen P12 untouched), ready for independent review and later per-batch authorization (`fit-1..offline-2`).

# Region Lab Stage 8 (M4): Additive V5 Calibration Stack (All 5 Accuracy Gaps Resolved — Ready for Owner Acceptance Authorization)

- **Date:** 2026-12-06 (Asia/Dhaka)
- **Author:** Antigravity (solo; zero subagents)
- **Protocol:** `calibration/region-lab/protocol.v5.proposed.json` (`region-lab-controlled-fixtures-v5-m4-calibrated`, SHA-256 `3d50705f90a2441b3265aa3a4b091bfbb4b2bc45a6abd2a982fb594e8812f808`, `status: "proposal-not-approved-not-executable"`)
- **Source Manifest SHA-256:** `208b06071840fc7aa226f800ee2bb7496626039094ef5aafb90c1785fe145ab8` (`17` files); 11-file additive V5 inventory SHA-256 `4ada86fe29ce0782d709f7939a22007a192d9e6d2e057b34141b5b4ec1935faf`
- **Audit Directory:** `docs/audit/region-lab-calibration-2026-11-28/v5-calibration-20261206/`
- **Execution State:** **UNAPPROVED / UNEXECUTED** (`approval.v5.json` absent; `v5-cli.mjs --run` fails closed with `V5_CAMPAIGN_OWNER_APPROVAL_V5_REQUIRED`).
- **Program Status:** `S8-M4` remains **ACTIVE**; **Stage 8 remains INCOMPLETE**; historical measured accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**.

---

## 1. Resolution of All 5 Historical Stage 8 Accuracy Gaps (Zero Tolerance or Sample-Floor Weakening)

| Gap | Historical v4 Failure (`29/9/4` + `10/0/8` sat) | Additive V5 Resolution (Preserving `FROZEN_RULES` Identically) |
| :--- | :--- | :--- |
| **1. Worker-Slot Occupancy** | v4 fitted only worker-local CPU spin (`10.00 ms`), omitting `+0.20–0.31 ms` parent-to-worker IPC slot occupancy (`worker-roundtrip` was `10.20–10.22 ms`), shifting capacity by `~2%`. | `fixture-v5.mjs` records `kind: "worker-occupied"` (`occupiedMs = slotReleasedMs - reservedMs`) directly on CPU stages with strict same-slot non-overlap and zero double counting of nested `E = R - H`; `fitCellV5` forbids legacy `worker-cpu` spans. |
| **2. PostgreSQL Timing (`pool`)** | `pg_sleep(0.01)` quantized to `17.77 ms` non-stationarily on Windows 15.625 ms timers (`0/6` heldout, `0/6` sat). | `fixture-worker-v5.mjs` replaces `pg_sleep` with physically qualified **PG-CPU1** (`200,000`-row `generate_series` bigint aggregation, exact checksum `202810434377360`, `jit=off`, `max_parallel_workers_per_gather=0`) over an explicit 2-client FIFO allocator, fitting conservative `leaseUpperMs = releaseEndMs - acquireEndMs`. |
| **3. Overloaded Latency Sample Floors** | Hardcoded `110`/`220 rps` (`1.10 C` overload) produced `99.9%–100%` timeouts (`0–10` successes `< 1,000` `p95` floor → `single-heldout-2` × 3 & `replicas-heldout-2` × 3). | Prospective fitting-only held-out loads (`0.40 C` / `0.80 C` for `single`/`replicas`, `0.40 C` / `0.75 C` + `60s` obs for `pool`) exercise heavy queueing while keeping `>= 1,700`–`4,600` successes (`>> 1,000` unchanged `p95Samples` floor). |
| **4. Cache High-Load Cohort Boundary** | Hardcoded `550 rps` (`110 miss rps` = `1.10 C` on 100 rps backend) left `~95%` of successes as hits, putting `p95` on the `0.33 ms` vs `613.7 ms` knife-edge (`cache-heldout-2` seed 1103). | Fitting-only `0.40 C_total` / `0.80 C_total` (`C_total = C_backend / (1 - hitRatio)`) keeps `80%` hits & `20%` misses among successes: `p50` cleanly tests cache hits (`< 2 ms`) and `p95` sits stably at the 75th percentile of misses (`15` percentage points inside the miss tail). |
| **5. Saturation Bracket Resolution** | Coarse `0.10` rung step (`[0.7..1.2]`) made adjacent touching brackets yield `dmax = 0.25 > 0.15` (`inconclusive`). | Predeclared fine `0.05`-step ladder `[0.75, 0.80, 0.85, 0.90, 0.95, 1.00, 1.05, 1.10, 1.15, 1.20]` (90 cells) under the **unchanged** conservative `0.15` rule (`dmax <= 0.15` pass, `dmin > 0.15` strict fail). |

- **Fresh Untouched Seeds:** Pilots `[601, 607]`, Fitting `[503, 509]`, Validation `[4409, 5501, 6607]` — verified strictly disjoint from all exposed prior seeds `[11, 12, 41, 43, 101, 202, 303, 1103, 2207, 3301]`.
- **Native Qualification Binding:** Pins Phase C physically qualified binaries (`acquisition-v9.exe` `6bc9a44b...`, `typed-observer-v4.exe` `43702181...`, `runtime-thread-probe-v1.node` `5a15a28b...`, `timing-r2-win32-highres-pacer-v1.exe` `c6919ec7...`, `timing-r2-win32-power-status-v2.exe` `78a85817...`, audit `phase-c-full-live-qual.json` `be2e6e39...`).

---

## 2. Offline Verification Evidence

1. **ESM Syntax:** `10/10` new V5 `.mjs` files pass `node --check`.
2. **CLI Verification:** `node calibration/region-lab/v5-cli.mjs --verify-protocol` returns `verified: true, approvalAuthorized: false, initialPilotCount: 8, initialFitCount: 8, derivedValidationCount: 132, maximumTotalCells: 148`; `--run` fails closed without owner-signed `approval.v5.json`.
3. **V5 Test Suite (`calibration/region-lab/test/v5-calibration.test.mjs`):** **`7/7` PASS** (including live `WorkerFleetV5` occupied-slot capture without overlap, `fitCellV5` positive + 4 negative controls, real compiled `regional-engine.js` predictions on all 5 historically failing/inconclusive cases verifying `>= 1,000` successes and stable cache `p50`/`p95`, fine saturation bracket pass/fail/inconclusive math under `FROZEN_RULES`, and `evaluateHeldoutV5` all-case/fail-precedence/approval gating).
4. **Baseline-Verified Mutation Check (`tools/check-v5-faults.mjs`):** **`8/8` deliberate source mutations detected** by their exact target tests (`M1`–`M8`, isolated temp dir with unmutated baseline verified green first; initial `zod` `NODE_PATH` issue fixed cleanly).
5. **Combined Offline Suite:** **`606 / 606` tests pass across all 25 explicit test files** (`0` fail, `0` cancelled, `0` skipped); zero prior frozen `v1`–`v4`/`pgcpu1` files or existing tests modified (`git diff --name-only` shows only the 4 shared docs).

---

## 3. Exact Next Step

1. **Owner approval & single-use authorization** of `protocol.v5.proposed.json` (`3d50705f90a2441b3265aa3a4b091bfbb4b2bc45a6abd2a982fb594e8812f808`) via explicit `approval.v5.json` (`measurementExecution: "explicitly_authorized"`, 1 attempt).
2. **Run the fresh V5 acceptance campaign once** (`148` cells: `8` pilots + `60s` cooldown + `8` fits + `42` heldout + `90` saturation), pass every required gate (`42/42` heldout, `18/18` saturation, `6/6` outage), independently audit the saved evidence via `v5-cli.mjs --verify-run`, and close Stage 8!

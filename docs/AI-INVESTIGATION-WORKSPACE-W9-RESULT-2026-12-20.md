# W9 consumed Build result — 2026-12-20

**Preparation passed and W9 cleared both W6's spawn guard and W8's CSS compatibility guard; compilation then stopped cleanly on the unchanged `2048 MiB` available RAM floor. Do not rerun the consumed attempt.**

## Verified Evidence Summary
- **Packet:** `9a9d99a4130b77803fc8bad81ee67f93f864af9dd4876f3ef8264a96881b37f4` · **Run ID:** `investigation-workspace-w9-20261220-screen1` · **Profile:** `WEBPACK_SERIAL_TAILWIND_V2`
- **Integrity:** `28/28` sealed hashes in `build-saved-hashes.json` verified unchanged. R5's original `12/12` saved checks reverified.
- **Preparation (`pid: 14184`, `parentPid: 4960`):** Exit `0`, `49` samples, min available `2323.68359375 MiB`, sampled peak RSS `105.82421875 MiB`. Verified `64,413` inventory targets, `754` snapshot files, `52` binding files, `65,220` opens = closes, `0` close failures, `8 x 64 KiB` scratch pool.
- **Compiler progress:**
  - `next-build.stderr.log` is empty (`0` bytes).
  - Neither `DYNAMIC_CSS_CHAIN_UNSUPPORTED` (W8) nor `UNREVIEWED_WORKER_LAUNCH` (W6) occurred.
  - `next-build.stdout.log` confirms `Next.js 16.4.6 (webpack)`, `Running next.config.ts took 92ms`, `cpus: 1`, `webpackBuildWorker`, `webpackMemoryOptimizations`, and `Creating an optimized production build ...`.
  - Child worker `18844` (spawned under `18792`) completed with `status: "PASSED"` (`2` samples, peak RSS `66.8828125 MiB`).
  - Compiler root `8692` reached `14` samples (peak RSS `116.8984375 MiB`); Webpack worker `18792` reached `12` samples (peak RSS `448.4140625 MiB`).
- **Resource stop (unchanged `2048 MiB` floor):**
  - `resource-stop.json`: `pid: 8692`, `reason: "WORKER_MEMORY_FLOOR"` (available `2036.60546875 MiB` < `2048 MiB`).
  - Worker `18792` final sample: `2021.99609375 MiB` available (RSS `448.4140625 MiB`).
  - Parent `4960` trigger at `20720.4316 ms`: `2020.3828125 MiB` available (RSS `38.10546875 MiB`).
- **Starting headroom context:** Preflight saw `2099.95 MiB` available (only `~52 MiB` above the `2048 MiB` floor); advisory 1/2/3 saw `2195`, `2268`, and `2274 MiB`.
- **Cleanup:** Native root `4960` exited `125` (`terminated-or-failure-cleanup`), `rootExited: true`, `activeProcesses: 0`, `verified: true`, `hostDescendantsVerifiedEmpty: true`, `temporaryDataRemoved: true`. Zero live model calls.

## Limits
- No completed production build, TypeScript completion marker, or CSS output parity is established.
- Sampled RSS (`116.90 MiB` root, `448.41 MiB` worker, `38.11 MiB` parent) is not a full-build peak and does not prove total host memory causality or guaranteed 8 GiB fit.
- Rehearsal receipt remains inactive (`7e81251ebfc5ee5d47ac1bc119691ffefd451e361e68a8e56e6a88a3f83c8b1a`). AI Investigation remains **INCOMPLETE** with live model calls disabled.

## Next Options (Owner Decision Required)
1. **Free more host RAM (target `>= 2800–3000 MiB` available before starting)** and approve a **fresh inactive W10 packet** with identical code/gates (no changes to `2048 MiB` floor or `bridge-v2`), since W9 entered Webpack compilation with only `~52–226 MiB` of headroom above `2048 MiB` and had zero code/CSS/spawn errors.
2. **Or** run the isolated build on a higher-RAM host/environment under the same unchanged gates.
3. Do not rerun consumed W9 and do not lower the `2048 MiB` floor without explicit owner authorization and separate risk review.

Supplemental review JSON: `docs/audit/ai-investigation-workspace-w9-20261220/build-failure-review.json` (outside sealed `runs/`). No source, gate, or receipt edits occurred during this review. Claim released.

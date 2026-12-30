# W10 consumed Build result — 2026-12-20

**Preparation passed and W10 cleared every code, spawn, and CSS guard with empty `stderr`; active Webpack compilation climbed to `666.43 MiB` RSS in the build worker (`~821.7 MiB` combined sampled peak RSS across the 3 active processes) and stopped cleanly on the unchanged `2048 MiB` available RAM floor. Do not rerun the consumed attempt.**

## Verified Evidence Summary
- **Packet:** `4d6ac1842f2e5e9a1eba8baf46fa89b0f96b36d347bf7c80c45488837117a0a6` · **Run ID:** `investigation-workspace-w10-20261220-screen1` · **Profile:** `WEBPACK_SERIAL_TAILWIND_V2`
- **Integrity:** `27/27` sealed hashes in `build-saved-hashes.json` verified unchanged. R5's original `12/12` saved checks reverified.
- **Starting headroom:** Preflight `2647.06 MiB` available; advisories `2800`, `2817`, `2817 MiB`; compiler start `2740.51 MiB` (`~692 MiB` above the `2048 MiB` floor).
- **Preparation (`pid: 19012`, `parentPid: 14576`):** Exit `0`, `47` samples, min available `2572.46484375 MiB`, peak RSS `106.34765625 MiB`. Verified `64,478` targets, `754` snapshot files, `52` binding files, `65,285` opens = closes, `0` close failures, `8 x 64 KiB` scratch pool.
- **Compiler progress:**
  - `next-build.stderr.log` is empty (`0` bytes).
  - Neither `DYNAMIC_CSS_CHAIN_UNSUPPORTED` (W8) nor `UNREVIEWED_WORKER_LAUNCH` (W6) occurred.
  - Child worker `7200` (under `15964`) completed with `status: "PASSED"` (`2` samples, peak RSS `66.46 MiB`, peak `heapUsed` `19.50 MiB`).
  - Webpack build worker `15964`: `16` samples, peak RSS **`666.43 MiB`**, peak `heapUsed` **`339.12 MiB`**.
  - Compiler root `19524`: `20` samples, peak RSS **`116.98 MiB`**, peak `heapUsed` `38.92 MiB`.
  - Parent `14576`: `48` samples, peak RSS **`38.30 MiB`**, min available `2056.52 MiB` (never under floor itself).
- **Resource stop (unchanged `2048 MiB` floor):**
  - `resource-stop.json`: `pid: 15964`, `reason: "WORKER_MEMORY_FLOOR"` (`2045.125 MiB` available at seq `16`, RSS `666.43 MiB`).
  - Root `19524` seq `20`: `2043.1328125 MiB` available (RSS `116.98 MiB`).
- **Cleanup:** Native root `14576` exit `125` (`terminated-or-failure-cleanup`), `rootExited: true`, `activeProcesses: 0`, `verified: true`, `hostDescendantsVerifiedEmpty: true`, `temporaryDataRemoved: true`, `liveModelCalls: 0`.

## Concrete Diagnosis
- Compared with W9 (`~2099–2274 MiB` start -> worker `448 MiB` RSS), W10 started with `~2817 MiB` available (`~543 MiB` more headroom) and got further into active Webpack compilation (worker `15964` reached `666.43 MiB` RSS / `339.12 MiB` `heapUsed` vs W9's `448.41 MiB` RSS).
- Because the 3 active processes alone already totaled **`~821.71 MiB` sampled peak RSS** (`666.43 + 116.98 + 38.30 MiB`)—and Webpack was still actively compiling—starting at `~2817 MiB` leaves only `~769 MiB` of headroom above the `2048 MiB` floor, which was exhausted before compilation could finish.
- **No code bug was hit in W10.** This is strictly a **physical RAM headroom vs. `2048 MiB` floor** constraint on this 8 GiB laptop.

## Limits
- No completed production build, TypeScript completion marker, or CSS output parity is established.
- Full-build peak memory may exceed the observed `666.43 MiB` worker RSS (compilation had not finished, and `tsc --noEmit` had not yet run).
- Rehearsal receipt remains inactive (`2bfb19bc4811add773faa7b012f676a358fce794c77d20259acaa83ff9c07039`). AI Investigation remains **INCOMPLETE** with live model calls disabled.

## Next Options (Owner Decision Required)
1. **Run on a higher-RAM host/environment** (recommended if keeping the unchanged `2048 MiB` floor, since active Webpack + later `tsc --noEmit` likely needs `>= 3.2–3.5+ GiB` available above zero, or `>= 1.2–1.5 GiB` above the `2048 MiB` floor).
2. **Or** free significantly more RAM on this laptop (e.g., reboot into a clean session with no browser/IDE/background apps, target **`>= 3300–3500 MiB`** available) and approve a fresh inactive W11 packet under unchanged gates.
3. **Or** explicitly authorize a separate risk-reviewed floor adjustment (do **not** lower `2048 MiB` without explicit owner approval and documented rationale).

Supplemental review JSON: `docs/audit/ai-investigation-workspace-w10-20261220/build-failure-review.json` (outside sealed `runs/`). No source, gate, or receipt edits occurred during this review. Claim released.

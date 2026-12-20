# W11 consumed Build result — 2026-12-20

**MASSIVE BREAKTHROUGH: W11's first Webpack compiler pass FINISHED with `~1.93 GiB` free RAM still left on your laptop! It only stopped because our worker guard rejected Next.js's normal `worker.end()` `SIGINT` shutdown signal before launching the next compiler pass. Do not rerun the consumed W11 attempt.**

## Exact Root Cause (`workers-w11.cjs` vs. Next.js 16.4.6)
1. After a Webpack compiler pass completes, installed Next.js (`web/node_modules/next/dist/build/webpack-build/index.js:127`) intentionally destroys the build worker to free RAM by calling `await worker.end()`.
2. `worker.end()` calls `web/node_modules/next/dist/lib/worker.js:31`:
   `curWorker._child.kill('SIGINT')`
   (and `worker.js:126` explicitly treats `signal === 'SIGINT'` as normal non-error shutdown).
3. In W11, `build-memory/workers-6824.jsonl` recorded:
   `{"sequence":3,"type":"exit","parentPid":6824,"pid":17228,"code":null,"signal":"SIGINT"}`
4. Our strict guard (`workers-w11.cjs:6`) required `code === 0 && signal === null`, so it rejected that intentional `SIGINT` teardown as `WORKER_ABNORMAL_OR_UNOBSERVED_EXIT`, and re-threw when Next.js tried to `fork()` the next compiler pass.

## Verified Evidence (`29/29` sealed hashes & R5 `12/12` reverified)
- **Packet:** `50affa0fd63117a52453a3bbcd80f6080bb8c4f0c06c94ab0eb3aad1371b074d` · **Run ID:** `investigation-workspace-w11-20261220-screen1` · **Profile:** `WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024`
- **NOT a RAM-floor stop:** Minimum available RAM across every saved role was **`1927.56 MiB`** (almost `900 MiB` above the `1024 MiB` Build floor, and even **recovered to `2669.51 MiB`** once worker `17228` exited!).
- **Preparation (`pid: 6572`):** `46` samples, min available `2711.13 MiB`, peak RSS `106.29 MiB`, `64,545` targets, `65,352` opens = closes, `0` close failures, `8 x 64 KiB` scratch pool.
- **Worker `16228` (`tsc --showConfig` helper under `17228`):** **`PASSED`** (`2` samples, `67.52 MiB` RSS).
- **Webpack build worker `17228`:** `18` samples, peak RSS **`970.53 MiB`**, peak `heapUsed` **`451.94 MiB`**, peak `heapTotal` **`586.43 MiB`** (comfortably under the `768 MiB` V8 cap).
- **Compiler root `6824`:** `24` samples, peak RSS `116.73 MiB`.
- **Parent `19312`:** `50` samples, peak RSS `37.93 MiB`, min available `1996.96 MiB`.
- **Cleanup:** Native root `19312` exit `2` (`completed`), `rootExited: true`, `activeProcesses: 0`, `verified: true`, `hostDescendantsVerifiedEmpty: true`, `temporaryDataRemoved: true`, `liveModelCalls: 0`.

## Surgical Next Fix (W12)
In an additive `test/investigation-workspace-w12/` (leaving W1–W11, R5, `bridge-v1`, `bridge-v2`, `inventory-memory-v2` frozen):
- In `guardFork` / `workers-w12.cjs` (and `verify-w12.cjs`): intercept `child.kill('SIGINT')` on owned forked children so the ledger explicitly marks `shutdownRequested: 'SIGINT'` (or `parentInitiatedSigint: true`) and accepts `code === null && signal === 'SIGINT'` **only** when the parent explicitly requested `SIGINT` via `child.kill('SIGINT')` and the worker already sent its valid `hello`.
- Unexpected `SIGINT` (not parent-initiated), `SIGTERM`/`SIGKILL`, nonzero exit codes, missing `hello`, missing `close`, and all other faults must **continue to reject**.
- Also note: the worker's `proc.once('exit')` handler in `compiler-runtime.cjs` must run cleanly on `SIGINT` shutdown (or ensure `process.on('SIGINT')` / teardown writes `worker-complete-<pid>.json` before exit—we should verify Node's `exit` behavior on `SIGINT` in an offline test!).

## Limits
- No completed production build, later compiler passes, TypeScript completion marker, or CSS output parity is established yet.
- Rehearsal receipt remains inactive (`6c44e18937d4a5412b0b3cc0057f6f0685c05a4fb11f44572bac1bb0b4e64b0c`). AI Investigation remains **INCOMPLETE** with live model calls disabled.

Supplemental review JSON: `docs/audit/ai-investigation-workspace-w11-20261220/build-failure-review.json` (outside sealed `runs/`). No source, gate, or receipt edits occurred during this review. Claim released.

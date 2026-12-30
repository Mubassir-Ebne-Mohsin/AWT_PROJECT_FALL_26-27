# W12 consumed Build result — 2026-12-20

**MASSIVE BREAKTHROUGH: W12 compiled the ENTIRE Next.js 16.4.6 app cleanly (`✓ Compiled successfully in 16.1s`), passed ALL TypeScript checks (`Finished TypeScript in 10.6s ...`), passed `css-bridge-v2.cjs`, and passed parent-initiated `SIGINT` teardown reconciliation—all while keeping `1805.25 MiB` free RAM (`~781 MiB` above the `1024 MiB` Build floor)!**

It stopped at the final step (`Collecting page data using 1 worker ...`) due to ONE exact flag-stripping behavior in Next.js 16.4.6's `createStaticWorker`. **Do not rerun the consumed W12 attempt.**

## Exact Root Cause (`WORKER_ARGUMENT_BINDING`)
1. `next-build.stdout.log`:
   - `✓ Compiled successfully in 16.1s`
   - `Finished TypeScript in 10.6s ...`
   - `Collecting page data using 1 worker ...`
2. `next-build.stderr.log`:
   - `Error: WORKER_ARGUMENT_BINDING` at `workers-w12.cjs:262`.
3. Installed Next.js source:
   - `web/node_modules/next/dist/build/index.js:410` (`createStaticWorker`) sets **`isolatedMemory: true`**.
   - `web/node_modules/next/dist/lib/worker.js:73-76` explicitly deletes `max-old-space-size` and `max_old_space_size` from `nodeOptions` for that worker (while keeping `--require <preload>` and setting `IS_NEXT_WORKER: 'true'`).
4. Our `guardFork` called `assertNodeFlags(...)`, which requires `heaps.length > 0 && heaps.every(n => n === 768)`. Because Next.js stripped `--max-old-space-size`, `heaps.length` was `0`, so `guardFork` rejected the static worker before it could collect page data!

## Verified Evidence (`51/51` sealed hashes & R5 `12/12` reverified)
- **Packet:** `7dd9caa4a4bd22d3f838629e184f61a7cbc0b21038ae7d68079de3c64aed2b09` · **Run ID:** `investigation-workspace-w12-20261220-screen1`
- **Memory (`11` JSONL files):**
  - Global minimum available RAM: **`1805.25 MiB`** (almost **`781 MiB` above** the `1024 MiB` Build floor!)
  - Global peak RSS: **`904.92 MiB`** (`memory-compiler-7772.jsonl`)
- **Cleanup:** Native root `4320` exit `2` (`completed`), `rootExited: true`, `activeProcesses: 0`, `verified: true`, `hostDescendantsVerifiedEmpty: true`, `temporaryDataRemoved: true`, `liveModelCalls: 0`.

## Surgical Next Fix (W13)
In an additive `test/investigation-workspace-w13/` (leaving W1–W12, R5, `bridge-v1`, `bridge-v2`, `inventory-memory-v2` frozen):
- In `workers-w13.cjs` `guardFork`: when (and **only** when) `options.env?.IS_NEXT_WORKER === 'true'`, the exact reviewed `--require <preloadPath>` is present, zero `--max-old-space-size` flags are present, and no unreviewed hooks/flags exist, **re-inject `--max-old-space-size=768`** into `options.execArgv` (Wait: verify `options.execArgv` isn't frozen/aliased—clone it with `[...execArgv, '--max-old-space-size=768']`) so the static worker runs under our exact `768 MiB` V8 cap and preload!
- Keep **every** other case failing closed: missing preload, wrong heap (e.g. `1024`), unreviewed flags/hooks, non-`IS_NEXT_WORKER` forks omitting heap, and all `SIGINT`/memory/close checks stay strictly rejected.
- Add offline regression + deliberate-fault tests mirroring exact `next/dist/lib/worker.js:73-85` (`isolatedMemory: true`)!

## Limits
- No `BUILD_ID` or completed static page data / prerendering stage yet.
- Rehearsal receipt remains inactive (`91f2774ab2b984fecd5d4059b4517861f33e0d186004cccb548482ea533b5399`). AI Investigation remains **INCOMPLETE** with live model calls disabled.

Supplemental review JSON: `docs/audit/ai-investigation-workspace-w12-20261220/build-failure-review.json` (outside sealed `runs/`). No source, gate, or receipt edits occurred during this review. Claim released.

# W13 isolated production Build PASSED & verified — 2026-12-20

**Status: `BUILD_PASSED_AND_VERIFIED`** (independent `check.cjs --verify-phase build` exited `0`). All `63` sealed files, `638` build artifacts (`18` CSS bundles), worker trees, `SIGINT` teardown reconciliation, static-worker heap re-injection, `css-bridge-v2.cjs`, and TypeScript completion passed with **`0` live model calls** and **empty native Job cleanup**.

## Verified Build Identity
- **Packet SHA-256:** `bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74`
- **Run ID:** `investigation-workspace-w13-20261220-screen1`
- **Profile:** `WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024` (Build floor `1024 MiB`; Preparation & Rehearsal stay `2048 MiB`)
- **`buildManifestSha256`:** `2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06`
- **`buildEvidenceSha256`:** `54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462`

## Build & Memory Highlights
- **Webpack compilation:** `✓ Compiled successfully in 15.9s` (`cpus: 1`, `webpackBuildWorker`, `webpackMemoryOptimizations`, `css-bridge-v2.cjs`)
- **Mandatory TypeScript check (`tsc --noEmit`):** `Finished TypeScript in 11.7s ...` (`0` errors)
- **Static page generation (`createStaticWorker` with re-injected `768 MiB` heap):** `✓ Generating static pages using 1 worker (40/40) in 834ms`
- **Build traces & route table:** completed cleanly (`55` routes/entries emitted)
- **Memory (`12` JSONL files, `138` parent samples, `triggered: false`, `failed: false`):**
  - Global minimum available RAM: **`1867.984375 MiB`** (`~844 MiB` above the `1024 MiB` Build floor)
  - Global peak RSS: **`943.5859375 MiB`** (`memory-compiler-3300.jsonl`)
- **Cleanup:** `resourceFailure: false`, `liveModelCalls: 0`, `featureComplete: false`, native Job verified empty, temp cleaned.
- **Rehearsal receipt:** still **INACTIVE** (`5c899c2afcef2f4aaa44db65917a329dc329c78388f2a4bedcf22b5377219d0f`).

## Preserved Scope & Limits
- This verifies the **isolated full Next.js production Build** (`source/web/.next`) with `css-bridge-v2.cjs` and mandatory typechecking.
- Full-route production **Rehearsal** (`next start` + real PostgreSQL 17.11 + owned `64 MiB` Redis + real Edge browser) has **not** run yet; live model evaluation remains a separate future gate (`liveModelCallsAuthorized: false`).
- AI Investigation remains **INCOMPLETE** with live model calls disabled.

## Next step requires separate exact Build-bound Rehearsal authorization
> I authorize activating only the W13 Rehearsal receipt for packet bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74, run investigation-workspace-w13-20261220-screen1, bound to verified buildManifestSha256 2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06 and buildEvidenceSha256 54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462, and exactly one isolated full-workspace browser rehearsal (no rebuild) using temporary PostgreSQL 17, one owned 64 MiB Redis container (exact local digest, no pull), Edge browser, and the unchanged 2048 MiB Rehearsal floor, 4 CPUs, AC power, 360000 ms budget, cleanup, no retry and live-model-off gates. I understand that failures after the Rehearsal ledger is created consume that attempt.

Do not rerun the completed W13 Build. Supplemental JSON: `docs/audit/ai-investigation-workspace-w13-20261220/build-pass-review.json` (outside sealed `runs/`). Claim released.

# Inventory pooled-hash integration (memory-v2) — 2026-12-18

**Verdict: SOURCE_ONLY_INTEGRATION_ACCEPTED_FOR_PACKET_PREPARATION. Not executed, not a measurement, not wired into any launcher or packet.**

## What was built (all new, additive: `nest-boilerplate/nest-boilerplate/test/investigation-inventory-memory-v2/`)

| File | Role |
|---|---|
| `pooled-hash.cjs` | v2 pool. Eight 64 KiB buffers allocated once. Adds tracked in-flight work, `drain()`, sealing `close()`, handle accounting, per-kind counters (binding/inventory/target/snapshot), `assertComplete()` (rejects pending work, handle leaks, close failures). |
| `attribution.cjs` | Recorder + validator v2, versioned together. New stages `binding.verify`, `inventory.verify`, `target.hash`, `inventory.final`; rows carry a strict-key scalar `progress` object; `observe()` checks the 2048 MiB floor on every pool checkpoint but writes a row only when 500 ms have elapsed (evidence stays under 1200 rows / 1 MiB regardless of file count). |
| `verify.cjs` | Versioned verifier: packet parse → binding pins → inventory SHA-256 → streamed pins (frozen W7 `lines` parser: schema, line size, order, secrets, count) → every target SHA-256 in batches of 8 → final streamed digest. All hashing goes through the pool. |
| `prepare.cjs` | `prepareWithPool`: one prospective deadline passed unchanged to pool and checks; pool health bound to `recorder.observe()`; full coverage asserted before snapshot; drain before success; pool sealed before recorder closes; recorder close failure fails the run. |
| `integration.test.cjs`, `fault-*.cjs`, `preserve-check.cjs` | 49 regressions, 23 deliberate faults, read-only preservation run. |

## Gaps found in the v1 prototype and corrected in v2

No drain/close or sealing (late progress callbacks possible after recorder closure); no pending-work or handle-leak completion check; no observer binding that checks the floor per checkpoint; no per-stage attribution; no per-kind coverage counters. v1 files are unchanged.

## Verification

- 49/49 regressions, using the real verifier/preparation path with injected IO, clocks, observers and recorder filesystem.
- 23/23 syntax-valid faults detected (final-v3): skipped inventory/target/binding/final-digest/count checks; skipped coverage before snapshot; allocation churn; missed/extended deadline; observer bypass; floor unchecked; early EOF accepted; swallowed handle/recorder close failure; premature success; no sealing; no drain on failure; weakened validator; unbounded progress; uncapped concurrency; secret path allowed.
- Frozen W7 packet via the v2 verifier with the real pool and recorder: 64,290 targets + 48 bindings verified, peak 8 concurrent hashes, 8 buffers/524,288 scratch bytes, 64,339 opens = 64,339 closes, 181 evidence rows, 58.5 s. A constant free-memory value was injected, so this proves correctness only.
- W7: 13/13 sealed hashes and 48/48 compiler pins unchanged. R5 saved-run verifier: original 12 checks pass, zero live calls. 8/8 sources parse.

## Initial failures (kept in `initial/`, `final-v2/`)

Initial 16/23, then 21/23. Survivors showed tests masked by redundant outer checks (orchestration deadline check, stage checkpoints, final close). Only new tests were strengthened: pool-only deadline test, pool-bound real-recorder floor test, floor-immediacy test during target hashing, recorder inconsistent-reading test, live verification with a late failing hash, and a corrected validator mutation. A first R5 invocation used the wrong run directory (my mistake); it was corrected to the registered run, not by weakening anything.

## Limits and remaining work (blockers for a build, not for packet preparation)

1. Not wired into any launcher/packet. The W7 helper still uses the v1 verifier/recorder; a fresh packet must bind these v2 files, v2 validator in `preparationMemory`, and packet-specific checks (control file, typed-launch policy) via `extraChecks`.
2. W7 `snapshot` still hashes through the old stream hash; the snapshot callback receives the pool but the real snapshot function is not yet adapted.
3. The inventory line reader still uses `fs.createReadStream`; only hash-buffer churn is addressed.
4. A read that never returns is not interrupted; checkpoints run between IO calls and an external watchdog remains required.
5. The 512 KiB scratch bound is not a process RSS bound. No RSS saving, timing, build peak or 8 GiB fit has been measured; free RAM on the laptop is the actual constraint. 2048 MiB floor and all other gates unchanged.

AI Investigation remains INCOMPLETE; W7 consumed; Rehearsal inactive; live model calls disabled. Next proposed (after your "Proceed"): prepare and review a fresh inactive packet bound to these v2 files.

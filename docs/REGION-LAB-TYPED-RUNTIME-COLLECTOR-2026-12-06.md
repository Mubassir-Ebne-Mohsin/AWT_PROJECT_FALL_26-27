# Typed runtime collector and native-thread evidence

2026-12-06, Asia/Dhaka. Source-only implementation, solo review; no subagents.

## Outcome

The typed runtime collector, module-baseline RPC and native-thread evidence producers are implemented as additive versioned sources. Offline saved-data consistency is tested. **Campaign/bootstrap integration and Windows native qualification are not complete.** M4 remains active; Stage 8 remains incomplete.

The existing typed campaign cell still refuses missing runtime coverage. Its refusal has not been removed or replaced with a success flag. No old transport brand is cast into a new one, and no default factory, existing test or pinned source was modified.

## Implementation

- [Typed collector](../calibration/region-lab/lib/pgcpu1-typed-runtime-collector-v1.mjs): private RPC V3 identity, exact source clock, PID/birth-bound baseline snapshots, streamed path count/digest, module bytes and role pins, required modules, loader identity/path checks, before/after checkpoint timing and stopped trace replay. Unknown lifetimes, event loss, baseline races, ambiguous checkpoint boundaries, missing images and post-exit events refuse consistency. Modules loaded later are attached only to applicable later checkpoints.
- [Typed observer RPC V3](../calibration/region-lab/lib/pgcpu1-private-observer-rpc-v3.mjs): additive baseline and held-thread operations, streamed module-path transcript hashing, unchanged finite wire/record/deadline checks, concrete native factory pinned to Host V3, ETW V5, TDH emitter V4 and runtime snapshot source. Old RPC V2 remains unchanged.
- [Thread channel](../calibration/region-lab/lib/pgcpu1-runtime-thread-channel-v1.mjs): private challenge/response tokens, owned Worker reference and JS thread identity, process epoch, scope-derived session UUID and ticket launch nonce. Native factories require genuine execution/observation authority and native parent clock. The worker server reuses the already verified child grant; it does not claim the child ticket twice. Test tokens cannot enter a native collector.
- [Worker native probe source](../calibration/region-lab/native/pgcpu1-runtime-thread-v1.cc): a Windows x64 N-API addon records GetCurrentThreadId, process/thread creation times and QPC directly on the calling JS worker thread. **Node threadId is never treated as a Windows thread ID.**
- [Independent held-thread source](../calibration/region-lab/native/pgcpu1-runtime-snapshot-v1.cs): opens query/synchronize handles, verifies process birth, thread owner, thread birth and alive state, checks the original deadline, and closes both handles.
- New Host V3 / ETW V5 / TDH emitter V4 sources expose module snapshots only for the held owner, observer itself or the currently tracked exact process epoch. Snapshot scope uses the active typed TDH process map rather than the older inactive process map. Snapshot baseline history remains explicitly incomplete until sealed replay.

Module snapshots are process-wide: Node workers sharing one process share its native module footprint. The worker probe establishes the JS-to-OS thread identity mapping; it does not invent per-thread DLL ownership.

Native addons are not JavaScript source. The gated loader verifies the approved native-thread-addon input bytes and loads that exact native image using captured process.dlopen, avoiding misclassification by the existing JavaScript source hook. The mapped addon must independently appear in the reviewed native module inventory and baseline/trace. No .node binary was created or loaded. Future native builds must pin the matching Node/N-API headers, import library, compiler and output in addition to the C++ source.

## Failure and authority semantics

A baseline alone cannot certify trace history. Worker replies alone cannot certify native thread ownership: the observer independently queries the same OS thread ID and creation time. Reused IDs, foreign epochs, missing checkpoints and unresolved/late operations remain failures. Post-await fences prevent late loader replies publishing ready checkpoints after teardown. Native and JS clocks must be the same approved source clock.

The collector can return metadataConsistent / savedEvidenceConsistent for validated offline evidence. Overall complete and physicalQualified remain false; this does not authorize fitting, measurements or accuracy acceptance. The result is not automatically compatible with the old campaign's complete:true DTO.

Bounds include the inherited 8 MiB observer wire budget, 16 KiB frames, 8,192 TDH records, 2,048 paths per baseline, finite operation deadlines and 16 MiB final evidence budget. An over-budget result retains a bounded failure descriptor and hash, with raw observer evidence available separately; it is not accepted. Numerical, workload, host-resource and accuracy gates are unchanged.

## Verification

**41 new offline checks** (39 JS checks and 2 source-text checks); **393/393 combined checks pass**, no skips or cancellations. **19/19 syntax-valid JavaScript behavior mutations detected**, plus **8/8 native-source text variants detected**. Native text variants are not C#/C++ compilation or runtime tests. Six JavaScript syntax checks pass; **131 prior source pins remain exact**.

Evidence: [final summary](audit/region-lab-calibration-2026-11-28/pgcpu1-typed-runtime-20261206/summary-final.json), [11-file final inventory](audit/region-lab-calibration-2026-11-28/pgcpu1-typed-runtime-20261206/source-inventory-final.json), combined-tests-final.log and faults-scope-final-v2/results.json in the same directory.

Retained initial failures: the new fixture pointed to an absent V3 fixture directory, then expected an unrenamed V3 test-factory export; both were corrected in new files. Final source review added post-await fencing, exact clock and native participant scope/nonce joins, native handle disposal and full challenge-length checking. The new native-binding fixture initially reused a synthetic UUID unrelated to its scope; corrected it to the real scope-derived format without weakening the validator. All initial logs are retained. No pre-existing test was changed. Review is solo, not independent acceptance.

## Next integration and qualification boundary

Connect RPC V3, the typed collector, native parent probe and authenticated worker server/client into a **versioned session/bootstrap/launch and acquisition-bridge path**. Existing session V1, bridge V1 and acquisition pipe V4 are still bound to RPC V2; they are deliberately not relabelled. Preserve cleanup ownership and raw evidence, and only replace the old preparation refusal after the new path has its own complete offline evidence checks.

Then refresh exact source/import closure, catalog/build/path aliases, observation configuration and native build inventory for review. The new native-thread-addon binary and runtime-snapshot-source role, plus child configuration threadAddonSha256, must be bound in the exact package. No executable packet or activation receipt was prepared here. The previous 114-input inactive packet still verifies its unchanged historical inputs; it does not cover these new sources or confer execution authority. Historical exposure snapshot was not refreshed.

Actual Windows schema compatibility, C#/C++ compilation, N-API/Win32 ABI, loaded DLL provenance/path races, authenticated real Worker channels, runtime teardown and measured qualification remain unverified. No ETW, native binary, real Worker, PostgreSQL, SQL, preflight, receipt activation, fitting or measurement ran. Physical attempts: zero. Full reported accuracy remains **29 passed / 9 failed / 4 inconclusive of 42**.

## Uncommitted handoff

Eleven new source/test/tool files are enumerated in source-inventory-final.json, plus this report, its audit directory and four shared status documents. Prior Task 2/3 and typed campaign changes are preserved. No commit or push; last pushed HEAD remains 457a45b4d7230b0e596241959d239749fa69f56f. Claim released.

# Stage 9 M3b independent source/offline review — 2026-12-08

**Verdict: CHANGES_REQUIRED — two P2 findings.** M3b remains IN PROGRESS; M3c–M3e must remain unstarted/disabled. Stage 9 remains INCOMPLETE. Stage 8 and M1/M2/M3a retain their previously accepted scopes; `productionCalibrated: false`.

## R1 — P2: a cancelled half-open probe can strand recovery

**Locations:** backend `src/modules/region-lab/engine/v2/regional-engine-v2.ts:824–831`; `engine/v2/circuit-breaker.ts:201–205`, `:225–226`.

When a fanout parent finishes before a delayed edge's forward event, `dispatch()` removes its breaker handle and calls `handle.detach()`. Detach marks the attempt settled but does not resolve the half-open cycle or its reserved per-cycle probe allowance. A half-open breaker with `halfOpenMaxProbes = 1` then has no remaining probe admission and no pending completion/timer that could close or reopen it. Removing the handle also prevents root expiry from settling it later.

**Independent valid engine counterexample:** A two-region graph has an app fanout to (a) an EU cache/data path protected by a breaker and (b) a local external service limited to 1 rps with burst 2. The EU deployment has one slot, zero waiting capacity and 100 ms service. The directed cross-region delay is 10 ms. Traffic starts at 100 rps, ramps down to 1 rps by 2 s and stays there until 10 s. Root retries are disabled. Breaker settings are minimum samples 1, threshold 1, open duration 500 ms, one probe and one success to close. All regions have the required client/share and routing entries; the real V2 adapter accepts the graph.

Observed against the submitted engine:

- A genuine EU queue rejection opens the breaker at approximately 36 ms; it enters HALF_OPEN at approximately 536 ms.
- Its sole probe is detached at **547.1439608120094 ms** after the local sibling fails, before the EU forward event.
- Telemetry ends with **1 probe admitted, 0 probe successes, 0 probe failures, 0 transitions to CLOSED**, and approximately **9,463.94 ms in HALF_OPEN**.
- **105** requests fail with `CIRCUIT_OPEN`; after 2 s, **zero** requests succeed.
- The identical scenario with only the breaker disabled produces **eight successful requests arriving after 2 s**, demonstrating later downstream availability.

The runtime-only observation wrapper records the real probe's detach call and delegates to it unchanged; no source file is modified.

**Required correction:** Give every admitted/reserved probe a deterministic terminal or cancellation path, including pre-forward abandonment after a sibling failure. Specify the outcome consistently with failure classification, per-cycle/concurrent probe limits and deadline rules; do not fabricate successful probes or simply remove the probe cap. Prove eventual recovery or bounded reopening in this fanout/cross-region case, with one-shot completion, stale epochs and no new downstream work after cancellation. Return the cancellation policy and regression/fault evidence for narrow re-review.

## R2 — P2: timeline state codes need not agree with transition counters

**Location:** backend `src/modules/region-lab/worker/region-result.ts:620–647`.

The validator checks timestamps, allowed codes, total entry count and `totalTransitions === entries + dropped`. It does not relate individual state codes to `transitionsToOpen`, `transitionsToHalfOpen` and `transitionsToClosed` or reject an impossible sequence of actual transitions.

**Actual V3 worker-boundary reproduction:** A legitimate captured result passes `validateRegionResult`. Its untruncated timeline is `[[36,1],[536,2]]`, with OPEN=1, HALF_OPEN=1 and CLOSED=0. Replacing only the codes yields `[[36,0],[536,0]]`, keeping all counters and other evidence unchanged. **The actual validator still accepts it**, although it now claims two CLOSED transitions with a zero CLOSED counter and no intervening transition.

This is a worker-output integrity gap; it is not a claim that users can upload arbitrary completed results through an API.

**Required correction:** Cross-check per-state recorded transition counts against the corresponding counters, with exact equality for untruncated timelines and appropriate bounds for omitted entries. Validate legal adjacent state transitions without assuming the initial measurement-window state is CLOSED: warmup may carry another state into measurement. Preserve capped-prefix and budget-omitted timeline semantics. Add deliberate wrong-code, impossible-adjacency, truncated-prefix and warmup controls.

## Independent checks and preservation

| Check | Result |
|---|---|
| Submitted source/test pins | 20/20 exact |
| Accepted contract/addendum pins | 2/2 exact |
| Preserved V1 source, frozen compiled engine, accepted pool resource | 3/3 exact |
| Earlier Codex M3a review/re-review audit artifacts | 16/16 original hashes unchanged |
| Backend Region Lab Jest | 9 suites, 177/177 passed |
| Web unit tests | 638/638 passed; no failed/skipped/cancelled tests |
| Backend no-emit and web non-incremental no-emit typechecks | Both exit 0 |
| Stage 8 protocol verification | Verified; 17 source pins, manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183` |
| Independent UD-05 boundary control | Pass: warmup transitions omitted; timeline `[[1100,2],[1101,0]]`, OPEN time 100 ms, HALF_OPEN time 1 ms |
| Independent runtime/integrity counterexamples | R1 and R2 reproduced against real source; valid and disabled controls retained |

The accepted contracts are `01863bd82a5d0d0e670b1d8343abbda896f1e2c08b03ca5a28936f9f5324eee9` and R4 V3 `ebbb50c5147cf8b3d5e3bb607fe2d0c39b685e26f1d19fe47f4d6c284b8c3192`. The exact 25 pinned files/hashes and raw counterexample output are saved in the audit JSON.

Antigravity's eight saved source-fault results were read as author evidence, not independently rerun by editing application files. The independent counterexamples show coverage gaps despite green suites. No implementation/test files were edited. Solo, no subagents; no live Workers, SQL, services, browser, native execution/compilation, production bundle, physical experiment, deployment, commit or push. Pure simulations and ordinary offline test processes only.

## Reproduction and next checkpoint

Audit: `docs/audit/region-lab-stage9-m3b-codex-review-20261208/`. From the repository root:

```powershell
node docs/audit/region-lab-stage9-m3b-codex-review-20261208/m3b-review.cjs "$env:TEMP\stressforge-m3b-review.json"
```

Exit 0 means the reproducer successfully demonstrated the recorded findings and controls, not that the feature passed acceptance. It loads real modules and the existing fixture builders, writes only the supplied output file and makes no implementation/test edits.

Next: Antigravity correct R1/R2, add focused regression/fault evidence and refresh pins, then return for narrow independent review. Do not mark M3b complete or begin M3c. Review artifacts/shared-status updates remain uncommitted; review claim released.

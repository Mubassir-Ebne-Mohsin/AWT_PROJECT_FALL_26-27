# Stage 9 M4 — V12 binding corrections and refreshed inactive package

2026-12-12 (Asia/Dhaka). **R1/R2 corrected in additive V12 source; package INACTIVE, prepared for exact execution review.** Solo author verification; no independent-review claim. Stage 9 remains INCOMPLETE, M4 ACTIVE, M5 PARTIAL, M6–M7 PENDING. Stage 8 controlled completion is unchanged.

## What changed

R1: the private process adapter exposes the exact timestamps already recorded for its last stdin write and stdout callback. The session uses those observations for probe samples and reply/case observations; parsed frames retain their associated callback timestamp through asynchronous handshake waits. Replay binds every parent probe send/receive value to the matching captured exchange, checks source/mapping freshness, re-derives native RPC request/deadline values and verifies arm cutoffs and reply intervals. No new timestamp tolerance, relaxed gate, native framing change or rebuild was introduced. This also fixes exact-equality checks that previously compared separate performance.now reads on real clocks.

R2: one canonical binding helper requires the genuine branded profile and exact result runId, nonce and profileSha256. Both raw replay and cell evaluation enforce it; evaluation without a canonical profile fails closed. Saved-run verification checks that binding before journal validation and compares journal identity directly with the canonical profile. Native/per-cell intents remain independently bound as before.

The 18 additive V12 modules/tests/tools preserve all 162 reviewed V11 pins, all 13 V11 preparation-artifact hashes, all five review-artifact hashes and all 19 screen2 historical hashes. The old V11 packet 2460bfd70fe5cc165ff7b1b4a9dd10f120d5a2f08a754fc0f55de9694f302f06 remains unchanged and blocked by its historical review; it must not be activated. Existing tests were not edited.

## Rejection and fault evidence

The initial new regression run failed all ten tests before the fixes, including the original shifted-clock and mismatched-identity counterexamples and advancing-read positive case; initial-rejection-tests.log is retained. Two additional non-constraining clock fixtures were refined to preserve probe order and an exactly unchanged derived mapping; the final tests reject the altered raw observations independently of the mapping summary.

Final **252/252** tests across 13 files: 206 preserved V11/boundary checks, 34 versioned V12 workload/package checks, and 12 focused binding checks. **149/149** ESM syntax checks passed. Windows PowerShell 5.1 parsed the new launcher without invoking it. **7/7** syntax-valid behavioral source faults were detected by assertions after a passing 12-test baseline: exchange anchor, mapped RPC deadline, mapped arm cutoff, canonical identity, send observation, receive observation and reply observation. These results demonstrate JavaScript/injected behavior, not native execution or physical performance.

The focused tests independently alter run ID, nonce and profile hash; remove the canonical profile; shift all clock samples and recompute the map; change individual parent observations (including changes which leave the map unchanged); alter RPC deadlines and parent arm cutoffs; and advance successive clock reads. The valid healthy and full 14-case fixtures continue to pass.

## Exact corrected package

- Packet: docs/audit/region-lab-stage9-m4-workload-v12-20261212/runtime-qualification.proposed.json
- Packet SHA-256: a96e7e99837f37c905713fb6e33055ae606070a98ea697879b6a30123c7c163e
- Activation plan SHA-256: 5a38d2765c7cda8704ea8c80ca3d3605df8d23560aa946d1ef24ebc68d89a6bb
- Proposed qualification-rules SHA-256: 62f74fe282d6b135d5c004c6213149f058b51a83b0c4195ad2a627337b05659f
- Run: s9-m4-workload-v12-20261212-screen1
- Inventory: 182 byte pins, 18 runtime modules, eight child import dependencies.
- Active receipt absent; invocation marker absent; run directory absent; attempts consumed: 0.

The same 14 cells, A/B order, 408,000 ms serial cell budget, 450,000 ms campaign ceiling, >=2,048 MiB available RAM / >=4 CPU / sampled-online-AC gates, 5 ms p99 and 50 ms maximum generator lag, 30 <=1,200 ms power observations and three <=2 ms timer / <=1 ms response overhead pairs are preserved. Rules remain proposed until separately approved with this exact packet. The existing frozen native image is reused.

## Next boundary and scope

Review the exact corrected packet before requesting activation/execution. No approval to activate or execute is inferred from the source-fix instruction or the old five-case bootstrap authorization. The new PowerShell launcher defaults to verification only; do not invoke -Execute without exact owner approval. A future one-shot manual run can use the established close-Codex/PowerShell strategy after authorization. Any failure after attempt creation consumes that attempt; no automatic retry or rebuild is included.

This is runtime/load qualification preparation only. Physical runtime qualification, controlled-extension numerical/sufficient-success validation, real-backend workflows and the remaining Stage 9 milestones are pending. Root exit code remains explicitly unavailable/null in the reused ABI. acceptance:false and productionCalibrated:false are preserved.

No native compilation/loading/execution, real Workers/listeners/helpers, host preflight, activation, physical measurement, user app/service operations, commit, push or subagents occurred. Uncommitted work: the 18 new V12 files, this report, the V12 audit directory/launcher and shared-document updates. Claim released.

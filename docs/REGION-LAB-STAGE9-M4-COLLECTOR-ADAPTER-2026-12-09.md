# Stage 9 M4 collector/adapter takeover — 2026-12-09

**Source bridge verified; physical collector and final execution packet INCOMPLETE. M4 ACTIVE; Stage 9 INCOMPLETE.**

Owner explicitly transferred Antigravity's active claim after its usage exhaustion. At takeover, no collector/adapter files existed beyond the two prior analyser files. Those prior files remain unchanged. Codex added four source/test files under calibration/region-lab/stage9-qualification; pre-existing dirty work and all frozen Stage8 files are preserved. Solo/no subagents. This is self-review, not independent acceptance.

## Implemented

**collector-core.mjs:** injected bounded scheduling with monotonic relative timestamps, original deadlines registered before transport dispatch, terminal/late/duplicate response separation, ownership publication before acquisition, partial-start cleanup, bounded normal stop then surviving-work force cleanup sharing one cutoff, verified-empty accounting and explicit failures. No real transport/process/listener or asynchronous shutdown bridge exists. It cannot independently prove physical resource accounting. Every output marks acceptance:false and physicalProvenanceVerified:false.

**prediction-adapter.mjs:** loads the actual V2 TypeScript engine through a restricted trusted offline import path, records source/dependency/runtime hashes, checks the binding before/after prediction and privately brands the binding. Pins include engine TypeScript sources, compiler/zod JavaScript/JSON, runtime executable, adapter and analyser; hostdist is not used or changed. This is deliberately a conservative superset inventory, not a claimed minimal import closure. The loader is not an untrusted-code sandbox; compiler/zod cache/runtime provenance still requires isolated qualification before physical acceptance.

It uses an independently integrated/bisected constant-rate/ramp arrival plan, currently restricted to one operation. Exact arrival-plan identity and root conservation must match. Actual aggregate successful throughput, error ratio and p50/p95 are retained with the full raw engine output/extensions and numerical input hash. No per-root predictions are fabricated from aggregates. The constant workload fixture generated1500 roots; the warmup/ramp mapping generated2550 roots. These are analytical tests, not measurements. Multiple-operation or Poisson physical mapping is unsupported and must remain rejected unless separately implemented and verified.

## Verification and retained corrections

Final **25/25** offline tests pass:12 existing analyser,8 collector,5 adapter. **8/8** additional syntax-valid source faults detected after passing baseline: late terminal rewrite, foreign ownership handle, dishonest accounting, event-budget bypass, arrival binding bypass, ignored source tamper, throughput unit corruption and private-brand forgery. Faults used disposable source copies; repository source bytes unchanged. Evidence includes initial adapter fixture failures (starter had two operations; new positive fixture narrowed explicitly to one), original successful collector tests, final tests, mutated copies and logs.

Self-review fixed ownership replacement (a returned foreign handle must not supersede published ownership) and normal-stop exceptions skipping emergency cleanup; regressions cover both. No existing prior tests were weakened or edited. Source/dependency pinning is offline tamper detection, not proof that arbitrary supplied traces are physical.

## Packet and next implementation

[Inactive draft](audit/region-lab-stage9-m4-packet-20261209/inactive-packet.draft.json) is **BLOCKED_NOT_READY_FOR_EXECUTION_REVIEW**. It records exact current source/model pins and missing work rather than presenting an incomplete package for authorization.

Next build the independent pool/breaker/retry/scaling/DNS reference workloads and bounded live driver/clock/ownership bridges, initially verified through fakes. Then add lifecycle evidence comparisons and raw artifact provenance, freeze exact fixtures/versions/repetitions/pass/invalidity/sample rules and budget, and finish the inactive receipt/ledger/launcher. Only a complete reviewed packet can be submitted for separate owner physical execution authorization. Do not activate Stage8 receipts or run old campaigns to fill this gap.

Full M4 real-backend workflow acceptance and M5 performance/accessibility, M6 security/OS containment and M7 production rehearsal remain open. No physical/native/live services, compilation, preflight, fitting, activation, commit or push occurred. Work remains uncommitted; takeover claim released.

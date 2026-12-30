# Region Lab v4 engineering integration

**Attempt consumed — 2026-11-29:** The v4 campaign completed all112 cells with valid collections but overall FAIL (29 pass/9 fail/4 inconclusive individual heldout comparisons). Do not rerun the historical launcher instructions below. See [measured result](REGION-LAB-V4-RESULT.md). Stage8 accuracy acceptance remains incomplete; diagnosis and fresh authorization are required before another attempt.

**Execution update — 2026-11-29:** One fresh v4 measured attempt is now authorized and unused. RAM preflight refuses (521MiB available;2048MiB required); no registration, services or traffic started. See [standalone readiness and command](REGION-LAB-V4-RUN-READINESS.md). Earlier engineering-only deferral statements below describe the prior verification checkpoint.

Verified2026-11-29. Engineering complete and local/uncommitted; no v4 campaign, fitting or acceptance measurement has run. productionCalibrated=false. The previous v3 run remains inconclusive and the previous v2 result remains FAIL.

## Exact approval

The owner explicitly answered "Approve v4 engineering only" for protocol.v4.proposed.json SHA2567b2a97f7cac4e3ec62cd6eb24cee2a4037825e99d0b4218c7235d333659f3694. approval.v4.json binds these bytes, protocolApproved=true and measurementExecution=deferred_by_owner. Frozen proposal text is historical intent; the receipt distinguishes engineering approval from execution permission. No consumed v3 authorization transfers to v4.

## End-to-end implementation

| File within calibration/region-lab | Function |
| --- | --- |
| lib/collector-v4.mjs | collectV4 plus pure validateTransportLifecycle; separate bounded client/transport maps, cutoff enforcement and immutable evidence snapshots. |
| lib/v4-method.mjs | Explicit method4 identity/profiles/pilot validity; reuse unchanged generative rules only through local v3 views. |
| lib/model-adapter-v4.mjs | Validate real lifecycle before fitting; methodVersion4 profiles and actual v4 protocol/fit hashes. |
| lib/model-adapter-v3.mjs | Shared private predictMeasuredEnvelope; default3 unchanged, v4 capture explicitly tagged4. |
| lib/v3-campaign.mjs and lib/v4-campaign.mjs | Versioned3/4 orchestration; preserve default v3 behavior, use v4 receipts/manifests and strict replay. |
| lib/protocol.mjs and lib/analysis.mjs | Exact v4 approval/source registration, no nominal validation plan before fresh fits, shared fresh-fit saturation references for v4. |
| cli.mjs | Explicit v4 command dispatch, v4 physical collector selection and lifecycle checks in recomputed physical validity. |
| run-approved-v4-campaign.ps1 | New exact-digest launcher; authorization/resource gate before build, registration or service startup; separate from old launchers. |

The paired arrival-plan format remains v3 because the SHA-based generator/root contract did not change. The private numerical engine remains region-lab-calibration-measured-v3 because its algorithm did not change. Overall calibrationMethodVersion/profile methodVersion and registration/fit/derived/measurement manifest formats are4. Inputs hash the actual v4 protocol and method4 profiles, never the temporary legacy validation views. No private calibration path was added to hosted API workers, public schemas or web routes.

## Transport semantics

Client outcomes end at their scheduled-arrival deadline exactly as before. A timed-out root stays timeout even if HTTP200 arrives later; no late latency enters successful percentiles. If no write occurred, preserve not_sent and invalidity. Admission checks the existing client cap and a separate1000-request transport cap before opening a request; no invisible agent queue or rate reduction.

A written request may finish its bounded HTTP response after client expiry so its connection can be reused. Keep it in transport accounting until EOF, error, cutoff or cleanup. Cutoff is min(root scheduled+deadline+drain, session warmup+test+drain). Header/data/EOF/error callbacks check this cutoff themselves, so delayed timers cannot record ordinary completion beyond it. The original global drain window is not extended.

Each raw root has first client terminal diagnostics and a separate transportLifecycle record with admission/start/end/source/status/error/cutoff. Forced closures and late errors remain visible; they never add or rewrite client outcomes. Responses retain the65536-byte cap. Idle keep-alive remains5000ms with explicit1000ms client safety buffer. Stop destroys outstanding requests and idle agent sockets; returned data is cloned so later callbacks cannot mutate saved evidence.

Replay validates lifecycle chronology, dense root identity, deadlines, statuses, write ordering, cutoff binding, bounds on recomputed peak intervals, terminal-count conservation, complete cleanup, byte caps and absence of hidden queues/post-terminal writes. Ordinary completions after cutoff and admission after deadline are invalid. Missing/invalid cached evidence cannot become valid merely because another stored summary says valid. Full physical validity and fitting still require original plan/config/clock/memory/lateness/root/path checks.

## Registration and analysis

The original sequence remains: authorization/source/resource checks, freeze8 pilot plus8 fit plans, operational pilots, fixed60s cooldown,8 fresh fits, frozen fit manifest, derive/freeze42 heldout plus54 saturation plans before use, then validation. No retries, heldout tuning or old-data refits. Analysis reconstructs summaries from saved records and verifies exact artifact/source/protocol/profile/plan hashes without rerunning predictions. Invalid collections remain inconclusive; another valid numerical failure retains precedence.

All14 frozen numeric/workload sections match v3. Additional lifecycle evidence does not loosen existing gates. Resource requirements remain2048MiB available before each cell,1536MiB during,4 CPUs, readable AC and original timing/lateness/conservation bounds.

## Verification and review

Full tooling244 passed,0 failed (v4-full-tooling.log), including all previous207 checks and37 new v4 checks. These are correctness/synthetic tests and short disposable loopback fixtures, not registered measurements. Source/compiled hashes of38 numerical files match the prior registered v3 snapshot. Therefore prior135 numerical checks and backend build/types/lint remain evidence for unchanged numerical code; no backend rebuild was repeated for this standalone .mjs work.

Checks cover late200 after timeout, reuse, separate transport admission after client expiry, omission priority, hanging-request cutoffs, late errors, byte overflow, synchronous connection errors, invalid configuration before traffic, monitor failure/cleanup, actual fixture pre-end/HTTP completion, saved-lifecycle tampering and response callbacks blocked beyond cutoff. Method/adapter/campaign tests cover actual v4 provenance, method4-only profiles, shared fit references, stage freezing, saved replay, cached invalidity, old-version behavior and deferred production guards.

Fault checks detected restoring old abort-at-deadline behavior, bypassing lifecycle checks, wrong provenance/prediction version and cached lifecycle safeguards. Restored tests pass. Independent collector review found a P1 chronology gap: late admission, pre-admission write and post-cutoff EOF were initially accepted. These guards and callback checks were fixed; the reviewer confirmed baseline valid and all three probes rejected. A second cross-review found no remaining actionable campaign/adapter/CLI issue.

Initial new Poisson smokes had insufficient or zero deterministic roots; fixtures were corrected before accepting their tests. A tight cold-start10ms timeout in the reuse smoke exposed scheduler sensitivity; its diagnostic scenario now uses40ms observation/100ms service while retaining all timeout assertions. The real fixture still tests10ms observation against40ms work. The stall test now scopes its EOF assertion to actually stalled responses, while retaining complete cleanup assertions. No existing test assertion was weakened.

Current launcher preflight refused with measurement deferral and587MiB available RAM. It started no build, registration, PostgreSQL or traffic. No registered v4 run exists. Old v3 raw byte hashes/receipt and approved protocol bytes are verified unchanged. Active sources intentionally differ from historical registration; do not reinterpret old evidence under new sources.

## Evidence and next step

Evidence: docs/audit/region-lab-calibration-2026-11-28/v4-integration-checks.json. Candidate full source manifest: v4-source-candidate.json, SHA256 6ad030cb6bab36b479f18d89e4bc214bd1546260dda65bcfbad04e8c98beb583.

Safe preparation commands from the repository root:

```powershell
node calibration/region-lab/cli.mjs v4 status
node calibration/region-lab/cli.mjs v4 preflight
node calibration/region-lab/cli.mjs v4 plan
node calibration/region-lab/cli.mjs v4 check
```

The launcher currently refuses execution. After separate explicit owner authorization, a fresh measured attempt must bind this method/source version and satisfy all gates. No passing pilot, absence of port exhaustion, numerical accuracy or production readiness is guaranteed by engineering tests. The finite transport cap can still be exhausted; every resulting omission remains invalid. Keep all failures and inconclusive evidence. No commit, push, deployment, paid service, model call or user-service/OS change was performed.

# Region Lab v3 methodology review

**Execution update — 2026-11-29:** One fresh v3 measured attempt is now authorized and unused. Preflight refuses on memory (630MiB available;2048MiB required). No registration, services or measurement traffic started. See [run readiness](REGION-LAB-V3-RUN-READINESS.md) for the standalone command and receipt-history explanation. Earlier deferred statements below describe the integration checkpoint.

**Current status — 2026-11-29:** The owner approved engineering integration and the separately corrected saturation seed packet SHA256 a6faddb9cf4fce7962e6952b64d53091d5f26221b000ed3d7d54db8cc8902eb9. Integration is verified; approval.v3.json keeps measurements deferred. See [integration and evidence](REGION-LAB-V3-INTEGRATION.md). Original proposal text below is historical: its inactive/approval-pending statements describe the earlier proposal checkpoint. Both original and corrected packets remain preserved; only the corrected packet is loaded by v3.

Status: proposal and isolated arithmetic helpers only. Not approved, not integrated, not executable by the active runner. Stage8 acceptance remains incomplete; the v2 measured verdict remains FAIL.

Exact proposed protocol: calibration/region-lab/protocol.v3.proposed.json
SHA256: 8b64ccce2bd023cae1203cbfaa3137e3f3ea43608d4ec702faa57901386376c8
Superseded v2 protocol digest: 9167c08da87b48d4d87a223476c579de7ddafaaafa233fe632ca6117124db221

## Decision requested

Approve this exact v3 method for engineering integration. This does not itself authorize a measured attempt. The existing protocol explicitly requires new review for material methodology changes. No v3 approval receipt or runnable v3 command has been created. The production/private engine and approved v1/v2 runner were not changed while preparing this packet.

## What changes and why

| Area | V3 method | Evidence addressed |
| --- | --- | --- |
| Client observation latency | Fit an empirical outside-handler observation-envelope channel using directly paired fitting-only durations; apply it once at client return | Microsecond dispatch processing did not represent client-observed HTTP/runtime latency. |
| Proxy delay | Fit actual request-delay/response-delay spans in separate directions from fresh healthy fits | A requested20ms timer was not an exact observed20ms duration. |
| Expired client work | Use a separately versioned retained-work policy with one client outcome and continued finite server work | Physical work continued after disconnect; v2 removed expired queued calls. The tested preview is a starting point, not the complete v3 engine. |
| Exogenous load | Generate one immutable root-ID/arrival-time plan per cell, consumed identically by physical and model sides | Same old nominal rate/seed produced different actual arrival streams/counts. |
| Saturation ladder | Derive one shared reference from fresh fitting service means, then freeze the same six relative rungs for both sides | Nominal workMs did not reflect actual PG service duration. |
| Operational readiness | Eight known-rate instrumented pilot cells before fitting, with no acceptance/fitting use | Original pre-write transport failures need actual codes; a full repeat should not proceed through known operational failures. |

## Exact client-latency boundary

For each successful fitting root, record the server's request-handler entry and a matching boundary immediately before response.end(payload), after constructing its payload. Both server timestamps are in the same monotonic clock. Client timestamps run from the PREDECLARED scheduled arrival to complete response-body receipt in the client clock.

observationResidualMs = (clientCompletedMs - clientScheduledMs) - (serverPreEndMs - serverReceivedMs)

This subtracts the complete nested server interval, including its waiting/processing/proxy time. It does not estimate server queue wait from a mean or add a fitted heldout offset. Different process clock origins cancel because only within-clock durations are subtracted. Negative, nonfinite, unmatched, duplicate, inverted or out-of-domain data invalidates fit; no clamping or trimming. Every sent fitting root must have a successful2xx client outcome and the matched interval, otherwise the fit is inconclusive. Channels need200..10000 samples; all-zero unresolved channels remain invalid. Original processing/root/path lineage checks still apply.

The resulting distribution includes issuance lateness and outside-handler HTTP/runtime costs of this controlled test. It is not intrinsic application CPU demand or geographic network delay. A combined roundtrip duration cannot identify each direction. V3 therefore DOES NOT invent a half-forward/half-return split: it applies one sampled nuisance duration at the client-return observation boundary without holding a server processing slot. Client deadlines continue while a return is pending. It must report pending client returns separately from unfinished server work.

This placement does not reproduce physical forward-leg jitter's effects on admission/bursts. Independent marginal resampling does not preserve correlation or identify GC/JIT/OS causes. These are explicit model approximations that may still fail heldout checks; this proposal cannot guarantee calibration success.

For HTTP202 queue responses, the server pre-end is the enqueue-acceptance boundary. Detached worker/ACK durations do not enter the foreground residual. No extra IPC residual channel is added here, avoiding another subtraction with potentially overlapping queue/service spans.

## Proxy and deadline policy

Use actual fitting-only proxy-request and proxy-response spans, separately for primary/fallback healthy exposures. Represent them in the private fixture mapping as directed empirical delay channels, count each once, and keep local links zero. The full server interval already includes those proxy delays, so the outer observation complement cannot count them again. These remain application timer distributions, not packet/network/geographic calibration.

The retained-work preview already tests client notification once, continued FIFO/downstream work, finite debt, budgets, admission failure and outage abort. Integration must extend it to distinguish server work completion from an outstanding observation return. Detached jobs keep their separate delivery/deadline semantics. Foreground retries remain disabled. Public v1, approved v2, hosted jobs and DTOs remain unchanged; v3 needs a distinct private engine/schema version and strict input/result provenance.

## Paired traffic and fresh seeds

Use the existing physical SHA-based stage8-arrivals-v1 Poisson generator once. Freeze a plan with exact cell/config/seed/timing, ordered root IDs and numerical offsets plus SHA256 before either consumer runs. Feed the identical plan to the model and physical collector; do not replace it with observed send times or the model's old RNG stream. Track actual send lateness exactly as before. Root IDs must be preserved in results rather than matched only by floating-point arrival equality. A duplicate/tied time or budget excess invalidates the plan; no thinning or invented jitter.

Fresh fitting seeds:41, plus43 for healthy fallback. Fresh acceptance repetitions:1103/2207/3301. Old fitting/acceptance seeds11/12/101/202/303 are not new calibration data. Known202/303 remain allowed ONLY in the operational reproduction pilot. The families and rates are already known from design/debugging; these are fresh random realizations, not unseen architectures. Routing/cache/service choices remain independently seeded unless explicitly changed in a later review.

Root count<=50000 follows the physical fixture limit. Per-stage/profile/model sample and6MiB input limits remain binding. Derive and store full plans; both sides must validate the same hash. No fitting profiles, nuisance samples or result selection from the failed v1/v2 traces.

## Shared saturation references

The following formula is approved before fitting; only its fresh fitting inputs are unknown:

- Single: slots*1000/meanMs(app).
- Equal-weight replicas: min_i(replicas*slots*1000/meanMs(app-i)). This protects against the slower partition, rather than assuming ideal sum capacity.
- Pool: slots*1000/meanMs(db).

Apply0.7/0.8/0.9/1.0/1.1/1.2 to that one reference and use the SAME absolute rates for model and physical sides. No rounding, independent normalization, learned heldout threshold or opportunistic extra rung. A mean-based reference is a grid scale, not a measured capacity claim. Missing/nonmonotone brackets remain inconclusive. Enforce the existing20000rps engine bound and root/input budgets; do not clip a derived rate to fit.

After fresh fitting, freeze the profiles; then exclusive-create a derived validation manifest containing the references and all96 heldout/saturation cell configurations and plan hashes BEFORE any heldout prediction/measurement. Initial registration records the generative method and fit/pilot plans; do not mutate it after seeing results.

## Operational pilot and run size

Eight pilot cells: replicas220rps, pool220rps, cache200rps and cache550rps, each at seeds202 and303. Each uses the original10s warmup/30s measurement/1s deadline/3s drain and normal resource gates. No numerical prediction or fitting uses their data. On an operationally invalid cell, retain it and stop before fitting; any source repair then needs a new registered attempt, not resume. Correctly sent overload503/429 and client-deadline outcomes are not pilot failures merely because the system is overloaded. Initial request creation/request/response errors, unsent roots, excessive lateness, missing data or violated memory/cap/cleanup requirements are pilot failures. Later errors caused by an already-recorded intentional client deadline are diagnostic, not a second primary transport failure.

After eight valid pilot cells and fixture cleanup, use a fixed60s quiet cooldown and recheck the same gates. Pilot success cannot rule out cumulative later failures; every main cell still faces the original validity checks.

Then run the original-size acceptance matrix:8 fresh fits,42 heldout cells and54 saturation cells. Maximum total is112 cells INCLUDING the pilot, rather than104. Allow roughly an hour plus build/startup/analysis; actual duration depends on the host. Resource gates remain2GiB before a cell,1.5GiB during, readable AC connected and the original CPU/timing/conservation requirements. No automatic retry.

## What stays unchanged

All numeric throughput/latency/error/outage/saturation pass tolerances, sample sufficiency, memory/CPU/lateness/cap rules, deadline/warmup/measurement/drain settings, seven-family accuracy scope and all-case failure precedence match v2. Tests compare the rules/validity/timing objects exactly. Every invalid/failing case remains visible. Prior evidence stays intact; no retrospective pass, production profile promotion, cloud deployment, paid service or model call.

## Current evidence and remaining engineering

Eight new design-helper tests cover nested-duration clock-offset invariance and cancellation of included waiting, refusal of invalid/negative observations, shared measured-demand references, slowest replica partition, reference budgets, deterministic immutable common plans and loader exclusion.142 total tooling checks pass. An in-memory removal of the negative-residual guard fails; restored suite passes. These are design/math tests, not measured evidence or full v3 integration. Existing numerical/build verification remains from the prior repair because no engine source changed in this proposal step.

After approval, implement actual pre-end span capture and root matching, shared-plan injection/validation, private observation/proxy channels, return-vs-work accounting, staged registration and the pilot gate. Verify strict bounds, old-version replay invariance, codec/provenance, numerical conservation and deliberate faults before asking to authorize one fresh measured attempt. The CLI currently rejects v3 and there is no approval.v3.json. Do not use a v2 launcher expecting this proposal.

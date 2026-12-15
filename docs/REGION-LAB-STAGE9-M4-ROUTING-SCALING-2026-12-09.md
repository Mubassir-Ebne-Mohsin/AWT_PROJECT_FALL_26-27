# Stage 9 M4 autoscaling, DNS and workload wiring — 2026-12-09

**Source-only checkpoint verified. M4 ACTIVE; Stage9 INCOMPLETE. Physical live-driver qualification is NOT complete.**

## Delivered

Nine additive files under calibration/region-lab/stage9-qualification: reference-io.mjs, manual-runtime.mjs, reference-scaling.mjs, reference-dns.mjs, reference-scaling-dns.test.mjs, reference-workload.mjs, reference-workload.test.mjs, async-driver-qualification.mjs and its test. All ten earlier source/test pins remain unchanged. No production engine policy implementation is imported by the independent references. Solo author self-review; no independent-review claim.

Autoscaling independently integrates past READY busy-slot/available-slot time, handles desired/starting/ready/draining populations, bounded steps and stabilization, startup, clean/forced draining and admission blocked by an active outage. Constant startup demand is supported. Force cleanup continues across callback failures. This models controlled slot behavior, not CPU, memory or Kubernetes.

DNS independently models bounded selected cohorts/operations, explicit ordered candidates, consecutive authoritative health observations, cached warm/cold answers, strict TTL expiry, completion-anchored clamped TTL, coalesced lookup, original deadlines, cancellation/orphan refresh and opt-in application routing. Constant lookup demand is supported. It never consults fallback when not opted in. This is not a public DNS implementation or proof of ISP resolver behavior.

The bounded manual clock explicitly identifies itself OFFLINE_FAKE, orders time/priority/sequence, tracks cancellation and enforces event/pending/journal count caps. No real timers/listeners/processes are started by these tests. Reference I/O requires deferred cancellable timers and a monotonic clock.

## Workload wiring

All seven families are composed: healthy pool, pool pressure, breaker/shared retries, autoscaling ramp, DNS without fallback, DNS with fallback and all-five. The candidate offline fixtures include real integrated ramp and burst arrival shapes, a scripted primary deployment outage and separate application detection/switch/failback clocks. Each family has a1000-root offline integration case; additional small adversarial cases verify deadlines, ownership, replay and orphan processing. Seed4721 labels these deterministic constant-demand fixtures; no stochastic/cloud generalization is claimed.

The driver publishes ownership before initializing resources and checks exact immutable root identities/schedules/deadlines. FIFO pumping occurs before new arrivals. App processing occupancy survives a root timeout until service completion; DB work retains its pool lease while physically represented service continues. Deployment outage also stops orphan app processing. Cleanup runs all owned resources best-effort; force and normal outcomes remain distinct. These factories explicitly reject live runtimes. Constant configuration values are inspectable through referenceFamilyConfig; exact engine scenario/profile/network mapping is still required before numerical qualification. All-time reference snapshots must not be compared blindly with measurement-window engine counters; per-window lifecycle comparison remains to implement.

## Driver qualification boundary

The new asynchronous qualification bed exercises injected providers only. It verifies identity of the published/returned owner, acquisition-closure and verified-empty accounting, cancellation before/during acquisition/work, hung preparation, normal stop/accounting timeouts, reserved emergency time inside one original cleanup cutoff, emergency hangs and refusal to free capacity on unverified cleanup. Foreign ownership is a failure and blocks capacity release. It rejects live runtime providers before prepare. Every result keeps physicalProvenanceVerified:false and acceptance:false.

This is NOT a concrete HTTP/native/process host, does not prove supplied accounting against the OS and does not implement physical clock/provenance qualification. No live-driver acceptance is claimed. A concrete live provider and its failure/cleanup evidence are still necessary. The existing inactive packet remains blocked; no receipt/registration/ledger was activated or rewritten.

## Verification

Final **91/91** offline tests passed (52 prior plus39 new), zero skips/failures. Baseline39 new tests precedes **17/17** syntax-valid source faults, all failures classified AssertionError, repository bytes unchanged. Faults cover early readiness, outage admission, forced-abort reason, cooldown, TTL boundary/anchor, fallback opt-in, single-flight, early app release, mutable arrivals, layered fallback clocks, cleanup-cutoff reset, acquisition closure, owner replacement, unverified cleanup, event priority and synchronous timers. Initial successful logs and self-review hardening results retained.

Stage8 frozen protocol verification passes17 source pins, manifest3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183; productionCalibrated:false unchanged. Full19-file qualification inventory and preserved10 prior pins are in [verification.json](audit/region-lab-stage9-m4-routing-scaling-20261209/verification.json).

## Remaining before physical authorization

1. Implement the concrete bounded live host/transport, monotonic epoch mapping, actual resource/ownership/acquisition-closure proof and emergency control. Qualify its logic through injected faults before any physical experiment.
2. Bind exact numerical scenarios/profiles/network/operation semantics to each reference configuration and implement measurement-window/lifecycle evidence comparison, raw artifact lineage and sample validity. Offline family wiring alone is not measured model agreement.
3. Freeze exact fixtures, identities/repetitions, host/runtime/resource/power requirements, metric-specific scope/pass/invalidity/sample rules, source inventory and total execution budget; complete the inactive receipt/registration/one-attempt ledger/launcher and review it.
4. Request separate owner authorization for the exact reviewed physical packet. Only then collect and analyse physical evidence, preserving all failures/inconclusives. Do not reuse old Stage8 authorization.

No live services, physical/native execution, compilation, preflight, fitting, activation, measurements, commit or push. User services/data untouched. Work remains uncommitted; claim released. M4 real-backend workflows and M5–M7 gates remain open.

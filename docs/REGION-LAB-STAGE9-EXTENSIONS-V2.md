# Stage 9 V2 — bounded model extensions and implementation sequence

Planning revision 2026-12-07. Requested by the owner after the S9-M1 readiness audit. **Design proposal: no implementation, model validation or measured acceptance has occurred.** This supplements the controlling [Stage 9 scope](REGION-LAB-STAGE9-SCOPE.md); seven milestone IDs remain unchanged.

## 1. Intended release and boundaries

Deliver the advanced regional editor for the existing twelve types and five explicitly modeled additions: database connection pooling, circuit breakers, retry budgets, autoscaling and DNS-aware failover. These additions change numerical behavior; they are not cosmetic UI work. Stage 8 remains accepted only for its frozen version and controlled workloads. Do not claim the new features were covered by that campaign or silently promote fitted profiles.

| Addition | Representation | First-release boundary |
|---|---|---|
| Connection pool | Explicit resource associated with database access, shown on the canvas | Pool acquisition/setup/reuse/lease lifecycle for primary-database calls; no full PgBouncer or SQL transaction emulator |
| Circuit breaker | Policy attached to a dependency/upstream scope, displayed as a badge/inspector section | Closed/open/half-open behavior with explicit failure/probe rules; no automatic service mesh |
| Retry budget | Scoped policy shared by the configured caller/dependency traffic | Bounds extra attempts; complements current idempotency, attempt/deadline and backoff limits |
| Autoscaling | Controller attached to one eligible scalable deployment | Slot-utilization-driven replica changes with delayed readiness; no real CPU/VM/Kubernetes orchestration |
| DNS failover | Origin resolver/cohort plus DNS routing configuration | Cached endpoint answers, TTL and observed health; no public DNS or universal resolver prediction |

Avoid a misleading count of '17 request-processing components': these are twelve existing types plus a resource and four policies/controllers/routing features. Visual associations must remain distinct from request edges.

## 2. Stable delivery sequence

| Milestone | Deliverable | Exit evidence |
|---|---|---|
| **M1 (complete)** | Source readiness audit and V2 scoped plan | Audit inventory preserved; V1 scope archived; V2 changes checked; no implementation claim |
| **M2** | Extension contracts first; typed regional editor model, command history, canvas/palette/region interactions next | Reviewed units/state machines/limits and V1 compatibility fixtures; graph commands and save/reopen round-trip; unavailable extension controls clearly disabled |
| **M3a** | Connection-pool model and inspector | Resource conservation, acquisition ordering/timeouts, downstream capacity and setup tests |
| **M3b** | Circuit-breaker policy and inspector | State-transition, concurrent completion, open rejection and half-open probe tests |
| **M3c** | Shared retry-budget policy and inspector | Extra-attempt accounting, deterministic jitter, deadline/idempotency and exhaustion tests |
| **M3d** | Autoscaling controller and inspector | Observation/startup/readiness/stabilization/draining tests and replica/event bounds |
| **M3e** | DNS-aware failover model and inspector | Resolver/TTL/lookup/health timeline tests, cache expiry and no-double-delay checks |
| **M4** | Full private workflow, richer result evidence and compositional qualification | Correct snapshots/hashes, comparison/export contracts; mixed-feature cases and separately authorized controlled acceptance |
| **M5** | Smoothness, usability, accessibility and browser acceptance | Defined hardware/graph fixtures and measured interaction performance; desktop/mobile/theme/keyboard/error journeys |
| **M6** | Security, recovery, admission and per-job OS protection | Ownership/CSRF/abuse/lease/cancel/crash tests, real release-target containment and cleanup evidence |
| **M7** | Production/operations/isolated whole-stack rehearsal and closure | Final build/image/source pins; migration/restore/rollback and real-auth journeys; independent release review |

M3a–M3e are fixed subtasks of M3, not five new Stage 9 milestones. Finish and report one task before the next. Prototype visual performance during M2 so a slow foundation is found early; final M5 acceptance repeats on the integrated editor. Basic numerical and security regressions run throughout, not only at the end.

## 3. M2 contract decisions that must precede implementation

- Version the scenario, engine adapter and result wire format where necessary. Old V1 saves/runs remain readable; old inputs stay on the old adapter. New controls use strict additive schemas, never permissive unknown properties.
- Define default-disabled behavior and preserve old outputs and seeded randomness when all extensions are absent. Give new stochastic mechanisms independent deterministic random streams; adding an inactive policy must not shift existing samples.
- Define simulation-time units, time origin, priority at simultaneous deadline/completion/controller/cache events and warmup/measurement/drain behavior. Client deadlines are not silently reset by DNS, pool waits or retries.
- Freeze bounded numbers for pools, waiting requests, controllers, resolver cohorts, retries/probes and controller/TTL timers. Derive worst-case event/admission/result growth including repetitions and paired sides before accepting a run. Retain original budgets unless a separate reviewed change is required.
- Separate geometry/panel preferences from numerical configuration. Pool/controller/policy/TTL changes belong to numerical identity; labels and canvas movement do not. Version profile provenance and serialization explicitly.
- Map request edges, client routing, pool associations, controller associations and replica relationships distinctly. Extend server validation intentionally for pool resources; existing V1 graph/profile rules must not be relaxed accidentally.
- Define result counters and conservation laws before implementation. Every request has one terminal outcome; resource leases, replica instances, breaker probes and retry tokens have auditable lifecycle/accounting.
- Define comparison compatibility: equivalent workload/seed/model context is required for numerical deltas. Policy changes may be the intended experimental variable but must be disclosed, not omitted from hashes.

## 4. Connection-pool resource (M3a)

Proposed controls: label/target association, maximum connections, initial ready connections, bounded acquisition queue, acquisition timeout and connection-setup time distribution. Exact ranges and permitted topology are settled in M2, not invented by the UI.

Behavior: wait for a reusable connection or bounded new setup; reserve it for the configured downstream call; return/release it when the modeled work actually stops. Database processing slots remain a separate resource. Waiting for a pool and waiting at the database are distinct; do not count either wait or network delay twice. Root timeout does not free a connection while its modeled downstream work continues. Define cancellation explicitly.

Results: acquisition wait distribution, acquisition timeouts/rejections, ready/in-use/connecting counts, setup count, occupancy and maximum waiting depth. Do not invent session/transaction semantics without modeling them.

Acceptance examples: one connection serializes two calls; two connections permit two leases but cannot exceed DB slots; setup delays first availability; timeout removes the waiter correctly; cancellation and failure return exactly one lease; all connection-state counts reconcile at cleanup/drain.

## 5. Circuit breaker (M3b)

Proposed controls: attachment scope, failure classification, bounded rolling observation window/minimum sample count, failure threshold, open duration, maximum half-open concurrent probes and close/reopen criteria.

Behavior: open rejects new dependency attempts without occupying downstream capacity; half-open permits bounded probes. Concurrent in-flight work and completions at a state transition have explicit rules. Breaker-generated rejections do not accidentally feed a self-sustaining failure loop; retry interaction is declared. This policy differs from rate limiting.

Results: state timeline, transitions, admitted/rejected attempts, probe results and time open. Tests cover exact thresholds/window boundaries, concurrent failures, recovery, deadline ordering and bounded probe volume. No instant cancellation or healing is implied by changing breaker state.

## 6. Retry budget (M3c)

Proposed controls: shared scope, permitted extra-attempt fraction, bounded burst allowance, initial allowance and supported jitter strategy; reuse existing maximum attempts, backoff and deadline bounds. Define token refill/rounding/time boundaries prospectively.

Behavior: first attempts and retries are counted separately; only permitted extra attempts consume retry allowance. Each retry still needs remaining root deadline and idempotency. Budget exhaustion suppresses additional work and records the correct failure outcome. All callers in a declared scope share the budget rather than receiving fresh allowance per request.

Results: original requests versus attempts, amplification ratio, granted/suppressed retries and token/budget exhaustion. Analytical tests cover initial/empty buckets, concurrent use, no-deadline-left, no double token consumption, breaker rejection interaction and deterministic jitter. No safety claim from retry count alone.

## 7. Autoscaling controller (M3d)

Proposed controls: eligible deployment, minimum/maximum replicas, target **modeled busy-slot utilization**, metric observation/window intervals, scaling step limits, stabilization intervals and replica startup/readiness delay.

Behavior: decisions use observed history, not future arrivals. Desired, starting, ready and draining capacity are separate. New replicas serve nothing before readiness. Scale-down drains existing work under an explicitly bounded policy; it must not erase requests or cause an infinite wait. Scaling cannot silently repair an outage that affects the whole modeled deployment. Guard against controller oscillation and small timer intervals exhausting event budgets.

Results: metric samples, decisions/reasons, desired/ready replicas, pending startups and capacity over time. Tests cover startup lag, stable demand, sudden bursts, min/max/step limits, stabilization, draining and outage interaction. Slot occupancy is not a CPU percentage; real CPU/memory-based HPA and node scheduling remain outside this release.

## 8. DNS-aware failover (M3e)

Proposed controls: bounded origin resolver cohorts and shares, initial cache state, answer TTL, DNS lookup-time distribution, endpoint selection and health observation/recovery intervals/thresholds. Cohort simplification and limitations must be visible.

Behavior: retain cached answers until their modeled expiry even when authoritative health changes. Refresh only under declared lookup/cache rules; DNS availability is an explicit assumption. Existing in-flight requests are not rerouted retroactively. Separate DNS health/answer updates, resolver caching and application fallback detection: no double-charging one delay under two labels or silently turning ordinary fallback into DNS fallback.

Results: lookups/cache hits/refreshes, cached endpoint changes, requests sent to stale answers and regional recovery timeline. Tests cover before/at/after TTL expiry, staggered cohorts, health change before expiry, query delay versus root deadline and failback. Controlled synthetic resolvers validate this declared model, not every public resolver or worldwide geography.

## 9. Numerical validation and combined experiments (M4)

First run hand-calculated/event-order tests and deliberate fault checks for each feature. Then test disabled-feature parity, isolated enabled behavior and a small preregistered combination matrix, including:

1. A constrained database pool under a traffic burst: separate pool waiting from database waiting.
2. A slow external dependency with breaker plus retry budget: expose load amplification, rejected work and recovery probes.
3. A traffic ramp with autoscaling: reveal readiness lag and bounded capacity recovery.
4. A deployment outage with resolver caching and application fallback: expose distinct cache and health/switch clocks.
5. A bounded all-five scenario: verify cross-feature accounting, deadlines, termination and usable results.

These are planned scenarios, not passing tests or an authorized measured campaign. Before physical collection, prepare one consolidated controlled-extension qualification plan specifying hardware/software, exact versions, fixture behaviors, repetitions, separation of fitting/held-out data if fitting occurs, metric/sample/invalidity rules, budget and pass thresholds. Obtain authorization for that exact execution plan. Run in isolated resources, retain every failure/inconclusive and stop/retry according to the authorization; no best-run selection or threshold changes after seeing results.

Reuse Stage 8 infrastructure and applicable historical fixtures where feasible, without changing their bytes or declaring all new features calibrated by the old pass. Prefer targeted extension evidence over automatically repeating the full 166-cell campaign after each edit. Analytical correctness and measured fixture agreement are reported separately. Accuracy claims extend only to the tested controlled operating ranges; otherwise retain explicit assumption/model limitations.

## 10. Editor and result experience

Keep a searchable palette, central regional canvas and contextual inspector. Preserve the detailed existing-component fields, traffic/network controls and complete save/run/cancel workflow. Distinguish data-path components from policy/controller badges and routing overlays.

Canvas foundation: pointer-following movement, animation-frame viewport updates, bounded rendering, one command per gesture, selection/connection editing, pan/zoom/fit, keyboard alternatives, undo/redo and responsive property entry. Do not run the simulator on pointer moves. Use collapsible/resizable panels. Target 60 fps on declared supported hardware, with objective frame/input-latency fixtures and pass criteria set before performance acceptance; do not promise universal 60 fps now.

Extension inspector examples: pool capacity/acquisition timeout; breaker state rules; shared retry allowance; autoscaling target/startup/stabilization; DNS TTL/resolver settings. Inputs show units, bounds, explanations and unsupported choices. New effects are unavailable until implemented and tested; a disabled panel must not be mistaken for a working simulation.

Results add linked component highlights and policy/controller timelines derived from saved telemetry. Playback is an illustration, never live physical traffic. JSON/PDF include all new inputs, model/contract/profile versions, run lineage and limitations. Existing comparison/histogram/region/component/operation views and private export controls remain.

## 11. Scope control and completion

Excluded: pub/sub and streams, application cache TTL/eviction/stampedes, distributed writes/DB promotion, network partitions, real Kubernetes/cloud provisioning, new CPU/RAM hardware-equivalence models, provider pricing/AI work and commercial/global accuracy promises. Optional minimap/multi-select/alignment/auto-layout enhancements cannot replace mandatory numerical or release checks.

Stage 9 completes only when M1–M7, including five extension contracts/models and applicable controlled acceptance, have passed their declared gates and independent final review. The hosting/security/resource/recovery tasks are retained rather than displaced by new components. No implementation or physical experiment is authorized merely by this document.

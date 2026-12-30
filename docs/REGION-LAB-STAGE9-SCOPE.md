# Region Lab Stage 9 — fixed scope and acceptance checklist

Version 2, revised planning baseline 2026-12-07 at the owner's request: add connection pools, circuit breakers, retry budgets, autoscaling and DNS-aware failover. Version 1 is preserved byte-for-byte in `docs/audit/region-lab-stage9-20261207/stage9-scope-v1-preserved.md`. **Current status 2026-12-09: M1/M2 COMPLETE for declared audit/editor scope; M3a–M3e COMPLETE for development/offline scope; M4 ACTIVE; M5 PARTIAL; M6–M7 PENDING. Stage 9 INCOMPLETE.** The original V2 planning baseline is retained below; this status reconciliation links later implemented work without changing exit criteria or granting physical execution authorization. Latest checkpoint: [M4/M5 report](REGION-LAB-STAGE9-M4-M5-CHECKPOINT-2026-12-09.md). Unchecked items are full milestone/release exits; some have partial development evidence.

Stage 8 remains COMPLETE for controlled local fixtures (`productionCalibrated: false`). Its protocol, source pins, receipts, raw failures, accepted evidence and thresholds are preserved. Any later numerical change is additive/versioned and must demonstrate its applicable analytical, regression and controlled-fixture compatibility; never edit frozen campaign evidence to make it pass.

## Product outcome

A signed-in user can construct a regional system on a canvas, configure supported components and traffic, save a private revision, run/cancel a simulation, inspect regional/component/network-related effects, modify it, compare saved results and export the exact inputs/results. Public visitors see the introduction; private identifiers remain owner-only.

The release includes the existing twelve component types plus one explicit connection-pool resource, circuit-breaker/retry policies, an autoscaling controller and DNS-aware routing. These are five numerical extensions, not five interchangeable request-path boxes. Their bounded design, sequencing and acceptance gates are defined in [REGION-LAB-STAGE9-EXTENSIONS-V2.md](REGION-LAB-STAGE9-EXTENSIONS-V2.md).

One editor model supplies both the visual controls and advanced JSON. No displayed control may silently be ignored. Unsupported concepts are explicitly rejected or unavailable. Illustrative motion must never be presented as real infrastructure traffic or a newly measured result.

## Fixed milestone ledger

| ID | Work and exit criteria | Original task mapping | Status |
|---|---|---|---|
| S9-M1 | Evidence-backed source audit, component/property inventory, fixed checklist and release blockers; source anchors/hashes verified. | 1 | COMPLETE (source-only) |
| S9-M2 | First define versioned contracts for all five extensions, editor/engine adapters and bounded event semantics; then build the regional canvas, palette, graph/region commands, pan/zoom/fit and undo/redo. Preserve V1 compatibility. | 2 + V2 contracts | COMPLETE (declared editor/contracts scope) |
| S9-M3 | Typed controls for the twelve existing components; implement/test the five numerical extensions one at a time (M3a–M3e) and their property controls. | 3 + V2 model extensions | COMPLETE (M3a–M3e development/offline scope) |
| S9-M4 | Integrate private workflows, version-aware comparisons/exports and pool/breaker/retry/scaling/DNS results; verify combined behavior and conduct separately authorized controlled extension acceptance. | 4 + extension qualification | ACTIVE — controlled and real-stack acceptance pending |
| S9-M5 | Smooth canvas performance, responsive themes, keyboard/touch/focus/reduced motion and complete state handling; measured browser evidence on declared hardware. | 5 | PARTIAL — functional controls verified; measured/full a11y pending |
| S9-M6 | Owner/auth/input/abuse verification; idempotency/restart/cancellation/lease correctness; OS resource containment and cleanup evidence. | 6, 7, 8 | PENDING |
| S9-M7 | Production builds/configuration/CI, migrations, operational runbooks, isolated whole-stack browser/restore/recovery rehearsal and final release decision. | 9, 10, 11 | PENDING |

Milestone count stays **seven**. Findings and implementation subtasks attach to these IDs; they do not restart the numbering. New requested capabilities or changed numerical methodology need a documented scope change. Each milestone receives its own results/evidence and status update after work, matching the owner's request. No invented percentage or calendar completion estimate.

## S9-M2: canvas and graph acceptance

- [ ] Component palette exposes all twelve existing types with clear names/icons and keyboard-add equivalent to dragging. V2 pool/controller/policy affordances are distinct; any unfinished numerical extension is clearly unavailable, never an apparently working decoration.
- [ ] Define V2 schemas, defaults, state transitions, event ordering, resource accounting, outputs, old-save compatibility and extension event/admission budgets before numerical implementation. Complete the design checklist in the V2 extension plan.
- [ ] Add/select/move/duplicate/delete components; edit labels and assign a valid region. Selection synchronizes with properties. Grouped region areas clearly show placement; moving across them changes the explicit region assignment through a validated command.
- [ ] Pan, zoom, fit-to-view and focus selected component; positions persist through save/reopen. Layout-only edits do not change the numerical input identity.
- [ ] Create/select/edit/delete request edges with direction, operation selection, sync/async mode and dispatch/weight. Invalid targets, cycles, duplicate edges, dangling references and illegal queue/replica connections are rejected with useful messages.
- [ ] Client-to-entry arrows represent routing, not ordinary request edges: the engine forbids graph edges involving clients. Replica-primary associations must also respect their distinct engine meaning.
- [ ] Deletion/region movement checks affected routes, profiles, network matrix, operation references and outage targets. Repair atomically or explain what must change; no silent dangling state.
- [ ] Undo/redo covers graph/property/scenario commands and complete drag gestures. Buttons and shortcuts do not intercept text-field editing.
- [ ] Reuse existing visual primitives only behind a regional adapter. Keep ordinary Designs working with its own schema/catalog and limits; no direct legacy `EditorSession`/capacity model substitution.
- [ ] Positive round-trip and deliberate invalid-graph checks; no simulation run is necessary merely to place a node.

## S9-M3: supported component and property inventory

Existing settings use `component-input.ts`, `regional-input.ts`, `regional-scenario.ts` and server admission as authority; new settings require an additive reviewed V2 contract and adapter. Preserve existing V1 validators and saved snapshots. Typed fields show units and constraints; validate client-side for feedback and server-side for authority. The common service fields are service-time distribution (constant/exponential/lognormal and valid parameters), service slots per replica and waiting capacity.

| Canvas component | Type | Required meaningful controls / constraints |
|---|---|---|
| Clients | `client` | Label/position/region; regional traffic share and per-operation route configuration. No server capacity or invented CPU control. |
| CDN | `cdn` | Common service fields, hit ratio, hit-time distribution, scalable replicas. No commercial CDN accuracy claim. |
| Load balancer | `lb` | Common service fields, scalable replicas; outgoing dispatch belongs to edge semantics. |
| API gateway | `gateway` | Common service fields, rate-limit RPS/burst, scalable replicas. |
| Application server | `app` | Common service fields, scalable replicas. |
| Cache | `cache` | Common service fields, hit ratio, hit-time distribution, scalable replicas. No unsupported TTL/eviction switch. |
| Primary database | `db` | Read/write service-time distributions, slots, waiting capacity; exactly one primary, single-resource replica count. |
| Read replica | `replica` | Primary association, common service fields, replication-apply distribution; single resource; reads only. |
| Queue | `queue` | Maximum depth, acknowledgement distribution, overflow policy, delivery attempts/redelivery delay; single resource; async inputs and one scalable worker deployment. |
| Worker | `worker` | Service-time distribution, slots, scalable replicas; waiting capacity fixed at zero; consumes exactly one queue. |
| Object storage | `storage` | Read/write distributions, slots, waiting capacity, aggregate bandwidth; single resource. |
| External service | `external` | Common service fields, rate-limit RPS/burst; single resource. No live provider call. |

- [ ] Custom profile editing has explicit provenance. Editing a trusted reference/measured profile creates a custom fork and updates the intended deployment reference; never forge a registry profile or retain a measured label for changed values. Shared-profile scope must be visible before applying changes.
- [ ] Workload controls: baseline RPS, constant/Poisson arrivals, warmup/duration/drain, ordered schedule/multipliers, regional shares totaling 10,000 bps, read/write operation shares totaling 10,000 bps, deadlines, payload sizes, idempotency and bounded retries.
- [ ] Regional controls: active region set, complete directed network matrix including local pairs, delay distribution and bandwidth with provenance; explicit/nearest-healthy routing, primary/fallback entries, detection/switch/failback clocks and recovery policy.
- [ ] Global/per-region p95 and error targets; seed/repetitions; baseline/outage/paired mode. Supported outages affect application deployment nodes (`app`, `lb`, `gateway`, `cache`, `worker`) in one selected region, within the run window. No DB promotion, whole-region outage or network-partition promise.
- [ ] Property, invalid-input and deliberate ignored-field tests demonstrate that numerical changes affect the appropriate model behavior; layouts do not. Profiles/delays remain honest assumptions unless explicitly qualified evidence applies.

### V2 numerical additions (implemented/offline-verified; controlled acceptance remains M4)

- [ ] **M3a connection pool:** finite reusable connections, acquisition waiting/deadline, setup and downstream resource accounting; pool occupancy and wait results.
- [ ] **M3b circuit breaker:** deterministic closed/open/half-open state, configured failure criteria, probe limits and explicit rejection results.
- [ ] **M3c retry budget:** shared scoped token allowance for extra attempts, bounded jitter/backoff and retry-amplification/suppression results; retain idempotency/attempt limits.
- [ ] **M3d autoscaling:** modeled service-slot utilization metric, observation/stabilization, bounded desired/starting/ready replicas and readiness delay; no CPU/Kubernetes equivalence claim.
- [ ] **M3e DNS failover:** explicit resolver cohorts, cached answers and TTL, bounded DNS lookup and observed health/routing behavior; distinguish DNS caching from application failover clocks.

Each subtask requires source review, analytical/event-order tests, negative/mutation evidence, disabled-feature parity and property-to-model checks before the next extension. Detailed properties and exclusions are in the V2 extension plan.

### Existing ceilings to retain

| Boundary | Current contract/policy |
|---|---|
| Graph | 2–36 nodes, up to 120 request edges; 1–3 active regions from `us-east`, `eu-west`, `ap-south`; exactly one client per active region and one primary database |
| Profiles/operations | Up to 36 profiles, 1–8 operations; all profiles validated, including unused ones |
| Traffic | 0–20,000 baseline RPS; schedule multipliers 0–10, 2–32 knots; these are syntax ceilings, not a promised executable capacity |
| Run | 10–3,600 measurement seconds, 0–120 warmup seconds, 1–60 drain seconds; 1–5 repetitions; seed 0–4,294,967,295 |
| Requests | 1–60,000 ms deadline, within drain; up to 3 attempts and idempotency required for retries |
| Scenario | 90 KiB server JSON allowance plus admission estimate; distinguish this from any separately bounded whole exported file |
| Execution | 2,000,000 events, 200,000 pending events, 100,000 live calls, 600,000 observations, 45s wall budget, 2 MiB numerical result; current cooperative 256 MiB guard must be complemented by M6 OS enforcement |
| Admission | One global execution slot; at most 2 queued per owner and 64 globally; 100 experiments, 1,000 versions, 100 retained runs per experiment |

V2 pool resources count within the reviewed graph ceiling; controllers/policies/resolver cohorts are separately bounded and charged to admission/event/result budgets. Their exact caps and defaults must be resolved in M2 before execution; no unbounded timer, cohort or per-replica expansion is allowed. No automatic increase in original limits is authorized.

Do not silently raise ceilings or claim that every combination within syntax bounds is executable. Server admission rejects excessive expanded work. Changes require reviewed, versioned policy and suitable evidence.

## S9-M4: complete user workflow

- [ ] Create from a valid starter (and construct/edit without raw JSON), name/describe, save immutable revision, reopen with geometry/properties intact; duplicate/delete with clear consequences.
- [ ] One draft pipeline and typed API boundary replace accidental `any`/schema drift at new editor boundaries; raw JSON import/edit/export remains an advanced alternative. Invalid/pending textarea content blocks save/run, rather than silently using old state.
- [ ] Dirty indicator, leave-page protection, explicit discard, revision-conflict recovery and safe account switch/logout cache handling. Run always refers to the saved, validated revision with request-id replay.
- [ ] Run/cancel status is clear; retry after failure requires an explicit new request, not hidden compute retries. Connection loss and missing migrations produce recoverable messages.
- [ ] Results retain existing region/component/operation/timeline, histogram and compatible comparison/export behavior. Add readable topology/result linkage for the selected region/component/bottleneck; mark any derived visualization distinctly from recorded telemetry.
- [ ] Extension results include pool acquisition waits/timeouts/leases, circuit state/probes/rejections, retry attempts/budget exhaustion, desired/ready replicas and DNS-cache/answer changes. New numerical inputs, policies, versions and provenance are frozen in the saved run and comparison identity.
- [ ] Complete the predeclared combined-scenario tests and separately authorized local controlled extension acceptance in the V2 plan. Analytical tests alone do not establish measured accuracy; a protocol must specify cases, disjoint fitting/held-out data if fitting is used, pass rules and limits before collection.
- [ ] Earlier revision, incompatible comparison, assumption/calibration scope, engine/profile versions and provenance remain visible in UI and JSON/PDF. Do not average percentiles or relabel inconclusive results as pass.
- [ ] Saved-version/history inspection and safe JSON/PDF round-trip without user data exposure; existing experiments/runs continue to open.

## S9-M5: smoothness, UI and accessibility

- [ ] Aim for 60 fps interactions on the declared supported device/browser; before performance acceptance, register representative/max-supported graph fixtures, viewport, frame/input latency measures and objective pass thresholds. No 60 fps guarantee is claimed by this plan. Use the target workload independently of simulator time.
- [ ] Batch drag/pan updates on animation frames, group one drag into one undo action, avoid whole-workspace rerenders, and run no numerical simulation while dragging. Property editing, polling and result rendering must not stall pointer handling.
- [ ] Collapsible/resizable panels and clear region boundaries preserve usable canvas area. Multi-select, alignment guides, minimap and auto-layout are optional enhancements, not additional mandatory milestones.

- [ ] Desktop, tablet and narrow-screen workflows; light/dark themes; no unintended page overflow. Canvas may pan internally; controls remain reachable.
- [ ] Keyboard and touch alternatives for add/move/connect/delete, named controls, logical focus order, visible focus, recoverable dialogs and screen-reader status/error announcements.
- [ ] Reduced motion, readable contrast, no color-only verdicts, useful units/tooltips and empty/loading/offline/forbidden/failed/cancelled/stale states.
- [ ] New browser journeys exercise actual editor gestures/controls and corresponding persisted data, not just screenshots. Preserve existing intro/private-route and result/export checks; include a full production-auth journey in M7.

## S9-M6: security, reliability and resource acceptance

- [ ] Guest denial and owner A/B private isolation for every experiment/version/run/result/compare/export operation; elevated roles gain no implicit private access. Test suspension/logout/session invalidation.
- [ ] Strict bodies/imports, bounds, profile provenance, revision conflicts, CSRF/CORS, throttling, safe errors/logging and no secret propagation into compute children or client bundles.
- [ ] PostgreSQL queue/slot leasing, duplicates, concurrent submissions, cancel/complete races, database outages, API/worker restart, stale publisher and owner deletion/suspension. Preserve request-id tombstones and explicit interruption semantics.
- [ ] Per-job OS-enforced memory/process containment and kill/deadline/cleanup verification on the selected release target. Whole-API Docker cap or a V8 flag alone does not close this gate. Preserve single-slot admission until a separately reviewed design changes it.
- [ ] Include adversarial autoscaling oscillation, DNS/resolver cohort growth, connection churn, breaker probes and retry amplification in resource/admission tests. Reject excessive expanded work explicitly.
- [ ] Exercise hangs, allocation pressure, abnormal exits and parent termination; capacity cannot be reused while a prior worker remains alive. API remains responsive; do not terminate owner services.
- [ ] Every critical security/containment protection has negative/deliberate-fault evidence. Preserve existing tests; approval required by AGENTS.md before changing obsolete existing assertions.

## S9-M7: operations, rehearsal and release decision

- [ ] Clean/selectively committed release manifest pins web/API sources, engine/contract/profile versions, migrations and immutable release images. Required CI/local checks are reproducible; no stale build artifacts treated as current evidence.
- [ ] Production web/API builds, types/lint/contracts, relevant numerical/storage/security tests and regression of ordinary Designs/auth/core navigation pass on the final tree.
- [ ] Reviewed migration from a populated disposable prior schema, least-privilege application/migrator roles, safe rollback/refusal and restore path; no owner database changes during rehearsal.
- [ ] Health/readiness and monitoring cover dependencies, migration readiness, dispatcher/worker progress, queue saturation, failures and backup freshness. Document restart, incident, capacity, backup retention/encryption, restore and rollback procedures.
- [ ] Extend the isolated HTTPS web/API/PostgreSQL/Redis rehearsal to create/save/run/compare/export Region Lab experiments through real authentication, then exercise recovery and populated Region Lab backup/restore. This is a new full-stack acceptance pass; the historical RAM-blocked attempt is not a pass.
- [ ] Run serially with adequate resource headroom using dedicated project/ports/databases; preserve failed evidence; cleanup only task-owned resources. Define the exact run plan before execution. No automatic repeat of consumed single-use measurement receipts.
- [ ] Actual public DNS/TLS/provider/deployment acceptance only if hosting is in the authorized release scope. Otherwise explicitly label the outcome release-ready under isolated verification, not deployed production acceptance. No purchase or live OAuth/AI activation is implied.
- [ ] Final independent evidence review reconciles mandatory checks with current source/image hashes and documents residual limitations. No mandatory failure/inconclusive may be hidden in an average or silently waived. Mark Stage 9 COMPLETE only when all seven milestone exits are satisfied.

## Exclusions and authorization boundaries

Only the five named V2 numerical extensions are added to the twelve existing component types. Pub/sub brokers, partitioned streams, cache TTL/eviction/stampedes, database consistency/promotion, network partitions, arbitrary real infrastructure load generation, geographic accuracy guarantees, real-time physical packet animation, cloud cost optimization, AI training/provider features, collaboration and paid tiers remain excluded. DNS cache TTL belongs to the explicit DNS extension; application cache/CDN TTL does not. A minimap/autosave is optional, not a new blocking milestone. Existing architecture can be reused without rewriting already working persistence, result services or calibrated fixtures.

The current request authorizes this V2 replan/document update. S9-M1 remains complete; no M2 implementation has started. The immediate next work, after owner instruction, is M2 extension contracts and editor/engine data mapping, then the canvas foundation. No implementation, migration, native compilation, physical campaign or deployment has been performed by this planning revision. Further execution plans must respect the existing user authorizations and their exact boundaries.

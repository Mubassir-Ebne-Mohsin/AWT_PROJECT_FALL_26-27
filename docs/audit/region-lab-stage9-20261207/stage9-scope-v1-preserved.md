# Region Lab Stage 9 — fixed scope and acceptance checklist

Version 1, frozen planning baseline 2026-12-07. Owner authorized S9-M1 audit/scope. **S9-M1 COMPLETE; S9-M2–M7 NOT STARTED. Stage 9 INCOMPLETE.**

Stage 8 remains COMPLETE for controlled local fixtures (`productionCalibrated: false`). Its protocol, source pins, receipts, raw failures, accepted evidence and thresholds are preserved. Any later numerical change is additive/versioned and must demonstrate its applicable analytical, regression and controlled-fixture compatibility; never edit frozen campaign evidence to make it pass.

## Product outcome

A signed-in user can construct a regional system on a canvas, configure supported components and traffic, save a private revision, run/cancel a simulation, inspect regional/component/network-related effects, modify it, compare saved results and export the exact inputs/results. Public visitors see the introduction; private identifiers remain owner-only.

One editor model supplies both the visual controls and advanced JSON. No displayed control may silently be ignored. Unsupported concepts are explicitly rejected or unavailable. Illustrative motion must never be presented as real infrastructure traffic or a newly measured result.

## Fixed milestone ledger

| ID | Work and exit criteria | Original task mapping | Status |
|---|---|---|---|
| S9-M1 | Evidence-backed source audit, component/property inventory, fixed checklist and release blockers; source anchors/hashes verified. | 1 | COMPLETE (source-only) |
| S9-M2 | Region Lab graph model, component palette, editable canvas/regions/connections, selection, duplicate/delete, pan/zoom/fit and undo/redo. Graph round-trips through server contract. | 2 | NOT STARTED |
| S9-M3 | Typed component/profile, traffic/operation, routing/network/outage controls and contract-derived field validation. | 3 | NOT STARTED |
| S9-M4 | End-to-end experiment editing/save/reopen/run/cancel/history/results/comparison/export integration; coherent draft and provenance. | 4 | NOT STARTED |
| S9-M5 | Responsive clean UI, themes, keyboard/touch alternatives, focus, reduced motion and complete state handling; browser evidence. | 5 | NOT STARTED |
| S9-M6 | Owner/auth/input/abuse verification; idempotency/restart/cancellation/lease correctness; OS resource containment and cleanup evidence. | 6, 7, 8 | NOT STARTED |
| S9-M7 | Production builds/configuration/CI, migrations, operational runbooks, isolated whole-stack browser/restore/recovery rehearsal and final release decision. | 9, 10, 11 | NOT STARTED |

Milestone count stays **seven**. Findings and implementation subtasks attach to these IDs; they do not restart the numbering. New requested capabilities or changed numerical methodology need a documented scope change. Each milestone receives its own results/evidence and status update after work, matching the owner's request. No invented percentage or calendar completion estimate.

## S9-M2: canvas and graph acceptance

- [ ] Component palette exposes all twelve supported types with clear names/icons and keyboard-add equivalent to dragging.
- [ ] Add/select/move/duplicate/delete components; edit labels and assign a valid region. Selection synchronizes with properties. Grouped region areas clearly show placement; moving across them changes the explicit region assignment through a validated command.
- [ ] Pan, zoom, fit-to-view and focus selected component; positions persist through save/reopen. Layout-only edits do not change the numerical input identity.
- [ ] Create/select/edit/delete request edges with direction, operation selection, sync/async mode and dispatch/weight. Invalid targets, cycles, duplicate edges, dangling references and illegal queue/replica connections are rejected with useful messages.
- [ ] Client-to-entry arrows represent routing, not ordinary request edges: the engine forbids graph edges involving clients. Replica-primary associations must also respect their distinct engine meaning.
- [ ] Deletion/region movement checks affected routes, profiles, network matrix, operation references and outage targets. Repair atomically or explain what must change; no silent dangling state.
- [ ] Undo/redo covers graph/property/scenario commands and complete drag gestures. Buttons and shortcuts do not intercept text-field editing.
- [ ] Reuse existing visual primitives only behind a regional adapter. Keep ordinary Designs working with its own schema/catalog and limits; no direct legacy `EditorSession`/capacity model substitution.
- [ ] Positive round-trip and deliberate invalid-graph checks; no simulation run is necessary merely to place a node.

## S9-M3: supported component and property inventory

All settings use current `component-input.ts`, `regional-input.ts`, `regional-scenario.ts` and server admission as authority. Typed fields show units and constraints; validate client-side for feedback and server-side for authority. The common service fields are service-time distribution (constant/exponential/lognormal and valid parameters), service slots per replica and waiting capacity.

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

Do not silently raise ceilings or claim that every combination within syntax bounds is executable. Server admission rejects excessive expanded work. Changes require reviewed, versioned policy and suitable evidence.

## S9-M4: complete user workflow

- [ ] Create from a valid starter (and construct/edit without raw JSON), name/describe, save immutable revision, reopen with geometry/properties intact; duplicate/delete with clear consequences.
- [ ] One draft pipeline and typed API boundary replace accidental `any`/schema drift at new editor boundaries; raw JSON import/edit/export remains an advanced alternative. Invalid/pending textarea content blocks save/run, rather than silently using old state.
- [ ] Dirty indicator, leave-page protection, explicit discard, revision-conflict recovery and safe account switch/logout cache handling. Run always refers to the saved, validated revision with request-id replay.
- [ ] Run/cancel status is clear; retry after failure requires an explicit new request, not hidden compute retries. Connection loss and missing migrations produce recoverable messages.
- [ ] Results retain existing region/component/operation/timeline, histogram and compatible comparison/export behavior. Add readable topology/result linkage for the selected region/component/bottleneck; mark any derived visualization distinctly from recorded telemetry.
- [ ] Earlier revision, incompatible comparison, assumption/calibration scope, engine/profile versions and provenance remain visible in UI and JSON/PDF. Do not average percentiles or relabel inconclusive results as pass.
- [ ] Saved-version/history inspection and safe JSON/PDF round-trip without user data exposure; existing experiments/runs continue to open.

## S9-M5: UI and accessibility

- [ ] Desktop, tablet and narrow-screen workflows; light/dark themes; no unintended page overflow. Canvas may pan internally; controls remain reachable.
- [ ] Keyboard and touch alternatives for add/move/connect/delete, named controls, logical focus order, visible focus, recoverable dialogs and screen-reader status/error announcements.
- [ ] Reduced motion, readable contrast, no color-only verdicts, useful units/tooltips and empty/loading/offline/forbidden/failed/cancelled/stale states.
- [ ] New browser journeys exercise actual editor gestures/controls and corresponding persisted data, not just screenshots. Preserve existing intro/private-route and result/export checks; include a full production-auth journey in M7.

## S9-M6: security, reliability and resource acceptance

- [ ] Guest denial and owner A/B private isolation for every experiment/version/run/result/compare/export operation; elevated roles gain no implicit private access. Test suspension/logout/session invalidation.
- [ ] Strict bodies/imports, bounds, profile provenance, revision conflicts, CSRF/CORS, throttling, safe errors/logging and no secret propagation into compute children or client bundles.
- [ ] PostgreSQL queue/slot leasing, duplicates, concurrent submissions, cancel/complete races, database outages, API/worker restart, stale publisher and owner deletion/suspension. Preserve request-id tombstones and explicit interruption semantics.
- [ ] Per-job OS-enforced memory/process containment and kill/deadline/cleanup verification on the selected release target. Whole-API Docker cap or a V8 flag alone does not close this gate. Preserve single-slot admission until a separately reviewed design changes it.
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

No new component families, distributed database writes/promotion, arbitrary real infrastructure load generation, geographic accuracy guarantee, real-time physical packet animation, cloud cost optimizer, AI training/provider feature, collaboration or paid tier in this fixed scope. A minimap/autosave is optional, not a new blocking milestone. Existing architecture can be reused without rewriting already working persistence, result services or calibrated fixtures.

The current authorization covers S9-M1 audit/documents only. Start M2 after the owner's next instruction; no implementation, migration, native compilation, physical campaign or deployment has been performed by this audit. Further execution plans must respect the existing user authorizations and their exact boundaries.

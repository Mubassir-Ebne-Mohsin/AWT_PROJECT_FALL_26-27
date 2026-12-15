# Region Lab Stage 9 readiness audit — 2026-12-07

**Verdict: BLOCKED FOR STAGE 9 RELEASE. S9-M1 readiness audit COMPLETE; editor implementation has not started.**

Audited baseline: `codex/phase2-contracts`, `c82ce35`. Solo, documentation-only source audit. Stage 8 remains COMPLETE for the accepted controlled fixtures; `productionCalibrated: false` remains unchanged. This audit neither reruns nor reopens Stage 8.

## Method and evidence boundaries

Read application routes, editor, schemas, numerical entry points, owner-scoped storage, dispatcher, executor, result/export service, migrations, deployment and existing test sources. Audit evidence: [readiness.json](audit/region-lab-stage9-20261207/readiness.json) and [source-inventory.json](audit/region-lab-stage9-20261207/source-inventory.json). The latter pins the audit inputs; exact line anchors are in the former.

25 source anchors and 9 structural checks were collected. Structural checks establish source facts, not functional correctness or security acceptance. No frontend/backend start, browser, native tool, PostgreSQL/SQL, Docker workload, benchmark, migration, fitting, receipt activation, build, implementation edit or existing-test edit occurred. No environment-file values were read. No third-party scanner or subagent was used.

The prior Stage 7 report records 190 numerical/codec/PDF checks, 39 SQL/API/worker checks, 102 frontend regressions and two controlled production-browser journeys. Those are **historical evidence**, not tests rerun on this baseline. The latest Stage 8 handoff's accepted saved-run verifier was replayed successfully earlier in this chat; it is scoped calibration evidence, not release acceptance.

## Current application inventory

| Surface | Source evidence | Current assessment |
|---|---|---|
| Entry and privacy | `web/src/lib/routes.ts:56`, four `web/src/app/region-lab/` pages, `region-lab.tsx` | Public introduction and authenticated experiment/run routes already exist. Fresh browser/security verification remains. |
| Visual architecture | `region-lab.tsx:27` (`Diagram`) | Region-grouped DOM cards with a connection count. No positions, drawn connections, palette, drag/drop or canvas gestures in this component. |
| Reusable legacy editor | `web/src/components/canvas/`, `web/src/lib/canvas/` | Pointer/zoom/connection primitives exist for ordinary Designs, but use its `EditorSession`, `/simulation/catalog`, 50-node/200-edge limits and different property types. Reuse requires a Region Lab adapter; direct substitution is unsafe. |
| Structured inputs | `region-lab.tsx`, experiment view | Name, baseline RPS, duration, warmup, global targets, seed/repetitions/mode, selected replicas, one-deployment outage and route observation clocks exist. |
| Advanced inputs | `regional-scenario.ts`, `component-input.ts`, `regional-input.ts` | All twelve component types and typed server properties exist. Most are exposed only through service/scenario JSON. Region/operation shares, network matrix, route candidates/policy and edge semantics need proper controls. |
| Persistence and execution | `region.controller.ts`, `region-store.service.ts`, `region-jobs.service.ts` | 18 API operations; immutable revisions, owner checks, duplication/deletion, request-id replay, bounded queues, PostgreSQL execution-slot leasing and polling dispatch exist. **No Redis/Bull Region Lab job queue is wired.** Redis still supports wider application security/services. |
| Result workflow | `results/region-results.service.ts`, `region-lab.tsx` | Run polling/cancel, summary metrics, latency histogram, region/component/timeline/operation tables, compatibility-aware comparison, stale-revision notice, JSON and PDF exports exist. Canvas result overlays are absent. |
| Safety and resource guards | `region-executor.ts`, `region-compute.worker.ts`, `region-policy.ts` | Separate Node child, stripped environment, parent watchdog, V8 heap ceiling and cooperative RSS check exist. This is not a per-worker OS hard RSS limit. |
| Operations | `deploy/`, API/web Dockerfiles | Rootless images, HTTPS proxy, database/runtime roles, migration service, persistent Redis, health endpoint and container limits are defined. Fresh complete operational acceptance is missing. |

## Fixed readiness findings

| ID | Finding and consequence | Required closure / milestone |
|---|---|---|
| A01 | Region Lab's actual route has no editable graph canvas, palette, edge drawing, region movement or undo/redo. A static diagram cannot fulfil the approved editor workflow. | Build Region Lab-specific graph state and interactions; M2. |
| A02 | Properties and advanced traffic/network/routing are largely JSON-only. Existing Designs controls cannot be treated as equivalent regional semantics. | Typed controls for every supported property; mapped units and field errors; M3. |
| A03 | Draft truth is split between `draft`, raw `json`, and an uncontrolled profile textarea applied on blur. Invalid profile text leaves prior values active; unsaved navigation has no `beforeunload` guard. This is a source-observed risk of showing an edit that is not the submitted configuration, not a browser-reproduced exploit. | Single validated draft pipeline, explicit pending-invalid state, run blocking and navigation protection; M3/M4. |
| A04 | UI warmup allows 600 seconds while the server accepts 120. Import accepts 4 MiB while scenario admission is 90 KiB. Modifying a non-custom profile without forking it is rejected by the registry trust check. | Derive field bounds from contract; distinguish bounded export-file parsing from scenario admission; fork edited trusted profiles into explicit custom assumptions; M3/M4. |
| A05 | Worker RSS enforcement is sampled/cooperative. `deploy/compose.yml` limits the entire API to 768 MiB; that does not establish an independent 256 MiB OS worker cap or prove cleanup after API/container failure. | Per-worker OS/container memory/process containment, deadline/kill/exit proof, API responsiveness and admission tests; M6. |
| A06 | Existing browser journeys use controlled auth restoration and a special Stage 7 API fixture. Good focused coverage exists, but it does not exercise the new editor or full production authentication/Redis/recovery path. | Fresh browser, keyboard, touch, lifecycle and negative-security evidence; M5/M6/M7. |
| A07 | Saved `docs/audit/h2-2026-11-27/integration.json` says `failed`, RAM preflight, `checks: []`, `no resources created`. Hosting harness exists but has no complete pass in that artifact. Its backup test checks accounts/designs/migrations, not a populated Region Lab recovery workflow. | Extend isolated rehearsal to Region Lab records/jobs/exports; execute restore/rollback and whole-stack journeys; M7. |
| A08 | No root `.github/workflows` directory is present. Deployment/backup guidance exists, but current required CI/release status, scheduled encrypted off-host backups/alerts and actual public deployment acceptance are not evidenced. | Reproducible required checks, release manifest and tested runbooks; controlled checks first, explicitly authorized hosting/provider work if applicable; M7. |
| A09 | Production worker invokes `simulateRegionLabScenario` / `simulateRegionalExperiment`; calibration adapter invokes `simulateRegionalMeasured`. Reference catalog and starter inputs remain assumptions. A Stage 8 pass does not automatically calibrate every editor profile or geographic network. | Retain accurate engine/profile provenance and limitations in editor/results/exports. No automatic campaign-profile promotion or universal accuracy labels; M3/M4/M7. |

## Security and reliability baseline to retain

Global authentication/throttle/permission guards are wired in `src/app.module.ts`; mutations use the shared HTTP origin boundary. Region Lab methods pass the authenticated owner to parameterized SQL; other account identifiers are not implicitly unlocked by Admin/Support/Instructor roles. Existing E2E source covers hostile origins, private identifiers, profile tampering, revision conflicts, idempotency, queue bounds, lease fencing, cancellation races, child hangs/heap failure, suspended owners, exports and rollback refusal. **Presence of source is not a fresh pass.** Re-run these checks and add coverage for editor-driven inputs without weakening existing tests.

Global execution capacity currently uses one PostgreSQL slot. Do not advertise one running worker per owner or horizontal scalability. API health probes PostgreSQL/Redis reachability, not Region Lab migration readiness, dispatch progress, worker liveness or backup freshness. Add or demonstrate operational signals with safe responses; do not expose private scenarios in health/logging.

## Recommended implementation order

Follow the seven fixed milestones in [REGION-LAB-STAGE9-SCOPE.md](REGION-LAB-STAGE9-SCOPE.md). Immediate next deliverable is **S9-M2: a canvas with Region Lab-specific graph commands and schema mapping**, preserving current private persistence and result APIs. It must not import ordinary Designs capacity semantics wholesale. No additional visual library is required by this audit: evaluate reuse of existing geometry/pointer primitives first; any dependency change needs a concrete justification.

### Deferred / excluded

No new component families, AI feature/provider activation, model training, cloud provisioning, arbitrary benchmark execution, distributed database promotion, network partitions, provider-specific price/accuracy promise or expansion of Stage 8 calibration scope. No user database migration, hosting purchase or production rollout in this audit. Optional minimap, collaboration, autosave and visual polish beyond the defined accessible editor are not additional release blockers unless separately approved.

## Audit completion

S9-M1 is complete when both this source inventory and the fixed requirements/acceptance checklist are saved, their anchors/hashes verify, shared status is updated and the claim is released. This does **not** mark Stage 9 complete. Current runtime readiness remains unverified and blocked by A01–A09 until their relevant acceptance evidence exists. Implementation of S9-M2 awaits the owner's next instruction, as required by AGENTS.md's next-milestone rule.

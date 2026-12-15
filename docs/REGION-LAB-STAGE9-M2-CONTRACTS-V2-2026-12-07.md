# Region Lab Stage 9 (`S9-M2`) — Versioned Editor Data Model & V2 Extension Contracts (Revision V2)

**Date:** 2026-12-07  
**Baseline:** `codex/phase2-contracts` @ `c82ce35` (preserving uncommitted Codex S9-M1 audit, Stage 9 V2 replan, original V1 contract draft `bd54f439...`, and Codex independent review `docs/CODEX-STAGE9-M2-CONTRACT-REVIEW-2026-12-07.md`)  
**Milestone Scope:** Versioned correction (`V2`) of the **`S9-M2` contract/design deliverable ONLY**, closing findings **R1–R5** and resolving **UD-01–UD-07** within the approved Stage 9 V2 scope. Canvas implementation (`S9-M2` Part 2) and numerical extensions (`S9-M3a`–`S9-M3e`) have **NOT started**.  
**Status Boundaries:** Stage 8 remains **COMPLETE** for its frozen controlled local fixtures (`stage8-v6-20261206`, `productionCalibrated: false`). **Stage 9 remains INCOMPLETE; `S9-M2` remains PARTIAL.** New V2 contracts and extensions do **not** inherit Stage 8 calibration or accuracy claims.

---

## 0. Traceability: Closure of Codex Review Findings (R1–R5) & Resolved Decisions (UD-01–UD-07)

| Review ID | Severity | Defect Summary (from `CODEX-STAGE9-M2-CONTRACT-REVIEW-2026-12-07.md`) | Resolution in This V2 Contract & Isolated V2 Checker |
|---|---|---|---|
| **R1** | P1 | Independent `schemaVersion`/`engineContract` unions allowed V1+V2 mixing (`C01`–`C03`), omitted semantic checks (`C04`–`C08`), and checker required inline `poolProperties` instead of canonical profile-referenced pool nodes (`C09`). | Strict `z.discriminatedUnion("schemaVersion", [v1, v2])` binding `1 <-> v1-draft` (forbidding `extensions`, `editorLayout`, `connection_pool`) and `2 <-> v2-draft`; single canonical pool shape via `profiles[]` (zero inline `poolProperties`); complete extension-slice semantic checks and regressions for `C01`–`C16`. (§3, §4.1, §9) |
| **R2** | P1 | Pool setup branch omitted `POOL_ACQUIRE_TIMEOUT`; `maxWaitingRequests === 0` left calls unclassified; drain end promised all-zero `inUse`/`connecting` without an abort/cleanup rule. | Unified waiter-admission-before-setup algorithm: `maxWaitingRequests === 0` fails fast with `POOL_QUEUE_FULL` when `ready === 0` (no setup started); every admitted waiter unconditionally gets one expiry `min(t + acquireTimeoutMs, ctx.deadline)` at priority `0`; orphan setup completes into `ready` (or next live waiter); honest `endState` + `postDrainState` (`waiting === 0` proved; unfinished setups/leases at `stop` explicitly counted). (§4.1) |
| **R3** | P1 | Per-timeline `256`-entry cap allowed `3,217,447` B across 10 sides (> `2 MiB` ceiling) with no record schema or aggregate byte allocation. | Exact compact tuple record schemas (`14`–`28` B/entry), tightened per-side caps (`32` breaker, `32` autoscaler, `64` DNS), dedicated aggregate extension allowance `<= 393,216` B (`384 KiB`) across ALL `<= 10` sides, constructive max-config serialized-byte proof (`< 384 KiB`), and runtime two-pass `2,097,152`-byte gate (timeline-only omission preserving 100% of numerical counters, then fail-closed `BUDGET_EXCEEDED`). (§6.3) |
| **R4** | P2 | Table used `3,720s` horizon vs `3,780s` actual `end + drainMs`, omitted periodic-timer stop rules, missed idle-eviction reconnect cycles & multi-pool DAG visits, and table (`* 3`) disagreed with formula (`1 + 2 * scaleUpStepMax`). | Explicit `end = warmupMs + durationMs <= 3,720,000 ms` vs `stop = end + drainMs <= 3,780,000 ms` lifetimes; explicit stop rules for all periodic timers at `t < end`; exact transition-derived admission bounds incorporating `poolVisits(r)` DAG DP, idle-eviction reconnect cycles, autoscaler `evalTicks + upTicks*scaleUpStepMax + downTicks*scaleDownStepMax`, DNS `authTicks + sum(ops*(1+ceil(end/effectiveTtl)))`, and single `repetitions * (paired ? 2 : 1)` factor. (§5, §6.1–§6.2) |
| **R5** | P2 | Overlapping enabled retry budgets had competing `jitterStrategy` values (`100 ms` vs `50 ms`) and inconsistent float threshold (`>= 1` vs `>= 1 - 1e-12`). | Deterministic scope-specificity precedence for backoff/jitter ownership: **`operation` > `region` > `global`** (unique per scope key, so exactly one winner); atomic all-or-nothing token check across all matching enabled budgets; single named threshold constant **`RETRY_TOKEN_EPS = 1e-12`** (`tokens >= 1 - RETRY_TOKEN_EPS`) used everywhere. (§4.3) |

### Resolved Design Decisions (`UD-01`–`UD-07`, Within Approved Stage 9 V2 Scope)

All seven ordinary engineering choices from V1 §10 are now **resolved consistently** across specification, fixtures, and checker (no scope expansion, no new authorization required):

| ID | Resolved Decision (Binding for S9-M2 through S9-M4) |
|---|---|
| **UD-01 (RESOLVED)** | **Canonical pool shape:** `connection_pool` is a first-class node in `graph.nodes[]` (counted inside the `36`-node cap, max `4` pools) carrying ONLY geometry + `targetDbNodeId` + `profileId` + `profileVersion` + `replicas: 1`. All numerical pool parameters live **exclusively** in `profiles[]` with `component: "connection_pool"`. There is NO `extensions.connectionPools[]` array and NO inline `poolProperties` field on graph nodes. |
| **UD-02 (RESOLVED)** | **Pool outage eligibility:** `connection_pool` nodes are **excluded** from `outage.affectedNodeIds` (preserving V1 `application_deployment` target types `app | lb | gateway | cache | worker`). |
| **UD-03 (RESOLVED)** | **Comparison with extension diffs:** `RegionResults.foundation()` stays strictly fail-closed (`comparable: false`, `reasons: ["extensions"]` when extension hashes differ; `reasons: ["engine"]` for V1 vs V2). In M4, comparison responses add explicit metadata `policyExperimentDelta: { allowed: true, changedDimensions: ["extensions"] }` ONLY when all non-extension foundation keys match (`engine`, `profiles`, `architecture`, `network`, `workload`, `targets`, `routing`, `seed`), enabling a disclosed side-by-side policy-delta view without ever reporting `comparable: true`. |
| **UD-04 (RESOLVED)** | **Failure-code wire format:** V1 runs (`schemaVersion: 1`) continue emitting `wireVersion: "region-lab-result-v2"` (and reading `"native-v1"`) with the exact 4-key `summary.failures`. V2 runs (`schemaVersion: 2`) emit `wireVersion: "region-lab-result-v3"` extending `summary.failures` with additive keys `POOL_QUEUE_FULL`, `POOL_TIMEOUT`, `CIRCUIT_OPEN` (all `0` when extensions are disabled, preserving exact V1 parity). |
| **UD-05 (RESOLVED)** | **Warmup vs measurement scoping:** Runtime state (pool connections/leases, breaker FSM & rolling window, retry-budget tokens, autoscaler replica lifecycle & metric history, DNS authoritative health & cohort caches) carries continuously across `t = warmupMs` into measurement `[warmupMs, end)`. All reported counters, ratios, percentiles, and timelines count **measurement-window activity `[warmupMs, end)` only** (matching V1 `measuring()`/`clipped(a,b)` in `component-engine.ts:203-205`), alongside explicit `endState` (at `t = end`) and `postDrainState` (at `t = stop`) conservation snapshots. |
| **UD-06 (RESOLVED)** | **Cross-region caller-to-pool edges:** Allowed — callers in any active region may connect to a `connection_pool`, charging the explicit directed `network` matrix hop `caller.region -> pool.region` and `pool.region -> db.region` once each. The editor surfaces a non-blocking informational badge (`CROSS_REGION_POOL_HOP`) whenever `caller.region !== pool.region` or `pool.region !== db.region`. |
| **UD-07 (RESOLVED)** | **Client/server Zod contract sync:** Authoritative V1/V2 Zod schemas live in `nest-boilerplate`, paired with a zero-runtime-dependency mirrored TypeScript contract module in `web/src/lib/region-lab/contract.ts` verified by a unit/CI parity test checking identical bounds (permanently eliminating `A04` `warmupSeconds` `600` vs `120` drift). |

---

## 1. Source Inspection Baseline & Authoritative V1 Anchors

Direct inspection of current V1 application sources establishes the exact frozen baseline V2 extends without altering existing saves, runs, comparisons, or exports:

| Layer | Authoritative Source | Observed V1 Contract Facts |
|---|---|---|
| Component model | `nest-boilerplate/.../engine/component-input.ts` | `componentVersion: 1`; 12 component types (`client`, `cdn`, `lb`, `gateway`, `app`, `worker`, `cache`, `db`, `replica`, `queue`, `storage`, `external`); `2–36` nodes, `0–120` edges, `1–3` regions (`us-east`, `eu-west`, `ap-south`), `1–8` ops, `replicas: 1..200` (scalable types only; `db`/`replica`/`queue`/`storage`/`external` locked to `1`), `maxAttempts: 1..3` requiring `idempotent: true`, `deadlineMs <= drainMs`; graph acyclic, reachable, synchronous data path per entry/op; client nodes forbidden in `edges`. |
| Regional adapter | `nest-boilerplate/.../engine/regional-input.ts`, `regional-scenario.ts` | `schemaVersion: 1`, `engineContract: "region-lab-event-v1-draft"`, `regionalVersion: 1`; `warmupSeconds: 0..120`, `durationSeconds: 1..3600`, `drainSeconds: 1..60`; complete directed `network` matrix (`1..9` pairs); `routing` (`1..24` per origin×op, `policy: "explicit" \| "nearest_healthy"`, `primaryEntryNodeId` + up to `2` fallbacks, `detectionMs`/`switchMs`/`failbackMs: 0..60000`); `outage` (`application_deployment` only, `app/lb/gateway/cache/worker`, single region, `inFlightPolicy: "abort_at_failed_node"`). |
| Event loop & RNG | `engine/heap.ts`, `engine/random.ts`, `engine/component-engine.ts`, `engine/regional-runtime.ts` | Binary min-heap ordered by `(time, priority, sequence)` with V1 priorities `0..3`. Execution horizon: `end = warmupMs + durationMs` (`<= 3,720,000 ms`), `stop = end + drainMs` (`<= 3,780,000 ms`, `component-engine.ts:186-187`). RNG is **stateless SHA-256 keyed** (`uniform(seed, ...keys)` -> BE uint32). |
| Policy, admission & hashing | `region-policy.ts`, `engine/engine.ts` | `REGION_POLICY`: `90 KiB` scenario JSON (`maxInputBytes: 90 * 1024`), `100` experiments, `1,000` versions, `100` runs, `2` owner queued, `64` global queued, `45s` wall, `256 MiB` RSS. `FOUNDATION_LIMITS`: `2,000,000` events, `200,000` pending, `100,000` live calls, `600,000` obs, `45,000 ms` wall, `256 MiB` heap growth, `2 MiB` (`2,097,152` B) aggregate result bytes. `inputHash` strips `label`, `x`, `y`, `network[].provenance`. **Observed V1 gap:** `regional-scenario.ts:310-336` hashes raw scenario including `label`/`x`/`y` into `scenarioHash`. |
| Storage, results & comparison | `region-store.service.ts`, `results/region-results.service.ts`, `results/result-codec.ts`, `results/region-result.dto.ts` | Immutable `region_lab_versions` snapshots (`input_hash`, `snapshot` JSONB) and `region_lab_runs` (`result` JSONB, `wireVersion: "native-v1" \| "region-lab-result-v2"`). `recordedSummarySchema` fixes failures to `{ QUEUE_FULL, RATE_LIMITED, DEADLINE, UNAVAILABLE }` and `view` to `regions \| components \| timeline \| operations`. `foundation()` compares `{ engine, profiles, architecture, network, workload, targets, routing, seed }`. |
| Frontend & legacy canvas | `web/src/components/region-lab/region-lab.tsx`, `web/src/lib/canvas/{model,commands}.ts` | Region Lab currently splits state across `draft`, `json`, and blur-applied profile textareas (`A03`), has a static `Diagram` (`A01`), and permits `warmupSeconds` up to `600` (`A04`, server cap `120`). Legacy Designs canvas uses `/simulation/catalog`, `50` nodes / `200` edges, and `capacity` RPS semantics — only low-level pointer/zoom/SVG primitives may be reused behind a dedicated Region Lab adapter. |

---

## 2. Versioned Editor Data Model

### 2.1 Strict Separation: Persisted Scenario vs. Visual Metadata vs. Ephemeral Editor State

One authoritative client state container (`RegionLabEditorState`) powers the canvas, property inspector, and advanced JSON drawer:

```text
RegionLabEditorState (client memory only)
├── document: RegionLabScenarioV1 | RegionLabScenarioV2   <-- Persisted to API (immutable revision)
│   ├── Numerical inputs  --> hashed into `numericalInputHash` (server `inputHash`)
│   └── Visual metadata   --> `label`, `x`, `y`, `editorLayout` (V2 only, EXCLUDED from `numericalInputHash`)
├── jsonBuffer: { text: string; dirty: boolean; parseError: string | null; validationErrors: FieldError[] }
├── history: { undoStack: HistoryEntry[]; redoStack: HistoryEntry[]; maxDepth: 100 }
└── viewState (NEVER persisted in scenario JSON, NEVER affects hashes)
    ├── selection: SelectionTarget | null
    ├── viewport: { panX: number; panY: number; zoom: number }   // zoom clamped [0.25, 2.5]
    ├── mode: "select" | "connect_request" | "connect_route" | "connect_association"
    ├── activePanel: "inspector" | "workload" | "network" | "routing" | "outage" | "json"
    ├── overlayToggles: { routingArrows: boolean; replicaLinks: boolean; policyBadges: boolean; resultHeatmap: boolean }
    └── activeGesture: DragGesture | null
```

**Authoritative Draft Rule (resolving A03):**
1. Canvas commands and typed inspector controls mutate `document` exclusively through pure validated reducers and immediately synchronize `jsonBuffer.text` when `jsonBuffer.dirty === false`.
2. Typing in the Advanced JSON editor mutates `jsonBuffer.text` and marks `jsonBuffer.dirty = true`. On **Apply**, the parser validates against the exact versioned contract schema before committing one `REPLACE_SCENARIO_JSON` history command into `document`.
3. While `jsonBuffer.dirty === true` or `jsonBuffer.parseError !== null` or `jsonBuffer.validationErrors.length > 0`, **Save** and **Run** buttons MUST be hard-disabled with an explicit banner ("Pending or invalid JSON edits must be applied or discarded before saving or running") — never silently submitting stale `document` state.
4. No blur-applied uncontrolled profile textareas (`region-lab.tsx:797`); all profile edits execute through typed commands with immediate validation.

### 2.2 Component IDs, Labels, Geometry, Region Membership & Selection Targets

- **Identifier syntax (`id`):** `/^[A-Za-z][A-Za-z0-9_-]{0,63}$/`, excluding `constructor`, `prototype`, `__proto__`. **Global uniqueness** across `graph.nodes[].id`, `graph.edges[].id`, `extensions.circuitBreakers[].id`, `extensions.retryBudgets[].id`, `extensions.autoscaleControllers[].id`, `extensions.dnsFailover.cohorts[].id`, and `outage.id`.
- **Labels:** Trimmed UTF-8 string, `1..80` chars (`1..100` for profile labels). Visual only — excluded from `numericalInputHash`.
- **Geometry:** Finite numbers `x, y ∈ [-100000, 100000]` (logical canvas px) on every node in `graph.nodes[]` (including `connection_pool`). Optional `editorLayout` (**V2 only**, forbidden on V1, strictly visual):
  ```ts
  editorLayout?: {
    version: 1;
    regionFrames?: {
      "us-east"?: { x: number; y: number; width: number; height: number };
      "eu-west"?: { x: number; y: number; width: number; height: number };
      "ap-south"?: { x: number; y: number; width: number; height: number };
    };
    collapsedPanels?: ("palette" | "inspector")[];
  }
  ```
  Bounds: finite `x, y ∈ [-100000, 100000]`, `width, height ∈ [240, 20000]`. Strictly stripped before numerical adaptation and hashing. *(Zod v4 note: use `z.strictObject` with optional region keys rather than `z.record(regionEnum, frame)` because Zod v4 requires all enum keys in `z.record`.)*
- **Region membership:** Explicit enum `"us-east" | "eu-west" | "ap-south"` on every node, and every node's `region` MUST be present in `scenario.regions[]`. Region containers on the canvas are visual projections of `node.region`; dragging across a region boundary executes an explicit `MOVE_NODE_REGION` command.
- **Selection target discriminated union (`SelectionTarget`):**
  ```ts
  type SelectionTarget =
    | { kind: "node"; id: string }                    // 12 V1 types + V2 connection_pool
    | { kind: "edge"; id: string }                    // request-path edge
    | { kind: "route"; originRegion: Region; operationId: string }
    | { kind: "network_link"; from: Region; to: Region }
    | { kind: "circuit_breaker"; id: string }
    | { kind: "retry_budget"; id: string }
    | { kind: "autoscale_controller"; id: string }
    | { kind: "dns_cohort"; id: string }
    | { kind: "region"; region: Region };
  ```

### 2.3 Distinct Relationship Taxonomy (Never Conflated)

| # | Relationship | Storage Location | Visual Representation | Engine Semantics |
|---|---|---|---|---|
| 1 | **Request edge** | `graph.edges[]` | Solid arrow (`sync`) or dashed arrow (`async` → `queue`) with operation & weight badge | Runtime RPC / async enqueue call. Forbids `client` endpoints, self-loops, cycles, duplicate `(from,to)`, leaf outgoing edges. |
| 2 | **Client routing** | `routing[]` (and optional V2 `extensions.dnsFailover`) | Distinct dotted overlay arrow from `client` (`originRegion`) to `primaryEntryNodeId` (muted arrows to `fallbackEntryNodeIds`) | Origin entry selection per `(originRegion, operationId)`. Never stored in `graph.edges[]`. |
| 3 | **Replica-primary association** | `node.primaryNodeId` on `type: "replica"` | Distinct replication-lane connector (`db` → `replica`) | Asynchronous commit-apply stream on write commits; not a request edge. |
| 4 | **Connection-pool association** | `graph.nodes[]` (`type: "connection_pool"`, `targetDbNodeId`, `profileId`/`profileVersion`) + incoming `sync` edges + sole outgoing `sync` edge to `targetDbNodeId` | Explicit resource node beside/targeting `db` with bound-target DB link | Finite reusable connection lease resource guarding calls into primary `db`; distinct from DB processing slots. |
| 5 | **Controller attachment** | `extensions.autoscaleControllers[].targetNodeId` | Controller badge + dashed tether on target scalable deployment | Periodic busy-slot utilization observation adjusting ready replica count with startup/draining lag. |
| 6 | **Policy attachment** | `extensions.circuitBreakers[].scope`, `extensions.retryBudgets[].scope` | Policy badge on edge / scope (inspector tab + canvas indicator) | Admission/rejection gate (`circuit_breaker`) or shared extra-attempt token pool (`retry_budget`). Not a request-path hop. |

### 2.4 Numerical Identity Separation (Fixing V1 `scenarioHash` Drift)

1. **`numericalInputHash` (persisted as `input_hash`):** `SHA-256(canonical({ schemaVersion, engineVersion, engineDigest, numericalInput, runOptions, budgets }))` where `numericalInput` strips: `graph.nodes[].label`, `x`, `y`, `editorLayout`, `profiles[].label`, `workload.operations[].label`, `network[].provenance`, and `extensions.*[].label`.
2. **`revisionContentHash` (audit/layout persistence digest):** `SHA-256(canonical(fullScenario))` including visual metadata.
3. **Invariant:** Layout/label edits keep `numericalInputHash` and simulation outputs **identical**; any change to a numerical profile property, pool parameter, breaker rule, retry budget, autoscale controller, or DNS failover config changes `numericalInputHash`.

### 2.5 Command Boundaries, Atomic Integrity & Undo/Redo

Every document mutation is a deterministic pure function `(doc, cmd) => { ok: true; next: Doc; repairNotes: string[] } | { ok: false; code: CommandErrorCode; message: string; blockers: string[] }`:

| Command | Payload | Validation & Atomic Integrity Behavior |
|---|---|---|
| `ADD_NODE` | `{ type, region, x, y, label?, profileRef? }` | Enforces `nodes.length < 36`, max `1` `db`, max `1` `client` per active region; on V1 rejects `connection_pool` (`V1_POOL_NODE_FORBIDDEN`); on V2 caps `connection_pool` at `<= 4`. Auto-attaches default reference profile (`profiles[]`). Adding a node in an inactive region atomically adds region + client + network pairs + default routing rows (or flags share rebalance). |
| `MOVE_NODE_POSITION` | `{ id, x, y }` | Clamps finite `x, y ∈ [-100000, 100000]`. One full pointer drag = one undo entry (transient `activeGesture` on `requestAnimationFrame`, committed once on `pointerup`). Never alters `node.region` or `numericalInputHash`. |
| `MOVE_NODE_REGION` | `{ id, targetRegion }` | Refused if `node.type === "client"` or if `outage.affectedNodeIds` includes `id` and `outage.region !== targetRegion` (unless `atomicRepair: "remove_from_outage"` confirmed). |
| `CONNECT_EDGE` | `{ from, to, operationIds, mode, dispatch, weight }` | Enforces `edges.length < 120`, no `client` endpoints, no self-edge, no duplicate `(from,to)`, DAG acyclicity (DFS), leaf rules (`db`/`replica`/`storage`/`external` have 0 outgoing edges), queue rules (`async` iff `to.type === "queue"`, `queue -> worker` only `sync`/`all`), replica read-only rule, and V2 connection-pool topology rules (§4.1: incoming `sync` only, no pool-to-pool chaining, sole outgoing `sync`/`all`/`weight:1` edge to `targetDbNodeId`). |
| `DISCONNECT_EDGE` | `{ id }` | Removes edge and surfaces explicit validation diagnostics if removal breaks queue/worker pairing, weighted-dispatch `10000` sum, pool-to-DB edge, or data-path reachability (blocking Save/Run until repaired). |
| `DELETE_NODE` | `{ id, repairMode: "check_only" \| "atomic_cascade" }` | Pre-checks all references (`graph.edges`, `routing`, `replica.primaryNodeId`, `outage.affectedNodeIds`, `connection_pool.targetDbNodeId`, `circuitBreakers`, `retryBudgets`, `autoscaleControllers`). Refuses deleting sole `db` or active region `client`. `check_only` lists impacted dependents; `atomic_cascade` removes dependents in one undoable step (refusing if removing `primaryEntryNodeId` leaves a route with 0 valid candidates). |
| `DUPLICATE_NODE` | `{ id, offsetX?, offsetY? }` | Refused for singleton types (`db`, `client`), when `nodes.length >= 36`, or when duplicating a `connection_pool` would exceed `4` pools. Generates deterministic unique ID, preserves `profileId@profileVersion`, offsets `(x+36, y+84)`, does not clone singleton attachments (`autoscaleController`, `outage` membership). |
| `UPDATE_NODE_PROPERTIES` / `UPDATE_PROFILE` | `{ nodeId, patch, forkPolicy }` | Enforces profile provenance (§7): editing any `reference` or `measured` profile **must** fork into `origin: "custom"`. |
| `ATTACH_EXTENSION` / `UPDATE_EXTENSION` / `DETACH_EXTENSION` | `{ extensionKind, spec }` | Strictly gated to `schemaVersion: 2` AND enabled milestone capabilities; unfinished extensions rejected with `EXTENSION_NOT_IMPLEMENTED`. |
| `UPGRADE_TO_V2` | `{}` | Explicit user-initiated action converting `schemaVersion: 1` (`region-lab-event-v1-draft`) -> `schemaVersion: 2` (`region-lab-event-v2-draft`) with empty/disabled extensions; never performed silently on open. |
| `REPLACE_SCENARIO_JSON` | `{ scenario }` | Atomic full-document replacement after strict version-discriminated schema + semantic validation; pushes one undo entry. |

**Undo/Redo & Keyboard Rules:** Bounded ring buffer (`maxDepth: 100`); `UNDO`/`REDO` restore `document` and prune stale `selection` while preserving `viewport`. Keyboard shortcuts (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y`, `Delete`/`Backspace`) MUST ignore events originating inside `<input>`, `<textarea>`, `<select>`, or `[contenteditable="true"]`.

---

## 3. Strict Version Discrimination & Backward Compatibility (Closing R1)

The top-level scenario contract is a **strict discriminated union on `schemaVersion`** — V1 and V2 fields, engine contracts, and node types can NEVER be mixed:

| Contract Surface | V1 Branch (`schemaVersion: 1`, Frozen) | V2 Branch (`schemaVersion: 2`, Additive) | Enforcement Rule |
|---|---|---|---|
| `engineContract` | Literal `"region-lab-event-v1-draft"` ONLY | Literal `"region-lab-event-v2-draft"` ONLY | Pairing `schemaVersion: 1` with `"region-lab-event-v2-draft"` (or vice versa) rejected (`VERSION_CONTRACT_MISMATCH`). |
| `graph.nodes[].type` | Strictly the 12 V1 types (`client` .. `external`) | 12 V1 types + `"connection_pool"` (canonical profile-referenced shape, max `4`) | Any `connection_pool` node on V1 rejected (`V1_POOL_NODE_FORBIDDEN`). |
| `profiles[].component` | Strictly the 11 V1 non-client types | 11 V1 types + `"connection_pool"` | `component: "connection_pool"` on V1 rejected (`V1_POOL_PROFILE_FORBIDDEN`). |
| `editorLayout` | **Forbidden** (`z.strictObject` rejects key) | Optional visual-only strict object (`version: 1`) | Presence on V1 rejected (`V1_EDITOR_LAYOUT_FORBIDDEN`). |
| `extensions` | **Forbidden** (`z.strictObject` rejects key) | Optional strict object (`circuitBreakers`, `retryBudgets`, `autoscaleControllers`, `dnsFailover`) | Any `extensions` key (enabled OR disabled!) on V1 rejected (`V1_EXTENSIONS_FORBIDDEN`). |
| Regional Engine Input | `regionalVersion: 1` -> `simulateRegional` (`region-lab-regions-v1`) | `regionalVersion: 2` -> `simulateRegionalV2` (`region-lab-regions-v2`) | Existing V1 saves stay on V1 adapter/engine unchanged. |
| Result Wire Format | `wireVersion: "native-v1" \| "region-lab-result-v2"` | `wireVersion: "region-lab-result-v3"` | Existing stored runs remain readable, comparable, exportable forever. |
| Export Envelopes | `stressforge-region-version-v1`, `stressforge-region-export-v1` | `stressforge-region-version-v2`, `stressforge-region-export-v2` | Importer accepts both v1 and v2 via strict version discrimination. |

**Default-Disabled V1 Parity Guarantee:** A V2 scenario with zero `connection_pool` nodes and all four `extensions` members absent/empty/`enabled: false` MUST produce **bit-for-bit identical** summary counts, failure counts (`POOL_QUEUE_FULL: 0`, `POOL_TIMEOUT: 0`, `CIRCUIT_OPEN: 0`), latency percentiles, and regional phases as the equivalent V1 scenario for the same `seed`, consuming **zero** additional RNG draws.

---

## 4. Five V2 Numerical Extensions — Exact Schemas, Semantics & Invariants

All V2 scenarios permit an optional strict object `extensions` at the scenario root (`z.strictObject` — zero unknown keys; **NO `extensions.connectionPools`** per UD-01):

```ts
extensions?: {
  circuitBreakers?: CircuitBreakerPolicy[];       // M3b (max 16)
  retryBudgets?: RetryBudgetPolicy[];             // M3c (max 8)
  autoscaleControllers?: AutoscaleController[];   // M3d (max 8)
  dnsFailover?: DnsFailoverConfig | null;         // M3e (max 18 cohorts, <= 6/region)
}
```

---

### 4.1 M3a — Database Connection-Pool Resource (Closing R1 Canonical Shape & R2 State Machine)

**Canonical Representation (UD-01 Resolved — ONE shape across doc, fixtures, checker, and runtime):**
- Node in `graph.nodes[]` (counted inside the `36`-node cap; **max `4` `connection_pool` nodes** per scenario):
  ```ts
  {
    id: Id,
    type: "connection_pool",
    label: string (1..80),
    region: Region,               // MUST be in scenario.regions[]
    x: number (-100000..100000),
    y: number (-100000..100000),
    targetDbNodeId: Id,           // MUST reference the scenario's sole type="db" node
    profileId: Id,                // MUST resolve in profiles[] with component === "connection_pool"
    profileVersion: int(1..1e6),
    replicas: 1                   // literal 1
  }
  ```
  *(No inline `poolProperties` field on graph nodes! All numerical properties live strictly in `profiles[]` with `component: "connection_pool"`.)*

- **Topology & Attachment Rules:**
  1. `targetDbNodeId` MUST reference the scenario's sole `type: "db"` node (`POOL_TARGET_MUST_BE_DB`).
  2. Profile lookup `(profileId, profileVersion)` MUST exist in `profiles[]` with `component === "connection_pool"` (`POOL_PROFILE_MISSING` / `POOL_PROFILE_COMPONENT_MISMATCH`).
  3. Incoming request edges into a `connection_pool` MUST have `mode: "sync"` (`POOL_INCOMING_SYNC_ONLY`) and MUST NOT originate from another `connection_pool` (`POOL_CHAINING_FORBIDDEN`, preventing unbounded pool chains).
  4. A `connection_pool` MUST have **exactly one** outgoing edge (`POOL_SINGLE_DB_EDGE_REQUIRED`), with `to === targetDbNodeId`, `mode: "sync"`, `dispatch: "all"`, `weight: 1`, whose `operationIds` cover the union of all incoming edge `operationIds` (`POOL_EDGE_OPS_INCOMPLETE`).
  5. Cross-region caller-to-pool and pool-to-DB edges are permitted (UD-06); each hop charges its explicit directed `network` matrix pair (`caller.region -> pool.region`, `pool.region -> db.region`) exactly once.
  6. Outage scope (UD-02): `connection_pool` nodes MUST NOT appear in `outage.affectedNodeIds` (`POOL_OUTAGE_TARGET_FORBIDDEN`).

- **Exact Profile Properties (`profiles[].component === "connection_pool"`):**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `maxConnections` | integer (connections) | `16` | `1 .. 512` | Hard cap on `ready + inUse + connecting`. |
| `initialReadyConnections` | integer (connections) | `4` | `0 .. maxConnections` | Pre-warmed idle connections at `t = 0`. |
| `maxWaitingRequests` | integer (requests) | `100` | `0 .. 5000` | Bounded FIFO acquisition queue capacity. When `0`, pool is strictly fail-fast (no waiting for setup or busy release). |
| `acquireTimeoutMs` | integer (`ms`) | `1000` | `1 .. 60000` | Max acquisition wait time; effective waiter expiry is `min(t_arrive + acquireTimeoutMs, ctx.deadline)`. |
| `connectionSetupTime` | `Distribution` (`ms`) | `{ kind: "constant", valueMs: 5 }` | `demand` (`0 .. 60000`; constant `>= 0`) | Time to open a new connection when `ready === 0` and `inUse + connecting < maxConnections`. RNG stream: `"v2:pool-setup"`. |
| `idleEvictionMs` | integer (`ms`) \| `null` | `null` | `null` or `1000 .. 600000` | Optional idle teardown timer (`null` disables eviction). Only armed when `t + idleEvictionMs < end`. |

- **Unified Acquisition, Expiry, Zero-Queue, Release & Drain State Machine (Closing R2):**
  Let each ready connection carry `{ connId, idleGen }` and each queued waiter carry `{ waiterId, call, ctx, arrivedMs, expiresAtMs, resolved: false }`.

  1. **Call arrives at pool at `t` (`totalPoolCalls++`):**
     - **Case 1 — Immediate Ready Lease (`ready > 0`):**
       - Pop one ready connection (`ready--`), increment `conn.idleGen` (invalidating any pending `POOL_IDLE_EVICT` timer for that connection), `inUse++`, `acquiredImmediate++`, record `acquireWaitMs = 0`, attach one-shot `lease = { conn, acquiredAtMs: t, released: false }`, and forward call immediately to `targetDbNodeId`. **Done.** *(Succeeds even when `maxWaitingRequests === 0`!)*
     - **Case 2 — No Ready Connection (`ready === 0`): Waiter Admission FIRST (before any setup!):**
       - **2a. Queue Full / Zero-Queue (`waiting.length >= maxWaitingRequests`):**
         - Reject **immediately** at `t` with `POOL_QUEUE_FULL` (`queueRejections++`).
         - Do **NOT** increment `connecting`, do **NOT** start a setup, do **NOT** touch the DB. **Done.** *(When `maxWaitingRequests === 0`, every call arriving with `ready === 0` deterministically terminates immediately as `POOL_QUEUE_FULL`.)*
       - **2b. Admitted to FIFO Wait Queue (`waiting.length < maxWaitingRequests`):**
         - Create waiter `w = { waiterId: ++seq, call, ctx, arrivedMs: t, expiresAtMs: Math.min(t + acquireTimeoutMs, ctx.deadline), resolved: false }` and push `w` to FIFO tail of `waiting`.
         - **Unconditionally bind exactly ONE expiry mechanism at priority `0`:**
           - If `t + acquireTimeoutMs < ctx.deadline`: schedule `POOL_ACQUIRE_TIMEOUT(w.waiterId)` at `t + acquireTimeoutMs` (**priority `0`**).
           - Else (`ctx.deadline <= t + acquireTimeoutMs`): root's existing `expire(ctx)` at `ctx.deadline` (**priority `0`**) owns expiry (deterministic tie-break: root `DEADLINE` wins if `t + acquireTimeoutMs === ctx.deadline`, never both!).
         - **Now evaluate connection setup trigger:**
           - If `inUse + connecting < maxConnections && connecting < waiting.length`:
             - `connecting++`, `setupsStarted++`, `setupId = ++pool.setupSeq`, `setupMs = sample(connectionSetupTime, seed, "v2:pool-setup", pool.id, setupId)`.
             - Schedule `POOL_CONN_SETUP_COMPLETE(setupId)` at `t + setupMs` (**priority `1`**).
  2. **`POOL_ACQUIRE_TIMEOUT(waiterId)` fires at `t` (priority `0`):**
     - If `w.resolved === true`: **no-op** (stale timer invalidated by earlier grant or root deadline).
     - Else: set `w.resolved = true`, remove `w` from `waiting`, `acquireTimeouts++`, fail call with `POOL_TIMEOUT` (never acquires a lease). Any already-scheduled `POOL_CONN_SETUP_COMPLETE` continues asynchronously (no zero-time TCP teardown fiction) and lands in Step 4.
  3. **Root `expire(ctx)` fires at `t = ctx.deadline` (priority `0`):**
     - **If call is still waiting in `waiting` (`w.resolved === false`):** set `w.resolved = true`, remove `w` from `waiting`, `cancelledWhileWaiting++`; root records `DEADLINE` (acquires zero leases).
     - **If call already holds an active lease (`lease.released === false`):** root records `DEADLINE`, **and the lease stays `inUse` until the downstream DB call completes or aborts** (never teleporting a busy DB connection back to `ready`).
  4. **`POOL_CONN_SETUP_COMPLETE(setupId)` fires at `t` (priority `1`):**
     - `connecting--`, `setupsCompleted++`, allocate `conn = { connId: ++connSeq, idleGen: 0 }`.
     - Pop the first live (`!resolved`) waiter `w` from FIFO head of `waiting` (note: any priority-`0` expiries at the same timestamp `t` have ALREADY fired!).
     - If such a live waiter `w` exists: set `w.resolved = true`, `inUse++`, `acquiredAfterWait++`, record `acquireWaitMs = t - w.arrivedMs`, attach `lease = { conn, acquiredAtMs: t, released: false }`, and forward to `targetDbNodeId`.
     - Else (no live waiters remain): place `conn` in `ready` (`ready++`); if `idleEvictionMs !== null && t + idleEvictionMs < end`, schedule `POOL_IDLE_EVICT(conn.connId, ++conn.idleGen)` at `t + idleEvictionMs` (**priority `2`**).
  5. **`POOL_LEASE_RELEASE` on downstream DB completion/abort at `t` (synchronous inside priority `1` DB return):**
     - Assert `!lease.released`; set `lease.released = true`, `inUse--`, record `leaseDurationMs = t - lease.acquiredAtMs`.
     - If a live FIFO waiter `w` exists in `waiting`: pop `w`, set `w.resolved = true`, `inUse++`, `acquiredAfterWait++`, record `acquireWaitMs = t - w.arrivedMs`, attach new `lease` for `conn`, forward immediately to `targetDbNodeId`.
     - Else: return `conn` to `ready` (`ready++`); if `idleEvictionMs !== null && t + idleEvictionMs < end`, schedule `POOL_IDLE_EVICT(conn.connId, ++conn.idleGen)` at `t + idleEvictionMs` (**priority `2`**).
  6. **`POOL_IDLE_EVICT(connId, expectedGen)` fires at `t` (priority `2`):**
     - If `conn` is no longer in `ready` or `conn.idleGen !== expectedGen`: **no-op** (stale timer).
     - Else: remove `conn` from `ready` (`ready--`, `evictions++`).
  7. **No Double-Counted Waits:** Acquisition wait `[t_arrive, t_lease_acquired]` and downstream DB wait/service `[t_db_arrive, t_db_complete]` are strictly disjoint intervals.
  8. **Exact Conservation Laws & Honest End-of-Drain Reporting (`t = stop = end + drainMs`):**
     - **At every event `t <= stop`:**
       1. `ready + inUse + connecting <= maxConnections`
       2. `ready + inUse + connecting === initialReadyConnections + setupsStarted - evictions` (where `setupsStarted === setupsCompleted + connecting`)
       3. `totalPoolCalls === acquiredImmediate + acquiredAfterWait + acquireTimeouts + queueRejections + cancelledWhileWaiting + waiting.length`
     - **At `t = stop`:** Because V1 enforces `op.deadlineMs <= drainMs` for every operation and every root arrives at `t_arr < end`, every waiter's `expiresAtMs <= ctx.deadline < end + op.deadlineMs <= stop`, guaranteeing **`waiting.length === 0`** at `t = stop`. However, an in-flight DB call that outlived its root deadline OR an orphan connection setup (`connectionSetupTime <= 60,000 ms`) scheduled past `stop` may remain unfinished at `t = stop`. The engine **does not** falsely force `inUse = 0` or `connecting = 0`; it reports exact `endState` (at `t = end`) AND `postDrainState: { ready, inUse, connecting, waiting: 0, unfinishedLeasesAtStop: inUse, unfinishedSetupsAtStop: connecting }` while maintaining Conservation Laws 1–3!

- **Required Result Counters (`result.extensions.connectionPools[]`):**
  `poolId`, `targetDbNodeId`, `calls`, `acquiredImmediate`, `acquiredAfterWait`, `acquireTimeouts`, `queueRejections`, `cancelledWhileWaiting`, `setupsStarted`, `setupsCompleted`, `evictions`, `peakInUse`, `peakConnecting`, `peakWaiting`, `occupancyRatio`, `acquireWaitMs: { meanMs, p50Ms, p95Ms, p99Ms, maxMs }`, `leaseDurationMs: { meanMs, p95Ms }`, `endState: { ready, inUse, connecting, waiting }`, `postDrainState: { ready, inUse, connecting, waiting, unfinishedLeasesAtStop, unfinishedSetupsAtStop }`.

---

### 4.2 M3b — Circuit-Breaker Dependency Policy

**Representation:** Policy attached to an outgoing synchronous request edge (NOT a request-path node).

- **Max instances:** `<= 16` circuit breakers per scenario.
- **Attachment Scope (`scope`) & Semantic Rules (Closing R1 C04/C05):**
  ```ts
  scope: {
    kind: "edge";
    edgeId: Id;            // MUST reference an existing edge in graph.edges[]
    operationIds: Id[];    // non-empty unique subset of edge.operationIds (1..8)
  }
  ```
  - Target edge MUST have `mode === "sync"` (`BREAKER_ASYNC_EDGE_FORBIDDEN`).
  - Target edge MUST NOT connect `queue -> worker` (`BREAKER_QUEUE_WORKER_FORBIDDEN`).
  - Every `operationId` in `scope.operationIds` MUST exist in `edge.operationIds` (`BREAKER_UNKNOWN_OPERATION`).
  - **No overlap across ALL declared breakers:** at most ONE breaker in `circuitBreakers[]` may cover any `(edgeId, operationId)` pair (`BREAKER_OVERLAPPING_SCOPE`).

- **Exact Fields, Units, Defaults & Bounds:**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `id` | `Id` | — | Global unique `Id` | Policy identifier. |
| `label` | string | `"Circuit breaker"` | `1..80` chars | Visual only. |
| `enabled` | boolean | `true` | `boolean` | When `false`, completely inert (V1 parity). |
| `windowMs` | integer (`ms`) | `10000` | `1000 .. 60000` | Rolling observation window for completed downstream attempts. |
| `minimumSamples` | integer (calls) | `20` | `1 .. 10000` | Minimum counted completions in `[t - windowMs, t]` before `CLOSED -> OPEN`. |
| `failureRateThreshold` | number (ratio) | `0.5` | `0.01 .. 1.0` | Trips `CLOSED -> OPEN` when `failures / samples >= failureRateThreshold`. |
| `countedFailures` | enum[] | `["QUEUE_FULL", "RATE_LIMITED", "DEADLINE", "UNAVAILABLE", "POOL_TIMEOUT", "POOL_QUEUE_FULL"]` | non-empty unique subset; **`CIRCUIT_OPEN` forbidden** | Explicit downstream failure classification (`BREAKER_SELF_COUNT_FORBIDDEN`). |
| `openDurationMs` | integer (`ms`) | `10000` | `500 .. 60000` | Fixed time in `OPEN` before `HALF_OPEN`. |
| `halfOpenMaxProbes` | integer (probes) | `3` | `1 .. 20` | Max concurrent & per-cycle probe attempts in `HALF_OPEN`. |
| `halfOpenSuccessesToClose` | integer (probes) | `2` | `1 .. halfOpenMaxProbes` | Successful probe completions required to close (`BREAKER_PROBE_BOUNDS`). |

- **State Machine & Concurrency Rules:**
  - States: `CLOSED` (code `0`, initial at `t = 0`), `OPEN` (code `1`), `HALF_OPEN` (code `2`).
  - `CLOSED` admits call tagged with `breakerEpoch`; `OPEN` rejects immediately at `t` with `CIRCUIT_OPEN` (0 downstream work, 0 rolling-window failure recorded); `HALF_OPEN` admits up to `halfOpenMaxProbes` per epoch (`isProbe: true`), rejecting excess calls with `CIRCUIT_OPEN`.
  - Stale-epoch completions (`attempt.breakerEpoch !== currentEpoch`) increment `staleEpochCompletions` and NEVER trigger transitions.
  - Transition to `OPEN` at `t` increments `breakerEpoch` and schedules `BREAKER_HALF_OPEN(breakerId, currentEpoch)` at `t + openDurationMs` (**priority `2`**) ONLY if `t + openDurationMs <= stop`. Opening does NOT cancel already-admitted downstream calls.
  - `CIRCUIT_OPEN` is non-retryable in V2 (`retryOnCircuitOpen: false`).
- **Required Result Counters (`result.extensions.circuitBreakers[]`):**
  `breakerId`, `edgeId`, `admittedCalls`, `rejectedOpenCalls`, `probesAdmitted`, `probesSucceeded`, `probesFailed`, `staleEpochCompletions`, `transitionsToOpen`, `transitionsToHalfOpen`, `transitionsToClosed`, `timeOpenMs`, `timeHalfOpenMs`, `timelineTruncated`, `droppedTimelineEntries`, `stateTimeline` (compact tuples `[atMs, stateCode]`, max **`32`** entries per side — §6.3).

---

### 4.3 M3c — Shared Retry-Budget Policy (Closing R5)

**Representation:** Shared policy bounding extra retry attempts across scopes (NOT a request-path node). Preserves V1 `operation.idempotent` and `operation.retry.maxAttempts (1..3)`.

- **Max instances:** `<= 8` retry budgets per scenario.
- **Attachment Scope (`scope`) & Uniqueness:**
  ```ts
  scope:
    | { kind: "global" }                         // specificity rank 1
    | { kind: "region"; region: Region }         // specificity rank 2 (region MUST be in scenario.regions[])
    | { kind: "operation"; operationId: Id }     // specificity rank 3
  ```
  - At most **one** budget per exact scope key (`global`, `region:<r>`, `operation:<op>`) (`RETRY_DUPLICATE_SCOPE`).
  - If `scope.kind === "region"`, `scope.region` MUST be in `scenario.regions[]` (`RETRY_INACTIVE_REGION`).

- **Exact Fields, Units, Defaults & Bounds:**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `id` | `Id` | — | Global unique `Id` | Policy identifier. |
| `label` | string | `"Retry budget"` | `1..80` chars | Visual only. |
| `enabled` | boolean | `true` | `boolean` | When `false`, completely inert (V1 parity). |
| `maxRetryRatio` | number (fraction) | `0.2` | `0.0 .. 1.0` | Each original first attempt admitted in scope deposits `maxRetryRatio` tokens (capped at `burstAllowance`). |
| `burstAllowance` | integer (tokens) | `10` | `0 .. 10000` | Maximum stored retry token ceiling. |
| `initialTokens` | integer (tokens) | `10` | `0 .. burstAllowance` | Starting token balance at `t = 0` (`RETRY_INITIAL_EXCEEDS_BURST`). |
| `minRetriesPerSecond` | number (tokens/s) | `0` | `0 .. 100` | Optional lazy time-based trickle refill (**`0` timer events**). |
| `jitterStrategy` | enum | `"full"` | `"none" \| "equal" \| "full"` | Deterministic backoff jitter strategy applied when this budget is the highest-specificity matching enabled budget (below). |

- **Unambiguous Overlap Precedence & Exact Float-Token Threshold (Closing R5):**
  1. **Single Token Threshold Constant:** Define **`RETRY_TOKEN_EPS = 1e-12`**. Everywhere a budget checks token sufficiency, the exact predicate is **`tokens >= 1 - RETRY_TOKEN_EPS`** (handling IEEE-754 accumulation such as `10 * 0.1 = 0.9999999999999999`), and deduction is **`tokens = Math.max(0, tokens - 1)`**.
  2. **Deterministic Backoff/Jitter Owner:** When multiple enabled retry budgets match a root `(originRegion, operationId)` (up to 3: one `operation`, one `region`, one `global`), **exactly one** budget owns `jitterStrategy`, chosen strictly by highest scope specificity:
     **`operation` (rank 3) > `region` (rank 2) > `global` (rank 1)**.
     *(Because exact scope keys are unique, the winning budget is ALWAYS unique! Example: `global` (`"none"`) + `operation` (`"full"`), `baseBackoffMs = 100`, `uniform = 0.5` -> `operation` wins deterministically -> `delayMs = 50 ms`, never `100 ms`.)*
  3. **Atomic All-or-Nothing Token Gate:**
     - **First attempt (`attempt === 1`):** Always admitted without consuming retry tokens. On every matching enabled budget at `t`: lazily apply trickle `tokens = Math.min(burstAllowance, tokens + ((t - lastRefillMs) / 1000) * minRetriesPerSecond); lastRefillMs = t`, then deposit `tokens = Math.min(burstAllowance, tokens + maxRetryRatio)`.
     - **Retry eligibility when attempt `k >= 1` fails at `t`:**
       - Check 1: `operation.idempotent === true && k < operation.retry.maxAttempts`.
       - Check 2: Failure is retryable (`!== "DEADLINE"` and `!== "CIRCUIT_OPEN"`).
       - Check 3: Select the unique highest-specificity matching enabled budget `owner` (`operation > region > global`), compute `base = Math.min(maxBackoffMs, baseBackoffMs * 2^(k - 1))`, and compute `delayMs` via `owner.jitterStrategy` using isolated RNG stream `"v2:retry-jitter"`:
         - `"none"`: `delayMs = base`
         - `"equal"`: `delayMs = base / 2 + uniform(seed, "v2:retry-jitter", rootKey, k) * (base / 2)`
         - `"full"`: `delayMs = uniform(seed, "v2:retry-jitter", rootKey, k) * base`
       - Check 4 (**Deadline before token consumption**): If `t + delayMs >= ctx.deadline`, consume **zero** tokens, increment `retriesSuppressedByDeadline++` on matching budgets, finalize root failure immediately.
       - Check 5 (**Atomic multi-budget check & deduct**): Lazily apply time trickle at `t` on every matching enabled budget `b`. If **EVERY** matching enabled budget satisfies `b.tokens >= 1 - RETRY_TOKEN_EPS`, deduct `b.tokens = Math.max(0, b.tokens - 1)` from **every** matching enabled budget (`retriesGranted++`) and schedule attempt `k + 1` at `t + delayMs` (**priority `3`**). Otherwise deduct **zero** tokens from **all** budgets (`retriesSuppressedByBudget++` on failing budgets, zero partial deduction!) and finalize the root with its underlying attempt failure reason.
  4. **Warmup Boundary (UD-05):** Token balance carries continuously across `t = warmupMs`; reported counters count measurement-window roots `[warmupMs, end)` only; `endTokens` captures exact balance at `t = end`.
  5. **Conservation Law:** Per root population, `totalAttempts === firstAttempts + retriesGranted`, `amplificationRatio = firstAttempts > 0 ? totalAttempts / firstAttempts : 1`; per budget, `tokensSpent === retriesGranted`.
- **Required Result Counters (`result.extensions.retryBudgets[]`):**
  `budgetId`, `scopeKind`, `scopeTarget`, `firstAttempts`, `retriesRequested`, `retriesGranted`, `retriesSuppressedByBudget`, `retriesSuppressedByDeadline`, `retriesSuppressedByPolicy`, `amplificationRatio`, `minTokensObserved`, `endTokens`.

---

### 4.4 M3d — Autoscaling Controller

**Representation:** Controller attached to **one** eligible scalable deployment node (`cdn`, `lb`, `gateway`, `app`, `cache`, `worker`). Driven purely by **modeled busy-slot utilization**, NOT CPU%/memory% or Kubernetes HPA equivalence.

- **Max instances:** `<= 8` controllers per scenario; at most **one** controller per `targetNodeId` (`AUTOSCALE_DUPLICATE_TARGET`).
- **Eligible targets:** `cdn | lb | gateway | app | cache | worker` ONLY (`AUTOSCALE_TARGET_NOT_SCALABLE`).
- **Exact Fields, Units, Defaults & Bounds:**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `id` | `Id` | — | Global unique `Id` | Controller identifier. |
| `label` | string | `"Autoscaler"` | `1..80` chars | Visual only. |
| `enabled` | boolean | `true` | `boolean` | When `false`, completely inert. |
| `targetNodeId` | `Id` | — | Existing scalable node ID | Controlled deployment. |
| `minReplicas` | integer (replicas) | `1` | `1 .. 200` | Must satisfy `minReplicas <= node.replicas <= maxReplicas` (`AUTOSCALE_REPLICA_BOUNDS`). |
| `maxReplicas` | integer (replicas) | `10` | `minReplicas .. 200` | Upper bound respecting V1 `200`-replica cap. |
| `targetUtilization` | number (ratio) | `0.7` | `0.10 .. 0.95` | Desired modeled busy-slot ratio across `READY` replicas. |
| `toleranceBand` | number (ratio) | `0.05` | `0.0 .. 0.25` | Deadband preventing oscillation. |
| `evaluationIntervalMs` | integer (`ms`) | `5000` | `1000 .. 60000` | Periodic evaluation tick interval (`t = k * evaluationIntervalMs` strictly while `t < end`). |
| `metricWindowMs` | integer (`ms`) | `10000` | `1000 .. 60000` | Past-only trailing observation window `[max(0, t - metricWindowMs), t]`. |
| `scaleUpStepMax` | integer (replicas) | `2` | `1 .. 50` | Max replicas launched per evaluation tick. |
| `scaleDownStepMax` | integer (replicas) | `1` | `1 .. 50` | Max replicas moved to `DRAINING` per evaluation tick. |
| `scaleUpStabilizationMs` | integer (`ms`) | `15000` | `0 .. 300000` | Cooldown after a scale-up before next scale-up. |
| `scaleDownStabilizationMs` | integer (`ms`) | `60000` | `0 .. 300000` | Cooldown after any scale-up or scale-down before scaling down. |
| `startupReadinessMs` | `Distribution` (`ms`) | `{ kind: "constant", valueMs: 10000 }` | `demand` (`0 .. 300000`; constant `>= 0`) | Delay from `STARTING` to `READY` (`"v2:autoscale-startup"`). |
| `drainGraceMs` | integer (`ms`) | `15000` | `0 .. 60000` | Bounded grace period for `DRAINING` replica before forced termination (`UNAVAILABLE`). |

- **Lifecycle, Stop Rules & Outage Interaction:**
  - States: `STARTING | READY | DRAINING | TERMINATED`. At `t = 0`, `node.replicas` instances are `READY`.
  - `AUTOSCALE_EVAL` (**priority `2`**) runs ONLY at `t = k * evaluationIntervalMs < end` (stops before drain `[end, stop]`).
  - Scale-up spawns `delta` `STARTING` instances (serving `0` requests) and schedules `REPLICA_READY` at `t + sample(startupReadinessMs, ...)` (**priority `2`**) if `<= stop`.
  - Scale-down selects `|delta|` `READY` instances with fewest active calls (tie-broken by highest instance index) -> `DRAINING` (accepts `0` new calls; finishes in-flight/queued calls -> immediate `TERMINATED` when idle, or forced abort `UNAVAILABLE` + `TERMINATED` at `REPLICA_DRAIN_EXPIRE` `t + drainGraceMs`, **priority `0`**).
  - Outage interaction: while `targetNodeId` is stopped by an active outage, newly becoming `READY` replicas remain unavailable until outage end; autoscaling NEVER heals an active outage.
- **Required Result Counters (`result.extensions.autoscaleControllers[]`):**
  `controllerId`, `targetNodeId`, `evaluations`, `scaleUpDecisions`, `scaleDownDecisions`, `replicasStarted`, `replicasReady`, `replicasDrainedClean`, `replicasForceTerminated`, `callsAbortedOnForceDrain`, `minReadyReplicas`, `maxReadyReplicas`, `endReplicas: { desired, ready, starting, draining }`, `timelineTruncated`, `droppedTimelineEntries`, `timeline` (compact tuples `[atMs, desired, ready, starting, draining]`, max **`32`** entries per side — §6.3).

---

### 4.5 M3e — DNS-Aware Routing & Failover

**Representation:** Explicit origin resolver cohorts + authoritative health/TTL policy attached to regional routing (NOT a request-path box). Validates the declared synthetic cohort model only (does not claim real-world ISP/public DNS fidelity).

- **Scope & Validation Rules (Closing R1 C06/C07):**
  - Every cohort's `region` MUST be in `scenario.regions[]` (`DNS_COHORT_INACTIVE_REGION`).
  - Per active region in `scenario.regions[]`: **`1 .. 6` cohorts** (`DNS_COHORT_PER_REGION_LIMIT`), total `<= 18` cohorts across `<= 3` regions, and `sum(shareBps) === 10000` (`DNS_COHORT_SHARES_INVALID`).
  - Every cohort: `initialCacheState === "cold" => initialRemainingTtlMs === 0` (`DNS_COLD_CACHE_TTL`), `initialRemainingTtlMs <= answerTtlMs` (`DNS_INITIAL_TTL_EXCEEDS_ANSWER`), `ttlClampMinMs <= ttlClampMaxMs` (`DNS_TTL_CLAMP_ORDER`).
  - All cohort structural invariants are enforced whenever `dnsFailover !== null` (so flipping `enabled: true` cannot activate an invalid cohort set!).

- **Exact Fields, Units, Defaults & Bounds:**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `enabled` | boolean | `false` | `boolean` | When `false` or `null`, exact V1 `RegionalRuntime` routing unchanged. |
| `dnsAvailable` | literal `true` | `true` | `true` | Explicit documented assumption: authoritative DNS remains reachable during app outages. |
| `authoritativeHealthCheckMs` | integer (`ms`) | `5000` | `500 .. 60000` | Periodic authoritative health probe interval (`t = k * authoritativeHealthCheckMs < end`). |
| `unhealthyThreshold` | integer (checks) | `2` | `1 .. 10` | Consecutive failed checks to remove entry from published authoritative answer. |
| `healthyThreshold` | integer (checks) | `2` | `1 .. 10` | Consecutive healthy checks to restore entry. |
| `answerTtlMs` | integer (`ms`) | `30000` | `1000 .. 300000` | Authoritative record TTL (floor `1000 ms`). |
| `lookupDelay` | `Distribution` (`ms`) | `{ kind: "constant", valueMs: 15 }` | `demand` (`0 .. 10000`; constant `>= 0`) | Charged **only on cache miss/refresh** (`"v2:dns-lookup"`). |
| `cohorts[]` | array (`1..18`) | 1 warm cohort (`10000` bps) per active region | `1..6`/active region, unique `Id`, `shareBps: 1..10000` summing to `10000`/region | `initialCacheState: "warm" \| "cold"`, `initialRemainingTtlMs: 0..answerTtlMs`, `ttlClampMinMs/MaxMs: 1000..300000`, `respectsApplicationFallback: boolean` (default `false`). |

- **Behavior & Zero Double-Counting:**
  1. Root selects cohort via `choose(regionCohorts, c => c.shareBps, uniform(seed, "v2:dns-cohort", root.key))` (skipped when disabled).
  2. Cache hit (`now < cache.expiresAtMs`): `0 ms` lookup delay; dispatches directly to `cache.entryNodeId` (stale failed entry fails with `UNAVAILABLE`, `requestsSentToStaleAnswer++`, never mid-flight rerouted).
  3. Cache miss/expired: coalesced single-flight lookup per `(cohortId, operationId)` completing at `t + sample(lookupDelay, ...)` (**priority `2`**), setting `expiresAtMs = completionTime + clamp(answerTtlMs, ttlClampMinMs, ttlClampMaxMs)`. Root deadline is NEVER reset during lookup (`lookupDeadlineExpiries++` if expired while waiting).
  4. When `respectsApplicationFallback === false`, V1 `routing[].detectionMs`/`switchMs`/`failbackMs` are NOT layered on top of DNS resolution.
- **Required Result Counters (`result.extensions.dnsFailover`):**
  `totalResolutions`, `cacheHits`, `cacheMisses`, `coalescedWaiters`, `lookupDeadlineExpiries`, `requestsSentToStaleAnswer`, `authoritativeAnswerChanges`, `perCohort[]` (`cohortId`, `region`, `hits`, `misses`, `staleRequests`, `answerChanges`, `avgLookupMs`), `timelineTruncated`, `droppedTimelineEntries`, `timeline` (compact tuples `[atMs, scopeIdx, entryIdx, reasonCode]`, max **`64`** entries per side — §6.3).

---

## 5. Unified Horizon, Timer Lifetimes & Simultaneous-Event Priority Table

- **Exact Execution Windows (matching `component-engine.ts:185-187`):**
  - Warmup: `[0, warmupMs)` (`warmupMs <= 120,000 ms`)
  - Measurement: `[warmupMs, end)` where `end = warmupMs + durationMs <= 3,720,000 ms`
  - Drain: `[end, stop]` where `stop = end + drainMs <= 3,780,000 ms`
- **Explicit Timer Stopping Rules (Closing R4):**
  - `AUTOSCALE_EVAL`, `DNS_AUTH_HEALTH_CHANGE`, and new `POOL_IDLE_EVICT` arming stop strictly before `end` (`t < end`).
  - `BREAKER_HALF_OPEN`, `POOL_CONN_SETUP_COMPLETE`, `POOL_ACQUIRE_TIMEOUT`, `REPLICA_READY`, `REPLICA_DRAIN_EXPIRE`, and `DNS_LOOKUP_COMPLETE` run up to `stop` (`<= 3,780,000 ms`).
- **Strict Heap Order `(time, priority, sequence)`:**

| Priority | V1 Events (Unchanged) | New V2 Events | Rationale |
|---|---|---|---|
| **`0`** | `outage start`, `outage end`, `root deadline expire(ctx)` | `POOL_ACQUIRE_TIMEOUT`, `REPLICA_DRAIN_EXPIRE` | Hard expiries & faults fire before any completion or admission at the same `t`. |
| **`1`** | `service complete`, `bandwidth complete`, `response return`, `queue ack`, `replica apply` | `POOL_CONN_SETUP_COMPLETE`, `POOL_LEASE_RELEASE` (inline on DB return) | Completions & lease releases free capacity before control ticks or new arrivals at `t`. |
| **`2`** | `warmup reset`, `route health detect`, `route switch / failback` | `BREAKER_HALF_OPEN`, `AUTOSCALE_EVAL`, `REPLICA_READY`, `DNS_AUTH_HEALTH_CHANGE`, `DNS_LOOKUP_COMPLETE`, `POOL_IDLE_EVICT` | Control-plane state updates observe post-completion state and take effect before arrivals at `t`. |
| **`3`** | `root arrival`, `retry attempt`, `downstream forward`, `queue redelivery` | *(Retries gated by M3c still schedule at priority `3`)* | Arrivals & retries see up-to-date outage, breaker, replica, and DNS state at `t`. |

---

## 6. Bounded Expansion, Transition-Derived Admission & Provable Result Budget (Closing R3 & R4)

### 6.1 Unchanged Hard Ceilings (`FOUNDATION_LIMITS` & `REGION_POLICY`)

- Scenario JSON: **`<= 90 KiB`** (`92,160` B)
- Graph: **`2..36` nodes** (including `<= 4` `connection_pool` nodes), **`<= 120` edges**, `1..3` regions, `1..8` ops, `<= 36` profiles
- Execution: **`2,000,000` events**, **`200,000` pending events**, **`100,000` live calls**, **`600,000` observations**, **`45,000 ms` wall time**, **`256 MiB` heap/RSS**, **`2 MiB` (`2,097,152` B) aggregate result JSON**

### 6.2 Exact Transition-Derived Event Bounds & V2 Server Admission Formula (Closing R4)

Let `end = (warmupSeconds + durationSeconds) * 1000` (`<= 3,720,000 ms`), `stop = end + drainSeconds * 1000` (`<= 3,780,000 ms`), `roots` = V1 conservative root count (`region-policy.ts:168-173`), `maxAttempts = max(op.retry.maxAttempts)` (`1..3`), and `poolVisits(nodeId)` = exact DAG multiplicity of `connection_pool` nodes reachable from `nodeId` (including `queue.maxDeliveryAttempts` multiplication, mirroring `visits()` in `region-policy.ts:153-166`). Let `maxPoolVisitsPerAttempt = max over routing entry/fallback nodes r of poolVisits(r)` and `totalPoolCalls = roots * maxAttempts * maxPoolVisitsPerAttempt`.

| Extension | Max Entities | Active Horizon | Exact Transition-Derived Upper Bound (Per Single Execution Side) |
|---|---|---|---|
| **M3a** `connection_pool` | `4` (inside `36`-node cap) | Waiters `< stop`; `POOL_IDLE_EVICT < end` | `poolEvents = totalPoolCalls` (max `POOL_ACQUIRE_TIMEOUT`) `+ sum_p(idleEvictionMs === null ? min(totalPoolCalls, maxConn - initReady) : min(totalPoolCalls, maxConn * (1 + ceil(end / idleEvictionMs))) + min(totalPoolCalls, maxConn * ceil(end / idleEvictionMs)))` |
| **M3b** `circuitBreakers` | `16` | `<= stop` (`3,780s`) | `breakerEvents = sum_{enabled b}(ceil(stop / b.openDurationMs))` (max `16 * 7,560 = 120,960` at `500 ms` floor) |
| **M3c** `retryBudgets` | `8` | Lazy on call (`0` timers) | `retryBudgetEvents = 0` (`maxAttempts <= 3` already inside V1 `roots * maxAttempts`) |
| **M3d** `autoscaleControllers` | `8` (`maxReplicas <= 200`) | Ticks `< end` (`3,720s`); ready/drain `<= stop` | `evalTicks(a) = floor((end - 1) / evalMs)`, `upTicks(a) = min(evalTicks, 1 + floor(end / max(evalMs, upStabMs)))`, `downTicks(a) = min(evalTicks, 1 + floor(end / max(evalMs, downStabMs)))`; `autoscaleEvents = sum_{enabled a}(evalTicks + upTicks * scaleUpStepMax + downTicks * scaleDownStepMax)` |
| **M3e** `dnsFailover` | `18` cohorts (`<= 6`/region) | Health `< end`; lookups `<= stop` | `dnsEvents = dnsEnabled ? ceil(end / authCheckMs) + sum_{c}(ops.length * (1 + ceil(end / clamp(answerTtlMs, c.ttlClampMinMs, c.ttlClampMaxMs)))) : 0` |

**Combined Pre-Admission Estimator (`resolveScenarioV2`):**
```text
estimatedEventsV1SingleSide = 100 + roots * (5 + 12 * maxAttempts * maxEntryVisitsV1)
v2ExtraPerSide = poolEvents + breakerEvents + retryBudgetEvents + autoscaleEvents + dnsEvents
sideCount = scenario.runOptions.repetitions * (scenario.runOptions.mode === "paired" ? 2 : 1)
estimatedEventsV2 = (estimatedEventsV1SingleSide + v2ExtraPerSide) * sideCount
```
- **Parity:** When all V2 extensions are absent/disabled (`pools = 0`, `enabled breakers = 0`, `enabled autoscalers = 0`, `!dnsEnabled`), `v2ExtraPerSide === 0` -> `estimatedEventsV2 === estimatedEventsV1` identically!
- **Fail-closed gate:** If `estimatedEventsV2 > 2_000_000`, server admission rejects immediately with `400 VALIDATION_FAILED` (`REGION_ADMISSION_LIMIT`) — **never silently raising `2,000,000`**. Notice that adversarial max-entity/min-timer combinations across `10` paired sides (e.g., `16` breakers @ `500 ms` × `10` = `1,209,600` + `8` autoscalers @ `1000 ms`, `step=50`, `stab=0` × `10`) are **deterministically rejected before execution**, as intended!

### 6.3 Provable Whole-Result Aggregate Byte Budget (`<= 2,097,152` B — Closing R3)

The aggregate stored `region-lab-result-v3` JSON across **all repetitions (`1..5`) and both sides (`baseline` + `outage` = max `10` execution sides)** MUST satisfy `Buffer.byteLength(JSON.stringify(result)) <= 2,097,152` bytes (`2 MiB`, unchanged!).

1. **Whole-Result Byte Allocation:**
   - **Base V1 core result + HDR histograms + 60-bucket timelines + metadata:** up to `1,703,936` B (`1,664 KiB`).
   - **Dedicated V2 Extensions Aggregate Allowance (ALL `<= 10` sides combined):** **`<= 393,216` B (`384 KiB`)**.
2. **Exact Compact Serialized Record Schemas & Tightened Per-Side Timeline Caps:**
   - **Circuit breaker `stateTimeline`:** Array of compact 2-tuples `[atMs: int, stateCode: 0|1|2]` (`0=CLOSED, 1=OPEN, 2=HALF_OPEN`), capped at **`<= 32` entries per breaker per side** (`<= 14` B/entry -> `<= 448` B/breaker/side -> `<= 7,168` B for 16 breakers/side -> `<= 71,680` B across 10 sides).
   - **Autoscaler `timeline`:** Array of compact 5-tuples `[atMs: int, desired: int, ready: int, starting: int, draining: int]`, capped at **`<= 32` entries per controller per side** (`<= 28` B/entry -> `<= 896` B/controller/side -> `<= 7,168` B for 8 controllers/side -> `<= 71,680` B across 10 sides).
   - **DNS `timeline`:** Array of compact 4-tuples `[atMs: int, scopeIdx: int, entryIdx: int, reasonCode: 0|1|2|3]` (`scopeIdx = -1` for authoritative or `0..17` indexing `perCohort`; `entryIdx = -1` for `null` or node index; `reasonCode: 0=INIT, 1=AUTH_FAIL, 2=AUTH_RECOVER, 3=COHORT_REFRESH`), capped at **`<= 64` entries per side** (`<= 20` B/entry -> `<= 1,280` B/side -> `<= 12,800` B across 10 sides).
   - **Non-truncatable numerical summaries (all `4` pools + `16` breakers + `8` retry budgets + `8` autoscalers + `1` DNS with `18` cohorts across `10` sides with max 64-char IDs):** constructively measured at **`239,401` B (`233.79 KiB`, strictly `<= 256 KiB`)**!
   - **Constructive Maximum-Configuration Total (verified by `verify-m2-contracts-v2.mjs`):** Complete worst-case V2 extensions JSON (summaries + full `32`/`32`/`64` timelines, max `64`-char IDs, `10` execution sides) serializes to **`365,151` B (`356.59 KiB`, strictly `<= 393,216` B = `384 KiB`)** — leaving **`>= 1,703,936` B (`1.625 MiB`)** inside the `2 MiB` ceiling for base V1 results/histograms!
3. **Runtime Two-Pass Aggregate Byte Gate (Zero Silent Counter Loss):**
   - **Pass 1:** Serialize complete `region-lab-result-v3` and measure `totalBytes = Buffer.byteLength(JSON.stringify(result))` and `extBytes = Buffer.byteLength(JSON.stringify(allSidesExtensions))`. Assert `extBytes <= 393_216`.
   - **Pass 2 (only if `totalBytes > 2_097_152`):** Drop **only** display timelines (`stateTimeline = []`, `timeline = []`), setting `timelineTruncated: true`, `timelineOmittedForBudget: true` while preserving **100% of numerical counters, summaries, and HDR histograms**, and re-measure `totalBytes`.
   - **Fail-closed:** If `totalBytes` STILL exceeds `2,097,152`, reject with `FoundationError("BUDGET_EXCEEDED", "Aggregate result exceeds 2 MiB limit")` — never raise `2 MiB` and never discard numerical accuracy evidence.

---

## 7. Profile Provenance & Custom-Fork Contract (Resolving A04 & A09)

1. **Trusted registry profiles (`origin: "reference" | "measured"`):** Server checks exact canonical digest against the built-in registry (`region-policy.ts:140-151`). Any modification while retaining `origin: "reference"` or `"measured"` fails closed (`REGION_PROFILE_UNTRUSTED`).
2. **Mandatory editor fork workflow:** Editing a `reference`/`measured` profile requires an explicit fork choice ("Fork for this component only" default, or "Fork for all N sharing components"), creating a new `origin: "custom"` profile with `provenance: "Custom edit forked from <baseId>@<v> (<originalOrigin>); uncalibrated assumption"`. Forked profiles NEVER retain `origin: "measured"` or inherit Stage 8 claims.
3. **New M3a pool reference profile:** Added to `region-policy.ts` registry ONLY in `M3a`: `{ id: "sf_region_connection_pool", version: 1, component: "connection_pool", origin: "reference", provenance: "StressForge explicit engineering assumption v2; uncalibrated, not a hardware benchmark" }`.

---

## 8. Comparison, Export, Determinism & Unsupported Configurations

### 8.1 Comparison Compatibility (`RegionResults.foundation()`, UD-03 Resolved)
- V2 extends `foundation(row)` with `schemaVersion: 1 | 2` and `extensions: hash(canonical(numericalExtensions))` (`null` for V1 and V2-all-disabled).
- V1 vs V2 comparison: `comparable: false`, `reasons: ["engine"]`.
- V2 vs V2 differing ONLY in `extensions`: `comparable: false`, `reasons: ["extensions"]`, PLUS explicit `policyExperimentDelta: { allowed: true, changedDimensions: ["extensions"] }` when all non-extension foundation keys match.

### 8.2 Deterministic RNG Stream Isolation
- Uses V1's existing stateless `SHA256(JSON.stringify([seed, ...keys]))` (`random.ts`) with strictly disjoint `"v2:*"` domain prefixes:
  - `"v2:pool-setup"`, `"v2:retry-jitter"`, `"v2:autoscale-startup"`, `"v2:dns-cohort"`, `"v2:dns-lookup"`.
- Disabled extensions perform **zero** RNG calls; enabling/disabling one extension never perturbs V1 or other V2 RNG streams.

### 8.3 JSON & PDF Exports
- V2 exports (`stressforge-region-export-v2`) include full `snapshot.scenario` (`extensions`, `editorLayout`), `numericalInputHash`, `engineVersion`, `wireVersion: "region-lab-result-v3"`, `calibration: "uncalibrated"`, `result.extensions` summaries, and explicit scope limitations. PDF reports print `Uncalibrated assumption / controlled model` whenever any V2 extension is active.

### 8.4 Explicit Unsupported Configurations (Hard Rejections)
- Any unknown key on any V1 or V2 object (`z.strictObject`).
- Version/contract mismatch (`schemaVersion: 1` with `v2-draft`, or `extensions`/`editorLayout`/`connection_pool` on V1).
- `connection_pool` count `> 4`, inline `poolProperties`, missing/mismatched `connection_pool` profile, `targetDbNodeId` not `db`, incoming non-`sync` or pool-to-pool edge, `!= 1` outgoing `sync/all/weight:1` edge to `targetDbNodeId` covering incoming ops, or pool listed in `outage.affectedNodeIds`.
- `circuitBreaker` on `async` or `queue -> worker` edge, unknown op, `CIRCUIT_OPEN` in `countedFailures`, overlapping `(edgeId, operationId)` across breakers, or `halfOpenSuccessesToClose > halfOpenMaxProbes`.
- `retryBudget` with duplicate scope key, inactive region, or `initialTokens > burstAllowance`.
- `autoscaleController` targeting non-scalable type, duplicate `targetNodeId`, or `minReplicas > node.replicas` / `maxReplicas < node.replicas` / `maxReplicas > 200`.
- `dnsFailover` with inactive cohort region, `< 1` or `> 6` cohorts in an active region, per-region `shareBps !== 10000`, `cold` with `initialRemainingTtlMs !== 0`, `initialRemainingTtlMs > answerTtlMs`, or `ttlClampMinMs > ttlClampMaxMs`.
- Excluded Stage 9 capabilities: pub/sub topics, app cache/CDN TTL/eviction, DB failover/promotion, network partitions, CPU%/RAM% Kubernetes HPA, multi-region live traffic replay.

---

## 9. Acceptance-Test Matrix & Isolated V2 Regression Evidence

Machine-verified isolated draft corpus and contract-model regressions live in `docs/audit/region-lab-stage9-m2-contracts-v2-20261207/` (`draft-v2-examples.json`, `verify-m2-contracts-v2.mjs`, `consistency-review-v2.json`). **Scope honesty:** these verify strict version-discriminated draft schemas, semantic validation, Codex counterexamples `C01`–`C09`, and isolated contract-model arithmetic/state-machine properties ONLY (`applicationRuntimeTestsRun: 0`); they do **not** replace M2–M4 application runtime/Jest/Playwright tests.

| Suite ID | Milestone | Test Category | Required Pass Assertions |
|---|---|---|---|
| `AT-M2-01` | M2 | V1 strict isolation & backward compatibility | V1 starter & stored snapshots parse on V1 branch; V1 rejects `v2-draft`, `extensions`, `editorLayout`, `connection_pool` (`C01`–`C03`); `numericalInputHash` unchanged across layout moves. |
| `AT-M2-02` | M2 | Single draft pipeline (`A03`) | Dirty/invalid JSON buffer hard-blocks Save & Run; Apply commits atomically; undo/redo reverts cleanly. |
| `AT-M2-03` | M2 | Graph & region commands | `36`-node / `120`-edge / `4`-pool caps, client-edge prohibition, DAG acyclicity, canonical profile-referenced pool node (`C09`), atomic cascade checks. |
| `AT-M2-04` | M2 | Profile fork provenance (`A04`) | Editing `reference`/`measured` profile forks to `custom`; mutating trusted profile in place fails server validation. |
| `AT-M3a-01` | M3a | Pool setup timeout, zero-queue, conservation & drain | Setup branch fires `POOL_ACQUIRE_TIMEOUT` at `10 ms` before `100 ms` setup (`R2-A`); `maxWaitingRequests: 0` fails fast with `POOL_QUEUE_FULL` when `ready === 0` (`R2-B`) and grants when `ready > 0` (`R2-C`); priority-`0` timeout beats priority-`1` setup on tie (`R2-D`); root deadline cancels waiter without double-fire (`R2-E`); drain reports `waiting === 0` and honest `unfinishedLeasesAtStop`/`unfinishedSetupsAtStop` (`R2-F`). |
| `AT-M3b-01` | M3b | Circuit breaker FSM & scope | Rejects `async` (`C04`), `queue->worker`, overlapping scopes (`C05`), `CIRCUIT_OPEN` self-count; exact threshold/probe/stale-epoch behavior. |
| `AT-M3c-01` | M3c | Retry budget overlap, precedence & threshold | `operation > region > global` jitter precedence (`R5`, `50 ms` not `100 ms`); atomic zero-partial-deduction check; consistent `RETRY_TOKEN_EPS = 1e-12` (`10*0.1` grants, `9*0.1` denies); deadline check before token spend. |
| `AT-M3d-01` | M3d | Autoscaling lifecycle & bounds | Past-window util; `STARTING` serves 0; stabilization & step caps; `AUTOSCALE_EVAL` stops `< end`; `DRAINING` force-terminates at `drainGraceMs`; outage unaffected. |
| `AT-M3e-01` | M3e | DNS TTL caching, cohorts & coalescing | Rejects `> 6`/region (`C06`) and inactive region (`C07`); stale cached answers hit failed entry until `expiresAtMs`; single-flight coalescing; lookup charged against root deadline. |
| `AT-M4-01` | M4 | Disabled parity, RNG isolation & result byte gate | V2-all-disabled matches V1 bit-for-bit (`v2ExtraPerSide === 0`); worst-case max-config V2 extensions serialize `< 393,216` B (`R3`); whole-result `<= 2 MiB` gate drops timelines first, then fails closed `BUDGET_EXCEEDED`. |
| `AT-M4-02` | M4 | Combined scenarios & transition-derived admission | All 5 V2 plan combinations pass conservation & admission (`R4`, `end <= 3,720s`, `stop <= 3,780s`); adversarial max-expansion rejected at admission (`> 2,000,000` events); comparison `policyExperimentDelta` & export v2 checks pass. |

---

## 10. Next Bounded Task

1. **Immediate next step:** Codex narrow independent re-review of this V2 contract ([REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md](REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md)) and its isolated V2 checker/regressions (`docs/audit/region-lab-stage9-m2-contracts-v2-20261207/`).
2. **After independent contract acceptance (`S9-M2` Part 2 — awaits owner go-ahead):** Implement the typed Region Lab editor state, pure graph commands + undo/redo, and interactive regional canvas foundation under `web/` (keeping all five M3 numerical extensions unavailable until M3 implementation and validation).

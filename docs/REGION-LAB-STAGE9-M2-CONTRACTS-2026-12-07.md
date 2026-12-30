# Region Lab Stage 9 (`S9-M2`) — Versioned Editor Data Model & V2 Extension Contracts

**Date:** 2026-12-07  
**Baseline:** `codex/phase2-contracts` @ `c82ce35` (preserving uncommitted Codex S9-M1 readiness audit and Stage 9 V2 replan)  
**Milestone Scope:** First bounded contract/design deliverable of **`S9-M2` ONLY**. Canvas implementation (`S9-M2` Part 2) and numerical extensions (`S9-M3a`–`S9-M3e`) have **NOT started**.  
**Status Boundaries:** Stage 8 remains **COMPLETE** for its frozen controlled local fixtures (`stage8-v6-20261206`, `productionCalibrated: false`). **Stage 9 remains INCOMPLETE.** New V2 contracts and extensions do **not** inherit Stage 8 calibration or accuracy claims.

---

## 1. Source Inspection Baseline & Key Architectural Findings

Direct inspection of current V1 application contracts establishes the exact baseline that V2 must extend without breaking existing saves, runs, comparisons, or exports:

| Layer | Authoritative Source | Observed V1 Contract Facts |
|---|---|---|
| Component model | `nest-boilerplate/.../engine/component-input.ts` | `componentVersion: 1`; 12 component types (`client`, `cdn`, `lb`, `gateway`, `app`, `worker`, `cache`, `db`, `replica`, `queue`, `storage`, `external`); `2–36` nodes, `0–120` edges, `1–3` regions (`us-east`, `eu-west`, `ap-south`), `1–8` ops, `replicas: 1..200` (scalable types only; `db`/`replica`/`queue`/`storage`/`external` locked to `1`), `maxAttempts: 1..3` requiring `idempotent: true`, `deadlineMs <= drainMs`; graph must be acyclic, reachable, and have a synchronous data path (`db`/`replica`) per entry/op. Client nodes are strictly forbidden in `edges`. |
| Regional adapter | `nest-boilerplate/.../engine/regional-input.ts`, `regional-scenario.ts` | `schemaVersion: 1`, `engineContract: "region-lab-event-v1-draft"`, `regionalVersion: 1`; complete directed `network` matrix (`1..9` pairs including local), `routing` (`1..24` per origin×op, `policy: "explicit" \| "nearest_healthy"`, `primaryEntryNodeId` + up to `2` fallbacks, `detectionMs`/`switchMs`/`failbackMs: 0..60000`), `outage` (`application_deployment` only, `app/lb/gateway/cache/worker`, single region, `inFlightPolicy: "abort_at_failed_node"`). |
| Event loop & RNG | `engine/heap.ts`, `engine/random.ts`, `engine/component-engine.ts`, `engine/regional-runtime.ts` | Binary min-heap ordered strictly by `(time, priority, sequence)` with V1 priorities: `0` (outage start/end, root deadline expiry), `1` (completions, bandwidth release, response return, queue ack, replica apply), `2` (warmup boundary reset, route detection/switch/failback), `3` (root arrivals, retries, forward hops, queue redelivery). RNG is **stateless SHA-256 keyed** (`uniform(seed, ...keys)` -> BE uint32). |
| Policy, admission & hashing | `region-policy.ts`, `engine/engine.ts` | `REGION_POLICY`: `90 KiB` scenario JSON, `100` experiments, `1,000` versions, `100` runs, `2` owner queued, `64` global queued, `45s` wall, `256 MiB` cooperative RSS. `FOUNDATION_LIMITS`: `2,000,000` events, `200,000` pending, `100,000` live calls, `600,000` obs, `45,000 ms` wall, `256 MiB` heap growth, `2 MiB` result bytes. `inputHash` strips `label`, `x`, `y`, `network[].provenance`. **Observed V1 gap:** `regional-scenario.ts:310-336` computes `scenarioHash` over the full scenario *including* `label`/`x`/`y`, causing layout moves to alter `scenarioHash` while `inputHash` stays stable. |
| Storage, results & comparison | `region-store.service.ts`, `results/region-results.service.ts`, `results/result-codec.ts`, `results/region-result.dto.ts` | Immutable `region_lab_versions` snapshots (`input_hash`, `snapshot` JSONB) and `region_lab_runs` (`result` JSONB, `wireVersion: "native-v1" \| "region-lab-result-v2"`). `recordedSummarySchema` fixes failures to `{ QUEUE_FULL, RATE_LIMITED, DEADLINE, UNAVAILABLE }` and `view` to `regions \| components \| timeline \| operations`. `foundation()` compares `{ engine, profiles, architecture, network, workload, targets, routing, seed }`. |
| Frontend & legacy canvas | `web/src/components/region-lab/region-lab.tsx`, `web/src/lib/canvas/{model,commands}.ts` | Region Lab currently splits state across `draft`, `json`, and blur-applied profile textareas (`A03`), has a static `Diagram` (`A01`), and permits `warmupSeconds` up to `600` (`A04`, server cap `120`). Legacy Designs canvas uses `/simulation/catalog`, `50` nodes / `200` edges, and `capacity` RPS semantics — only low-level pointer/zoom/SVG geometry primitives may be reused behind a dedicated Region Lab adapter. |

---

## 2. Versioned Editor Data Model

### 2.1 Strict Separation: Persisted Scenario vs. Visual Metadata vs. Ephemeral Editor State

One authoritative state container (`RegionLabEditorState`) powers the canvas, property inspector, and advanced JSON editor, divided into three non-overlapping layers:

```text
RegionLabEditorState (client memory only)
├── document: RegionLabScenarioV1 | RegionLabScenarioV2   <-- Persisted to API (immutable revision)
│   ├── Numerical inputs  --> hashed into `numericalInputHash` (server `inputHash`)
│   └── Visual metadata   --> `label`, `x`, `y`, `editorLayout` (persisted, EXCLUDED from `numericalInputHash`)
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
1. Canvas commands and typed inspector controls mutate `document` exclusively through pure validated reducers and immediately synchronize `jsonBuffer.text` when the JSON drawer is clean.
2. Typing in the Advanced JSON editor mutates `jsonBuffer.text` and marks `jsonBuffer.dirty = true`. On **Apply** (or debounced validation), the parser validates against the exact client-side contract schema before committing a single `REPLACE_SCENARIO_JSON` history command into `document`.
3. While `jsonBuffer.dirty === true` or `jsonBuffer.parseError !== null` or `jsonBuffer.validationErrors.length > 0`, **Save** and **Run** buttons MUST be hard-disabled with an explicit banner ("Pending or invalid JSON edits must be applied or discarded before saving or running") — never silently submitting stale `document` state.
4. No blur-applied uncontrolled profile textareas (`region-lab.tsx:797`) are permitted; all profile edits execute through typed commands with immediate validation.

### 2.2 Component IDs, Labels, Geometry, Region Membership & Selection Targets

- **Identifier syntax (`id`):** `/^[A-Za-z][A-Za-z0-9_-]{0,63}$/`, excluding `constructor`, `prototype`, `__proto__`. **Global uniqueness** across `graph.nodes[].id`, `graph.edges[].id`, `extensions.connectionPools[].id` (note: pool resources live in `graph.nodes` as `type: "connection_pool"` — see §2.3 & §4.1), `extensions.circuitBreakers[].id`, `extensions.retryBudgets[].id`, `extensions.autoscaleControllers[].id`, `extensions.dnsFailover.cohorts[].id`, and `outage.id`.
- **Labels:** Trimmed UTF-8 string, `1..80` chars (`1..100` for profile labels). Visual only — excluded from `numericalInputHash`.
- **Geometry:** Finite numbers `x, y ∈ [-100000, 100000]` (logical canvas px). Persisted on every node in `graph.nodes[]` (including `connection_pool` resources). Optional `editorLayout` (V2 only, strictly visual):
  ```ts
  editorLayout?: {
    version: 1;
    regionFrames?: Partial<Record<Region, { x: number; y: number; width: number; height: number }>>;
    collapsedPanels?: ("palette" | "inspector")[];
  }
  ```
  Bounds: finite `x, y ∈ [-100000, 100000]`, `width, height ∈ [240, 20000]`. Strictly stripped before numerical adaptation and hashing. *(Implementation note discovered during Zod v4 draft-schema verification: Zod v4's `z.record(enum, ...)` requires all enum keys to be present, so `regionFrames` must use `z.strictObject({ "us-east": frame.optional(), "eu-west": frame.optional(), "ap-south": frame.optional() })` rather than `z.record(region, frame)`.)*
- **Region membership:** Explicit enum `"us-east" | "eu-west" | "ap-south"` on every graph node. Region containers on the canvas are **visual projections** of `node.region`; dragging a node across a region boundary executes an explicit `MOVE_NODE_REGION` command (not silent coordinate drift) that checks and updates or rejects affected invariants (§2.5).
- **Selection target discriminated union (`SelectionTarget`):**
  ```ts
  type SelectionTarget =
    | { kind: "node"; id: string }                    // 12 existing types + connection_pool resource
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

V2 enforces **six strictly distinct relationship types** in schema, canvas visuals, and engine semantics:

| # | Relationship | Storage Location | Visual Representation | Engine Semantics |
|---|---|---|---|---|
| 1 | **Request edge** | `graph.edges[]` | Solid arrow (`sync`) or dashed arrow (`async` → `queue`) with operation & weight badge | Runtime RPC / async enqueue call. Forbids `client` endpoints, self-loops, cycles, duplicate `(from,to)`, edges out of `db`/`replica`/`storage`/`external`. |
| 2 | **Client routing** | `routing[]` (and optional `extensions.dnsFailover`) | Distinct dotted overlay arrow from `client` (`originRegion`) to `primaryEntryNodeId` (and muted secondary arrows to `fallbackEntryNodeIds`) | Origin entry selection per `(originRegion, operationId)`. Never stored in `graph.edges[]`. |
| 3 | **Replica-primary association** | `node.primaryNodeId` on `type: "replica"` | Distinct replication-lane connector (`db` → `replica`) | Asynchronous commit-apply stream on write commits; not a request edge. |
| 4 | **Connection-pool association** | `graph.nodes[]` (`type: "connection_pool"`, `targetDbNodeId`) + incoming request edges from callers → pool, or explicit pool-to-DB binding (§4.1) | Explicit resource node attached next to `db` with dedicated bound-target link to `primary db` | Finite reusable connection lease resource guarding calls into the primary database; distinct from DB processing slots. |
| 5 | **Controller attachment** | `extensions.autoscaleControllers[].targetNodeId` | Controller badge + dashed tether on target scalable deployment (`cdn`/`lb`/`gateway`/`app`/`cache`/`worker`) | Periodic slot-utilization observation adjusting ready replica count with startup/draining lag. |
| 6 | **Policy attachment** | `extensions.circuitBreakers[].scope`, `extensions.retryBudgets[].scope` | Policy badge on caller/edge/dependency target (inspector tab + canvas indicator) | Admission/rejection gate (`circuit_breaker`) or shared extra-attempt token pool (`retry_budget`). Not a request-path hop. |

### 2.4 Numerical Identity Separation (Fixing V1 `scenarioHash` Drift)

To guarantee that layout-only edits never invalidate numerical identity, V2 defines two explicit hashes:
1. **`numericalInputHash` (stored as `input_hash` in DB):** `SHA-256(canonical({ schemaVersion, engineVersion, engineDigest, numericalInput, runOptions, budgets }))` where `numericalInput` strips:
   - `graph.nodes[].label`, `x`, `y`
   - `editorLayout`
   - `profiles[].label` (retaining `id`, `version`, `origin`, `provenance`, `component`, `properties`)
   - `workload.operations[].label`
   - `network[].provenance`
   - `extensions.*[].label` (any human display label on pools/policies/controllers/cohorts)
2. **`revisionContentHash` (optional metadata/audit digest, replacing ambiguous V1 `scenarioHash` for V2):** `SHA-256(canonical(fullScenario))` including geometry and labels, so layout persistence can be verified without polluting `numericalInputHash` or comparison equivalence.
3. **Invariant:** Moving a node, renaming a label, resizing a region frame, or collapsing a panel produces **identical `numericalInputHash`** and **identical simulation output**. Changing any pool capacity, breaker threshold, retry budget fraction, autoscale target, or DNS TTL **changes `numericalInputHash`**.

### 2.5 Command Boundaries, Atomic Integrity & Undo/Redo

Every document mutation is a deterministic pure function `(doc, cmd) => { ok: true; next: Doc; repairNotes: string[] } | { ok: false; code: CommandErrorCode; message: string; blockers: string[] }`:

| Command | Payload | Validation & Atomic Integrity Behavior |
|---|---|---|
| `ADD_NODE` | `{ type, region, x, y, label?, profileRef? }` | Enforces `nodes.length < 36` (including `connection_pool`), max 1 `db`, max 1 `client` per active region, max 4 `connection_pool` resources (§4.1). Auto-attaches default reference profile for existing types (or default V2 pool properties for `connection_pool`). Adding a node in an inactive region adds that region to `regions[]`, inserts its required `client` node + `regionalShares` entry (initialized with explicit user prompt / `0` bps if others sum to `10000`, flagged for share rebalance if needed) + complete directed `network` pairs + default `routing` rows atomically, or refuses if `regions.length === 3` and region is unknown. |
| `MOVE_NODE_POSITION` | `{ id, x, y }` | Clamps finite `x, y ∈ [-100000, 100000]`. **One full pointer drag = one undo entry** (live drag updates transient `activeGesture` on `requestAnimationFrame`; commits once on `pointerup`). Does **not** alter `node.region` or `numericalInputHash`. |
| `MOVE_NODE_REGION` | `{ id, targetRegion }` | Refused if `node.type === "client"` (clients are pinned 1:1 to their origin region) or if `outage.affectedNodeIds` includes `id` and `outage.region !== targetRegion` (returns explicit blocker unless `atomicRepair: "remove_from_outage"` is confirmed). Updates `node.region`, checks whether source region still has remaining non-client nodes (never silently deletes a region's client or network links). |
| `CONNECT_EDGE` | `{ from, to, operationIds, mode, dispatch, weight }` | Enforces `edges.length < 120`, no `client` endpoints, no self-edge, no duplicate `(from,to)`, no cycle (DFS), leaf rules (`db`/`replica`/`storage`/`external` have no outgoing edges), queue rules (`async` iff `to.type === "queue"`, `queue → worker` only `sync`/`all`), replica read-only rule, and connection-pool topology rules (§4.1). Rejects invalid connections with actionable error message before mutating state. |
| `DISCONNECT_EDGE` | `{ id }` | Removes edge. Checks if removal breaks a `queue`'s single worker consumer, a `worker`'s single queue input, weighted-dispatch `10000` sum, or synchronous data-path reachability — **never silently creates invalid hidden state**; either reports live validation diagnostics on the draft (blocking Run/Save until repaired) or offers explicit atomic rebalance for sibling `weighted_one` edges. |
| `DELETE_NODE` | `{ id, repairMode: "check_only" \| "atomic_cascade" }` | Pre-checks ALL references: connected `graph.edges`, `routing` (`primaryEntryNodeId` / `fallbackEntryNodeIds`), `replica.primaryNodeId`, `outage.affectedNodeIds`, `connection_pool.targetDbNodeId`, `circuitBreakers[].scope`, `retryBudgets[].scope`, `autoscaleControllers[].targetNodeId`. Refuses deleting the sole `db` or a `client` of an active region. In `check_only`, returns the exact list of affected items for user confirmation; in `atomic_cascade`, removes dependent edges/policies/controllers/outage entries atomically in **one undoable step** (or refuses if removing `primaryEntryNodeId` leaves a route with zero valid entry candidates). |
| `DUPLICATE_NODE` | `{ id, offsetX?, offsetY? }` | Refused for singleton types (`db`, `client`) or when `nodes.length >= 36`. Generates unique deterministic ID (`<id>_copy` / `<id>_copy2`), preserves `profileId@profileVersion` (shared reference, visible in inspector), offsets `(x+36, y+84)` clamped to bounds, does **not** clone singleton attachments (`autoscaleController`, `outage` membership). |
| `UPDATE_NODE_PROPERTIES` / `UPDATE_PROFILE` | `{ nodeId, patch, forkPolicy }` | Enforces profile provenance (§7): editing any `reference` or `measured` profile **must** fork into a new `origin: "custom"` profile (never mutating a trusted registry profile in place). |
| `ATTACH_EXTENSION` / `UPDATE_EXTENSION` / `DETACH_EXTENSION` | `{ extensionKind, spec }` | Strictly gated to V2 scenarios (`schemaVersion: 2`) and enabled milestone capabilities; unfinished extensions are rejected at command boundary with `EXTENSION_NOT_IMPLEMENTED`. |
| `REPLACE_SCENARIO_JSON` | `{ scenario }` | Atomic full-document replacement after schema + semantic validation; pushes one undo entry. |

**Undo/Redo & Keyboard Rules:**
- Bounded ring buffer (`maxDepth: 100` full immutable snapshots or structural-sharing patches); `UNDO`/`REDO` restore `document` and prune stale `selection` if the selected entity no longer exists, while preserving `viewport` (`panX`, `panY`, `zoom`).
- `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y`, `Delete`/`Backspace` shortcuts MUST ignore events whose target is `<input>`, `<textarea>`, `<select>`, or `[contenteditable="true"]`.

---

## 3. Versioning & Backward Compatibility Contract

| Contract Surface | V1 (Frozen — Preserved Verbatim) | V2 (Additive — Stage 9) | Compatibility Rule |
|---|---|---|---|
| Scenario DTO | `schemaVersion: 1`, `engineContract: "region-lab-event-v1-draft"` | `schemaVersion: 2`, `engineContract: "region-lab-event-v2-draft"` | V1 scenarios continue routing to `adaptRegionalScenario` (V1) unchanged. V2 scenarios route to `adaptRegionalScenarioV2`. Unknown `schemaVersion` rejected (`400 VALIDATION_FAILED`). |
| Regional Engine Input | `regionalVersion: 1` | `regionalVersion: 2` | V1 engine (`simulateRegional` / `region-lab-regions-v1`) untouched. V2 engine (`simulateRegionalV2` / `region-lab-regions-v2`) executes V2 inputs. |
| Result Wire Format | `wireVersion: "native-v1" \| "region-lab-result-v2"` | `wireVersion: "region-lab-result-v3"` | Existing stored `native-v1` and `region-lab-result-v2` runs remain readable, inspectable, comparable, and exportable forever via existing `validateTelemetry`. New V2 runs emit `region-lab-result-v3` with additive `extensions` telemetry and backward-compatible summary fields. |
| Database Schema | `region_lab_experiments`, `region_lab_versions`, `region_lab_runs` (`snapshot` JSONB, `result` JSONB, `engine_version` TEXT) | **No breaking schema change required for M2 contracts** (`snapshot` and `result` are JSONB; `engine_version` is TEXT). Any future index/column changes require a separate reviewed migration in M6/M7. | Existing rows with `schemaVersion: 1` open in the new editor cleanly: editor opens V1 saves as V1 (with V2 extension panels showing explicit "Upgrade draft to V2 schema to enable extensions" action — never silently mutating V1 saves on open!). |
| Export Envelopes | `stressforge-region-version-v1`, `stressforge-region-export-v1` | `stressforge-region-version-v2`, `stressforge-region-export-v2` (for V2 revisions/runs; V1 exports remain v1) | Importer accepts both v1 and v2 envelopes, validating strict versioned schemas and rejecting unknown keys. |

**Critical V1 Parity Guarantee:** Opening a V1 experiment without upgrading, or upgrading a V1 experiment to V2 with all five extensions omitted/disabled (`extensions` absent or all arrays empty / `dnsFailover: null`), MUST produce **bit-for-bit identical** summary counts, failure counts, latency percentiles, and regional phases as V1 for the same `seed`!

---

## 4. Five V2 Numerical Extensions — Exact Schemas, Units, Defaults & Bounds

All V2 scenarios add an optional strict object `extensions` at the scenario root (`z.strictObject` — zero permissive unknown properties):

```ts
extensions?: {
  connectionPools?: ConnectionPoolSpec[];         // M3a (also mirrored by graph.nodes type="connection_pool")
  circuitBreakers?: CircuitBreakerPolicy[];       // M3b
  retryBudgets?: RetryBudgetPolicy[];             // M3c
  autoscaleControllers?: AutoscaleController[];   // M3d
  dnsFailover?: DnsFailoverConfig | null;         // M3e
}
```
*(See UD-01 in §10 regarding whether pool node properties live inside `graph.nodes[]` + `profiles[]` vs `extensions.connectionPools[]`; the concrete recommended canonical placement is specified in §4.1 below.)*

---

### 4.1 M3a — Database Connection-Pool Resource

**Representation:** Explicit canvas resource node (`type: "connection_pool"`) counted inside the existing **`36`-node** graph ceiling (and capped at **`<= 4` connection pools** per scenario). It is **not** a generic request-processing app box: it models finite reusable connections into the single primary database (`db`).

**Canonical Placement (Recommended):**
- In `graph.nodes[]`:
  ```ts
  {
    id: Id,
    type: "connection_pool",
    label: string (1..80),
    region: Region,
    x: number (-100000..100000),
    y: number (-100000..100000),
    targetDbNodeId: Id,            // MUST reference the sole type="db" node
    profileId: Id,                 // component: "connection_pool"
    profileVersion: int(1..1e6),
    replicas: 1                    // literal 1; pool is a single bounded resource
  }
  ```
- **Topology / Attachment Rules:**
  1. `targetDbNodeId` MUST point to the scenario's sole `type: "db"` node (never a `replica`, `storage`, `external`, or `app`).
  2. Callers (`app`, `worker`, `gateway`, `lb`, `cache`, `cdn`) connect to the `connection_pool` via normal `sync` request edges (`from -> pool`), and the `connection_pool` connects to its `targetDbNodeId` via **exactly one** `sync` edge (`dispatch: "all"`, `weight: 1`) supporting the union of all incoming `operationIds`. No other outgoing edges from a `connection_pool` are permitted.
  3. A `connection_pool` may reside in the same region as callers (client-side pool, e.g., app-region pool) OR in the DB region (proxy pool). Network transfer delay is charged on **each region-crossing hop exactly once**: `caller.region → pool.region` (request) + `pool.region → db.region` (request) + reverse on return. If `pool.region === db.region`, `pool → db` uses the local network pair (or zero if explicitly co-located? **Resolved rule:** always uses the explicit directed `network` matrix pair `pool.region > db.region`, matching V1's universal zero-edge-delay rule and preventing double counting!).
  4. Outage scope: `connection_pool` is **not** an eligible `application_deployment` outage target unless explicitly approved (see UD-02; default V2 excludes it from `outage.affectedNodeIds` to preserve V1 outage scope).

- **Exact Properties (`component: "connection_pool"`):**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `maxConnections` | integer (connections) | `16` | `1 .. 512` | Hard cap on `ready + inUse + connecting` connections. |
| `initialReadyConnections` | integer (connections) | `4` | `0 .. maxConnections` | Pre-warmed idle connections ready at `t = 0`. |
| `maxWaitingRequests` | integer (requests) | `100` | `0 .. 5000` | Bounded FIFO acquisition queue capacity; arrivals above cap fail immediately with `POOL_QUEUE_FULL` (mapped to `QUEUE_FULL` in V1-compatible summary rollups, reported distinctly in `extensions.connectionPools`). |
| `acquireTimeoutMs` | integer (`ms`) | `1000` | `1 .. 60000` | Max time a call waits in the pool acquisition queue. Effective wait expiry is `min(now + acquireTimeoutMs, root.deadline)`. |
| `connectionSetupTime` | `Distribution` (`ms`) | `{ kind: "constant", valueMs: 5 }` | `demand` (`0 .. 60000`; constant `>= 0`) | Delay to establish a new connection when `ready === 0` and `inUse + connecting < maxConnections`. Uses isolated RNG stream `"v2:pool-setup"`. |
| `idleEvictionMs` | integer (`ms`) \| `null` | `null` | `null` or `1000 .. 600000` | Optional idle teardown timer; `null` (default) disables eviction timers (zero extra timer events). When set, minimum `1000 ms` prevents timer storms. |

- **State Transitions & Wait/Deadline Separation:**
  1. Call arrives at pool at `t`:
     - If `ready > 0`: decrement `ready`, increment `inUse`, acquisition wait = `0`, forward immediately to `targetDbNodeId` (charging `pool.region → db.region` network hop once).
     - Else if `inUse + connecting < maxConnections`: increment `connecting`, enqueue call into `waiting` (if `waiting.length < maxWaitingRequests`), schedule `POOL_CONN_SETUP_COMPLETE` at `t + sample(connectionSetupTime, seed, "v2:pool-setup", pool.id, setupSeq)` at **priority `1`**.
     - Else if `waiting.length < maxWaitingRequests`: enqueue call FIFO in `waiting`, schedule `POOL_ACQUIRE_TIMEOUT` at `min(t + acquireTimeoutMs, ctx.deadline)` at **priority `0`**.
     - Else: reject immediately with `POOL_QUEUE_FULL` (zero lease acquired, zero DB slot touched).
  2. When `POOL_CONN_SETUP_COMPLETE` fires (priority `1`): decrement `connecting`; if FIFO `waiting` has a live non-expired waiter, assign lease (`inUse++`) and forward to `targetDbNodeId`; else `ready++`.
  3. **No double-counted waits:** Pool acquisition wait `[t_arrive, t_lease_acquired]` and DB processing/queue wait `[t_db_arrive, t_db_complete]` are strictly disjoint intervals.
  4. **Deadline / cancellation / release conservation:**
     - If a waiter times out (`POOL_ACQUIRE_TIMEOUT` or `root.deadline`) while still in `waiting`, it is removed immediately from `waiting` and acquires **zero** connections.
     - If `root.deadline` fires **after** a connection lease was acquired while downstream DB work is still executing: the root records `DEADLINE`, **and the connection remains `inUse` until the downstream DB call completes or aborts** (matching real pooled DB semantics — root timeout does NOT teleport a busy DB connection back to `ready`!). On downstream completion/abort, the lease releases **exactly once** (`inUse--`), waking the next live FIFO waiter or returning to `ready++`.
  5. **Conservation Law (must hold at every event & at drain end):**
     - `ready + inUse + connecting <= maxConnections` (and `=== initialReady + setupsCompleted - evictions` at drain end, with `inUse === 0`, `connecting === 0`, `waiting.length === 0` after drain when all DB work finishes).
     - `acquisitionsGranted + acquireTimeouts + queueRejections + cancelledWhileWaiting === totalPoolCalls`.

- **Required Result Counters (`result.extensions.connectionPools[]`):**
  `poolId`, `targetDbNodeId`, `calls`, `acquiredImmediate`, `acquiredAfterWait`, `acquireTimeouts`, `queueRejections`, `setupsStarted`, `setupsCompleted`, `evictions`, `peakInUse`, `peakConnecting`, `peakWaiting`, `occupancyRatio` (`inUseConnectionMs / (maxConnections * durationMs)` clipped to measurement window), `acquireWaitMs: { meanMs, p50Ms, p95Ms, p99Ms, maxMs }`, `leaseDurationMs: { meanMs, p95Ms }`, `endState: { ready, inUse, connecting, waiting }`.

---

### 4.2 M3b — Circuit-Breaker Dependency Policy

**Representation:** Policy attached to an outgoing dependency scope (NOT a request-path node). Displayed as a badge on the edge/caller and configured in the Inspector.

- **Max instances per scenario:** `<= 16` circuit breakers.
- **Attachment Scope (`scope`):**
  ```ts
  scope: {
    kind: "edge";          // V2 first release: exact directed request edge (from -> to)
    edgeId: Id;            // MUST reference an existing sync edge in graph.edges[] (not queue->worker)
    operationIds: Id[];    // non-empty subset of edge.operationIds (1..8)
  }
  ```
  Uniqueness: at most **one** circuit breaker may cover any `(edgeId, operationId)` pair (overlapping scopes rejected at validation!).

- **Exact Fields, Units, Defaults & Bounds:**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `id` | `Id` | — | Global unique `Id` | Policy identifier. |
| `label` | string | `"Circuit breaker"` | `1..80` chars | Visual only (excluded from `numericalInputHash`). |
| `enabled` | boolean | `true` | `boolean` | When `false`, completely inert (zero events, zero state transitions, exact parity with absent policy). |
| `windowMs` | integer (`ms`) | `10000` | `1000 .. 60000` | Rolling observation window for completed downstream attempts. |
| `minimumSamples` | integer (calls) | `20` | `1 .. 10000` | Minimum counted completions inside `[now - windowMs, now]` before `CLOSED -> OPEN` may trip. |
| `failureRateThreshold` | number (ratio) | `0.5` | `0.01 .. 1.0` | Trips `CLOSED -> OPEN` when `failures / samples >= failureRateThreshold` (inclusive `>=`). |
| `countedFailures` | enum[] | `["QUEUE_FULL", "RATE_LIMITED", "DEADLINE", "UNAVAILABLE", "POOL_TIMEOUT", "POOL_QUEUE_FULL"]` | non-empty subset of downstream failure codes | Explicit failure classification. **`CIRCUIT_OPEN` rejections are NEVER allowed in `countedFailures`** (prevents self-sustaining open loops!). |
| `openDurationMs` | integer (`ms`) | `10000` | `500 .. 60000` | Fixed time in `OPEN` before transitioning to `HALF_OPEN`. Floor `500 ms` bounds timer count. |
| `halfOpenMaxProbes` | integer (probes) | `3` | `1 .. 20` | Maximum concurrent (and total per cycle) admitted probe attempts in `HALF_OPEN`. |
| `halfOpenSuccessesToClose` | integer (probes) | `2` | `1 .. halfOpenMaxProbes` | Required successful probe completions in `HALF_OPEN` to transition `HALF_OPEN -> CLOSED`. Any counted failure on a probe immediately transitions `HALF_OPEN -> OPEN`. |

- **Deterministic State Machine & Concurrency Rules:**
  - States: `CLOSED` (initial at `t = 0`), `OPEN`, `HALF_OPEN`.
  - **Call admission at `t`:**
    - `CLOSED`: admit downstream attempt; tag attempt with current `breakerEpoch`.
    - `OPEN`: reject immediately at `t` with `CIRCUIT_OPEN` (zero downstream slot/pool/network consumption, zero failure recorded into breaker rolling window).
    - `HALF_OPEN`: if `probesStartedInEpoch < halfOpenMaxProbes`, increment `probesStartedInEpoch`, increment `probesInFlight`, tag attempt with `breakerEpoch` + `isProbe: true`, and admit; otherwise reject immediately with `CIRCUIT_OPEN`.
  - **Completion of an admitted attempt at `t`:**
    - Stale-epoch completions (`attempt.breakerEpoch !== currentEpoch`): recorded in telemetry as `staleEpochCompletions`, do **NOT** trigger transitions in the new epoch (prevents pre-open in-flight failures from immediately re-tripping a freshly closed or half-open breaker!).
    - In `CLOSED` (matching epoch): append `{ atMs: t, failed: boolean }` to bounded ring buffer (pruned to `t - windowMs`); if `samples >= minimumSamples` and `failureRate >= failureRateThreshold`, transition `CLOSED -> OPEN`, increment `breakerEpoch`, schedule `BREAKER_HALF_OPEN` at `t + openDurationMs` (**priority `2`**).
    - In `HALF_OPEN` (matching epoch, `isProbe === true`): decrement `probesInFlight`; if counted failure -> transition `HALF_OPEN -> OPEN`, increment `breakerEpoch`, schedule `BREAKER_HALF_OPEN` at `t + openDurationMs` (**priority `2`**); if success -> increment `probeSuccesses`; if `probeSuccesses >= halfOpenSuccessesToClose` -> transition `HALF_OPEN -> CLOSED`, clear rolling window, increment `breakerEpoch`.
  - **In-flight work on transition to `OPEN`:** Opening a breaker does **not** retroactively cancel already-admitted downstream calls.
  - **Interaction with Retries (`M3c`):** A `CIRCUIT_OPEN` rejection is classified as non-retryable by default (`retryOnCircuitOpen: false`, fixed in V2 first release) so retries do not hammer an open breaker.
  - **Summary failure rollup:** `CIRCUIT_OPEN` is tracked explicitly in `result.extensions.circuitBreakers[]` and in V2 summary `failures.CIRCUIT_OPEN` (additive key on `region-lab-result-v3`).

- **Required Result Counters (`result.extensions.circuitBreakers[]`):**
  `breakerId`, `edgeId`, `admittedCalls`, `rejectedOpenCalls`, `probesAdmitted`, `probesSucceeded`, `probesFailed`, `staleEpochCompletions`, `transitionsToOpen`, `transitionsToHalfOpen`, `transitionsToClosed`, `timeOpenMs`, `timeHalfOpenMs`, `stateTimeline` (bounded to `<= 256` transitions per execution; if exceeded, records `timelineTruncated: true` while keeping exact counters).

---

### 4.3 M3c — Shared Retry-Budget Policy

**Representation:** Shared policy scoping extra retry attempts across callers/operations (NOT a request-path node). Complements existing `operation.idempotent` and `operation.retry.maxAttempts (1..3)` / `baseBackoffMs` / `maxBackoffMs` / `deadlineMs` — **never raises `maxAttempts` above `3` and never overrides `idempotent: false`!**

- **Max instances per scenario:** `<= 8` retry budgets.
- **Attachment Scope (`scope`):**
  ```ts
  scope:
    | { kind: "global" }
    | { kind: "region"; region: Region }
    | { kind: "operation"; operationId: Id }
  ```
  Uniqueness & Precedence: at most one budget per exact scope key. If multiple budgets apply to a root (e.g., an `operation` budget AND a `global` budget), **all matching enabled budgets must have `>= 1` retry token** and each matching budget deducts `1` token atomically when a retry is granted (all-or-nothing check before deduction — **zero partial/double token consumption**!).

- **Exact Fields, Units, Defaults & Bounds:**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `id` | `Id` | — | Global unique `Id` | Policy identifier. |
| `label` | string | `"Retry budget"` | `1..80` chars | Visual only. |
| `enabled` | boolean | `true` | `boolean` | When `false`, completely inert (V1 parity). |
| `maxRetryRatio` | number (fraction) | `0.2` | `0.0 .. 1.0` | Each **original first attempt** admitted in scope deposits `maxRetryRatio` fractional tokens into the shared bucket (capped at `minRetryBurst + accruedCap` — specifically bucket cap `maxTokens = burstAllowance`). |
| `burstAllowance` | integer (tokens) | `10` | `0 .. 10000` | Maximum stored retry token ceiling (bounds burst amplification). |
| `initialTokens` | integer (tokens) | `10` | `0 .. burstAllowance` | Starting retry token balance at `t = 0` (also reset/carried transparently across warmup boundary — see below). |
| `minRetriesPerSecond` | number (tokens/s) | `0` | `0 .. 100` | Optional time-based trickle refill (`dtSec * minRetriesPerSecond`, capped at `burstAllowance`, computed lazily on demand — **zero periodic refill timers!**). Default `0` (pure ratio + burst). |
| `jitterStrategy` | enum | `"full"` | `"none" \| "equal" \| "full"` | Deterministic backoff jitter formula replacing/refining V1 `jitterRatio` when budget is active, using isolated RNG stream `"v2:retry-jitter"`. |

- **Token Accounting, Lazy Refill & Exact Retry Decision Order:**
  1. **First attempt (`attempt === 1`):** Always admitted without consuming retry tokens. On admission at `t`: lazily apply time trickle `tokens = min(burstAllowance, tokens + ((t - lastRefillMs) / 1000) * minRetriesPerSecond); lastRefillMs = t`, then deposit `tokens = min(burstAllowance, tokens + maxRetryRatio)` (exact IEEE-754 float; retry grant checks `tokens >= 1 - 1e-12` and subtracts `1`, clamped at `>= 0`).
  2. **Retry eligibility when attempt `k` fails at `t` (`k >= 1`):**
     - Check 1: `operation.idempotent === true` and `k < operation.retry.maxAttempts` (V1 invariant preserved!).
     - Check 2: Failure reason is retryable (i.e. NOT `DEADLINE`, NOT `CIRCUIT_OPEN`).
     - Check 3: Compute deterministic backoff `delayMs` from `base = min(maxBackoffMs, baseBackoffMs * 2^(k-1))`:
       - `"none"`: `delayMs = base`
       - `"equal"`: `delayMs = base / 2 + uniform(seed, "v2:retry-jitter", rootKey, k) * (base / 2)`
       - `"full"`: `delayMs = uniform(seed, "v2:retry-jitter", rootKey, k) * base`
     - Check 4: **Deadline check BEFORE token consumption:** if `t + delayMs >= ctx.deadline`, do **NOT** consume any token; finalize root failure immediately (`suppressedByDeadline++`).
     - Check 5: Apply lazy refill at `t` on all matching enabled budgets; if **every** matching budget has `tokens >= 1`, deduct `1` from each (`retriesGranted++`) and schedule attempt `k + 1` at `t + delayMs` (**priority `3`**). Otherwise deduct **zero** tokens (`retriesSuppressedByBudget++`), record `RETRY_BUDGET_EXHAUSTED` diagnostic, and finalize the root with the underlying attempt failure reason (preserving terminal failure semantics while exposing budget suppression counts!).
  3. **Warmup boundary (`t = warmupMs`):** Token balance carries continuously from warmup into measurement (reflecting steady-state budget exhaustion), while reported counters (`firstAttempts`, `retriesGranted`, `retriesSuppressedByBudget`, `retriesSuppressedByDeadline`) count **measurement-window roots only** (matching V1 counter scoping).
  4. **Conservation Law:** `totalAttempts === firstAttempts + retriesGranted`; `amplificationRatio = firstAttempts > 0 ? totalAttempts / firstAttempts : 1`; `tokensSpent === retriesGranted` per budget.

- **Required Result Counters (`result.extensions.retryBudgets[]`):**
  `budgetId`, `scope`, `firstAttempts`, `retriesRequested`, `retriesGranted`, `retriesSuppressedByBudget`, `retriesSuppressedByDeadline`, `retriesSuppressedByPolicy` (non-idempotent or `CIRCUIT_OPEN`), `amplificationRatio`, `minTokensObserved`, `endTokens`.

---

### 4.4 M3d — Autoscaling Controller

**Representation:** Controller attached to **one** eligible scalable deployment node (`cdn`, `lb`, `gateway`, `app`, `cache`, `worker`). Shown as a controller badge/tether on the target node. **Explicit disclaimer:** driven purely by **modeled busy-slot utilization**, NOT CPU%, memory%, or Kubernetes HPA equivalence.

- **Max instances per scenario:** `<= 8` autoscaling controllers (at most **one** controller per `targetNodeId`).
- **Eligible targets:** Only scalable node types (`cdn`, `lb`, `gateway`, `app`, `cache`, `worker`). Strictly rejected on `client`, `db`, `replica`, `queue`, `storage`, `external`, `connection_pool`.

- **Exact Fields, Units, Defaults & Bounds:**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `id` | `Id` | — | Global unique `Id` | Controller identifier. |
| `label` | string | `"Autoscaler"` | `1..80` chars | Visual only. |
| `enabled` | boolean | `true` | `boolean` | When `false`, completely inert (target stays fixed at `node.replicas`). |
| `targetNodeId` | `Id` | — | Existing scalable node ID | Deployment controlled by this autoscaler. |
| `minReplicas` | integer (replicas) | `1` | `1 .. 200` | Lower replica bound; must satisfy `minReplicas <= node.replicas <= maxReplicas`. |
| `maxReplicas` | integer (replicas) | `10` | `minReplicas .. 200` | Upper replica bound (respects existing V1 ceiling `200`!). |
| `targetUtilization` | number (ratio) | `0.7` | `0.10 .. 0.95` | Desired modeled busy-slot ratio (`busySlotMs / (readyReplicas * slotsPerReplica * metricWindowMs)`). |
| `toleranceBand` | number (ratio) | `0.05` | `0.0 .. 0.25` | Deadband around `targetUtilization` preventing trivial oscillation: no scale action if `|util - target| <= toleranceBand`. |
| `evaluationIntervalMs` | integer (`ms`) | `5000` | `1000 .. 60000` | Periodic controller tick interval. Floor `1000 ms` strictly bounds total controller events (`<= 3,720` ticks/hr). |
| `metricWindowMs` | integer (`ms`) | `10000` | `1000 .. 60000` | Trailing history window of observed busy-slot time (`<= 60s`). Uses **past observed history only** (never future arrivals!). |
| `scaleUpStepMax` | integer (replicas) | `2` | `1 .. 50` | Max replicas added in one evaluation tick. |
| `scaleDownStepMax` | integer (replicas) | `1` | `1 .. 50` | Max replicas removed in one evaluation tick. |
| `scaleUpStabilizationMs` | integer (`ms`) | `15000` | `0 .. 300000` | Cooldown after any scale-up decision before another scale-up. |
| `scaleDownStabilizationMs` | integer (`ms`) | `60000` | `0 .. 300000` | Cooldown after any scale-up or scale-down before scaling down. |
| `startupReadinessMs` | `Distribution` (`ms`) | `{ kind: "constant", valueMs: 10000 }` | `demand` (`0 .. 300000`; constant `>= 0`) | Delay from `STARTING` to `READY` for each newly launched replica. Uses isolated RNG stream `"v2:autoscale-startup"`. |
| `drainGraceMs` | integer (`ms`) | `15000` | `0 .. 60000` | Bounded grace period for a `DRAINING` replica to finish in-flight/queued calls before forced termination (`UNAVAILABLE`). |

- **Replica Lifecycle, Draining & Outage Interaction:**
  - Each replica instance has explicit state: `STARTING` | `READY` | `DRAINING` | `TERMINATED`.
  - At `t = 0`: `node.replicas` instances begin in `READY` (`desired = ready = node.replicas`).
  - **Evaluation tick (`AUTOSCALE_EVAL`, priority `2`)** at `t = evaluationIntervalMs, 2*evaluationIntervalMs, ...` up to `warmupMs + durationMs` (stops during final drain window):
    1. Compute observed utilization over `[max(0, t - metricWindowMs), t]` across `READY` replicas only (never dividing by `STARTING` capacity).
    2. Compute `rawDesired = clamp(ceil(readyCount * (observedUtil / targetUtilization)), minReplicas, maxReplicas)` (only when outside `±toleranceBand`).
    3. Apply step caps (`scaleUpStepMax` / `scaleDownStepMax`) and stabilization windows (`scaleUpStabilizationMs` / `scaleDownStabilizationMs`).
    4. **Scale up (`delta > 0`):** Spawn `delta` instances in `STARTING` (serving **zero** requests until ready); schedule `REPLICA_READY` at `t + sample(startupReadinessMs, ...)` (**priority `2`**).
    5. **Scale down (`delta < 0`):** Select `|delta|` `READY` instances with the **fewest active calls** (tie-broken by highest instance index) and transition them to `DRAINING`:
       - `DRAINING` instances accept **zero new requests** (dispatcher routes only to `READY` instances).
       - Existing processing and queued calls on the `DRAINING` instance continue until drained; as soon as `busy === 0 && waiting.length === 0`, instance transitions immediately to `TERMINATED`.
       - Schedule bounded `REPLICA_DRAIN_EXPIRE` at `t + drainGraceMs` (**priority `0`**); any calls still remaining on that instance at `t + drainGraceMs` abort with `UNAVAILABLE` and the instance transitions to `TERMINATED` (prevents infinite drain hangs!).
  - **Outage interaction:** While `targetNodeId` is in `outage.affectedNodeIds` and outage is active (`stopped`), **the entire deployment is down** — newly becoming `READY` replicas remain unavailable until outage end, and autoscaling NEVER silently heals an active outage.
  - **Conservation Law:** At every tick `t`, `ready + starting + draining <= maxReplicas + drainingFromPriorScaleDown` (and `ready + starting <= maxReplicas` always); zero calls are silently dropped or leaked on scale-down.

- **Required Result Counters (`result.extensions.autoscaleControllers[]`):**
  `controllerId`, `targetNodeId`, `evaluations`, `scaleUpDecisions`, `scaleDownDecisions`, `replicasStarted`, `replicasReady`, `replicasDrainedClean`, `replicasForceTerminated`, `callsAbortedOnForceDrain`, `minReadyReplicas`, `maxReadyReplicas`, `endReplicas: { desired, ready, starting, draining }`, `timeline` (bounded to `<= 256` samples/decisions per execution; `timelineTruncated: boolean`).

---

### 4.5 M3e — DNS-Aware Routing & Failover

**Representation:** Explicit origin resolver cohorts + authoritative health/TTL configuration attached to regional routing (NOT a request-path box). Separates **DNS authoritative health updates**, **resolver TTL caching**, and **application fallback detection** so no delay is ever double-counted.

- **Max scope bounds:** `<= 6` resolver cohorts per active origin region (max `18` cohorts total across 3 regions).
- **Explicit Modeling Boundary:** Validates the declared synthetic resolver-cohort model only; does **not** claim universal public DNS or real-world ISP resolver fidelity.

- **Exact Fields, Units, Defaults & Bounds:**

| Field | Type / Unit | Default | Allowed Bounds | Semantics |
|---|---|---|---|---|
| `enabled` | boolean | `false` | `boolean` | When `false` (or `dnsFailover: null`), routing uses exact V1 `RegionalRuntime` behavior unchanged. |
| `dnsAvailable` | boolean (literal) | `true` | `true` (explicit assumption) | Explicitly documents in schema/limitations that the authoritative DNS plane itself is assumed reachable during application-deployment outages. |
| `authoritativeHealthCheckMs` | integer (`ms`) | `5000` | `500 .. 60000` | Interval/delay for authoritative DNS health plane to observe deployment failure/recovery (distinct from V1 `routing[].detectionMs`!). |
| `unhealthyThreshold` | integer (checks) | `2` | `1 .. 10` | Consecutive failed health checks before authoritative DNS removes failed entry from published answer (`effectiveAuthoritativeDetectMs = authoritativeHealthCheckMs * unhealthyThreshold`). |
| `healthyThreshold` | integer (checks) | `2` | `1 .. 10` | Consecutive healthy checks before authoritative DNS restores entry. |
| `answerTtlMs` | integer (`ms`) | `30000` | `1000 .. 300000` | Authoritative DNS record TTL. Floor `1000 ms` strictly bounds cache-expiry timer count. |
| `lookupDelay` | `Distribution` (`ms`) | `{ kind: "constant", valueMs: 15 }` | `demand` (`0 .. 10000`; constant `>= 0`) | Delay incurred **only on a resolver cache miss / refresh lookup** (never charged on cache hit!). Uses isolated RNG stream `"v2:dns-lookup"`. |
| `cohorts` | array (`1..6` per active region, max `18`) | 1 cohort (`10000` bps, `initialCacheState: "warm"`) per active region | Unique `Id`, `region ∈ regions`, per-region `shareBps` sum `=== 10000` | Disjoint client-population resolver cohorts per origin region. |
| `cohorts[].shareBps` | integer (bps) | `10000` | `1 .. 10000` | Fraction of origin region's requests routed through this resolver cohort; must sum to `10000` per active region. |
| `cohorts[].initialCacheState` | enum | `"warm"` | `"warm" \| "cold"` | `"warm"` starts at `t = 0` with initial healthy entry cached and initial expiry at `initialRemainingTtlMs`; `"cold"` forces lookup on first request. |
| `cohorts[].initialRemainingTtlMs` | integer (`ms`) | `answerTtlMs` | `0 .. answerTtlMs` | Allows staggered resolver expiry across cohorts (e.g., cohort A expires at `10s`, cohort B at `25s`) without randomness! Must be `0` when `initialCacheState === "cold"`. |
| `cohorts[].ttlClampMinMs` / `ttlClampMaxMs` | integer (`ms`) | `answerTtlMs` / `answerTtlMs` | `1000 .. 300000`, `min <= max` | Optional resolver TTL clamping (models sticky resolvers ignoring short authoritative TTLs). |
| `cohorts[].respectsApplicationFallback` | boolean | `false` | `boolean` | Explicit opt-in flag declaring whether clients in this cohort also fail over via application-layer `routing[]` clocks; default `false` keeps DNS-routed cohorts strictly bound to their cached DNS answer until TTL expiry (preventing silent conflation of DNS failover with app fallback!). |

- **Behavior, Stale-Cache Semantics & Zero Double-Counting:**
  1. Each arriving root in `originRegion` deterministically picks its cohort via `choose(regionCohorts, c => c.shareBps, uniform(seed, "v2:dns-cohort", root.key))` (skipped when `dnsFailover` disabled -> zero RNG calls!).
  2. **Cache hit (`cache.valid && now < cache.expiresAtMs`):** Zero DNS lookup delay (`0 ms`); dispatches directly to `cache.entryNodeId`. If `cache.entryNodeId` is actually down during an outage (stale answer!), the request attempts that entry (incurring the single `origin → entry` network hop) and fails with `UNAVAILABLE` (`requestsSentToStaleAnswer++`) — **never retroactively rerouted mid-flight**.
  3. **Cache miss / expired (`!cache.valid || now >= cache.expiresAtMs`):**
     - **Coalesced single-flight refresh per `(cohortId, operationId)`:** If a lookup is already in flight for this cohort+op, arriving requests join the pending lookup waiter list (bounded by `maxLiveCalls`); only ONE authoritative query fires per TTL window (prevents lookup-event storms!).
     - Lookup completes at `t + sample(lookupDelay, seed, "v2:dns-lookup", cohort.id, op.id, refreshSeq)` (**priority `2`**), caches the authoritative answer as of lookup completion with `expiresAtMs = completionTime + clamp(answerTtlMs, ttlClampMinMs, ttlClampMaxMs)`, and releases waiters whose `now < root.deadline`.
     - **Deadline check:** Root deadline is **NOT** reset by DNS lookup delay! If `root.deadline` expires during lookup, root fails immediately with `DEADLINE`.
  4. **No double delay:** `lookupDelay` models the DNS query round-trip ONLY on cache miss; once an entry is resolved, the request traverses the directed `network` matrix (`originRegion → entry.region`) exactly once. When `respectsApplicationFallback === false`, V1 `routing[].detectionMs`/`switchMs`/`failbackMs` are NOT additionally layered on top of DNS resolution.

- **Required Result Counters (`result.extensions.dnsFailover`):**
  `totalResolutions`, `cacheHits`, `cacheMisses`, `coalescedWaiters`, `lookupDeadlineExpiries`, `requestsSentToStaleAnswer`, `authoritativeAnswerChanges`, `perCohort[]` (`cohortId`, `region`, `hits`, `misses`, `staleRequests`, `answerChanges`, `avgLookupMs`), `timeline` (bounded to `<= 256` authoritative/cohort answer-change events; `timelineTruncated: boolean`).

---

## 5. Unified Simultaneous-Event Ordering & Time Contract

- **Time origin:** `t = 0` is start of warmup (`0 .. warmupMs`). Measurement window is `[warmupMs, warmupMs + durationMs)`. Drain window is `[warmupMs + durationMs, warmupMs + durationMs + drainMs]`. All internal engine times are in `ms`; scenario durations/schedules/outage start are integer seconds (`* 1000` in adapter).
- **Heap order:** Strictly `(time, priority, sequence)` via existing `EventHeap` (`heap.ts`).
- **Complete V2 Priority Table (preserving V1 `0..3` semantics byte-for-byte):**

| Priority | V1 Events (Unchanged) | New V2 Events | Rationale |
|---|---|---|---|
| **`0`** | `outage start`, `outage end`, `root deadline expire(ctx)` | `POOL_ACQUIRE_TIMEOUT`, `REPLICA_DRAIN_EXPIRE` | Hard expiries & fault injections fire before any completion or admission at the exact same timestamp `t`. |
| **`1`** | `service processing complete`, `bandwidth serialization complete`, `response return`, `queue ack`, `replica apply` | `POOL_CONN_SETUP_COMPLETE`, `POOL_LEASE_RELEASE` (synchronous inside DB return) | Resource completions & lease returns free capacity before control-plane evaluations or new admissions at the same `t`. |
| **`2`** | `warmup boundary peak reset`, `route health detect`, `route switch / failback` | `BREAKER_HALF_OPEN`, `AUTOSCALE_EVAL`, `REPLICA_READY`, `DNS_AUTH_HEALTH_CHANGE`, `DNS_LOOKUP_COMPLETE`, `POOL_IDLE_EVICT` | Control-plane state changes observe post-completion state at `t` and take effect before new requests arriving at `t`. |
| **`3`** | `root arrival`, `retry attempt`, `downstream forward`, `queue redelivery` | *(Retries gated by M3c budget still schedule at priority `3`)* | New arrivals & retries at `t` see the up-to-date outage, breaker, replica-readiness, and DNS state at `t`. |

---

## 6. Bounded Expansion, Admission Formula & Result Budget

**Unchanged Hard Ceilings (`FOUNDATION_LIMITS` & `REGION_POLICY`):**
- Scenario JSON: **`<= 90 KiB`**
- Graph: `2..36` nodes (including `<= 4` `connection_pool` nodes), `<= 120` edges, `1..3` regions, `1..8` ops, `<= 36` profiles
- Execution: **`2,000,000` events**, **`200,000` pending events**, **`100,000` live calls**, **`600,000` observations**, **`45,000 ms` wall time**, **`256 MiB` heap/RSS**, **`2 MiB` aggregate result JSON**

**V2 Entity & Timer Bounds:**

| Extension | Max Entities | Minimum Timer Floor | Worst-Case Timer Events per Side (3,720s max run) |
|---|---|---|---|
| `connectionPools` | `4` (inside 36-node cap) | `idleEvictionMs >= 1000 ms` (if enabled) | `<= 4 * 512` setups + `<= 4 * 3720` evictions |
| `circuitBreakers` | `16` | `openDurationMs >= 500 ms` | `<= 16 * ceil(totalRunMs / 500) <= 119,040` |
| `retryBudgets` | `8` | Lazy refill (**`0` timers**) | `0` timer events (`maxAttempts <= 3` unchanged!) |
| `autoscaleControllers` | `8` (`maxReplicas <= 200`) | `evaluationIntervalMs >= 1000 ms` | `<= 8 * ceil(totalRunMs / 1000) * 3 <= 89,280` |
| `dnsFailover` | `18` cohorts (`6`/region) | `answerTtlMs >= 1000 ms`, `authCheck >= 500 ms` | `<= (18 * ops * ceil(totalRunMs / minTtlMs)) * 2 + ceil(totalRunMs / 500)` |

**V2 Server Admission Estimator (`resolveScenarioV2`):**
Extends V1's `estimatedEvents` (`region-policy.ts:174-191`) additively **before** enqueueing any run:
```text
v2ExtraPerSide =
    poolOverheadPerRoot * roots * maxAttempts                     // +4 events per DB-visiting call if pool present
  + sum(breakers: 2 * ceil(totalRunMs / b.openDurationMs))
  + sum(autoscalers: ceil(totalRunMs / a.evaluationIntervalMs) * (1 + 2 * a.scaleUpStepMax))
  + (dnsEnabled ? ceil(totalRunMs / dns.authoritativeHealthCheckMs)
                  + 2 * cohorts.length * ops.length * ceil(totalRunMs / minEffectiveTtlMs)
                  + 2 * roots : 0)

estimatedEventsV2 = (estimatedEventsV1SingleSide + v2ExtraPerSide) * repetitions * (paired ? 2 : 1)
```
If `estimatedEventsV2 > 2_000_000`, server admission rejects immediately with `400 VALIDATION_FAILED` (`REGION_ADMISSION_LIMIT`) — **never silently raising `2,000,000`!**

**Result Size Bounding (`<= 2 MiB`):**
- Every V2 extension timeline (`circuitBreakers[].stateTimeline`, `autoscaleControllers[].timeline`, `dnsFailover.timeline`) is strictly capped at **`256` entries per execution side** (with `timelineTruncated: boolean`), keeping worst-case V2 extension JSON overhead `< 120 KiB` across 5 paired repetitions (`<< 2 MiB`).

---

## 7. Profile Provenance & Custom-Fork Contract (Resolving A04 & A09)

1. **Trusted registry profiles (`origin: "reference"` or `"measured"`):** Server validates exact digest against the built-in registry (`region-policy.ts:140-151`). Any modification to `properties` while retaining `origin: "reference"` or `"measured"` is **rejected (`REGION_PROFILE_UNTRUSTED`)**.
2. **Mandatory editor fork workflow:**
   - When the user edits any property on a node using a `reference` or `measured` profile, the inspector **must** show:
     - Scope disclosure: *"This profile is shared by N components: [list]."*
     - Action choice: **"Fork for this component only"** (default) or **"Fork for all N sharing components"**.
   - Forking creates a new profile `{ id: "<baseId>_custom_<n>", version: 1, origin: "custom", provenance: "Custom edit forked from <baseId>@<v> (<originalOrigin>); uncalibrated assumption" }` and updates the selected node(s)' `profileId`/`profileVersion`.
   - A forked profile NEVER retains `origin: "measured"` or claims Stage 8 calibration.
3. **New V2 `connection_pool` reference profile:** Added to `region-policy.ts` registry ONLY in `M3a` with `id: "sf_region_connection_pool"`, `version: 1`, `origin: "reference"`, `provenance: "StressForge explicit engineering assumption v2; uncalibrated, not a hardware benchmark"`.

---

## 8. Comparison, Export & Unsupported Configuration Contract

### 8.1 Comparison Compatibility (`RegionResults.foundation()`)
V2 extends `foundation(row)` with:
- `schemaVersion`: `1 | 2`
- `extensions`: `hash(canonical(numericalExtensions))` (stripped of display labels; `null` for V1 runs and for V2 runs with all extensions disabled!).
- **Cross-version / Policy-change Comparison:**
  - Comparing a V1 run against a V2 run with **all extensions disabled**: `engine` differs (`region-lab-regions-v1` vs `v2`), so `comparable: false` with explicit `reasons: ["engine"]` (honest — never hides engine version changes!).
  - Comparing two V2 runs where only a policy changed (e.g., circuit breaker enabled on Run B, disabled on Run A) under identical workload/seed/architecture: `comparable` reports `false` on strict baseline-identity check with explicit `reasons: ["extensions"]` **OR** (see UD-03 in §10) exposes a dedicated `policyExperimentDelta` mode that discloses `changedDimensions: ["extensions"]` while preserving exact `inputHash` separation! **Invariant:** No policy/controller/pool/DNS change may EVER be omitted from `inputHash` or comparison disclosure.

### 8.2 JSON & PDF Exports
- V2 exports (`stressforge-region-export-v2`) include full `snapshot.scenario` (including `extensions` and `editorLayout`), `numericalInputHash`, `engineVersion`, `wireVersion: "region-lab-result-v3"`, `calibration: "uncalibrated"`, all `result.extensions` summaries, and explicit scope limitations.
- PDF reports append an **Extensions Summary** section when any V2 extension is active, explicitly printing `Uncalibrated assumption / controlled model` and never implying Stage 8 or production calibration.

### 8.3 Explicit Unsupported Configurations (Hard Rejections)
The following MUST be explicitly rejected by both client validation and server admission (never silently ignored):
- Any unknown property on any V1 or V2 object (`z.strictObject` everywhere).
- `connection_pool` targeting a `replica`, `storage`, `external`, or non-DB node, or having `!= 1` outgoing edge to its `targetDbNodeId`.
- `circuit_breaker` attached to an `async` edge, `queue -> worker` edge, or listing `CIRCUIT_OPEN` in `countedFailures`, or overlapping another breaker on `(edgeId, operationId)`.
- `retry_budget` with `initialTokens > burstAllowance`, or expecting retries on an operation with `idempotent: false` / `maxAttempts: 1`.
- `autoscaleController` targeting a non-scalable type (`client`, `db`, `replica`, `queue`, `storage`, `external`, `connection_pool`), or `minReplicas > node.replicas`, or `maxReplicas < node.replicas`, or `maxReplicas > 200`, or duplicate controller on the same `targetNodeId`.
- `dnsFailover` with per-region cohort `shareBps` sum `!== 10000`, `answerTtlMs < 1000`, or `initialCacheState: "cold"` with `initialRemainingTtlMs > 0`.
- Excluded Stage 9 capabilities (explicitly rejected / absent from UI): pub/sub topics, application cache/CDN TTL/eviction, DB failover/promotion, network partitions, CPU%/RAM% Kubernetes HPA, multi-region live traffic replay.

---

## 9. Concise Valid & Invalid Contract Examples & Acceptance-Test Matrix

Machine-verifiable JSON corpus stored in `docs/audit/region-lab-stage9-m2-contracts-20261207/draft-v2-examples.json` (`14` fixtures: `7` valid, `7` invalid):

### 9.1 Representative Valid Snippets
- **V2 Connection Pool (`M3a`):** `{ "id": "us_pg_pool", "type": "connection_pool", "label": "US PG Pool", "region": "us-east", "x": 400, "y": 0, "targetDbNodeId": "primary", "profileId": "sf_region_connection_pool", "profileVersion": 1, "replicas": 1 }` with profile `{ "maxConnections": 8, "initialReadyConnections": 2, "maxWaitingRequests": 100, "acquireTimeoutMs": 500, "connectionSetupTime": { "kind": "constant", "valueMs": 5 }, "idleEvictionMs": null }`.
- **V2 Circuit Breaker (`M3b`):** `{ "id": "cb_ext", "label": "External CB", "enabled": true, "scope": { "kind": "edge", "edgeId": "app_ext", "operationIds": ["checkout"] }, "windowMs": 10000, "minimumSamples": 20, "failureRateThreshold": 0.5, "countedFailures": ["DEADLINE", "UNAVAILABLE", "RATE_LIMITED"], "openDurationMs": 10000, "halfOpenMaxProbes": 3, "halfOpenSuccessesToClose": 2 }`.
- **V2 Retry Budget (`M3c`):** `{ "id": "rb_global", "label": "Global Retry Budget", "enabled": true, "scope": { "kind": "global" }, "maxRetryRatio": 0.2, "burstAllowance": 10, "initialTokens": 10, "minRetriesPerSecond": 0, "jitterStrategy": "full" }`.
- **V2 Autoscale Controller (`M3d`):** `{ "id": "as_us_app", "label": "US App Scaler", "enabled": true, "targetNodeId": "us_app", "minReplicas": 1, "maxReplicas": 8, "targetUtilization": 0.7, "toleranceBand": 0.05, "evaluationIntervalMs": 5000, "metricWindowMs": 10000, "scaleUpStepMax": 2, "scaleDownStepMax": 1, "scaleUpStabilizationMs": 15000, "scaleDownStabilizationMs": 60000, "startupReadinessMs": { "kind": "constant", "valueMs": 10000 }, "drainGraceMs": 15000 }`.
- **V2 DNS Failover (`M3e`):** `{ "enabled": true, "dnsAvailable": true, "authoritativeHealthCheckMs": 5000, "unhealthyThreshold": 2, "healthyThreshold": 2, "answerTtlMs": 30000, "lookupDelay": { "kind": "constant", "valueMs": 15 }, "cohorts": [{ "id": "us_isp_a", "region": "us-east", "shareBps": 6000, "initialCacheState": "warm", "initialRemainingTtlMs": 10000, "ttlClampMinMs": 30000, "ttlClampMaxMs": 30000, "respectsApplicationFallback": false }, { "id": "us_isp_b", "region": "us-east", "shareBps": 4000, "initialCacheState": "warm", "initialRemainingTtlMs": 25000, "ttlClampMinMs": 30000, "ttlClampMaxMs": 30000, "respectsApplicationFallback": false }] }`.

### 9.2 Representative Invalid Cases (All Must Reject Fail-Closed)
1. **Unknown key injection:** Extra key `cpuPercent: 80` inside `autoscaleControllers[0]` -> rejected by `z.strictObject`.
2. **Client edge violation:** `graph.edges` entry with `from: "us_clients"` -> rejected (`CLIENT_EDGE_FORBIDDEN`).
3. **Invalid pool target:** `connection_pool` with `targetDbNodeId` pointing to `type: "replica"` -> rejected (`POOL_TARGET_MUST_BE_DB`).
4. **Breaker self-loop:** `circuitBreakers[0].countedFailures` includes `"CIRCUIT_OPEN"` -> rejected (`BREAKER_SELF_COUNT_FORBIDDEN`).
5. **Retry budget initial overflow:** `initialTokens: 25 > burstAllowance: 10` -> rejected (`RETRY_INITIAL_EXCEEDS_BURST`).
6. **Non-scalable autoscale target:** `autoscaleControllers[0].targetNodeId` pointing to `type: "db"` -> rejected (`AUTOSCALE_TARGET_NOT_SCALABLE`).
7. **DNS cohort share mismatch:** `us-east` cohorts sum to `9000` bps (`!== 10000`) -> rejected (`DNS_COHORT_SHARES_INVALID`).

### 9.3 Acceptance-Test Matrix (Across M2–M4)

| Suite ID | Milestone | Test Category | Required Pass Assertions |
|---|---|---|---|
| `AT-M2-01` | M2 | V1 backward compatibility | Existing V1 starter & stored V1 snapshots parse identically; `numericalInputHash` unchanged across layout moves; V1 runs stay on V1 adapter. |
| `AT-M2-02` | M2 | Single draft pipeline (A03) | Invalid/unapplied JSON buffer hard-blocks Save & Run; valid Apply updates canvas/inspector atomically; undo/redo reverts cleanly. |
| `AT-M2-03` | M2 | Graph & region commands | Add/move/region-move/connect/delete/duplicate enforce 36-node / 120-edge caps, client-edge prohibition, DAG acyclicity, and atomic cascade checks. |
| `AT-M2-04` | M2 | Profile fork provenance (A04) | Editing a `reference`/`measured` profile produces a `custom` fork with explicit provenance; modifying a trusted profile in place fails server validation. |
| `AT-M3a-01` | M3a | Pool lease & setup conservation | 1 conn serializes 2 calls; 2 conns cannot exceed DB slots; setup delays first availability; acquire timeout removes waiter; root timeout holds busy DB lease until DB finishes; drain end `inUse=0, connecting=0, waiting=0`. |
| `AT-M3b-01` | M3b | Circuit breaker FSM & concurrency | Exact `minimumSamples` & `failureRateThreshold` boundary; `OPEN` rejects with 0 downstream work & 0 self-counting; stale-epoch completions ignored; `HALF_OPEN` caps probes & closes/reopens deterministically. |
| `AT-M3c-01` | M3c | Retry budget & deterministic jitter | Original attempts deposit `maxRetryRatio`; retries deduct 1 token only when `idempotent && t+delay < deadline && tokens>=1`; shared across scope; zero partial deduction on multi-budget failure; deterministic `"v2:retry-jitter"` stream. |
| `AT-M3d-01` | M3d | Autoscaling lifecycle & bounds | Past-window slot util only; `STARTING` serves 0 until `REPLICA_READY`; stabilization & step caps respected; `DRAINING` stops new traffic & force-terminates at `drainGraceMs`; outage unaffected by scaling. |
| `AT-M3e-01` | M3e | DNS TTL caching & coalescing | Stale cached answers hit failed entry until `expiresAtMs`; staggered cohorts switch at distinct times; single-flight coalesced lookup on miss; lookup delay charged against root deadline; zero double-counting with app fallback. |
| `AT-M4-01` | M4 | Disabled-extension parity & RNG isolation | V2 scenario with all 5 extensions disabled matches V1 metrics bit-for-bit; toggling an inactive policy shifts zero V1 RNG draws. |
| `AT-M4-02` | M4 | Five combined scenarios & admission limits | All 5 V2 plan combinations (pool burst, breaker+retry, ramp+autoscale, outage+DNS+fallback, bounded all-five) conserve counts, respect `FOUNDATION_LIMITS`, reject adversarial expansion at admission, and pass comparison/export checks. |

---

## 10. Explicit Unresolved Decisions Register (Owner / Engineering Sign-Off Needed Before M3)

| ID | Decision Point | Options & Recommended Default | Impacted Milestone |
|---|---|---|---|
| **UD-01** | Connection pool node storage shape | **Recommended:** First-class `graph.nodes[]` entry (`type: "connection_pool"`, counted inside 36-node cap, profiled via `profiles[]`). **Alternative:** Separate `extensions.connectionPools[]` list with separate coordinates. | M2 Canvas / M3a |
| **UD-02** | Outage eligibility of `connection_pool` nodes | **Recommended:** Excluded from `outage.affectedNodeIds` (keeps V1 `application_deployment` scope exact). **Alternative:** Allow failing a proxy pool node during an outage. | M3a |
| **UD-03** | Comparison comparability when comparing two V2 runs differing ONLY in `extensions` | **Recommended:** Keep `comparable: false` with `reasons: ["extensions"]` for strict baseline comparability, AND add an explicit UI/API `"Policy delta view"` showing side-by-side metrics with a prominent banner that `extensions` is the intended experimental variable (never hiding the diff). | M4 |
| **UD-04** | V2 failure-code wire presentation in `recordedSummarySchema` | **Recommended:** Emit additive `wireVersion: "region-lab-result-v3"` extending `summary.failures` with `POOL_QUEUE_FULL`, `POOL_TIMEOUT`, `CIRCUIT_OPEN` (while keeping V1 `region-lab-result-v2` strictly unchanged for V1 runs). **Alternative:** Roll new codes into V1's 4 buckets in `summary.failures` and keep fine-grained counts only in `result.extensions`. | M3a / M3b / M4 |
| **UD-05** | Warmup vs measurement-window counter reset for retry budgets and circuit breakers | **Recommended:** State (tokens, breaker FSM, ready replicas, DNS cache) carries continuously across `t = warmupMs` into measurement; reported counters count measurement-window activity only. Confirm before M3b/M3c. | M3b / M3c / M3d / M3e |
| **UD-06** | Multi-caller sharing of one `connection_pool` vs per-region pool | **Recommended:** Allow multiple callers in any region to connect to one `connection_pool` (charging explicit `caller.region → pool.region` and `pool.region → db.region` network links). Confirm whether cross-region edges into a pool should emit a UI warning. | M3a |
| **UD-07** | Client-side TypeScript schema sharing strategy | **Recommended:** Author a zero-dependency shared Zod contract module (or synchronized mirrored contract + CI parity test between `nest-boilerplate` and `web`) so `web` cannot drift from server bounds (eliminating A04 warmup `600` vs `120` bugs permanently). | M2 Part 2 |

---

## 11. Next Bounded Task

**Next bounded task (`S9-M2` Part 2 — awaits explicit owner instruction):**
Implement the Region Lab-specific **typed editor state, command reducer/history, and editable regional canvas foundation** (palette for the 12 existing types + clearly-disabled V2 extension placeholders, region-grouped canvas, drag/pan/zoom/fit-to-view, request-edge & routing-overlay rendering, undo/redo, and single validated draft pipeline resolving `A01` and `A03`) — strictly preserving V1 saves and without enabling any unimplemented M3a–M3e numerical extension.

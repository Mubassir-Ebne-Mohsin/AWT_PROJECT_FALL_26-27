#!/usr/bin/env node
/** Isolated, non-production V2 contract consistency & R1-R5 counterexample regression verifier.
 *  Zero application runtime imports, zero edits to prior reviewed artifacts or production code. */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const repoRoot = process.cwd();
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(path.join(repoRoot, p))).digest("hex");
const readText = (p) => fs.readFileSync(path.join(repoRoot, p), "utf8");

// 1. Verify all 59 original Codex Stage 9 audit source pins remain 100% unchanged
const inv = JSON.parse(readText("docs/audit/region-lab-stage9-20261207/source-inventory.json"));
const pinMismatches = [];
for (const [rel, meta] of Object.entries(inv)) {
  const actualSha = sha(rel);
  const actualBytes = fs.statSync(path.join(repoRoot, rel)).size;
  if (actualSha !== meta.sha256 || actualBytes !== meta.bytes) {
    pinMismatches.push({ rel, expected: meta.sha256, actual: actualSha });
  }
}

// 2. Verify Codex Stage 9 V2 planning documents remain byte-identical
const scopeV2 = JSON.parse(readText("docs/audit/region-lab-stage9-20261207/scope-revision-v2.json"));
const codexPlanningExact = {
  previousScope: sha(scopeV2.previousScope.file) === scopeV2.previousScope.sha256,
  currentScope: sha(scopeV2.currentScope.file) === scopeV2.currentScope.sha256,
  extensionPlan: sha(scopeV2.extensionPlan.file) === scopeV2.extensionPlan.sha256,
};

// 3. Verify all 4 original reviewed V1 contract artifacts remain byte-identical
const codexReview = JSON.parse(readText("docs/audit/region-lab-stage9-m2-codex-review-20261207/counterexamples.json"));
const reviewedV1Exact = Object.fromEntries(
  Object.entries(codexReview.inputHashes).map(([rel, expected]) => [rel, sha(rel) === expected]),
);

// 4. Verify zero production/runtime files were modified in git diff
const modifiedTracked = execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" })
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);
const nonDocModified = modifiedTracked.filter((f) => !f.startsWith("docs/"));

// 5. Structural source-to-V2-contract consistency checks (16 checks)
const contractV2 = readText("docs/REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md");
const compSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/component-input.ts");
const scenSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/regional-scenario.ts");
const engSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/engine.ts");
const compEngSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/component-engine.ts");
const polSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-policy.ts");
const rndSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/random.ts");
const dtoSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/region-result.dto.ts");

const structuralChecks = {
  node_ceiling_36_aligned: compSrc.includes("max(36)") && scenSrc.includes("max(36)") && contractV2.includes("2..36` nodes"),
  edge_ceiling_120_aligned: compSrc.includes(".max(120)") && scenSrc.includes(".max(120)") && contractV2.includes("<= 120` edges"),
  warmup_server_120_aligned: scenSrc.includes("warmupSeconds: int(0, 120)") && contractV2.includes("warmupSeconds: 0..120"),
  horizon_3780s_aligned: compEngSrc.includes("stop = end + w.drainMs") && contractV2.includes("3,780,000 ms"),
  input_bytes_90kib_aligned: polSrc.includes("maxInputBytes: 90 * 1024") && contractV2.includes("<= 90 KiB"),
  max_events_2m_aligned: engSrc.includes("maxEvents: 2_000_000") && contractV2.includes("2,000,000` events"),
  max_result_2mib_aligned: engSrc.includes("maxResultBytes: 2 * 1024 * 1024") && contractV2.includes("2,097,152"),
  stateless_sha256_rng_aligned: rndSrc.includes('createHash("sha256")') && contractV2.includes("stateless SHA-256 keyed"),
  v1_wire_versions_anchored: dtoSrc.includes('"native-v1", "region-lab-result-v2"') && contractV2.includes("region-lab-result-v3"),
  r1_version_discrimination_documented: contractV2.includes('z.discriminatedUnion("schemaVersion", [v1, v2])') && contractV2.includes("NO inline `poolProperties`"),
  r2_unified_pool_state_machine_documented: contractV2.includes("Waiter Admission FIRST") && contractV2.includes("unfinishedSetupsAtStop"),
  r3_aggregate_384kib_and_2mib_gate_documented: contractV2.includes("393,216") && contractV2.includes("timelineOmittedForBudget"),
  r4_transition_derived_admission_documented: contractV2.includes("poolVisits(nodeId)") && contractV2.includes("upTicks * scaleUpStepMax"),
  r5_precedence_and_eps_documented: contractV2.includes("`operation` (rank 3) > `region` (rank 2) > `global` (rank 1)") && contractV2.includes("RETRY_TOKEN_EPS = 1e-12"),
  all_ud_01_to_07_resolved: ["UD-01 (RESOLVED)", "UD-02 (RESOLVED)", "UD-03 (RESOLVED)", "UD-04 (RESOLVED)", "UD-05 (RESOLVED)", "UD-06 (RESOLVED)", "UD-07 (RESOLVED)"].every((k) => contractV2.includes(k)),
  stage8_complete_stage9_incomplete_m2_partial: contractV2.includes("Stage 8 remains **COMPLETE**") && contractV2.includes("Stage 9 remains INCOMPLETE; `S9-M2` remains PARTIAL"),
};

// 6. R1: Isolated strict version-discriminated Zod v4 validator + complete semantic rules
const require = createRequire(path.join(repoRoot, "nest-boilerplate/nest-boilerplate/package.json"));
const { z } = require("zod");

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/).refine((v) => !["constructor", "prototype", "__proto__"].includes(v));
const region = z.enum(["us-east", "eu-west", "ap-south"]);
const int = (min, max) => z.number().int().min(min).max(max);
const num = (min, max) => z.number().min(min).max(max);
const demand = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("constant"), valueMs: num(0, 60000) }),
  z.strictObject({ kind: z.literal("exponential"), meanMs: num(0.001, 60000) }),
  z.strictObject({ kind: z.literal("lognormal"), meanMs: num(0.001, 60000), coefficientOfVariation: num(0.01, 3) }),
]);
const demandMax = (maxMs) => z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("constant"), valueMs: num(0, maxMs) }),
  z.strictObject({ kind: z.literal("exponential"), meanMs: num(0.001, maxMs) }),
  z.strictObject({ kind: z.literal("lognormal"), meanMs: num(0.001, maxMs), coefficientOfVariation: num(0.01, 3) }),
]);
const startupDemand = demandMax(300000);
const lookupDemand = demandMax(10000);
const poolProfilePropertiesSchema = z.strictObject({
  maxConnections: int(1, 512),
  initialReadyConnections: int(0, 512),
  maxWaitingRequests: int(0, 5000),
  acquireTimeoutMs: int(1, 60000),
  connectionSetupTime: demand,
  idleEvictionMs: int(1000, 600000).nullable(),
});
const v1ProfileSchema = z.strictObject({
  id,
  version: int(1, 1000000),
  component: z.enum(["cdn", "lb", "gateway", "app", "worker", "cache", "db", "replica", "queue", "storage", "external"]),
  origin: z.enum(["custom", "reference", "measured"]),
});
const v2ProfileSchema = z.discriminatedUnion("component", [
  z.strictObject({
    id,
    version: int(1, 1000000),
    component: z.enum(["cdn", "lb", "gateway", "app", "worker", "cache", "db", "replica", "queue", "storage", "external"]),
    origin: z.enum(["custom", "reference", "measured"]),
  }),
  z.strictObject({
    id,
    version: int(1, 1000000),
    component: z.literal("connection_pool"),
    origin: z.enum(["custom", "reference", "measured"]),
    properties: poolProfilePropertiesSchema,
  }),
]);
const baseGeom = { id, label: z.string().trim().min(1).max(80), x: num(-100000, 100000), y: num(-100000, 100000), region };
const v1NodeSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...baseGeom, type: z.literal("client") }),
  z.strictObject({ ...baseGeom, type: z.enum(["cdn", "lb", "gateway", "app", "worker", "cache", "db", "queue", "storage", "external"]), profileId: id, profileVersion: int(1, 1000000), replicas: int(1, 200) }),
  z.strictObject({ ...baseGeom, type: z.literal("replica"), primaryNodeId: id, profileId: id, profileVersion: int(1, 1000000), replicas: z.literal(1) }),
]);
const v2NodeSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...baseGeom, type: z.literal("client") }),
  z.strictObject({ ...baseGeom, type: z.enum(["cdn", "lb", "gateway", "app", "worker", "cache", "db", "queue", "storage", "external"]), profileId: id, profileVersion: int(1, 1000000), replicas: int(1, 200) }),
  z.strictObject({ ...baseGeom, type: z.literal("replica"), primaryNodeId: id, profileId: id, profileVersion: int(1, 1000000), replicas: z.literal(1) }),
  // Canonical UD-01 pool node: NO inline poolProperties! Properties live exclusively in profiles[].
  z.strictObject({ ...baseGeom, type: z.literal("connection_pool"), targetDbNodeId: id, profileId: id, profileVersion: int(1, 1000000), replicas: z.literal(1) }),
]);
const edgeSchema = z.strictObject({
  id, from: id, to: id, operationIds: z.array(id).min(1).max(8),
  mode: z.enum(["sync", "async"]), dispatch: z.enum(["all", "weighted_one"]), weight: int(1, 10000),
});
const outageSliceSchema = z.strictObject({
  id, region, affectedNodeIds: z.array(id).min(1).max(36),
});
const breakerSchema = z.strictObject({
  id, label: z.string().trim().min(1).max(80), enabled: z.boolean(),
  scope: z.strictObject({ kind: z.literal("edge"), edgeId: id, operationIds: z.array(id).min(1).max(8) }),
  windowMs: int(1000, 60000), minimumSamples: int(1, 10000), failureRateThreshold: num(0.01, 1),
  countedFailures: z.array(z.enum(["QUEUE_FULL", "RATE_LIMITED", "DEADLINE", "UNAVAILABLE", "POOL_TIMEOUT", "POOL_QUEUE_FULL"])).min(1),
  openDurationMs: int(500, 60000), halfOpenMaxProbes: int(1, 20), halfOpenSuccessesToClose: int(1, 20),
});
const retryBudgetSchema = z.strictObject({
  id, label: z.string().trim().min(1).max(80), enabled: z.boolean(),
  scope: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("global") }),
    z.strictObject({ kind: z.literal("region"), region }),
    z.strictObject({ kind: z.literal("operation"), operationId: id }),
  ]),
  maxRetryRatio: num(0, 1), burstAllowance: int(0, 10000), initialTokens: int(0, 10000),
  minRetriesPerSecond: num(0, 100), jitterStrategy: z.enum(["none", "equal", "full"]),
});
const autoscaleSchema = z.strictObject({
  id, label: z.string().trim().min(1).max(80), enabled: z.boolean(), targetNodeId: id,
  minReplicas: int(1, 200), maxReplicas: int(1, 200), targetUtilization: num(0.1, 0.95), toleranceBand: num(0, 0.25),
  evaluationIntervalMs: int(1000, 60000), metricWindowMs: int(1000, 60000),
  scaleUpStepMax: int(1, 50), scaleDownStepMax: int(1, 50),
  scaleUpStabilizationMs: int(0, 300000), scaleDownStabilizationMs: int(0, 300000),
  startupReadinessMs: startupDemand, drainGraceMs: int(0, 60000),
});
const dnsCohortSchema = z.strictObject({
  id, region, shareBps: int(1, 10000), initialCacheState: z.enum(["warm", "cold"]),
  initialRemainingTtlMs: int(0, 300000), ttlClampMinMs: int(1000, 300000), ttlClampMaxMs: int(1000, 300000),
  respectsApplicationFallback: z.boolean(),
});
const dnsSchema = z.strictObject({
  enabled: z.boolean(), dnsAvailable: z.literal(true),
  authoritativeHealthCheckMs: int(500, 60000), unhealthyThreshold: int(1, 10), healthyThreshold: int(1, 10),
  answerTtlMs: int(1000, 300000), lookupDelay: lookupDemand, cohorts: z.array(dnsCohortSchema).min(1).max(18),
});
const editorLayoutSchema = z.strictObject({
  version: z.literal(1),
  regionFrames: z.strictObject({
    "us-east": z.strictObject({ x: num(-100000, 100000), y: num(-100000, 100000), width: num(240, 20000), height: num(240, 20000) }).optional(),
    "eu-west": z.strictObject({ x: num(-100000, 100000), y: num(-100000, 100000), width: num(240, 20000), height: num(240, 20000) }).optional(),
    "ap-south": z.strictObject({ x: num(-100000, 100000), y: num(-100000, 100000), width: num(240, 20000), height: num(240, 20000) }).optional(),
  }).optional(),
  collapsedPanels: z.array(z.enum(["palette", "inspector"])).optional(),
});

// Strict version-discriminated union: V1 cannot carry v2-draft, editorLayout, extensions, or connection_pool
const v1SliceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  engineContract: z.literal("region-lab-event-v1-draft"),
  regions: z.array(region).min(1).max(3),
  profiles: z.array(v1ProfileSchema).min(1).max(36),
  graph: z.strictObject({ nodes: z.array(v1NodeSchema).min(2).max(36), edges: z.array(edgeSchema).max(120) }),
  outage: outageSliceSchema.nullable().optional(),
});
const v2SliceSchema = z.strictObject({
  schemaVersion: z.literal(2),
  engineContract: z.literal("region-lab-event-v2-draft"),
  regions: z.array(region).min(1).max(3),
  editorLayout: editorLayoutSchema.optional(),
  profiles: z.array(v2ProfileSchema).min(1).max(36),
  graph: z.strictObject({ nodes: z.array(v2NodeSchema).min(2).max(36), edges: z.array(edgeSchema).max(120) }),
  outage: outageSliceSchema.nullable().optional(),
  extensions: z.strictObject({
    circuitBreakers: z.array(breakerSchema).max(16).optional(),
    retryBudgets: z.array(retryBudgetSchema).max(8).optional(),
    autoscaleControllers: z.array(autoscaleSchema).max(8).optional(),
    dnsFailover: dnsSchema.nullable().optional(),
  }).optional(),
});
const draftSliceSchemaV2 = z.discriminatedUnion("schemaVersion", [v1SliceSchema, v2SliceSchema]);

const SCALABLE = new Set(["cdn", "lb", "gateway", "app", "cache", "worker"]);
const OUTAGE_ELIGIBLE = new Set(["app", "lb", "gateway", "cache", "worker"]);
const LEAF_TYPES = new Set(["db", "replica", "storage", "external"]);

function classifyZodError(raw, error) {
  const issues = error.issues;
  const msg = issues.map((i) => i.code + ":" + i.path.join(".") + ":" + i.message).join("; ");
  if (raw && typeof raw === "object") {
    if ((raw.schemaVersion === 1 && raw.engineContract !== "region-lab-event-v1-draft") ||
        (raw.schemaVersion === 2 && raw.engineContract !== "region-lab-event-v2-draft")) {
      return { ok: false, code: "VERSION_CONTRACT_MISMATCH", detail: msg };
    }
    if (raw.schemaVersion === 1) {
      if ("extensions" in raw) return { ok: false, code: "V1_EXTENSIONS_FORBIDDEN", detail: msg };
      if ("editorLayout" in raw) return { ok: false, code: "V1_EDITOR_LAYOUT_FORBIDDEN", detail: msg };
      if (Array.isArray(raw.graph?.nodes) && raw.graph.nodes.some((n) => n?.type === "connection_pool")) {
        return { ok: false, code: "V1_POOL_NODE_FORBIDDEN", detail: msg };
      }
      if (Array.isArray(raw.profiles) && raw.profiles.some((p) => p?.component === "connection_pool")) {
        return { ok: false, code: "V1_POOL_PROFILE_FORBIDDEN", detail: msg };
      }
    }
  }
  if (issues.some((i) => i.path.includes("countedFailures"))) return { ok: false, code: "BREAKER_SELF_COUNT_FORBIDDEN", detail: msg };
  if (issues.some((i) => i.code === "unrecognized_keys")) return { ok: false, code: "UNKNOWN_PROPERTY_REJECTED", detail: msg };
  return { ok: false, code: "SCHEMA_ERROR", detail: msg };
}

function validateDraftV2(raw) {
  const parsed = draftSliceSchemaV2.safeParse(raw);
  if (!parsed.success) return classifyZodError(raw, parsed.error);
  const s = parsed.data;
  if (new Set(s.regions).size !== s.regions.length) return { ok: false, code: "DUPLICATE_REGION" };
  const activeRegions = new Set(s.regions);

  // Global ID uniqueness across all named entities
  const globalIds = new Set();
  const claimId = (x) => { if (globalIds.has(x)) return false; globalIds.add(x); return true; };

  const nodes = new Map();
  const profileMap = new Map(s.profiles.map((p) => [`${p.id}@${p.version}`, p]));
  for (const n of s.graph.nodes) {
    if (!claimId(n.id)) return { ok: false, code: "DUPLICATE_GLOBAL_ID" };
    if (!activeRegions.has(n.region)) return { ok: false, code: "NODE_REGION_INACTIVE" };
    if (n.type !== "client" && n.type !== "connection_pool") {
      const prof = profileMap.get(`${n.profileId}@${n.profileVersion}`);
      if (!prof) return { ok: false, code: "NODE_PROFILE_MISSING" };
      if (prof.component !== n.type) return { ok: false, code: "NODE_PROFILE_COMPONENT_MISMATCH" };
    }
    nodes.set(n.id, n);
  }
  const edges = new Map();
  const edgePairs = new Set();
  for (const e of s.graph.edges) {
    if (!claimId(e.id)) return { ok: false, code: "DUPLICATE_GLOBAL_ID" };
    const f = nodes.get(e.from), t = nodes.get(e.to);
    if (!f || !t || f.type === "client" || t.type === "client") return { ok: false, code: "CLIENT_EDGE_FORBIDDEN" };
    if (e.from === e.to) return { ok: false, code: "SELF_EDGE_FORBIDDEN" };
    if (LEAF_TYPES.has(f.type)) return { ok: false, code: "LEAF_OUTGOING_EDGE_FORBIDDEN" };
    const pairKey = `${e.from}>${e.to}`;
    if (edgePairs.has(pairKey)) return { ok: false, code: "DUPLICATE_EDGE" };
    edgePairs.add(pairKey);
    edges.set(e.id, e);
  }
  // Cycle detection (DFS)
  const color = new Map();
  const adj = new Map([...nodes.keys()].map((k) => [k, []]));
  for (const e of s.graph.edges) adj.get(e.from).push(e.to);
  const hasCycle = (u) => {
    color.set(u, 1);
    for (const v of adj.get(u)) {
      if (color.get(v) === 1) return true;
      if (!color.get(v) && hasCycle(v)) return true;
    }
    color.set(u, 2);
    return false;
  };
  for (const k of nodes.keys()) {
    if (!color.get(k) && hasCycle(k)) return { ok: false, code: "GRAPH_CYCLE_DETECTED" };
  }

  // Outage validation (UD-02: connection_pool excluded)
  if (s.outage) {
    if (!claimId(s.outage.id)) return { ok: false, code: "DUPLICATE_GLOBAL_ID" };
    if (!activeRegions.has(s.outage.region)) return { ok: false, code: "OUTAGE_REGION_INACTIVE" };
    for (const nid of s.outage.affectedNodeIds) {
      const target = nodes.get(nid);
      if (!target) return { ok: false, code: "OUTAGE_UNKNOWN_NODE" };
      if (target.type === "connection_pool") return { ok: false, code: "POOL_OUTAGE_TARGET_FORBIDDEN" };
      if (!OUTAGE_ELIGIBLE.has(target.type)) return { ok: false, code: "OUTAGE_TARGET_INELIGIBLE" };
    }
  }

  // Connection-pool semantic checks (M3a, V2 only)
  const pools = s.graph.nodes.filter((n) => n.type === "connection_pool");
  if (pools.length > 4) return { ok: false, code: "POOL_MAX_COUNT_EXCEEDED" };
  for (const n of pools) {
    if (nodes.get(n.targetDbNodeId)?.type !== "db") return { ok: false, code: "POOL_TARGET_MUST_BE_DB" };
    const prof = profileMap.get(`${n.profileId}@${n.profileVersion}`);
    if (!prof) return { ok: false, code: "POOL_PROFILE_MISSING" };
    if (prof.component !== "connection_pool") return { ok: false, code: "POOL_PROFILE_COMPONENT_MISMATCH" };
    if (prof.properties.initialReadyConnections > prof.properties.maxConnections) return { ok: false, code: "POOL_INITIAL_EXCEEDS_MAX" };
    const inc = s.graph.edges.filter((e) => e.to === n.id);
    for (const ie of inc) {
      if (ie.mode !== "sync") return { ok: false, code: "POOL_INCOMING_SYNC_ONLY" };
      if (nodes.get(ie.from)?.type === "connection_pool") return { ok: false, code: "POOL_CHAINING_FORBIDDEN" };
    }
    const out = s.graph.edges.filter((e) => e.from === n.id);
    if (out.length !== 1 || out[0].to !== n.targetDbNodeId || out[0].mode !== "sync" || out[0].dispatch !== "all" || out[0].weight !== 1) {
      return { ok: false, code: "POOL_SINGLE_DB_EDGE_REQUIRED" };
    }
    const outOps = new Set(out[0].operationIds);
    for (const ie of inc) {
      for (const op of ie.operationIds) if (!outOps.has(op)) return { ok: false, code: "POOL_EDGE_OPS_INCOMPLETE" };
    }
  }

  if (s.schemaVersion === 2 && s.extensions) {
    // M3b: Circuit breakers
    const coveredEdgeOps = new Set();
    for (const b of s.extensions.circuitBreakers ?? []) {
      if (!claimId(b.id)) return { ok: false, code: "DUPLICATE_GLOBAL_ID" };
      const e = edges.get(b.scope.edgeId);
      if (!e) return { ok: false, code: "BREAKER_UNKNOWN_EDGE" };
      if (e.mode !== "sync") return { ok: false, code: "BREAKER_ASYNC_EDGE_FORBIDDEN" };
      if (nodes.get(e.from)?.type === "queue" && nodes.get(e.to)?.type === "worker") return { ok: false, code: "BREAKER_QUEUE_WORKER_FORBIDDEN" };
      const edgeOps = new Set(e.operationIds);
      for (const op of b.scope.operationIds) {
        if (!edgeOps.has(op)) return { ok: false, code: "BREAKER_UNKNOWN_OPERATION" };
        const key = `${b.scope.edgeId}::${op}`;
        if (coveredEdgeOps.has(key)) return { ok: false, code: "BREAKER_OVERLAPPING_SCOPE" };
        coveredEdgeOps.add(key);
      }
      if (b.halfOpenSuccessesToClose > b.halfOpenMaxProbes) return { ok: false, code: "BREAKER_PROBE_BOUNDS" };
    }

    // M3c: Retry budgets
    const retryScopeKeys = new Set();
    for (const r of s.extensions.retryBudgets ?? []) {
      if (!claimId(r.id)) return { ok: false, code: "DUPLICATE_GLOBAL_ID" };
      if (r.scope.kind === "region" && !activeRegions.has(r.scope.region)) return { ok: false, code: "RETRY_INACTIVE_REGION" };
      const sk = r.scope.kind === "global" ? "global" : r.scope.kind === "region" ? `region:${r.scope.region}` : `op:${r.scope.operationId}`;
      if (retryScopeKeys.has(sk)) return { ok: false, code: "RETRY_DUPLICATE_SCOPE" };
      retryScopeKeys.add(sk);
      if (r.initialTokens > r.burstAllowance) return { ok: false, code: "RETRY_INITIAL_EXCEEDS_BURST" };
    }

    // M3d: Autoscaling controllers
    const scaledTargets = new Set();
    for (const a of s.extensions.autoscaleControllers ?? []) {
      if (!claimId(a.id)) return { ok: false, code: "DUPLICATE_GLOBAL_ID" };
      const t = nodes.get(a.targetNodeId);
      if (!t || !SCALABLE.has(t.type)) return { ok: false, code: "AUTOSCALE_TARGET_NOT_SCALABLE" };
      if (scaledTargets.has(a.targetNodeId)) return { ok: false, code: "AUTOSCALE_DUPLICATE_TARGET" };
      scaledTargets.add(a.targetNodeId);
      if (a.minReplicas > t.replicas || a.maxReplicas < t.replicas || a.minReplicas > a.maxReplicas) {
        return { ok: false, code: "AUTOSCALE_REPLICA_BOUNDS" };
      }
    }

    // M3e: DNS failover (validate cohort invariants whenever dnsFailover !== null)
    const dns = s.extensions.dnsFailover;
    if (dns) {
      for (const c of dns.cohorts) {
        if (!claimId(c.id)) return { ok: false, code: "DUPLICATE_GLOBAL_ID" };
        if (!activeRegions.has(c.region)) return { ok: false, code: "DNS_COHORT_INACTIVE_REGION" };
        if (c.initialCacheState === "cold" && c.initialRemainingTtlMs !== 0) return { ok: false, code: "DNS_COLD_CACHE_TTL" };
        if (c.initialRemainingTtlMs > dns.answerTtlMs) return { ok: false, code: "DNS_INITIAL_TTL_EXCEEDS_ANSWER" };
        if (c.ttlClampMinMs > c.ttlClampMaxMs) return { ok: false, code: "DNS_TTL_CLAMP_ORDER" };
      }
      for (const reg of s.regions) {
        const regCohorts = dns.cohorts.filter((c) => c.region === reg);
        if (regCohorts.length < 1 || regCohorts.length > 6) return { ok: false, code: "DNS_COHORT_PER_REGION_LIMIT" };
        if (regCohorts.reduce((acc, c) => acc + c.shareBps, 0) !== 10000) return { ok: false, code: "DNS_COHORT_SHARES_INVALID" };
      }
    }
  }
  return { ok: true, code: "OK" };
}

// Run V2 fixtures
const examples = JSON.parse(readText("docs/audit/region-lab-stage9-m2-contracts-v2-20261207/draft-v2-examples.json"));
const validResults = examples.valid.map((ex) => ({ id: ex.id, ...validateDraftV2(ex.scenario) }));
const invalidResults = examples.invalid.map((ex) => {
  const res = validateDraftV2(ex.scenario);
  return { id: ex.id, expected: ex.expectedReason, actual: res.code, rejectedAsExpected: !res.ok && res.code === ex.expectedReason };
});

// Direct replay of Codex's actual C01-C08 counterexample inputs from counterexamples.json
const codexProbeReplay = codexReview.probes.map((p) => {
  const withProfiles = structuredClone(p.input);
  if (!withProfiles.profiles) {
    withProfiles.profiles = [
      { id: "sf_region_app", version: 1, component: "app", origin: "reference" },
      { id: "sf_region_db", version: 1, component: "db", origin: "reference" },
    ];
    if (withProfiles.schemaVersion === 2 && withProfiles.graph.nodes.some((n) => n.type === "connection_pool")) {
      withProfiles.profiles.push({
        id: "sf_region_connection_pool", version: 1, component: "connection_pool", origin: "reference",
        properties: { maxConnections: 8, initialReadyConnections: 2, maxWaitingRequests: 100, acquireTimeoutMs: 500, connectionSetupTime: { kind: "constant", valueMs: 5 }, idleEvictionMs: null },
      });
      for (const n of withProfiles.graph.nodes) if (n.type === "connection_pool") delete n.poolProperties;
    }
  }
  const rawRes = validateDraftV2(p.input);
  const adaptedRes = validateDraftV2(withProfiles);
  return { id: p.id, rawRejected: !rawRes.ok, rawCode: rawRes.code, adaptedRejected: !adaptedRes.ok, adaptedCode: adaptedRes.code };
});

// 7. R2: Isolated reference state-machine check of §4.1 Pool Acquisition, Expiry, Zero-Queue & Drain
function simulatePoolReference({ maxConnections, initialReadyConnections, maxWaitingRequests, acquireTimeoutMs, setupMs, dbServiceMs, stopMs, arrivals }) {
  let seq = 0;
  const heap = [];
  const push = (time, priority, kind, run) => { heap.push({ time, priority, seq: seq++, kind, run }); };
  const pop = () => {
    heap.sort((a, b) => a.time - b.time || a.priority - b.priority || a.seq - b.seq);
    return heap.shift();
  };
  let ready = initialReadyConnections, inUse = 0, connecting = 0;
  let calls = 0, acquiredImmediate = 0, acquiredAfterWait = 0, acquireTimeouts = 0, queueRejections = 0, cancelledWhileWaiting = 0;
  let setupsStarted = 0, setupsCompleted = 0;
  const waiting = [];
  const outcomes = [];

  const grantTo = (t, ctx, isImmediate) => {
    inUse++;
    if (isImmediate) acquiredImmediate++; else acquiredAfterWait++;
    const lease = { released: false };
    const finishAt = t + dbServiceMs;
    push(finishAt, 1, "DB_COMPLETE", () => {
      if (lease.released) throw Error("DOUBLE_LEASE_RELEASE");
      lease.released = true;
      inUse--;
      if (!ctx.rootTimedOut) outcomes.push({ callId: ctx.callId, status: "OK", atMs: finishAt });
      while (waiting.length && waiting[0].resolved) waiting.shift();
      if (waiting.length) {
        const nextW = waiting.shift();
        nextW.resolved = true;
        grantTo(finishAt, nextW.ctx, false);
      } else {
        ready++;
      }
    });
  };

  for (const a of arrivals) {
    push(a.atMs, 3, "ARRIVAL", () => {
      calls++;
      const ctx = { callId: a.callId, deadline: a.atMs + a.deadlineMs, rootTimedOut: false, waiter: null };
      push(ctx.deadline, 0, "ROOT_DEADLINE", () => {
        if (outcomes.some((o) => o.callId === a.callId)) return;
        ctx.rootTimedOut = true;
        if (ctx.waiter && !ctx.waiter.resolved) {
          ctx.waiter.resolved = true;
          const idx = waiting.indexOf(ctx.waiter);
          if (idx >= 0) waiting.splice(idx, 1);
          cancelledWhileWaiting++;
        }
        outcomes.push({ callId: a.callId, status: "DEADLINE", atMs: ctx.deadline });
      });
      if (ready > 0) {
        ready--;
        grantTo(a.atMs, ctx, true);
        return;
      }
      // Waiter admission BEFORE setup (R2 fix)
      if (waiting.length >= maxWaitingRequests) {
        queueRejections++;
        outcomes.push({ callId: a.callId, status: "POOL_QUEUE_FULL", atMs: a.atMs });
        return;
      }
      const w = { callId: a.callId, ctx, arrivedMs: a.atMs, resolved: false };
      ctx.waiter = w;
      waiting.push(w);
      if (a.atMs + acquireTimeoutMs < ctx.deadline) {
        push(a.atMs + acquireTimeoutMs, 0, "POOL_ACQUIRE_TIMEOUT", () => {
          if (w.resolved) return;
          w.resolved = true;
          const idx = waiting.indexOf(w);
          if (idx >= 0) waiting.splice(idx, 1);
          acquireTimeouts++;
          outcomes.push({ callId: a.callId, status: "POOL_TIMEOUT", atMs: a.atMs + acquireTimeoutMs });
        });
      }
      if (inUse + connecting < maxConnections && connecting < waiting.length) {
        connecting++;
        setupsStarted++;
        push(a.atMs + setupMs, 1, "POOL_CONN_SETUP_COMPLETE", () => {
          connecting--;
          setupsCompleted++;
          while (waiting.length && waiting[0].resolved) waiting.shift();
          if (waiting.length) {
            const nextW = waiting.shift();
            nextW.resolved = true;
            grantTo(a.atMs + setupMs, nextW.ctx, false);
          } else {
            ready++;
          }
        });
      }
    });
  }

  while (heap.length) {
    const ev = pop();
    if (ev.time > stopMs) break;
    ev.run();
    if (ready + inUse + connecting > maxConnections) throw Error("POOL_CAP_EXCEEDED");
    if (ready + inUse + connecting !== initialReadyConnections + setupsStarted) throw Error("POOL_CONSERVATION_BROKEN");
  }
  const callConserved = calls === acquiredImmediate + acquiredAfterWait + acquireTimeouts + queueRejections + cancelledWhileWaiting + waiting.length;
  return { ready, inUse, connecting, waiting: waiting.length, calls, acquiredImmediate, acquiredAfterWait, acquireTimeouts, queueRejections, cancelledWhileWaiting, setupsStarted, setupsCompleted, callConserved, outcomes };
}

const r2Checks = (() => {
  const a = simulatePoolReference({ maxConnections: 1, initialReadyConnections: 0, maxWaitingRequests: 1, acquireTimeoutMs: 10, setupMs: 100, dbServiceMs: 5, stopMs: 2000, arrivals: [{ callId: 1, atMs: 0, deadlineMs: 1000 }] });
  const b = simulatePoolReference({ maxConnections: 1, initialReadyConnections: 0, maxWaitingRequests: 0, acquireTimeoutMs: 10, setupMs: 100, dbServiceMs: 5, stopMs: 2000, arrivals: [{ callId: 1, atMs: 0, deadlineMs: 1000 }] });
  const c = simulatePoolReference({ maxConnections: 1, initialReadyConnections: 1, maxWaitingRequests: 0, acquireTimeoutMs: 10, setupMs: 100, dbServiceMs: 5, stopMs: 2000, arrivals: [{ callId: 1, atMs: 0, deadlineMs: 1000 }] });
  const d = simulatePoolReference({ maxConnections: 1, initialReadyConnections: 0, maxWaitingRequests: 1, acquireTimeoutMs: 10, setupMs: 10, dbServiceMs: 5, stopMs: 2000, arrivals: [{ callId: 1, atMs: 0, deadlineMs: 1000 }] });
  const e = simulatePoolReference({ maxConnections: 1, initialReadyConnections: 0, maxWaitingRequests: 1, acquireTimeoutMs: 20, setupMs: 100, dbServiceMs: 5, stopMs: 2000, arrivals: [{ callId: 1, atMs: 0, deadlineMs: 10 }] });
  const f = simulatePoolReference({ maxConnections: 1, initialReadyConnections: 0, maxWaitingRequests: 1, acquireTimeoutMs: 10, setupMs: 500, dbServiceMs: 5, stopMs: 100, arrivals: [{ callId: 1, atMs: 0, deadlineMs: 50 }] });
  // Call 1 acquires immediate lease (DB takes 50ms) but root deadline fires at 10ms; Call 2 arrives at 20ms and must wait until 50ms when DB actually finishes!
  const g = simulatePoolReference({ maxConnections: 1, initialReadyConnections: 1, maxWaitingRequests: 1, acquireTimeoutMs: 100, setupMs: 5, dbServiceMs: 50, stopMs: 200, arrivals: [{ callId: 1, atMs: 0, deadlineMs: 10 }, { callId: 2, atMs: 20, deadlineMs: 200 }] });
  return {
    R2_A_setup_timeout_10ms_before_100ms: a.callConserved && a.acquireTimeouts === 1 && a.acquiredAfterWait === 0 && a.ready === 1 && a.outcomes[0]?.status === "POOL_TIMEOUT" && a.outcomes[0]?.atMs === 10,
    R2_B_zero_wait_queue_rejects_fast_no_setup: b.callConserved && b.queueRejections === 1 && b.setupsStarted === 0 && b.connecting === 0 && b.outcomes[0]?.status === "POOL_QUEUE_FULL",
    R2_C_zero_wait_queue_grants_when_ready: c.callConserved && c.acquiredImmediate === 1 && c.outcomes[0]?.status === "OK",
    R2_D_tie_at_10ms_priority0_beats_priority1: d.callConserved && d.acquireTimeouts === 1 && d.acquiredAfterWait === 0 && d.ready === 1,
    R2_E_root_deadline_cancels_waiter_no_double_fire: e.callConserved && e.cancelledWhileWaiting === 1 && e.acquireTimeouts === 0 && e.outcomes.length === 1 && e.outcomes[0]?.status === "DEADLINE",
    R2_F_drain_stop_honest_unfinished_setup: f.callConserved && f.waiting === 0 && f.connecting === 1 && f.setupsStarted === 1 && f.setupsCompleted === 0,
    R2_G_root_deadline_during_active_lease_holds_until_db_done: g.callConserved && g.acquiredImmediate === 1 && g.acquiredAfterWait === 1 && g.outcomes.length === 2 && g.outcomes[0]?.status === "DEADLINE" && g.outcomes[0]?.atMs === 10 && g.outcomes[1]?.status === "OK" && g.outcomes[1]?.atMs === 100,
  };
})();

// 8. R3: Constructive Maximum-Configuration Aggregate Result-Byte Proof (<= 384 KiB ext, <= 2 MiB total)
const MAX_ID = "a".repeat(64);
const buildWorstCaseExtSide = () => ({
  connectionPools: Array.from({ length: 4 }, (_, i) => ({
    poolId: `${MAX_ID.slice(0, 62)}_${i}`, targetDbNodeId: MAX_ID,
    calls: 999999, acquiredImmediate: 500000, acquiredAfterWait: 400000, acquireTimeouts: 50000,
    queueRejections: 40000, cancelledWhileWaiting: 9999, setupsStarted: 512, setupsCompleted: 512, evictions: 500,
    peakInUse: 512, peakConnecting: 512, peakWaiting: 5000, occupancyRatio: 0.999999,
    acquireWaitMs: { meanMs: 1234.567, p50Ms: 1234.567, p95Ms: 59999.999, p99Ms: 59999.999, maxMs: 60000 },
    leaseDurationMs: { meanMs: 1234.567, p95Ms: 59999.999 },
    endState: { ready: 512, inUse: 512, connecting: 512, waiting: 5000 },
    postDrainState: { ready: 512, inUse: 0, connecting: 0, waiting: 0, unfinishedLeasesAtStop: 0, unfinishedSetupsAtStop: 0 },
  })),
  circuitBreakers: Array.from({ length: 16 }, (_, i) => ({
    breakerId: `${MAX_ID.slice(0, 61)}_${i}`, edgeId: MAX_ID,
    admittedCalls: 999999, rejectedOpenCalls: 999999, probesAdmitted: 99999, probesSucceeded: 50000, probesFailed: 49999,
    staleEpochCompletions: 99999, transitionsToOpen: 7560, transitionsToHalfOpen: 7560, transitionsToClosed: 7560,
    timeOpenMs: 3780000, timeHalfOpenMs: 3780000, timelineTruncated: true, droppedTimelineEntries: 7528,
    stateTimeline: Array.from({ length: 32 }, (_, j) => [3780000 - j, j % 3]),
  })),
  retryBudgets: Array.from({ length: 8 }, (_, i) => ({
    budgetId: `${MAX_ID.slice(0, 62)}_${i}`, scopeKind: "operation", scopeTarget: MAX_ID,
    firstAttempts: 999999, retriesRequested: 999999, retriesGranted: 999999,
    retriesSuppressedByBudget: 999999, retriesSuppressedByDeadline: 999999, retriesSuppressedByPolicy: 999999,
    amplificationRatio: 2.999999, minTokensObserved: 0.000123, endTokens: 10000.0,
  })),
  autoscaleControllers: Array.from({ length: 8 }, (_, i) => ({
    controllerId: `${MAX_ID.slice(0, 62)}_${i}`, targetNodeId: MAX_ID,
    evaluations: 3720, scaleUpDecisions: 1860, scaleDownDecisions: 1860, replicasStarted: 99999,
    replicasReady: 99999, replicasDrainedClean: 99999, replicasForceTerminated: 99999, callsAbortedOnForceDrain: 99999,
    minReadyReplicas: 1, maxReadyReplicas: 200, endReplicas: { desired: 200, ready: 200, starting: 50, draining: 50 },
    timelineTruncated: true, droppedTimelineEntries: 3688,
    timeline: Array.from({ length: 32 }, (_, j) => [3720000 - j, 200, 200, 50, 50]),
  })),
  dnsFailover: {
    totalResolutions: 999999, cacheHits: 900000, cacheMisses: 99999, coalescedWaiters: 99999,
    lookupDeadlineExpiries: 9999, requestsSentToStaleAnswer: 99999, authoritativeAnswerChanges: 999,
    perCohort: Array.from({ length: 18 }, (_, i) => ({
      cohortId: `${MAX_ID.slice(0, 61)}_${i}`, region: "ap-south",
      hits: 999999, misses: 99999, staleRequests: 99999, answerChanges: 999, avgLookupMs: 9999.999,
    })),
    timelineTruncated: true, droppedTimelineEntries: 935,
    timeline: Array.from({ length: 64 }, (_, j) => [3780000 - j, j % 18, 35, j % 4]),
  },
});

function enforceResultByteGate(baseBytes, extRepetitions) {
  const MAX_AGG = 2 * 1024 * 1024;
  const MAX_EXT = 384 * 1024;
  const extBytes = Buffer.byteLength(JSON.stringify(extRepetitions));
  if (extBytes > MAX_EXT) return { ok: false, code: "EXT_BUDGET_EXCEEDED", extBytes, totalBytes: baseBytes + extBytes };
  if (baseBytes + extBytes <= MAX_AGG) return { ok: true, code: "OK", timelinesDropped: false, extBytes, totalBytes: baseBytes + extBytes };
  // Pass 2: drop only display timelines, preserve 100% of numerical counters
  const stripped = structuredClone(extRepetitions);
  for (const rep of stripped) {
    for (const side of [rep.baseline, rep.outage]) {
      for (const b of side.circuitBreakers) { b.stateTimeline = []; b.timelineTruncated = true; b.timelineOmittedForBudget = true; }
      for (const a of side.autoscaleControllers) { a.timeline = []; a.timelineTruncated = true; a.timelineOmittedForBudget = true; }
      if (side.dnsFailover) { side.dnsFailover.timeline = []; side.dnsFailover.timelineTruncated = true; side.dnsFailover.timelineOmittedForBudget = true; }
    }
  }
  const strippedBytes = Buffer.byteLength(JSON.stringify(stripped));
  if (baseBytes + strippedBytes <= MAX_AGG) return { ok: true, code: "OK_TIMELINES_OMITTED", timelinesDropped: true, extBytes: strippedBytes, totalBytes: baseBytes + strippedBytes };
  return { ok: false, code: "BUDGET_EXCEEDED", timelinesDropped: true, extBytes: strippedBytes, totalBytes: baseBytes + strippedBytes };
}

const worstCase10Sides = Array.from({ length: 5 }, () => ({ baseline: buildWorstCaseExtSide(), outage: buildWorstCaseExtSide() }));
const worstCaseExtBytes = Buffer.byteLength(JSON.stringify(worstCase10Sides));
const pass2Probe = enforceResultByteGate(1760 * 1024, worstCase10Sides);
const worstCaseCountersOnlyBytes = pass2Probe.extBytes;
const r3Checks = {
  worstCaseExtBytes,
  worstCaseCountersOnlyBytes,
  extAllowanceBytes: 384 * 1024,
  hardAggregateBytes: 2 * 1024 * 1024,
  R3_A_worst_case_10_sides_under_384kib: worstCaseExtBytes <= 384 * 1024,
  R3_B_base_1500kib_plus_max_ext_ok: enforceResultByteGate(1500 * 1024, worstCase10Sides).code === "OK",
  R3_C_two_pass_drops_only_timelines_and_passes: pass2Probe.code === "OK_TIMELINES_OMITTED" && worstCaseCountersOnlyBytes <= 256 * 1024,
  R3_D_fail_closed_budget_exceeded: enforceResultByteGate(1960 * 1024, worstCase10Sides).code === "BUDGET_EXCEEDED",
};

// 9. R4: Transition-Derived Admission Formula Regressions (with real DAG poolVisits DP)
function computeMaxPoolVisits(nodes, edges, entryIds) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const memo = new Map();
  const visits = (id) => {
    if (memo.has(id)) return memo.get(id);
    const n = nodeMap.get(id);
    let v = (n.type === "connection_pool" ? 1 : 0) + edges.filter((e) => e.from === id).reduce((sum, e) => sum + visits(e.to), 0);
    if (n.type === "queue") v *= n.maxDeliveryAttempts ?? 1;
    memo.set(id, v);
    return v;
  };
  return Math.max(0, ...entryIds.map(visits));
}
function estimateEventsV2({ warmupSeconds, durationSeconds, drainSeconds, roots, maxAttempts, maxEntryVisitsV1, maxPoolVisitsPerAttempt, pools, breakers, autoscalers, dns, opsCount, repetitions, paired }) {
  const end = (warmupSeconds + durationSeconds) * 1000;
  const stop = end + drainSeconds * 1000;
  const totalPoolCalls = roots * maxAttempts * maxPoolVisitsPerAttempt;
  let poolEvents = 0;
  if (pools.length > 0) {
    poolEvents += totalPoolCalls;
    for (const p of pools) {
      if (p.idleEvictionMs === null) {
        poolEvents += Math.min(totalPoolCalls, p.maxConnections - p.initialReadyConnections);
      } else {
        const cycles = Math.ceil(end / p.idleEvictionMs);
        poolEvents += Math.min(totalPoolCalls, p.maxConnections * (1 + cycles)) + Math.min(totalPoolCalls, p.maxConnections * cycles);
      }
    }
  }
  const breakerEvents = breakers.filter((b) => b.enabled).reduce((s, b) => s + Math.ceil(stop / b.openDurationMs), 0);
  const autoscaleEvents = autoscalers.filter((a) => a.enabled).reduce((s, a) => {
    const evalTicks = end > 0 ? Math.floor((end - 1) / a.evaluationIntervalMs) : 0;
    const upTicks = Math.min(evalTicks, 1 + Math.floor(end / Math.max(a.evaluationIntervalMs, a.scaleUpStabilizationMs)));
    const downTicks = Math.min(evalTicks, 1 + Math.floor(end / Math.max(a.evaluationIntervalMs, a.scaleDownStabilizationMs)));
    return s + evalTicks + upTicks * a.scaleUpStepMax + downTicks * a.scaleDownStepMax;
  }, 0);
  const dnsEvents = dns && dns.enabled
    ? Math.ceil(end / dns.authoritativeHealthCheckMs) + dns.cohorts.reduce((s, c) => {
        const effTtl = Math.min(c.ttlClampMaxMs, Math.max(c.ttlClampMinMs, dns.answerTtlMs));
        return s + opsCount * (1 + Math.ceil(end / effTtl));
      }, 0)
    : 0;
  const v1Single = 100 + roots * (5 + 12 * maxAttempts * maxEntryVisitsV1);
  const v2ExtraPerSide = poolEvents + breakerEvents + autoscaleEvents + dnsEvents;
  const sideCount = repetitions * (paired ? 2 : 1);
  const total = (v1Single + v2ExtraPerSide) * sideCount;
  return { end, stop, v1Single, v2ExtraPerSide, sideCount, total, admitted: total <= 2_000_000 };
}

const r4Checks = (() => {
  const disabled = estimateEventsV2({ warmupSeconds: 10, durationSeconds: 60, drainSeconds: 10, roots: 1000, maxAttempts: 2, maxEntryVisitsV1: 3, maxPoolVisitsPerAttempt: 0, pools: [], breakers: [], autoscalers: [], dns: null, opsCount: 2, repetitions: 3, paired: true });
  const maxHorizon = estimateEventsV2({ warmupSeconds: 120, durationSeconds: 3600, drainSeconds: 60, roots: 500, maxAttempts: 1, maxEntryVisitsV1: 2, maxPoolVisitsPerAttempt: 0, pools: [], breakers: [{ enabled: true, openDurationMs: 500 }], autoscalers: [], dns: null, opsCount: 1, repetitions: 1, paired: false });
  const multiPoolEvict = estimateEventsV2({ warmupSeconds: 0, durationSeconds: 60, drainSeconds: 10, roots: 200, maxAttempts: 2, maxEntryVisitsV1: 4, maxPoolVisitsPerAttempt: 2, pools: [{ maxConnections: 8, initialReadyConnections: 2, idleEvictionMs: 10000 }], breakers: [], autoscalers: [], dns: null, opsCount: 1, repetitions: 1, paired: false });
  const realisticAll5 = estimateEventsV2({
    warmupSeconds: 10, durationSeconds: 120, drainSeconds: 15, roots: 2500, maxAttempts: 2, maxEntryVisitsV1: 4, maxPoolVisitsPerAttempt: 1,
    pools: [{ maxConnections: 16, initialReadyConnections: 4, idleEvictionMs: 30000 }],
    breakers: [{ enabled: true, openDurationMs: 10000 }],
    autoscalers: [{ enabled: true, evaluationIntervalMs: 5000, scaleUpStabilizationMs: 15000, scaleDownStabilizationMs: 60000, scaleUpStepMax: 2, scaleDownStepMax: 1 }],
    dns: { enabled: true, authoritativeHealthCheckMs: 5000, answerTtlMs: 30000, cohorts: [{ ttlClampMinMs: 30000, ttlClampMaxMs: 30000 }, { ttlClampMinMs: 30000, ttlClampMaxMs: 30000 }] },
    opsCount: 2, repetitions: 2, paired: true,
  });
  const adversarialMax = estimateEventsV2({
    warmupSeconds: 120, durationSeconds: 3600, drainSeconds: 60, roots: 1000, maxAttempts: 3, maxEntryVisitsV1: 4, maxPoolVisitsPerAttempt: 2,
    pools: Array.from({ length: 4 }, () => ({ maxConnections: 512, initialReadyConnections: 0, idleEvictionMs: 1000 })),
    breakers: Array.from({ length: 16 }, () => ({ enabled: true, openDurationMs: 500 })),
    autoscalers: Array.from({ length: 8 }, () => ({ enabled: true, evaluationIntervalMs: 1000, scaleUpStabilizationMs: 0, scaleDownStabilizationMs: 0, scaleUpStepMax: 50, scaleDownStepMax: 50 })),
    dns: { enabled: true, authoritativeHealthCheckMs: 500, answerTtlMs: 1000, cohorts: Array.from({ length: 18 }, () => ({ ttlClampMinMs: 1000, ttlClampMaxMs: 1000 })) },
    opsCount: 8, repetitions: 5, paired: true,
  });
  const dagVisits = computeMaxPoolVisits(
    [{ id: "app", type: "app" }, { id: "p1", type: "connection_pool" }, { id: "p2", type: "connection_pool" }, { id: "q", type: "queue", maxDeliveryAttempts: 3 }, { id: "w", type: "worker" }, { id: "db", type: "db" }],
    [{ from: "app", to: "p1" }, { from: "app", to: "q" }, { from: "q", to: "w" }, { from: "w", to: "p2" }, { from: "p1", to: "db" }, { from: "p2", to: "db" }],
    ["app"],
  );
  return {
    R4_A_v2_disabled_exact_v1_parity: disabled.v2ExtraPerSide === 0 && disabled.total === disabled.v1Single * 6,
    R4_B_exact_3780s_horizon_and_breaker_stop: maxHorizon.end === 3_720_000 && maxHorizon.stop === 3_780_000 && maxHorizon.v2ExtraPerSide === Math.ceil(3_780_000 / 500),
    R4_C_multi_pool_and_eviction_reconnect_counted: multiPoolEvict.v2ExtraPerSide === 800 + Math.min(800, 8 * 7) + Math.min(800, 8 * 6) && dagVisits === 4,
    R4_D_realistic_all_five_admitted: realisticAll5.admitted && realisticAll5.sideCount === 4,
    R4_E_adversarial_max_expansion_rejected_fail_closed: !adversarialMax.admitted && adversarialMax.total > 2_000_000 && adversarialMax.sideCount === 10,
  };
})();

// 10. R5: Overlapping Retry-Budget Jitter Precedence & Consistent RETRY_TOKEN_EPS Regressions
const RETRY_TOKEN_EPS = 1e-12;
const SCOPE_RANK = { global: 1, region: 2, operation: 3 };
function evaluateRetryDecision({ budgets, originRegion, operationId, baseBackoffMs, uniformDraw, nowMs, deadlineMs }) {
  const matching = budgets.filter((b) =>
    b.enabled && (
      b.scope.kind === "global" ||
      (b.scope.kind === "region" && b.scope.region === originRegion) ||
      (b.scope.kind === "operation" && b.scope.operationId === operationId)
    ),
  );
  if (!matching.length) return { granted: true, delayMs: baseBackoffMs, ownerId: null, reason: "NO_BUDGET" };
  // Unique highest-specificity owner: operation (3) > region (2) > global (1)
  const owner = matching.reduce((best, cur) => (SCOPE_RANK[cur.scope.kind] > SCOPE_RANK[best.scope.kind] ? cur : best), matching[0]);
  const delayMs = owner.jitterStrategy === "none"
    ? baseBackoffMs
    : owner.jitterStrategy === "equal"
      ? baseBackoffMs / 2 + uniformDraw * (baseBackoffMs / 2)
      : uniformDraw * baseBackoffMs;
  if (nowMs + delayMs >= deadlineMs) return { granted: false, delayMs, ownerId: owner.id, reason: "SUPPRESSED_BY_DEADLINE" };
  if (!matching.every((b) => b.tokens >= 1 - RETRY_TOKEN_EPS)) {
    return { granted: false, delayMs, ownerId: owner.id, reason: "SUPPRESSED_BY_BUDGET" };
  }
  for (const b of matching) b.tokens = Math.max(0, b.tokens - 1);
  return { granted: true, delayMs, ownerId: owner.id, reason: "GRANTED" };
}

const r5Checks = (() => {
  const b1 = [
    { id: "rb_global", enabled: true, scope: { kind: "global" }, jitterStrategy: "none", tokens: 5 },
    { id: "rb_op", enabled: true, scope: { kind: "operation", operationId: "read_op" }, jitterStrategy: "full", tokens: 5 },
  ];
  const res1 = evaluateRetryDecision({ budgets: b1, originRegion: "us-east", operationId: "read_op", baseBackoffMs: 100, uniformDraw: 0.5, nowMs: 100, deadlineMs: 500 });

  const b2 = [
    { id: "rb_global", enabled: true, scope: { kind: "global" }, jitterStrategy: "none", tokens: 5 },
    { id: "rb_reg", enabled: true, scope: { kind: "region", region: "us-east" }, jitterStrategy: "equal", tokens: 5 },
  ];
  const res2 = evaluateRetryDecision({ budgets: b2, originRegion: "us-east", operationId: "read_op", baseBackoffMs: 100, uniformDraw: 0.5, nowMs: 100, deadlineMs: 500 });

  const b3 = [
    { id: "rb_global", enabled: true, scope: { kind: "global" }, jitterStrategy: "none", tokens: 0.5 },
    { id: "rb_op", enabled: true, scope: { kind: "operation", operationId: "read_op" }, jitterStrategy: "full", tokens: 5 },
  ];
  const res3 = evaluateRetryDecision({ budgets: b3, originRegion: "us-east", operationId: "read_op", baseBackoffMs: 100, uniformDraw: 0.5, nowMs: 100, deadlineMs: 500 });

  // IEEE-754 accumulation test: 10 * 0.1 === 0.9999999999999999
  let acc10 = 0; for (let i = 0; i < 10; i++) acc10 += 0.1;
  let acc9 = 0; for (let i = 0; i < 9; i++) acc9 += 0.1;
  const b4a = [{ id: "rb_eps10", enabled: true, scope: { kind: "global" }, jitterStrategy: "none", tokens: acc10 }];
  const b4b = [{ id: "rb_eps9", enabled: true, scope: { kind: "global" }, jitterStrategy: "none", tokens: acc9 }];
  const res4a = evaluateRetryDecision({ budgets: b4a, originRegion: "us-east", operationId: "read_op", baseBackoffMs: 100, uniformDraw: 0.5, nowMs: 100, deadlineMs: 500 });
  const res4b = evaluateRetryDecision({ budgets: b4b, originRegion: "us-east", operationId: "read_op", baseBackoffMs: 100, uniformDraw: 0.5, nowMs: 100, deadlineMs: 500 });

  const b5 = [{ id: "rb_dl", enabled: true, scope: { kind: "global" }, jitterStrategy: "none", tokens: 5 }];
  const res5 = evaluateRetryDecision({ budgets: b5, originRegion: "us-east", operationId: "read_op", baseBackoffMs: 100, uniformDraw: 0.5, nowMs: 450, deadlineMs: 500 });

  return {
    R5_A_codex_overlap_op_full_wins_50ms: res1.granted && res1.ownerId === "rb_op" && res1.delayMs === 50 && b1[0].tokens === 4 && b1[1].tokens === 4,
    R5_B_region_equal_beats_global_none_75ms: res2.granted && res2.ownerId === "rb_reg" && res2.delayMs === 75,
    R5_C_atomic_all_or_nothing_zero_partial_deduction: !res3.granted && res3.reason === "SUPPRESSED_BY_BUDGET" && b3[0].tokens === 0.5 && b3[1].tokens === 5,
    R5_D_consistent_epsilon_10x01_grants_9x01_denies: res4a.granted && b4a[0].tokens === 0 && !res4b.granted && res4b.reason === "SUPPRESSED_BY_BUDGET",
    R5_E_deadline_checked_before_token_spend: !res5.granted && res5.reason === "SUPPRESSED_BY_DEADLINE" && b5[0].tokens === 5,
  };
})();

const allPass =
  pinMismatches.length === 0 &&
  Object.values(codexPlanningExact).every(Boolean) &&
  Object.values(reviewedV1Exact).every(Boolean) &&
  nonDocModified.length === 0 &&
  Object.values(structuralChecks).every(Boolean) &&
  validResults.every((r) => r.ok) &&
  invalidResults.every((r) => r.rejectedAsExpected) &&
  codexProbeReplay.every((r) => r.rawRejected && r.adaptedRejected) &&
  Object.values(r2Checks).every(Boolean) &&
  r3Checks.R3_A_worst_case_10_sides_under_384kib &&
  r3Checks.R3_B_base_1500kib_plus_max_ext_ok &&
  r3Checks.R3_C_two_pass_drops_only_timelines_and_passes &&
  r3Checks.R3_D_fail_closed_budget_exceeded &&
  Object.values(r4Checks).every(Boolean) &&
  Object.values(r5Checks).every(Boolean);

const report = {
  format: "stressforge-stage9-m2-contract-consistency-review-v2",
  date: "2026-12-07",
  baselineHead: "c82ce35fef6153cf2d3cdaf29ca5652362541718",
  checkScope: "Solo source-only V2 contract consistency, strict version-discriminated draft validation, Codex C01-C09 counterexample replay, and isolated reference-model checks for R2-R5 ONLY. Zero application runtime, Jest, Playwright, native, SQL, or physical tests executed.",
  applicationRuntimeTestsRun: 0,
  originalAuditPinsChecked: Object.keys(inv).length,
  originalAuditPinMismatches: pinMismatches,
  codexStage9V2PlanningFilesExact: codexPlanningExact,
  reviewedV1ArtifactsExact: reviewedV1Exact,
  nonDocTrackedModifications: nonDocModified,
  contractV2DocSha256: sha("docs/REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md"),
  examplesV2FixtureSha256: sha("docs/audit/region-lab-stage9-m2-contracts-v2-20261207/draft-v2-examples.json"),
  checkerV2Sha256: sha("docs/audit/region-lab-stage9-m2-contracts-v2-20261207/verify-m2-contracts-v2.mjs"),
  structuralChecks,
  r1DraftSchemaAndSemanticChecks: {
    validPassed: validResults.filter((r) => r.ok).length,
    validTotal: validResults.length,
    invalidRejectedExactly: invalidResults.filter((r) => r.rejectedAsExpected).length,
    invalidTotal: invalidResults.length,
    codexProbesC01ToC08Rejected: codexProbeReplay.filter((r) => r.rawRejected && r.adaptedRejected).length,
    codexProbesTotal: codexProbeReplay.length,
    validResults,
    invalidResults,
    codexProbeReplay,
  },
  r2PoolReferenceModelChecks: r2Checks,
  r3AggregateResultByteChecks: r3Checks,
  r4AdmissionFormulaChecks: r4Checks,
  r5RetryPrecedenceAndEpsChecks: r5Checks,
  stage8Status: "COMPLETE_CONTROLLED_FIXTURES_ONLY",
  stage9Status: "INCOMPLETE",
  stage9M2Status: "PARTIAL_CONTRACTS_V2_PENDING_NARROW_REREVIEW",
  overallConsistent: allPass,
};

const outPath = "docs/audit/region-lab-stage9-m2-contracts-v2-20261207/consistency-review-v2.json";
fs.writeFileSync(path.join(repoRoot, outPath), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify({
  overallConsistent: report.overallConsistent,
  originalAuditPinsUnchanged: `${Object.keys(inv).length - pinMismatches.length}/${Object.keys(inv).length}`,
  codexPlanningExact,
  reviewedV1ExactCount: `${Object.values(reviewedV1Exact).filter(Boolean).length}/${Object.keys(reviewedV1Exact).length}`,
  nonDocModifiedCount: nonDocModified.length,
  structuralPassed: `${Object.values(structuralChecks).filter(Boolean).length}/${Object.keys(structuralChecks).length}`,
  validFixtures: `${report.r1DraftSchemaAndSemanticChecks.validPassed}/${report.r1DraftSchemaAndSemanticChecks.validTotal}`,
  invalidFixtures: `${report.r1DraftSchemaAndSemanticChecks.invalidRejectedExactly}/${report.r1DraftSchemaAndSemanticChecks.invalidTotal}`,
  codexC01ToC08Rejected: `${report.r1DraftSchemaAndSemanticChecks.codexProbesC01ToC08Rejected}/${report.r1DraftSchemaAndSemanticChecks.codexProbesTotal}`,
  r2Passed: `${Object.values(r2Checks).filter(Boolean).length}/${Object.keys(r2Checks).length}`,
  r3WorstCaseExtBytes: worstCaseExtBytes,
  r3WorstCaseCountersOnlyBytes: worstCaseCountersOnlyBytes,
  r3Passed: [r3Checks.R3_A_worst_case_10_sides_under_384kib, r3Checks.R3_B_base_1500kib_plus_max_ext_ok, r3Checks.R3_C_two_pass_drops_only_timelines_and_passes, r3Checks.R3_D_fail_closed_budget_exceeded].filter(Boolean).length + "/4",
  r4Passed: `${Object.values(r4Checks).filter(Boolean).length}/${Object.keys(r4Checks).length}`,
  r5Passed: `${Object.values(r5Checks).filter(Boolean).length}/${Object.keys(r5Checks).length}`,
  contractV2DocSha256: report.contractV2DocSha256,
  examplesV2FixtureSha256: report.examplesV2FixtureSha256,
  checkerV2Sha256: report.checkerV2Sha256,
  reviewV2Sha256: sha(outPath),
}, null, 2));
if (!allPass) process.exit(1);

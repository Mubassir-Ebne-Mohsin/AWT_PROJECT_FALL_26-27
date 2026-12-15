#!/usr/bin/env node
/** Isolated, non-production structural consistency & draft-schema checker for S9-M2 contracts.
 *  Zero runtime application imports or modifications. */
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

// 2. Verify Codex's uncommitted Stage 9 V2 planning documents remain byte-identical
const scopeV2 = JSON.parse(readText("docs/audit/region-lab-stage9-20261207/scope-revision-v2.json"));
const codexFilesExact = {
  previousScope: sha(scopeV2.previousScope.file) === scopeV2.previousScope.sha256,
  currentScope: sha(scopeV2.currentScope.file) === scopeV2.currentScope.sha256,
  extensionPlan: sha(scopeV2.extensionPlan.file) === scopeV2.extensionPlan.sha256,
};

// 3. Verify zero production/runtime files were modified in git diff
const modifiedTracked = execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" })
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);
const nonDocModified = modifiedTracked.filter((f) => !f.startsWith("docs/"));

// 4. Structural source-to-contract consistency checks (12 checks)
const contractDoc = readText("docs/REGION-LAB-STAGE9-M2-CONTRACTS-2026-12-07.md");
const compSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/component-input.ts");
const scenSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/regional-scenario.ts");
const engSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/engine.ts");
const polSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-policy.ts");
const rndSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/random.ts");
const dtoSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/region-result.dto.ts");

const structuralChecks = {
  node_ceiling_36_aligned: compSrc.includes("max(36)") && scenSrc.includes("max(36)") && contractDoc.includes("36`-node"),
  edge_ceiling_120_aligned: compSrc.includes(".max(120)") && scenSrc.includes(".max(120)") && contractDoc.includes("`<= 120` edges"),
  warmup_server_120_aligned: scenSrc.includes("warmupSeconds: int(0, 120)") && contractDoc.includes("server cap `120`"),
  input_bytes_90kib_aligned: polSrc.includes("maxInputBytes: 90 * 1024") && contractDoc.includes("`<= 90 KiB`"),
  max_events_2m_aligned: engSrc.includes("maxEvents: 2_000_000") && contractDoc.includes("`2,000,000` events"),
  max_result_2mib_aligned: engSrc.includes("maxResultBytes: 2 * 1024 * 1024") && contractDoc.includes("`2 MiB`"),
  stateless_sha256_rng_aligned: rndSrc.includes('createHash("sha256")') && contractDoc.includes("stateless SHA-256 keyed"),
  v1_wire_versions_anchored: dtoSrc.includes('"native-v1", "region-lab-result-v2"') && contractDoc.includes("region-lab-result-v3"),
  all_five_extensions_specified: ["### 4.1 M3a", "### 4.2 M3b", "### 4.3 M3c", "### 4.4 M3d", "### 4.5 M3e"].every((h) => contractDoc.includes(h)),
  unresolved_decisions_explicit: ["UD-01", "UD-02", "UD-03", "UD-04", "UD-05", "UD-06", "UD-07"].every((id) => contractDoc.includes(id)),
  acceptance_matrix_present: ["AT-M2-01", "AT-M3a-01", "AT-M3b-01", "AT-M3c-01", "AT-M3d-01", "AT-M3e-01", "AT-M4-02"].every((id) => contractDoc.includes(id)),
  stage8_complete_stage9_incomplete: contractDoc.includes("Stage 8 remains **COMPLETE**") && contractDoc.includes("Stage 9 remains INCOMPLETE"),
};

// 5. Isolated non-production Zod draft checker for the 14 JSON examples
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
const poolProps = z.strictObject({
  maxConnections: int(1, 512),
  initialReadyConnections: int(0, 512),
  maxWaitingRequests: int(0, 5000),
  acquireTimeoutMs: int(1, 60000),
  connectionSetupTime: demand,
  idleEvictionMs: int(1000, 600000).nullable(),
});
const baseGeom = { id, label: z.string().trim().min(1).max(80), x: num(-100000, 100000), y: num(-100000, 100000), region };
const nodeSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...baseGeom, type: z.literal("client") }),
  z.strictObject({ ...baseGeom, type: z.enum(["cdn", "lb", "gateway", "app", "worker", "cache", "db", "queue", "storage", "external"]), profileId: id, profileVersion: int(1, 1000000), replicas: int(1, 200) }),
  z.strictObject({ ...baseGeom, type: z.literal("replica"), primaryNodeId: id, profileId: id, profileVersion: int(1, 1000000), replicas: z.literal(1) }),
  z.strictObject({ ...baseGeom, type: z.literal("connection_pool"), targetDbNodeId: id, profileId: id, profileVersion: int(1, 1000000), replicas: z.literal(1), poolProperties: poolProps }),
]);
const edgeSchema = z.strictObject({
  id, from: id, to: id, operationIds: z.array(id).min(1).max(8),
  mode: z.enum(["sync", "async"]), dispatch: z.enum(["all", "weighted_one"]), weight: int(1, 10000),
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
  startupReadinessMs: demand, drainGraceMs: int(0, 60000),
});
const dnsCohortSchema = z.strictObject({
  id, region, shareBps: int(1, 10000), initialCacheState: z.enum(["warm", "cold"]),
  initialRemainingTtlMs: int(0, 300000), ttlClampMinMs: int(1000, 300000), ttlClampMaxMs: int(1000, 300000),
  respectsApplicationFallback: z.boolean(),
});
const dnsSchema = z.strictObject({
  enabled: z.boolean(), dnsAvailable: z.literal(true),
  authoritativeHealthCheckMs: int(500, 60000), unhealthyThreshold: int(1, 10), healthyThreshold: int(1, 10),
  answerTtlMs: int(1000, 300000), lookupDelay: demand, cohorts: z.array(dnsCohortSchema).min(1).max(18),
});
const draftSliceSchema = z.strictObject({
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  engineContract: z.enum(["region-lab-event-v1-draft", "region-lab-event-v2-draft"]),
  regions: z.array(region).min(1).max(3),
  editorLayout: z.strictObject({
    version: z.literal(1),
    regionFrames: z.strictObject({
      "us-east": z.strictObject({ x: num(-100000, 100000), y: num(-100000, 100000), width: num(240, 20000), height: num(240, 20000) }).optional(),
      "eu-west": z.strictObject({ x: num(-100000, 100000), y: num(-100000, 100000), width: num(240, 20000), height: num(240, 20000) }).optional(),
      "ap-south": z.strictObject({ x: num(-100000, 100000), y: num(-100000, 100000), width: num(240, 20000), height: num(240, 20000) }).optional(),
    }).optional(),
    collapsedPanels: z.array(z.enum(["palette", "inspector"])).optional(),
  }).optional(),
  graph: z.strictObject({ nodes: z.array(nodeSchema).min(2).max(36), edges: z.array(edgeSchema).max(120) }),
  extensions: z.strictObject({
    circuitBreakers: z.array(breakerSchema).max(16).optional(),
    retryBudgets: z.array(retryBudgetSchema).max(8).optional(),
    autoscaleControllers: z.array(autoscaleSchema).max(8).optional(),
    dnsFailover: dnsSchema.nullable().optional(),
  }).optional(),
});

const SCALABLE = new Set(["cdn", "lb", "gateway", "app", "cache", "worker"]);
function validateDraftExample(raw) {
  const parsed = draftSliceSchema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.code + ":" + i.path.join(".") + ":" + i.message).join("; ");
    if (parsed.error.issues.some((i) => i.path.includes("countedFailures"))) return { ok: false, code: "BREAKER_SELF_COUNT_FORBIDDEN", detail: msg };
    if (msg.includes("unrecognized_keys")) return { ok: false, code: "UNKNOWN_PROPERTY_REJECTED", detail: msg };
    return { ok: false, code: "SCHEMA_ERROR", detail: msg };
  }
  const s = parsed.data;
  const nodes = new Map(s.graph.nodes.map((n) => [n.id, n]));
  const edges = new Map(s.graph.edges.map((e) => [e.id, e]));
  for (const e of s.graph.edges) {
    const f = nodes.get(e.from), t = nodes.get(e.to);
    if (!f || !t || f.type === "client" || t.type === "client") return { ok: false, code: "CLIENT_EDGE_FORBIDDEN" };
  }
  for (const n of s.graph.nodes) {
    if (n.type === "connection_pool") {
      if (nodes.get(n.targetDbNodeId)?.type !== "db") return { ok: false, code: "POOL_TARGET_MUST_BE_DB" };
      if (n.poolProperties.initialReadyConnections > n.poolProperties.maxConnections) return { ok: false, code: "POOL_INITIAL_EXCEEDS_MAX" };
      const out = s.graph.edges.filter((e) => e.from === n.id);
      if (out.length !== 1 || out[0].to !== n.targetDbNodeId) return { ok: false, code: "POOL_SINGLE_DB_EDGE_REQUIRED" };
    }
  }
  for (const b of s.extensions?.circuitBreakers ?? []) {
    if (!edges.has(b.scope.edgeId)) return { ok: false, code: "BREAKER_UNKNOWN_EDGE" };
    if (b.halfOpenSuccessesToClose > b.halfOpenMaxProbes) return { ok: false, code: "BREAKER_PROBE_BOUNDS" };
  }
  for (const r of s.extensions?.retryBudgets ?? []) {
    if (r.initialTokens > r.burstAllowance) return { ok: false, code: "RETRY_INITIAL_EXCEEDS_BURST" };
  }
  for (const a of s.extensions?.autoscaleControllers ?? []) {
    const t = nodes.get(a.targetNodeId);
    if (!t || !SCALABLE.has(t.type)) return { ok: false, code: "AUTOSCALE_TARGET_NOT_SCALABLE" };
    if (a.minReplicas > t.replicas || a.maxReplicas < t.replicas) return { ok: false, code: "AUTOSCALE_REPLICA_BOUNDS" };
  }
  const dns = s.extensions?.dnsFailover;
  if (dns && dns.enabled) {
    for (const reg of s.regions) {
      const regCohorts = dns.cohorts.filter((c) => c.region === reg);
      if (regCohorts.reduce((acc, c) => acc + c.shareBps, 0) !== 10000) return { ok: false, code: "DNS_COHORT_SHARES_INVALID" };
    }
    for (const c of dns.cohorts) {
      if (c.initialCacheState === "cold" && c.initialRemainingTtlMs !== 0) return { ok: false, code: "DNS_COLD_CACHE_TTL" };
      if (c.ttlClampMinMs > c.ttlClampMaxMs) return { ok: false, code: "DNS_TTL_CLAMP_ORDER" };
    }
  }
  return { ok: true, code: "OK" };
}

const examples = JSON.parse(readText("docs/audit/region-lab-stage9-m2-contracts-20261207/draft-v2-examples.json"));
const validResults = examples.valid.map((ex) => ({ id: ex.id, ...validateDraftExample(ex.scenario) }));
const invalidResults = examples.invalid.map((ex) => {
  const res = validateDraftExample(ex.scenario);
  return { id: ex.id, expected: ex.expectedReason, actual: res.code, rejectedAsExpected: !res.ok && res.code === ex.expectedReason };
});

const allPass =
  pinMismatches.length === 0 &&
  Object.values(codexFilesExact).every(Boolean) &&
  nonDocModified.length === 0 &&
  Object.values(structuralChecks).every(Boolean) &&
  validResults.every((r) => r.ok) &&
  invalidResults.every((r) => r.rejectedAsExpected);

const report = {
  format: "stressforge-stage9-m2-contract-consistency-review-v1",
  date: "2026-12-07",
  baselineHead: "c82ce35fef6153cf2d3cdaf29ca5652362541718",
  checkScope: "Solo structural source-to-contract review and isolated non-production draft-schema fixture checks ONLY. Not application runtime, backend unit/E2E, or browser tests.",
  applicationRuntimeTestsRun: 0,
  originalAuditPinsChecked: Object.keys(inv).length,
  originalAuditPinMismatches: pinMismatches,
  codexStage9V2PlanningFilesExact: codexFilesExact,
  nonDocTrackedModifications: nonDocModified,
  contractDocSha256: sha("docs/REGION-LAB-STAGE9-M2-CONTRACTS-2026-12-07.md"),
  examplesFixtureSha256: sha("docs/audit/region-lab-stage9-m2-contracts-20261207/draft-v2-examples.json"),
  structuralChecks,
  isolatedDraftFixtureChecks: {
    validPassed: validResults.filter((r) => r.ok).length,
    validTotal: validResults.length,
    invalidRejectedExactly: invalidResults.filter((r) => r.rejectedAsExpected).length,
    invalidTotal: invalidResults.length,
    validResults,
    invalidResults,
  },
  stage8Status: "COMPLETE_CONTROLLED_FIXTURES_ONLY",
  stage9Status: "INCOMPLETE",
  stage9M2Status: "PARTIAL_CONTRACTS_DEFINED_CANVAS_NOT_STARTED",
  overallConsistent: allPass,
};

const outPath = "docs/audit/region-lab-stage9-m2-contracts-20261207/consistency-review.json";
fs.writeFileSync(path.join(repoRoot, outPath), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify({
  overallConsistent: report.overallConsistent,
  originalAuditPinsUnchanged: `${Object.keys(inv).length - pinMismatches.length}/${Object.keys(inv).length}`,
  codexFilesExact,
  nonDocModifiedCount: nonDocModified.length,
  structuralPassed: `${Object.values(structuralChecks).filter(Boolean).length}/${Object.keys(structuralChecks).length}`,
  validFixtures: `${report.isolatedDraftFixtureChecks.validPassed}/${report.isolatedDraftFixtureChecks.validTotal}`,
  invalidFixtures: `${report.isolatedDraftFixtureChecks.invalidRejectedExactly}/${report.isolatedDraftFixtureChecks.invalidTotal}`,
  contractDocSha256: report.contractDocSha256,
  reviewSha256: sha(outPath),
}, null, 2));
if (!allPass) process.exit(1);

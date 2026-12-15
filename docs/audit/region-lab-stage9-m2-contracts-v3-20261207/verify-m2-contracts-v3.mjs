#!/usr/bin/env node
/** Isolated, non-production V3 contract consistency, R4 canonical queue-property correction,
 *  and mutation-proof verifier for Stage 9 S9-M2.
 *  Preserves all reviewed V1 and V2 artifacts, Codex reviews, 59 prior source pins, and 3 planning files untouched.
 *  Zero application runtime imports or edits. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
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

// 2. Verify Codex Stage 9 V2 planning files remain byte-identical
const scopeV2 = JSON.parse(readText("docs/audit/region-lab-stage9-20261207/scope-revision-v2.json"));
const codexPlanningExact = {
  previousScope: sha(scopeV2.previousScope.file) === scopeV2.previousScope.sha256,
  currentScope: sha(scopeV2.currentScope.file) === scopeV2.currentScope.sha256,
  extensionPlan: sha(scopeV2.extensionPlan.file) === scopeV2.extensionPlan.sha256,
};

// 3. Verify all reviewed V1 (4/4) and V2 (4/4) contract/audit files remain byte-identical
const codexV1Review = JSON.parse(readText("docs/audit/region-lab-stage9-m2-codex-review-20261207/counterexamples.json"));
const reviewedV1Exact = Object.fromEntries(
  Object.entries(codexV1Review.inputHashes).map(([rel, expected]) => [rel, sha(rel) === expected]),
);
const codexV2Review = JSON.parse(readText("docs/audit/region-lab-stage9-m2-v2-codex-review-20261207/evidence.json"));
const reviewedV2Exact = Object.fromEntries(
  Object.entries(codexV2Review.inputPins).map(([rel, expected]) => [rel, sha(rel) === expected]),
);

// 4. Verify zero production/runtime files were modified in git diff
const modifiedTracked = execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" })
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);
const nonDocModified = modifiedTracked.filter((f) => !f.startsWith("docs/"));

// 5. Replay full V2 checker in memory (capturing V2's sole evidence write without modifying frozen V2 JSON)
const v2Dir = "docs/audit/region-lab-stage9-m2-contracts-v2-20261207/";
const v2Source = readText(v2Dir + "verify-m2-contracts-v2.mjs");
const capturedV2Writes = new Map();
const realRead = fs.readFileSync.bind(fs);
const replayFs = {
  ...fs,
  readFileSync: (p, ...args) =>
    capturedV2Writes.has(path.resolve(p))
      ? args[0]
        ? capturedV2Writes.get(path.resolve(p)).toString()
        : capturedV2Writes.get(path.resolve(p))
      : realRead(p, ...args),
  writeFileSync: (p, data) => {
    if (path.resolve(p) !== path.join(repoRoot, v2Dir, "consistency-review-v2.json")) {
      throw new Error("UNEXPECTED_V2_REPLAY_WRITE:" + p);
    }
    capturedV2Writes.set(path.resolve(p), Buffer.from(data));
  },
};
const v2Ctx = vm.createContext({
  fs: replayFs,
  path,
  crypto,
  createRequire,
  Buffer,
  structuredClone,
  execFileSync: (file, args, opts) => {
    if (file !== "git" || JSON.stringify(args) !== '["diff","--name-only"]') {
      throw new Error("UNEXPECTED_V2_REPLAY_PROCESS");
    }
    return execFileSync(file, args, { ...opts, cwd: repoRoot });
  },
  process: { cwd: () => repoRoot, exit: (c) => { throw new Error("V2_REPLAY_EXIT_" + c); } },
  console: { log: () => {} },
});
const v2Exports = "\nglobalThis.v2Api={validateDraftV2,simulatePoolReference,buildWorstCaseExtSide,enforceResultByteGate,estimateEventsV2,evaluateRetryDecision};";
new vm.Script(v2Source.replace(/^import[^\n]+\n/gm, "") + v2Exports).runInContext(v2Ctx, { timeout: 10000 });
const v2Report = JSON.parse([...capturedV2Writes.values()][0].toString());
const v2Api = v2Ctx.v2Api;

// 6. R4 V3 Canonical Queue-Property Helper & Validated Scenario-to-Normalized Adapter
function resolveQueueMaxDeliveryAttempts(node) {
  if (Object.hasOwn(node, "maxDeliveryAttempts")) {
    throw new Error("LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN");
  }
  const raw = node.properties?.maxDeliveryAttempts;
  if (raw === undefined) return 1;
  if (!Number.isSafeInteger(raw) || raw < 1 || raw > 3) {
    throw new Error("INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS");
  }
  return raw;
}

function normalizeNodesForAdmission(graphNodes, profiles) {
  const profileMap = new Map(profiles.map((p) => [`${p.id}@${p.version}`, p]));
  return graphNodes.map((n) => {
    if (n.type === "client") return { id: n.id, type: "client" };
    if (n.type === "queue") {
      if (Object.hasOwn(n, "maxDeliveryAttempts")) {
        throw new Error("LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN");
      }
      const prof = profileMap.get(`${n.profileId}@${n.profileVersion}`);
      if (!prof) throw new Error("QUEUE_PROFILE_MISSING");
      if (prof.component !== "queue") throw new Error("QUEUE_PROFILE_COMPONENT_MISMATCH");
      const raw = prof.properties?.maxDeliveryAttempts;
      const maxDeliveryAttempts = raw === undefined ? 1 : raw;
      if (!Number.isSafeInteger(maxDeliveryAttempts) || maxDeliveryAttempts < 1 || maxDeliveryAttempts > 3) {
        throw new Error("INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS");
      }
      return { id: n.id, type: "queue", properties: { ...prof.properties, maxDeliveryAttempts } };
    }
    if (n.type === "connection_pool") {
      const prof = profileMap.get(`${n.profileId}@${n.profileVersion}`);
      if (!prof) throw new Error("POOL_PROFILE_MISSING");
      if (prof.component !== "connection_pool") throw new Error("POOL_PROFILE_COMPONENT_MISMATCH");
      return { id: n.id, type: "connection_pool", targetDbNodeId: n.targetDbNodeId, properties: { ...prof.properties } };
    }
    return { id: n.id, type: n.type };
  });
}

function computeMaxPoolVisits(nodes, edges, entryIds) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const memo = new Map();
  const visiting = new Set();
  const visits = (id) => {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) throw new Error("GRAPH_CYCLE_DETECTED");
    const n = nodeMap.get(id);
    if (!n) throw new Error("UNKNOWN_NODE_ID:" + id);
    visiting.add(id);
    let v = (n.type === "connection_pool" ? 1 : 0) +
      edges.filter((e) => e.from === id).reduce((sum, e) => sum + visits(e.to), 0);
    if (n.type === "queue") v *= resolveQueueMaxDeliveryAttempts(n);
    visiting.delete(id);
    memo.set(id, v);
    return v;
  };
  return Math.max(0, ...entryIds.map(visits));
}

// 7. Run R4 V3 Canonical-Shape Regressions
const fixtures = JSON.parse(readText("docs/audit/region-lab-stage9-m2-contracts-v3-20261207/r4-canonical-fixtures.json"));
const byId = Object.fromEntries(fixtures.cases.map((c) => [c.id, c]));

const expectThrows = (fn, expectedCode) => {
  try {
    fn();
    return { threw: false, code: null, matched: false };
  } catch (err) {
    const code = err instanceof Error ? err.message : String(err);
    return { threw: true, code, matched: code === expectedCode };
  }
};

const c1 = byId.R4_V3_1_codex_4_visit_counterexample;
const v1Actual = computeMaxPoolVisits(c1.normalizedNodes, c1.edges, c1.entryIds);
const admissionWith4 = v2Api.estimateEventsV2({
  warmupSeconds: 0, durationSeconds: 60, drainSeconds: 10, roots: 200, maxAttempts: 2, maxEntryVisitsV1: 5,
  maxPoolVisitsPerAttempt: v1Actual,
  pools: [{ maxConnections: 8, initialReadyConnections: 2, idleEvictionMs: 10000 }],
  breakers: [], autoscalers: [], dns: null, opsCount: 1, repetitions: 1, paired: false,
});

const c2 = byId.R4_V3_2_default_delivery_explicit_1;
const v2Actual = computeMaxPoolVisits(c2.normalizedNodes, c2.edges, c2.entryIds);

const c3 = byId.R4_V3_3_default_delivery_omitted_property;
const v3ActualEmptyProps = computeMaxPoolVisits(c3.normalizedNodes, c3.edges, c3.entryIds);
const v3NoPropsNodes = structuredClone(c3.normalizedNodes).map((n) => (n.type === "queue" ? { id: n.id, type: "queue" } : n));
const v3ActualNoProps = computeMaxPoolVisits(v3NoPropsNodes, c3.edges, c3.entryIds);

const c4 = byId.R4_V3_4_nested_queue_multiplication;
const v4Actual = computeMaxPoolVisits(c4.normalizedNodes, c4.edges, c4.entryIds);
const c4Triple3Nodes = structuredClone(c4.normalizedNodes).map((n) => (n.id === "q2" ? { ...n, properties: { maxDeliveryAttempts: 3 } } : n));
const v4Triple3Actual = computeMaxPoolVisits(c4Triple3Nodes, c4.edges, c4.entryIds);

const sc = fixtures.scenarioAdapterCase;
const adaptedNodes = normalizeNodesForAdmission(sc.graphNodes, sc.profiles);
const v5Actual = computeMaxPoolVisits(adaptedNodes, sc.edges, sc.entryIds);

const legacyTopLevelNodes = structuredClone(c1.normalizedNodes).map((n) =>
  n.type === "queue" ? { id: n.id, type: "queue", maxDeliveryAttempts: 3 } : n,
);
const legacyReject = expectThrows(() => computeMaxPoolVisits(legacyTopLevelNodes, c1.edges, c1.entryIds), "LEGACY_TOP_LEVEL_QUEUE_ATTEMPTS_FORBIDDEN");
const zeroReject = expectThrows(() => computeMaxPoolVisits(
  structuredClone(c1.normalizedNodes).map((n) => (n.type === "queue" ? { id: n.id, type: "queue", properties: { maxDeliveryAttempts: 0 } } : n)),
  c1.edges, c1.entryIds,
), "INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS");
const fourReject = expectThrows(() => computeMaxPoolVisits(
  structuredClone(c1.normalizedNodes).map((n) => (n.type === "queue" ? { id: n.id, type: "queue", properties: { maxDeliveryAttempts: 4 } } : n)),
  c1.edges, c1.entryIds,
), "INVALID_QUEUE_MAX_DELIVERY_ATTEMPTS");

const missingQueueProfReject = expectThrows(
  () => normalizeNodesForAdmission(sc.graphNodes, sc.profiles.filter((p) => p.component !== "queue")),
  "QUEUE_PROFILE_MISSING",
);
const mismatchedQueueProfReject = expectThrows(
  () => normalizeNodesForAdmission(sc.graphNodes, sc.profiles.map((p) => (p.id === "sf_region_queue" ? { ...p, component: "app" } : p))),
  "QUEUE_PROFILE_COMPONENT_MISMATCH",
);

const r4CanonicalChecks = {
  R4_V3_1_codex_4_visit_counterexample: v1Actual === 4 && admissionWith4.v2ExtraPerSide === 1600 + Math.min(1600, 8 * 7) + Math.min(1600, 8 * 6),
  R4_V3_2_default_delivery_explicit_1: v2Actual === 2,
  R4_V3_3_default_delivery_omitted_property: v3ActualEmptyProps === 2 && v3ActualNoProps === 2,
  R4_V3_4_nested_queue_multiplication: v4Actual === 7 && v4Triple3Actual === 10,
  R4_V3_5_profile_adapter_scenario_to_normalized: v5Actual === 4,
  R4_V3_6_rejects_legacy_top_level_maxDeliveryAttempts: legacyReject.matched,
  R4_V3_7_rejects_out_of_bounds_delivery_attempts: zeroReject.matched && fourReject.matched,
  R4_V3_8_adapter_rejects_missing_or_mismatched_queue_profile: missingQueueProfReject.matched && mismatchedQueueProfReject.matched,
};

// 8. Mutation Proof (Task 5): restore incorrect top-level n.maxDeliveryAttempts ?? 1 access and prove regressions FAIL
const mutatedFnSrc = computeMaxPoolVisits
  .toString()
  .replace("resolveQueueMaxDeliveryAttempts(n)", "(n.maxDeliveryAttempts ?? 1)");
if (mutatedFnSrc === computeMaxPoolVisits.toString()) {
  throw new Error("MUTATION_REPLACEMENT_NOOP");
}
const mutCtx = vm.createContext({});
new vm.Script(`globalThis.mutatedComputeMaxPoolVisits = ${mutatedFnSrc};`).runInContext(mutCtx, { timeout: 2000 });
const mutatedC1Actual = mutCtx.mutatedComputeMaxPoolVisits(c1.normalizedNodes, c1.edges, c1.entryIds);
const mutatedC4Actual = mutCtx.mutatedComputeMaxPoolVisits(c4.normalizedNodes, c4.edges, c4.entryIds);
const r4MutationProof = {
  mutationDescription: "Restore buggy V2 field access `(n.maxDeliveryAttempts ?? 1)` in computeMaxPoolVisits",
  codexCounterexample: { expected: 4, correctedActual: v1Actual, mutatedActual: mutatedC1Actual, regressionFailsUnderMutation: mutatedC1Actual !== 4 },
  nestedQueueExample: { expected: 7, correctedActual: v4Actual, mutatedActual: mutatedC4Actual, regressionFailsUnderMutation: mutatedC4Actual !== 7 },
  mutationDetected: mutatedC1Actual === 2 && mutatedC4Actual === 2 && v1Actual === 4 && v4Actual === 7,
};

// 9. Verify V3 addendum doc anchors against real V1 source (component-input.ts & region-policy.ts)
const compSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/component-input.ts");
const polSrc = readText("nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-policy.ts");
const v3Doc = readText("docs/REGION-LAB-STAGE9-M2-R4-CORRECTION-V3-2026-12-07.md");
const v3StructuralChecks = {
  v1_queue_max_delivery_1_to_3_anchored: compSrc.includes("maxDeliveryAttempts: int(1, 3)") && polSrc.includes("n.properties.maxDeliveryAttempts"),
  v3_doc_specifies_canonical_property_and_adapter: v3Doc.includes("node.properties.maxDeliveryAttempts") && v3Doc.includes("normalizeNodesForAdmission"),
  v3_doc_preserves_status_boundaries: v3Doc.includes("Stage 8 remains **COMPLETE**") && v3Doc.includes("Stage 9 remains INCOMPLETE; `S9-M2` remains PARTIAL"),
};

const allPass =
  pinMismatches.length === 0 &&
  Object.values(codexPlanningExact).every(Boolean) &&
  Object.values(reviewedV1Exact).every(Boolean) &&
  Object.values(reviewedV2Exact).every(Boolean) &&
  nonDocModified.length === 0 &&
  v2Report.overallConsistent === true &&
  Object.values(v3StructuralChecks).every(Boolean) &&
  Object.values(r4CanonicalChecks).every(Boolean) &&
  r4MutationProof.mutationDetected === true;

const report = {
  format: "stressforge-stage9-m2-contract-consistency-review-v3",
  date: "2026-12-07",
  baselineHead: "c82ce35fef6153cf2d3cdaf29ca5652362541718",
  checkScope: "Solo source-only V3 R4 canonical queue-property adapter/helper correction, full in-memory V2 contract replay, canonical-shape regressions, and mutation proof ONLY. Zero application runtime, Jest, Playwright, native, SQL, or physical tests executed.",
  applicationRuntimeTestsRun: 0,
  originalAuditPinsChecked: Object.keys(inv).length,
  originalAuditPinMismatches: pinMismatches,
  codexStage9V2PlanningFilesExact: codexPlanningExact,
  reviewedV1ArtifactsExact: reviewedV1Exact,
  reviewedV2ArtifactsExact: reviewedV2Exact,
  nonDocTrackedModifications: nonDocModified,
  v2ReplaySummary: {
    overallConsistent: v2Report.overallConsistent,
    structuralPassed: `${Object.values(v2Report.structuralChecks).filter(Boolean).length}/${Object.keys(v2Report.structuralChecks).length}`,
    validFixtures: `${v2Report.r1DraftSchemaAndSemanticChecks.validPassed}/${v2Report.r1DraftSchemaAndSemanticChecks.validTotal}`,
    invalidFixtures: `${v2Report.r1DraftSchemaAndSemanticChecks.invalidRejectedExactly}/${v2Report.r1DraftSchemaAndSemanticChecks.invalidTotal}`,
    codexC01ToC08Rejected: `${v2Report.r1DraftSchemaAndSemanticChecks.codexProbesC01ToC08Rejected}/${v2Report.r1DraftSchemaAndSemanticChecks.codexProbesTotal}`,
    r2Passed: `${Object.values(v2Report.r2PoolReferenceModelChecks).filter(Boolean).length}/${Object.keys(v2Report.r2PoolReferenceModelChecks).length}`,
    r3WorstCaseExtBytes: v2Report.r3AggregateResultByteChecks.worstCaseExtBytes,
    r5Passed: `${Object.values(v2Report.r5RetryPrecedenceAndEpsChecks).filter(Boolean).length}/${Object.keys(v2Report.r5RetryPrecedenceAndEpsChecks).length}`,
    v2EvidenceWriteCapturedInMemory: true,
  },
  v3StructuralChecks,
  r4CanonicalChecks,
  r4MeasuredValues: {
    codex4VisitCounterexample: v1Actual,
    defaultExplicit1: v2Actual,
    defaultOmittedEmptyProps: v3ActualEmptyProps,
    defaultOmittedNoProps: v3ActualNoProps,
    nestedQueue3x2Plus1: v4Actual,
    nestedQueue3x3Plus1: v4Triple3Actual,
    scenarioAdapterResolvedVisits: v5Actual,
    admissionWith4VisitsExtraPerSide: admissionWith4.v2ExtraPerSide,
  },
  r4MutationProof,
  v3DocSha256: sha("docs/REGION-LAB-STAGE9-M2-R4-CORRECTION-V3-2026-12-07.md"),
  v3FixturesSha256: sha("docs/audit/region-lab-stage9-m2-contracts-v3-20261207/r4-canonical-fixtures.json"),
  v3CheckerSha256: sha("docs/audit/region-lab-stage9-m2-contracts-v3-20261207/verify-m2-contracts-v3.mjs"),
  stage8Status: "COMPLETE_CONTROLLED_FIXTURES_ONLY",
  stage9Status: "INCOMPLETE",
  stage9M2Status: "PARTIAL_R4_V3_CORRECTION_PENDING_CODEX_NARROW_REREVIEW",
  overallConsistent: allPass,
};

const outPath = "docs/audit/region-lab-stage9-m2-contracts-v3-20261207/consistency-review-v3.json";
fs.writeFileSync(path.join(repoRoot, outPath), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify({
  overallConsistent: report.overallConsistent,
  originalAuditPinsUnchanged: `${Object.keys(inv).length - pinMismatches.length}/${Object.keys(inv).length}`,
  codexPlanningExact,
  reviewedV1ExactCount: `${Object.values(reviewedV1Exact).filter(Boolean).length}/${Object.keys(reviewedV1Exact).length}`,
  reviewedV2ExactCount: `${Object.values(reviewedV2Exact).filter(Boolean).length}/${Object.keys(reviewedV2Exact).length}`,
  nonDocModifiedCount: nonDocModified.length,
  v2ReplayOverallConsistent: report.v2ReplaySummary.overallConsistent,
  v3StructuralPassed: `${Object.values(v3StructuralChecks).filter(Boolean).length}/${Object.keys(v3StructuralChecks).length}`,
  r4CanonicalPassed: `${Object.values(r4CanonicalChecks).filter(Boolean).length}/${Object.keys(r4CanonicalChecks).length}`,
  r4MutationDetected: r4MutationProof.mutationDetected,
  r4MutationDetails: {
    codex4Visit: { corrected: v1Actual, mutated: mutatedC1Actual },
    nestedQueue7Visit: { corrected: v4Actual, mutated: mutatedC4Actual },
  },
  v3DocSha256: report.v3DocSha256,
  v3FixturesSha256: report.v3FixturesSha256,
  v3CheckerSha256: report.v3CheckerSha256,
  v3ReviewSha256: sha(outPath),
}, null, 2));
if (!allPass) process.exit(1);

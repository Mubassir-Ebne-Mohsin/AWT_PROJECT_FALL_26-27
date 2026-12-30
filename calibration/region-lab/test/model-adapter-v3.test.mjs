import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { repository, contentHash } from "../lib/protocol.mjs";
import { fitEmpiricalProcessing, EMPIRICAL_METHOD_V2 } from "../lib/empirical-fit.mjs";
import { fitCell, buildModelInput } from "../lib/model-adapter.mjs";
import { initialFitCells, createArrivalPlan, fitExtraChannels, validateV3Profiles } from "../lib/v3-method.mjs";
import { fitCellV3, buildMeasuredInput, predictV3 } from "../lib/model-adapter-v3.mjs";

// Configuration only is read. All fitting vectors and predictions are synthetic.
const protocol = () => JSON.parse(fs.readFileSync(new URL("../protocol.v3.corrected.proposed.json", import.meta.url)));
const backend = path.join(repository, "nest-boilerplate/nest-boilerplate");
const require = createRequire(path.join(backend, "package.json"));
const enginePath = path.join(backend, "dist/modules/region-lab/engine/regional-engine.js");
const engine = require(enginePath);
const { parseMeasuredCalibration } = require(path.join(backend, "dist/modules/region-lab/engine/measured-calibration.js"));
const fitted = (value = 0.1, count = 200) => fitEmpiricalProcessing(Array(count).fill(value));
const stageIds = { single: ["controller", "app", "db"], replicas: ["controller", "db", "app-1", "app-2"],
  pool: ["controller", "app", "db"], cache: ["controller", "app", "cache", "backend", "db"],
  queue: ["controller", "app", "db", "queue", "worker", "queue-ack"],
  external: ["controller", "app", "db", "quota", "external"], failover: ["controller", "db", "primary"] };
function profiles(p = protocol()) {
  return initialFitCells(p).map((c) => ({ format: "stressforge-region-fitted-profile-v1", methodVersion: 3,
    caseId: c.id, family: c.family, seed: c.seed, rps: c.rps, sourceKind: "controlled-physical-fixture",
    rawSha256: "a".repeat(64), metricsSha256: "b".repeat(64),
    stages: Object.fromEntries((c.fixture.forceEntry === "fallback" ? ["controller", "db", "fallback"] : stageIds[c.family]).map((id) => [id, fitted()])),
    channels: { observation: fitted(c.fixture.forceEntry === "fallback" ? 3 : 2),
      ...(c.family === "failover" ? { proxyRequest: fitted(c.fixture.forceEntry === "fallback" ? 7 : 5),
        proxyResponse: fitted(c.fixture.forceEntry === "fallback" ? 11 : 9) } : {}) } }));
}
function cell(family = "single") {
  const p = protocol(), row = p.familyCases.find((r) => r.family === family), entry = row.heldout[0];
  return { ...entry, cellId: `${entry.id}-seed1103`, phase: "heldout", family, seed: 1103, rps: 30,
    timing: { warmupMs: 100, durationMs: 1000, deadlineMs: 100, drainMs: 100 },
    fixture: { ...row.fixture, outageStartMs: 400, outageDurationMs: 100, detectionMs: 5, switchMs: 5, failbackMs: 5 } };
}
function trace() {
  const p = protocol(), c = initialFitCells(p).find((c) => c.family === "single");
  const records = createArrivalPlan(c).roots.map((r) => ({ ...r, sentMs: r.scheduledMs + 0.1,
    completedMs: r.scheduledMs + 2, status: "success", statusCode: 200 }));
  const raw = { kind: "physical-http-measurement-v1", arrivalPlanSha256: createArrivalPlan(c).sha256, config: { ...c.timing, rps: c.rps, seed: c.seed, arrival: p.arrival, maxOutstandingRequests: 1000 },
    clock: { sessionAnchor: "fixture-begin-ack", schedulePreparedBeforeBegin: true, uncertaintyBoundMs: 0.1 },
    records, memory: Array.from({ length: 44 }, (_, i) => ({ elapsedMs: i * 1000, availableMiB: 8192 })),
    elapsedMs: 43000, transport: { oversizedResponses: 0 }, collectorFailure: null };
  const metrics = { family: c.family, elapsedMs: 43000, validity: { rootIdsValid: true, recordingComplete: true, requestLimitReached: false },
    completions: records.map((r) => ({ rootId: r.id, kind: "http", status: 200 })),
    stageRecords: records.flatMap((r) => [
      ...["controller", "app", "db"].map((nodeId, i) => ({ rootId: r.id, nodeId, kind: "synthetic-processing",
        startedMs: r.sentMs + i * 0.0002, completedMs: r.sentMs + i * 0.0002 + 0.0001, processingMs: 0.0001, queueWaitMs: 0 })),
      { rootId: r.id, nodeId: "http-boundary", kind: "server-pre-end", startedMs: r.sentMs,
        completedMs: r.sentMs + 1, processingMs: null, statusCode: 200 },
    ]) };
  return { p, c, raw, metrics };
}
const rawHash = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
function fake(envelope, options, errors = [null]) {
  const measured = envelope.arrivalPlan.roots.filter((r) => r.scheduledMs >= envelope.arrivalPlan.warmupMs);
  for (const r of measured) {
    // Intentionally identical and unrelated floating timestamps: identity must use rootId.
    options.onRootEvent({ kind: "offered", rootId: r.id, arrivedMs: 0 });
    options.onRootEvent({ kind: "attempt", rootId: r.id, arrivedMs: 0 });
    options.onRootEvent({ kind: "outcome", rootId: r.id, arrivedMs: 0, latencyMs: 10, error: errors[r.id % errors.length] });
  }
  return { engineVersion: "region-lab-calibration-measured-v3", inputHash: rawHash(envelope),
    summary: { offeredRequests: measured.length }, calibrationProvenance: { arrivalPlanSha256: envelope.arrivalPlan.sha256,
      protocolSemanticSha256: envelope.protocolSemanticSha256, frozenFitSha256: envelope.frozenFitSha256 } };
}

test("v3 fitting reuses full v2 lineage/processing and adds direct extra channel mapping", () => {
  const { p, c, raw, metrics } = trace();
  const before = contentHash({ p, c, raw, metrics });
  const result = fitCellV3(raw, metrics, c, p);
  const base = fitCell(raw, metrics, c, { ...p, id: EMPIRICAL_METHOD_V2 });
  assert.equal(result.format, "stressforge-region-fitted-profile-v1");
  assert.equal(result.methodVersion, 3);
  assert.deepEqual(result.stages, base.stages);
  assert.deepEqual(result.channels, fitExtraChannels(raw, metrics, c, p));
  assert.equal(result.rawSha256, contentHash(raw)); assert.equal(result.metricsSha256, contentHash(metrics));
  assert.equal(validateV3Profiles([result]), true);
  assert.equal(contentHash({ p, c, raw, metrics }), before);
  const bad = structuredClone(raw); bad.records.find((r) => r.scheduledMs >= 10000).completedMs -= 1.5;
  assert.throws(() => fitCellV3(bad, metrics, c, p), /RESIDUAL/);
  const missing = structuredClone(metrics); missing.stageRecords = missing.stageRecords.filter((s) => s.nodeId !== "db");
  assert.throws(() => fitCellV3(raw, missing, c, p), /ROOT_PATH/);
  assert.throws(() => fitCellV3({ ...raw, kind: "synthetic" }, metrics, c, p));
});

test("all seven mappings have exact private envelope, semantic hashes and per-entry channels", () => {
  const p = protocol(), fits = profiles(p), before = contentHash(fits);
  for (const family of Object.keys(stageIds)) {
    const c = cell(family), plan = createArrivalPlan(c), envelope = buildMeasuredInput(c, fits, p, plan);
    assert.equal(envelope.format, "stressforge-region-measured-calibration-v3");
    assert.equal(envelope.protocolSemanticSha256, contentHash(p)); assert.equal(envelope.frozenFitSha256, contentHash(fits));
    assert.deepEqual(envelope.arrivalPlan, plan);
    assert.doesNotThrow(() => parseMeasuredCalibration(envelope));
    const expectedEntries = family === "failover" ? ["primary", "fallback"] : ["controller"];
    assert.deepEqual(Object.keys(envelope.clientChannels), expectedEntries);
    if (family === "failover") {
      for (const [entry, caseId] of [["primary", "failover-fit"], ["fallback", "failover-fallback-fit"]]) {
        const channel = fits.find((p) => p.caseId === caseId).channels;
        assert.deepEqual(envelope.clientChannels[entry], { observationDelay: channel.observation.demand,
          proxyRequestDelay: channel.proxyRequest.demand, proxyResponseDelay: channel.proxyResponse.demand });
      }
      assert.ok(envelope.input.network.every((n) => n.oneWayDelay.kind === "constant" && n.oneWayDelay.valueMs === 0));
    } else assert.deepEqual(envelope.clientChannels.controller, { observationDelay: fits.find((f) => f.family === family).channels.observation.demand });
    const old = buildModelInput(c, fits.map((f) => ({ ...f, methodVersion: 2 })), { ...p, id: EMPIRICAL_METHOD_V2 });
    assert.deepEqual(envelope.input.nodes, old.nodes); assert.deepEqual(envelope.input.edges, old.edges);
  }
  assert.equal(contentHash(fits), before);
});

test("builder rejects old/phantom/duplicate/missing channel profiles and corrupt/misbound plans", () => {
  const p = protocol(), c = cell(), fits = profiles(p), plan = createArrivalPlan(c);
  for (const mutate of [(f) => { f[0].methodVersion = 2; }, (f) => { f[0].seed = 11; },
    (f) => { f[0].caseId = "phantom"; }, (f) => { f[0].rps++; }, (f) => { delete f[0].channels.observation; },
    (f) => { f.push(structuredClone(f[0])); }, (f) => { f.splice(0, 1); }]) {
    const f = structuredClone(fits); mutate(f); assert.throws(() => buildMeasuredInput(c, f, p, plan));
  }
  assert.throws(() => buildMeasuredInput(c, fits, { ...p, id: EMPIRICAL_METHOD_V2 }, plan));
  assert.throws(() => buildMeasuredInput(c, fits, p, { ...plan, sha256: "0".repeat(64) }));
  assert.throws(() => buildMeasuredInput({ ...c, rps: c.rps + 1 }, fits, p, plan));
  const fc = cell("failover"); assert.throws(() => buildMeasuredInput(fc, fits.slice(0, 7), p, createArrivalPlan(fc)));
  const pilot = { ...c, phase: "pilot" }; assert.throws(() => buildMeasuredInput(pilot, fits, p, createArrivalPlan(pilot)), /PILOT/);
});

test("compiled measured predictor preserves global planned IDs and excludes warmup roots for every family", () => {
  const p = protocol(), fits = profiles(p);
  for (const family of Object.keys(stageIds)) {
    const c = cell(family), plan = createArrivalPlan(c), result = predictV3(c, fits, p, plan);
    assert.equal(result.kind, "numerical-prediction-not-measurement"); assert.equal(result.calibrationMethodVersion, 3);
    assert.equal(result.result.engineVersion, "region-lab-calibration-measured-v3");
    const expected = plan.roots.filter((r) => r.scheduledMs >= c.timing.warmupMs);
    assert.deepEqual(result.records.map((r) => r.id), expected.map((r) => r.id));
    assert.deepEqual(result.records.map((r) => r.scheduledMs), expected.map((r) => r.scheduledMs));
    assert.ok(result.records[0].id > 0); // global IDs are deliberately not renumbered
    assert.equal(result.summary.offered, expected.length);
    assert.equal(result.summary.offered, result.result.summary.offeredRequests);
    assert.equal(result.summary.validation.rootManifestVerified, true);
    assert.equal(result.inputSha256, contentHash(result.input));
    assert.equal(result.summary.allServiceCompletionWindowRps, null);
  }
});

test("prediction matches by root identity, independent of floating timestamps, and preserves outcome classes", (t) => {
  const errors = [null, "DEADLINE", "RATE_LIMITED", "QUEUE_FULL", "UNAVAILABLE", "INTERNAL"];
  t.mock.method(engine, "simulateRegionalMeasured", (e, o) => fake(e, o, errors));
  const p = protocol(), c = cell(), fits = profiles(p), plan = createArrivalPlan(c), prediction = predictV3(c, fits, p, plan);
  for (const r of prediction.records) assert.equal(r.status,
    ["success", "timeout", "rejected", "rejected", "rejected", "error"][r.id % errors.length]);
});

test("prediction rejects wrong engine, result provenance, input hash, missing capture and duplicate/foreign event IDs", (t) => {
  const p = protocol(), c = cell(), fits = profiles(p), plan = createArrivalPlan(c);
  for (const corrupt of [
    (r) => { r.engineVersion = "region-lab-calibration-empirical-v2"; },
    (r) => { r.calibrationProvenance.arrivalPlanSha256 = "0".repeat(64); },
    (r) => { r.calibrationProvenance.protocolSemanticSha256 = "0".repeat(64); },
    (r) => { r.calibrationProvenance.frozenFitSha256 = "0".repeat(64); },
    (r) => { r.inputHash = "0".repeat(64); }, (r) => { r.summary.offeredRequests++; },
  ]) {
    const mocked = t.mock.method(engine, "simulateRegionalMeasured", (e, o) => { const r = fake(e, o); corrupt(r); return r; });
    assert.throws(() => predictV3(c, fits, p, plan)); mocked.mock.restore();
  }
  for (const event of [
    { kind: "offered", rootId: 0, arrivedMs: 0 }, { kind: "offered", rootId: "4", arrivedMs: 0 },
    { kind: "offered", rootId: 50000, arrivedMs: 0 }, { kind: "offered", arrivedMs: 0 },
  ]) {
    const mocked = t.mock.method(engine, "simulateRegionalMeasured", (e, o) => { o.onRootEvent(event); return fake(e, o); });
    assert.throws(() => predictV3(c, fits, p, plan), /ROOT_IDENTITY/); mocked.mock.restore();
  }
  const mocked = t.mock.method(engine, "simulateRegionalMeasured", (e, o) => {
    const r = fake(e, o), first = e.arrivalPlan.roots.find((v) => v.scheduledMs >= c.timing.warmupMs);
    o.onRootEvent({ kind: "outcome", rootId: first.id, arrivedMs: 0, latencyMs: 1 }); return r;
  });
  assert.throws(() => predictV3(c, fits, p, plan), /DUPLICATE/); mocked.mock.restore();
});

test("whole envelope bounds count repeated expanded demands and serialized plan/channel bytes", async () => {
  const url = new URL("../lib/model-adapter-v3.mjs", import.meta.url);
  let source = fs.readFileSync(url, "utf8");
  for (const name of ["protocol", "empirical-fit", "analysis", "v3-method"]) source = source.replaceAll(`"./${name}.mjs"`, JSON.stringify(new URL(`../lib/${name}.mjs`, import.meta.url).href));
  const stub = (input) => `export const fitCell=()=>{};export const buildModelInput=()=>(${JSON.stringify(input)});`;
  const load = async (input) => import("data:text/javascript;base64," + Buffer.from(source.replace('"./model-adapter.mjs"', JSON.stringify("data:text/javascript;base64," + Buffer.from(stub(input)).toString("base64")))).toString("base64"));
  const p = protocol(), c = cell(), fits = profiles(p), plan = createArrivalPlan(c);
  const many = { nodes: Array.from({ length: 25 }, () => ({ properties: { serviceTime: { kind: "empirical", samplesMs: Array(10000).fill(1) } } })) };
  const bigSamples = await load(many);
  assert.throws(() => bigSamples.buildMeasuredInput(c, fits, p, plan), /EXPANDED_SAMPLE_BUDGET/);
  const bigBytes = await load({ nodes: [], padding: "x".repeat(6 * 1024 * 1024) });
  assert.throws(() => bigBytes.buildMeasuredInput(c, fits, p, plan), /ENVELOPE_BYTE_BUDGET/);
});


test("fresh physical fitting requires exact arrival plan hash before base fitting", () => {
  const { p, c, raw, metrics } = trace();
  for (const value of [undefined, null, "bad", "0".repeat(64), createArrivalPlan({ ...c, seed: 43 }).sha256]) {
    const wrong = { ...raw, arrivalPlanSha256: value };
    if (value === undefined) delete wrong.arrivalPlanSha256;
    assert.throws(() => fitCellV3(wrong, metrics, c, p), /RAW_PLAN_HASH_LINEAGE/);
  }
  // No fixture trace is needed to reach the hash refusal: the guard precedes base fitting.
  assert.throws(() => fitCellV3({ ...raw, arrivalPlanSha256: "0".repeat(64) }, null, c, p), /RAW_PLAN_HASH_LINEAGE/);
  assert.doesNotThrow(() => fitCellV3(raw, metrics, c, p));
});

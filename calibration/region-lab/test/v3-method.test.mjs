import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { arrivalOffsets } from "../lib/collector.mjs";
import { fitEmpiricalProcessing } from "../lib/empirical-fit.mjs";
import * as method from "../lib/v3-method.mjs";

// All traces/profiles below are synthetic. Only protocol configuration is read.
const protocol = () => JSON.parse(fs.readFileSync(new URL("../protocol.v3.corrected.proposed.json", import.meta.url)));
const clone = structuredClone;
const fit = (values = Array(200).fill(10)) => fitEmpiricalProcessing(values);
const ids = { single: ["controller", "app", "db"], replicas: ["controller", "db", "app-1", "app-2"],
  pool: ["controller", "app", "db"], cache: ["controller", "app", "cache", "backend", "db"],
  queue: ["controller", "app", "db", "queue", "worker", "queue-ack"],
  external: ["controller", "app", "db", "quota", "external"], failover: ["controller", "db", "primary"] };
function profiles(p = protocol()) {
  return method.initialFitCells(p).map((c) => ({ format: "stressforge-region-fitted-profile-v1", methodVersion: 3,
    caseId: c.id, family: c.family, seed: c.seed, rps: c.rps, sourceKind: "controlled-physical-fixture",
    rawSha256: "a".repeat(64), metricsSha256: "b".repeat(64),
    stages: Object.fromEntries((c.fixture.forceEntry === "fallback" ? ["controller", "db", "fallback"] : ids[c.family]).map((id) => [id, fit()])),
    channels: Object.fromEntries((c.family === "failover" ? ["observation", "proxyRequest", "proxyResponse"] : ["observation"]).map((id) => [id, fit()])) }));
}
function trace(family = "single", fallback = false) {
  const p = protocol();
  const cell = method.initialFitCells(p).find((c) => c.family === family && (c.fixture.forceEntry === "fallback") === fallback);
  const plan = method.createArrivalPlan(cell);
  const raw = { kind: "physical-http-measurement-v1", config: { ...cell.timing, rps: cell.rps, seed: cell.seed, arrival: "poisson" },
    records: plan.roots.map((r) => ({ ...r, sentMs: r.scheduledMs + 1, completedMs: r.scheduledMs + 25,
      status: "success", statusCode: family === "queue" ? 202 : 200 })) };
  const metrics = { family, validity: { rootIdsValid: true, recordingComplete: true, requestLimitReached: false },
    elapsedMs: 1000000, stageRecords: raw.records.flatMap((r) => {
      const start = r.scheduledMs + 100000;
      const spans = [{ rootId: r.id, nodeId: "http-boundary", kind: "server-pre-end", processingMs: null,
        startedMs: start, completedMs: start + 20, statusCode: r.statusCode }];
      if (family === "failover") spans.push(
        { rootId: r.id, nodeId: "proxy", kind: "application-proxy-request-delay", processingMs: null, startedMs: start + 1, completedMs: start + 3 },
        { rootId: r.id, nodeId: "proxy", kind: "application-proxy-response-delay", processingMs: null, startedMs: start + 15, completedMs: start + 18 });
      return spans;
    }) };
  return { p, cell, raw, metrics };
}
const extra = (t) => method.fitExtraChannels(t.raw, t.metrics, t.cell, t.p);
const eligible = (t) => t.raw.records.find((r) => r.scheduledMs >= t.cell.timing.warmupMs);
const boundary = (t, r = eligible(t)) => t.metrics.stageRecords.find((s) => s.rootId === r.id && s.kind === "server-pre-end");

test("strict method identity and fixed insertion-order plan SHA match exact physical offsets", () => {
  const p = protocol();
  assert.equal(method.isV3(p), true);
  assert.equal(method.isV3({ ...p, format: "stressforge-region-calibration-protocol-v1" }), false);
  assert.equal(method.isV3(null), false);
  const c = method.initialFitCells(p)[0];
  const plan = method.createArrivalPlan(c);
  const { sha256, ...payload } = plan;
  assert.deepEqual(Object.keys(payload), ["format", "cellId", "phase", "rps", "seed", "warmupMs", "durationMs", "roots"]);
  assert.equal(plan.format, "stressforge-region-arrival-plan-v3");
  assert.equal(sha256, createHash("sha256").update(JSON.stringify(payload)).digest("hex"));
  assert.deepEqual(plan.roots.map((r) => r.scheduledMs), arrivalOffsets({ rps: c.rps, seed: c.seed, durationMs: 40000, maxRequests: 50000 }));
  const copy = method.validateArrivalPlan(clone(plan), c);
  assert.notEqual(copy, plan);
  assert.ok(Object.isFrozen(copy.roots[0]));
  assert.throws(() => { copy.roots[0].scheduledMs = 4; }, TypeError);
});

test("plan validation rejects corrupt hashes, binding, root IDs, ties, missing/tampered roots and extra keys", () => {
  const c = method.initialFitCells(protocol())[0], plan = method.createArrivalPlan(c);
  for (const mutate of [
    (v) => { v.sha256 = "0".repeat(64); }, (v) => { v.cellId += "-wrong"; }, (v) => { v.phase = "heldout"; },
    (v) => { v.rps += 1; }, (v) => { v.seed = 43; }, (v) => { v.warmupMs++; }, (v) => { v.durationMs++; },
    (v) => { v.roots[0].id = "0"; }, (v) => { v.roots[1].scheduledMs = v.roots[0].scheduledMs; },
    (v) => { v.roots.pop(); }, (v) => { delete v.roots[0]; }, (v) => { v.roots[0].extra = 1; }, (v) => { v.extra = 1; },
    (v) => { v.roots[0].scheduledMs += 0.000001; },
  ]) { const v = clone(plan); mutate(v); assert.throws(() => method.validateArrivalPlan(v, c)); }
  const forged = clone(plan); forged.roots[0].scheduledMs++;
  const { sha256, ...payload } = forged; forged.sha256 = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  assert.throws(() => method.validateArrivalPlan(forged, c));
});

test("plan refuses root/rate/time/seed budget excess without thinning or rounding", () => {
  const c = method.initialFitCells(protocol())[0];
  for (const change of [{ rps: 0 }, { rps: 20001 }, { rps: 20000 }, { seed: -1 }, { seed: 1.5 },
    { timing: { warmupMs: -1, durationMs: 10 } }, { timing: { warmupMs: 0, durationMs: 3600001 } },
    { arrival: "constant_rate" }]) assert.throws(() => method.createArrivalPlan({ ...c, ...change }));
});

test("fresh initial fitting matrix has eight healthy immutable fits; pilots use only exact operational cases", () => {
  const p = protocol(), cells = method.initialFitCells(p), pilots = method.pilotCells(p);
  assert.equal(cells.length, 8); assert.equal(pilots.length, 8);
  assert.deepEqual(cells.map((c) => c.seed), [41, 41, 41, 41, 41, 41, 41, 43]);
  assert.equal(cells[7].fixture.forceEntry, "fallback");
  assert.ok(cells.every((c) => c.phase === "fit" && c.fixture.outageDurationMs === 0));
  assert.equal(new Set(pilots.map((c) => c.cellId)).size, 8);
  assert.deepEqual(pilots.map((c) => [c.family, c.rps, c.seed]), [
    ["replicas", 220, 202], ["replicas", 220, 303], ["pool", 220, 202], ["pool", 220, 303],
    ["cache", 200, 202], ["cache", 200, 303], ["cache", 550, 202], ["cache", 550, 303]]);
  assert.ok(pilots.every((c) => c.phase === "pilot" && c.fixture.outageDurationMs === 0));
  assert.ok(Object.isFrozen(cells[0].fixture)); assert.ok(Object.isFrozen(pilots[0].timing));
  p.familyCases[0].fit.seed = 11; assert.throws(() => method.initialFitCells(p));
});

test("observation channels fit every measured sent root; warmup is excluded, 202 uses foreground pre-end", () => {
  for (const family of ["single", "queue"]) {
    const t = trace(family), r = extra(t);
    assert.deepEqual(Object.keys(r), ["observation"]);
    assert.equal(r.observation.samples, t.raw.records.filter((v) => v.scheduledMs >= 10000).length);
    assert.deepEqual(r.observation, fit(t.raw.records.filter((v) => v.scheduledMs >= 10000).map((v) => (v.completedMs - v.scheduledMs) - 20)));
    assert.ok(r.observation.demand.samplesMs.every((v) => Math.abs(v - 5) < 1e-9));
    assert.ok(Object.isFrozen(r.observation.demand.samplesMs));
  }
});

test("healthy primary and fallback fit actual directional proxies once, nested in full observation boundary", () => {
  for (const fallback of [false, true]) {
    const t = trace("failover", fallback), r = extra(t);
    assert.deepEqual(Object.keys(r), ["observation", "proxyRequest", "proxyResponse"]);
    assert.deepEqual(r.observation, fit(t.raw.records.filter((v) => v.scheduledMs >= 10000).map((v) => (v.completedMs - v.scheduledMs) - 20))); assert.equal(r.proxyRequest.meanMs, 2); assert.equal(r.proxyResponse.meanMs, 3);
    assert.equal(r.proxyResponse.samples, r.observation.samples);
  }
});

test("one invalid client/root/config/fixture/residual invalidates complete fit; nothing clipped or filtered", () => {
  for (const mutate of [
    (t) => { eligible(t).status = "timeout"; }, (t) => { eligible(t).statusCode = 503; },
    (t) => { delete eligible(t).statusCode; }, (t) => { eligible(t).statusCode = "200"; },
    (t) => { eligible(t).completedMs = eligible(t).scheduledMs + 19; },
    (t) => { eligible(t).completedMs = NaN; }, (t) => { boundary(t).completedMs = Infinity; },
    (t) => { boundary(t).completedMs = boundary(t).startedMs - 1; },
    (t) => { boundary(t).statusCode = 202; }, (t) => { boundary(t).processingMs = 20; },
    (t) => { boundary(t).nodeId = "controller"; }, (t) => { boundary(t).rootId = "4"; },
    (t) => { t.metrics.stageRecords.push(clone(boundary(t))); },
    (t) => { t.metrics.stageRecords = t.metrics.stageRecords.filter((s) => s !== boundary(t)); },
    (t) => { t.metrics.stageRecords.push({ ...boundary(t), rootId: 50000 }); },
    (t) => { t.raw.records[0].scheduledMs += 0.00001; }, (t) => { t.raw.records[0].id = "0"; },
    (t) => { t.raw.records.pop(); }, (t) => { t.raw.config.seed = 11; },
    (t) => { t.metrics.validity.recordingComplete = false; }, (t) => { t.metrics.family = "cache"; },
    (t) => { t.cell = { ...t.cell, phase: "heldout" }; },
  ]) { const t = trace(); mutate(t); assert.throws(() => extra(t)); }
});

test("proxy identity, multiplicity, ordering and nesting are mandatory for each eligible root", () => {
  for (const mutate of [
    (t) => { t.metrics.stageRecords = t.metrics.stageRecords.filter((s) => !(s.rootId === eligible(t).id && s.kind === "application-proxy-request-delay")); },
    (t) => { t.metrics.stageRecords.push(clone(t.metrics.stageRecords.find((s) => s.kind === "application-proxy-response-delay"))); },
    (t) => { t.metrics.stageRecords.find((s) => s.rootId === eligible(t).id && s.kind === "application-proxy-response-delay").completedMs = boundary(t).completedMs + 1; },
  ]) { const t = trace("failover"); mutate(t); assert.throws(() => extra(t)); }
});

test("extra channel sample minimum/maximum and all-zero unresolved data cannot be bypassed", () => {
  const t = trace();
  for (const r of t.raw.records) { r.completedMs = r.scheduledMs + 20; const b = boundary(t, r); b.startedMs = 0; b.completedMs = r.completedMs - r.scheduledMs; }
  assert.throws(() => extra(t), /ALL_ZERO/);
  const short = trace();
  let n = 0; for (const r of short.raw.records) if (r.scheduledMs >= 10000 && ++n > 199) r.sentMs = null;
  assert.throws(() => extra(short), /SAMPLE_COUNT/);
  assert.throws(() => fit(Array(10001).fill(1)), /SAMPLE_COUNT/);
});

test("v3 profile validation checks all stats, fixed channel presence, identity, fresh seeds and combined budgets", () => {
  const ps = profiles(); assert.equal(method.validateV3Profiles(ps), true);
  for (const mutate of [
    (v) => { v[0].methodVersion = 2; }, (v) => { v[0].seed = 11; }, (v) => { v[0].rawSha256 = "bad"; },
    (v) => { v[0].caseId = "phantom-fit"; }, (v) => { v[0].family = "phantom"; },
    (v) => { delete v[0].channels.observation; }, (v) => { v[0].channels.proxyRequest = fit(); },
    (v) => { delete v[6].channels.proxyRequest; }, (v) => { v[0].stages.phantom = fit(); },
    (v) => { v[0].channels.observation.samples++; }, (v) => { v[0].channels.observation.meanMs++; },
    (v) => { v[0].channels.observation.coefficientOfVariation++; },
    (v) => { v[0].channels.observation.sampleSha256 = "bad"; },
    (v) => { v[0].channels.observation.demand.samplesMs[0] = -1; },
    (v) => { v[0].channels.observation.demand.samplesMs[0] = 60001; },
    (v) => { delete v[0].channels.observation.demand.samplesMs[0]; },
    (v) => { v[0].channels.observation.demand = { kind: "constant", valueMs: 1 }; },
    (v) => { v[1] = clone(v[0]); },
    (v) => { for (const k of Object.keys(v[4].stages)) v[4].stages[k] = fit(Array(10000).fill(10)); },
  ]) { const v = clone(ps); mutate(v); assert.throws(() => method.validateV3Profiles(v)); }
});

test("all 96 validation cells use fresh repetitions and shared references from fresh stage means", () => {
  const p = protocol(), ps = profiles(p);
  ps.find((v) => v.family === "replicas").stages["app-2"] = fit(Array(200).fill(20));
  ps.find((v) => v.family === "pool").stages.db = fit(Array(200).fill(25));
  const derived = method.deriveValidationCells(p, ps);
  assert.equal(derived.cells.length, 96);
  assert.equal(derived.cells.filter((c) => c.phase === "heldout").length, 42);
  assert.equal(derived.cells.filter((c) => c.phase === "saturation").length, 54);
  assert.equal(derived.references.single.referenceRps, 100);
  assert.equal(derived.references.replicas.referenceRps, 100); // slowest partition, not sum
  assert.equal(derived.references.pool.referenceRps, 80);
  for (const c of derived.cells) {
    assert.ok([1103, 2207, 3301].includes(c.seed));
    const plan = method.createArrivalPlan(c); assert.equal(method.validateArrivalPlan(plan, c).sha256, plan.sha256);
    if (c.phase === "saturation") assert.equal(c.rps, c.relativeLoad * derived.references[c.family].referenceRps);
  }
  assert.ok(Object.isFrozen(derived.cells[0].fixture));
  assert.ok(Object.isFrozen(derived.references.pool.absoluteRps));
});

test("derivation refuses original conflicting seeds, partial/phantom profiles, changed rungs, excess rates and root budgets", () => {
  const original = JSON.parse(fs.readFileSync(new URL("../protocol.v3.proposed.json", import.meta.url)));
  assert.throws(() => method.deriveValidationCells(original, profiles()), /GENERATIVE_RULE/);
  for (const mutate of [
    (p, ps) => { ps.pop(); }, (p, ps) => { ps[0].seed = 101; },
    (p, ps) => { ps[0].rps++; }, (p) => { p.repetitions[0] = 101; },
    (p) => { p.saturation.relativeLoads[0] = 0.6; },
    (p, ps) => { ps[0].stages.app = fit(Array(200).fill(0.0001)); },
    (p) => { p.saturation.durationMs = 3600000; },
    (p) => { p.familyCases[0].heldout[0].rps = p.familyCases[0].fit.rps; },
  ]) { const p = protocol(), ps = profiles(p); mutate(p, ps); assert.throws(() => method.deriveValidationCells(p, ps)); }
});

test("pilot gate preserves collection validity and rejects any first transport error; intentional deadlines allow late errors", () => {
  const obs = () => ({ validity: { valid: true }, raw: { transport: { diagnosticsVersion: 1, lateErrorsByCode: { ECONNRESET: 1 } },
    records: [{ transportDiagnostic: { terminalSource: "deadline", socketAssigned: true, connected: true, reusedSocket: false, writeFinished: true, errorCode: null, errorSyscall: null }, status: "timeout" },
      { transportDiagnostic: { terminalSource: "response_end", socketAssigned: true, connected: true, reusedSocket: false, writeFinished: true, errorCode: null, errorSyscall: null }, status: "rejected", statusCode: 503 }] } });
  assert.deepEqual(method.pilotValidity(obs()), { valid: true, reasons: [] });
  for (const source of ["request_create_error", "request_error", "response_error"]) {
    const v = obs(); v.raw.records[0].transportDiagnostic.terminalSource = source;
    assert.equal(method.pilotValidity(v).valid, false);
  }
  for (const mutate of [(v) => { v.validity.valid = false; }, (v) => { delete v.raw.records[0].transportDiagnostic; },
    (v) => { delete v.raw.records[0].transportDiagnostic.connected; }, (v) => { delete v.raw.transport; }, (v) => { delete v.raw.records; }]) {
    const v = obs(); mutate(v); assert.equal(method.pilotValidity(v).valid, false);
  }
  assert.equal(method.pilotValidity(null).valid, false);
});

test("in-memory negative-residual mutation is detected without modifying production files", async () => {
  const url = new URL("../lib/v3-method.mjs", import.meta.url);
  const source = fs.readFileSync(url, "utf8");
  const changed = source.replace("const residual = (r.completedMs - r.scheduledMs) - (boundary.completedMs - boundary.startedMs);",
    "const residual = Math.abs((r.completedMs - r.scheduledMs) - (boundary.completedMs - boundary.startedMs));")
    .replaceAll('"./collector.mjs"', JSON.stringify(new URL("../lib/collector.mjs", import.meta.url).href))
    .replaceAll('"./empirical-fit.mjs"', JSON.stringify(new URL("../lib/empirical-fit.mjs", import.meta.url).href));
  assert.notEqual(changed, source);
  const mutated = await import("data:text/javascript;base64," + Buffer.from(changed).toString("base64"));
  const t = trace(); eligible(t).completedMs = eligible(t).scheduledMs + 19;
  assert.throws(() => extra(t), /RESIDUAL/);
  // The strict contract assertion fails against the faulty implementation.
  assert.throws(() => assert.throws(() => mutated.fitExtraChannels(t.raw, t.metrics, t.cell, t.p)), assert.AssertionError);
});



test("channel fitter retains original sample hash and tiny/zero/tail values exactly", () => {
  const t = trace();
  let counter = 0;
  const residuals = [];
  for (const r of t.raw.records) {
    const b = boundary(t, r);
    // Use one clock origin and exact subtraction; preserve IEEE values without rounding.
    b.startedMs = r.scheduledMs;
    b.completedMs = r.scheduledMs + 1;
    const wanted = [0, 0.0002, 5, 40000][counter++ % 4];
    r.completedMs = b.completedMs + wanted;
    const actual = (r.completedMs - r.scheduledMs) - (b.completedMs - b.startedMs);
    if (r.scheduledMs >= 10000) residuals.push(actual);
  }
  const fitted = extra(t).observation;
  assert.deepEqual(fitted, fit(residuals));
  assert.ok(fitted.demand.samplesMs.includes(0));
  assert.ok(fitted.demand.samplesMs.some((v) => v > 0 && v < 0.001));
  assert.ok(fitted.demand.samplesMs.includes(40000));
  const bad = clone(t); eligible(bad).completedMs += 60001;
  assert.throws(() => extra(bad), /RESIDUAL/);
});

test("all channel stats must be canonical and bounded; combined profile sample limit is inclusive", () => {
  const ps = profiles();
  const single = ps[0];
  for (const k of Object.keys(single.stages)) single.stages[k] = fit(Array(10000).fill(1));
  single.channels.observation = fit(Array(10000).fill(1));
  assert.equal(method.validateV3Profiles([single]), true); // 40000 total
  const bad = profiles();
  const s = bad[0].channels.observation;
  Object.assign(s, fit(Array.from({ length: 200 }, (_, i) => i)));
  [s.demand.samplesMs[0], s.demand.samplesMs[1]] = [s.demand.samplesMs[1], s.demand.samplesMs[0]];
  assert.throws(() => method.validateV3Profiles(bad), /INTEGRITY/);
  bad[0].channels.observation = fit(Array(200).fill(1));
  bad[0].channels.observation.demand.samplesMs[0] = NaN;
  assert.throws(() => method.validateV3Profiles(bad), /DOMAIN/);
  const phantom = profiles();
  for (let i = 0; i < 33; i++) phantom[0].channels[`phantom-${i}`] = fit();
  assert.throws(() => method.validateV3Profiles(phantom), /CHANNELS/);
});

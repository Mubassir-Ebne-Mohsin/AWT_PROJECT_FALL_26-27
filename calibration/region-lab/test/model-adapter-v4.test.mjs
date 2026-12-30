import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { contentHash } from "../lib/protocol.mjs";
import { fitEmpiricalProcessing } from "../lib/empirical-fit.mjs";
import { initialFitCells, createArrivalPlan } from "../lib/v3-method.mjs";
import { fitCellV3, buildMeasuredInput } from "../lib/model-adapter-v3.mjs";

import * as method from "../lib/v4-method.mjs";
import * as adapter from "../lib/model-adapter-v4.mjs";

// Configuration only; every raw/metrics/profile vector below is synthetic.
// The actual lifecycle validator, fitting/mapping and existing built engine run.
const protocol = () => JSON.parse(fs.readFileSync(new URL("../protocol.v4.proposed.json", import.meta.url)));
const view = (p) => ({ ...p, id: "region-lab-controlled-fixtures-v3-latency-paired",
  format: "stressforge-region-calibration-protocol-v3" });
const ids = { single: ["controller", "app", "db"], replicas: ["controller", "db", "app-1", "app-2"],
  pool: ["controller", "app", "db"], cache: ["controller", "app", "cache", "backend", "db"],
  queue: ["controller", "app", "db", "queue", "worker", "queue-ack"],
  external: ["controller", "app", "db", "quota", "external"], failover: ["controller", "db", "primary"] };
function profiles(p) {
  const fit = (v) => fitEmpiricalProcessing(Array(200).fill(v));
  return method.initialFitCellsV4(p).map((c) => ({ format: "stressforge-region-fitted-profile-v1", methodVersion: 4,
    caseId: c.id, family: c.family, seed: c.seed, rps: c.rps, sourceKind: "controlled-physical-fixture",
    rawSha256: "a".repeat(64), metricsSha256: "b".repeat(64),
    stages: Object.fromEntries((c.fixture.forceEntry === "fallback" ? ["controller", "db", "fallback"] : ids[c.family]).map((id) => [id, fit(0.1)])),
    channels: { observation: fit(2), ...(c.family === "failover" ? { proxyRequest: fit(5), proxyResponse: fit(9) } : {}) } }));
}
function cell(p, family = "single") {
  const row = p.familyCases.find((r) => r.family === family), entry = row.heldout[0];
  return { ...entry, cellId: entry.id + "-seed1103", phase: "heldout", family, seed: 1103, rps: 30,
    timing: { warmupMs: 100, durationMs: 1000, deadlineMs: 100, drainMs: 100 }, fixture: { ...row.fixture } };
}
function trace() {
  const p = protocol(), c = initialFitCells(view(p))[0], plan = createArrivalPlan(c);
  const records = plan.roots.map((r) => ({ ...r, sentMs: r.scheduledMs + 0.1,
    completedMs: r.scheduledMs + 2, status: "success", statusCode: 200 }));
  const raw = { kind: "physical-http-measurement-v1", calibrationTransportVersion: 4,
    arrivalPlanSha256: plan.sha256, config: { ...c.timing, rps: c.rps, seed: c.seed, arrival: p.arrival, maxOutstandingRequests: 1000, maxOutstandingTransportRequests: 1000 },
    clock: { sessionAnchor: "fixture-begin-ack", schedulePreparedBeforeBegin: true, uncertaintyBoundMs: 0.1 },
    records, memory: Array.from({ length: 44 }, (_, i) => ({ elapsedMs: i * 1000, availableMiB: 8192 })),
    elapsedMs: 43000, transport: { oversizedResponses: 0 }, collectorFailure: null };
  const metrics = { family: c.family, elapsedMs: 43000,
    validity: { rootIdsValid: true, recordingComplete: true, requestLimitReached: false },
    completions: records.map((r) => ({ rootId: r.id, kind: "http", status: 200 })),
    stageRecords: records.flatMap((r) => [
      ...["controller", "app", "db"].map((nodeId, i) => ({ rootId: r.id, nodeId, kind: "synthetic-processing",
        startedMs: r.sentMs + i * 0.0002, completedMs: r.sentMs + i * 0.0002 + 0.0001, processingMs: 0.0001, queueWaitMs: 0 })),
      { rootId: r.id, nodeId: "http-boundary", kind: "server-pre-end", startedMs: r.sentMs,
        completedMs: r.sentMs + 1, processingMs: null, statusCode: 200 },
    ]) };
  for (const r of records) {
    r.transportDiagnostic = { socketAssigned: true, connected: true, reusedSocket: false,
      writeFinished: true, terminalSource: "response_end", errorCode: null, errorSyscall: null };
    r.transportLifecycle = { admitted: true, startedMs: r.scheduledMs + 0.05,
      endedMs: r.completedMs, terminalSource: "response_end", httpStatusCode: 200,
      errorCode: null, errorSyscall: null,
      cutoffAtMs: Math.min(r.scheduledMs + c.timing.deadlineMs + c.timing.drainMs, 43000) };
  }
  const events = records.flatMap((r) => [[r.transportLifecycle.startedMs, 1], [r.completedMs, -1]])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let occupancy = 0, peak = 0;
  for (const [, delta] of events) { occupancy += delta; peak = Math.max(peak, occupancy); }
  Object.assign(raw.transport, { method: "bounded-late-response-drain-v1",
    maxPending: peak, maxTransportPending: peak, responseBytes: 0, diagnosticsVersion: 1,
    errorsByCode: {}, lateErrorsByCode: {}, terminals: { response_end: records.length },
    remainingTransportRequests: 0, remainingClientObservations: 0,
    hiddenAgentQueueObserved: 0, postTerminalWrites: 0 });
  return { p, c, raw, metrics };
}
test("synchronous method4 fitting requires lifecycle before reusing full v3 fit and hashes actual raw", () => {
  const { p, c, raw, metrics } = trace(), before = contentHash({ p, c, raw, metrics });
  const fit = adapter.fitCellV4(raw, metrics, c, p), base = fitCellV3(raw, metrics, c, view(p));
  assert.equal(typeof fit.then, "undefined");
  assert.equal(fit.methodVersion, 4);
  assert.equal(fit.format, "stressforge-region-fitted-profile-v1");
  assert.deepEqual(fit.stages, base.stages); assert.deepEqual(fit.channels, base.channels);
  assert.equal(fit.rawSha256, contentHash(raw)); assert.equal(fit.metricsSha256, contentHash(metrics));
  assert.equal(method.validateV4Profiles([fit]), true);
  assert.equal(contentHash({ p, c, raw, metrics }), before);
  assert.throws(() => adapter.fitCellV4({ ...raw, calibrationTransportVersion: 3 }, null, c, p), /TRANSPORT_LIFECYCLE/);
  const old = structuredClone(raw); delete old.records[0].transportLifecycle;
  assert.throws(() => adapter.fitCellV4(old, metrics, c, p), /TRANSPORT_LIFECYCLE/);
});
test("v4 fitting retains raw/config/plan/root/clock/processing/physical-boundary rejection", () => {
  for (const mutate of [
    (t) => { t.raw.kind = "synthetic"; },
    (t) => { t.raw.arrivalPlanSha256 = "0".repeat(64); },
    (t) => { t.raw.config.seed++; },
    (t) => { t.raw.records[0].scheduledMs++; },
    (t) => { t.raw.records[0].id = 99999; },
    (t) => { t.raw.clock.schedulePreparedBeforeBegin = false; },
    (t) => { t.metrics.validity.rootIdsValid = false; },
    (t) => { t.metrics.stageRecords = t.metrics.stageRecords.filter((s) => s.nodeId !== "db"); },
    (t) => { t.metrics.stageRecords = t.metrics.stageRecords.filter((s) => s.nodeId !== "http-boundary"); },
    (t) => { t.raw.records.find((r) => r.scheduledMs >= 10000).completedMs -= 1.5; },
    (t) => { t.c = { ...t.c, phase: "heldout" }; },
  ]) { const t = trace(); mutate(t); assert.throws(() => adapter.fitCellV4(t.raw, t.metrics, t.c, t.p)); }
});
test("all v4 family mappings retain exact v3 input/channels while hashing actual protocol and method4 fits", () => {
  const p = protocol(), fits = profiles(p), before = contentHash({ p, fits });
  for (const family of Object.keys(ids)) {
    const c = cell(p, family), plan = createArrivalPlan(c);
    const envelope = adapter.buildMeasuredInputV4(c, fits, p, plan);
    const legacy = buildMeasuredInput(c, fits.map((f) => ({ ...f, methodVersion: 3 })), view(p), plan);
    assert.equal(envelope.format, "stressforge-region-measured-calibration-v3");
    assert.deepEqual(envelope.input, legacy.input); assert.deepEqual(envelope.clientChannels, legacy.clientChannels);
    assert.deepEqual(envelope.arrivalPlan, legacy.arrivalPlan);
    assert.equal(envelope.protocolSemanticSha256, contentHash(p)); assert.notEqual(envelope.protocolSemanticSha256, legacy.protocolSemanticSha256);
    assert.equal(envelope.frozenFitSha256, contentHash(fits)); assert.notEqual(envelope.frozenFitSha256, legacy.frozenFitSha256);
  }
  assert.equal(contentHash({ p, fits }), before);
});
test("v4 builder refuses legacy profiles/protocol, misregistration, missing channels and corrupt plan", () => {
  const p = protocol(), fits = profiles(p), c = cell(p), plan = createArrivalPlan(c);
  for (const mutate of [
    (f) => { f[0].methodVersion = 3; }, (f) => { f[0].rps++; },
    (f) => { f[0].format = "stressforge-region-fitted-profile-v4"; },
    (f) => { delete f[0].channels.observation; }, (f) => { f.push(f[0]); }, (f) => { f.shift(); },
  ]) { const f = structuredClone(fits); mutate(f); assert.throws(() => adapter.buildMeasuredInputV4(c, f, p, plan)); }
  assert.throws(() => adapter.buildMeasuredInputV4(c, fits, view(p), plan), /PROTOCOL/);
  assert.throws(() => adapter.buildMeasuredInputV4(c, fits, p, { ...plan, sha256: "0".repeat(64) }));
  const pilot = { ...c, phase: "pilot" };
  assert.throws(() => adapter.buildMeasuredInputV4(pilot, fits, p, createArrivalPlan(pilot)), /PILOT/);
});
test("predictV4 delegates actual v4 envelope to unchanged shared capture with calibrationMethodVersion4", () => {
  const p = protocol(), fits = profiles(p), c = cell(p), plan = createArrivalPlan(c);
  const prediction = adapter.predictV4(c, fits, p, plan);
  assert.equal(prediction.kind, "numerical-prediction-not-measurement");
  assert.equal(prediction.result.engineVersion, "region-lab-calibration-measured-v3");
  assert.equal(prediction.result.calibrationProvenance.protocolSemanticSha256, contentHash(p));
  assert.equal(prediction.result.calibrationProvenance.frozenFitSha256, contentHash(fits));
  assert.equal(prediction.calibrationMethodVersion, 4);
  assert.deepEqual(prediction.records.map((r) => r.id), plan.roots.filter((r) => r.scheduledMs >= c.timing.warmupMs).map((r) => r.id));
  assert.equal(prediction.inputSha256, contentHash(prediction.input));
  assert.deepEqual(prediction.input, adapter.buildMeasuredInputV4(c, fits, p, plan));
});
test("protocol and fit provenance is sensitive to actual v4 evidence beyond the base mapping", () => {
  const p = protocol(), fits = profiles(p), c = cell(p), plan = createArrivalPlan(c);
  const original = adapter.buildMeasuredInputV4(c, fits, p, plan);
  const changedProtocol = structuredClone(p); changedProtocol.physicalTransport.interpretation += " test";
  const changedFit = structuredClone(fits); changedFit[0].rawSha256 = "c".repeat(64);
  const a = adapter.buildMeasuredInputV4(c, fits, changedProtocol, plan);
  const b = adapter.buildMeasuredInputV4(c, changedFit, p, plan);
  assert.notEqual(a.protocolSemanticSha256, original.protocolSemanticSha256);
  assert.notEqual(b.frozenFitSha256, original.frozenFitSha256);
  assert.deepEqual(a.input, original.input); assert.deepEqual(b.input, original.input);
});

test("actual lifecycle rejects missing/forged/unbounded v4 evidence before fitting", () => {
  for (const mutate of [
    (r) => { delete r.calibrationTransportVersion; },
    (r) => { delete r.records[0].transportLifecycle; },
    (r) => { r.records[0].transportLifecycle.cutoffAtMs++; },
    (r) => { r.records[0].transportLifecycle.endedMs = NaN; },
    (r) => { r.records[0].transportLifecycle.startedMs = -1; },
    (r) => { r.records[0].transportLifecycle.httpStatusCode = 503; },
    (r) => { r.records[0].transportDiagnostic.writeFinished = false; },
    (r) => { r.config.maxOutstandingTransportRequests = 999; },
    (r) => { r.transport.remainingTransportRequests = 1; },
    (r) => { r.transport.remainingClientObservations = 1; },
    (r) => { r.transport.hiddenAgentQueueObserved = 1; },
    (r) => { r.transport.postTerminalWrites = 1; },
    (r) => { r.transport.maxTransportPending = 1001; },
    (r) => { r.transport.maxPending = 0; },
    (r) => { r.transport.terminals.response_end--; },
    (r) => { r.transport.oversizedResponses = 1; },
    (r) => { r.elapsedMs = 42999; },
  ]) { const t = trace(); mutate(t.raw); assert.throws(() => adapter.fitCellV4(t.raw, t.metrics, t.c, t.p), /TRANSPORT_LIFECYCLE/); }
});

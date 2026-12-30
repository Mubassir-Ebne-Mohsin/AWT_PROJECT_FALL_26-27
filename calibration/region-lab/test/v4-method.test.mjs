import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { contentHash } from "../lib/protocol.mjs";
import { fitEmpiricalProcessing } from "../lib/empirical-fit.mjs";
import * as v3 from "../lib/v3-method.mjs";

import * as method from "../lib/v4-method.mjs";

// Configuration only; all profiles/observations are synthetic.
const protocol = () => JSON.parse(fs.readFileSync(new URL("../protocol.v4.proposed.json", import.meta.url)));
const view = (p) => ({ ...p, id: "region-lab-controlled-fixtures-v3-latency-paired",
  format: "stressforge-region-calibration-protocol-v3" });
const ids = { single: ["controller", "app", "db"], replicas: ["controller", "db", "app-1", "app-2"],
  pool: ["controller", "app", "db"], cache: ["controller", "app", "cache", "backend", "db"],
  queue: ["controller", "app", "db", "queue", "worker", "queue-ack"],
  external: ["controller", "app", "db", "quota", "external"], failover: ["controller", "db", "primary"] };
function profiles(p) {
  const fitted = fitEmpiricalProcessing(Array(200).fill(10));
  return method.initialFitCellsV4(p).map((c) => ({ format: "stressforge-region-fitted-profile-v1", methodVersion: 4,
    caseId: c.id, family: c.family, seed: c.seed, rps: c.rps, sourceKind: "controlled-physical-fixture",
    rawSha256: "a".repeat(64), metricsSha256: "b".repeat(64),
    stages: Object.fromEntries((c.fixture.forceEntry === "fallback" ? ["controller", "db", "fallback"] : ids[c.family]).map((id) => [id, fitted])),
    channels: Object.fromEntries((c.family === "failover" ? ["observation", "proxyRequest", "proxyResponse"] : ["observation"]).map((id) => [id, fitted])) }));
}

test("v4 identity is exact; v3 identity is never accepted", () => {
  const p = protocol();
  assert.equal(method.isV4(p), true);
  for (const bad of [null, {}, view(p), { ...p, id: "v4" }, { ...p, format: "v3" }]) {
    assert.equal(method.isV4(bad), false);
    assert.throws(() => method.initialFitCellsV4(bad), /V4_PROTOCOL_REQUIRED/);
    assert.throws(() => method.pilotCellsV4(bad), /V4_PROTOCOL_REQUIRED/);
  }
});
test("v4 pilot/fitting cells and arrival plans retain exact original seeds/rates/timing", () => {
  const p = protocol(), before = contentHash(p);
  for (const [make, base] of [[method.pilotCellsV4, v3.pilotCells], [method.initialFitCellsV4, v3.initialFitCells]]) {
    const cells = make(p), legacy = base(view(p));
    assert.deepEqual(cells, legacy);
    assert.equal(cells.length, 8);
    assert.ok(Object.isFrozen(cells[0].fixture));
    for (let i = 0; i < cells.length; i++)
      assert.deepEqual(v3.createArrivalPlan(cells[i]), v3.createArrivalPlan(legacy[i]));
  }
  assert.equal(contentHash(p), before);
  const changed = structuredClone(p); changed.familyCases[0].fit.seed = 11;
  assert.throws(() => method.initialFitCellsV4(changed));
});
test("method4 profiles retain stable v1 format and all v3 statistic/lineage guards", () => {
  const p = protocol(), fits = profiles(p), before = contentHash(fits);
  assert.equal(method.validateV4Profiles(fits), true);
  for (const mutate of [
    (f) => { f[0].methodVersion = 3; }, (f) => { f[0].methodVersion = 2; },
    (f) => { f[0].format = "stressforge-region-fitted-profile-v4"; },
    (f) => { f[0].rawSha256 = "bad"; }, (f) => { f[0].metricsSha256 = null; },
    (f) => { f[0].seed = 202; }, (f) => { f[0].channels = {}; },
    (f) => { f[0].stages = {}; }, (f) => { f.push(f[0]); },
    (f) => { delete f[0]; }, (f) => { f[0] = null; },
    (f) => { f[0].channels.observation.demand.samplesMs[0] = -1; },
  ]) { const f = structuredClone(fits); mutate(f); assert.throws(() => method.validateV4Profiles(f)); }
  for (const value of [[], null, {}]) assert.throws(() => method.validateV4Profiles(value));
  assert.equal(contentHash(fits), before);
});
test("v4 derived validation has unchanged 42 heldout/54 saturation cells and references", () => {
  const p = protocol(), fits = profiles(p), before = contentHash({ p, fits });
  const result = method.deriveValidationCellsV4(p, fits);
  const legacy = v3.deriveValidationCells(view(p), fits.map((f) => ({ ...f, methodVersion: 3 })));
  assert.deepEqual(result, legacy);
  assert.equal(result.cells.filter((c) => c.phase === "heldout").length, 42);
  assert.equal(result.cells.filter((c) => c.phase === "saturation").length, 54);
  assert.deepEqual([...new Set(result.cells.map((c) => c.seed))], [1103, 2207, 3301]);
  assert.ok(Object.isFrozen(result.references));
  assert.throws(() => method.deriveValidationCellsV4(p, fits.slice(0, 7)));
  assert.equal(contentHash({ p, fits }), before);
});
test("pilot combines legacy first-terminal checks with actual-v4 lifecycle validation; missing rejects", () => {
  const p = protocol(), c = method.pilotCellsV4(p)[0];
  const diagnostic = { terminalSource: "deadline", socketAssigned: true, connected: true,
    reusedSocket: false, writeFinished: true, errorCode: null, errorSyscall: null };
  const observation = { validity: { valid: true }, raw: { kind: "physical-http-measurement-v1",
    calibrationTransportVersion: 4, elapsedMs: 43000,
    config: { ...c.timing, maxOutstandingRequests: 1000, maxOutstandingTransportRequests: 1000 },
    transport: { method: "bounded-late-response-drain-v1", diagnosticsVersion: 1,
      maxPending: 1, maxTransportPending: 1, remainingTransportRequests: 0, remainingClientObservations: 0,
      hiddenAgentQueueObserved: 0, postTerminalWrites: 0, terminals: { response_end: 1 },
      oversizedResponses: 0, responseBytes: 0 },
    records: [{ id: 0, scheduledMs: 0, sentMs: 0.2, completedMs: 1000, status: "timeout", statusCode: null,
      transportDiagnostic: diagnostic, transportLifecycle: { admitted: true, startedMs: 0.1,
        endedMs: 1001, terminalSource: "response_end", httpStatusCode: 200, errorCode: null, errorSyscall: null, cutoffAtMs: 4000 } }] } };
  assert.equal(method.pilotValidityV4(observation, c, p).valid, true);
  // A late transport error is disclosed separately; the first client deadline stays data.
  const lateError = structuredClone(observation);
  Object.assign(lateError.raw.records[0].transportLifecycle,
    { terminalSource: "response_error", httpStatusCode: null, errorCode: "ECONNRESET" });
  lateError.raw.transport.terminals = { response_error: 1 };
  assert.equal(method.pilotValidityV4(lateError, c, p).valid, true);
  for (const mutate of [
    (o) => { delete o.raw.records[0].transportLifecycle; },
    (o) => { delete o.raw.calibrationTransportVersion; },
    (o) => { o.validity.valid = false; },
    (o) => { o.raw.records[0].transportDiagnostic.terminalSource = "request_error"; },
    (o) => { delete o.raw.records[0].transportDiagnostic; },
    (o) => { o.raw.records[0].status = "success"; o.raw.records[0].statusCode = 200; },
  ]) { const o = structuredClone(observation); mutate(o); assert.equal(method.pilotValidityV4(o, c, p).valid, false); }
  assert.equal(method.pilotValidityV4(observation, c, view(p)).valid, false);
  assert.equal(method.pilotValidityV4(observation).valid, false);
});

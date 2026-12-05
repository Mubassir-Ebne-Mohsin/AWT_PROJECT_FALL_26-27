import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { repository } from "../lib/protocol.mjs";
const backend = path.join(repository, "nest-boilerplate/nest-boilerplate"),
  req = createRequire(path.join(backend, "package.json"));
req("ts-node").register({
  transpileOnly: true,
  project: path.join(backend, "tsconfig.json"),
});
req("tsconfig-paths").register({
  baseUrl: backend,
  paths: { "@/*": ["src/*"] },
});
const engine = req(
  path.join(backend, "src/modules/region-lab/engine/regional-engine.ts"),
);
const { regionalFixture } = req(
  path.join(backend, "src/modules/region-lab/engine/regional.fixture.ts"),
);
function fixture() {
  const s = regionalFixture();
  s.workload.baselineRps = 100;
  s.workload.durationMs = 40;
  s.workload.schedule[1].atMs = 40;
  s.workload.drainMs = 200;
  s.workload.operations[0].deadlineMs = 10;
  const app = s.nodes.find((n) => n.id === "app");
  app.properties.serviceTime = {
    kind: "empirical",
    samplesMs: Array(200).fill(30),
  };
  app.properties.serviceSlotsPerReplica = 1;
  app.properties.waitingCapacity = 10;
  const db = s.nodes.find((n) => n.id === "db");
  db.properties.readServiceTime = { kind: "constant", valueMs: 1 };
  return s;
}
const runRetained =
  process.env.SF_S8_TEST_FAULT === "retained-work"
    ? engine.simulateRegionalEmpirical
    : engine.simulateRegionalRetainedEmpirical;
const fixed = { clock: () => 0, heapUsed: () => 0 };
test("retained preview times out each client once but processes all admitted FIFO work and descendants", () => {
  const outcomes = [];
  const result = runRetained(fixture(), {
    ...fixed,
    onRootEvent: (e) => {
      if (e.kind === "outcome") outcomes.push(e);
    },
  });
  assert.equal(
    result.engineVersion,
    "region-lab-calibration-retained-v3-preview",
  );
  assert.equal(result.summary.offeredRequests, 4);
  assert.equal(result.summary.failedRequests, 4);
  assert.equal(result.summary.successfulRequests, 0);
  assert.equal(outcomes.length, 4);
  assert.ok(
    outcomes.every((e) => e.error === "DEADLINE" && e.latencyMs === 10),
  );
  assert.equal(result.nodes.find((n) => n.id === "db").completedCalls, 4);
  assert.equal(result.calibrationWork.retainedTimeouts, 4);
  assert.equal(result.calibrationWork.retainedCompletions, 4);
  assert.ok(result.calibrationWork.postDeadlineStarts >= 3);
  assert.equal(result.calibrationWork.pendingContexts, 0);
  assert.equal(result.calibrationWork.pendingCalls, 0);
});
test("approved v2 preserves its cancellation behavior and carries no retained-work diagnostics", () => {
  const r = engine.simulateRegionalEmpirical(fixture(), fixed);
  assert.equal(r.engineVersion, "region-lab-calibration-empirical-v2");
  assert.equal(r.summary.failedRequests, 4);
  assert.equal(r.nodes.find((n) => n.id === "db").completedCalls, 0);
  assert.equal(r.calibrationWork, undefined);
});
test("drain boundary retains resource debt rather than falsely declaring all work finished", () => {
  const s = fixture();
  s.workload.drainMs = 10;
  const r = runRetained(s, fixed);
  assert.ok(r.calibrationWork.pendingCalls > 0);
  assert.ok(r.calibrationWork.pendingContexts > 0);
  assert.equal(
    r.summary.offeredRequests,
    r.summary.failedRequests +
      r.summary.successfulRequests +
      r.summary.unresolvedRequests,
  );
});
test("retained preview keeps numerical budgets and refuses unsupported retries", () => {
  assert.throws(() =>
    runRetained(fixture(), {
      ...fixed,
      limits: { maxEvents: 1 },
    }),
  );
  const s = fixture();
  s.workload.operations[0].retry.maxAttempts = 2;
  assert.throws(() => runRetained(s, fixed), /one foreground attempt/);
});

test("underload success path remains single-outcome and creates no retained debt", () => {
  const s = fixture();
  s.nodes.find((n) => n.id === "app").properties.serviceTime = {
    kind: "empirical",
    samplesMs: Array(200).fill(5),
  };
  const events = [];
  const r = runRetained(s, {
    ...fixed,
    onRootEvent: (e) => {
      if (e.kind === "outcome") events.push(e);
    },
  });
  assert.equal(r.summary.successfulRequests, 4);
  assert.equal(r.summary.failedRequests, 0);
  assert.equal(events.length, 4);
  assert.equal(r.calibrationWork.retainedTimeouts, 0);
  assert.equal(r.calibrationWork.pendingCalls, 0);
});
test("admission failures are reported once while an earlier timed-out job continues using its slot", () => {
  const s = fixture();
  s.nodes.find((n) => n.id === "app").properties.waitingCapacity = 0;
  const events = [];
  const r = runRetained(s, {
    ...fixed,
    onRootEvent: (e) => {
      if (e.kind === "outcome") events.push(e);
    },
  });
  assert.equal(events.length, 4);
  assert.equal(r.summary.failures.DEADLINE, 1);
  assert.equal(r.summary.failures.QUEUE_FULL, 3);
  assert.equal(r.calibrationWork.retainedCompletions, 1);
  assert.equal(r.nodes.find((n) => n.id === "db").completedCalls, 1);
});
test("outage abort of retained work cannot emit a second client outcome", () => {
  const s = fixture();
  s.outage = {
    id: "outage",
    scope: "application_deployment",
    region: "us-east",
    affectedNodeIds: ["app"],
    startMs: 20,
    durationMs: 20,
    inFlightPolicy: "abort_at_failed_node",
  };
  for (const route of s.routing) {
    route.detectionMs = 1000;
  }
  const events = [];
  const r = runRetained(s, {
    ...fixed,
    onRootEvent: (e) => {
      if (e.kind === "outcome") events.push(e);
    },
  });
  assert.equal(events.length, 4);
  assert.equal(new Set(events.map((e) => e.arrivedMs)).size, 4);
  assert.equal(
    r.summary.offeredRequests,
    r.summary.failedRequests + r.summary.successfulRequests,
  );
  assert.equal(r.calibrationWork.pendingCalls, 0);
});

test("compiled retained preview exactly matches source output and version", () => {
  const compiled = req(
    path.join(backend, "dist/modules/region-lab/engine/regional-engine.js"),
  );
  const s = fixture();
  const actual = compiled.simulateRegionalRetainedEmpirical(s, fixed);
  const expected = engine.simulateRegionalRetainedEmpirical(s, fixed);
  assert.equal(
    actual.engineVersion,
    "region-lab-calibration-retained-v3-preview",
  );
  assert.deepEqual(actual, expected);
});

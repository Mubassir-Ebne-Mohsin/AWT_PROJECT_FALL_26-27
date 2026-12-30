import test from "node:test";
import os from "node:os";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import {
  repository,
  loadProtocol,
  registeredCases,
  contentHash,
} from "../lib/protocol.mjs";
import { main, campaign } from "../cli.mjs";
import {
  fitEmpiricalProcessing,
  validateEmpiricalProfiles,
  validateEmpiricalModelBudget,
} from "../lib/empirical-fit.mjs";
import { buildModelInput, fitProcessing } from "../lib/model-adapter.mjs";
const backend = path.join(repository, "nest-boilerplate/nest-boilerplate");
const req = createRequire(path.join(backend, "package.json"));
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
const oldEngine = req(
  path.join(backend, "dist/modules/region-lab/engine/regional-engine.js"),
);
const { parseEmpiricalRegional, empiricalDemandSchema } = req(
  path.join(backend, "src/modules/region-lab/engine/empirical-calibration.ts"),
);
const { regionalInputSchema } = req(
  path.join(backend, "src/modules/region-lab/engine/regional-input.ts"),
);
const { foundationSchema } = req(
  path.join(backend, "src/modules/region-lab/engine/input.ts"),
);
const { regionalFixture } = req(
  path.join(backend, "src/modules/region-lab/engine/regional.fixture.ts"),
);
const { sample } = req(
  path.join(backend, "src/modules/region-lab/engine/random.ts"),
);
// Deliberate corruption stays test-only; it must break the hand-derived engine check.
if (process.env.SF_S8_TEST_FAULT === "empirical-engine-floor") {
  const random = req(
    path.join(backend, "src/modules/region-lab/engine/random.ts"),
  );
  const real = random.sample;
  random.sample = (d, ...keys) =>
    d.kind === "empirical"
      ? Math.max(0.001, real(d, ...keys))
      : real(d, ...keys);
}

const demand = () => ({
  kind: "empirical",
  samplesMs: Array.from({ length: 200 }, (_, i) => (i < 100 ? 0 : 0.0002)),
});
const input = () => {
  const s = regionalFixture();
  const n = s.nodes.find((n) => n.id === "app");
  n.properties.serviceTime = demand();
  return s;
};
const fixed = { clock: () => 0, heapUsed: () => 0 };
test("v2 receipt is exact and separate; isolated owner deferral prevents measurement startup", async (t) => {
  const p = loadProtocol(2);
  assert.ok(
    ["explicitly_authorized", "deferred_by_owner"].includes(
      p.approval.measurementExecution,
    ),
  );
  assert.equal(
    p.protocolSha256,
    "9167c08da87b48d4d87a223476c579de7ddafaaafa233fe632ca6117124db221",
  );
  const r = await main(["v2", "status"]);
  assert.equal(r.report.protocolSha256, p.protocolSha256);
  assert.equal(r.report.productionCalibrated, false);
  const id = "v2-must-not-start";
  assert.equal(
    fs.existsSync(path.join(repository, "calibration/region-lab/runs", id)),
    false,
  );
  const originalRead = fs.readFileSync;
  const receiptPath = path.join(
    repository,
    "calibration/region-lab/approval.v2.json",
  );
  const receipt = { ...p.approval, measurementExecution: "deferred_by_owner" };
  const readMock = t.mock.method(fs, "readFileSync", function (file, ...args) {
    if (path.resolve(String(file)) === receiptPath)
      return JSON.stringify(receipt);
    return originalRead.call(this, file, ...args);
  });
  const memoryMock = t.mock.method(os, "freemem", () => 0);
  let blocked;
  try {
    blocked = await campaign(id, 2);
  } finally {
    readMock.mock.restore();
    memoryMock.mock.restore();
  }
  assert.ok(
    blocked.report.reasons.includes(
      "Measured execution remains deferred by owner",
    ),
  );
  assert.equal(blocked.report.measurementsStarted, false);
  assert.equal(
    fs.existsSync(path.join(repository, "calibration/region-lab/runs", id)),
    false,
  );
});
test("original fitting rejects tiny/high-CV data while v2 preserves it without clipping", () => {
  const xs = Array.from({ length: 200 }, (_, i) => (i === 199 ? 0.07 : 0.0001));
  assert.throws(() => fitProcessing(xs));
  const fit = fitEmpiricalProcessing(xs);
  assert.ok(fit.coefficientOfVariation > 3);
  assert.deepEqual(
    fit.demand.samplesMs,
    xs.toSorted((a, b) => a - b),
  );
  validateEmpiricalProfiles([{ methodVersion: 2, stages: { stage: fit } }]);
});
test("all-zero, nonfinite, oversized and under/over-sampled v2 stages refuse fitting", () => {
  for (const values of [
    Array(200).fill(0),
    Array(199).fill(1),
    Array(10001).fill(1),
    [...Array(199).fill(1), NaN],
    [...Array(199).fill(1), 60001],
  ])
    assert.throws(() => fitEmpiricalProcessing(values));
});
test("private v2 input retains all observed values without mutating caller data", () => {
  const s = input(),
    hash = contentHash(s);
  const p = parseEmpiricalRegional(s);
  assert.deepEqual(
    p.nodes.find((n) => n.id === "app").properties.serviceTime,
    demand(),
  );
  assert.equal(contentHash(s), hash);
});
test("public v1 and generic foundation inputs still reject empirical demands", () => {
  const s = input();
  assert.equal(regionalInputSchema.safeParse(s).success, false);
  assert.throws(() => engine.simulateRegional(s));
  assert.equal(
    foundationSchema.shape.nodes.element.safeParse(
      s.nodes.find((n) => n.id === "app"),
    ).success,
    false,
  );
});
test("private schema rejects invalid sample shapes, unsorted and all-zero demands", () => {
  for (const values of [
    Array(199).fill(1),
    Array(10001).fill(1),
    Array(200).fill(0),
    [...Array(199).fill(0.1), 0],
    Array(200).fill(Infinity),
    Array(200).fill(-1),
  ])
    assert.equal(
      empiricalDemandSchema.safeParse({ kind: "empirical", samplesMs: values })
        .success,
      false,
    );
  assert.equal(
    empiricalDemandSchema.safeParse({ ...demand(), extra: true }).success,
    false,
  );
});
test("unknown demand field, foreign network empirical demand and invalid graph remain refused", () => {
  const s = input();
  s.nodes.find((n) => n.id === "app").properties.foreign = demand();
  assert.throws(() => parseEmpiricalRegional(s));
  const n = input();
  n.network[0].oneWayDelay = demand();
  assert.throws(() => parseEmpiricalRegional(n));
  const g = input();
  g.edges[0].to = "missing";
  assert.throws(() => parseEmpiricalRegional(g));
});
test("empirical input sampler retains zero/tiny values and seeded replay", () => {
  const d = demand();
  const a = Array.from({ length: 200 }, (_, i) => sample(d, 11, i));
  assert.deepEqual(
    a,
    Array.from({ length: 200 }, (_, i) => sample(d, 11, i)),
  );
  assert.deepEqual([...new Set(a)].sort(), [0, 0.0002]);
});
test("private empirical execution completes bounded zero-time events with v2 provenance", () => {
  const s = input();
  const a = engine.simulateRegionalEmpirical(s, fixed),
    b = engine.simulateRegionalEmpirical(s, fixed);
  assert.equal(a.engineVersion, "region-lab-calibration-empirical-v2");
  assert.deepEqual(a, b);
  assert.ok(a.summary.successfulRequests > 0);
  assert.throws(() =>
    engine.simulateRegionalEmpirical(s, { ...fixed, limits: { maxEvents: 1 } }),
  );
});
test("legacy source result remains byte-equivalent to compiled v1 result", () => {
  const s = regionalFixture();
  const a = engine.simulateRegional(s, fixed),
    b = oldEngine.simulateRegional(s, fixed);
  assert.deepEqual(a, b);
});
test("v2 profiles reject mixed methods, altered summary, stage and sample budgets", () => {
  const f = fitEmpiricalProcessing(Array(200).fill(0.0001));
  assert.throws(
    () => validateEmpiricalProfiles([{ stages: { x: f } }]),
    /VERSION/,
  );
  assert.throws(
    () =>
      validateEmpiricalProfiles([
        { methodVersion: 2, stages: { x: { ...f, meanMs: 2 } } },
      ]),
    /INTEGRITY/,
  );
  assert.throws(
    () =>
      validateEmpiricalProfiles([
        {
          methodVersion: 2,
          stages: Object.fromEntries(
            Array.from({ length: 33 }, (_, i) => ["s" + i, f]),
          ),
        },
      ]),
    /STAGE_BUDGET/,
  );
  const big = fitEmpiricalProcessing(Array(10000).fill(1));
  assert.throws(
    () =>
      validateEmpiricalProfiles([
        {
          methodVersion: 2,
          stages: Object.fromEntries(
            Array.from({ length: 6 }, (_, i) => ["s" + i, big]),
          ),
        },
      ]),
    /SAMPLE_BUDGET/,
  );
});
test("whole model sample budget counts replicated demand occurrences, not distinct arrays", () => {
  const d = { kind: "empirical", samplesMs: Array(10000).fill(1) };
  assert.throws(
    () =>
      validateEmpiricalModelBudget({
        nodes: Array.from({ length: 26 }, () => ({
          properties: { serviceTime: d },
        })),
      }),
    /SAMPLE_BUDGET/,
  );
});
test("v2 mapping uses only v2 profiles and private validator accepts mapped requests", () => {
  const { protocol } = loadProtocol(2);
  const cell = registeredCases(protocol).find(
    (c) => c.phase === "heldout" && c.family === "single",
  );
  const fit = fitEmpiricalProcessing(Array(200).fill(0.0002));
  const profiles = [
    {
      methodVersion: 2,
      family: "single",
      caseId: "single-fit",
      stages: { controller: fit, app: fit, db: fit },
    },
  ];
  const s = buildModelInput(cell, profiles, protocol);
  assert.doesNotThrow(() => parseEmpiricalRegional(s));
  assert.throws(
    () =>
      buildModelInput(cell, [{ ...profiles[0], methodVersion: 1 }], protocol),
    /VERSION/,
  );
});

import { arrivalOffsets } from "../lib/collector.mjs";
import { fitCell, predict } from "../lib/model-adapter.mjs";
function syntheticV2Trace() {
  const { protocol } = loadProtocol(2),
    cell = registeredCases(protocol).find((c) => c.cellId === "single-fit");
  const records = arrivalOffsets({
    rps: cell.rps,
    durationMs: 40000,
    arrival: protocol.arrival,
    seed: cell.seed,
  }).map((scheduledMs, id) => ({
    id,
    scheduledMs,
    sentMs: scheduledMs + 0.1,
    completedMs: scheduledMs + 1,
    status: "success",
  }));
  const raw = {
    kind: "physical-http-measurement-v1",
    config: {
      rps: cell.rps,
      ...cell.timing,
      arrival: protocol.arrival,
      seed: cell.seed,
      maxOutstandingRequests: 1000,
    },
    clock: {
      sessionAnchor: "fixture-begin-ack",
      schedulePreparedBeforeBegin: true,
      uncertaintyBoundMs: 0.1,
    },
    records,
    memory: Array.from({ length: 44 }, (_, i) => ({
      elapsedMs: i * 1000,
      availableMiB: 8192,
    })),
    elapsedMs: 43000,
    transport: { oversizedResponses: 0 },
    collectorFailure: null,
  };
  const metrics = {
    family: "single",
    elapsedMs: 43000,
    validity: {
      rootIdsValid: true,
      recordingComplete: true,
      requestLimitReached: false,
    },
    completions: records.map((r) => ({
      rootId: r.id,
      kind: "http",
      status: 200,
    })),
    stageRecords: records.flatMap((r) =>
      ["controller", "app", "db"].map((nodeId, j) => {
        const start = r.sentMs + j * 0.0002;
        return {
          rootId: r.id,
          nodeId,
          startedMs: start,
          completedMs: start + 0.0001,
          processingMs: 0.0001,
          queueWaitMs: 0,
        };
      }),
    ),
  };
  return { raw, metrics, cell, protocol };
}
test("full v2 fit preserves registered-root, stage-path, raw and metric lineage on a synthetic vector", () => {
  const { raw, metrics, cell, protocol } = syntheticV2Trace();
  const p = fitCell(raw, metrics, cell, protocol);
  assert.equal(p.methodVersion, 2);
  assert.equal(p.rawSha256, contentHash(raw));
  assert.equal(p.metricsSha256, contentHash(metrics));
  assert.deepEqual(Object.keys(p.stages), ["controller", "app", "db"]);
  assert.ok(
    Object.values(p.stages).every(
      (s) => s.demand.kind === "empirical" && s.samples >= 200,
    ),
  );
  const corrupt = structuredClone(metrics);
  corrupt.stageRecords.splice(
    corrupt.stageRecords.findIndex(
      (s) => s.startedMs > 10000 && s.nodeId === "db",
    ),
    1,
  );
  assert.throws(
    () => fitCell(raw, corrupt, cell, protocol),
    /INCOMPLETE_FITTING_ROOT_PATH/,
  );
  const wrong = structuredClone(raw);
  wrong.config.seed++;
  assert.throws(
    () => fitCell(wrong, metrics, cell, protocol),
    /INVALID_FITTING_COLLECTION/,
  );
});
test("compiled v2 predictor supports every controlled mapping and carries private provenance", () => {
  const { protocol } = loadProtocol(2);
  const sample = fitEmpiricalProcessing(
    Array.from({ length: 200 }, (_, i) => (i % 2 ? 0.0002 : 0)),
  );
  const stages = Object.fromEntries(
    [
      "controller",
      "app",
      "app-1",
      "app-2",
      "db",
      "cache",
      "backend",
      "worker",
      "queue",
      "queue-ack",
      "quota",
      "external",
      "primary",
      "fallback",
    ].map((k) => [k, sample]),
  );
  const fits = protocol.familyCases
    .map((f) => ({
      methodVersion: 2,
      family: f.family,
      caseId: f.fit.id,
      stages,
    }))
    .concat({
      methodVersion: 2,
      family: "failover",
      caseId: "failover-fallback-fit",
      stages,
    });
  for (const row of protocol.familyCases) {
    const cell = registeredCases(protocol).find(
      (c) => c.family === row.family && c.phase === "heldout",
    );
    const input = buildModelInput(cell, fits, protocol);
    assert.doesNotThrow(() => parseEmpiricalRegional(input), row.family);
    if (row.family !== "failover") {
      const tiny = {
        ...cell,
        rps: 2,
        timing: {
          ...cell.timing,
          warmupMs: 0,
          durationMs: 1000,
          drainMs: 1000,
        },
      };
      const result = predict(tiny, fits, protocol);
      assert.equal(
        result.result.engineVersion,
        "region-lab-calibration-empirical-v2",
      );
      assert.equal(result.kind, "numerical-prediction-not-measurement");
    }
  }
});
test("private input enforces expanded sample budgets before accepting the graph", () => {
  const s = input();
  const d = { kind: "empirical", samplesMs: Array(10000).fill(1) };
  s.nodes = Array.from({ length: 26 }, (_, i) => ({
    id: "n" + i,
    type: "app",
    region: "us-east",
    profileId: "p" + i,
    profileVersion: 1,
    replicas: 1,
    properties: { serviceTime: d },
  }));
  assert.throws(() => parseEmpiricalRegional(s), /EXPANDED_SAMPLE_BUDGET/);
  const same = input();
  same.nodes = Array.from({ length: 6 }, (_, i) => ({
    id: "n" + i,
    type: "app",
    region: "us-east",
    profileId: "same",
    profileVersion: 1,
    replicas: 1,
    properties: { serviceTime: d },
  }));
  assert.throws(() => parseEmpiricalRegional(same), /PROFILE_BUDGET/);
});

test("one-request path retains sub-microsecond empirical service instead of a forced1us floor", () => {
  const s = input();
  s.workload.baselineRps = 1;
  const r = engine.simulateRegionalEmpirical(s, fixed);
  assert.equal(r.summary.successfulRequests, 1);
  assert.ok(
    r.summary.latency.meanMs >= 3 && r.summary.latency.meanMs <= 3.000200001,
    JSON.stringify(r.summary.latency),
  );
});

test("v2 input byte limit and actual same-mean conflicting profiles cannot be hidden by validation placeholders", () => {
  const s = input();
  s.extra = "x".repeat(6 * 1024 * 1024);
  assert.throws(() => parseEmpiricalRegional(s), /INPUT_BYTES/);
  const g = input();
  const a = g.nodes.find((n) => n.id === "app"),
    b = g.nodes.find((n) => n.id === "app_eu");
  a.properties.serviceTime = {
    kind: "empirical",
    samplesMs: Array(200).fill(0.0001),
  };
  b.profileId = a.profileId;
  b.profileVersion = a.profileVersion;
  b.properties.serviceTime = demand();
  assert.throws(
    () => parseEmpiricalRegional(g),
    /PROFILE_CONFLICT|Conflicting immutable profile/,
  );
});

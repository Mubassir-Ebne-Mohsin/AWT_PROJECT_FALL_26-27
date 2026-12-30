import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import {
  fitProcessing,
  buildModelInput,
  predict,
  fitCell,
} from "../lib/model-adapter.mjs";
import { loadProtocol, registeredCases, repository } from "../lib/protocol.mjs";
const { protocol } = loadProtocol();
const cells = registeredCases(protocol);
const demand = { kind: "constant", valueMs: 1 };
function syntheticFits() {
  return protocol.familyCases
    .map((f) => ({
      family: f.family,
      caseId: f.fit.id,
      stages: Object.fromEntries(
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
        ].map((id) => [id, { demand }]),
      ),
    }))
    .concat({
      family: "failover",
      caseId: "failover-fallback-fit",
      stages: { fallback: { demand } },
    });
}
test("fit equations preserve measured mean/CV and refuse zero, missing, excessive or unsupported data", () => {
  const a = fitProcessing(Array(200).fill(10));
  assert.deepEqual(a.demand, { kind: "constant", valueMs: 10 });
  const b = fitProcessing(
    Array.from({ length: 200 }, (_, i) => (i % 2 ? 9 : 11)),
  );
  assert.equal(b.demand.kind, "lognormal");
  assert.ok(Math.abs(b.coefficientOfVariation - 0.1) < 1e-12);
  for (const xs of [
    [],
    Array(199).fill(10),
    Array(200).fill(0),
    Array(200).fill(NaN),
    [...Array(199).fill(0), 1000],
    Array.from({ length: 200 }, (_, i) => (i % 2 ? 0.0001 : 0.0002)),
  ])
    assert.throws(() => fitProcessing(xs));
});
test("each registered fixture maps to strict regional input without inventing missing stages", () => {
  const require = createRequire(
    path.join(repository, "nest-boilerplate/nest-boilerplate/package.json"),
  );
  const { regionalInputSchema } = require(
    path.join(
      repository,
      "nest-boilerplate/nest-boilerplate/dist/modules/region-lab/engine/regional-input.js",
    ),
  );
  for (const family of protocol.familyCases.map((f) => f.family)) {
    const cell = cells.find(
      (c) => c.phase === "heldout" && c.family === family,
    );
    assert.doesNotThrow(
      () =>
        regionalInputSchema.parse(
          buildModelInput(cell, syntheticFits(), protocol),
        ),
      family,
    );
  }
  const cell = cells.find(
    (c) => c.phase === "heldout" && c.family === "single",
  );
  assert.throws(() => buildModelInput(cell, [], protocol));
  const fits = syntheticFits();
  delete fits[0].stages.db;
  assert.throws(
    () => buildModelInput(cell, fits, protocol),
    /MISSING_FITTED_STAGE/,
  );
});
test("nonzero warmup translates outage time once and adds only one proxy request/response pair", () => {
  const cell = cells.find(
    (c) => c.phase === "heldout" && c.family === "failover",
  );
  const input = buildModelInput(cell, syntheticFits(), protocol);
  assert.equal(input.outage.startMs, 10000);
  assert.equal(input.workload.warmupMs + input.outage.startMs, 20000);
  assert.equal(
    input.network.find((l) => l.from === "us-east" && l.to === "eu-west")
      .oneWayDelay.valueMs,
    20,
  );
  assert.equal(
    input.network.find((l) => l.from === "eu-west" && l.to === "eu-west")
      .oneWayDelay.valueMs,
    0,
  );
  assert.ok(
    input.nodes
      .filter((n) => n.type !== "client")
      .every((n) => n.region === "eu-west"),
  );
});
test("prediction uses compiled real engine, conserves measured roots and is never labeled physical evidence", () => {
  const cell = {
    ...cells.find((c) => c.phase === "heldout" && c.family === "single"),
    rps: 10,
    timing: { durationMs: 1000, warmupMs: 100, deadlineMs: 100, drainMs: 100 },
  };
  const p = predict(cell, syntheticFits(), protocol);
  assert.equal(p.kind, "numerical-prediction-not-measurement");
  assert.equal(p.summary.offered, p.result.summary.offeredRequests);
  assert.equal(p.summary.successful, p.result.summary.successfulRequests);
  assert.equal(p.summary.p95Ms, null);
  assert.equal(p.summary.allServiceCompletionWindowRps, null);
});
test("synthetic or validation records cannot become fitting profiles", () => {
  const cell = cells.find((c) => c.phase === "heldout");
  assert.throws(() => fitCell({ kind: "synthetic" }, {}, cell, protocol));
});
test("blocking model microstages preserve asynchronous HTTP context concurrency rather than serializing replicas", () => {
  const fits = syntheticFits();
  for (const id of ["app-1", "app-2"])
    fits.find((f) => f.family === "replicas").stages[id].demand = {
      kind: "constant",
      valueMs: 10,
    };
  for (const id of ["controller", "db"])
    fits.find((f) => f.family === "replicas").stages[id].demand = {
      kind: "constant",
      valueMs: 0.01,
    };
  const cell = {
    ...cells.find((c) => c.phase === "heldout" && c.family === "replicas"),
    rps: 150,
    timing: {
      durationMs: 10000,
      warmupMs: 1000,
      deadlineMs: 1000,
      drainMs: 1000,
    },
  };
  const input = buildModelInput(cell, fits, protocol);
  assert.equal(
    input.nodes.find((n) => n.id === "controller").properties
      .serviceSlotsPerReplica,
    1024,
  );
  const result = predict(cell, fits, { ...protocol, arrival: "constant_rate" });
  assert.ok(result.summary.completionWindowRps > 140);
  assert.equal(result.summary.failed, 0);
});
test("cache hit demand is observed lookup processing rather than a fabricated zero", () => {
  const cell = cells.find((c) => c.phase === "heldout" && c.family === "cache");
  const input = buildModelInput(cell, syntheticFits(), protocol);
  const cache = input.nodes.find((n) => n.id === "cache");
  assert.deepEqual(cache.properties.hitTime, demand);
  assert.deepEqual(cache.properties.serviceTime, demand);
});
test("wrong rate, seed, family or unregistered case cannot supply profile fitting", () => {
  const original = cells.find(
    (c) => c.phase === "fit" && c.family === "single",
  );
  for (const cell of [
    { ...original, rps: 999 },
    { ...original, seed: 101 },
    { ...original, family: "pool" },
    { ...original, cellId: "invented-fit" },
  ])
    assert.throws(
      () =>
        fitCell({ kind: "physical-http-measurement-v1" }, {}, cell, protocol),
      /ONLY_REGISTERED/,
    );
  assert.throws(
    () =>
      fitCell(
        { kind: "physical-http-measurement-v1" },
        {
          family: "pool",
          validity: {
            rootIdsValid: true,
            recordingComplete: true,
            requestLimitReached: false,
          },
        },
        original,
        protocol,
      ),
    /FOREIGN_FIXTURE/,
  );
});
import { validateFittingPaths } from "../lib/model-adapter.mjs";
test("dropping one successful root span fails fitting even with299 surviving samples above the200 minimum", () => {
  const cell = cells.find((c) => c.phase === "fit" && c.family === "single");
  const raw = {
    records: Array.from({ length: 300 }, (_, id) => ({
      id,
      scheduledMs: 10001 + id,
      sentMs: 10001.1 + id,
      status: "success",
    })),
  };
  const metrics = {
    stageRecords: raw.records.flatMap((r) =>
      ["controller", "app", "db"].map((nodeId) => ({
        rootId: r.id,
        nodeId,
        processingMs: 1,
      })),
    ),
    completions: raw.records.map((r) => ({
      kind: "http",
      rootId: r.id,
      status: 200,
    })),
  };
  assert.equal(validateFittingPaths(raw, metrics, cell), true);
  metrics.stageRecords = metrics.stageRecords.filter(
    (s) => !(s.rootId === 0 && s.nodeId === "db"),
  );
  assert.equal(
    metrics.stageRecords.filter((s) => s.nodeId === "db").length,
    299,
  );
  assert.throws(
    () => validateFittingPaths(raw, metrics, cell),
    /INCOMPLETE_FITTING_ROOT_PATH/,
  );
});
test("cache hits and rejected provider requests have explicit conditional fitting paths", () => {
  const raw = {
    records: [
      { id: 0, scheduledMs: 10001, sentMs: 10001.1, status: "success" },
    ],
  };
  for (const family of ["cache", "external"]) {
    const cell = cells.find((c) => c.phase === "fit" && c.family === family);
    const nodes =
      family === "cache"
        ? ["controller", "app", "cache"]
        : ["controller", "app", "db", "quota"];
    const metrics = {
      stageRecords: nodes.map((nodeId) => ({
        rootId: 0,
        nodeId,
        processingMs: 1,
      })),
      completions: [
        {
          kind: "http",
          rootId: 0,
          status: family === "cache" ? 200 : 429,
          cache: "hit",
        },
      ],
    };
    assert.equal(validateFittingPaths(raw, metrics, cell), true);
    if (family === "cache") delete metrics.completions[0].cache;
    else metrics.completions[0].status = 200;
    assert.throws(
      () => validateFittingPaths(raw, metrics, cell),
      /INCOMPLETE_FITTING_ROOT_PATH/,
    );
  }
});
test("cache and quota front stages retain independent async contexts while descendants run", () => {
  for (const family of ["cache", "external", "queue"]) {
    const cell = cells.find(
      (c) => c.phase === "heldout" && c.family === family,
    );
    const input = buildModelInput(cell, syntheticFits(), protocol);
    assert.equal(
      input.nodes.find((n) => n.id === "app").properties.serviceSlotsPerReplica,
      1024,
      family,
    );
    if (family === "cache")
      assert.equal(
        input.nodes.find((n) => n.id === "cache").properties
          .serviceSlotsPerReplica,
        1024,
      );
    if (family === "external")
      assert.equal(
        input.nodes.find((n) => n.id === "quota").properties
          .serviceSlotsPerReplica,
        1024,
      );
  }
});

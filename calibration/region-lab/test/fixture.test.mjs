import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import Module from "node:module";
import { setTimeout as pause } from "node:timers/promises";
import { startFixture } from "../lib/fixture.mjs";

// Correctness only: handfuls of requests, no fitted profiles or performance bars.
function request(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent: false, headers }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () =>
        resolve({
          status: response.statusCode,
          body: body ? JSON.parse(body) : null,
        }),
      );
    });
    req.setTimeout(2000, () => req.destroy(new Error("test request timeout")));
    req.on("error", reject);
  });
}
async function fixture(t, config) {
  const f = await startFixture({
    workMs: 1,
    networkDelayMs: 0,
    smoke: true,
    ...config,
  });
  t.after(() => f.stop());
  await f.begin();
  return f;
}
async function until(check, label) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await pause(10);
  }
  assert.fail(`did not observe ${label}`);
}
function completeAccounting(m) {
  assert.equal(
    m.counters.received,
    m.counters.succeeded + m.counters.rejected + m.counters.failed,
  );
  assert.equal(
    m.counters.enqueued,
    m.counters.acknowledged +
      m.counters.jobFailed +
      m.counters.abandoned +
      m.remainingJobs,
  );
  assert.equal(m.validity.recordingComplete, true);
}

test("reject unsupported, unsafe and unbounded fixture configurations", async () => {
  for (const config of [
    { family: "unknown" },
    { family: "single", workMs: NaN },
    { family: "single", workMs: 0 },
    { family: "single", slots: 9 },
    { family: "replicas", replicas: 8, slots: 2 },
    { family: "cache", hitRatio: 2 },
    { family: "single", url: "https://example.com" },
    { family: "single", forceEntry: "fallback", outageDurationMs: 0 },
    { family: "failover", forceEntry: "fallback" },
  ])
    await assert.rejects(startFixture(config));
});

test("pool missing explicit isolated connection rejects without fake service", async () => {
  await assert.rejects(startFixture({ family: "pool" }), {
    code: "EXPLICIT_ISOLATED_POSTGRES_REQUIRED",
  });
  await assert.rejects(
    startFixture({
      family: "pool",
      postgres: {
        host: "example.com",
        port: 5432,
        database: "sf_test",
        user: "sf_test",
      },
    }),
    { code: "EXPLICIT_ISOLATED_POSTGRES_REQUIRED" },
  );
});

test("pool explicitly rejects a missing backend pg module before any connection", async (t) => {
  const original = Module._resolveFilename;
  t.mock.method(Module, "_resolveFilename", function (name, ...args) {
    if (name === "pg")
      throw Object.assign(new Error("test missing pg"), {
        code: "MODULE_NOT_FOUND",
      });
    return original.call(this, name, ...args);
  });
  await assert.rejects(
    startFixture({
      family: "pool",
      postgres: {
        host: "127.0.0.1",
        port: 65534,
        database: "sf_stage8_fixture_test",
        user: "sf_stage8",
      },
    }),
    { code: "BACKEND_PG_MODULE_MISSING" },
  );
});

test("single executes CPU and actual Map leaf with root-labelled processing and spans", async (t) => {
  const f = await fixture(t, { family: "single" });
  const anchor = await f.begin();
  assert.equal(anchor.type, "clock-started");
  assert.equal(anchor.fixturePid, process.pid);
  assert.ok(Number.isFinite(anchor.anchorMonotonicMs));
  const result = await request(f.url);
  assert.equal(result.status, 200);
  const m = await f.metrics();
  completeAccounting(m);
  assert.equal(m.serviceSamples.app.length, 1);
  assert.equal(m.serviceSamples.db.length, 1);
  assert.ok(
    m.serviceSamples.db.length < 200,
    "correctness smoke remains below fit sample minimum",
  );
  const dbStage = m.stageRecords.find((s) => s.nodeId === "db");
  assert.equal(
    dbStage.processingMs,
    m.serviceSamples.db[0],
    "raw Map measurement is not clamped",
  );
  assert.match(f.metadata.samplePolicy, /including zero/);
  assert.ok(m.serviceSamples.app[0] > 0);
  assert.ok(m.serviceSamples.db[0] >= 0); // Zero is retained; parent fit must reject it.
  assert.equal(m.serviceSamples.ipc, undefined);
  assert.equal(m.serviceSamples.http, undefined);
  for (const stage of m.stageRecords) {
    assert.equal(stage.rootId, result.body.rootId);
    assert.ok(stage.completedMs >= stage.startedMs);
  }
  assert.ok(m.stageRecords.some((s) => s.kind === "worker-roundtrip"));
  assert.ok(m.stageRecords.some((s) => s.kind === "server-handler-span"));
  assert.ok(m.events.some((e) => e.type === "http-response-finished"));
  m.serviceSamples.app.push(999);
  assert.equal(
    (await f.metrics()).serviceSamples.app.length,
    1,
    "snapshot must not mutate fixture",
  );
});

test("replicas route actual CPU jobs across distinct worker stage ids", async (t) => {
  const f = await fixture(t, { family: "replicas", replicas: 2 });
  for (let i = 0; i < 4; i++) assert.equal((await request(f.url)).status, 200);
  const m = await f.metrics();
  assert.equal(m.serviceSamples["app-1"].length, 2);
  assert.equal(m.serviceSamples["app-2"].length, 2);
  assert.equal(m.serviceSamples.db.length, 4);
  completeAccounting(m);
});

test("replicas keep independent finite FIFOs and never first-free reroute a full partition", async (t) => {
  const f = await fixture(t, {
    family: "replicas",
    replicas: 2,
    workMs: 100,
    waitingCapacity: 0,
  });
  const results = await Promise.all([
    request(f.url),
    request(f.url),
    request(f.url),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 503, 200],
  );
  assert.deepEqual(
    results.map((r) => r.body.deployment),
    ["app-1", "app-1", "app-2"],
  );
  const m = await f.metrics();
  assert.equal(m.pools.length, 2);
  assert.equal(m.serviceSamples["app-1"].length, 1);
  assert.equal(m.serviceSamples["app-2"].length, 1);
  assert.equal(m.serviceSamples.db.length, 2);
  completeAccounting(m);
});

test("cache uses independent Bernoulli key selection and executes backend+Map only on misses", async (t) => {
  const f = await fixture(t, { family: "cache", hitRatio: 0.5 });
  for (let i = 0; i < 10; i++) assert.equal((await request(f.url)).status, 200);
  const m = await f.metrics();
  assert.equal(m.counters.cacheHits, 6);
  assert.equal(m.counters.cacheMisses, 4);
  assert.equal(m.serviceSamples.cache.length, 10);
  assert.equal(m.serviceSamples.backend.length, 4);
  assert.equal(m.serviceSamples.db.length, 4);
  assert.equal(m.serviceSamples.app.length, 10);
  completeAccounting(m);
});

test("queue returns enqueue ACK separately from actual FIFO job ACK and accounts finite backlog", async (t) => {
  const f = await fixture(t, {
    family: "queue",
    workMs: 30,
    waitingCapacity: 2,
  });
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await request(f.url));
  assert.ok(results.every((r) => r.status === 202));
  await until(
    async () => (await f.metrics()).remainingJobs === 0,
    "queue drain",
  );
  const m = await f.metrics();
  assert.equal(m.counters.enqueued, 3);
  assert.equal(m.counters.acknowledged, 3);
  const jobs = m.completions.filter((c) => c.kind === "job");
  assert.deepEqual(
    jobs.map((c) => c.rootId),
    results.map((r) => r.body.rootId),
  );
  assert.equal(m.serviceSamples.worker.length, 3);
  assert.equal(m.serviceSamples["queue-ack"].length, 3);
  assert.equal(m.serviceSamples.db.length, 3);
  assert.ok(m.queueWaitSamples.worker.some((ms) => ms > 0));
  completeAccounting(m);
});

test("queue rejects capacity overflow and stop accounts abandoned active work", async (t) => {
  const f = await fixture(t, {
    family: "queue",
    workMs: 100,
    waitingCapacity: 0,
  });
  assert.equal((await request(f.url)).status, 202);
  assert.equal((await request(f.url)).status, 503);
  await f.stop();
  await f.stop();
  const m = await f.metrics();
  assert.equal(m.remainingJobs, 0);
  assert.equal(m.active, 0);
  assert.equal(m.waiting, 0);
  assert.equal(m.counters.enqueued, 1);
  assert.equal(m.counters.acknowledged + m.counters.abandoned, 1);
  completeAccounting(m);
  await assert.rejects(request(f.url));
});

test("external uses real token bucket with HTTP429 and synchronous Map on rejected roots", async (t) => {
  const f = await fixture(t, {
    family: "external",
    quotaRps: 0.001,
    quotaBurst: 1,
  });
  assert.equal((await request(f.url)).status, 200);
  assert.equal((await request(f.url)).status, 429);
  const m = await f.metrics();
  assert.equal(m.counters.quotaRejected, 1);
  assert.equal(m.serviceSamples.external.length, 1);
  assert.equal(m.serviceSamples.quota.length, 2);
  assert.equal(m.serviceSamples.db.length, 2);
  completeAccounting(m);
});

test("failover zero-duration baseline forces fallback and schedules no transitions", async (t) => {
  const f = await fixture(t, {
    family: "failover",
    forceEntry: "fallback",
    outageDurationMs: 0,
    outageStartMs: 0,
    detectionMs: 0,
    switchMs: 0,
    failbackMs: 0,
  });
  assert.equal((await request(f.url)).body.route, "fallback");
  await pause(25);
  const m = await f.metrics();
  assert.deepEqual(
    m.events.filter(
      (e) =>
        e.kind === "transition" ||
        [
          "primary-failure",
          "observed-failure",
          "switch-complete",
          "recovery",
          "observed-recovery",
          "failback-complete",
        ].includes(e.type),
    ),
    [],
  );
  assert.equal(m.serviceSamples.primary.length, 0);
  assert.equal(m.serviceSamples.fallback.length, 1);
  completeAccounting(m);
});

test("failover physically terminates, observes, switches, recreates and fails back", async (t) => {
  const f = await fixture(t, {
    family: "failover",
    outageStartMs: 25,
    outageDurationMs: 100,
    detectionMs: 1,
    switchMs: 1,
    failbackMs: 1,
    networkDelayMs: 1,
  });
  await until(
    async () =>
      (await f.metrics()).events.some((e) => e.type === "switch-complete"),
    "fallback switch",
  );
  const during = await request(f.url);
  assert.equal(during.status, 200);
  assert.equal(during.body.route, "fallback");
  await until(
    async () =>
      (await f.metrics()).events.some((e) => e.type === "failback-complete"),
    "failback",
  );
  const after = await request(f.url);
  assert.equal(after.status, 200);
  assert.equal(after.body.route, "primary");
  const m = await f.metrics();
  const types = [
    "primary-failure",
    "observed-failure",
    "switch-complete",
    "recovery",
    "observed-recovery",
    "failback-complete",
  ];
  const phases = m.events.filter((e) => types.includes(e.type));
  assert.deepEqual(
    phases.map((e) => e.type),
    types,
  );
  assert.ok(phases.every((e, i) => i === 0 || e.atMs >= phases[i - 1].atMs));
  assert.ok(m.stageRecords.some((s) => s.nodeId === "proxy"));
  assert.equal(m.serviceSamples.proxy, undefined);
  completeAccounting(m);
});

test("stop cancels future transitions and refuses subsequent begin", async () => {
  const f = await startFixture({ family: "single", workMs: 1, smoke: true });
  assert.equal(
    (await request(f.url)).status,
    503,
    "load before begin is refused",
  );
  await f.stop();
  await f.stop();
  await assert.rejects(f.begin(), { code: "FIXTURE_STOPPED" });
  await assert.rejects(request(f.url));
  assert.equal((await f.metrics()).stopped, true);
});

test("external bucket replenishes by actual elapsed monotonic time", async (t) => {
  const f = await fixture(t, {
    family: "external",
    quotaRps: 20,
    quotaBurst: 1,
  });
  assert.equal((await request(f.url)).status, 200);
  await pause(65);
  assert.equal((await request(f.url)).status, 200);
  assert.equal((await f.metrics()).serviceSamples.external.length, 2);
});

test("stop after physical failure cancels pending detection and recovery timers", async (t) => {
  const f = await fixture(t, {
    family: "failover",
    outageStartMs: 0,
    outageDurationMs: 10000,
    detectionMs: 10000,
  });
  await until(
    async () =>
      (await f.metrics()).events.some((e) => e.type === "primary-failure"),
    "physical failure",
  );
  await f.stop();
  const before = (await f.metrics()).events.length;
  await pause(10);
  const m = await f.metrics();
  assert.equal(m.events.length, before);
  assert.equal(m.active, 0);
  assert.ok(!m.events.some((e) => e.type === "recovery"));
});

test("collector root ids zero and seven correlate exact stages and completions; duplicates reject", async (t) => {
  const f = await fixture(t, { family: "single" });
  for (const rootId of [0, 7]) {
    const result = await request(f.url, { "x-sf-root-id": String(rootId) });
    assert.equal(result.status, 200);
    assert.equal(result.body.rootId, rootId);
  }
  assert.equal((await request(f.url, { "x-sf-root-id": "0" })).status, 409);
  assert.equal((await request(f.url, { "x-sf-root-id": "7" })).status, 409);
  const m = await f.metrics();
  assert.equal(m.counters.received, 2);
  assert.equal(m.counters.duplicateRootIds, 2);
  assert.equal(m.validity.rootIdsValid, false);
  assert.deepEqual([...new Set(m.stageRecords.map((s) => s.rootId))], [0, 7]);
  for (const rootId of [0, 7]) {
    assert.equal(
      m.stageRecords.filter((s) => s.rootId === rootId && s.nodeId === "app")
        .length,
      1,
    );
    assert.equal(
      m.stageRecords.filter((s) => s.rootId === rootId && s.nodeId === "db")
        .length,
      1,
    );
    assert.equal(
      m.completions.filter((c) => c.rootId === rootId && c.kind === "http")
        .length,
      1,
    );
  }
  completeAccounting(m);
});

test("collector root header rejects malformed, repeated and out-of-bound identifiers", async (t) => {
  const f = await fixture(t, { family: "single" });
  for (const value of [
    "-1",
    "01",
    "1.0",
    "1e2",
    "+1",
    "NaN",
    "50001",
    "9007199254740992",
    "0, 7",
    ["0", "7"],
  ]) {
    assert.equal((await request(f.url, { "x-sf-root-id": value })).status, 400);
  }
  const m = await f.metrics();
  assert.equal(m.counters.received, 0);
  assert.equal(m.counters.invalidRootIds, 10);
  assert.equal(m.stageRecords.length, 0);
  assert.equal(m.serviceSamples.db.length, 0);
});

test("header correlation does not alter replica partition selection; absent IDs avoid collisions", async (t) => {
  const f = await fixture(t, { family: "replicas", replicas: 2 });
  const first = await request(f.url, { "x-sf-root-id": "0" });
  const second = await request(f.url, { "x-sf-root-id": "7" });
  assert.equal(first.body.deployment, "app-1");
  assert.equal(second.body.deployment, "app-1");
  const internal = await request(f.url);
  assert.equal(internal.body.rootId, 1);
  assert.equal((await request(f.url, { "x-sf-root-id": "1" })).status, 409);
  const m = await f.metrics();
  assert.equal(m.serviceSamples.db.length, 3);
  completeAccounting(m);
});

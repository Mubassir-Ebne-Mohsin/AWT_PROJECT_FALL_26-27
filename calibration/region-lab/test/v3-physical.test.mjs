import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as pause } from "node:timers/promises";
import { startFixture } from "../lib/fixture.mjs";
import { arrivalOffsets, collect } from "../lib/collector.mjs";
import { createArrivalPlan } from "../lib/v3-method.mjs";

// Correctness smokes only: ephemeral loopback, handfuls of roots, no fit data.
async function fixture(t, config = {}) {
  const f = await startFixture({ family: "single", workMs: 1, smoke: true, ...config });
  t.after(() => f.stop());
  const anchor = await f.begin();
  return { f, anchor };
}
function request(url, id) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent: false, headers: { "x-sf-root-id": String(id) } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(2000, () => req.destroy(new Error("test request timeout")));
  });
}
async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await pause(5);
  }
  assert.fail("bounded smoke did not finish");
}
const boundaries = (m) => m.stageRecords.filter((s) => s.kind === "server-pre-end");
function planFor(cell) {
  const payload = {
    format: "stressforge-region-arrival-plan-v3",
    cellId: cell.cellId,
    phase: cell.phase,
    rps: cell.rps,
    seed: cell.seed,
    warmupMs: cell.timing.warmupMs,
    durationMs: cell.timing.durationMs,
    roots: arrivalOffsets({ rps: cell.rps, seed: cell.seed,
      durationMs: cell.timing.warmupMs + cell.timing.durationMs,
      maxRequests: 50000 }).map((scheduledMs, id) => ({ id, scheduledMs })),
  };
  return rehash(payload);
}
function rehash(plan) {
  const { sha256: _old, ...payload } = plan;
  return { ...payload, sha256: createHash("sha256").update(JSON.stringify(payload)).digest("hex") };
}
const cell = () => ({ cellId: "single-fit-v3-smoke", phase: "fit", rps: 30, seed: 41,
  timing: { warmupMs: 20, durationMs: 180 } });
const collection = (c) => ({ url: "http://127.0.0.1:43219/", rps: c.rps, seed: c.seed,
  ...c.timing, drainMs: 0, deadlineMs: 1000 });

test("pre-end includes payload construction and precedes actual end and HTTP finish", async (t) => {
  const { f, anchor } = await fixture(t);
  const encode = JSON.stringify;
  let encodedAt, endAt, snapshot;
  t.mock.method(JSON, "stringify", function (value, ...args) {
    const result = encode(value, ...args);
    if (value?.rootId === 17) {
      // Deliberate payload work exposes any boundary incorrectly captured before encoding.
      const end = performance.now() + 3;
      while (performance.now() < end) { /* bounded test payload construction */ }
      encodedAt = performance.now() - anchor.anchorMonotonicMs;
    }
    return result;
  });
  const end = http.ServerResponse.prototype.end;
  t.mock.method(http.ServerResponse.prototype, "end", function (payload, ...args) {
    if (typeof payload === "string" && JSON.parse(payload).rootId === 17) {
      endAt = performance.now() - anchor.anchorMonotonicMs;
      snapshot = f.metrics();
    }
    return end.call(this, payload, ...args);
  });
  assert.equal(await request(f.url, 17), 200);
  const beforeEnd = await snapshot;
  assert.equal(boundaries(beforeEnd).length, 1);
  const b = boundaries(beforeEnd)[0];
  assert.equal(b.rootId, 17);
  assert.equal(b.nodeId, "http-boundary");
  assert.equal(b.statusCode, 200);
  assert.equal(b.processingMs, null);
  assert.equal(b.queueWaitMs, null);
  assert.ok(b.startedMs >= 0 && b.startedMs <= b.completedMs);
  assert.ok(encodedAt <= b.completedMs && b.completedMs <= endAt);
  assert.equal(beforeEnd.counters.httpCompleted, 0);
  const m = await f.metrics();
  assert.equal(m.counters.httpCompleted, 1);
  assert.equal(m.serviceSamples["http-boundary"], undefined);
  assert.equal(m.queueWaitSamples["http-boundary"], undefined);
  for (const s of m.stageRecords.filter((s) => s.processingMs !== null)) {
    assert.ok(s.startedMs >= b.startedMs && s.completedMs <= b.completedMs);
  }
  assert.ok(m.completions.find((c) => c.kind === "http").completedMs >= b.completedMs);
  assert.ok(m.stageRecords.some((s) => s.kind === "server-handler-span"));
});

test("queue pre-end is HTTP202 enqueue acceptance, separate from detached work and ACK", async (t) => {
  const { f } = await fixture(t, { family: "queue", workMs: 100 });
  assert.equal(await request(f.url, 23), 202);
  await until(async () => (await f.metrics()).counters.acknowledged === 1);
  const m = await f.metrics();
  const [b] = boundaries(m);
  assert.equal(boundaries(m).length, 1);
  assert.equal(b.statusCode, 202);
  assert.equal(b.rootId, 23);
  const enqueued = m.stageRecords.find((s) => s.kind === "fifo-enqueue");
  const worker = m.stageRecords.find((s) => s.kind === "worker-cpu");
  const ack = m.stageRecords.find((s) => s.kind === "fifo-job-ack");
  assert.ok(enqueued.completedMs <= b.completedMs);
  assert.ok(b.completedMs < worker.completedMs);
  assert.ok(b.completedMs < ack.startedMs);
  assert.equal(m.counters.succeeded, 1);
  assert.equal(m.counters.httpCompleted, 1);
});

test("disconnected foreground work completes without inventing a pre-end or HTTP finish", async (t) => {
  const { f } = await fixture(t, { workMs: 100 });
  const req = http.get(f.url, { agent: false, headers: { "x-sf-root-id": "31" } });
  req.on("error", () => {});
  t.after(() => req.destroy());
  await until(async () => (await f.metrics()).active === 1);
  req.destroy();
  await until(async () => (await f.metrics()).counters.succeeded === 1);
  const m = await f.metrics();
  assert.equal(m.counters.received, 1);
  assert.equal(boundaries(m).length, 0);
  assert.equal(m.counters.httpCompleted, 0);
  assert.ok(m.stageRecords.some((s) => s.kind === "worker-cpu"));
});

test("stop with an incomplete foreground root does not fabricate a boundary", async (t) => {
  const { f } = await fixture(t, { workMs: 100 });
  const req = http.get(f.url, { agent: false, headers: { "x-sf-root-id": "37" } });
  req.on("error", () => {});
  t.after(() => req.destroy());
  await until(async () => (await f.metrics()).active === 1);
  await f.stop();
  const m = await f.metrics();
  assert.equal(m.counters.received, 1);
  assert.equal(boundaries(m).length, 0);
  assert.equal(m.counters.httpCompleted, 0);
});

test("rejected HTTP responses have numeric statusCode and one actual write boundary", async (t) => {
  const { f } = await fixture(t, { family: "external", workMs: 1, quotaBurst: 1, quotaRps: 0.001 });
  assert.equal(await request(f.url, 40), 200);
  assert.equal(await request(f.url, 41), 429);
  const m = await f.metrics();
  assert.deepEqual(boundaries(m).map((s) => [s.rootId, s.statusCode]), [[40, 200], [41, 429]]);
  assert.equal(m.counters.succeeded, 1);
  assert.equal(m.counters.rejected, 1);
});

test("shared plan preserves the exact generated root identities, offsets and SHA", async (t) => {
  const c = cell(), plan = createArrivalPlan(c);
  assert.deepEqual(plan, planFor(c));
  assert.ok(plan.roots.length > 0 && plan.roots.length < 20);
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(Number(req.headers["x-sf-root-id"]));
    res.end("ok");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const raw = await collect({ ...collection(c), url: `http://127.0.0.1:${server.address().port}/`,
    arrivalPlan: plan, plannedCell: c });
  assert.equal(raw.arrivalPlanSha256, plan.sha256);
  assert.ok(raw.records.every((r) => r.statusCode === 200));
  assert.deepEqual(raw.records.map(({ id, scheduledMs }) => ({ id, scheduledMs })), plan.roots);
  assert.deepEqual(seen, plan.roots.map((r) => r.id));
  assert.equal(raw.collectorFailure, null);
});

test("invalid plans and collector/cell mismatches refuse before agents, sockets or begin", async (t) => {
  const c = cell(), plan = planFor(c);
  let agents = 0, sockets = 0, begins = 0;
  t.mock.method(http, "Agent", function () { agents++; throw new Error("unexpected agent"); });
  t.mock.method(http, "get", () => { sockets++; throw new Error("unexpected socket"); });
  const badPlans = [
    { ...plan, sha256: "0".repeat(64) },
    rehash({ ...plan, cellId: "different-cell" }),
    rehash({ ...plan, phase: "heldout" }),
    rehash({ ...plan, roots: plan.roots.slice(1) }),
    rehash({ ...plan, roots: [{ ...plan.roots[0], scheduledMs: plan.roots[0].scheduledMs + 0.001 }, ...plan.roots.slice(1)] }),
    rehash({ ...plan, roots: [plan.roots[0], plan.roots[0], ...plan.roots.slice(1)] }),
    rehash({ ...plan, roots: plan.roots.map((r) => ({ ...r, id: r.id + 1 })) }),
  ];
  for (const arrivalPlan of badPlans)
    await assert.rejects(collect({ ...collection(c), arrivalPlan, plannedCell: c,
      beforeStart: () => { begins++; } }));
  for (const overrides of [
    { rps: c.rps + 1 }, { seed: c.seed + 1 }, { durationMs: c.timing.durationMs + 1 },
    { warmupMs: c.timing.warmupMs + 1 }, { arrival: "constant_rate" },
    { plannedCell: null }, { arrivalPlan: null },
    { plannedCell: { ...c, phase: undefined } }, { plannedCell: { ...c, cellId: undefined } },
  ])
    await assert.rejects(collect({ ...collection(c), arrivalPlan: plan, plannedCell: c,
      ...overrides, beforeStart: () => { begins++; } }));
  assert.deepEqual({ agents, sockets, begins }, { agents: 0, sockets: 0, begins: 0 });
});

test("legacy collection has no plan-only provenance field", async (t) => {
  const server = http.createServer((_req, res) => res.end("ok"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const raw = await collect({ url: `http://127.0.0.1:${server.address().port}/`, rps: 1,
    durationMs: 10, drainMs: 0, deadlineMs: 1000, arrival: "constant_rate" });
  assert.equal(Object.hasOwn(raw, "arrivalPlanSha256"), false);
  assert.equal(Object.hasOwn(raw.records[0], "statusCode"), false);
  assert.deepEqual(raw.records.map(({ id, scheduledMs }) => ({ id, scheduledMs })), [{ id: 0, scheduledMs: 0 }]);
});

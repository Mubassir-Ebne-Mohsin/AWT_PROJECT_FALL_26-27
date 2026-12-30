import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { arrivalOffsets, terminalOutcome, collect } from "../lib/collector.mjs";
test("bounded arrivals are independent of response completions and seeded reproducibly", () => {
  assert.deepEqual(
    arrivalOffsets({ rps: 100, durationMs: 100, arrival: "constant_rate" }),
    [0, 10, 20, 30, 40, 50, 60, 70, 80, 90],
  );
  const a = arrivalOffsets({ rps: 100, durationMs: 1000, seed: 42 });
  assert.deepEqual(a, arrivalOffsets({ rps: 100, durationMs: 1000, seed: 42 }));
  assert.notDeepEqual(
    a,
    arrivalOffsets({ rps: 100, durationMs: 1000, seed: 43 }),
  );
  assert.ok(a.every((v, i) => v < 1000 && (!i || v > a[i - 1])));
  assert.throws(() =>
    arrivalOffsets({ rps: 100, durationMs: 100, maxRequests: 1 }),
  );
  assert.throws(() => arrivalOffsets({ rps: Infinity, durationMs: 100 }));
});
test("deadline censoring wins even over a late 200 response", () => {
  assert.equal(
    terminalOutcome({
      nowMs: 1000,
      scheduledMs: 0,
      deadlineMs: 1000,
      statusCode: 200,
    }),
    "timeout",
  );
  assert.equal(
    terminalOutcome({
      nowMs: 999,
      scheduledMs: 0,
      deadlineMs: 1000,
      statusCode: 200,
    }),
    "success",
  );
  assert.equal(
    terminalOutcome({
      nowMs: 1,
      scheduledMs: 0,
      deadlineMs: 1000,
      statusCode: 429,
    }),
    "rejected",
  );
});
test("collector refuses arbitrary targets and reserved user service ports before traffic", async () => {
  for (const url of [
    "https://example.org/",
    "http://localhost:1234/",
    "http://127.0.0.1:3000/",
    "http://127.0.0.1:5001/",
    "http://x:y@127.0.0.1:1234/",
  ])
    await assert.rejects(collect({ url, rps: 1, durationMs: 1, drainMs: 0 }));
});
test("physical smoke retains every scheduled root and categorizes rejections without acceptance claims", async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(429);
    res.end("limited");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const record = await collect({
      url: `http://127.0.0.1:${server.address().port}/`,
      rps: 100,
      durationMs: 80,
      deadlineMs: 200,
      drainMs: 0,
      arrival: "constant_rate",
      memoryEveryMs: 10,
    });
    assert.equal(record.records.length, 8);
    assert.ok(
      record.records.every((r) =>
        ["rejected", "timeout", "not_sent"].includes(r.status),
      ),
    );
    assert.equal(new Set(record.records.map((r) => r.id)).size, 8);
    assert.ok(record.memory.length > 0);
    assert.equal(record.kind, "physical-http-measurement-v1");
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
test("invalid duration or excessive drain is rejected before opening a connection", async () => {
  for (const timing of [
    { durationMs: 0, warmupMs: 100 },
    { durationMs: -50, warmupMs: 100 },
    { durationMs: 1, drainMs: 60001 },
  ])
    await assert.rejects(
      collect({ url: "http://127.0.0.1:43219/", rps: 1, ...timing }),
    );
});
test("a collector callback failure retains the complete planned schedule and invalid-attempt diagnostics", async () => {
  const raw = await collect({
    url: "http://127.0.0.1:43219/",
    rps: 100,
    durationMs: 80,
    deadlineMs: 100,
    drainMs: 0,
    arrival: "constant_rate",
    onProgress: () => {
      throw new Error("test-only callback fault");
    },
  });
  assert.equal(raw.collectorFailure, "collector-failure");
  assert.equal(raw.records.length, 8);
  assert.ok(
    raw.records.every(
      (r) =>
        r.status === "not_sent" && r.sentMs === null && r.completedMs === null,
    ),
  );
});
test("exhausted generator capacity retains unsent roots with immutable null transport timestamps", async () => {
  const server = http.createServer((_req, _res) => {});
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const raw = await collect({
      url: `http://127.0.0.1:${server.address().port}/`,
      rps: 1000,
      durationMs: 8,
      deadlineMs: 80,
      drainMs: 0,
      arrival: "constant_rate",
      maxOutstandingRequests: 1,
    });
    assert.equal(raw.records.length, 8);
    const unsent = raw.records.filter((r) => r.status === "not_sent");
    assert.ok(unsent.length > 0);
    assert.ok(
      unsent.every(
        (r) =>
          r.sentMs === null &&
          r.completedMs === null &&
          ["outstanding_cap", "expired_schedule"].includes(r.notSentReason),
      ),
    );
    assert.ok(raw.records.every((r) => r.status !== "unresolved"));
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
import { performance } from "node:perf_hooks";
test("all schedule preparation precedes fixture begin and the collector uses its acknowledged origin", async () => {
  const server = http.createServer((_req, res) => {
    res.end("ok");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  let anchoredAt;
  try {
    const raw = await collect({
      url: `http://127.0.0.1:${server.address().port}/`,
      rps: 100,
      durationMs: 30,
      deadlineMs: 100,
      drainMs: 0,
      arrival: "constant_rate",
      beforeStart: async () => {
        await new Promise((r) => setTimeout(r, 20));
        anchoredAt = performance.now();
        return { beginSentMs: anchoredAt, beginAckMs: anchoredAt };
      },
    });
    assert.equal(raw.clock.sessionAnchor, "fixture-begin-ack");
    assert.equal(raw.clock.schedulePreparedBeforeBegin, true);
    assert.ok(raw.clock.preparedAtMs < anchoredAt);
    assert.equal(raw.clock.beginAckMs, anchoredAt);
    assert.ok(raw.clock.actualStartLagMs >= 0);
    assert.equal(raw.records.length, 3);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});

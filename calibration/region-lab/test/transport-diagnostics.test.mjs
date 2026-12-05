import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { collect as realCollect } from "../lib/collector.mjs";
import { readFile } from "node:fs/promises";
let collect = realCollect;
if (process.env.SF_S8_TEST_FAULT === "transport-code") {
  const source = await readFile(
    new URL("../lib/collector.mjs", import.meta.url),
    "utf8",
  );
  const changed = source.replace(
    "rec.transportDiagnostic.errorCode = safeCode(error.code);",
    "rec.transportDiagnostic.errorCode = null;",
  );
  assert.notEqual(changed, source);
  collect = (
    await import(
      "data:text/javascript;base64," + Buffer.from(changed).toString("base64")
    )
  ).collect;
}
async function listen(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return "http://127.0.0.1:" + server.address().port + "/";
}
async function close(server) {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
}
const options = {
  rps: 100,
  durationMs: 30,
  warmupMs: 0,
  deadlineMs: 200,
  drainMs: 10,
  arrival: "constant_rate",
};
test("closed loopback port preserves every root and records pre-write refusal code without messages", async () => {
  const server = http.createServer();
  const url = await listen(server);
  await close(server);
  const raw = await collect({ ...options, url });
  assert.equal(raw.records.length, 3);
  assert.ok(
    raw.records.every(
      (r) =>
        r.status === "not_sent" && r.sentMs === null && r.completedMs === null,
    ),
  );
  assert.ok(
    raw.records.every(
      (r) =>
        r.transportDiagnostic.errorCode === "ECONNREFUSED" &&
        r.transportDiagnostic.terminalSource === "request_error",
    ),
  );
  assert.equal(raw.transport.errorsByCode.ECONNREFUSED, 3);
  assert.ok(
    raw.records.every(
      (r) =>
        !Object.hasOwn(r.transportDiagnostic, "message") &&
        !Object.hasOwn(r.transportDiagnostic, "address"),
    ),
  );
});
test("successful HTTP exchange records lifecycle and exact terminal source", async () => {
  const s = http.createServer((q, r) => r.end("ok")),
    url = await listen(s);
  try {
    const raw = await collect({ ...options, url });
    assert.ok(raw.records.every((r) => r.status === "success"));
    assert.ok(
      raw.records.every(
        (r) =>
          r.transportDiagnostic.socketAssigned &&
          r.transportDiagnostic.connected &&
          r.transportDiagnostic.writeFinished &&
          r.transportDiagnostic.terminalSource === "response_end" &&
          r.transportDiagnostic.errorCode === null,
      ),
    );
    assert.equal(Object.keys(raw.transport.errorsByCode).length, 0);
  } finally {
    await close(s);
  }
});
test("connection reset is retained as transport failure, never a successful request or invented generator cap", async () => {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.destroy();
  });
  const url = await listen(server);
  try {
    const raw = await collect({ ...options, url });
    assert.ok(raw.records.every((r) => r.status !== "success"));
    assert.equal(raw.records.length, 3);
    assert.ok(
      raw.records.some((r) => r.transportDiagnostic.errorCode === "ECONNRESET"),
    );
    assert.ok(raw.records.every((r) => r.notSentReason !== "outstanding_cap"));
  } finally {
    for (const s of sockets) s.destroy();
    await close(server);
  }
});
test("deadline destruction preserves first terminal source while late errors cannot overwrite outcomes", async () => {
  const s = http.createServer(() => {}),
    url = await listen(s);
  try {
    const raw = await collect({
      ...options,
      url,
      durationMs: 20,
      deadlineMs: 50,
    });
    assert.ok(raw.records.every((r) => r.status === "timeout"));
    assert.ok(
      raw.records.every(
        (r) =>
          r.transportDiagnostic.terminalSource === "deadline" &&
          r.transportDiagnostic.errorCode === null,
      ),
    );
    assert.ok(raw.records.every((r) => r.transportDiagnostic.writeFinished));
  } finally {
    await close(s);
  }
});

import { EventEmitter } from "node:events";
test("error-code counts are bounded and unsafe diagnostic text is not retained", async (t) => {
  let id = 0;
  const m = t.mock.method(http, "get", () => {
    const req = new EventEmitter();
    req.destroy = () => {};
    queueMicrotask(() => {
      id++;
      req.emit(
        "error",
        Object.assign(new Error("SECRET_MESSAGE_NOT_TO_LOG"), {
          code: id === 1 ? "__proto__" : "E_FAKE_" + id,
          syscall: "UNSAFE /path",
        }),
      );
    });
    return req;
  });
  let raw;
  try {
    raw = await collect({
      ...options,
      url: "http://127.0.0.1:55479/",
      rps: 1000,
      durationMs: 80,
      deadlineMs: 1000,
    });
  } finally {
    m.mock.restore();
  }
  assert.equal(raw.records.length, 80);
  assert.ok(Object.keys(raw.transport.errorsByCode).length <= 33);
  assert.ok(raw.transport.errorsByCode.OTHER > 0);
  assert.equal(raw.transport.errorsByCode.UNKNOWN, 1);
  assert.ok(
    raw.records.every((r) => r.transportDiagnostic.errorSyscall === null),
  );
  assert.equal(
    JSON.stringify(raw).includes("SECRET_MESSAGE_NOT_TO_LOG"),
    false,
  );
  assert.equal(JSON.stringify(raw).includes("UNSAFE /path"), false);
});
test("synchronous request creation failure preserves scheduled roots and sanitized cause", async (t) => {
  const m = t.mock.method(http, "get", () => {
    throw Object.assign(new Error("do not retain this message"), {
      code: "EMFILE",
      syscall: "socket",
    });
  });
  let raw;
  try {
    raw = await collect({ ...options, url: "http://127.0.0.1:55479/" });
  } finally {
    m.mock.restore();
  }
  assert.equal(raw.records.length, 3);
  assert.ok(
    raw.records.every(
      (r) =>
        r.status === "not_sent" &&
        r.transportDiagnostic.terminalSource === "request_create_error" &&
        r.transportDiagnostic.errorCode === "EMFILE" &&
        r.transportDiagnostic.errorSyscall === "socket",
    ),
  );
  assert.equal(raw.transport.errorsByCode.EMFILE, 3);
  assert.equal(raw.collectorFailure, null);
});

test("completed transport snapshots cannot be changed by delayed request errors", async (t) => {
  const emitters = [];
  const mock = t.mock.method(http, "get", () => {
    const req = new EventEmitter();
    req.destroy = () => {};
    emitters.push(req);
    queueMicrotask(() =>
      req.emit(
        "error",
        Object.assign(new Error("not retained"), {
          code: "ECONNREFUSED",
          syscall: "connect",
        }),
      ),
    );
    return req;
  });
  let raw;
  try {
    raw = await collect({ ...options, url: "http://127.0.0.1:55479/" });
    const before = JSON.stringify(raw);
    for (const req of emitters)
      req.emit(
        "error",
        Object.assign(new Error("late"), { code: "ECONNRESET" }),
      );
    assert.equal(JSON.stringify(raw), before);
  } finally {
    mock.mock.restore();
  }
});

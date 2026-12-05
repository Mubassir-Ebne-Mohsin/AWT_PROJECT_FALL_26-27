import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  approvedProtocol,
  loadProtocol,
  registeredCases,
  executionGate,
  contentHash,
  verifySourceManifest,
} from "../lib/protocol.mjs";
test("exact approved proposal yields104 disjoint cells including a separate fallback fit", () => {
  const { protocol, approval, protocolSha256 } = loadProtocol();
  assert.equal(
    protocolSha256,
    "26cd4e9bc306e2450415ff4c83670c7c040a9219f55d2d806795946c3e96dbb2",
  );
  const cells = registeredCases(protocol);
  assert.equal(cells.length, 104);
  assert.equal(cells.filter((c) => c.phase === "fit").length, 8);
  assert.equal(cells.filter((c) => c.phase === "heldout").length, 42);
  assert.equal(cells.filter((c) => c.phase === "saturation").length, 54);
  assert.equal(
    cells.find((c) => c.cellId === "failover-fallback-fit").fixture.forceEntry,
    "fallback",
  );
  assert.ok(
    ["deferred_by_owner", "explicitly_authorized"].includes(
      approval.measurementExecution,
    ),
  );
});
test("altered proposal, false approval and wrong receipt never register", () => {
  const { approval } = loadProtocol();
  const bytes = fs.readFileSync(
    new URL("../protocol.proposed.json", import.meta.url),
  );
  assert.throws(() =>
    approvedProtocol(Buffer.concat([bytes, Buffer.from(" ")]), approval),
  );
  assert.throws(() =>
    approvedProtocol(bytes, { ...approval, protocolApproved: false }),
  );
  assert.throws(() =>
    approvedProtocol(bytes, { ...approval, approvedBy: "agent" }),
  );
});
test("owner measurement deferral cannot be overridden by free RAM", () => {
  const { protocol, approval } = loadProtocol();
  assert.equal(
    executionGate(
      { ...approval, measurementExecution: "deferred_by_owner" },
      { availableMiB: 65536, logicalCpus: 64, acPower: true },
      protocol,
    ).allowed,
    false,
  );
});
test("explicit execution still requires resource and readable AC bounds", () => {
  const { protocol, approval } = loadProtocol();
  const a = { ...approval, measurementExecution: "explicitly_authorized" };
  assert.equal(
    executionGate(
      a,
      { availableMiB: 2048, logicalCpus: 4, acPower: true },
      protocol,
    ).allowed,
    true,
  );
  for (const h of [
    { availableMiB: 2047, logicalCpus: 4 },
    { availableMiB: 9999, logicalCpus: 3 },
    { availableMiB: 9999, logicalCpus: 4, acPower: false },
  ])
    assert.equal(executionGate(a, h, protocol).allowed, false);
});
test("source freeze rejects changed code, dependencies or runtime even if numerical outputs look similar", () => {
  const base = {
    format: "x",
    files: { "engine.js": "aaa" },
    runtime: { node: "v24" },
  };
  const saved = { ...base, sha256: contentHash(base) };
  assert.equal(verifySourceManifest(saved, structuredClone(saved)), true);
  assert.throws(() =>
    verifySourceManifest(saved, { ...saved, files: { "engine.js": "bbb" } }),
  );
});
import { validateCollection } from "../lib/protocol.mjs";
import { arrivalOffsets } from "../lib/collector.mjs";
import { summarizeRecords } from "../lib/analysis.mjs";
function syntheticCollectionVector() {
  const { protocol } = loadProtocol(),
    cell = registeredCases(protocol).find(
      (c) => c.phase === "fit" && c.family === "single",
    );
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
    records,
    memory: Array.from({ length: 44 }, (_, i) => ({
      elapsedMs: i * 1000,
      availableMiB: 8192,
    })),
    elapsedMs: 43000,
    transport: { oversizedResponses: 0 },
    collectorFailure: null,
  };
  const summary = summarizeRecords(records, {
    ...cell.timing,
    expectedRootIds: records.map((r) => r.id),
  });
  return { protocol, cell, raw, summary };
}
test("validity rejects a missing root or altered seed even when supplied summary looks healthy", () => {
  for (const kind of ["missing", "seed"]) {
    const { protocol, cell, raw, summary } = syntheticCollectionVector();
    if (kind === "missing") raw.records.pop();
    else raw.config.seed++;
    assert.equal(validateCollection(raw, summary, cell, protocol).valid, false);
  }
});
test("warmup generator loss cannot disappear behind a healthy measured-arrival cohort", () => {
  const { protocol, cell, raw, summary } = syntheticCollectionVector();
  raw.records[0] = {
    ...raw.records[0],
    status: "not_sent",
    sentMs: null,
    completedMs: null,
  };
  assert.equal(summary.notSentCount, 0);
  assert.equal(validateCollection(raw, summary, cell, protocol).valid, false);
});
test("missing, low, gapped or future memory telemetry makes the attempt invalid", () => {
  for (const kind of ["missing", "low", "gap", "future"]) {
    const { protocol, cell, raw, summary } = syntheticCollectionVector();
    if (kind === "missing") raw.memory = [];
    if (kind === "low") raw.memory[1].availableMiB = 1535;
    if (kind === "gap") raw.memory.splice(1, 3);
    if (kind === "future") raw.memory.at(-1).elapsedMs = raw.elapsedMs + 1;
    assert.equal(
      validateCollection(raw, summary, cell, protocol).valid,
      false,
      kind,
    );
  }
});
test("collector aborts, oversized responses and excessive send lateness cannot become numerical acceptance", () => {
  for (const kind of ["abort", "bytes", "late"]) {
    const { protocol, cell, raw, summary } = syntheticCollectionVector();
    if (kind === "abort") raw.collectorFailure = "test-only-fault";
    if (kind === "bytes") raw.transport.oversizedResponses = 1;
    if (kind === "late") summary.latenessP99Ms = 5.001;
    assert.equal(validateCollection(raw, summary, cell, protocol).valid, false);
  }
});

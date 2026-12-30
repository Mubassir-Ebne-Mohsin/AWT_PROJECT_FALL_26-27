import test from "node:test";
import os from "node:os";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { main, campaign } from "../cli.mjs";
import {
  workspace,
  loadProtocol,
  sourceManifest,
  registeredCases,
  executionGate,
} from "../lib/protocol.mjs";
test("status reflects the current receipt and resource gate without pretending acceptance", async () => {
  const { report } = await main(["status"]);
  assert.equal(report.protocolApproved, true);
  assert.equal(report.registeredCellCount, 104);
  assert.equal(
    report.measurementExecution,
    loadProtocol().approval.measurementExecution,
  );
  assert.deepEqual(
    report.executionGate,
    executionGate(
      loadProtocol().approval,
      report.host,
      loadProtocol().protocol,
    ),
  );
  assert.match(report.acceptance, /^not run;/);
  assert.equal(report.productionCalibrated, false);
});
test("campaign refuses before any output directory, fixture or PostgreSQL startup while owner deferred", async (t) => {
  const id = "deferred-owner-guard-test";
  const target = path.join(workspace, "runs", id);
  assert.equal(fs.existsSync(target), false);
  const originalRead = fs.readFileSync;
  const receipt = {
    ...loadProtocol().approval,
    measurementExecution: "deferred_by_owner",
  };
  const readMock = t.mock.method(fs, "readFileSync", function (file, ...args) {
    if (path.resolve(String(file)) === path.join(workspace, "approval.json"))
      return JSON.stringify(receipt);
    return originalRead.call(this, file, ...args);
  });
  // Independent safety guard: this test cannot start a campaign even if deferral breaks.
  const memoryMock = t.mock.method(os, "freemem", () => 0);
  let result;
  try {
    result = await campaign(id);
  } finally {
    readMock.mock.restore();
    memoryMock.mock.restore();
  }
  assert.equal(result.exitCode, 2);
  assert.equal(result.report.measurementsStarted, false);
  assert.ok(
    result.report.reasons.includes(
      "Measured execution remains deferred by owner",
    ),
  );
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(path.join(workspace, ".runtime", id)), false);
});
test("all104 registered cases and the exact approved hash are accessible without executing them", async () => {
  const p = await main(["plan"]);
  assert.equal(p.report.cells.length, 104);
  const approved = loadProtocol();
  assert.equal(p.report.protocolSha256, approved.protocolSha256);
  assert.equal(p.report.cells.filter((c) => c.phase === "fit").length, 8);
});
test("fixed source manifest includes raw and compiled numerical sources and dependency/runtime evidence", () => {
  const source = sourceManifest();
  assert.ok(source.files["calibration/region-lab/cli.mjs"]);
  assert.ok(source.files["calibration/region-lab/run-approved-campaign.ps1"]);
  assert.ok(
    Object.keys(source.files).some((k) =>
      k.endsWith("engine/component-engine.ts"),
    ),
  );
  assert.ok(
    Object.keys(source.files).some((k) =>
      k.endsWith("engine/component-engine.js"),
    ),
  );
  assert.ok(source.files["nest-boilerplate/nest-boilerplate/pnpm-lock.yaml"]);
  assert.ok(source.runtime.pg);
  assert.equal(source.sha256.length, 64);
});
test("CLI executable entry point works with spaces in the workspace path", () => {
  const value = JSON.parse(
    execFileSync(
      process.execPath,
      [path.join(workspace, "cli.mjs"), "status"],
      { encoding: "utf8", windowsHide: true },
    ),
  );
  assert.equal(
    value.measurementExecution,
    loadProtocol().approval.measurementExecution,
  );
  assert.equal(value.registeredCellCount, 104);
});
import { physicalPhases } from "../cli.mjs";
function syntheticPhaseVector() {
  const { protocol } = loadProtocol();
  const cell = registeredCases(protocol).find(
    (c) => c.family === "failover" && c.phase === "heldout",
  );
  const types = [
      "primary-failure",
      "observed-failure",
      "switch-complete",
      "recovery",
      "observed-recovery",
      "failback-complete",
    ],
    times = [20000, 20500, 20750, 23000, 23500, 23750];
  const metrics = {
    elapsedMs: 43000,
    events: types
      .map((type, i) => ({ type, atMs: times[i] }))
      .concat([
        {
          type: "health-observation",
          target: "primary",
          healthy: false,
          atMs: 20500,
        },
        {
          type: "health-observation",
          target: "primary",
          healthy: true,
          atMs: 23500,
        },
        {
          type: "dispatch-selected",
          target: "fallback",
          route: "fallback",
          rootId: 0,
          atMs: 20760,
        },
        {
          type: "dispatch-selected",
          target: "primary",
          route: "primary",
          rootId: 1,
          atMs: 23760,
        },
      ]),
    completions: [
      {
        kind: "http",
        rootId: 0,
        route: "fallback",
        status: 200,
        completedMs: 20780,
      },
      {
        kind: "http",
        rootId: 1,
        route: "primary",
        status: 200,
        completedMs: 23780,
      },
    ],
  };
  const raw = {
    records: [
      { id: 0, scheduledMs: 20740, status: "success" },
      { id: 1, scheduledMs: 23740, status: "success" },
    ],
  };
  return {
    protocol,
    cell,
    metrics,
    raw,
    begin: { beginSentMs: 1, beginAckMs: 2 },
  };
}
test("phase validation binds primary probes and real successful dispatched roots to each transition", () => {
  const v = syntheticPhaseVector();
  assert.equal(
    physicalPhases(v.metrics, v.begin, v.raw, v.protocol, v.cell).events.length,
    6,
  );
  for (const fault of [
    "target",
    "unknown-root",
    "failed-response",
    "stale-dispatch",
  ]) {
    const x = syntheticPhaseVector();
    if (fault === "target")
      x.metrics.events.find((e) => e.type === "health-observation").target =
        "fallback";
    if (fault === "unknown-root") x.raw.records = [];
    if (fault === "failed-response") x.metrics.completions[1].status = 500;
    if (fault === "stale-dispatch")
      x.metrics.events.find(
        (e) => e.type === "dispatch-selected" && e.target === "primary",
      ).atMs = 23740;
    assert.equal(
      physicalPhases(x.metrics, x.begin, x.raw, x.protocol, x.cell),
      null,
      fault,
    );
  }
});

test("authorized status distinguishes unmet resources from readiness without claiming acceptance", async (t) => {
  assert.equal(
    loadProtocol().approval.measurementExecution,
    "explicitly_authorized",
  );
  const memory = t.mock.method(os, "freemem", () => 0);
  try {
    const blocked = (await main(["status"])).report;
    assert.equal(blocked.executionGate.allowed, false);
    assert.equal(blocked.acceptance, "not run; execution prerequisites unmet");
    assert.equal(blocked.productionCalibrated, false);
  } finally {
    memory.mock.restore();
  }
});
test("authorized campaign with insufficient RAM refuses before registration or service startup", async (t) => {
  const id = "authorized-memory-guard-test";
  const target = path.join(workspace, "runs", id);
  assert.equal(fs.existsSync(target), false);
  const memory = t.mock.method(os, "freemem", () => 0);
  let result;
  try {
    result = await campaign(id);
  } finally {
    memory.mock.restore();
  }
  assert.equal(result.exitCode, 2);
  assert.equal(result.report.measurementsStarted, false);
  assert.ok(result.report.reasons.some((r) => r.includes("2048 MiB")));
  assert.equal(
    result.report.reasons.includes(
      "Measured execution remains deferred by owner",
    ),
    false,
  );
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(path.join(workspace, ".runtime", id)), false);
});

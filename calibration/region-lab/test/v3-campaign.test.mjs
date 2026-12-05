import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createV3Orchestrator, campaignV3, mainV3 } from "../lib/v3-campaign.mjs";
import { contentHash, sha256, loadProtocol, workspace } from "../lib/protocol.mjs";
import { summarizeRecords } from "../lib/analysis.mjs";

// No sockets/processes/real campaign artifacts: all execution below uses an in-memory filesystem,
// synthetic observations/profiles/predictions and a virtual cooldown clock.
const original = fs.readFileSync(new URL("../protocol.v3.corrected.proposed.json", import.meta.url), "utf8");
const clone = structuredClone;
function harness(options = {}) {
  const protocol = JSON.parse(original), protocolSha256 = sha256(original);
  const files = new Map(), directories = new Set(), events = [];
  const root = path.resolve("synthetic-v3-only"), dir = path.join(root, "runs", "test-run");
  let clock = 1000000, sourceChanged = false, calls = 0, fitCalls = 0, predictCalls = 0, hostCalls = 0;
  const approval = { format: "stressforge-region-calibration-approval-v1", approvedBy: "owner", approvedOn: "2026-11-29",
    protocolApproved: true, protocolSha256, measurementExecution: options.deferred ? "deferred_by_owner" : "explicitly_authorized" };
  const sources = { format: "synthetic-source-manifest", files: { "synthetic/tool.mjs": "a".repeat(64) },
    runtime: { node: "synthetic", pg: "synthetic" }, sha256: "b".repeat(64) };
  const store = (file, value) => files.set(file, Buffer.from(typeof value === "string" ? value : JSON.stringify(value)));
  const read = (relative) => JSON.parse(files.get(path.join(dir, relative)).toString());
  const write = (relative, value) => store(path.join(dir, relative), value);
  store(path.join(root, "protocol.json"), original);
  const baseCell = (row, extra, phase) => ({ family: row.family, ...extra, phase,
    cellId: extra.cellId ?? extra.id, timing: clone(protocol.timing), fixture: { ...row.fixture, ...(phase === "fit" ? { outageDurationMs: 0 } : {}) } });
  const fits = protocol.familyCases.map((row) => baseCell(row, row.fit, "fit"));
  fits.push(baseCell(protocol.familyCases.find((r) => r.family === "failover"),
    { ...protocol.additionalFittingCases[0], fixture: undefined }, "fit"));
  fits[7].fixture = { ...fits[7].fixture, forceEntry: "fallback", outageDurationMs: 0 };
  const pilots = protocol.operationalPilot.cases.flatMap((entry) => [202, 303].map((seed) =>
    baseCell(protocol.familyCases.find((r) => r.family === entry.family),
      { ...entry, seed, id: `${entry.family}-pilot-${entry.rps}`, cellId: `${entry.family}-pilot-${entry.rps}-seed${seed}` }, "pilot")));
  const references = Object.fromEntries(protocol.saturation.families.map((family) => [family,
    { referenceRps: 100, absoluteRps: protocol.saturation.relativeLoads.map((x) => x * 100) }]));
  const validation = protocol.familyCases.flatMap((row) => row.heldout.flatMap((entry) => protocol.repetitions.map((seed) =>
    baseCell(row, { ...entry, seed, cellId: `${entry.id}-seed${seed}` }, "heldout"))));
  for (const family of protocol.saturation.families) for (const load of protocol.saturation.relativeLoads)
    for (const seed of protocol.saturation.repetitions) {
      const c = baseCell(protocol.familyCases.find((r) => r.family === family),
        { id: `${family}-saturation-${load}`, cellId: `${family}-saturation-${load}-seed${seed}`, seed,
          rps: load * 100, relativeLoad: load, referenceCapacityRps: 100 }, "saturation");
      c.timing = { ...protocol.timing, warmupMs: 5000, durationMs: 10000 }; validation.push(c);
    }
  function plan(cell) {
    const payload = { format: "stressforge-region-arrival-plan-v3", cellId: cell.cellId, phase: cell.phase,
      rps: cell.rps, seed: cell.seed, warmupMs: cell.timing.warmupMs, durationMs: cell.timing.durationMs,
      roots: [{ id: 0, scheduledMs: 1 }, { id: 1, scheduledMs: cell.timing.warmupMs + 2 }] };
    return { ...payload, sha256: sha256(JSON.stringify(payload)) };
  }
  function input(cell, profiles, p, arrivalPlan) {
    return { format: "stressforge-region-measured-calibration-v3", input: { cell: clone(cell) },
      arrivalPlan: clone(arrivalPlan), protocolSemanticSha256: contentHash(p), frozenFitSha256: contentHash(profiles) };
  }
  const deps = {
    workspace: root, fs: {
      readFileSync(file, encoding) { assert.ok(files.has(file), `missing synthetic file ${file}`);
        return encoding ? files.get(file).toString() : files.get(file); },
      existsSync(file) { return files.has(file) || directories.has(file); },
      mkdirSync(file, opts) { assert.ok(opts?.recursive || !directories.has(file)); directories.add(file); events.push("mkdir"); },
    },
    runDirectory: (id) => { assert.equal(id, "test-run"); return dir; },
    protocolFiles: () => ({ protocol: "protocol.json" }),
    loadProtocol: () => ({ protocol: clone(protocol), approval: clone(approval), protocolSha256 }),
    resources: () => ({ availableMiB: options.lowMemory ? 1 : 10000, logicalCpus: 12, acPower: true }),
    hostState: async () => { events.push("host"); hostCalls++;
      return options.failAtHost === hostCalls ? { ...deps.resources(), availableMiB: 1 } : deps.resources(); },
    sourceManifest: () => { events.push("source-freeze"); return clone(sources); },
    verifySourceManifest: (value) => { assert.ok(!sourceChanged, "source changed"); assert.deepEqual(value, sources); },
    persist(_dir, relative, value) {
      const file = path.join(_dir, relative); assert.ok(!files.has(file), "exclusive artifact write");
      events.push("write:" + relative); store(file, value);
      return { file: relative, sha256: sha256(files.get(file)) };
    },
    pilotCells: () => clone(pilots), initialFitCells: () => clone(fits),
    createArrivalPlan: plan,
    validateArrivalPlan(value, cell) { assert.deepEqual(value, plan(cell)); return clone(value); },
    validateV3Profiles(profiles) { assert.equal(profiles.length, 8);
      assert.ok(profiles.every((p) => p.methodVersion === 3 && p.format === "stressforge-region-fitted-profile-v1")); },
    deriveValidationCells: (_protocol, profiles) => { deps.validateV3Profiles(profiles);
      return { cells: clone(validation), references: clone(references) }; },
    startOwnedPostgres: async () => { events.push("pg-start"); return { config: { synthetic: true },
      stop: async () => { events.push("pg-stop"); if (options.cleanupFailure) throw new Error("synthetic cleanup failure"); } }; },
    sleep: async (ms) => { assert.equal(ms, 60000); events.push("cooldown");
      if (options.cooldownFailure) throw new Error("synthetic cooldown interrupted"); clock += ms; },
    now: () => clock,
    progress: () => {},
    async physicalCell(cell, _p, _pg, _progress, arrivalPlan) {
      calls++; events.push("physical:" + cell.phase);
      assert.deepEqual(arrivalPlan, plan(cell));
      assert.ok(files.has(path.join(dir, "registration.json")));
      if (cell.phase === "heldout" || cell.phase === "saturation") {
        const derived = read("derived-validation-plan.json");
        assert.equal(derived.plans.length, 96);
        assert.ok(derived.plans.every((p) => files.has(path.join(dir, p.file))));
      }
      const invalid = (options.invalidPilot && calls === 1) || (options.invalidFit && cell.phase === "fit");
      const raw = { kind: "physical-http-measurement-v1", arrivalPlanSha256: arrivalPlan.sha256,
        config: { rps: cell.rps, seed: cell.seed, ...cell.timing, arrival: "poisson" },
        records: arrivalPlan.roots.map((r) => ({ ...r, sentMs: r.scheduledMs + 1, completedMs: r.scheduledMs + 10,
          status: "success", statusCode: 200, transportDiagnostic: { terminalSource: options.transportFailure && calls === 1
            ? "request_error" : "response_end", socketAssigned: true, connected: true, reusedSocket: false,
            writeFinished: true, errorCode: null, errorSyscall: null } })), transport: { diagnosticsVersion: 1 } };
      if (options.badRawPlan && calls === 1) raw.arrivalPlanSha256 = "0".repeat(64);
      return { cell: clone(cell), raw, metrics: { family: cell.family, synthetic: true }, metadata: { synthetic: true }, begin: {},
        validity: { valid: !invalid, reasons: invalid ? ["synthetic invalid collection"] : [] } };
    },
    summarizePhysical(observation, cell) {
      assert.equal(observation.raw.config.rps, cell.rps);
      assert.equal(observation.metrics.family, cell.family);
      return { summary: summarizeRecords(observation.raw.records, { ...cell.timing,
        expectedRootIds: [0, 1], allServiceRootsCaptured: true }), validity: clone(observation.validity) };
    },
    fitCellV3(raw, metrics, cell) {
      fitCalls++;
      if (options.badFit) throw new Error("synthetic fitting rejection");
      return { format: "stressforge-region-fitted-profile-v1", methodVersion: 3,
        caseId: cell.id, family: cell.family, seed: cell.seed, rps: cell.rps,
        rawSha256: contentHash(raw), metricsSha256: contentHash(metrics), stages: { app: { meanMs: 10 } },
        channels: { observation: { synthetic: true } } };
    },
    buildMeasuredInput: input,
    predictV3(cell, profiles, p, arrivalPlan) {
      predictCalls++; events.push("predict"); assert.ok(files.has(path.join(dir, "derived-validation-plan.json")));
      const envelope = input(cell, profiles, p, arrivalPlan);
      const records = arrivalPlan.roots.filter((r) => r.scheduledMs >= cell.timing.warmupMs)
        .map((r) => ({ ...r, sentMs: r.scheduledMs, completedMs: r.scheduledMs + 10, status: "success" }));
      return { kind: "numerical-prediction-not-measurement", calibrationMethodVersion: 3,
        input: envelope, inputSha256: contentHash(envelope), records,
        result: { engineVersion: "region-lab-calibration-measured-v3", inputHash: sha256(JSON.stringify(envelope)),
          calibrationProvenance: { arrivalPlanSha256: arrivalPlan.sha256,
            protocolSemanticSha256: contentHash(p), frozenFitSha256: contentHash(profiles) },
          summary: { offeredRequests: 1, successfulRequests: 1, failedRequests: 0 } } };
    },
    physicalPhases: () => null,
    evaluateHeldout(value) {
      assert.deepEqual(value.saturationReferences, Object.fromEntries(Object.entries(references).map(([k, v]) => [k, v.absoluteRps])));
      assert.equal(value.cells.length, 42);
      if (options.numericalFail) return { status: "fail", acceptance: false, synthetic: true };
      return { status: "pass", acceptance: true, synthetic: true };
    },
  };
  const orchestrator = createV3Orchestrator(deps);
  function tamper(relative, mutate, repair = true) {
    const value = read(relative); mutate(value); write(relative, value);
    if (!repair || relative === "measurements.json") return;
    const saved = read("measurements.json");
    const hash = sha256(files.get(path.join(dir, relative)));
    if (relative === "registration.json") saved.registrationSha256 = hash;
    if (relative === "fit-manifest.json") saved.fitArtifact.sha256 = hash;
    if (relative === "derived-validation-plan.json") saved.derivedArtifact.sha256 = hash;
    for (const ref of saved.artifacts) {
      if (ref.file === relative) ref.sha256 = hash;
      if (ref.prediction?.file === relative) ref.prediction.sha256 = hash;
    }
    write("measurements.json", saved);
  }
  return { ...orchestrator, deps, events, files, read, write, tamper, approval, fits, pilots, validation,
    counters: () => ({ calls, fitCalls, predictCalls }), changeSource: () => { sourceChanged = true; } };
}

test("deferred receipt and insufficient memory refuse before any artifacts, source freeze or PG", async () => {
  for (const options of [{ deferred: true }, { lowMemory: true }]) {
    const h = harness(options); const initialFiles = h.files.size;
    const result = await h.campaign("test-run");
    assert.equal(result.exitCode, 2); assert.equal(result.report.measurementsStarted, false);
    assert.equal(h.files.size, initialFiles); assert.deepEqual(h.events, []);
    assert.deepEqual(h.counters(), { calls: 0, fitCalls: 0, predictCalls: 0 });
  }
});

test("real runner with explicit deferred fixture refuses without directories or services regardless of owner receipt", async (t) => {
  const receipt = { ...loadProtocol(3).approval, measurementExecution: "deferred_by_owner" };
  const originalRead = fs.readFileSync;
  t.mock.method(fs, "readFileSync", function(file, ...args) {
    if (path.resolve(String(file)) === path.join(workspace,"approval.v3.json")) return JSON.stringify(receipt);
    return originalRead.call(this,file,...args);
  });
  // Independent safety guard: a broken deferral fixture still cannot start traffic.
  t.mock.method(os,"freemem",()=>0);
  const runId = "v3-deferred-synthetic-gate-only";
  const dir = path.join(workspace, "runs", runId); assert.equal(fs.existsSync(dir), false);
  const result = await campaignV3(runId);
  assert.equal(result.exitCode, 2); assert.equal(result.report.measurementsStarted, false);
  assert.match(result.report.reason,/Measured execution remains deferred by owner/);
  assert.equal(fs.existsSync(dir), false);
});

test("v3 plan reports only initial16 and deferred96; no artifacts or model calls", async () => {
  const h = harness({ deferred: true });
  const result = await h.main(["plan"]);
  assert.equal(result.report.cells.length, 16); assert.equal(result.report.derivedValidationCellCount, 96);
  assert.equal(result.report.maximumTotalCells, 112); assert.deepEqual(h.events, []);
  assert.equal((await h.main(["status"])).report.executionGate.allowed, false);
  await assert.rejects(h.main(["unknown"]));
});

test("synthetic full orchestration freezes plans, pilot8, cooldown, fit8 then96 with no analyzer model rerun", async () => {
  const h = harness(); const result = await h.campaign("test-run");
  assert.equal(result.report.synthetic, true); assert.equal(result.exitCode, 0);
  assert.deepEqual(h.events.filter((v) => v.startsWith("physical:")),
    [...Array(8).fill("physical:pilot"), ...Array(8).fill("physical:fit"),
      ...Array(42).fill("physical:heldout"), ...Array(54).fill("physical:saturation")]);
  assert.ok(h.events.indexOf("cooldown") < h.events.indexOf("physical:fit"));
  assert.ok(h.events.indexOf("write:fit-manifest.json") < h.events.indexOf("write:derived-validation-plan.json"));
  assert.ok(h.events.indexOf("write:derived-validation-plan.json") < h.events.indexOf("predict"));
  assert.equal(h.events.filter((e) => e === "pg-start").length, 1);
  assert.equal(h.events.filter((e) => e === "pg-stop").length, 1);
  assert.deepEqual(h.counters(), { calls: 112, fitCalls: 16, predictCalls: 96 });
  const before = h.counters().predictCalls;
  assert.equal(h.analyzeRun("test-run").status, "pass");
  assert.equal(h.counters().predictCalls, before);
});

test("first invalid pilot or initial transport failure stops before cooldown/fitting without retry", async () => {
  for (const options of [{ invalidPilot: true }, { transportFailure: true }]) {
    const h = harness(options); const result = await h.campaign("test-run");
    assert.equal(result.exitCode, 2); assert.equal(h.counters().calls, 1);
    assert.equal(h.counters().fitCalls, 0); assert.equal(h.counters().predictCalls, 0);
    assert.equal(h.events.includes("cooldown"), false); assert.equal(h.events.at(-2), "write:measurements.json");
    assert.equal(h.read("measurements.json").fitArtifact, null);
  }
});

test("first invalid fit or fitter rejection stops immediately and freezes no dependent manifest", async () => {
  for (const options of [{ invalidFit: true }, { badFit: true }]) {
    const h = harness(options); const result = await h.campaign("test-run");
    assert.equal(result.exitCode, 2); assert.equal(h.counters().calls, 9); assert.equal(h.counters().predictCalls, 0);
    assert.equal(h.read("measurements.json").fitArtifact, null); assert.equal(h.read("measurements.json").derivedArtifact, null);
  }
});

test("interrupted cooldown remains inconclusive and never starts fitting", async () => {
  const h = harness({ cooldownFailure: true }); const result = await h.campaign("test-run");
  assert.equal(result.exitCode, 2); assert.equal(h.counters().calls, 8); assert.equal(h.counters().fitCalls, 0);
});

test("cleanup failure prevents acceptance while an existing valid numerical fail retains precedence", async () => {
  for (const numericalFail of [false, true]) {
    const h = harness({ cleanupFailure: true, numericalFail }); const result = await h.campaign("test-run");
    assert.equal(result.report.status, numericalFail ? "fail" : "inconclusive");
    assert.equal(result.report.acceptance, false); assert.equal(h.read("measurements.json").cleanupComplete, false);
  }
});

test("analyze rejects altered raw bytes and recomputes cell/plan binding even after repaired file hashes", async () => {
  for (const [mutate, repair, error] of [
    [(o) => { o.raw.records[0].status = "timeout"; }, false, /ARTIFACT_HASH/],
    [(o) => { o.raw.arrivalPlanSha256 = "0".repeat(64); }, true, /RAW_PLAN_HASH/],
    [(o) => { o.cell.fixture.workMs++; }, true, /PHYSICAL_CELL_BINDING/],
    [(o) => { o.raw.records[1].scheduledMs++; }, true, /ROOT_PLAN_BINDING/],
  ]) {
    const h = harness(); await h.campaign("test-run");
    h.tamper("raw/" + h.fits[0].cellId + ".json", mutate, repair);
    assert.throws(() => h.analyzeRun("test-run"), error);
  }
});

test("analyze rejects stale source/approval/registration and altered frozen fit or derived references", async () => {
  for (const scenario of ["source", "approval", "registration", "normalized", "fit", "derived"]) {
    const h = harness(); await h.campaign("test-run");
    if (scenario === "source") h.changeSource();
    if (scenario === "approval") h.approval.approvedOn = "2026-11-30";
    if (scenario === "registration") h.tamper("registration.json", (r) => { r.cells[0].rps++; });
    if (scenario === "normalized") h.tamper("registration.json", (r) => { r.normalizedApproval.approvedBy = "not-owner"; });
    if (scenario === "fit") h.tamper("fit-manifest.json", (r) => { r.profiles[0].rawSha256 = "0".repeat(64); });
    if (scenario === "derived") h.tamper("derived-validation-plan.json", (r) => { r.references.single.absoluteRps[0]++; });
    assert.throws(() => h.analyzeRun("test-run"));
  }
});

test("analyze validates every frozen validation plan and the exact reconstructed96 configs", async () => {
  for (const scenario of ["plan", "cells"]) {
    const h = harness(); await h.campaign("test-run");
    if (scenario === "cells") h.tamper("derived-validation-plan.json", (r) => { r.cells[95].rps++; });
    else {
      const derived = h.read("derived-validation-plan.json"), ref = derived.plans[95];
      const plan = h.read(ref.file); plan.roots[1].scheduledMs++; h.write(ref.file, plan);
      h.tamper("derived-validation-plan.json", (r) => { r.plans[95].sha256 = sha256(JSON.stringify(plan)); });
    }
    assert.throws(() => h.analyzeRun("test-run"));
  }
});

test("saved prediction engine/input/provenance/root/accounting changes are rejected without running model", async () => {
  const mutations = [
    (p) => { p.result.engineVersion = "region-lab-calibration-empirical-v2"; },
    (p) => { p.input.input.cell.rps++; },
    (p) => { p.result.calibrationProvenance.arrivalPlanSha256 = "0".repeat(64); },
    (p) => { p.result.calibrationProvenance.frozenFitSha256 = "0".repeat(64); },
    (p) => { p.records[0].id = 0; },
    (p) => { p.result.summary.successfulRequests = 0; },
  ];
  for (const mutate of mutations) {
    const h = harness(); await h.campaign("test-run"); const calls = h.counters().predictCalls;
    h.tamper("predictions/" + h.validation[95].cellId + ".json", mutate);
    assert.throws(() => h.analyzeRun("test-run")); assert.equal(h.counters().predictCalls, calls);
  }
});

test("unexpected, duplicated or reordered artifact identities are refused", async () => {
  for (const mutate of [
    (s) => { s.artifacts[111].cellId = "foreign"; },
    (s) => { s.artifacts[111] = s.artifacts[110]; },
    (s) => { [s.artifacts[0], s.artifacts[1]] = [s.artifacts[1], s.artifacts[0]]; },
  ]) {
    const h = harness(); await h.campaign("test-run"); h.tamper("measurements.json", mutate);
    assert.throws(() => h.analyzeRun("test-run"), /ARTIFACT_ORDER/);
  }
});


test("actual v3 main plan wiring exposes the fresh initial matrix without artifacts", async () => {
  const result = await mainV3(["plan"]);
  assert.equal(result.exitCode, 0);
  assert.equal(result.report.cells.filter((c) => c.phase === "pilot").length, 8);
  assert.equal(result.report.cells.filter((c) => c.phase === "fit").length, 8);
  assert.equal(result.report.derivedValidationCellCount, 96);
});

test("host gate refusal happens before registration or PostgreSQL; midrun gate does not retry", async () => {
  const h = harness({ failAtHost: 1 }); const size = h.files.size;
  assert.equal((await h.campaign("test-run")).exitCode, 2);
  assert.equal(h.files.size, size); assert.deepEqual(h.events, ["host"]);
  const later = harness({ failAtHost: 3 });
  assert.equal((await later.campaign("test-run")).exitCode, 2);
  assert.equal(later.counters().calls, 0);
  assert.equal(later.events.filter((e) => e === "pg-stop").length, 1);
});

test("missing validation artifacts or prediction prevent acceptance without rerunning model", async () => {
  for (const scenario of ["tail", "prediction"]) {
    const h = harness(); await h.campaign("test-run");
    h.tamper("measurements.json", (s) => {
      if (scenario === "tail") s.artifacts.pop();
      else delete s.artifacts[111].prediction;
    });
    const calls = h.counters().predictCalls;
    assert.equal(h.analyzeRun("test-run").status, "inconclusive");
    assert.equal(h.counters().predictCalls, calls);
  }
});

test("analysis refuses continuation after an invalid pilot and altered cooldown evidence", async () => {
  for (const scenario of ["pilot", "cooldown"]) {
    const h = harness(); await h.campaign("test-run");
    if (scenario === "pilot") h.tamper("raw/" + h.pilots[0].cellId + ".json", (o) => {
      o.validity = { valid: false, reasons: ["synthetic pilot failure"] };
    });
    else h.tamper("measurements.json", (s) => { s.cooldown.completedAtMs = s.cooldown.startedAtMs + 59999; });
    assert.throws(() => h.analyzeRun("test-run"), scenario === "pilot" ? /CONTINUED_AFTER_INVALID_PILOT/ : /COOLDOWN_EVIDENCE/);
  }
});


test("malformed physical lineage stops the campaign and retains a refused-analysis report", async () => {
  const h = harness({ badRawPlan: true }); const result = await h.campaign("test-run");
  assert.equal(result.exitCode, 2); assert.match(result.report.analysisFailure, /RAW_PLAN_HASH/);
  assert.equal(h.counters().calls, 1); assert.equal(h.counters().fitCalls, 0);
  assert.equal(h.read("measurements.json").artifacts.length, 1);
  assert.equal(h.read("report.json").acceptance, false);
  assert.throws(() => h.analyzeRun("test-run"), /RAW_PLAN_HASH/);
});

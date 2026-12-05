import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {fileURLToPath} from "node:url";
import { createV3Orchestrator } from "../lib/v3-campaign.mjs";
import { contentHash, sha256 } from "../lib/protocol.mjs";
import { createV4Orchestrator, campaignV4, mainV4 } from "../lib/v4-campaign.mjs";
import { pilotValidity } from "../lib/v3-method.mjs";
import { summarizeRecords } from "../lib/analysis.mjs";

// No sockets/processes/real campaign artifacts: all execution below uses an in-memory filesystem,
// synthetic observations/profiles/predictions and a virtual cooldown clock.
const protocolText = (version) => fs.readFileSync(new URL(version === 4 ? "../protocol.v4.proposed.json" : "../protocol.v3.corrected.proposed.json", import.meta.url), "utf8");
const clone = structuredClone;
function harness(options = {}) {
  const version = options.version ?? 4, original = protocolText(version);
  const protocol = JSON.parse(original), protocolSha256 = sha256(original);
  const files = new Map(), directories = new Set(), events = [];
  const root = path.resolve(`synthetic-v${version}-only`), dir = path.join(root, "runs", "test-run");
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
    protocolFiles: (requested) => { assert.equal(requested, version); return { protocol: "protocol.json" }; },
    loadProtocol: (requested) => { assert.equal(requested, version); return { protocol: clone(protocol), approval: clone(approval), protocolSha256 }; },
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
    pilotValidity(observation, cell, actualProtocol) {
      assert.ok(cell.phase === "pilot"); assert.deepEqual(actualProtocol, protocol);
      return pilotValidity(observation);
    },
    pilotCells: () => clone(pilots), initialFitCells: () => clone(fits),
    createArrivalPlan: plan,
    validateArrivalPlan(value, cell) { assert.deepEqual(value, plan(cell)); return clone(value); },
    validateV3Profiles(profiles) { assert.equal(profiles.length, 8);
      assert.ok(profiles.every((p) => p.methodVersion === version && p.format === "stressforge-region-fitted-profile-v1")); },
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
        validity: { valid: !invalid, reasons: invalid ? ["synthetic invalid collection"] : [] },
        ...(options.cachedLifecycleInvalid && calls === 1 ? { lifecycleValidity: { valid: false, reasons: ["cached lifecycle invalid"] } } : {}) };
    },
    summarizePhysical(observation, cell) {
      assert.equal(observation.raw.config.rps, cell.rps);
      assert.equal(observation.metrics.family, cell.family);
      return { summary: summarizeRecords(observation.raw.records, { ...cell.timing,
        expectedRootIds: [0, 1], allServiceRootsCaptured: true }), validity: options.resummaryValid ? { valid: true, reasons: [] } : clone(observation.validity) };
    },
    fitCellV3(raw, metrics, cell) {
      fitCalls++;
      if (options.badFit) throw new Error("synthetic fitting rejection");
      return { format: "stressforge-region-fitted-profile-v1", methodVersion: options.badProfileVersion ? 3 : version,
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
      return { kind: "numerical-prediction-not-measurement", calibrationMethodVersion: options.badPredictionVersion ? 3 : version,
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
  const orchestrator = version === 4 ? createV4Orchestrator(deps)
    : options.explicitVersion ? createV3Orchestrator(deps, 3) : createV3Orchestrator(deps);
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

test("shared factory accepts only numeric versions3/4 and default v3 outputs match explicit3", async () => {
  for (const version of [0, 1, 2, 5, "4", null])
    assert.throws(() => createV3Orchestrator({}, version), /UNSUPPORTED_VERSION/);
  const implicit = harness({ version: 3 }), explicit = harness({ version: 3, explicitVersion: true });
  assert.deepEqual(await implicit.campaign("test-run"), await explicit.campaign("test-run"));
  assert.deepEqual([...implicit.files], [...explicit.files]);
  assert.equal((await implicit.main(["status"])).report.calibrationMethodVersion, 3);
  assert.equal(implicit.read("registration.json").format, "stressforge-region-calibration-registration-v3");
});

test("v4 receipt/resource refusals precede source freeze, writes and services", async () => {
  for (const options of [{ deferred: true }, { lowMemory: true }, { failAtHost: 1 }]) {
    const h = harness(options), count = h.files.size;
    const result = await h.campaign("test-run");
    assert.equal(result.exitCode, 2); assert.equal(result.report.measurementsStarted, false);
    assert.equal(h.files.size, count);
    assert.deepEqual(h.events, options.failAtHost ? ["host"] : []);
    assert.deepEqual(h.counters(), { calls: 0, fitCalls: 0, predictCalls: 0 });
  }
});

test("v4 status/plan expose method4 with no synthetic campaign side effects", async () => {
  const h = harness({ deferred: true });
  const status = await h.main(["status"]), plan = await h.main(["plan"]);
  assert.equal(status.report.calibrationMethodVersion, 4);
  assert.equal(status.report.executionGate.allowed, false);
  assert.equal(plan.report.cells.length, 16); assert.equal(plan.report.derivedValidationCellCount, 96);
  assert.equal(plan.report.maximumTotalCells, 112); assert.deepEqual(h.events, []);
});

test("v4 freezes plans, pilot8/cooldown/fit8/validation96 and all v4 manifests before use", async () => {
  const h = harness(), result = await h.campaign("test-run");
  assert.equal(result.exitCode, 0); assert.equal(result.report.synthetic, true);
  assert.deepEqual(h.events.filter((e) => e.startsWith("physical:")), [
    ...Array(8).fill("physical:pilot"), ...Array(8).fill("physical:fit"),
    ...Array(42).fill("physical:heldout"), ...Array(54).fill("physical:saturation"),
  ]);
  for (const [file, format] of [
    ["registration.json", "stressforge-region-calibration-registration-v4"],
    ["measurements.json", "stressforge-region-measurements-v4"],
    ["fit-manifest.json", "stressforge-region-fit-manifest-v4"],
    ["derived-validation-plan.json", "stressforge-region-derived-validation-v4"],
  ]) assert.equal(h.read(file).format, format);
  assert.equal(h.read("registration.json").plans.length, 16);
  assert.equal(h.read("derived-validation-plan.json").plans.length, 96);
  assert.ok(h.read("fit-manifest.json").profiles.every((p) => p.methodVersion === 4));
  assert.ok(h.events.indexOf("write:registration.json") < h.events.indexOf("pg-start"));
  assert.ok(h.events.indexOf("cooldown") < h.events.indexOf("physical:fit"));
  assert.ok(h.events.indexOf("write:fit-manifest.json") < h.events.indexOf("write:derived-validation-plan.json"));
  assert.ok(h.events.indexOf("write:derived-validation-plan.json") < h.events.indexOf("predict"));
  assert.deepEqual(h.counters(), { calls: 112, fitCalls: 16, predictCalls: 96 });
  const count = h.counters().predictCalls;
  assert.equal(h.analyzeRun("test-run").status, "pass");
  assert.equal(h.counters().predictCalls, count);
});

test("v4 invalid pilot/transport/cached lifecycle stop before cooldown even if summary says valid", async () => {
  for (const options of [{ invalidPilot: true, resummaryValid: true }, { transportFailure: true },
    { cachedLifecycleInvalid: true, resummaryValid: true }]) {
    const h = harness(options), result = await h.campaign("test-run");
    assert.equal(result.exitCode, 2); assert.equal(h.counters().calls, 1);
    assert.equal(h.counters().fitCalls, 0); assert.equal(h.counters().predictCalls, 0);
    assert.equal(h.events.includes("cooldown"), false);
    assert.equal(h.read("measurements.json").fitArtifact, null);
    assert.equal(h.events.filter((e) => e === "pg-stop").length, 1);
  }
});

test("v4 fitting/prediction require method4 and failed fitting never freezes a dependent plan", async () => {
  for (const options of [{ badProfileVersion: true }, { invalidFit: true }, { badFit: true }]) {
    const h = harness(options), result = await h.campaign("test-run");
    assert.equal(result.exitCode, 2); assert.equal(h.counters().calls, 9);
    assert.equal(h.counters().predictCalls, 0); assert.equal(h.read("measurements.json").fitArtifact, null);
  }
  const h = harness({ badPredictionVersion: true }), result = await h.campaign("test-run");
  assert.equal(result.exitCode, 2); assert.equal(h.counters().calls, 16);
  assert.match(h.read("measurements.json").stopReason, /PREDICTION_VERSION/);
});

test("v4 replay rejects legacy manifest versions and altered frozen plan/fit bindings", async () => {
  for (const [file, mutate] of [
    ["registration.json", (s) => { s.format = "stressforge-region-calibration-registration-v3"; }],
    ["measurements.json", (s) => { s.format = "stressforge-region-measurements-v3"; }],
    ["fit-manifest.json", (s) => { s.format = "stressforge-region-fit-manifest-v3"; }],
    ["derived-validation-plan.json", (s) => { s.format = "stressforge-region-derived-validation-v3"; }],
    ["fit-manifest.json", (s) => { s.profiles[0].methodVersion = 3; }],
    ["derived-validation-plan.json", (s) => { s.references.single.absoluteRps[0]++; }],
    ["derived-validation-plan.json", (s) => { s.cells[95].rps++; }],
  ]) {
    const h = harness(); await h.campaign("test-run"); h.tamper(file, mutate);
    assert.throws(() => h.analyzeRun("test-run")); assert.equal(h.counters().predictCalls, 96);
  }
});

test("v4 saved prediction method, measured-v3 engine, accounting and plan provenance are strict", async () => {
  for (const mutate of [
    (p) => { p.calibrationMethodVersion = 3; },
    (p) => { p.result.engineVersion = "region-lab-calibration-measured-v4"; },
    (p) => { p.result.summary.successfulRequests = 0; },
    (p) => { p.result.calibrationProvenance.protocolSemanticSha256 = "0".repeat(64); },
    (p) => { p.result.calibrationProvenance.arrivalPlanSha256 = "0".repeat(64); },
    (p) => { p.records[0].id = 0; },
  ]) {
    const h = harness(); await h.campaign("test-run");
    h.tamper("predictions/" + h.validation[95].cellId + ".json", mutate);
    assert.throws(() => h.analyzeRun("test-run")); assert.equal(h.counters().predictCalls, 96);
  }
});

test("v4 replay refuses cached invalid pilot lifecycle despite repaired hashes and valid resummary", async () => {
  const h = harness({ resummaryValid: true }); await h.campaign("test-run");
  h.tamper("raw/" + h.pilots[0].cellId + ".json", (o) => {
    o.lifecycleValidity = { valid: false, reasons: ["retained lifecycle refusal"] };
  });
  assert.throws(() => h.analyzeRun("test-run"), /CONTINUED_AFTER_INVALID_PILOT/);
  assert.equal(h.counters().predictCalls, 96);
});

test("v4 midrun resource refusal, cooldown failure and cleanup retain inconclusive/fail precedence", async () => {
  const gated = harness({ failAtHost: 3 });
  assert.equal((await gated.campaign("test-run")).exitCode, 2);
  assert.equal(gated.counters().calls, 0);
  assert.equal(gated.events.filter((e) => e === "pg-stop").length, 1);
  const interrupted = harness({ cooldownFailure: true });
  assert.equal((await interrupted.campaign("test-run")).exitCode, 2);
  assert.equal(interrupted.counters().fitCalls, 0);
  for (const numericalFail of [false, true]) {
    const h = harness({ cleanupFailure: true, numericalFail }), result = await h.campaign("test-run");
    assert.equal(result.report.status, numericalFail ? "fail" : "inconclusive");
    assert.equal(result.report.acceptance, false);
  }
});

test("actual v4 main/status with explicit deferred fixture performs no registration or services", async (t) => {
  // A test fixture must not inherit the owner's current execution permission.
  const receipt = JSON.parse(fs.readFileSync(new URL("../approval.v4.json", import.meta.url), "utf8"));
  receipt.measurementExecution="deferred_by_owner";
  const originalRead=fs.readFileSync,receiptPath=fileURLToPath(new URL("../approval.v4.json",import.meta.url));
  t.mock.method(fs,"readFileSync",function(file,...args){
    if(path.resolve(String(file))===receiptPath)return JSON.stringify(receipt);
    return originalRead.call(this,file,...args);
  });
  // Independent safeguard even if the mock/deferral regresses: no measured startup.
  t.mock.method(os,"freemem",()=>0);
  const runId = "v4-deferred-engineering-test-only";
  const dir = new URL("../runs/" + runId, import.meta.url);
  assert.equal(fs.existsSync(dir), false);
  const plan = await mainV4(["plan"]);
  assert.equal(plan.report.cells.filter((c) => c.phase === "pilot").length, 8);
  assert.equal(plan.report.cells.filter((c) => c.phase === "fit").length, 8);
  const status = await mainV4(["status"]);
  assert.equal(status.report.calibrationMethodVersion, 4);
  assert.equal(status.report.executionGate.allowed, false);
  const result = await campaignV4(runId);
  assert.equal(result.exitCode, 2); assert.equal(result.report.measurementsStarted, false);
  assert.match(result.report.reason, /Measured execution remains deferred by owner/);
  assert.equal(fs.existsSync(dir), false);
});

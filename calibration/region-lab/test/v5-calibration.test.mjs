/** Comprehensive offline + live-fixture verification for Stage 8 M4 V5 calibration stack. */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFileSync } from "node:child_process";
import {
  loadProtocolV5, sourceManifestV5, evaluateHeldoutV5,
} from "../lib/v5-campaign.mjs";
import {
  validateV5Protocol, pilotCellsV5, initialFitCellsV5, deriveValidationCellsV5,
  createArrivalPlan, stageIdsV5,
} from "../lib/v5-method.mjs";
import { fitCellV5, predictV5 } from "../lib/model-adapter-v5.mjs";
import { WorkerFleetV5 } from "../lib/fixture-v5.mjs";
import { fitEmpiricalProcessing } from "../lib/empirical-fit.mjs";
import {
  FROZEN_RULES, saturationBracket, compareSaturation,
} from "../lib/analysis.mjs";

function makeSyntheticFitData(cell, { meanMs = 10.2, poolMeanMs = 27.3, badChecksum = false, overlap = false, legacyWorkerCpu = false, invertLease = false } = {}) {
  const plan = createArrivalPlan(cell);
  const records = [];
  const stageRecords = [];
  const completions = [];
  const cursors = Array(cell.fixture.slots).fill(0);

  for (const root of plan.roots) {
    const start = root.scheduledMs + 0.1;
    const isPool = cell.family === "pool";
    const dur = isPool ? poolMeanMs : meanMs;
    const slotIdx = root.id % cursors.length;
    const srvBegin = start + 0.05;
    const slotBegin = overlap ? Math.max(srvBegin, cursors[slotIdx] - 2) : Math.max(srvBegin, cursors[slotIdx]);
    const slotEnd = slotBegin + dur;
    cursors[slotIdx] = slotEnd;

    const srvEnd = slotEnd + 0.1;
    const completed = srvEnd + 0.35;

    records.push({
      id: root.id,
      scheduledMs: root.scheduledMs,
      sentMs: start,
      completedMs: completed,
      status: "success",
      statusCode: cell.family === "queue" ? 202 : 200,
      transportDiagnostic: {
        socketAssigned: true, connected: true, reusedSocket: root.id > 0, writeFinished: true,
        terminalSource: "response_end", errorCode: null, errorSyscall: null,
      },
      transportLifecycle: {
        admitted: true, startedMs: start, endedMs: completed, terminalSource: "response_end",
        httpStatusCode: cell.family === "queue" ? 202 : 200, errorCode: null, errorSyscall: null,
        cutoffAtMs: Math.min(root.scheduledMs + cell.timing.deadlineMs + cell.timing.drainMs, cell.timing.warmupMs + cell.timing.durationMs + cell.timing.drainMs),
      },
    });

    stageRecords.push({ rootId: root.id, nodeId: "controller", kind: "local", startedMs: srvBegin, completedMs: srvBegin + 0.01, processingMs: 0.01, queueWaitMs: 0 });
    if (isPool) {
      stageRecords.push({ rootId: root.id, nodeId: "app", kind: "local", startedMs: srvBegin + 0.01, completedMs: srvBegin + 0.02, processingMs: 0.01, queueWaitMs: 0 });
      const clientIndex = root.id % cell.fixture.slots;
      const acqStart = srvBegin + 0.02;
      const acqEnd = Math.max(acqStart, slotBegin);
      const qStart = acqEnd + 0.05;
      const qEnd = qStart + (dur - 0.15);
      const relStart = invertLease ? acqEnd + dur + 0.5 : qEnd + 0.05;
      const relEnd = acqEnd + dur;
      cursors[slotIdx] = relEnd;
      stageRecords.push({
        rootId: root.id, nodeId: "db", kind: "pg-cpu1-lease",
        startedMs: acqEnd, completedMs: relEnd,
        processingMs: relEnd - acqEnd, queueWaitMs: acqEnd - acqStart,
        clientIndex,
        acquireStartMs: acqStart, acquireEndMs: acqEnd,
        queryStartMs: qStart, queryEndMs: qEnd,
        releaseStartMs: relStart, releaseEndMs: relEnd,
        queryElapsedMs: qEnd - qStart,
        leaseLowerMs: relStart - acqEnd,
        leaseUpperMs: relEnd - acqEnd,
        checksum: badChecksum ? "999" : "202810434377360",
        checksumValid: !badChecksum,
      });
    } else {
      const nodeId = cell.family === "replicas" ? (root.id % 2 === 0 ? "app-1" : "app-2") : "app";
      stageRecords.push({
        rootId: root.id,
        nodeId,
        slotId: `${nodeId}-slot-1`,
        kind: legacyWorkerCpu ? "worker-cpu" : "worker-occupied",
        startedMs: slotBegin, completedMs: slotEnd,
        processingMs: dur,
        queueWaitMs: Math.max(0, slotBegin - srvBegin),
        enqueuedMs: srvBegin, reservedMs: slotBegin,
        completionReceivedMs: slotEnd - 0.02, slotReleasedMs: slotEnd,
        workerProcessingMs: dur - 0.2,
        ipcOverheadMs: 0.2,
      });
      stageRecords.push({ rootId: root.id, nodeId: "db", kind: "local", startedMs: slotEnd, completedMs: slotEnd + 0.01, processingMs: 0.01, queueWaitMs: 0 });
    }
    stageRecords.push({ rootId: root.id, nodeId: "http-boundary", kind: "server-pre-end", startedMs: srvBegin, completedMs: srvEnd, processingMs: null, statusCode: 200 });
    completions.push({ rootId: root.id, kind: "http", status: 200, deployment: cell.family === "replicas" ? (root.id % 2 === 0 ? "app-1" : "app-2") : undefined });
  }

  const events = [];
  for (const r of records) { events.push([r.transportLifecycle.startedMs, 1], [r.transportLifecycle.endedMs, -1]); }
  events.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let active = 0, peak = 0;
  for (const [, d] of events) { active += d; if (active > peak) peak = active; }

  const elapsedMs = Math.max(cell.timing.warmupMs + cell.timing.durationMs + cell.timing.drainMs + 5, (records.at(-1)?.completedMs ?? 0) + 10);
  const raw = {
    kind: "physical-http-measurement-v1",
    calibrationTransportVersion: 4,
    arrivalPlanSha256: plan.sha256,
    config: { rps: cell.rps, seed: cell.seed, arrival: "poisson", ...cell.timing, maxOutstandingRequests: 1000, maxOutstandingTransportRequests: 1000 },
    clock: { sessionAnchor: "fixture-begin-ack", schedulePreparedBeforeBegin: true, uncertaintyBoundMs: 0.5 },
    elapsedMs,
    transport: {
      diagnosticsVersion: 1,
      method: "bounded-late-response-drain-v1",
      maxPending: peak,
      maxTransportPending: peak,
      responseBytes: records.length * 64,
      oversizedResponses: 0,
      errorsByCode: {},
      lateErrorsByCode: {},
      terminals: { response_end: records.length },
      remainingTransportRequests: 0,
      remainingClientObservations: 0,
      hiddenAgentQueueObserved: 0,
      postTerminalWrites: 0,
    },
    memory: [
      { elapsedMs: 0, availableMiB: 3000, collectorRssMiB: 60 },
      { elapsedMs: 1000, availableMiB: 3000, collectorRssMiB: 60 },
      { elapsedMs: 2000, availableMiB: 3000, collectorRssMiB: 60 },
      { elapsedMs: 3000, availableMiB: 3000, collectorRssMiB: 60 },
    ],
    records,
  };
  raw.memory = Array.from({ length: Math.floor(elapsedMs / 1000) + 1 }, (_, i) => ({
    elapsedMs: i * 1000, availableMiB: 3000, collectorRssMiB: 60,
  }));
  const metrics = {
    family: cell.family,
    elapsedMs,
    validity: { rootIdsValid: true, recordingComplete: true, requestLimitReached: false },
    stageRecords,
    completions,
  };
  return { raw, metrics };
}

function makeAll8Profiles(protocol) {
  const fits = initialFitCellsV5(protocol);
  return fits.map((cell) => {
    const fallback = cell.id === "failover-fallback-fit";
    const stageIds = stageIdsV5(cell.family, fallback);
    const stages = {};
    for (const id of stageIds) {
      let val = 0.01;
      if (["app", "app-1", "app-2", "backend", "worker", "external", "primary", "fallback"].includes(id)) val = 10.2;
      if (cell.family === "pool" && id === "db") val = 27.3;
      if ((cell.family === "pool" || cell.family === "cache" || cell.family === "queue" || cell.family === "external") && id === "app") val = 0.005;
      stages[id] = fitEmpiricalProcessing(Array.from({ length: 400 }, (_, i) => Math.max(0.001, val + ((i % 7) - 3) * (val >= 1 ? 0.05 : 0.001))));
    }
    const channels = {
      observation: fitEmpiricalProcessing(Array.from({ length: 400 }, (_, i) => 0.4 + (i % 5) * 0.05)),
      ...(cell.family === "failover" ? {
        proxyRequest: fitEmpiricalProcessing(Array.from({ length: 400 }, () => 25.0)),
        proxyResponse: fitEmpiricalProcessing(Array.from({ length: 400 }, () => 23.0)),
      } : {}),
    };
    return {
      format: "stressforge-region-fitted-profile-v1",
      methodVersion: 5,
      sourceKind: "controlled-physical-fixture",
      occupancyMode: cell.family === "pool" ? "pg-cpu1-lease-upper" : "worker-occupied-slot",
      caseId: cell.id,
      family: cell.family,
      seed: cell.seed,
      rps: cell.rps,
      rawSha256: "a".repeat(64),
      metricsSha256: "b".repeat(64),
      stages,
      channels,
    };
  });
}

test("V5 protocol, source manifest, and read-only CLI verify cleanly and refuse unapproved --run", () => {
  const loaded = loadProtocolV5({ requireApproval: false });
  assert.equal(validateV5Protocol(loaded.protocol), true);
  assert.equal(pilotCellsV5(loaded.protocol).length, 8);
  assert.equal(initialFitCellsV5(loaded.protocol).length, 8);
  const src = sourceManifestV5();
  assert.equal(Object.keys(src.files).length, 17);

  const cliOut = JSON.parse(execFileSync("node", ["calibration/region-lab/v5-cli.mjs", "--verify-protocol"], { encoding: "utf8" }));
  assert.equal(cliOut.verified, true);
  assert.equal(cliOut.approvalAuthorized, false);
  assert.equal(cliOut.derivedValidationCount, 132);
  assert.equal(cliOut.maximumTotalCells, 148);

  assert.throws(
    () => execFileSync("node", ["calibration/region-lab/v5-cli.mjs", "--run", "unauthorized-test"], { stdio: "pipe" }),
    /OWNER_APPROVAL_V5_REQUIRED/
  );
});

test("validateV5Protocol rejects exposed prior seeds and tampered frozen tolerances", () => {
  const { protocol } = loadProtocolV5({ requireApproval: false });
  const badSeed = structuredClone(protocol);
  badSeed.repetitions = [1103, 5501, 6607];
  assert.throws(() => validateV5Protocol(badSeed), /V5_FRESH_SEEDS/);

  const badRule = structuredClone(protocol);
  badRule.rules.p95Samples = 500;
  assert.throws(() => validateV5Protocol(badRule), /V5_FROZEN_RULES_TAMPERED/);

  const badSat = structuredClone(protocol);
  badSat.rules.saturationRelative = 0.25;
  assert.throws(() => validateV5Protocol(badSat), /V5_FROZEN_RULES_TAMPERED/);
});

test("Live fixture-v5 CPU WorkerFleetV5 captures complete occupied worker-slot span (> workerProcessingMs) without overlap", async () => {
  const captured = [];
  const fleet = new WorkerFleetV5(
    { workMs: 5, slots: 1, waitingCapacity: 16, pgCpu1SeriesN: 200000, pgCpu1ExpectedChecksum: "202810434377360" },
    ["app"],
    (rootId, stage) => captured.push({ rootId, ...stage }),
    () => {},
    false,
  );
  await fleet.start();
  try {
    const jobs = [];
    for (let i = 0; i < 15; i++) jobs.push(fleet.enqueue(i));
    await Promise.all(jobs);
    const occ = captured.filter((s) => s.kind === "worker-occupied");
    assert.equal(occ.length, 15);
    let prevEnd = -1;
    for (const s of occ) {
      assert.equal(s.nodeId, "app");
      assert.ok(s.processingMs >= s.workerProcessingMs - 0.1, "occupiedMs must enclose worker CPU spin");
      assert.ok(s.ipcOverheadMs >= -0.1, "ipcOverheadMs must be non-negative diagnostic partition");
      assert.ok(s.reservedMs >= prevEnd - 1e-6, "single worker slot must never overlap");
      prevEnd = s.slotReleasedMs;
    }
  } finally {
    await fleet.close();
  }
});

test("fitCellV5 fits occupied-slot and PG-CPU1 profiles and rejects legacy worker-cpu, overlap, bad checksum, and inverted lease", () => {
  const { protocol } = loadProtocolV5({ requireApproval: false });
  const fits = initialFitCellsV5(protocol);
  const singleCell = fits.find((c) => c.id === "single-fit");
  const poolCell = fits.find((c) => c.id === "pool-fit");

  // Valid occupied-slot fit
  const sOk = makeSyntheticFitData(singleCell, { meanMs: 10.22 });
  const sProf = fitCellV5(sOk.raw, sOk.metrics, singleCell, protocol);
  assert.equal(sProf.methodVersion, 5);
  assert.equal(sProf.occupancyMode, "worker-occupied-slot");
  assert.ok(Math.abs(sProf.stages.app.meanMs - 10.22) < 0.01);

  // Valid PG-CPU1 fit
  const pOk = makeSyntheticFitData(poolCell, { poolMeanMs: 27.3 });
  const pProf = fitCellV5(pOk.raw, pOk.metrics, poolCell, protocol);
  assert.equal(pProf.occupancyMode, "pg-cpu1-lease-upper");
  assert.ok(Math.abs(pProf.stages.db.meanMs - 27.3) < 0.01);

  // Reject legacy worker-cpu spans
  const sLegacy = makeSyntheticFitData(singleCell, { legacyWorkerCpu: true });
  assert.throws(() => fitCellV5(sLegacy.raw, sLegacy.metrics, singleCell, protocol), /V5_ADAPTER_LEGACY_UNOCCUPIED_WORKER_CPU_FORBIDDEN/);

  // Reject overlapping same-slot spans
  const sOverlap = makeSyntheticFitData(singleCell, { overlap: true });
  assert.throws(() => fitCellV5(sOverlap.raw, sOverlap.metrics, singleCell, protocol), /V5_ADAPTER_SLOT_OVERLAP_DETECTED/);

  // Reject wrong PG-CPU1 checksum
  const pBadSum = makeSyntheticFitData(poolCell, { badChecksum: true });
  assert.throws(() => fitCellV5(pBadSum.raw, pBadSum.metrics, poolCell, protocol), /V5_ADAPTER_PG_CPU1_CHECKSUM_INVALID/);

  // Reject inverted PG-CPU1 lease bounds
  const pInv = makeSyntheticFitData(poolCell, { invertLease: true });
  assert.throws(() => fitCellV5(pInv.raw, pInv.metrics, poolCell, protocol), /V5_ADAPTER_PG_CPU1_LEASE_BOUNDS/);
});

test("Derived V5 held-out loads resolve all 5 historical gaps (real regional-engine.js predictions have >=1000 successes & stable cache p95)", () => {
  const { protocol } = loadProtocolV5({ requireApproval: false });
  const profiles = makeAll8Profiles(protocol);
  const derived = deriveValidationCellsV5(protocol, profiles);

  assert.equal(derived.cells.length, 132);
  assert.equal(derived.cells.filter((c) => c.phase === "heldout").length, 42);
  assert.equal(derived.cells.filter((c) => c.phase === "saturation").length, 90);

  // Verify real compiled regional-engine.js predictions on all 5 historically failing/inconclusive case types
  for (const id of ["single-heldout-2", "replicas-heldout-2", "pool-heldout-1", "pool-heldout-2", "cache-heldout-2"]) {
    const cell = derived.cells.find((c) => c.id === id && c.seed === 4409);
    assert.ok(cell, "missing cell " + id);
    const plan = createArrivalPlan(cell);
    const pred = predictV5(cell, profiles, protocol, plan);
    assert.ok(pred.summary.latencySampleCount >= 1000, `${id} must have >=1000 successes, got ${pred.summary.latencySampleCount}`);
    assert.ok(pred.summary.p50Ms !== null && pred.summary.p95Ms !== null, `${id} p50/p95 must be populated`);
    if (id === "cache-heldout-2") {
      // Cache p50 sits in fast hits (< 2ms), p95 sits solidly in the miss queue (> 15ms, zero 95% boundary cliff!)
      assert.ok(pred.summary.p50Ms < 2, `cache-heldout-2 p50 should be in hits, got ${pred.summary.p50Ms}`);
      assert.ok(pred.summary.p95Ms > 15 && pred.summary.p95Ms < 300, `cache-heldout-2 p95 should sit stably in miss queue, got ${pred.summary.p95Ms}`);
    }
  }
});

test("Fine 0.05-step saturation ladder closes touching-bracket inconclusives while preserving strict >15% failure under FROZEN_RULES", () => {
  const refRps = 98.0;
  const loads = [0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2];
  const regRps = loads.map((l) => l * refRps);
  const makeRungs = (crossIdx) => regRps.map((r, i) => ({ offeredRps: r, errorRatio: i >= crossIdx ? 0.05 : 0.002, valid: true }));

  // Identical bracket [0.95, 1.00]: PASS
  const brA = saturationBracket(makeRungs(5), regRps);
  assert.equal(compareSaturation(brA, brA, FROZEN_RULES).status, "pass");

  // Adjacent touching brackets [0.90, 0.95] vs [0.95, 1.00]: PASS (dmax = 0.111 <= 0.15)
  const brB = saturationBracket(makeRungs(4), regRps);
  assert.equal(compareSaturation(brB, brA, FROZEN_RULES).status, "pass");

  // True >15% capacity error [0.80, 0.85] vs [1.00, 1.05]: STRICT FAIL (dmin > 0.15)
  const brLow = saturationBracket(makeRungs(2), regRps);
  const brHigh = saturationBracket(makeRungs(6), regRps);
  assert.equal(compareSaturation(brLow, brHigh, FROZEN_RULES).status, "fail");

  // Non-monotone ladder: INCONCLUSIVE
  const nonMono = makeRungs(4);
  nonMono[6].errorRatio = 0.005;
  assert.equal(saturationBracket(nonMono, regRps), null);
});

test("evaluateHeldoutV5 enforces all-case pass, fail precedence, and owner approval gate", () => {
  const { protocol, protocolSha256 } = loadProtocolV5({ requireApproval: false });
  const profiles = makeAll8Profiles(protocol);
  const derived = deriveValidationCellsV5(protocol, profiles);

  const okSummary = {
    offered: 2000, successful: 2000, failed: 0, unresolved: 0, attempts: 2000,
    timeoutCount: 0, notSentCount: 0, rejectedCount: 0, networkErrorCount: 0,
    latencySampleCount: 2000, completionWindowRps: 66.5, measuredCohortCompletionWindowRps: 66.5,
    arrivalCohortRps: 66.6, p50Ms: 12.0, p95Ms: 32.0, p99Ms: null, errorRatio: 0,
    validation: { valid: true, rootManifestVerified: true, totalRoots: 2400 },
  };
  const makeSatRungs = (fam) => derived.references[fam].absoluteRps.map((r, i) => ({ offeredRps: r, errorRatio: i >= 5 ? 0.08 : 0.0, valid: true }));
  const okPhases = {
    events: [
      { name: "primary failure", timeMs: 20000, clockId: "c1", evidence: "physical-health" },
      { name: "observed failure", timeMs: 20500, clockId: "c1", evidence: "health-probe" },
      { name: "switch complete", timeMs: 20750, clockId: "c1", evidence: "dispatch-change" },
      { name: "recovery", timeMs: 23000, clockId: "c1", evidence: "physical-health" },
      { name: "observed recovery", timeMs: 23500, clockId: "c1", evidence: "health-probe" },
      { name: "failback complete", timeMs: 23750, clockId: "c1", evidence: "dispatch-change" },
    ],
    clock: { id: "c1", beginSentMs: 0, beginAckMs: 1, fixtureAnchorMs: 0 },
  };

  const cells = derived.cells.filter((c) => c.phase === "heldout").map((c) => {
    const m = structuredClone(okSummary);
    const p = structuredClone(okSummary);
    if (protocol.saturation.families.includes(c.family)) {
      m.saturationRungs = makeSatRungs(c.family);
      p.saturationRungs = makeSatRungs(c.family);
    }
    if (c.family === "failover") {
      m.phaseEvidence = structuredClone(okPhases);
      p.phaseEvidence = structuredClone(okPhases);
    }
    return { caseId: c.id, repetition: c.seed, validity: { valid: true, reasons: [] }, measured: m, predicted: p };
  });

  // Without approval -> inconclusive
  const unapproved = evaluateHeldoutV5({ protocol, protocolSha256, sourceManifestHash: "a".repeat(64), frozenFitHash: "b".repeat(64), approval: null, cells, derived });
  assert.equal(unapproved.status, "inconclusive");
  assert.equal(unapproved.acceptance, false);

  // With exact owner approval -> 42/42 heldout + 18/18 sat + 6/6 outage PASS
  const approved = evaluateHeldoutV5({
    protocol, protocolSha256, sourceManifestHash: "a".repeat(64), frozenFitHash: "b".repeat(64),
    approval: { protocolApproved: true, protocolSha256 }, cells, derived,
  });
  assert.equal(approved.status, "pass");
  assert.equal(approved.acceptance, true);
  assert.deepEqual(approved.summary.heldout, { pass: 42, fail: 0, inconclusive: 0, total: 42 });
  assert.deepEqual(approved.summary.saturation, { pass: 18, fail: 0, inconclusive: 0, total: 18 });
  assert.deepEqual(approved.summary.outage, { pass: 6, fail: 0, inconclusive: 0, total: 6 });

  // Single p95 failure overrides overall pass -> FAIL
  cells[0].predicted.p95Ms = 99.0;
  const failed = evaluateHeldoutV5({
    protocol, protocolSha256, sourceManifestHash: "a".repeat(64), frozenFitHash: "b".repeat(64),
    approval: { protocolApproved: true, protocolSha256 }, cells, derived,
  });
  assert.equal(failed.status, "fail");
  assert.equal(failed.acceptance, false);
});

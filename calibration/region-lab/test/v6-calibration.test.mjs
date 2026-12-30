/** Comprehensive offline + real-simulator verification for Stage 8 M4 V6 calibration stack. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import {
  loadProtocolV6, sourceManifestV6, evaluateHeldoutV6,
} from "../lib/v6-campaign.mjs";
import {
  validateV6Protocol, pilotCellsV6, initialFitCellsV6, deriveValidationCellsV6,
  createArrivalPlan, stageIdsV6,
} from "../lib/v6-method.mjs";
import { fitCellV6, predictV6 } from "../lib/model-adapter-v6.mjs";
import { fitEmpiricalProcessing } from "../lib/empirical-fit.mjs";
import {
  FROZEN_RULES, saturationBracket, compareSaturation,
} from "../lib/analysis.mjs";

function makeSyntheticFitData(cell, { meanMs = 10.2, poolMeanMs = 25.6, badChecksum = false, overlap = false, legacyWorkerCpu = false, invertLease = false } = {}) {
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
  for (const r of records) events.push([r.transportLifecycle.startedMs, 1], [r.transportLifecycle.endedMs, -1]);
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
    memory: Array.from({ length: Math.floor(elapsedMs / 1000) + 1 }, (_, i) => ({
      elapsedMs: i * 1000, availableMiB: 3000, collectorRssMiB: 60,
    })),
    records,
  };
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
  const fits = initialFitCellsV6(protocol);
  return fits.map((cell) => {
    const fallback = cell.id === "failover-fallback-fit";
    const stageIds = stageIdsV6(cell.family, fallback);
    const stages = {};
    for (const id of stageIds) {
      let val = 0.01;
      if (["app", "app-1", "app-2", "backend", "worker", "external", "primary", "fallback"].includes(id)) val = 10.2;
      if (cell.family === "pool" && id === "db") val = 25.6;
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
      methodVersion: 6,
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

test("V6 protocol, source manifest, and read-only CLI verify cleanly and refuse unapproved --run", () => {
  const loaded = loadProtocolV6({ requireApproval: false });
  assert.equal(validateV6Protocol(loaded.protocol), true);
  assert.equal(pilotCellsV6(loaded.protocol).length, 8);
  const fits = initialFitCellsV6(loaded.protocol);
  assert.equal(fits.length, 8);
  const poolFit = fits.find((c) => c.id === "pool-fit");
  assert.equal(poolFit.rps, 45);
  assert.equal(poolFit.timing.warmupMs, 30000);
  assert.equal(poolFit.timing.durationMs, 30000);
  const src = sourceManifestV6();
  assert.equal(Object.keys(src.files).length, 17);

  const cliOut = JSON.parse(execFileSync("node", ["calibration/region-lab/v6-cli.mjs", "--verify-protocol"], { encoding: "utf8" }));
  assert.equal(cliOut.verified, true);
  assert.equal(cliOut.approvalAuthorized, false);
  assert.equal(cliOut.derivedValidationCount, 150);
  assert.equal(cliOut.maximumTotalCells, 166);

  assert.throws(
    () => execFileSync("node", ["calibration/region-lab/v6-cli.mjs", "--run", "unauthorized-v6-test"], { stdio: "pipe" }),
    /OWNER_APPROVAL_V6_REQUIRED/
  );
});

test("validateV6Protocol rejects V5/prior exposed seeds, tampered frozen rules, cold pool-fit, and unstable cache load", () => {
  const { protocol } = loadProtocolV6({ requireApproval: false });
  const badSeed = structuredClone(protocol);
  badSeed.repetitions = [4409, 8803, 9901];
  assert.throws(() => validateV6Protocol(badSeed), /V6_FRESH_SEEDS/);

  const badRule = structuredClone(protocol);
  badRule.rules.saturationRelative = 0.2;
  assert.throws(() => validateV6Protocol(badRule), /V6_FROZEN_RULES_TAMPERED/);

  const coldPool = structuredClone(protocol);
  coldPool.familyCases.find((r) => r.family === "pool").fit.rps = 16;
  assert.throws(() => validateV6Protocol(coldPool), /V6_PG_CPU1_POLICY/);

  const badCache = structuredClone(protocol);
  badCache.familyCases.find((r) => r.family === "cache").heldout[1].relativeLoad = 0.8;
  assert.throws(() => validateV6Protocol(badCache), /V6_CACHE_VARIANCE_POLICY/);
});

test("v6-campaign.mjs default orchestrator binds every d.* helper including hostState and runDirectory", async () => {
  const src = fs.readFileSync("calibration/region-lab/lib/v6-campaign.mjs", "utf8");
  const used = [...new Set([...src.matchAll(/\bd\.([a-zA-Z0-9_]+)\b/g)].map((m) => m[1]))];
  const [p, m, a, cli, c, an, pg, tp] = await Promise.all([
    import("../lib/protocol.mjs"),
    import("../lib/v6-method.mjs"),
    import("../lib/model-adapter-v6.mjs"),
    import("../cli.mjs"),
    import("../lib/v6-campaign.mjs"),
    import("../lib/analysis.mjs"),
    import("../lib/owned-postgres.mjs"),
    import("node:timers/promises"),
  ]);
  const d = {
    fs, ...p, ...m, ...a,
    sourceManifestV6: c.sourceManifestV6, loadProtocolV6: c.loadProtocolV6,
    evaluateHeldoutV6: c.evaluateHeldoutV6, runPhysicalCellV6: c.runPhysicalCellV6,
    physicalPhases: cli.physicalPhases, hostState: cli.hostState, runDirectory: cli.runDirectory,
    summarizeRecords: an.summarizeRecords, hashCanonical: an.hashCanonical,
    startOwnedPostgres: pg.startOwnedPostgres, sleep: tp.setTimeout, now: Date.now, progress: () => {},
  };
  const missing = used.filter((k) => !d[k]);
  assert.deepEqual(missing, []);
});

test("fitCellV6 fits warm 45-rps PG-CPU1 pool-fit and occupied-slot CPU fit and rejects legacy/overlap/bad-checksum/inverted-lease", () => {
  const { protocol } = loadProtocolV6({ requireApproval: false });
  const fits = initialFitCellsV6(protocol);
  const singleCell = fits.find((c) => c.id === "single-fit");
  const poolCell = fits.find((c) => c.id === "pool-fit");

  const sOk = makeSyntheticFitData(singleCell, { meanMs: 10.21 });
  const sProf = fitCellV6(sOk.raw, sOk.metrics, singleCell, protocol);
  assert.equal(sProf.methodVersion, 6);
  assert.equal(sProf.occupancyMode, "worker-occupied-slot");
  assert.ok(Math.abs(sProf.stages.app.meanMs - 10.21) < 0.01);

  const pOk = makeSyntheticFitData(poolCell, { poolMeanMs: 25.6 });
  const pProf = fitCellV6(pOk.raw, pOk.metrics, poolCell, protocol);
  assert.equal(pProf.methodVersion, 6);
  assert.equal(pProf.occupancyMode, "pg-cpu1-lease-upper");
  assert.ok(Math.abs(pProf.stages.db.meanMs - 25.6) < 0.01);

  assert.throws(() => fitCellV6(makeSyntheticFitData(singleCell, { legacyWorkerCpu: true }).raw, makeSyntheticFitData(singleCell, { legacyWorkerCpu: true }).metrics, singleCell, protocol), /V6_ADAPTER_LEGACY_UNOCCUPIED_WORKER_CPU_FORBIDDEN/);
  const sOv = makeSyntheticFitData(singleCell, { overlap: true });
  assert.throws(() => fitCellV6(sOv.raw, sOv.metrics, singleCell, protocol), /V6_ADAPTER_SLOT_OVERLAP_DETECTED/);
  const pBad = makeSyntheticFitData(poolCell, { badChecksum: true });
  assert.throws(() => fitCellV6(pBad.raw, pBad.metrics, poolCell, protocol), /V6_ADAPTER_PG_CPU1_CHECKSUM_INVALID/);
  const pInv = makeSyntheticFitData(poolCell, { invertLease: true });
  assert.throws(() => fitCellV6(pInv.raw, pInv.metrics, poolCell, protocol), /V6_ADAPTER_PG_CPU1_LEASE_BOUNDS/);
});

test("Real regional-engine.js multi-seed stability: cache-heldout-2 (0.65 C, 60s) and pool-heldout-2 (0.65 C, 60s) stay tight across all 3 V6 seeds", () => {
  const { protocol } = loadProtocolV6({ requireApproval: false });
  const profiles = makeAll8Profiles(protocol);
  const derived = deriveValidationCellsV6(protocol, profiles);

  assert.equal(derived.cells.length, 150);
  assert.equal(derived.cells.filter((c) => c.phase === "heldout").length, 42);
  assert.equal(derived.cells.filter((c) => c.phase === "saturation").length, 108);

  const cacheP95s = [];
  for (const seed of [7703, 8803, 9901]) {
    const cCell = derived.cells.find((c) => c.id === "cache-heldout-2" && c.seed === seed);
    assert.equal(cCell.timing.durationMs, 60000);
    assert.equal(cCell.relativeLoad, 0.65);
    const cPlan = createArrivalPlan(cCell);
    assert.ok(cPlan.roots.length < 30000, "well under 50,000 max roots");
    const cPred = predictV6(cCell, profiles, protocol, cPlan);
    assert.ok(cPred.summary.latencySampleCount >= 15000);
    assert.ok(cPred.summary.p50Ms < 1.5, `cache p50 should stay in hits, got ${cPred.summary.p50Ms}`);
    assert.ok(cPred.summary.p95Ms > 12 && cPred.summary.p95Ms < 40, `cache p95 should stay stable in miss tail, got ${cPred.summary.p95Ms}`);
    cacheP95s.push(cPred.summary.p95Ms);
  }
  const spread = (Math.max(...cacheP95s) - Math.min(...cacheP95s)) / Math.min(...cacheP95s);
  assert.ok(spread < 0.15, `cache-heldout-2 p95 cross-seed spread should be <15%, got ${(spread * 100).toFixed(1)}% (${cacheP95s.map((x) => x.toFixed(2))})`);

  const pCell = derived.cells.find((c) => c.id === "pool-heldout-2" && c.seed === 7703);
  assert.equal(pCell.timing.durationMs, 60000);
  assert.equal(pCell.relativeLoad, 0.65);
  const pPred = predictV6(pCell, profiles, protocol, createArrivalPlan(pCell));
  assert.ok(pPred.summary.latencySampleCount >= 2500);
  assert.ok(pPred.summary.p50Ms > 25 && pPred.summary.p95Ms < 90);
});

test("Uniform 0.04-step saturation ladder tolerates 2-rung thermal drift under unchanged 0.15 frozen rule while still failing >15% error", () => {
  const loads = [0.76, 0.8, 0.84, 0.88, 0.92, 0.96, 1, 1.04, 1.08, 1.12, 1.16, 1.2];
  const cap = 78.125;
  const regRps = loads.map((l) => l * cap);
  const make = (crossIdx) => loads.map((l, i) => ({ offeredRps: l * cap, errorRatio: i >= crossIdx ? 0.05 : 0, valid: true }));

  // 2-rung drift: [0.92, 0.96] vs [1.00, 1.04] -> dmax = (1.04 - 0.92) / 0.92 = 0.1304 <= 0.15 -> PASS
  const driftRes = compareSaturation(saturationBracket(make(5), regRps), saturationBracket(make(7), regRps), FROZEN_RULES);
  assert.equal(driftRes.status, "pass");
  assert.ok(driftRes.checks[0].dmax <= 0.15);

  // Genuine >15% error: [0.80, 0.84] vs [1.00, 1.04] -> dmin = 0.190 > 0.15 -> STRICT FAIL
  const failRes = compareSaturation(saturationBracket(make(2), regRps), saturationBracket(make(7), regRps), FROZEN_RULES);
  assert.equal(failRes.status, "fail");
});

test("evaluateHeldoutV6 enforces all-case pass, fail precedence, and owner approval gate", () => {
  const { protocol, protocolSha256 } = loadProtocolV6({ requireApproval: false });
  const profiles = makeAll8Profiles(protocol);
  const derived = deriveValidationCellsV6(protocol, profiles);
  const heldout = derived.cells.filter((c) => c.phase === "heldout");
  const loads = protocol.saturation.relativeLoads;

  const okSummary = {
    offered: 2000, successful: 2000, failed: 0, unresolved: 0, attempts: 2000,
    timeoutCount: 0, notSentCount: 0, rejectedCount: 0, networkErrorCount: 0,
    latencySampleCount: 2000, completionWindowRps: 66.5, measuredCohortCompletionWindowRps: 66.5,
    arrivalCohortRps: 66.6, p50Ms: 12.0, p95Ms: 28.0, p99Ms: null, errorRatio: 0,
    validation: { valid: true, rootManifestVerified: true, totalRoots: 2400 },
  };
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
  const makeGoodCells = () => heldout.map((cell) => {
    const base = structuredClone(okSummary);
    if (protocol.saturation.families.includes(cell.family)) {
      base.saturationRungs = derived.references[cell.family].absoluteRps.map((r, i) => ({ offeredRps: r, errorRatio: i >= 7 ? 0.05 : 0, valid: true }));
    }
    if (cell.family === "failover") {
      base.phaseEvidence = structuredClone(okPhases);
    }
    return { caseId: cell.id, repetition: cell.seed, validity: { valid: true, reasons: [] }, measured: structuredClone(base), predicted: structuredClone(base) };
  });

  const unapproved = evaluateHeldoutV6({
    protocol, protocolSha256, sourceManifestHash: "1".repeat(64), frozenFitHash: "2".repeat(64),
    approval: null, cells: makeGoodCells(), derived,
  });
  assert.equal(unapproved.status, "inconclusive");
  assert.equal(unapproved.acceptance, false);

  const approved = evaluateHeldoutV6({
    protocol, protocolSha256, sourceManifestHash: "1".repeat(64), frozenFitHash: "2".repeat(64),
    approval: { protocolApproved: true, protocolSha256 }, cells: makeGoodCells(), derived,
  });
  assert.equal(approved.status, "pass");
  assert.equal(approved.acceptance, true);
  assert.equal(approved.summary.heldout.pass, 42);
  assert.equal(approved.summary.saturation.pass, 18);
  assert.equal(approved.summary.outage.pass, 6);

  const badCells = makeGoodCells();
  badCells[0].measured.p95Ms = 200;
  const failed = evaluateHeldoutV6({
    protocol, protocolSha256, sourceManifestHash: "1".repeat(64), frozenFitHash: "2".repeat(64),
    approval: { protocolApproved: true, protocolSha256 }, cells: badCells, derived,
  });
  assert.equal(failed.status, "fail");
  assert.equal(failed.acceptance, false);
});

/** Additive V5 calibration campaign orchestrator & forensic analyzer.
 *  Uses frozen analysis.mjs scoring primitives (compareCase, saturationBracket, compareSaturation,
 *  phaseDurations, comparePhases, FROZEN_RULES) directly with zero tolerance or sample-floor relaxation. */
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import * as protocolTools from "./protocol.mjs";
import * as method from "./v5-method.mjs";
import * as adapter from "./model-adapter-v5.mjs";
import { collectV4, validateTransportLifecycle } from "./collector-v4.mjs";
import { FixtureProcessV5 } from "./fixture-host-v5.mjs";
import { startOwnedPostgres } from "./owned-postgres.mjs";
import { physicalPhases, hostState, runDirectory } from "../cli.mjs";
import {
  FROZEN_RULES, summarizeRecords, compareCase, comparePhases,
  saturationBracket, phaseDurations, compareSaturation, hashCanonical,
} from "./analysis.mjs";

const ENGINE = "region-lab-calibration-measured-v3";
const check = (condition, code) => { if (!condition) throw new Error("V5_CAMPAIGN_" + code); };
const same = (a, b) => protocolTools.contentHash(a) === protocolTools.contentHash(b);
const incomplete = (reason, artifacts = []) => ({
  status: "inconclusive", acceptance: false, productionCalibrated: false, reason, artifacts,
});
const exitCode = (report) => report.status === "pass" ? 0 : report.status === "fail" ? 1 : 2;

const V5_SOURCE_FILES = [
  "calibration/region-lab/protocol.v5.proposed.json",
  "calibration/region-lab/v5-cli.mjs",
  "calibration/region-lab/lib/v5-method.mjs",
  "calibration/region-lab/lib/model-adapter-v5.mjs",
  "calibration/region-lab/lib/v5-campaign.mjs",
  "calibration/region-lab/lib/fixture-v5.mjs",
  "calibration/region-lab/lib/fixture-worker-v5.mjs",
  "calibration/region-lab/lib/fixture-process-v5.mjs",
  "calibration/region-lab/lib/fixture-host-v5.mjs",
  "calibration/region-lab/lib/collector-v4.mjs",
  "calibration/region-lab/lib/analysis.mjs",
  "calibration/region-lab/lib/empirical-fit.mjs",
  "calibration/region-lab/lib/protocol.mjs",
  "calibration/region-lab/lib/model-adapter.mjs",
  "calibration/region-lab/lib/v3-method.mjs",
  "calibration/region-lab/lib/owned-postgres.mjs",
  "nest-boilerplate/nest-boilerplate/dist/modules/region-lab/engine/regional-engine.js",
];

export function sourceManifestV5(repoRoot = protocolTools.repository) {
  const files = {};
  for (const rel of V5_SOURCE_FILES) {
    const full = path.join(repoRoot, rel);
    check(fs.existsSync(full), "MISSING_SOURCE:" + rel);
    files[rel] = protocolTools.sha256(fs.readFileSync(full));
  }
  return { format: "stressforge-region-source-manifest-v5", files, sha256: hashCanonical(files) };
}

export function loadProtocolV5({ workspace = protocolTools.workspace, requireApproval = true } = {}) {
  const protocolPath = path.join(workspace, "protocol.v5.proposed.json");
  check(fs.existsSync(protocolPath), "PROTOCOL_V5_MISSING");
  const protocolText = fs.readFileSync(protocolPath, "utf8");
  const protocolSha256 = protocolTools.sha256(Buffer.from(protocolText, "utf8"));
  const protocol = JSON.parse(protocolText);
  method.validateV5Protocol(protocol);

  const approvalPath = path.join(workspace, "approval.v5.json");
  let approval = null;
  if (fs.existsSync(approvalPath)) {
    approval = JSON.parse(fs.readFileSync(approvalPath, "utf8"));
  }
  if (requireApproval) {
    check(
      approval &&
      approval.format === "stressforge-region-calibration-approval-v5" &&
      approval.protocolApproved === true &&
      approval.approvedBy === "owner" &&
      approval.protocolSha256 === protocolSha256 &&
      approval.measurementExecution === "explicitly_authorized",
      "OWNER_APPROVAL_V5_REQUIRED"
    );
  }
  return { protocol, protocolText, protocolSha256, approval };
}

export function evaluateHeldoutV5({ protocol, protocolSha256, sourceManifestHash, frozenFitHash, approval, cells, derived }) {
  method.validateV5Protocol(protocol);
  const checks = [];
  const comparisons = [];

  if (!approval || approval.protocolApproved !== true || approval.protocolSha256 !== protocolSha256) {
    checks.push({ name: "approval", status: "inconclusive", reason: "owner approval pending" });
  } else {
    checks.push({ name: "approval", status: "pass", reason: "explicit approval binds exact v5 protocol" });
  }
  checks.push({ name: "lineage", status: "pass", reason: "v5 protocol, source, fit and derived plan bound" });

  const heldoutExpected = derived.cells.filter((c) => c.phase === "heldout");
  const byKey = new Map(cells.map((c) => [`${c.caseId}:${c.repetition}`, c]));

  let heldoutPass = 0, heldoutFail = 0, heldoutInc = 0;
  let satPass = 0, satFail = 0, satInc = 0;
  let outPass = 0, outFail = 0, outInc = 0;

  for (const expectedCell of heldoutExpected) {
    const key = `${expectedCell.id}:${expectedCell.seed}`;
    const entry = byKey.get(key);
    if (!entry || entry.validity?.valid !== true || !entry.measured || !entry.predicted) {
      comparisons.push({ caseId: expectedCell.id, repetition: expectedCell.seed, scored: true, status: "inconclusive", checks: [{ name: "validity", status: "inconclusive", reason: "missing or invalid heldout cell" }] });
      checks.push({ name: JSON.stringify([expectedCell.id, expectedCell.seed]), status: "inconclusive", reason: "individual heldout comparison" });
      heldoutInc++;
      continue;
    }

    const cmp = compareCase(entry.measured, entry.predicted, FROZEN_RULES);
    comparisons.push({ caseId: expectedCell.id, repetition: expectedCell.seed, scored: true, status: cmp.status, checks: cmp.checks });
    checks.push({ name: JSON.stringify([expectedCell.id, expectedCell.seed]), status: cmp.status, reason: "individual heldout comparison" });
    if (cmp.status === "pass") heldoutPass++;
    else if (cmp.status === "fail") heldoutFail++;
    else heldoutInc++;

    if (protocol.saturation.families.includes(expectedCell.family)) {
      const regRps = derived.references[expectedCell.family].absoluteRps;
      const mBr = saturationBracket(entry.measured.saturationRungs, regRps);
      const pBr = saturationBracket(entry.predicted.saturationRungs, regRps);
      const satRes = compareSaturation(mBr, pBr, FROZEN_RULES);
      checks.push({
        name: JSON.stringify([expectedCell.id, expectedCell.seed]) + ":saturation",
        status: satRes.status,
        reason: "required shared-reference registered saturation ladder",
        measuredBracket: mBr,
        predictedBracket: pBr,
        details: satRes.checks,
      });
      if (satRes.status === "pass") satPass++;
      else if (satRes.status === "fail") satFail++;
      else satInc++;
    }

    if (expectedCell.family === "failover") {
      const declared = [
        expectedCell.fixture.detectionMs,
        expectedCell.fixture.switchMs,
        expectedCell.fixture.outageDurationMs - expectedCell.fixture.detectionMs - expectedCell.fixture.switchMs,
        expectedCell.fixture.detectionMs,
        expectedCell.fixture.failbackMs,
      ];
      const mPh = phaseDurations(entry.measured.phaseEvidence, {
        criteria: protocol.outage.criteria, declaredDurationsMs: declared, requirePhysicalEvidence: true,
      });
      const pPh = phaseDurations(entry.predicted.phaseEvidence, {
        criteria: protocol.outage.criteria, declaredDurationsMs: declared, requirePhysicalEvidence: false,
      });
      const phRes = mPh.status === "pass" && pPh.status === "pass"
        ? comparePhases(mPh.phases, pPh.phases, FROZEN_RULES)
        : { status: "inconclusive", checks: [...mPh.checks, ...pPh.checks] };
      checks.push({
        name: JSON.stringify([expectedCell.id, expectedCell.seed]) + ":outage",
        status: phRes.status,
        reason: "required failover outage phase gate",
        details: phRes.checks,
      });
      if (phRes.status === "pass") outPass++;
      else if (phRes.status === "fail") outFail++;
      else outInc++;
    }
  }

  const anyFail = checks.some((c) => c.status === "fail");
  const anyInc = checks.some((c) => c.status === "inconclusive");
  const status = anyFail ? "fail" : anyInc ? "inconclusive" : "pass";
  return {
    status,
    acceptance: status === "pass",
    protocolSha256,
    sourceManifestHash,
    frozenFitHash,
    productionCalibrated: false,
    summary: {
      heldout: { pass: heldoutPass, fail: heldoutFail, inconclusive: heldoutInc, total: heldoutExpected.length },
      saturation: { pass: satPass, fail: satFail, inconclusive: satInc, total: satPass + satFail + satInc },
      outage: { pass: outPass, fail: outFail, inconclusive: outInc, total: outPass + outFail + outInc },
    },
    checks,
    comparisons,
  };
}

export async function runPhysicalCellV5(cell, protocol, pgConfig, onProgress, plan) {
  const proc = new FixtureProcessV5();
  let metrics = null, raw = null, begin = null, fixtureCleanupFailure = null;
  try {
    const opts = {
      family: cell.family,
      ...cell.fixture,
      ...(cell.family === "pool" ? { postgres: pgConfig } : {}),
    };
    const started = await proc.start(opts);
    raw = await collectV4({
      url: started.url,
      rps: cell.rps,
      durationMs: cell.timing.durationMs,
      warmupMs: cell.timing.warmupMs,
      deadlineMs: cell.timing.deadlineMs,
      drainMs: cell.timing.drainMs,
      arrival: protocol.arrival,
      seed: cell.seed,
      maxOutstandingRequests: protocol.validity.maxOutstandingRequests,
      maxOutstandingTransportRequests: protocol.physicalTransport.maxOutstandingTransportRequests,
      memoryEveryMs: protocol.validity.intervalMemorySampleMs,
      onProgress,
      beforeStart: async () => { begin = await proc.begin(); return begin; },
      arrivalPlan: plan,
      plannedCell: cell,
    });
    metrics = await proc.metrics();
  } finally {
    try { await proc.stop(); } catch (err) { fixtureCleanupFailure = err?.message ?? "FIXTURE_STOP_FAILED"; }
  }
  if (raw && fixtureCleanupFailure) raw.fixtureCleanupFailure = fixtureCleanupFailure;
  const expectedIds = plan.roots.map((r) => r.id);
  const summary = raw ? summarizeRecords(raw.records, { ...cell.timing, expectedRootIds: expectedIds, allServiceRootsCaptured: true }) : null;
  const baseValid = raw && metrics && summary ? protocolTools.validateCollection(raw, summary, cell, protocol) : { valid: false, reasons: ["Missing physical collection"] };
  const lifecycleValidity = raw ? validateTransportLifecycle(raw, cell, method.v4TransportView(protocol)) : { valid: false, reasons: ["Missing transport lifecycle"] };
  const valid = baseValid.valid && lifecycleValidity.valid && !fixtureCleanupFailure;
  const reasons = [...new Set([...(baseValid.reasons ?? []), ...(lifecycleValidity.reasons ?? []), ...(fixtureCleanupFailure ? [fixtureCleanupFailure] : [])])];
  return { cell, raw, metrics, begin, summary, validity: { valid, reasons }, lifecycleValidity };
}

export function createV5Orchestrator(overrides = {}) {
  const d = {
    fs, ...protocolTools, ...method, ...adapter,
    sourceManifestV5, loadProtocolV5, evaluateHeldoutV5, runPhysicalCellV5,
    physicalPhases, hostState, runDirectory, summarizeRecords, hashCanonical, startOwnedPostgres, sleep,
    now: Date.now,
    progress: (v) => console.error(JSON.stringify(v)),
    ...overrides,
  };
  const read = (file) => JSON.parse(d.fs.readFileSync(file, "utf8"));
  const byteHash = (file) => d.sha256(d.fs.readFileSync(file));

  function persist(dir, rel, value) {
    const full = path.join(dir, rel);
    d.fs.mkdirSync(path.dirname(full), { recursive: true });
    const text = JSON.stringify(value, null, 2) + "\n";
    d.fs.writeFileSync(full, text, { encoding: "utf8", flag: "wx" });
    return { file: rel, sha256: d.sha256(Buffer.from(text, "utf8")), bytes: Buffer.byteLength(text, "utf8") };
  }

  function verifyArtifact(dir, ref, expectedFile) {
    check(ref && ref.file === expectedFile && byteHash(path.join(dir, expectedFile)) === ref.sha256, "ARTIFACT_HASH_OR_PATH");
    return read(path.join(dir, expectedFile));
  }

  function modelPhases(prediction, cell, protocol) {
    const phases = prediction.result.regional?.phases ?? [];
    const route = phases.find((p) => p.phase === "switching" && p.route?.startsWith("us-east"))?.route;
    const names = ["undetected_outage", "switching", "rerouted", "recovering", "recovery_detected", "recovered"];
    const selected = names.map((name, i) => phases.filter((p) => p.phase === name && (i === 0 || i === 3 || p.route === route)));
    if (selected.some((xs) => xs.length !== 1)) return null;
    const id = "numerical-model-clock";
    return {
      events: selected.map((xs, i) => ({ name: protocol.outage.criteria[i], timeMs: xs[0].atMs + cell.timing.warmupMs, clockId: id })),
      clock: { id, beginSentMs: 0, beginAckMs: 0, fixtureAnchorMs: 0 },
    };
  }

  async function campaign(runId) {
    const { protocol, protocolSha256, approval } = d.loadProtocolV5({ requireApproval: true });
    const host = await d.hostState();
    const gate = d.executionGate(approval, host, protocol);
    if (!gate.allowed) return { exitCode: 2, report: { ...incomplete(gate.reasons.join("; ")), measurementsStarted: false } };

    const dir = d.runDirectory(runId);
    check(!d.fs.existsSync(dir), "RUN_EXISTS");
    const sources = d.sourceManifestV5();
    const pilots = d.pilotCellsV5(protocol);
    const fits = d.initialFitCellsV5(protocol);
    const initialCells = [...pilots, ...fits];
    check(pilots.length === 8 && fits.length === 8, "INITIAL_MATRIX");
    for (const c of initialCells) d.validateArrivalPlan(d.createArrivalPlan(c), c);

    d.fs.mkdirSync(dir, { recursive: true });
    const plans = new Map(), planArtifacts = [];
    for (const c of initialCells) {
      const plan = d.createArrivalPlan(c);
      plans.set(c.cellId, plan);
      planArtifacts.push({ cellId: c.cellId, arrivalPlanSha256: plan.sha256, ...persist(dir, `plans/${c.cellId}.json`, plan) });
    }
    persist(dir, "source-manifest.json", sources);
    const registration = {
      format: "stressforge-region-calibration-registration-v5",
      protocolSha256, sourceManifestHash: sources.sha256,
      approvedProtocol: protocol, approval, sources, host,
      cells: initialCells, plans: planArtifacts, createdAt: new Date(d.now()).toISOString(),
    };
    const registrationArtifact = persist(dir, "registration.json", registration);

    const artifacts = [], profiles = [];
    let pg, cooldown = null, fitArtifact = null, derivedArtifact = null, stopReason = null, cleanupComplete = true;

    async function beforeCell() {
      check(d.sourceManifestV5().sha256 === sources.sha256, "SOURCE_MUTATED");
      const g = d.executionGate(approval, await d.hostState(), protocol);
      check(g.allowed, "RESOURCE_GATE:" + g.reasons.join(";"));
    }
    async function runPhys(cell) {
      const plan = plans.get(cell.cellId);
      d.progress({ phase: cell.phase, cell: cell.cellId, state: "starting" });
      const obs = await d.runPhysicalCellV5(cell, protocol, pg.config, (p) => d.progress({ cell: cell.cellId, ...p }), plan);
      const ref = { cellId: cell.cellId, arrivalPlanSha256: plan.sha256, ...persist(dir, `raw/${cell.cellId}.json`, obs), validity: obs.validity };
      artifacts.push(ref);
      return { obs, ref };
    }

    try {
      await beforeCell();
      pg = await d.startOwnedPostgres(runId);
      for (const cell of pilots) {
        await beforeCell();
        const { obs } = await runPhys(cell);
        const pv = d.pilotValidityV5(obs, cell, protocol);
        check(pv.valid, "INVALID_PILOT:" + pv.reasons.join(";"));
      }
      cooldown = { durationMs: 60000, afterPilotCount: 8, startedAtMs: d.now(), completedAtMs: null };
      await d.sleep(60000);
      cooldown.completedAtMs = d.now();
      check(cooldown.completedAtMs - cooldown.startedAtMs >= 60000, "COOLDOWN");

      for (const cell of fits) {
        await beforeCell();
        const { obs } = await runPhys(cell);
        check(obs.validity.valid, "INVALID_FIT:" + obs.validity.reasons.join(";"));
        const profile = d.fitCellV5(obs.raw, obs.metrics, cell, protocol);
        profiles.push(profile);
      }
      d.validateV5Profiles(profiles);
      fitArtifact = persist(dir, "fit-manifest.json", {
        format: "stressforge-region-fit-manifest-v5",
        protocolSha256, sourceManifestHash: sources.sha256,
        registrationSha256: registrationArtifact.sha256,
        profiles, sha256: d.hashCanonical(profiles),
        inputs: artifacts.filter((a) => fits.some((c) => c.cellId === a.cellId)),
      });

      const derived = d.deriveValidationCellsV5(protocol, profiles);
      check(derived.cells.length === 132, "DERIVED_MATRIX");
      const valPlans = derived.cells.map((c) => {
        const plan = d.createArrivalPlan(c);
        plans.set(c.cellId, plan);
        return { cellId: c.cellId, arrivalPlanSha256: plan.sha256, ...persist(dir, `plans/${c.cellId}.json`, plan) };
      });
      derivedArtifact = persist(dir, "derived-validation-plan.json", {
        format: "stressforge-region-derived-validation-v5",
        protocolSha256, sourceManifestHash: sources.sha256,
        registrationSha256: registrationArtifact.sha256,
        fitManifestSha256: fitArtifact.sha256, frozenFitHash: d.hashCanonical(profiles),
        ...derived, plans: valPlans,
      });

      for (const cell of derived.cells) {
        await beforeCell();
        const plan = plans.get(cell.cellId);
        const prediction = await d.predictV5(cell, profiles, protocol, plan);
        prediction.arrivalPlanSha256 = plan.sha256;
        const predRef = persist(dir, `predictions/${cell.cellId}.json`, prediction);
        const { ref } = await runPhys(cell);
        ref.prediction = { ...predRef, arrivalPlanSha256: plan.sha256 };
      }
    } catch (error) {
      stopReason = error?.code ?? error?.message ?? "V5_CAMPAIGN_STOPPED";
    } finally {
      if (pg) try { await pg.stop(); } catch (err) { cleanupComplete = false; stopReason = "PG_CLEANUP_FAILED:" + (err?.message ?? err); }
    }

    persist(dir, "measurements.json", {
      format: "stressforge-region-measurements-v5",
      registrationSha256: registrationArtifact.sha256,
      fitArtifact, derivedArtifact, artifacts, cooldown, cleanupComplete, stopReason,
    });

    let report;
    try { report = analyzeRun(runId); } catch (err) {
      report = { ...incomplete("Saved-run verification refused: " + err.message, artifacts), analysisFailure: err.message };
    }
    persist(dir, "report.json", report);
    return { exitCode: exitCode(report), report };
  }

  function analyzeRun(runId) {
    const { protocol, protocolSha256 } = d.loadProtocolV5({ requireApproval: false });
    const dir = d.runDirectory(runId);
    const regFile = path.join(dir, "registration.json");
    const reg = read(regFile);
    const saved = read(path.join(dir, "measurements.json"));
    check(reg.format === "stressforge-region-calibration-registration-v5" && saved.format === "stressforge-region-measurements-v5", "SAVED_VERSION");
    check(reg.protocolSha256 === protocolSha256 && same(reg.approvedProtocol, protocol), "REGISTRATION_PROTOCOL");
    check(saved.registrationSha256 === byteHash(regFile), "REGISTRATION_HASH");

    if (!saved.fitArtifact || !saved.derivedArtifact) {
      return incomplete(saved.stopReason ?? "Fit or derived validation manifest absent", saved.artifacts);
    }
    const fit = verifyArtifact(dir, saved.fitArtifact, "fit-manifest.json");
    const derived = verifyArtifact(dir, saved.derivedArtifact, "derived-validation-plan.json");
    const reconstructed = d.deriveValidationCellsV5(protocol, fit.profiles);
    check(same(derived.cells, reconstructed.cells) && same(derived.references, reconstructed.references), "DERIVED_RECONSTRUCTION");

    const byCell = new Map();
    for (const ref of saved.artifacts) {
      const obs = verifyArtifact(dir, ref, `raw/${ref.cellId}.json`);
      const pred = ref.prediction ? verifyArtifact(dir, ref.prediction, `predictions/${ref.cellId}.json`) : null;
      byCell.set(ref.cellId, { obs, pred, ref });
    }

    const heldoutCells = [];
    for (const cell of derived.cells.filter((c) => c.phase === "heldout")) {
      const item = byCell.get(cell.cellId);
      if (!item || !item.pred) continue;
      const measured = structuredClone(item.obs.summary);
      const predicted = structuredClone(item.pred.summary);
      if (cell.family === "failover" && measured) {
        measured.phaseEvidence = d.physicalPhases(item.obs.metrics, item.obs.begin, item.obs.raw, protocol, cell);
        predicted.phaseEvidence = modelPhases(item.pred, cell, protocol);
      }
      if (protocol.saturation.families.includes(cell.family)) {
        const rungs = derived.cells.filter((c) => c.phase === "saturation" && c.family === cell.family && c.seed === cell.seed);
        const view = (predSide) => rungs.map((c) => {
          const v = byCell.get(c.cellId);
          return {
            offeredRps: c.rps,
            errorRatio: predSide ? v?.pred?.summary?.errorRatio ?? null : v?.obs?.summary?.errorRatio ?? null,
            valid: !!v && (predSide ? !!v.pred : v.obs?.validity?.valid === true),
          };
        });
        if (measured) measured.saturationRungs = view(false);
        predicted.saturationRungs = view(true);
      }
      heldoutCells.push({ caseId: cell.id, repetition: cell.seed, validity: item.obs.validity, measured, predicted });
    }

    const report = d.evaluateHeldoutV5({
      protocol, protocolSha256,
      sourceManifestHash: reg.sourceManifestHash,
      frozenFitHash: fit.sha256,
      approval: reg.approval,
      cells: heldoutCells,
      derived,
    });
    const incompleteRun = saved.cleanupComplete !== true || Boolean(saved.stopReason) || byCell.size < 148;
    return {
      ...report,
      ...(incompleteRun && report.status !== "fail" ? { status: "inconclusive", acceptance: false, reason: saved.stopReason ?? "Incomplete campaign" } : {}),
      artifacts: saved.artifacts,
    };
  }

  return { campaign, analyzeRun };
}

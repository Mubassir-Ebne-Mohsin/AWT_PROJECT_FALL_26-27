import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import * as cli from "../cli.mjs";
import * as protocolTools from "./protocol.mjs";
import * as method from "./v3-method.mjs";
import { summarizeRecords, protocolPartition, evaluateHeldout, hashCanonical } from "./analysis.mjs";
import { startOwnedPostgres } from "./owned-postgres.mjs";

const ENGINE = "region-lab-calibration-measured-v3";
const check = (condition, code) => { if (!condition) throw new Error("V3_CAMPAIGN_" + code); };
const same = (a, b) => protocolTools.contentHash(a) === protocolTools.contentHash(b);
const incomplete = (reason, artifacts = []) => ({ status: "inconclusive", acceptance: false,
  productionCalibrated: false, reason, artifacts });
const exitCode = (report) => report.status === "pass" ? 0 : report.status === "fail" ? 1 : 2;

// Only dependency injection is available for synthetic tests; production has no bypass flags.
export function createV3Orchestrator(overrides = {}, version = 3) {
  check(version === 3 || version === 4, "UNSUPPORTED_VERSION");
  const d = { fs, ...protocolTools, ...method, ...cli, summarizeRecords, protocolPartition,
    evaluateHeldout, hashCanonical, startOwnedPostgres, sleep, now: Date.now,
    progress: (value) => console.error(JSON.stringify(value)), ...overrides };
  const read = (file) => JSON.parse(d.fs.readFileSync(file, "utf8"));
  const byteHash = (file) => d.sha256(d.fs.readFileSync(file));
  const sourceHash = (sources) => d.hashCanonical(d.sourceMap(sources));
  const bound = (protocolSha256, sources) => ({ protocolSha256, sourceManifestHash: sourceHash(sources) });
  function load() {
    const loaded = d.loadProtocol(version);
    check(d.isV3(loaded.protocol), "PROTOCOL_VERSION");
    check(loaded.approval.protocolApproved === true && loaded.approval.approvedBy === "owner" &&
      loaded.approval.protocolSha256 === loaded.protocolSha256, "APPROVAL");
    const text = d.fs.readFileSync(path.join(d.workspace, d.protocolFiles(version).protocol), "utf8");
    check(d.sha256(text) === loaded.protocolSha256 && same(JSON.parse(text), loaded.protocol), "PROTOCOL_BYTES");
    return { ...loaded, protocolText: text };
  }
  function recordsMatch(records, plan) {
    check(Array.isArray(records) && records.length === plan.roots.length &&
      records.every((r, i) => r.id === plan.roots[i].id && r.scheduledMs === plan.roots[i].scheduledMs), "ROOT_PLAN_BINDING");
  }
  function physicalValidity(observation, cell, protocol, plan) {
    check(same(observation.cell, cell), "PHYSICAL_CELL_BINDING");
    if (!observation.raw || !observation.metrics) return { summary: null,
      validity: { valid: false, reasons: ["Missing physical trace or metrics"] } };
    check(observation.raw.arrivalPlanSha256 === plan.sha256, "RAW_PLAN_HASH");
    recordsMatch(observation.raw.records, plan);
    const result = d.summarizePhysical(observation, cell, protocol, plan);
    // Cleanup and operational failures must survive re-summarization.
    if (observation.validity?.valid !== true || observation.raw.fixtureCleanupFailure ||
      (version === 4 && observation.lifecycleValidity?.valid === false))
      return { ...result, validity: { valid: false, reasons: [...new Set([
        ...(result.validity?.reasons ?? []), ...(observation.validity?.reasons ?? []),
        ...(version === 4 ? observation.lifecycleValidity?.reasons ?? [] : []),
        "Original physical collection or cleanup invalid",
      ])] } };
    return result;
  }
  function predictionSummary(prediction, cell, profiles, protocol, plan) {
    const input = d.buildMeasuredInput(cell, profiles, protocol, plan);
    check(prediction.kind === "numerical-prediction-not-measurement" &&
      prediction.calibrationMethodVersion === version && prediction.result?.engineVersion === ENGINE, "PREDICTION_VERSION");
    const provenance = prediction.result.calibrationProvenance;
    check((prediction.arrivalPlanSha256 === undefined || prediction.arrivalPlanSha256 === plan.sha256) &&
      provenance?.arrivalPlanSha256 === plan.sha256 && provenance.protocolSemanticSha256 === d.contentHash(protocol) &&
      provenance.frozenFitSha256 === d.contentHash(profiles) && prediction.inputSha256 === d.contentHash(input) &&
      d.contentHash(prediction.input) === prediction.inputSha256 &&
      prediction.result.inputHash === d.sha256(JSON.stringify(prediction.input)), "PREDICTION_INPUT_OR_PLAN");
    const cohort = plan.roots.filter((r) => r.scheduledMs >= cell.timing.warmupMs &&
      r.scheduledMs < cell.timing.warmupMs + cell.timing.durationMs);
    recordsMatch(prediction.records, { roots: cohort });
    check(prediction.records.every((r) => r.sentMs === r.scheduledMs), "MODEL_SEND_TIME");
    const summary = d.summarizeRecords(prediction.records, { ...cell.timing,
      expectedRootIds: cohort.map((r) => r.id), allServiceRootsCaptured: false });
    const counts = prediction.result.summary;
    check(counts && summary.offered === counts.offeredRequests && summary.successful === counts.successfulRequests &&
      summary.failed === counts.failedRequests, "PREDICTION_ACCOUNTING");
    check(prediction.records.every((r) => r.status !== "unresolved"), "PREDICTION_UNRESOLVED");
    return summary;
  }
  function savePlan(dir, cell) {
    const plan = d.createArrivalPlan(cell);
    d.validateArrivalPlan(plan, cell);
    return { plan, artifact: { cellId: cell.cellId, arrivalPlanSha256: plan.sha256,
      ...d.persist(dir, "plans/" + cell.cellId + ".json", plan) } };
  }
  function verifyArtifact(dir, ref, expectedFile) {
    check(ref && ref.file === expectedFile && byteHash(path.join(dir, expectedFile)) === ref.sha256, "ARTIFACT_HASH_OR_PATH");
    return read(path.join(dir, expectedFile));
  }
  function readPlans(dir, cells, refs) {
    check(Array.isArray(refs) && refs.length === cells.length, "PLAN_MANIFEST_COUNT");
    return new Map(cells.map((cell, i) => {
      const ref = refs[i];
      check(ref.cellId === cell.cellId, "PLAN_MANIFEST_IDENTITY");
      const plan = verifyArtifact(dir, ref, "plans/" + cell.cellId + ".json");
      d.validateArrivalPlan(plan, cell);
      check(ref.arrivalPlanSha256 === plan.sha256, "PLAN_MANIFEST_HASH");
      return [cell.cellId, plan];
    }));
  }
  function profileBinding(profile, observation, cell) {
    check(profile.methodVersion === version && profile.caseId === cell.id && profile.family === cell.family &&
      profile.seed === cell.seed && profile.rps === cell.rps && profile.rawSha256 === d.contentHash(observation.raw) &&
      profile.metricsSha256 === d.contentHash(observation.metrics), "FIT_RAW_LINEAGE");
  }
  function modelPhases(prediction, cell, protocol) {
    const phases = prediction.result.regional?.phases ?? [];
    const route = phases.find((p) => p.phase === "switching" && p.route?.startsWith("us-east"))?.route;
    const names = ["undetected_outage", "switching", "rerouted", "recovering", "recovery_detected", "recovered"];
    const selected = names.map((name, i) => phases.filter((p) => p.phase === name && (i === 0 || i === 3 || p.route === route)));
    if (selected.some((xs) => xs.length !== 1)) return null;
    const id = "numerical-model-clock";
    return { events: selected.map((xs, i) => ({ name: protocol.outage.criteria[i],
      timeMs: xs[0].atMs + cell.timing.warmupMs, clockId: id })),
      clock: { id, beginSentMs: 0, beginAckMs: 0, fixtureAnchorMs: 0 } };
  }
  async function campaign(runId) {
    const { protocol, approval, protocolSha256 } = load();
    // Authorization/resource refusal precedes directory writes, source freeze or service startup.
    let gate = d.executionGate(approval, d.resources(), protocol);
    if (!gate.allowed) return { exitCode: 2, report: { ...incomplete(gate.reasons.join("; ")),
      measurementsStarted: false, measurementExecution: approval.measurementExecution } };
    const host = await d.hostState();
    gate = d.executionGate(approval, host, protocol);
    if (!gate.allowed) return { exitCode: 2, report: { ...incomplete(gate.reasons.join("; ")), measurementsStarted: false } };
    const dir = d.runDirectory(runId);
    check(!d.fs.existsSync(dir), "RUN_EXISTS");
    const sources = d.sourceManifest();
    const pilots = d.pilotCells(protocol), fits = d.initialFitCells(protocol), initialCells = [...pilots, ...fits];
    check(pilots.length === 8 && fits.length === 8, "INITIAL_MATRIX");
    // Validate all initial plans before creating the run directory.
    for (const cell of initialCells) d.validateArrivalPlan(d.createArrivalPlan(cell), cell);
    d.fs.mkdirSync(path.dirname(dir), { recursive: true });
    d.fs.mkdirSync(dir);
    const plans = new Map(), planArtifacts = [];
    for (const cell of initialCells) {
      const saved = savePlan(dir, cell);
      plans.set(cell.cellId, saved.plan); planArtifacts.push(saved.artifact);
    }
    d.persist(dir, "source-manifest.json", sources);
    const registration = { format: `stressforge-region-calibration-registration-v${version}`, ...bound(protocolSha256, sources),
      approvedProtocol: protocol, approval, normalizedApproval: d.normalizedApproval(approval, sources, protocolSha256),
      sources, host, cells: initialCells, plans: planArtifacts, createdAt: new Date(d.now()).toISOString() };
    const registrationArtifact = d.persist(dir, "registration.json", registration);
    const artifacts = [], profiles = [];
    let pg, cooldown = null, fitArtifact = null, derivedArtifact = null, stopReason = null, cleanupComplete = true;
    async function beforeCell() {
      d.verifySourceManifest(sources);
      const gate = d.executionGate(approval, await d.hostState(), protocol);
      check(gate.allowed, "RESOURCE_GATE: " + gate.reasons.join("; "));
    }
    async function physical(cell) {
      const plan = plans.get(cell.cellId);
      d.progress({ phase: cell.phase, cell: cell.cellId, state: "starting" });
      const observation = await d.physicalCell(cell, protocol, pg.config,
        (progress) => d.progress({ cell: cell.cellId, ...progress }), plan);
      const ref = { cellId: cell.cellId, arrivalPlanSha256: plan.sha256,
        ...d.persist(dir, "raw/" + cell.cellId + ".json", observation) };
      artifacts.push(ref);
      const result = physicalValidity(observation, cell, protocol, plan);
      ref.validity = result.validity;
      return { observation, result, ref };
    }
    try {
      await beforeCell();
      pg = await d.startOwnedPostgres(runId);
      for (const cell of pilots) {
        await beforeCell();
        const { observation, result } = await physical(cell);
        const valid = d.pilotValidity({ ...observation, validity: result.validity }, cell, protocol);
        check(valid.valid, "INVALID_PILOT: " + valid.reasons.join("; "));
      }
      cooldown = { durationMs: 60000, afterPilotCount: 8, startedAtMs: d.now(), completedAtMs: null };
      await d.sleep(60000);
      cooldown.completedAtMs = d.now();
      check(cooldown.completedAtMs - cooldown.startedAtMs >= 60000, "COOLDOWN");
      await beforeCell();
      for (const cell of fits) {
        await beforeCell();
        const { observation, result } = await physical(cell);
        check(result.validity.valid, "INVALID_FIT");
        const profile = d.fitCellV3(observation.raw, observation.metrics, cell, protocol);
        profileBinding(profile, observation, cell);
        profiles.push(profile);
      }
      d.validateV3Profiles(profiles);
      fitArtifact = d.persist(dir, "fit-manifest.json", { format: `stressforge-region-fit-manifest-v${version}`,
        ...bound(protocolSha256, sources), registrationSha256: registrationArtifact.sha256,
        profiles, sha256: d.hashCanonical(profiles), inputs: artifacts.filter((a) => fits.some((c) => c.cellId === a.cellId)) });
      const derived = d.deriveValidationCells(protocol, profiles);
      check(derived.cells.length === 96 && derived.cells.filter((c) => c.phase === "heldout").length === 42 &&
        derived.cells.filter((c) => c.phase === "saturation").length === 54, "DERIVED_MATRIX");
      const validationPlans = derived.cells.map((cell) => {
        const saved = savePlan(dir, cell); plans.set(cell.cellId, saved.plan); return saved.artifact;
      });
      derivedArtifact = d.persist(dir, "derived-validation-plan.json", { format: `stressforge-region-derived-validation-v${version}`,
        ...bound(protocolSha256, sources), registrationSha256: registrationArtifact.sha256,
        fitManifestSha256: fitArtifact.sha256, frozenFitHash: d.hashCanonical(profiles),
        ...derived, plans: validationPlans });
      for (const cell of derived.cells) {
        await beforeCell();
        const plan = plans.get(cell.cellId);
        const prediction = await d.predictV3(cell, profiles, protocol, plan);
        predictionSummary(prediction, cell, profiles, protocol, plan);
        prediction.arrivalPlanSha256 = plan.sha256;
        const predRef = d.persist(dir, "predictions/" + cell.cellId + ".json", prediction);
        const { ref } = await physical(cell);
        ref.prediction = { ...predRef, arrivalPlanSha256: plan.sha256 };
      }
      d.verifySourceManifest(sources);
    } catch (error) {
      stopReason = error.code ?? error.message ?? "V3_CAMPAIGN_STOPPED";
    } finally {
      if (pg) try { await pg.stop(); } catch (error) {
        cleanupComplete = false; stopReason = "PostgreSQL cleanup failed: " + (error.code ?? error.message);
      }
    }
    d.persist(dir, "measurements.json", { format: `stressforge-region-measurements-v${version}`,
      registrationSha256: registrationArtifact.sha256, fitArtifact, derivedArtifact, artifacts,
      cooldown, cleanupComplete, stopReason });
    let report;
    try { report = analyzeRun(runId); } catch (error) {
      report = { ...incomplete("Saved-run verification refused: " + error.message, artifacts),
        analysisFailure: error.code ?? error.message };
    }
    d.persist(dir, "report.json", report);
    return { exitCode: exitCode(report), report };
  }
  function analyzeRun(runId) {
    const { protocol, approval, protocolSha256, protocolText } = load();
    const dir = d.runDirectory(runId), registrationFile = path.join(dir, "registration.json");
    const reg = read(registrationFile), saved = read(path.join(dir, "measurements.json"));
    check(reg.format === `stressforge-region-calibration-registration-v${version}` &&
      saved.format === `stressforge-region-measurements-v${version}`, "SAVED_VERSION");
    check(reg.protocolSha256 === protocolSha256 && same(reg.approvedProtocol, protocol) && same(reg.approval, approval) &&
      approval.measurementExecution === "explicitly_authorized", "REGISTRATION_APPROVAL");
    d.verifySourceManifest(reg.sources);
    check(same(read(path.join(dir, "source-manifest.json")), reg.sources) &&
      reg.sourceManifestHash === sourceHash(reg.sources), "SOURCE_MANIFEST");
    check(same(reg.normalizedApproval, d.normalizedApproval(approval, reg.sources, protocolSha256)), "NORMALIZED_APPROVAL");
    check(saved.registrationSha256 === byteHash(registrationFile), "REGISTRATION_HASH");
    const pilots = d.pilotCells(protocol), fits = d.initialFitCells(protocol), initialCells = [...pilots, ...fits];
    check(same(reg.cells, initialCells), "INITIAL_REGISTRATION");
    const plans = readPlans(dir, initialCells, reg.plans);
    check(Array.isArray(saved.artifacts) && saved.artifacts.length <= 112, "ARTIFACT_COUNT");
    const physical = new Map(), predictions = new Map(), refs = new Map();
    // Every entry must be an exact executed prefix of the predeclared stage order.
    function loadObservations(cells, offset = 0) {
      for (let i = 0; i < cells.length && offset + i < saved.artifacts.length; i++) {
        const cell = cells[i], ref = saved.artifacts[offset + i], plan = plans.get(cell.cellId);
        check(ref.cellId === cell.cellId && !refs.has(cell.cellId) && ref.arrivalPlanSha256 === plan.sha256,
          "ARTIFACT_ORDER_OR_PLAN");
        const observation = verifyArtifact(dir, ref, "raw/" + cell.cellId + ".json");
        const result = physicalValidity(observation, cell, protocol, plan);
        physical.set(cell.cellId, { observation, ...result }); refs.set(cell.cellId, ref);
        if (ref.prediction) {
          check(cell.phase === "heldout" || cell.phase === "saturation", "PILOT_OR_FIT_PREDICTION");
          check(ref.prediction.arrivalPlanSha256 === plan.sha256, "PREDICTION_PLAN_REFERENCE");
          predictions.set(cell.cellId, verifyArtifact(dir, ref.prediction, "predictions/" + cell.cellId + ".json"));
        }
      }
    }
    loadObservations(initialCells);
    for (let i = 0; i < pilots.length; i++) {
      const item = physical.get(pilots[i].cellId);
      const valid = item && d.pilotValidity({ ...item.observation, validity: item.validity }, pilots[i], protocol);
      if (!valid?.valid) {
        check(saved.artifacts.length <= i + 1 && !saved.fitArtifact && !saved.derivedArtifact, "CONTINUED_AFTER_INVALID_PILOT");
        return incomplete("Required pilot missing or operationally invalid", saved.artifacts);
      }
    }
    if ((!saved.cooldown || saved.cooldown.completedAtMs === null) && saved.artifacts.length <= 8) {
      check(!saved.fitArtifact && !saved.derivedArtifact, "FITTING_BEFORE_COOLDOWN");
      return incomplete("Pilot cooldown or resource gate did not complete", saved.artifacts);
    }
    check(saved.cooldown?.durationMs === 60000 && saved.cooldown.afterPilotCount === 8 &&
      Number.isFinite(saved.cooldown.startedAtMs) && Number.isFinite(saved.cooldown.completedAtMs) &&
      saved.cooldown.completedAtMs - saved.cooldown.startedAtMs >= 60000, "COOLDOWN_EVIDENCE");
    const profiles = [];
    for (let i = 0; i < fits.length; i++) {
      const cell = fits[i], item = physical.get(cell.cellId);
      if (!item || !item.validity.valid) {
        check(saved.artifacts.length <= pilots.length + i + 1 && !saved.fitArtifact && !saved.derivedArtifact,
          "CONTINUED_AFTER_INVALID_FIT");
        return incomplete("Required fitting cell missing or invalid", saved.artifacts);
      }
      try {
        const profile = d.fitCellV3(item.observation.raw, item.observation.metrics, cell, protocol);
        profileBinding(profile, item.observation, cell); profiles.push(profile);
      } catch (error) {
        check(saved.artifacts.length === pilots.length + i + 1 && !saved.fitArtifact && !saved.derivedArtifact,
          "CONTINUED_AFTER_FIT_FAILURE");
        return incomplete("Required fitting profile invalid: " + error.message, saved.artifacts);
      }
    }
    if (!saved.fitArtifact) {
      check(saved.artifacts.length <= 16 && !saved.derivedArtifact, "UNFROZEN_VALIDATION");
      return incomplete("Fitting manifest not frozen", saved.artifacts);
    }
    d.validateV3Profiles(profiles);
    const fit = verifyArtifact(dir, saved.fitArtifact, "fit-manifest.json");
    const binding = bound(protocolSha256, reg.sources);
    check(fit.format === `stressforge-region-fit-manifest-v${version}` && fit.protocolSha256 === binding.protocolSha256 &&
      fit.sourceManifestHash === binding.sourceManifestHash && fit.registrationSha256 === saved.registrationSha256 &&
      fit.sha256 === d.hashCanonical(profiles) && same(fit.profiles, profiles) &&
      same(fit.inputs, fits.map((c) => refs.get(c.cellId))), "FROZEN_FIT");
    if (!saved.derivedArtifact) {
      check(saved.artifacts.length <= 16, "UNREGISTERED_VALIDATION");
      return incomplete("Validation plan not frozen", saved.artifacts);
    }
    const derived = verifyArtifact(dir, saved.derivedArtifact, "derived-validation-plan.json");
    const reconstructed = d.deriveValidationCells(protocol, profiles);
    check(derived.format === `stressforge-region-derived-validation-v${version}` &&
      derived.protocolSha256 === binding.protocolSha256 && derived.sourceManifestHash === binding.sourceManifestHash &&
      derived.registrationSha256 === saved.registrationSha256 && derived.fitManifestSha256 === saved.fitArtifact.sha256 &&
      derived.frozenFitHash === fit.sha256 && same(derived.cells, reconstructed.cells) &&
      same(derived.references, reconstructed.references), "DERIVED_RECONSTRUCTION");
    for (const [id, plan] of readPlans(dir, derived.cells, derived.plans)) {
      check(!plans.has(id), "DUPLICATE_PLAN"); plans.set(id, plan);
    }
    loadObservations(derived.cells, 16);
    check(refs.size === saved.artifacts.length, "UNREGISTERED_ARTIFACT");
    const evaluated = new Map();
    for (const cell of derived.cells) {
      const item = physical.get(cell.cellId), prediction = predictions.get(cell.cellId);
      if (!item || !prediction) continue;
      const predicted = predictionSummary(prediction, cell, profiles, protocol, plans.get(cell.cellId));
      evaluated.set(cell.cellId, { ...item, predicted, prediction });
    }
    const heldout = [];
    for (const cell of derived.cells.filter((c) => c.phase === "heldout")) {
      const item = evaluated.get(cell.cellId);
      if (!item) continue;
      const measured = item.summary, predicted = item.predicted;
      if (cell.family === "failover" && measured) {
        measured.phaseEvidence = d.physicalPhases(item.observation.metrics, item.observation.begin,
          item.observation.raw, protocol, cell);
        predicted.phaseEvidence = modelPhases(item.prediction, cell, protocol);
      }
      if (protocol.saturation.families.includes(cell.family)) {
        const rungs = derived.cells.filter((c) => c.phase === "saturation" && c.family === cell.family && c.seed === cell.seed);
        const view = (predictedSide) => rungs.map((c) => {
          const value = evaluated.get(c.cellId);
          return { offeredRps: c.rps, errorRatio: predictedSide ? value?.predicted.errorRatio ?? null : value?.summary?.errorRatio ?? null,
            valid: !!value && (predictedSide || value.validity.valid) };
        });
        if (measured) measured.saturationRungs = view(false);
        predicted.saturationRungs = view(true);
      }
      heldout.push({ caseId: cell.id, repetition: cell.seed, protocolHash: protocolSha256,
        sourceManifestHash: binding.sourceManifestHash, frozenFitHash: fit.sha256,
        validity: item.validity, measured, predicted });
    }
    const partition = d.protocolPartition(protocol);
    const { repetitions: _repetitions, ...identities } = partition;
    const report = d.evaluateHeldout({ protocol, protocolText, approval: reg.normalizedApproval,
      manifest: { protocolHash: protocolSha256, sourceManifest: d.sourceMap(reg.sources),
        ...identities, frozenFitHash: fit.sha256 }, currentSourceManifest: d.sourceMap(d.sourceManifest()),
      cells: heldout, evidenceKind: "measurement",
      saturationReferences: Object.fromEntries(Object.entries(derived.references).map(([family, ref]) => [family, ref.absoluteRps])) });
    // Preserve a valid numerical failure even when later execution/cleanup was incomplete.
    const incompleteRun = saved.cleanupComplete !== true || saved.stopReason || evaluated.size !== 96;
    return { ...report, ...(incompleteRun && report.status !== "fail" ? {
      status: "inconclusive", acceptance: false, reason: saved.stopReason ?? "Missing validation cells or cleanup",
    } : {}), protocolSha256, productionCalibrated: false, artifacts: saved.artifacts,
      scope: "Local controlled fixtures only; no registry promotion" };
  }
  async function main(args = []) {
    const [command = "status", runId] = args;
    check(args.length <= (command === "campaign" || command === "analyze" ? 2 : 1), "CLI_ARGUMENTS");
    if (command === "campaign" || command === "analyze") {
      check(typeof runId === "string", "RUN_ID_REQUIRED");
      if (command === "campaign") return campaign(runId);
      const report = analyzeRun(runId); return { exitCode: exitCode(report), report };
    }
    const { protocol, approval, protocolSha256 } = load();
    check(["status", "preflight", "plan", "check"].includes(command), "CLI_COMMAND");
    if (command === "plan") return { exitCode: 0, report: { protocolSha256,
      cells: [...d.pilotCells(protocol), ...d.initialFitCells(protocol)],
      initialCellCount: 16, derivedValidationCellCount: 96, maximumTotalCells: 112,
      validation: "Requires eight fresh frozen fits; no nominal saturation ladder" } };
    if (command === "check") return { exitCode: 0, report: { protocolSha256,
      sources: d.sourceManifest(), initialCellCount: 16, maximumTotalCells: 112, acceptance: "not run" } };
    const host = command === "preflight" ? await d.hostState() : d.resources();
    return { exitCode: 0, report: { stage: 8, calibrationMethodVersion: version, protocolApproved: true,
      protocolSha256, measurementExecution: approval.measurementExecution, host,
      executionGate: d.executionGate(approval, host, protocol), initialCellCount: 16,
      derivedValidationCellCount: 96, maximumTotalCells: 112, acceptance: "not run", productionCalibrated: false } };
  }
  return { campaign, analyzeRun, main };
}

async function production() {
  const adapter = await import("./model-adapter-v3.mjs");
  return createV3Orchestrator(adapter);
}
export async function campaignV3(runId) { return (await production()).campaign(runId); }
export async function analyzeRunV3(runId) { return (await production()).analyzeRun(runId); }

export async function mainV3(args = []) { return (await production()).main(args); }

import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  loadProtocol,
  protocolFiles,
  registeredCases,
  sourceManifest,
  verifySourceManifest,
  resources,
  executionGate,
  workspace,
  contentHash,
  writeExclusive,
  sha256,
} from "./lib/protocol.mjs";
import {
  summarizeRecords,
  protocolPartition,
  evaluateHeldout,
  hashCanonical,
} from "./lib/analysis.mjs";
import { collect, arrivalOffsets } from "./lib/collector.mjs";
import { collectV4, validateTransportLifecycle } from "./lib/collector-v4.mjs";
import { validateCollection } from "./lib/protocol.mjs";
import { FixtureProcess } from "./lib/fixture-host.mjs";
import { startOwnedPostgres } from "./lib/owned-postgres.mjs";
import { fitCell, buildModelInput, predict } from "./lib/model-adapter.mjs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
const exec = promisify(execFile);
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
export function runDirectory(runId) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(runId))
    throw new Error("INVALID_RUN_ID");
  return path.join(workspace, "runs", runId);
}
export function sourceMap(source) {
  return {
    ...source.files,
    "runtime/node": sha256(source.runtime.node),
    "runtime/pg": sha256(source.runtime.pg),
  };
}
export function normalizedApproval(approval, sources, protocolHash) {
  return {
    approved: approval.protocolApproved === true,
    protocolHash,
    sourceManifestHash: hashCanonical(sourceMap(sources)),
    approvedBy: approval.approvedBy,
    approvedAt: approval.approvedOn,
  };
}
export async function hostState() {
  const host = resources();
  if (process.platform === "win32")
    try {
      const { stdout } = await exec(
        path.join(
          process.env.SystemRoot ?? "C:/Windows",
          "System32/WindowsPowerShell/v1.0/powershell.exe",
        ),
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()",
        ],
        { windowsHide: true, timeout: 5000, maxBuffer: 1024 },
      );
      const text = stdout.trim();
      host.acPower =
        text === "Online" || text === "OnLine"
          ? true
          : text === "Offline" || text === "OffLine"
            ? false
            : null;
      host.acPowerNote =
        host.acPower === null
          ? "Power status unavailable/unknown"
          : "Windows PowerLineStatus observed";
    } catch {
      host.acPowerNote = "Windows power status query unavailable";
    }
  return host;
}
export function inputValidity(raw, metrics, metadata, summary, cell, protocol, begin) {
  const v = validateCollection(raw, summary, cell, protocol),
    reasons = [...v.reasons];
  if (
    raw.clock?.sessionAnchor !== "fixture-begin-ack" ||
    raw.clock?.schedulePreparedBeforeBegin !== true ||
    !Number.isFinite(raw.clock?.uncertaintyBoundMs) ||
    raw.clock.uncertaintyBoundMs > protocol.validity.maxFixtureBeginRoundTripMs
  )
    reasons.push("Uncertain or unprepared common session origin");
  if (raw.fixtureCleanupFailure) reasons.push("Fixture process cleanup failed");
  if (metrics?.family !== cell.family || metadata?.family !== cell.family)
    reasons.push("Fixture family mismatch");
  for (const [key, value] of Object.entries(cell.fixture))
    if (metadata?.config?.[key] !== value)
      reasons.push("Fixture configuration mismatch: " + key);
  if (metadata?.smoke !== false)
    reasons.push("Smoke/unknown fixture cannot supply acceptance data");
  if (
    metrics?.validity?.recordingComplete !== true ||
    metrics?.validity?.requestLimitReached !== false ||
    metrics?.validity?.rootIdsValid !== true
  )
    reasons.push("Fixture recording, root identity or request budget invalid");
  if (
    !Number.isFinite(begin?.roundTripMs) ||
    begin.roundTripMs > protocol.validity.maxFixtureBeginRoundTripMs
  )
    reasons.push("Fixture begin handshake unavailable/too slow");
  if (protocol.id === "region-lab-controlled-fixtures-v4-bounded-transport") reasons.push(...validateTransportLifecycle(raw, cell, protocol).reasons);
  return { valid: reasons.length === 0, reasons };
}
export function physicalPhases(metrics, begin, raw, protocol, cell) {
  const types = [
      "primary-failure",
      "observed-failure",
      "switch-complete",
      "recovery",
      "observed-recovery",
      "failback-complete",
    ],
    kinds = [
      "physical-health",
      "health-probe",
      "dispatch-change",
      "physical-health",
      "health-probe",
      "dispatch-change",
    ],
    id = "physical-fixture-clock",
    events = [];
  if (
    !metrics ||
    !Array.isArray(metrics.events) ||
    !Array.isArray(metrics.completions) ||
    !Array.isArray(raw?.records) ||
    !begin ||
    !Number.isFinite(begin.beginSentMs) ||
    !Number.isFinite(begin.beginAckMs) ||
    !cell?.timing ||
    !protocol?.outage?.criteria
  )
    return null;
  const known = new Map(
    raw.records
      .filter(
        (r) =>
          r.status === "success" &&
          r.scheduledMs >= cell.timing.warmupMs &&
          r.scheduledMs < cell.timing.warmupMs + cell.timing.durationMs,
      )
      .map((r) => [String(r.id), r]),
  );
  const selected = types.map((type) =>
    metrics.events.filter((e) => e.type === type),
  );
  if (selected.some((xs) => xs.length !== 1)) return null;
  for (let i = 0; i < types.length; i++) {
    const event = selected[i][0];
    if (
      !Number.isFinite(event.atMs) ||
      (i && event.atMs < selected[i - 1][0].atMs)
    )
      return null;
    if (
      (i === 1 || i === 4) &&
      !metrics.events.some(
        (p) =>
          p.type === "health-observation" &&
          p.target === "primary" &&
          p.healthy === (i === 4) &&
          p.atMs <= event.atMs &&
          p.atMs >= selected[i - 1][0].atMs,
      )
    )
      return null;
    if (i === 2 || i === 5) {
      const route = i === 2 ? "fallback" : "primary",
        until = i === 2 ? selected[5][0].atMs : metrics.elapsedMs;
      if (
        !metrics.events.some(
          (d) =>
            d.type === "dispatch-selected" &&
            d.target === route &&
            d.route === route &&
            d.atMs >= event.atMs &&
            d.atMs < until &&
            known.has(String(d.rootId)) &&
            metrics.completions.some(
              (c) =>
                c.kind === "http" &&
                String(c.rootId) === String(d.rootId) &&
                c.status >= 200 &&
                c.status < 300 &&
                c.route === route &&
                c.completedMs >= d.atMs &&
                c.completedMs <= metrics.elapsedMs,
            ),
        )
      )
        return null;
    }
    events.push({
      name: protocol.outage.criteria[i],
      timeMs: event.atMs,
      clockId: id,
      evidence: kinds[i],
    });
  }
  return {
    events,
    clock: {
      id,
      beginSentMs: begin.beginSentMs,
      beginAckMs: begin.beginAckMs,
      fixtureAnchorMs: 0,
    },
  };
}
function predictedPhases(prediction, cell, protocol) {
  const phases = prediction.result.regional?.phases ?? [],
    route = (prediction.result.regional?.phases ?? []).find(
      (p) => p.phase === "switching" && p.route?.startsWith("us-east"),
    )?.route;
  const names = [
    "undetected_outage",
    "switching",
    "rerouted",
    "recovering",
    "recovery_detected",
    "recovered",
  ];
  const selected = names.map((name, i) =>
    phases.filter(
      (p) => p.phase === name && (i === 0 || i === 3 || p.route === route),
    ),
  );
  if (selected.some((a) => a.length !== 1)) return null;
  const id = "numerical-model-clock";
  return {
    events: selected.map((a, i) => ({
      name: protocol.outage.criteria[i],
      timeMs: a[0].atMs + cell.timing.warmupMs,
      clockId: id,
    })),
    clock: { id, beginSentMs: 0, beginAckMs: 0, fixtureAnchorMs: 0 },
  };
}
export function persist(dir, relative, value) {
  const file = path.join(dir, relative);
  writeExclusive(file, value);
  return { file: relative, sha256: sha256(fs.readFileSync(file)) };
}
export async function physicalCell(cell, protocol, postgres, onProgress, arrivalPlan = null) {
  const fixture = new FixtureProcess();
  let metadata, begin, raw, metrics, outcome;
  try {
    const options = { family: cell.family, ...cell.fixture, smoke: false };
    if (cell.family === "pool") options.postgres = postgres;
    metadata = (await fixture.start(options)).metadata;
    const collector = protocol.id === "region-lab-controlled-fixtures-v4-bounded-transport" ? collectV4 : collect;
    raw = await collector({
      url: fixture.started.url,
      ...(arrivalPlan ? {arrivalPlan, plannedCell: cell}: {}),
      rps: cell.rps,
      ...cell.timing,
      arrival: protocol.arrival,
      seed: cell.seed,
      maxOutstandingRequests: protocol.validity.maxOutstandingRequests,
      memoryEveryMs: protocol.validity.intervalMemorySampleMs,
      onProgress,
      beforeStart: async () => {
        begin = await fixture.begin();
        return begin;
      },
    });
    metrics = await fixture.metrics();
    const expected = arrivalOffsets({
      rps: cell.rps,
      durationMs: cell.timing.warmupMs + cell.timing.durationMs,
      arrival: protocol.arrival,
      seed: cell.seed,
    }).map((_, i) => i);
    const summary = summarizeRecords(raw.records, {
      ...cell.timing,
      expectedRootIds: expected,
      allServiceRootsCaptured: true,
    });
    outcome = {
      cell,
      metadata,
      begin,
      raw,
      metrics,
      summary,
      validity: inputValidity(
        raw,
        metrics,
        metadata,
        summary,
        cell,
        protocol,
        begin,
      ),
    };
    return outcome;
  } catch (error) {
    outcome = {
      cell,
      metadata: metadata ?? null,
      begin: begin ?? null,
      raw: raw ?? null,
      metrics: metrics ?? null,
      summary: null,
      validity: {
        valid: false,
        reasons: [error.code ?? error.message ?? "PHYSICAL_CELL_FAILED"],
      },
    };
    return outcome;
  } finally {
    try {
      await fixture.stop();
    } catch {
      if (raw) raw.fixtureCleanupFailure = true;
      if (outcome) {
        outcome.validity.valid = false;
        outcome.validity.reasons.push("Fixture process cleanup failed");
      }
    }
  }
}
export async function campaign(runId, version = 1) {
  const { protocol, approval, protocolSha256 } = loadProtocol(version);
  const initial = resources();
  // Owner's deferral wins before source freeze, directory creation, child spawn or DB start.
  const gate = executionGate(approval, initial, protocol);
  if (!gate.allowed)
    return {
      exitCode: 2,
      report: {
        status: "inconclusive",
        acceptance: false,
        measurementExecution: approval.measurementExecution,
        reasons: gate.reasons,
        measurementsStarted: false,
      },
    };
  const host = await hostState(),
    powered = executionGate(approval, host, protocol);
  if (!powered.allowed)
    return {
      exitCode: 2,
      report: {
        status: "inconclusive",
        acceptance: false,
        reasons: powered.reasons,
        measurementsStarted: false,
      },
    };
  const dir = runDirectory(runId);
  if (fs.existsSync(dir)) throw new Error("RUN_DIRECTORY_ALREADY_EXISTS");
  const sources = sourceManifest(),
    cells = registeredCases(protocol);
  fs.mkdirSync(dir, { recursive: true });
  const registration = {
    format: "stressforge-region-calibration-registration-v1",
    protocolSha256,
    approvedProtocol: protocol,
    approval,
    normalizedApproval: normalizedApproval(approval, sources, protocolSha256),
    sources,
    host,
    cells,
    createdAt: new Date().toISOString(),
  };
  persist(dir, "registration.json", registration);
  persist(dir, "source-manifest.json", sources);
  let pg;
  const profiles = [],
    artifacts = [],
    heldout = [],
    saturation = [];
  let fitBlocked = false;
  try {
    pg = await startOwnedPostgres(runId);
    for (const cell of cells) {
      verifySourceManifest(sources);
      const before = await hostState();
      const available = executionGate(approval, before, protocol);
      if (!available.allowed) {
        if (!fs.existsSync(path.join(dir, "fit-manifest.json")))
          fitBlocked = true;
        artifacts.push({
          cellId: cell.cellId,
          validity: { valid: false, reasons: available.reasons },
          notExecuted: true,
        });
        break;
      }
      if (cell.phase !== "fit" && fitBlocked) break;
      console.error(
        JSON.stringify({
          phase: cell.phase,
          cell: cell.cellId,
          state: "starting",
        }),
      );
      let prediction = null,
        predictionError = null;
      if (cell.phase !== "fit")
        try {
          prediction = predict(cell, profiles, protocol);
        } catch (error) {
          predictionError = error.message;
        }
      if (predictionError) {
        artifacts.push({
          cellId: cell.cellId,
          validity: { valid: false, reasons: [predictionError] },
          notExecuted: true,
        });
        continue;
      }
      const physical = await physicalCell(cell, protocol, pg.config, (p) =>
        console.error(JSON.stringify({ cell: cell.cellId, ...p })),
      );
      const artifact = persist(dir, "raw/" + cell.cellId + ".json", physical);
      artifacts.push({
        cellId: cell.cellId,
        ...artifact,
        validity: physical.validity,
      });
      if (cell.phase === "fit") {
        if (!physical.validity.valid) {
          fitBlocked = true;
          continue;
        }
        try {
          profiles.push(
            fitCell(physical.raw, physical.metrics, cell, protocol),
          );
        } catch (error) {
          fitBlocked = true;
          artifacts.at(-1).fitError = error.message;
        }
        if (cell === cells.filter((c) => c.phase === "fit").at(-1)) {
          if (!fitBlocked) {
            for (const row of protocol.familyCases)
              buildModelInput(
                cells.find(
                  (c) => c.phase === "heldout" && c.family === row.family,
                ),
                profiles,
                protocol,
              );
            persist(dir, "fit-manifest.json", {
              profiles,
              sha256: hashCanonical(profiles),
              inputs: artifacts.filter((a) => a.cellId.includes("fit")),
            });
          }
        }
      } else {
        const predArtifact = persist(
          dir,
          "predictions/" + cell.cellId + ".json",
          prediction,
        );
        artifacts.at(-1).prediction = predArtifact;
        if (cell.phase === "saturation")
          saturation.push({
            cell,
            measured: {
              offeredRps: cell.rps,
              errorRatio: physical.summary?.errorRatio,
              valid: physical.validity.valid,
            },
            predicted: {
              offeredRps: cell.rps,
              errorRatio: prediction.summary.errorRatio,
              valid: true,
            },
          });
        else {
          const measured = physical.summary,
            predicted = prediction.summary;
          if (cell.family === "failover" && measured) {
            measured.phaseEvidence = physicalPhases(
              physical.metrics,
              physical.begin,
              physical.raw,
              protocol,
              cell,
            );
            predicted.phaseEvidence = predictedPhases(
              prediction,
              cell,
              protocol,
            );
          }
          heldout.push({
            caseId: cell.id,
            repetition: cell.seed,
            protocolHash: protocolSha256,
            sourceManifestHash: hashCanonical(sourceMap(sources)),
            frozenFitHash: hashCanonical(profiles),
            validity: physical.validity,
            measured,
            predicted,
          });
        }
      }
    }
  } catch (error) {
    if (!fs.existsSync(path.join(dir, "fit-manifest.json"))) fitBlocked = true;
    artifacts.push({
      fatalStageError: error.code ?? error.message,
      cleanup: error.cleanup ?? null,
    });
  } finally {
    if (pg) await pg.stop();
  }
  persist(dir, "measurements.json", {
    artifacts,
    profiles,
    fitBlocked,
    heldout,
    saturation,
  });
  const report = analyzeRun(runId, version);
  persist(dir, "report.json", report);
  return {
    exitCode: report.status === "pass" ? 0 : report.status === "fail" ? 1 : 2,
    report,
  };
}
export function analyzeRun(runId, version = 1) {
  const dir = runDirectory(runId),
    reg = read(path.join(dir, "registration.json")),
    saved = read(path.join(dir, "measurements.json"));
  const { protocol, approval, protocolSha256 } = loadProtocol(version);
  verifySourceManifest(reg.sources);
  if (
    reg.protocolSha256 !== protocolSha256 ||
    hashCanonical(reg.approval) !== hashCanonical(approval)
  )
    throw new Error("REGISTRATION_APPROVAL_CHANGED");
  const registered = registeredCases(protocol),
    byId = new Map(registered.map((c) => [c.cellId, c]));
  const seen = new Set(),
    physical = new Map(),
    predictions = new Map();
  for (const a of saved.artifacts) {
    if (a.fatalStageError) continue;
    const c = byId.get(a.cellId);
    if (!c || seen.has(a.cellId))
      throw new Error("UNREGISTERED_OR_DUPLICATE_ARTIFACT");
    seen.add(a.cellId);
    if (a.file) {
      if (
        a.file !== "raw/" + a.cellId + ".json" ||
        sha256(fs.readFileSync(path.join(dir, a.file))) !== a.sha256
      )
        throw new Error("RAW_ARTIFACT_HASH_MISMATCH");
      physical.set(a.cellId, read(path.join(dir, a.file)));
    }
    if (a.prediction) {
      if (
        a.prediction.file !== "predictions/" + a.cellId + ".json" ||
        sha256(fs.readFileSync(path.join(dir, a.prediction.file))) !==
          a.prediction.sha256
      )
        throw new Error("PREDICTION_ARTIFACT_HASH_MISMATCH");
      predictions.set(a.cellId, read(path.join(dir, a.prediction.file)));
    }
  }
  if (!fs.existsSync(path.join(dir, "fit-manifest.json")))
    return {
      status: "inconclusive",
      acceptance: false,
      reason:
        "A required fitting/resource/execution/mapping gate did not complete; dependent heldout results are not accepted",
      artifacts: saved.artifacts,
      productionCalibrated: false,
    };
  const profiles = [];
  for (const cell of registered.filter((c) => c.phase === "fit")) {
    const observation = physical.get(cell.cellId);
    if (!observation?.raw || !observation.metrics)
      throw new Error("REQUIRED_FIT_ARTIFACT_MISSING");
    const summary = summarizePhysical(observation, cell, protocol);
    if (!summary.validity.valid)
      return {
        status: "inconclusive",
        acceptance: false,
        reason: "Required fitting trace is operationally invalid",
        cell: cell.cellId,
        productionCalibrated: false,
      };
    profiles.push(
      fitCell(observation.raw, observation.metrics, cell, protocol),
    );
  }
  const fit = read(path.join(dir, "fit-manifest.json"));
  if (
    fit.sha256 !== hashCanonical(profiles) ||
    hashCanonical(fit.profiles) !== fit.sha256
  )
    throw new Error("FROZEN_FIT_CHANGED");
  const evaluated = new Map();
  for (const cell of registered.filter((c) => c.phase !== "fit")) {
    const observation = physical.get(cell.cellId),
      prediction = predictions.get(cell.cellId);
    if (!observation?.raw || !observation.metrics || !prediction) continue;
    let measured;
    try {
      measured = summarizePhysical(observation, cell, protocol);
    } catch (error) {
      measured = {
        summary: null,
        validity: {
          valid: false,
          reasons: ["Malformed physical trace: " + error.message],
        },
      };
    }
    const input = buildModelInput(cell, profiles, protocol);
    if (
      prediction.kind !== "numerical-prediction-not-measurement" ||
      (version === 2 &&
        (prediction.calibrationMethodVersion !== 2 ||
          prediction.result?.engineVersion !==
            "region-lab-calibration-empirical-v2")) ||
      prediction.inputSha256 !== contentHash(input) ||
      contentHash(prediction.input) !== prediction.inputSha256
    )
      throw new Error("SAVED_PREDICTION_INPUT_MISMATCH");
    // Reconstruct statistical views from the saved numerical records, never rerun a saved result.
    const expected = Array.from(
      { length: prediction.result.summary.offeredRequests },
      (_, i) => i,
    );
    const predicted = summarizeRecords(prediction.records, {
      ...cell.timing,
      expectedRootIds: expected,
      allServiceRootsCaptured: false,
    });
    if (
      predicted.offered !== prediction.result.summary.offeredRequests ||
      predicted.successful !== prediction.result.summary.successfulRequests ||
      predicted.failed !== prediction.result.summary.failedRequests
    )
      throw new Error("SAVED_PREDICTION_ACCOUNTING_MISMATCH");
    evaluated.set(cell.cellId, {
      cell,
      observation,
      measured: measured.summary,
      predicted,
      validity: measured.validity,
      prediction,
    });
  }
  const heldout = [];
  for (const cell of registered.filter((c) => c.phase === "heldout")) {
    const value = evaluated.get(cell.cellId);
    if (!value) continue;
    const { measured, predicted } = value;
    if (cell.family === "failover" && measured) {
      measured.phaseEvidence = physicalPhases(
        value.observation.metrics,
        value.observation.begin,
        value.observation.raw,
        protocol,
        cell,
      );
      predicted.phaseEvidence = predictedPhases(
        value.prediction,
        cell,
        protocol,
      );
    }
    if (protocol.saturation.families.includes(cell.family)) {
      const rungs = registered
        .filter(
          (r) =>
            r.phase === "saturation" &&
            r.family === cell.family &&
            r.seed === cell.seed,
        )
        .map((r) => evaluated.get(r.cellId));
      if (measured)
        measured.saturationRungs = rungs.map((r) =>
          r
            ? {
                offeredRps: r.cell.rps,
                errorRatio: r.measured?.errorRatio ?? null,
                valid: r.validity.valid,
              }
            : { offeredRps: 0, errorRatio: null, valid: false },
        );
      predicted.saturationRungs = rungs.map((r) =>
        r
          ? {
              offeredRps: r.cell.rps,
              errorRatio: r.predicted.errorRatio,
              valid: true,
            }
          : { offeredRps: 0, errorRatio: null, valid: false },
      );
    }
    heldout.push({
      caseId: cell.id,
      repetition: cell.seed,
      protocolHash: protocolSha256,
      sourceManifestHash: hashCanonical(sourceMap(reg.sources)),
      frozenFitHash: fit.sha256,
      validity: value.validity,
      measured,
      predicted,
    });
  }
  const partition = protocolPartition(protocol),
    source = sourceMap(reg.sources),
    manifest = {
      protocolHash: protocolSha256,
      sourceManifest: source,
      ...partition,
      frozenFitHash: fit.sha256,
    };
  delete manifest.repetitions;
  const result = evaluateHeldout({
    protocol,
    protocolText: fs.readFileSync(
      path.join(workspace, protocolFiles(version).protocol),
      "utf8",
    ),
    approval: reg.normalizedApproval,
    manifest,
    currentSourceManifest: sourceMap(sourceManifest()),
    cells: heldout,
    evidenceKind: "measurement",
  });
  return {
    ...result,
    protocolSha256,
    productionCalibrated: false,
    scope: "Local controlled fixtures only; no registry promotion",
    artifacts: saved.artifacts,
    limitations: [
      "HTTP/IPC/controller ordering and independent physical/model routing streams differences remain explicit model approximations",
      "A root SLO pass does not certify detached job health",
      "No geographic, packet-level bandwidth or real commercial-provider accuracy claim",
    ],
  };
}
export function summarizePhysical(observation, cell, protocol) {
  const expected = arrivalOffsets({
    rps: cell.rps,
    durationMs: cell.timing.warmupMs + cell.timing.durationMs,
    arrival: protocol.arrival,
    seed: cell.seed,
  }).map((_, i) => i);
  const summary = summarizeRecords(observation.raw.records, {
    ...cell.timing,
    expectedRootIds: expected,
    allServiceRootsCaptured: true,
  });
  return {
    summary,
    validity: inputValidity(
      observation.raw,
      observation.metrics,
      observation.metadata,
      summary,
      cell,
      protocol,
      observation.begin,
    ),
  };
}
export async function main(args = process.argv.slice(2)) {
  args = [...args];
  const version = args[0] === "v4" ? (args.shift(), 4) : args[0] === "v3" ? (args.shift(), 3) : args[0] === "v2" ? (args.shift(), 2) : 1;
  if (version === 4) { const {mainV4} = await import("./lib/v4-campaign.mjs"); return mainV4(args); }
  if (version === 3) { const {mainV3} = await import("./lib/v3-campaign.mjs"); return mainV3(args); }
  const command = args[0] ?? "status";
  const { protocol, approval, protocolSha256 } = loadProtocol(version);
  if (command === "status" || command === "preflight") {
    const host = command === "preflight" ? await hostState() : resources();
    const gate = executionGate(approval, host, protocol);
    return {
      exitCode: 0,
      report: {
        stage: 8,
        protocolApproved: true,
        protocolSha256,
        measurementExecution: approval.measurementExecution,
        registeredCellCount: registeredCases(protocol).length,
        host,
        executionGate: gate,
        acceptance:
          approval.measurementExecution !== "explicitly_authorized"
            ? "not run; measurements explicitly deferred"
            : gate.allowed
              ? "not run; ready for separately started campaign"
              : "not run; execution prerequisites unmet",
        productionCalibrated: false,
      },
    };
  }
  if (command === "plan")
    return {
      exitCode: 0,
      report: { protocolSha256, cells: registeredCases(protocol) },
    };
  if (command === "check")
    return {
      exitCode: 0,
      report: {
        protocolSha256,
        sources: sourceManifest(),
        registeredCases: registeredCases(protocol).length,
        acceptance: "not run",
      },
    };
  if (command === "campaign") {
    if (args.length !== 2)
      throw new Error("Usage: campaign <fresh-lowercase-run-id>");
    return campaign(args[1], version);
  }
  if (command === "analyze") {
    if (args.length !== 2)
      throw new Error("Usage: analyze <registered-run-id>");
    const report = analyzeRun(args[1], version);
    return {
      exitCode: report.status === "pass" ? 0 : report.status === "fail" ? 1 : 2,
      report,
    };
  }
  throw new Error(
    "Supported commands: status, preflight, plan, check, campaign <id>, analyze <id>",
  );
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  main()
    .then(({ exitCode, report }) => {
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = exitCode;
    })
    .catch((error) => {
      console.error(
        JSON.stringify({
          status: "inconclusive",
          acceptance: false,
          error: error.code ?? error.message,
        }),
      );
      process.exitCode = 2;
    });
}

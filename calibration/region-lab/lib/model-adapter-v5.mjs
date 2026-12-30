/** Additive V5 model adapter: fits occupied worker-slot demand & PG-CPU1 leaseUpper demand with zero double counting. */
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { repository, contentHash, validateCollection } from "./protocol.mjs";
import { buildModelInput, validateFittingPaths } from "./model-adapter.mjs";
import { EMPIRICAL_METHOD_V2, fitEmpiricalProcessing } from "./empirical-fit.mjs";
import { summarizeRecords } from "./analysis.mjs";
import { validateTransportLifecycle } from "./collector-v4.mjs";
import {
  isV5, validateV5Protocol, initialFitCellsV5, stageIdsV5, v4TransportView,
  createArrivalPlan, validateArrivalPlan, fitExtraChannelsV5, validateV5Profiles,
} from "./v5-method.mjs";

const PROFILE_FORMAT = "stressforge-region-fitted-profile-v1";
const check = (ok, code) => { if (!ok) throw new Error("V5_ADAPTER_" + code); };
const asV2 = (protocol) => ({ ...protocol, id: EMPIRICAL_METHOD_V2 });

function validateWorkerOccupancyAndPgSpans(metrics, cell, eligible) {
  const bySlot = new Map();
  let occupiedCount = 0;
  let pgLeaseCount = 0;

  for (const span of metrics.stageRecords ?? []) {
    if (!eligible.has(span.rootId)) continue;
    if (cell.family === "pool" && span.nodeId === "db") {
      check(span.kind === "pg-cpu1-lease", "PG_CPU1_KIND_REQUIRED");
      check(span.checksum === cell.fixture.pgCpu1ExpectedChecksum && span.checksumValid === true, "PG_CPU1_CHECKSUM_INVALID");
      check(
        Number.isFinite(span.queryElapsedMs) && span.queryElapsedMs >= 0 &&
        Number.isFinite(span.leaseLowerMs) && span.leaseLowerMs >= span.queryElapsedMs - 1e-6 &&
        Number.isFinite(span.leaseUpperMs) && span.leaseUpperMs >= span.leaseLowerMs - 1e-6 &&
        Math.abs(span.processingMs - span.leaseUpperMs) <= 1e-6 &&
        Number.isFinite(span.queueWaitMs) && span.queueWaitMs >= 0 &&
        Number.isInteger(span.clientIndex) && span.clientIndex >= 0 && span.clientIndex < cell.fixture.slots,
        "PG_CPU1_LEASE_BOUNDS"
      );
      const slotKey = `pg-client-${span.clientIndex}`;
      (bySlot.get(slotKey) ?? bySlot.set(slotKey, []).get(slotKey)).push({ start: span.acquireEndMs, end: span.releaseEndMs });
      pgLeaseCount++;
    } else if (cell.family !== "pool" && span.kind === "worker-occupied") {
      check(
        typeof span.slotId === "string" && span.slotId.length > 0 &&
        Number.isFinite(span.enqueuedMs) && Number.isFinite(span.reservedMs) &&
        Number.isFinite(span.completionReceivedMs) && Number.isFinite(span.slotReleasedMs) &&
        span.reservedMs >= span.enqueuedMs - 1e-6 &&
        span.completionReceivedMs >= span.reservedMs - 1e-6 &&
        span.slotReleasedMs >= span.completionReceivedMs - 1e-6 &&
        Number.isFinite(span.workerProcessingMs) && span.workerProcessingMs >= 0 &&
        Number.isFinite(span.processingMs) && Math.abs(span.processingMs - (span.slotReleasedMs - span.reservedMs)) <= 1e-6 &&
        span.processingMs >= span.workerProcessingMs - 0.5 && span.processingMs <= 60000,
        "WORKER_OCCUPIED_SPAN_BOUNDS"
      );
      (bySlot.get(span.slotId) ?? bySlot.set(span.slotId, []).get(span.slotId)).push({ start: span.reservedMs, end: span.slotReleasedMs });
      occupiedCount++;
    } else if (cell.family !== "pool" && span.kind === "worker-cpu") {
      // V5 forbids falling back to un-occupied worker-cpu spans!
      check(false, "LEGACY_UNOCCUPIED_WORKER_CPU_FORBIDDEN");
    }
  }

  check(cell.family === "pool" ? pgLeaseCount >= 200 : occupiedCount >= 200, "INSUFFICIENT_OCCUPIED_SPANS");

  // Enforce strict half-open non-overlap on every individual worker slot / PG client connection
  for (const intervals of bySlot.values()) {
    const sorted = intervals.filter((x) => x.end > x.start).sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      check(sorted[i].start >= sorted[i - 1].end - 1e-6, "SLOT_OVERLAP_DETECTED");
    }
  }
  return { occupiedCount, pgLeaseCount };
}

export function fitCellV5(raw, metrics, cell, protocol) {
  validateV5Protocol(protocol);
  const registered = initialFitCellsV5(protocol).find((c) => c.cellId === cell.cellId);
  check(registered && contentHash(registered) === contentHash(cell) && cell.phase === "fit" && raw?.kind === "physical-http-measurement-v1", "REGISTERED_FIT_ONLY");

  const lifecycle = validateTransportLifecycle(raw, cell, v4TransportView(protocol));
  check(lifecycle?.valid === true, "TRANSPORT_LIFECYCLE_REQUIRED");

  const plan = createArrivalPlan(cell);
  check(raw.arrivalPlanSha256 === plan.sha256, "RAW_PLAN_HASH_LINEAGE");

  check(
    metrics?.family === cell.family &&
    metrics?.validity?.rootIdsValid === true &&
    metrics.validity.recordingComplete === true &&
    metrics.validity.requestLimitReached === false,
    "FIXTURE_TRACE_VALIDITY"
  );

  const summary = summarizeRecords(raw.records, {
    ...cell.timing,
    expectedRootIds: plan.roots.map((r) => r.id),
    allServiceRootsCaptured: true,
  });
  check(
    raw.clock?.sessionAnchor === "fixture-begin-ack" &&
    raw.clock?.schedulePreparedBeforeBegin === true &&
    Number.isFinite(raw.clock?.uncertaintyBoundMs) &&
    raw.clock.uncertaintyBoundMs <= protocol.validity.maxFixtureBeginRoundTripMs,
    "FITTING_CLOCK_ANCHOR"
  );
  const validity = validateCollection(raw, summary, cell, protocol);
  check(validity.valid === true, "INVALID_FITTING_COLLECTION:" + validity.reasons.join(";"));

  validateFittingPaths(raw, metrics, cell);

  const eligible = new Set(
    raw.records
      .filter((r) => r.scheduledMs >= cell.timing.warmupMs && r.scheduledMs < cell.timing.warmupMs + cell.timing.durationMs && r.sentMs !== null)
      .map((r) => r.id)
  );

  validateWorkerOccupancyAndPgSpans(metrics, cell, eligible);

  const fallback = cell.id === "failover-fallback-fit";
  const expectedStageIds = stageIdsV5(cell.family, fallback);
  const byStage = Object.fromEntries(expectedStageIds.map((id) => [id, []]));
  for (const span of metrics.stageRecords ?? []) {
    if (!eligible.has(span.rootId) || span.processingMs === null) continue;
    if (!Object.hasOwn(byStage, span.nodeId)) continue;
    byStage[span.nodeId].push(span.processingMs);
  }
  const stages = {};
  for (const id of expectedStageIds) {
    stages[id] = fitEmpiricalProcessing(byStage[id]);
  }

  const channels = fitExtraChannelsV5(raw, metrics, cell, protocol);

  const profile = {
    format: PROFILE_FORMAT,
    methodVersion: 5,
    sourceKind: "controlled-physical-fixture",
    occupancyMode: cell.family === "pool" ? "pg-cpu1-lease-upper" : "worker-occupied-slot",
    caseId: cell.id,
    family: cell.family,
    seed: cell.seed,
    rps: cell.rps,
    rawSha256: contentHash(raw),
    metricsSha256: contentHash(metrics),
    stages,
    channels,
    limitations: [
      "M4 V5 controlled physical fixture fitting: full occupied worker-slot span (CPU families) and conservative PG-CPU1 leaseUpper (pool family)",
      "Nested client observation residual E = R - H counted once at client return without holding server slots or double counting occupied IPC overhead",
      "Independent marginal resampling does not claim production hardware or cross-request correlation fidelity",
    ],
  };

  validateV5Profiles([profile]);
  return profile;
}

function envelopeBudget(envelope) {
  let samples = 0;
  for (const node of envelope.input.nodes) {
    for (const d of Object.values(node.properties ?? {})) {
      if (d?.kind === "empirical") samples += d.samplesMs.length;
    }
  }
  for (const channels of Object.values(envelope.clientChannels)) {
    for (const d of Object.values(channels)) samples += d.samplesMs.length;
  }
  check(samples <= 250000, "EXPANDED_SAMPLE_BUDGET");
  check(Buffer.byteLength(JSON.stringify(envelope)) <= 6 * 1024 * 1024, "ENVELOPE_BYTE_BUDGET");
}

export function buildMeasuredInputV5(cell, fits, protocol, arrivalPlan) {
  validateV5Protocol(protocol);
  validateV5Profiles(fits);
  check(cell.phase !== "pilot", "PILOT_IS_OPERATIONAL_ONLY");
  const plan = validateArrivalPlan(arrivalPlan, cell);
  const converted = fits.map((p) => ({ ...p, methodVersion: 2, format: PROFILE_FORMAT }));
  const input = buildModelInput(cell, converted, asV2(protocol));
  const channelsFor = (caseId) => {
    const matching = fits.filter((p) => p.family === cell.family && p.caseId === caseId);
    check(matching.length === 1, "CHANNEL_FIT_IDENTITY");
    const channels = matching[0].channels;
    return {
      observationDelay: structuredClone(channels.observation.demand),
      ...(cell.family === "failover" ? {
        proxyRequestDelay: structuredClone(channels.proxyRequest.demand),
        proxyResponseDelay: structuredClone(channels.proxyResponse.demand),
      } : {}),
    };
  };
  const clientChannels = cell.family === "failover"
    ? { primary: channelsFor("failover-fit"), fallback: channelsFor("failover-fallback-fit") }
    : { controller: channelsFor(`${cell.family}-fit`) };
  if (cell.family === "failover") {
    for (const link of input.network) {
      link.oneWayDelay = { kind: "constant", valueMs: 0 };
      link.provenance = "Controlled local links; fitted directional application-proxy channels count delay once";
    }
  }
  const envelope = {
    format: "stressforge-region-measured-calibration-v3",
    input,
    arrivalPlan: plan,
    clientChannels,
    protocolSemanticSha256: contentHash(protocol),
    frozenFitSha256: contentHash(fits),
  };
  envelopeBudget(envelope);
  return envelope;
}

export function predictV5(cell, fits, protocol, arrivalPlan) {
  const envelope = buildMeasuredInputV5(cell, fits, protocol, arrivalPlan);
  const backend = path.join(repository, "nest-boilerplate/nest-boilerplate");
  const require = createRequire(path.join(backend, "package.json"));
  const { simulateRegionalMeasured } = require(path.join(backend, "dist/modules/region-lab/engine/regional-engine.js"));
  check(typeof simulateRegionalMeasured === "function", "REBUILD_MEASURED_ENGINE_REQUIRED");

  const end = cell.timing.warmupMs + cell.timing.durationMs;
  const expected = envelope.arrivalPlan.roots.filter((r) => r.scheduledMs >= cell.timing.warmupMs && r.scheduledMs < end);
  const expectedById = new Map(expected.map((r) => [r.id, r]));
  const recordsById = new Map();

  const result = simulateRegionalMeasured(envelope, {
    onRootEvent: (event) => {
      check(Number.isSafeInteger(event.rootId) && expectedById.has(event.rootId), "EVENT_ROOT_IDENTITY");
      if (event.kind === "offered") {
        check(!recordsById.has(event.rootId), "DUPLICATE_OFFERED_ROOT");
        const planned = expectedById.get(event.rootId);
        recordsById.set(event.rootId, { id: planned.id, scheduledMs: planned.scheduledMs, sentMs: planned.scheduledMs, completedMs: null, status: "unresolved" });
      } else if (event.kind === "outcome") {
        const record = recordsById.get(event.rootId);
        check(record && record.status === "unresolved", "OUTCOME_IDENTITY_OR_DUPLICATE");
        check(Number.isFinite(event.latencyMs) && event.latencyMs >= 0 && (event.error === undefined || event.error === null || typeof event.error === "string"), "OUTCOME_DOMAIN");
        record.completedMs = record.scheduledMs + event.latencyMs;
        record.status = event.error
          ? event.error === "DEADLINE" ? "timeout"
            : ["RATE_LIMITED", "QUEUE_FULL", "UNAVAILABLE"].includes(event.error) ? "rejected" : "error"
          : "success";
      } else {
        check(event.kind === "attempt" && recordsById.has(event.rootId), "EVENT_KIND_OR_ORDER");
      }
    },
  });

  check(result?.engineVersion === "region-lab-calibration-measured-v3", "ENGINE_VERSION");
  check(
    result.calibrationProvenance?.arrivalPlanSha256 === envelope.arrivalPlan.sha256 &&
    result.calibrationProvenance?.protocolSemanticSha256 === envelope.protocolSemanticSha256 &&
    result.calibrationProvenance?.frozenFitSha256 === envelope.frozenFitSha256,
    "RESULT_PROVENANCE"
  );
  check(result.inputHash === createHash("sha256").update(JSON.stringify(envelope)).digest("hex"), "RESULT_INPUT_HASH");
  check(recordsById.size === expected.length && result.summary?.offeredRequests === expected.length, "CAPTURE_COUNT");

  const records = expected.map((r) => recordsById.get(r.id));
  const summary = summarizeRecords(records, { ...cell.timing, expectedRootIds: expected.map((r) => r.id), allServiceRootsCaptured: false });
  return {
    input: envelope,
    inputSha256: contentHash(envelope),
    summary,
    result,
    records,
    kind: "numerical-prediction-not-measurement",
    calibrationMethodVersion: 5,
    mappingLimitations: [
      "M4 V5 occupied worker-slot demand (CPU families) and conservative PG-CPU1 leaseUpper demand (pool family)",
      "Nested client observation residual applied once at client return; forward admission jitter not modeled",
      "Independent marginal resampling does not preserve cross-request or temporal correlations",
    ],
  };
}

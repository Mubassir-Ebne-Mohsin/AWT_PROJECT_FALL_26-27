import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { repository, contentHash } from "./protocol.mjs";
import { fitCell, buildModelInput } from "./model-adapter.mjs";
import { EMPIRICAL_METHOD_V2 } from "./empirical-fit.mjs";
import { summarizeRecords } from "./analysis.mjs";
import { isV3, initialFitCells, createArrivalPlan, validateArrivalPlan, fitExtraChannels, validateV3Profiles } from "./v3-method.mjs";

const PROFILE_FORMAT = "stressforge-region-fitted-profile-v1";
const check = (ok, code) => { if (!ok) throw new Error("V3_ADAPTER_" + code); };
const asV2 = (protocol) => ({ ...protocol, id: EMPIRICAL_METHOD_V2 });
function validateProfiles(fits, protocol) {
  check(isV3(protocol), "PROTOCOL_REQUIRED");
  check(Array.isArray(fits) && fits.every((p) => p?.format === PROFILE_FORMAT), "PROFILE_FORMAT");
  // The profile format is stable; methodVersion distinguishes the private fitting method.
  validateV3Profiles(fits.map((p) => ({ ...p, format: "stressforge-region-fitted-profile-v1" })));
  const registered = initialFitCells(protocol);
  for (const p of fits) check(registered.some((c) => c.id === p.caseId && c.family === p.family && c.seed === p.seed && c.rps === p.rps), "PROFILE_REGISTRATION");
}
export function fitCellV3(raw, metrics, cell, protocol) {
  check(isV3(protocol), "PROTOCOL_REQUIRED");
  check(raw?.arrivalPlanSha256 === createArrivalPlan(cell).sha256, "RAW_PLAN_HASH_LINEAGE");
  const base = fitCell(raw, metrics, cell, asV2(protocol));
  const channels = fitExtraChannels(raw, metrics, cell, protocol);
  const profile = { ...base, format: PROFILE_FORMAT, methodVersion: 3, channels,
    limitations: [
      "Fresh controlled fitting-only empirical processing and nested client observation complement; not production calibration",
      "Observation complement is applied once at return without holding server slots; forward jitter is not reproduced",
      "Directional proxy channels are actual application timer spans; independent sampling does not preserve correlations",
    ] };
  validateProfiles([profile], protocol);
  return profile;
}
function envelopeBudget(envelope) {
  let samples = 0;
  for (const node of envelope.input.nodes) for (const d of Object.values(node.properties ?? {}))
    if (d?.kind === "empirical") samples += d.samplesMs.length;
  for (const channels of Object.values(envelope.clientChannels)) for (const d of Object.values(channels))
    samples += d.samplesMs.length;
  check(samples <= 250000, "EXPANDED_SAMPLE_BUDGET");
  check(Buffer.byteLength(JSON.stringify(envelope)) <= 6 * 1024 * 1024, "ENVELOPE_BYTE_BUDGET");
}
export function buildMeasuredInput(cell, fits, protocol, arrivalPlan) {
  validateProfiles(fits, protocol);
  check(cell.phase !== "pilot", "PILOT_IS_OPERATIONAL_ONLY");
  const plan = validateArrivalPlan(arrivalPlan, cell);
  const converted = fits.map((p) => ({ ...p, methodVersion: 2, format: "stressforge-region-fitted-profile-v1" }));
  // Reuse the established graph mapping; v3 wraps its independently versioned engine entry.
  const input = buildModelInput(cell, converted, asV2(protocol));
  const channelsFor = (caseId) => {
    const matching = fits.filter((p) => p.family === cell.family && p.caseId === caseId);
    check(matching.length === 1, "CHANNEL_FIT_IDENTITY");
    const channels = matching[0].channels;
    return { observationDelay: structuredClone(channels.observation.demand),
      ...(cell.family === "failover" ? {
        proxyRequestDelay: structuredClone(channels.proxyRequest.demand),
        proxyResponseDelay: structuredClone(channels.proxyResponse.demand),
      } : {}) };
  };
  const clientChannels = cell.family === "failover"
    ? { primary: channelsFor("failover-fit"), fallback: channelsFor("failover-fallback-fit") }
    : { controller: channelsFor(`${cell.family}-fit`) };
  if (cell.family === "failover") for (const link of input.network) {
    link.oneWayDelay = { kind: "constant", valueMs: 0 };
    link.provenance = "Controlled local links; fitted directional application-proxy channels count delay once";
  }
  const envelope = { format: "stressforge-region-measured-calibration-v3", input, arrivalPlan: plan, clientChannels,
    protocolSemanticSha256: contentHash(protocol), frozenFitSha256: contentHash(fits) };
  envelopeBudget(envelope);
  return envelope;
}
export function predictV3(cell, fits, protocol, arrivalPlan) {
  return predictMeasuredEnvelope(cell, buildMeasuredInput(cell, fits, protocol, arrivalPlan), 3);
}
export function predictMeasuredEnvelope(cell, envelope, methodVersion = 3) {
  check(methodVersion === 3 || methodVersion === 4, "METHOD_VERSION");
  const backend = path.join(repository, "nest-boilerplate/nest-boilerplate");
  const require = createRequire(path.join(backend, "package.json"));
  const { simulateRegionalMeasured } = require(path.join(backend, "dist/modules/region-lab/engine/regional-engine.js"));
  check(typeof simulateRegionalMeasured === "function", "REBUILD_MEASURED_ENGINE_REQUIRED");
  const end = cell.timing.warmupMs + cell.timing.durationMs;
  const expected = envelope.arrivalPlan.roots.filter((r) => r.scheduledMs >= cell.timing.warmupMs && r.scheduledMs < end);
  const expectedById = new Map(expected.map((r) => [r.id, r]));
  const recordsById = new Map();
  const result = simulateRegionalMeasured(envelope, { onRootEvent: (event) => {
    check(Number.isSafeInteger(event.rootId) && expectedById.has(event.rootId), "EVENT_ROOT_IDENTITY");
    if (event.kind === "offered") {
      check(!recordsById.has(event.rootId), "DUPLICATE_OFFERED_ROOT");
      const planned = expectedById.get(event.rootId);
      recordsById.set(event.rootId, { id: planned.id, scheduledMs: planned.scheduledMs,
        sentMs: planned.scheduledMs, completedMs: null, status: "unresolved" });
    } else if (event.kind === "outcome") {
      const record = recordsById.get(event.rootId);
      check(record && record.status === "unresolved", "OUTCOME_IDENTITY_OR_DUPLICATE");
      check(Number.isFinite(event.latencyMs) && event.latencyMs >= 0 &&
        (event.error === undefined || event.error === null || typeof event.error === "string"), "OUTCOME_DOMAIN");
      record.completedMs = record.scheduledMs + event.latencyMs;
      record.status = event.error ? event.error === "DEADLINE" ? "timeout"
        : ["RATE_LIMITED", "QUEUE_FULL", "UNAVAILABLE"].includes(event.error) ? "rejected" : "error" : "success";
    } else {
      check(event.kind === "attempt" && recordsById.has(event.rootId), "EVENT_KIND_OR_ORDER");
    }
  } });
  check(result?.engineVersion === "region-lab-calibration-measured-v3", "ENGINE_VERSION");
  check(result.calibrationProvenance?.arrivalPlanSha256 === envelope.arrivalPlan.sha256 &&
    result.calibrationProvenance?.protocolSemanticSha256 === envelope.protocolSemanticSha256 &&
    result.calibrationProvenance?.frozenFitSha256 === envelope.frozenFitSha256, "RESULT_PROVENANCE");
  check(result.inputHash === createHash("sha256").update(JSON.stringify(envelope)).digest("hex"), "RESULT_INPUT_HASH");
  check(recordsById.size === expected.length && result.summary?.offeredRequests === expected.length, "CAPTURE_COUNT");
  const records = expected.map((r) => recordsById.get(r.id));
  const summary = summarizeRecords(records, { ...cell.timing, expectedRootIds: expected.map((r) => r.id), allServiceRootsCaptured: false });
  return { input: envelope, inputSha256: contentHash(envelope), summary, result, records,
    kind: "numerical-prediction-not-measurement", calibrationMethodVersion: methodVersion,
    mappingLimitations: [
      "Fresh fitting-only observation complement is sampled once at return; forward-leg admission jitter is not reproduced",
      "Proxy channels represent application timers, not geographic or packet-level propagation",
      "Independent stage/channel resampling does not preserve temporal or cross-stage correlations",
      "Queue ACK and shared failover controller ordering retain the existing controlled graph mapping approximations",
    ] };
}



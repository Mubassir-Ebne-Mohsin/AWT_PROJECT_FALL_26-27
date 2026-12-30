/** Additive V6 calibration method: builds on V5 (39/42 heldout, 14/18 saturation, 6/6 outage)
 *  with warm dual-backend PG-CPU1 pool-fit (45 rps, 30s warmup + 30s fit), 0.65 C pool-heldout-2,
 *  0.65 C 60s cache-heldout-2, uniform 0.04-step saturation ladder [0.76..1.20], and fresh V6 seeds.
 *  Zero changes to FROZEN_RULES tolerances, sample floors, or resource gates. */
import { createArrivalPlan, validateArrivalPlan } from "./v3-method.mjs";
import { fitEmpiricalProcessing, validateEmpiricalProfiles } from "./empirical-fit.mjs";
import { validateTransportLifecycle } from "./collector-v4.mjs";
import { FROZEN_RULES } from "./analysis.mjs";

const FAMILIES = ["single", "replicas", "pool", "cache", "queue", "external", "failover"];
const FIT_SEEDS = [701, 709];
const PILOT_SEEDS = [809, 811];
const VAL_SEEDS = [7703, 8803, 9901];
const EXCLUDED_SEEDS = [11, 12, 41, 43, 101, 202, 303, 503, 509, 601, 607, 1103, 2207, 3301, 4409, 5501, 6607];
const SAT_LOADS = [0.76, 0.8, 0.84, 0.88, 0.92, 0.96, 1, 1.04, 1.08, 1.12, 1.16, 1.2];

const check = (v, code) => { if (!v) throw new Error("V6_" + code); };
const digest = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const canonical = (v) => Array.isArray(v) ? v.map(canonical) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v;
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const dense = (v, max) => Array.isArray(v) && v.length <= max && Object.keys(v).length === v.length &&
  Array.from({ length: v.length }, (_, i) => Object.hasOwn(v, i)).every(Boolean);
function freeze(v) {
  if (v && typeof v === "object") { for (const x of Object.values(v)) freeze(x); Object.freeze(v); }
  return v;
}
const immutable = (v) => freeze(structuredClone(v));

export function isV6(protocol) {
  return protocol?.id === "region-lab-controlled-fixtures-v6-m4-calibrated" &&
    protocol?.format === "stressforge-region-calibration-protocol-v6";
}

export function validateV6Protocol(p) {
  check(isV6(p) && p.arrival === "poisson" && dense(p.familyCases, 7) && p.familyCases.length === 7 &&
    same(p.familyCases.map((r) => r.family).sort(), [...FAMILIES].sort()), "PROTOCOL_MATRIX");

  // Unchanged frozen numerical tolerances and sample floors
  check(same(p.rules, FROZEN_RULES), "FROZEN_RULES_TAMPERED");

  // Unchanged operational/resource gates
  check(p.validity?.minFreeMemoryMiB === 2048 && p.validity?.minAvailableDuringRunMiB === 1536 &&
    p.validity?.minLogicalCpus === 4 && p.validity?.maxSendLatenessP99Ms === 5 &&
    p.validity?.maxSendLatenessMs === 50 && p.validity?.unresolvedAllowed === 0 &&
    p.validity?.requireACPowerIfReadable === true, "VALIDITY_GATES");

  // Fresh untouched seeds strictly disjoint from all exposed prior v1-v5 seeds
  check(p.fittingSeed === 701 && same(p.freshEvidence?.fittingSeeds, FIT_SEEDS) &&
    same(p.freshEvidence?.pilotSeeds, PILOT_SEEDS) &&
    same(p.freshEvidence?.validationSeeds, VAL_SEEDS) &&
    same(p.repetitions, VAL_SEEDS) && same(p.saturation?.repetitions, VAL_SEEDS) &&
    same(p.operationalPilot?.seedSet, PILOT_SEEDS), "FRESH_SEEDS");
  const allNewSeeds = new Set([...FIT_SEEDS, ...PILOT_SEEDS, ...VAL_SEEDS]);
  for (const old of EXCLUDED_SEEDS) check(!allNewSeeds.has(old), "EXPOSED_SEED_REUSE");
  check(p.familyCases.every((r) => r.fit?.seed === 701) &&
    dense(p.additionalFittingCases, 1) && p.additionalFittingCases.length === 1 &&
    p.additionalFittingCases[0].family === "failover" && p.additionalFittingCases[0].seed === 709 &&
    p.additionalFittingCases[0].forceEntry === "fallback" && p.additionalFittingCases[0].outageDurationMs === 0, "FIT_SEEDS");

  // V6 timings & fine 0.04-step saturation ladder
  check(same(p.timing, { warmupMs: 10000, durationMs: 30000, deadlineMs: 1000, drainMs: 3000 }) &&
    same(p.poolFitTiming, { warmupMs: 30000, durationMs: 30000, deadlineMs: 1000, drainMs: 3000 }) &&
    same(p.poolHeldoutTiming, { warmupMs: 10000, durationMs: 60000, deadlineMs: 1000, drainMs: 3000 }) &&
    same(p.cacheHeldout2Timing, { warmupMs: 10000, durationMs: 60000, deadlineMs: 1000, drainMs: 3000 }) &&
    p.saturation?.warmupMs === 5000 && p.saturation?.durationMs === 10000 &&
    same(p.saturation?.families, ["single", "replicas", "pool"]) &&
    same(p.saturation?.relativeLoads, SAT_LOADS) &&
    same(p.saturation?.referenceDerivation?.relativeRungs, SAT_LOADS), "TIMING_OR_SATURATION_RULE");

  // PG-CPU1 warm dual-backend fit & heldout contract pinned
  const poolRow = p.familyCases.find((r) => r.family === "pool");
  check(p.pgCpu1Policy?.seriesN === 200000 && p.pgCpu1Policy?.expectedChecksum === "202810434377360" &&
    poolRow?.fixture?.pgCpu1SeriesN === 200000 && poolRow?.fixture?.pgCpu1ExpectedChecksum === "202810434377360" &&
    poolRow?.fixture?.slots === 2 && poolRow?.fit?.rps === 45, "PG_CPU1_POLICY");

  // Cache high-load Bernoulli variance contract pinned
  const cacheRow = p.familyCases.find((r) => r.family === "cache");
  check(cacheRow?.heldout?.find((h) => h.id === "cache-heldout-2")?.relativeLoad === 0.65, "CACHE_VARIANCE_POLICY");

  // Native Phase C physical qualification digest pinned
  check(digest(p.nativeQualification?.phaseCAuditSha256) &&
    digest(p.nativeQualification?.binaries?.acquisitionV9ExeSha256) &&
    digest(p.nativeQualification?.binaries?.typedObserverV4ExeSha256) &&
    digest(p.nativeQualification?.binaries?.runtimeThreadProbeNodeSha256), "NATIVE_QUAL_PINS");

  return true;
}

function cellsChecked(cells, count) {
  check(cells.length === count && new Set(cells.map((c) => c.cellId)).size === count, "CELL_COUNT_OR_DUPLICATE");
  for (const c of cells) createArrivalPlan(c);
  return immutable(cells);
}

export function pilotCellsV6(protocol) {
  validateV6Protocol(protocol);
  const pilot = protocol.operationalPilot;
  check(pilot.count === 8 && dense(pilot.cases, 4) && pilot.cases.length === 4 &&
    same(pilot.timing, protocol.timing), "PILOT_RULE");
  return cellsChecked(pilot.cases.flatMap((c) => pilot.seedSet.map((seed) => ({
    ...c, seed, phase: "pilot",
    id: `${c.family}-pilot-${c.rps}`,
    cellId: `${c.family}-pilot-${c.rps}-seed${seed}`,
    timing: structuredClone(pilot.timing),
    fixture: { ...protocol.familyCases.find((r) => r.family === c.family).fixture, outageDurationMs: 0 },
  }))), 8);
}

export function initialFitCellsV6(protocol) {
  validateV6Protocol(protocol);
  const cells = protocol.familyCases.map((row) => ({
    family: row.family, ...row.fit, phase: "fit", cellId: row.fit.id,
    timing: structuredClone(row.family === "pool" ? protocol.poolFitTiming : protocol.timing),
    fixture: { ...row.fixture, outageDurationMs: 0 },
  }));
  for (const extra of protocol.additionalFittingCases) {
    const row = protocol.familyCases.find((r) => r.family === extra.family);
    cells.push({
      ...extra, cellId: extra.id, phase: "fit",
      timing: structuredClone(protocol.timing),
      fixture: { ...row.fixture, forceEntry: extra.forceEntry, outageDurationMs: 0 },
    });
  }
  return cellsChecked(cells, 8);
}

export function stageIdsV6(family, fallback = false) {
  return {
    single: ["controller", "app", "db"],
    replicas: ["controller", "db", "app-1", "app-2"],
    pool: ["controller", "app", "db"],
    cache: ["controller", "app", "cache", "backend", "db"],
    queue: ["controller", "app", "db", "queue", "worker", "queue-ack"],
    external: ["controller", "app", "db", "quota", "external"],
    failover: ["controller", "db", fallback ? "fallback" : "primary"],
  }[family];
}

export function validateV6Profiles(profiles) {
  check(dense(profiles, 8) && profiles.length > 0, "PROFILE_COUNT");
  const seen = new Set();
  for (const p of profiles) {
    const fallback = p.caseId === "failover-fallback-fit";
    check(FAMILIES.includes(p.family) && p.caseId === (fallback ? "failover-fallback-fit" : `${p.family}-fit`) &&
      (!fallback || p.family === "failover") && !seen.has(p.caseId), "PROFILE_IDENTITY");
    seen.add(p.caseId);
    check(p.methodVersion === 6 && p.seed === (fallback ? 709 : 701) &&
      p.format === "stressforge-region-fitted-profile-v1" &&
      p.sourceKind === "controlled-physical-fixture" &&
      digest(p.rawSha256) && digest(p.metricsSha256) &&
      Number.isFinite(p.rps) && p.rps > 0 && p.rps <= 20000, "PROFILE_LINEAGE");
    check(p.occupancyMode === (p.family === "pool" ? "pg-cpu1-lease-upper" : "worker-occupied-slot"), "OCCUPANCY_MODE");
    check(p.stages && same(Object.keys(p.stages).sort(), stageIdsV6(p.family, fallback).sort()), "PROFILE_STAGES");
    const expectedChannels = p.family === "failover" ? ["observation", "proxyRequest", "proxyResponse"] : ["observation"];
    check(p.channels && same(Object.keys(p.channels).sort(), expectedChannels.sort()), "PROFILE_CHANNELS");
    validateEmpiricalProfiles([{
      ...p, methodVersion: 2,
      stages: Object.fromEntries([...Object.values(p.stages), ...Object.values(p.channels)].map((s, i) => [String(i), s])),
    }]);
  }
  return true;
}

export function fitExtraChannelsV6(raw, metrics, cell, protocol) {
  const registered = initialFitCellsV6(protocol).find((c) => c.cellId === cell.cellId);
  check(registered && same(registered, cell) && raw?.kind === "physical-http-measurement-v1", "REGISTERED_FIT_ONLY");
  const plan = createArrivalPlan(cell);
  check(raw.config && ["rps", "seed"].every((k) => raw.config[k] === cell[k]) &&
    ["warmupMs", "durationMs", "deadlineMs", "drainMs"].every((k) => raw.config[k] === cell.timing[k]) &&
    raw.config.arrival === "poisson", "RAW_CONFIG_BINDING");
  check(dense(raw.records, 50000) && raw.records.length === plan.roots.length &&
    raw.records.every((r, i) => r.id === i && r.scheduledMs === plan.roots[i].scheduledMs), "RAW_PLAN_LINEAGE");
  check(metrics?.family === cell.family && metrics.validity?.rootIdsValid === true &&
    metrics.validity.recordingComplete === true && metrics.validity.requestLimitReached === false &&
    dense(metrics.stageRecords, 1000000) && Number.isFinite(metrics.elapsedMs), "FIXTURE_LINEAGE");

  const kinds = {
    "server-pre-end": "observation",
    "application-proxy-request-delay": "proxyRequest",
    "application-proxy-response-delay": "proxyResponse",
  };
  const groups = new Map();
  for (const span of metrics.stageRecords) {
    check(Number.isSafeInteger(span.rootId) && raw.records[span.rootId]?.id === span.rootId, "FOREIGN_ROOT");
    const channel = kinds[span.kind];
    if (!channel) continue;
    check(span.nodeId === (channel === "observation" ? "http-boundary" : "proxy") && span.processingMs === null &&
      [span.startedMs, span.completedMs].every(Number.isFinite) && span.startedMs >= 0 &&
      span.completedMs >= span.startedMs && span.completedMs <= metrics.elapsedMs &&
      span.completedMs - span.startedMs <= 60000, "CHANNEL_SPAN");
    check(cell.family === "failover" || channel === "observation", "UNEXPECTED_PROXY");
    if (!groups.has(span.rootId)) groups.set(span.rootId, {});
    const group = groups.get(span.rootId);
    check(!Object.hasOwn(group, channel), "DUPLICATE_CHANNEL_SPAN");
    group[channel] = span;
  }

  const values = { observation: [] };
  if (cell.family === "failover") Object.assign(values, { proxyRequest: [], proxyResponse: [] });
  for (const r of raw.records) {
    if (r.scheduledMs < cell.timing.warmupMs || r.sentMs === null) continue;
    check(r.status === "success" && Number.isInteger(r.statusCode) && r.statusCode >= 200 && r.statusCode < 300 &&
      Number.isFinite(r.sentMs) && r.sentMs >= r.scheduledMs && Number.isFinite(r.completedMs) &&
      r.completedMs >= r.sentMs, "FITTING_CLIENT_OUTCOME");
    const group = groups.get(r.id);
    const boundary = group?.observation;
    check(boundary && Number.isInteger(boundary.statusCode) && boundary.statusCode === r.statusCode, "MISSING_OR_FOREIGN_BOUNDARY");
    const residual = (r.completedMs - r.scheduledMs) - (boundary.completedMs - boundary.startedMs);
    check(Number.isFinite(residual) && residual >= 0 && residual <= 60000, "OBSERVATION_RESIDUAL");
    values.observation.push(residual);
    for (const channel of ["proxyRequest", "proxyResponse"]) if (cell.family === "failover") {
      const span = group[channel];
      check(span && span.startedMs >= boundary.startedMs && span.completedMs <= boundary.completedMs, "MISSING_OR_NONNESTED_PROXY");
      values[channel].push(span.completedMs - span.startedMs);
    }
    if (cell.family === "failover") check(group.proxyRequest.completedMs <= group.proxyResponse.startedMs, "PROXY_ORDER");
  }
  return immutable(Object.fromEntries(Object.entries(values).map(([key, samples]) => [key, fitEmpiricalProcessing(samples)])));
}

export function deriveValidationCellsV6(protocol, profiles) {
  validateV6Protocol(protocol);
  const fits = initialFitCellsV6(protocol);
  validateV6Profiles(profiles);
  check(profiles.length === 8 && fits.every((c) => profiles.some((p) => p.caseId === c.id && p.family === c.family &&
    p.seed === c.seed && p.rps === c.rps)), "ALL_FRESH_PROFILES_REQUIRED");

  const references = {};
  for (const family of ["single", "replicas", "pool", "cache"]) {
    const row = protocol.familyCases.find((r) => r.family === family);
    const p = profiles.find((x) => x.family === family && x.caseId === `${family}-fit`);
    const { slots, replicas, hitRatio } = row.fixture;
    check(Number.isInteger(slots) && slots >= 1 && slots <= 8 && Number.isInteger(replicas) && replicas >= 1 && replicas <= 8, "REFERENCE_RESOURCES");
    const mean = (id) => { const v = p.stages[id]?.meanMs; check(Number.isFinite(v) && v > 0, "REFERENCE_MEAN"); return v; };
    let referenceRps;
    if (family === "single") referenceRps = slots * 1000 / mean("app");
    else if (family === "replicas") referenceRps = Math.min(...Array.from({ length: replicas }, (_, i) => replicas * slots * 1000 / mean(`app-${i + 1}`)));
    else if (family === "pool") referenceRps = slots * 1000 / mean("db");
    else referenceRps = (slots * 1000 / mean("backend")) / (1 - hitRatio);
    check(Number.isFinite(referenceRps) && referenceRps > 1 && referenceRps <= 20000, "REFERENCE_RANGE");
    const absoluteRps = protocol.saturation.families.includes(family)
      ? SAT_LOADS.map((v) => v * referenceRps)
      : null;
    if (absoluteRps) check(absoluteRps.every((v) => Number.isFinite(v) && v > 0 && v <= 20000), "SAT_RATE_BUDGET");
    references[family] = {
      family,
      formula: protocol.saturation.referenceDerivation.formulas[family],
      referenceRps,
      ...(absoluteRps ? { absoluteRps } : {}),
      profileCaseId: p.caseId,
      profileRawSha256: p.rawSha256,
      profileMetricsSha256: p.metricsSha256,
      occupancyMode: p.occupancyMode,
    };
  }

  const cells = [];
  for (const row of protocol.familyCases) {
    for (const entry of row.heldout) {
      const ref = references[row.family];
      const rps = typeof entry.relativeLoad === "number"
        ? entry.relativeLoad * ref.referenceRps
        : entry.rps;
      check(Number.isFinite(rps) && rps > 0 && rps <= 20000, "HELDOUT_RPS_RANGE");
      const timing = row.family === "pool"
        ? protocol.poolHeldoutTiming
        : entry.id === "cache-heldout-2"
          ? protocol.cacheHeldout2Timing
          : protocol.timing;
      for (const seed of protocol.repetitions) {
        cells.push({
          id: entry.id,
          cellId: `${entry.id}-seed${seed}`,
          family: row.family,
          phase: "heldout",
          seed,
          rps,
          ...(typeof entry.relativeLoad === "number" ? { relativeLoad: entry.relativeLoad, referenceCapacityRps: ref.referenceRps } : {}),
          timing: structuredClone(timing),
          fixture: structuredClone(row.fixture),
        });
      }
    }
  }

  for (const family of protocol.saturation.families) {
    const row = protocol.familyCases.find((r) => r.family === family);
    const ref = references[family];
    for (const load of protocol.saturation.relativeLoads) {
      const rps = load * ref.referenceRps;
      for (const seed of protocol.saturation.repetitions) {
        cells.push({
          id: `${family}-saturation-${load}`,
          cellId: `${family}-saturation-${load}-seed${seed}`,
          family,
          phase: "saturation",
          seed,
          rps,
          relativeLoad: load,
          referenceCapacityRps: ref.referenceRps,
          timing: { ...protocol.timing, warmupMs: protocol.saturation.warmupMs, durationMs: protocol.saturation.durationMs },
          fixture: { ...row.fixture, outageDurationMs: 0 },
        });
      }
    }
  }

  // Verify heldout never overlaps fitting seeds or rates
  for (const c of cells.filter((x) => x.phase === "heldout")) {
    check(!fits.some((f) => f.family === c.family && (f.seed === c.seed || Math.abs(f.rps - c.rps) < 1e-6)), "FIT_HELDOUT_OVERLAP");
  }
  return immutable({ references, cells: cellsChecked(cells, 150) });
}

export function v4TransportViewV6(protocol) {
  return {
    ...protocol,
    format: "stressforge-region-calibration-protocol-v4",
    id: "region-lab-controlled-fixtures-v4-bounded-transport",
  };
}

export function pilotValidityV6(observation, cell, protocol) {
  const reasons = [];
  if (observation?.validity?.valid !== true) reasons.push("Invalid pilot collection");
  if (!isV6(protocol)) reasons.push("Missing v6 pilot protocol");
  const raw = observation?.raw;
  if (!dense(raw?.records, 50000) || !raw.records.length || raw.transport?.diagnosticsVersion !== 1) {
    reasons.push("Missing pilot diagnostics");
  } else {
    for (const r of raw.records) {
      const d = r.transportDiagnostic;
      if (!d || typeof d.terminalSource !== "string" || !d.terminalSource.length) {
        reasons.push("Missing root transport diagnostic");
      } else if (["request_create_error", "request_error", "response_error"].includes(d.terminalSource)) {
        reasons.push("First-terminal transport failure");
      }
    }
  }
  const lifecycle = validateTransportLifecycle(raw, cell, v4TransportViewV6(protocol));
  if (lifecycle?.valid !== true) reasons.push("Invalid v6 transport lifecycle", ...(lifecycle?.reasons ?? []));
  return { valid: reasons.length === 0, reasons: [...new Set(reasons)] };
}

export { createArrivalPlan, validateArrivalPlan };

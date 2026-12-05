import { createHash } from "node:crypto";
import { arrivalOffsets } from "./collector.mjs";
import { fitEmpiricalProcessing, validateEmpiricalProfiles } from "./empirical-fit.mjs";

// Cycle-safe: collector -> method -> empirical-fit -> protocol -> collector.
// Imported bindings are only read inside functions, never during module evaluation.
const FORMAT = "stressforge-region-arrival-plan-v3";
const FAMILIES = ["single", "replicas", "pool", "cache", "queue", "external", "failover"];
const SEEDS = [1103, 2207, 3301];
const LOADS = [0.7, 0.8, 0.9, 1, 1.1, 1.2];
const hash = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const digest = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const check = (v, code) => { if (!v) throw new Error("V3_" + code); };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const canonical = (v) => Array.isArray(v) ? v.map(canonical) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v;
const same = (a, b) => equal(canonical(a), canonical(b));
function freeze(v) {
  if (v && typeof v === "object") { for (const x of Object.values(v)) freeze(x); Object.freeze(v); }
  return v;
}
const immutable = (v) => freeze(structuredClone(v));
const dense = (v, max) => Array.isArray(v) && v.length <= max && Object.keys(v).length === v.length &&
  Array.from({ length: v.length }, (_, i) => Object.hasOwn(v, i)).every(Boolean);
export function isV3(protocol) {
  return protocol?.id === "region-lab-controlled-fixtures-v3-latency-paired" &&
    protocol?.format === "stressforge-region-calibration-protocol-v3";
}
function cellConfig(cell) {
  check(cell && /^[a-z0-9][a-z0-9.-]{0,127}$/.test(cell.cellId) && typeof cell.cellId === "string" &&
    ["pilot", "fit", "heldout", "saturation"].includes(cell.phase) &&
    Number.isFinite(cell.rps) && cell.rps > 0 && cell.rps <= 20000 &&
    Number.isInteger(cell.seed) && cell.seed >= 0 && cell.seed <= 4294967295 &&
    Number.isFinite(cell.timing?.warmupMs) && cell.timing.warmupMs >= 0 && cell.timing.warmupMs <= 120000 &&
    Number.isFinite(cell.timing?.durationMs) && cell.timing.durationMs > 0 &&
    cell.timing.warmupMs + cell.timing.durationMs <= 3600000 &&
    (cell.arrival === undefined || cell.arrival === "poisson"), "ARRIVAL_CONFIG");
}
export function createArrivalPlan(cell) {
  cellConfig(cell);
  const offsets = arrivalOffsets({ rps: cell.rps, durationMs: cell.timing.warmupMs + cell.timing.durationMs,
    arrival: "poisson", seed: cell.seed, maxRequests: 50000 });
  check(offsets.every((v, i) => Number.isFinite(v) && v >= 0 && (!i || v > offsets[i - 1])), "ARRIVAL_ORDER");
  const payload = { format: FORMAT, cellId: cell.cellId, phase: cell.phase, rps: cell.rps, seed: cell.seed,
    warmupMs: cell.timing.warmupMs, durationMs: cell.timing.durationMs,
    roots: offsets.map((scheduledMs, id) => ({ id, scheduledMs })) };
  check(Buffer.byteLength(JSON.stringify(payload)) <= 6 * 1024 * 1024, "PLAN_BYTE_BUDGET");
  return freeze({ ...payload, sha256: hash(payload) });
}
export function validateArrivalPlan(plan, cell) {
  check(plan && dense(plan.roots, 50000), "PLAN_ROOT_BUDGET");
  check(same(Object.keys(plan).sort(), ["format", "cellId", "phase", "rps", "seed", "warmupMs", "durationMs", "roots", "sha256"].sort()), "PLAN_KEYS");
  const expected = createArrivalPlan(cell);
  check(plan.roots.every((r, i) => r && same(Object.keys(r).sort(), ["id", "scheduledMs"]) &&
    r.id === i && Number.isFinite(r.scheduledMs) && r.scheduledMs === expected.roots[i]?.scheduledMs), "PLAN_ROOT_IDENTITY");
  check(same(plan, expected), "PLAN_BINDING_OR_HASH");
  return expected;
}
function protocolConfig(p, validation = false) {
  check(isV3(p) && p.arrival === "poisson" && dense(p.familyCases, 7) && p.familyCases.length === 7 &&
    same(p.familyCases.map((r) => r.family).sort(), [...FAMILIES].sort()), "PROTOCOL_MATRIX");
  check(p.fittingSeed === 41 && same(p.freshEvidence?.fittingSeeds, [41, 43]) &&
    p.familyCases.every((r) => r.fit?.seed === 41) && dense(p.additionalFittingCases, 1) &&
    p.additionalFittingCases.length === 1 && p.additionalFittingCases[0].family === "failover" &&
    p.additionalFittingCases[0].seed === 43 && p.additionalFittingCases[0].forceEntry === "fallback" &&
    p.additionalFittingCases[0].outageDurationMs === 0, "FRESH_FIT_SEEDS");
  if (validation) check(same(p.timing, { warmupMs: 10000, durationMs: 30000, deadlineMs: 1000, drainMs: 3000 }) && p.saturation?.warmupMs === 5000 && p.saturation?.durationMs === 10000 && same(p.repetitions, SEEDS) && same(p.freshEvidence?.validationSeeds, SEEDS) &&
    same(p.saturation?.repetitions, SEEDS) && same(p.saturation?.families, ["single", "replicas", "pool"]) &&
    same(p.saturation.relativeLoads, LOADS) && same(p.saturation.referenceDerivation?.relativeRungs, LOADS), "VALIDATION_GENERATIVE_RULE");
}
function cellsChecked(cells, count) {
  check(cells.length === count && new Set(cells.map((c) => c.cellId)).size === count, "CELL_COUNT_OR_DUPLICATE");
  for (const c of cells) createArrivalPlan(c);
  return immutable(cells);
}
export function initialFitCells(protocol) {
  protocolConfig(protocol);
  const cells = protocol.familyCases.map((row) => ({ family: row.family, ...row.fit, phase: "fit",
    cellId: row.fit.id, timing: structuredClone(protocol.timing), fixture: { ...row.fixture, outageDurationMs: 0 } }));
  for (const extra of protocol.additionalFittingCases) {
    const row = protocol.familyCases.find((r) => r.family === extra.family);
    cells.push({ ...extra, cellId: extra.id, phase: "fit", timing: structuredClone(protocol.timing),
      fixture: { ...row.fixture, forceEntry: extra.forceEntry, outageDurationMs: 0 } });
  }
  return cellsChecked(cells, 8);
}
export function pilotCells(protocol) {
  protocolConfig(protocol);
  const pilot = protocol.operationalPilot;
  check(same(pilot?.seedSet, [202, 303]) && pilot.count === 8 &&
    same(pilot.cases, [{ family: "replicas", rps: 220 }, { family: "pool", rps: 220 },
      { family: "cache", rps: 200 }, { family: "cache", rps: 550 }]) &&
    same(pilot.timing, { warmupMs: 10000, durationMs: 30000, deadlineMs: 1000, drainMs: 3000 }) &&
    same(pilot.timing, protocol.timing), "PILOT_RULE");
  return cellsChecked(pilot.cases.flatMap((c) => pilot.seedSet.map((seed) => ({ ...c, seed, phase: "pilot",
    id: `${c.family}-pilot-${c.rps}`, cellId: `${c.family}-pilot-${c.rps}-seed${seed}`, timing: pilot.timing,
    fixture: { ...protocol.familyCases.find((r) => r.family === c.family).fixture, outageDurationMs: 0 } }))), 8);
}
export function fitExtraChannels(raw, metrics, cell, protocol) {
  const registered = initialFitCells(protocol).find((c) => c.cellId === cell.cellId);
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
  const kinds = { "server-pre-end": "observation", "application-proxy-request-delay": "proxyRequest",
    "application-proxy-response-delay": "proxyResponse" };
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
function stageIds(family, fallback = false) {
  return { single: ["controller", "app", "db"], replicas: ["controller", "db", "app-1", "app-2"],
    pool: ["controller", "app", "db"], cache: ["controller", "app", "cache", "backend", "db"],
    queue: ["controller", "app", "db", "queue", "worker", "queue-ack"],
    external: ["controller", "app", "db", "quota", "external"],
    failover: ["controller", "db", fallback ? "fallback" : "primary"] }[family];
}
export function validateV3Profiles(profiles) {
  check(dense(profiles, 8) && profiles.length > 0, "PROFILE_COUNT");
  const seen = new Set();
  for (const p of profiles) {
    const fallback = p.caseId === "failover-fallback-fit";
    check(FAMILIES.includes(p.family) && p.caseId === (fallback ? "failover-fallback-fit" : `${p.family}-fit`) &&
      (!fallback || p.family === "failover") && !seen.has(p.caseId), "PROFILE_IDENTITY");
    seen.add(p.caseId);
    check(p.methodVersion === 3 && p.seed === (fallback ? 43 : 41) && p.format === "stressforge-region-fitted-profile-v1" &&
      p.sourceKind === "controlled-physical-fixture" && digest(p.rawSha256) && digest(p.metricsSha256) &&
      Number.isFinite(p.rps) && p.rps > 0 && p.rps <= 20000, "PROFILE_LINEAGE");
    check(p.stages && same(Object.keys(p.stages).sort(), stageIds(p.family, fallback).sort()), "PROFILE_STAGES");
    const expected = p.family === "failover" ? ["observation", "proxyRequest", "proxyResponse"] : ["observation"];
    check(p.channels && same(Object.keys(p.channels).sort(), expected.sort()), "PROFILE_CHANNELS");
    // Validate every statistic and enforce the combined v2 stage/sample budgets.
    validateEmpiricalProfiles([{ ...p, methodVersion: 2,
      stages: Object.fromEntries([...Object.values(p.stages), ...Object.values(p.channels)].map((s, i) => [String(i), s])) }]);
  }
  return true;
}
export function deriveValidationCells(protocol, profiles) {
  protocolConfig(protocol, true);
  const fits = initialFitCells(protocol);
  validateV3Profiles(profiles);
  check(profiles.length === 8 && fits.every((c) => profiles.some((p) => p.caseId === c.id && p.family === c.family &&
    p.seed === c.seed && p.rps === c.rps)), "ALL_FRESH_PROFILES_REQUIRED");
  const references = {};
  for (const family of protocol.saturation.families) {
    const row = protocol.familyCases.find((r) => r.family === family);
    const p = profiles.find((p) => p.family === family);
    const { slots, replicas } = row.fixture;
    check(Number.isInteger(slots) && slots >= 1 && slots <= 8 && Number.isInteger(replicas) && replicas >= 1 && replicas <= 8,
      "REFERENCE_RESOURCES");
    const mean = (id) => { const v = p.stages[id]?.meanMs; check(Number.isFinite(v) && v > 0, "REFERENCE_MEAN"); return v; };
    const referenceRps = family === "single" ? slots * 1000 / mean("app") : family === "pool" ? slots * 1000 / mean("db") :
      Math.min(...Array.from({ length: replicas }, (_, i) => replicas * slots * 1000 / mean(`app-${i + 1}`)));
    const absoluteRps = LOADS.map((v) => v * referenceRps);
    check(absoluteRps.every((v) => Number.isFinite(v) && v > 0 && v <= 20000), "REFERENCE_RATE_BUDGET");
    references[family] = { referenceRps, absoluteRps };
  }
  const cells = [];
  for (const row of protocol.familyCases) {
    check(dense(row.heldout, 2) && row.heldout.length === 2, "HELDOUT_MATRIX");
    for (const entry of row.heldout) for (const seed of protocol.repetitions) {
      check(!fits.some((f) => f.family === row.family && (f.seed === seed || f.rps === entry.rps)), "FIT_HELDOUT_OVERLAP");
      cells.push({ ...entry, seed, cellId: `${entry.id}-seed${seed}`, family: row.family, phase: "heldout",
        timing: structuredClone(protocol.timing), fixture: structuredClone(row.fixture) });
    }
  }
  for (const family of protocol.saturation.families) {
    const row = protocol.familyCases.find((r) => r.family === family);
    for (let i = 0; i < LOADS.length; i++) for (const seed of protocol.saturation.repetitions) {
      const load = LOADS[i];
      cells.push({ id: `${family}-saturation-${load}`, cellId: `${family}-saturation-${load}-seed${seed}`, family,
        phase: "saturation", seed, rps: references[family].absoluteRps[i], relativeLoad: load,
        referenceCapacityRps: references[family].referenceRps,
        timing: { ...protocol.timing, warmupMs: protocol.saturation.warmupMs, durationMs: protocol.saturation.durationMs },
        fixture: { ...row.fixture, outageDurationMs: 0 } });
    }
  }
  return immutable({ cells: cellsChecked(cells, 96), references });
}
export function pilotValidity(observation) {
  const reasons = [];
  if (observation?.validity?.valid !== true) reasons.push("Invalid pilot collection");
  const raw = observation?.raw;
  if (!dense(raw?.records, 50000) || !raw.records.length || raw.transport?.diagnosticsVersion !== 1)
    reasons.push("Missing pilot diagnostics");
  else for (const r of raw.records) {
    const d = r.transportDiagnostic;
    if (!d || typeof d.terminalSource !== "string" || !d.terminalSource.length || !["socketAssigned", "connected", "reusedSocket", "writeFinished"].every((k) => typeof d[k] === "boolean") || !Object.hasOwn(d, "errorCode") || !Object.hasOwn(d, "errorSyscall"))
      reasons.push("Missing root transport diagnostic");
    else if (["request_create_error", "request_error", "response_error"].includes(d.terminalSource))
      reasons.push("First-terminal transport failure");
  }
  return { valid: reasons.length === 0, reasons: [...new Set(reasons)] };
}



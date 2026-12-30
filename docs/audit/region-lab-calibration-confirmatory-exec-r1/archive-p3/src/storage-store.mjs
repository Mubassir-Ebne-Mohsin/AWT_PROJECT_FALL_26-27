import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertAncestorChainSafe } from '../service-variability-followup-exec-r1/fs-store.mjs';
import { monitorSchema, rootSchema } from '../service-variability-r2/contract.mjs';
import { uniform } from '../service-variability-r2/plan.mjs';
import {
  ADMITTED_MARKER_MAX_BYTES,
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  FAILURE_EVIDENCE_RESERVE_BYTES,
  OFFLINE_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  RULES,
  canonical,
  check,
  freeze,
  hash,
  loadAndVerifyConfirmatoryDesign,
  sha256File,
} from './contract.mjs';
import {
  buildConfirmatoryPhysicalPlan,
  generateAllHeldoutPlansFromLockedFits,
  generateConfirmatoryCapturePlan,
} from './planner.mjs';
import { buildLockedPooledFit } from './pooled-fit.mjs';

const DEFAULT_REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

export function serializeCompactCanonical(obj) {
  return Buffer.from(JSON.stringify(canonical(obj)) + '\n', 'utf8');
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function writeAtomicBuffer(absPath, buf, { fsOps = fs, beforeRenameHook = null } = {}) {
  const dir = path.dirname(absPath);
  assertAncestorChainSafe(dir, fsOps);
  fsOps.mkdirSync(dir, { recursive: true });
  const tmpPath = `${absPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  let fd;
  try {
    fd = fsOps.openSync(tmpPath, 'wx');
    fsOps.writeSync(fd, buf);
    fsOps.fsyncSync(fd);
    fsOps.closeSync(fd);
    fd = null;
    if (typeof beforeRenameHook === 'function') beforeRenameHook(absPath, tmpPath);
    fsOps.renameSync(tmpPath, absPath);
  } catch (err) {
    if (fd != null) {
      try { fsOps.closeSync(fd); } catch { /* ignore */ }
    }
    try { fsOps.unlinkSync(tmpPath); } catch { /* ignore */ }
    throw err;
  }
  return { byteLength: buf.length, sha256: sha256Buffer(buf) };
}

/**
 * Deterministic arrival count matching service-variability-r2/plan.mjs exactly.
 */
export function countPlannedArrivals(seed, rateRps, activeDurationMs) {
  check(Number.isInteger(seed) && seed >= 0 && seed <= 4294967295, 'STREAM_SEED_INVALID');
  check(typeof rateRps === 'number' && Number.isFinite(rateRps) && rateRps > 0, 'RATE_RPS_INVALID');
  check(typeof activeDurationMs === 'number' && Number.isFinite(activeDurationMs) && activeDurationMs > 0, 'DURATION_MS_INVALID');
  let at = 0;
  let i = 0;
  while (true) {
    at += (-Math.log1p(-uniform(seed, 'arrival', i)) * 1000) / rateRps;
    if (at >= activeDurationMs) break;
    check(i < RULES.maxRoots, 'ARRIVAL_ROOT_BUDGET');
    i++;
  }
  return i;
}

/**
 * Exact deterministic root counts across the 26 fresh confirmatory captures derived
 * directly from design.json stream seeds and the stated pooled-fit total mean floor.
 */
export function computeDeterministicConfirmatoryRootCounts(
  design,
  totalMeanMsFloor = OPTION_C_SCHEMA_BOUNDS.minAssumedPooledFitTotalMeanMs
) {
  check(design && design.seedPolicy && design.physicalPlan, 'CONFIRMATORY_DESIGN_REQUIRED');
  check(typeof totalMeanMsFloor === 'number' && Number.isFinite(totalMeanMsFloor) && totalMeanMsFloor > 0, 'MEAN_FLOOR_INVALID');
  const perCaptureCounts = {};
  let fitRoots = 0;
  let maxFitSingle = 0;
  for (const s of design.seedPolicy.fitStreamSeeds) {
    const n = countPlannedArrivals(s.seed, 5, 20000 + 240000);
    perCaptureCounts[s.cellId] = n;
    fitRoots += n;
    if (n > maxFitSingle) maxFitSingle = n;
  }
  let heldoutRoots = 0;
  let maxHeldoutSingle = 0;
  for (const s of design.seedPolicy.heldoutStreamSeeds) {
    const measMs = s.family === 'C' ? 189000 : 190000;
    const rateRps = (Number(s.rho) * 1000) / totalMeanMsFloor;
    const n = countPlannedArrivals(s.seed, rateRps, 20000 + measMs);
    perCaptureCounts[s.cellId] = n;
    heldoutRoots += n;
    if (n > maxHeldoutSingle) maxHeldoutSingle = n;
  }
  return freeze({
    totalMeanMsFloor,
    fitRoots,
    maxFitSingle,
    heldoutRoots,
    maxHeldoutSingle,
    total26Roots: fitRoots + heldoutRoots,
    maxSingleCaptureRoots: Math.max(maxFitSingle, maxHeldoutSingle),
    perCaptureCounts,
  });
}

function computeScenarioStorage(design, totalMeanMsFloor, capBytes, bounds = OPTION_C_SCHEMA_BOUNDS) {
  const counts = computeDeterministicConfirmatoryRootCounts(design, totalMeanMsFloor);
  const n26 = counts.total26Roots;
  const maxSingle = counts.maxSingleCaptureRoots;
  const captureHeaderBytes = 26 * bounds.maxCaptureHeaderBytes;
  const planHeaderBytes = 26 * bounds.maxPlanHeaderBytes;
  const monitorBytes = 26 * bounds.maxMonitorSamplesPerCapture * bounds.maxMonitorBytesCompact;
  const planArrivalsBytes = n26 * bounds.maxArrivalBytesCompact;
  const singleCopyRowsBytes = n26 * bounds.maxRowBytesCompact;
  const dualCopyRowsBytes = singleCopyRowsBytes * 2;
  const offline252Bytes = 252 * bounds.maxConfirmatoryOfflineRecordBytes;
  const metadataBytes = bounds.maxStandaloneInvocations * bounds.maxMetadataBytesPerInvocation;
  const transientSingleCaptureBytes =
    maxSingle * bounds.maxRowBytesCompact * bounds.transientSingleCaptureOverheadMultiplier +
    bounds.tempOverheadBufferBytes;

  const fixedOverheadBytes = captureHeaderBytes + planHeaderBytes + monitorBytes + planArrivalsBytes + offline252Bytes + metadataBytes;
  const singleCopyPersistentBytes = singleCopyRowsBytes + fixedOverheadBytes;
  const singleCopyPeakBytes = singleCopyPersistentBytes + transientSingleCaptureBytes;
  const dualCopyPersistentBytes = dualCopyRowsBytes + fixedOverheadBytes;

  return freeze({
    totalMeanMsFloor,
    fitRoots: counts.fitRoots,
    heldoutRoots: counts.heldoutRoots,
    total26Roots: n26,
    maxSingleCaptureRoots: maxSingle,
    singleCopyPersistentBytes,
    singleCopyPersistentMiB: Number((singleCopyPersistentBytes / 1048576).toFixed(2)),
    transientSingleCaptureBytes,
    singleCopyPeakBytes,
    singleCopyPeakMiB: Number((singleCopyPeakBytes / 1048576).toFixed(2)),
    headroomUnderCapBytes: capBytes - singleCopyPeakBytes,
    headroomUnderCapMiB: Number(((capBytes - singleCopyPeakBytes) / 1048576).toFixed(2)),
    singleCopyFitsCap: singleCopyPeakBytes <= capBytes,
    dualCopyPersistentBytes,
    dualCopyPersistentMiB: Number((dualCopyPersistentBytes / 1048576).toFixed(2)),
    dualCopyFitsCap: dualCopyPersistentBytes <= capBytes,
  });
}

/**
 * Exact Option C schema-derived storage feasibility check against the unchanged 64-MiB cumulative cap.
 * Compares:
 *   1. Unchanged R2 registered ceilings (RULES.maxRowBytes = 2048 B) dual-copy & single-copy -> INFEASIBLE
 *   2. Schema-proven compact ceilings (405 B/row) with dual-copy stdout.ndjson + collection.json -> INFEASIBLE
 *   3. Option C (405 B/row single persistent copy, 115 B/arrival, 83 B/monitor, 16,384 B/offline record,
 *      plus peak single-capture transient stdout+.tmp overhead) -> FEASIBLE under 64 MiB at 25.0 ms (53.64 MiB)
 *      and 22.0 ms floor (59.37 MiB); 20.0 ms (64.20 MiB) exceeds 64 MiB by 0.20 MiB.
 */
export function assessConfirmatoryStorageFeasibility(designOrOpts = null, opts = {}) {
  let design = null;
  let options = opts;
  if (designOrOpts && designOrOpts.seedPolicy && designOrOpts.physicalPlan) {
    design = designOrOpts;
  } else {
    options = designOrOpts && typeof designOrOpts === 'object' ? designOrOpts : {};
    design = loadAndVerifyConfirmatoryDesign(options.repoRoot ?? DEFAULT_REPO_ROOT).design;
  }
  const capBytes = options.capBytes ?? CONFIRMATORY_LIMITS.maxCumulativeStudyBytes;
  const maxRowBytesRegistered = options.maxRowBytesRegistered ?? RULES.maxRowBytes;
  const bounds = OPTION_C_SCHEMA_BOUNDS;

  const meanFloors = [25.5, 25.0, 24.0, 23.0, 22.0, 20.0];
  const scenariosByMeanFloor = Object.fromEntries(
    meanFloors.map(m => [String(m), computeScenarioStorage(design, m, capBytes, bounds)])
  );
  const at25Ms = scenariosByMeanFloor['25'];
  const at22MsFloor = scenariosByMeanFloor['22'];

  const registeredDualCopyAt22MsBytes = at22MsFloor.total26Roots * (maxRowBytesRegistered + 1) * 2;
  const registeredSingleCopyAt22MsBytes = at22MsFloor.total26Roots * (maxRowBytesRegistered + 1);
  const genericOfflineMaxBytes = 252 * CONFIRMATORY_LIMITS.maxFullRecordBytes;

  const feasibleRegisteredR2DualCopy = registeredDualCopyAt22MsBytes <= capBytes;
  const feasibleRegisteredR2SingleCopy = registeredSingleCopyAt22MsBytes <= capBytes;
  const feasibleSchemaDualCopyAt22Ms = at22MsFloor.dualCopyFitsCap;
  const feasibleOptionCAt22MsFloor = at22MsFloor.singleCopyFitsCap;
  const feasibleOptionCAt25Ms = at25Ms.singleCopyFitsCap;

  const exactExecutionOrderScenarios = Object.fromEntries(
    [['25/25', 25, 25], ['22/22', 22, 22], ['20/20', 20, 20], ['20/25', 20, 25], ['25/20', 25, 20], ['15/15', 15, 15]].map(
      ([label, meanC, meanV]) => [label, computeExactExecutionOrderScenario(design, meanC, meanV, capBytes, bounds)]
    )
  );

  return freeze({
    capBytes,
    policyId: bounds.policyId,
    schemaBounds: bounds,
    registeredMaxRowBytes: maxRowBytesRegistered,
    registeredMaxFullRecordBytes: CONFIRMATORY_LIMITS.maxFullRecordBytes,
    unchangedR2RegisteredDualCopyBytesAt22Ms: registeredDualCopyAt22MsBytes,
    unchangedR2RegisteredDualCopyMiBAt22Ms: Number((registeredDualCopyAt22MsBytes / 1048576).toFixed(2)),
    unchangedR2RegisteredSingleCopyBytesAt22Ms: registeredSingleCopyAt22MsBytes,
    unchangedR2RegisteredSingleCopyMiBAt22Ms: Number((registeredSingleCopyAt22MsBytes / 1048576).toFixed(2)),
    genericOffline252Bytes: genericOfflineMaxBytes,
    genericOffline252MiB: Number((genericOfflineMaxBytes / 1048576).toFixed(2)),
    scenariosByMeanFloor,
    exactExecutionOrderScenarios,
    at25Ms,
    at22MsFloor,
    // Backward-compatible summary flags
    projectedRoots26: at25Ms.total26Roots,
    registeredWorstCasePhysicalDualBytes: registeredDualCopyAt22MsBytes,
    feasibleUnderRegisteredR2DualCopy: feasibleRegisteredR2DualCopy,
    feasibleUnderRegisteredR2SingleCopy: feasibleRegisteredR2SingleCopy,
    feasibleUnderSchemaDualCopyAt22Ms: feasibleSchemaDualCopyAt22Ms,
    feasibleOptionCAt25Ms,
    feasibleOptionCAt22MsFloor,
    feasibleUnderWorstCase: feasibleRegisteredR2DualCopy,
    optionCSignoffRequired: true,
    status: feasibleOptionCAt22MsFloor
      ? 'OPTION_C_BOUND_PROVEN_PENDING_OWNER_SIGNOFF_AND_LIVE_WIRING'
      : 'UNRESOLVED_WORST_CASE_EXCEEDS_64MIB_CAP',
    policyTermsRequiringOwnerSignoff: [
      'Term 1 (Single persistent row copy): persist raw capture rows once in compact canonical collection.json and verify/discard transient stdout.ndjson after atomic commit rather than keeping permanent dual copies (dual-copy schema worst case is 81.26 MiB at 25 ms and 90.26 MiB at 22 ms > 64 MiB).',
      'Term 2 (Schema-derived reservation bounds): reserve storage using the fixed confirmatory schema ceilings (405 B/row, 115 B/arrival, 83 B/monitor x 700 samples, 16,384 B per 2-node offline record, 65,536 B metadata/invocation, plus peak single-capture transient stdout+.tmp overhead) while keeping RULES.maxRowBytes=2048 B and RULES.maxResultBytes=2 MiB as hard runtime rejection ceilings and keeping the 64-MiB cumulative cap unchanged.',
    ],
  });
}

function makeSyntheticPlanningFit(family, totalMeanMs) {
  return freeze({
    family,
    isPrimaryFit: true,
    lockedBeforeHeldout: true,
    totalMeanMs,
    fitHash: hash({ planningOnly: true, family, totalMeanMs }),
  });
}

function computeExactExecutionOrderScenario(design, meanC, meanV, capBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes, bounds = OPTION_C_SCHEMA_BOUNDS) {
  const fitPlan = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: meanC, V: meanV } });
  const ROW = bounds.maxRowBytesCompact;
  const MON = bounds.maxMonitorSamplesPerCapture * bounds.maxMonitorBytesCompact;
  const HDR = bounds.maxCaptureHeaderBytes;
  const META = bounds.maxMetadataBytesPerInvocation;
  const OFF = bounds.maxConfirmatoryOfflineRecordBytes;
  const FAIL = FAILURE_EVIDENCE_RESERVE_BYTES;
  const ADM = ADMITTED_MARKER_MAX_BYTES;

  let running = 0;
  let peak = 0;
  let peakStep = 'INIT';
  const track = (step, candidatePeak) => {
    if (candidatePeak > peak) {
      peak = candidatePeak;
      peakStep = step;
    }
  };

  let fitRoots = 0;
  let fitPlanBytes = 0;
  for (const batchId of ['fit-1', 'fit-2']) {
    for (const u of fitPlan.fitUnits.filter(x => x.batchId === batchId)) {
      const gp = generateConfirmatoryCapturePlan(u, null);
      fitRoots += gp.arrivalCount;
      fitPlanBytes += gp.serializedBytes;
      const colBytes = gp.arrivalCount * ROW + HDR;
      track(`${u.unitId}:plan`, running + gp.serializedBytes * 2);
      track(`${u.unitId}:capture`, running + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL);
      running += gp.serializedBytes + MON + colBytes;
    }
    track(`${batchId}:meta`, running + META * 2 + FAIL);
    running += META;
  }

  const fitC = makeSyntheticPlanningFit('C', meanC);
  const fitV = makeSyntheticPlanningFit('V', meanV);
  const ho = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC: fitC, lockedFitV: fitV });
  for (const batchId of ['heldout-1', 'heldout-2', 'heldout-3']) {
    for (const gp of ho.orderedPlans.filter(x => x.batchId === batchId)) {
      const colBytes = gp.arrivalCount * ROW + HDR;
      track(`${gp.unitId}:plan`, running + gp.serializedBytes * 2);
      track(`${gp.unitId}:capture`, running + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL);
      running += gp.serializedBytes + MON + colBytes;
    }
    track(`${batchId}:meta`, running + META * 2 + FAIL);
    running += META;
  }

  for (let i = 0; i < 252; i++) {
    track(`offline-rec-${i + 1}`, running + ADM + OFF * 2 + FAIL);
    running += OFF;
  }
  for (let sl = 1; sl <= 2; sl++) {
    track(`offline-slot-${sl}:meta`, running + META * 2 + FAIL);
    running += META;
  }

  return freeze({
    meanC,
    meanV,
    fitRoots,
    heldoutRoots: ho.totalHeldoutRoots,
    totalRoots: fitRoots + ho.totalHeldoutRoots,
    fitPlanBytes,
    heldoutPlanBytes: ho.totalHeldoutPlanBytes,
    finalPersistentBytes: running,
    finalPersistentMiB: Number((running / 1048576).toFixed(2)),
    peakBytes: peak,
    peakMiB: Number((peak / 1048576).toFixed(2)),
    headroomBytes: Math.max(0, capBytes - peak),
    shortfallBytes: Math.max(0, peak - capBytes),
    admitted: peak <= capBytes,
    peakStep,
  });
}

/**
 * Exact execution-order storage admission for remaining fitting-phase captures and batches.
 * Starts from actual bytes already retained on disk; never double-counts prior bytes.
 */
export function admitFittingPhaseStorage({
  store,
  design,
  remainingFitUnits,
  remainingFitBatches = 2,
  capBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
  bounds = OPTION_C_SCHEMA_BOUNDS,
}) {
  check(store && typeof store.getTotalBytesUsed === 'function', 'STORE_REQUIRED');
  check(design && design.seedPolicy && design.physicalPlan, 'CONFIRMATORY_DESIGN_REQUIRED');
  check(Array.isArray(remainingFitUnits) && remainingFitUnits.length > 0, 'FIT_UNITS_REQUIRED');
  check(Number.isInteger(remainingFitBatches) && remainingFitBatches >= 1 && remainingFitBatches <= 2, 'FIT_BATCH_COUNT_INVALID');

  const ROW = bounds.maxRowBytesCompact;
  const MON = bounds.maxMonitorSamplesPerCapture * bounds.maxMonitorBytesCompact;
  const HDR = bounds.maxCaptureHeaderBytes;
  const META = bounds.maxMetadataBytesPerInvocation;
  const FAIL = FAILURE_EVIDENCE_RESERVE_BYTES;

  const currentBytes = store.getTotalBytesUsed();
  let running = currentBytes;
  let peak = currentBytes;
  let peakStep = 'CURRENT_DISK';
  const stepTrace = [];
  const track = (step, candidatePeak) => {
    if (candidatePeak > peak) {
      peak = candidatePeak;
      peakStep = step;
    }
    stepTrace.push({ step, projectedPeakBytes: candidatePeak, runningAfterBytes: running });
  };

  for (const unit of remainingFitUnits) {
    const gp = generateConfirmatoryCapturePlan(unit, null);
    const colBytes = gp.arrivalCount * ROW + HDR;
    track(`${unit.unitId}:plan`, running + gp.serializedBytes * 2);
    track(`${unit.unitId}:capture`, running + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL);
    running += gp.serializedBytes + MON + colBytes;
  }
  for (let b = 0; b < remainingFitBatches; b++) {
    track(`fit-batch-meta-${b + 1}`, running + META * 2 + FAIL);
    running += META;
  }

  return freeze({
    admitted: peak <= capBytes,
    capBytes,
    currentBytes,
    projectedFinalPersistentBytes: running,
    projectedPeakBytes: peak,
    headroomBytes: Math.max(0, capBytes - peak),
    shortfallBytes: Math.max(0, peak - capBytes),
    peakStep,
    stepTrace,
  });
}

/**
 * Exact execution-order storage admission for the entire remaining study from ACTUAL locked 4x fits.
 * - Does NOT enforce a hard-coded 22 ms cutoff, clamp means, renormalize loads, or change seeds/windows.
 * - Re-verifies lockedFitC and lockedFitV against fitSegmentsC/fitSegmentsV whenever segments are provided.
 * - Derives C and V held-out arrival rates SEPARATELY from their actual locked means.
 * - Starts from actual disk bytes already retained (including fit evidence) and tracks cumulative growth.
 */
export function verifyAndAdmitRemainingStudyStorage({
  store,
  design,
  fitSegmentsC = null,
  fitSegmentsV = null,
  lockedFitC,
  lockedFitV,
  remainingPhysicalBatchIds = ['heldout-1', 'heldout-2', 'heldout-3'],
  remainingOfflineSlots = 2,
  verifiedPersistedOfflineCount = 0,
  packetSha256 = null,
  capBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
  bounds = OPTION_C_SCHEMA_BOUNDS,
}) {
  check(store && typeof store.getTotalBytesUsed === 'function', 'STORE_REQUIRED');
  check(design && design.seedPolicy && design.physicalPlan, 'CONFIRMATORY_DESIGN_REQUIRED');
  check(Array.isArray(remainingPhysicalBatchIds), 'REMAINING_BATCH_IDS_INVALID');
  check(Number.isInteger(remainingOfflineSlots) && remainingOfflineSlots >= 0 && remainingOfflineSlots <= 2, 'REMAINING_OFFLINE_SLOTS_INVALID');
  check(Number.isInteger(verifiedPersistedOfflineCount) && verifiedPersistedOfflineCount >= 0 && verifiedPersistedOfflineCount <= 252, 'PERSISTED_OFFLINE_COUNT_INVALID');

  // Independently re-verify locked fits against their 8 fitting segments whenever provided.
  if (fitSegmentsC != null) {
    const recomputedC = buildLockedPooledFit(fitSegmentsC, 'C');
    check(recomputedC.fitHash === lockedFitC?.fitHash, 'LOCKED_FIT_C_REVERIFICATION_MISMATCH');
  }
  if (fitSegmentsV != null) {
    const recomputedV = buildLockedPooledFit(fitSegmentsV, 'V');
    check(recomputedV.fitHash === lockedFitV?.fitHash, 'LOCKED_FIT_V_REVERIFICATION_MISMATCH');
  }

  const heldoutPlans = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC, lockedFitV });

  const ROW = bounds.maxRowBytesCompact;
  const MON = bounds.maxMonitorSamplesPerCapture * bounds.maxMonitorBytesCompact;
  const HDR = bounds.maxCaptureHeaderBytes;
  const META = bounds.maxMetadataBytesPerInvocation;
  const OFF = bounds.maxConfirmatoryOfflineRecordBytes;
  const FAIL = FAILURE_EVIDENCE_RESERVE_BYTES;
  const ADM = ADMITTED_MARKER_MAX_BYTES;

  const currentBytes = store.getTotalBytesUsed();
  let running = currentBytes;
  let peak = currentBytes;
  let peakStep = 'CURRENT_DISK';
  const stepTrace = [];
  const track = (step, candidatePeak, nextRunning) => {
    if (candidatePeak > peak) {
      peak = candidatePeak;
      peakStep = step;
    }
    stepTrace.push({ step, projectedPeakBytes: candidatePeak, runningAfterBytes: nextRunning });
  };

  for (const batchId of remainingPhysicalBatchIds) {
    const batchPlans = heldoutPlans.orderedPlans.filter(p => p.batchId === batchId);
    check(batchPlans.length > 0, `UNKNOWN_OR_EMPTY_HELDOUT_BATCH:${batchId}`);
    for (const gp of batchPlans) {
      const colBytes = gp.arrivalCount * ROW + HDR;
      track(`${gp.unitId}:plan`, running + gp.serializedBytes * 2, running);
      const capturePeak = running + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL;
      running += gp.serializedBytes + MON + colBytes;
      track(`${gp.unitId}:capture`, capturePeak, running);
    }
    const metaPeak = running + META * 2 + FAIL;
    running += META;
    track(`${batchId}:meta`, metaPeak, running);
  }

  const remainingOfflineRecords = 252 - verifiedPersistedOfflineCount;
  for (let i = 0; i < remainingOfflineRecords; i++) {
    const recPeak = running + ADM + OFF * 2 + FAIL;
    running += OFF;
    track(`offline-rec-${verifiedPersistedOfflineCount + i + 1}`, recPeak, running);
  }
  for (let sl = 0; sl < remainingOfflineSlots; sl++) {
    const slotPeak = running + META * 2 + FAIL;
    running += META;
    track(`offline-slot-meta-${sl + 1}`, slotPeak, running);
  }

  const admitted = peak <= capBytes;
  const admissionBody = {
    packetSha256,
    studyDir: store.studyDir,
    lockedFitCHash: lockedFitC.fitHash,
    lockedFitVHash: lockedFitV.fitHash,
    lockedFitCTotalMeanMs: lockedFitC.totalMeanMs,
    lockedFitVTotalMeanMs: lockedFitV.totalMeanMs,
    aggregatePlanHash: heldoutPlans.aggregatePlanHash,
    exactHeldoutPlanHashes: heldoutPlans.planHashesByCellId,
    currentBytes,
    remainingPhysicalBatchIds: [...remainingPhysicalBatchIds],
    remainingOfflineSlots,
    verifiedPersistedOfflineCount,
    remainingOfflineRecords,
    projectedFinalPersistentBytes: running,
    projectedPeakBytes: peak,
    capBytes,
    headroomBytes: Math.max(0, capBytes - peak),
    shortfallBytes: Math.max(0, peak - capBytes),
    admitted,
    peakStep,
  };
  return freeze({
    ...admissionBody,
    admissionHash: hash(admissionBody),
    heldoutPlans,
    stepTrace,
  });
}

export function validateCompactRowBound(row, maxRowBytesCompact = OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact) {
  rootSchema.parse(row);
  const bytes = serializeCompactCanonical(row).length;
  check(bytes <= RULES.maxRowBytes, `ROW_EXCEEDS_REGISTERED_MAX_BYTES:${bytes}`);
  check(bytes <= maxRowBytesCompact, `ROW_EXCEEDS_OPTION_C_COMPACT_CAP:${bytes}:${maxRowBytesCompact}`);
  return bytes;
}

export function validateCompactMonitorBound(sample, maxMonitorBytesCompact = OPTION_C_SCHEMA_BOUNDS.maxMonitorBytesCompact) {
  monitorSchema.parse(sample);
  const bytes = serializeCompactCanonical(sample).length;
  check(bytes <= maxMonitorBytesCompact, `MONITOR_EXCEEDS_OPTION_C_COMPACT_CAP:${bytes}:${maxMonitorBytesCompact}`);
  return bytes;
}

export function createConfirmatoryStore({
  studyDir,
  maxNewStudyBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
  allowCreate = false,
  fsOps = fs,
  beforeRenameHook = null,
}) {
  check(typeof studyDir === 'string' && path.isAbsolute(studyDir), 'STUDY_DIR_ABSOLUTE_REQUIRED');
  check(Number.isInteger(maxNewStudyBytes) && maxNewStudyBytes > 0, 'MAX_STUDY_BYTES_INVALID');
  assertAncestorChainSafe(studyDir, fsOps);
  if (allowCreate) {
    fsOps.mkdirSync(studyDir, { recursive: true });
  }

  function sumDirBytes(dirPath) {
    if (!fsOps.existsSync(dirPath)) return 0;
    let total = 0;
    for (const ent of fsOps.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, ent.name);
      if (ent.isDirectory()) total += sumDirBytes(full);
      else if (ent.isFile()) total += fsOps.statSync(full).size;
    }
    return total;
  }

  function getTotalBytesUsed() {
    return sumDirBytes(studyDir);
  }

  function reserveBytes(requiredWorstCaseBytes, label = 'UNIT') {
    check(Number.isInteger(requiredWorstCaseBytes) && requiredWorstCaseBytes >= 0, `RESERVATION_INVALID:${label}`);
    const currentBytes = getTotalBytesUsed();
    // Include temporary atomic-write overhead equal to the worst-case single file write.
    const projectedBytes = currentBytes + requiredWorstCaseBytes;
    check(
      projectedBytes <= maxNewStudyBytes,
      `STORAGE_CAP_EXCEEDED:${label}:current=${currentBytes}:reserve=${requiredWorstCaseBytes}:cap=${maxNewStudyBytes}`
    );
    return freeze({ label, currentBytes, reservedBytes: requiredWorstCaseBytes, projectedBytes, capBytes: maxNewStudyBytes });
  }

  function reserveForPhysicalUnit(unit, opts = {}) {
    const bounds = OPTION_C_SCHEMA_BOUNDS;
    let rootCount;
    if (Number.isInteger(opts.exactRootCount) && opts.exactRootCount >= 0) {
      rootCount = opts.exactRootCount;
    } else if (
      unit &&
      Number.isInteger(unit.streamSeed) &&
      typeof unit.rateRps === 'number' &&
      Number.isFinite(unit.rateRps) &&
      unit.rateRps > 0
    ) {
      rootCount = countPlannedArrivals(unit.streamSeed, unit.rateRps, unit.warmupMs + unit.measurementMs);
    } else {
      throw new Error(`PHYSICAL_UNIT_PLAN_ROOTS_UNDETERMINED:${unit?.unitId ?? 'UNKNOWN'}`);
    }
    check(rootCount <= RULES.maxRoots, `PHYSICAL_UNIT_ROOT_COUNT_EXCEEDED:${unit?.unitId}:${rootCount}`);
    const rowBytes = opts.maxRowBytesCompact ?? bounds.maxRowBytesCompact;
    const arrivalBytes = opts.maxArrivalBytesCompact ?? bounds.maxArrivalBytesCompact;
    const monitorSamples = opts.maxMonitorSamples ?? bounds.maxMonitorSamplesPerCapture;
    const monitorBytes = opts.maxMonitorBytesCompact ?? bounds.maxMonitorBytesCompact;
    const headerBytes = bounds.maxCaptureHeaderBytes + bounds.maxPlanHeaderBytes;
    const persistentUnitBytes =
      rootCount * (rowBytes + arrivalBytes) +
      headerBytes +
      monitorSamples * monitorBytes;
    const includeTransient = opts.includeTempOverhead !== false;
    const transientPeakBytes = includeTransient
      ? rootCount * rowBytes * bounds.transientSingleCaptureOverheadMultiplier + bounds.tempOverheadBufferBytes
      : 0;
    return reserveBytes(persistentUnitBytes + transientPeakBytes, `PHYSICAL:${unit.unitId}`);
  }

  function reserveForOfflineUnit(roleKey, opts = {}) {
    const maxOfflineRecordBytes = opts.maxOfflineRecordBytes ?? OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes;
    const metadataReserveBytes = opts.metadataReserveBytes ?? OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation;
    // Covers compact record + atomic .tmp write + metadata/transcript headroom.
    return reserveBytes(maxOfflineRecordBytes * 2 + metadataReserveBytes, `OFFLINE:${roleKey}`);
  }

  function writeOfflineRecord(roleKey, recordObj, { maxOfflineRecordBytes = OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes } = {}) {
    check(typeof roleKey === 'string' && roleKey.length > 0, 'OFFLINE_ROLE_KEY_INVALID');
    const relPath = `records/${hash({ roleKey }).slice(0, 24)}.json`;
    const absPath = path.resolve(studyDir, relPath);
    check(absPath.startsWith(path.resolve(studyDir) + path.sep), 'ARTIFACT_PATH_TRAVERSAL');
    const toPersist = recordObj && recordObj.format === OFFLINE_RECORD_FORMAT
      ? (() => {
          const { recordHash: _ignored, ...body } = recordObj;
          return { ...body, recordHash: hash(body) };
        })()
      : recordObj;
    const buf = serializeCompactCanonical(toPersist);
    check(buf.length <= RULES.maxResultBytes, `OFFLINE_RECORD_EXCEEDS_ENGINE_RESULT_CAP:${roleKey}:${buf.length}`);
    check(
      buf.length <= maxOfflineRecordBytes,
      `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:${roleKey}:${buf.length}:${maxOfflineRecordBytes}`
    );
    reserveBytes(buf.length * 2, `OFFLINE_WRITE:${roleKey}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    return freeze({ relPath, absPath, recordHash: toPersist?.recordHash ?? null, ...written });
  }

  function writePhysicalPlan(unitId, planObj, { expectedPlanHash = null, expectedSerializedBytes = null } = {}) {
    check(planObj && Array.isArray(planObj.arrivals), `PHYSICAL_PLAN_OBJECT_INVALID:${unitId}`);
    for (let i = 0; i < planObj.arrivals.length; i++) {
      const ab = Buffer.byteLength(JSON.stringify(canonical(planObj.arrivals[i])) + ',', 'utf8');
      check(ab <= OPTION_C_SCHEMA_BOUNDS.maxArrivalBytesCompact, `PLAN_ARRIVAL_COMPACT_CAP_EXCEEDED:${unitId}:${i}:${ab}`);
    }
    const { planHash: _ph, ...body } = planObj;
    const recomputed = hash(body);
    check(planObj.planHash === recomputed, `PHYSICAL_PLAN_HASH_MISMATCH:${unitId}`);
    if (expectedPlanHash != null) check(recomputed === expectedPlanHash, `PHYSICAL_PLAN_EXPECTED_HASH_MISMATCH:${unitId}`);
    const buf = serializeCompactCanonical(planObj);
    if (expectedSerializedBytes != null) check(buf.length === expectedSerializedBytes, `PHYSICAL_PLAN_BYTES_MISMATCH:${unitId}`);
    reserveBytes(buf.length * 2, `PLAN:${unitId}`);
    const safe = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = `plans/${safe}.plan.json`;
    const absPath = path.resolve(studyDir, relPath);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    return freeze({ relPath, absPath, planHash: recomputed, ...written });
  }

  function writePhysicalCollection(unitId, collectionObj, { expectedRootCount = null } = {}) {
    check(collectionObj && typeof collectionObj === 'object' && Array.isArray(collectionObj.rows), `COLLECTION_INVALID:${unitId}`);
    if (expectedRootCount != null) {
      check(collectionObj.rows.length <= expectedRootCount, `COLLECTION_ROW_COUNT_EXCEEDED:${unitId}:${collectionObj.rows.length}:${expectedRootCount}`);
    }
    for (const row of collectionObj.rows) {
      validateCompactRowBound(row);
    }
    const headerBuf = serializeCompactCanonical({ ...collectionObj, rows: [] });
    check(
      headerBuf.length <= OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes,
      `COLLECTION_HEADER_CAP_EXCEEDED:${unitId}:${headerBuf.length}`
    );
    const buf = serializeCompactCanonical(collectionObj);
    const totalCap = collectionObj.rows.length * OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact + OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes;
    check(buf.length <= totalCap, `COLLECTION_TOTAL_CAP_EXCEEDED:${unitId}:${buf.length}:${totalCap}`);
    reserveBytes(buf.length * 2, `COLLECTION:${unitId}`);
    const safe = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = `captures/${safe}.collection.json`;
    const absPath = path.resolve(studyDir, relPath);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    return freeze({ relPath, absPath, ...written });
  }

  function writeMonitorLog(unitId, samples) {
    check(Array.isArray(samples), `MONITOR_SAMPLES_INVALID:${unitId}`);
    check(
      samples.length <= RULES.maxMonitorSamples &&
        samples.length <= OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture,
      `MONITOR_SAMPLE_COUNT_EXCEEDED:${unitId}:${samples.length}`
    );
    const lines = [];
    let totalBytes = 0;
    for (const s of samples) {
      const b = validateCompactMonitorBound(s);
      lines.push(JSON.stringify(canonical(s)) + '\n');
      totalBytes += b;
    }
    const maxLogBytes = OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture * OPTION_C_SCHEMA_BOUNDS.maxMonitorBytesCompact;
    check(totalBytes <= maxLogBytes, `MONITOR_LOG_CAP_EXCEEDED:${unitId}:${totalBytes}:${maxLogBytes}`);
    const buf = Buffer.from(lines.join(''), 'utf8');
    reserveBytes(buf.length * 2, `MONITOR:${unitId}`);
    const safe = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = `monitors/${safe}.monitor.ndjson`;
    const absPath = path.resolve(studyDir, relPath);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    return freeze({ relPath, absPath, sampleCount: samples.length, ...written });
  }

  function createBoundedStdoutWriter(unitId, { expectedRootCount, maxRowBytesCompact = OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact } = {}) {
    check(Number.isInteger(expectedRootCount) && expectedRootCount >= 0 && expectedRootCount <= RULES.maxRoots, `STDOUT_EXPECTED_ROOTS_INVALID:${unitId}`);
    const safe = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const dir = path.join(studyDir, 'tmp-stdout');
    assertAncestorChainSafe(dir, fsOps);
    fsOps.mkdirSync(dir, { recursive: true });
    const absPath = path.join(dir, `${safe}.stdout.ndjson`);
    const maxTotalBytes = expectedRootCount * maxRowBytesCompact;
    const fd = fsOps.openSync(absPath, 'wx');
    let linesWritten = 0;
    let bytesWritten = 0;
    let closed = false;
    let disposed = false;

    function writeRow(row) {
      check(!closed && !disposed, `STDOUT_WRITER_CLOSED:${unitId}`);
      check(linesWritten + 1 <= expectedRootCount, `STDOUT_ROW_COUNT_EXCEEDED:${unitId}:${linesWritten + 1}:${expectedRootCount}`);
      const lineBytes = validateCompactRowBound(row, maxRowBytesCompact);
      check(bytesWritten + lineBytes <= maxTotalBytes, `STDOUT_BYTE_BOUND_EXCEEDED:${unitId}:${bytesWritten + lineBytes}:${maxTotalBytes}`);
      reserveBytes(lineBytes, `STDOUT_LINE:${unitId}`);
      const buf = serializeCompactCanonical(row);
      fsOps.writeSync(fd, buf);
      linesWritten++;
      bytesWritten += buf.length;
      return buf.length;
    }

    function close() {
      if (!closed) {
        fsOps.fsyncSync(fd);
        fsOps.closeSync(fd);
        closed = true;
      }
      return freeze({ absPath, linesWritten, bytesWritten });
    }

    function disposeAfterVerifiedCommit({ collectionPath, expectedCollectionSha256 }) {
      check(closed, `STDOUT_MUST_BE_CLOSED_BEFORE_DISPOSE:${unitId}`);
      check(typeof collectionPath === 'string' && fsOps.existsSync(collectionPath), `COLLECTION_MISSING_FOR_STDOUT_DISPOSE:${unitId}`);
      const actualSha = sha256File(collectionPath);
      check(actualSha === expectedCollectionSha256, `COLLECTION_HASH_MISMATCH_FOR_STDOUT_DISPOSE:${unitId}`);
      if (!disposed && fsOps.existsSync(absPath)) {
        fsOps.unlinkSync(absPath);
        disposed = true;
      }
      return freeze({ disposed: true, verifiedCollectionSha256: actualSha });
    }

    return freeze({ absPath, writeRow, close, disposeAfterVerifiedCommit, getStats: () => freeze({ linesWritten, bytesWritten, maxTotalBytes, closed, disposed }) });
  }

  function writeAdmittedRoleMarker(roleKey, { slotId, invocationId, packetSha256 }) {
    check(typeof roleKey === 'string' && roleKey.length > 0, 'ADMITTED_ROLE_KEY_INVALID');
    const dir = path.join(studyDir, 'admitted');
    assertAncestorChainSafe(dir, fsOps);
    fsOps.mkdirSync(dir, { recursive: true });
    const filename = `${hash({ roleKey }).slice(0, 24)}.admitted.json`;
    const absPath = path.join(dir, filename);
    const buf = serializeCompactCanonical({
      format: 'RL_SV_CONFIRMATORY_ADMITTED_ROLE_R1',
      roleKey,
      slotId,
      invocationId,
      packetSha256,
    });
    check(buf.length <= ADMITTED_MARKER_MAX_BYTES, `ADMITTED_MARKER_CAP_EXCEEDED:${roleKey}:${buf.length}`);
    reserveBytes(buf.length, `ADMITTED:${roleKey}`);
    let fd;
    try {
      fd = fsOps.openSync(absPath, 'wx');
      fsOps.writeSync(fd, buf);
      fsOps.fsyncSync(fd);
    } catch (err) {
      if (err && err.code === 'EEXIST') throw new Error(`ROLE_ALREADY_ADMITTED:${roleKey}`);
      throw err;
    } finally {
      if (fd != null) fsOps.closeSync(fd);
    }
    return freeze({ absPath, filename, byteLength: buf.length, sha256: sha256Buffer(buf) });
  }

  function clearAdmittedRoleMarker(roleKey) {
    const filename = `${hash({ roleKey }).slice(0, 24)}.admitted.json`;
    const absPath = path.join(studyDir, 'admitted', filename);
    const recPath = path.join(studyDir, 'records', `${hash({ roleKey }).slice(0, 24)}.json`);
    check(fsOps.existsSync(recPath), `CANNOT_CLEAR_ADMITTED_WITHOUT_DURABLE_RECORD:${roleKey}`);
    if (fsOps.existsSync(absPath)) fsOps.unlinkSync(absPath);
    return true;
  }

  function scanAndVerifyPersistedOfflineStore({
    expectedRolesMap,
    expectedPacketSha256,
    expectedFitHashByTierFamily = null,
    allowedSlotIds = null,
  }) {
    check(expectedRolesMap instanceof Map && expectedRolesMap.size === 252, 'EXPECTED_ROLES_MAP_252_REQUIRED');
    const recordsDir = path.join(studyDir, 'records');
    const admittedDir = path.join(studyDir, 'admitted');
    const retainedByRoleKey = new Map();
    const successRoleKeys = new Set();
    const errorRoleKeys = new Set();
    const unresolvedInterruptedRoleKeys = new Set();
    let totalPersistedRecordBytes = 0;

    if (fsOps.existsSync(recordsDir)) {
      const dirStat = fsOps.lstatSync(recordsDir);
      check(dirStat.isDirectory() && !dirStat.isSymbolicLink(), 'RECORDS_DIR_UNSAFE');
      const entries = fsOps.readdirSync(recordsDir).sort();
      for (const name of entries) {
        const full = path.join(recordsDir, name);
        const st = fsOps.lstatSync(full);
        check(!st.isSymbolicLink() && st.isFile(), `RECORDS_STRAY_OR_UNSAFE_ENTRY:${name}`);
        check(/^[a-f0-9]{24}\.json$/.test(name), `RECORDS_UNEXPECTED_FILENAME:${name}`);
        check(st.size <= RULES.maxResultBytes, `RECORD_EXCEEDS_ENGINE_RESULT_CAP:${name}:${st.size}`);
        check(st.size <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes, `RECORD_EXCEEDS_SCHEMA_CAP:${name}:${st.size}`);
        const raw = fsOps.readFileSync(full, 'utf8');
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new Error(`RECORD_MALFORMED_JSON:${name}`);
        }
        check(parsed && typeof parsed === 'object', `RECORD_OBJECT_INVALID:${name}`);
        check(parsed.format === OFFLINE_RECORD_FORMAT, `RECORD_FORMAT_INVALID:${name}`);
        check(parsed.version === CONFIRMATORY_VERSION, `RECORD_VERSION_INVALID:${name}`);
        check(parsed.packetSha256 === expectedPacketSha256, `RECORD_PACKET_SHA_MISMATCH:${name}`);
        check(typeof parsed.roleKey === 'string', `RECORD_ROLE_KEY_MISSING:${name}`);
        const expectedFilename = `${hash({ roleKey: parsed.roleKey }).slice(0, 24)}.json`;
        check(name === expectedFilename, `RECORD_FILENAME_ROLE_MISMATCH:${name}`);
        const expRole = expectedRolesMap.get(parsed.roleKey);
        check(expRole != null, `RECORD_UNEXPECTED_ROLE:${parsed.roleKey}`);
        check(!retainedByRoleKey.has(parsed.roleKey), `RECORD_DUPLICATE_ROLE:${parsed.roleKey}`);
        for (const [k, v] of Object.entries(expRole)) {
          check(parsed[k] === v, `RECORD_ROLE_FIELD_MISMATCH:${parsed.roleKey}:${k}`);
        }
        if (allowedSlotIds != null) {
          check(allowedSlotIds.includes(parsed.slotId), `RECORD_SLOT_ID_UNEXPECTED:${parsed.roleKey}:${parsed.slotId}`);
        }
        if (expectedFitHashByTierFamily != null) {
          const fk = `${parsed.fitTier}|${parsed.family}`;
          if (expectedFitHashByTierFamily[fk] != null) {
            check(parsed.fitHash === expectedFitHashByTierFamily[fk], `RECORD_FIT_HASH_MISMATCH:${parsed.roleKey}`);
          }
        }
        const { recordHash, ...body } = parsed;
        check(typeof recordHash === 'string' && /^[a-f0-9]{64}$/.test(recordHash), `RECORD_HASH_MISSING:${parsed.roleKey}`);
        check(hash(body) === recordHash, `RECORD_HASH_MISMATCH:${parsed.roleKey}`);
        check(parsed.status === 'SUCCESS' || parsed.status === 'ERROR', `RECORD_STATUS_INVALID:${parsed.roleKey}:${parsed.status}`);
        if (parsed.status === 'SUCCESS') {
          check(typeof parsed.inputHash === 'string' && /^[a-f0-9]{64}$/.test(parsed.inputHash), `RECORD_SUCCESS_INPUT_HASH_INVALID:${parsed.roleKey}`);
          check(parsed.metrics != null && typeof parsed.metrics === 'object', `RECORD_SUCCESS_METRICS_MISSING:${parsed.roleKey}`);
          check(parsed.errorCode === null, `RECORD_SUCCESS_HAS_ERROR_CODE:${parsed.roleKey}`);
          successRoleKeys.add(parsed.roleKey);
        } else {
          check(typeof parsed.errorCode === 'string' && parsed.errorCode.length > 0, `RECORD_ERROR_CODE_MISSING:${parsed.roleKey}`);
          errorRoleKeys.add(parsed.roleKey);
        }
        retainedByRoleKey.set(parsed.roleKey, freeze({ ...parsed, byteLength: st.size, filename: name }));
        totalPersistedRecordBytes += st.size;
      }
    }

    if (fsOps.existsSync(admittedDir)) {
      const dirStat = fsOps.lstatSync(admittedDir);
      check(dirStat.isDirectory() && !dirStat.isSymbolicLink(), 'ADMITTED_DIR_UNSAFE');
      for (const name of fsOps.readdirSync(admittedDir).sort()) {
        const full = path.join(admittedDir, name);
        const st = fsOps.lstatSync(full);
        check(!st.isSymbolicLink() && st.isFile(), `ADMITTED_STRAY_OR_UNSAFE_ENTRY:${name}`);
        check(/^[a-f0-9]{24}\.admitted\.json$/.test(name), `ADMITTED_UNEXPECTED_FILENAME:${name}`);
        check(st.size <= ADMITTED_MARKER_MAX_BYTES, `ADMITTED_MARKER_SIZE_INVALID:${name}`);
        let parsed;
        try {
          parsed = JSON.parse(fsOps.readFileSync(full, 'utf8'));
        } catch {
          throw new Error(`ADMITTED_MARKER_MALFORMED_JSON:${name}`);
        }
        check(parsed?.format === 'RL_SV_CONFIRMATORY_ADMITTED_ROLE_R1', `ADMITTED_MARKER_FORMAT_INVALID:${name}`);
        check(parsed.packetSha256 === expectedPacketSha256, `ADMITTED_MARKER_PACKET_MISMATCH:${name}`);
        const expName = `${hash({ roleKey: parsed.roleKey }).slice(0, 24)}.admitted.json`;
        check(name === expName && expectedRolesMap.has(parsed.roleKey), `ADMITTED_MARKER_ROLE_INVALID:${name}`);
        if (!retainedByRoleKey.has(parsed.roleKey)) {
          unresolvedInterruptedRoleKeys.add(parsed.roleKey);
        }
      }
    }

    const retainedRoleKeys = new Set(retainedByRoleKey.keys());
    const missingRoleCount = 252 - retainedByRoleKey.size;
    const storeRecordsHash = hash(
      [...retainedByRoleKey.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => ({ roleKey: k, status: v.status, recordHash: v.recordHash, slotId: v.slotId }))
    );

    return freeze({
      retainedByRoleKey,
      retainedRoleKeys,
      successRoleKeys,
      errorRoleKeys,
      unresolvedInterruptedRoleKeys,
      persistedTotalCount: retainedByRoleKey.size,
      persistedSuccessCount: successRoleKeys.size,
      persistedErrorCount: errorRoleKeys.size,
      unresolvedInterruptedCount: unresolvedInterruptedRoleKeys.size,
      missingRoleCount,
      totalPersistedRecordBytes,
      storeRecordsHash,
    });
  }

  function getInvocationMetadataBytes(unitId, invocationId) {
    const safeUnit = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeInv = invocationId.replace(/[^a-zA-Z0-9._-]/g, '_');
    let total = 0;
    const attPath = path.join(studyDir, 'attempts', `attempt.${safeUnit}.json`);
    if (fsOps.existsSync(attPath)) {
      try {
        const a = JSON.parse(fsOps.readFileSync(attPath, 'utf8'));
        if (a?.invocationId === invocationId) total += fsOps.statSync(attPath).size;
      } catch { /* ignore unreadable */ }
    }
    const txPath = path.join(studyDir, 'process-evidence', `${safeUnit}.process-transcript.json`);
    if (fsOps.existsSync(txPath)) {
      try {
        const t = JSON.parse(fsOps.readFileSync(txPath, 'utf8'));
        if (t?.invocationId === invocationId) total += fsOps.statSync(txPath).size;
      } catch { /* ignore unreadable */ }
    }
    const rejPath = path.join(studyDir, 'process-evidence', 'rejected', `${safeUnit}.rejected-${safeInv}.json`);
    if (fsOps.existsSync(rejPath)) total += fsOps.statSync(rejPath).size;
    return total;
  }

  function consumeUnitAttemptAtomic(unitId, { invocationId, packetSha256, receiptSha256, startedAt, executionMode = 'AUTHORIZED_CONFIRMATORY' }) {
    check(typeof invocationId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(invocationId), 'INVOCATION_ID_INVALID');
    const safeName = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const attemptDir = path.join(studyDir, 'attempts');
    const attemptPath = path.join(attemptDir, `attempt.${safeName}.json`);
    assertAncestorChainSafe(attemptDir, fsOps);
    fsOps.mkdirSync(attemptDir, { recursive: true });
    let fd;
    try {
      fd = fsOps.openSync(attemptPath, 'wx');
    } catch (err) {
      if (err && err.code === 'EEXIST') throw new Error(`UNIT_ATTEMPT_ALREADY_CONSUMED:${unitId}`);
      throw err;
    }
    const record = {
      format: 'RL_SV_CONFIRMATORY_ATTEMPT_R1',
      unitId,
      invocationId,
      packetSha256,
      receiptSha256,
      startedAt,
      executionMode,
      attemptConsumed: true,
      automaticRetry: false,
    };
    const buf = serializeCompactCanonical(record);
    check(
      buf.length <= OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation,
      `INVOCATION_METADATA_CAP_EXCEEDED:${unitId}:${buf.length}`
    );
    try {
      fsOps.writeSync(fd, buf);
      fsOps.fsyncSync(fd);
    } finally {
      fsOps.closeSync(fd);
    }
    return freeze({ attemptPath, sha256: sha256Buffer(buf), byteLength: buf.length, record });
  }

  function writeCompactArtifact(relPath, obj, { reserve = true, tempOverheadMultiplier = 2 } = {}) {
    const absPath = path.resolve(studyDir, relPath);
    check(absPath.startsWith(path.resolve(studyDir) + path.sep), 'ARTIFACT_PATH_TRAVERSAL');
    const buf = serializeCompactCanonical(obj);
    if (reserve) reserveBytes(buf.length * tempOverheadMultiplier, `ARTIFACT:${relPath}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    return freeze({ relPath, absPath, ...written });
  }

  function writeProcessTranscript(unitId, invocationId, transcript, { attemptConsumedByThisInvocation }) {
    const safeUnit = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeInv = invocationId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = attemptConsumedByThisInvocation
      ? path.join('process-evidence', `${safeUnit}.process-transcript.json`)
      : path.join('process-evidence', 'rejected', `${safeUnit}.rejected-${safeInv}.json`);
    const absPath = path.resolve(studyDir, relPath);
    if (attemptConsumedByThisInvocation && fsOps.existsSync(absPath)) {
      throw new Error(`PROCESS_TRANSCRIPT_ALREADY_EXISTS:${unitId}`);
    }
    const buf = serializeCompactCanonical({
      ...transcript,
      unitId,
      invocationId,
      attemptConsumedByThisInvocation,
      transcriptKind: attemptConsumedByThisInvocation ? 'CONSUMED_ATTEMPT' : 'REJECTED_PREFLIGHT',
    });
    const priorMeta = getInvocationMetadataBytes(unitId, invocationId);
    check(
      priorMeta + buf.length <= OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation,
      `INVOCATION_METADATA_CAP_EXCEEDED:${unitId}:${priorMeta + buf.length}`
    );
    reserveBytes(buf.length * 2, `TRANSCRIPT:${relPath}`);
    return writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
  }

  function verifyStudyIntegrity() {
    const totalBytes = getTotalBytesUsed();
    check(totalBytes <= maxNewStudyBytes, `STUDY_BYTE_CAP_EXCEEDED:${totalBytes}:${maxNewStudyBytes}`);
    return freeze({ verified: true, totalBytes, capBytes: maxNewStudyBytes });
  }

  return freeze({
    studyDir,
    getTotalBytesUsed,
    reserveBytes,
    reserveForPhysicalUnit,
    reserveForOfflineUnit,
    writeOfflineRecord,
    writePhysicalPlan,
    writePhysicalCollection,
    writeMonitorLog,
    createBoundedStdoutWriter,
    writeAdmittedRoleMarker,
    clearAdmittedRoleMarker,
    scanAndVerifyPersistedOfflineStore,
    consumeUnitAttemptAtomic,
    writeCompactArtifact,
    writeProcessTranscript,
    verifyStudyIntegrity,
  });
}

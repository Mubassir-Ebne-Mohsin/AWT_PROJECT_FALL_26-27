import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLivePinQualificationProof } from './stage4-qualification-pins.mjs';
import { assertAncestorChainSafe } from '../service-variability-followup-exec-r1/fs-store.mjs';
import { monitorSchema, rootSchema } from '../service-variability-r2/contract.mjs';
import { uniform } from '../service-variability-r2/plan.mjs';
import {
  ADMITTED_MARKER_MAX_BYTES,
  AUTHORITATIVE_COMMIT_POINT,
  COLLECTION_PIN_CONTRACT_VERSION,
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  CONTINUATION_GRANT_FORMAT,
  FAILURE_EVIDENCE_RESERVE_BYTES,
  FINALIZATION_CONFLICT_FORMAT,
  FINALIZATION_RECORD_FORMAT,
  OBSERVER_ACK_FORMAT,
  OFFLINE_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  PIN_INTACT_OK_TOKEN,
  RAW_RESERVATION_FORMAT,
  RAW_RESERVATION_MAX_BYTES,
  RULES,
  STUDY_LOCK_MAX_BYTES,
  TRANSCRIPT_FORMAT,
  canonical,
  check,
  freeze,
  hash,
  loadAndVerifyConfirmatoryDesign,
  sha256File,
  validateConfirmatoryOfflineRecordEnvelope,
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

function readAllFromFd(fd, fsOps = fs) {
  const chunks = [];
  let total = 0;
  let pos = 0;
  const buf = Buffer.allocUnsafe(65536);
  while (true) {
    const n = fsOps.readSync(fd, buf, 0, buf.length, pos);
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
    total += n;
    pos += n;
  }
  return total === 0 ? Buffer.alloc(0) : Buffer.concat(chunks, total);
}

function sameFileIdentity(a, b) {
  return (
    a != null &&
    b != null &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size
  );
}

/**
 * Direct lstatSync existence probe that distinguishes confirmed ENOENT from transient or fatal I/O errors.
 * Never converts EIO/EACCES/EBUSY or injected lookup errors into `false`.
 */
function statIfPresent(absPath, fsOps = fs) {
  try {
    return { exists: true, stat: fsOps.lstatSync(absPath) };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, stat: null };
    }
    throw err;
  }
}

function writeAllSync(fd, buf, fsOps = fs, label = 'WRITE') {
  let offset = 0;
  while (offset < buf.length) {
    const written = fsOps.writeSync(fd, buf, offset, buf.length - offset);
    check(
      Number.isInteger(written) && written > 0,
      `SHORT_WRITE:${label}:written=${written}:offset=${offset}:expected=${buf.length}`
    );
    offset += written;
  }
  return offset;
}

function writeAtomicBuffer(absPath, buf, { fsOps = fs, beforeRenameHook = null, preCommitDeadlineCheck = null } = {}) {
  const dir = path.dirname(absPath);
  assertAncestorChainSafe(dir, fsOps);
  fsOps.mkdirSync(dir, { recursive: true });
  const tmpPath = `${absPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  let fd;
  try {
    fd = fsOps.openSync(tmpPath, 'wx');
    writeAllSync(fd, buf, fsOps, path.basename(absPath));
    fsOps.fsyncSync(fd);
    fsOps.closeSync(fd);
    fd = null;
    if (typeof beforeRenameHook === 'function') beforeRenameHook(absPath, tmpPath);
    if (typeof preCommitDeadlineCheck === 'function') preCommitDeadlineCheck(absPath, tmpPath);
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
  const failurePathPeaksByScenario = Object.fromEntries(
    [['25/25', 25, 25], ['22/22', 22, 22], ['20/20', 20, 20], ['20/25', 20, 25], ['25/20', 25, 20], ['15/15', 15, 15]].map(
      ([label, meanC, meanV]) => [label, computeFailurePathPeakScenario(design, meanC, meanV, capBytes, bounds)]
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
    failurePathPeaksByScenario,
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
  const LOCK = STUDY_LOCK_MAX_BYTES;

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
      track(`${u.unitId}:plan`, running + LOCK + gp.serializedBytes * 2);
      track(`${u.unitId}:capture`, running + LOCK + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL);
      running += gp.serializedBytes + MON + colBytes;
    }
    track(`${batchId}:meta`, running + LOCK + META * 2 + FAIL);
    running += META;
  }

  const fitC = makeSyntheticPlanningFit('C', meanC);
  const fitV = makeSyntheticPlanningFit('V', meanV);
  const ho = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC: fitC, lockedFitV: fitV });
  for (const batchId of ['heldout-1', 'heldout-2', 'heldout-3']) {
    for (const gp of ho.orderedPlans.filter(x => x.batchId === batchId)) {
      const colBytes = gp.arrivalCount * ROW + HDR;
      track(`${gp.unitId}:plan`, running + LOCK + gp.serializedBytes * 2);
      track(`${gp.unitId}:capture`, running + LOCK + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL);
      running += gp.serializedBytes + MON + colBytes;
    }
    track(`${batchId}:meta`, running + LOCK + META * 2 + FAIL);
    running += META;
  }

  for (let i = 0; i < 252; i++) {
    track(`offline-rec-${i + 1}`, running + LOCK + ADM + OFF * 2 + FAIL);
    running += OFF;
  }
  for (let sl = 1; sl <= 2; sl++) {
    // At most one new 512-byte admitted marker can remain on disk if clearAdmittedRoleMarker fails
    // on the slot's last processed role before final slot metadata (META * 2 + FAIL) is written.
    track(`offline-slot-${sl}:meta`, running + LOCK + ADM + META * 2 + FAIL);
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
 * Worst-case failure-path storage scenario across all 26 captures + 252 offline records:
 * accounts for simultaneous committed collection + retained/uncertain raw stdout + LOCK + META*2 + FAIL.
 */
function computeFailurePathPeakScenario(design, meanC, meanV, capBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes, bounds = OPTION_C_SCHEMA_BOUNDS) {
  const fitPlan = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: meanC, V: meanV } });
  const ROW = bounds.maxRowBytesCompact;
  const MON = bounds.maxMonitorSamplesPerCapture * bounds.maxMonitorBytesCompact;
  const HDR = bounds.maxCaptureHeaderBytes;
  const META = bounds.maxMetadataBytesPerInvocation;
  const OFF = bounds.maxConfirmatoryOfflineRecordBytes;
  const FAIL = FAILURE_EVIDENCE_RESERVE_BYTES;
  const ADM = ADMITTED_MARKER_MAX_BYTES;
  const LOCK = STUDY_LOCK_MAX_BYTES;

  let running = 0;
  let worstFailurePeak = 0;
  let worstFailureStep = 'INIT';
  const track = (step, candidatePeak) => {
    if (candidatePeak > worstFailurePeak) {
      worstFailurePeak = candidatePeak;
      worstFailureStep = step;
    }
  };

  for (const batchId of ['fit-1', 'fit-2']) {
    for (const u of fitPlan.fitUnits.filter(x => x.batchId === batchId)) {
      const gp = generateConfirmatoryCapturePlan(u, null);
      const colBytes = gp.arrivalCount * ROW + HDR;
      const rawMaxBytes = gp.arrivalCount * ROW;
      // Worst case: committed collection + retained/uncertain raw copy + active lock + batch metadata (2x atomic) + failure reserve
      track(`${u.unitId}:retained-raw-plus-meta`, running + LOCK + gp.serializedBytes + MON + colBytes + rawMaxBytes + META * 2 + FAIL);
      running += gp.serializedBytes + MON + colBytes;
    }
    running += META;
  }

  const fitC = makeSyntheticPlanningFit('C', meanC);
  const fitV = makeSyntheticPlanningFit('V', meanV);
  const ho = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC: fitC, lockedFitV: fitV });
  for (const batchId of ['heldout-1', 'heldout-2', 'heldout-3']) {
    for (const gp of ho.orderedPlans.filter(x => x.batchId === batchId)) {
      const colBytes = gp.arrivalCount * ROW + HDR;
      const rawMaxBytes = gp.arrivalCount * ROW;
      track(`${gp.unitId}:retained-raw-plus-meta`, running + LOCK + gp.serializedBytes + MON + colBytes + rawMaxBytes + META * 2 + FAIL);
      running += gp.serializedBytes + MON + colBytes;
    }
    running += META;
  }

  for (let i = 0; i < 252; i++) {
    track(`offline-rec-${i + 1}:fail-plus-meta`, running + LOCK + ADM + OFF * 2 + META * 2 + FAIL);
    running += OFF;
  }
  for (let sl = 1; sl <= 2; sl++) {
    track(`offline-slot-${sl}:fail-plus-meta`, running + LOCK + ADM + META * 2 + FAIL);
    running += META;
  }

  return freeze({
    meanC,
    meanV,
    worstFailurePeakBytes: worstFailurePeak,
    worstFailurePeakMiB: Number((worstFailurePeak / 1048576).toFixed(2)),
    headroomBytes: Math.max(0, capBytes - worstFailurePeak),
    shortfallBytes: Math.max(0, worstFailurePeak - capBytes),
    admitted: worstFailurePeak <= capBytes,
    worstFailureStep,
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

  const currentBytes = typeof store.getEffectiveChargedBytes === 'function'
    ? store.getEffectiveChargedBytes()
    : store.getTotalBytesUsed();
  const lockDelta = typeof store.hasStudyLock === 'function' && store.hasStudyLock() ? 0 : STUDY_LOCK_MAX_BYTES;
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
    track(`${unit.unitId}:plan`, running + lockDelta + gp.serializedBytes * 2);
    track(`${unit.unitId}:capture`, running + lockDelta + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL);
    running += gp.serializedBytes + MON + colBytes;
  }
  for (let b = 0; b < remainingFitBatches; b++) {
    track(`fit-batch-meta-${b + 1}`, running + lockDelta + META * 2 + FAIL);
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
 * Exact execution-order storage admission for the entire remaining study from DURABLE PERSISTED FIT EVIDENCE.
 * - ALWAYS loads and verifies all 8 fit segments from durable study evidence (fit-1 & fit-2 attempts,
 *   verified transcripts, and exact capture file SHA-256 hashes). Never trusts caller hashes or optional segments.
 * - Independently reconstructs both 4x pooled fits and compares FULL canonical bodies & hashes if caller passes fits/segments.
 * - Generates all 18 held-out plans using ONLY the independently reconstructed fits.
 * - Separates immutable planIdentityHash from changing disk usage / remaining-work admissionHash.
 * - Does NOT enforce a hard-coded 22 ms cutoff, clamp means, renormalize loads, or change seeds/windows.
 */
export function verifyAndAdmitRemainingStudyStorage({
  store,
  design,
  fitSegmentsC = null,
  fitSegmentsV = null,
  lockedFitC = null,
  lockedFitV = null,
  remainingPhysicalBatchIds = ['heldout-1', 'heldout-2', 'heldout-3'],
  remainingOfflineSlots = 2,
  verifiedPersistedOfflineCount = 0,
  packetSha256,
  isDryRunForTestOnly = false,
  allowedActiveLockInvocationId = null,
  capBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
  bounds = OPTION_C_SCHEMA_BOUNDS,
}) {
  check(store && typeof store.getTotalBytesUsed === 'function', 'STORE_REQUIRED');
  check(typeof store.loadAndVerifyPersistedFitSegments === 'function', 'STORE_FIT_LOADER_REQUIRED');
  check(typeof packetSha256 === 'string' && /^[a-f0-9]{64}$/.test(packetSha256), 'ADMISSION_PACKET_SHA_REQUIRED');
  check(design && design.seedPolicy && design.physicalPlan, 'CONFIRMATORY_DESIGN_REQUIRED');
  check(Array.isArray(remainingPhysicalBatchIds), 'REMAINING_BATCH_IDS_INVALID');
  check(Number.isInteger(remainingOfflineSlots) && remainingOfflineSlots >= 0 && remainingOfflineSlots <= 2, 'REMAINING_OFFLINE_SLOTS_INVALID');
  check(Number.isInteger(verifiedPersistedOfflineCount) && verifiedPersistedOfflineCount >= 0 && verifiedPersistedOfflineCount <= 252, 'PERSISTED_OFFLINE_COUNT_INVALID');

  // ALWAYS reconstruct both 4x pooled fits independently from verified durable on-disk fit evidence.
  const persisted = store.loadAndVerifyPersistedFitSegments({
    expectedPacketSha256: packetSha256,
    isDryRunForTestOnly,
    allowedActiveLockInvocationId,
  });
  const reconstructedFitC = persisted.reconstructedFitC;
  const reconstructedFitV = persisted.reconstructedFitV;

  // If caller also supplied segments, require exact canonical equality with persisted segments.
  if (fitSegmentsC != null) {
    const callerC = buildLockedPooledFit(fitSegmentsC, 'C');
    check(callerC.fitHash === reconstructedFitC.fitHash, 'CALLER_FIT_SEGMENTS_MISMATCH_DISK:C');
  }
  if (fitSegmentsV != null) {
    const callerV = buildLockedPooledFit(fitSegmentsV, 'V');
    check(callerV.fitHash === reconstructedFitV.fitHash, 'CALLER_FIT_SEGMENTS_MISMATCH_DISK:V');
  }

  // If caller supplied fit objects, verify BOTH fitHash AND complete canonical body against reconstruction.
  if (lockedFitC != null) {
    check(lockedFitC.fitHash === reconstructedFitC.fitHash, 'LOCKED_FIT_C_HASH_MISMATCH');
    check(
      JSON.stringify(canonical(lockedFitC)) === JSON.stringify(canonical(reconstructedFitC)),
      'LOCKED_FIT_C_BODY_MISMATCH'
    );
  }
  if (lockedFitV != null) {
    check(lockedFitV.fitHash === reconstructedFitV.fitHash, 'LOCKED_FIT_V_HASH_MISMATCH');
    check(
      JSON.stringify(canonical(lockedFitV)) === JSON.stringify(canonical(reconstructedFitV)),
      'LOCKED_FIT_V_BODY_MISMATCH'
    );
  }

  // Derive rates, arrivals, and serialized plans STRICTLY from independently reconstructed fits.
  const heldoutPlans = generateAllHeldoutPlansFromLockedFits(design, {
    lockedFitC: reconstructedFitC,
    lockedFitV: reconstructedFitV,
  });

  const ROW = bounds.maxRowBytesCompact;
  const MON = bounds.maxMonitorSamplesPerCapture * bounds.maxMonitorBytesCompact;
  const HDR = bounds.maxCaptureHeaderBytes;
  const META = bounds.maxMetadataBytesPerInvocation;
  const OFF = bounds.maxConfirmatoryOfflineRecordBytes;
  const FAIL = FAILURE_EVIDENCE_RESERVE_BYTES;
  const ADM = ADMITTED_MARKER_MAX_BYTES;
  const lockDelta = typeof store.hasStudyLock === 'function' && store.hasStudyLock() ? 0 : STUDY_LOCK_MAX_BYTES;

  const currentBytes = typeof store.getEffectiveChargedBytes === 'function'
    ? store.getEffectiveChargedBytes()
    : store.getTotalBytesUsed();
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
      track(`${gp.unitId}:plan`, running + lockDelta + gp.serializedBytes * 2, running);
      const capturePeak = running + lockDelta + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL;
      running += gp.serializedBytes + MON + colBytes;
      track(`${gp.unitId}:capture`, capturePeak, running);
    }
    const metaPeak = running + lockDelta + META * 2 + FAIL;
    running += META;
    track(`${batchId}:meta`, metaPeak, running);
  }

  const remainingOfflineRecords = 252 - verifiedPersistedOfflineCount;
  for (let i = 0; i < remainingOfflineRecords; i++) {
    const recPeak = running + lockDelta + ADM + OFF * 2 + FAIL;
    running += OFF;
    track(`offline-rec-${verifiedPersistedOfflineCount + i + 1}`, recPeak, running);
  }
  const finalMarkerAllowance = remainingOfflineRecords > 0 ? ADM : 0;
  for (let sl = 0; sl < remainingOfflineSlots; sl++) {
    const slotPeak = running + lockDelta + finalMarkerAllowance + META * 2 + FAIL;
    running += META;
    track(`offline-slot-meta-${sl + 1}`, slotPeak, running);
  }

  const admitted = peak <= capBytes;
  const planIdentityBody = {
    packetSha256,
    studyDir: store.studyDir,
    fitEvidenceHash: persisted.fitEvidenceHash,
    lockedFitCHash: reconstructedFitC.fitHash,
    lockedFitVHash: reconstructedFitV.fitHash,
    lockedFitCTotalMeanMs: reconstructedFitC.totalMeanMs,
    lockedFitVTotalMeanMs: reconstructedFitV.totalMeanMs,
    aggregatePlanHash: heldoutPlans.aggregatePlanHash,
    exactHeldoutPlanHashes: heldoutPlans.planHashesByCellId,
  };
  const planIdentityHash = hash(planIdentityBody);
  const admissionBody = {
    ...planIdentityBody,
    planIdentityHash,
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
    reconstructedFitC,
    reconstructedFitV,
    heldoutPlans,
    stepTrace,
  });
}

export function assertOfflineRecordBufferWithinCaps(
  buf,
  roleKey = 'UNKNOWN',
  maxOfflineRecordBytes = OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes
) {
  check(Buffer.isBuffer(buf), `OFFLINE_RECORD_BUFFER_INVALID:${roleKey}`);
  check(buf.length <= RULES.maxResultBytes, `OFFLINE_RECORD_EXCEEDS_ENGINE_RESULT_CAP:${roleKey}:${buf.length}`);
  check(
    buf.length <= maxOfflineRecordBytes,
    `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:${roleKey}:${buf.length}:${maxOfflineRecordBytes}`
  );
  return buf.length;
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

// Module-private registry of trusted pin providers. No live Win32 provider is registered
// because native Windows CreateFileW(FILE_SHARE_READ) qualification remains open and disconnected.
const TRUSTED_PIN_PROVIDERS = new WeakMap();

/**
 * Registers a Windows pin-bridge adapter in the module-private TRUSTED_PIN_PROVIDERS WeakMap.
 * Stage 4 allows liveWin32Qualified: true ONLY with verified Stage 2B qualification proof.
 */
export function registerWindowsPinBridgeProvider(provider, { studyDir, syntheticTestOnly = true, liveQualificationProof = null } = {}) {
  check(provider != null && typeof provider === 'object', 'PIN_PROVIDER_OBJECT_REQUIRED');
  check(typeof studyDir === 'string' && path.isAbsolute(studyDir), 'PIN_PROVIDER_STUDY_DIR_ABSOLUTE_REQUIRED');
  if (syntheticTestOnly === true) {
    TRUSTED_PIN_PROVIDERS.set(provider, freeze({
      studyDir: path.resolve(studyDir),
      syntheticTestOnly: true,
      liveWin32Qualified: false,
      duplicatesHandleIntoParent: true,
    }));
    return;
  }
  if (syntheticTestOnly !== false) {
    throw new Error('LIVE_PIN_PROVIDER_MODE_INVALID');
  }
  const existing = TRUSTED_PIN_PROVIDERS.get(provider);
  if (existing && existing.syntheticTestOnly === true) {
    throw new Error('PIN_PROVIDER_ALREADY_REGISTERED_SYNTHETIC');
  }
  if (provider.syntheticTestOnly !== false) {
    throw new Error('SYNTHETIC_PIN_PROVIDER_CANNOT_REGISTER_LIVE');
  }
  let verifiedProof;
  try {
    verifiedProof = validateLivePinQualificationProof(liveQualificationProof);
  } catch {
    throw new Error('LIVE_PIN_PROVIDER_QUALIFICATION_PROOF_INVALID');
  }
  TRUSTED_PIN_PROVIDERS.set(provider, freeze({
    studyDir: path.resolve(studyDir),
    syntheticTestOnly: false,
    liveWin32Qualified: true,
    duplicatesHandleIntoParent: true,
    stage2bVerificationSha256: verifiedProof.stage2bVerificationSha256,
  }));
}

const WRITE_OPEN_FLAG_PATTERN = /[wa+]/;
const WRITE_OPEN_FLAG_MASK =
  (fs.constants.O_WRONLY ?? 1) |
  (fs.constants.O_RDWR ?? 2) |
  (fs.constants.O_CREAT ?? 0) |
  (fs.constants.O_TRUNC ?? 0) |
  (fs.constants.O_APPEND ?? 0);

function isWriteOpenFlags(flags) {
  if (typeof flags === 'string') return WRITE_OPEN_FLAG_PATTERN.test(flags);
  if (typeof flags === 'number') return (flags & WRITE_OPEN_FLAG_MASK) !== 0;
  return false;
}

/**
 * Explicitly synthetic, disposable-test-only protected pin fixture that models kernel-equivalent
 * non-deletable AND non-writable collection locking inside the returned `fsOps` wrapper.
 * NEVER registered as liveWin32Qualified; rejected on live paths.
 */
export function createSyntheticProtectedPinFixture({
  studyDir,
  baseFs = fs,
  faultOptions = {},
} = {}) {
  check(typeof studyDir === 'string' && path.isAbsolute(studyDir), 'SYNTHETIC_PIN_STUDY_DIR_ABSOLUTE_REQUIRED');
  const resolvedStudyDir = path.resolve(studyDir);
  const activePins = new Map();
  const events = [];
  let pinCounter = 0;

  function assertNotPinned(p, op) {
    const resolved = path.resolve(String(p));
    if (activePins.has(resolved)) {
      events.push({ op, path: resolved, blocked: true });
      const err = new Error(`EBUSY:COLLECTION_PINNED_NON_DELETABLE_NON_WRITABLE:${op}:${resolved}`);
      err.code = 'EBUSY';
      throw err;
    }
  }

  const fsOps = {
    ...baseFs,
    openSync: (p, flags, mode) => {
      if (isWriteOpenFlags(flags)) assertNotPinned(p, 'openSync');
      return mode !== undefined ? baseFs.openSync(p, flags, mode) : baseFs.openSync(p, flags);
    },
    writeFileSync: (p, data, opts) => {
      assertNotPinned(p, 'writeFileSync');
      return opts !== undefined ? baseFs.writeFileSync(p, data, opts) : baseFs.writeFileSync(p, data);
    },
    appendFileSync: (p, data, opts) => {
      assertNotPinned(p, 'appendFileSync');
      return opts !== undefined ? baseFs.appendFileSync(p, data, opts) : baseFs.appendFileSync(p, data);
    },
    renameSync: (from, to) => {
      assertNotPinned(from, 'renameSync:from');
      assertNotPinned(to, 'renameSync:to');
      return baseFs.renameSync(from, to);
    },
    unlinkSync: (p) => {
      assertNotPinned(p, 'unlinkSync');
      events.push({ op: 'unlinkSync', path: path.resolve(String(p)), blocked: false, activePinCount: activePins.size });
      return baseFs.unlinkSync(p);
    },
    chmodSync: (p, mode) => {
      assertNotPinned(p, 'chmodSync');
      return baseFs.chmodSync(p, mode);
    },
    rmSync: (p, opts) => {
      assertNotPinned(p, 'rmSync');
      return opts !== undefined ? baseFs.rmSync(p, opts) : baseFs.rmSync(p);
    },
    truncateSync: (p, len) => {
      assertNotPinned(p, 'truncateSync');
      return len !== undefined ? baseFs.truncateSync(p, len) : baseFs.truncateSync(p);
    },
  };

  const collectionPinProvider = freeze({
    contractVersion: COLLECTION_PIN_CONTRACT_VERSION,
    guaranteesNonDeletableReadLock: true,
    guaranteesNonWritableReadLock: true,
    syntheticTestOnly: true,
    acquireReadPin: (canonicalColPath) => {
      const resolvedCol = path.resolve(String(canonicalColPath));
      check(resolvedCol.startsWith(resolvedStudyDir + path.sep), 'COLLECTION_PIN_PATH_OUTSIDE_STUDY');
      check(!activePins.has(resolvedCol), `COLLECTION_PIN_ALREADY_ACTIVE:${resolvedCol}`);
      const fd = baseFs.openSync(resolvedCol, 'r');
      const openStat = baseFs.fstatSync(fd, { bigint: true });
      check(openStat.isFile(), 'COLLECTION_PIN_TARGET_NOT_FILE');
      const pinId = `syn-pin-${++pinCounter}-${crypto.createHash('sha256').update(resolvedCol).digest('hex').slice(0, 12)}`;
      let released = false;
      activePins.set(resolvedCol, { pinId, fd, dev: openStat.dev, ino: openStat.ino, size: openStat.size });
      events.push({ op: 'acquireReadPin', pinId, path: resolvedCol });

      function assertPinIntact() {
        if (faultOptions.forcePinCheckThrow) {
          throw new Error(typeof faultOptions.forcePinCheckThrow === 'string' ? faultOptions.forcePinCheckThrow : 'SYNTHETIC_PIN_CHECK_THREW');
        }
        if (faultOptions.forcePinCheckReturnFalse) {
          return false;
        }
        if (faultOptions.forcePrematureRelease && !released) {
          release();
        }
        if (released) {
          return freeze({ intact: false, status: 'PIN_RELEASED', pinId, canonicalPath: resolvedCol, released: true });
        }
        const entry = activePins.get(resolvedCol);
        if (!entry || entry.pinId !== pinId || !baseFs.existsSync(resolvedCol)) {
          return freeze({ intact: false, status: 'PIN_LOST', pinId, canonicalPath: resolvedCol, released });
        }
        const curLstat = baseFs.lstatSync(resolvedCol, { bigint: true });
        const curFstat = baseFs.fstatSync(fd, { bigint: true });
        const same =
          !curLstat.isSymbolicLink() &&
          curLstat.isFile() &&
          curFstat.isFile() &&
          sameFileIdentity(openStat, curLstat) &&
          sameFileIdentity(openStat, curFstat);
        if (!same) {
          return freeze({ intact: false, status: 'PIN_IDENTITY_CHANGED', pinId, canonicalPath: resolvedCol, released });
        }
        return freeze({
          intact: true,
          status: PIN_INTACT_OK_TOKEN,
          pinId,
          canonicalPath: resolvedCol,
          dev: openStat.dev,
          ino: openStat.ino,
          size: openStat.size,
          released: false,
          nonDeletable: true,
          nonWritable: true,
        });
      }

      function release() {
        if (released) return false;
        released = true;
        activePins.delete(resolvedCol);
        events.push({ op: 'release', pinId, path: resolvedCol });
        try { baseFs.closeSync(fd); } catch { /* ignore */ }
        return true;
      }

      return freeze({
        pinId,
        fd,
        canonicalPath: resolvedCol,
        nonDeletable: true,
        nonWritable: true,
        assertPinIntact,
        release,
      });
    },
  });

  TRUSTED_PIN_PROVIDERS.set(collectionPinProvider, {
    studyDir: resolvedStudyDir,
    syntheticTestOnly: true,
    liveWin32Qualified: false,
  });

  return freeze({
    fsOps,
    collectionPinProvider,
    isPathPinned: (p) => activePins.has(path.resolve(String(p))),
    getPinEvents: () => [...events],
  });
}

export function createConfirmatoryStore({
  studyDir,
  maxNewStudyBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
  allowCreate = false,
  fsOps = fs,
  beforeRenameHook = null,
  collectionPinProvider = null,
}) {
  const ownedStdoutWriters = new WeakMap();
  const uncertainRawReservations = new Map();

  function corroborateRawAbsence(absPath) {
    const dir = path.dirname(absPath);
    const base = path.basename(absPath);
    let probe1 = null;
    let probe1Err = null;
    try { probe1 = statIfPresent(absPath, fsOps); } catch (err) { probe1Err = err; }

    let inDir = null;
    let dirErr = null;
    try {
      const entries = fsOps.readdirSync(dir);
      inDir = Array.isArray(entries) ? entries.includes(base) : null;
    } catch (err) { dirErr = err; }

    let openState = null;
    let openErr = null;
    let tmpFd = null;
    try {
      tmpFd = fsOps.openSync(absPath, 'r');
      openState = 'OPENED';
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        openState = 'ENOENT';
      } else {
        openErr = err;
      }
    } finally {
      if (tmpFd != null) {
        try { fsOps.closeSync(tmpFd); } catch { /* ignore */ }
      }
    }

    let probe2 = null;
    let probe2Err = null;
    try { probe2 = statIfPresent(absPath, fsOps); } catch (err) { probe2Err = err; }

    const anyError = probe1Err || dirErr || openErr || probe2Err;
    const anyPresent =
      probe1?.exists === true ||
      inDir === true ||
      openState === 'OPENED' ||
      probe2?.exists === true;
    const allPresent =
      probe1?.exists === true &&
      inDir === true &&
      openState === 'OPENED' &&
      probe2?.exists === true;
    const allAbsent =
      !anyError &&
      probe1?.exists === false &&
      inDir === false &&
      openState === 'ENOENT' &&
      probe2?.exists === false;

    let classification;
    if (allAbsent) classification = 'UNANIMOUS_ABSENT';
    else if (allPresent && !anyError) classification = 'UNANIMOUS_PRESENT';
    else if (anyError && probe1?.exists !== false && probe2?.exists !== false) classification = 'PROBE_ERROR_UNCERTAIN';
    else if (anyPresent) classification = 'CONTRADICTORY_PRESENT';
    else classification = 'PROBE_ERROR_UNCERTAIN';

    return freeze({
      classification,
      anyPresent,
      allPresent,
      allAbsent,
      anyError: anyError ? String(anyError?.message ?? anyError) : null,
      detail: `p1=${probe1Err ? `ERR(${probe1Err.message})` : probe1?.exists}:dir=${dirErr ? `ERR(${dirErr.message})` : inDir}:open=${openErr ? `ERR(${openErr.message})` : openState}:p2=${probe2Err ? `ERR(${probe2Err.message})` : probe2?.exists}`,
    });
  }

  function hasVerifiedNonDeletablePinProvider() {
    if (collectionPinProvider == null || typeof collectionPinProvider.acquireReadPin !== 'function') {
      return false;
    }
    const meta = TRUSTED_PIN_PROVIDERS.get(collectionPinProvider);
    return (
      meta != null &&
      meta.studyDir === path.resolve(studyDir) &&
      meta.liveWin32Qualified === true &&
      meta.syntheticTestOnly !== true &&
      collectionPinProvider.syntheticTestOnly !== true &&
      collectionPinProvider.guaranteesNonDeletableReadLock === true &&
      collectionPinProvider.guaranteesNonWritableReadLock === true &&
      collectionPinProvider.contractVersion === COLLECTION_PIN_CONTRACT_VERSION
    );
  }

  function isOwnedStdoutWriter(writer, expectedUnitId) {
    if (writer == null || typeof writer !== 'object') return false;
    const meta = ownedStdoutWriters.get(writer);
    return meta != null && meta.unitId === expectedUnitId;
  }
  check(typeof studyDir === 'string' && path.isAbsolute(studyDir), 'STUDY_DIR_ABSOLUTE_REQUIRED');
  check(Number.isInteger(maxNewStudyBytes) && maxNewStudyBytes > 0, 'MAX_STUDY_BYTES_INVALID');
  assertAncestorChainSafe(studyDir, fsOps);
  if (allowCreate) {
    fsOps.mkdirSync(studyDir, { recursive: true });
  }

  function sumDirBytesTracked(dirPath, seenFiles = null) {
    if (!fsOps.existsSync(dirPath)) return 0;
    let total = 0;
    for (const ent of fsOps.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, ent.name);
      if (ent.isDirectory()) total += sumDirBytesTracked(full, seenFiles);
      else if (ent.isFile()) {
        const sz = fsOps.statSync(full).size;
        if (seenFiles != null) seenFiles.set(path.resolve(full), sz);
        total += sz;
      }
    }
    return total;
  }

  function sumDirBytes(dirPath) {
    return sumDirBytesTracked(dirPath, null);
  }

  function getTotalBytesUsed() {
    return sumDirBytes(studyDir);
  }

  function rawReservationPathFor(unitId) {
    const safe = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(studyDir, 'storage-reservations', `${safe}.raw-reservation.json`);
  }

  function writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state }) {
    const resPath = rawReservationPathFor(unitId);
    const body = {
      format: RAW_RESERVATION_FORMAT,
      unitId,
      absPath: path.resolve(absPath),
      bytesWritten,
      maxTotalBytes,
      state,
    };
    const buf = serializeCompactCanonical({ ...body, reservationHash: hash(body) });
    check(buf.length <= RAW_RESERVATION_MAX_BYTES, `RAW_RESERVATION_CAP_EXCEEDED:${unitId}:${buf.length}`);
    return writeAtomicBuffer(resPath, buf, { fsOps, beforeRenameHook });
  }

  function parseAndValidateRawReservationFile(fullPath, expectedName, metadataSizes) {
    const name = path.basename(fullPath);
    if (expectedName != null) {
      check(name === expectedName, `RAW_RESERVATION_NAME_MISMATCH:${name}`);
    }
    check(/^[a-zA-Z0-9._-]+\.raw-reservation\.json$/.test(name), `RAW_RESERVATION_UNEXPECTED_FILENAME:${name}`);
    const st = fsOps.lstatSync(fullPath);
    check(!st.isSymbolicLink() && st.isFile(), `RAW_RESERVATION_UNSAFE:${name}`);
    check(st.size <= RAW_RESERVATION_MAX_BYTES, `RAW_RESERVATION_SIZE_INVALID:${name}:${st.size}`);
    let parsed;
    try {
      parsed = JSON.parse(fsOps.readFileSync(fullPath, 'utf8'));
    } catch {
      throw new Error(`RAW_RESERVATION_MALFORMED_JSON:${name}`);
    }
    check(parsed && typeof parsed === 'object', `RAW_RESERVATION_INVALID:${name}`);
    check(parsed.format === RAW_RESERVATION_FORMAT, `RAW_RESERVATION_FORMAT_INVALID:${name}`);
    check(typeof parsed.unitId === 'string' && parsed.unitId.length > 0, `RAW_RESERVATION_UNIT_INVALID:${name}`);
    const safeUnit = parsed.unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    check(name === `${safeUnit}.raw-reservation.json`, `RAW_RESERVATION_UNIT_NAME_MISMATCH:${name}`);
    check(typeof parsed.absPath === 'string' && path.isAbsolute(parsed.absPath), `RAW_RESERVATION_ABSPATH_INVALID:${name}`);
    const expectedRawAbs = path.resolve(studyDir, 'tmp-stdout', `${safeUnit}.stdout.ndjson`);
    check(path.resolve(parsed.absPath) === expectedRawAbs, `RAW_RESERVATION_ABSPATH_MISMATCH:${name}`);
    check(Number.isInteger(parsed.bytesWritten) && parsed.bytesWritten >= 0, `RAW_RESERVATION_BYTES_INVALID:${name}`);
    check(Number.isInteger(parsed.maxTotalBytes) && parsed.maxTotalBytes >= 0, `RAW_RESERVATION_MAX_BYTES_INVALID:${name}`);
    check(typeof parsed.state === 'string' && parsed.state.length > 0, `RAW_RESERVATION_STATE_INVALID:${name}`);
    const { reservationHash, ...body } = parsed;
    check(typeof reservationHash === 'string' && hash(body) === reservationHash, `RAW_RESERVATION_HASH_MISMATCH:${name}`);
    metadataSizes?.set(path.resolve(fullPath), st.size);
    return freeze({
      unitId: parsed.unitId,
      absPath: expectedRawAbs,
      bytesWritten: parsed.bytesWritten,
      maxTotalBytes: parsed.maxTotalBytes,
      state: parsed.state,
    });
  }

  function mergeRawReservation(map, entry) {
    const prev = map.get(entry.unitId);
    if (!prev) {
      map.set(entry.unitId, {
        absPath: path.resolve(entry.absPath),
        bytesWritten: entry.bytesWritten,
        maxTotalBytes: entry.maxTotalBytes,
        state: entry.state ?? 'RAW_ACTIVE',
      });
    } else {
      map.set(entry.unitId, {
        absPath: path.resolve(prev.absPath),
        bytesWritten: Math.max(prev.bytesWritten, entry.bytesWritten),
        maxTotalBytes: Math.max(prev.maxTotalBytes, entry.maxTotalBytes),
        state: entry.state ?? prev.state,
      });
    }
  }

  function loadPersistedRawReservations(metadataSizes) {
    const merged = new Map();
    for (const [unitId, entry] of uncertainRawReservations.entries()) {
      mergeRawReservation(merged, { unitId, ...entry });
    }
    const resDir = path.join(studyDir, 'storage-reservations');
    const resDirProbe = statIfPresent(resDir, fsOps);
    if (resDirProbe.exists) {
      check(!resDirProbe.stat.isSymbolicLink() && resDirProbe.stat.isDirectory(), 'RAW_RESERVATIONS_DIR_UNSAFE');
      const entries = fsOps.readdirSync(resDir).sort();
      for (const name of entries) {
        const full = path.join(resDir, name);
        const rec = parseAndValidateRawReservationFile(full, name, metadataSizes);
        mergeRawReservation(merged, rec);
      }
    }
    // Direct-probe fallback for any unit visible under captures/ or tmp-stdout/ so readdirSync omission
    // on storage-reservations/ cannot hide an existing durable reservation.
    const candidateSafes = new Set();
    for (const [subDir, suffix] of [['captures', '.collection.json'], ['tmp-stdout', '.stdout.ndjson']]) {
      const d = path.join(studyDir, subDir);
      let dProbe;
      try { dProbe = statIfPresent(d, fsOps); } catch { continue; }
      if (dProbe.exists && dProbe.stat.isDirectory() && !dProbe.stat.isSymbolicLink()) {
        let entries;
        try { entries = fsOps.readdirSync(d); } catch { continue; }
        for (const name of entries) {
          if (typeof name === 'string' && name.endsWith(suffix)) {
            candidateSafes.add(name.slice(0, -suffix.length));
          }
        }
      }
    }
    for (const safe of candidateSafes) {
      const full = path.join(resDir, `${safe}.raw-reservation.json`);
      const p = statIfPresent(full, fsOps);
      if (p.exists) {
        const rec = parseAndValidateRawReservationFile(full, `${safe}.raw-reservation.json`, metadataSizes);
        mergeRawReservation(merged, rec);
      }
    }
    return merged;
  }

  function getUncertainRawReservedBytes(seenFiles = null) {
    // The listing and direct probe can each see the same file. Deduplicate by
    // path and add only the bytes missing from the original disk snapshot.
    const metadataSizes = seenFiles == null ? null : new Map();
    const merged = loadPersistedRawReservations(metadataSizes);
    let extra = 0;
    if (metadataSizes) {
      for (const [file, size] of metadataSizes) {
        extra += Math.max(0, size - (seenFiles.get(file) ?? 0));
      }
    }
    for (const entry of merged.values()) {
      const floor = Math.max(entry.bytesWritten, entry.maxTotalBytes);
      if (seenFiles == null) {
        extra += floor;
      } else {
        const resolved = path.resolve(entry.absPath);
        const seenSize = seenFiles.get(resolved) ?? 0;
        extra += Math.max(0, floor - seenSize);
      }
    }
    return extra;
  }

  function getEffectiveChargedBytes() {
    const seenFiles = new Map();
    const diskBytes = sumDirBytesTracked(studyDir, seenFiles);
    return diskBytes + getUncertainRawReservedBytes(seenFiles);
  }

  function reserveBytes(requiredWorstCaseBytes, label = 'UNIT') {
    check(Number.isInteger(requiredWorstCaseBytes) && requiredWorstCaseBytes >= 0, `RESERVATION_INVALID:${label}`);
    const currentBytes = getEffectiveChargedBytes();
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
    check(recordObj != null && typeof recordObj === 'object' && !Array.isArray(recordObj), `OFFLINE_RECORD_NOT_PLAIN_OBJECT:${roleKey}`);
    const { recordHash: _ignored, ...body } = recordObj;
    validateConfirmatoryOfflineRecordEnvelope(body, {
      requireRecordHash: false,
      expectedRoleKey: roleKey,
      label: roleKey,
    });
    const toPersist = { ...body, recordHash: hash(body) };
    validateConfirmatoryOfflineRecordEnvelope(toPersist, {
      requireRecordHash: true,
      expectedRoleKey: roleKey,
      label: roleKey,
    });
    const buf = serializeCompactCanonical(toPersist);
    assertOfflineRecordBufferWithinCaps(buf, roleKey, maxOfflineRecordBytes);
    reserveBytes(buf.length * 2, `OFFLINE_WRITE:${roleKey}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    return freeze({ relPath, absPath, recordHash: toPersist.recordHash, ...written });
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
    check(!fsOps.existsSync(absPath), `COLLECTION_ALREADY_EXISTS:${unitId}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    if (typeof fsOps.chmodSync === 'function') {
      fsOps.chmodSync(absPath, 0o444);
    }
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
    // Write-ahead durable reservation BEFORE creating the raw stdout file so crash/restart/omission never drops the charge.
    writeRawReservation(unitId, { absPath, bytesWritten: 0, maxTotalBytes, state: 'RAW_ACTIVE' });
    const fd = fsOps.openSync(absPath, 'wx');
    const rawFileHasher = crypto.createHash('sha256');
    const orderedRowStreamHasher = crypto.createHash('sha256');
    let linesWritten = 0;
    let bytesWritten = 0;
    let closed = false;
    let rawDeleted = false;
    let rawState = 'RAW_ACTIVE';
    let rawDeletionUncertain = false;
    let disposed = false;
    let pinHandleClosureUncertain = false;
    let pinReleaseFailed = false;
    let manualAuditRequired = false;
    let cleanupOutcome = null;
    let lastPostUnlinkDiagnostic = null;
    let expectedRawSha256 = null;
    let expectedOrderedRowsHash = null;

    function safeErrText(err, fallback = 'UNKNOWN_ERROR') {
      try {
        const raw = err != null && typeof err === 'object' ? err.message : err;
        if (raw === undefined || raw === null) return fallback;
        const text = String(raw);
        return text.length > 0 ? text : fallback;
      } catch {
        return fallback;
      }
    }

    function writeRow(row) {
      check(!closed && !disposed, `STDOUT_WRITER_CLOSED:${unitId}`);
      check(linesWritten + 1 <= expectedRootCount, `STDOUT_ROW_COUNT_EXCEEDED:${unitId}:${linesWritten + 1}:${expectedRootCount}`);
      const lineBytes = validateCompactRowBound(row, maxRowBytesCompact);
      check(bytesWritten + lineBytes <= maxTotalBytes, `STDOUT_BYTE_BOUND_EXCEEDED:${unitId}:${bytesWritten + lineBytes}:${maxTotalBytes}`);
      reserveBytes(lineBytes, `STDOUT_LINE:${unitId}`);
      const buf = serializeCompactCanonical(row);
      let offset = 0;
      while (offset < buf.length) {
        const written = fsOps.writeSync(fd, buf, offset, buf.length - offset);
        check(
          Number.isInteger(written) && written > 0,
          `STDOUT_SHORT_WRITE:${unitId}:written=${written}:offset=${offset}:expected=${buf.length}`
        );
        offset += written;
      }
      rawFileHasher.update(buf);
      orderedRowStreamHasher.update(`${linesWritten}:${sha256Buffer(buf)}\n`);
      linesWritten++;
      bytesWritten += buf.length;
      return buf.length;
    }

    function close() {
      if (!closed) {
        fsOps.fsyncSync(fd);
        fsOps.closeSync(fd);
        closed = true;
        const rawStat = fsOps.lstatSync(absPath);
        check(!rawStat.isSymbolicLink() && rawStat.isFile(), `STDOUT_RAW_FILE_UNSAFE_ON_CLOSE:${unitId}`);
        check(rawStat.size === bytesWritten, `STDOUT_RAW_SIZE_MISMATCH_ON_CLOSE:${unitId}:expected=${bytesWritten}:actual=${rawStat.size}`);
        expectedRawSha256 = rawFileHasher.digest('hex');
        expectedOrderedRowsHash = orderedRowStreamHasher.digest('hex');
        try {
          writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_CLOSED_PENDING_DISPOSE' });
        } catch {
          // Existing write-ahead reservation already protects the full maxTotalBytes on disk.
        }
      }
      return freeze({
        absPath,
        linesWritten,
        bytesWritten,
        expectedRootCount,
        rawFileSha256: expectedRawSha256,
        orderedRowsHash: expectedOrderedRowsHash,
      });
    }

    function disposeAfterVerifiedCommit({
      collectionPath,
      expectedCollectionSha256,
      expectedPacketSha256 = null,
      requireNonDeletablePin = true,
      allowSyntheticPinForTestOnly = false,
      beforeUnlinkHook = null,
    } = {}) {
      check(closed, `STDOUT_MUST_BE_CLOSED_BEFORE_DISPOSE:${unitId}`);
      check(!disposed, `STDOUT_ALREADY_DISPOSED:${unitId}`);
      // Callers may NEVER opt out of pin protection by omitting a flag or passing false.
      check(requireNonDeletablePin !== false, `UNPINNED_DISPOSAL_FORBIDDEN:${unitId}`);
      const providerMeta = collectionPinProvider != null ? TRUSTED_PIN_PROVIDERS.get(collectionPinProvider) : null;
      const isSyntheticProvider =
        providerMeta?.syntheticTestOnly === true || collectionPinProvider?.syntheticTestOnly === true;
      const pinOk =
        collectionPinProvider != null &&
        typeof collectionPinProvider.acquireReadPin === 'function' &&
        collectionPinProvider.guaranteesNonDeletableReadLock === true &&
        collectionPinProvider.guaranteesNonWritableReadLock === true &&
        collectionPinProvider.contractVersion === COLLECTION_PIN_CONTRACT_VERSION &&
        (allowSyntheticPinForTestOnly || !isSyntheticProvider);
      check(pinOk, `COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE:${unitId}`);
      check(providerMeta != null, `COLLECTION_PIN_PROVIDER_UNTRUSTED:${unitId}`);
      check(providerMeta.studyDir === path.resolve(studyDir), `COLLECTION_PIN_PROVIDER_STUDY_MISMATCH:${unitId}`);
      if (!allowSyntheticPinForTestOnly) {
        check(providerMeta.liveWin32Qualified === true, `COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE:${unitId}`);
      }

      const canonicalColPath = path.resolve(studyDir, 'captures', `${safe}.collection.json`);
      check(
        typeof collectionPath === 'string' && path.resolve(collectionPath) === canonicalColPath,
        `COLLECTION_PATH_NOT_CANONICAL_UNIT:${unitId}`
      );
      assertAncestorChainSafe(path.dirname(canonicalColPath), fsOps);
      check(fsOps.existsSync(canonicalColPath), `COLLECTION_MISSING_FOR_STDOUT_DISPOSE:${unitId}`);
      const preColStat = fsOps.lstatSync(canonicalColPath, { bigint: true });
      check(!preColStat.isSymbolicLink() && preColStat.isFile(), `COLLECTION_UNSAFE_FOR_STDOUT_DISPOSE:${unitId}`);

      check(fsOps.existsSync(absPath), `STDOUT_RAW_MISSING_FOR_DISPOSE:${unitId}`);
      const rawStat = fsOps.lstatSync(absPath);
      check(!rawStat.isSymbolicLink() && rawStat.isFile(), `STDOUT_RAW_UNSAFE_FOR_DISPOSE:${unitId}`);
      check(rawStat.size === bytesWritten, `STDOUT_RAW_TAMPERED_OR_TRUNCATED:${unitId}:expected=${bytesWritten}:actual=${rawStat.size}`);
      let rawFd = null;
      let rawBuf;
      try {
        rawFd = fsOps.openSync(absPath, 'r');
        rawBuf = readAllFromFd(rawFd, fsOps);
      } finally {
        if (rawFd != null) {
          try { fsOps.closeSync(rawFd); } catch { /* ignore */ }
        }
      }
      check(rawBuf.length === bytesWritten && sha256Buffer(rawBuf) === expectedRawSha256, `STDOUT_RAW_TAMPERED_OR_TRUNCATED:${unitId}:HASH`);

      check(
        typeof expectedCollectionSha256 === 'string' && /^[a-f0-9]{64}$/.test(expectedCollectionSha256),
        `COLLECTION_HASH_INVALID_FOR_STDOUT_DISPOSE:${unitId}`
      );

      let pin = null;
      let disposeResult = null;
      let primaryErr = null;
      let releaseErr = null;
      try {
        pin = collectionPinProvider.acquireReadPin(canonicalColPath);
        check(
          pin != null &&
            typeof pin.pinId === 'string' && pin.pinId.length > 0 &&
            pin.fd != null &&
            path.resolve(String(pin.canonicalPath ?? '')) === canonicalColPath &&
            pin.nonDeletable === true &&
            pin.nonWritable === true &&
            typeof pin.release === 'function' &&
            typeof pin.assertPinIntact === 'function',
          `COLLECTION_PIN_INVALID:${unitId}`
        );
        const colFd = pin.fd;
        const fdStat = fsOps.fstatSync(colFd, { bigint: true });
        check(fdStat.isFile() && sameFileIdentity(preColStat, fdStat), `COLLECTION_IDENTITY_MISMATCH_ON_OPEN:${unitId}`);

        function verifyPinIntact(stage) {
          let status;
          try {
            status = pin.assertPinIntact();
          } catch (pinErr) {
            const wrapped = new Error(`COLLECTION_PIN_INTACT_CHECK_THREW:${unitId}:${stage}:${safeErrText(pinErr, 'PIN_CHECK_THREW')}`);
            if (pinErr?.pinHandleClosureUncertain === true || pinErr?.manualAuditRequired === true) {
              wrapped.pinCheckUncertain = true;
              wrapped.pinCheckStage = stage;
              wrapped.pinHandleClosureUncertain = true;
              wrapped.pinReleaseFailed = true;
              wrapped.manualAuditRequired = true;
            }
            throw wrapped;
          }
          if (
            status != null &&
            typeof status === 'object' &&
            (status.handleStateUncertain === true ||
              status.pinHandleClosureUncertain === true ||
              status.manualAuditRequired === true)
          ) {
            const uncErr = new Error(
              `COLLECTION_PIN_INTACT_CHECK_UNCERTAIN:${unitId}:${stage}:${safeErrText(status.status, 'PIN_UNCERTAIN')}`
            );
            uncErr.pinCheckUncertain = true;
            uncErr.pinCheckStage = stage;
            uncErr.pinHandleClosureUncertain = true;
            uncErr.pinReleaseFailed = true;
            uncErr.manualAuditRequired = true;
            throw uncErr;
          }
          check(
            status != null &&
              typeof status === 'object' &&
              status.intact === true &&
              status.status === PIN_INTACT_OK_TOKEN &&
              status.released === false &&
              status.handleStateUncertain !== true &&
              status.duplicatedIntoParent !== false &&
              status.pinId === pin.pinId &&
              path.resolve(String(status.canonicalPath ?? '')) === canonicalColPath &&
              status.dev === fdStat.dev &&
              status.ino === fdStat.ino &&
              status.size === fdStat.size &&
              status.nonDeletable === true &&
              status.nonWritable === true,
            `COLLECTION_PIN_INTACT_CHECK_FAILED:${unitId}:${stage}`
          );
        }

        verifyPinIntact('AFTER_OPEN');

        const colBuf = readAllFromFd(colFd, fsOps);
        const actualSha = sha256Buffer(colBuf);
        check(actualSha === expectedCollectionSha256, `COLLECTION_HASH_MISMATCH_FOR_STDOUT_DISPOSE:${unitId}`);

        let parsed;
        try {
          parsed = JSON.parse(colBuf.toString('utf8'));
        } catch {
          throw new Error(`COLLECTION_MALFORMED_JSON_FOR_STDOUT_DISPOSE:${unitId}`);
        }
        check(parsed && typeof parsed === 'object', `COLLECTION_OBJECT_INVALID_FOR_STDOUT_DISPOSE:${unitId}`);
        const parsedUnitId = parsed.cellId ?? parsed.unitId;
        check(parsedUnitId === unitId, `COLLECTION_UNIT_ID_MISMATCH_FOR_STDOUT_DISPOSE:expected=${unitId}:actual=${parsedUnitId}`);
        if (expectedPacketSha256 != null) {
          check(parsed.packetSha256 === expectedPacketSha256, `COLLECTION_PACKET_MISMATCH_FOR_STDOUT_DISPOSE:${unitId}`);
        }
        check(Array.isArray(parsed.rows), `COLLECTION_ROWS_MISSING_FOR_STDOUT_DISPOSE:${unitId}`);
        check(
          parsed.rows.length === linesWritten,
          `COLLECTION_ROW_COUNT_MISMATCH_FOR_STDOUT_DISPOSE:${unitId}:expected=${linesWritten}:actual=${parsed.rows.length}`
        );

        const verifyHasher = crypto.createHash('sha256');
        for (let i = 0; i < parsed.rows.length; i++) {
          validateCompactRowBound(parsed.rows[i], maxRowBytesCompact);
          const rowBuf = serializeCompactCanonical(parsed.rows[i]);
          verifyHasher.update(`${i}:${sha256Buffer(rowBuf)}\n`);
        }
        const actualRowsHash = verifyHasher.digest('hex');
        check(actualRowsHash === expectedOrderedRowsHash, `COLLECTION_ROWS_DIGEST_MISMATCH_FOR_STDOUT_DISPOSE:${unitId}`);

        if (typeof beforeUnlinkHook === 'function') {
          beforeUnlinkHook({ unitId, canonicalColPath, rawPath: absPath, pinId: pin.pinId });
        }

        // Re-hash collection BEFORE final pre-unlink pin check so helper death during re-hash
        // preserves raw stdout (GAP-14). Parent hParentPin keeps EBUSY lock across unlinkSync.
        check(fsOps.existsSync(canonicalColPath), `COLLECTION_REPLACED_BEFORE_STDOUT_UNLINK:${unitId}:MISSING`);
        const postStat = fsOps.lstatSync(canonicalColPath, { bigint: true });
        check(
          !postStat.isSymbolicLink() && postStat.isFile() && sameFileIdentity(fdStat, postStat),
          `COLLECTION_REPLACED_BEFORE_STDOUT_UNLINK:${unitId}`
        );
        let verifyFd = null;
        try {
          verifyFd = fsOps.openSync(canonicalColPath, 'r');
          const vStat = fsOps.fstatSync(verifyFd, { bigint: true });
          check(vStat.isFile() && sameFileIdentity(fdStat, vStat), `COLLECTION_REPLACED_BEFORE_STDOUT_UNLINK:${unitId}:FD`);
          const vBuf = readAllFromFd(verifyFd, fsOps);
          check(sha256Buffer(vBuf) === expectedCollectionSha256, `COLLECTION_MODIFIED_BEFORE_STDOUT_UNLINK:${unitId}`);
        } finally {
          if (verifyFd != null) {
            try { fsOps.closeSync(verifyFd); } catch { /* ignore */ }
          }
        }

        verifyPinIntact('IMMEDIATELY_BEFORE_UNLINK');

        let unlinkErr = null;
        try {
          fsOps.unlinkSync(absPath);
        } catch (err) {
          unlinkErr = err;
        }

        let rawDeletedAfterUnlinkError = false;
        let postUnlinkDiagnostic = null;
        if (unlinkErr == null) {
          // Confirm unlinkSync actually removed the file (blocks silent no-op unlinkSync).
          let confirmProbe = null;
          let confirmInDir = null;
          let confirmErr = null;
          try {
            confirmProbe = statIfPresent(absPath, fsOps);
            const entries = fsOps.readdirSync(path.dirname(absPath));
            confirmInDir = Array.isArray(entries) ? entries.includes(path.basename(absPath)) : null;
          } catch (err) {
            confirmErr = err;
          }
          if (confirmErr != null) {
            const cErrMsg = String(confirmErr?.message ?? confirmErr);
            uncertainRawReservations.set(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_DELETION_UNCERTAIN' });
            try { writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_DELETION_UNCERTAIN' }); } catch { /* write-ahead reservation remains intact */ }
            rawDeleted = null;
            rawDeletionUncertain = true;
            rawState = 'RAW_DELETION_UNCERTAIN';
            lastPostUnlinkDiagnostic = `UNLINK_CONFIRM_ERR=${cErrMsg}`;
            let pinIntact = true;
            try {
              verifyPinIntact('AFTER_UNCERTAIN_UNLINK');
            } catch (pinUncertainErr) {
              pinIntact = false;
              if (pinUncertainErr?.pinHandleClosureUncertain === true || pinUncertainErr?.manualAuditRequired === true) {
                pinHandleClosureUncertain = true;
                pinReleaseFailed = true;
                manualAuditRequired = true;
              }
              cleanupOutcome = 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED';
              manualAuditRequired = true;
              const wrapped = new Error(`STDOUT_UNLINK_UNCERTAIN_PIN_BREACHED:${unitId}:confirmErr=${cErrMsg}:pinErr=${safeErrText(pinUncertainErr, 'PIN_UNCERTAIN')}`);
              wrapped.manualAuditRequired = true;
              if (pinHandleClosureUncertain) {
                wrapped.pinHandleClosureUncertain = true;
                wrapped.pinReleaseFailed = true;
              }
              throw wrapped;
            }
            cleanupOutcome = 'UNLINK_ERROR_RAW_STATE_UNCERTAIN';
            throw new Error(`STDOUT_UNLINK_UNCERTAIN:${unitId}:pinIntact=${pinIntact}:confirmErr=${cErrMsg}`);
          }
          if (confirmProbe?.exists === true || confirmInDir === true) {
            uncertainRawReservations.set(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_STILL_PRESENT' });
            try { writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_STILL_PRESENT' }); } catch { /* write-ahead reservation remains intact */ }
            rawDeleted = false;
            rawDeletionUncertain = false;
            rawState = 'RAW_STILL_PRESENT';
            cleanupOutcome = 'UNLINK_NOOP_RAW_STILL_PRESENT';
            lastPostUnlinkDiagnostic = `UNLINK_NOOP:exists=${confirmProbe?.exists}:inDir=${confirmInDir}`;
            verifyPinIntact('AFTER_FAILED_UNLINK_RAW_PRESENT');
            throw new Error(`STDOUT_UNLINK_SILENT_NOOP_RAW_PRESENT:${unitId}`);
          }
          rawDeleted = true;
          rawState = 'RAW_DELETED';
          rawDeletionUncertain = false;
        } else {
          const unlinkErrMsg = String(unlinkErr?.message ?? unlinkErr);
          const corr = corroborateRawAbsence(absPath);

          if (corr.classification === 'UNANIMOUS_PRESENT') {
            uncertainRawReservations.set(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_STILL_PRESENT' });
            try { writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_STILL_PRESENT' }); } catch { /* write-ahead reservation remains intact */ }
            rawDeleted = false;
            rawDeletionUncertain = false;
            rawState = 'RAW_STILL_PRESENT';
            cleanupOutcome = 'UNLINK_FAILED_RAW_RETAINED';
            lastPostUnlinkDiagnostic = `UNLINK_ERR=${unlinkErrMsg};${corr.detail}`;
            verifyPinIntact('AFTER_FAILED_UNLINK_RAW_PRESENT');
            throw unlinkErr;
          }

          if (corr.classification === 'CONTRADICTORY_PRESENT') {
            uncertainRawReservations.set(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_STILL_PRESENT_AFTER_CONTRADICTORY_PROBE' });
            try { writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_STILL_PRESENT_AFTER_CONTRADICTORY_PROBE' }); } catch { /* write-ahead reservation remains intact */ }
            rawDeleted = false;
            rawDeletionUncertain = true;
            rawState = 'RAW_STILL_PRESENT_AFTER_CONTRADICTORY_PROBE';
            lastPostUnlinkDiagnostic = `UNLINK_ERR=${unlinkErrMsg};CONTRADICTORY_PROBE:${corr.detail}`;
            let pinIntact = true;
            try {
              verifyPinIntact('AFTER_UNCERTAIN_UNLINK');
            } catch (pinUncertainErr) {
              pinIntact = false;
              if (pinUncertainErr?.pinHandleClosureUncertain === true || pinUncertainErr?.manualAuditRequired === true) {
                pinHandleClosureUncertain = true;
                pinReleaseFailed = true;
                manualAuditRequired = true;
              }
              cleanupOutcome = 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED';
              manualAuditRequired = true;
              const wrapped = new Error(
                `STDOUT_UNLINK_UNCERTAIN_PIN_BREACHED:${unitId}:unlinkErr=${unlinkErrMsg}:detail=${corr.detail}:pinErr=${safeErrText(pinUncertainErr, 'PIN_UNCERTAIN')}`
              );
              wrapped.manualAuditRequired = true;
              if (pinHandleClosureUncertain) {
                wrapped.pinHandleClosureUncertain = true;
                wrapped.pinReleaseFailed = true;
              }
              throw wrapped;
            }
            cleanupOutcome = 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_CONTRADICTORY_PROBE';
            throw new Error(
              `STDOUT_UNLINK_UNCERTAIN_CONTRADICTORY_PROBE:${unitId}:pinIntact=${pinIntact}:unlinkErr=${unlinkErrMsg}:detail=${corr.detail}`
            );
          }

          if (corr.classification !== 'UNANIMOUS_ABSENT') {
            uncertainRawReservations.set(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_DELETION_UNCERTAIN' });
            try { writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_DELETION_UNCERTAIN' }); } catch { /* write-ahead reservation remains intact */ }
            rawDeleted = null;
            rawDeletionUncertain = true;
            rawState = 'RAW_DELETION_UNCERTAIN';
            lastPostUnlinkDiagnostic = `UNLINK_ERR=${unlinkErrMsg};RAW_PROBE_ERR=${corr.anyError};${corr.detail}`;
            let pinIntact = true;
            try {
              verifyPinIntact('AFTER_UNCERTAIN_UNLINK');
            } catch (pinUncertainErr) {
              pinIntact = false;
              if (pinUncertainErr?.pinHandleClosureUncertain === true || pinUncertainErr?.manualAuditRequired === true) {
                pinHandleClosureUncertain = true;
                pinReleaseFailed = true;
                manualAuditRequired = true;
              }
              cleanupOutcome = 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED';
              manualAuditRequired = true;
              const wrapped = new Error(
                `STDOUT_UNLINK_UNCERTAIN_PIN_BREACHED:${unitId}:unlinkErr=${unlinkErrMsg}:probeErr=${corr.anyError}:pinErr=${safeErrText(pinUncertainErr, 'PIN_UNCERTAIN')}`
              );
              wrapped.manualAuditRequired = true;
              if (pinHandleClosureUncertain) {
                wrapped.pinHandleClosureUncertain = true;
                wrapped.pinReleaseFailed = true;
              }
              throw wrapped;
            }
            cleanupOutcome = 'UNLINK_ERROR_RAW_STATE_UNCERTAIN';
            throw new Error(
              `STDOUT_UNLINK_UNCERTAIN:${unitId}:pinIntact=${pinIntact}:unlinkErr=${unlinkErrMsg}:probeErr=${corr.anyError}`
            );
          }

          // Unanimously confirmed absent across all 4 independent read-only checks (lstat #1, readdir, open, lstat #2).
          rawDeleted = true;
          rawDeletionUncertain = false;
          rawState = 'RAW_DELETED_DESPITE_UNLINK_ERROR';
          rawDeletedAfterUnlinkError = true;
          postUnlinkDiagnostic = `POST_UNLINK_THROW:${unlinkErrMsg}`;
          lastPostUnlinkDiagnostic = postUnlinkDiagnostic;
        }

        // Verify collection remained pinned and identical through raw deletion before releasing the pin.
        try {
          verifyPinIntact('AFTER_UNLINK');
        } catch (pinAfterErr) {
          const pinAfterMsg = safeErrText(pinAfterErr, 'PIN_AFTER_UNLINK_FAILED');
          const helperUnavailable =
            providerMeta?.duplicatesHandleIntoParent === true &&
            /(PIN_HELPER_UNAVAILABLE|PIN_HELPER_TIMEOUT|HELPER_DEAD)/.test(pinAfterMsg);
          if (helperUnavailable) {
            // Observable convergence (GAP-17): never branch on pre- vs post-unlink crash timing.
            cleanupOutcome = 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED';
            manualAuditRequired = true;
          } else {
            cleanupOutcome = 'POST_UNLINK_PIN_BREACHED_RAW_DELETED';
            manualAuditRequired = true;
          }
          if (pinAfterErr?.pinHandleClosureUncertain === true) {
            pinHandleClosureUncertain = true;
            pinReleaseFailed = true;
          }
          const wrapped = new Error(`COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK:${unitId}:${pinAfterMsg}`);
          wrapped.manualAuditRequired = true;
          if (pinHandleClosureUncertain) {
            wrapped.pinHandleClosureUncertain = true;
            wrapped.pinReleaseFailed = true;
          }
          throw wrapped;
        }

        let verificationBasis = rawDeletedAfterUnlinkError
          ? 'POST_UNLINK_THROW_DISK_AND_HASH_VERIFIED'
          : 'POST_UNLINK_HASH_VERIFIED';
        cleanupOutcome = rawDeletedAfterUnlinkError
          ? 'DISPOSED_RECOVERED_AFTER_POST_UNLINK_THROW'
          : 'DISPOSED_VERIFIED_CLEAN';

        let postUnlinkFd = null;
        let postReadErr = null;
        try {
          postUnlinkFd = fsOps.openSync(canonicalColPath, 'r');
          const puStat = fsOps.fstatSync(postUnlinkFd, { bigint: true });
          if (!puStat.isFile() || !sameFileIdentity(fdStat, puStat)) {
            cleanupOutcome = 'POST_UNLINK_COLLECTION_TAMPERED_RAW_DELETED';
            manualAuditRequired = true;
            const tampErr = new Error(`COLLECTION_MODIFIED_DURING_STDOUT_UNLINK:${unitId}:FD`);
            tampErr.manualAuditRequired = true;
            throw tampErr;
          }
          const puBuf = readAllFromFd(postUnlinkFd, fsOps);
          if (sha256Buffer(puBuf) !== expectedCollectionSha256) {
            cleanupOutcome = 'POST_UNLINK_COLLECTION_TAMPERED_RAW_DELETED';
            manualAuditRequired = true;
            const tampErr = new Error(`COLLECTION_MODIFIED_DURING_STDOUT_UNLINK:${unitId}`);
            tampErr.manualAuditRequired = true;
            throw tampErr;
          }
        } catch (err) {
          const msg = String(err?.message ?? err);
          if (msg.startsWith('COLLECTION_MODIFIED_DURING_STDOUT_UNLINK')) {
            throw err;
          }
          postReadErr = err;
        } finally {
          if (postUnlinkFd != null) {
            try { fsOps.closeSync(postUnlinkFd); } catch { /* ignore */ }
          }
        }

        if (postReadErr != null) {
          const readErrMsg = String(postReadErr?.message ?? postReadErr);
          postUnlinkDiagnostic = postUnlinkDiagnostic ? `${postUnlinkDiagnostic};${readErrMsg}` : readErrMsg;
          lastPostUnlinkDiagnostic = postUnlinkDiagnostic;
          let recoveredByPinFd = false;
          try {
            const recBuf = readAllFromFd(colFd, fsOps);
            if (sha256Buffer(recBuf) !== expectedCollectionSha256) {
              cleanupOutcome = 'POST_UNLINK_COLLECTION_TAMPERED_RAW_DELETED';
              manualAuditRequired = true;
              const tampErr = new Error(`COLLECTION_MODIFIED_DURING_STDOUT_UNLINK:${unitId}`);
              tampErr.manualAuditRequired = true;
              throw tampErr;
            }
            recoveredByPinFd = true;
            cleanupOutcome = rawDeletedAfterUnlinkError
              ? 'DISPOSED_RECOVERED_AFTER_POST_UNLINK_THROW_AND_READ_ERROR'
              : 'DISPOSED_RECOVERED_AFTER_POST_UNLINK_READ_ERROR';
            verificationBasis = rawDeletedAfterUnlinkError
              ? 'POST_UNLINK_THROW_RECOVERY_HASH_VERIFIED'
              : 'POST_UNLINK_RECOVERY_HASH_VERIFIED';
          } catch (recErr) {
            const rMsg = String(recErr?.message ?? recErr);
            if (rMsg.startsWith('COLLECTION_MODIFIED_DURING_STDOUT_UNLINK')) {
              throw recErr;
            }
          }

          if (!recoveredByPinFd) {
            try {
              verifyPinIntact('AFTER_UNLINK_RECOVERY');
              const recStat = fsOps.lstatSync(canonicalColPath, { bigint: true });
              check(
                !recStat.isSymbolicLink() && recStat.isFile() && sameFileIdentity(fdStat, recStat),
                `COLLECTION_MODIFIED_DURING_STDOUT_UNLINK:${unitId}:IDENTITY`
              );
              cleanupOutcome = rawDeletedAfterUnlinkError
                ? 'DISPOSED_PIN_CONFIRMED_POST_UNLINK_THROW_AND_READ_ERROR'
                : 'DISPOSED_PIN_CONFIRMED_POST_UNLINK_READ_ERROR';
              verificationBasis = rawDeletedAfterUnlinkError
                ? 'POST_UNLINK_THROW_PRE_UNLINK_HASH_PLUS_CONTINUOUS_PIN_CONFIRMED'
                : 'PRE_UNLINK_HASH_PLUS_CONTINUOUS_PIN_CONFIRMED';
            } catch (confirmErr) {
              cleanupOutcome = 'POST_UNLINK_COLLECTION_TAMPERED_RAW_DELETED';
              manualAuditRequired = true;
              const tampErr = new Error(`COLLECTION_MODIFIED_DURING_STDOUT_UNLINK:${unitId}:${safeErrText(confirmErr, 'CONFIRM_FAILED')}`);
              tampErr.manualAuditRequired = true;
              throw tampErr;
            }
          }
        }

        // Raw deletion AND post-unlink pinned collection verification succeeded cleanly: retire durable reservation.
        try {
          const resPath = rawReservationPathFor(unitId);
          fsOps.unlinkSync(resPath);
          uncertainRawReservations.delete(unitId);
        } catch (resErr) {
          if (resErr && resErr.code === 'ENOENT') {
            uncertainRawReservations.delete(unitId);
          }
          // Otherwise retain conservatively so storage accounting never under-charges.
        }
        disposed = true;
        disposeResult = freeze({
          disposed: true,
          rawDeleted: true,
          rawState,
          rawDeletionUncertain: false,
          cleanupOutcome,
          verificationBasis,
          postUnlinkDiagnostic,
          verifiedCollectionSha256: actualSha,
          verifiedRowCount: linesWritten,
          maxExpectedRootCount: expectedRootCount,
          verifiedOrderedRowsHash: expectedOrderedRowsHash,
          pinId: pin.pinId,
          pinContractVersion: COLLECTION_PIN_CONTRACT_VERSION,
          pinMode: isSyntheticProvider ? 'SYNTHETIC_TEST_PIN' : 'VERIFIED_NON_DELETABLE_PIN',
          pinHandleClosureUncertain: false,
          pinReleaseFailed: false,
          manualAuditRequired: false,
        });
      } catch (err) {
        if (err?.pinHandleClosureUncertain === true || err?.manualAuditRequired === true) {
          if (err?.pinHandleClosureUncertain === true) {
            pinHandleClosureUncertain = true;
            pinReleaseFailed = true;
          }
          manualAuditRequired = true;
          disposed = false;
          if (cleanupOutcome == null) {
            cleanupOutcome = err?.pinCheckUncertain === true
              ? 'PRE_UNLINK_PIN_UNCERTAIN_RAW_PRESERVED'
              : 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN';
          }
          if (cleanupOutcome === 'PRE_UNLINK_PIN_UNCERTAIN_RAW_PRESERVED') {
            uncertainRawReservations.set(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_CLOSED_PENDING_DISPOSE' });
          }
          const errMsg = safeErrText(err, 'PIN_UNCERTAIN');
          lastPostUnlinkDiagnostic = lastPostUnlinkDiagnostic
            ? `${lastPostUnlinkDiagnostic};${errMsg}`
            : errMsg;
        } else if (
          err?.pinAcquireRecovery === 'RELEASED_VERIFIED_CLEAN' ||
          err?.pinAcquireRecovery === 'HELPER_ROLLBACK_VERIFIED_CLEAN' ||
          err?.pinAcquireRecovery === 'NEVER_DUPLICATED_VERIFIED_CLEAN'
        ) {
          cleanupOutcome = 'PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY';
          lastPostUnlinkDiagnostic = safeErrText(err, 'PIN_ACQUIRE_REJECTED');
        }
        primaryErr = err;
      } finally {
        if (pin != null) {
          // Phase 3 (GAP-12): NEVER swallow pin.release() failures; force-kill helper and retain lock.
          try {
            const relOk = pin.release();
            if (relOk === false) {
              throw new Error('PIN_RELEASE_RETURNED_FALSE');
            }
            if (pinHandleClosureUncertain === true && typeof pin.forceKillHelper === 'function') {
              try { pin.forceKillHelper(); } catch { /* best-effort kill */ }
            }
          } catch (relThrowErr) {
            pinHandleClosureUncertain = true;
            pinReleaseFailed = true;
            manualAuditRequired = true;
            disposed = false;
            if (typeof pin.forceKillHelper === 'function') {
              try { pin.forceKillHelper(); } catch { /* best-effort kill */ }
            }
            const relMsg = safeErrText(relThrowErr, 'PIN_RELEASE_FAILED');
            lastPostUnlinkDiagnostic = lastPostUnlinkDiagnostic
              ? `${lastPostUnlinkDiagnostic};PIN_RELEASE_FAILED:${relMsg}`
              : `PIN_RELEASE_FAILED:${relMsg}`;
            if (cleanupOutcome == null || cleanupOutcome.startsWith('DISPOSED_')) {
              cleanupOutcome = 'PIN_RELEASE_FAILED';
            }
            releaseErr = new Error(`COLLECTION_PIN_RELEASE_FAILED:${unitId}:${relMsg}`);
            releaseErr.pinHandleClosureUncertain = true;
            releaseErr.pinReleaseFailed = true;
            releaseErr.manualAuditRequired = true;
          }
        }
      }
      if (primaryErr != null) throw primaryErr;
      if (releaseErr != null) throw releaseErr;
      return disposeResult;
    }

    const writer = freeze({ absPath, writeRow, close, disposeAfterVerifiedCommit, getStats: () => freeze({ linesWritten, bytesWritten, maxTotalBytes, closed, rawDeleted, rawState, rawDeletionUncertain, disposed, pinHandleClosureUncertain, pinReleaseFailed, manualAuditRequired, cleanupOutcome, postUnlinkDiagnostic: lastPostUnlinkDiagnostic, expectedRootCount, expectedRawSha256, expectedOrderedRowsHash }) });
    ownedStdoutWriters.set(writer, { unitId });
    return writer;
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

  function clearAdmittedRoleMarker(roleKey, { expectedRecordHash = null, expectedSha256 = null } = {}) {
    const safeName = hash({ roleKey }).slice(0, 24);
    const absPath = path.join(studyDir, 'admitted', `${safeName}.admitted.json`);
    const recPath = path.join(studyDir, 'records', `${safeName}.json`);
    const recProbe = statIfPresent(recPath, fsOps);
    check(recProbe.exists, `CANNOT_CLEAR_ADMITTED_WITHOUT_DURABLE_RECORD:${roleKey}`);
    check(!recProbe.stat.isSymbolicLink() && recProbe.stat.isFile(), `CANNOT_CLEAR_ADMITTED_RECORD_UNSAFE:${roleKey}`);
    check(recProbe.stat.size <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes, `CANNOT_CLEAR_ADMITTED_RECORD_OVERSIZED:${roleKey}`);
    const recBuf = fsOps.readFileSync(recPath);
    if (expectedSha256 != null) {
      check(sha256Buffer(recBuf) === expectedSha256, `CANNOT_CLEAR_ADMITTED_SHA_MISMATCH:${roleKey}`);
    }
    let parsed;
    try {
      parsed = JSON.parse(recBuf.toString('utf8'));
    } catch {
      throw new Error(`CANNOT_CLEAR_ADMITTED_RECORD_MALFORMED:${roleKey}`);
    }
    validateConfirmatoryOfflineRecordEnvelope(parsed, {
      requireRecordHash: true,
      expectedRoleKey: roleKey,
      label: roleKey,
    });
    if (expectedRecordHash != null) {
      check(parsed.recordHash === expectedRecordHash, `CANNOT_CLEAR_ADMITTED_HASH_MISMATCH:${roleKey}`);
    }
    const markerProbe = statIfPresent(absPath, fsOps);
    if (markerProbe.exists) {
      fsOps.unlinkSync(absPath);
    }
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
        validateConfirmatoryOfflineRecordEnvelope(parsed, {
          requireRecordHash: true,
          expectedRoleKey: parsed.roleKey,
          label: parsed.roleKey,
        });
        if (parsed.status === 'SUCCESS') {
          successRoleKeys.add(parsed.roleKey);
        } else {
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
        .map(([k, v]) => ({
          roleKey: k,
          status: v.status,
          recordHash: v.recordHash,
          slotId: v.slotId,
          invocationId: v.invocationId ?? null,
          fitHash: v.fitHash ?? null,
          inputHash: v.inputHash ?? null,
          errorCode: v.errorCode ?? null,
        }))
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
    const candidates = [
      path.join(studyDir, 'attempts', `attempt.${safeUnit}.json`),
      path.join(studyDir, 'process-evidence', `${safeUnit}.process-transcript.json`),
      path.join(studyDir, 'process-evidence', `${safeUnit}.finalization.json`),
      path.join(studyDir, 'process-evidence', `${safeUnit}.observer-ack.json`),
      path.join(studyDir, 'process-evidence', `${safeUnit}.continuation-grant.json`),
      path.join(studyDir, 'process-evidence', `${safeUnit}.finalization-conflict.json`),
    ];
    for (const p of candidates) {
      if (statIfPresent(p, fsOps).exists) {
        try {
          const parsed = JSON.parse(fsOps.readFileSync(p, 'utf8'));
          if (parsed?.invocationId === invocationId) total += fsOps.lstatSync(p).size;
        } catch { /* ignore unreadable */ }
      }
    }
    const rejPath = path.join(studyDir, 'process-evidence', 'rejected', `${safeUnit}.rejected-${safeInv}.json`);
    if (statIfPresent(rejPath, fsOps).exists) total += fsOps.lstatSync(rejPath).size;
    return total;
  }

  function consumeUnitAttemptAtomic(unitId, { invocationId, packetSha256, receiptSha256, startedAt, executionMode = 'AUTHORIZED_CONFIRMATORY', preCommitCheck = null }) {
    check(typeof invocationId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(invocationId), 'INVOCATION_ID_INVALID');
    const safeName = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const attemptDir = path.join(studyDir, 'attempts');
    const attemptPath = path.join(attemptDir, `attempt.${safeName}.json`);
    assertAncestorChainSafe(attemptDir, fsOps);
    fsOps.mkdirSync(attemptDir, { recursive: true });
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
    if (typeof preCommitCheck === 'function') preCommitCheck();
    let fd;
    try {
      fd = fsOps.openSync(attemptPath, 'wx');
    } catch (err) {
      if (err && err.code === 'EEXIST') throw new Error(`UNIT_ATTEMPT_ALREADY_CONSUMED:${unitId}`);
      throw err;
    }
    let writeCompleted = false;
    try {
      writeAllSync(fd, buf, fsOps, `attempt.${safeName}.json`);
      writeCompleted = true;
      fsOps.fsyncSync(fd);
    } catch (err) {
      fsOps.closeSync(fd);
      fd = null;
      if (!writeCompleted) {
        try { fsOps.unlinkSync(attemptPath); } catch { /* ignore */ }
      }
      throw err;
    } finally {
      if (fd != null) fsOps.closeSync(fd);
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

  function writeFinalizationRecord(unitId, invocationId, record, { preCommitDeadlineCheck = null } = {}) {
    const safeUnit = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = path.join('process-evidence', `${safeUnit}.finalization.json`);
    const absPath = path.resolve(studyDir, relPath);
    if (fsOps.existsSync(absPath)) {
      throw new Error(`FINALIZATION_RECORD_ALREADY_EXISTS:${unitId}`);
    }
    const { finalizationHash: _ignored, ...rest } = record ?? {};
    const body = {
      ...rest,
      format: FINALIZATION_RECORD_FORMAT,
      unitId,
      invocationId,
    };
    const buf = serializeCompactCanonical({ ...body, finalizationHash: hash(body) });
    const priorMeta = getInvocationMetadataBytes(unitId, invocationId);
    check(
      priorMeta + buf.length <= OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation,
      `INVOCATION_METADATA_CAP_EXCEEDED:${unitId}:${priorMeta + buf.length}`
    );
    reserveBytes(buf.length * 2, `FINALIZATION:${relPath}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook, preCommitDeadlineCheck });
    return freeze({ relPath, absPath, finalizationHash: hash(body), ...written });
  }

  function writeFinalizationConflict(unitId, invocationId, conflictObj) {
    const safeUnit = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = path.join('process-evidence', `${safeUnit}.finalization-conflict.json`);
    const absPath = path.resolve(studyDir, relPath);
    const body = {
      ...conflictObj,
      format: FINALIZATION_CONFLICT_FORMAT,
      unitId,
      invocationId,
    };
    const buf = serializeCompactCanonical(body);
    const priorMeta = getInvocationMetadataBytes(unitId, invocationId);
    check(
      priorMeta + buf.length <= OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation,
      `INVOCATION_METADATA_CAP_EXCEEDED:${unitId}:${priorMeta + buf.length}`
    );
    reserveBytes(buf.length * 2, `FINALIZATION_CONFLICT:${relPath}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    return freeze({ relPath, absPath, conflictHash: hash(body), ...written });
  }

  function writeAndVerifyFinalizationConflict(unitId, invocationId, conflictObj) {
    const written = writeFinalizationConflict(unitId, invocationId, conflictObj);
    const probe = statIfPresent(written.absPath, fsOps);
    check(
      probe.exists && !probe.stat.isSymbolicLink() && probe.stat.isFile(),
      `FINALIZATION_CONFLICT_VERIFY_MISSING:${unitId}`
    );
    const readBuf = fsOps.readFileSync(written.absPath);
    check(sha256Buffer(readBuf) === written.sha256, `FINALIZATION_CONFLICT_VERIFY_HASH_MISMATCH:${unitId}`);
    const parsed = JSON.parse(readBuf.toString('utf8'));
    check(
      parsed &&
        parsed.format === FINALIZATION_CONFLICT_FORMAT &&
        parsed.unitId === unitId &&
        parsed.invocationId === invocationId,
      `FINALIZATION_CONFLICT_VERIFY_BODY_INVALID:${unitId}`
    );
    return written;
  }

  function writeObserverAck(unitId, invocationId, ackRecord, { preCommitDeadlineCheck = null } = {}) {
    const safeUnit = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = path.join('process-evidence', `${safeUnit}.observer-ack.json`);
    const absPath = path.resolve(studyDir, relPath);
    if (fsOps.existsSync(absPath)) {
      throw new Error(`OBSERVER_ACK_ALREADY_EXISTS:${unitId}`);
    }
    check(ackRecord && typeof ackRecord === 'object', `OBSERVER_ACK_INVALID:${unitId}`);
    check(ackRecord.authority === 'INDEPENDENT_POST_RENAME_OBSERVER', `OBSERVER_ACK_AUTHORITY_INVALID:${unitId}`);
    check(ackRecord.status === 'OBSERVER_VERIFIED_COMPLETED', `OBSERVER_ACK_STATUS_INVALID:${unitId}`);
    check(ackRecord.eligibleForContinuation === false, `OBSERVER_ACK_ELIGIBILITY_INVALID:${unitId}`);
    check(
      ackRecord.observerMode === 'LIVE_PARENT_OBSERVER' || ackRecord.observerMode === 'SYNTHETIC_TEST_OBSERVER',
      `OBSERVER_ACK_MODE_INVALID:${unitId}:${ackRecord.observerMode}`
    );
    check(typeof ackRecord.observerId === 'string' && ackRecord.observerId.length > 0, `OBSERVER_ACK_ID_INVALID:${unitId}`);
    check(typeof ackRecord.observerClockDomain === 'string' && ackRecord.observerClockDomain.length > 0, `OBSERVER_ACK_CLOCK_DOMAIN_INVALID:${unitId}`);
    for (const k of ['packetSha256', 'attemptSha256', 'transcriptSha256', 'finalizationSha256']) {
      check(typeof ackRecord[k] === 'string' && /^[a-f0-9]{64}$/.test(ackRecord[k]), `OBSERVER_ACK_DIGEST_INVALID:${unitId}:${k}`);
    }
    check(
      ackRecord.workerStatus === 'PROVISIONAL_COMPLETED' && ackRecord.workerOutcome === 'WORKER_CLEAN_PENDING_FINALIZATION',
      `OBSERVER_ACK_WORKER_OUTCOME_INVALID:${unitId}`
    );
    check(
      typeof ackRecord.observedPostAckElapsedMs === 'number' &&
        Number.isFinite(ackRecord.observedPostAckElapsedMs) &&
        ackRecord.observedPostAckElapsedMs >= 0 &&
        ackRecord.observedPostAckElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
      `OBSERVER_ACK_TIMING_INVALID:${unitId}:${ackRecord.observedPostAckElapsedMs}`
    );
    check(
      typeof ackRecord.workerPostAckElapsedMs === 'number' &&
        Number.isFinite(ackRecord.workerPostAckElapsedMs) &&
        ackRecord.workerPostAckElapsedMs >= 0 &&
        ackRecord.workerPostAckElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
      `OBSERVER_ACK_WORKER_TIMING_INVALID:${unitId}:${ackRecord.workerPostAckElapsedMs}`
    );
    check(
      ackRecord.observedPostAckElapsedMs >= ackRecord.workerPostAckElapsedMs,
      `OBSERVER_ACK_CLOCK_REGRESSION:${unitId}`
    );

    // Authoritative commit point invariant: prove EVERY precondition on disk BEFORE creating .tmp or calling renameSync.
    const attPath = path.join(studyDir, 'attempts', `attempt.${safeUnit}.json`);
    const txPath = path.join(studyDir, 'process-evidence', `${safeUnit}.process-transcript.json`);
    const finPath = path.join(studyDir, 'process-evidence', `${safeUnit}.finalization.json`);
    const conflictPath = path.join(studyDir, 'process-evidence', `${safeUnit}.finalization-conflict.json`);

    check(!fsOps.existsSync(conflictPath), `OBSERVER_ACK_CONFLICT_EXISTS:${unitId}`);
    check(fsOps.existsSync(attPath), `OBSERVER_ACK_ATTEMPT_MISSING:${unitId}`);
    check(fsOps.existsSync(txPath), `OBSERVER_ACK_TRANSCRIPT_MISSING:${unitId}`);
    check(fsOps.existsSync(finPath), `OBSERVER_ACK_FINALIZATION_MISSING:${unitId}`);

    const attStat = fsOps.lstatSync(attPath);
    const txStat = fsOps.lstatSync(txPath);
    const finStat = fsOps.lstatSync(finPath);
    check(!attStat.isSymbolicLink() && attStat.isFile(), `OBSERVER_ACK_ATTEMPT_UNSAFE:${unitId}`);
    check(!txStat.isSymbolicLink() && txStat.isFile(), `OBSERVER_ACK_TRANSCRIPT_UNSAFE:${unitId}`);
    check(!finStat.isSymbolicLink() && finStat.isFile(), `OBSERVER_ACK_FINALIZATION_UNSAFE:${unitId}`);

    const attBuf = fsOps.readFileSync(attPath);
    const txBuf = fsOps.readFileSync(txPath);
    const finBuf = fsOps.readFileSync(finPath);
    const actualAttSha = sha256Buffer(attBuf);
    const actualTxSha = sha256Buffer(txBuf);
    const actualFinSha = sha256Buffer(finBuf);
    check(actualAttSha === ackRecord.attemptSha256, `OBSERVER_ACK_ATTEMPT_HASH_MISMATCH:${unitId}`);
    check(actualTxSha === ackRecord.transcriptSha256, `OBSERVER_ACK_TRANSCRIPT_HASH_MISMATCH:${unitId}`);
    check(actualFinSha === ackRecord.finalizationSha256, `OBSERVER_ACK_FINALIZATION_HASH_MISMATCH:${unitId}`);

    const parsedAtt = JSON.parse(attBuf.toString('utf8'));
    const parsedTx = JSON.parse(txBuf.toString('utf8'));
    const parsedFin = JSON.parse(finBuf.toString('utf8'));
    check(
      parsedAtt.format === 'RL_SV_CONFIRMATORY_ATTEMPT_R1' &&
        parsedAtt.unitId === unitId &&
        parsedAtt.invocationId === invocationId &&
        parsedAtt.packetSha256 === ackRecord.packetSha256 &&
        parsedAtt.attemptConsumed === true &&
        parsedAtt.automaticRetry === false,
      `OBSERVER_ACK_ATTEMPT_INVALID:${unitId}`
    );
    if (ackRecord.observerMode === 'LIVE_PARENT_OBSERVER') {
      check(
        parsedAtt.executionMode === 'AUTHORIZED_CONFIRMATORY' && ackRecord.syntheticTestOnly !== true,
        `OBSERVER_ACK_MODE_EXECUTION_MISMATCH:${unitId}`
      );
    } else {
      check(
        parsedAtt.executionMode === 'SYNTHETIC_DRY_RUN' && ackRecord.syntheticTestOnly === true,
        `OBSERVER_ACK_MODE_EXECUTION_MISMATCH:${unitId}`
      );
    }
    check(
      parsedTx.format === TRANSCRIPT_FORMAT &&
        parsedTx.unitId === unitId &&
        parsedTx.invocationId === invocationId &&
        parsedTx.attemptConsumedByThisInvocation === true &&
        parsedTx.transcriptKind === 'CONSUMED_ATTEMPT' &&
        parsedTx.eligibleForContinuation === false &&
        parsedTx.workerOutcome === 'WORKER_CLEAN_PENDING_FINALIZATION' &&
        parsedTx.error === null &&
        parsedTx.status !== 'FAILED' &&
        (parsedTx.packetSha256 === undefined || parsedTx.packetSha256 === ackRecord.packetSha256),
      `OBSERVER_ACK_TRANSCRIPT_INVALID:${unitId}`
    );
    const { finalizationHash, ...finBody } = parsedFin ?? {};
    check(
      parsedFin &&
        parsedFin.format === FINALIZATION_RECORD_FORMAT &&
        parsedFin.authority === 'WORKER_PROVISIONAL_FINALIZER' &&
        parsedFin.status === 'PROVISIONAL_AWAITING_OBSERVER' &&
        parsedFin.eligibleForContinuation === false &&
        parsedFin.unitId === unitId &&
        parsedFin.invocationId === invocationId &&
        parsedFin.packetSha256 === ackRecord.packetSha256 &&
        parsedFin.attemptSha256 === actualAttSha &&
        parsedFin.transcriptSha256 === actualTxSha &&
        typeof parsedFin.transcriptWriteElapsedMs === 'number' &&
        Number.isFinite(parsedFin.transcriptWriteElapsedMs) &&
        parsedFin.transcriptWriteElapsedMs >= 0 &&
        parsedFin.transcriptWriteElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs &&
        typeof finalizationHash === 'string' &&
        hash(finBody) === finalizationHash,
      `OBSERVER_ACK_FINALIZATION_INVALID:${unitId}`
    );
    verifyStudyIntegrity();

    const { ackHash: _ignored, ...rest } = ackRecord;
    const body = {
      ...rest,
      authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
      format: OBSERVER_ACK_FORMAT,
      unitId,
      invocationId,
    };
    const ackHash = hash(body);
    const buf = serializeCompactCanonical({ ...body, ackHash });
    const priorMeta = getInvocationMetadataBytes(unitId, invocationId);
    check(
      priorMeta + buf.length <= OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation,
      `INVOCATION_METADATA_CAP_EXCEEDED:${unitId}:${priorMeta + buf.length}`
    );
    reserveBytes(buf.length * 2, `OBSERVER_ACK:${relPath}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook, preCommitDeadlineCheck });
    return freeze({ relPath, absPath, ackHash, authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT, ...written });
  }

  function removeUnverifiedObserverAck(unitId) {
    const safeUnit = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const obsPath = path.join(studyDir, 'process-evidence', `${safeUnit}.observer-ack.json`);
    let existedBefore = true;
    try {
      fsOps.unlinkSync(obsPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        existedBefore = false;
      } else {
        throw err;
      }
    }
    check(!statIfPresent(obsPath, fsOps).exists, `OBSERVER_ACK_REMOVAL_FAILED:${unitId}`);
    return freeze({ removed: true, existedBefore, obsPath });
  }

  function assertStudyLockClearOrOwned(unitId, allowedActiveLockInvocationId = null) {
    const lockPath = path.join(studyDir, 'study.lock.json');
    const lockProbe = statIfPresent(lockPath, fsOps);
    if (lockProbe.exists) {
      check(!lockProbe.stat.isSymbolicLink() && lockProbe.stat.isFile(), `PREDECESSOR_STUDY_LOCK_UNRESOLVED:${unitId}`);
      let parsedLock = null;
      try {
        parsedLock = JSON.parse(fsOps.readFileSync(lockPath, 'utf8'));
      } catch {
        throw new Error(`PREDECESSOR_STUDY_LOCK_UNRESOLVED:${unitId}`);
      }
      check(
        allowedActiveLockInvocationId != null && parsedLock?.invocationId === allowedActiveLockInvocationId,
        `PREDECESSOR_STUDY_LOCK_UNRESOLVED:${unitId}`
      );
    }
  }

  function corroborateContinuationGrantAbsence(unitId) {
    const safe = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const grantPath = path.join(studyDir, 'process-evidence', `${safe}.continuation-grant.json`);
    return corroborateRawAbsence(grantPath);
  }

  function verifyObserverAckForGrant(unitId, {
    expectedPacketSha256 = null,
    expectedAttemptSha256 = null,
    expectedTranscriptSha256 = null,
    expectedFinalizationSha256 = null,
    expectedObserverAckSha256 = null,
    expectedObservedPostAckMs = null,
    expectedInvocationId = null,
    isDryRunForTestOnly = false,
    requiredOnDisk = true,
    allowedActiveLockInvocationId = null,
  } = {}) {
    assertStudyLockClearOrOwned(unitId, allowedActiveLockInvocationId);

    const safe = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const attPath = path.join(studyDir, 'attempts', `attempt.${safe}.json`);
    const txPath = path.join(studyDir, 'process-evidence', `${safe}.process-transcript.json`);
    const finPath = path.join(studyDir, 'process-evidence', `${safe}.finalization.json`);
    const obsPath = path.join(studyDir, 'process-evidence', `${safe}.observer-ack.json`);
    const grantPath = path.join(studyDir, 'process-evidence', `${safe}.continuation-grant.json`);
    const conflictPath = path.join(studyDir, 'process-evidence', `${safe}.finalization-conflict.json`);

    const attProbe = statIfPresent(attPath, fsOps);
    const txProbe = statIfPresent(txPath, fsOps);
    const finProbe = statIfPresent(finPath, fsOps);
    const obsProbe = statIfPresent(obsPath, fsOps);
    const grantProbe = statIfPresent(grantPath, fsOps);
    const conflictProbe = statIfPresent(conflictPath, fsOps);

    const attExists = attProbe.exists;
    const txExists = txProbe.exists;
    const finExists = finProbe.exists;
    const obsExists = obsProbe.exists;
    const grantExists = grantProbe.exists;
    const conflictExists = conflictProbe.exists;

    if (requiredOnDisk) {
      check(attExists, `PREDECESSOR_ATTEMPT_MISSING_ON_DISK:${unitId}`);
      check(txExists, `PREDECESSOR_TRANSCRIPT_MISSING_ON_DISK:${unitId}`);
    } else if (!attExists && !txExists && !finExists && !obsExists && !grantExists && !conflictExists) {
      return null;
    } else {
      check(attExists && txExists, `PREDECESSOR_EVIDENCE_INCOMPLETE_ON_DISK:${unitId}`);
    }

    const attStat = attProbe.stat;
    const txStat = txProbe.stat;
    check(!attStat.isSymbolicLink() && attStat.isFile(), `PREDECESSOR_ATTEMPT_UNSAFE:${unitId}`);
    check(!txStat.isSymbolicLink() && txStat.isFile(), `PREDECESSOR_TRANSCRIPT_UNSAFE:${unitId}`);

    const attBuf = fsOps.readFileSync(attPath);
    const txBuf = fsOps.readFileSync(txPath);
    const actualAttSha = sha256Buffer(attBuf);
    const actualTxSha = sha256Buffer(txBuf);
    if (expectedAttemptSha256 != null) {
      check(actualAttSha === expectedAttemptSha256, `PREDECESSOR_ATTEMPT_DISK_HASH_MISMATCH:${unitId}`);
    }
    if (expectedTranscriptSha256 != null) {
      check(actualTxSha === expectedTranscriptSha256, `PREDECESSOR_TRANSCRIPT_DISK_HASH_MISMATCH:${unitId}`);
    }

    const parsedAtt = JSON.parse(attBuf.toString('utf8'));
    const parsedTx = JSON.parse(txBuf.toString('utf8'));

    check(parsedAtt.format === 'RL_SV_CONFIRMATORY_ATTEMPT_R1', `PREDECESSOR_ATTEMPT_FORMAT_INVALID:${unitId}`);
    check(parsedAtt.unitId === unitId, `PREDECESSOR_ATTEMPT_UNIT_MISMATCH:${unitId}`);
    check(parsedAtt.attemptConsumed === true && parsedAtt.automaticRetry === false, `PREDECESSOR_ATTEMPT_FLAGS_INVALID:${unitId}`);
    const expectedMode = isDryRunForTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY';
    check(parsedAtt.executionMode === expectedMode, `PREDECESSOR_ATTEMPT_MODE_MISMATCH:${unitId}:${parsedAtt.executionMode}`);
    if (expectedPacketSha256 != null) {
      check(parsedAtt.packetSha256 === expectedPacketSha256, `PREDECESSOR_ATTEMPT_PACKET_MISMATCH:${unitId}`);
    }

    check(parsedTx.unitId === unitId, `PREDECESSOR_TRANSCRIPT_UNIT_MISMATCH:${unitId}`);
    check(parsedTx.invocationId === parsedAtt.invocationId, `PREDECESSOR_INVOCATION_MISMATCH:${unitId}`);
    check(parsedTx.attemptConsumedByThisInvocation === true && parsedTx.transcriptKind === 'CONSUMED_ATTEMPT', `PREDECESSOR_TRANSCRIPT_KIND_INVALID:${unitId}`);
    if (expectedPacketSha256 != null && parsedTx.packetSha256 !== undefined) {
      check(parsedTx.packetSha256 === expectedPacketSha256, `PREDECESSOR_TRANSCRIPT_PACKET_MISMATCH:${unitId}`);
    }
    check(
      parsedTx.error === null &&
        parsedTx.status !== 'FAILED' &&
        parsedTx.workerOutcome === 'WORKER_CLEAN_PENDING_FINALIZATION' &&
        parsedTx.format === TRANSCRIPT_FORMAT &&
        parsedTx.eligibleForContinuation === false,
      `PREDECESSOR_TRANSCRIPT_NOT_VERIFIED_COMPLETED:${unitId}:${parsedTx.status}`
    );

    if (conflictExists) {
      let parsedConflict = null;
      try {
        check(!conflictProbe.stat.isSymbolicLink() && conflictProbe.stat.isFile(), `PREDECESSOR_FINALIZATION_CONFLICT:${unitId}`);
        parsedConflict = JSON.parse(fsOps.readFileSync(conflictPath, 'utf8'));
      } catch {
        throw new Error(`PREDECESSOR_FINALIZATION_CONFLICT:${unitId}`);
      }
      if (obsExists || grantExists || parsedConflict?.status !== 'REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH') {
        throw new Error(`PREDECESSOR_FINALIZATION_CONFLICT:${unitId}`);
      }
    }
    check(finExists, `PREDECESSOR_FINALIZATION_MISSING_ON_DISK:${unitId}`);
    const finStat = fsOps.lstatSync(finPath);
    check(!finStat.isSymbolicLink() && finStat.isFile(), `PREDECESSOR_FINALIZATION_UNSAFE:${unitId}`);
    const finBuf = fsOps.readFileSync(finPath);
    const actualFinSha = sha256Buffer(finBuf);
    if (expectedFinalizationSha256 != null) {
      check(actualFinSha === expectedFinalizationSha256, `PREDECESSOR_FINALIZATION_DISK_HASH_MISMATCH:${unitId}`);
    }
    let parsedFin;
    try {
      parsedFin = JSON.parse(finBuf.toString('utf8'));
    } catch {
      throw new Error(`PREDECESSOR_FINALIZATION_MALFORMED_JSON:${unitId}`);
    }
    check(parsedFin && typeof parsedFin === 'object', `PREDECESSOR_FINALIZATION_INVALID:${unitId}`);
    check(parsedFin.format === FINALIZATION_RECORD_FORMAT, `PREDECESSOR_FINALIZATION_FORMAT_INVALID:${unitId}`);
    check(parsedFin.status === 'PROVISIONAL_AWAITING_OBSERVER', `PREDECESSOR_FINALIZATION_NOT_VERIFIED:${unitId}:${parsedFin.status}`);
    check(parsedFin.authority === 'WORKER_PROVISIONAL_FINALIZER', `PREDECESSOR_FINALIZATION_AUTHORITY_INVALID:${unitId}`);
    check(parsedFin.eligibleForContinuation === false, `PREDECESSOR_FINALIZATION_SELF_CERTIFIED_FORBIDDEN:${unitId}`);
    check(parsedFin.unitId === unitId, `PREDECESSOR_FINALIZATION_UNIT_MISMATCH:${unitId}`);
    check(parsedFin.invocationId === parsedAtt.invocationId, `PREDECESSOR_FINALIZATION_INVOCATION_MISMATCH:${unitId}`);
    if (expectedPacketSha256 != null) {
      check(parsedFin.packetSha256 === expectedPacketSha256, `PREDECESSOR_FINALIZATION_PACKET_MISMATCH:${unitId}`);
    }
    check(parsedFin.attemptSha256 === actualAttSha, `PREDECESSOR_FINALIZATION_ATTEMPT_HASH_MISMATCH:${unitId}`);
    check(parsedFin.transcriptSha256 === actualTxSha, `PREDECESSOR_FINALIZATION_TRANSCRIPT_HASH_MISMATCH:${unitId}`);
    check(
      typeof parsedFin.transcriptWriteElapsedMs === 'number' &&
        Number.isFinite(parsedFin.transcriptWriteElapsedMs) &&
        parsedFin.transcriptWriteElapsedMs >= 0 &&
        parsedFin.transcriptWriteElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
      `PREDECESSOR_FINALIZATION_TIMING_INVALID:${unitId}:${parsedFin.transcriptWriteElapsedMs}`
    );
    const { finalizationHash, ...finBody } = parsedFin;
    check(typeof finalizationHash === 'string' && hash(finBody) === finalizationHash, `PREDECESSOR_FINALIZATION_SELF_HASH_MISMATCH:${unitId}`);

    // Mandatory independent post-rename observer attestation (observer-ack alone NEVER grants continuation).
    check(obsExists, `PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:${unitId}`);
    const obsStat = fsOps.lstatSync(obsPath);
    check(!obsStat.isSymbolicLink() && obsStat.isFile(), `PREDECESSOR_OBSERVER_ACK_UNSAFE:${unitId}`);
    const obsBuf = fsOps.readFileSync(obsPath);
    const actualObsSha = sha256Buffer(obsBuf);
    if (expectedObserverAckSha256 != null) {
      check(actualObsSha === expectedObserverAckSha256, `PREDECESSOR_OBSERVER_ACK_DISK_HASH_MISMATCH:${unitId}`);
    }
    let parsedObs;
    try {
      parsedObs = JSON.parse(obsBuf.toString('utf8'));
    } catch {
      throw new Error(`PREDECESSOR_OBSERVER_ACK_MALFORMED_JSON:${unitId}`);
    }
    check(parsedObs && typeof parsedObs === 'object', `PREDECESSOR_OBSERVER_ACK_INVALID:${unitId}`);
    check(parsedObs.format === OBSERVER_ACK_FORMAT, `PREDECESSOR_OBSERVER_ACK_FORMAT_INVALID:${unitId}`);
    check(parsedObs.authority === 'INDEPENDENT_POST_RENAME_OBSERVER', `PREDECESSOR_OBSERVER_ACK_AUTHORITY_INVALID:${unitId}`);
    check(parsedObs.status === 'OBSERVER_VERIFIED_COMPLETED', `PREDECESSOR_OBSERVER_ACK_NOT_VERIFIED:${unitId}:${parsedObs.status}`);
    check(parsedObs.eligibleForContinuation === false, `PREDECESSOR_OBSERVER_ACK_SELF_CERTIFIED_FORBIDDEN:${unitId}`);
    check(parsedObs.unitId === unitId, `PREDECESSOR_OBSERVER_ACK_UNIT_MISMATCH:${unitId}`);
    if (expectedInvocationId != null) {
      check(parsedAtt.invocationId === expectedInvocationId, `PREDECESSOR_ATTEMPT_INVOCATION_MISMATCH:${unitId}`);
      check(parsedObs.invocationId === expectedInvocationId, `PREDECESSOR_OBSERVER_ACK_EXPECTED_INVOCATION_MISMATCH:${unitId}`);
    }
    check(parsedObs.invocationId === parsedAtt.invocationId, `PREDECESSOR_OBSERVER_ACK_INVOCATION_MISMATCH:${unitId}`);
    if (expectedPacketSha256 != null) {
      check(parsedObs.packetSha256 === expectedPacketSha256, `PREDECESSOR_OBSERVER_ACK_PACKET_MISMATCH:${unitId}`);
    }
    check(parsedObs.attemptSha256 === actualAttSha, `PREDECESSOR_OBSERVER_ACK_ATTEMPT_HASH_MISMATCH:${unitId}`);
    check(parsedObs.transcriptSha256 === actualTxSha, `PREDECESSOR_OBSERVER_ACK_TRANSCRIPT_HASH_MISMATCH:${unitId}`);
    check(parsedObs.finalizationSha256 === actualFinSha, `PREDECESSOR_OBSERVER_ACK_FINALIZATION_HASH_MISMATCH:${unitId}`);
    check(
      parsedObs.workerStatus === 'PROVISIONAL_COMPLETED' && parsedObs.workerOutcome === 'WORKER_CLEAN_PENDING_FINALIZATION',
      `PREDECESSOR_OBSERVER_ACK_WORKER_OUTCOME_INVALID:${unitId}`
    );
    check(
      typeof parsedObs.observedPostAckElapsedMs === 'number' &&
        Number.isFinite(parsedObs.observedPostAckElapsedMs) &&
        parsedObs.observedPostAckElapsedMs >= 0 &&
        parsedObs.observedPostAckElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
      `PREDECESSOR_OBSERVER_ACK_TIMING_INVALID:${unitId}:${parsedObs.observedPostAckElapsedMs}`
    );
    check(
      typeof parsedObs.workerPostAckElapsedMs === 'number' &&
        Number.isFinite(parsedObs.workerPostAckElapsedMs) &&
        parsedObs.workerPostAckElapsedMs >= 0 &&
        parsedObs.workerPostAckElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
      `PREDECESSOR_OBSERVER_ACK_WORKER_TIMING_INVALID:${unitId}:${parsedObs.workerPostAckElapsedMs}`
    );
    check(
      parsedObs.observedPostAckElapsedMs >= parsedObs.workerPostAckElapsedMs,
      `PREDECESSOR_OBSERVER_ACK_CLOCK_REGRESSION:${unitId}`
    );
    if (expectedObservedPostAckMs != null) {
      check(
        Math.abs(parsedObs.observedPostAckElapsedMs - expectedObservedPostAckMs) <= 1e-9,
        `PREDECESSOR_OBSERVER_ACK_TIMING_MISMATCH:${unitId}:expected=${expectedObservedPostAckMs}:actual=${parsedObs.observedPostAckElapsedMs}`
      );
    }
    check(typeof parsedObs.observerId === 'string' && parsedObs.observerId.length > 0, `PREDECESSOR_OBSERVER_ACK_ID_INVALID:${unitId}`);
    check(typeof parsedObs.observerClockDomain === 'string' && parsedObs.observerClockDomain.length > 0, `PREDECESSOR_OBSERVER_ACK_CLOCK_DOMAIN_INVALID:${unitId}`);
    if (!isDryRunForTestOnly) {
      check(
        parsedObs.observerMode === 'LIVE_PARENT_OBSERVER' && parsedObs.syntheticTestOnly !== true,
        `SYNTHETIC_OBSERVER_ACK_FORBIDDEN_IN_LIVE_MODE:${unitId}`
      );
    } else {
      check(
        parsedObs.observerMode === 'SYNTHETIC_TEST_OBSERVER' || parsedObs.observerMode === 'LIVE_PARENT_OBSERVER',
        `PREDECESSOR_OBSERVER_ACK_MODE_INVALID:${unitId}:${parsedObs.observerMode}`
      );
    }
    if (parsedObs.observerMode === 'LIVE_PARENT_OBSERVER') {
      check(parsedAtt.executionMode === 'AUTHORIZED_CONFIRMATORY' && parsedObs.syntheticTestOnly !== true, `PREDECESSOR_OBSERVER_ACK_MODE_MISMATCH:${unitId}`);
    } else {
      check(parsedAtt.executionMode === 'SYNTHETIC_DRY_RUN' && parsedObs.syntheticTestOnly === true, `PREDECESSOR_OBSERVER_ACK_MODE_MISMATCH:${unitId}`);
    }
    const { ackHash, ...obsBody } = parsedObs;
    check(typeof ackHash === 'string' && hash(obsBody) === ackHash, `PREDECESSOR_OBSERVER_ACK_SELF_HASH_MISMATCH:${unitId}`);

    return freeze({
      attempt: parsedAtt,
      transcript: parsedTx,
      finalization: parsedFin,
      observerAck: parsedObs,
      attemptSha256: actualAttSha,
      transcriptSha256: actualTxSha,
      finalizationSha256: actualFinSha,
      observerAckSha256: actualObsSha,
      observedPostAckElapsedMs: parsedObs.observedPostAckElapsedMs,
      grantProbe,
      grantPath,
    });
  }

  function writeContinuationGrant(unitId, invocationId, grantRecord, { preCommitDeadlineCheck = null, isDryRunForTestOnly = false, allowedActiveLockInvocationId = null } = {}) {
    const safeUnit = unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = path.join('process-evidence', `${safeUnit}.continuation-grant.json`);
    const absPath = path.resolve(studyDir, relPath);
    if (statIfPresent(absPath, fsOps).exists) {
      throw new Error(`CONTINUATION_GRANT_ALREADY_EXISTS:${unitId}`);
    }
    check(grantRecord && typeof grantRecord === 'object', `CONTINUATION_GRANT_INVALID:${unitId}`);
    const verifiedObs = verifyObserverAckForGrant(unitId, {
      expectedPacketSha256: grantRecord.packetSha256,
      expectedAttemptSha256: grantRecord.attemptSha256,
      expectedTranscriptSha256: grantRecord.transcriptSha256,
      expectedFinalizationSha256: grantRecord.finalizationSha256,
      expectedObserverAckSha256: grantRecord.observerAckSha256,
      expectedObservedPostAckMs: grantRecord.observedPostAckElapsedMs,
      expectedInvocationId: invocationId,
      isDryRunForTestOnly,
      requiredOnDisk: true,
      allowedActiveLockInvocationId: allowedActiveLockInvocationId ?? invocationId,
    });
    verifyStudyIntegrity();
    const { grantHash: _ignored, ...rest } = grantRecord;
    const body = {
      ...rest,
      format: CONTINUATION_GRANT_FORMAT,
      authority: 'AUTHORITATIVE_CONTINUATION_GRANT',
      authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
      status: 'VERIFIED_COMPLETED',
      eligibleForContinuation: true,
      unitId,
      invocationId,
      packetSha256: verifiedObs.attempt.packetSha256,
      attemptSha256: verifiedObs.attemptSha256,
      transcriptSha256: verifiedObs.transcriptSha256,
      finalizationSha256: verifiedObs.finalizationSha256,
      observerAckSha256: verifiedObs.observerAckSha256,
      observedPostAckElapsedMs: verifiedObs.observedPostAckElapsedMs,
      observerMode: verifiedObs.observerAck.observerMode,
      syntheticTestOnly: verifiedObs.observerAck.syntheticTestOnly === true,
    };
    const grantHash = hash(body);
    const buf = serializeCompactCanonical({ ...body, grantHash });
    const priorMeta = getInvocationMetadataBytes(unitId, invocationId);
    check(
      priorMeta + buf.length <= OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation,
      `INVOCATION_METADATA_CAP_EXCEEDED:${unitId}:${priorMeta + buf.length}`
    );
    reserveBytes(buf.length * 2, `CONTINUATION_GRANT:${relPath}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook, preCommitDeadlineCheck });
    return freeze({
      relPath,
      absPath,
      grantHash,
      authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
      ...written,
    });
  }

  function verifyAuthoritativeUnitCompletion(unitId, {
    expectedPacketSha256 = null,
    expectedAttemptSha256 = null,
    expectedTranscriptSha256 = null,
    expectedFinalizationSha256 = null,
    expectedObserverAckSha256 = null,
    expectedContinuationGrantSha256 = null,
    expectedObservedPostAckMs = null,
    expectedInvocationId = null,
    isDryRunForTestOnly = false,
    requiredOnDisk = true,
    allowedActiveLockInvocationId = null,
  } = {}) {
    const base = verifyObserverAckForGrant(unitId, {
      expectedPacketSha256,
      expectedAttemptSha256,
      expectedTranscriptSha256,
      expectedFinalizationSha256,
      expectedObserverAckSha256,
      expectedObservedPostAckMs,
      expectedInvocationId,
      isDryRunForTestOnly,
      requiredOnDisk,
      allowedActiveLockInvocationId,
    });
    if (base == null) return null;

    // Positive-only completion proof: missing, unreadable, invalid, or mismatched continuation-grant.json
    // ALWAYS rejects continuation regardless of whether finalization-conflict.json is visible.
    check(base.grantProbe.exists, `PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK:${unitId}`);
    const grantStat = fsOps.lstatSync(base.grantPath);
    check(!grantStat.isSymbolicLink() && grantStat.isFile(), `PREDECESSOR_CONTINUATION_GRANT_UNSAFE:${unitId}`);
    const grantBuf = fsOps.readFileSync(base.grantPath);
    const actualGrantSha = sha256Buffer(grantBuf);
    if (expectedContinuationGrantSha256 != null) {
      check(actualGrantSha === expectedContinuationGrantSha256, `PREDECESSOR_CONTINUATION_GRANT_DISK_HASH_MISMATCH:${unitId}`);
    }
    let parsedGrant;
    try {
      parsedGrant = JSON.parse(grantBuf.toString('utf8'));
    } catch {
      throw new Error(`PREDECESSOR_CONTINUATION_GRANT_MALFORMED_JSON:${unitId}`);
    }
    check(parsedGrant && typeof parsedGrant === 'object', `PREDECESSOR_CONTINUATION_GRANT_INVALID:${unitId}`);
    check(parsedGrant.format === CONTINUATION_GRANT_FORMAT, `PREDECESSOR_CONTINUATION_GRANT_FORMAT_INVALID:${unitId}`);
    check(parsedGrant.authority === 'AUTHORITATIVE_CONTINUATION_GRANT', `PREDECESSOR_CONTINUATION_GRANT_AUTHORITY_INVALID:${unitId}`);
    check(parsedGrant.authoritativeCommitPoint === AUTHORITATIVE_COMMIT_POINT, `PREDECESSOR_CONTINUATION_GRANT_COMMIT_POINT_INVALID:${unitId}`);
    check(parsedGrant.status === 'VERIFIED_COMPLETED', `PREDECESSOR_CONTINUATION_GRANT_STATUS_INVALID:${unitId}:${parsedGrant.status}`);
    check(parsedGrant.eligibleForContinuation === true, `PREDECESSOR_CONTINUATION_GRANT_NOT_ELIGIBLE:${unitId}`);
    check(parsedGrant.unitId === unitId, `PREDECESSOR_CONTINUATION_GRANT_UNIT_MISMATCH:${unitId}`);
    check(parsedGrant.invocationId === base.attempt.invocationId, `PREDECESSOR_CONTINUATION_GRANT_INVOCATION_MISMATCH:${unitId}`);
    if (expectedPacketSha256 != null) {
      check(parsedGrant.packetSha256 === expectedPacketSha256, `PREDECESSOR_CONTINUATION_GRANT_PACKET_MISMATCH:${unitId}`);
    }
    check(parsedGrant.attemptSha256 === base.attemptSha256, `PREDECESSOR_CONTINUATION_GRANT_ATTEMPT_HASH_MISMATCH:${unitId}`);
    check(parsedGrant.transcriptSha256 === base.transcriptSha256, `PREDECESSOR_CONTINUATION_GRANT_TRANSCRIPT_HASH_MISMATCH:${unitId}`);
    check(parsedGrant.finalizationSha256 === base.finalizationSha256, `PREDECESSOR_CONTINUATION_GRANT_FINALIZATION_HASH_MISMATCH:${unitId}`);
    check(parsedGrant.observerAckSha256 === base.observerAckSha256, `PREDECESSOR_CONTINUATION_GRANT_OBSERVER_ACK_HASH_MISMATCH:${unitId}`);
    check(
      typeof parsedGrant.observedPostAckElapsedMs === 'number' &&
        Number.isFinite(parsedGrant.observedPostAckElapsedMs) &&
        Math.abs(parsedGrant.observedPostAckElapsedMs - base.observedPostAckElapsedMs) <= 1e-9,
      `PREDECESSOR_CONTINUATION_GRANT_TIMING_MISMATCH:${unitId}`
    );
    if (!isDryRunForTestOnly) {
      check(
        parsedGrant.observerMode === 'LIVE_PARENT_OBSERVER' && parsedGrant.syntheticTestOnly !== true,
        `SYNTHETIC_CONTINUATION_GRANT_FORBIDDEN_IN_LIVE_MODE:${unitId}`
      );
    }
    if (parsedGrant.observerMode === 'LIVE_PARENT_OBSERVER') {
      check(base.attempt.executionMode === 'AUTHORIZED_CONFIRMATORY' && parsedGrant.syntheticTestOnly !== true, `PREDECESSOR_CONTINUATION_GRANT_MODE_MISMATCH:${unitId}`);
    } else {
      check(base.attempt.executionMode === 'SYNTHETIC_DRY_RUN' && parsedGrant.syntheticTestOnly === true, `PREDECESSOR_CONTINUATION_GRANT_MODE_MISMATCH:${unitId}`);
    }
    const { grantHash, ...grantBody } = parsedGrant;
    check(typeof grantHash === 'string' && hash(grantBody) === grantHash, `PREDECESSOR_CONTINUATION_GRANT_SELF_HASH_MISMATCH:${unitId}`);

    return freeze({
      authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
      attempt: base.attempt,
      transcript: base.transcript,
      finalization: base.finalization,
      observerAck: base.observerAck,
      continuationGrant: parsedGrant,
      attemptSha256: base.attemptSha256,
      transcriptSha256: base.transcriptSha256,
      finalizationSha256: base.finalizationSha256,
      observerAckSha256: base.observerAckSha256,
      continuationGrantSha256: actualGrantSha,
      observedPostAckElapsedMs: base.observedPostAckElapsedMs,
    });
  }

  function hasStudyLock() {
    return fsOps.existsSync(path.join(studyDir, 'study.lock.json'));
  }

  function acquireStudyLock({ unitId, invocationId, packetSha256 }) {
    check(typeof invocationId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(invocationId), 'LOCK_INVOCATION_ID_INVALID');
    assertAncestorChainSafe(studyDir, fsOps);
    fsOps.mkdirSync(studyDir, { recursive: true });
    const lockPath = path.join(studyDir, 'study.lock.json');
    const buf = serializeCompactCanonical({
      format: 'RL_SV_CONFIRMATORY_STUDY_LOCK_R1',
      unitId,
      invocationId,
      packetSha256,
      pid: process.pid,
    });
    check(buf.length <= STUDY_LOCK_MAX_BYTES, `STUDY_LOCK_CAP_EXCEEDED:${buf.length}`);
    reserveBytes(buf.length, `STUDY_LOCK:${unitId}`);
    let fd;
    try {
      fd = fsOps.openSync(lockPath, 'wx');
      fsOps.writeSync(fd, buf);
      fsOps.fsyncSync(fd);
    } catch (err) {
      if (err && err.code === 'EEXIST') throw new Error(`STUDY_LOCK_HELD:${unitId}`);
      throw err;
    } finally {
      if (fd != null) fsOps.closeSync(fd);
    }
    let released = false;
    function release() {
      if (released) return false;
      if (fsOps.existsSync(lockPath)) {
        try {
          const cur = JSON.parse(fsOps.readFileSync(lockPath, 'utf8'));
          check(cur?.invocationId === invocationId, `STUDY_LOCK_OWNER_MISMATCH:${invocationId}`);
        } catch (err) {
          throw err;
        }
        fsOps.unlinkSync(lockPath);
      }
      released = true;
      return true;
    }
    return freeze({ lockPath, sha256: sha256Buffer(buf), byteLength: buf.length, release });
  }

  function loadAndVerifyPersistedFitSegments({ expectedPacketSha256, isDryRunForTestOnly = false, allowedActiveLockInvocationId = null }) {
    check(typeof expectedPacketSha256 === 'string' && /^[a-f0-9]{64}$/.test(expectedPacketSha256), 'FIT_EVIDENCE_PACKET_SHA_REQUIRED');
    const expectedExecMode = isDryRunForTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY';
    const expectedFitIdsByBatch = {
      'fit-1': ['fit/C/1', 'fit/V/1', 'fit/C/2', 'fit/V/2'],
      'fit-2': ['fit/C/3', 'fit/V/3', 'fit/C/4', 'fit/V/4'],
    };
    const seenIds = new Set();
    const fitSegmentsC = [];
    const fitSegmentsV = [];
    const verifiedEvidenceRefs = [];

    for (const batchId of ['fit-1', 'fit-2']) {
      const attPath = path.join(studyDir, 'attempts', `attempt.${batchId}.json`);
      check(fsOps.existsSync(attPath), `FIT_ATTEMPT_MISSING:${batchId}`);
      const verified = verifyAuthoritativeUnitCompletion(batchId, {
        expectedPacketSha256,
        isDryRunForTestOnly,
        requiredOnDisk: true,
        allowedActiveLockInvocationId,
      });
      const tx = verified.transcript;
      check(Array.isArray(tx.completedUnits), `FIT_TRANSCRIPT_UNITS_MISSING:${batchId}`);
      const expectedBatchIds = expectedFitIdsByBatch[batchId];
      check(tx.completedUnits.length === expectedBatchIds.length, `FIT_TRANSCRIPT_UNIT_COUNT_MISMATCH:${batchId}`);

      for (const cu of tx.completedUnits) {
        check(cu && typeof cu.unitId === 'string' && /^[a-f0-9]{64}$/.test(cu.sha256 ?? ''), `FIT_COMPLETED_UNIT_INVALID:${batchId}`);
        check(expectedBatchIds.includes(cu.unitId), `FIT_SEGMENT_UNEXPECTED:${cu.unitId}`);
        check(!seenIds.has(cu.unitId), `FIT_SEGMENT_DUPLICATE:${cu.unitId}`);
        seenIds.add(cu.unitId);

        const safe = cu.unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
        const colPath = path.join(studyDir, 'captures', `${safe}.collection.json`);
        check(fsOps.existsSync(colPath), `FIT_SEGMENT_FILE_MISSING:${cu.unitId}`);
        const colStat = fsOps.lstatSync(colPath);
        check(!colStat.isSymbolicLink() && colStat.isFile(), `FIT_SEGMENT_FILE_UNSAFE:${cu.unitId}`);
        const colBuf = fsOps.readFileSync(colPath);
        const actualSha = sha256Buffer(colBuf);
        check(actualSha === cu.sha256, `FIT_SEGMENT_FILE_HASH_MISMATCH:${cu.unitId}`);

        const seg = JSON.parse(colBuf.toString('utf8'));
        const segId = seg.cellId ?? seg.unitId;
        check(segId === cu.unitId, `FIT_SEGMENT_ID_MISMATCH:${cu.unitId}`);
        check(seg.phase === 'fit', `HELDOUT_FIT_CONTAMINATION:${cu.unitId}`);
        const expectedFamily = cu.unitId.split('/')[1];
        check(seg.family === expectedFamily, `CROSS_FAMILY_FIT_CONTAMINATION:${cu.unitId}`);
        if (seg.packetSha256 !== undefined) {
          check(seg.packetSha256 === expectedPacketSha256, `FIT_SEGMENT_PACKET_MISMATCH:${cu.unitId}`);
        }
        const normalized = { ...seg, cellId: segId };
        if (expectedFamily === 'C') fitSegmentsC.push(normalized);
        else fitSegmentsV.push(normalized);
        verifiedEvidenceRefs.push({
          batchId,
          unitId: cu.unitId,
          fileSha256: actualSha,
          captureHash: seg.captureHash,
          finalizationSha256: verified.finalizationSha256,
          observerAckSha256: verified.observerAckSha256,
          continuationGrantSha256: verified.continuationGrantSha256,
        });
      }
    }

    check(fitSegmentsC.length === 4 && fitSegmentsV.length === 4 && seenIds.size === 8, 'FIT_SEGMENTS_INCOMPLETE');
    const reconstructedFitC = buildLockedPooledFit(fitSegmentsC, 'C');
    const reconstructedFitV = buildLockedPooledFit(fitSegmentsV, 'V');
    const fitEvidenceHash = hash({
      packetSha256: expectedPacketSha256,
      studyDir,
      refs: verifiedEvidenceRefs.sort((a, b) => a.unitId.localeCompare(b.unitId)),
      fitCHash: reconstructedFitC.fitHash,
      fitVHash: reconstructedFitV.fitHash,
    });
    return freeze({
      fitSegmentsC,
      fitSegmentsV,
      reconstructedFitC,
      reconstructedFitV,
      fitEvidenceHash,
    });
  }

  function verifyStudyIntegrity() {
    const totalBytes = getEffectiveChargedBytes();
    check(totalBytes <= maxNewStudyBytes, `STUDY_BYTE_CAP_EXCEEDED:${totalBytes}:${maxNewStudyBytes}`);
    return freeze({ verified: true, totalBytes, capBytes: maxNewStudyBytes, uncertainRawReservedBytes: getUncertainRawReservedBytes() });
  }

  return freeze({
    studyDir,
    getTotalBytesUsed,
    getUncertainRawReservedBytes,
    getEffectiveChargedBytes,
    hasStudyLock,
    hasVerifiedNonDeletablePinProvider,
    isOwnedStdoutWriter,
    acquireStudyLock,
    loadAndVerifyPersistedFitSegments,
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
    writeFinalizationRecord,
    writeObserverAck,
    verifyObserverAckForGrant,
    writeContinuationGrant,
    corroborateContinuationGrantAbsence,
    removeUnverifiedObserverAck,
    writeFinalizationConflict,
    writeAndVerifyFinalizationConflict,
    verifyAuthoritativeUnitCompletion,
    getInvocationMetadataBytes,
    verifyStudyIntegrity,
  });
}

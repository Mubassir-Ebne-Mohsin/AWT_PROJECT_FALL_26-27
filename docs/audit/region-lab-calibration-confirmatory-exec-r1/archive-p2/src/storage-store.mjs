import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertAncestorChainSafe } from '../service-variability-followup-exec-r1/fs-store.mjs';
import { monitorSchema, rootSchema } from '../service-variability-r2/contract.mjs';
import { uniform } from '../service-variability-r2/plan.mjs';
import {
  CONFIRMATORY_LIMITS,
  OPTION_C_SCHEMA_BOUNDS,
  RULES,
  canonical,
  check,
  freeze,
  hash,
  loadAndVerifyConfirmatoryDesign,
  sha256File,
} from './contract.mjs';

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
    const buf = serializeCompactCanonical(recordObj);
    check(buf.length <= RULES.maxResultBytes, `OFFLINE_RECORD_EXCEEDS_ENGINE_RESULT_CAP:${roleKey}:${buf.length}`);
    check(
      buf.length <= maxOfflineRecordBytes,
      `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:${roleKey}:${buf.length}:${maxOfflineRecordBytes}`
    );
    reserveBytes(buf.length * 2, `OFFLINE_WRITE:${roleKey}`);
    const written = writeAtomicBuffer(absPath, buf, { fsOps, beforeRenameHook });
    return freeze({ relPath, absPath, ...written });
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
    consumeUnitAttemptAtomic,
    writeCompactArtifact,
    writeProcessTranscript,
    verifyStudyIntegrity,
  });
}

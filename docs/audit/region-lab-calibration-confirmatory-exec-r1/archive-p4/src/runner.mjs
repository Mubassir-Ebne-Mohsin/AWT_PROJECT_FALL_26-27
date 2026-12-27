import fs from 'node:fs';
import path from 'node:path';
import {
  ADMITTED_MARKER_MAX_BYTES,
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  EXPECTED_V6_JOB_LIMITS,
  FAILURE_EVIDENCE_RESERVE_BYTES,
  OFFLINE_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  check,
  freeze,
  hash,
  sha256File,
} from './contract.mjs';
import { buildConfirmatoryPhysicalPlan } from './planner.mjs';
import {
  admitFittingPhaseStorage,
  verifyAndAdmitRemainingStudyStorage,
} from './storage-store.mjs';

const PHYSICAL_PREDECESSOR_BY_BATCH = freeze({
  'fit-1': null,
  'fit-2': 'fit-1',
  'heldout-1': 'fit-2',
  'heldout-2': 'heldout-1',
  'heldout-3': 'heldout-2',
});

const OFFLINE_PREDECESSOR_BY_SLOT = freeze({
  'offline-1': 'heldout-3',
  'offline-2': 'offline-1',
});

function buildExpectedOfflineRolesMap() {
  const panel15Seeds = [...REGISTERED_PRIMARY_SEEDS, ...REGISTERED_DIAGNOSTIC_SEEDS];
  const expected = new Map();
  const families = ['C', 'V'];
  const rhos = ['0.20', '0.50', '0.80'];
  const candidates = ['M', 'D'];
  for (const family of families) {
    for (const rho of rhos) {
      for (const candidate of candidates) {
        for (const seed of panel15Seeds) {
          const isPrimarySeed = REGISTERED_PRIMARY_SEEDS.includes(seed);
          const roleKey = `fit-4x-pooled|${family}|${rho}|${candidate}|${seed}`;
          expected.set(roleKey, {
            fitTier: 'fit-4x-pooled',
            family,
            rho,
            candidate,
            seed,
            isPrimaryConfirmatory: isPrimarySeed,
            isIn15SeedPanel: true,
            isAblationExtra: false,
            diagnosticOnly: !isPrimarySeed,
            roleKey,
          });
        }
      }
    }
  }
  for (const fitTier of ['fit-1x-seg1', 'fit-2x-seg1-2']) {
    for (const family of families) {
      for (const rho of rhos) {
        for (const candidate of candidates) {
          for (const seed of REGISTERED_PRIMARY_SEEDS) {
            const roleKey = `${fitTier}|${family}|${rho}|${candidate}|${seed}`;
            expected.set(roleKey, {
              fitTier,
              family,
              rho,
              candidate,
              seed,
              isPrimaryConfirmatory: false,
              isIn15SeedPanel: false,
              isAblationExtra: true,
              diagnosticOnly: true,
              roleKey,
            });
          }
        }
      }
    }
  }
  check(expected.size === 252, 'EXPECTED_OFFLINE_ROLES_BUILD_INVALID');
  return expected;
}

/**
 * Independently verifies that an offlinePlan contains the EXACT 6 batches x 42 records = 252
 * canonical planned roles, valid per-batch workHashes, valid planHash, and exact counts
 * BEFORE any slot attempt is consumed.
 */
export function validateOfflinePlanBeforeAttempt(offlinePlan, expectedOfflinePlan = null) {
  check(offlinePlan && typeof offlinePlan === 'object', 'OFFLINE_PLAN_INVALID');
  check(offlinePlan.version === CONFIRMATORY_VERSION, 'OFFLINE_PLAN_VERSION_INVALID');
  check(
    offlinePlan.totalUniqueRecords === 252 &&
      offlinePlan.primaryConfirmatoryRecords === 36 &&
      offlinePlan.panel15SeedRecords === 180 &&
      offlinePlan.ablationExtraRecords === 72,
    'OFFLINE_PLAN_COUNTS_INVALID'
  );
  check(Array.isArray(offlinePlan.batches) && offlinePlan.batches.length === 6, 'OFFLINE_PLAN_BATCH_COUNT_INVALID');

  const expectedRoles = buildExpectedOfflineRolesMap();
  const seenKeys = new Set();
  for (let i = 0; i < 6; i++) {
    const batch = offlinePlan.batches[i];
    check(batch && typeof batch === 'object', `OFFLINE_PLAN_BATCH_INVALID:${i}`);
    check(batch.batchId === `offline-${i + 1}`, `OFFLINE_PLAN_BATCH_ID_INVALID:${batch.batchId}`);
    check(Array.isArray(batch.records) && batch.records.length === 42, `OFFLINE_PLAN_BATCH_SIZE_INVALID:${batch.batchId}`);
    const expectedWorkHash = hash(batch.records.map(r => r?.roleKey));
    check(batch.workHash === expectedWorkHash, `OFFLINE_PLAN_BATCH_WORKHASH_MISMATCH:${batch.batchId}`);
    for (const r of batch.records) {
      check(r && typeof r === 'object' && typeof r.roleKey === 'string', `OFFLINE_PLAN_RECORD_INVALID:${batch.batchId}`);
      check(!seenKeys.has(r.roleKey), `OFFLINE_PLAN_DUPLICATE_ROLE:${r.roleKey}`);
      const exp = expectedRoles.get(r.roleKey);
      check(exp != null, `OFFLINE_PLAN_UNEXPECTED_ROLE:${r.roleKey}`);
      for (const [k, v] of Object.entries(exp)) {
        check(r[k] === v, `OFFLINE_PLAN_ROLE_FIELDS_MISMATCH:${r.roleKey}:${k}`);
      }
      seenKeys.add(r.roleKey);
    }
  }
  check(seenKeys.size === 252, `OFFLINE_PLAN_MISSING_ROLES:${252 - seenKeys.size}`);

  const computedPlanHash = hash({
    version: offlinePlan.version,
    totalUniqueRecords: offlinePlan.totalUniqueRecords,
    primaryConfirmatoryRecords: offlinePlan.primaryConfirmatoryRecords,
    panel15SeedRecords: offlinePlan.panel15SeedRecords,
    ablationExtraRecords: offlinePlan.ablationExtraRecords,
    batches: offlinePlan.batches,
  });
  check(offlinePlan.planHash === computedPlanHash, 'OFFLINE_PLAN_HASH_MISMATCH');
  if (expectedOfflinePlan != null) {
    check(offlinePlan.planHash === expectedOfflinePlan.planHash, 'OFFLINE_PLAN_EXPECTED_HASH_MISMATCH');
  }
  return true;
}

/**
 * Verifies an authorization receipt (physical or offline) before consuming any attempt.
 * Rejects synthetic receipts on live paths.
 */
export function verifyConfirmatoryReceipt(receipt, {
  expectedPacketSha256,
  expectedUnitOrBatch,
  isDryRunForTestOnly = false,
}) {
  check(receipt && typeof receipt === 'object', 'RECEIPT_MISSING');
  check(receipt.format === 'RL_SV_CONFIRMATORY_APPROVAL_R1', 'RECEIPT_FORMAT_INVALID');
  check(receipt.packetSha256 === expectedPacketSha256, 'RECEIPT_PACKET_MISMATCH');
  check(receipt.authorized === true, 'RECEIPT_NOT_AUTHORIZED');
  check(
    Array.isArray(receipt.authorizedBatches) && receipt.authorizedBatches.includes(expectedUnitOrBatch),
    `BATCH_NOT_AUTHORIZED:${expectedUnitOrBatch}`
  );
  check(receipt.automaticRetry === false, 'AUTO_RETRY_FORBIDDEN');
  check(receipt.releasePromotionAuthorized === false, 'RELEASE_PROMOTION_FORBIDDEN');
  check(receipt.productionPromotionAuthorized === false, 'PRODUCTION_PROMOTION_FORBIDDEN');
  check(receipt.gateChangesAuthorized === false, 'GATE_CHANGES_FORBIDDEN');
  if (!isDryRunForTestOnly) {
    check(receipt.syntheticTestOnly !== true, 'SYNTHETIC_RECEIPT_FORBIDDEN_IN_LIVE_MODE');
  }
  return freeze(receipt);
}

export function verifyContinuationApproval(contReceipt, {
  expectedPacketSha256,
  expectedFromBatch,
  expectedToBatch,
  expectedPriorAttemptSha256,
  expectedPriorTranscriptSha256,
  isDryRunForTestOnly = false,
}) {
  check(contReceipt && typeof contReceipt === 'object', 'CONTINUATION_RECEIPT_MISSING');
  check(contReceipt.format === 'RL_SV_CONFIRMATORY_CONTINUATION_R1', 'CONTINUATION_FORMAT_INVALID');
  check(contReceipt.templateOnly !== true, 'CONTINUATION_IS_TEMPLATE');
  check(contReceipt.authorized === true && contReceipt.ownerApproved === true, 'CONTINUATION_NOT_APPROVED');
  check(contReceipt.packetSha256 === expectedPacketSha256, 'CONTINUATION_PACKET_MISMATCH');
  check(contReceipt.fromBatch === expectedFromBatch && contReceipt.toBatch === expectedToBatch, 'CONTINUATION_BATCH_MISMATCH');
  check(contReceipt.priorAttemptSha256 === expectedPriorAttemptSha256, 'CONTINUATION_ATTEMPT_HASH_MISMATCH');
  check(contReceipt.priorTranscriptSha256 === expectedPriorTranscriptSha256, 'CONTINUATION_TRANSCRIPT_HASH_MISMATCH');
  if (!isDryRunForTestOnly) {
    check(contReceipt.syntheticTestOnly !== true, 'SYNTHETIC_CONTINUATION_FORBIDDEN_IN_LIVE_MODE');
  }
  return freeze(contReceipt);
}

function validateHostPreflight(host) {
  check(host && typeof host === 'object', 'HOST_STATUS_MISSING');
  check(host.availableMiB >= CONFIRMATORY_LIMITS.minAvailableBeforeMiB, `PRELAUNCH_RAM_BELOW_2048:${host.availableMiB}`);
  check(host.logicalCpus >= CONFIRMATORY_LIMITS.minLogicalCpus, `LOW_LOGICAL_CPUS:${host.logicalCpus}`);
  check(host.acStatus === 'Online', `AC_POWER_NOT_ONLINE:${host.acStatus}`);
}

function validateV6OutcomeAndCleanup(outcome) {
  check(outcome && typeof outcome === 'object', 'WORKER_OUTCOME_MISSING');
  check(outcome.v6DllSha256 === QUALIFIED_V6_DLL_SHA256, 'V6_DLL_SHA_MISMATCH');
  const expectedFlags = '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16);
  check(outcome.limitsFlags === expectedFlags, `V6_JOB_FLAGS_MISMATCH:${outcome.limitsFlags}`);
  check(outcome.jobCommitBytes === EXPECTED_V6_JOB_LIMITS.jobCommitBytes, 'V6_JOB_COMMIT_MISMATCH');
  check(outcome.activeProcessLimit === EXPECTED_V6_JOB_LIMITS.activeProcessLimit, 'V6_ACTIVE_LIMIT_MISMATCH');
  check(outcome.minDuringAvailableMiB >= CONFIRMATORY_LIMITS.minAvailableDuringMiB, `DURING_RAM_BELOW_1536:${outcome.minDuringAvailableMiB}`);
  check(outcome.maxMonitorGapMs <= CONFIRMATORY_LIMITS.monitorMaxGapMs, `MONITOR_GAP_EXCEEDED:${outcome.maxMonitorGapMs}`);
  check(outcome.exitCode === 0 && outcome.signal === null, `WORKER_EXIT_FAILED:${outcome.exitCode}:${outcome.signal}`);
  check(outcome.workDurationMs <= CONFIRMATORY_LIMITS.maxSingleWorkMs, `WORK_WALL_EXCEEDED:${outcome.workDurationMs}`);
  check(outcome.cleanupDurationMs <= CONFIRMATORY_LIMITS.cleanupMaxMs, `CLEANUP_WALL_EXCEEDED:${outcome.cleanupDurationMs}`);
  check(outcome.activeAfter === 0 && outcome.pidsAfter === 0 && outcome.tempRemoved === true, 'CLEANUP_INCOMPLETE');
}

/**
 * Executes ONE physical batch using injected host, process, clock, and store doubles (offline-testable).
 * Strictly separates preflight rejections (attempt NOT consumed, saved under process-evidence/rejected/)
 * from consumed-attempt evidence (saved under process-evidence/<batch>.process-transcript.json).
 */
function verifyPredecessorOnDisk(
  studyDir,
  expectedFromBatch,
  priorBatchEvidence,
  { expectedPacketSha256 = null, isDryRunForTestOnly = false, requiredOnDisk = false } = {}
) {
  const safe = expectedFromBatch.replace(/[^a-zA-Z0-9._-]/g, '_');
  const attPath = path.join(studyDir, 'attempts', `attempt.${safe}.json`);
  const txPath = path.join(studyDir, 'process-evidence', `${safe}.process-transcript.json`);
  const attExists = fs.existsSync(attPath);
  const txExists = fs.existsSync(txPath);
  if (requiredOnDisk) {
    check(attExists, `PREDECESSOR_ATTEMPT_MISSING_ON_DISK:${expectedFromBatch}`);
    check(txExists, `PREDECESSOR_TRANSCRIPT_MISSING_ON_DISK:${expectedFromBatch}`);
  } else if (!attExists && !txExists) {
    return null;
  } else {
    check(attExists && txExists, `PREDECESSOR_EVIDENCE_INCOMPLETE_ON_DISK:${expectedFromBatch}`);
  }
  const attStat = fs.lstatSync(attPath);
  const txStat = fs.lstatSync(txPath);
  check(!attStat.isSymbolicLink() && attStat.isFile(), `PREDECESSOR_ATTEMPT_UNSAFE:${expectedFromBatch}`);
  check(!txStat.isSymbolicLink() && txStat.isFile(), `PREDECESSOR_TRANSCRIPT_UNSAFE:${expectedFromBatch}`);

  const actualAttSha = sha256File(attPath);
  const actualTxSha = sha256File(txPath);
  check(actualAttSha === priorBatchEvidence.attemptSha256, `PREDECESSOR_ATTEMPT_DISK_HASH_MISMATCH:${expectedFromBatch}`);
  check(actualTxSha === priorBatchEvidence.transcriptSha256, `PREDECESSOR_TRANSCRIPT_DISK_HASH_MISMATCH:${expectedFromBatch}`);
  const parsedTx = JSON.parse(fs.readFileSync(txPath, 'utf8'));
  const parsedAtt = JSON.parse(fs.readFileSync(attPath, 'utf8'));

  check(parsedAtt.format === 'RL_SV_CONFIRMATORY_ATTEMPT_R1', `PREDECESSOR_ATTEMPT_FORMAT_INVALID:${expectedFromBatch}`);
  check(parsedAtt.unitId === expectedFromBatch, `PREDECESSOR_ATTEMPT_UNIT_MISMATCH:${expectedFromBatch}`);
  check(parsedAtt.attemptConsumed === true && parsedAtt.automaticRetry === false, `PREDECESSOR_ATTEMPT_FLAGS_INVALID:${expectedFromBatch}`);
  const expectedMode = isDryRunForTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY';
  check(parsedAtt.executionMode === expectedMode, `PREDECESSOR_ATTEMPT_MODE_MISMATCH:${expectedFromBatch}:${parsedAtt.executionMode}`);
  if (expectedPacketSha256 != null) {
    check(parsedAtt.packetSha256 === expectedPacketSha256, `PREDECESSOR_ATTEMPT_PACKET_MISMATCH:${expectedFromBatch}`);
  }

  check(parsedTx.unitId === expectedFromBatch, `PREDECESSOR_TRANSCRIPT_UNIT_MISMATCH:${expectedFromBatch}`);
  check(parsedTx.invocationId === parsedAtt.invocationId, `PREDECESSOR_INVOCATION_MISMATCH:${expectedFromBatch}`);
  check(parsedTx.attemptConsumedByThisInvocation === true && parsedTx.transcriptKind === 'CONSUMED_ATTEMPT', `PREDECESSOR_TRANSCRIPT_KIND_INVALID:${expectedFromBatch}`);
  check(parsedTx.status === 'VERIFIED_COMPLETED' && parsedTx.error === null, `PREDECESSOR_TRANSCRIPT_NOT_VERIFIED_COMPLETED:${expectedFromBatch}:${parsedTx.status}`);
  if (expectedPacketSha256 != null && parsedTx.packetSha256 !== undefined) {
    check(parsedTx.packetSha256 === expectedPacketSha256, `PREDECESSOR_TRANSCRIPT_PACKET_MISMATCH:${expectedFromBatch}`);
  }

  return freeze({ attempt: parsedAtt, transcript: parsedTx, attemptSha256: actualAttSha, transcriptSha256: actualTxSha });
}

function hashRecordSubset(recordsMap) {
  return hash(
    [...recordsMap.entries()]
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
}

const CANONICAL_HELDOUT_UNIT_FIELDS = [
  'unitId', 'batchId', 'positionInBatch', 'phase', 'family', 'rho', 'rhoNum', 'rep', 'window',
  'streamSeed', 'seedKey', 'warmupMs', 'measurementMs', 'drainMs', 'deadlineMs', 'waitingCapacity', 'plannedWorkMs',
];

function buildExpectedFitHashMap({ lockedFitC, lockedFitV, ablationFitHashes }) {
  const map = {};
  if (lockedFitC?.fitHash) map['fit-4x-pooled|C'] = lockedFitC.fitHash;
  if (lockedFitV?.fitHash) map['fit-4x-pooled|V'] = lockedFitV.fitHash;
  if (ablationFitHashes && typeof ablationFitHashes === 'object') {
    for (const [k, v] of Object.entries(ablationFitHashes)) {
      if (typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)) map[k] = v;
    }
  }
  return Object.keys(map).length > 0 ? map : null;
}

const REMAINING_HELDOUT_BATCHES_FROM = freeze({
  'heldout-1': ['heldout-1', 'heldout-2', 'heldout-3'],
  'heldout-2': ['heldout-2', 'heldout-3'],
  'heldout-3': ['heldout-3'],
});

function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

export function runConfirmatoryPhysicalBatch({
  batchId,
  units,
  design = null,
  fitSegmentsC = null,
  fitSegmentsV = null,
  lockedFitC = null,
  lockedFitV = null,
  expectedAdmission = null,
  packetSha256,
  receipt,
  continuationReceipt = null,
  priorBatchEvidence = null,
  store,
  hostProbe,
  workerLauncher,
  clock,
  invocationId,
  isDryRunForTestOnly = false,
}) {
  let attemptConsumed = false;
  let attemptRecord = null;
  let admissionRecord = null;
  let studyLock = null;
  let priorOnDisk = null;
  let admittedDispatchUnits = null;
  const startMs = clock.nowMs();

  try {
    try {
      // Acquire exclusive study ownership from preflight through terminal publication.
      studyLock = store.acquireStudyLock({ unitId: batchId, invocationId, packetSha256 });

      // --- Preflight (NO attempt consumed yet) ---
      check(Object.prototype.hasOwnProperty.call(PHYSICAL_PREDECESSOR_BY_BATCH, batchId), `PHYSICAL_BATCH_ID_INVALID:${batchId}`);
      verifyConfirmatoryReceipt(receipt, { expectedPacketSha256: packetSha256, expectedUnitOrBatch: batchId, isDryRunForTestOnly });
      const expectedFromBatch = PHYSICAL_PREDECESSOR_BY_BATCH[batchId];
      if (expectedFromBatch !== null) {
        check(priorBatchEvidence != null && typeof priorBatchEvidence === 'object', 'PRIOR_BATCH_EVIDENCE_MISSING');
        check(priorBatchEvidence.batchId === expectedFromBatch, `PRIOR_BATCH_ID_MISMATCH:expected=${expectedFromBatch}:actual=${priorBatchEvidence.batchId}`);
        verifyContinuationApproval(continuationReceipt, {
          expectedPacketSha256: packetSha256,
          expectedFromBatch,
          expectedToBatch: batchId,
          expectedPriorAttemptSha256: priorBatchEvidence.attemptSha256,
          expectedPriorTranscriptSha256: priorBatchEvidence.transcriptSha256,
          isDryRunForTestOnly,
        });
        priorOnDisk = verifyPredecessorOnDisk(store.studyDir, expectedFromBatch, priorBatchEvidence, {
          expectedPacketSha256: packetSha256,
          isDryRunForTestOnly,
          requiredOnDisk: batchId !== 'fit-2',
        });
      }
      const host = hostProbe();
      validateHostPreflight(host);
      check(Array.isArray(units) && units.length > 0, 'BATCH_UNITS_EMPTY');

      // Cumulative execution-order storage admission (NEVER checks each unit against unchanged free space).
      if (batchId === 'fit-1' || batchId === 'fit-2') {
        if (design != null) {
          const phys = buildConfirmatoryPhysicalPlan(design);
          const remainingFitUnits = batchId === 'fit-1'
            ? phys.fitUnits
            : phys.fitUnits.filter(u => u.batchId === 'fit-2');
          const remainingFitBatches = batchId === 'fit-1' ? 2 : 1;
          admissionRecord = admitFittingPhaseStorage({ store, design, remainingFitUnits, remainingFitBatches });
          check(
            admissionRecord.admitted,
            `STORAGE_REMAINING_STUDY_CAP_EXCEEDED:${batchId}:peak=${admissionRecord.projectedPeakBytes}:cap=${admissionRecord.capBytes}:shortfall=${admissionRecord.shortfallBytes}`
          );
          const expectedFitBatchUnits = phys.fitUnits.filter(u => u.batchId === batchId);
          check(units.length === expectedFitBatchUnits.length, `BATCH_UNIT_COUNT_MISMATCH:${batchId}`);
          for (let i = 0; i < expectedFitBatchUnits.length; i++) {
            check(units[i]?.unitId === expectedFitBatchUnits[i].unitId, `BATCH_UNIT_ORDER_OR_DUPLICATE_MISMATCH:${batchId}:${i}`);
          }
          admittedDispatchUnits = expectedFitBatchUnits;
        } else {
          // Cumulative sum across all units in this batch when full design is omitted in isolated unit tests.
          let running = store.getTotalBytesUsed();
          let peak = running;
          const ROW = OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact;
          const ARR = OPTION_C_SCHEMA_BOUNDS.maxArrivalBytesCompact;
          const MON = OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture * OPTION_C_SCHEMA_BOUNDS.maxMonitorBytesCompact;
          const HDR = OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes + OPTION_C_SCHEMA_BOUNDS.maxPlanHeaderBytes;
          const META = OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation;
          for (const u of units) {
            const single = store.reserveForPhysicalUnit(u);
            const rootEst = Math.max(0, Math.ceil((single.reservedBytes - HDR - MON - OPTION_C_SCHEMA_BOUNDS.tempOverheadBufferBytes) / (ROW * 3 + ARR)));
            const capturePeak = running + single.reservedBytes;
            if (capturePeak > peak) peak = capturePeak;
            running += rootEst * (ROW + ARR) + HDR + MON;
          }
          const batchPeak = running + META * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
          if (batchPeak > peak) peak = batchPeak;
          check(
            peak <= CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
            `STORAGE_REMAINING_STUDY_CAP_EXCEEDED:${batchId}:peak=${peak}:cap=${CONFIRMATORY_LIMITS.maxCumulativeStudyBytes}`
          );
          admittedDispatchUnits = units;
        }
      } else {
        // Held-out batches require durable persisted fit evidence & exact execution-order remaining-study admission.
        check(design != null, `DESIGN_REQUIRED_FOR_HELDOUT_ADMISSION:${batchId}`);
        admissionRecord = verifyAndAdmitRemainingStudyStorage({
          store,
          design,
          fitSegmentsC,
          fitSegmentsV,
          lockedFitC,
          lockedFitV,
          remainingPhysicalBatchIds: REMAINING_HELDOUT_BATCHES_FROM[batchId],
          remainingOfflineSlots: 2,
          verifiedPersistedOfflineCount: 0,
          packetSha256,
          isDryRunForTestOnly,
        });
        if (expectedAdmission != null) {
          check(expectedAdmission.lockedFitCHash === admissionRecord.lockedFitCHash, 'ADMISSION_STALE_FIT_OR_PLAN_CHANGED:fitC');
          check(expectedAdmission.lockedFitVHash === admissionRecord.lockedFitVHash, 'ADMISSION_STALE_FIT_OR_PLAN_CHANGED:fitV');
          check(expectedAdmission.aggregatePlanHash === admissionRecord.aggregatePlanHash, 'ADMISSION_STALE_FIT_OR_PLAN_CHANGED:plan');
          if (expectedAdmission.planIdentityHash != null) {
            check(expectedAdmission.planIdentityHash === admissionRecord.planIdentityHash, 'ADMISSION_STALE_FIT_OR_PLAN_CHANGED:planIdentity');
          }
          if (expectedAdmission.admissionHash != null) {
            check(expectedAdmission.admissionHash === admissionRecord.admissionHash, 'ADMISSION_STALE_FIT_OR_PLAN_CHANGED:admissionHash');
          }
        }
        if ((batchId === 'heldout-2' || batchId === 'heldout-3') && priorOnDisk?.transcript?.planIdentityHash != null) {
          check(
            priorOnDisk.transcript.planIdentityHash === admissionRecord.planIdentityHash,
            `PRIOR_HELDOUT_PLAN_IDENTITY_MISMATCH:${batchId}`
          );
        }

        // Exact canonical ordered batch verification (length, order, zero duplicates, full unit/plan fields).
        const expectedBatchUnits = admissionRecord.heldoutPlans.physicalPlan.heldoutUnits.filter(u => u.batchId === batchId);
        check(units.length === expectedBatchUnits.length, `BATCH_UNIT_COUNT_MISMATCH:${batchId}:expected=${expectedBatchUnits.length}:actual=${units.length}`);
        const seenBatchUnitIds = new Set();
        for (let i = 0; i < expectedBatchUnits.length; i++) {
          const exp = expectedBatchUnits[i];
          const act = units[i];
          check(act && typeof act === 'object', `UNIT_PLAN_MISMATCH_AFTER_ADMISSION:${i}`);
          check(!seenBatchUnitIds.has(act.unitId), `BATCH_UNIT_ORDER_OR_DUPLICATE_MISMATCH:${batchId}:${act.unitId}`);
          seenBatchUnitIds.add(act.unitId);
          check(act.unitId === exp.unitId, `BATCH_UNIT_ORDER_OR_DUPLICATE_MISMATCH:${batchId}:${i}:${act.unitId}`);
          for (const field of CANONICAL_HELDOUT_UNIT_FIELDS) {
            check(act[field] === exp[field], `UNIT_PLAN_MISMATCH_AFTER_ADMISSION:${exp.unitId}:${field}`);
          }
          const expectedGen = admissionRecord.heldoutPlans.plansByCellId[exp.unitId];
          check(
            Math.abs((act.rateRps ?? 0) - expectedGen.rateRps) <= 1e-12,
            `UNIT_PLAN_MISMATCH_AFTER_ADMISSION:${exp.unitId}:rateRps`
          );
          if (act.planHash !== undefined) {
            check(act.planHash === expectedGen.planHash, `UNIT_PLAN_MISMATCH_AFTER_ADMISSION:${exp.unitId}:planHash`);
          }
          if (act.fitHash !== undefined) {
            check(act.fitHash === expectedGen.plan.fitHash, `UNIT_PLAN_MISMATCH_AFTER_ADMISSION:${exp.unitId}:fitHash`);
          }
        }
        check(
          admissionRecord.admitted,
          `STORAGE_REMAINING_STUDY_CAP_EXCEEDED:${batchId}:peak=${admissionRecord.projectedPeakBytes}:cap=${admissionRecord.capBytes}:shortfall=${admissionRecord.shortfallBytes}`
        );
        // Dispatch ONLY the independently constructed canonical admitted units.
        admittedDispatchUnits = expectedBatchUnits;
      }
    } catch (err) {
      // Save rejected preflight evidence SEPARATELY; leave permanent attempt/transcript untouched.
      const rejectTx = store.writeProcessTranscript(
        batchId,
        invocationId,
        { status: 'REJECTED_PREFLIGHT', packetSha256, error: String(err?.message ?? err), wallMs: clock.nowMs() - startMs },
        { attemptConsumedByThisInvocation: false }
      );
      return freeze({
        status: 'REJECTED_PREFLIGHT',
        attemptConsumed: false,
        error: String(err?.message ?? err),
        rejectedTranscriptSha256: rejectTx.sha256,
        admission: admissionRecord ? freeze({ admitted: admissionRecord.admitted, projectedPeakBytes: admissionRecord.projectedPeakBytes, capBytes: admissionRecord.capBytes, shortfallBytes: admissionRecord.shortfallBytes }) : null,
      });
    }

    // --- Atomic single-use attempt consumption ---
    attemptRecord = store.consumeUnitAttemptAtomic(batchId, {
      invocationId,
      packetSha256,
      receiptSha256: hash(receipt),
      startedAt: clock.isoNow(),
      executionMode: isDryRunForTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY',
    });
    attemptConsumed = true;

    const completedUnits = [];
    let fatalError = null;
    try {
      for (const unit of admittedDispatchUnits) {
        const outcome = workerLauncher(unit);
        validateV6OutcomeAndCleanup(outcome);
        const colObj = outcome.collection && outcome.collection.packetSha256 === undefined
          ? { ...outcome.collection, packetSha256 }
          : outcome.collection;
        const written = store.writePhysicalCollection(unit.unitId, colObj);
        if (Array.isArray(outcome.monitorSamples)) {
          store.writeMonitorLog(unit.unitId, outcome.monitorSamples);
        }
        completedUnits.push({ unitId: unit.unitId, sha256: written.sha256, byteLength: written.byteLength });
      }
      store.verifyStudyIntegrity();
    } catch (err) {
      fatalError = String(err?.message ?? err);
    }

    const endBeforeAckMs = clock.nowMs();
    const postAckStartMs = clock.nowMs();
    const tx = store.writeProcessTranscript(
      batchId,
      invocationId,
      {
        status: fatalError ? 'FAILED' : 'VERIFIED_COMPLETED',
        packetSha256,
        error: fatalError,
        completedUnits,
        workWallMs: endBeforeAckMs - startMs,
        planIdentityHash: admissionRecord?.planIdentityHash ?? null,
        admissionHash: admissionRecord?.admissionHash ?? null,
        lockedFitCHash: admissionRecord?.lockedFitCHash ?? null,
        lockedFitVHash: admissionRecord?.lockedFitVHash ?? null,
      },
      { attemptConsumedByThisInvocation: true }
    );
    const postAckElapsedMs = clock.nowMs() - postAckStartMs;
    if (!fatalError && postAckElapsedMs > CONFIRMATORY_LIMITS.supervisorAckAllowanceMs) {
      fatalError = `POST_ACK_WALL_ALLOWANCE_EXCEEDED:${postAckElapsedMs}`;
    }

    return freeze({
      status: fatalError ? 'FAILED' : 'VERIFIED_COMPLETED',
      batchId,
      attemptConsumed,
      attemptSha256: attemptRecord.sha256,
      transcriptSha256: tx.sha256,
      completedUnits,
      planIdentityHash: admissionRecord?.planIdentityHash ?? null,
      admissionHash: admissionRecord?.admissionHash ?? null,
      postAckElapsedMs,
      totalWallMs: clock.nowMs() - startMs,
      error: fatalError,
    });
  } finally {
    if (studyLock != null) {
      studyLock.release();
    }
  }
}

/**
 * Runs a bounded offline prediction slot across the 252 unique planned records.
 * - Reconstructs retained work STRICTLY from verified persisted disk files (never trusts caller retainedRoleKeys).
 * - Requires predecessor continuation approval and on-disk predecessor reconciliation (for offline-2).
 * - Enforces exclusive admitted-role markers so interrupted admitted roles stay UNRESOLVED_INTERRUPTED (no auto-retry).
 * - Re-reads and reconciles the complete disk store at finalization before reporting completion state.
 */
export function runConfirmatoryOfflineSlot({
  slotId,
  offlinePlan,
  expectedOfflinePlan = null,
  lockedFitC = null,
  lockedFitV = null,
  ablationFitHashes = null,
  retainedRoleKeys = null,
  packetSha256,
  receipt,
  continuationReceipt = null,
  priorBatchEvidence = null,
  store,
  enginePredict,
  clock,
  invocationId,
  isDryRunForTestOnly = false,
}) {
  const startMs = clock.nowMs();
  let initialDiskScan = null;
  let expectedRolesMap = null;
  let expectedFitHashByTierFamily = null;
  let priorOnDisk = null;
  let studyLock = null;

  try {
    try {
      // Acquire exclusive study ownership from preflight through final reconciliation & publication.
      studyLock = store.acquireStudyLock({ unitId: slotId, invocationId, packetSha256 });

      check(Object.prototype.hasOwnProperty.call(OFFLINE_PREDECESSOR_BY_SLOT, slotId), `OFFLINE_SLOT_ID_INVALID:${slotId}`);
      verifyConfirmatoryReceipt(receipt, { expectedPacketSha256: packetSha256, expectedUnitOrBatch: slotId, isDryRunForTestOnly });
      const expectedFromBatch = OFFLINE_PREDECESSOR_BY_SLOT[slotId];
      check(priorBatchEvidence != null && typeof priorBatchEvidence === 'object', 'PRIOR_BATCH_EVIDENCE_MISSING');
      check(
        priorBatchEvidence.batchId === expectedFromBatch,
        `PRIOR_BATCH_ID_MISMATCH:expected=${expectedFromBatch}:actual=${priorBatchEvidence.batchId}`
      );
      verifyContinuationApproval(continuationReceipt, {
        expectedPacketSha256: packetSha256,
        expectedFromBatch,
        expectedToBatch: slotId,
        expectedPriorAttemptSha256: priorBatchEvidence.attemptSha256,
        expectedPriorTranscriptSha256: priorBatchEvidence.transcriptSha256,
        isDryRunForTestOnly,
      });
      priorOnDisk = verifyPredecessorOnDisk(store.studyDir, expectedFromBatch, priorBatchEvidence, {
        expectedPacketSha256: packetSha256,
        isDryRunForTestOnly,
        requiredOnDisk: slotId === 'offline-2',
      });
      validateOfflinePlanBeforeAttempt(offlinePlan, expectedOfflinePlan);

      expectedRolesMap = buildExpectedOfflineRolesMap();
      expectedFitHashByTierFamily = buildExpectedFitHashMap({ lockedFitC, lockedFitV, ablationFitHashes });
      const allowedSlotIds = slotId === 'offline-1' ? [] : ['offline-1'];

      initialDiskScan = store.scanAndVerifyPersistedOfflineStore({
        expectedRolesMap,
        expectedPacketSha256: packetSha256,
        expectedFitHashByTierFamily,
        allowedSlotIds,
      });

      if (slotId === 'offline-1') {
        check(
          initialDiskScan.persistedTotalCount === 0 && initialDiskScan.unresolvedInterruptedCount === 0,
          `FRESH_OFFLINE_1_HAS_UNSUPPORTED_RECORDS:${initialDiskScan.persistedTotalCount}:${initialDiskScan.unresolvedInterruptedCount}`
        );
      } else {
        const priorTx = priorOnDisk.transcript;
        const priorInvId = priorOnDisk.attempt.invocationId;
        for (const [rk, rec] of initialDiskScan.retainedByRoleKey.entries()) {
          check(rec.slotId === 'offline-1', `PRIOR_RECORD_WRONG_SLOT:${rk}:${rec.slotId}`);
          check(rec.invocationId === priorInvId, `PRIOR_RECORD_INVOCATION_MISMATCH:${rk}`);
        }
        // Strict P4 rule: valid 64-hex predecessor storeRecordsHash is MANDATORY (no count-only fallback).
        check(
          typeof priorTx.storeRecordsHash === 'string' && /^[a-f0-9]{64}$/.test(priorTx.storeRecordsHash),
          'PRIOR_STORE_RECORDS_HASH_MISSING_OR_INVALID'
        );
        check(Array.isArray(priorTx.processedRoleKeys), 'PRIOR_PROCESSED_ROLE_KEYS_MISSING');
        const expectedPriorSet = new Set(priorTx.processedRoleKeys);
        check(
          setsEqual(expectedPriorSet, initialDiskScan.retainedRoleKeys),
          `PRIOR_TRANSCRIPT_ROLE_SET_MISMATCH:tx=${expectedPriorSet.size}:disk=${initialDiskScan.retainedRoleKeys.size}`
        );
        check(
          initialDiskScan.persistedTotalCount === priorTx.persistedTotalCount &&
            initialDiskScan.persistedSuccessCount === priorTx.persistedSuccessCount &&
            initialDiskScan.persistedErrorCount === priorTx.persistedErrorCount,
          'PRIOR_TRANSCRIPT_OUTCOME_COUNTS_MISMATCH'
        );
        check(
          priorTx.storeRecordsHash === initialDiskScan.storeRecordsHash,
          `PRIOR_STORE_RECORDS_HASH_MISMATCH:expected=${priorTx.storeRecordsHash}:actual=${initialDiskScan.storeRecordsHash}`
        );
      }

      // Never trust caller-supplied retainedRoleKeys as authority; if provided, require exact match with disk.
      if (retainedRoleKeys != null) {
        check(retainedRoleKeys instanceof Set, 'RETAINED_ROLE_KEYS_MUST_BE_SET');
        check(
          setsEqual(retainedRoleKeys, initialDiskScan.retainedRoleKeys),
          `RETAINED_ROLE_KEYS_MISMATCH_DISK:claimed=${retainedRoleKeys.size}:verified=${initialDiskScan.retainedRoleKeys.size}`
        );
      }

      // Remaining offline storage admission BEFORE consuming slot attempt.
      const remainingOfflineRecords = Math.max(0, 252 - initialDiskScan.persistedTotalCount - initialDiskScan.unresolvedInterruptedCount);
      const remainingSlots = slotId === 'offline-1' ? 2 : 1;
      const OFF = OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes;
      const META = OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation;
      let running = store.getTotalBytesUsed();
      let peak = running;
      for (let i = 0; i < remainingOfflineRecords; i++) {
        const p = running + ADMITTED_MARKER_MAX_BYTES + OFF * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
        if (p > peak) peak = p;
        running += OFF;
      }
      for (let sl = 0; sl < remainingSlots; sl++) {
        const p = running + META * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
        if (p > peak) peak = p;
        running += META;
      }
      check(
        peak <= CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
        `STORAGE_REMAINING_STUDY_CAP_EXCEEDED:${slotId}:peak=${peak}:cap=${CONFIRMATORY_LIMITS.maxCumulativeStudyBytes}:shortfall=${peak - CONFIRMATORY_LIMITS.maxCumulativeStudyBytes}`
      );
    } catch (err) {
      const rejectTx = store.writeProcessTranscript(
        slotId,
        invocationId,
        { status: 'REJECTED_PREFLIGHT', packetSha256, error: String(err?.message ?? err), wallMs: clock.nowMs() - startMs },
        { attemptConsumedByThisInvocation: false }
      );
      return freeze({ status: 'REJECTED_PREFLIGHT', attemptConsumed: false, error: String(err?.message ?? err), rejectedTranscriptSha256: rejectTx.sha256 });
    }

    const attempt = store.consumeUnitAttemptAtomic(slotId, {
      invocationId,
      packetSha256,
      receiptSha256: hash(receipt),
      startedAt: clock.isoNow(),
      executionMode: isDryRunForTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY',
    });

    const allEntries = offlinePlan.batches.flatMap(b => b.records);
    const seenThisRun = new Set();
    const processed = [];
    const processedRoleKeys = [];
    let skipped = 0;
    let unresolvedSkipped = 0;
    let stopReason = null;
    let fatalError = null;

    try {
      for (const entry of allEntries) {
        check(!seenThisRun.has(entry.roleKey), `DUPLICATE_DISPATCH:${entry.roleKey}`);
        seenThisRun.add(entry.roleKey);
        if (initialDiskScan.retainedRoleKeys.has(entry.roleKey)) {
          const retainedRec = initialDiskScan.retainedByRoleKey.get(entry.roleKey);
          check(
            retainedRec != null &&
              (retainedRec.status === 'SUCCESS' || retainedRec.status === 'ERROR') &&
              typeof retainedRec.recordHash === 'string' &&
              /^[a-f0-9]{64}$/.test(retainedRec.recordHash),
            `RETAINED_OUTCOME_UNVERIFIED:${entry.roleKey}`
          );
          skipped++;
          continue;
        }
        if (initialDiskScan.unresolvedInterruptedRoleKeys.has(entry.roleKey)) {
          unresolvedSkipped++;
          continue;
        }
        const elapsed = clock.nowMs() - startMs;
        const remaining = CONFIRMATORY_LIMITS.maxOfflineInvocationWallMs - elapsed;
        if (remaining < CONFIRMATORY_LIMITS.reserveOfflineWallMs) {
          stopReason = 'INSUFFICIENT_TIME_RESERVE';
          break;
        }
        store.reserveForOfflineUnit(entry.roleKey);
        store.writeAdmittedRoleMarker(entry.roleKey, { slotId, invocationId, packetSha256 });

        const fitKey = `${entry.fitTier}|${entry.family}`;
        const fitHash = expectedFitHashByTierFamily?.[fitKey] ?? null;

        let outcome;
        let thrownError = null;
        try {
          outcome = enginePredict(entry);
        } catch (predErr) {
          thrownError = predErr;
        }

        let recordBody;
        if (thrownError != null || outcome?.status === 'ERROR') {
          const errCode = thrownError != null ? String(thrownError?.message ?? thrownError) : String(outcome?.errorCode ?? 'ENGINE_ERROR');
          recordBody = {
            format: OFFLINE_RECORD_FORMAT,
            version: CONFIRMATORY_VERSION,
            packetSha256,
            slotId,
            invocationId,
            roleKey: entry.roleKey,
            fitTier: entry.fitTier,
            family: entry.family,
            rho: entry.rho,
            candidate: entry.candidate,
            seed: entry.seed,
            isPrimaryConfirmatory: entry.isPrimaryConfirmatory,
            isIn15SeedPanel: entry.isIn15SeedPanel,
            isAblationExtra: entry.isAblationExtra,
            diagnosticOnly: entry.diagnosticOnly,
            fitHash,
            status: 'ERROR',
            inputHash: null,
            metrics: null,
            errorCode: errCode || 'ENGINE_ERROR',
          };
        } else {
          const status = outcome?.status;
          check(status === 'SUCCESS', `OFFLINE_OUTCOME_STATUS_INVALID:${entry.roleKey}:${status}`);
          const inputHash = outcome.inputHash ?? (isDryRunForTestOnly ? hash({ syntheticInput: true, roleKey: entry.roleKey }) : null);
          check(typeof inputHash === 'string' && /^[a-f0-9]{64}$/.test(inputHash), `OFFLINE_SUCCESS_INPUT_HASH_MISSING:${entry.roleKey}`);
          const metrics = outcome.metrics ?? (isDryRunForTestOnly ? { synthetic: true } : null);
          check(metrics != null && typeof metrics === 'object', `OFFLINE_SUCCESS_METRICS_MISSING:${entry.roleKey}`);
          recordBody = {
            format: OFFLINE_RECORD_FORMAT,
            version: CONFIRMATORY_VERSION,
            packetSha256,
            slotId,
            invocationId,
            roleKey: entry.roleKey,
            fitTier: entry.fitTier,
            family: entry.family,
            rho: entry.rho,
            candidate: entry.candidate,
            seed: entry.seed,
            isPrimaryConfirmatory: entry.isPrimaryConfirmatory,
            isIn15SeedPanel: entry.isIn15SeedPanel,
            isAblationExtra: entry.isAblationExtra,
            diagnosticOnly: entry.diagnosticOnly,
            fitHash,
            status: 'SUCCESS',
            inputHash,
            metrics,
            errorCode: null,
          };
        }

        const written = store.writeOfflineRecord(entry.roleKey, recordBody);
        store.clearAdmittedRoleMarker(entry.roleKey);
        processed.push({ roleKey: entry.roleKey, status: recordBody.status, sha256: written.sha256, recordHash: written.recordHash });
        processedRoleKeys.push(entry.roleKey);
      }
      store.verifyStudyIntegrity();
    } catch (err) {
      fatalError = String(err?.message ?? err);
      stopReason = 'ERROR';
    }

    // Mandatory finalization re-read & full disk reconciliation (never trusts loop exit or skippedCount).
    let finalDiskScan = null;
    let retainedSubsetTampered = false;
    try {
      finalDiskScan = store.scanAndVerifyPersistedOfflineStore({
        expectedRolesMap,
        expectedPacketSha256: packetSha256,
        expectedFitHashByTierFamily,
        allowedSlotIds: slotId === 'offline-1' ? ['offline-1'] : ['offline-1', 'offline-2'],
      });
      // Re-verify the entire original retained subset was not mutated mid-invocation.
      const finalRetainedSubset = new Map();
      for (const [rk, origRec] of initialDiskScan.retainedByRoleKey.entries()) {
        const curRec = finalDiskScan.retainedByRoleKey.get(rk);
        if (
          curRec == null ||
          curRec.recordHash !== origRec.recordHash ||
          curRec.status !== origRec.status ||
          curRec.slotId !== origRec.slotId ||
          curRec.invocationId !== origRec.invocationId ||
          curRec.fitHash !== origRec.fitHash ||
          curRec.inputHash !== origRec.inputHash ||
          curRec.errorCode !== origRec.errorCode
        ) {
          retainedSubsetTampered = true;
          throw new Error(`RETAINED_SUBSET_MUTATED_MID_INVOCATION:${rk}`);
        }
        finalRetainedSubset.set(rk, curRec);
      }
      if (hashRecordSubset(finalRetainedSubset) !== initialDiskScan.storeRecordsHash) {
        retainedSubsetTampered = true;
        throw new Error('RETAINED_SUBSET_MUTATED_MID_INVOCATION:HASH');
      }
    } catch (scanErr) {
      if (String(scanErr?.message ?? '').startsWith('RETAINED_SUBSET_MUTATED_MID_INVOCATION')) {
        retainedSubsetTampered = true;
      }
      fatalError = fatalError ? `${fatalError};FINAL_DISK_SCAN:${scanErr.message}` : `FINAL_DISK_SCAN:${scanErr.message}`;
      stopReason = 'ERROR';
    }

    const all252OutcomesRetained =
      !retainedSubsetTampered &&
      finalDiskScan != null &&
      finalDiskScan.persistedTotalCount === 252 &&
      finalDiskScan.unresolvedInterruptedCount === 0 &&
      finalDiskScan.missingRoleCount === 0;
    const all252Succeeded =
      all252OutcomesRetained &&
      finalDiskScan.persistedSuccessCount === 252 &&
      finalDiskScan.persistedErrorCount === 0;

    let studyCompletionState;
    if (retainedSubsetTampered) studyCompletionState = 'INCOMPLETE_RETAINED_SUBSET_TAMPERED';
    else if (finalDiskScan == null) studyCompletionState = 'INCOMPLETE_FINAL_SCAN_FAILED';
    else if (finalDiskScan.unresolvedInterruptedCount > 0) studyCompletionState = 'INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED';
    else if (all252Succeeded) studyCompletionState = 'ALL_252_OUTCOMES_RETAINED_ALL_SUCCESS';
    else if (all252OutcomesRetained) studyCompletionState = 'ALL_252_OUTCOMES_RETAINED_WITH_ERRORS';
    else studyCompletionState = 'PARTIAL_RETAINED';

    if (all252OutcomesRetained && stopReason == null) {
      stopReason = 'ALL_252_RECORDS_COMPLETE';
    } else if (stopReason == null) {
      stopReason = 'INCOMPLETE_STUDY';
    }

    const slotCleanPartialInvocation =
      !fatalError &&
      !all252OutcomesRetained &&
      finalDiskScan != null &&
      finalDiskScan.unresolvedInterruptedCount === 0;

    const postAckStart = clock.nowMs();
    const tx = store.writeProcessTranscript(
      slotId,
      invocationId,
      {
        status: fatalError ? 'FAILED' : 'VERIFIED_COMPLETED',
        packetSha256,
        stopReason,
        studyCompletionState,
        slotCleanPartialInvocation,
        all252OutcomesRetained,
        all252Succeeded,
        error: fatalError,
        processedCount: processed.length,
        processedRoleKeys,
        skipped,
        unresolvedSkipped,
        persistedTotalCount: finalDiskScan?.persistedTotalCount ?? null,
        persistedSuccessCount: finalDiskScan?.persistedSuccessCount ?? null,
        persistedErrorCount: finalDiskScan?.persistedErrorCount ?? null,
        unresolvedInterruptedCount: finalDiskScan?.unresolvedInterruptedCount ?? null,
        storeRecordsHash: finalDiskScan?.storeRecordsHash ?? null,
      },
      { attemptConsumedByThisInvocation: true }
    );
    const postAckElapsedMs = clock.nowMs() - postAckStart;
    if (!fatalError && postAckElapsedMs > CONFIRMATORY_LIMITS.supervisorAckAllowanceMs) {
      fatalError = `POST_ACK_WALL_ALLOWANCE_EXCEEDED:${postAckElapsedMs}`;
    }

    return freeze({
      status: fatalError ? 'FAILED' : 'VERIFIED_COMPLETED',
      slotId,
      attemptConsumed: true,
      attemptSha256: attempt.sha256,
      transcriptSha256: tx.sha256,
      processedCount: processed.length,
      processedRoleKeys,
      skippedCount: skipped,
      unresolvedSkippedCount: unresolvedSkipped,
      persistedTotalCount: finalDiskScan?.persistedTotalCount ?? null,
      persistedSuccessCount: finalDiskScan?.persistedSuccessCount ?? null,
      persistedErrorCount: finalDiskScan?.persistedErrorCount ?? null,
      unresolvedInterruptedCount: finalDiskScan?.unresolvedInterruptedCount ?? null,
      missingRoleCount: finalDiskScan?.missingRoleCount ?? null,
      storeRecordsHash: finalDiskScan?.storeRecordsHash ?? null,
      all252OutcomesRetained,
      all252Succeeded,
      studyCompletionState,
      slotCleanPartialInvocation,
      confirmatoryNumericalAccepted: false,
      releaseAccepted: false,
      productionCalibrated: false,
      stopReason,
      postAckElapsedMs,
      error: fatalError,
    });
  } finally {
    if (studyLock != null) {
      studyLock.release();
    }
  }
}

/**
 * Derives the standalone invocation plan for an 8 GB Windows laptop directly from registered limits.
 * Clearly distinguishes logical offline batches (6), physical captures (26), and standalone invocations (6 nominal / 7 contingency).
 */
export function estimateStandaloneWorkflow() {
  return freeze({
    physicalCaptures: 26,
    physicalBatches: [
      { batchId: 'fit-1', captures: 4, plannedWorkMs: 1060000, approxMinutesWithOverhead: 18.5 },
      { batchId: 'fit-2', captures: 4, plannedWorkMs: 1060000, approxMinutesWithOverhead: 18.5 },
      { batchId: 'heldout-1', captures: 6, plannedWorkMs: 1287000, approxMinutesWithOverhead: 22.0 },
      { batchId: 'heldout-2', captures: 6, plannedWorkMs: 1287000, approxMinutesWithOverhead: 22.0 },
      { batchId: 'heldout-3', captures: 6, plannedWorkMs: 1287000, approxMinutesWithOverhead: 22.0 },
    ],
    physicalStandaloneInvocations: 5,
    offlineUniqueRecords: 252,
    offlineLogicalBatches: 6,
    offlineRecordsPerLogicalBatch: 42,
    measuredFollowupPaceMsPerRecord: 310, // Observed on this laptop in followup-r1 (734 recs / 225s, 178 recs / 61s)
    estimatedOfflineComputeMs: 252 * 310, // ~78.1 s
    offlineSlotBudgetMs: CONFIRMATORY_LIMITS.maxOfflineInvocationWallMs,
    offlineEffectiveWorkWindowMs: CONFIRMATORY_LIMITS.maxOfflineInvocationWallMs - CONFIRMATORY_LIMITS.reserveOfflineWallMs,
    offlineStandaloneInvocationsNominal: 1,
    offlineStandaloneInvocationsContingency: 2,
    totalStandaloneInvocationsNominal: 6,
    totalStandaloneInvocationsContingency: 7,
    uncertaintyNote: 'Derived from measured followup-r1 pace (~310 ms/record on this laptop, including binding verification). Because 252 records (~78 s) sits below the 225 s effective work window (300 s - 75 s reserve), 1 offline invocation is expected nominally, with 1 contingency slot if host slowdown exceeds ~2.9x. Storage fits inside the unchanged 64-MiB cap under Option C (single persistent row copy + schema-derived bounds: 53.64 MiB peak at 25.0 ms / 59.37 MiB peak at 22.0 ms floor), pending explicit owner sign-off on Option C policy terms and live V6 wiring; unchanged R2 dual-copy and generic 2048-B ceilings remain infeasible inside 64 MiB.',
  });
}

import { makeSlotClock, observeOwnedRole, observeWindowsBrokerRole } from './parent-watchdog.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMITTED_MARKER_MAX_BYTES,
  AUTHORITATIVE_COMMIT_POINT,
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  EXPECTED_V6_JOB_LIMITS,
  FAILURE_EVIDENCE_RESERVE_BYTES,
  FINALIZATION_CONFLICT_FORMAT,
  FINALIZATION_RECORD_FORMAT,
  OFFLINE_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  TRANSCRIPT_FORMAT,
  adaptConfirmatoryProducerOutcome,
  check,
  freeze,
  hash,
} from './contract.mjs';
import { buildConfirmatoryPhysicalPlan } from './planner.mjs';
import { buildAblationFits } from './pooled-fit.mjs';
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
  expectedPriorFinalizationSha256,
  expectedPriorObserverAckSha256,
  expectedPriorContinuationGrantSha256,
  expectedPriorObservedPostAckMs = null,
  isDryRunForTestOnly = false,
}) {
  check(contReceipt && typeof contReceipt === 'object', 'CONTINUATION_RECEIPT_MISSING');
  check(contReceipt.format === 'RL_SV_CONFIRMATORY_CONTINUATION_R1', 'CONTINUATION_FORMAT_INVALID');
  check(contReceipt.templateOnly !== true, 'CONTINUATION_IS_TEMPLATE');
  check(contReceipt.authorized === true && contReceipt.ownerApproved === true, 'CONTINUATION_NOT_APPROVED');
  check(contReceipt.packetSha256 === expectedPacketSha256, 'CONTINUATION_PACKET_MISMATCH');
  check(contReceipt.fromBatch === expectedFromBatch && contReceipt.toBatch === expectedToBatch, 'CONTINUATION_BATCH_MISMATCH');
  check(
    typeof contReceipt.priorAttemptSha256 === 'string' && /^[a-f0-9]{64}$/.test(contReceipt.priorAttemptSha256),
    'CONTINUATION_ATTEMPT_HASH_REQUIRED'
  );
  check(contReceipt.priorAttemptSha256 === expectedPriorAttemptSha256, 'CONTINUATION_ATTEMPT_HASH_MISMATCH');
  check(
    typeof contReceipt.priorTranscriptSha256 === 'string' && /^[a-f0-9]{64}$/.test(contReceipt.priorTranscriptSha256),
    'CONTINUATION_TRANSCRIPT_HASH_REQUIRED'
  );
  check(contReceipt.priorTranscriptSha256 === expectedPriorTranscriptSha256, 'CONTINUATION_TRANSCRIPT_HASH_MISMATCH');
  check(
    typeof contReceipt.priorFinalizationSha256 === 'string' && /^[a-f0-9]{64}$/.test(contReceipt.priorFinalizationSha256),
    'CONTINUATION_FINALIZATION_HASH_REQUIRED'
  );
  check(contReceipt.priorFinalizationSha256 === expectedPriorFinalizationSha256, 'CONTINUATION_FINALIZATION_HASH_MISMATCH');
  check(
    typeof contReceipt.priorObserverAckSha256 === 'string' && /^[a-f0-9]{64}$/.test(contReceipt.priorObserverAckSha256),
    'CONTINUATION_OBSERVER_ACK_HASH_REQUIRED'
  );
  check(contReceipt.priorObserverAckSha256 === expectedPriorObserverAckSha256, 'CONTINUATION_OBSERVER_ACK_HASH_MISMATCH');
  check(
    typeof contReceipt.priorContinuationGrantSha256 === 'string' && /^[a-f0-9]{64}$/.test(contReceipt.priorContinuationGrantSha256),
    'CONTINUATION_GRANT_HASH_REQUIRED'
  );
  check(contReceipt.priorContinuationGrantSha256 === expectedPriorContinuationGrantSha256, 'CONTINUATION_GRANT_HASH_MISMATCH');
  check(
    typeof contReceipt.priorObservedPostAckMs === 'number' &&
      Number.isFinite(contReceipt.priorObservedPostAckMs) &&
      contReceipt.priorObservedPostAckMs >= 0 &&
      contReceipt.priorObservedPostAckMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
    'CONTINUATION_OUTER_TIMING_INVALID'
  );
  if (expectedPriorObservedPostAckMs != null) {
    check(
      Math.abs(contReceipt.priorObservedPostAckMs - expectedPriorObservedPostAckMs) <= 1e-9,
      'CONTINUATION_OUTER_TIMING_MISMATCH'
    );
  }
  if (!isDryRunForTestOnly) {
    check(contReceipt.syntheticTestOnly !== true, 'SYNTHETIC_CONTINUATION_FORBIDDEN_IN_LIVE_MODE');
  }
  return freeze(contReceipt);
}

function validateHostPreflight(host) {
  check(host && typeof host === 'object', 'HOST_STATUS_MISSING');
  check(
    typeof host.availableMiB === 'number' &&
      Number.isFinite(host.availableMiB) &&
      host.availableMiB >= CONFIRMATORY_LIMITS.minAvailableBeforeMiB,
    `PRELAUNCH_RAM_BELOW_2048:${host.availableMiB}`
  );
  check(
    Number.isSafeInteger(host.logicalCpus) && host.logicalCpus >= CONFIRMATORY_LIMITS.minLogicalCpus,
    `LOW_LOGICAL_CPUS:${host.logicalCpus}`
  );
  check(host.acStatus === 'Online', `AC_POWER_NOT_ONLINE:${host.acStatus}`);
}

function makeMonotonicClock(source) {
  let last = -Infinity;
  let fault =
    source == null || typeof source.nowMs !== 'function' || typeof source.isoNow !== 'function'
      ? new Error('PHYSICAL_CLOCK_INVALID')
      : null;
  function latchFault() {
    if (!fault) fault = new Error('PHYSICAL_CLOCK_INVALID');
    return fault;
  }
  function nowMs() {
    if (fault) throw fault;
    try {
      const value = source.nowMs();
      check(
        typeof value === 'number' && Number.isFinite(value) && value >= 0 && value >= last,
        'PHYSICAL_CLOCK_INVALID'
      );
      last = value;
      return value;
    } catch {
      throw latchFault();
    }
  }
  function isoNow() {
    if (fault) throw fault;
    try {
      const iso = source.isoNow();
      check(
        typeof iso === 'string' && iso.length > 0 && !Number.isNaN(Date.parse(iso)),
        'PHYSICAL_CLOCK_INVALID'
      );
      return iso;
    } catch {
      throw latchFault();
    }
  }
  return {
    nowMs,
    isoNow,
  };
}

export function validateV6OutcomeAndCleanup(outcome) {
  check(outcome && typeof outcome === 'object', 'WORKER_OUTCOME_MISSING');
  check(outcome.v6DllSha256 === QUALIFIED_V6_DLL_SHA256, 'V6_DLL_SHA_MISMATCH');
  const expectedFlags = '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16);
  check(outcome.limitsFlags === expectedFlags, `V6_JOB_FLAGS_MISMATCH:${outcome.limitsFlags}`);
  check(outcome.jobCommitBytes === EXPECTED_V6_JOB_LIMITS.jobCommitBytes, 'V6_JOB_COMMIT_MISMATCH');
  check(outcome.activeProcessLimit === EXPECTED_V6_JOB_LIMITS.activeProcessLimit, 'V6_ACTIVE_LIMIT_MISMATCH');
  for (const duration of [outcome.maxMonitorGapMs, outcome.workDurationMs, outcome.cleanupDurationMs]) {
    check(Number.isFinite(duration) && duration >= 0, 'WORKER_DURATION_INVALID');
  }
  check(outcome.timedOut === false, 'WORKER_TIMED_OUT_OR_UNPROVEN');
  check(outcome.terminationError === 0, 'WORKER_TERMINATION_UNPROVEN');
  check(outcome.rootExited === true && outcome.jobEmptyVerified === true, 'WORKER_TREE_UNPROVEN');
  check(
    typeof outcome.minDuringAvailableMiB === 'number' &&
      Number.isFinite(outcome.minDuringAvailableMiB) &&
      outcome.minDuringAvailableMiB >= CONFIRMATORY_LIMITS.minAvailableDuringMiB,
    `DURING_RAM_BELOW_1536:${outcome.minDuringAvailableMiB}`
  );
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
  store,
  expectedFromBatch,
  priorBatchEvidence,
  { expectedPacketSha256, isDryRunForTestOnly = false, allowedActiveLockInvocationId = null }
) {
  return store.verifyAuthoritativeUnitCompletion(expectedFromBatch, {
    expectedPacketSha256,
    expectedAttemptSha256: priorBatchEvidence.attemptSha256,
    expectedTranscriptSha256: priorBatchEvidence.transcriptSha256,
    expectedFinalizationSha256: priorBatchEvidence.finalizationSha256,
    expectedObserverAckSha256: priorBatchEvidence.observerAckSha256,
    expectedContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,
    expectedObservedPostAckMs: priorBatchEvidence.observedPostAckMs ?? null,
    isDryRunForTestOnly,
    requiredOnDisk: true,
    allowedActiveLockInvocationId,
  });
}

export function createSyntheticTestObserver(clock, { observerId = 'synthetic-test-observer', observerClockDomain = 'SYNTHETIC_FAKE_CLOCK' } = {}) {
  const fn = (ctx) => {
    const observedPostAckElapsedMs = clock.nowMs() - ctx.postAckStartMs;
    return recordIndependentObserverAck({
      store: ctx.store,
      unitId: ctx.unitId,
      invocationId: ctx.invocationId,
      packetSha256: ctx.packetSha256,
      attemptSha256: ctx.attemptSha256,
      transcriptSha256: ctx.transcriptSha256,
      finalizationSha256: ctx.finalizationSha256,
      workerResult: ctx.workerResult,
      observedPostAckElapsedMs,
      observerId,
      observerClockDomain,
      observerMode: 'SYNTHETIC_TEST_OBSERVER',
      syntheticTestOnly: true,
      clock,
      postAckStartMs: ctx.postAckStartMs,
    });
  };
  fn.isSyntheticTestOnly = true;
  return fn;
}

export function recordIndependentObserverAck({
  store,
  unitId,
  invocationId,
  packetSha256,
  attemptSha256,
  transcriptSha256,
  finalizationSha256,
  workerResult,
  observedPostAckElapsedMs,
  observerId,
  observerClockDomain,
  observerMode,
  syntheticTestOnly = false,
  clock = null,
  postAckStartMs = null,
}) {
  check(workerResult && typeof workerResult === 'object', 'OBSERVER_WORKER_RESULT_MISSING');
  check(workerResult.status === 'PROVISIONAL_COMPLETED', `OBSERVER_WORKER_STATUS_INVALID:${workerResult.status}`);
  check(workerResult.error === null, `OBSERVER_WORKER_HAS_ERROR:${workerResult.error}`);
  check(
    typeof workerResult.postAckElapsedMs === 'number' &&
      Number.isFinite(workerResult.postAckElapsedMs) &&
      workerResult.postAckElapsedMs >= 0 &&
      workerResult.postAckElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
    `OBSERVER_WORKER_TIMING_INVALID:${workerResult.postAckElapsedMs}`
  );
  check(
    typeof observedPostAckElapsedMs === 'number' &&
      Number.isFinite(observedPostAckElapsedMs) &&
      observedPostAckElapsedMs >= 0 &&
      observedPostAckElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
    `OBSERVER_POST_ACK_WALL_ALLOWANCE_EXCEEDED:${observedPostAckElapsedMs}`
  );
  check(
    observedPostAckElapsedMs >= workerResult.postAckElapsedMs,
    `OBSERVER_CLOCK_REGRESSION:${observedPostAckElapsedMs}`
  );
  const preCommitDeadlineCheck =
    clock != null && typeof postAckStartMs === 'number'
      ? () => {
          const elapsed = clock.nowMs() - postAckStartMs;
          check(
            elapsed >= 0 && elapsed >= workerResult.postAckElapsedMs,
            `OBSERVER_CLOCK_REGRESSION:${elapsed}`
          );
          check(
            elapsed <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
            `OBSERVER_POST_ACK_WALL_ALLOWANCE_EXCEEDED:${elapsed}`
          );
        }
      : null;
  const written = store.writeObserverAck(
    unitId,
    invocationId,
    {
      authority: 'INDEPENDENT_POST_RENAME_OBSERVER',
      status: 'OBSERVER_VERIFIED_COMPLETED',
      eligibleForContinuation: false,
      observerMode,
      syntheticTestOnly,
      observerId,
      observerClockDomain,
      packetSha256,
      attemptSha256,
      transcriptSha256,
      finalizationSha256,
      workerStatus: workerResult.status,
      workerOutcome: 'WORKER_CLEAN_PENDING_FINALIZATION',
      workerPostAckElapsedMs: workerResult.postAckElapsedMs,
      observedPostAckElapsedMs,
    },
    { preCommitDeadlineCheck }
  );
  return freeze({
    observerAckSha256: written.sha256,
    ackHash: written.ackHash,
    observedPostAckElapsedMs,
    authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
  });
}

function isDeterministicValidationError(msg) {
  if (
    msg.startsWith('PREDECESSOR_OBSERVER_ACK_DISK_HASH_MISMATCH') ||
    msg.startsWith('PREDECESSOR_OBSERVER_ACK_TIMING_MISMATCH') ||
    msg.includes('_MISSING_ON_DISK') ||
    msg.includes('_INCOMPLETE_ON_DISK')
  ) {
    return false;
  }
  return (
    msg.startsWith('PREDECESSOR_OBSERVER_ACK_') ||
    msg.startsWith('PREDECESSOR_CONTINUATION_GRANT_') ||
    msg.startsWith('PREDECESSOR_FINALIZATION_') ||
    msg.startsWith('PREDECESSOR_ATTEMPT_') ||
    msg.startsWith('PREDECESSOR_TRANSCRIPT_') ||
    msg.startsWith('SYNTHETIC_OBSERVER_ACK_FORBIDDEN_IN_LIVE_MODE') ||
    msg.startsWith('SYNTHETIC_CONTINUATION_GRANT_FORBIDDEN_IN_LIVE_MODE') ||
    msg.startsWith('STUDY_BYTE_CAP_EXCEEDED')
  );
}

/**
 * Single authoritative completion reconciliation executed under exclusive `studyLock`.
 * Commit point: `CONTINUATION_GRANT_ATOMIC_RENAME` — positive-only authorization proof.
 * `observer-ack.json` alone NEVER authorizes continuation (`eligibleForContinuation: false`).
 * Only after disk verification passes does the runner atomically publish `continuation-grant.json`.
 * If pre-grant checks fail, no grant is created; a verified conflict record (or retained `study.lock.json`)
 * is persisted as defense-in-depth, and absence of a valid grant guarantees fail-closed continuation even
 * if a conflict lookup returns `ENOENT` or the conflict file is deleted.
 */
function reconcileObserverCompletion({
  store,
  unitId,
  invocationId,
  packetSha256,
  attemptSha256,
  finalized,
  activeObserver,
  clock,
  postAckStartMs,
  isDryRunForTestOnly,
  onUnreconcilableFailure = null,
}) {
  let obsRes = null;
  let obsErr = null;
  try {
    obsRes = activeObserver({
      store,
      unitId,
      invocationId,
      packetSha256,
      attemptSha256,
      transcriptSha256: finalized.transcriptSha256,
      finalizationSha256: finalized.finalizationSha256,
      workerResult: finalized,
      postAckStartMs,
    });
  } catch (err) {
    obsErr = err;
  }

  let verifiedObs = null;
  let recErr = null;
  try {
    // Reconcile strictly from durable disk evidence — NEVER pass untrusted callback digest/timing.
    verifiedObs = store.verifyObserverAckForGrant(unitId, {
      expectedPacketSha256: packetSha256,
      expectedAttemptSha256: attemptSha256,
      expectedTranscriptSha256: finalized.transcriptSha256,
      expectedFinalizationSha256: finalized.finalizationSha256,
      expectedInvocationId: invocationId,
      isDryRunForTestOnly,
      requiredOnDisk: true,
      allowedActiveLockInvocationId: invocationId,
    });
    store.verifyStudyIntegrity();
  } catch (err) {
    recErr = err;
  }

  const writeVerifiedConflict = typeof store.writeAndVerifyFinalizationConflict === 'function'
    ? store.writeAndVerifyFinalizationConflict
    : store.writeFinalizationConflict;

  function failWithDurableConflict(recMsg, obsMsg) {
    const isAckMissingErr = recMsg.startsWith('PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK');
    const isValidationFailure = !isAckMissingErr && isDeterministicValidationError(recMsg);
    let ackRemoved = false;
    let removeErrMsg = null;
    try {
      const remRes = store.removeUnverifiedObserverAck(unitId);
      ackRemoved = remRes?.existedBefore === true && remRes?.removed === true;
    } catch (remErr) {
      ackRemoved = false;
      removeErrMsg = String(remErr?.message ?? remErr);
    }

    let conflictStatus;
    let outcome;
    let errorText;
    let ackAbsenceProven;
    let reconciledFromDisk;
    if (ackRemoved) {
      conflictStatus = 'REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH';
      outcome = isValidationFailure ? 'PUBLICATION_INVALID_ON_DISK' : 'RECONCILIATION_FAILED_ACK_REMOVED';
      errorText = isValidationFailure
        ? `OBSERVER_ACK_FAILED:${recMsg}`
        : `OBSERVER_ACK_RECONCILIATION_FAILED:${recMsg}`;
      ackAbsenceProven = true;
      reconciledFromDisk = isValidationFailure;
    } else if (isAckMissingErr && obsErr != null) {
      conflictStatus = 'REVOKED_OBSERVER_PUBLICATION_FAILED_OR_UNVERIFIED';
      outcome = 'PUBLICATION_FAILED_NO_ACK';
      errorText = `OBSERVER_ACK_FAILED:${obsMsg ?? recMsg}`;
      ackAbsenceProven = false;
      reconciledFromDisk = false;
    } else if (isAckMissingErr) {
      conflictStatus = 'REVOKED_UNVERIFIED_OBSERVER_LOOKUP';
      outcome = 'RECONCILIATION_FAILED_CONFLICT_RECORDED';
      errorText = `OBSERVER_ACK_RECONCILIATION_FAILED:${recMsg}`;
      ackAbsenceProven = false;
      reconciledFromDisk = false;
    } else {
      conflictStatus = isValidationFailure ? 'REVOKED_INVALID_RECONCILIATION' : 'REVOKED_RECONCILIATION_FAILURE';
      outcome = 'RECONCILIATION_FAILED_CONFLICT_RECORDED';
      errorText = isValidationFailure
        ? `OBSERVER_ACK_FAILED:${recMsg}`
        : `OBSERVER_ACK_RECONCILIATION_FAILED:${recMsg}`;
      ackAbsenceProven = false;
      reconciledFromDisk = false;
    }

    try {
      const conflictWritten = writeVerifiedConflict(unitId, invocationId, {
        format: FINALIZATION_CONFLICT_FORMAT,
        status: conflictStatus,
        packetSha256,
        reconciliationError: recMsg,
        observerError: obsMsg,
        ackRemoved,
        removeError: removeErrMsg,
      });
      return freeze({
        status: 'FAILED',
        eligibleForContinuation: false,
        observerAckSha256: null,
        continuationGrantSha256: null,
        observedPostAckElapsedMs: null,
        error: errorText,
        postPublishDiagnostic: obsMsg,
        observerReconciliation: freeze({
          outcome,
          durableDecision: 'FAILED_CONFLICT_RECORDED',
          conflictRecorded: true,
          conflictSha256: conflictWritten?.sha256 ?? null,
          ackAbsenceProven,
          authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
          publicationFailed: true,
          reconciledFromDisk,
          postPublishError: obsMsg,
          reconciliationError: recMsg,
          removeError: removeErrMsg,
        }),
      });
    } catch (conflictErr) {
      if (typeof onUnreconcilableFailure === 'function') {
        onUnreconcilableFailure(conflictErr);
      }
      throw new Error(
        `UNRECONCILABLE_OBSERVER_ACK_STORAGE_FAILURE:${unitId}:${recMsg}:conflictErr=${String(conflictErr?.message ?? conflictErr)}`
      );
    }
  }

  if (verifiedObs == null || recErr != null) {
    return failWithDurableConflict(
      String(recErr?.message ?? recErr ?? ''),
      obsErr != null ? String(obsErr?.message ?? obsErr) : null
    );
  }

  // Publish the positive-only continuation grant atomically AFTER all observer & integrity checks pass.
  let grantWritten = null;
  let grantErr = null;
  try {
    grantWritten = store.writeContinuationGrant(
      unitId,
      invocationId,
      {
        packetSha256,
        attemptSha256,
        transcriptSha256: finalized.transcriptSha256,
        finalizationSha256: finalized.finalizationSha256,
        observerAckSha256: verifiedObs.observerAckSha256,
        observedPostAckElapsedMs: verifiedObs.observedPostAckElapsedMs,
      },
      {
        isDryRunForTestOnly,
        allowedActiveLockInvocationId: invocationId,
        preCommitDeadlineCheck:
          clock != null && typeof postAckStartMs === 'number'
            ? () => {
                const elapsed = (clock.assertOpen?.() ?? clock.nowMs()) - postAckStartMs;
                check(
                  elapsed >= 0 && elapsed >= verifiedObs.observedPostAckElapsedMs,
                  `CONTINUATION_GRANT_CLOCK_REGRESSION:${elapsed}`
                );
                check(
                  elapsed <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
                  `CONTINUATION_GRANT_POST_ACK_WALL_ALLOWANCE_EXCEEDED:${elapsed}`
                );
              }
            : null,
      }
    );
  } catch (err) {
    grantErr = err;
  }

  if (grantErr != null) {
    // Post-rename ambiguity: check if the authoritative grant actually landed on disk cleanly.
    try {
      const reconciledGrant = store.verifyAuthoritativeUnitCompletion(unitId, {
        expectedPacketSha256: packetSha256,
        expectedAttemptSha256: attemptSha256,
        expectedTranscriptSha256: finalized.transcriptSha256,
        expectedFinalizationSha256: finalized.finalizationSha256,
        expectedObserverAckSha256: verifiedObs.observerAckSha256,
        expectedInvocationId: invocationId,
        isDryRunForTestOnly,
        requiredOnDisk: true,
        allowedActiveLockInvocationId: invocationId,
      });
      const diagParts = [];
      if (obsErr != null) diagParts.push(String(obsErr?.message ?? obsErr));
      diagParts.push(`GRANT_POST_PUBLISH_ERROR:${String(grantErr?.message ?? grantErr)}`);
      return freeze({
        status: 'VERIFIED_COMPLETED',
        eligibleForContinuation: true,
        observerAckSha256: reconciledGrant.observerAckSha256,
        continuationGrantSha256: reconciledGrant.continuationGrantSha256,
        observedPostAckElapsedMs: reconciledGrant.observedPostAckElapsedMs,
        error: null,
        postPublishDiagnostic: diagParts.join(';'),
        observerReconciliation: freeze({
          outcome: 'RECONCILED_GRANT_PUBLISHED_AFTER_POST_PUBLISH_ERROR',
          authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
          publicationFailed: false,
          reconciledFromDisk: true,
          postPublishError: diagParts.join(';'),
        }),
      });
    } catch (verifyGrantErr) {
      const corr = store.corroborateContinuationGrantAbsence(unitId);
      if (corr.classification === 'UNANIMOUS_ABSENT') {
        const obsMsg = obsErr != null ? String(obsErr?.message ?? obsErr) : null;
        return failWithDurableConflict(
          `CONTINUATION_GRANT_PUBLISH_FAILED:${String(grantErr?.message ?? grantErr)}`,
          obsMsg
        );
      }
      if (typeof onUnreconcilableFailure === 'function') {
        onUnreconcilableFailure(grantErr);
      }
      throw new Error(
        `UNRECONCILABLE_CONTINUATION_GRANT_STORAGE_FAILURE:${unitId}:grantErr=${String(grantErr?.message ?? grantErr)}:verifyErr=${String(verifyGrantErr?.message ?? verifyGrantErr)}:probe=${corr.classification}:${corr.detail}`
      );
    }
  }

  const grantSha = grantWritten.sha256;
  if (obsErr == null) {
    const digestMatch = obsRes != null && obsRes.observerAckSha256 === verifiedObs.observerAckSha256;
    const timingMatch =
      obsRes != null &&
      typeof obsRes.observedPostAckElapsedMs === 'number' &&
      Math.abs(obsRes.observedPostAckElapsedMs - verifiedObs.observedPostAckElapsedMs) <= 1e-9;
    if (digestMatch && timingMatch) {
      return freeze({
        status: 'VERIFIED_COMPLETED',
        eligibleForContinuation: true,
        observerAckSha256: verifiedObs.observerAckSha256,
        continuationGrantSha256: grantSha,
        observedPostAckElapsedMs: verifiedObs.observedPostAckElapsedMs,
        error: null,
        postPublishDiagnostic: null,
        observerReconciliation: freeze({
          outcome: 'PUBLISHED_CLEAN',
          authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
          publicationFailed: false,
          reconciledFromDisk: true,
          callbackMismatch: false,
          postPublishError: null,
        }),
      });
    }
    const mismatchDetail = `OBSERVER_CALLBACK_RETURN_MISMATCH_DISK:digestMatch=${digestMatch}:timingMatch=${timingMatch}:returnedSha=${String(obsRes?.observerAckSha256 ?? null)}:diskSha=${verifiedObs.observerAckSha256}:returnedMs=${String(obsRes?.observedPostAckElapsedMs ?? null)}:diskMs=${verifiedObs.observedPostAckElapsedMs}`;
    return freeze({
      status: 'VERIFIED_COMPLETED',
      eligibleForContinuation: true,
      observerAckSha256: verifiedObs.observerAckSha256,
      continuationGrantSha256: grantSha,
      observedPostAckElapsedMs: verifiedObs.observedPostAckElapsedMs,
      error: null,
      postPublishDiagnostic: mismatchDetail,
      observerReconciliation: freeze({
        outcome: 'RECONCILED_PUBLISHED_AFTER_CALLBACK_RETURN_MISMATCH',
        authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
        publicationFailed: false,
        reconciledFromDisk: true,
        callbackMismatch: true,
        postPublishError: mismatchDetail,
      }),
    });
  }
  const postErrMsg = String(obsErr?.message ?? obsErr);
  return freeze({
    status: 'VERIFIED_COMPLETED',
    eligibleForContinuation: true,
    observerAckSha256: verifiedObs.observerAckSha256,
    continuationGrantSha256: grantSha,
    observedPostAckElapsedMs: verifiedObs.observedPostAckElapsedMs,
    error: null,
    postPublishDiagnostic: postErrMsg,
    observerReconciliation: freeze({
      outcome: 'RECONCILED_PUBLISHED_AFTER_POST_PUBLISH_ERROR',
      authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
      publicationFailed: false,
      reconciledFromDisk: true,
      postPublishError: postErrMsg,
    }),
  });
}

function finalizeConfirmatoryUnitInvocation({
  store,
  unitId,
  invocationId,
  packetSha256,
  attemptRecord,
  transcriptPayload,
  fatalError,
  clock,
  postAckStartMs,
}) {
  let effectiveError = fatalError;
  let tx = null;
  let transcriptWriteElapsedMs = null;
  let finalizationWriteElapsedMs = 0;

  try {
    tx = store.writeProcessTranscript(
      unitId,
      invocationId,
      {
        ...transcriptPayload,
        format: TRANSCRIPT_FORMAT,
        transcriptAuthority: 'WORKER_PROVISIONAL',
        eligibleForContinuation: false,
        workerOutcome: effectiveError ? 'FAILED' : 'WORKER_CLEAN_PENDING_FINALIZATION',
        status: effectiveError ? 'FAILED' : 'PROVISIONAL_PENDING_FINALIZATION',
        attemptSha256: attemptRecord.sha256,
        error: effectiveError,
      },
      { attemptConsumedByThisInvocation: true }
    );
  } catch (txErr) {
    const msg = `TRANSCRIPT_WRITE_FAILED:${String(txErr?.message ?? txErr)}`;
    effectiveError = effectiveError ? `${effectiveError};${msg}` : msg;
  }

  const afterTxMs = clock.nowMs();
  transcriptWriteElapsedMs = afterTxMs - postAckStartMs;
  if (transcriptWriteElapsedMs < 0) {
    const msg = `FINALIZATION_CLOCK_REGRESSION:${transcriptWriteElapsedMs}`;
    effectiveError = effectiveError ? `${effectiveError};${msg}` : msg;
  } else if (!effectiveError && transcriptWriteElapsedMs > CONFIRMATORY_LIMITS.supervisorAckAllowanceMs) {
    effectiveError = `POST_ACK_WALL_ALLOWANCE_EXCEEDED:${transcriptWriteElapsedMs}`;
  }

  if (effectiveError != null || tx == null) {
    try {
      store.writeFinalizationRecord(unitId, invocationId, {
        authority: 'WORKER_PROVISIONAL_FINALIZER',
        status: 'FAILED',
        eligibleForContinuation: false,
        packetSha256,
        attemptSha256: attemptRecord.sha256,
        transcriptSha256: tx?.sha256 ?? null,
        transcriptWriteElapsedMs,
        maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
        failureReason: effectiveError,
      });
    } catch {
      // Absence of observer-ack.json remains strictly fail-closed for continuation and fit reconstruction.
    }
    return freeze({
      status: 'FAILED',
      eligibleForContinuation: false,
      transcriptSha256: tx?.sha256 ?? null,
      finalizationSha256: null,
      transcriptWriteElapsedMs,
      finalizationWriteElapsedMs: 0,
      postAckElapsedMs: clock.nowMs() - postAckStartMs,
      error: effectiveError,
    });
  }

  const finalizationWriteStartMs = clock.nowMs();
  let fin = null;
  try {
    store.verifyStudyIntegrity();
    // Worker/finalizer NEVER self-certifies continuation eligibility: strictly provisional awaiting independent observer.
    fin = store.writeFinalizationRecord(
      unitId,
      invocationId,
      {
        authority: 'WORKER_PROVISIONAL_FINALIZER',
        status: 'PROVISIONAL_AWAITING_OBSERVER',
        eligibleForContinuation: false,
        packetSha256,
        attemptSha256: attemptRecord.sha256,
        transcriptSha256: tx.sha256,
        transcriptWriteElapsedMs,
        maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
        failureReason: null,
      },
      {
        preCommitDeadlineCheck: () => {
          const now = clock.nowMs();
          const elapsed = now - postAckStartMs;
          check(now >= finalizationWriteStartMs && elapsed >= 0, `FINALIZATION_CLOCK_REGRESSION:${elapsed}`);
          check(elapsed <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs, `POST_ACK_WALL_ALLOWANCE_EXCEEDED:${elapsed}`);
        },
      }
    );
  } catch (finErr) {
    effectiveError = String(finErr?.message ?? finErr);
    try {
      store.writeFinalizationRecord(unitId, invocationId, {
        authority: 'WORKER_PROVISIONAL_FINALIZER',
        status: 'FAILED',
        eligibleForContinuation: false,
        packetSha256,
        attemptSha256: attemptRecord.sha256,
        transcriptSha256: tx.sha256,
        transcriptWriteElapsedMs,
        maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
        failureReason: effectiveError,
      });
    } catch {
      // Absence of observer-ack.json remains strictly fail-closed.
    }
    return freeze({
      status: 'FAILED',
      eligibleForContinuation: false,
      transcriptSha256: tx.sha256,
      finalizationSha256: null,
      transcriptWriteElapsedMs,
      finalizationWriteElapsedMs: clock.nowMs() - finalizationWriteStartMs,
      postAckElapsedMs: clock.nowMs() - postAckStartMs,
      error: effectiveError,
    });
  }

  const afterRenameMs = clock.nowMs();
  finalizationWriteElapsedMs = afterRenameMs - finalizationWriteStartMs;
  const totalPostAckElapsedMs = afterRenameMs - postAckStartMs;
  if (afterRenameMs < finalizationWriteStartMs || totalPostAckElapsedMs > CONFIRMATORY_LIMITS.supervisorAckAllowanceMs) {
    effectiveError = afterRenameMs < finalizationWriteStartMs
      ? `FINALIZATION_CLOCK_REGRESSION:${afterRenameMs - finalizationWriteStartMs}`
      : `FINALIZATION_RENAME_WALL_ALLOWANCE_EXCEEDED:${totalPostAckElapsedMs}`;
    try {
      store.writeFinalizationConflict(unitId, invocationId, {
        format: FINALIZATION_CONFLICT_FORMAT,
        status: 'REVOKED_OVER_BUDGET',
        packetSha256,
        revokedFinalizationSha256: fin.sha256,
        totalPostAckElapsedMs,
        maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
      });
    } catch {
      // Even if conflict record fails to persist, finalization.json is strictly PROVISIONAL_AWAITING_OBSERVER
      // (eligibleForContinuation: false) and observer-ack.json is absent, so continuation fails closed after restart.
    }
    return freeze({
      status: 'FAILED',
      eligibleForContinuation: false,
      transcriptSha256: tx.sha256,
      finalizationSha256: null,
      transcriptWriteElapsedMs,
      finalizationWriteElapsedMs,
      postAckElapsedMs: totalPostAckElapsedMs,
      error: effectiveError,
    });
  }

  return freeze({
    status: 'PROVISIONAL_COMPLETED',
    eligibleForContinuation: false,
    transcriptSha256: tx.sha256,
    finalizationSha256: fin.sha256,
    transcriptWriteElapsedMs,
    finalizationWriteElapsedMs,
    postAckElapsedMs: totalPostAckElapsedMs,
    error: null,
  });
}

export function verifyCompletedUnitForContinuation({
  store,
  unitId,
  packetSha256,
  invocationResult,
  outerObservedPostAckElapsedMs,
  isDryRunForTestOnly = false,
}) {
  check(invocationResult && typeof invocationResult === 'object', 'INVOCATION_RESULT_MISSING');
  check(invocationResult.status === 'VERIFIED_COMPLETED', `INVOCATION_RESULT_NOT_VERIFIED_COMPLETED:${invocationResult.status}`);
  check(invocationResult.eligibleForContinuation === true, 'INVOCATION_RESULT_NOT_ELIGIBLE');
  check(invocationResult.error === null, `INVOCATION_RESULT_HAS_ERROR:${invocationResult.error}`);
  check(
    typeof invocationResult.finalizationSha256 === 'string' && /^[a-f0-9]{64}$/.test(invocationResult.finalizationSha256),
    'INVOCATION_FINALIZATION_SHA_MISSING'
  );
  check(
    typeof invocationResult.observerAckSha256 === 'string' && /^[a-f0-9]{64}$/.test(invocationResult.observerAckSha256),
    'INVOCATION_OBSERVER_ACK_SHA_MISSING'
  );
  check(
    typeof invocationResult.continuationGrantSha256 === 'string' && /^[a-f0-9]{64}$/.test(invocationResult.continuationGrantSha256),
    'INVOCATION_CONTINUATION_GRANT_SHA_MISSING'
  );
  check(
    typeof outerObservedPostAckElapsedMs === 'number' &&
      Number.isFinite(outerObservedPostAckElapsedMs) &&
      outerObservedPostAckElapsedMs >= 0 &&
      outerObservedPostAckElapsedMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
    `OUTER_POST_ACK_WALL_ALLOWANCE_EXCEEDED:${outerObservedPostAckElapsedMs}`
  );
  const verified = store.verifyAuthoritativeUnitCompletion(unitId, {
    expectedPacketSha256: packetSha256,
    expectedAttemptSha256: invocationResult.attemptSha256,
    expectedTranscriptSha256: invocationResult.transcriptSha256,
    expectedFinalizationSha256: invocationResult.finalizationSha256,
    expectedObserverAckSha256: invocationResult.observerAckSha256,
    expectedContinuationGrantSha256: invocationResult.continuationGrantSha256,
    expectedObservedPostAckMs: outerObservedPostAckElapsedMs,
    expectedInvocationId: invocationResult.invocationId ?? null,
    isDryRunForTestOnly,
    requiredOnDisk: true,
  });
  return freeze({
    eligibleForContinuation: true,
    unitId,
    packetSha256,
    priorAttemptSha256: verified.attemptSha256,
    priorTranscriptSha256: verified.transcriptSha256,
    priorFinalizationSha256: verified.finalizationSha256,
    priorObserverAckSha256: verified.observerAckSha256,
    priorContinuationGrantSha256: verified.continuationGrantSha256,
    priorObservedPostAckMs: verified.observedPostAckElapsedMs,
  });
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

const REQUIRED_OFFLINE_FIT_KEYS = freeze([
  'fit-1x-seg1|C',
  'fit-2x-seg1-2|C',
  'fit-4x-pooled|C',
  'fit-1x-seg1|V',
  'fit-2x-seg1-2|V',
  'fit-4x-pooled|V',
]);
const POOLED_FIT_KEYS = new Set(['fit-4x-pooled|C', 'fit-4x-pooled|V']);
const ALLOWED_ABLATION_FIT_KEYS = new Set([
  'fit-1x-seg1|C',
  'fit-2x-seg1-2|C',
  'fit-1x-seg1|V',
  'fit-2x-seg1-2|V',
]);

function validateLockedPooledFitForRunner(fit, expectedFamily) {
  check(fit && typeof fit === 'object' && !Array.isArray(fit), `LOCKED_FIT_INVALID:${expectedFamily}`);
  check(fit.family === expectedFamily, `LOCKED_FIT_FAMILY_MISMATCH:${expectedFamily}:${fit.family}`);
  check(fit.fitTier === 'fit-4x-pooled', `LOCKED_FIT_TIER_MISMATCH:${expectedFamily}:${fit.fitTier}`);
  check(fit.isPrimaryFit === true && fit.lockedBeforeHeldout === true, `LOCKED_FIT_PRIMARY_FLAG_INVALID:${expectedFamily}`);
  const { fitHash, ...body } = fit;
  check(typeof fitHash === 'string' && /^[a-f0-9]{64}$/.test(fitHash), `LOCKED_FIT_HASH_MISSING:${expectedFamily}`);
  check(hash(body) === fitHash, `LOCKED_FIT_HASH_MISMATCH:${expectedFamily}`);
  return fitHash;
}

function buildExpectedFitHashMap({ lockedFitC, lockedFitV, ablationFitHashes }) {
  const map = {};
  if (lockedFitC != null) map['fit-4x-pooled|C'] = validateLockedPooledFitForRunner(lockedFitC, 'C');
  if (lockedFitV != null) map['fit-4x-pooled|V'] = validateLockedPooledFitForRunner(lockedFitV, 'V');
  if (ablationFitHashes != null) {
    check(typeof ablationFitHashes === 'object' && !Array.isArray(ablationFitHashes), 'ABLATION_FIT_HASHES_INVALID');
    for (const [k, v] of Object.entries(ablationFitHashes)) {
      if (POOLED_FIT_KEYS.has(k)) {
        throw new Error(`ABLATION_POOLED_KEY_OVERRIDE_FORBIDDEN:${k}`);
      }
      if (!ALLOWED_ABLATION_FIT_KEYS.has(k)) {
        throw new Error(`ABLATION_FIT_KEY_UNKNOWN:${k}`);
      }
      check(typeof v === 'string' && /^[a-f0-9]{64}$/.test(v), `ABLATION_FIT_HASH_INVALID:${k}`);
      map[k] = v;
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
  clock: sourceClock,
  invocationId,
  completionObserver = undefined,
  isDryRunForTestOnly = false,
}) {
  const clock = makeMonotonicClock(sourceClock);
  let attemptConsumed = false;
  let attemptRecord = null;
  let admissionRecord = null;
  let studyLock = null;
  let retainStudyLock = false;
  let priorOnDisk = null;
  let admittedDispatchUnits = null;
  let receiptSha256 = null;
  let startedAt = null;
  const completedUnits = [];
  const startMs = clock.nowMs();

  try {
    try {
      // Acquire exclusive study ownership from preflight through terminal publication.
      studyLock = store.acquireStudyLock({ unitId: batchId, invocationId, packetSha256 });

      // --- Preflight (NO attempt consumed yet) ---
      check(Object.prototype.hasOwnProperty.call(PHYSICAL_PREDECESSOR_BY_BATCH, batchId), `PHYSICAL_BATCH_ID_INVALID:${batchId}`);
      verifyConfirmatoryReceipt(receipt, { expectedPacketSha256: packetSha256, expectedUnitOrBatch: batchId, isDryRunForTestOnly });
      if (!isDryRunForTestOnly) {
        check(typeof completionObserver === 'function', 'INDEPENDENT_OBSERVER_REQUIRED_IN_LIVE_MODE');
        check(completionObserver.isSyntheticTestOnly !== true, 'SYNTHETIC_OBSERVER_FORBIDDEN_IN_LIVE_MODE');
        check(store.hasVerifiedNonDeletablePinProvider() === true, 'COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE');
      }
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
          expectedPriorFinalizationSha256: priorBatchEvidence.finalizationSha256,
          expectedPriorObserverAckSha256: priorBatchEvidence.observerAckSha256,
          expectedPriorContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,
          expectedPriorObservedPostAckMs: priorBatchEvidence.observedPostAckMs ?? null,
          isDryRunForTestOnly,
        });
        priorOnDisk = verifyPredecessorOnDisk(store, expectedFromBatch, priorBatchEvidence, {
          expectedPacketSha256: packetSha256,
          isDryRunForTestOnly,
          allowedActiveLockInvocationId: invocationId,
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
          let running = typeof store.getEffectiveChargedBytes === 'function'
            ? store.getEffectiveChargedBytes()
            : store.getTotalBytesUsed();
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
          allowedActiveLockInvocationId: invocationId,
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

      // Prepare potentially fallible attempt inputs and verify clock before attempt consumption.
      receiptSha256 = hash(receipt);
      startedAt = clock.isoNow();
      clock.nowMs();
    } catch (err) {
      // Save rejected preflight evidence SEPARATELY; leave permanent attempt/transcript untouched.
      let wallMs = null;
      try { wallMs = clock.nowMs() - startMs; } catch { wallMs = null; }
      const rejectTx = store.writeProcessTranscript(
        batchId,
        invocationId,
        { status: 'REJECTED_PREFLIGHT', packetSha256, error: String(err?.message ?? err), wallMs },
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
    try {
      attemptRecord = store.consumeUnitAttemptAtomic(batchId, {
        invocationId,
        packetSha256,
        receiptSha256,
        startedAt,
        executionMode: isDryRunForTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY',
        preCommitCheck: () => { clock.nowMs(); },
      });
      attemptConsumed = true;
    } catch (consumeErr) {
      if (consumeErr?.message === 'PHYSICAL_CLOCK_INVALID') {
        const rejectTx = store.writeProcessTranscript(
          batchId,
          invocationId,
          { status: 'REJECTED_PREFLIGHT', packetSha256, error: 'PHYSICAL_CLOCK_INVALID', wallMs: null },
          { attemptConsumedByThisInvocation: false }
        );
        return freeze({
          status: 'REJECTED_PREFLIGHT',
          attemptConsumed: false,
          error: 'PHYSICAL_CLOCK_INVALID',
          rejectedTranscriptSha256: rejectTx.sha256,
          admission: admissionRecord ? freeze({ admitted: admissionRecord.admitted, projectedPeakBytes: admissionRecord.projectedPeakBytes, capBytes: admissionRecord.capBytes, shortfallBytes: admissionRecord.shortfallBytes }) : null,
        });
      }
      throw consumeErr;
    }

    let failedUnitCleanup = null;
    let fatalError = null;
    try {
      for (const unit of admittedDispatchUnits) {
        clock.nowMs();
        const outcome = workerLauncher(unit);
        clock.nowMs();
        validateV6OutcomeAndCleanup(outcome);
        const colObj = outcome.collection && outcome.collection.packetSha256 === undefined
          ? { ...outcome.collection, packetSha256 }
          : outcome.collection;
        const written = store.writePhysicalCollection(unit.unitId, colObj);
        if (!isDryRunForTestOnly) {
          check(outcome.stdoutWriter != null, `STDOUT_WRITER_REQUIRED_IN_LIVE_MODE:${unit.unitId}`);
        }
        let cleanupOutcome = null;
        let postUnlinkDiagnostic = null;
        let rawState = null;
        let rawDeletionUncertain = false;
        if (outcome.stdoutWriter != null) {
          check(store.isOwnedStdoutWriter(outcome.stdoutWriter, unit.unitId), `STDOUT_WRITER_NOT_STORE_OWNED:${unit.unitId}`);
          check(outcome.stdoutWriter.getStats().closed === true, `STDOUT_MUST_BE_CLOSED_BEFORE_DISPOSE:${unit.unitId}`);
          let dispRes;
          try {
            dispRes = outcome.stdoutWriter.disposeAfterVerifiedCommit({
              collectionPath: written.absPath,
              expectedCollectionSha256: written.sha256,
              expectedPacketSha256: packetSha256,
              allowSyntheticPinForTestOnly: isDryRunForTestOnly,
            });
            check(outcome.stdoutWriter.getStats().disposed === true, `STDOUT_DISPOSAL_INCOMPLETE:${unit.unitId}`);
          } catch (dispErr) {
            const st = outcome.stdoutWriter.getStats();
            let chargedBytes = null;
            try {
              chargedBytes = typeof store.getEffectiveChargedBytes === 'function'
                ? store.getEffectiveChargedBytes()
                : store.getTotalBytesUsed();
            } catch {
              chargedBytes = null;
            }
            const uncertainReservedBytes = typeof store.getUncertainRawReservedBytes === 'function'
              ? store.getUncertainRawReservedBytes()
              : 0;
            if (
              st.pinHandleClosureUncertain === true ||
              st.pinReleaseFailed === true ||
              st.manualAuditRequired === true ||
              st.cleanupOutcome === 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED' ||
              st.cleanupOutcome === 'POST_UNLINK_PIN_BREACHED_RAW_DELETED' ||
              st.cleanupOutcome === 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED' ||
              st.cleanupOutcome === 'POST_UNLINK_COLLECTION_TAMPERED_RAW_DELETED' ||
              st.cleanupOutcome === 'PIN_RELEASE_FAILED' ||
              st.cleanupOutcome === 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN' ||
              st.cleanupOutcome === 'PRE_UNLINK_PIN_UNCERTAIN_RAW_PRESERVED'
            ) {
              retainStudyLock = true;
            }
            failedUnitCleanup = freeze({
              unitId: unit.unitId,
              collectionSha256: written.sha256,
              rawDeleted: st.rawDeleted,
              rawState: st.rawState,
              rawDeletionUncertain: st.rawDeletionUncertain === true,
              pinHandleClosureUncertain: st.pinHandleClosureUncertain === true,
              pinReleaseFailed: st.pinReleaseFailed === true,
              manualAuditRequired: st.manualAuditRequired === true,
              cleanupOutcome: st.cleanupOutcome ?? null,
              postUnlinkDiagnostic: st.postUnlinkDiagnostic ?? String(dispErr?.message ?? dispErr),
              bytesWritten: st.bytesWritten,
              maxTotalBytes: st.maxTotalBytes,
              uncertainRawReservedBytes: uncertainReservedBytes,
              chargedStudyBytes: chargedBytes,
            });
            throw dispErr;
          }
          cleanupOutcome = dispRes.cleanupOutcome ?? null;
          postUnlinkDiagnostic = dispRes.postUnlinkDiagnostic ?? null;
          rawState = dispRes.rawState ?? null;
          rawDeletionUncertain = dispRes.rawDeletionUncertain === true;
        }
        if (Array.isArray(outcome.monitorSamples)) {
          store.writeMonitorLog(unit.unitId, outcome.monitorSamples);
        }
        completedUnits.push({
          unitId: unit.unitId,
          sha256: written.sha256,
          byteLength: written.byteLength,
          cleanupOutcome,
          postUnlinkDiagnostic,
          rawState,
          rawDeletionUncertain,
        });
      }
      store.verifyStudyIntegrity();
    } catch (err) {
      fatalError = String(err?.message ?? err);
    }

    const chargedStudyBytes = typeof store.getEffectiveChargedBytes === 'function'
      ? store.getEffectiveChargedBytes()
      : store.getTotalBytesUsed();
    const endBeforeAckMs = clock.nowMs();
    const postAckStartMs = clock.nowMs();
    const finalized = finalizeConfirmatoryUnitInvocation({
      store,
      unitId: batchId,
      invocationId,
      packetSha256,
      attemptRecord,
      transcriptPayload: {
        packetSha256,
        completedUnits,
        failedUnitCleanup,
        chargedStudyBytes,
        workWallMs: endBeforeAckMs - startMs,
        planIdentityHash: admissionRecord?.planIdentityHash ?? null,
        admissionHash: admissionRecord?.admissionHash ?? null,
        lockedFitCHash: admissionRecord?.lockedFitCHash ?? null,
        lockedFitVHash: admissionRecord?.lockedFitVHash ?? null,
      },
      fatalError,
      clock,
      postAckStartMs,
    });

    let finalStatus = finalized.status;
    let eligibleForContinuation = false;
    let observerAckSha256 = null;
    let continuationGrantSha256 = null;
    let observedPostAckElapsedMs = null;
    let finalError = finalized.error;
    let postPublishDiagnostic = null;
    let observerReconciliation = null;

    if (finalized.status === 'PROVISIONAL_COMPLETED') {
      if (completionObserver === false) {
        finalStatus = 'AWAITING_OBSERVER_ACK';
      } else {
        const activeObserver = completionObserver ?? createSyntheticTestObserver(clock);
        const rec = reconcileObserverCompletion({
          store,
          unitId: batchId,
          invocationId,
          packetSha256,
          attemptSha256: attemptRecord.sha256,
          finalized,
          activeObserver,
          clock,
          postAckStartMs,
          isDryRunForTestOnly,
          onUnreconcilableFailure: () => { retainStudyLock = true; },
        });
        finalStatus = rec.status;
        eligibleForContinuation = rec.eligibleForContinuation;
        observerAckSha256 = rec.observerAckSha256;
        continuationGrantSha256 = rec.continuationGrantSha256;
        observedPostAckElapsedMs = rec.observedPostAckElapsedMs;
        finalError = rec.error;
        postPublishDiagnostic = rec.postPublishDiagnostic;
        observerReconciliation = rec.observerReconciliation;
      }
    }

    return freeze({
      status: finalStatus,
      eligibleForContinuation,
      batchId,
      invocationId,
      attemptConsumed,
      attemptSha256: attemptRecord.sha256,
      transcriptSha256: finalized.transcriptSha256,
      finalizationSha256: finalized.finalizationSha256,
      observerAckSha256,
      continuationGrantSha256,
      observedPostAckElapsedMs,
      postPublishDiagnostic,
      observerReconciliation,
      completedUnits,
      failedUnitCleanup,
      chargedStudyBytes,
      planIdentityHash: admissionRecord?.planIdentityHash ?? null,
      admissionHash: admissionRecord?.admissionHash ?? null,
      transcriptWriteElapsedMs: finalized.transcriptWriteElapsedMs,
      finalizationWriteElapsedMs: finalized.finalizationWriteElapsedMs,
      postAckElapsedMs: finalized.postAckElapsedMs,
      totalWallMs: clock.nowMs() - startMs,
      studyLockRetained: retainStudyLock,
      error: finalError,
    });
  } catch (err) {
    if (attemptConsumed && err?.message === 'PHYSICAL_CLOCK_INVALID') {
      retainStudyLock = true;
      return freeze({
        status: 'FAILED',
        eligibleForContinuation: false,
        batchId,
        invocationId,
        attemptConsumed: true,
        attemptSha256: attemptRecord?.sha256 ?? null,
        completedUnits,
        error: err.message,
      });
    }
    throw err;
  } finally {
    if (studyLock != null && !retainStudyLock) {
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
function* offlineSteps({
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
  clock: sourceClock,
  invocationId,
  completionObserver = undefined,
  isDryRunForTestOnly = false,
}) {
  const clock = makeSlotClock(sourceClock);
  const startMs = clock.nowMs();
  let attemptStarted = false;
  let initialDiskScan = null;
  let expectedRolesMap = null;
  let expectedFitHashByTierFamily = null;
  let hasAdapterBinding = false;
  let priorOnDisk = null;
  let studyLock = null;
  let retainStudyLock = false;

  try {
    try {
      // Acquire exclusive study ownership from preflight through final reconciliation & publication.
      studyLock = store.acquireStudyLock({ unitId: slotId, invocationId, packetSha256 });

      check(Object.prototype.hasOwnProperty.call(OFFLINE_PREDECESSOR_BY_SLOT, slotId), `OFFLINE_SLOT_ID_INVALID:${slotId}`);
      verifyConfirmatoryReceipt(receipt, { expectedPacketSha256: packetSha256, expectedUnitOrBatch: slotId, isDryRunForTestOnly });
      if (!isDryRunForTestOnly) {
        check(typeof completionObserver === 'function', 'INDEPENDENT_OBSERVER_REQUIRED_IN_LIVE_MODE');
        check(completionObserver.isSyntheticTestOnly !== true, 'SYNTHETIC_OBSERVER_FORBIDDEN_IN_LIVE_MODE');
      }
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
        expectedPriorFinalizationSha256: priorBatchEvidence.finalizationSha256,
        expectedPriorObserverAckSha256: priorBatchEvidence.observerAckSha256,
        expectedPriorContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,
        expectedPriorObservedPostAckMs: priorBatchEvidence.observedPostAckMs ?? null,
        isDryRunForTestOnly,
      });
      priorOnDisk = verifyPredecessorOnDisk(store, expectedFromBatch, priorBatchEvidence, {
        expectedPacketSha256: packetSha256,
        isDryRunForTestOnly,
        allowedActiveLockInvocationId: invocationId,
      });
      validateOfflinePlanBeforeAttempt(offlinePlan, expectedOfflinePlan);

      expectedRolesMap = buildExpectedOfflineRolesMap();
      expectedFitHashByTierFamily = buildExpectedFitHashMap({ lockedFitC, lockedFitV, ablationFitHashes });
      hasAdapterBinding = typeof enginePredict?.getFitBinding === 'function';
      if (hasAdapterBinding || !isDryRunForTestOnly) {
        check(hasAdapterBinding, 'ADAPTER_FIT_BINDING_REQUIRED');
        const adapterBinding = enginePredict.getFitBinding();
        check(
          adapterBinding != null &&
            typeof adapterBinding === 'object' &&
            adapterBinding.fitHashesByTierFamily != null &&
            typeof adapterBinding.fitHashesByTierFamily === 'object',
          'ADAPTER_FIT_BINDING_INVALID'
        );
        const persistedFits = store.loadAndVerifyPersistedFitSegments({
          expectedPacketSha256: packetSha256,
          isDryRunForTestOnly,
          allowedActiveLockInvocationId: invocationId,
        });
        const ablC = buildAblationFits(persistedFits.fitSegmentsC, 'C');
        const ablV = buildAblationFits(persistedFits.fitSegmentsV, 'V');
        const diskFitHashes = {
          'fit-1x-seg1|C': ablC.fit1x.fitHash,
          'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
          'fit-4x-pooled|C': ablC.fit4x.fitHash,
          'fit-1x-seg1|V': ablV.fit1x.fitHash,
          'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
          'fit-4x-pooled|V': ablV.fit4x.fitHash,
        };
        for (const key of REQUIRED_OFFLINE_FIT_KEYS) {
          const runnerHash = expectedFitHashByTierFamily?.[key] ?? null;
          const adapterHash = adapterBinding.fitHashesByTierFamily[key] ?? null;
          const diskHash = diskFitHashes[key];
          check(runnerHash != null, `PREFLIGHT_RUNNER_FIT_MISSING:${key}`);
          check(adapterHash != null, `PREFLIGHT_ADAPTER_FIT_MISSING:${key}`);
          check(runnerHash === diskHash, `PREFLIGHT_RUNNER_FIT_DISK_MISMATCH:${key}`);
          check(adapterHash === runnerHash, `PREFLIGHT_ADAPTER_FIT_MISMATCH:${key}`);
        }
      }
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
      let running = typeof store.getEffectiveChargedBytes === 'function'
        ? store.getEffectiveChargedBytes()
        : store.getTotalBytesUsed();
      let peak = running;
      for (let i = 0; i < remainingOfflineRecords; i++) {
        const p = running + ADMITTED_MARKER_MAX_BYTES + OFF * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
        if (p > peak) peak = p;
        running += OFF;
      }
      const finalMarkerAllowance = remainingOfflineRecords > 0 ? ADMITTED_MARKER_MAX_BYTES : 0;
      for (let sl = 0; sl < remainingSlots; sl++) {
        const p = running + finalMarkerAllowance + META * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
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

    check(isDryRunForTestOnly === true, 'R12_LIVE_OFFLINE_DISABLED');
    if (clock.end - clock.assertOpen() < CONFIRMATORY_LIMITS.reserveOfflineWallMs) {
      const rejectTx = store.writeProcessTranscript(
        slotId,
        invocationId,
        { status: 'REJECTED_PREFLIGHT', packetSha256, error: 'SLOT_PREFLIGHT_RESERVE_EXHAUSTED', wallMs: clock.nowMs() - startMs },
        { attemptConsumedByThisInvocation: false }
      );
      return freeze({
        status: 'REJECTED_PREFLIGHT',
        attemptConsumed: false,
        error: 'SLOT_PREFLIGHT_RESERVE_EXHAUSTED',
        rejectedTranscriptSha256: rejectTx.sha256,
      });
    }
    const attempt = store.consumeUnitAttemptAtomic(slotId, {
      invocationId,
      packetSha256,
      receiptSha256: hash(receipt),
      startedAt: clock.isoNow(),
      executionMode: isDryRunForTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY',
    });

    attemptStarted = true;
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
        const elapsed = clock.assertOpen() - startMs;
        const remaining = CONFIRMATORY_LIMITS.maxOfflineInvocationWallMs - elapsed;
        if (remaining < CONFIRMATORY_LIMITS.reserveOfflineWallMs) {
          stopReason = 'INSUFFICIENT_TIME_RESERVE';
          break;
        }
        clock.assertOpen();
        store.reserveForOfflineUnit(entry.roleKey);
        store.writeAdmittedRoleMarker(entry.roleKey, { slotId, invocationId, packetSha256 });

        const fitKey = `${entry.fitTier}|${entry.family}`;
        const fitHash = expectedFitHashByTierFamily?.[fitKey] ?? null;
        const pooledFitKey = `fit-4x-pooled|${entry.family}`;
        const pooledFitHash = expectedFitHashByTierFamily?.[pooledFitKey] ?? null;
        const dispatchFitBinding = hasAdapterBinding
          ? freeze({ expectedProfileFitHash: fitHash, expectedRateAnchorFitHash: pooledFitHash })
          : undefined;

        let outcome = null;
        let thrownError = null;
        const request = { entry, dispatchFitBinding, token: invocationId + '/' + entry.roleKey };
        // A stalled marker commit must not turn a 75 s reserve into a launch
        // with less than one work interval plus cleanup still available.
        check(clock.end - clock.assertOpen() >= CONFIRMATORY_LIMITS.reserveOfflineWallMs,
          'INSUFFICIENT_DISPATCH_RESERVE');
        const observed = yield { clock, request };
        if (!observed.ok) {
          if (!observed.clean) retainStudyLock = true;
          throw new Error(observed.reason);
        }
        clock.assertOpen();
        ({ outcome, thrownError } = observed);
        if (
          thrownError == null &&
          outcome != null &&
          typeof outcome === 'object' &&
          outcome.status === 'SUCCESS' &&
          (hasAdapterBinding || outcome.profileFitHash !== undefined || outcome.rateAnchorFitHash !== undefined)
        ) {
          if (outcome.profileFitHash !== fitHash || outcome.rateAnchorFitHash !== pooledFitHash) {
            outcome = freeze({ status: 'ERROR', errorCode: 'FIT_VALIDATION_ERROR' });
          }
        }

        const recordBody = adaptConfirmatoryProducerOutcome({
          entry,
          rawOutcome: outcome,
          thrownError,
          packetSha256,
          slotId,
          invocationId,
          fitHash,
        });

        clock.assertOpen();
        const written = store.writeOfflineRecord(entry.roleKey, recordBody);
        clock.assertOpen();
        store.clearAdmittedRoleMarker(entry.roleKey, {
          expectedRecordHash: written.recordHash,
          expectedSha256: written.sha256,
        });
        clock.assertOpen();
        processed.push({ roleKey: entry.roleKey, status: recordBody.status, sha256: written.sha256, recordHash: written.recordHash });
        processedRoleKeys.push(entry.roleKey);
      }
      clock.assertOpen();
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

    // A clean partial slot can continue only within the *original* invocation.
    try { clock.assertOpen(); } catch (err) {
      fatalError = err.message;
      stopReason = 'ERROR';
    }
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
    const finalized = finalizeConfirmatoryUnitInvocation({
      store,
      unitId: slotId,
      invocationId,
      packetSha256,
      attemptRecord: attempt,
      transcriptPayload: {
        packetSha256,
        stopReason,
        studyCompletionState,
        slotCleanPartialInvocation,
        all252OutcomesRetained,
        all252Succeeded,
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
      fatalError,
      clock,
      postAckStartMs: postAckStart,
    });

    let finalStatus = finalized.status;
    let eligibleForContinuation = false;
    let observerAckSha256 = null;
    let continuationGrantSha256 = null;
    let observedPostAckElapsedMs = null;
    let finalError = finalized.error;
    let postPublishDiagnostic = null;
    let observerReconciliation = null;

    if (finalized.status === 'PROVISIONAL_COMPLETED') {
      if (completionObserver === false) {
        finalStatus = 'AWAITING_OBSERVER_ACK';
      } else {
        clock.assertOpen();
        const activeObserver = completionObserver ?? createSyntheticTestObserver(clock);
        const rec = reconcileObserverCompletion({
          store,
          unitId: slotId,
          invocationId,
          packetSha256,
          attemptSha256: attempt.sha256,
          finalized,
          activeObserver,
          clock,
          postAckStartMs: postAckStart,
          isDryRunForTestOnly,
          onUnreconcilableFailure: () => { retainStudyLock = true; },
        });
        finalStatus = rec.status;
        eligibleForContinuation = rec.eligibleForContinuation;
        observerAckSha256 = rec.observerAckSha256;
        continuationGrantSha256 = rec.continuationGrantSha256;
        observedPostAckElapsedMs = rec.observedPostAckElapsedMs;
        finalError = rec.error;
        postPublishDiagnostic = rec.postPublishDiagnostic;
        observerReconciliation = rec.observerReconciliation;
      }
    }

    // If grant publication crossed the limit, quarantine the study. Never
    // report success after that rename, even if disk reconciliation found it.
    clock.assertOpen();
    return freeze({
      status: finalStatus,
      eligibleForContinuation,
      slotId,
      invocationId,
      attemptConsumed: true,
      attemptSha256: attempt.sha256,
      transcriptSha256: finalized.transcriptSha256,
      finalizationSha256: finalized.finalizationSha256,
      observerAckSha256,
      continuationGrantSha256,
      observedPostAckElapsedMs,
      postPublishDiagnostic,
      observerReconciliation,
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
      transcriptWriteElapsedMs: finalized.transcriptWriteElapsedMs,
      finalizationWriteElapsedMs: finalized.finalizationWriteElapsedMs,
      postAckElapsedMs: finalized.postAckElapsedMs,
      error: finalError,
    });
  } catch (err) {
    if (attemptStarted && deadlineFault(err)) {
      retainStudyLock = true;
      return freeze({ status: 'FAILED', eligibleForContinuation: false, attemptConsumed: true,
        error: err.message, slotId, invocationId });
    }
    throw err;
  } finally {
    if (studyLock != null && !retainStudyLock) {
      studyLock.release();
    }
  }
}

function deadlineFault(err) {
  return err?.message === 'OFFLINE_SLOT_DEADLINE' || err?.message === 'SLOT_CLOCK_INVALID';
}

// Legacy synchronous test fixtures only. This path has no interruption guarantee.
export function runConfirmatoryOfflineSlot(opts) {
  const steps = offlineSteps(opts);
  let item = steps.next();
  while (!item.done) {
    const { entry, dispatchFitBinding } = item.value.request;
    let outcome = null, thrownError = null;
    try { outcome = dispatchFitBinding !== undefined ? opts.enginePredict(entry, dispatchFitBinding) : opts.enginePredict(entry); }
    catch (err) { thrownError = err; }
    item = steps.next({ ok: true, clean: true, outcome, thrownError });
  }
  return item.value;
}

// Independent parent side of the offline protocol. No prediction function runs
// in this driver. The process boundary is injected and synthetic only in R1.2.
export async function runSupervisedOfflineSlot({ port, scheduler, ...opts }) {
  check(opts.isDryRunForTestOnly === true && port?.syntheticOnly === true && scheduler?.syntheticOnly === true,
    'R12_SYNTHETIC_ONLY');
  check(typeof port.getFitBinding === 'function', 'R12_FIT_BINDING_REQUIRED');
  const descriptor = () => { throw new Error('PARENT_DISPATCH_FORBIDDEN'); };
  descriptor.getFitBinding = () => port.getFitBinding();
  const steps = offlineSteps({ ...opts, enginePredict: Object.freeze(descriptor) });
  let item = steps.next();
  while (!item.done) {
    let observation;
    try {
      const result = await observeOwnedRole({ ...item.value, port, scheduler });
      observation = { ...result, outcome: result.result, thrownError: null };
    } catch {
      observation = { ok: false, clean: false, reason: 'OBSERVER_UNAVAILABLE' };
    }
    item = steps.next(observation);
  }
  return item.value;
}

// Design R10 unified Windows broker driver (Stage 2A, source-only).
// Enforces WeakMap liveWin32Qualified gate when isDryRunForTestOnly !== true.
export async function runWindowsSupervisedOfflineSlot({ port, scheduler, ...opts }) {
  const allowSynthetic = opts.isDryRunForTestOnly === true;
  if (!allowSynthetic) {
    check(false, 'LIVE_WIN32_BROKER_UNQUALIFIED');
  }
  check(typeof port?.getFitBinding === 'function', 'R13_FIT_BINDING_REQUIRED');
  const descriptor = () => { throw new Error('PARENT_DISPATCH_FORBIDDEN'); };
  descriptor.getFitBinding = () => port.getFitBinding();
  const steps = offlineSteps({ ...opts, enginePredict: Object.freeze(descriptor) });
  let item = steps.next();
  while (!item.done) {
    let observation;
    try {
      const result = await observeWindowsBrokerRole({
        ...item.value,
        port,
        scheduler,
        allowSyntheticForTestOnly: true,
      });
      observation = { ...result, outcome: result.result, thrownError: null };
    } catch {
      observation = { ok: false, clean: false, reason: 'OBSERVER_UNAVAILABLE' };
    }
    item = steps.next(observation);
  }
  return item.value;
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

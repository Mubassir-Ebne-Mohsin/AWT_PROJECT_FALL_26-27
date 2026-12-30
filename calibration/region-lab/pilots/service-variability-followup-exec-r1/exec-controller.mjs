import { check, freeze, hash } from '../service-variability-followup-r1/contract.mjs';

const HEX64 = /^[a-f0-9]{64}$/;
const TIMING_EPS_MS = 1e-6;

export const SUPERVISOR_ACK_ALLOWANCE_MS = 5000;

export function createMonotonicHrClock(originNs = process.hrtime.bigint()) {
  const origin = typeof originNs === 'bigint' ? originNs : BigInt(originNs);
  return Object.freeze({
    originNs: origin,
    nowMs: () => Number(process.hrtime.bigint() - origin) / 1e6,
  });
}

/**
 * Live-capable bounded execution & independently-supervised completion controller.
 * The worker produces ONLY provisional artifacts and a WORKER_COMPLETE_UNVERIFIED commit request
 * (eligibleForContinuation: false). ONLY slot-supervisor.mjs issues SUPERVISOR_VERIFIED_COMMIT
 * (eligibleForContinuation: true) after independently validating worker completion, on-disk
 * artifacts, total elapsed wall time, and byte caps.
 */
export function createExecController({
  design,
  clock = createMonotonicHrClock(),
  store,
  slotIndex = 1,
  priorContinuation = null,
  expectedStudyId = null,
  expectedBoundStudyDirRel = null,
  authorizedReceiptVerified = false,
  packetSha256 = null,
  invocationOriginMs = null,
  childStartMs = null,
  preflightDoneMs = null,
  allowSyntheticDryRunForTestOnly = false,
}) {
  const isDryRun = allowSyntheticDryRunForTestOnly === true;
  if (!isDryRun) {
    check(authorizedReceiptVerified === true && HEX64.test(packetSha256), 'RECEIPT_NOT_AUTHORIZED');
  }
  check(clock && typeof clock.nowMs === 'function', 'CLOCK_INTERFACE_REQUIRED');
  check(store && typeof store.getTotalBytes === 'function', 'STORE_INTERFACE_REQUIRED');
  check(typeof store.getPersistedArtifact === 'function', 'STORE_ARTIFACT_LOOKUP_REQUIRED');

  const maxInvocationWallMs = design.offline.maxOfflineInvocationWallMs;
  const reserveWallMs = design.offline.reserveWallMsBeforePrediction;
  const maxSlots = design.offline.maxPlannedOfflineInvocations;
  const maxCumulativeWallMs = design.offline.maxCumulativeOfflineWallMs;
  const maxNewStudyBytes = design.artifactPolicy.maxNewStudyBytes;
  const reserveBytes = design.offline.artifactReserveBeforePredictionBytes;

  check(maxInvocationWallMs === 300000, 'INVOCATION_WALL_LIMIT_CHANGED');
  check(reserveWallMs === 75000, 'RESERVE_WALL_LIMIT_CHANGED');
  check(maxSlots === 3, 'MAX_SLOTS_CHANGED');
  check(maxCumulativeWallMs === 900000, 'CUMULATIVE_WALL_LIMIT_CHANGED');
  check(maxNewStudyBytes === 67108864, 'BYTE_CAP_CHANGED');
  check(reserveBytes === 3211264, 'BYTE_RESERVE_CHANGED');
  check(design.offline.batchDoesNotResetInvocationDeadline === true, 'BATCH_RESET_FORBIDDEN');
  check(design.offline.automaticRetry === false, 'AUTO_RETRY_FORBIDDEN');
  check(design.offline.concurrency === 1, 'CONCURRENCY_POLICY_CHANGED');
  check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= maxSlots, 'SLOT_LIMIT_EXCEEDED');

  let priorElapsedMs = 0;
  let highWaterBytes = 0;
  const completedIds = new Set();
  const failedIds = new Set();
  const abortedIds = new Set();
  const persistedArtifacts = new Map();
  const inFlightAdmissions = new Map();

  function verifyArtifactEntry(id, expected) {
    check(
      expected &&
      expected.recordId === id &&
      HEX64.test(expected.recordHash) &&
      Number.isInteger(expected.byteLength) && expected.byteLength > 0 &&
      Number.isInteger(expected.metadataBytes) && expected.metadataBytes >= 0,
      'CHECKPOINT_ARTIFACTS_INVALID'
    );
    const actual = store.getPersistedArtifact(id);
    check(actual != null, 'CONTINUATION_ARTIFACT_MISSING_OR_MISMATCH:' + id);
    const actualMeta = actual.metadataBytes ?? 0;
    check(
      actual.recordId === expected.recordId &&
      actual.recordHash === expected.recordHash &&
      actual.byteLength === expected.byteLength &&
      actualMeta === expected.metadataBytes,
      'CONTINUATION_ARTIFACT_MISSING_OR_MISMATCH:' + id
    );
  }

  function serializePersistedArtifacts() {
    const out = {};
    for (const id of [...persistedArtifacts.keys()].sort()) {
      const a = persistedArtifacts.get(id);
      out[id] = {
        recordId: a.recordId,
        recordHash: a.recordHash,
        byteLength: a.byteLength,
        metadataBytes: a.metadataBytes,
      };
    }
    return out;
  }

  if (priorContinuation) {
    const { continuationReceipt, supervisorAck, ackFileBytes, commitRequest, provisionalCheckpoint, summarySha256 } = priorContinuation;
    check(
      continuationReceipt &&
      typeof continuationReceipt === 'object' &&
      continuationReceipt.format === 'RL_SV_FOLLOWUP_CONTINUATION_RECEIPT_R1' &&
      continuationReceipt.authorized === true &&
      continuationReceipt.ownerApproved === true,
      'CONTINUATION_RECEIPT_REQUIRED'
    );
    check(supervisorAck && typeof supervisorAck === 'object', 'CONTINUATION_REQUIRES_SUPERVISOR_ACK');
    check(
      continuationReceipt.supervisorAckHash === supervisorAck.supervisorAckHash &&
      continuationReceipt.previousSlotIndex === slotIndex - 1 &&
      continuationReceipt.nextSlotIndex === slotIndex,
      'CONTINUATION_RECEIPT_BINDING_MISMATCH'
    );
    check(supervisorAck.format === 'RL_SV_FOLLOWUP_SUPERVISOR_ACK_R1', 'SUPERVISOR_ACK_FORMAT_INVALID');
    check(supervisorAck.authority === 'INDEPENDENT_SLOT_SUPERVISOR', 'SUPERVISOR_AUTHORITY_INVALID');
    check(supervisorAck.finalizationStatus === 'SUPERVISOR_VERIFIED_COMMIT', 'SUPERVISOR_ACK_STATUS_INVALID');
    check(supervisorAck.eligibleForContinuation === true, 'SUPERVISOR_ACK_ELIGIBILITY_INVALID');
    const { supervisorAckHash, ...ackBody } = supervisorAck;
    check(HEX64.test(supervisorAckHash) && hash(ackBody) === supervisorAckHash, 'SUPERVISOR_ACK_HASH_MISMATCH');
    check(supervisorAck.slotIndex === slotIndex - 1, 'INVALID_CONTINUATION_SLOT');

    // Bind supervisor ack strictly to study identity, bound directory, and packet hash.
    check(
      supervisorAck.studyId === expectedStudyId &&
      supervisorAck.boundStudyDirRel === expectedBoundStudyDirRel &&
      supervisorAck.packetSha256 === packetSha256,
      'CONTINUATION_BINDING_MISMATCH'
    );

    // Verify worker commit request matches supervisor ack and remains strictly unverified on its own.
    check(
      commitRequest &&
      commitRequest.format === 'RL_SV_FOLLOWUP_WORKER_COMMIT_REQUEST_R1' &&
      commitRequest.finalizationStatus === 'WORKER_COMPLETE_UNVERIFIED' &&
      commitRequest.eligibleForContinuation === false,
      'CONTINUATION_COMMIT_REQUEST_MISMATCH'
    );
    const { commitRequestHash: reqHash, ...reqBody } = commitRequest;
    check(HEX64.test(reqHash) && hash(reqBody) === reqHash, 'CONTINUATION_COMMIT_REQUEST_MISMATCH');
    check(reqHash === supervisorAck.commitRequestHash, 'CONTINUATION_COMMIT_REQUEST_MISMATCH');
    check(
      commitRequest.studyId === supervisorAck.studyId &&
      commitRequest.boundStudyDirRel === supervisorAck.boundStudyDirRel &&
      commitRequest.packetSha256 === supervisorAck.packetSha256 &&
      commitRequest.slotIndex === supervisorAck.slotIndex &&
      commitRequest.provisionalCheckpointHash === supervisorAck.provisionalCheckpointHash &&
      commitRequest.summarySha256 === supervisorAck.summarySha256 &&
      hash(commitRequest.completedIds) === hash(supervisorAck.completedIds) &&
      hash(commitRequest.failedIds) === hash(supervisorAck.failedIds) &&
      hash(commitRequest.abortedIds) === hash(supervisorAck.abortedIds) &&
      hash(commitRequest.persistedArtifacts) === hash(supervisorAck.persistedArtifacts),
      'CONTINUATION_COMMIT_REQUEST_MISMATCH'
    );

    // Verify provisional checkpoint matches supervisor ack.
    check(
      provisionalCheckpoint &&
      provisionalCheckpoint.format === 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1' &&
      provisionalCheckpoint.eligibleForContinuation === false,
      'CONTINUATION_PROVISIONAL_MISMATCH'
    );
    const { checkpointHash: provHash, ...provBody } = provisionalCheckpoint;
    check(HEX64.test(provHash) && hash(provBody) === provHash, 'CONTINUATION_PROVISIONAL_MISMATCH');
    check(provHash === supervisorAck.provisionalCheckpointHash, 'CONTINUATION_PROVISIONAL_MISMATCH');
    check(
      hash(provisionalCheckpoint.completedIds) === hash(supervisorAck.completedIds) &&
      hash(provisionalCheckpoint.failedIds) === hash(supervisorAck.failedIds) &&
      hash(provisionalCheckpoint.abortedIds) === hash(supervisorAck.abortedIds) &&
      hash(provisionalCheckpoint.persistedArtifacts) === hash(supervisorAck.persistedArtifacts),
      'CONTINUATION_PROVISIONAL_MISMATCH'
    );

    // Verify summary hash matches supervisor ack.
    check(HEX64.test(summarySha256) && summarySha256 === supervisorAck.summarySha256, 'CONTINUATION_SUMMARY_MISMATCH');

    // Verify conservative post-worker-and-verification timing accounting (never reuse pre-persistence snapshot).
    check(supervisorAck.supervisorAckAllowanceMs === SUPERVISOR_ACK_ALLOWANCE_MS, 'CONTINUATION_TIMING_INVALID');
    check(
      Number.isFinite(commitRequest.elapsedBeforeCommitRequestMs) &&
      Number.isFinite(supervisorAck.elapsedAfterWorkerAndVerifyMs) &&
      supervisorAck.elapsedAfterWorkerAndVerifyMs >= commitRequest.elapsedBeforeCommitRequestMs &&
      supervisorAck.accountedInvocationElapsedMs === supervisorAck.elapsedAfterWorkerAndVerifyMs + SUPERVISOR_ACK_ALLOWANCE_MS &&
      supervisorAck.accountedInvocationElapsedMs <= maxInvocationWallMs &&
      Number.isFinite(supervisorAck.accountedCumulativeElapsedMs) &&
      supervisorAck.accountedCumulativeElapsedMs >= supervisorAck.accountedInvocationElapsedMs &&
      supervisorAck.accountedCumulativeElapsedMs <= maxCumulativeWallMs,
      'CONTINUATION_TIMING_INVALID'
    );
    check(
      Number.isFinite(supervisorAck.parentStartMs) &&
      Number.isFinite(supervisorAck.childStartMs) &&
      Number.isFinite(supervisorAck.preflightDoneMs) &&
      Number.isFinite(supervisorAck.beforeAckClockMs) &&
      Number.isFinite(supervisorAck.startupElapsedMs) &&
      Number.isFinite(supervisorAck.preflightElapsedMs) &&
      Number.isFinite(supervisorAck.workAndVerifyElapsedMs) &&
      supervisorAck.startupElapsedMs >= -TIMING_EPS_MS &&
      supervisorAck.preflightElapsedMs >= -TIMING_EPS_MS &&
      supervisorAck.workAndVerifyElapsedMs >= -TIMING_EPS_MS &&
      supervisorAck.childStartMs >= supervisorAck.parentStartMs - TIMING_EPS_MS &&
      supervisorAck.preflightDoneMs >= supervisorAck.childStartMs - TIMING_EPS_MS &&
      supervisorAck.beforeAckClockMs >= supervisorAck.preflightDoneMs - TIMING_EPS_MS,
      'CONTINUATION_TIMING_INVALID'
    );

    check(
      Number.isInteger(supervisorAck.totalBytesBeforeAck) &&
      supervisorAck.totalBytesBeforeAck >= 0 &&
      supervisorAck.totalBytesBeforeAck <= maxNewStudyBytes &&
      Number.isInteger(ackFileBytes) &&
      ackFileBytes > 0,
      'CHECKPOINT_BYTES_INVALID'
    );
    check(Array.isArray(supervisorAck.abortedIds), 'CHECKPOINT_ABORTED_IDS_INVALID');
    check(
      supervisorAck.persistedArtifacts &&
      typeof supervisorAck.persistedArtifacts === 'object' &&
      !Array.isArray(supervisorAck.persistedArtifacts),
      'CHECKPOINT_ARTIFACTS_INVALID'
    );

    // Carry forward the conservative VERIFIED cumulative elapsed time (never less than supervisor ack).
    check(
      continuationReceipt.timing &&
      Number.isFinite(continuationReceipt.timing.verifiedCumulativeElapsedMs) &&
      continuationReceipt.timing.verifiedCumulativeElapsedMs >= supervisorAck.accountedCumulativeElapsedMs &&
      continuationReceipt.timing.verifiedCumulativeElapsedMs <= maxCumulativeWallMs,
      'CONTINUATION_TIMING_INVALID'
    );
    check(
      continuationReceipt.artifacts &&
      Number.isInteger(continuationReceipt.artifacts.totalStudyBytesVerified) &&
      continuationReceipt.artifacts.totalStudyBytesVerified >= supervisorAck.totalBytesBeforeAck + ackFileBytes &&
      continuationReceipt.artifacts.totalStudyBytesVerified <= maxNewStudyBytes,
      'CHECKPOINT_BYTES_INVALID'
    );
    priorElapsedMs = continuationReceipt.timing.verifiedCumulativeElapsedMs;
    highWaterBytes = Math.max(
      supervisorAck.totalBytesBeforeAck + ackFileBytes,
      continuationReceipt.artifacts.totalStudyBytesVerified
    );
    for (const id of supervisorAck.completedIds) completedIds.add(id);
    for (const id of supervisorAck.failedIds) failedIds.add(id);
    for (const id of supervisorAck.abortedIds) abortedIds.add(id);

    let accountedSum = 0;
    for (const [id, entry] of Object.entries(supervisorAck.persistedArtifacts)) {
      verifyArtifactEntry(id, entry);
      persistedArtifacts.set(id, {
        recordId: entry.recordId,
        recordHash: entry.recordHash,
        byteLength: entry.byteLength,
        metadataBytes: entry.metadataBytes,
      });
      accountedSum += entry.byteLength + entry.metadataBytes;
    }
    for (const id of [...completedIds, ...failedIds]) {
      check(persistedArtifacts.has(id), 'CONTINUATION_ARTIFACT_MISSING_OR_MISMATCH:' + id);
    }
    check(accountedSum <= supervisorAck.totalBytesBeforeAck, 'CHECKPOINT_ACCOUNTING_INCONSISTENT');
  } else {
    check(slotIndex === 1, 'CONTINUATION_RECEIPT_REQUIRED');
  }

  function readStoreBytes() {
    const b = store.getTotalBytes();
    check(Number.isInteger(b) && b >= 0, 'STORE_BYTES_INVALID');
    check(b >= highWaterBytes, 'STORE_BYTES_REGRESSION');
    highWaterBytes = b;
    return b;
  }

  readStoreBytes();

  const nowAtControllerStart = clock.nowMs();
  check(Number.isFinite(nowAtControllerStart) && nowAtControllerStart >= 0, 'CLOCK_INVALID');
  const invocationStartedMs = invocationOriginMs != null ? invocationOriginMs : nowAtControllerStart;
  check(Number.isFinite(invocationStartedMs) && invocationStartedMs >= 0, 'CLOCK_INVALID');
  const effectiveChildStartMs = childStartMs != null ? childStartMs : invocationStartedMs;
  const effectivePreflightDoneMs = preflightDoneMs != null ? preflightDoneMs : effectiveChildStartMs;
  check(effectiveChildStartMs >= invocationStartedMs - TIMING_EPS_MS, 'CLOCK_REGRESSION');
  check(effectivePreflightDoneMs >= effectiveChildStartMs - TIMING_EPS_MS, 'CLOCK_REGRESSION');
  check(nowAtControllerStart >= effectivePreflightDoneMs - TIMING_EPS_MS, 'CLOCK_REGRESSION');
  let lastClockMs = nowAtControllerStart;
  const invocationDeadlineMs = invocationStartedMs + maxInvocationWallMs;
  let currentBatchId = null;

  function readClockMs() {
    const t = clock.nowMs();
    check(Number.isFinite(t) && t >= lastClockMs, 'CLOCK_REGRESSION');
    lastClockMs = t;
    return t;
  }

  function elapsedMs() {
    return readClockMs() - invocationStartedMs;
  }

  function remainingInvocationMs() {
    return invocationDeadlineMs - readClockMs();
  }

  function startNewBatch(batchId) {
    check(typeof batchId === 'string' && batchId.length > 0, 'BATCH_ID_INVALID');
    currentBatchId = batchId;
    return freeze({
      batchId: currentBatchId,
      invocationDeadlineMs,
      remainingInvocationMs: remainingInvocationMs(),
    });
  }

  function isAlreadyProcessed(recordId) {
    return completedIds.has(recordId) || failedIds.has(recordId) || abortedIds.has(recordId);
  }

  function admitNextPrediction(recordId) {
    check(typeof recordId === 'string' && recordId.length > 0, 'RECORD_ID_INVALID');
    check(!isAlreadyProcessed(recordId), 'RETRY_NOT_ALLOWED:' + recordId);
    check(inFlightAdmissions.size === 0, 'CONCURRENCY_LIMIT_EXCEEDED');
    check(!inFlightAdmissions.has(recordId), 'DUPLICATE_INFLIGHT:' + recordId);

    const remMs = remainingInvocationMs();
    check(remMs >= reserveWallMs, 'INSUFFICIENT_TIME_RESERVE');

    const cumAfter = priorElapsedMs + (lastClockMs - invocationStartedMs) + reserveWallMs;
    check(cumAfter <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');

    const usedBytes = readStoreBytes();
    check(usedBytes + reserveBytes <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');

    inFlightAdmissions.set(recordId, { bytesAtAdmission: usedBytes });
    return freeze({
      admitted: true,
      recordId,
      remainingInvocationMs: remMs,
      remainingBytesAfterReserve: maxNewStudyBytes - (usedBytes + reserveBytes),
    });
  }

  function recordOutcome(recordId, { status, bytesWritten, metadataBytesWritten = 0, recordHash }) {
    check(inFlightAdmissions.has(recordId), 'RECORD_NOT_IN_FLIGHT:' + recordId);
    check(status === 'SUCCESS' || status === 'ERROR', 'OUTCOME_STATUS_INVALID');
    check(Number.isInteger(bytesWritten) && bytesWritten > 0, 'BYTES_WRITTEN_INVALID');
    check(Number.isInteger(metadataBytesWritten) && metadataBytesWritten >= 0, 'METADATA_BYTES_INVALID');
    check(HEX64.test(recordHash), 'RECORD_HASH_REQUIRED');

    const { bytesAtAdmission } = inFlightAdmissions.get(recordId);
    let totalBytes;
    try {
      const elapsed = elapsedMs();
      check(elapsed <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');
      check(priorElapsedMs + elapsed <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');

      const persisted = store.getPersistedArtifact(recordId);
      check(persisted != null, 'PERSISTENCE_UNVERIFIED');
      check(
        persisted.recordId === recordId && persisted.recordHash === recordHash,
        'ARTIFACT_HASH_MISMATCH'
      );
      check(persisted.byteLength === bytesWritten, 'DECLARED_BYTES_MISMATCH');
      check((persisted.metadataBytes ?? 0) === metadataBytesWritten, 'METADATA_BYTES_MISMATCH');

      totalBytes = readStoreBytes();
      check(totalBytes - bytesAtAdmission >= bytesWritten + metadataBytesWritten, 'PERSISTED_BYTES_MISMATCH');
      check(totalBytes <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED_AFTER_WRITE');
    } catch (err) {
      inFlightAdmissions.delete(recordId);
      abortedIds.add(recordId);
      throw err;
    }

    inFlightAdmissions.delete(recordId);
    persistedArtifacts.set(recordId, {
      recordId,
      recordHash,
      byteLength: bytesWritten,
      metadataBytes: metadataBytesWritten,
    });
    if (status === 'SUCCESS') completedIds.add(recordId);
    else failedIds.add(recordId);
    return freeze({ recordId, status, totalBytes, recordHash, metadataBytesWritten });
  }

  function verifyAllPersistedArtifacts() {
    for (const id of [...completedIds, ...failedIds]) {
      const expected = persistedArtifacts.get(id);
      check(expected != null, 'CHECKPOINT_ARTIFACT_UNVERIFIED:' + id);
      const actual = store.getPersistedArtifact(id);
      check(actual != null, 'CHECKPOINT_ARTIFACT_UNVERIFIED:' + id);
      check(
        actual.recordId === expected.recordId &&
        actual.recordHash === expected.recordHash &&
        actual.byteLength === expected.byteLength &&
        (actual.metadataBytes ?? 0) === expected.metadataBytes,
        'CHECKPOINT_ARTIFACT_UNVERIFIED:' + id
      );
    }
  }

  function finalizeProvisionalCheckpoint() {
    check(inFlightAdmissions.size === 0, 'CHECKPOINT_WITH_INFLIGHT_WORK');
    const elapsed = elapsedMs();
    check(elapsed <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');
    check(priorElapsedMs + elapsed <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');
    const totalBytesUsed = readStoreBytes();
    check(totalBytesUsed <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED_AT_CHECKPOINT');
    verifyAllPersistedArtifacts();

    const body = {
      format: 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1',
      eligibleForContinuation: false,
      slotIndex,
      provisionalElapsedMs: elapsed,
      totalBytesUsed,
      completedIds: [...completedIds].sort(),
      failedIds: [...failedIds].sort(),
      abortedIds: [...abortedIds].sort(),
      persistedArtifacts: serializePersistedArtifacts(),
      lastBatchId: currentBatchId,
      automaticRetry: false,
    };
    return freeze({ ...body, checkpointHash: hash(body) });
  }

  function assertWithinBudgets() {
    const elapsed = elapsedMs();
    check(elapsed <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');
    check(priorElapsedMs + elapsed <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');
    const totalBytesUsed = readStoreBytes();
    check(totalBytesUsed <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED_AFTER_FINALIZATION');
    return freeze({
      invocationElapsedMs: elapsed,
      cumulativeElapsedMs: priorElapsedMs + elapsed,
      totalBytesUsed,
    });
  }

  function buildWorkerCommitRequest({
    provisionalCheckpoint,
    summarySha256,
    studyId,
    boundStudyDirRel,
    packetSha256: boundPacketSha256,
  }) {
    check(inFlightAdmissions.size === 0, 'CHECKPOINT_WITH_INFLIGHT_WORK');
    check(provisionalCheckpoint?.format === 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1', 'PROVISIONAL_FORMAT_INVALID');
    check(HEX64.test(summarySha256), 'SUMMARY_SHA_INVALID');
    check(typeof studyId === 'string' && studyId.length > 0, 'STUDY_ID_INVALID');
    check(typeof boundStudyDirRel === 'string' && boundStudyDirRel.length > 0, 'STUDY_DIR_INVALID');
    check(HEX64.test(boundPacketSha256), 'PACKET_SHA_INVALID');

    const elapsedBeforeCommitRequestMs = elapsedMs();
    check(elapsedBeforeCommitRequestMs <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');
    check(priorElapsedMs + elapsedBeforeCommitRequestMs <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');

    const totalBytesBeforeRequest = readStoreBytes();
    check(totalBytesBeforeRequest <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED_AT_FINALIZATION');
    verifyAllPersistedArtifacts();

    const body = {
      format: 'RL_SV_FOLLOWUP_WORKER_COMMIT_REQUEST_R1',
      finalizationStatus: 'WORKER_COMPLETE_UNVERIFIED',
      eligibleForContinuation: false,
      studyId,
      boundStudyDirRel,
      packetSha256: boundPacketSha256,
      slotIndex,
      provisionalCheckpointHash: provisionalCheckpoint.checkpointHash,
      summarySha256,
      elapsedBeforeCommitRequestMs,
      totalBytesBeforeRequest,
      completedIds: [...completedIds].sort(),
      failedIds: [...failedIds].sort(),
      abortedIds: [...abortedIds].sort(),
      persistedArtifacts: serializePersistedArtifacts(),
      automaticRetry: false,
    };
    return freeze({ ...body, commitRequestHash: hash(body) });
  }

  /**
   * Called EXCLUSIVELY by slot-supervisor.mjs after the worker exits and after the supervisor
   * independently re-verifies every provisional artifact, record hash, byte cap, and total elapsed
   * wall time (including the worker's commit-request write).
   */
  function buildSupervisorAck({
    commitRequest,
    provisionalCheckpoint,
    summarySha256,
    studyId,
    boundStudyDirRel,
    packetSha256: boundPacketSha256,
  }) {
    check(inFlightAdmissions.size === 0, 'CHECKPOINT_WITH_INFLIGHT_WORK');
    check(
      commitRequest?.format === 'RL_SV_FOLLOWUP_WORKER_COMMIT_REQUEST_R1' &&
      commitRequest.finalizationStatus === 'WORKER_COMPLETE_UNVERIFIED' &&
      commitRequest.eligibleForContinuation === false,
      'COMMIT_REQUEST_FORMAT_INVALID'
    );
    check(
      commitRequest.studyId === studyId &&
      commitRequest.boundStudyDirRel === boundStudyDirRel &&
      commitRequest.packetSha256 === boundPacketSha256 &&
      commitRequest.slotIndex === slotIndex &&
      commitRequest.provisionalCheckpointHash === provisionalCheckpoint.checkpointHash &&
      commitRequest.summarySha256 === summarySha256,
      'CONTINUATION_BINDING_MISMATCH'
    );

    const beforeAckClockMs = readClockMs();
    const elapsedAfterWorkerAndVerifyMs = beforeAckClockMs - invocationStartedMs;
    const startupElapsedMs = effectiveChildStartMs - invocationStartedMs;
    const preflightElapsedMs = effectivePreflightDoneMs - effectiveChildStartMs;
    const workAndVerifyElapsedMs = beforeAckClockMs - effectivePreflightDoneMs;
    check(elapsedAfterWorkerAndVerifyMs >= commitRequest.elapsedBeforeCommitRequestMs, 'CLOCK_REGRESSION');
    check(startupElapsedMs >= -TIMING_EPS_MS && preflightElapsedMs >= -TIMING_EPS_MS && workAndVerifyElapsedMs >= -TIMING_EPS_MS, 'CLOCK_REGRESSION');
    const accountedInvocationElapsedMs = elapsedAfterWorkerAndVerifyMs + SUPERVISOR_ACK_ALLOWANCE_MS;
    const accountedCumulativeElapsedMs = priorElapsedMs + accountedInvocationElapsedMs;
    check(accountedInvocationElapsedMs <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');
    check(accountedCumulativeElapsedMs <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');

    const totalBytesBeforeAck = readStoreBytes();
    check(totalBytesBeforeAck <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED_AT_FINALIZATION');
    verifyAllPersistedArtifacts();

    const body = {
      format: 'RL_SV_FOLLOWUP_SUPERVISOR_ACK_R1',
      authority: 'INDEPENDENT_SLOT_SUPERVISOR',
      finalizationStatus: 'SUPERVISOR_VERIFIED_COMMIT',
      eligibleForContinuation: true,
      studyId,
      boundStudyDirRel,
      packetSha256: boundPacketSha256,
      slotIndex,
      commitRequestHash: commitRequest.commitRequestHash,
      provisionalCheckpointHash: commitRequest.provisionalCheckpointHash,
      summarySha256: commitRequest.summarySha256,
      parentStartMs: invocationStartedMs,
      childStartMs: effectiveChildStartMs,
      preflightDoneMs: effectivePreflightDoneMs,
      beforeAckClockMs,
      startupElapsedMs,
      preflightElapsedMs,
      workAndVerifyElapsedMs,
      elapsedBeforeCommitRequestMs: commitRequest.elapsedBeforeCommitRequestMs,
      elapsedAfterWorkerAndVerifyMs,
      supervisorAckAllowanceMs: SUPERVISOR_ACK_ALLOWANCE_MS,
      accountedInvocationElapsedMs,
      accountedCumulativeElapsedMs,
      totalBytesBeforeAck,
      completedIds: [...completedIds].sort(),
      failedIds: [...failedIds].sort(),
      abortedIds: [...abortedIds].sort(),
      persistedArtifacts: serializePersistedArtifacts(),
      automaticRetry: false,
    };
    return freeze({ ...body, supervisorAckHash: hash(body) });
  }

  function verifyPostAckTiming(elapsedAfterWorkerAndVerifyMs) {
    const actualElapsedMs = elapsedMs();
    const actualAckWriteMs = actualElapsedMs - elapsedAfterWorkerAndVerifyMs;
    check(actualElapsedMs <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');
    check(priorElapsedMs + actualElapsedMs <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');
    check(actualAckWriteMs <= SUPERVISOR_ACK_ALLOWANCE_MS, 'SUPERVISOR_ACK_ALLOWANCE_EXCEEDED');
    const totalBytesUsed = readStoreBytes();
    check(totalBytesUsed <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED_AFTER_FINALIZATION');
    return freeze({
      actualInvocationElapsedMs: actualElapsedMs,
      actualAckWriteMs,
      totalBytesUsed,
    });
  }

  return Object.freeze({
    startNewBatch,
    isAlreadyProcessed,
    admitNextPrediction,
    recordOutcome,
    finalizeProvisionalCheckpoint,
    assertWithinBudgets,
    buildWorkerCommitRequest,
    buildSupervisorAck,
    verifyPostAckTiming,
    getRemainingInvocationMs: remainingInvocationMs,
    getInvocationDeadlineMs: () => invocationDeadlineMs,
    getPriorElapsedMs: () => priorElapsedMs,
    getCounts: () => freeze({
      completed: completedIds.size,
      failed: failedIds.size,
      aborted: abortedIds.size,
    }),
  });
}

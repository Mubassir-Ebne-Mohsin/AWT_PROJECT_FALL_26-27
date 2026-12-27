import { check, freeze, hash, validateAuthorizationInactive } from './contract.mjs';

const HEX64 = /^[a-f0-9]{64}$/;

/**
 * Bounded execution, cumulative byte reservation, and immutable checkpoint controller.
 * In this source-only scope, real execution is refused unless dryRunSynthetic === true
 * (for offline fake-clock/fake-store contract tests only).
 */
export function createBudgetController({
  design,
  clock,
  store,
  authorization,
  slotIndex = 1,
  priorCheckpoint = null,
  dryRunSynthetic = false,
}) {
  check(dryRunSynthetic === true, 'LIVE_EXECUTION_NOT_AUTHORIZED');
  validateAuthorizationInactive(authorization);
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

  if (priorCheckpoint) {
    const { checkpointHash, ...body } = priorCheckpoint;
    check(hash(body) === checkpointHash, 'CHECKPOINT_HASH_MISMATCH');
    check(slotIndex === priorCheckpoint.slotIndex + 1, 'INVALID_CONTINUATION_SLOT');
    check(
      Number.isInteger(priorCheckpoint.totalBytesUsed) &&
      priorCheckpoint.totalBytesUsed >= 0 &&
      priorCheckpoint.totalBytesUsed <= maxNewStudyBytes,
      'CHECKPOINT_BYTES_INVALID'
    );
    check(Array.isArray(priorCheckpoint.abortedIds), 'CHECKPOINT_ABORTED_IDS_INVALID');
    check(
      priorCheckpoint.persistedArtifacts &&
      typeof priorCheckpoint.persistedArtifacts === 'object' &&
      !Array.isArray(priorCheckpoint.persistedArtifacts),
      'CHECKPOINT_ARTIFACTS_INVALID'
    );
    priorElapsedMs = priorCheckpoint.cumulativeElapsedMs;
    highWaterBytes = priorCheckpoint.totalBytesUsed;
    for (const id of priorCheckpoint.completedIds) completedIds.add(id);
    for (const id of priorCheckpoint.failedIds) failedIds.add(id);
    for (const id of priorCheckpoint.abortedIds) abortedIds.add(id);

    let accountedSum = 0;
    for (const [id, entry] of Object.entries(priorCheckpoint.persistedArtifacts)) {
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
    check(accountedSum <= priorCheckpoint.totalBytesUsed, 'CHECKPOINT_ACCOUNTING_INCONSISTENT');
  } else {
    check(slotIndex === 1, 'CONTINUATION_REQUIRES_CHECKPOINT');
  }

  function readStoreBytes() {
    const b = store.getTotalBytes();
    check(Number.isInteger(b) && b >= 0, 'STORE_BYTES_INVALID');
    check(b >= highWaterBytes, 'STORE_BYTES_REGRESSION');
    highWaterBytes = b;
    return b;
  }

  // Enforce monotonic storage accounting immediately on controller initialization / continuation.
  readStoreBytes();

  const invocationStartedMs = clock.nowMs();
  check(Number.isFinite(invocationStartedMs) && invocationStartedMs >= 0, 'CLOCK_INVALID');
  let lastClockMs = invocationStartedMs;
  // Deadline is anchored strictly to invocation start and NEVER reset by batch transitions.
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
    // Explicitly does NOT modify invocationStartedMs or invocationDeadlineMs.
    currentBatchId = batchId;
    return freeze({
      batchId: currentBatchId,
      invocationDeadlineMs,
      remainingInvocationMs: remainingInvocationMs(),
    });
  }

  function admitNextPrediction(recordId) {
    check(typeof recordId === 'string' && recordId.length > 0, 'RECORD_ID_INVALID');
    check(
      !completedIds.has(recordId) && !failedIds.has(recordId) && !abortedIds.has(recordId),
      'RETRY_NOT_ALLOWED:' + recordId
    );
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
      // Failure ordering: never mark completed/failed and never allow retry on persistence/budget failure.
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

  function admitPhysicalUnit({ prospectiveRoots, worstCaseBytesPerRoot, overheadBytes }) {
    check(
      Number.isInteger(prospectiveRoots) && prospectiveRoots > 0 &&
      Number.isInteger(worstCaseBytesPerRoot) && worstCaseBytesPerRoot > 0 &&
      Number.isInteger(overheadBytes) && overheadBytes >= 0,
      'PHYSICAL_ADMISSION_ARGS_INVALID'
    );
    const needed = prospectiveRoots * worstCaseBytesPerRoot + overheadBytes;
    const used = readStoreBytes();
    check(used + needed <= maxNewStudyBytes, 'PHYSICAL_ARTIFACT_BUDGET_EXHAUSTED');
    return freeze({ admitted: true, neededBytes: needed, remainingBytes: maxNewStudyBytes - (used + needed) });
  }

  function finalizeCheckpoint() {
    check(inFlightAdmissions.size === 0, 'CHECKPOINT_WITH_INFLIGHT_WORK');
    const elapsed = elapsedMs();
    check(elapsed <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');
    check(priorElapsedMs + elapsed <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');
    const totalBytesUsed = readStoreBytes();
    check(totalBytesUsed <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED_AT_CHECKPOINT');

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

    const body = {
      format: 'RL_SV_FOLLOWUP_CHECKPOINT_R1',
      slotIndex,
      invocationElapsedMs: elapsed,
      cumulativeElapsedMs: priorElapsedMs + elapsed,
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

  return Object.freeze({
    startNewBatch,
    admitNextPrediction,
    recordOutcome,
    admitPhysicalUnit,
    finalizeCheckpoint,
    getRemainingInvocationMs: remainingInvocationMs,
    getInvocationDeadlineMs: () => invocationDeadlineMs,
  });
}

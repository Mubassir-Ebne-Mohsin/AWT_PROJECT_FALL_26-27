import {
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  EXPECTED_V6_JOB_LIMITS,
  QUALIFIED_V6_DLL_SHA256,
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  check,
  freeze,
  hash,
} from './contract.mjs';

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
export function runConfirmatoryPhysicalBatch({
  batchId,
  units,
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
  const startMs = clock.nowMs();

  try {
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
    }
    const host = hostProbe();
    validateHostPreflight(host);
    check(Array.isArray(units) && units.length > 0, 'BATCH_UNITS_EMPTY');
    for (const u of units) {
      store.reserveForPhysicalUnit(u);
    }
  } catch (err) {
    // Save rejected preflight evidence SEPARATELY; leave permanent attempt/transcript untouched.
    const rejectTx = store.writeProcessTranscript(
      batchId,
      invocationId,
      { status: 'REJECTED_PREFLIGHT', error: String(err?.message ?? err), wallMs: clock.nowMs() - startMs },
      { attemptConsumedByThisInvocation: false }
    );
    return freeze({
      status: 'REJECTED_PREFLIGHT',
      attemptConsumed: false,
      error: String(err?.message ?? err),
      rejectedTranscriptSha256: rejectTx.sha256,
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
    for (const unit of units) {
      store.reserveForPhysicalUnit(unit);
      const outcome = workerLauncher(unit);
      validateV6OutcomeAndCleanup(outcome);
      const written = store.writeCompactArtifact(
        `captures/${unit.unitId.replace(/\//g, '_')}.collection.json`,
        outcome.collection
      );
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
      error: fatalError,
      completedUnits,
      workWallMs: endBeforeAckMs - startMs,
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
    postAckElapsedMs,
    totalWallMs: clock.nowMs() - startMs,
    error: fatalError,
  });
}

/**
 * Runs a bounded offline prediction slot across the 252 unique planned records.
 * Skips previously retained roleKeys without redispatch; enforces time/byte reserves and no-retry.
 */
export function runConfirmatoryOfflineSlot({
  slotId,
  offlinePlan,
  expectedOfflinePlan = null,
  retainedRoleKeys = new Set(),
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
  try {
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
    validateOfflinePlanBeforeAttempt(offlinePlan, expectedOfflinePlan);
  } catch (err) {
    const rejectTx = store.writeProcessTranscript(
      slotId,
      invocationId,
      { status: 'REJECTED_PREFLIGHT', error: String(err?.message ?? err), wallMs: clock.nowMs() - startMs },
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
  let skipped = 0;
  let stopReason = 'ALL_252_RECORDS_COMPLETE';
  let fatalError = null;

  try {
    for (const entry of allEntries) {
      check(!seenThisRun.has(entry.roleKey), `DUPLICATE_DISPATCH:${entry.roleKey}`);
      seenThisRun.add(entry.roleKey);
      if (retainedRoleKeys.has(entry.roleKey)) {
        skipped++;
        continue;
      }
      const elapsed = clock.nowMs() - startMs;
      const remaining = CONFIRMATORY_LIMITS.maxOfflineInvocationWallMs - elapsed;
      if (remaining < CONFIRMATORY_LIMITS.reserveOfflineWallMs) {
        stopReason = 'INSUFFICIENT_TIME_RESERVE';
        break;
      }
      store.reserveForOfflineUnit(entry.roleKey);
      const outcome = enginePredict(entry);
      const written = store.writeOfflineRecord(entry.roleKey, {
        roleKey: entry.roleKey,
        entry,
        outcome,
        version: CONFIRMATORY_VERSION,
      });
      processed.push({ roleKey: entry.roleKey, status: outcome.status, sha256: written.sha256 });
    }
    store.verifyStudyIntegrity();
  } catch (err) {
    fatalError = String(err?.message ?? err);
    stopReason = 'ERROR';
  }

  const postAckStart = clock.nowMs();
  const tx = store.writeProcessTranscript(
    slotId,
    invocationId,
    { status: fatalError ? 'FAILED' : 'VERIFIED_COMPLETED', stopReason, error: fatalError, processedCount: processed.length, skipped },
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
    skippedCount: skipped,
    stopReason,
    postAckElapsedMs,
    error: fatalError,
  });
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

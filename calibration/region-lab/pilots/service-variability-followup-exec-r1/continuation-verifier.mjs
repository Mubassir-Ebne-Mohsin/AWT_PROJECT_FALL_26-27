import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  canonical,
  check,
  freeze,
  hash,
  loadAndVerifyDesign,
} from '../service-variability-followup-r1/contract.mjs';
import { buildFollowupPlan } from '../service-variability-followup-r1/planner.mjs';
import { createFsStudyStore } from './fs-store.mjs';
import {
  EXPECTED_EXEC_LIMITS,
  extractCompletionProposalBody,
  extractContinuationProposalBody,
  verifyPacket,
} from './receipt-gate.mjs';
import { createMonotonicHrClock } from './exec-controller.mjs';

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const TIMING_EPS_MS = 1e-6;

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/**
 * External process-capture boundary.
 * Spawns the slot child process (or controlled double in offline tests), measures wall time
 * using the parent's monotonic clock, captures OS exit status / signal / stdout / stderr,
 * and persists an immutable process-evidence transcript inside the study directory.
 *
 * This function NEVER writes into checkpoints/, NEVER approves continuation, and NEVER
 * generates an active continuation receipt.
 */
export function runCapturedSlotProcess({
  root = process.cwd(),
  packetPath,
  receiptPath,
  continuationReceiptPath = null,
  studyDir = null,
  slotIndex,
  invocationId = randomUUID(),
  childEntryPath = null,
  spawnFn = null,
  clock = createMonotonicHrClock(),
  allowSyntheticDryRunForTestOnly = false,
}) {
  check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'SLOT_LIMIT_EXCEEDED');
  check(typeof invocationId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(invocationId), 'INVOCATION_ID_INVALID');
  check(clock && typeof clock.nowMs === 'function', 'CLOCK_INTERFACE_REQUIRED');

  const isDryRun = allowSyntheticDryRunForTestOnly === true;
  if (isDryRun) {
    check(typeof spawnFn === 'function', 'SYNTHETIC_SPAWN_REQUIRED');
  } else {
    check(spawnFn == null, 'SPAWN_OVERRIDE_FORBIDDEN_IN_LIVE_MODE');
  }

  const { packet, packetSha256 } = verifyPacket(packetPath, root);
  const boundStudyDir = path.resolve(root, packet.boundStudyDirRel);
  const effectiveStudyDir = isDryRun && studyDir != null ? path.resolve(studyDir) : boundStudyDir;
  if (!isDryRun && studyDir != null) {
    check(path.resolve(studyDir) === boundStudyDir, 'STUDY_DIR_RELOCATION_FORBIDDEN');
  }

  const resolvedChildEntry = childEntryPath != null
    ? path.resolve(childEntryPath)
    : path.resolve(root, 'docs/audit/region-lab-calibration-followup-exec-r1/slot-child-entry.mjs');

  const parentOriginNs = !isDryRun ? process.hrtime.bigint() : null;
  const effectiveClock = !isDryRun ? createMonotonicHrClock(parentOriginNs) : clock;
  const attemptPath = path.join(effectiveStudyDir, 'attempts', `attempt.slot-${slotIndex}.json`);
  const attemptExistedBeforeSpawn = fs.existsSync(attemptPath);

  const parentStartMs = effectiveClock.nowMs();
  check(Number.isFinite(parentStartMs) && parentStartMs >= 0, 'PARENT_CLOCK_INVALID');
  const args = !isDryRun
    ? [
        '--max-old-space-size=256',
        resolvedChildEntry,
        '--slot', String(slotIndex),
        '--invocation-id', invocationId,
        '--parent-origin-ns', parentOriginNs.toString(),
        '--parent-start-ms', String(parentStartMs),
      ]
    : ['--max-old-space-size=256', resolvedChildEntry, '--slot', String(slotIndex), '--invocation-id', invocationId];

  const proc = isDryRun
    ? spawnFn({ command: process.execPath, args, slotIndex, invocationId, parentStartMs, packetPath, receiptPath, continuationReceiptPath, studyDir: effectiveStudyDir })
    : spawnSync(process.execPath, args, {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      });
  const parentEndMs = effectiveClock.nowMs();
  const parentWallElapsedMs = parentEndMs - parentStartMs;
  check(Number.isFinite(parentEndMs) && Number.isFinite(parentWallElapsedMs) && parentWallElapsedMs >= 0, 'PARENT_CLOCK_REGRESSION');

  const stdoutStr = typeof proc?.stdout === 'string' ? proc.stdout : (Buffer.isBuffer(proc?.stdout) ? proc.stdout.toString('utf8') : '');
  const stderrStr = typeof proc?.stderr === 'string' ? proc.stderr : (Buffer.isBuffer(proc?.stderr) ? proc.stderr.toString('utf8') : '');
  const stdoutBuf = Buffer.from(stdoutStr, 'utf8');
  const stderrBuf = Buffer.from(stderrStr, 'utf8');
  const exitCode = proc?.status === undefined ? (typeof proc?.exitCode === 'number' ? proc.exitCode : null) : proc.status;
  const signal = proc?.signal ?? null;
  const spawnError = proc?.error ? String(proc.error.message ?? proc.error) : null;

  const baseBody = {
    captureAuthority: isDryRun ? 'CONTROLLED_PARENT_PROCESS_DOUBLE_TEST_ONLY' : 'OUTER_PARENT_OS_PROCESS_CAPTURE',
    packetSha256,
    studyId: packet.studyId,
    boundStudyDirRel: packet.boundStudyDirRel,
    slotIndex,
    invocationId,
    command: process.execPath,
    args,
    processExited: true,
    exitCode,
    signal,
    spawnError,
    stdout: stdoutStr,
    stderr: stderrStr,
    stdoutBytes: stdoutBuf.length,
    stderrBytes: stderrBuf.length,
    stdoutSha256: sha256Buffer(stdoutBuf),
    stderrSha256: sha256Buffer(stderrBuf),
    parentStartMs,
    parentEndMs,
    parentWallElapsedMs,
    capturedAt: new Date().toISOString(),
  };

  // Reserve the permanent process-evidence/slot-<k>.process-transcript.json strictly for the
  // invocation that atomically consumed attempt.slot-<k>.json. Store rejected preflight and
  // concurrent/duplicate-launch transcripts separately under process-evidence/rejected/.
  let persisted = null;
  let transcript = null;
  let consumedByThisInvocation = false;
  if (fs.existsSync(effectiveStudyDir)) {
    const design = loadAndVerifyDesign(root);
    const store = createFsStudyStore({
      studyDir: effectiveStudyDir,
      maxNewStudyBytes: design.artifactPolicy.maxNewStudyBytes,
      maxFullRecordBytes: design.offline.maxFullRecordBytes,
      allowCreate: false,
    });
    const attemptAfter = store.readAttemptFile(slotIndex);
    consumedByThisInvocation =
      !attemptExistedBeforeSpawn &&
      attemptAfter != null &&
      attemptAfter.attempt.invocationId === invocationId;

    if (consumedByThisInvocation) {
      const txBody = {
        format: 'RL_SV_FOLLOWUP_PROCESS_TRANSCRIPT_R1',
        transcriptKind: 'CONSUMED_ATTEMPT',
        attemptConsumedByThisInvocation: true,
        attemptFileSha256: attemptAfter.fileSha256,
        ...baseBody,
      };
      transcript = freeze({ ...txBody, transcriptHash: hash(txBody) });
      persisted = store.writeProcessTranscriptAtomic(slotIndex, transcript);
    } else {
      const rejBody = {
        format: 'RL_SV_FOLLOWUP_REJECTED_PREFLIGHT_TRANSCRIPT_R1',
        transcriptKind: 'REJECTED_PREFLIGHT_NO_ATTEMPT_CONSUMED',
        attemptConsumedByThisInvocation: false,
        attemptExistedBeforeSpawn,
        attemptObservedAfterSpawn: attemptAfter != null,
        ...baseBody,
      };
      transcript = freeze({ ...rejBody, transcriptHash: hash(rejBody) });
      persisted = store.writeRejectedPreflightTranscriptAtomic(slotIndex, invocationId, transcript);
    }
  } else {
    const rejBody = {
      format: 'RL_SV_FOLLOWUP_REJECTED_PREFLIGHT_TRANSCRIPT_R1',
      transcriptKind: 'REJECTED_PREFLIGHT_NO_ATTEMPT_CONSUMED',
      attemptConsumedByThisInvocation: false,
      attemptExistedBeforeSpawn,
      attemptObservedAfterSpawn: false,
      ...baseBody,
    };
    transcript = freeze({ ...rejBody, transcriptHash: hash(rejBody) });
  }

  return freeze({
    transcript,
    persisted,
    consumedByThisInvocation,
    invocationId,
    exitCode,
    signal,
    spawnError,
    stdout: stdoutStr,
    stderr: stderrStr,
    parentWallElapsedMs,
  });
}

const HEX64 = /^[a-f0-9]{64}$/;

/**
 * Computes the exact set of 912 planned role keys from the frozen design.
 */
export function getPlannedRoleSet(design) {
  const plan = buildFollowupPlan(design);
  check(plan.totalRecords === 912, 'PLANNED_TOTAL_RECORDS_CHANGED');
  const plannedRoleSet = new Set();
  for (const batch of design.offline.batches) {
    for (const entry of batch.entries) {
      const roleKey = `${entry.family}|${entry.rho}|${entry.candidate}|${entry.seed}|${entry.profile}`;
      check(!plannedRoleSet.has(roleKey), 'DUPLICATE_PLANNED_ROLE:' + roleKey);
      plannedRoleSet.add(roleKey);
    }
  }
  check(plannedRoleSet.size === 912, 'PLANNED_ROLE_SET_SIZE_INVALID');
  const plannedRoleKeysSorted = [...plannedRoleSet].sort();
  return freeze({
    plannedRoleSet,
    plannedRoleKeysSorted,
    plannedRoleSetHash: hash(plannedRoleKeysSorted),
  });
}

/**
 * Reconciles every retained on-disk record in store.recordsDir and ack/summary arrays
 * against the exact 912 planned roles from design.json.
 * Rejects duplicates, unexpected roles, hash/status mismatches, and missing on-disk files.
 */
export function reconcilePlannedRoles({ store, design, ack, summary }) {
  const { plannedRoleSet, plannedRoleSetHash } = getPlannedRoleSet(design);

  const completedIds = Array.isArray(ack.completedIds) ? ack.completedIds : null;
  const failedIds = Array.isArray(ack.failedIds) ? ack.failedIds : null;
  const abortedIds = Array.isArray(ack.abortedIds) ? ack.abortedIds : null;
  check(completedIds && failedIds && abortedIds, 'ACK_ROLE_ARRAYS_INVALID');

  const completedSet = new Set();
  const failedSet = new Set();
  const abortedSet = new Set();
  for (const id of completedIds) {
    check(typeof id === 'string' && !completedSet.has(id), 'DUPLICATE_ROLE_RECORD:' + id);
    check(plannedRoleSet.has(id), 'UNEXPECTED_ROLE_RECORD:' + id);
    completedSet.add(id);
  }
  for (const id of failedIds) {
    check(typeof id === 'string' && !failedSet.has(id) && !completedSet.has(id), 'DUPLICATE_ROLE_RECORD:' + id);
    check(plannedRoleSet.has(id), 'UNEXPECTED_ROLE_RECORD:' + id);
    failedSet.add(id);
  }
  for (const id of abortedIds) {
    check(
      typeof id === 'string' &&
      !abortedSet.has(id) &&
      !completedSet.has(id) &&
      !failedSet.has(id),
      'DUPLICATE_ROLE_RECORD:' + id
    );
    check(plannedRoleSet.has(id), 'UNEXPECTED_ROLE_RECORD:' + id);
    abortedSet.add(id);
  }

  const recordFiles = fs.existsSync(store.recordsDir) ? fs.readdirSync(store.recordsDir) : [];
  const diskRecords = new Map();
  for (const file of recordFiles) {
    const full = path.join(store.recordsDir, file);
    const st = fs.lstatSync(full);
    check(!st.isSymbolicLink() && st.isFile(), 'REPARSE_OR_SYMLINK_FORBIDDEN:' + full);
    const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
    const { recordHash, ...body } = parsed;
    check(HEX64.test(recordHash) && hash(body) === recordHash, 'CORRUPT_RECORD:' + file);
    const roleKey = parsed.roleKey;
    check(typeof roleKey === 'string' && roleKey.length > 0, 'RECORD_ROLE_KEY_INVALID:' + file);
    check(parsed.status === 'SUCCESS' || parsed.status === 'ERROR', 'RECORD_STATUS_INVALID:' + roleKey);
    check(!diskRecords.has(roleKey), 'DUPLICATE_ROLE_RECORD:' + roleKey);
    check(plannedRoleSet.has(roleKey), 'UNEXPECTED_ROLE_RECORD:' + roleKey);
    diskRecords.set(roleKey, { recordHash, status: parsed.status });
  }

  const ackRetainedCount = completedSet.size + failedSet.size;
  check(diskRecords.size === ackRetainedCount, 'PERSISTED_RECORD_SET_MISMATCH');
  check(
    ack.persistedArtifacts &&
    typeof ack.persistedArtifacts === 'object' &&
    !Array.isArray(ack.persistedArtifacts) &&
    Object.keys(ack.persistedArtifacts).length === ackRetainedCount,
    'PERSISTED_RECORD_SET_MISMATCH'
  );

  for (const id of completedSet) {
    const disk = diskRecords.get(id);
    const art = ack.persistedArtifacts[id];
    check(disk != null && art != null, 'PERSISTED_RECORD_SET_MISMATCH:' + id);
    check(disk.status === 'SUCCESS' && disk.recordHash === art.recordHash, 'PERSISTED_RECORD_SET_MISMATCH:' + id);
  }
  for (const id of failedSet) {
    const disk = diskRecords.get(id);
    const art = ack.persistedArtifacts[id];
    check(disk != null && art != null, 'PERSISTED_RECORD_SET_MISMATCH:' + id);
    check(disk.status === 'ERROR' && disk.recordHash === art.recordHash, 'PERSISTED_RECORD_SET_MISMATCH:' + id);
  }

  const missingRoleCount = plannedRoleSet.size - diskRecords.size;
  const allPlannedRolesRetained =
    missingRoleCount === 0 &&
    abortedSet.size === 0 &&
    summary.stopReason === 'ALL_PLANNED_RECORDS_COMPLETE';

  let incompleteReason = null;
  if (!allPlannedRolesRetained) {
    if (missingRoleCount > 0) incompleteReason = 'PLANNED_ROLES_MISSING:' + missingRoleCount;
    else if (abortedSet.size > 0) incompleteReason = 'ABORTED_RECORDS_PRESENT:' + abortedSet.size;
    else incompleteReason = 'STOP_REASON_NOT_COMPLETE:' + String(summary.stopReason);
  }

  return freeze({
    plannedRoleCount: plannedRoleSet.size,
    retainedRoleCount: diskRecords.size,
    completedRoleCount: completedSet.size,
    failedRoleCount: failedSet.size,
    abortedRoleCount: abortedSet.size,
    missingRoleCount,
    unexpectedRoleCount: 0,
    duplicateRoleCount: 0,
    plannedRoleSetHash,
    allPlannedRolesRetained,
    incompleteReason,
  });
}

/**
 * Strictly read-only post-exit reconciliation of completed-process evidence against persisted
 * study artifacts and the exact 912 planned roles. Neither a supervisor acknowledgement nor an
 * absent failure marker is sufficient on its own; independent process exit=0, signal=null,
 * empty stderr, matching stdout JSON hashes, conservative wall-time limits, and live-mode
 * non-synthetic provenance must all hold.
 */
export function verifyCompletedSlotEvidence({
  root = process.cwd(),
  packetPath,
  studyDir = null,
  slotIndex,
  allowSyntheticEvidenceForTestOnly = false,
}) {
  check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'SLOT_LIMIT_EXCEEDED');
  const { packet, packetSha256 } = verifyPacket(packetPath, root);
  const design = loadAndVerifyDesign(root);
  const effectiveStudyDir = studyDir != null ? path.resolve(studyDir) : path.resolve(root, packet.boundStudyDirRel);

  const store = createFsStudyStore({
    studyDir: effectiveStudyDir,
    maxNewStudyBytes: design.artifactPolicy.maxNewStudyBytes,
    maxFullRecordBytes: design.offline.maxFullRecordBytes,
    allowCreate: false,
  });
  const integrity = store.verifyStudyIntegrity();
  check(integrity.totalBytes <= EXPECTED_EXEC_LIMITS.maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED');

  // 1. Failure marker blocks eligibility (defense in depth; absence alone NEVER proves success).
  check(!store.hasFinalizationFailure(slotIndex), 'PRIOR_SLOT_FINALIZATION_FAILED');

  // 2. Consumed attempt file must exist and match packet/slot.
  const attemptInfo = store.readAttemptFile(slotIndex);
  check(attemptInfo != null, 'ATTEMPT_EVIDENCE_MISSING');
  check(
    attemptInfo.attempt.format === 'RL_SV_FOLLOWUP_SLOT_ATTEMPT_R1' &&
    attemptInfo.attempt.slotIndex === slotIndex &&
    attemptInfo.attempt.packetSha256 === packetSha256 &&
    attemptInfo.attempt.attemptConsumed === true,
    'ATTEMPT_EVIDENCE_MISMATCH'
  );

  // 3. Supervisor ack + commit request + provisional checkpoint + summary must all exist and match.
  const ackInfo = store.readSupervisorAck(slotIndex);
  check(ackInfo != null, 'SUPERVISOR_ACK_MISSING');
  const ack = ackInfo.supervisorAck;
  check(
    ack.format === 'RL_SV_FOLLOWUP_SUPERVISOR_ACK_R1' &&
    ack.authority === 'INDEPENDENT_SLOT_SUPERVISOR' &&
    ack.finalizationStatus === 'SUPERVISOR_VERIFIED_COMMIT' &&
    ack.eligibleForContinuation === true &&
    ack.slotIndex === slotIndex &&
    ack.studyId === packet.studyId &&
    ack.boundStudyDirRel === packet.boundStudyDirRel &&
    ack.packetSha256 === packetSha256,
    'SUPERVISOR_ACK_BINDING_INVALID'
  );

  const reqInfo = store.readCommitRequest(slotIndex);
  check(reqInfo != null, 'COMMIT_REQUEST_MISSING');
  const req = reqInfo.commitRequest;
  check(req.commitRequestHash === ack.commitRequestHash, 'COMMIT_REQUEST_HASH_MISMATCH');

  const provInfo = store.readProvisionalCheckpointFile(slotIndex);
  check(provInfo != null, 'PROVISIONAL_CHECKPOINT_MISSING');
  const prov = provInfo.provisionalCheckpoint;
  check(prov.checkpointHash === ack.provisionalCheckpointHash, 'PROVISIONAL_CHECKPOINT_HASH_MISMATCH');

  const sumInfo = store.readSummary(slotIndex);
  check(sumInfo != null, 'SUMMARY_MISSING');
  check(sumInfo.summarySha256 === ack.summarySha256, 'SUMMARY_HASH_MISMATCH');

  // 4. Independent captured process transcript MUST exist and show clean exit.
  const transcriptInfo = store.readProcessTranscript(slotIndex);
  check(transcriptInfo != null, 'PROCESS_TRANSCRIPT_MISSING');
  const t = transcriptInfo.transcript;
  check(
    t.slotIndex === slotIndex &&
    t.studyId === packet.studyId &&
    t.boundStudyDirRel === packet.boundStudyDirRel &&
    t.packetSha256 === packetSha256,
    'PROCESS_TRANSCRIPT_BINDING_MISMATCH'
  );
  check(
    t.transcriptKind === 'CONSUMED_ATTEMPT' &&
    t.attemptConsumedByThisInvocation === true,
    'PROCESS_TRANSCRIPT_NOT_CONSUMED_ATTEMPT'
  );
  check(
    t.invocationId === attemptInfo.attempt.invocationId &&
    t.attemptFileSha256 === attemptInfo.fileSha256,
    'PROCESS_TRANSCRIPT_ATTEMPT_MISMATCH'
  );
  check(t.processExited === true, 'PROCESS_NOT_EXITED');
  check(t.signal === null, 'PROCESS_SIGNALED:' + t.signal);
  check(t.spawnError === null, 'PROCESS_SPAWN_ERROR');
  check(t.exitCode === 0, 'PROCESS_EXIT_NONZERO:' + t.exitCode);
  check(t.stderrBytes === 0 && t.stderrSha256 === EMPTY_SHA256, 'PROCESS_STDERR_NONEMPTY');

  // 5. Reconcile captured stdout JSON strictly against persisted on-disk artifacts.
  let parsedOut;
  try {
    parsedOut = JSON.parse(t.stdout);
  } catch {
    throw new Error('PROCESS_STDOUT_INVALID');
  }
  check(parsedOut && typeof parsedOut === 'object', 'PROCESS_STDOUT_INVALID');
  check(
    parsedOut.slotIndex === slotIndex &&
    parsedOut.packetSha256 === packetSha256 &&
    parsedOut.supervisorAckHash === ack.supervisorAckHash &&
    parsedOut.commitRequestHash === req.commitRequestHash &&
    parsedOut.provisionalCheckpointHash === prov.checkpointHash &&
    parsedOut.summarySha256 === sumInfo.summarySha256 &&
    parsedOut.processedThisSlot === sumInfo.summary.processedThisSlot &&
    parsedOut.cumulativeCompleted === sumInfo.summary.cumulativeCompleted &&
    parsedOut.cumulativeFailed === sumInfo.summary.cumulativeFailed,
    'PROCESS_OUTPUT_MISMATCH'
  );

  // 6. Separate startup, preflight, work/verify, and post-ack finalization on the shared monotonic clock,
  //    while counting the FULL invocation (startup + preflight + work + finalization + exit) toward 300s & 900s.
  check(
    Number.isFinite(t.parentStartMs) &&
    Number.isFinite(t.parentEndMs) &&
    Number.isFinite(t.parentWallElapsedMs) &&
    t.parentWallElapsedMs >= 0 &&
    Math.abs((t.parentEndMs - t.parentStartMs) - t.parentWallElapsedMs) <= TIMING_EPS_MS,
    'PARENT_WALL_INVALID'
  );
  check(
    Number.isFinite(ack.parentStartMs) &&
    Number.isFinite(ack.childStartMs) &&
    Number.isFinite(ack.preflightDoneMs) &&
    Number.isFinite(ack.beforeAckClockMs) &&
    Number.isFinite(ack.startupElapsedMs) &&
    Number.isFinite(ack.preflightElapsedMs) &&
    Number.isFinite(ack.workAndVerifyElapsedMs),
    'CLOCK_PHASE_ORDER_INVALID'
  );
  check(Math.abs(ack.parentStartMs - t.parentStartMs) <= TIMING_EPS_MS, 'CLOCK_DOMAIN_MISMATCH');
  check(
    ack.childStartMs >= t.parentStartMs - TIMING_EPS_MS &&
    ack.preflightDoneMs >= ack.childStartMs - TIMING_EPS_MS &&
    ack.beforeAckClockMs >= ack.preflightDoneMs - TIMING_EPS_MS &&
    t.parentEndMs >= ack.beforeAckClockMs - TIMING_EPS_MS &&
    Math.abs((ack.childStartMs - ack.parentStartMs) - ack.startupElapsedMs) <= TIMING_EPS_MS &&
    Math.abs((ack.preflightDoneMs - ack.childStartMs) - ack.preflightElapsedMs) <= TIMING_EPS_MS &&
    Math.abs((ack.beforeAckClockMs - ack.preflightDoneMs) - ack.workAndVerifyElapsedMs) <= TIMING_EPS_MS &&
    Math.abs((ack.beforeAckClockMs - ack.parentStartMs) - ack.elapsedAfterWorkerAndVerifyMs) <= TIMING_EPS_MS,
    'CLOCK_PHASE_ORDER_INVALID'
  );

  // Post-ack allowance covers ONLY post-ack finalization write & process exit — NEVER startup or preflight.
  const postAckAndExitElapsedMs = t.parentEndMs - ack.beforeAckClockMs;
  check(postAckAndExitElapsedMs <= EXPECTED_EXEC_LIMITS.supervisorAckAllowanceMs, 'POST_ACK_WALL_ALLOWANCE_EXCEEDED');

  // Full invocation (startup + preflight + work/verify + post-ack/exit) counts toward 300s & 900s limits.
  check(t.parentWallElapsedMs <= EXPECTED_EXEC_LIMITS.maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');
  const verifiedInvocationElapsedMs = Math.max(ack.accountedInvocationElapsedMs, t.parentWallElapsedMs);
  check(verifiedInvocationElapsedMs <= EXPECTED_EXEC_LIMITS.maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');

  const priorCumulativeBeforeSlotMs = ack.accountedCumulativeElapsedMs - ack.accountedInvocationElapsedMs;
  check(Number.isFinite(priorCumulativeBeforeSlotMs) && priorCumulativeBeforeSlotMs >= 0, 'PRIOR_CUMULATIVE_TIME_INVALID');
  const verifiedCumulativeElapsedMs = priorCumulativeBeforeSlotMs + verifiedInvocationElapsedMs;
  check(verifiedCumulativeElapsedMs <= EXPECTED_EXEC_LIMITS.maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');

  const persistedArtifactsHash = hash(ack.persistedArtifacts);

  // 7. Reject synthetic/test-only evidence on the default live review path.
  const isSyntheticTestOnly = allowSyntheticEvidenceForTestOnly === true;
  if (!isSyntheticTestOnly) {
    check(t.captureAuthority === 'OUTER_PARENT_OS_PROCESS_CAPTURE', 'SYNTHETIC_PROCESS_EVIDENCE_FORBIDDEN');
    check(sumInfo.summary.executionMode === 'AUTHORIZED_OFFLINE_SCREEN', 'SYNTHETIC_EXECUTION_MODE_FORBIDDEN');
    check(attemptInfo.attempt.executionMode === 'AUTHORIZED_OFFLINE_SCREEN', 'SYNTHETIC_ATTEMPT_MODE_FORBIDDEN');
  }

  // 8. Reconcile exact set of 912 planned roles against retained on-disk records and ack/summary arrays.
  const plannedRoleCoverage = reconcilePlannedRoles({
    store,
    design,
    ack,
    summary: sumInfo.summary,
  });

  return freeze({
    packet,
    packetSha256,
    slotIndex,
    attemptInfo,
    ackInfo,
    reqInfo,
    provInfo,
    sumInfo,
    transcriptInfo,
    syntheticTestEvidenceOnly: isSyntheticTestOnly,
    executionMode: sumInfo.summary.executionMode,
    plannedRoleCoverage,
    verifiedPriorOutcome: {
      status: 'VERIFIED_COMPLETED',
      exitCode: t.exitCode,
      signal: t.signal,
      stderrBytes: t.stderrBytes,
      stdoutSha256: t.stdoutSha256,
      captureAuthority: t.captureAuthority,
      processedThisSlot: sumInfo.summary.processedThisSlot,
      cumulativeCompleted: sumInfo.summary.cumulativeCompleted,
      cumulativeFailed: sumInfo.summary.cumulativeFailed,
      stopReason: sumInfo.summary.stopReason,
    },
    timing: {
      supervisorAccountedInvocationElapsedMs: ack.accountedInvocationElapsedMs,
      supervisorAccountedCumulativeElapsedMs: ack.accountedCumulativeElapsedMs,
      startupElapsedMs: ack.startupElapsedMs,
      preflightElapsedMs: ack.preflightElapsedMs,
      workAndVerifyElapsedMs: ack.workAndVerifyElapsedMs,
      postAckAndExitElapsedMs,
      parentWallElapsedMs: t.parentWallElapsedMs,
      verifiedInvocationElapsedMs,
      verifiedCumulativeElapsedMs,
      accountingBoundaryNote: 'startupElapsedMs + preflightElapsedMs + workAndVerifyElapsedMs + postAckAndExitElapsedMs === parentWallElapsedMs (all counted toward 300s/900s limits); only postAckAndExitElapsedMs is checked against the 5000ms post-ack allowance; offline postRunVerification and humanApproval occur between invocations.',
    },
    artifacts: {
      totalStudyBytesVerified: integrity.totalBytes,
      persistedArtifactsHash,
      verifiedRecords: integrity.verifiedRecords,
    },
  });
}

/**
 * Review-only verifier: prepares a strictly INACTIVE continuation proposal for Slot 1->2 or 2->3.
 * Never approves, activates, or authorizes continuation.
 */
export function prepareContinuationProposal({
  root = process.cwd(),
  packetPath,
  studyDir = null,
  previousSlotIndex,
  outputPath = null,
  allowSyntheticEvidenceForTestOnly = false,
}) {
  check(previousSlotIndex === 1 || previousSlotIndex === 2, 'CONTINUATION_PREVIOUS_SLOT_INVALID');
  const verified = verifyCompletedSlotEvidence({
    root,
    packetPath,
    studyDir,
    slotIndex: previousSlotIndex,
    allowSyntheticEvidenceForTestOnly,
  });

  const proposal = {
    format: 'RL_SV_FOLLOWUP_CONTINUATION_RECEIPT_R1',
    templateOnly: false,
    proposalVerified: true,
    syntheticTestEvidenceOnly: verified.syntheticTestEvidenceOnly,
    executionMode: verified.executionMode,
    verifiedAt: new Date().toISOString(),
    packetSha256: verified.packetSha256,
    studyId: verified.packet.studyId,
    boundStudyDirRel: verified.packet.boundStudyDirRel,
    previousSlotIndex,
    nextSlotIndex: previousSlotIndex + 1,
    previousAttempt: {
      runId: verified.attemptInfo.attempt.runId,
      invocationId: verified.attemptInfo.attempt.invocationId,
      startedAt: verified.attemptInfo.attempt.startedAt,
      attemptFileSha256: verified.attemptInfo.fileSha256,
    },
    supervisorAckHash: verified.ackInfo.supervisorAck.supervisorAckHash,
    supervisorAckFileSha256: verified.ackInfo.fileSha256,
    commitRequestFileSha256: verified.reqInfo.fileSha256,
    provisionalCheckpointFileSha256: verified.provInfo.fileSha256,
    summaryFileSha256: verified.sumInfo.fileSha256,
    processTranscriptFileSha256: verified.transcriptInfo.fileSha256,
    verifiedPriorOutcome: verified.verifiedPriorOutcome,
    plannedRoleCoverage: verified.plannedRoleCoverage,
    timing: verified.timing,
    artifacts: verified.artifacts,
    physicalExecutionAuthorized: false,
    nativeLoadingAuthorized: false,
    gateChangesAuthorized: false,
    productionPromotionAuthorized: false,
    automaticRetry: false,
  };
  proposal.proposalHash = hash(extractContinuationProposalBody(proposal));
  // Owner-approval fields are strictly INACTIVE in every generated proposal.
  proposal.authorized = false;
  proposal.ownerApproved = false;
  proposal.approvedBy = null;
  proposal.approvedAt = null;
  proposal.approvalStatement = null;

  if (outputPath != null) {
    fs.writeFileSync(path.resolve(outputPath), JSON.stringify(canonical(proposal), null, 2) + '\n', 'utf8');
  }
  return freeze(proposal);
}

/**
 * Review-only verifier for final Slot 3 study completion.
 * A clean Slot 3 exit or supervisor ack alone NEVER marks the study complete; ALL 912 planned
 * roles must be retained with zero duplicates, zero unexpected roles, and zero aborted records.
 * Otherwise returns an INACTIVE INCOMPLETE_STUDY proposal.
 */
export function prepareFinalCompletionProposal({
  root = process.cwd(),
  packetPath,
  studyDir = null,
  outputPath = null,
  allowSyntheticEvidenceForTestOnly = false,
}) {
  const verified = verifyCompletedSlotEvidence({
    root,
    packetPath,
    studyDir,
    slotIndex: 3,
    allowSyntheticEvidenceForTestOnly,
  });
  const isComplete = verified.plannedRoleCoverage.allPlannedRolesRetained === true;

  const proposal = {
    format: 'RL_SV_FOLLOWUP_COMPLETION_PROPOSAL_R1',
    studyCompletionStatus: isComplete ? 'COMPLETE_ALL_912_PLANNED_ROLES_RETAINED' : 'INCOMPLETE_STUDY',
    studyCompletionVerified: isComplete,
    studyIncomplete: !isComplete,
    incompleteReason: isComplete ? null : verified.plannedRoleCoverage.incompleteReason,
    syntheticTestEvidenceOnly: verified.syntheticTestEvidenceOnly,
    executionMode: verified.executionMode,
    verifiedAt: new Date().toISOString(),
    packetSha256: verified.packetSha256,
    studyId: verified.packet.studyId,
    boundStudyDirRel: verified.packet.boundStudyDirRel,
    finalSlotIndex: 3,
    finalAttempt: {
      runId: verified.attemptInfo.attempt.runId,
      invocationId: verified.attemptInfo.attempt.invocationId,
      startedAt: verified.attemptInfo.attempt.startedAt,
      attemptFileSha256: verified.attemptInfo.fileSha256,
    },
    supervisorAckHash: verified.ackInfo.supervisorAck.supervisorAckHash,
    supervisorAckFileSha256: verified.ackInfo.fileSha256,
    commitRequestFileSha256: verified.reqInfo.fileSha256,
    provisionalCheckpointFileSha256: verified.provInfo.fileSha256,
    summaryFileSha256: verified.sumInfo.fileSha256,
    processTranscriptFileSha256: verified.transcriptInfo.fileSha256,
    verifiedFinalOutcome: verified.verifiedPriorOutcome,
    plannedRoleCoverage: verified.plannedRoleCoverage,
    timing: verified.timing,
    artifacts: verified.artifacts,
    physicalExecutionAuthorized: false,
    nativeLoadingAuthorized: false,
    gateChangesAuthorized: false,
    releaseAccepted: false,
    productionCalibrated: false,
  };
  proposal.proposalHash = hash(extractCompletionProposalBody(proposal));
  proposal.authorized = false;
  proposal.ownerApproved = false;
  proposal.approvedBy = null;
  proposal.approvedAt = null;
  proposal.approvalStatement = null;

  if (outputPath != null) {
    fs.writeFileSync(path.resolve(outputPath), JSON.stringify(canonical(proposal), null, 2) + '\n', 'utf8');
  }
  return freeze(proposal);
}

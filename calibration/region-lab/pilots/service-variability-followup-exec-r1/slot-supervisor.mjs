import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createBinding } from '../service-variability-r2/binding.mjs';
import {
  check,
  freeze,
  hash,
  loadAndVerifyDesign,
  verifyPreservation,
} from '../service-variability-followup-r1/contract.mjs';
import { createFsStudyStore } from './fs-store.mjs';
import {
  EXEC_VERSION,
  consumeSlotAttemptAtomic,
  verifyAuthorizationReceipt,
  verifyContinuationReceipt,
  verifyPacket,
} from './receipt-gate.mjs';
import {
  SUPERVISOR_ACK_ALLOWANCE_MS,
  createExecController,
  createMonotonicHrClock,
} from './exec-controller.mjs';
import {
  checkNodeOldSpaceLimit,
  executeWorkerSlotBody,
} from './offline-executor.mjs';

function resolveErrorCode(err) {
  const msg = typeof err?.message === 'string' ? err.message : 'SUPERVISOR_FAILED';
  return msg.slice(0, 120);
}

/**
 * Independent Completion Authority / Slot Supervisor.
 *
 * Completion boundary:
 *   - The worker (offline-executor.mjs) is strictly a provisional producer. It writes records,
 *     provisional/slot-<k>.checkpoint.json (eligibleForContinuation: false), slot-<k>-summary.json,
 *     and provisional/slot-<k>.commit-request.json (WORKER_COMPLETE_UNVERIFIED, eligibleForContinuation: false).
 *   - ONLY this supervisor writes checkpoints/slot-<k>.supervisor-ack.json (SUPERVISOR_VERIFIED_COMMIT,
 *     eligibleForContinuation: true, authority: INDEPENDENT_SLOT_SUPERVISOR) — strictly AFTER the
 *     worker returns/exits AND the supervisor independently re-verifies every on-disk provisional artifact,
 *     record hash, byte cap, and total elapsed wall time (including the worker's commit-request write).
 *   - Any worker-side failure or delay (including commit-request taking +5001 ms combined with failed.json
 *     throwing IO_ERROR or BYTE_CAP) prevents supervisor-ack.json from ever being written, so Slot k+1
 *     always fails closed without relying on a best-effort failure marker.
 */
export function runSupervisedOfflineSlot({
  root = process.cwd(),
  packetPath,
  receiptPath,
  continuationReceiptPath = null,
  studyDir = null,
  slotIndex,
  invocationId = randomUUID(),
  parentStartMs = null,
  clock = createMonotonicHrClock(),
  engineOverride = null,
  scenarioBuilderOverride = null,
  onAfterPreflightForTestOnly = null,
  onAfterFinalWriteForTestOnly = null,
  failFailureMarkerForTestOnly = null,
  allowSyntheticDryRunForTestOnly = false,
  execArgv = process.execArgv,
  maxRecordsForTestOnly = null,
}) {
  const isDryRun = allowSyntheticDryRunForTestOnly === true;
  if (isDryRun) {
    check(typeof engineOverride === 'function', 'SYNTHETIC_ENGINE_REQUIRED');
  } else {
    check(engineOverride == null, 'ENGINE_OVERRIDE_FORBIDDEN_IN_LIVE_MODE');
    check(scenarioBuilderOverride == null, 'BUILDER_OVERRIDE_FORBIDDEN_IN_LIVE_MODE');
    check(onAfterPreflightForTestOnly == null, 'TEST_HOOK_FORBIDDEN_IN_LIVE_MODE');
    check(onAfterFinalWriteForTestOnly == null, 'TEST_HOOK_FORBIDDEN_IN_LIVE_MODE');
    check(failFailureMarkerForTestOnly == null, 'TEST_HOOK_FORBIDDEN_IN_LIVE_MODE');
    check(maxRecordsForTestOnly == null, 'RECORD_CAP_FORBIDDEN_IN_LIVE_MODE');
  }

  // Capture child start on the shared monotonic clock BEFORE Preflight 1-6.
  const childStartMs = clock.nowMs();
  check(Number.isFinite(childStartMs) && childStartMs >= 0, 'CLOCK_INVALID');
  if (parentStartMs != null) {
    check(Number.isFinite(parentStartMs) && parentStartMs >= 0 && childStartMs >= parentStartMs - 1e-6, 'CLOCK_REGRESSION');
  }
  const invocationOriginMs = parentStartMs != null ? parentStartMs : childStartMs;

  // Preflight 1: Node old-space flag & invocation identity checks (BEFORE touching studyDir or consuming attempt).
  checkNodeOldSpaceLimit({ execArgv });
  check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'SLOT_LIMIT_EXCEEDED');
  check(typeof invocationId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(invocationId), 'INVOCATION_ID_INVALID');

  // Preflight 2: Packet, bound study directory & receipt gates.
  const { packet, packetSha256 } = verifyPacket(packetPath, root);
  const boundStudyDir = path.resolve(root, packet.boundStudyDirRel);
  let effectiveStudyDir;
  if (!isDryRun) {
    if (studyDir != null) {
      check(path.resolve(studyDir) === boundStudyDir, 'STUDY_DIR_RELOCATION_FORBIDDEN');
    }
    effectiveStudyDir = boundStudyDir;
  } else {
    effectiveStudyDir = studyDir != null ? path.resolve(studyDir) : boundStudyDir;
  }

  let receiptSha256 = null;
  if (!isDryRun) {
    const auth = verifyAuthorizationReceipt(receiptPath, packetSha256, slotIndex, {
      studyId: packet.studyId,
      boundStudyDirRel: packet.boundStudyDirRel,
    });
    receiptSha256 = auth.receiptSha256;
  }

  // Preflight 3: Design pin, 599+1 preservation, and pinned V2 binding.
  const design = loadAndVerifyDesign(root);
  const preservation = verifyPreservation(root);
  const binding = createBinding();
  binding.verify();

  // Preflight 4: Check attempt ledger does NOT already exist before creating/mutating studyDir.
  const attemptsDir = path.join(effectiveStudyDir, 'attempts');
  const attemptFile = path.join(attemptsDir, `attempt.slot-${slotIndex}.json`);
  check(!fs.existsSync(attemptFile), 'SLOT_ATTEMPT_ALREADY_CONSUMED:' + slotIndex);

  // Preflight 5: Initialize concrete filesystem store & acquire exclusive lock.
  const store = createFsStudyStore({
    studyDir: effectiveStudyDir,
    maxNewStudyBytes: design.artifactPolicy.maxNewStudyBytes,
    maxFullRecordBytes: design.offline.maxFullRecordBytes,
    allowCreate: true,
  });
  store.acquireLock({
    slotIndex,
    packetSha256,
    studyId: packet.studyId,
    invocationId,
    authority: 'INDEPENDENT_SLOT_SUPERVISOR',
    version: EXEC_VERSION,
  });

  try {
    // Preflight 6: Owner-approved continuation receipt + SUPERVISOR_VERIFIED_COMMIT check BEFORE consuming attempt.
    let priorContinuation = null;
    if (slotIndex > 1) {
      check(!store.hasFinalizationFailure(slotIndex - 1), 'PRIOR_SLOT_FINALIZATION_FAILED');
      const expectedContinuationName = `continuation.slot-${slotIndex - 1}-to-${slotIndex}.json`;
      const defaultContinuationPath = path.resolve(path.dirname(packetPath), expectedContinuationName);
      let effectiveContinuationPath;
      if (!isDryRun) {
        if (continuationReceiptPath != null) {
          check(path.resolve(continuationReceiptPath) === defaultContinuationPath, 'CONTINUATION_RECEIPT_RELOCATION_FORBIDDEN');
        }
        effectiveContinuationPath = defaultContinuationPath;
      } else {
        check(typeof continuationReceiptPath === 'string' && continuationReceiptPath.length > 0, 'CONTINUATION_RECEIPT_MISSING');
        effectiveContinuationPath = path.resolve(continuationReceiptPath);
        const realAuditDir = path.resolve(root, 'docs/audit/region-lab-calibration-followup-exec-r1');
        const relToAudit = path.relative(realAuditDir, effectiveContinuationPath);
        check(
          relToAudit.startsWith('..') || path.isAbsolute(relToAudit),
          'SYNTHETIC_RECEIPT_IN_AUDIT_DIR_FORBIDDEN'
        );
      }

      const attemptInfo = store.readAttemptFile(slotIndex - 1);
      check(attemptInfo != null, 'CONTINUATION_ATTEMPT_MISSING');
      const ackInfo = store.readSupervisorAck(slotIndex - 1);
      check(ackInfo != null, 'CONTINUATION_REQUIRES_SUPERVISOR_ACK');
      const reqInfo = store.readCommitRequest(slotIndex - 1);
      check(reqInfo != null, 'CONTINUATION_COMMIT_REQUEST_MISSING');
      const provInfo = store.readProvisionalCheckpointFile(slotIndex - 1);
      check(provInfo != null, 'CONTINUATION_PROVISIONAL_MISSING');
      const summaryInfo = store.readSummary(slotIndex - 1);
      check(summaryInfo != null, 'CONTINUATION_SUMMARY_MISSING');
      const transcriptInfo = store.readProcessTranscript(slotIndex - 1);
      check(transcriptInfo != null, 'CONTINUATION_PROCESS_TRANSCRIPT_MISSING');

      const { receipt: continuationReceipt } = verifyContinuationReceipt(effectiveContinuationPath, {
        slotIndex,
        packetSha256,
        studyId: packet.studyId,
        boundStudyDirRel: packet.boundStudyDirRel,
        attemptFileSha256: attemptInfo.fileSha256,
        attemptRunId: attemptInfo.attempt.runId,
        attemptInvocationId: attemptInfo.attempt.invocationId,
        supervisorAckHash: ackInfo.supervisorAck.supervisorAckHash,
        supervisorAckFileSha256: ackInfo.fileSha256,
        commitRequestFileSha256: reqInfo.fileSha256,
        provisionalCheckpointFileSha256: provInfo.fileSha256,
        summaryFileSha256: summaryInfo.fileSha256,
        processTranscriptFileSha256: transcriptInfo.fileSha256,
        ackAccountedInvocationElapsedMs: ackInfo.supervisorAck.accountedInvocationElapsedMs,
        ackAccountedCumulativeElapsedMs: ackInfo.supervisorAck.accountedCumulativeElapsedMs,
        persistedArtifactsHash: hash(ackInfo.supervisorAck.persistedArtifacts),
        allowSyntheticEvidenceForTestOnly: isDryRun,
      });

      priorContinuation = {
        continuationReceipt,
        supervisorAck: ackInfo.supervisorAck,
        ackFileBytes: ackInfo.byteLength,
        commitRequest: reqInfo.commitRequest,
        provisionalCheckpoint: provInfo.provisionalCheckpoint,
        summarySha256: summaryInfo.summarySha256,
      };
    } else {
      check(!store.hasFinalizationFailure(1), 'PRIOR_SLOT_FINALIZATION_FAILED');
      check(store.readSupervisorAck(1) == null, 'SUPERVISOR_ACK_ALREADY_EXISTS:1');
      check(store.readCommitRequest(1) == null, 'COMMIT_REQUEST_ALREADY_EXISTS:1');
      check(store.readProvisionalCheckpoint(1) == null, 'PROVISIONAL_CHECKPOINT_ALREADY_EXISTS:1');
    }

    // Preflight 7: Supervisor owns the monotonic clock origin (startup + preflight + work + finalization).
    if (isDryRun && typeof onAfterPreflightForTestOnly === 'function') {
      onAfterPreflightForTestOnly(slotIndex);
    }
    const preflightDoneMs = clock.nowMs();
    check(Number.isFinite(preflightDoneMs) && preflightDoneMs >= childStartMs - 1e-6, 'CLOCK_REGRESSION');

    const controller = createExecController({
      design,
      clock,
      store,
      slotIndex,
      priorContinuation,
      expectedStudyId: packet.studyId,
      expectedBoundStudyDirRel: packet.boundStudyDirRel,
      authorizedReceiptVerified: !isDryRun,
      packetSha256,
      invocationOriginMs,
      childStartMs,
      preflightDoneMs,
      allowSyntheticDryRunForTestOnly: isDryRun,
    });

    // Atomically consume single-slot attempt BEFORE worker executes.
    const startedAt = new Date().toISOString();
    const runId = `followup-exec-r1-slot-${slotIndex}`;
    const executionMode = isDryRun ? 'SYNTHETIC_DRY_RUN_TEST_ONLY' : 'AUTHORIZED_OFFLINE_SCREEN';
    const attempt = consumeSlotAttemptAtomic(store.attemptsDir, {
      slotIndex,
      packetSha256,
      receiptSha256,
      runId,
      startedAt,
      executionMode,
      invocationId,
    });

    // Everything from worker execution through supervisor ack is wrapped so failure preserves
    // prior records & consumed attempts and writes best-effort failure evidence only.
    try {
      // Phase A: Worker runs as a STRICTLY PROVISIONAL PRODUCER (never writes into checkpoints/).
      const workerResult = executeWorkerSlotBody({
        root,
        design,
        preservation,
        binding,
        packet,
        packetSha256,
        receiptSha256,
        store,
        controller,
        slotIndex,
        runId,
        executionMode,
        attemptPath: attempt.attemptPath,
        clock,
        engineOverride,
        scenarioBuilderOverride,
        onAfterFinalWriteForTestOnly,
        isDryRun,
        maxRecordsForTestOnly,
      });

      // Phase B: Supervisor independently re-reads and verifies every worker-authored artifact on disk.
      const provDisk = store.readProvisionalCheckpoint(slotIndex);
      check(provDisk != null, 'SUPERVISOR_MISSING_PROVISIONAL_CHECKPOINT');
      const sumDisk = store.readSummary(slotIndex);
      check(sumDisk != null, 'SUPERVISOR_MISSING_SUMMARY');
      const reqDisk = store.readCommitRequest(slotIndex);
      check(reqDisk != null, 'SUPERVISOR_MISSING_COMMIT_REQUEST');
      check(reqDisk.commitRequest.commitRequestHash === workerResult.commitRequestHash, 'SUPERVISOR_COMMIT_REQUEST_MISMATCH');
      check(provDisk.checkpointHash === workerResult.provisionalCheckpointHash, 'SUPERVISOR_PROVISIONAL_MISMATCH');
      check(sumDisk.summarySha256 === workerResult.summarySha256, 'SUPERVISOR_SUMMARY_MISMATCH');

      // Phase C: Supervisor validates TOTAL elapsed time AFTER worker returned & disk verification finished,
      // adding SUPERVISOR_ACK_ALLOWANCE_MS before issuing the ONLY continuation-eligible artifact.
      const ack = controller.buildSupervisorAck({
        commitRequest: reqDisk.commitRequest,
        provisionalCheckpoint: provDisk,
        summarySha256: sumDisk.summarySha256,
        studyId: packet.studyId,
        boundStudyDirRel: packet.boundStudyDirRel,
        packetSha256,
      });
      const ackWrite = store.writeSupervisorAckAtomic(slotIndex, ack);
      if (isDryRun && typeof onAfterFinalWriteForTestOnly === 'function') {
        onAfterFinalWriteForTestOnly('supervisor-ack', slotIndex);
      }
      const postAck = controller.verifyPostAckTiming(ack.elapsedAfterWorkerAndVerifyMs);

      return freeze({
        ...workerResult.summary,
        summarySha256: sumDisk.summarySha256,
        commitRequestHash: reqDisk.commitRequest.commitRequestHash,
        supervisorAckHash: ack.supervisorAckHash,
        supervisorAckPath: ackWrite.filePath,
        authority: ack.authority,
        elapsedBeforeCommitRequestMs: reqDisk.commitRequest.elapsedBeforeCommitRequestMs,
        elapsedAfterWorkerAndVerifyMs: ack.elapsedAfterWorkerAndVerifyMs,
        accountedInvocationElapsedMs: ack.accountedInvocationElapsedMs,
        accountedCumulativeElapsedMs: ack.accountedCumulativeElapsedMs,
        actualInvocationElapsedMs: postAck.actualInvocationElapsedMs,
        actualAckWriteMs: postAck.actualAckWriteMs,
        supervisorAckAllowanceMs: SUPERVISOR_ACK_ALLOWANCE_MS,
        phaseTiming: {
          parentStartMs: ack.parentStartMs,
          childStartMs: ack.childStartMs,
          preflightDoneMs: ack.preflightDoneMs,
          beforeAckClockMs: ack.beforeAckClockMs,
          startupElapsedMs: ack.startupElapsedMs,
          preflightElapsedMs: ack.preflightElapsedMs,
          workAndVerifyElapsedMs: ack.workAndVerifyElapsedMs,
          actualAckWriteMs: postAck.actualAckWriteMs,
        },
        totalBytesUsed: postAck.totalBytesUsed,
      });
    } catch (finalErr) {
      // Defense-in-depth failure marker ONLY — correctness for worker failures and pre-ack
      // validation failures does NOT depend on this marker succeeding.
      try {
        if (isDryRun && failFailureMarkerForTestOnly === 'BYTE_CAP') {
          throw new Error('ARTIFACT_BUDGET_EXHAUSTED');
        }
        if (isDryRun && failFailureMarkerForTestOnly === 'IO_ERROR') {
          throw new Error('EIO: simulated failure marker write error');
        }
        store.writeFinalizationFailureAtomic(slotIndex, {
          format: 'RL_SV_FOLLOWUP_FINALIZATION_FAILURE_R1',
          slotIndex,
          studyId: packet.studyId,
          boundStudyDirRel: packet.boundStudyDirRel,
          packetSha256,
          errorCode: resolveErrorCode(finalErr),
          failedAt: new Date().toISOString(),
          eligibleForContinuation: false,
          priorRecordsPreserved: true,
          attemptPreserved: true,
        });
      } catch {
        // Never mask primary error; supervisor-ack.json remains absent for all worker/pre-ack faults.
      }
      throw finalErr;
    }
  } finally {
    store.releaseLock();
  }
}

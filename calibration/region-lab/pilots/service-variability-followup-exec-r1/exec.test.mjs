import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { hash, loadAndVerifyDesign } from '../service-variability-followup-r1/contract.mjs';
import { createExecController } from './exec-controller.mjs';
import { createFsStudyStore, recordFileKey } from './fs-store.mjs';
import {
  consumeSlotAttemptAtomic,
  extractCompletionProposalBody,
  extractContinuationProposalBody,
  verifyAuthorizationReceipt,
  verifyContinuationReceipt,
  verifyFinalCompletionReceipt,
  verifyPacket,
} from './receipt-gate.mjs';
import { checkNodeOldSpaceLimit } from './offline-executor.mjs';
import { runSupervisedOfflineSlot as executeOfflineSlot } from './slot-supervisor.mjs';
import {
  getPlannedRoleSet,
  prepareContinuationProposal,
  prepareFinalCompletionProposal,
  runCapturedSlotProcess,
} from './continuation-verifier.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { canonical } from '../service-variability-followup-r1/contract.mjs';

function sha256Str(s) {
  return createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
}

function writeSyntheticStudyFixture({
  studyDir,
  roleKeys,
  failedCount = 5,
  extraUnexpectedRole = null,
  duplicateInBoth = null,
  abortedIds = [],
  stopReason = 'ALL_PLANNED_RECORDS_COMPLETE',
  deleteOneDiskFile = false,
}) {
  const vp = verifyPacket(PACKET_PATH, ROOT);
  const packet = vp.packet;
  const packetSha256 = vp.packetSha256;
  const store = createFsStudyStore({ studyDir, allowCreate: true });
  const persistedArtifacts = {};
  const completedIds = [];
  const failedIds = [];
  const indexRecords = {};
  let totalRecordBytes = 0;

  const writeRec = (rk, status) => {
    const rec = makeValidRecord(rk, { status });
    const key = recordFileKey(rk);
    const buf = Buffer.from(JSON.stringify(canonical(rec)), 'utf8');
    fs.writeFileSync(path.join(store.recordsDir, key), buf);
    totalRecordBytes += buf.length;
    persistedArtifacts[rk] = {
      recordId: rk,
      recordHash: rec.recordHash,
      byteLength: buf.length,
      metadataBytes: 0,
    };
    indexRecords[rk] = {
      key,
      recordHash: rec.recordHash,
      byteLength: buf.length,
      metadataBytes: 0,
    };
    if (status === 'SUCCESS') completedIds.push(rk);
    else failedIds.push(rk);
  };

  for (let i = 0; i < roleKeys.length; i++) {
    writeRec(roleKeys[i], i < failedCount ? 'ERROR' : 'SUCCESS');
  }
  if (extraUnexpectedRole) {
    writeRec(extraUnexpectedRole, 'SUCCESS');
  }
  if (duplicateInBoth) {
    failedIds.push(duplicateInBoth);
  }
  if (deleteOneDiskFile && roleKeys.length > 0) {
    fs.unlinkSync(path.join(store.recordsDir, recordFileKey(roleKeys[roleKeys.length - 1])));
  }

  fs.writeFileSync(path.join(studyDir, 'index.json'), JSON.stringify(canonical({ format: 'RL_SV_FOLLOWUP_FS_INDEX_R1', records: indexRecords })), 'utf8');

  const attempt = consumeSlotAttemptAtomic(store.attemptsDir, {
    slotIndex: 3,
    packetSha256,
    receiptSha256: null,
    runId: 'followup-exec-r1-slot-3',
    invocationId: randomUUID(),
    startedAt: new Date().toISOString(),
    executionMode: 'SYNTHETIC_DRY_RUN_TEST_ONLY',
  });
  const attemptFileInfo = store.readAttemptFile(3);

  const sortedCompleted = [...completedIds].sort();
  const sortedFailed = [...failedIds].sort();
  const sortedAborted = [...abortedIds].sort();

  const provBody = {
    format: 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1',
    eligibleForContinuation: false,
    slotIndex: 3,
    provisionalElapsedMs: 1000,
    totalBytesUsed: totalRecordBytes,
    completedIds: sortedCompleted,
    failedIds: sortedFailed,
    abortedIds: sortedAborted,
    persistedArtifacts,
    lastBatchId: 'batch-19',
    automaticRetry: false,
  };
  const prov = { ...provBody, checkpointHash: hash(provBody) };
  store.writeProvisionalCheckpointAtomic(3, prov);

  const summary = {
    format: 'RL_SV_FOLLOWUP_SLOT_SUMMARY_R1',
    slotIndex: 3,
    packetSha256,
    executionMode: 'SYNTHETIC_DRY_RUN_TEST_ONLY',
    processedThisSlot: roleKeys.length + (extraUnexpectedRole ? 1 : 0),
    cumulativeCompleted: sortedCompleted.length,
    cumulativeFailed: sortedFailed.length,
    cumulativeAborted: sortedAborted.length,
    stopReason,
    provisionalCheckpointHash: prov.checkpointHash,
  };
  const sumWrite = store.writeSummaryAtomic(3, summary);

  const reqBody = {
    format: 'RL_SV_FOLLOWUP_WORKER_COMMIT_REQUEST_R1',
    finalizationStatus: 'WORKER_COMPLETE_UNVERIFIED',
    eligibleForContinuation: false,
    studyId: packet.studyId,
    boundStudyDirRel: packet.boundStudyDirRel,
    packetSha256,
    slotIndex: 3,
    provisionalCheckpointHash: prov.checkpointHash,
    summarySha256: sumWrite.summarySha256,
    elapsedBeforeCommitRequestMs: 1100,
    totalBytesBeforeRequest: store.getTotalBytes(),
    completedIds: sortedCompleted,
    failedIds: sortedFailed,
    abortedIds: sortedAborted,
    persistedArtifacts,
    automaticRetry: false,
  };
  const req = { ...reqBody, commitRequestHash: hash(reqBody) };
  store.writeCommitRequestAtomic(3, req);

  const ackBody = {
    format: 'RL_SV_FOLLOWUP_SUPERVISOR_ACK_R1',
    authority: 'INDEPENDENT_SLOT_SUPERVISOR',
    finalizationStatus: 'SUPERVISOR_VERIFIED_COMMIT',
    eligibleForContinuation: true,
    studyId: packet.studyId,
    boundStudyDirRel: packet.boundStudyDirRel,
    packetSha256,
    slotIndex: 3,
    commitRequestHash: req.commitRequestHash,
    provisionalCheckpointHash: prov.checkpointHash,
    summarySha256: sumWrite.summarySha256,
    parentStartMs: 0,
    childStartMs: 100,
    preflightDoneMs: 300,
    beforeAckClockMs: 1200,
    startupElapsedMs: 100,
    preflightElapsedMs: 200,
    workAndVerifyElapsedMs: 900,
    elapsedBeforeCommitRequestMs: 1100,
    elapsedAfterWorkerAndVerifyMs: 1200,
    supervisorAckAllowanceMs: 5000,
    accountedInvocationElapsedMs: 6200,
    accountedCumulativeElapsedMs: 6200,
    totalBytesBeforeAck: store.getTotalBytes(),
    completedIds: sortedCompleted,
    failedIds: sortedFailed,
    abortedIds: sortedAborted,
    persistedArtifacts,
    automaticRetry: false,
  };
  const ack = { ...ackBody, supervisorAckHash: hash(ackBody) };
  store.writeSupervisorAckAtomic(3, ack);

  const stdoutStr = JSON.stringify({
    ...summary,
    summarySha256: sumWrite.summarySha256,
    commitRequestHash: req.commitRequestHash,
    supervisorAckHash: ack.supervisorAckHash,
  });
  const txBody = {
    format: 'RL_SV_FOLLOWUP_PROCESS_TRANSCRIPT_R1',
    transcriptKind: 'CONSUMED_ATTEMPT',
    attemptConsumedByThisInvocation: true,
    invocationId: attempt.invocationId,
    attemptFileSha256: attemptFileInfo.fileSha256,
    captureAuthority: 'CONTROLLED_PARENT_PROCESS_DOUBLE_TEST_ONLY',
    packetSha256,
    studyId: packet.studyId,
    boundStudyDirRel: packet.boundStudyDirRel,
    slotIndex: 3,
    command: process.execPath,
    args: [],
    processExited: true,
    exitCode: 0,
    signal: null,
    spawnError: null,
    stdout: stdoutStr,
    stderr: '',
    stdoutBytes: Buffer.byteLength(stdoutStr, 'utf8'),
    stderrBytes: 0,
    stdoutSha256: sha256Str(stdoutStr),
    stderrSha256: sha256Str(''),
    parentStartMs: 0,
    parentEndMs: 1500,
    parentWallElapsedMs: 1500,
    capturedAt: new Date().toISOString(),
  };
  store.writeProcessTranscriptAtomic(3, { ...txBody, transcriptHash: hash(txBody) });
  return { store, packet, packetSha256, attempt, ack };
}

const ROOT = process.cwd();
const EXEC_AUDIT_DIR = path.resolve(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1');
const PACKET_PATH = path.join(EXEC_AUDIT_DIR, 'packet.json');
const RECEIPT_PATH = path.join(EXEC_AUDIT_DIR, 'approval.followup-offline.json');
const CLI_PATH = path.join(EXEC_AUDIT_DIR, 'run-offline-screen.mjs');
const VERIFY_CLI_PATH = path.join(EXEC_AUDIT_DIR, 'verify-slot-outcome.mjs');

const OK_ENGINE = () => ({
  summary: {
    offeredRequests: 100, successfulRequests: 100, failedRequests: 0, unresolvedRequests: 0,
    errorRateRatio: 0, latency: { p50Ms: 25, p95Ms: 40 },
  },
});

function makeValidRecord(roleKey, extra = {}) {
  const body = {
    format: 'RL_SV_FOLLOWUP_RECORD_R1',
    roleKey,
    status: 'SUCCESS',
    payload: 'ok',
    ...extra,
  };
  return { ...body, recordHash: hash(body) };
}

function makeTempDir(prefix = 'sf-exec-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function approveProposalInTempDirForTestOnly(proposal, dir, filename = null) {
  const resolvedDir = path.resolve(dir);
  const tmpBase = path.resolve(os.tmpdir());
  assert.ok(resolvedDir.toLowerCase().startsWith(tmpBase.toLowerCase()), 'TEST_RECEIPT_MUST_BE_IN_TMPDIR');
  const name = filename ?? (
    proposal.format === 'RL_SV_FOLLOWUP_COMPLETION_PROPOSAL_R1'
      ? 'completion.approved.test.json'
      : `continuation.slot-${proposal.previousSlotIndex}-to-${proposal.nextSlotIndex}.approved.test.json`
  );
  const outPath = path.join(resolvedDir, name);
  const approved = {
    ...proposal,
    authorized: true,
    ownerApproved: true,
    approvedBy: 'owner-synthetic-test-fixture',
    approvedAt: new Date().toISOString(),
    approvalStatement: 'SYNTHETIC TEST-ONLY OWNER APPROVAL INSIDE TMPDIR',
  };
  fs.writeFileSync(outPath, JSON.stringify(approved, null, 2) + '\n', 'utf8');
  return outPath;
}

function runCapturedDryRunSlot({
  studyDir,
  slotIndex,
  continuationReceiptPath = null,
  clock = { nowMs: () => 0 },
  parentClock = null,
  engineOverride = OK_ENGINE,
  scenarioBuilderOverride = null,
  beforeChildForTestOnly = null,
  onAfterPreflightForTestOnly = null,
  onAfterFinalWriteForTestOnly = null,
  failFailureMarkerForTestOnly = null,
  maxRecordsForTestOnly = 1,
  mutateProcForTestOnly = null,
}) {
  const effectiveParentClock = parentClock ?? { nowMs: () => clock.nowMs() };
  let thrownError = null;
  let returnedSummary = null;
  const captured = runCapturedSlotProcess({
    root: ROOT,
    packetPath: PACKET_PATH,
    receiptPath: RECEIPT_PATH,
    continuationReceiptPath,
    studyDir,
    slotIndex,
    clock: effectiveParentClock,
    allowSyntheticDryRunForTestOnly: true,
    spawnFn: ({ invocationId, parentStartMs }) => {
      if (typeof beforeChildForTestOnly === 'function') {
        beforeChildForTestOnly(slotIndex);
      }
      let proc;
      try {
        returnedSummary = executeOfflineSlot({
          root: ROOT,
          packetPath: PACKET_PATH,
          receiptPath: RECEIPT_PATH,
          continuationReceiptPath,
          studyDir,
          slotIndex,
          invocationId,
          parentStartMs: parentClock == null ? parentStartMs : null,
          clock,
          engineOverride,
          scenarioBuilderOverride,
          onAfterPreflightForTestOnly,
          onAfterFinalWriteForTestOnly,
          failFailureMarkerForTestOnly,
          allowSyntheticDryRunForTestOnly: true,
          execArgv: ['--max-old-space-size=256'],
          maxRecordsForTestOnly,
        });
        proc = {
          status: 0,
          signal: null,
          stdout: JSON.stringify(returnedSummary, null, 2) + '\n',
          stderr: '',
        };
      } catch (err) {
        thrownError = err;
        proc = {
          status: 1,
          signal: null,
          stdout: '',
          stderr: String(err?.message ?? err),
        };
      }
      return typeof mutateProcForTestOnly === 'function' ? mutateProcForTestOnly(proc, returnedSummary) : proc;
    },
  });
  return { captured, summary: returnedSummary, error: thrownError };
}

test('1. fs-store: atomic writes, exact byte accounting, immutability, tamper detection, lockfile, caps', () => {
  const dir = makeTempDir();
  try {
    const store = createFsStudyStore({ studyDir: dir, maxNewStudyBytes: 2048, maxFullRecordBytes: 1024 });
    assert.equal(store.getTotalBytes(), 0);

    assert.equal(store.acquireLock({ slotIndex: 1 }), true);
    const store2 = createFsStudyStore({ studyDir: dir, allowCreate: false });
    assert.throws(() => store2.acquireLock({ slotIndex: 2 }), /CONCURRENT_INVOCATION_LOCKED/);
    assert.equal(store.releaseLock(), true);
    assert.equal(store2.acquireLock({ slotIndex: 2 }), true);
    assert.equal(store2.releaseLock(), true);

    const rec1 = makeValidRecord('C|0.20|M|314159|FROZEN_R2_POINT_FIT');
    const w1 = store.writeRecordAtomic(rec1.roleKey, rec1, { note: 'meta1' });
    assert.ok(w1.byteLength > 0);
    assert.ok(w1.metadataBytes > 0);
    assert.equal(store.getPersistedArtifact(rec1.roleKey).recordHash, rec1.recordHash);
    assert.ok(store.getTotalBytes() >= w1.byteLength + w1.metadataBytes);

    assert.throws(() => store.writeRecordAtomic(rec1.roleKey, rec1), /RECORD_ALREADY_PERSISTED/);

    const bigRec = makeValidRecord('BIG|1', { payload: 'x'.repeat(1200) });
    assert.throws(() => store.writeRecordAtomic(bigRec.roleKey, bigRec), /RECORD_BYTES_EXCEEDED/);

    const fillRec = makeValidRecord('FILL|1', { payload: 'y'.repeat(850) });
    assert.ok(Buffer.byteLength(JSON.stringify(fillRec)) <= 1024);
    store.writeRecordAtomic(fillRec.roleKey, fillRec);
    const overRec = makeValidRecord('OVER|1', { payload: 'z'.repeat(850) });
    assert.throws(() => store.writeRecordAtomic(overRec.roleKey, overRec), /ARTIFACT_BUDGET_EXHAUSTED/);

    const okInt = store.verifyStudyIntegrity();
    assert.equal(okInt.verified, true);
    assert.equal(okInt.verifiedRecords, 2);

    const recPath = path.join(store.recordsDir, recordFileKey(rec1.roleKey));
    const tampered = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    tampered.payload = 'CORRUPTED';
    fs.writeFileSync(recPath, JSON.stringify(tampered), 'utf8');
    assert.equal(store.getPersistedArtifact(rec1.roleKey), null);
    assert.throws(() => store.verifyStudyIntegrity(), /CORRUPT_RECORD/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('2. fs-store: provisional checkpoint & sealed finalization immutability + traversal rejection', () => {
  const dir = makeTempDir();
  try {
    assert.throws(() => createFsStudyStore({ studyDir: 'relative/path' }), /STUDY_DIR_MUST_BE_ABSOLUTE/);
    assert.throws(() => createFsStudyStore({ studyDir: `${dir}${path.sep}..${path.sep}escape` }), /STUDY_DIR_TRAVERSAL_FORBIDDEN/);

    const store = createFsStudyStore({ studyDir: dir });
    const cpBody = {
      format: 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1',
      eligibleForContinuation: false,
      slotIndex: 1,
      completedIds: [],
    };
    const cp = { ...cpBody, checkpointHash: hash(cpBody) };
    store.writeProvisionalCheckpointAtomic(1, cp);
    assert.equal(store.readProvisionalCheckpoint(1).checkpointHash, cp.checkpointHash);
    assert.throws(() => store.writeProvisionalCheckpointAtomic(1, cp), /PROVISIONAL_CHECKPOINT_ALREADY_EXISTS/);
    assert.equal(store.readProvisionalCheckpoint(2), null);
    assert.equal(store.readCommitRequest(1), null);
    assert.equal(store.readSupervisorAck(1), null);
    assert.equal(store.readProcessTranscript(1), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('3. receipt-gate: packet pin PASS (21 pins), inactive receipt & continuation templates fail closed, atomic single-slot attempt', () => {
  const vp = verifyPacket(PACKET_PATH, ROOT);
  assert.equal(vp.pinnedFilesVerified, 21);
  assert.equal(vp.packet.physicalExecutionAuthorized, false);
  assert.equal(vp.packet.productionCalibrated, false);
  assert.equal(vp.packet.continuationPolicy.requiresOwnerApprovedContinuationReceipt, true);

  // Real main approval receipt MUST fail closed (inactive).
  assert.throws(() => verifyAuthorizationReceipt(RECEIPT_PATH, vp.packetSha256, 1), /RECEIPT_NOT_AUTHORIZED/);

  // Real continuation templates MUST remain inactive templateOnly files.
  for (const name of ['continuation.slot-1-to-2.json', 'continuation.slot-2-to-3.json']) {
    const tpl = JSON.parse(fs.readFileSync(path.join(EXEC_AUDIT_DIR, name), 'utf8'));
    assert.equal(tpl.templateOnly, true);
    assert.equal(tpl.authorized, false);
    assert.equal(tpl.ownerApproved, false);
    assert.equal(tpl.proposalVerified, false);
    assert.equal(tpl.packetSha256, vp.packetSha256);
  }

  const dir = makeTempDir();
  try {
    const baseReceipt = {
      format: 'RL_SV_FOLLOWUP_EXEC_APPROVAL_R1',
      packetSha256: vp.packetSha256,
      studyId: vp.packet.studyId,
      boundStudyDirRel: vp.packet.boundStudyDirRel,
      authorized: true,
      newOfflinePredictionsAuthorized: true,
      authorizedSlots: [1],
      attemptsAuthorized: 1,
      physicalExecutionAuthorized: false,
      nativeLoadingAuthorized: false,
      gateChangesAuthorized: false,
      productionPromotionAuthorized: false,
    };
    const rPath = path.join(dir, 'active.json');
    fs.writeFileSync(rPath, JSON.stringify(baseReceipt), 'utf8');
    const auth = verifyAuthorizationReceipt(rPath, vp.packetSha256, 1, {
      studyId: vp.packet.studyId,
      boundStudyDirRel: vp.packet.boundStudyDirRel,
    });
    assert.match(auth.receiptSha256, /^[a-f0-9]{64}$/);

    assert.throws(() => verifyAuthorizationReceipt(rPath, '0'.repeat(64), 1), /RECEIPT_PACKET_MISMATCH/);
    assert.throws(() => verifyAuthorizationReceipt(rPath, vp.packetSha256, 2), /SLOT_NOT_AUTHORIZED/);
    const physPath = path.join(dir, 'phys.json');
    fs.writeFileSync(physPath, JSON.stringify({ ...baseReceipt, physicalExecutionAuthorized: true }), 'utf8');
    assert.throws(() => verifyAuthorizationReceipt(physPath, vp.packetSha256, 1), /PHYSICAL_NOT_ALLOWED/);

    const aDir = path.join(dir, 'attempts');
    const a1 = consumeSlotAttemptAtomic(aDir, {
      slotIndex: 1,
      packetSha256: vp.packetSha256,
      receiptSha256: auth.receiptSha256,
      runId: 'test-run',
      invocationId: randomUUID(),
      startedAt: new Date().toISOString(),
    });
    assert.equal(a1.attemptConsumed, true);
    assert.throws(() => consumeSlotAttemptAtomic(aDir, {
      slotIndex: 1,
      packetSha256: vp.packetSha256,
      receiptSha256: auth.receiptSha256,
      runId: 'test-run-2',
      invocationId: randomUUID(),
      startedAt: new Date().toISOString(),
    }), /SLOT_ATTEMPT_ALREADY_CONSUMED:1/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('4. CLI & old-space enforcement: fails closed before creating study dir or consuming attempt', () => {
  assert.throws(() => checkNodeOldSpaceLimit({ execArgv: [] }), /NODE_OLD_SPACE_NOT_256/);
  assert.throws(() => checkNodeOldSpaceLimit({ execArgv: ['--max-old-space-size=512'] }), /NODE_OLD_SPACE_NOT_256/);
  assert.equal(checkNodeOldSpaceLimit({ execArgv: ['--max-old-space-size=256'] }), true);

  const boundRunsDir = path.resolve(EXEC_AUDIT_DIR, 'runs/screen-r1');
  assert.equal(fs.existsSync(boundRunsDir), false);
  let failed = false;
  let errText = '';
  try {
    execFileSync(process.execPath, ['--max-old-space-size=256', CLI_PATH, '--slot', '1'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    failed = true;
    errText = String(err.stdout ?? '') + String(err.stderr ?? '');
  }
  assert.equal(failed, true);
  assert.match(errText, /RECEIPT_NOT_AUTHORIZED/);
  assert.equal(fs.existsSync(boundRunsDir), false);

  let errNoFlag = '';
  try {
    execFileSync(process.execPath, [CLI_PATH, '--slot', '1'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    errNoFlag = String(err.stdout ?? '') + String(err.stderr ?? '');
  }
  assert.match(errNoFlag, /NODE_OLD_SPACE_NOT_256/);
  assert.equal(fs.existsSync(boundRunsDir), false);
});

test('5. offline-executor end-to-end with verified proposal & owner-approved continuation receipt: slot 1 reserve stop + slot 2 resume/skip', () => {
  const studyDir = makeTempDir('sf-exec-e2e-');
  const receiptDir = makeTempDir('sf-exec-rcpt-');
  try {
    let now = 0;
    let callCount = 0;
    const seenRoleKeys = [];
    const r1 = runCapturedDryRunSlot({
      studyDir,
      slotIndex: 1,
      clock: { nowMs: () => now },
      engineOverride: (_input, _scenario, roleKey) => {
        callCount++;
        seenRoleKeys.push(roleKey);
        if (callCount === 2) throw new Error('SIMULATED_ENGINE_FAILURE');
        now += 40_000;
        return {
          summary: {
            offeredRequests: 1000, successfulRequests: 1000, failedRequests: 0, unresolvedRequests: 0,
            errorRateRatio: 0, latency: { p50Ms: 25, p95Ms: 40 },
          },
        };
      },
      maxRecordsForTestOnly: 10,
    });
    assert.equal(r1.error, null);
    const s1 = r1.summary;
    assert.equal(s1.executionMode, 'SYNTHETIC_DRY_RUN_TEST_ONLY');
    assert.equal(s1.processedThisSlot, 7);
    assert.equal(s1.cumulativeCompleted, 6);
    assert.equal(s1.cumulativeFailed, 1);
    assert.equal(s1.cumulativeAborted, 0);
    assert.equal(s1.stopReason, 'INSUFFICIENT_TIME_RESERVE');
    assert.equal(s1.productionCalibrated, false);
    assert.equal(s1.physicalExecuted, false);

    // Re-running slot 1 MUST fail closed (attempt already consumed).
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, studyDir, slotIndex: 1,
      clock: { nowMs: () => now }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /SLOT_ATTEMPT_ALREADY_CONSUMED:1/);

    // Verifier produces strictly INACTIVE proposal for Slot 1 -> Slot 2.
    const prop12 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true });
    assert.equal(prop12.authorized, false);
    assert.equal(prop12.ownerApproved, false);
    assert.equal(prop12.proposalVerified, true);
    assert.equal(prop12.syntheticTestEvidenceOnly, true);
    const approved12Path = approveProposalInTempDirForTestOnly(prop12, receiptDir);

    const slot1Keys = [...seenRoleKeys];
    let now2 = 0;
    const r2 = runCapturedDryRunSlot({
      studyDir,
      slotIndex: 2,
      continuationReceiptPath: approved12Path,
      clock: { nowMs: () => now2 },
      engineOverride: (_input, _scenario, roleKey) => {
        callCount++;
        seenRoleKeys.push(roleKey);
        now2 += 1000;
        return {
          summary: {
            offeredRequests: 1000, successfulRequests: 1000, failedRequests: 0, unresolvedRequests: 0,
            errorRateRatio: 0, latency: { p50Ms: 25, p95Ms: 40 },
          },
        };
      },
      maxRecordsForTestOnly: 2,
    });
    assert.equal(r2.error, null);
    const s2 = r2.summary;
    assert.equal(s2.skippedAlreadyProcessed, 7);
    assert.equal(s2.processedThisSlot, 2);
    assert.equal(s2.cumulativeCompleted, 8);
    assert.equal(s2.cumulativeFailed, 1);
    assert.equal(s2.stopReason, 'TEST_RECORD_LIMIT_REACHED');
    assert.ok(s2.totalBytesUsed > s1.totalBytesUsed);
    const slot2Keys = seenRoleKeys.slice(7);
    assert.equal(slot2Keys.length, 2);
    for (const k of slot2Keys) assert.equal(slot1Keys.includes(k), false);

    const store = createFsStudyStore({ studyDir, allowCreate: false });
    const integrity = store.verifyStudyIntegrity();
    assert.equal(integrity.verified, true);
    assert.equal(integrity.verifiedRecords, 9);
    assert.equal(integrity.verifiedProvisionalCheckpoints, 2);
    assert.equal(integrity.verifiedCommitRequests, 2);
    assert.equal(integrity.verifiedSupervisorAcks, 2);
    assert.equal(integrity.verifiedProcessTranscripts, 2);
    assert.equal(integrity.verifiedFinalizationFailures, 0);
    assert.equal(integrity.attemptFiles, 2);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
    fs.rmSync(receiptDir, { recursive: true, force: true });
  }
});

test('6. Gap 1: studyDir relocation & studyId binding rejected across CLI, executor, and receipt gate', () => {
  const vp = verifyPacket(PACKET_PATH, ROOT);
  assert.equal(vp.packet.studyId, 'screen-r1');
  assert.equal(vp.packet.boundStudyDirRel, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1');

  for (const args of [['--slot', '1', '--study-dir', 'C:/tmp/alt'], ['--slot', '1', '--study-dir=C:/tmp/alt']]) {
    let errText = '';
    try {
      execFileSync(process.execPath, ['--max-old-space-size=256', CLI_PATH, ...args], {
        cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      errText = String(err.stdout ?? '') + String(err.stderr ?? '');
    }
    assert.match(errText, /STUDY_DIR_OVERRIDE_FORBIDDEN/);
  }

  assert.throws(() => executeOfflineSlot({
    root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH,
    studyDir: path.join(os.tmpdir(), 'relocated-study'), slotIndex: 1,
    allowSyntheticDryRunForTestOnly: false, execArgv: ['--max-old-space-size=256'],
  }), /STUDY_DIR_RELOCATION_FORBIDDEN/);

  const dir = makeTempDir('sf-receipt-bind-');
  try {
    const active = {
      format: 'RL_SV_FOLLOWUP_EXEC_APPROVAL_R1',
      packetSha256: vp.packetSha256,
      studyId: vp.packet.studyId,
      boundStudyDirRel: vp.packet.boundStudyDirRel,
      authorized: true,
      newOfflinePredictionsAuthorized: true,
      authorizedSlots: [1],
      attemptsAuthorized: 1,
      physicalExecutionAuthorized: false,
      nativeLoadingAuthorized: false,
      gateChangesAuthorized: false,
      productionPromotionAuthorized: false,
    };
    const rBadId = path.join(dir, 'bad-id.json');
    fs.writeFileSync(rBadId, JSON.stringify({ ...active, studyId: 'other-study' }), 'utf8');
    assert.throws(() => verifyAuthorizationReceipt(rBadId, vp.packetSha256, 1, {
      studyId: vp.packet.studyId, boundStudyDirRel: vp.packet.boundStudyDirRel,
    }), /RECEIPT_STUDY_ID_MISMATCH/);

    const rBadDir = path.join(dir, 'bad-dir.json');
    fs.writeFileSync(rBadDir, JSON.stringify({ ...active, boundStudyDirRel: 'docs/audit/other/runs/screen-r1' }), 'utf8');
    assert.throws(() => verifyAuthorizationReceipt(rBadDir, vp.packetSha256, 1, {
      studyId: vp.packet.studyId, boundStudyDirRel: vp.packet.boundStudyDirRel,
    }), /RECEIPT_STUDY_DIR_MISMATCH/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('7. Gap 2: admitted construction/profile/adaptation failure retained durably without retry', () => {
  const studyDir = makeTempDir('sf-exec-builderr-');
  const receiptDir = makeTempDir('sf-exec-rcpt7-');
  try {
    let now = 0;
    let buildCalls = 0;
    const seen = [];
    const r1 = runCapturedDryRunSlot({
      studyDir,
      slotIndex: 1,
      clock: { nowMs: () => now },
      scenarioBuilderOverride: (_args, roleKey) => {
        buildCalls++;
        seen.push(roleKey);
        if (buildCalls === 1) throw new Error('PROFILE_VALIDATION_FAILED');
        throw new Error('ADAPTATION_FAILED_SYNTH');
      },
      engineOverride: () => { throw new Error('ENGINE_SHOULD_NOT_BE_REACHED'); },
      maxRecordsForTestOnly: 2,
    });
    assert.equal(r1.error, null);
    assert.equal(r1.summary.processedThisSlot, 2);
    assert.equal(r1.summary.cumulativeCompleted, 0);
    assert.equal(r1.summary.cumulativeFailed, 2);
    assert.equal(r1.summary.cumulativeAborted, 0);

    const store = createFsStudyStore({ studyDir, allowCreate: false });
    const integrity = store.verifyStudyIntegrity();
    assert.equal(integrity.verified, true);
    assert.equal(integrity.verifiedRecords, 2);

    const rec0 = JSON.parse(fs.readFileSync(path.join(store.recordsDir, recordFileKey(seen[0])), 'utf8'));
    assert.equal(rec0.format, 'RL_SV_FOLLOWUP_CONSTRUCTION_ERROR_R1');
    assert.equal(rec0.status, 'ERROR');
    assert.equal(rec0.failureStage, 'SCENARIO_OR_ADAPTATION');
    assert.equal(rec0.errorCode, 'PROFILE_VALIDATION_FAILED');
    assert.equal(rec0.productionCalibrated, false);
    assert.equal(rec0.physicalExecuted, false);

    const prop12 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true });
    const approved12Path = approveProposalInTempDirForTestOnly(prop12, receiptDir);

    const s2 = executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH,
      continuationReceiptPath: approved12Path, studyDir, slotIndex: 2,
      clock: { nowMs: () => { now += 100; return now; } },
      engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    });
    assert.equal(s2.skippedAlreadyProcessed, 2);
    assert.equal(s2.processedThisSlot, 1);
    assert.equal(s2.cumulativeCompleted, 1);
    assert.equal(s2.cumulativeFailed, 2);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
    fs.rmSync(receiptDir, { recursive: true, force: true });
  }
});

test('8. Gap 3: slow checkpoint and summary persistence included in elapsed-time wall limits', () => {
  const studyDir1 = makeTempDir('sf-exec-slowcp-');
  const studyDir2 = makeTempDir('sf-exec-slowsum-');
  try {
    let now1 = 0;
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, studyDir: studyDir1, slotIndex: 1,
      clock: { nowMs: () => now1 }, engineOverride: OK_ENGINE,
      onAfterFinalWriteForTestOnly: stage => { if (stage === 'checkpoint') now1 = 300_001; },
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /INVOCATION_WALL_BUDGET_EXCEEDED/);

    let now2 = 0;
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, studyDir: studyDir2, slotIndex: 1,
      clock: { nowMs: () => now2 }, engineOverride: OK_ENGINE,
      onAfterFinalWriteForTestOnly: stage => { if (stage === 'summary') now2 = 300_001; },
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /INVOCATION_WALL_BUDGET_EXCEEDED/);
  } finally {
    fs.rmSync(studyDir1, { recursive: true, force: true });
    fs.rmSync(studyDir2, { recursive: true, force: true });
  }
});

test('9. Gap 4: redirected ancestor junction/symlink rejected before directory creation (fsOps spy)', () => {
  const base = makeTempDir('sf-junction-test-');
  const realTarget = path.join(base, 'real-target');
  const junctionParent = path.join(base, 'junction-parent');
  const symParent = path.join(base, 'sym-parent');
  try {
    fs.mkdirSync(realTarget, { recursive: true });
    fs.mkdirSync(junctionParent, { recursive: true });
    fs.mkdirSync(symParent, { recursive: true });

    let mkdirCalledA = false;
    const junctionFsOps = {
      existsSync: p => fs.existsSync(p),
      lstatSync: p => fs.lstatSync(p),
      mkdirSync: (p, opts) => { mkdirCalledA = true; return fs.mkdirSync(p, opts); },
      realpathSync: {
        native: p => path.normalize(p) === path.normalize(junctionParent) ? realTarget : fs.realpathSync.native(p),
      },
    };
    assert.throws(
      () => createFsStudyStore({ studyDir: path.join(junctionParent, 'nested-study'), allowCreate: true, fsOps: junctionFsOps }),
      /REPARSE_OR_SYMLINK_FORBIDDEN/
    );
    assert.equal(mkdirCalledA, false);
    assert.equal(fs.existsSync(path.join(realTarget, 'nested-study')), false);

    let mkdirCalledB = false;
    const symlinkFsOps = {
      existsSync: p => fs.existsSync(p),
      lstatSync: p => {
        if (path.normalize(p) === path.normalize(symParent)) {
          return { isSymbolicLink: () => true, isDirectory: () => true };
        }
        return fs.lstatSync(p);
      },
      mkdirSync: (p, opts) => { mkdirCalledB = true; return fs.mkdirSync(p, opts); },
      realpathSync: { native: p => fs.realpathSync.native(p) },
    };
    assert.throws(
      () => createFsStudyStore({ studyDir: path.join(symParent, 'nested-study'), allowCreate: true, fsOps: symlinkFsOps }),
      /REPARSE_OR_SYMLINK_FORBIDDEN/
    );
    assert.equal(mkdirCalledB, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('10. Conservative cumulative timing across Slots 1 -> 2 -> 3 via verified proposals & owner-approved receipts', () => {
  const studyDir = makeTempDir('sf-exec-persist-time-');
  const receiptDir = makeTempDir('sf-exec-rcpt10-');
  try {
    let now1 = 0;
    const r1 = runCapturedDryRunSlot({
      studyDir,
      slotIndex: 1,
      clock: { nowMs: () => now1 },
      engineOverride: () => { now1 += 100_000; return OK_ENGINE(); },
      onAfterFinalWriteForTestOnly: stage => {
        if (stage === 'checkpoint') now1 += 20_000;
        if (stage === 'summary') now1 += 15_000;
        if (stage === 'commit-request') now1 += 10_000;
        if (stage === 'supervisor-ack') now1 += 2_000;
      },
      maxRecordsForTestOnly: 1,
    });
    assert.equal(r1.error, null);
    const s1 = r1.summary;
    assert.equal(s1.authority, 'INDEPENDENT_SLOT_SUPERVISOR');
    assert.equal(s1.finalizationTiming.provisionalElapsedMs, 100_000);
    assert.equal(s1.elapsedBeforeCommitRequestMs, 135_000);
    assert.equal(s1.elapsedAfterWorkerAndVerifyMs, 145_000);
    assert.equal(s1.accountedInvocationElapsedMs, 150_000);
    assert.equal(s1.actualAckWriteMs, 2_000);

    const prop12 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true });
    assert.equal(prop12.timing.verifiedInvocationElapsedMs, 150_000);
    assert.equal(prop12.timing.verifiedCumulativeElapsedMs, 150_000);
    const approved12 = approveProposalInTempDirForTestOnly(prop12, receiptDir);

    let now2 = 0;
    const r2 = runCapturedDryRunSlot({
      studyDir,
      slotIndex: 2,
      continuationReceiptPath: approved12,
      clock: { nowMs: () => now2 },
      engineOverride: () => { now2 += 40_000; return OK_ENGINE(); },
      onAfterFinalWriteForTestOnly: stage => {
        if (stage === 'checkpoint') now2 += 120_000;
        if (stage === 'summary') now2 += 130_000; // 290s + 5s = 295s <= 300s
      },
      maxRecordsForTestOnly: 1,
    });
    assert.equal(r2.error, null);
    assert.equal(r2.summary.priorElapsedMs, 150_000);
    assert.equal(r2.summary.accountedInvocationElapsedMs, 295_000);
    assert.equal(r2.summary.accountedCumulativeElapsedMs, 445_000);

    const prop23 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir, previousSlotIndex: 2, allowSyntheticEvidenceForTestOnly: true });
    assert.equal(prop23.timing.verifiedCumulativeElapsedMs, 445_000);
    const approved23 = approveProposalInTempDirForTestOnly(prop23, receiptDir);

    let now3 = 0;
    const r3 = runCapturedDryRunSlot({
      studyDir,
      slotIndex: 3,
      continuationReceiptPath: approved23,
      clock: { nowMs: () => now3 },
      engineOverride: () => { now3 += 40_000; return OK_ENGINE(); },
      onAfterFinalWriteForTestOnly: stage => { if (stage === 'summary') now3 += 250_000; },
      maxRecordsForTestOnly: 1,
    });
    assert.equal(r3.error, null);
    assert.equal(r3.summary.priorElapsedMs, 445_000);
    assert.equal(r3.summary.accountedCumulativeElapsedMs, 740_000);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
    fs.rmSync(receiptDir, { recursive: true, force: true });
  }
});

test('11. Exact v5 combined faults: supervisor-ack +5001ms & worker commit-request +5001ms with IO_ERROR/BYTE_CAP ALL reject proposal & Slot 2', () => {
  // 11a: EXACT v5 combined fault (supervisor-ack +5001ms + IO_ERROR suppressing failed.json).
  const dirA = makeTempDir('sf-v6-ack-ioerr-');
  try {
    let now = 0;
    const r1 = runCapturedDryRunSlot({
      studyDir: dirA, slotIndex: 1, clock: { nowMs: () => now },
      onAfterFinalWriteForTestOnly: stage => { if (stage === 'supervisor-ack') now += 5_001; },
      failFailureMarkerForTestOnly: 'IO_ERROR',
    });
    assert.match(String(r1.error?.message), /SUPERVISOR_ACK_ALLOWANCE_EXCEEDED/);
    assert.equal(r1.captured.exitCode, 1);
    const storeA = createFsStudyStore({ studyDir: dirA, allowCreate: false });
    assert.notEqual(storeA.readSupervisorAck(1), null);
    assert.equal(storeA.hasFinalizationFailure(1), false);
    assert.ok(fs.existsSync(path.join(storeA.attemptsDir, 'attempt.slot-1.json')));
    assert.equal(storeA.verifyStudyIntegrity().verifiedRecords, 1);
    assert.throws(
      () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirA, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      /PROCESS_EXIT_NONZERO:1/
    );
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, studyDir: dirA, slotIndex: 2,
      clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_RECEIPT_MISSING/);
    assert.equal(fs.existsSync(path.join(storeA.attemptsDir, 'attempt.slot-2.json')), false);
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
  }

  // 11b: EXACT v5 combined fault with BYTE_CAP/ENOSPC suppressing failed.json.
  const dirB = makeTempDir('sf-v6-ack-bytecap-');
  try {
    let now = 0;
    const r1 = runCapturedDryRunSlot({
      studyDir: dirB, slotIndex: 1, clock: { nowMs: () => now },
      onAfterFinalWriteForTestOnly: stage => { if (stage === 'supervisor-ack') now += 5_001; },
      failFailureMarkerForTestOnly: 'BYTE_CAP',
    });
    assert.match(String(r1.error?.message), /SUPERVISOR_ACK_ALLOWANCE_EXCEEDED/);
    assert.equal(r1.captured.exitCode, 1);
    const storeB = createFsStudyStore({ studyDir: dirB, allowCreate: false });
    assert.notEqual(storeB.readSupervisorAck(1), null);
    assert.equal(storeB.hasFinalizationFailure(1), false);
    assert.throws(
      () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirB, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      /PROCESS_EXIT_NONZERO:1/
    );
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, studyDir: dirB, slotIndex: 2,
      clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_RECEIPT_MISSING/);
    assert.equal(fs.existsSync(path.join(storeB.attemptsDir, 'attempt.slot-2.json')), false);
  } finally {
    fs.rmSync(dirB, { recursive: true, force: true });
  }

  // 11c: Worker commit-request +5001ms + IO_ERROR leaves supervisor-ack absent AND rejects verifier/Slot 2.
  const dirC = makeTempDir('sf-v6-req-ioerr-');
  try {
    let now = 0;
    const r1 = runCapturedDryRunSlot({
      studyDir: dirC, slotIndex: 1, clock: { nowMs: () => now },
      onAfterFinalWriteForTestOnly: stage => {
        if (stage === 'summary') now = 290_000;
        if (stage === 'commit-request') now += 5_001;
      },
      failFailureMarkerForTestOnly: 'IO_ERROR',
    });
    assert.match(String(r1.error?.message), /INVOCATION_WALL_BUDGET_EXCEEDED/);
    const storeC = createFsStudyStore({ studyDir: dirC, allowCreate: false });
    assert.equal(storeC.readSupervisorAck(1), null);
    assert.equal(storeC.hasFinalizationFailure(1), false);
    assert.throws(
      () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirC, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      /SUPERVISOR_ACK_MISSING/
    );
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, studyDir: dirC, slotIndex: 2,
      clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_RECEIPT_MISSING/);
    assert.equal(fs.existsSync(path.join(storeC.attemptsDir, 'attempt.slot-2.json')), false);
  } finally {
    fs.rmSync(dirC, { recursive: true, force: true });
  }
});

test('12. Interruptions at every worker transition & tampered/mismatched/replayed/non-supervisor evidence ALL rejected', () => {
  for (const interruptStage of ['checkpoint', 'summary', 'commit-request']) {
    const dirI = makeTempDir(`sf-int-${interruptStage}-`);
    try {
      let now = 0;
      const r1 = runCapturedDryRunSlot({
        studyDir: dirI, slotIndex: 1, clock: { nowMs: () => now },
        onAfterFinalWriteForTestOnly: stage => {
          if (stage === interruptStage) throw new Error('SIMULATED_CRASH_' + interruptStage.toUpperCase());
        },
        failFailureMarkerForTestOnly: 'IO_ERROR',
      });
      assert.match(String(r1.error?.message), /SIMULATED_CRASH_/);
      const storeI = createFsStudyStore({ studyDir: dirI, allowCreate: false });
      assert.equal(storeI.hasFinalizationFailure(1), false);
      assert.equal(storeI.readSupervisorAck(1), null);
      assert.throws(
        () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirI, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
        /SUPERVISOR_ACK_MISSING/
      );
      assert.throws(() => executeOfflineSlot({
        root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, studyDir: dirI, slotIndex: 2,
        clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
        allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
      }), /CONTINUATION_RECEIPT_MISSING/);
    } finally {
      fs.rmSync(dirI, { recursive: true, force: true });
    }
  }

  const dir = makeTempDir('sf-sup-tamper-');
  const receiptDir = makeTempDir('sf-sup-tamper-rcpt-');
  try {
    const r1 = runCapturedDryRunSlot({ studyDir: dir, slotIndex: 1 });
    assert.equal(r1.error, null);
    const prop12 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true });
    const approved12 = approveProposalInTempDirForTestOnly(prop12, receiptDir);

    const store = createFsStudyStore({ studyDir: dir, allowCreate: false });
    const ackPath = path.join(store.checkpointsDir, 'slot-1.supervisor-ack.json');
    const reqPath = path.join(store.provisionalDir, 'slot-1.commit-request.json');
    const provPath = path.join(store.provisionalDir, 'slot-1.checkpoint.json');
    const summaryPath = path.join(store.studyDir, 'slot-1-summary.json');
    const txPath = path.join(store.processEvidenceDir, 'slot-1.process-transcript.json');
    const origAck = fs.readFileSync(ackPath);
    const origReq = fs.readFileSync(reqPath);
    const origProv = fs.readFileSync(provPath);
    const origSummary = fs.readFileSync(summaryPath);
    const origTx = fs.readFileSync(txPath);

    fs.unlinkSync(ackPath);
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12,
      studyDir: dir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_REQUIRES_SUPERVISOR_ACK/);
    fs.writeFileSync(ackPath, origAck);

    fs.unlinkSync(reqPath);
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12,
      studyDir: dir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_COMMIT_REQUEST_MISSING/);
    fs.writeFileSync(reqPath, origReq);

    fs.unlinkSync(summaryPath);
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12,
      studyDir: dir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_SUMMARY_MISSING/);

    fs.writeFileSync(summaryPath, origSummary.toString('utf8') + '\n', 'utf8');
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12,
      studyDir: dir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_ARTIFACT_HASH_MISMATCH|CONTINUATION_SUMMARY_MISMATCH/);
    fs.writeFileSync(summaryPath, origSummary);

    // Forged non-supervisor authority inside ack (re-hashed).
    const parsedAck = JSON.parse(origAck.toString('utf8'));
    const { supervisorAckHash: _ah, ...aBody } = parsedAck;
    const forgedBody = { ...aBody, authority: 'WORKER_SELF_CERTIFIED' };
    fs.writeFileSync(ackPath, JSON.stringify({ ...forgedBody, supervisorAckHash: hash(forgedBody) }), 'utf8');
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12,
      studyDir: dir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_ACK_HASH_MISMATCH|SUPERVISOR_AUTHORITY_INVALID/);

    // Rebound studyId inside ack (re-hashed).
    const reboundBody = { ...aBody, studyId: 'wrong-study' };
    fs.writeFileSync(ackPath, JSON.stringify({ ...reboundBody, supervisorAckHash: hash(reboundBody) }), 'utf8');
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12,
      studyDir: dir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_ACK_HASH_MISMATCH|CONTINUATION_BINDING_MISMATCH/);

    // Corrupted supervisorAckHash.
    fs.writeFileSync(ackPath, JSON.stringify({ ...parsedAck, elapsedAfterWorkerAndVerifyMs: 1 }), 'utf8');
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12,
      studyDir: dir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /SUPERVISOR_ACK_HASH_MISMATCH/);
    fs.writeFileSync(ackPath, origAck);

    // Replay Slot 1 evidence at Slot 2 -> rejected by Slot 3 before attempt.slot-3.json.
    fs.copyFileSync(path.join(store.attemptsDir, 'attempt.slot-1.json'), path.join(store.attemptsDir, 'attempt.slot-2.json'));
    fs.writeFileSync(path.join(store.checkpointsDir, 'slot-2.supervisor-ack.json'), origAck);
    fs.writeFileSync(path.join(store.provisionalDir, 'slot-2.commit-request.json'), origReq);
    fs.writeFileSync(path.join(store.provisionalDir, 'slot-2.checkpoint.json'), origProv);
    fs.writeFileSync(path.join(store.studyDir, 'slot-2-summary.json'), origSummary);
    fs.writeFileSync(path.join(store.processEvidenceDir, 'slot-2.process-transcript.json'), origTx);
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12,
      studyDir: dir, slotIndex: 3, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_SLOT_MISMATCH/);
    assert.equal(fs.existsSync(path.join(store.attemptsDir, 'attempt.slot-3.json')), false);

    // Direct controller defense-in-depth checks (even with a matching synthetic receipt):
    const design = loadAndVerifyDesign(ROOT);
    const propObj = JSON.parse(fs.readFileSync(approved12, 'utf8'));
    const reqObj = store.readCommitRequest(1).commitRequest;
    const provObj = store.readProvisionalCheckpoint(1);
    const sumSha = store.readSummary(1).summarySha256;
    const baseAck = JSON.parse(origAck.toString('utf8'));
    const { supervisorAckHash: _bh, ...baseAckBody } = baseAck;
    for (const bad of [
      { body: { ...baseAckBody, authority: 'WORKER_SELF_CERTIFIED' }, re: /SUPERVISOR_AUTHORITY_INVALID/ },
      { body: { ...baseAckBody, studyId: 'wrong-study' }, re: /CONTINUATION_BINDING_MISMATCH/ },
      { body: { ...baseAckBody, finalizationStatus: 'WORKER_COMPLETE_UNVERIFIED', eligibleForContinuation: false }, re: /SUPERVISOR_ACK_STATUS_INVALID|SUPERVISOR_ACK_ELIGIBILITY_INVALID/ },
    ]) {
      const badAck = { ...bad.body, supervisorAckHash: hash(bad.body) };
      assert.throws(() => createExecController({
        design,
        store,
        slotIndex: 2,
        expectedStudyId: propObj.studyId,
        expectedBoundStudyDirRel: propObj.boundStudyDirRel,
        packetSha256: propObj.packetSha256,
        allowSyntheticDryRunForTestOnly: true,
        priorContinuation: {
          continuationReceipt: { ...propObj, supervisorAckHash: badAck.supervisorAckHash },
          supervisorAck: badAck,
          ackFileBytes: origAck.length,
          commitRequest: reqObj,
          provisionalCheckpoint: provObj,
          summarySha256: sumSha,
        },
      }), bad.re);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(receiptDir, { recursive: true, force: true });
  }
});

test('13. Finalization & process-transcript byte cap: all terminal writes obey cumulative byte cap', () => {
  const dir = makeTempDir('sf-fin-bytecap-');
  try {
    const store = createFsStudyStore({ studyDir: dir, maxNewStudyBytes: 120, maxFullRecordBytes: 1024 });
    const provBody = { format: 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1', eligibleForContinuation: false, slotIndex: 1, pad: 'x'.repeat(100) };
    assert.throws(
      () => store.writeProvisionalCheckpointAtomic(1, { ...provBody, checkpointHash: hash(provBody) }),
      /ARTIFACT_BUDGET_EXHAUSTED/
    );
    const reqBody = { format: 'RL_SV_FOLLOWUP_WORKER_COMMIT_REQUEST_R1', finalizationStatus: 'WORKER_COMPLETE_UNVERIFIED', eligibleForContinuation: false, slotIndex: 1, pad: 'w'.repeat(100) };
    assert.throws(
      () => store.writeCommitRequestAtomic(1, { ...reqBody, commitRequestHash: hash(reqBody) }),
      /ARTIFACT_BUDGET_EXHAUSTED/
    );
    const ackBody = { format: 'RL_SV_FOLLOWUP_SUPERVISOR_ACK_R1', authority: 'INDEPENDENT_SLOT_SUPERVISOR', finalizationStatus: 'SUPERVISOR_VERIFIED_COMMIT', eligibleForContinuation: true, slotIndex: 1, pad: 'y'.repeat(100) };
    assert.throws(
      () => store.writeSupervisorAckAtomic(1, { ...ackBody, supervisorAckHash: hash(ackBody) }),
      /ARTIFACT_BUDGET_EXHAUSTED/
    );
    const txBody = {
      format: 'RL_SV_FOLLOWUP_PROCESS_TRANSCRIPT_R1',
      transcriptKind: 'CONSUMED_ATTEMPT',
      attemptConsumedByThisInvocation: true,
      invocationId: 'inv-bytecap-test-01',
      attemptFileSha256: 'a'.repeat(64),
      slotIndex: 1,
      pad: 't'.repeat(100),
    };
    assert.throws(
      () => store.writeProcessTranscriptAtomic(1, { ...txBody, transcriptHash: hash(txBody) }),
      /ARTIFACT_BUDGET_EXHAUSTED/
    );
    const rejBody = {
      format: 'RL_SV_FOLLOWUP_REJECTED_PREFLIGHT_TRANSCRIPT_R1',
      transcriptKind: 'REJECTED_PREFLIGHT_NO_ATTEMPT_CONSUMED',
      attemptConsumedByThisInvocation: false,
      invocationId: 'inv-bytecap-rej-01',
      slotIndex: 1,
      pad: 'r'.repeat(100),
    };
    assert.throws(
      () => store.writeRejectedPreflightTranscriptAtomic(1, 'inv-bytecap-rej-01', { ...rejBody, transcriptHash: hash(rejBody) }),
      /ARTIFACT_BUDGET_EXHAUSTED/
    );
    assert.throws(
      () => store.writeFinalizationFailureAtomic(1, { format: 'RL_SV_FOLLOWUP_FINALIZATION_FAILURE_R1', pad: 'z'.repeat(100) }),
      /ARTIFACT_BUDGET_EXHAUSTED/
    );
    assert.ok(store.getTotalBytes() <= 120);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('14. Owner-approved continuation receipt gates: missing, inactive, tampered, wrong bindings & audit-dir injection ALL reject before attempt consumption', () => {
  const studyDir = makeTempDir('sf-rcpt-gate-');
  const receiptDir = makeTempDir('sf-rcpt-gate-r-');
  try {
    const r1 = runCapturedDryRunSlot({ studyDir, slotIndex: 1 });
    assert.equal(r1.error, null);
    const store = createFsStudyStore({ studyDir, allowCreate: false });
    const prop12 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true });

    // 14a: Valid ack WITHOUT continuation receipt -> rejected before attempt.slot-2.json.
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH,
      studyDir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_RECEIPT_MISSING/);
    assert.equal(fs.existsSync(path.join(store.attemptsDir, 'attempt.slot-2.json')), false);

    // 14b: INACTIVE proposal -> rejected before attempt.slot-2.json.
    const inactivePath = path.join(receiptDir, 'inactive.json');
    fs.writeFileSync(inactivePath, JSON.stringify(prop12, null, 2), 'utf8');
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: inactivePath,
      studyDir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /CONTINUATION_RECEIPT_NOT_APPROVED/);
    assert.equal(fs.existsSync(path.join(store.attemptsDir, 'attempt.slot-2.json')), false);

    // 14c: Synthetic receipt inside real audit dir -> forbidden!
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH,
      continuationReceiptPath: path.join(EXEC_AUDIT_DIR, 'continuation.slot-1-to-2.json'),
      studyDir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /SYNTHETIC_RECEIPT_IN_AUDIT_DIR_FORBIDDEN/);

    // 14d: Mutated bindings (packet, study, attempt, ack, timing, artifacts, tampered proposal) ALL reject before attempt.slot-2.json.
    const cases = [
      { label: 'templateOnly', mutate: p => ({ ...p, templateOnly: true }), rehash: true, re: /CONTINUATION_RECEIPT_IS_TEMPLATE/ },
      { label: 'wrongPacket', mutate: p => ({ ...p, packetSha256: '0'.repeat(64) }), rehash: true, re: /CONTINUATION_RECEIPT_BINDING_MISMATCH/ },
      { label: 'wrongStudy', mutate: p => ({ ...p, studyId: 'wrong-study' }), rehash: true, re: /CONTINUATION_RECEIPT_BINDING_MISMATCH/ },
      { label: 'wrongAttempt', mutate: p => ({ ...p, previousAttempt: { ...p.previousAttempt, attemptFileSha256: '1'.repeat(64) } }), rehash: true, re: /CONTINUATION_ATTEMPT_MISMATCH/ },
      { label: 'wrongAck', mutate: p => ({ ...p, supervisorAckFileSha256: '2'.repeat(64) }), rehash: true, re: /CONTINUATION_ACK_HASH_MISMATCH/ },
      { label: 'understatedTime', mutate: p => ({ ...p, timing: { ...p.timing, verifiedCumulativeElapsedMs: -1 } }), rehash: true, re: /CONTINUATION_TIMING_INVALID/ },
      { label: 'wrongArtifacts', mutate: p => ({ ...p, artifacts: { ...p.artifacts, persistedArtifactsHash: '3'.repeat(64) } }), rehash: true, re: /CONTINUATION_ARTIFACTS_INVALID/ },
      { label: 'tamperedNoRehash', mutate: p => ({ ...p, timing: { ...p.timing, verifiedCumulativeElapsedMs: 999 } }), rehash: false, re: /CONTINUATION_PROPOSAL_HASH_MISMATCH/ },
      { label: 'missingApprovedBy', mutate: p => ({ ...p, approvedBy: '   ' }), rehash: false, re: /CONTINUATION_APPROVAL_METADATA_INVALID/ },
    ];
    for (const c of cases) {
      const base = {
        ...prop12,
        authorized: true,
        ownerApproved: true,
        approvedBy: 'owner-test',
        approvedAt: new Date().toISOString(),
        approvalStatement: 'test',
      };
      const modified = c.mutate(base);
      if (c.rehash) {
        modified.proposalHash = hash(extractContinuationProposalBody(modified));
      }
      const p = path.join(receiptDir, `${c.label}.json`);
      fs.writeFileSync(p, JSON.stringify(modified), 'utf8');
      assert.throws(() => executeOfflineSlot({
        root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: p,
        studyDir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
        allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
      }), c.re);
      assert.equal(fs.existsSync(path.join(store.attemptsDir, 'attempt.slot-2.json')), false);

      // Direct receipt-gate assertion so exec-controller defense-in-depth cannot mask EM_27.
      if (c.label === 'understatedTime') {
        const att1 = store.readAttemptFile(1);
        const ack1 = store.readSupervisorAck(1);
        const req1 = store.readCommitRequest(1);
        const prov1 = store.readProvisionalCheckpointFile(1);
        const sum1 = store.readSummary(1);
        const tx1 = store.readProcessTranscript(1);
        assert.throws(() => verifyContinuationReceipt(p, {
          slotIndex: 2,
          packetSha256: prop12.packetSha256,
          studyId: prop12.studyId,
          boundStudyDirRel: prop12.boundStudyDirRel,
          attemptFileSha256: att1.fileSha256,
          attemptRunId: att1.attempt.runId,
          supervisorAckHash: ack1.supervisorAck.supervisorAckHash,
          supervisorAckFileSha256: ack1.fileSha256,
          commitRequestFileSha256: req1.fileSha256,
          provisionalCheckpointFileSha256: prov1.fileSha256,
          summaryFileSha256: sum1.fileSha256,
          processTranscriptFileSha256: tx1.fileSha256,
          ackAccountedInvocationElapsedMs: ack1.supervisorAck.accountedInvocationElapsedMs,
          ackAccountedCumulativeElapsedMs: ack1.supervisorAck.accountedCumulativeElapsedMs,
          persistedArtifactsHash: hash(ack1.supervisorAck.persistedArtifacts),
          allowSyntheticEvidenceForTestOnly: true,
        }), /CONTINUATION_TIMING_INVALID/);
      }
    }

    // 14e: Even with a valid owner-approved receipt, a present failed.json marker blocks Slot 2 (EM_17).
    const approved12Valid = approveProposalInTempDirForTestOnly(prop12, receiptDir, 'approved-for-late-fail.json');
    store.writeFinalizationFailureAtomic(1, {
      format: 'RL_SV_FOLLOWUP_FINALIZATION_FAILURE_R1',
      slotIndex: 1,
      errorCode: 'SIMULATED_LATE_FAILURE',
      eligibleForContinuation: false,
    });
    assert.throws(() => executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, continuationReceiptPath: approved12Valid,
      studyDir, slotIndex: 2, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    }), /PRIOR_SLOT_FINALIZATION_FAILED/);
    assert.equal(fs.existsSync(path.join(store.attemptsDir, 'attempt.slot-2.json')), false);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
    fs.rmSync(receiptDir, { recursive: true, force: true });
  }
});

test('15. Completed-process evidence verifier: nonzero exit, signal, stderr, bad/conflicting stdout, post-ack overrun & missing transcript ALL rejected', () => {
  const scenarios = [
    { label: 'nonzeroExit', mutateProc: p => ({ ...p, status: 2 }), re: /PROCESS_EXIT_NONZERO:2/ },
    { label: 'signalKill', mutateProc: p => ({ ...p, status: null, signal: 'SIGKILL' }), re: /PROCESS_SIGNALED:SIGKILL/ },
    { label: 'stderrNonEmpty', mutateProc: p => ({ ...p, stderr: 'warn' }), re: /PROCESS_STDERR_NONEMPTY/ },
    { label: 'badStdoutJson', mutateProc: p => ({ ...p, stdout: 'not-json' }), re: /PROCESS_STDOUT_INVALID/ },
    { label: 'conflictingStdout', mutateProc: (p, sum) => ({ ...p, stdout: JSON.stringify({ ...sum, cumulativeCompleted: 999 }) }), re: /PROCESS_OUTPUT_MISMATCH/ },
  ];
  for (const s of scenarios) {
    const dir = makeTempDir(`sf-proc-${s.label}-`);
    try {
      runCapturedDryRunSlot({ studyDir: dir, slotIndex: 1, mutateProcForTestOnly: s.mutateProc });
      assert.throws(
        () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
        s.re
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Post-ack parent wall overrun > 5000 ms even with exitCode=0 -> rejected!
  const dirWall = makeTempDir('sf-proc-wall-');
  try {
    let parentCall = 0;
    runCapturedDryRunSlot({
      studyDir: dirWall,
      slotIndex: 1,
      parentClock: { nowMs: () => (parentCall++ === 0 ? 0 : 12_000) },
      clock: { nowMs: () => 0 },
    });
    assert.throws(
      () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirWall, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      /POST_ACK_WALL_ALLOWANCE_EXCEEDED/
    );
  } finally {
    fs.rmSync(dirWall, { recursive: true, force: true });
  }

  // Missing process transcript -> rejected even with valid supervisor ack and no failed.json!
  const dirNoTx = makeTempDir('sf-proc-notx-');
  try {
    executeOfflineSlot({
      root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH, studyDir: dirNoTx, slotIndex: 1,
      clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
      allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
    });
    assert.throws(
      () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirNoTx, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      /PROCESS_TRANSCRIPT_MISSING/
    );
  } finally {
    fs.rmSync(dirNoTx, { recursive: true, force: true });
  }
});

test('16. Final Slot 3 completion: 3-of-912 partial run is INCOMPLETE_STUDY; failed Slot 3 rejected', () => {
  const studyDir = makeTempDir('sf-slot3-');
  const receiptDir = makeTempDir('sf-slot3-rcpt-');
  try {
    const r1 = runCapturedDryRunSlot({ studyDir, slotIndex: 1 });
    assert.equal(r1.error, null);
    const p12 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true });
    const a12 = approveProposalInTempDirForTestOnly(p12, receiptDir);

    const r2 = runCapturedDryRunSlot({ studyDir, slotIndex: 2, continuationReceiptPath: a12 });
    assert.equal(r2.error, null);
    const p23 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir, previousSlotIndex: 2, allowSyntheticEvidenceForTestOnly: true });
    const a23 = approveProposalInTempDirForTestOnly(p23, receiptDir);

    // 16a: Clean Slot 3 exit with only 3 of 912 planned roles MUST be INCOMPLETE_STUDY.
    const r3 = runCapturedDryRunSlot({ studyDir, slotIndex: 3, continuationReceiptPath: a23 });
    assert.equal(r3.error, null);
    const comp = prepareFinalCompletionProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir, allowSyntheticEvidenceForTestOnly: true });
    assert.equal(comp.format, 'RL_SV_FOLLOWUP_COMPLETION_PROPOSAL_R1');
    assert.equal(comp.studyCompletionStatus, 'INCOMPLETE_STUDY');
    assert.equal(comp.studyCompletionVerified, false);
    assert.equal(comp.studyIncomplete, true);
    assert.equal(comp.incompleteReason, 'PLANNED_ROLES_MISSING:909');
    assert.equal(comp.plannedRoleCoverage.plannedRoleCount, 912);
    assert.equal(comp.plannedRoleCoverage.retainedRoleCount, 3);
    assert.equal(comp.plannedRoleCoverage.missingRoleCount, 909);
    assert.equal(comp.authorized, false);
    assert.equal(comp.ownerApproved, false);
    assert.equal(comp.releaseAccepted, false);
    assert.equal(comp.productionCalibrated, false);

    const store = createFsStudyStore({ studyDir, allowCreate: false });
    const att3 = store.readAttemptFile(3);
    const ack3 = store.readSupervisorAck(3);
    const tx3 = store.readProcessTranscript(3);
    const expectedComp = {
      packetSha256: comp.packetSha256,
      studyId: comp.studyId,
      boundStudyDirRel: comp.boundStudyDirRel,
      attemptFileSha256: att3.fileSha256,
      attemptRunId: att3.attempt.runId,
      supervisorAckFileSha256: ack3.fileSha256,
      supervisorAckHash: ack3.supervisorAck.supervisorAckHash,
      processTranscriptFileSha256: tx3.fileSha256,
      persistedArtifactsHash: hash(ack3.supervisorAck.persistedArtifacts),
      allowSyntheticEvidenceForTestOnly: true,
    };
    const approvedIncompletePath = approveProposalInTempDirForTestOnly(comp, receiptDir);
    assert.throws(() => verifyFinalCompletionReceipt(approvedIncompletePath, expectedComp), /STUDY_INCOMPLETE|COMPLETION_NOT_VERIFIED/);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
    fs.rmSync(receiptDir, { recursive: true, force: true });
  }

  // 16b: Failed Slot 3 WITH existing supervisor-ack.json and suppressed failed.json MUST NOT qualify completion!
  const failDir = makeTempDir('sf-slot3-fail-');
  const failRcptDir = makeTempDir('sf-slot3-fail-rcpt-');
  try {
    const r1 = runCapturedDryRunSlot({ studyDir: failDir, slotIndex: 1 });
    assert.equal(r1.error, null);
    const a12 = approveProposalInTempDirForTestOnly(
      prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: failDir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      failRcptDir
    );
    const r2 = runCapturedDryRunSlot({ studyDir: failDir, slotIndex: 2, continuationReceiptPath: a12 });
    assert.equal(r2.error, null);
    const a23 = approveProposalInTempDirForTestOnly(
      prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: failDir, previousSlotIndex: 2, allowSyntheticEvidenceForTestOnly: true }),
      failRcptDir
    );
    let now3 = 0;
    const r3 = runCapturedDryRunSlot({
      studyDir: failDir, slotIndex: 3, continuationReceiptPath: a23,
      clock: { nowMs: () => now3 },
      onAfterFinalWriteForTestOnly: stage => { if (stage === 'supervisor-ack') now3 += 5_001; },
      failFailureMarkerForTestOnly: 'IO_ERROR',
    });
    assert.match(String(r3.error?.message), /SUPERVISOR_ACK_ALLOWANCE_EXCEEDED/);
    const storeF = createFsStudyStore({ studyDir: failDir, allowCreate: false });
    assert.notEqual(storeF.readSupervisorAck(3), null);
    assert.equal(storeF.hasFinalizationFailure(3), false);
    assert.throws(
      () => prepareFinalCompletionProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: failDir, allowSyntheticEvidenceForTestOnly: true }),
      /PROCESS_EXIT_NONZERO:1/
    );
  } finally {
    fs.rmSync(failDir, { recursive: true, force: true });
    fs.rmSync(failRcptDir, { recursive: true, force: true });
  }
});

test('17. Live review rejects synthetic evidence; exact 912-of-912 complete fixture yields INACTIVE COMPLETE proposal', () => {
  const design = loadAndVerifyDesign(ROOT);
  const { plannedRoleKeysSorted, plannedRoleSetHash } = getPlannedRoleSet(design);
  assert.equal(plannedRoleKeysSorted.length, 912);

  // 17a: Live review path (default allowSyntheticEvidenceForTestOnly=false & verify-slot-outcome.mjs CLI) rejects synthetic evidence.
  const synthDir = makeTempDir('sf-live-synth-');
  const rcptDir = makeTempDir('sf-live-synth-r-');
  try {
    const r1 = runCapturedDryRunSlot({ studyDir: synthDir, slotIndex: 1 });
    assert.equal(r1.error, null);
    assert.throws(
      () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: synthDir, previousSlotIndex: 1 }),
      /SYNTHETIC_PROCESS_EVIDENCE_FORBIDDEN/
    );
    let cliErr = '';
    try {
      execFileSync(process.execPath, [VERIFY_CLI_PATH, '--slot', '1', '--study-dir', synthDir], {
        cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      cliErr = String(err.stdout ?? '') + String(err.stderr ?? '');
    }
    assert.match(cliErr, /SYNTHETIC_PROCESS_EVIDENCE_FORBIDDEN/);

    // 17b: Live verifyContinuationReceipt rejects a synthetic-tagged approved receipt.
    const synthProp = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: synthDir, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true });
    const synthApproved = approveProposalInTempDirForTestOnly(synthProp, rcptDir);
    assert.throws(() => verifyContinuationReceipt(synthApproved, { allowSyntheticEvidenceForTestOnly: false }), /SYNTHETIC_RECEIPT_FORBIDDEN_IN_LIVE_MODE/);
  } finally {
    fs.rmSync(synthDir, { recursive: true, force: true });
    fs.rmSync(rcptDir, { recursive: true, force: true });
  }

  // 17c: Exact 912-of-912 complete fixture -> COMPLETE_ALL_912_PLANNED_ROLES_RETAINED (still strictly INACTIVE until owner approves).
  const fullDir = makeTempDir('sf-full-912-');
  const fullRcptDir = makeTempDir('sf-full-912-r-');
  try {
    const { store, ack, attempt, packet, packetSha256 } = writeSyntheticStudyFixture({
      studyDir: fullDir,
      roleKeys: plannedRoleKeysSorted,
      failedCount: 5,
    });
    const comp = prepareFinalCompletionProposal({
      root: ROOT, packetPath: PACKET_PATH, studyDir: fullDir, allowSyntheticEvidenceForTestOnly: true,
    });
    assert.equal(comp.studyCompletionStatus, 'COMPLETE_ALL_912_PLANNED_ROLES_RETAINED');
    assert.equal(comp.studyCompletionVerified, true);
    assert.equal(comp.studyIncomplete, false);
    assert.equal(comp.incompleteReason, null);
    assert.equal(comp.plannedRoleCoverage.plannedRoleCount, 912);
    assert.equal(comp.plannedRoleCoverage.retainedRoleCount, 912);
    assert.equal(comp.plannedRoleCoverage.completedRoleCount, 907);
    assert.equal(comp.plannedRoleCoverage.failedRoleCount, 5);
    assert.equal(comp.plannedRoleCoverage.missingRoleCount, 0);
    assert.equal(comp.plannedRoleCoverage.plannedRoleSetHash, plannedRoleSetHash);
    assert.equal(comp.authorized, false);
    assert.equal(comp.ownerApproved, false);
    assert.equal(comp.releaseAccepted, false);
    assert.equal(comp.productionCalibrated, false);

    const expectedComp = {
      packetSha256,
      studyId: packet.studyId,
      boundStudyDirRel: packet.boundStudyDirRel,
      attemptFileSha256: store.readAttemptFile(3).fileSha256,
      attemptRunId: attempt.runId,
      supervisorAckFileSha256: store.readSupervisorAck(3).fileSha256,
      supervisorAckHash: ack.supervisorAckHash,
      processTranscriptFileSha256: store.readProcessTranscript(3).fileSha256,
      persistedArtifactsHash: hash(ack.persistedArtifacts),
      plannedRoleSetHash,
      allowSyntheticEvidenceForTestOnly: true,
    };
    const unapprovedPath = path.join(fullRcptDir, 'comp-unapproved.json');
    fs.writeFileSync(unapprovedPath, JSON.stringify(comp), 'utf8');
    assert.throws(() => verifyFinalCompletionReceipt(unapprovedPath, expectedComp), /COMPLETION_RECEIPT_NOT_APPROVED/);

    const approvedPath = approveProposalInTempDirForTestOnly(comp, fullRcptDir);
    const verified = verifyFinalCompletionReceipt(approvedPath, expectedComp);
    assert.equal(verified.receipt.studyCompletionVerified, true);
    assert.equal(hash(extractCompletionProposalBody(verified.receipt)), comp.proposalHash);
  } finally {
    fs.rmSync(fullDir, { recursive: true, force: true });
    fs.rmSync(fullRcptDir, { recursive: true, force: true });
  }
});

test('18. 912-role reconciliation rejects partial (911/912), missing-on-disk, duplicate, unexpected & aborted records', () => {
  const design = loadAndVerifyDesign(ROOT);
  const { plannedRoleKeysSorted } = getPlannedRoleSet(design);

  // 18a: 911 of 912 -> INCOMPLETE_STUDY.
  const dA = makeTempDir('sf-911-');
  try {
    writeSyntheticStudyFixture({ studyDir: dA, roleKeys: plannedRoleKeysSorted.slice(0, 911) });
    const comp = prepareFinalCompletionProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dA, allowSyntheticEvidenceForTestOnly: true });
    assert.equal(comp.studyCompletionStatus, 'INCOMPLETE_STUDY');
    assert.equal(comp.studyCompletionVerified, false);
    assert.equal(comp.studyIncomplete, true);
    assert.equal(comp.plannedRoleCoverage.missingRoleCount, 1);
  } finally {
    fs.rmSync(dA, { recursive: true, force: true });
  }

  // 18b: 1 record deleted on disk while ack claims 912 -> PERSISTED_RECORD_SET_MISMATCH.
  const dB = makeTempDir('sf-delrec-');
  try {
    writeSyntheticStudyFixture({ studyDir: dB, roleKeys: plannedRoleKeysSorted, deleteOneDiskFile: true });
    assert.throws(
      () => prepareFinalCompletionProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dB, allowSyntheticEvidenceForTestOnly: true }),
      /PERSISTED_RECORD_SET_MISMATCH/
    );
  } finally {
    fs.rmSync(dB, { recursive: true, force: true });
  }

  // 18c: Duplicate role key in both completedIds & failedIds -> DUPLICATE_ROLE_RECORD.
  const dC = makeTempDir('sf-duprec-');
  try {
    writeSyntheticStudyFixture({ studyDir: dC, roleKeys: plannedRoleKeysSorted, duplicateInBoth: plannedRoleKeysSorted[10] });
    assert.throws(
      () => prepareFinalCompletionProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dC, allowSyntheticEvidenceForTestOnly: true }),
      /DUPLICATE_ROLE_RECORD/
    );
  } finally {
    fs.rmSync(dC, { recursive: true, force: true });
  }

  // 18d: Unexpected 913th unregistered role key -> UNEXPECTED_ROLE_RECORD.
  const dD = makeTempDir('sf-unexp-');
  try {
    writeSyntheticStudyFixture({ studyDir: dD, roleKeys: plannedRoleKeysSorted, extraUnexpectedRole: 'C|0.20|M|999999|BOGUS_PROFILE' });
    assert.throws(
      () => prepareFinalCompletionProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dD, allowSyntheticEvidenceForTestOnly: true }),
      /UNEXPECTED_ROLE_RECORD/
    );
  } finally {
    fs.rmSync(dD, { recursive: true, force: true });
  }

  // 18e: Non-empty abortedIds -> INCOMPLETE_STUDY.
  const dE = makeTempDir('sf-aborted-');
  try {
    const subset = plannedRoleKeysSorted.slice(0, 911);
    writeSyntheticStudyFixture({ studyDir: dE, roleKeys: subset, abortedIds: [plannedRoleKeysSorted[911]] });
    const comp = prepareFinalCompletionProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dE, allowSyntheticEvidenceForTestOnly: true });
    assert.equal(comp.studyCompletionStatus, 'INCOMPLETE_STUDY');
    assert.equal(comp.studyCompletionVerified, false);
    assert.equal(comp.plannedRoleCoverage.abortedRoleCount, 1);
  } finally {
    fs.rmSync(dE, { recursive: true, force: true });
  }
});

test('19. Permanent transcript reserved for consumed-attempt invocation: preflight rejections, concurrent launches & TOCTOU race isolated under rejected/', () => {
  // 19a: Exact Codex sequence (Slot 2 without receipt -> inactive receipt -> valid receipt -> Slot 3).
  const dirA = makeTempDir('sf-tx-own-');
  const rcptA = makeTempDir('sf-tx-own-r-');
  try {
    const r1 = runCapturedDryRunSlot({ studyDir: dirA, slotIndex: 1 });
    assert.equal(r1.error, null);
    const p12 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirA, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true });
    const storeA = createFsStudyStore({ studyDir: dirA, allowCreate: false });

    // Attempt Slot 2 WITHOUT continuation receipt.
    const rej1 = runCapturedDryRunSlot({ studyDir: dirA, slotIndex: 2, continuationReceiptPath: null });
    assert.match(String(rej1.error?.message), /CONTINUATION_RECEIPT_MISSING/);
    assert.equal(rej1.captured.consumedByThisInvocation, false);
    assert.equal(storeA.readAttemptFile(2), null);
    assert.equal(storeA.readProcessTranscript(2), null);
    assert.equal(storeA.listRejectedPreflightTranscripts(2).length, 1);

    // Attempt Slot 2 with INACTIVE receipt.
    const inactivePath = path.join(rcptA, 'inactive-12.json');
    fs.writeFileSync(inactivePath, JSON.stringify(p12), 'utf8');
    const rej2 = runCapturedDryRunSlot({ studyDir: dirA, slotIndex: 2, continuationReceiptPath: inactivePath });
    assert.match(String(rej2.error?.message), /CONTINUATION_RECEIPT_NOT_APPROVED/);
    assert.equal(rej2.captured.consumedByThisInvocation, false);
    assert.equal(storeA.readAttemptFile(2), null);
    assert.equal(storeA.readProcessTranscript(2), null);
    assert.equal(storeA.listRejectedPreflightTranscripts(2).length, 2);

    // Supply valid owner-approved receipt -> Slot 2 MUST succeed with zero PROCESS_TRANSCRIPT_ALREADY_EXISTS!
    const a12 = approveProposalInTempDirForTestOnly(p12, rcptA);
    const r2 = runCapturedDryRunSlot({ studyDir: dirA, slotIndex: 2, continuationReceiptPath: a12 });
    assert.equal(r2.error, null);
    assert.equal(r2.captured.consumedByThisInvocation, true);
    const tx2 = storeA.readProcessTranscript(2);
    const att2 = storeA.readAttemptFile(2);
    assert.notEqual(tx2, null);
    assert.equal(tx2.transcript.invocationId, att2.attempt.invocationId);
    assert.equal(tx2.transcript.attemptFileSha256, att2.fileSha256);

    const p23 = prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirA, previousSlotIndex: 2, allowSyntheticEvidenceForTestOnly: true });
    assert.equal(p23.previousAttempt.invocationId, att2.attempt.invocationId);
    const a23 = approveProposalInTempDirForTestOnly(p23, rcptA);
    const r3 = runCapturedDryRunSlot({ studyDir: dirA, slotIndex: 3, continuationReceiptPath: a23 });
    assert.equal(r3.error, null);

    const integrity = storeA.verifyStudyIntegrity();
    assert.equal(integrity.verified, true);
    assert.equal(integrity.verifiedProcessTranscripts, 3);
    assert.equal(integrity.verifiedRejectedPreflightTranscripts, 2);
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(rcptA, { recursive: true, force: true });
  }

  // 19b: Concurrent launch while Slot 2 Invocation A holds lock + post-completion duplicate launch.
  const dirB = makeTempDir('sf-tx-conc-');
  const rcptB = makeTempDir('sf-tx-conc-r-');
  try {
    const r1 = runCapturedDryRunSlot({ studyDir: dirB, slotIndex: 1 });
    assert.equal(r1.error, null);
    const a12 = approveProposalInTempDirForTestOnly(
      prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirB, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      rcptB
    );
    const storeB = createFsStudyStore({ studyDir: dirB, allowCreate: false });
    let concurrentResult = null;
    const invA = runCapturedDryRunSlot({
      studyDir: dirB,
      slotIndex: 2,
      continuationReceiptPath: a12,
      engineOverride: () => {
        // Launch concurrent Invocation B while A holds .lock and has already consumed attempt.slot-2.json.
        concurrentResult = runCapturedDryRunSlot({ studyDir: dirB, slotIndex: 2, continuationReceiptPath: a12 });
        assert.equal(storeB.readProcessTranscript(2), null);
        return OK_ENGINE();
      },
    });
    assert.equal(invA.error, null);
    assert.equal(invA.captured.consumedByThisInvocation, true);
    assert.match(String(concurrentResult.error?.message), /SLOT_ATTEMPT_ALREADY_CONSUMED:2|CONCURRENT_INVOCATION_LOCKED/);
    assert.equal(concurrentResult.captured.consumedByThisInvocation, false);

    // Post-completion duplicate launch C fails cleanly without overwriting A's transcript.
    const dupC = runCapturedDryRunSlot({ studyDir: dirB, slotIndex: 2, continuationReceiptPath: a12 });
    assert.match(String(dupC.error?.message), /SLOT_ATTEMPT_ALREADY_CONSUMED:2/);
    assert.equal(dupC.captured.consumedByThisInvocation, false);

    const tx2 = storeB.readProcessTranscript(2);
    assert.equal(tx2.transcript.invocationId, invA.captured.invocationId);
    assert.equal(storeB.listRejectedPreflightTranscripts(2).length, 2);
    assert.equal(storeB.verifyStudyIntegrity().verified, true);
  } finally {
    fs.rmSync(dirB, { recursive: true, force: true });
    fs.rmSync(rcptB, { recursive: true, force: true });
  }

  // 19c: Exact TOCTOU race (B checks attemptExistedBeforeSpawn===false BEFORE A consumes attempt.slot-2.json).
  const dirC = makeTempDir('sf-tx-toctou-');
  const rcptC = makeTempDir('sf-tx-toctou-r-');
  try {
    const r1 = runCapturedDryRunSlot({ studyDir: dirC, slotIndex: 1 });
    assert.equal(r1.error, null);
    const a12 = approveProposalInTempDirForTestOnly(
      prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirC, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      rcptC
    );
    const storeC = createFsStudyStore({ studyDir: dirC, allowCreate: false });
    const invAId = 'inv-winner-toctou-01';
    const invBId = 'inv-loser-toctou-02';
    let childBErr = null;
    const capturedB = runCapturedSlotProcess({
      root: ROOT,
      packetPath: PACKET_PATH,
      receiptPath: RECEIPT_PATH,
      continuationReceiptPath: a12,
      studyDir: dirC,
      slotIndex: 2,
      invocationId: invBId,
      clock: { nowMs: () => 0 },
      allowSyntheticDryRunForTestOnly: true,
      spawnFn: () => {
        // Inside B's spawn window (B already observed attemptExistedBeforeSpawn === false),
        // winner A consumes attempt.slot-2.json WITHOUT yet persisting A's transcript.
        executeOfflineSlot({
          root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH,
          continuationReceiptPath: a12, studyDir: dirC, slotIndex: 2,
          invocationId: invAId, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
          allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
        });
        // Now loser B runs and fails with SLOT_ATTEMPT_ALREADY_CONSUMED:2.
        try {
          executeOfflineSlot({
            root: ROOT, packetPath: PACKET_PATH, receiptPath: RECEIPT_PATH,
            continuationReceiptPath: a12, studyDir: dirC, slotIndex: 2,
            invocationId: invBId, clock: { nowMs: () => 0 }, engineOverride: OK_ENGINE,
            allowSyntheticDryRunForTestOnly: true, execArgv: ['--max-old-space-size=256'], maxRecordsForTestOnly: 1,
          });
        } catch (err) {
          childBErr = err.message;
        }
        return { status: 1, signal: null, stdout: '', stderr: String(childBErr) };
      },
    });
    assert.match(String(childBErr), /SLOT_ATTEMPT_ALREADY_CONSUMED:2/);
    assert.equal(capturedB.consumedByThisInvocation, false);
    assert.equal(storeC.readAttemptFile(2).attempt.invocationId, invAId);
    assert.equal(storeC.readProcessTranscript(2), null);
    assert.equal(storeC.listRejectedPreflightTranscripts(2).length, 1);
    assert.equal(storeC.verifyStudyIntegrity().verified, true);
  } finally {
    fs.rmSync(dirC, { recursive: true, force: true });
    fs.rmSync(rcptC, { recursive: true, force: true });
  }
});

test('20. Separate startup/preflight/work/post-ack timing on shared monotonic clock; full invocation counted toward 300s & 900s limits', () => {
  // 20a: 5,001 ms startup + 2,000 ms preflight + 10,000 ms work + 0 ms post-ack -> PASSES & carries full time!
  const dirA = makeTempDir('sf-phase-ok-');
  const rcptA = makeTempDir('sf-phase-ok-r-');
  try {
    let now = 0;
    const r1 = runCapturedDryRunSlot({
      studyDir: dirA,
      slotIndex: 1,
      clock: { nowMs: () => now },
      beforeChildForTestOnly: () => { now += 5_001; },
      onAfterPreflightForTestOnly: () => { now += 2_000; },
      engineOverride: () => { now += 10_000; return OK_ENGINE(); },
    });
    assert.equal(r1.error, null);
    assert.equal(r1.captured.exitCode, 0);
    assert.equal(r1.summary.phaseTiming.startupElapsedMs, 5_001);
    assert.equal(r1.summary.phaseTiming.preflightElapsedMs, 2_000);
    assert.equal(r1.summary.phaseTiming.workAndVerifyElapsedMs, 10_000);
    assert.equal(r1.summary.phaseTiming.actualAckWriteMs, 0);

    const p12 = prepareContinuationProposal({
      root: ROOT, packetPath: PACKET_PATH, studyDir: dirA, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true,
    });
    assert.equal(p12.timing.startupElapsedMs, 5_001);
    assert.equal(p12.timing.preflightElapsedMs, 2_000);
    assert.equal(p12.timing.workAndVerifyElapsedMs, 10_000);
    assert.equal(p12.timing.postAckAndExitElapsedMs, 0);
    assert.equal(p12.timing.parentWallElapsedMs, 17_001);
    assert.equal(p12.timing.verifiedInvocationElapsedMs, 22_001);
    assert.equal(p12.timing.verifiedCumulativeElapsedMs, 22_001);

    // Slot 2 starts with the FULL verified invocation time (incl. Slot 1 startup + preflight).
    const a12 = approveProposalInTempDirForTestOnly(p12, rcptA);
    let now2 = 0;
    const r2 = runCapturedDryRunSlot({
      studyDir: dirA,
      slotIndex: 2,
      continuationReceiptPath: a12,
      clock: { nowMs: () => now2 },
      engineOverride: () => { now2 += 1_000; return OK_ENGINE(); },
    });
    assert.equal(r2.error, null);
    assert.equal(r2.summary.priorElapsedMs, 22_001);
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(rcptA, { recursive: true, force: true });
  }

  // 20b: Paired 5,001 ms post-ack overrun with 0 ms startup -> BLOCKS continuation!
  const dirB1 = makeTempDir('sf-phase-ack1-');
  try {
    let now = 0;
    const r1 = runCapturedDryRunSlot({
      studyDir: dirB1,
      slotIndex: 1,
      clock: { nowMs: () => now },
      onAfterFinalWriteForTestOnly: stage => { if (stage === 'supervisor-ack') now += 5_001; },
      failFailureMarkerForTestOnly: 'IO_ERROR',
    });
    assert.match(String(r1.error?.message), /SUPERVISOR_ACK_ALLOWANCE_EXCEEDED/);
    assert.throws(
      () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirB1, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      /PROCESS_EXIT_NONZERO:1/
    );
  } finally {
    fs.rmSync(dirB1, { recursive: true, force: true });
  }

  // 20b-2: 0 ms startup, child exits 0, parent observes +5,001 ms after beforeAckClockMs -> POST_ACK_WALL_ALLOWANCE_EXCEEDED!
  const dirB2 = makeTempDir('sf-phase-ack2-');
  try {
    let now = 0;
    let parentCall = 0;
    runCapturedDryRunSlot({
      studyDir: dirB2,
      slotIndex: 1,
      clock: { nowMs: () => now },
      parentClock: { nowMs: () => (parentCall++ === 0 ? 0 : 5_001) },
    });
    assert.throws(
      () => prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirB2, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      /POST_ACK_WALL_ALLOWANCE_EXCEEDED/
    );
  } finally {
    fs.rmSync(dirB2, { recursive: true, force: true });
  }

  // 20c: Full invocation (startup + preflight + work + 5s allowance) counted toward 300s & 900s limits!
  const dirC = makeTempDir('sf-phase-300s-');
  try {
    let now = 0;
    const r1 = runCapturedDryRunSlot({
      studyDir: dirC,
      slotIndex: 1,
      clock: { nowMs: () => now },
      beforeChildForTestOnly: () => { now += 20_000; },
      onAfterPreflightForTestOnly: () => { now += 10_000; },
      engineOverride: () => { now += 266_000; return OK_ENGINE(); }, // 20+10+266+5 = 301s > 300s
    });
    assert.match(String(r1.error?.message), /INVOCATION_WALL_BUDGET_EXCEEDED/);
  } finally {
    fs.rmSync(dirC, { recursive: true, force: true });
  }

  // Cumulative 900s limit across Slots 1 -> 2 -> 3 includes startup + preflight.
  const dirD = makeTempDir('sf-phase-900s-');
  const rcptD = makeTempDir('sf-phase-900s-r-');
  try {
    let n1 = 0;
    const r1 = runCapturedDryRunSlot({
      studyDir: dirD, slotIndex: 1, clock: { nowMs: () => n1 },
      beforeChildForTestOnly: () => { n1 += 20_000; },
      onAfterPreflightForTestOnly: () => { n1 += 10_000; },
      engineOverride: () => { n1 += 265_000; return OK_ENGINE(); }, // 295+5 = 300s
    });
    assert.equal(r1.error, null);
    const a12 = approveProposalInTempDirForTestOnly(
      prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirD, previousSlotIndex: 1, allowSyntheticEvidenceForTestOnly: true }),
      rcptD
    );

    let n2 = 0;
    const r2 = runCapturedDryRunSlot({
      studyDir: dirD, slotIndex: 2, continuationReceiptPath: a12, clock: { nowMs: () => n2 },
      beforeChildForTestOnly: () => { n2 += 20_000; },
      onAfterPreflightForTestOnly: () => { n2 += 10_000; },
      engineOverride: () => { n2 += 265_000; return OK_ENGINE(); }, // 300+300 = 600s
    });
    assert.equal(r2.error, null);
    const a23 = approveProposalInTempDirForTestOnly(
      prepareContinuationProposal({ root: ROOT, packetPath: PACKET_PATH, studyDir: dirD, previousSlotIndex: 2, allowSyntheticEvidenceForTestOnly: true }),
      rcptD
    );

    let n3 = 0;
    const r3 = runCapturedDryRunSlot({
      studyDir: dirD, slotIndex: 3, continuationReceiptPath: a23, clock: { nowMs: () => n3 },
      beforeChildForTestOnly: () => { n3 += 20_000; },
      onAfterPreflightForTestOnly: () => { n3 += 10_000; },
      engineOverride: () => { n3 += 266_000; return OK_ENGINE(); }, // 600+301 = 901s > 900s
    });
    assert.match(String(r3.error?.message), /INVOCATION_WALL_BUDGET_EXCEEDED|CUMULATIVE_WALL_BUDGET_EXCEEDED/);
  } finally {
    fs.rmSync(dirD, { recursive: true, force: true });
    fs.rmSync(rcptD, { recursive: true, force: true });
  }
});

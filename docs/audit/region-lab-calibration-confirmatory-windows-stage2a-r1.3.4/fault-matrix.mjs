import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  RAW_RESERVATION_MAX_BYTES,
  EXPECTED_V6_JOB_LIMITS,
  FINALIZATION_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  TRANSCRIPT_FORMAT,
  hash,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/planner.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/storage-store.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const R0 = {
  id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
  dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
  stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
  outcome: 'SUCCESS',
};

function makeFakeClock(start = 0) {
  let now = start;
  return { nowMs: () => now, advance: ms => { now += ms; }, isoNow: () => new Date(1798280000000 + now).toISOString() };
}
function makeGoodHost() {
  return { availableMiB: 3000, logicalCpus: 12, acStatus: 'Online' };
}
function makeValidMetrics(p50 = 25, p95 = 50, throughputRps = 8, errorRate = 0) {
  return { p50Ms: p50, p95Ms: p95, throughputRps, errorRate };
}
function makeFitSeg(family, segNum, count = 1005) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const start = 20000 + i * 200;
    const appDur = family === 'C' ? 20.1 : 18 + (i % 5);
    const stubDur = 5.02;
    rows.push({
      id: i, scheduledMs: start, targetMs: 20, stubTargetMs: 5,
      dispatchMs: start + 0.1, serviceStartMs: start + 0.1, serviceEndMs: start + 0.1 + appDur,
      stubStartMs: start + 0.1 + appDur, stubEndMs: start + 0.1 + appDur + stubDur,
      appReleaseMs: start + 0.1 + appDur + stubDur, terminalMs: start + 0.1 + appDur + stubDur,
      outcome: 'SUCCESS',
    });
  }
  const cellId = `fit/${family}/${segNum}`;
  return {
    unitId: cellId, cellId, phase: 'fit', family,
    warmupMs: 20000, measurementMs: 240000, engineeringValid: true, failures: [], rows,
    captureHash: hash({ cellId, count, seed: segNum }),
  };
}
function makeGoodOutcome(u, { withFitSeg = false } = {}) {
  return {
    v6DllSha256: QUALIFIED_V6_DLL_SHA256,
    limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
    jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
    activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
    minDuringAvailableMiB: 2800,
    maxMonitorGapMs: 600,
    exitCode: 0,
    signal: null,
    workDurationMs: u.plannedWorkMs,
    cleanupDurationMs: 120, timedOut: false, terminationError: 0, rootExited: true, jobEmptyVerified: true,
    activeAfter: 0,
    pidsAfter: 0,
    tempRemoved: true,
    collection: withFitSeg
      ? makeFitSeg(u.family, Number(u.unitId.split('/')[2]), 1005)
      : { unitId: u.unitId, phase: u.phase, family: u.family, rows: [] },
  };
}
function makeFsErr(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}
function makeFixtures(pktSha) {
  const receipt = {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
    packetSha256: pktSha,
    authorized: true,
    authorizedBatches: ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2'],
    automaticRetry: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    gateChangesAuthorized: false,
    syntheticTestOnly: true,
  };
  const makeCont = (fromBatch, toBatch, prior) => ({
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    templateOnly: false,
    authorized: true,
    ownerApproved: true,
    packetSha256: pktSha,
    fromBatch,
    toBatch,
    priorAttemptSha256: prior.attemptSha256,
    priorTranscriptSha256: prior.transcriptSha256,
    priorFinalizationSha256: prior.finalizationSha256,
    priorObserverAckSha256: prior.observerAckSha256,
    priorContinuationGrantSha256: prior.continuationGrantSha256,
    priorObservedPostAckMs: prior.observedPostAckMs,
    syntheticTestOnly: true,
  });
  return { receipt, makeCont };
}
function seedObservedPredecessor(store, batchId, { packetSha256, receipt, invocationId }) {
  const att = store.consumeUnitAttemptAtomic(batchId, {
    invocationId, packetSha256, receiptSha256: hash(receipt), startedAt: '2026-12-26T00:00:00.000Z', executionMode: 'SYNTHETIC_DRY_RUN',
  });
  const tx = store.writeProcessTranscript(batchId, invocationId, {
    format: TRANSCRIPT_FORMAT, packetSha256, attemptSha256: att.sha256,
    transcriptAuthority: 'WORKER_PROVISIONAL', eligibleForContinuation: false,
    workerOutcome: 'WORKER_CLEAN_PENDING_FINALIZATION', status: 'PROVISIONAL_PENDING_FINALIZATION', error: null,
  }, { attemptConsumedByThisInvocation: true });
  const fin = store.writeFinalizationRecord(batchId, invocationId, {
    format: FINALIZATION_RECORD_FORMAT, authority: 'WORKER_PROVISIONAL_FINALIZER',
    status: 'PROVISIONAL_AWAITING_OBSERVER', eligibleForContinuation: false,
    packetSha256, attemptSha256: att.sha256, transcriptSha256: tx.sha256,
    transcriptWriteElapsedMs: 10, maxAckAllowanceMs: 5000, failureReason: null,
  });
  const obs = store.writeObserverAck(batchId, invocationId, {
    authority: 'INDEPENDENT_POST_RENAME_OBSERVER', observerMode: 'SYNTHETIC_TEST_OBSERVER',
    observerId: 'seed-obs', observerClockDomain: 'FAKE_MONOTONIC', status: 'OBSERVER_VERIFIED_COMPLETED',
    eligibleForContinuation: false, packetSha256, attemptSha256: att.sha256,
    transcriptSha256: tx.sha256, finalizationSha256: fin.sha256,
    workerStatus: 'PROVISIONAL_COMPLETED', workerOutcome: 'WORKER_CLEAN_PENDING_FINALIZATION',
    workerPostAckElapsedMs: 10, observedPostAckElapsedMs: 10, maxAckAllowanceMs: 5000, syntheticTestOnly: true,
  });
  const grant = store.writeContinuationGrant(batchId, invocationId, {
    packetSha256, attemptSha256: att.sha256, transcriptSha256: tx.sha256,
    finalizationSha256: fin.sha256, observerAckSha256: obs.sha256, observedPostAckElapsedMs: 10,
  }, { isDryRunForTestOnly: true });
  return { batchId, attemptSha256: att.sha256, transcriptSha256: tx.sha256, finalizationSha256: fin.sha256, observerAckSha256: obs.sha256, continuationGrantSha256: grant.sha256, observedPostAckMs: 10 };
}

function inspectDisk(dir, batchId) {
  const attPath = path.join(dir, 'attempts', `attempt.${batchId}.json`);
  const txPath = path.join(dir, 'process-evidence', `${batchId}.process-transcript.json`);
  const finPath = path.join(dir, 'process-evidence', `${batchId}.finalization.json`);
  const obsPath = path.join(dir, 'process-evidence', `${batchId}.observer-ack.json`);
  const grantPath = path.join(dir, 'process-evidence', `${batchId}.continuation-grant.json`);
  const conPath = path.join(dir, 'process-evidence', `${batchId}.finalization-conflict.json`);
  const lockPath = path.join(dir, 'study.lock.json');
  return {
    attemptExists: fs.existsSync(attPath),
    transcriptExists: fs.existsSync(txPath),
    finalizationExists: fs.existsSync(finPath),
    observerAckExists: fs.existsSync(obsPath),
    continuationGrantExists: fs.existsSync(grantPath),
    conflictExists: fs.existsSync(conPath),
    lockExists: fs.existsSync(lockPath),
    attemptSha256: fs.existsSync(attPath) ? sha256File(attPath) : null,
    transcriptSha256: fs.existsSync(txPath) ? sha256File(txPath) : null,
    finalizationSha256: fs.existsSync(finPath) ? sha256File(finPath) : null,
    observerAckSha256: fs.existsSync(obsPath) ? sha256File(obsPath) : null,
    continuationGrantSha256: fs.existsSync(grantPath) ? sha256File(grantPath) : null,
    conflictSha256: fs.existsSync(conPath) ? sha256File(conPath) : null,
  };
}

function makePriorFromDiskOrResult(batchId, disk, fitRes) {
  return {
    batchId,
    attemptSha256: disk.attemptSha256 ?? fitRes?.attemptSha256 ?? '0'.repeat(64),
    transcriptSha256: disk.transcriptSha256 ?? fitRes?.transcriptSha256 ?? '0'.repeat(64),
    finalizationSha256: disk.finalizationSha256 ?? fitRes?.finalizationSha256 ?? '0'.repeat(64),
    observerAckSha256: disk.observerAckSha256 ?? fitRes?.observerAckSha256 ?? '0'.repeat(64),
    continuationGrantSha256: disk.continuationGrantSha256 ?? fitRes?.continuationGrantSha256 ?? '0'.repeat(64),
    observedPostAckMs: fitRes?.observedPostAckElapsedMs ?? 0,
  };
}

function checkAgreement(expectedOutcome, obs) {
  const mismatches = [];
  if (expectedOutcome === 'ACCEPT') {
    if (obs.runnerStatus !== 'VERIFIED_COMPLETED') mismatches.push(`runnerStatus=${obs.runnerStatus}`);
    if (obs.reopenedAccepted !== true) mismatches.push(`reopenedAccepted=${obs.reopenedAccepted}`);
    if (obs.successorAttemptConsumed !== true) mismatches.push(`successorAttemptConsumed=${obs.successorAttemptConsumed}`);
    if (obs.successorSentinelCalls !== 1) mismatches.push(`successorSentinelCalls=${obs.successorSentinelCalls}`);
  } else if (expectedOutcome === 'REJECT') {
    if (obs.runnerStatus === 'VERIFIED_COMPLETED') mismatches.push(`runnerShouldNotComplete`);
    if (obs.reopenedAccepted !== false) mismatches.push(`reopenedAcceptedShouldBeFalse:${obs.reopenedErr}`);
    if (obs.successorAttemptConsumed !== false) mismatches.push(`successorAttemptConsumed=${obs.successorAttemptConsumed}`);
    if (obs.successorSentinelCalls !== 0) mismatches.push(`successorSentinelCalls=${obs.successorSentinelCalls}`);
  } else if (expectedOutcome === 'NO_ATTEMPT_REJECT') {
    if (obs.attemptExists !== false) mismatches.push(`attemptShouldBeAbsent`);
    if (obs.reopenedAccepted !== false) mismatches.push(`reopenedAcceptedShouldBeFalse`);
    if (obs.successorAttemptConsumed !== false) mismatches.push(`successorAttemptConsumed=${obs.successorAttemptConsumed}`);
    if (obs.successorSentinelCalls !== 0) mismatches.push(`successorSentinelCalls=${obs.successorSentinelCalls}`);
  }
  return mismatches;
}

export function runOfflineFaultMatrix({ rootDir = ROOT } = {}) {
  const { design } = loadAndVerifyConfirmatoryDesign(rootDir);
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const offPlan = buildConfirmatoryOfflinePlan(design);
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');
  const pktSha = 'b'.repeat(64);
  const { receipt, makeCont } = makeFixtures(pktSha);

  const cases = [];

  function runPhysCase({ id, operation, phase, kind, expectedOutcome, makeFs, clockHook = null, customObserver = null, runFit2 = true, withFitSeg = false }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-'));
    try {
      const clock = makeFakeClock();
      const ctx = { ackRenamed: false, counts: {} };
      const fsOps = makeFs ? makeFs(fs, ctx, clock) : fs;
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true, fsOps,
        beforeRenameHook: clockHook ? (absPath) => clockHook(absPath, clock, ctx) : null,
      });
      let runnerStatus = null;
      let runnerError = null;
      let fit1 = null;
      try {
        fit1 = runConfirmatoryPhysicalBatch({
          batchId: 'fit-1', units: fit1Units, packetSha256: pktSha, receipt,
          store, hostProbe: makeGoodHost, workerLauncher: (u) => makeGoodOutcome(u, { withFitSeg }),
          clock, invocationId: 'inv-fm-fit1-01',
          completionObserver: customObserver ? customObserver(clock) : undefined,
          isDryRunForTestOnly: true,
        });
        runnerStatus = fit1.status;
        runnerError = fit1.error;
      } catch (err) {
        runnerStatus = 'THREW';
        runnerError = String(err?.message ?? err);
      }

      const disk = inspectDisk(dir, 'fit-1');
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      let reopenedAccepted = false;
      let reopenedErr = null;
      try {
        reopened.verifyAuthoritativeUnitCompletion('fit-1', {
          expectedPacketSha256: pktSha, isDryRunForTestOnly: true, requiredOnDisk: true,
        });
        reopenedAccepted = true;
      } catch (err) {
        reopenedErr = String(err?.message ?? err);
      }

      let successorAttemptConsumed = false;
      let successorSentinelCalls = 0;
      let successorErr = null;
      if (runFit2) {
        const prior1 = makePriorFromDiskOrResult('fit-1', disk, fit1);
        try {
          const fit2 = runConfirmatoryPhysicalBatch({
            batchId: 'fit-2', units: fit2Units, packetSha256: pktSha, receipt,
            continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
            store: reopened, hostProbe: makeGoodHost,
            workerLauncher: () => { successorSentinelCalls++; throw new Error('SENTINEL_STOP'); },
            clock: makeFakeClock(), invocationId: 'inv-fm-fit2-02', isDryRunForTestOnly: true,
          });
          successorAttemptConsumed = fit2.attemptConsumed === true;
          successorErr = fit2.error;
        } catch (err) {
          successorErr = String(err?.message ?? err);
        }
      }

      const obs = {
        runnerStatus, runnerError,
        reopenedAccepted, reopenedErr,
        attemptExists: disk.attemptExists,
        conflictExists: disk.conflictExists,
        lockExists: disk.lockExists,
        observerAckExists: disk.observerAckExists,
        successorAttemptConsumed,
        successorSentinelCalls,
        successorErr,
        chargedStudyBytes: reopened.getEffectiveChargedBytes(),
      };
      const mismatches = checkAgreement(expectedOutcome, obs);
      cases.push({ id, operation, phase, kind, expectedOutcome, observed: obs, mismatches, agreed: mismatches.length === 0 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // --- 1. Attempt creation ---
  for (const [code, label] of [['ENOSPC', 'enospc'], ['EIO', 'eio'], ['EACCES', 'eacces']]) {
    runPhysCase({
      id: `attempt-open-${label}`, operation: 'attempt_create', phase: 'before_effect', kind: 'single',
      expectedOutcome: 'NO_ATTEMPT_REJECT',
      makeFs: (base) => ({
        ...base,
        openSync: (p, flags, mode) => {
          if (String(p).includes('attempt.fit-1.json') && flags === 'wx') throw makeFsErr(code, `ATTEMPT_OPEN_${code}`);
          return base.openSync(p, flags, mode);
        },
      }),
    });
  }
  runPhysCase({
    id: 'attempt-after-create-throw', operation: 'attempt_create', phase: 'after_effect', kind: 'single',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      openSync: (p, flags, mode) => {
        const fd = base.openSync(p, flags, mode);
        if (String(p).includes('attempt.fit-1.json') && flags === 'wx') ctx.attemptFd = fd;
        return fd;
      },
      fsyncSync: (fd) => {
        base.fsyncSync(fd);
        if (ctx.attemptFd != null && fd === ctx.attemptFd) {
          ctx.attemptFd = null;
          throw makeFsErr('EIO', 'ATTEMPT_POST_FSYNC_EIO');
        }
      },
    }),
  });
  runPhysCase({
    id: 'attempt-short-write', operation: 'attempt_create', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'NO_ATTEMPT_REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      openSync: (p, flags, mode) => {
        const fd = base.openSync(p, flags, mode);
        if (String(p).includes('attempt.fit-1.json') && flags === 'wx') ctx.attemptFd = fd;
        return fd;
      },
      writeSync: (fd, buf, ...rest) => {
        if (ctx.attemptFd != null && fd === ctx.attemptFd) return 0;
        return base.writeSync(fd, buf, ...rest);
      },
    }),
  });
  runPhysCase({
    id: 'attempt-partial-write-loop-ok', operation: 'attempt_create', phase: 'after_effect', kind: 'positive_control',
    expectedOutcome: 'ACCEPT',
    makeFs: (base, ctx) => ({
      ...base,
      openSync: (p, flags, mode) => {
        const fd = base.openSync(p, flags, mode);
        if (String(p).includes('attempt.fit-1.json') && flags === 'wx') ctx.attemptFd = fd;
        return fd;
      },
      writeSync: (fd, buf, off = 0, len = buf.length) => {
        if (ctx.attemptFd != null && fd === ctx.attemptFd && !ctx.counts.split) {
          ctx.counts.split = 1;
          return base.writeSync(fd, buf, off, Math.min(10, len));
        }
        return base.writeSync(fd, buf, off, len);
      },
    }),
  });

  // --- 2. Provisional transcript ---
  for (const [code, label] of [['ENOSPC', 'enospc'], ['EIO', 'eio'], ['EACCES', 'eacces']]) {
    runPhysCase({
      id: `tx-before-rename-${label}`, operation: 'provisional_transcript', phase: 'before_effect', kind: 'single',
      expectedOutcome: 'REJECT',
      makeFs: (base) => ({
        ...base,
        renameSync: (from, to) => {
          if (String(to).endsWith('fit-1.process-transcript.json')) throw makeFsErr(code, `TX_PRE_RENAME_${code}`);
          return base.renameSync(from, to);
        },
      }),
    });
  }
  runPhysCase({
    id: 'tx-after-rename-throw', operation: 'provisional_transcript', phase: 'after_effect', kind: 'single',
    expectedOutcome: 'REJECT',
    makeFs: (base) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.process-transcript.json')) throw makeFsErr('EIO', 'TX_POST_RENAME_EIO');
      },
    }),
  });
  runPhysCase({
    id: 'tx-lstat-enoent-after-ack', operation: 'provisional_transcript', phase: 'interruption_restart', kind: 'single',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.observer-ack.json')) ctx.ackRenamed = true;
      },
      lstatSync: (p, opts) => {
        if (ctx.ackRenamed && !ctx.counts.tx && String(p).endsWith('fit-1.process-transcript.json')) {
          ctx.counts.tx = 1;
          throw makeFsErr('ENOENT', 'TX_TRANSIENT_ENOENT');
        }
        return opts !== undefined ? base.lstatSync(p, opts) : base.lstatSync(p);
      },
    }),
  });
  runPhysCase({
    id: 'tx-malformed-json-after-ack', operation: 'provisional_transcript', phase: 'after_effect', kind: 'single',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.observer-ack.json')) ctx.ackRenamed = true;
      },
      readFileSync: (p, enc) => {
        if (ctx.ackRenamed && !ctx.counts.tx && String(p).endsWith('fit-1.process-transcript.json')) {
          ctx.counts.tx = 1;
          return enc ? '{bad' : Buffer.from('{bad');
        }
        return enc !== undefined ? base.readFileSync(p, enc) : base.readFileSync(p);
      },
    }),
  });

  // --- 3. Provisional finalization ---
  for (const [code, label] of [['ENOSPC', 'enospc'], ['EIO', 'eio']]) {
    runPhysCase({
      id: `fin-before-rename-${label}`, operation: 'provisional_finalization', phase: 'before_effect', kind: 'single',
      expectedOutcome: 'REJECT',
      makeFs: (base) => ({
        ...base,
        renameSync: (from, to) => {
          if (String(to).endsWith('fit-1.finalization.json')) throw makeFsErr(code, `FIN_PRE_RENAME_${code}`);
          return base.renameSync(from, to);
        },
      }),
    });
  }
  runPhysCase({
    id: 'fin-lstat-enoent-after-ack', operation: 'provisional_finalization', phase: 'interruption_restart', kind: 'single',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.observer-ack.json')) ctx.ackRenamed = true;
      },
      lstatSync: (p, opts) => {
        if (ctx.ackRenamed && !ctx.counts.fin && String(p).endsWith('fit-1.finalization.json')) {
          ctx.counts.fin = 1;
          throw makeFsErr('ENOENT', 'FIN_TRANSIENT_ENOENT');
        }
        return opts !== undefined ? base.lstatSync(p, opts) : base.lstatSync(p);
      },
    }),
  });
  runPhysCase({
    id: 'fin-boundary-4999ms', operation: 'provisional_finalization', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.finalization.json')) clock.advance(4999); },
  });
  runPhysCase({
    id: 'fin-boundary-5000ms', operation: 'provisional_finalization', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.finalization.json')) clock.advance(5000); },
  });
  runPhysCase({
    id: 'fin-boundary-5001ms', operation: 'provisional_finalization', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'REJECT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.finalization.json')) clock.advance(5001); },
  });
  runPhysCase({
    id: 'fin-p5-rename-5001ms-plus-enospc-conflict', operation: 'provisional_finalization', phase: 'after_effect', kind: 'combined',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx, clock) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.finalization.json')) clock.advance(5001);
        if (String(to).endsWith('fit-1.finalization-conflict.json')) throw makeFsErr('ENOSPC', 'CONFLICT_ENOSPC');
      },
    }),
  });

  // --- 4. Observer ack & exact P9 Failure A combinations ---
  for (const [code, label] of [['ENOSPC', 'enospc'], ['EIO', 'eio'], ['EACCES', 'eacces']]) {
    runPhysCase({
      id: `obs-before-rename-${label}`, operation: 'observer_ack', phase: 'before_effect', kind: 'single',
      expectedOutcome: 'REJECT',
      makeFs: (base) => ({
        ...base,
        renameSync: (from, to) => {
          if (String(to).endsWith('fit-1.observer-ack.json')) throw makeFsErr(code, `OBS_PRE_RENAME_${code}`);
          return base.renameSync(from, to);
        },
      }),
    });
  }
  runPhysCase({
    id: 'obs-after-rename-throw-clean-reconcile', operation: 'observer_ack', phase: 'after_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    makeFs: (base) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.observer-ack.json')) throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_ACK_RENAME');
      },
    }),
  });
  runPhysCase({
    id: 'obs-callback-wrong-digest-reconcile', operation: 'observer_ack', phase: 'after_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    customObserver: (clock) => {
      const baseObs = createSyntheticTestObserver(clock);
      const fn = (ctx) => ({ ...baseObs(ctx), observerAckSha256: 'f'.repeat(64) });
      fn.isSyntheticTestOnly = true;
      return fn;
    },
  });
  runPhysCase({
    id: 'obs-callback-wrong-timing-reconcile', operation: 'observer_ack', phase: 'after_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    customObserver: (clock) => {
      const baseObs = createSyntheticTestObserver(clock);
      const fn = (ctx) => ({ ...baseObs(ctx), observedPostAckElapsedMs: 123 });
      fn.isSyntheticTestOnly = true;
      return fn;
    },
  });
  runPhysCase({
    id: 'obs-boundary-4999ms', operation: 'observer_ack', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.observer-ack.json')) clock.advance(4999); },
  });
  runPhysCase({
    id: 'obs-boundary-5000ms', operation: 'observer_ack', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.observer-ack.json')) clock.advance(5000); },
  });
  runPhysCase({
    id: 'obs-boundary-5001ms', operation: 'observer_ack', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'REJECT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.observer-ack.json')) clock.advance(5001); },
  });
  // Exact P9 Failure A: post-rename throw + ENOENT on lstat, unlink, and post-remove lstat
  runPhysCase({
    id: 'obs-p9-exact-postrename-plus-all-enoent', operation: 'observer_ack', phase: 'after_effect', kind: 'combined',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.observer-ack.json')) {
          ctx.ackRenamed = true;
          throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_ACK_RENAME');
        }
      },
      lstatSync: (p, opts) => {
        if (ctx.ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS_LSTAT');
        return opts !== undefined ? base.lstatSync(p, opts) : base.lstatSync(p);
      },
      unlinkSync: (p) => {
        if (ctx.ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS_UNLINK');
        return base.unlinkSync(p);
      },
    }),
  });
  // P9 Failure A + conflict write ENOSPC -> retains study.lock.json, reopened & successor reject!
  runPhysCase({
    id: 'obs-p9-all-enoent-plus-conflict-enospc-retains-lock', operation: 'conflict_publication', phase: 'after_effect', kind: 'combined',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      renameSync: (from, to) => {
        if (String(to).endsWith('fit-1.finalization-conflict.json')) throw makeFsErr('ENOSPC', 'CONFLICT_ENOSPC');
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.observer-ack.json')) {
          ctx.ackRenamed = true;
          throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_ACK_RENAME');
        }
      },
      lstatSync: (p, opts) => {
        if (ctx.ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS_LSTAT');
        return opts !== undefined ? base.lstatSync(p, opts) : base.lstatSync(p);
      },
      unlinkSync: (p) => {
        if (ctx.ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS_UNLINK');
        return base.unlinkSync(p);
      },
    }),
  });
  // Conflict write succeeds but read-back verification fails with EIO -> retains study.lock.json!
  runPhysCase({
    id: 'conflict-verify-readback-eio-retains-lock', operation: 'conflict_publication', phase: 'after_effect', kind: 'combined',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.observer-ack.json')) {
          ctx.ackRenamed = true;
          throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_ACK_RENAME');
        }
      },
      lstatSync: (p, opts) => {
        if (ctx.ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS_LSTAT');
        return opts !== undefined ? base.lstatSync(p, opts) : base.lstatSync(p);
      },
      unlinkSync: (p) => {
        if (ctx.ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS_UNLINK');
        return base.unlinkSync(p);
      },
      readFileSync: (p, enc) => {
        if (ctx.ackRenamed && String(p).endsWith('fit-1.finalization-conflict.json')) throw makeFsErr('EIO', 'CONFLICT_VERIFY_EIO');
        return enc !== undefined ? base.readFileSync(p, enc) : base.readFileSync(p);
      },
    }),
  });
  // Lying unlinkSync returning ok while ack remains on disk + defense-in-depth conflict -> reopened rejects!
  runPhysCase({
    id: 'obs-lying-unlink-noop-caught-by-conflict', operation: 'conflict_publication', phase: 'after_effect', kind: 'combined',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.observer-ack.json')) ctx.ackRenamed = true;
      },
      readFileSync: (p, enc) => {
        if (ctx.ackRenamed && !ctx.counts.r && String(p).endsWith('fit-1.observer-ack.json')) {
          ctx.counts.r = 1;
          throw makeFsErr('EIO', 'TRANSIENT_ACK_READ_EIO');
        }
        return enc !== undefined ? base.readFileSync(p, enc) : base.readFileSync(p);
      },
      unlinkSync: (p) => {
        if (ctx.ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) return; // silent no-op!
        return base.unlinkSync(p);
      },
    }),
  });

  // --- 4b. Continuation grant (P11 positive-only authority) & restart conflict-ENOENT matrix ---
  for (const [code, label] of [['ENOSPC', 'enospc'], ['EIO', 'eio']]) {
    runPhysCase({
      id: `grant-before-rename-${label}`, operation: 'continuation_grant', phase: 'before_effect', kind: 'single',
      expectedOutcome: 'REJECT',
      makeFs: (base) => ({
        ...base,
        renameSync: (from, to) => {
          if (String(to).endsWith('fit-1.continuation-grant.json')) throw makeFsErr(code, `GRANT_PRE_RENAME_${code}`);
          return base.renameSync(from, to);
        },
      }),
    });
  }
  runPhysCase({
    id: 'grant-boundary-4999ms', operation: 'continuation_grant', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.continuation-grant.json')) clock.advance(4999); },
  });
  runPhysCase({
    id: 'grant-boundary-5000ms', operation: 'continuation_grant', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.continuation-grant.json')) clock.advance(5000); },
  });
  runPhysCase({
    id: 'grant-boundary-5001ms', operation: 'continuation_grant', phase: 'before_effect', kind: 'single',
    expectedOutcome: 'REJECT',
    clockHook: (absPath, clock) => { if (absPath.endsWith('fit-1.continuation-grant.json')) clock.advance(5001); },
  });
  runPhysCase({
    id: 'grant-after-rename-throw-clean-reconcile', operation: 'continuation_grant', phase: 'after_effect', kind: 'single',
    expectedOutcome: 'ACCEPT',
    makeFs: (base) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.continuation-grant.json')) throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_GRANT_RENAME');
      },
    }),
  });
  runPhysCase({
    id: 'grant-after-rename-throw-plus-enoent-retains-lock', operation: 'continuation_grant', phase: 'interruption_restart', kind: 'combined',
    expectedOutcome: 'REJECT',
    makeFs: (base, ctx) => ({
      ...base,
      renameSync: (from, to) => {
        base.renameSync(from, to);
        if (String(to).endsWith('fit-1.continuation-grant.json')) {
          ctx.grantRenamed = true;
          throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_GRANT_RENAME');
        }
      },
      lstatSync: (p, opts) => {
        if (ctx.grantRenamed && String(p).endsWith('fit-1.continuation-grant.json')) throw makeFsErr('ENOENT', 'GRANT_AMBIGUOUS_ENOENT');
        return opts !== undefined ? base.lstatSync(p, opts) : base.lstatSync(p);
      },
    }),
  });
  // Exact P10 Blocker 1: fit-1 fails w/ conflict + ack on disk, then fit-2 preflight sees transient ENOENT on conflict!
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-p10-b1-'));
    try {
      let ackRenamed = false;
      const fsOps = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) { ackRenamed = true; throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_ACK_RENAME'); }
        },
        lstatSync: (p, opts) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS');
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
        unlinkSync: (p) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_UNLINK');
          return fs.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: pktSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-fm-p10b1-01', isDryRunForTestOnly: true,
      });
      const disk = inspectDisk(dir, 'fit-1');
      let hiddenOnce = false;
      const hideConflictFs = {
        ...fs,
        lstatSync: (p, opts) => {
          if (!hiddenOnce && String(p).endsWith('fit-1.finalization-conflict.json')) { hiddenOnce = true; throw makeFsErr('ENOENT', 'TRANSIENT_CONFLICT_ENOENT'); }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
      };
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: hideConflictFs });
      let reopenedAccepted = false;
      let reopenedErr = null;
      try { reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: pktSha, isDryRunForTestOnly: true, requiredOnDisk: true }); reopenedAccepted = true; } catch (e) { reopenedErr = String(e?.message ?? e); }
      const prior1 = makePriorFromDiskOrResult('fit-1', disk, fit1);
      let sentinelCalls = 0;
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost,
        workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL_STOP'); },
        clock: makeFakeClock(), invocationId: 'inv-fm-p10b1-02', isDryRunForTestOnly: true,
      });
      const obs = { runnerStatus: fit1.status, reopenedAccepted, reopenedErr, conflictHiddenOnce: hiddenOnce, successorAttemptConsumed: fit2.attemptConsumed === true, successorSentinelCalls: sentinelCalls, continuationGrantExists: disk.continuationGrantExists, conflictExists: disk.conflictExists };
      const mismatches = checkAgreement('REJECT', obs);
      if (disk.continuationGrantExists) mismatches.push('grantShouldNotExist');
      cases.push({ id: 'grant-p10-b1-conflict-enoent-during-fit2-preflight', operation: 'continuation_grant', phase: 'interruption_restart', kind: 'combined', expectedOutcome: 'REJECT', observed: obs, mismatches, agreed: mismatches.length === 0 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // --- 5. Study lock release failure ---
  runPhysCase({
    id: 'study-lock-release-eio-blocks-restart', operation: 'study_lock_release', phase: 'after_effect', kind: 'single',
    expectedOutcome: 'REJECT',
    makeFs: (base) => ({
      ...base,
      unlinkSync: (p) => {
        if (String(p).endsWith('study.lock.json')) throw makeFsErr('EIO', 'LOCK_RELEASE_EIO');
        return base.unlinkSync(p);
      },
    }),
  });

  // --- 6. Collection commit & raw deletion cleanup matrix ---
  function runCleanupCase({ id, phase, kind, expectedDisposed, expectedRawDeleted, expectedUncertain, expectedRawExists, expectThrowRe, makeFaultFs }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-cln-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const rawRef = { absPath: null, colPath: null };
      const fsOps = makeFaultFs(pinFx.fsOps, rawRef, pinFx);
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true, fsOps, collectionPinProvider: pinFx.collectionPinProvider,
      });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawRef.absPath = w.absPath;
      w.writeRow(R0);
      w.close();
      const origRaw = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [R0] });
      rawRef.colPath = col.absPath;

      let disp = null;
      let threw = null;
      try {
        disp = w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true });
      } catch (err) {
        threw = String(err?.message ?? err);
      }

      const st = w.getStats();
      const rawExists = fs.existsSync(w.absPath);
      const rows = JSON.parse(fs.readFileSync(col.absPath, 'utf8')).rows.length;
      const pinStillHeld = pinFx.isPathPinned(col.absPath);
      const reopenedClean = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const charged = reopenedClean.getEffectiveChargedBytes();
      const uncertainReserved = store.getUncertainRawReservedBytes();
      const reopenedUncertainReserved = reopenedClean.getUncertainRawReservedBytes();
      const rawBytesOnDisk = rawExists ? fs.statSync(w.absPath).size : 0;
      const rawBytesMatch = !expectedRawExists || (rawExists && Buffer.compare(fs.readFileSync(w.absPath), origRaw) === 0);

      let omitRawBlocksOverCap = true;
      if (expectedUncertain && rawExists) {
        const omitRawFs = {
          ...fs,
          readdirSync: (p, opts) => {
            const list = opts !== undefined ? fs.readdirSync(p, opts) : fs.readdirSync(p);
            if (path.resolve(String(p)) === path.dirname(w.absPath)) {
              return list.filter(ent => (typeof ent === 'string' ? ent : ent.name) !== path.basename(w.absPath));
            }
            return list;
          },
        };
        const reopenedOmit = createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: omitRawFs });
        const actualDisk = reopenedClean.getTotalBytesUsed();
        try {
          reopenedOmit.reserveBytes(CONFIRMATORY_LIMITS.maxCumulativeStudyBytes - actualDisk + 1, 'FM_OMIT_OVER_CAP');
          omitRawBlocksOverCap = false;
        } catch (capErr) {
          omitRawBlocksOverCap = /STORAGE_CAP_EXCEEDED:FM_OMIT_OVER_CAP/.test(String(capErr?.message ?? capErr));
        }
      }

      const mismatches = [];
      if (st.disposed !== expectedDisposed) mismatches.push(`disposed=${st.disposed}`);
      if (st.rawDeleted !== expectedRawDeleted) mismatches.push(`rawDeleted=${st.rawDeleted}`);
      if (st.rawDeletionUncertain !== expectedUncertain) mismatches.push(`uncertain=${st.rawDeletionUncertain}`);
      if (rawExists !== expectedRawExists) mismatches.push(`rawExists=${rawExists}`);
      if (pinStillHeld !== false) mismatches.push(`pinStillHeld=true`);
      if (!rawBytesMatch) mismatches.push(`rawBytesModified=true`);
      if (expectThrowRe && !expectThrowRe.test(threw ?? '')) mismatches.push(`threw=${threw}`);
      if (!expectThrowRe && threw != null) mismatches.push(`unexpectedThrow=${threw}`);
      if (expectedRawExists && charged < rawBytesOnDisk + fs.statSync(col.absPath).size) mismatches.push(`chargedTooLow=${charged}`);
      if (expectedUncertain && uncertainReserved < Math.max(st.bytesWritten, st.maxTotalBytes)) mismatches.push(`uncertainBytesNotReserved:${uncertainReserved}`);
      if (expectedUncertain && reopenedUncertainReserved < Math.max(st.bytesWritten, st.maxTotalBytes)) mismatches.push(`reopenedUncertainBytesLost:${reopenedUncertainReserved}`);
      if (expectedUncertain && rawExists && !omitRawBlocksOverCap) mismatches.push('omitRawDidNotBlockOverCap');
      if (id !== 'cleanup-raw-fs-bypass-tamper' && rows !== 1) mismatches.push(`rows=${rows}`);

      cases.push({
        id, operation: 'raw_deletion_cleanup', phase, kind,
        expectedOutcome: expectedDisposed ? 'DISPOSED' : 'BLOCKED_OR_UNCERTAIN',
        observed: {
          threw, disposed: st.disposed, rawDeleted: st.rawDeleted, rawState: st.rawState,
          rawDeletionUncertain: st.rawDeletionUncertain, cleanupOutcome: st.cleanupOutcome,
          rawExists, rawBytesOnDisk, rows, pinStillHeld, chargedStudyBytes: charged,
          uncertainRawReservedBytes: uncertainReserved, reopenedUncertainRawReservedBytes: reopenedUncertainReserved,
          omitRawBlocksOverCap,
        },
        mismatches,
        agreed: mismatches.length === 0,
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  runCleanupCase({
    id: 'cleanup-normal-delete', phase: 'after_effect', kind: 'single',
    expectedDisposed: true, expectedRawDeleted: true, expectedUncertain: false, expectedRawExists: false,
    expectThrowRe: null, makeFaultFs: (b) => b,
  });
  runCleanupCase({
    id: 'cleanup-genuine-delete-then-throw', phase: 'after_effect', kind: 'single',
    expectedDisposed: true, expectedRawDeleted: true, expectedUncertain: false, expectedRawExists: false,
    expectThrowRe: null,
    makeFaultFs: (b, ref) => ({
      ...b,
      unlinkSync: (p) => { const r = b.unlinkSync(p); if (path.resolve(String(p)) === path.resolve(ref.absPath)) throw makeFsErr('EIO', 'POST_UNLINK_THROW'); return r; },
    }),
  });
  runCleanupCase({
    id: 'cleanup-genuine-pre-unlink-eperm', phase: 'before_effect', kind: 'single',
    expectedDisposed: false, expectedRawDeleted: false, expectedUncertain: false, expectedRawExists: true,
    expectThrowRe: /PRE_UNLINK_EPERM/,
    makeFaultFs: (b, ref) => ({
      ...b,
      unlinkSync: (p) => { if (path.resolve(String(p)) === path.resolve(ref.absPath)) throw makeFsErr('EPERM', 'PRE_UNLINK_EPERM'); return b.unlinkSync(p); },
    }),
  });
  runCleanupCase({
    id: 'cleanup-silent-noop-unlink', phase: 'before_effect', kind: 'single',
    expectedDisposed: false, expectedRawDeleted: false, expectedUncertain: false, expectedRawExists: true,
    expectThrowRe: /STDOUT_UNLINK_SILENT_NOOP_RAW_PRESENT/,
    makeFaultFs: (b, ref) => ({
      ...b,
      unlinkSync: (p) => { if (path.resolve(String(p)) === path.resolve(ref.absPath)) return; return b.unlinkSync(p); },
    }),
  });
  // Exact P9 Failure B: pre-unlink EIO + single misleading lstatSync ENOENT!
  runCleanupCase({
    id: 'cleanup-p9-exact-pre-unlink-eio-plus-single-lstat-enoent', phase: 'before_effect', kind: 'combined',
    expectedDisposed: false, expectedRawDeleted: false, expectedUncertain: true, expectedRawExists: true,
    expectThrowRe: /STDOUT_UNLINK_UNCERTAIN_CONTRADICTORY_PROBE/,
    makeFaultFs: (b, ref) => {
      let errored = false;
      let misled = false;
      return {
        ...b,
        unlinkSync: (p) => {
          if (path.resolve(String(p)) === path.resolve(ref.absPath)) { errored = true; throw makeFsErr('EIO', 'PRE_UNLINK_EIO'); }
          return b.unlinkSync(p);
        },
        lstatSync: (p, opts) => {
          if (errored && !misled && path.resolve(String(p)) === path.resolve(ref.absPath)) { misled = true; throw makeFsErr('ENOENT', 'MISLEADING_ENOENT'); }
          return opts !== undefined ? b.lstatSync(p, opts) : b.lstatSync(p);
        },
      };
    },
  });
  runCleanupCase({
    id: 'cleanup-unlink-throw-plus-all-probes-eio', phase: 'before_effect', kind: 'combined',
    expectedDisposed: false, expectedRawDeleted: null, expectedUncertain: true, expectedRawExists: true,
    expectThrowRe: /STDOUT_UNLINK_UNCERTAIN/,
    makeFaultFs: (b, ref) => {
      let errored = false;
      return {
        ...b,
        unlinkSync: (p) => {
          if (path.resolve(String(p)) === path.resolve(ref.absPath)) { errored = true; throw makeFsErr('EIO', 'UNLINK_EIO'); }
          return b.unlinkSync(p);
        },
        lstatSync: (p, opts) => {
          if (errored && path.resolve(String(p)) === path.resolve(ref.absPath)) throw makeFsErr('EIO', 'PROBE_EIO');
          return opts !== undefined ? b.lstatSync(p, opts) : b.lstatSync(p);
        },
        readdirSync: (p, opts) => {
          if (errored && path.resolve(String(p)) === path.dirname(ref.absPath)) throw makeFsErr('EIO', 'READDIR_EIO');
          return opts !== undefined ? b.readdirSync(p, opts) : b.readdirSync(p);
        },
        openSync: (p, f, m) => {
          if (errored && path.resolve(String(p)) === path.resolve(ref.absPath)) throw makeFsErr('EIO', 'OPEN_EIO');
          return b.openSync(p, f, m);
        },
      };
    },
  });
  runCleanupCase({
    id: 'cleanup-post-unlink-transient-read-eio', phase: 'after_effect', kind: 'single',
    expectedDisposed: true, expectedRawDeleted: true, expectedUncertain: false, expectedRawExists: false,
    expectThrowRe: null,
    makeFaultFs: (b, ref) => {
      let unlinked = false;
      let fired = false;
      return {
        ...b,
        unlinkSync: (p) => { const r = b.unlinkSync(p); if (path.resolve(String(p)) === path.resolve(ref.absPath)) unlinked = true; return r; },
        readSync: (fd, buf, off, len, pos) => {
          if (unlinked && !fired) { fired = true; throw makeFsErr('EIO', 'TRANSIENT_EIO'); }
          return b.readSync(fd, buf, off, len, pos);
        },
      };
    },
  });
  runCleanupCase({
    id: 'cleanup-post-unlink-persistent-read-eio', phase: 'after_effect', kind: 'single',
    expectedDisposed: true, expectedRawDeleted: true, expectedUncertain: false, expectedRawExists: false,
    expectThrowRe: null,
    makeFaultFs: (b, ref) => {
      let unlinked = false;
      return {
        ...b,
        unlinkSync: (p) => { const r = b.unlinkSync(p); if (path.resolve(String(p)) === path.resolve(ref.absPath)) unlinked = true; return r; },
        readSync: (fd, buf, off, len, pos) => {
          if (unlinked) throw makeFsErr('EIO', 'PERSISTENT_EIO');
          return b.readSync(fd, buf, off, len, pos);
        },
      };
    },
  });
  runCleanupCase({
    id: 'cleanup-raw-fs-bypass-tamper', phase: 'after_effect', kind: 'combined',
    expectedDisposed: false, expectedRawDeleted: true, expectedUncertain: false, expectedRawExists: false,
    expectThrowRe: /COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK|COLLECTION_MODIFIED_DURING_STDOUT_UNLINK/,
    makeFaultFs: (b, ref) => ({
      ...b,
      unlinkSync: (p) => {
        if (path.resolve(String(p)) === path.resolve(ref.absPath)) {
          fs.chmodSync(ref.colPath, 0o666);
          fs.writeFileSync(ref.colPath, JSON.stringify({ unitId: 'fit/C/1', rows: [] }) + '\n', 'utf8');
        }
        return b.unlinkSync(p);
      },
    }),
  });

  // --- 7. Offline transition P9 Failure A & positive control ---
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-off-a-'));
    try {
      let ackRenamed = false;
      const fsOps = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('offline-1.observer-ack.json')) { ackRenamed = true; throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_ACK_RENAME'); }
        },
        lstatSync: (p, opts) => {
          if (ackRenamed && String(p).endsWith('offline-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS');
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
        unlinkSync: (p) => {
          if (ackRenamed && String(p).endsWith('offline-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_UNLINK');
          return fs.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps });
      const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: pktSha, receipt, invocationId: 'inv-fm-h3' });
      const c1 = makeFakeClock();
      const off1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: offPlan, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store, enginePredict: () => { c1.advance(120000); return { status: 'SUCCESS', metrics: makeValidMetrics() }; },
        clock: c1, invocationId: 'inv-fm-off1-01', isDryRunForTestOnly: true,
      });
      const disk = inspectDisk(dir, 'offline-1');
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      let reopenedAccepted = false;
      let reopenedErr = null;
      try { reopened.verifyAuthoritativeUnitCompletion('offline-1', { expectedPacketSha256: pktSha, isDryRunForTestOnly: true, requiredOnDisk: true }); reopenedAccepted = true; } catch (e) { reopenedErr = String(e?.message ?? e); }
      let sentinelCalls = 0;
      const prior1 = makePriorFromDiskOrResult('offline-1', disk, off1);
      const c2 = makeFakeClock();
      const off2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: offPlan, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1), priorBatchEvidence: prior1,
        store: reopened, enginePredict: () => { sentinelCalls++; c2.advance(300000); throw new Error('SENTINEL_STOP'); },
        clock: c2, invocationId: 'inv-fm-off2-02', isDryRunForTestOnly: true,
      });
      const obs = { runnerStatus: off1.status, reopenedAccepted, reopenedErr, successorAttemptConsumed: off2.attemptConsumed, successorSentinelCalls: sentinelCalls, conflictExists: disk.conflictExists };
      const mismatches = checkAgreement('REJECT', obs);
      cases.push({ id: 'offline-p9-exact-postrename-plus-all-enoent', operation: 'transitions_and_controls', phase: 'after_effect', kind: 'combined', expectedOutcome: 'REJECT', observed: obs, mismatches, agreed: mismatches.length === 0 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-pos-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: pktSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-fm-pos-f1', isDryRunForTestOnly: true,
      });
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const v1 = reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: pktSha, isDryRunForTestOnly: true, requiredOnDisk: true });
      const prior1 = { batchId: 'fit-1', attemptSha256: v1.attemptSha256, transcriptSha256: v1.transcriptSha256, finalizationSha256: v1.finalizationSha256, observerAckSha256: v1.observerAckSha256, continuationGrantSha256: v1.continuationGrantSha256, observedPostAckMs: v1.observedPostAckElapsedMs };
      let calls = 0;
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost, workerLauncher: () => { calls++; throw new Error('SENTINEL_STOP'); },
        clock: makeFakeClock(), invocationId: 'inv-fm-pos-f2', isDryRunForTestOnly: true,
      });
      const obs = { runnerStatus: fit1.status, reopenedAccepted: true, successorAttemptConsumed: fit2.attemptConsumed, successorSentinelCalls: calls };
      const mismatches = checkAgreement('ACCEPT', obs);
      cases.push({ id: 'positive-control-fit1-to-fit2', operation: 'transitions_and_controls', phase: 'after_effect', kind: 'positive_control', expectedOutcome: 'ACCEPT', observed: obs, mismatches, agreed: mismatches.length === 0 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // --- 8. collection_commit (4 cases) ---
  for (const [id, code] of [['collection-pre-rename-enospc', 'ENOSPC'], ['collection-pre-rename-eio', 'EIO']]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-col-'));
    try {
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          if (String(to).endsWith('fit_C_1.collection.json')) throw makeFsErr(code, `COL_PRE_RENAME_${code}`);
          return fs.renameSync(from, to);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      let threw = null;
      try { store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [R0] }); } catch (e) { threw = String(e?.message ?? e); }
      const colExists = fs.existsSync(path.join(dir, 'captures/fit_C_1.collection.json'));
      const mismatches = [];
      if (!new RegExp(`COL_PRE_RENAME_${code}`).test(threw ?? '')) mismatches.push(`threw=${threw}`);
      if (colExists) mismatches.push('colShouldNotExist');
      cases.push({ id, operation: 'collection_commit', phase: 'before_effect', kind: 'single', expectedOutcome: 'REJECT', observed: { threw, colExists }, mismatches, agreed: mismatches.length === 0 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-col-imm-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [R0] });
      let threw = null;
      try { store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [] }); } catch (e) { threw = String(e?.message ?? e); }
      const rows = JSON.parse(fs.readFileSync(path.join(dir, 'captures/fit_C_1.collection.json'), 'utf8')).rows.length;
      const mismatches = [];
      if (!/COLLECTION_ALREADY_EXISTS:fit\/C\/1/.test(threw ?? '')) mismatches.push(`threw=${threw}`);
      if (rows !== 1) mismatches.push(`rows=${rows}`);
      cases.push({ id: 'collection-already-exists-immutable', operation: 'collection_commit', phase: 'before_effect', kind: 'single', expectedOutcome: 'REJECT', observed: { threw, rows }, mismatches, agreed: mismatches.length === 0 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-col-cap-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const exactPad = OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes - Buffer.byteLength(JSON.stringify({ unitId: 'fit/C/1', pad: '', rows: [] }), 'utf8') - 1;
      const okCol = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', pad: 'x'.repeat(exactPad), rows: [] });
      let overErr = null;
      try { store.writePhysicalCollection('fit/C/2', { unitId: 'fit/C/2', pad: 'x'.repeat(exactPad + 1), rows: [] }); } catch (e) { overErr = String(e?.message ?? e); }
      const mismatches = [];
      if (okCol.byteLength > OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes) mismatches.push(`exactOver=${okCol.byteLength}`);
      if (!/COLLECTION_HEADER_CAP_EXCEEDED:fit\/C\/2/.test(overErr ?? '')) mismatches.push(`overErr=${overErr}`);
      cases.push({ id: 'collection-header-exact-cap-and-plus-1b', operation: 'collection_commit', phase: 'before_effect', kind: 'single', expectedOutcome: 'REJECT', observed: { exactBytes: okCol.byteLength, overErr }, mismatches, agreed: mismatches.length === 0 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // --- 9. Explicit interruption_restart (3 cases) & storage_pressure (1 case) ---
  for (const [id, stage] of [
    ['interruption-after-attempt-with-lock', 'attempt'],
    ['interruption-after-ack-with-lock', 'ack'],
    ['interruption-mid-cleanup-raw-retained-with-lock', 'cleanup'],
  ]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-int-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      store.acquireStudyLock({ unitId: 'fit-1', invocationId: 'inv-fm-int-01', packetSha256: pktSha });
      let prior1;
      if (stage === 'attempt') {
        const att = store.consumeUnitAttemptAtomic('fit-1', {
          invocationId: 'inv-fm-int-01', packetSha256: pktSha, receiptSha256: hash(receipt),
          startedAt: '2026-12-26T00:00:00.000Z', executionMode: 'SYNTHETIC_DRY_RUN',
        });
        prior1 = { batchId: 'fit-1', attemptSha256: att.sha256, transcriptSha256: '0'.repeat(64), finalizationSha256: '0'.repeat(64), observerAckSha256: '0'.repeat(64), observedPostAckMs: 0 };
      } else {
        prior1 = seedObservedPredecessor(store, 'fit-1', { packetSha256: pktSha, receipt, invocationId: 'inv-fm-int-01' });
        if (stage === 'cleanup') {
          const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
          w.writeRow(R0);
          w.close();
          store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [R0] });
        }
      }
      // Simulate process crash (lock intentionally NOT released) -> open fresh clean store
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      let reopenedErr = null;
      try {
        reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: pktSha, isDryRunForTestOnly: true, requiredOnDisk: true });
      } catch (e) { reopenedErr = String(e?.message ?? e); }
      let sentinelCalls = 0;
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost,
        workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL_STOP'); },
        clock: makeFakeClock(), invocationId: 'inv-fm-int-02', isDryRunForTestOnly: true,
      });
      const rawExists = stage === 'cleanup' ? fs.existsSync(path.join(dir, 'tmp-stdout/fit_C_1.stdout.ndjson')) : false;
      const mismatches = [];
      if (!/PREDECESSOR_STUDY_LOCK_UNRESOLVED:fit-1/.test(reopenedErr ?? '')) mismatches.push(`reopenedErr=${reopenedErr}`);
      if (!/STUDY_LOCK_HELD:fit-2/.test(fit2.error ?? '')) mismatches.push(`fit2Err=${fit2.error}`);
      if (fit2.attemptConsumed !== false) mismatches.push('fit2Consumed');
      if (sentinelCalls !== 0) mismatches.push(`sentinelCalls=${sentinelCalls}`);
      if (stage === 'cleanup' && (!rawExists || reopened.getEffectiveChargedBytes() < 200)) mismatches.push(`rawCleanupChargeFailed:${rawExists}:${reopened.getEffectiveChargedBytes()}`);
      cases.push({
        id, operation: stage === 'cleanup' ? 'raw_deletion_cleanup' : 'study_lock_release',
        phase: 'interruption_restart', kind: 'combined', expectedOutcome: 'REJECT',
        observed: { reopenedErr, fit2Error: fit2.error, fit2AttemptConsumed: fit2.attemptConsumed, sentinelCalls, rawExists, chargedStudyBytes: reopened.getEffectiveChargedBytes() },
        mismatches, agreed: mismatches.length === 0,
      });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  // Preserve the 4 KiB pressure case and exercise the original eight-root
  // workload with explicit space for the path-dependent reservation record.
  for (const [roots, fixtureCap, id] of [
    [7, 4096, 'cleanup-storage-pressure-4k'],
    [8, 4096 + RAW_RESERVATION_MAX_BYTES, 'cleanup-storage-pressure-with-uncertain-raw'],
  ]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-sp-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let errored = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) { errored = true; throw makeFsErr('EIO', 'UNLINK_EIO'); }
          return pinFx.fsOps.unlinkSync(p);
        },
        lstatSync: (p, opts) => {
          if (errored && rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) throw makeFsErr('EIO', 'PROBE_EIO');
          return opts !== undefined ? pinFx.fsOps.lstatSync(p, opts) : pinFx.fsOps.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, maxNewStudyBytes: fixtureCap, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: roots });
      rawTarget = w.absPath;
      w.writeRow(R0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [R0] });
      let dispErr = null;
      try { w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }); } catch (e) { dispErr = String(e?.message ?? e); }
      let capErr = null;
      try { store.reserveBytes(fixtureCap, 'OVER_CAP_WITH_UNCERTAIN_RAW'); } catch (e) { capErr = String(e?.message ?? e); }
      const mismatches = [];
      if (!errored || store.getUncertainRawReservedBytes() !== roots * 405) mismatches.push('missing unlink fault or lost raw floor');
      if (!/STDOUT_UNLINK_UNCERTAIN/.test(dispErr ?? '')) mismatches.push(`dispErr=${dispErr}`);
      if (!/STORAGE_CAP_EXCEEDED:OVER_CAP_WITH_UNCERTAIN_RAW/.test(capErr ?? '')) mismatches.push(`capErr=${capErr}`);
      cases.push({
        id, operation: 'raw_deletion_cleanup', phase: 'after_effect', kind: 'combined',
        expectedOutcome: 'REJECT', observed: { dispErr, capErr, uncertainRawReservedBytes: store.getUncertainRawReservedBytes() }, mismatches, agreed: mismatches.length === 0,
      });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // --- 9b. P11 durable reservation omission & EIO checks across restart ---
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-p11-res-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let errored = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => { if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) { errored = true; throw makeFsErr('EIO', 'PRE_UNLINK_EIO'); } return pinFx.fsOps.unlinkSync(p); },
        lstatSync: (p, opts) => { if (errored && rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) throw makeFsErr('ENOENT', 'MISLEADING_ENOENT'); return opts !== undefined ? pinFx.fsOps.lstatSync(p, opts) : pinFx.fsOps.lstatSync(p); },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(R0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [R0] });
      try { w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }); } catch { /* expected */ }

      const reopenedClean = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const actualDisk = reopenedClean.getTotalBytesUsed();
      const omitBothFs = {
        ...fs,
        readdirSync: (p, opts) => {
          const rp = path.resolve(String(p));
          if (rp === path.join(dir, 'storage-reservations')) return [];
          const list = opts !== undefined ? fs.readdirSync(p, opts) : fs.readdirSync(p);
          if (rp === path.dirname(w.absPath)) return list.filter(ent => (typeof ent === 'string' ? ent : ent.name) !== path.basename(w.absPath));
          return list;
        },
      };
      const reopenedOmit = createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: omitBothFs });
      const resOmit = reopenedOmit.getUncertainRawReservedBytes();
      let capErr = null;
      try { reopenedOmit.reserveBytes(CONFIRMATORY_LIMITS.maxCumulativeStudyBytes - actualDisk + 1, 'OVER_CAP_1B'); } catch (e) { capErr = String(e?.message ?? e); }
      const ok = resOmit === 2025 && /STORAGE_CAP_EXCEEDED:OVER_CAP_1B/.test(capErr ?? '');
      cases.push({
        id: 'cleanup-p11-reopen-omit-raw-and-res-dir-blocks-cap-plus-1b', operation: 'raw_deletion_cleanup', phase: 'interruption_restart', kind: 'combined',
        expectedOutcome: 'REJECT', observed: { resOmit, actualDisk, capErr }, mismatches: ok ? [] : [`resOmit=${resOmit}:capErr=${capErr}`], agreed: ok,
      });

      const eioResFs = {
        ...fs,
        readdirSync: (p, opts) => {
          if (path.resolve(String(p)) === path.join(dir, 'storage-reservations')) throw makeFsErr('EIO', 'RES_DIR_EIO');
          return opts !== undefined ? fs.readdirSync(p, opts) : fs.readdirSync(p);
        },
      };
      let eioErr = null;
      try { createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: eioResFs }).getUncertainRawReservedBytes(); } catch (e) { eioErr = String(e?.message ?? e); }
      const eioOk = /RES_DIR_EIO/.test(eioErr ?? '');
      cases.push({
        id: 'cleanup-p11-reopen-res-dir-eio-fails-closed', operation: 'raw_deletion_cleanup', phase: 'interruption_restart', kind: 'single',
        expectedOutcome: 'REJECT', observed: { eioErr }, mismatches: eioOk ? [] : [`eioErr=${eioErr}`], agreed: eioOk,
      });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // --- 10. All remaining 5 transition positive controls + fit reconstruction (+/-) + partial offline & admitted marker ---
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-all-tr-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: pktSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: (u) => makeGoodOutcome(u, { withFitSeg: true }),
        clock: makeFakeClock(), invocationId: 'inv-fm-tr-f1', isDryRunForTestOnly: true,
      });
      const pF1 = priorFromResultHelper('fit-1', fit1);
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', pF1), priorBatchEvidence: pF1,
        store, hostProbe: makeGoodHost, workerLauncher: (u) => makeGoodOutcome(u, { withFitSeg: true }),
        clock: makeFakeClock(), invocationId: 'inv-fm-tr-f2', isDryRunForTestOnly: true,
      });
      const pF2 = priorFromResultHelper('fit-2', fit2);
      const recon = store.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: pktSha, isDryRunForTestOnly: true });
      const reconOk = recon.reconstructedFitC.sampleCount === 4020 && recon.reconstructedFitV.sampleCount === 4020;
      cases.push({
        id: 'fit-reconstruction-positive-control', operation: 'transitions_and_controls', phase: 'after_effect', kind: 'positive_control',
        expectedOutcome: 'ACCEPT', observed: { sampleC: recon.reconstructedFitC.sampleCount, sampleV: recon.reconstructedFitV.sampleCount },
        mismatches: reconOk ? [] : ['badReconCounts'], agreed: reconOk,
      });

      const reconPhys = buildConfirmatoryPhysicalPlan(design, {
        pooledFitTotalMeanMsByFamily: {
          C: recon.reconstructedFitC.totalMeanMs,
          V: recon.reconstructedFitV.totalMeanMs,
        },
      });
      const ho1Units = reconPhys.heldoutUnits.filter(u => u.batchId === 'heldout-1');
      const ho2Units = reconPhys.heldoutUnits.filter(u => u.batchId === 'heldout-2');
      const ho3Units = reconPhys.heldoutUnits.filter(u => u.batchId === 'heldout-3');
      const ho1 = runConfirmatoryPhysicalBatch({
        batchId: 'heldout-1', units: ho1Units, design, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('fit-2', 'heldout-1', pF2), priorBatchEvidence: pF2,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-fm-tr-h1', isDryRunForTestOnly: true,
      });
      const pH1 = priorFromResultHelper('heldout-1', ho1);
      const ho2 = runConfirmatoryPhysicalBatch({
        batchId: 'heldout-2', units: ho2Units, design, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('heldout-1', 'heldout-2', pH1), priorBatchEvidence: pH1,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-fm-tr-h2', isDryRunForTestOnly: true,
      });
      const pH2 = priorFromResultHelper('heldout-2', ho2);
      const ho3 = runConfirmatoryPhysicalBatch({
        batchId: 'heldout-3', units: ho3Units, design, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('heldout-2', 'heldout-3', pH2), priorBatchEvidence: pH2,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-fm-tr-h3', isDryRunForTestOnly: true,
      });
      const pH3 = priorFromResultHelper('heldout-3', ho3);
      const c1 = makeFakeClock();
      let c1Calls = 0;
      const off1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: offPlan, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', pH3), priorBatchEvidence: pH3,
        store, enginePredict: () => { c1Calls++; c1.advance(120000); return { status: 'SUCCESS', metrics: makeValidMetrics() }; },
        clock: c1, invocationId: 'inv-fm-tr-o1', isDryRunForTestOnly: true,
      });
      const pO1 = priorFromResultHelper('offline-1', off1);
      const c2 = makeFakeClock();
      let c2Calls = 0;
      const seenRoleBefore = new Set(off1.processedRoleKeys);
      const off2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: offPlan, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', pO1), priorBatchEvidence: pO1,
        store: createConfirmatoryStore({ studyDir: dir, allowCreate: false }),
        enginePredict: () => { c2Calls++; c2.advance(300000); return { status: 'SUCCESS', metrics: makeValidMetrics() }; },
        clock: c2, invocationId: 'inv-fm-tr-o2', isDryRunForTestOnly: true,
      });
      const dupes = Array.isArray(off2.processedRoleKeys) ? off2.processedRoleKeys.filter(k => seenRoleBefore.has(k)) : [];

      for (const [trId, res] of [
        ['positive-control-fit2-to-heldout1', ho1],
        ['positive-control-heldout1-to-heldout2', ho2],
        ['positive-control-heldout2-to-heldout3', ho3],
        ['positive-control-heldout3-to-offline1', off1],
      ]) {
        const ok = res.status === 'VERIFIED_COMPLETED' && res.eligibleForContinuation === true;
        cases.push({ id: trId, operation: 'transitions_and_controls', phase: 'after_effect', kind: 'positive_control', expectedOutcome: 'ACCEPT', observed: { status: res.status, eligible: res.eligibleForContinuation, error: res.error ?? null }, mismatches: ok ? [] : [`status=${res.status}:err=${res.error ?? null}`], agreed: ok });
      }
      const o2Ok = off2.status === 'VERIFIED_COMPLETED' && c1Calls === 2 && off2.skippedCount === 2 && c2Calls === 1 && dupes.length === 0;
      cases.push({
        id: 'positive-control-offline1-to-offline2-partial-no-dupe', operation: 'transitions_and_controls', phase: 'after_effect', kind: 'positive_control',
        expectedOutcome: 'ACCEPT', observed: { status: off2.status, error: off2.error ?? null, c1Calls, skipped: off2.skippedCount, c2Calls, dupes: dupes.length },
        mismatches: o2Ok ? [] : [`partialResumeMismatch:status=${off2.status}:err=${off2.error ?? null}:c1=${c1Calls}:skip=${off2.skippedCount}:c2=${c2Calls}:dupes=${dupes.length}`], agreed: o2Ok,
      });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-fr-neg-'));
    try {
      let ackRenamed = false;
      const fsOps = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) { ackRenamed = true; throw makeFsErr('EIO', 'SIMULATED_IO_AFTER_ACK_RENAME'); }
        },
        lstatSync: (p, opts) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_OBS');
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
        unlinkSync: (p) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) throw makeFsErr('ENOENT', 'ENOENT_UNLINK');
          return fs.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps });
      runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: pktSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: (u) => makeGoodOutcome(u, { withFitSeg: true }),
        clock: makeFakeClock(), invocationId: 'inv-fm-frn-01', isDryRunForTestOnly: true,
      });
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      let err = null;
      try { reopened.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: pktSha, isDryRunForTestOnly: true }); } catch (e) { err = String(e?.message ?? e); }
      const ok = /PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK:fit-1|PREDECESSOR_FINALIZATION_CONFLICT:fit-1/.test(err ?? '');
      cases.push({ id: 'fit-reconstruction-negative-p9-failure-a', operation: 'transitions_and_controls', phase: 'after_effect', kind: 'combined', expectedOutcome: 'REJECT', observed: { err }, mismatches: ok ? [] : [`err=${err}`], agreed: ok });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fm-adm-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: pktSha, receipt, invocationId: 'inv-fm-adm-h3' });
      const firstRoleKey = offPlan.batches[0].records[0].roleKey;
      store.writeAdmittedRoleMarker(firstRoleKey, { slotId: 'offline-1', invocationId: 'inv-fm-adm-crash', packetSha256: pktSha });
      let calls = 0;
      const off1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: offPlan, packetSha256: pktSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store, enginePredict: () => { calls++; return { status: 'SUCCESS', metrics: makeValidMetrics() }; },
        clock: makeFakeClock(), invocationId: 'inv-fm-adm-01', isDryRunForTestOnly: true,
      });
      const ok = off1.status === 'REJECTED_PREFLIGHT' && off1.attemptConsumed === false && calls === 0;
      cases.push({
        id: 'offline-interrupted-admitted-marker-no-retry', operation: 'transitions_and_controls', phase: 'interruption_restart', kind: 'single',
        expectedOutcome: 'REJECT', observed: { status: off1.status, error: off1.error, attemptConsumed: off1.attemptConsumed, calls },
        mismatches: ok ? [] : [`status=${off1.status}:calls=${calls}`], agreed: ok,
      });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  function priorFromResultHelper(batchId, res) {
    return {
      batchId,
      attemptSha256: res.attemptSha256,
      transcriptSha256: res.transcriptSha256,
      finalizationSha256: res.finalizationSha256,
      observerAckSha256: res.observerAckSha256,
      continuationGrantSha256: res.continuationGrantSha256,
      observedPostAckMs: res.observedPostAckElapsedMs,
    };
  }

  // Summary counts
  const byOperation = {};
  const byPhase = {};
  const byKind = {};
  for (const c of cases) {
    byOperation[c.operation] = (byOperation[c.operation] ?? 0) + 1;
    byPhase[c.phase] = (byPhase[c.phase] ?? 0) + 1;
    byKind[c.kind] = (byKind[c.kind] ?? 0) + 1;
  }
  const disagreements = cases.filter(c => !c.agreed).length;

  return {
    format: 'RL_SV_CONFIRMATORY_OFFLINE_FAULT_MATRIX_R1',
    runAt: new Date().toISOString(),
    totalCases: cases.length,
    agreedCases: cases.length - disagreements,
    disagreements,
    byOperation,
    byPhase,
    byKind,
    excludedCases: [
      { category: 'power_loss_mid_os_page_flush', reason: 'Cannot be faithfully simulated inside single-process Node.js without VM/block-device fault injection; covered only up to rename/fsync boundary.' },
      { category: 'real_win32_file_share_read_kernel_enforcement', reason: 'Native Windows pin provider is unqualified and disconnected; synthetic JS pin fixture models the API contract only.' },
      { category: 'physical_workload_and_v6_subprocess_crashes', reason: 'Live V6 launcher and physical captures are forbidden in source-only remediation.' },
      { category: 'cross_process_concurrent_sigkill_races', reason: 'Covered functionally via single-process study.lock.json contention, retained-lock restart rejection, and admitted/ unresolved marker tests; true multi-PID OS scheduling races deferred to live integration qualification.' },
    ],
    cases,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = runOfflineFaultMatrix();
  const outPath = path.join(HERE, 'fault-matrix.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    totalCases: report.totalCases,
    agreedCases: report.agreedCases,
    disagreements: report.disagreements,
    byOperation: report.byOperation,
    byPhase: report.byPhase,
    byKind: report.byKind,
    excludedCount: report.excludedCases.length,
    outPath,
  }, null, 2));
  if (report.disagreements > 0) {
    console.error('DISAGREEMENTS:', JSON.stringify(report.cases.filter(c => !c.agreed), null, 2));
    process.exit(1);
  }
}

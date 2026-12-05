/**
 * Deterministic synthetic, behavioral-equivalence, adversarial-precedence, byte-cap,
 * and one-shot CLI test suite for Part A Telemetry-Only Diagnosis.
 *
 * Uses ONLY explicit disposable immutable in-memory receipt fixtures; never reads
 * live on-disk calibration/region-lab/approval.timing-feasibility-r2.json and never
 * spawns any native process or writes into live repository output directories.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import test from 'node:test';

import { TIMING_R2_SHA } from '../lib/timing-r2-core.mjs';
import { Win32JobBrokerClientV4 } from '../lib/timing-r2-win32-broker-client-v4.mjs';
import { runStageBPhase1SequentialR2 } from '../lib/timing-r2-stage-b-runner.mjs';
import {
  DIAG_PART_A_SCHEMA_VERSION,
  DiagnosticWireCapturingBrokerClientV4,
  WIN32_ERROR_UNAVAILABLE_PROVENANCE,
  classifyPartADiagnosticSessionR2,
  inspectDecodedStdoutLineEnding,
  inspectRawVerifyReplyR2,
  runDiagnosticPartAPhase1R2,
} from '../lib/timing-r2-diag-part-a-observer.mjs';
import {
  DIAG_PART_A_FULL_ALLOWLIST,
  DIAG_PART_A_PACKET_FORMAT_V2,
  DIAG_PART_A_PACKET_FORMAT_V3,
  DIAG_PART_A_RECEIPT_FORMAT,
  computeDiagnosticClosureInventorySha256,
  executeDiagnosticPartACliR2,
} from '../timing-feasibility-r2-stage-b-v7-diag-part-a.mjs';

const DISPOSABLE_STAGE_A_RECEIPT = Object.freeze({
  proposalSha256: TIMING_R2_SHA,
  stageAEngineeringAuthorized: true,
  stageBCompilationAndNativeAuthorized: false,
  stageCPhysicalMeasurementAuthorized: false,
});

const FROZEN_HELPER_SHA = 'f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94';
const FROZEN_BROKER_SHA = '2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207';
const TIME_ORIGIN = 1_796_224_292_343.893;

function createVirtualClock(startMs = 688.6) {
  let nowMs = startMs;
  let nextId = 0;
  let pumping = false;
  const timers = new Map();

  const pump = () => {
    if (pumping) return;
    pumping = true;
    queueMicrotask(async () => {
      try {
        while (timers.size > 0) {
          await new Promise((r) => setImmediate(r));
          if (timers.size === 0) break;
          let earliest = null;
          for (const t of timers.values()) {
            if (!earliest || t.dueAt < earliest.dueAt || (t.dueAt === earliest.dueAt && t.id < earliest.id)) {
              earliest = t;
            }
          }
          if (!earliest) break;
          timers.delete(earliest.id);
          if (earliest.dueAt > nowMs) nowMs = earliest.dueAt;
          earliest.fn();
        }
      } finally {
        pumping = false;
        if (timers.size > 0) pump();
      }
    });
  };

  return {
    now: () => nowMs,
    advance: (ms) => {
      nowMs += ms;
    },
    setTimer: (fn, ms) => {
      const id = ++nextId;
      const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
      timers.set(id, { id, dueAt: nowMs + delay, fn });
      pump();
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
  };
}

function createFakeBrokerV4Process({
  mode = 'power-status-v2',
  helperSha = FROZEN_HELPER_SHA,
  advanceClock,
  sampleBehavior = () => ({}),
  chunkSize = null,
  wireSuffix = '\n',
  padJsonWhitespace = false,
  emitRawHook = null,
}) {
  const child = new EventEmitter();
  child.pid = 74100;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  const activeJobs = new Map();
  let jobSeq = 0;
  let closed = false;
  let rx = '';
  const helloTick = 100_000;
  const freq = 10_000_000;

  const serializeObj = (obj) => {
    if (!padJsonWhitespace) return JSON.stringify(obj);
    return JSON.stringify(obj, null, 0).replace(/,/g, ' , ').replace(/:/g, ' : ');
  };

  const emitRawBytes = (buf) => {
    if (closed) return;
    queueMicrotask(() => {
      if (closed) return;
      if (Number.isSafeInteger(chunkSize) && chunkSize > 0 && buf.length > chunkSize) {
        for (let i = 0; i < buf.length; i += chunkSize) {
          child.stdout.emit('data', buf.subarray(i, Math.min(buf.length, i + chunkSize)));
        }
      } else {
        child.stdout.emit('data', buf);
      }
    });
  };

  const emitObj = (obj, customSuffix = wireSuffix) => {
    const rawStr = serializeObj(obj) + customSuffix;
    emitRawBytes(Buffer.from(rawStr, 'utf8'));
  };

  const handleLine = (line) => {
    const msg = JSON.parse(line);
    if (typeof emitRawHook === 'function') {
      const handled = emitRawHook({ msg, emitRawBytes, emitObj, activeJobs, child });
      if (handled === true) return;
    }

    if (msg.type === 'hello') {
      advanceClock(0.4);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        type: 'hello-ack',
        protocolVersion: 5,
        brokerVersion: 4,
        emergencyCleanupProofSupported: true,
        mode,
        pinnedHelperSha256: helperSha,
        sessionId: msg.sessionId,
        brokerPid: child.pid,
        brokerHelloTick: helloTick,
        brokerTickFrequency: freq,
      });
      return;
    }

    if (msg.type === 'set-cleanup-cutoff') {
      advanceClock(0.2);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        expiredBeforeReceipt: false,
        brokerCutoffTicks: helloTick + freq * 5,
      });
      return;
    }

    if (msg.type === 'launch') {
      const sampleIdx = jobSeq;
      const jobId = `job-${++jobSeq}`;
      const pid = 9100 + jobSeq;
      activeJobs.set(jobId, {
        jobId,
        sampleIdx,
        pid,
        scopeId: msg.scopeId,
        verifyCalls: 0,
      });
      advanceClock(sampleIdx === 0 ? 50.0 : 2.5);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        state: 'suspended',
        jobId,
        scopeId: msg.scopeId,
        pid,
        identityToken: `stageb-p1-session:${jobId}:${pid}`,
        preExecutionBound: true,
        survivesWorkerTermination: true,
      });
      return;
    }

    if (msg.type === 'resume') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({ reqId: msg.reqId, ok: false, reason: 'UNKNOWN_OR_CLOSED_JOB' });
        return;
      }
      advanceClock(job.sampleIdx === 0 ? 10.6 : 1.4);
      emitObj({ reqId: msg.reqId, ok: true, state: 'running', jobId: msg.jobId, pid: job.pid });

      const behavior = sampleBehavior(job.sampleIdx, job) ?? {};
      if (behavior.hangJobExit === true) {
        return; // never emit job-exited to exercise HOST_QUERY_TIMEOUT!
      }
      queueMicrotask(() => {
        advanceClock(behavior.execMs ?? 34.2);
        const stdout = behavior.stdout ?? 'Online\n';
        const stderr = behavior.stderr ?? '';
        const ev = {
          type: 'job-exited',
          jobId: job.jobId,
          scopeId: job.scopeId,
          pid: job.pid,
          exitCode: behavior.exitCode ?? 0,
          stdout,
          stderr,
          outputBytes: Buffer.byteLength(stdout + stderr, 'utf8'),
          outputBudgetExceeded: behavior.outputBudgetExceeded === true,
        };
        emitObj(ev);
        if (behavior.emitDuplicateJobExited === true) {
          emitObj(ev);
        }
      });
      return;
    }

    if (msg.type === 'terminate') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({ reqId: msg.reqId, ok: true, jobId: msg.jobId, alreadyClosed: true });
        return;
      }
      advanceClock(0.8);
      emitObj({ reqId: msg.reqId, ok: true, jobId: msg.jobId, terminated: true, inBudget: true });
      return;
    }

    if (msg.type === 'verify') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({
          reqId: msg.reqId,
          ok: false,
          exited: false,
          verified: false,
          descendantsChecked: false,
          rootExited: false,
          remainingPids: [],
          reason: 'UNKNOWN_OR_CLOSED_JOB',
        });
        return;
      }
      job.verifyCalls += 1;
      const behavior = sampleBehavior(job.sampleIdx, job) ?? {};
      const custom = typeof behavior.onVerify === 'function' ? behavior.onVerify({ reqId: msg.reqId, job }) : null;
      if (custom) {
        if (custom.hangVerify === true) return; // never reply to exercise verify timeout!
        advanceClock(custom.delayMs ?? 0.8);
        if (custom.closeJob === true) activeJobs.delete(msg.jobId);
        if (typeof custom.rawBuffer !== 'undefined') {
          emitRawBytes(custom.rawBuffer);
        } else {
          emitObj(custom.reply);
        }
        return;
      }
      advanceClock(0.8);
      activeJobs.delete(msg.jobId);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        jobId: msg.jobId,
        exited: true,
        verified: true,
        descendantsChecked: true,
        rootExited: true,
        assignedCount: 0,
        remainingPids: [],
        reason: null,
      });
      return;
    }

    if (msg.type === 'shutdown') {
      const unresolved = activeJobs.size;
      const empty = unresolved === 0;
      activeJobs.clear();
      advanceClock(1.0);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        shutdown: true,
        expiredBeforeOrDuringShutdown: false,
        inBudgetVerified: empty,
        allVerifiedEmpty: empty,
        unresolvedCount: unresolved,
      });
      queueMicrotask(() => {
        if (!closed) {
          closed = true;
          child.emit('close', 0, null);
        }
      });
    }
  };

  child.stdin = {
    write(chunk) {
      if (closed) return;
      rx += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      let nl;
      while ((nl = rx.indexOf('\n')) !== -1) {
        const line = rx.slice(0, nl).replace(/\r$/, '');
        rx = rx.slice(nl + 1);
        if (line.length > 0) handleLine(line);
      }
    },
    end() {
      if (!closed) {
        closed = true;
        queueMicrotask(() => child.emit('close', 0, null));
      }
    },
    destroy() {
      this.end();
    },
  };

  return child;
}

async function runSyntheticPhase1({
  captureOn,
  sampleBehavior,
  readMemory = () => ({ availableMiB: 2080, logicalCpus: 12 }),
  maxDiagnosticWireLogBytes = 1_048_576,
  chunkSize = null,
  wireSuffix = '\n',
  padJsonWhitespace = false,
  emitRawHook = null,
  useDirectRunnerWithoutAbortSignal = false,
}) {
  const clock = createVirtualClock(688.6);
  let brokerSpawns = 0;

  const makeTransport = (mode, expectedHelperBinarySha256) =>
    createFakeBrokerV4Process({
      mode,
      helperSha: expectedHelperBinarySha256,
      advanceClock: clock.advance,
      sampleBehavior,
      chunkSize,
      wireSuffix,
      padJsonWhitespace,
      emitRawHook,
    });

  if (captureOn && !useDirectRunnerWithoutAbortSignal) {
    const out = await runDiagnosticPartAPhase1R2({
      receipt: DISPOSABLE_STAGE_A_RECEIPT,
      helperBinarySha256: FROZEN_HELPER_SHA,
      samplerKind: 'synthetic',
      readMemory,
      now: clock.now,
      timeOrigin: TIME_ORIGIN,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      maxDiagnosticWireLogBytes,
      createObserverClient: ({ mode, receipt, expectedHelperBinarySha256, maxDiagnosticWireLogBytes: capBytes, onDiagnosticStop }) => {
        brokerSpawns += 1;
        return new DiagnosticWireCapturingBrokerClientV4({
          receipt,
          mode,
          expectedHelperBinarySha256,
          maxDiagnosticWireLogBytes: capBytes,
          onDiagnosticStop,
          now: clock.now,
          timeOrigin: TIME_ORIGIN,
          setTimer: clock.setTimer,
          clearTimer: clock.clearTimer,
          syntheticTransport: true,
          transportFactory: () => makeTransport(mode, expectedHelperBinarySha256),
        });
      },
    });
    return { phase1Result: out.phase1Result, diag: out.diagnosticReport, brokerSpawns };
  }

  let observerClient = null;
  const phase1Result = await runStageBPhase1SequentialR2({
    receipt: DISPOSABLE_STAGE_A_RECEIPT,
    helperBinarySha256: FROZEN_HELPER_SHA,
    samplerKind: 'synthetic',
    readMemory,
    now: clock.now,
    timeOrigin: TIME_ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    createBrokerClient: ({ mode, receipt, expectedHelperBinarySha256 }) => {
      brokerSpawns += 1;
      const ClientCtor = captureOn ? DiagnosticWireCapturingBrokerClientV4 : Win32JobBrokerClientV4;
      const client = new ClientCtor({
        receipt,
        mode,
        expectedHelperBinarySha256,
        maxDiagnosticWireLogBytes,
        now: clock.now,
        timeOrigin: TIME_ORIGIN,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
        syntheticTransport: true,
        transportFactory: () => makeTransport(mode, expectedHelperBinarySha256),
      });
      observerClient = captureOn ? client : null;
      return client;
    },
  });

  const diag = observerClient ? observerClient.buildDiagnosticSessionReport({ phase1Result, phases2And3Executed: false }) : null;
  return { phase1Result, diag, brokerSpawns };
}

test('DA-1: passive Buffer tap measures exact wire bytes on fragmented whitespace-padded CRLF frames and captures raw reply BEFORE normalization', async () => {
  const { phase1Result, diag } = await runSyntheticPhase1({
    captureOn: true,
    chunkSize: 5, // arbitrary 5-byte Buffer fragmentation including splitting \r\n!
    wireSuffix: '\r\n',
    padJsonWhitespace: true,
    sampleBehavior: (idx) => {
      if (idx === 0) return { stdout: 'Online\r\n' };
      if (idx === 1) return { stdout: 'Online\n' };
      if (idx === 2) return { stdout: 'Online' };
      if (idx === 4) {
        return {
          stdout: 'Online\n',
          onVerify: ({ reqId, job }) => {
            if (job.verifyCalls === 1) {
              // Exact C# Broker V4 JOB_QUERY_FAILED wire shape: omits assignedCount and omits win32Error
              return {
                closeJob: false,
                reply: {
                  reqId,
                  ok: true,
                  jobId: job.jobId,
                  exited: false,
                  verified: false,
                  descendantsChecked: false,
                  rootExited: false,
                  remainingPids: [job.pid],
                  reason: 'JOB_QUERY_FAILED',
                },
              };
            }
            return null;
          },
        };
      }
      return {};
    },
  });

  assert.equal(phase1Result.completedCount, 5);
  assert.equal(diag.classification.classification, 'H3_JOB_QUERY_FAILED_OBSERVED');

  // Verify decoded child stdout line endings vs wire JSON bytes
  assert.equal(diag.sampleTelemetry[0].jobExitedEvent.stdoutLineEndingObserved, 'CRLF');
  assert.equal(diag.sampleTelemetry[0].jobExitedEvent.decodedStdoutBytes, 8);
  assert.equal(diag.sampleTelemetry[1].jobExitedEvent.stdoutLineEndingObserved, 'LF');
  assert.equal(diag.sampleTelemetry[1].jobExitedEvent.decodedStdoutBytes, 7);
  assert.equal(diag.sampleTelemetry[2].jobExitedEvent.stdoutLineEndingObserved, 'NONE');
  assert.equal(diag.sampleTelemetry[2].jobExitedEvent.decodedStdoutBytes, 6);
  assert.equal(inspectDecodedStdoutLineEnding(''), 'EMPTY');

  // Verify exact Buffer wire byte measurement vs reconstructed JSON.stringify length
  const iv = diag.sampleTelemetry[4].initialVerify;
  assert.equal(iv.reqId, 16);
  const compactReconstructedBytes = Buffer.byteLength(JSON.stringify(iv.rawReplyBeforeNormalization), 'utf8');
  assert.equal(iv.wireLineTrimmedBytes > compactReconstructedBytes, true, 'wireLineTrimmedBytes must reflect padded original Buffer bytes');
  assert.equal(iv.wireFrameRawBytes, iv.wireLineTrimmedBytes + 2, 'wireFrameRawBytes includes exact CRLF (2 bytes)');

  // Raw capture BEFORE normalization preserves absent assignedCount, while derivedProof normalizes assignedCount:null & verifiedAt
  assert.equal(Object.prototype.hasOwnProperty.call(iv.rawReplyBeforeNormalization, 'assignedCount'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(iv.rawReplyBeforeNormalization, 'verifiedAt'), false);
  assert.equal(iv.derivedProof.assignedCount, null);
  assert.equal(typeof iv.derivedProof.verifiedAt, 'number');

  // Honest missing win32Error provenance (NEVER coerced to 0)
  assert.equal(iv.win32Error, null);
  assert.equal(iv.win32ErrorProvenance, WIN32_ERROR_UNAVAILABLE_PROVENANCE);
  assert.equal(diag.classification.win32Error, null);
  assert.equal(diag.classification.win32ErrorProvenance, WIN32_ERROR_UNAVAILABLE_PROVENANCE);
});

test('DA-2: strict behavioral equivalence (capture OFF vs capture ON) across 30-clean, H1-compatible, H2, H3, pre-cleanup, and OTHER scenarios', async () => {
  const scenarios = [
    {
      name: '30_clean_inconclusive',
      expectedClass: 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES',
      sampleBehavior: () => ({}),
    },
    {
      name: 'H1_compatible_root_only_snapshot',
      expectedClass: 'H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT',
      sampleBehavior: (idx) =>
        idx !== 4
          ? {}
          : {
              onVerify: ({ reqId, job }) =>
                job.verifyCalls === 1
                  ? {
                      closeJob: false,
                      reply: {
                        reqId,
                        ok: true,
                        jobId: job.jobId,
                        exited: false,
                        verified: true,
                        descendantsChecked: true,
                        rootExited: true,
                        assignedCount: 1,
                        remainingPids: [job.pid],
                        reason: 'OWNED_TREE_REMAINS',
                      },
                    }
                  : null,
            },
    },
    {
      name: 'H2_non_root_process',
      expectedClass: 'H2_NON_ROOT_PROCESS_OBSERVED',
      sampleBehavior: (idx) =>
        idx !== 4
          ? {}
          : {
              onVerify: ({ reqId, job }) =>
                job.verifyCalls === 1
                  ? {
                      closeJob: false,
                      reply: {
                        reqId,
                        ok: true,
                        jobId: job.jobId,
                        exited: false,
                        verified: true,
                        descendantsChecked: true,
                        rootExited: true,
                        assignedCount: 1,
                        remainingPids: [99999],
                        reason: 'OWNED_TREE_REMAINS',
                      },
                    }
                  : null,
            },
    },
    {
      name: 'H3_job_query_failed',
      expectedClass: 'H3_JOB_QUERY_FAILED_OBSERVED',
      sampleBehavior: (idx) =>
        idx !== 4
          ? {}
          : {
              onVerify: ({ reqId, job }) =>
                job.verifyCalls === 1
                  ? {
                      closeJob: false,
                      reply: {
                        reqId,
                        ok: true,
                        jobId: job.jobId,
                        exited: false,
                        verified: false,
                        descendantsChecked: false,
                        rootExited: false,
                        remainingPids: [job.pid],
                        reason: 'JOB_QUERY_FAILED',
                      },
                    }
                  : null,
            },
    },
    {
      name: 'pre_cleanup_failure_force_true',
      expectedClass: 'PRE_CLEANUP_OR_INVALID_SAMPLE_BEFORE_VERIFY',
      sampleBehavior: (idx) => (idx === 4 ? { exitCode: 1, stdout: '', stderr: 'ERROR:GET_SYSTEM_POWER_STATUS:5\n' } : {}),
    },
    {
      name: 'other_root_exited_false',
      expectedClass: 'OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY',
      sampleBehavior: (idx) =>
        idx !== 4
          ? {}
          : {
              onVerify: ({ reqId, job }) =>
                job.verifyCalls === 1
                  ? {
                      closeJob: false,
                      reply: {
                        reqId,
                        ok: true,
                        jobId: job.jobId,
                        exited: false,
                        verified: true,
                        descendantsChecked: true,
                        rootExited: false,
                        assignedCount: 1,
                        remainingPids: [job.pid],
                        reason: 'OWNED_TREE_REMAINS',
                      },
                    }
                  : null,
            },
    },
  ];

  for (const sc of scenarios) {
    const off = await runSyntheticPhase1({ captureOn: false, sampleBehavior: sc.sampleBehavior });
    const on = await runSyntheticPhase1({ captureOn: true, sampleBehavior: sc.sampleBehavior });

    assert.equal(on.brokerSpawns, 1, `${sc.name}: must spawn exactly 1 broker`);
    assert.equal(off.brokerSpawns, on.brokerSpawns);
    assert.equal(on.phase1Result.completedCount, off.phase1Result.completedCount, `${sc.name}: completedCount`);
    assert.equal(on.phase1Result.overlaps, off.phase1Result.overlaps, `${sc.name}: overlaps`);
    assert.equal(on.phase1Result.operationalFailures, off.phase1Result.operationalFailures, `${sc.name}: operationalFailures`);
    assert.equal(on.phase1Result.abortedReason, off.phase1Result.abortedReason, `${sc.name}: abortedReason`);
    assert.equal(on.phase1Result.unresolvedContainers, off.phase1Result.unresolvedContainers, `${sc.name}: unresolvedContainers`);
    assert.equal(on.phase1Result.cleanupProof.cleanupComplete, off.phase1Result.cleanupProof.cleanupComplete);
    assert.equal(on.phase1Result.brokerShutdown.exitCode, off.phase1Result.brokerShutdown.exitCode);
    assert.equal(on.phase1Result.brokerShutdown.protocolFault, off.phase1Result.brokerShutdown.protocolFault);
    assert.equal(on.phase1Result.brokerShutdown.reply.reqId, off.phase1Result.brokerShutdown.reply.reqId, `${sc.name}: exact RPC reqId count`);
    assert.deepEqual(on.phase1Result.samplerClose.faults, off.phase1Result.samplerClose.faults);
    assert.deepEqual(
      on.phase1Result.samples.map((s) => ({ v: s.valid, r: s.reasons, c: s.cleanupComplete, p: s.acPower })),
      off.phase1Result.samples.map((s) => ({ v: s.valid, r: s.reasons, c: s.cleanupComplete, p: s.acPower })),
      `${sc.name}: per-sample validity/reasons/cleanup/acPower equivalence`,
    );

    assert.equal(on.diag.schemaVersion, DIAG_PART_A_SCHEMA_VERSION);
    assert.equal(on.diag.classification.classification, sc.expectedClass, `${sc.name}: classification`);
    assert.equal(on.diag.classification.provesSpontaneousDrain, false);
    assert.equal(on.diag.classification.claimsV7FailureVanished, false);
    assert.equal(on.diag.classification.stageBPassed, false);
    assert.equal(on.diag.classification.performanceAcceptanceEvidence, false);
    assert.equal(on.diag.classification.prescribesSpeculativeFix, false);
    assert.equal(on.diag.sessionTelemetry.timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence, true);

    if (sc.name === 'pre_cleanup_failure_force_true') {
      const s4 = on.diag.sampleTelemetry[4];
      assert.equal(s4.initialForce.value, true);
      assert.equal(s4.initialForce.provenance, 'derived_from_first_cleanup_call_terminateOwnedTree');
      assert.equal(s4.preCleanupReasons.directPreCleanupReasonsAvailable, false);
      assert.equal(s4.initialVerify, null);
      assert.equal(s4.forcedTerminate.reqId, 16);
      assert.equal(s4.postTerminateVerify.reqId, 17);
      assert.equal(on.phase1Result.brokerShutdown.reply.reqId, 19);
    }
    if (sc.name === 'H1_compatible_root_only_snapshot') {
      const s4 = on.diag.sampleTelemetry[4];
      assert.equal(s4.initialForce.value, false);
      assert.equal(s4.initialForce.provenance, 'derived_from_first_cleanup_call_verifyExited');
      assert.equal(s4.forcedEscalation.escalated, true);
      assert.equal(s4.forcedEscalation.cause, 'INITIAL_VERIFY_NON_AFFIRMATIVE');
      assert.equal(s4.forcedTerminate.reqId, 17);
      assert.equal(s4.postTerminateVerify.reqId, 18);
      assert.equal(on.phase1Result.brokerShutdown.reply.reqId, 20);
    }
  }
});

test('DA-3: host-gate block, cadence overlap, malformed control frame, and late duplicate job-exited events', async () => {
  // 1. Host RAM < 2048 MiB -> HOST_POWER_OVERLAP_OR_WATCHDOG_STOP, 0 broker spawns
  const lowRamOff = await runSyntheticPhase1({
    captureOn: false,
    readMemory: () => ({ availableMiB: 1800, logicalCpus: 12 }),
    sampleBehavior: () => ({}),
  });
  const lowRamOn = await runSyntheticPhase1({
    captureOn: true,
    readMemory: () => ({ availableMiB: 1800, logicalCpus: 12 }),
    sampleBehavior: () => ({}),
  });
  assert.equal(lowRamOff.brokerSpawns, 0);
  assert.equal(lowRamOn.brokerSpawns, 0);
  assert.equal(lowRamOn.phase1Result.hostGateBlocked, true);

  // 2. Fixed-cadence overlap (1200ms sample) -> HOST_POWER_OVERLAP_OR_WATCHDOG_STOP, 0 unresolved
  const ovOff = await runSyntheticPhase1({ captureOn: false, sampleBehavior: (idx) => (idx === 1 ? { execMs: 1200 } : {}) });
  const ovOn = await runSyntheticPhase1({ captureOn: true, sampleBehavior: (idx) => (idx === 1 ? { execMs: 1200 } : {}) });
  assert.equal(ovOn.phase1Result.overlaps, ovOff.phase1Result.overlaps);
  assert.equal(ovOn.phase1Result.overlaps, 1);
  assert.equal(ovOn.phase1Result.unresolvedContainers, 0);
  assert.equal(ovOn.diag.classification.classification, 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP');

  // 3. Malformed JSON control frame on sample 1 initial verify -> passive tap records malformedFrames,
  //    unmodified decoder triggers protocolFault, classifier returns INVALID_OR_INCOMPLETE_DIAGNOSTIC
  const badJson = await runSyntheticPhase1({
    captureOn: true,
    sampleBehavior: (idx) =>
      idx === 1
        ? {
            onVerify: () => ({
              closeJob: false,
              rawBuffer: Buffer.from('{not-valid-json\n', 'utf8'),
            }),
          }
        : {},
  });
  assert.equal(badJson.diag.sessionTelemetry.malformedFrames.length >= 1, true);
  assert.equal(badJson.diag.sessionTelemetry.malformedFrames[0].parseError, 'MALFORMED_JSON_CONTROL_FRAME');
  assert.equal(badJson.phase1Result.brokerShutdown.protocolFault?.reason, 'MALFORMED_JSON_CONTROL_FRAME');
  assert.equal(badJson.diag.classification.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');

  // 4. Duplicate late job-exited frame is recorded in lateOrUncorrelatedEvents without corrupting correlation
  const dupEv = await runSyntheticPhase1({
    captureOn: true,
    sampleBehavior: (idx) => (idx === 0 ? { emitDuplicateJobExited: true } : {}),
  });
  assert.equal(dupEv.phase1Result.completedCount, 30);
  assert.equal(dupEv.diag.sessionTelemetry.lateOrUncorrelatedEvents.some((e) => e.kind === 'duplicate-job-exited'), true);
  assert.equal(dupEv.diag.classification.classification, 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');
});

test('DA-4: INVALID_OR_INCOMPLETE_DIAGNOSTIC strictly precedes H1/H2/H3 on schema, identity, missing-vs-null, win32Error:0, and cleanup overlaps', async () => {
  const { phase1Result, diag } = await runSyntheticPhase1({
    captureOn: true,
    sampleBehavior: (idx) =>
      idx !== 4
        ? {}
        : {
            onVerify: ({ reqId, job }) =>
              job.verifyCalls === 1
                ? {
                    closeJob: false,
                    reply: {
                      reqId,
                      ok: true,
                      jobId: job.jobId,
                      exited: false,
                      verified: true,
                      descendantsChecked: true,
                      rootExited: true,
                      assignedCount: 1,
                      remainingPids: [job.pid],
                      reason: 'OWNED_TREE_REMAINS',
                    },
                  }
                : null,
          },
  });
  assert.equal(diag.classification.classification, 'H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT');

  // 1. Overlapping H1-compatible payload + reqId mismatch -> INVALID_OR_INCOMPLETE_DIAGNOSTIC
  const badReqIdSamples = structuredClone(diag.sampleTelemetry);
  badReqIdSamples[4].initialVerify.rawReplyBeforeNormalization.reqId = 999;
  const cReqId = classifyPartADiagnosticSessionR2({
    phase1Result,
    sampleTelemetry: badReqIdSamples,
    sessionTelemetry: diag.sessionTelemetry,
  });
  assert.equal(cReqId.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
  assert.equal(cReqId.invalidReasons.some((r) => r.includes('INITIAL_VERIFY_IDENTITY_MISMATCH')), true);

  // 2. Overlapping H1-compatible payload + jobId mismatch -> INVALID_OR_INCOMPLETE_DIAGNOSTIC
  const badJobIdSamples = structuredClone(diag.sampleTelemetry);
  badJobIdSamples[4].initialVerify.rawReplyBeforeNormalization.jobId = 'job-999';
  const cJobId = classifyPartADiagnosticSessionR2({
    phase1Result,
    sampleTelemetry: badJobIdSamples,
    sessionTelemetry: diag.sessionTelemetry,
  });
  assert.equal(cJobId.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
  assert.equal(cJobId.invalidReasons.some((r) => r.includes('INITIAL_VERIFY_IDENTITY_MISMATCH')), true);

  // 3. Distinguish missing own key (assignedCount omitted) vs null value (assignedCount: null)
  const rawMissing = { ...diag.sampleTelemetry[4].initialVerify.rawReplyBeforeNormalization };
  delete rawMissing.assignedCount;
  const inspMissing = inspectRawVerifyReplyR2(rawMissing, { expectedReqId: 16, expectedJobId: 'job-5' });
  assert.equal(inspMissing.schemaValid, false);
  assert.equal(inspMissing.missingOrMalformedFields.includes('missing:assignedCount'), true);

  const rawNull = { ...diag.sampleTelemetry[4].initialVerify.rawReplyBeforeNormalization, assignedCount: null };
  const inspNull = inspectRawVerifyReplyR2(rawNull, { expectedReqId: 16, expectedJobId: 'job-5' });
  assert.equal(inspNull.schemaValid, false);
  assert.equal(inspNull.missingOrMalformedFields.includes('invalid_type:assignedCount'), true);

  // 4. Overlapping H1-compatible payload + fabricated win32Error: 0 -> INVALID_OR_INCOMPLETE_DIAGNOSTIC
  const fabricatedWin32 = structuredClone(diag.sampleTelemetry);
  fabricatedWin32[4].initialVerify.win32Error = 0;
  const cWin32 = classifyPartADiagnosticSessionR2({
    phase1Result,
    sampleTelemetry: fabricatedWin32,
    sessionTelemetry: diag.sessionTelemetry,
  });
  assert.equal(cWin32.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
  assert.equal(cWin32.invalidReasons.some((r) => r.includes('INITIAL_VERIFY_WIN32_ERROR_DISHONEST')), true);

  // 5. Overlapping H1-compatible payload + unresolvedContainers: 1 -> INVALID_OR_INCOMPLETE_DIAGNOSTIC
  const cUnres = classifyPartADiagnosticSessionR2({
    phase1Result: { ...phase1Result, unresolvedContainers: 1 },
    sampleTelemetry: diag.sampleTelemetry,
    sessionTelemetry: diag.sessionTelemetry,
  });
  assert.equal(cUnres.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
  assert.equal(cUnres.invalidReasons.includes('UNRESOLVED_CONTAINERS:1'), true);

  // 6. Phases 2 or 3 executed -> INVALID_OR_INCOMPLETE_DIAGNOSTIC
  const cP23 = classifyPartADiagnosticSessionR2({
    phase1Result,
    sampleTelemetry: diag.sampleTelemetry,
    sessionTelemetry: diag.sessionTelemetry,
    phases2And3Executed: true,
  });
  assert.equal(cP23.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
  assert.equal(cP23.invalidReasons.includes('PHASES_2_OR_3_FORBIDDEN'), true);
});

test('DA-5: 1 MiB wire-log cap fails closed, stops after sample 0 with exactly one launch, and preserves owned cleanup', async () => {
  const { phase1Result, diag } = await runSyntheticPhase1({
    captureOn: true,
    maxDiagnosticWireLogBytes: 900, // hit cap during sample 0 -> must stop before sample 1!
    sampleBehavior: (idx) =>
      idx !== 4
        ? {}
        : {
            onVerify: ({ reqId, job }) =>
              job.verifyCalls === 1
                ? {
                    closeJob: false,
                    reply: {
                      reqId,
                      ok: true,
                      jobId: job.jobId,
                      exited: false,
                      verified: true,
                      descendantsChecked: true,
                      rootExited: true,
                      assignedCount: 1,
                      remainingPids: [job.pid],
                      reason: 'OWNED_TREE_REMAINS',
                    },
                  }
                : null,
          },
  });

  // Owner-approved updated expectation: stops right after sample 0 with exactly 1 launch!
  assert.equal(phase1Result.completedCount, 1);
  assert.equal(diag.sessionTelemetry.totalLaunchRpcs, 1);
  assert.equal(diag.sessionTelemetry.diagnosticStop?.reason, 'DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED');

  // Existing owned cleanup STILL completed with zero unresolved containers!
  assert.equal(phase1Result.unresolvedContainers, 0);
  assert.equal(phase1Result.cleanupProof.cleanupComplete, true);
  assert.equal(phase1Result.brokerShutdown.exitCode, 0);

  // Diagnostic capture failed closed cleanly instead of silently truncating proof or continuing sampling!
  assert.equal(diag.sessionTelemetry.diagnosticBudgetExceeded, true);
  assert.equal(diag.sessionTelemetry.diagnosticBudgetFault.reason, 'DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED');
  assert.equal(diag.sessionTelemetry.droppedEventsCount > 0, true);
  assert.equal(diag.sampleTelemetry[0].initialVerify.rawReplyBeforeNormalization, null);
  assert.equal(diag.classification.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
  assert.equal(diag.classification.invalidReasons.includes('DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED'), true);
});

test('DA-6: one-shot diagnostic CLI enforces distinct receipt, 36-file closure, reused binaries, no Part B drain, wx marker, and absent R2 ledger using disposable fixtures', async () => {
  // Build a completely self-contained virtual filesystem in memory (zero live repo reads/writes!)
  const norm = (p) => p.replace(/\\/g, '/').replace(/^\/+/, '');
  const vfs = new Map();
  const shaText = (txt) => crypto.createHash('sha256').update(txt, 'utf8').digest('hex');

  const fullPins = {};
  for (const rel of DIAG_PART_A_FULL_ALLOWLIST) {
    const content = `// disposable fixture for ${rel}\n`;
    vfs.set(norm(`/repo/${rel}`), content);
    fullPins[rel] = shaText(content);
  }
  const closureInvSha = computeDiagnosticClosureInventorySha256(fullPins);

  const helperContent = 'frozen-v7-helper-bytes';
  const brokerContent = 'frozen-v7-broker-bytes';
  const helperSha = shaText(helperContent);
  const brokerSha = shaText(brokerContent);
  vfs.set(norm('/repo/calibration/region-lab/native/timing-r2-win32-power-status.exe'), helperContent);
  vfs.set(norm('/repo/calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe'), brokerContent);

  const preservedFiles = {
    stageBV7Packet: 'calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json',
    v7ActivatedReceipt: 'calibration/region-lab/approval.timing-feasibility-r2.json',
    v7ArchivedDeferredReceipt: 'docs/audit/stage8-antigravity-takeover/codex-stage-b-v7-standalone-20261202/archived-deferred-receipt.json',
    v7ExecutionStartMarker: 'docs/audit/stage8-antigravity-takeover/codex-stage-b-v7-standalone-20261202/authorized-execution-started.json',
    v7FailedPhase1Evidence: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-run-20261202/phase1-sequential-real-helper.json',
    v7FailedSummaryEvidence: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-run-20261202/stage-b-validation-summary.json',
  };
  const preservedV7BaselinePins = {
    r2ConsumptionLedgerMustBeAbsent: 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  };
  for (const [k, rel] of Object.entries(preservedFiles)) {
    const txt = `{"fixture":"${k}"}`;
    vfs.set(norm(`/repo/${rel}`), txt);
    preservedV7BaselinePins[k] = { file: rel, sha256: shaText(txt) };
  }

  const outDirRel = 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-run-20261202';
  const markerRel = `${outDirRel}/diagnostic-execution-started.json`;

  const makePacket = (mut = (p) => p) => {
    const base = {
      format: DIAG_PART_A_PACKET_FORMAT_V2,
      authorization: {
        partBDrainIncluded: false,
        rebuildRequired: false,
        automaticRetry: false,
        stageCPhysicalMeasurementAuthorized: false,
      },
      strictBehavioralInvariance: {
        no50msDrain: true,
        noNewRetry: true,
        noNewPollOrGraceInterval: true,
        noChangedTerminationRule: true,
        timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence: true,
      },
      boundedExecutionContract: {
        sessionsMax: 1,
        phaseScope: 'phase1_real_helper_sequential_cadence_only',
        phases2And3Forbidden: true,
        brokerMode: '--mode=power-status-v2',
        fixturesUsed: false,
        maxSamples: 30,
        phaseWatchdogMs: 60000,
        sampleDeadlineMs: 5000,
        immutableCleanupCutoffMs: 5000,
        hostAndPowerGates: {
          minPreflightAvailableMiB: 2048,
          minDuringAvailableMiB: 1536,
          minLogicalCpus: 4,
          requiredAcPower: 'Online',
        },
      },
      reusedFrozenV7NativeBinaries: {
        powerStatusHelperExe: { file: 'calibration/region-lab/native/timing-r2-win32-power-status.exe', sha256: helperSha },
        jobBrokerV4Exe: { file: 'calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe', sha256: brokerSha },
      },
      diagnosticClosure: {
        totalPinnedSourceFiles: 36,
        diagnosticClosureInventorySha256: closureInvSha,
        fullSourceClosurePins: { ...fullPins },
      },
      distinctOneShotReceiptAndExclusiveOutputs: {
        distinctDiagnosticReceiptPath: 'calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a.json',
        exclusiveOutputDirectory: outDirRel,
        requiredDiagnosticReceiptSchema: {
          oneShotExecutionMarkerFile: markerRel,
        },
      },
      preservedV7BaselinePins,
    };
    return mut(base);
  };

  const packetRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v2.proposed.json';
  const packetJson = JSON.stringify(makePacket());
  const packetSha = shaText(packetJson);
  vfs.set(norm(`/repo/${packetRel}`), packetJson);

  const makeReceipt = (overrides = {}) => ({
    format: DIAG_PART_A_RECEIPT_FORMAT,
    diagnosticPacketSha256: packetSha,
    diagnosticClosureInventorySha256: closureInvSha,
    reusedPowerHelperExeSha256: helperSha,
    reusedJobBrokerV4ExeSha256: brokerSha,
    diagnosticExecutionAuthorized: true,
    attemptsAuthorized: 1,
    automaticRetry: false,
    partBDrainForbidden: true,
    rebuildForbidden: true,
    stageBFullValidationAuthorized: false,
    stageCPhysicalMeasurementAuthorized: false,
    exclusiveOutputDirectory: outDirRel,
    oneShotExecutionMarkerFile: markerRel,
    ...overrides,
  });

  const written = new Map();
  const resolveKey = (p) => {
    const cleaned = p.replace(/\\/g, '/');
    const idx = cleaned.indexOf('repo/');
    return idx >= 0 ? cleaned.slice(idx) : norm(cleaned);
  };
  const existsFn = (p) => vfs.has(resolveKey(p)) || written.has(resolveKey(p));
  const readFileFn = (p) => vfs.get(resolveKey(p)) ?? written.get(resolveKey(p));
  const hashFn = (p) => shaText(readFileFn(p));
  const writeExclusiveFn = (p, text) => {
    const k = resolveKey(p);
    if (vfs.has(k) || written.has(k)) throw new Error(`EEXIST:${k}`);
    written.set(k, text);
  };
  const verifyImportClosureFn = () => ({ verified: true, closureCount: 31, missing: [] });

  // Negative 1: Missing CLI args
  const rBadArgs = await executeDiagnosticPartACliR2({ argv: [], repoRoot: '/repo', existsFn });
  assert.equal(rBadArgs.allowed, false);
  assert.equal(rBadArgs.exitCode, 2);

  // Negative 2: Missing distinct diagnostic receipt (no receiptOverride, not in vfs)
  const rNoReceipt = await executeDiagnosticPartACliR2({
    argv: ['--run-diagnostic', packetRel],
    repoRoot: '/repo',
    existsFn,
    readFileFn,
    hashFn,
    writeExclusiveFn,
    verifyImportClosureFn,
  });
  assert.equal(rNoReceipt.allowed, false);
  assert.equal(rNoReceipt.exitCode, 2);
  assert.match(rNoReceipt.error, /DIAG_PART_A_RECEIPT_MISSING/);
  assert.equal(written.size, 0);

  // Negative 3: Reject reusing V7's approval.timing-feasibility-r2.json
  const rReuseV7 = await executeDiagnosticPartACliR2({
    argv: ['--run-diagnostic', packetRel],
    repoRoot: '/repo',
    receiptPath: 'calibration/region-lab/approval.timing-feasibility-r2.json',
    existsFn,
    readFileFn,
    hashFn,
    writeExclusiveFn,
    verifyImportClosureFn,
  });
  assert.equal(rReuseV7.allowed, false);
  assert.match(rReuseV7.error, /DIAG_PART_A_CANNOT_REUSE_V7_RECEIPT/);

  // Negative 4: Reject packet with partBDrainIncluded: true
  const drainPacketRel = 'calibration/region-lab/bad-drain-packet.json';
  const drainPacketJson = JSON.stringify(makePacket((p) => ({ ...p, authorization: { ...p.authorization, partBDrainIncluded: true } })));
  vfs.set(norm(`/repo/${drainPacketRel}`), drainPacketJson);
  const rDrain = await executeDiagnosticPartACliR2({
    argv: ['--run-diagnostic', drainPacketRel],
    repoRoot: '/repo',
    receiptOverride: makeReceipt({ diagnosticPacketSha256: shaText(drainPacketJson) }),
    existsFn,
    readFileFn,
    hashFn,
    writeExclusiveFn,
    verifyImportClosureFn,
  });
  assert.equal(rDrain.allowed, false);
  assert.match(rDrain.error, /DIAG_PART_A_PART_B_DRAIN_FORBIDDEN/);

  // Negative 5: Reject unpinned null source hash
  const nullPinPacketRel = 'calibration/region-lab/bad-null-pin.json';
  const nullPinPacketJson = JSON.stringify(
    makePacket((p) => {
      p.diagnosticClosure.fullSourceClosurePins[DIAG_PART_A_FULL_ALLOWLIST[33]] = null;
      return p;
    }),
  );
  vfs.set(norm(`/repo/${nullPinPacketRel}`), nullPinPacketJson);
  const rNullPin = await executeDiagnosticPartACliR2({
    argv: ['--run-diagnostic', nullPinPacketRel],
    repoRoot: '/repo',
    receiptOverride: makeReceipt({ diagnosticPacketSha256: shaText(nullPinPacketJson) }),
    existsFn,
    readFileFn,
    hashFn,
    writeExclusiveFn,
    verifyImportClosureFn,
  });
  assert.equal(rNullPin.allowed, false);
  assert.match(rNullPin.error, /DIAG_PART_A_UNPINNED_OR_NULL_HASH/);

  // Negative 6: Reject present R2 consumption ledger
  vfs.set(norm(`/repo/${preservedV7BaselinePins.r2ConsumptionLedgerMustBeAbsent}`), '{}');
  const rLedger = await executeDiagnosticPartACliR2({
    argv: ['--run-diagnostic', packetRel],
    repoRoot: '/repo',
    receiptOverride: makeReceipt(),
    existsFn,
    readFileFn,
    hashFn,
    writeExclusiveFn,
    verifyImportClosureFn,
  });
  assert.equal(rLedger.allowed, false);
  assert.match(rLedger.error, /DIAG_PART_A_R2_LEDGER_MUST_BE_ABSENT/);
  vfs.delete(norm(`/repo/${preservedV7BaselinePins.r2ConsumptionLedgerMustBeAbsent}`));

  // Positive synthetic one-shot run -> writes 4 exclusive wx files, classifies H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT
  const clock = createVirtualClock(688.6);
  const run1 = await executeDiagnosticPartACliR2({
    argv: ['--run-diagnostic', packetRel],
    repoRoot: '/repo',
    receiptOverride: makeReceipt(),
    readMemory: () => ({ availableMiB: 2080, logicalCpus: 12 }),
    now: clock.now,
    timeOrigin: TIME_ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    existsFn,
    readFileFn,
    hashFn,
    writeExclusiveFn,
    verifyImportClosureFn,
    syntheticBrokerClientFactory: ({ mode, receipt, expectedHelperBinarySha256, maxDiagnosticWireLogBytes }) =>
      new DiagnosticWireCapturingBrokerClientV4({
        receipt,
        mode,
        expectedHelperBinarySha256,
        maxDiagnosticWireLogBytes,
        now: clock.now,
        timeOrigin: TIME_ORIGIN,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
        syntheticTransport: true,
        transportFactory: () =>
          createFakeBrokerV4Process({
            mode,
            helperSha: expectedHelperBinarySha256,
            advanceClock: clock.advance,
            sampleBehavior: (idx) =>
              idx !== 4
                ? {}
                : {
                    onVerify: ({ reqId, job }) =>
                      job.verifyCalls === 1
                        ? {
                            closeJob: false,
                            reply: {
                              reqId,
                              ok: true,
                              jobId: job.jobId,
                              exited: false,
                              verified: true,
                              descendantsChecked: true,
                              rootExited: true,
                              assignedCount: 1,
                              remainingPids: [job.pid],
                              reason: 'OWNED_TREE_REMAINS',
                            },
                          }
                        : null,
                  },
          }),
      }),
  });
  assert.equal(run1.allowed, true);
  assert.equal(run1.exitCode, 0);
  assert.equal(run1.summary.classification.classification, 'H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT');
  assert.equal(run1.summary.classification.provesSpontaneousDrain, false);
  assert.equal(run1.summary.partBDrainIncluded, false);
  assert.equal(run1.summary.rebuildExecuted, false);
  assert.equal(run1.summary.phases2And3Executed, false);
  assert.equal(run1.summary.unresolvedContainers, 0);
  assert.equal(written.size, 4);

  // One-shot enforcement: second run with same receipt/packet MUST fail closed because wx marker exists!
  const run2 = await executeDiagnosticPartACliR2({
    argv: ['--run-diagnostic', packetRel],
    repoRoot: '/repo',
    receiptOverride: makeReceipt(),
    existsFn,
    readFileFn,
    hashFn,
    writeExclusiveFn,
    verifyImportClosureFn,
  });
  assert.equal(run2.allowed, false);
  assert.equal(run2.exitCode, 2);
  assert.match(run2.error, /DIAG_PART_A_ONE_SHOT_ALREADY_USED/);
});

test('DA-7: timeout equivalence (HOST_QUERY_TIMEOUT & hung verify timeout) and no finalization before bounded cleanup', async () => {
  // Subcase A: Helper hangs -> HOST_QUERY_TIMEOUT at 5000ms -> forced terminate + post-terminate verify -> 0 unresolved
  const hangOff = await runSyntheticPhase1({
    captureOn: false,
    sampleBehavior: (idx) => (idx === 1 ? { hangJobExit: true } : {}),
  });
  const hangOn = await runSyntheticPhase1({
    captureOn: true,
    sampleBehavior: (idx) => (idx === 1 ? { hangJobExit: true } : {}),
  });
  assert.equal(hangOn.brokerSpawns, hangOff.brokerSpawns);
  assert.equal(hangOn.phase1Result.completedCount, hangOff.phase1Result.completedCount);
  assert.equal(hangOn.phase1Result.abortedReason, hangOff.phase1Result.abortedReason);
  assert.equal(hangOn.phase1Result.unresolvedContainers, 0);
  assert.equal(hangOn.phase1Result.cleanupProof.cleanupComplete, true);
  assert.equal(hangOn.phase1Result.brokerShutdown.reply.reqId, hangOff.phase1Result.brokerShutdown.reply.reqId);
  assert.equal(hangOn.diag.sampleTelemetry[1].initialForce.value, true);
  assert.equal(hangOn.diag.classification.classification, 'PRE_CLEANUP_OR_INVALID_SAMPLE_BEFORE_VERIFY');

  // Subcase B: Initial verify hangs -> cleanup timeout, capture does NOT finalize early and matches capture OFF
  const vHangOff = await runSyntheticPhase1({
    captureOn: false,
    sampleBehavior: (idx) =>
      idx === 1 ? { onVerify: ({ job }) => (job.verifyCalls === 1 ? { hangVerify: true } : null) } : {},
  });
  const vHangOn = await runSyntheticPhase1({
    captureOn: true,
    sampleBehavior: (idx) =>
      idx === 1 ? { onVerify: ({ job }) => (job.verifyCalls === 1 ? { hangVerify: true } : null) } : {},
  });
  assert.equal(vHangOn.brokerSpawns, vHangOff.brokerSpawns);
  assert.equal(vHangOn.phase1Result.completedCount, vHangOff.phase1Result.completedCount);
  assert.equal(vHangOn.phase1Result.abortedReason, vHangOff.phase1Result.abortedReason);
  assert.equal(vHangOn.phase1Result.cleanupProof.cleanupComplete, vHangOff.phase1Result.cleanupProof.cleanupComplete);
  assert.equal(vHangOn.phase1Result.unresolvedContainers, vHangOff.phase1Result.unresolvedContainers);
  assert.equal(vHangOn.diag.classification.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
});

function buildDisposableCliVfsFixture(packetFormat = DIAG_PART_A_PACKET_FORMAT_V3) {
  const norm = (p) => p.replace(/\\/g, '/').replace(/^\/+/, '');
  const vfs = new Map();
  const shaText = (txt) => crypto.createHash('sha256').update(txt, 'utf8').digest('hex');

  const fullPins = {};
  for (const rel of DIAG_PART_A_FULL_ALLOWLIST) {
    const content = `// disposable fixture for ${rel}\n`;
    vfs.set(norm(`/repo/${rel}`), content);
    fullPins[rel] = shaText(content);
  }
  const closureInvSha = computeDiagnosticClosureInventorySha256(fullPins);
  const helperContent = 'frozen-v7-helper-bytes';
  const brokerContent = 'frozen-v7-broker-bytes';
  const helperSha = shaText(helperContent);
  const brokerSha = shaText(brokerContent);
  vfs.set(norm('/repo/calibration/region-lab/native/timing-r2-win32-power-status.exe'), helperContent);
  vfs.set(norm('/repo/calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe'), brokerContent);

  const preservedFiles = {
    stageBV7Packet: 'calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json',
    v7ActivatedReceipt: 'calibration/region-lab/approval.timing-feasibility-r2.json',
    v7ArchivedDeferredReceipt: 'docs/audit/stage8-antigravity-takeover/codex-stage-b-v7-standalone-20261202/archived-deferred-receipt.json',
    v7ExecutionStartMarker: 'docs/audit/stage8-antigravity-takeover/codex-stage-b-v7-standalone-20261202/authorized-execution-started.json',
    v7FailedPhase1Evidence: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-run-20261202/phase1-sequential-real-helper.json',
    v7FailedSummaryEvidence: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-run-20261202/stage-b-validation-summary.json',
  };
  const preservedV7BaselinePins = {
    r2ConsumptionLedgerMustBeAbsent: 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  };
  for (const [k, rel] of Object.entries(preservedFiles)) {
    const txt = `{"fixture":"${k}"}`;
    vfs.set(norm(`/repo/${rel}`), txt);
    preservedV7BaselinePins[k] = { file: rel, sha256: shaText(txt) };
  }

  const outDirRel = 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-run-20261202';
  const markerRel = `${outDirRel}/diagnostic-execution-started.json`;
  const packetRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json';
  const packetObj = {
    format: packetFormat,
    authorization: {
      partBDrainIncluded: false,
      rebuildRequired: false,
      automaticRetry: false,
      stageCPhysicalMeasurementAuthorized: false,
    },
    strictBehavioralInvariance: {
      no50msDrain: true,
      noNewRetry: true,
      noNewPollOrGraceInterval: true,
      noChangedTerminationRule: true,
      timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence: true,
    },
    boundedExecutionContract: {
      sessionsMax: 1,
      phaseScope: 'phase1_real_helper_sequential_cadence_only',
      phases2And3Forbidden: true,
      brokerMode: '--mode=power-status-v2',
      fixturesUsed: false,
      maxSamples: 30,
      phaseWatchdogMs: 60000,
      sampleDeadlineMs: 5000,
      immutableCleanupCutoffMs: 5000,
      hostAndPowerGates: {
        minPreflightAvailableMiB: 2048,
        minDuringAvailableMiB: 1536,
        minLogicalCpus: 4,
        requiredAcPower: 'Online',
      },
    },
    reusedFrozenV7NativeBinaries: {
      powerStatusHelperExe: { file: 'calibration/region-lab/native/timing-r2-win32-power-status.exe', sha256: helperSha },
      jobBrokerV4Exe: { file: 'calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe', sha256: brokerSha },
    },
    diagnosticClosure: {
      totalPinnedSourceFiles: 36,
      diagnosticClosureInventorySha256: closureInvSha,
      fullSourceClosurePins: { ...fullPins },
    },
    distinctOneShotReceiptAndExclusiveOutputs: {
      distinctDiagnosticReceiptPath: 'calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a.json',
      exclusiveOutputDirectory: outDirRel,
      requiredDiagnosticReceiptSchema: { oneShotExecutionMarkerFile: markerRel },
    },
    preservedV7BaselinePins,
  };
  const packetJson = JSON.stringify(packetObj);
  const packetSha = shaText(packetJson);
  vfs.set(norm(`/repo/${packetRel}`), packetJson);

  const receipt = {
    format: DIAG_PART_A_RECEIPT_FORMAT,
    diagnosticPacketSha256: packetSha,
    diagnosticClosureInventorySha256: closureInvSha,
    reusedPowerHelperExeSha256: helperSha,
    reusedJobBrokerV4ExeSha256: brokerSha,
    diagnosticExecutionAuthorized: true,
    attemptsAuthorized: 1,
    automaticRetry: false,
    partBDrainForbidden: true,
    rebuildForbidden: true,
    stageBFullValidationAuthorized: false,
    stageCPhysicalMeasurementAuthorized: false,
    exclusiveOutputDirectory: outDirRel,
    oneShotExecutionMarkerFile: markerRel,
  };

  const written = new Map();
  const resolveKey = (p) => {
    const cleaned = p.replace(/\\/g, '/');
    const idx = cleaned.indexOf('repo/');
    return idx >= 0 ? cleaned.slice(idx) : norm(cleaned);
  };
  return {
    packetRel,
    receipt,
    written,
    existsFn: (p) => vfs.has(resolveKey(p)) || written.has(resolveKey(p)),
    readFileFn: (p) => vfs.get(resolveKey(p)) ?? written.get(resolveKey(p)),
    hashFn: (p) => shaText(vfs.get(resolveKey(p)) ?? written.get(resolveKey(p))),
    writeExclusiveFn: (p, text) => {
      const k = resolveKey(p);
      if (vfs.has(k) || written.has(k)) throw new Error(`EEXIST:${k}`);
      written.set(k, text);
    },
    verifyImportClosureFn: () => ({ verified: true, closureCount: 31, missing: [] }),
  };
}

async function runCliScenario({ sampleBehavior, maxDiagnosticWireLogBytes = 1_048_576 }) {
  const fx = buildDisposableCliVfsFixture();
  const clock = createVirtualClock(688.6);
  const res = await executeDiagnosticPartACliR2({
    argv: ['--run-diagnostic', fx.packetRel],
    repoRoot: '/repo',
    receiptOverride: fx.receipt,
    maxDiagnosticWireLogBytes,
    readMemory: () => ({ availableMiB: 2080, logicalCpus: 12 }),
    now: clock.now,
    timeOrigin: TIME_ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    existsFn: fx.existsFn,
    readFileFn: fx.readFileFn,
    hashFn: fx.hashFn,
    writeExclusiveFn: fx.writeExclusiveFn,
    verifyImportClosureFn: fx.verifyImportClosureFn,
    syntheticBrokerClientFactory: ({ mode, receipt, expectedHelperBinarySha256, maxDiagnosticWireLogBytes: capBytes, onDiagnosticStop }) =>
      new DiagnosticWireCapturingBrokerClientV4({
        receipt,
        mode,
        expectedHelperBinarySha256,
        maxDiagnosticWireLogBytes: capBytes,
        onDiagnosticStop,
        now: clock.now,
        timeOrigin: TIME_ORIGIN,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
        syntheticTransport: true,
        transportFactory: () =>
          createFakeBrokerV4Process({
            mode,
            helperSha: expectedHelperBinarySha256,
            advanceClock: clock.advance,
            sampleBehavior,
          }),
      }),
  });
  return { res, written: fx.written };
}

test('DA-8: strict diagnostic AC Online enforcement through actual CLI path (Online positive, Offline, Unknown-from-first, Online-to-Unknown, and direct classifier guard)', async () => {
  // 1. Online positive control (30 clean Online samples -> INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES)
  const onlineRun = await runCliScenario({ sampleBehavior: () => ({ stdout: 'Online\n' }) });
  assert.equal(onlineRun.res.allowed, true);
  assert.equal(onlineRun.res.exitCode, 0);
  assert.equal(onlineRun.res.summary.completedCount, 30);
  assert.equal(onlineRun.res.telemetry.sessionTelemetry.totalLaunchRpcs, 30);
  assert.equal(onlineRun.res.telemetry.phase1Result.samples.every((s) => s.acPower === true), true);
  assert.equal(onlineRun.res.summary.unresolvedContainers, 0);
  assert.equal(onlineRun.res.summary.cleanupComplete, true);
  assert.equal(onlineRun.res.summary.classification.classification, 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');

  // 2. Offline at sample 0 -> stops after sample 0, 1 launch, 0 unresolved, HOST_POWER_OVERLAP_OR_WATCHDOG_STOP
  const offlineRun = await runCliScenario({ sampleBehavior: () => ({ stdout: 'Offline\n' }) });
  assert.equal(offlineRun.res.allowed, true);
  assert.equal(offlineRun.res.summary.completedCount, 1);
  assert.equal(offlineRun.res.telemetry.sessionTelemetry.totalLaunchRpcs, 1);
  assert.equal(offlineRun.res.telemetry.phase1Result.samples[0].acPower, false);
  assert.equal(offlineRun.res.summary.unresolvedContainers, 0);
  assert.equal(offlineRun.res.summary.cleanupComplete, true);
  assert.equal(offlineRun.res.telemetry.phase1Result.brokerShutdown.exitCode, 0);
  assert.equal(offlineRun.res.summary.classification.classification, 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP');
  assert.equal(offlineRun.res.summary.classification.diagnosticPowerGateViolation?.reason, 'DIAGNOSTIC_POWER_OFFLINE');
  assert.equal(offlineRun.res.summary.classification.diagnosticPowerGateViolation?.observedAcPower, false);

  // 3. Unknown from first sample (Codex counterexample!) -> stops after sample 0, 1 launch, acPower stays null, NEVER clean non-recurrence
  const unknownFirst = await runCliScenario({ sampleBehavior: () => ({ stdout: 'Unknown\n' }) });
  assert.equal(unknownFirst.res.allowed, true);
  assert.equal(unknownFirst.res.summary.completedCount, 1);
  assert.equal(unknownFirst.res.telemetry.sessionTelemetry.totalLaunchRpcs, 1);
  assert.equal(unknownFirst.res.telemetry.phase1Result.samples[0].acPower, null);
  assert.equal(unknownFirst.res.summary.unresolvedContainers, 0);
  assert.equal(unknownFirst.res.summary.cleanupComplete, true);
  assert.equal(unknownFirst.res.telemetry.phase1Result.brokerShutdown.exitCode, 0);
  assert.equal(unknownFirst.res.summary.classification.classification, 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP');
  assert.equal(unknownFirst.res.summary.classification.diagnosticPowerGateViolation?.reason, 'DIAGNOSTIC_POWER_UNKNOWN');
  assert.equal(unknownFirst.res.summary.classification.diagnosticPowerGateViolation?.observedAcPower, null);

  // 4. Online-to-Unknown transition at sample 2 -> stops after sample 2 (3 launches, zero sample 3 launch!)
  const onlineToUnknown = await runCliScenario({
    sampleBehavior: (idx) => ({ stdout: idx < 2 ? 'Online\n' : 'Unknown\n' }),
  });
  assert.equal(onlineToUnknown.res.allowed, true);
  assert.equal(onlineToUnknown.res.summary.completedCount, 3);
  assert.equal(onlineToUnknown.res.telemetry.sessionTelemetry.totalLaunchRpcs, 3);
  assert.equal(onlineToUnknown.res.telemetry.phase1Result.samples[0].acPower, true);
  assert.equal(onlineToUnknown.res.telemetry.phase1Result.samples[1].acPower, true);
  assert.equal(onlineToUnknown.res.telemetry.phase1Result.samples[2].acPower, null);
  assert.equal(onlineToUnknown.res.summary.unresolvedContainers, 0);
  assert.equal(onlineToUnknown.res.summary.cleanupComplete, true);
  assert.equal(onlineToUnknown.res.telemetry.phase1Result.brokerShutdown.exitCode, 0);
  assert.equal(onlineToUnknown.res.summary.classification.classification, 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP');
  assert.equal(onlineToUnknown.res.summary.classification.diagnosticPowerGateViolation?.sampleIndex, 2);
  assert.equal(onlineToUnknown.res.summary.classification.diagnosticPowerGateViolation?.observedAcPower, null);

  // 5. Direct classifier guard: 30 synthetic all-Unknown samples MUST NEVER classify as INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES
  const clonedPhase1 = structuredClone(onlineRun.res.telemetry.phase1Result);
  for (const s of clonedPhase1.samples) s.acPower = null;
  const directCls = classifyPartADiagnosticSessionR2({
    phase1Result: clonedPhase1,
    sampleTelemetry: onlineRun.res.telemetry.sampleTelemetry,
    sessionTelemetry: onlineRun.res.telemetry.sessionTelemetry,
  });
  assert.equal(directCls.classification, 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP');
  assert.notEqual(directCls.classification, 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');
  assert.equal(directCls.diagnosticPowerGateViolation?.observedAcPower, null);
});

test('DA-9: otherwise-clean budget-only regression (zero H1/timeout failures) stops immediately after sample 0 with 1 launch, clean owned shutdown, and preserved partial evidence', async () => {
  // 1. Clean Online-only session hitting 900B test cap at sample 0 through actual CLI path
  const budgetRun = await runCliScenario({
    maxDiagnosticWireLogBytes: 900,
    sampleBehavior: () => ({ stdout: 'Online\n' }),
  });
  assert.equal(budgetRun.res.allowed, true);
  assert.equal(budgetRun.res.exitCode, 1);
  assert.equal(budgetRun.written.size, 4); // all 4 exclusive wx partial-evidence files persisted!
  assert.equal(budgetRun.res.summary.completedCount, 1);
  assert.equal(budgetRun.res.telemetry.sessionTelemetry.totalLaunchRpcs, 1);
  assert.equal(budgetRun.res.telemetry.sessionTelemetry.diagnosticBudgetExceeded, true);
  assert.equal(budgetRun.res.telemetry.sessionTelemetry.diagnosticStop?.reason, 'DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED');
  assert.equal(budgetRun.res.summary.unresolvedContainers, 0);
  assert.equal(budgetRun.res.summary.cleanupComplete, true);
  assert.equal(budgetRun.res.telemetry.phase1Result.brokerShutdown.exitCode, 0);
  assert.equal(budgetRun.res.summary.classification.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
  assert.equal(
    budgetRun.res.summary.classification.invalidReasons.includes('DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED'),
    true,
  );

  // 2. Direct observer launch fence (even without external abortSignal): refuses any second launch RPC on wire!
  const directFence = await runSyntheticPhase1({
    captureOn: true,
    useDirectRunnerWithoutAbortSignal: true,
    maxDiagnosticWireLogBytes: 900,
    sampleBehavior: () => ({ stdout: 'Online\n' }),
  });
  assert.equal(directFence.diag.sessionTelemetry.totalLaunchRpcs, 1);
  assert.equal(directFence.diag.sessionTelemetry.diagnosticStop.rejectedPostStopLaunches, 1);
  assert.equal(directFence.phase1Result.unresolvedContainers, 0);
  assert.equal(directFence.phase1Result.cleanupProof.cleanupComplete, true);
  assert.equal(directFence.phase1Result.brokerShutdown.exitCode, 0);
  assert.equal(directFence.diag.classification.classification, 'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
});

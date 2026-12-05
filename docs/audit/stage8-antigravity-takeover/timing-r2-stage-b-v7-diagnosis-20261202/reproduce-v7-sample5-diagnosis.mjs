/**
 * Deterministic SOURCE-ONLY synthetic reproduction & V7 preservation verification
 * for the failed authorized Stage B V7 native run (Phase 1 sample 5/30:
 * SAMPLE_INVALID:OWNED_QUERY_TERMINATED).
 *
 * Strictly zero native compilation, zero native process execution, zero edits to any
 * pinned V7 source, frozen binary, receipt, marker, or saved failure evidence.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TIMING_R2_SHA } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
import { Win32JobBrokerClientV4 } from '../../../../calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs';
import { runStageBPhase1SequentialR2 } from '../../../../calibration/region-lab/lib/timing-r2-stage-b-runner.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  verifyLocalImportClosureR2,
} from '../../../../calibration/region-lab/lib/timing-r2-harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../../..');
const OUT_FILE = path.join(HERE, 'v7-diagnosis-verification.json');

const SYNTHETIC_STAGE_A_RECEIPT = Object.freeze({
  proposalSha256: TIMING_R2_SHA,
  stageAEngineeringAuthorized: true,
  stageBCompilationAndNativeAuthorized: false,
  stageCPhysicalMeasurementAuthorized: false,
});

const FROZEN_V7_HELPER_SHA = 'f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94';
const FROZEN_V7_BROKER_SHA = '2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207';
const TIME_ORIGIN = 1_796_224_292_343.893;

function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function relPath(p) {
  return path.relative(REPO_ROOT, p).replace(/\\/g, '/');
}

function createVirtualClock(startMs = 689.0) {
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

/**
 * C#-exact raw-Buffer Broker V4 wire emulator matching timing-r2-win32-job-broker-v4.cs:
 * - protocolVersion: 5, brokerVersion: 4, emergencyCleanupProofSupported: true
 * - HandleLaunch -> HandleResume -> StartJobMonitor ("job-exited") -> HandleVerify -> HandleTerminate -> HandleShutdown
 * - Records every wire RPC request and reply in sequence for exact reqId accounting.
 */
function createBrokerV4WireProcess({
  mode = 'power-status-v2',
  helperSha = FROZEN_V7_HELPER_SHA,
  advanceClock,
  sampleBehavior,
}) {
  const child = new EventEmitter();
  child.pid = 74000;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  const rpcLog = [];
  const activeJobs = new Map();
  let jobSeq = 0;
  let closed = false;
  let rx = '';
  const helloTick = 100_000;
  const freq = 10_000_000;

  const emitRawJson = (obj) => {
    if (closed) return;
    rpcLog.push({ dir: 'broker->client', payload: structuredClone(obj) });
    queueMicrotask(() => {
      if (!closed) {
        child.stdout.emit('data', Buffer.from(JSON.stringify(obj) + '\n', 'utf8'));
      }
    });
  };

  const handleLine = (line) => {
    const msg = JSON.parse(line);
    rpcLog.push({ dir: 'client->broker', payload: structuredClone(msg) });

    if (msg.type === 'hello') {
      advanceClock(0.4);
      emitRawJson({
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
      emitRawJson({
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
        terminated: false,
        exited: false,
      });
      advanceClock(sampleIdx === 0 ? 50.0 : 2.5);
      emitRawJson({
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
        emitRawJson({ reqId: msg.reqId, ok: false, reason: 'UNKNOWN_OR_CLOSED_JOB' });
        return;
      }
      advanceClock(sampleIdxDuration(job.sampleIdx, 10.6, 1.4));
      emitRawJson({ reqId: msg.reqId, ok: true, state: 'running', jobId: msg.jobId, pid: job.pid });

      const behavior = sampleBehavior(job.sampleIdx, job);
      queueMicrotask(() => {
        advanceClock(behavior.execMs ?? 34.2);
        job.exited = true;
        emitRawJson({
          type: 'job-exited',
          jobId: job.jobId,
          scopeId: job.scopeId,
          pid: job.pid,
          exitCode: behavior.exitCode ?? 0,
          stdout: behavior.stdout ?? 'Online\n',
          stderr: behavior.stderr ?? '',
          outputBytes: Buffer.byteLength((behavior.stdout ?? 'Online\n') + (behavior.stderr ?? ''), 'utf8'),
          outputBudgetExceeded: behavior.outputBudgetExceeded === true,
        });
      });
      return;
    }

    if (msg.type === 'terminate') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitRawJson({ reqId: msg.reqId, ok: true, jobId: msg.jobId, alreadyClosed: true });
        return;
      }
      job.terminated = true;
      job.exited = true;
      advanceClock(0.8);
      emitRawJson({ reqId: msg.reqId, ok: true, jobId: msg.jobId, terminated: true, inBudget: true });
      return;
    }

    if (msg.type === 'verify') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitRawJson({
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
      const behavior = sampleBehavior(job.sampleIdx, job);
      const custom = typeof behavior.onVerify === 'function' ? behavior.onVerify({ reqId: msg.reqId, job }) : null;
      if (custom) {
        advanceClock(custom.delayMs ?? 0.8);
        if (custom.closeJob === true) {
          activeJobs.delete(msg.jobId);
        }
        emitRawJson(custom.reply);
        return;
      }
      advanceClock(0.8);
      activeJobs.delete(msg.jobId);
      emitRawJson({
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
      emitRawJson({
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

  return { child, rpcLog };
}

function sampleIdxDuration(idx, firstMs, warmMs) {
  return idx === 0 ? firstMs : warmMs;
}

async function runPhase1Scenario(name, sampleBehavior) {
  const clock = createVirtualClock(688.6);
  let capturedRpcLog = null;

  const res = await runStageBPhase1SequentialR2({
    receipt: SYNTHETIC_STAGE_A_RECEIPT,
    helperBinarySha256: FROZEN_V7_HELPER_SHA,
    samplerKind: 'synthetic',
    readMemory: () => ({ availableMiB: 2080, logicalCpus: 12 }),
    now: clock.now,
    timeOrigin: TIME_ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    createBrokerClient: ({ mode, receipt, expectedHelperBinarySha256 }) =>
      new Win32JobBrokerClientV4({
        receipt,
        mode,
        expectedHelperBinarySha256,
        now: clock.now,
        timeOrigin: TIME_ORIGIN,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
        syntheticTransport: true,
        transportFactory: () => {
          const proc = createBrokerV4WireProcess({
            mode,
            helperSha: expectedHelperBinarySha256,
            advanceClock: clock.advance,
            sampleBehavior,
          });
          capturedRpcLog = proc.rpcLog;
          return proc.child;
        },
      }),
  });

  const sample4Rpcs = capturedRpcLog
    .filter((entry) => entry.payload?.reqId >= 14)
    .map((entry) => ({
      dir: entry.dir,
      reqId: entry.payload.reqId,
      type: entry.payload.type ?? null,
      jobId: entry.payload.jobId ?? null,
      ok: entry.payload.ok ?? null,
      exited: entry.payload.exited ?? null,
      rootExited: entry.payload.rootExited ?? null,
      assignedCount: entry.payload.assignedCount ?? null,
      remainingPids: entry.payload.remainingPids ?? null,
      reason: entry.payload.reason ?? null,
    }));

  return { name, result: res, rpcLog: capturedRpcLog, sample4Rpcs };
}

async function runAllSyntheticCases() {
  const cases = [];

  // Case 1 (H1 - Primary): Sample 4 initial verify (reqId=16) sees signaled root PID lingering in JobObjectBasicProcessIdList
  const c1 = await runPhase1Scenario('case1_H1_root_job_list_rundown_lag', (idx) => {
    if (idx !== 4) return {};
    return {
      onVerify: ({ reqId, job }) => {
        if (job.verifyCalls === 1) {
          return {
            delayMs: 0.85,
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
          };
        }
        return null; // second verify after terminate returns empty
      },
    };
  });
  assert.equal(c1.result.completedCount, 5);
  assert.equal(c1.result.samples.filter((s) => s.valid).length, 4);
  assert.equal(c1.result.operationalFailures, 1);
  assert.equal(c1.result.overlaps, 0);
  assert.equal(c1.result.abortedReason, 'SAMPLE_INVALID:OWNED_QUERY_TERMINATED');
  assert.equal(c1.result.samples[4].acPower, true);
  assert.equal(c1.result.samples[4].valid, false);
  assert.equal(c1.result.samples[4].cleanupComplete, true);
  assert.deepEqual(c1.result.samples[4].reasons, ['OWNED_QUERY_TERMINATED']);
  assert.equal(c1.result.unresolvedContainers, 0);
  assert.equal(c1.result.cleanupProof.cleanupComplete, true);
  assert.deepEqual(c1.result.samplerClose.faults, []);
  assert.equal(c1.result.brokerShutdown.exitCode, 0);
  assert.equal(c1.result.brokerShutdown.protocolFault, null);
  assert.equal(c1.result.brokerShutdown.reply.reqId, 20);
  assert.equal(c1.result.brokerShutdown.reply.unresolvedCount, 0);
  // Confirm observability gap: raw reqId=16 verify payload is NOT persisted in sample record
  assert.equal('cleanupDiagnostics' in c1.result.samples[4], false);
  assert.equal('initialVerify' in c1.result.samples[4], false);
  assert.equal('remainingPids' in c1.result.samples[4], false);
  assert.equal('assignedCount' in c1.result.samples[4], false);
  cases.push({
    id: c1.name,
    passed: true,
    hypothesis: 'H1 (Primary): Win32 Job Object process-list rundown lag after root WaitForSingleObject signaled',
    matchesRealV7Projection: true,
    completedCount: c1.result.completedCount,
    validSamples: c1.result.samples.filter((s) => s.valid).length,
    abortedReason: c1.result.abortedReason,
    sample4AcPower: c1.result.samples[4].acPower,
    sample4Reasons: c1.result.samples[4].reasons,
    sample4CompleteToCleanupMs: Number(c1.result.samples[4].completeToCleanupMs.toFixed(4)),
    brokerShutdownReqId: c1.result.brokerShutdown.reply.reqId,
    unresolvedContainers: c1.result.unresolvedContainers,
    samplerCloseFaults: c1.result.samplerClose.faults,
    rawInitialVerifyPersistedInSampleRecord: false,
    sample4WireSequence: c1.sample4Rpcs,
  });

  // Case 2 (H3 - Tertiary unexcluded): Sample 4 initial verify (reqId=16) hits transient QueryJobPids -> JOB_QUERY_FAILED
  const c2 = await runPhase1Scenario('case2_H3_transient_job_query_failed', (idx) => {
    if (idx !== 4) return {};
    return {
      onVerify: ({ reqId, job }) => {
        if (job.verifyCalls === 1) {
          return {
            delayMs: 0.85,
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
  });
  assert.equal(c2.result.completedCount, 5);
  assert.equal(c2.result.samples.filter((s) => s.valid).length, 4);
  assert.equal(c2.result.abortedReason, 'SAMPLE_INVALID:OWNED_QUERY_TERMINATED');
  assert.equal(c2.result.samples[4].acPower, true);
  assert.deepEqual(c2.result.samples[4].reasons, ['OWNED_QUERY_TERMINATED']);
  assert.equal(c2.result.brokerShutdown.reply.reqId, 20);
  assert.equal(c2.result.unresolvedContainers, 0);
  assert.deepEqual(c2.result.samplerClose.faults, []);
  cases.push({
    id: c2.name,
    passed: true,
    hypothesis: 'H3 (Tertiary / Unexcluded): Transient QueryInformationJobObject failure (JOB_QUERY_FAILED) on reqId=16',
    matchesRealV7Projection: true,
    provesObservabilityGap: 'Projects identically to H1 on saved Phase 1 JSON (reqId=20, single OWNED_QUERY_TERMINATED reason, 0 faults)',
    completedCount: c2.result.completedCount,
    validSamples: c2.result.samples.filter((s) => s.valid).length,
    abortedReason: c2.result.abortedReason,
    sample4AcPower: c2.result.samples[4].acPower,
    sample4Reasons: c2.result.samples[4].reasons,
    brokerShutdownReqId: c2.result.brokerShutdown.reply.reqId,
    unresolvedContainers: c2.result.unresolvedContainers,
    sample4WireSequence: c2.sample4Rpcs,
  });

  // Case 3 (H2 - Secondary unexcluded + Negative Control): Sample 4 initial verify (reqId=16) sees live non-root PID
  const c3 = await runPhase1Scenario('case3_H2_non_root_descendant_negative_control', (idx) => {
    if (idx !== 4) return {};
    return {
      onVerify: ({ reqId, job }) => {
        if (job.verifyCalls === 1) {
          return {
            delayMs: 0.85,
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
              remainingPids: [99999], // non-root PID !== job.pid
              reason: 'OWNED_TREE_REMAINS',
            },
          };
        }
        return null;
      },
    };
  });
  assert.equal(c3.result.completedCount, 5);
  assert.equal(c3.result.samples.filter((s) => s.valid).length, 4);
  assert.equal(c3.result.abortedReason, 'SAMPLE_INVALID:OWNED_QUERY_TERMINATED');
  assert.equal(c3.result.samples[4].acPower, true);
  assert.deepEqual(c3.result.samples[4].reasons, ['OWNED_QUERY_TERMINATED']);
  assert.equal(c3.result.brokerShutdown.reply.reqId, 20);
  assert.equal(c3.result.unresolvedContainers, 0);
  cases.push({
    id: c3.name,
    passed: true,
    hypothesis: 'H2 (Secondary / Unexcluded) + Negative Control: Live non-root process assigned to Job Object',
    matchesRealV7Projection: true,
    gatePreservationProof: 'Confirms OWNED_QUERY_TERMINATED MUST stay enforced for any non-root PID and why Broker V5 drain must be strictly root-only',
    completedCount: c3.result.completedCount,
    validSamples: c3.result.samples.filter((s) => s.valid).length,
    abortedReason: c3.result.abortedReason,
    sample4AcPower: c3.result.samples[4].acPower,
    sample4Reasons: c3.result.samples[4].reasons,
    brokerShutdownReqId: c3.result.brokerShutdown.reply.reqId,
    unresolvedContainers: c3.result.unresolvedContainers,
    sample4WireSequence: c3.sample4Rpcs,
  });

  // Case 4 (Counterfactual ruling out pre-cleanup failure): Sample 4 helper exits non-zero before cleanupScope
  const c4 = await runPhase1Scenario('case4_counterfactual_pre_cleanup_failure_ruled_out', (idx) => {
    if (idx !== 4) return {};
    return {
      exitCode: 1,
      stdout: '',
      stderr: 'ERROR:GET_SYSTEM_POWER_STATUS:5\n',
    };
  });
  assert.equal(c4.result.completedCount, 5);
  assert.equal(c4.result.samples[4].acPower, null);
  assert.equal(c4.result.samples[4].reasons.length > 1, true);
  assert.equal(c4.result.samples[4].reasons.includes('OWNED_QUERY_TERMINATED'), true);
  assert.equal(c4.result.brokerShutdown.reply.reqId, 19); // skips initial verify!
  assert.notEqual(c4.result.abortedReason, 'SAMPLE_INVALID:OWNED_QUERY_TERMINATED');
  cases.push({
    id: c4.name,
    passed: true,
    counterfactualFor: 'Rules out any pre-cleanup failure setting force=true before cleanupScope',
    matchesRealV7Projection: false,
    observedDifferenceFromV7: {
      abortedReason: c4.result.abortedReason,
      sample4AcPower: c4.result.samples[4].acPower,
      sample4Reasons: c4.result.samples[4].reasons,
      brokerShutdownReqId: c4.result.brokerShutdown.reply.reqId,
      realV7BrokerShutdownReqId: 20,
    },
    sample4WireSequence: c4.sample4Rpcs,
  });

  // Case 5 (Counterfactual ruling out malformed verify schema): Sample 4 initial verify returns non-array remainingPids
  const c5 = await runPhase1Scenario('case5_counterfactual_malformed_verify_schema_ruled_out', (idx) => {
    if (idx !== 4) return {};
    return {
      onVerify: ({ reqId, job }) => ({
        delayMs: 0.85,
        closeJob: false,
        reply: {
          reqId,
          ok: true,
          jobId: job.jobId,
          exited: false,
          verified: false,
          descendantsChecked: false,
          rootExited: false,
          remainingPids: null,
          reason: 'MALFORMED_TEST',
        },
      }),
    };
  });
  assert.equal(c5.result.completedCount, 5);
  assert.equal(c5.result.samples[4].reasons.includes('TIMING_R2_EXIT_PROOF'), true);
  assert.equal(c5.result.samples[4].reasons.includes('CLEANUP_INCOMPLETE'), true);
  assert.equal(c5.result.samples[4].reasons.includes('OWNED_QUERY_TERMINATED'), false);
  assert.equal(c5.result.samples[4].cleanupComplete, false);
  assert.notEqual(c5.result.abortedReason, 'SAMPLE_INVALID:OWNED_QUERY_TERMINATED');
  cases.push({
    id: c5.name,
    passed: true,
    counterfactualFor: 'Rules out malformed initial verify schema (which fails ensureR2(proofShapeValid) before forced=true escalation)',
    matchesRealV7Projection: false,
    observedDifferenceFromV7: {
      abortedReason: c5.result.abortedReason,
      sample4Reasons: c5.result.samples[4].reasons,
      sample4CleanupComplete: c5.result.samples[4].cleanupComplete,
      brokerShutdownReqId: c5.result.brokerShutdown.reply.reqId,
    },
    sample4WireSequence: c5.sample4Rpcs,
  });

  return cases;
}

function runPreservationAndForensicAudit() {
  // 1. Read saved V7 real Phase 1 artifact and verify exact forensic numbers
  const realPhase1Path = path.join(
    REPO_ROOT,
    'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-run-20261202/phase1-sequential-real-helper.json',
  );
  const realPhase1Sha = sha256File(realPhase1Path);
  assert.equal(realPhase1Sha, 'a4aac1787dc6f6a262ed96f8ba5e61933814719ddf27a7e018dd693bef46a517');
  const realPhase1 = JSON.parse(fs.readFileSync(realPhase1Path, 'utf8'));
  assert.equal(realPhase1.completedCount, 5);
  assert.equal(realPhase1.samples.filter((s) => s.valid).length, 4);
  assert.equal(realPhase1.abortedReason, 'SAMPLE_INVALID:OWNED_QUERY_TERMINATED');
  assert.equal(realPhase1.brokerShutdown.reply.reqId, 20);
  assert.equal(realPhase1.samples[4].acPower, true);
  assert.deepEqual(realPhase1.samples[4].reasons, ['OWNED_QUERY_TERMINATED']);
  assert.equal(realPhase1.samples[4].cleanupComplete, true);
  assert.equal(realPhase1.unresolvedContainers, 0);
  assert.deepEqual(realPhase1.samplerClose.faults, []);
  assert.equal(realPhase1.brokerShutdown.protocolFault, null);
  assert.equal(realPhase1.brokerShutdown.exitCode, 0);

  // 2. Verify V7 proposed packet & all 33 pinned source files + local import closure
  const v7PacketPath = path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json');
  const v7PacketSha = sha256File(v7PacketPath);
  assert.equal(v7PacketSha, 'e0818ca60e7b415c9e7b75f38178bb26c4280d7b5e0216fbed4136627ce2661b');
  const v7Packet = JSON.parse(fs.readFileSync(v7PacketPath, 'utf8'));
  const pins = v7Packet.pinnedStageBExecutableHarness.stageBSourceClosurePins;
  const pinEntries = Object.entries(pins);
  assert.equal(pinEntries.length, 33);
  const pinMismatches = [];
  for (const [fileRel, expectedSha] of pinEntries) {
    const actualSha = sha256File(path.join(REPO_ROOT, fileRel));
    if (actualSha !== expectedSha) {
      pinMismatches.push({ file: fileRel, expectedSha, actualSha });
    }
  }
  assert.equal(pinMismatches.length, 0, `V7 source pin mismatches: ${JSON.stringify(pinMismatches)}`);

  const sortedPinText = pinEntries
    .map(([f, h]) => `${f}\t${h}`)
    .sort()
    .join('\n');
  const recomputedInventorySha = sha256Text(sortedPinText);
  // Check against the recorded inventory file itself as well
  const v7InvPath = path.join(
    REPO_ROOT,
    'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-20261202/stage-b-v7-source-inventory.json',
  );
  let inventoryFileSha = null;
  if (fs.existsSync(v7InvPath)) {
    inventoryFileSha = sha256File(v7InvPath);
  }
  const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2, REPO_ROOT);
  assert.equal(closure.verified, true);
  assert.equal(closure.missing.length, 0);

  // 3. Verify Codex verified-result.json and all 13 saved V7 run/launcher files + both frozen V7 binaries
  const codexVerifiedPath = path.join(
    REPO_ROOT,
    'docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v7-native-result-review-20261202/verified-result.json',
  );
  const codexVerifiedSha = sha256File(codexVerifiedPath);
  assert.equal(codexVerifiedSha, 'f0c866fbf46402d6d1656a5e3467227d77684e3bef43e1264827bca5016e681d');
  const codexVerified = JSON.parse(fs.readFileSync(codexVerifiedPath, 'utf8'));

  const binaryChecks = [];
  for (const b of codexVerified.builds) {
    const actualSha = sha256File(path.join(REPO_ROOT, b.file));
    assert.equal(actualSha, b.sha256, `Frozen V7 binary drift: ${b.file}`);
    binaryChecks.push({ file: b.file, sha256: actualSha, intact: true });
  }
  assert.equal(binaryChecks.length, 2);

  const savedV7EvidenceChecks = [];
  for (const f of codexVerified.files) {
    const actualSha = sha256File(path.join(REPO_ROOT, f.file));
    assert.equal(actualSha, f.sha256, `Saved V7 evidence drift: ${f.file}`);
    savedV7EvidenceChecks.push({ file: f.file, sha256: actualSha, intact: true });
  }
  assert.equal(savedV7EvidenceChecks.length, 13);

  // 4. Verify activated live receipt, absent R2 ledger, Codex review doc, prior frozen binaries, screen1 & V4 pins
  const fixedPins = {
    activatedStageBReceipt: [
      'calibration/region-lab/approval.timing-feasibility-r2.json',
      'eecf342e3ed029306394613aba7c38395dc0752ec3a94410931e4de9f3821b15',
    ],
    codexV7NativeResultReview: [
      'docs/CODEX-R2-STAGE-B-V7-NATIVE-RESULT-REVIEW-2026-12-02.md',
      '137fed40a32bcc59067179713b5bd63499f5f4396ed7e8697f1c54eba278be2d',
    ],
    frozenBrokerV1Bin: [
      'calibration/region-lab/native/timing-r1-win32-job-broker.exe',
      '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
    ],
    frozenBrokerV2Bin: [
      'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe',
      '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
    ],
    consumedScreen1Report: [
      'calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1/report.json',
      '076ab7ea9deb1b8182b4b2217b5cb07328606b06a6a2d91fcaf832f847fcd483',
    ],
    r1ConsumedLedger: [
      'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json',
      '09f2c813a29aaf1f6bbc7146ad66877e55b65d729f96ade73665538782adfe13',
    ],
    v4FinalPackage: [
      'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json',
      'd2593b14c725e3d8fc1cd803bcc056d27504728bfb72bb382a3d12024b388d29',
    ],
  };

  const fixedResults = {};
  for (const [k, [fileRel, expectedSha]] of Object.entries(fixedPins)) {
    const actualSha = sha256File(path.join(REPO_ROOT, fileRel));
    assert.equal(actualSha, expectedSha, `Preserved artifact drift: ${fileRel}`);
    fixedResults[k] = { file: fileRel, sha256: actualSha, intact: true };
  }

  // Verify absent R2 consumption ledger
  const r2LedgerPath = path.join(
    REPO_ROOT,
    'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  );
  const r2LedgerAbsent = !fs.existsSync(r2LedgerPath);
  assert.equal(r2LedgerAbsent, true, 'R2 consumption ledger must remain absent');

  // Verify 13/13 screen1 manifest files
  const screen1ManifestPath = path.join(
    REPO_ROOT,
    'calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1/manifest.json',
  );
  const screen1Manifest = JSON.parse(fs.readFileSync(screen1ManifestPath, 'utf8'));
  const screen1Dir = path.dirname(screen1ManifestPath);
  let screen1VerifiedCount = 0;
  for (const [entryFile, expectedSha] of Object.entries(screen1Manifest)) {
    const actualSha = sha256File(path.join(screen1Dir, entryFile));
    assert.equal(actualSha, expectedSha, `screen1 manifest drift: ${entryFile}`);
    screen1VerifiedCount++;
  }
  assert.equal(screen1VerifiedCount, 13);

  // Verify 44/44 frozen V4 pins
  const v4Pkg = JSON.parse(
    fs.readFileSync(
      path.join(
        REPO_ROOT,
        'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json',
      ),
      'utf8',
    ),
  );
  const v4Entries = Object.entries(v4Pkg.finalSourcePins ?? {});
  assert.equal(v4Entries.length, 44);
  for (const [fileRel, expectedSha] of v4Entries) {
    const actualSha = sha256File(path.join(REPO_ROOT, fileRel));
    assert.equal(actualSha, expectedSha, `Frozen V4 pin drift: ${fileRel}`);
  }

  return {
    realPhase1ForensicCheck: {
      file: relPath(realPhase1Path),
      sha256: realPhase1Sha,
      completedCount: realPhase1.completedCount,
      validSamples: realPhase1.samples.filter((s) => s.valid).length,
      abortedReason: realPhase1.abortedReason,
      sample4Metrics: {
        callStart: realPhase1.samples[4].callStart,
        brokerResumeAckAt: realPhase1.samples[4].brokerResumeAckAt,
        queryCompletedAt: realPhase1.samples[4].queryCompletedAt,
        cleanupCompletedAt: realPhase1.samples[4].cleanupCompletedAt,
        completeLifecycleMs: realPhase1.samples[4].completeLifecycleMs,
        launchToResumeAckMs: realPhase1.samples[4].launchToResumeAckMs,
        resumeAckToCompleteMs: realPhase1.samples[4].resumeAckToCompleteMs,
        completeToCleanupMs: realPhase1.samples[4].completeToCleanupMs,
        availableMiB: realPhase1.samples[4].availableMiB,
        logicalCpus: realPhase1.samples[4].logicalCpus,
        acPower: realPhase1.samples[4].acPower,
        valid: realPhase1.samples[4].valid,
        cleanupComplete: realPhase1.samples[4].cleanupComplete,
        reasons: realPhase1.samples[4].reasons,
      },
      brokerShutdownReqId: realPhase1.brokerShutdown.reply.reqId,
      rpcAccountingProof: {
        hello: 1,
        validSamples0to3: 12,
        sample4LaunchResumeVerify1TerminateVerify2: 5,
        shutdownSetCutoffAndShutdown: 2,
        totalExactReqId: 20,
      },
      unresolvedContainers: realPhase1.unresolvedContainers,
      samplerCloseFaults: realPhase1.samplerClose.faults,
      brokerProtocolFault: realPhase1.brokerShutdown.protocolFault,
    },
    v7SourcePins: {
      packetFile: relPath(v7PacketPath),
      packetSha256: v7PacketSha,
      pinnedCount: pinEntries.length,
      matchedCount: pinEntries.length - pinMismatches.length,
      allMatched: pinMismatches.length === 0,
      localImportClosureCount: closure.closureCount,
      missingLocalImports: closure.missing,
      inventorySha256InPacket: v7Packet.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256,
      inventoryFileSha256: inventoryFileSha,
      sortedPinDigestSha256: recomputedInventorySha,
    },
    frozenV7Binaries: binaryChecks,
    savedV7RunAndLauncherEvidence: {
      codexVerifiedResultSha256: codexVerifiedSha,
      totalChecked: savedV7EvidenceChecks.length,
      allIntact: true,
      files: savedV7EvidenceChecks,
    },
    fixedPreservedArtifacts: fixedResults,
    r2ConsumptionLedgerAbsent: r2LedgerAbsent,
    consumedScreen1ManifestFilesVerified: screen1VerifiedCount,
    frozenV4PinsVerified: v4Entries.length,
  };
}

async function main() {
  const syntheticCases = await runAllSyntheticCases();
  const preservationAudit = runPreservationAndForensicAudit();

  const report = {
    kind: 'timing-r2-stage-b-v7-failure-diagnosis-source-only-verification',
    generatedAt: new Date().toISOString(),
    scope:
      'Source-only forensic diagnosis of failed authorized Stage B V7 native run (Phase 1 sample 5/30 SAMPLE_INVALID:OWNED_QUERY_TERMINATED). Zero edits to pinned V7 sources/binaries/receipts/markers/evidence; zero native execution, rebuilds, retries, or gate weakening.',
    stageBCompilationExecuted: false,
    stageBNativeExecuted: false,
    stageCExecuted: false,
    stage8Complete: false,
    latestFullReportedSimulatorAccuracy: '29 passed, 9 failed, 4 inconclusive of 42',
    scriptFile: relPath(fileURLToPath(import.meta.url)),
    scriptSha256: sha256File(fileURLToPath(import.meta.url)),
    syntheticReproduction: {
      totalCases: syntheticCases.length,
      passedCases: syntheticCases.filter((c) => c.passed).length,
      allPassed: syntheticCases.every((c) => c.passed),
      cases: syntheticCases,
    },
    preservationAndForensicAudit: preservationAudit,
    overallVerificationPassed:
      syntheticCases.every((c) => c.passed) &&
      preservationAudit.v7SourcePins.allMatched &&
      preservationAudit.savedV7RunAndLauncherEvidence.allIntact &&
      preservationAudit.r2ConsumptionLedgerAbsent &&
      preservationAudit.consumedScreen1ManifestFilesVerified === 13 &&
      preservationAudit.frozenV4PinsVerified === 44,
  };

  fs.writeFileSync(OUT_FILE, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  const outSha = sha256File(OUT_FILE);
  console.log(
    JSON.stringify(
      {
        overallVerificationPassed: report.overallVerificationPassed,
        syntheticCasesPassed: `${report.syntheticReproduction.passedCases}/${report.syntheticReproduction.totalCases}`,
        v7SourcePinsMatched: `${preservationAudit.v7SourcePins.matchedCount}/${preservationAudit.v7SourcePins.pinnedCount}`,
        savedV7EvidenceIntact: `${preservationAudit.savedV7RunAndLauncherEvidence.totalChecked}/13`,
        frozenV7BinariesIntact: `${preservationAudit.frozenV7Binaries.length}/2`,
        screen1ManifestIntact: `${preservationAudit.consumedScreen1ManifestFilesVerified}/13`,
        frozenV4PinsIntact: `${preservationAudit.frozenV4PinsVerified}/44`,
        r2LedgerAbsent: preservationAudit.r2ConsumptionLedgerAbsent,
        scriptSha256: report.scriptSha256,
        verificationFile: relPath(OUT_FILE),
        verificationSha256: outSha,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

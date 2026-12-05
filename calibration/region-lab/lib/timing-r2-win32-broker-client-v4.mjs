import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { authorizationR2, ensureR2, finiteR2 } from './timing-r2-core.mjs';
import { fileHash } from './timing-r1-native-v3.mjs';
import { isCleanupCutoffExpiredR2 } from './timing-r2-host-sampler.mjs';
import {
  DEFAULT_POWER_HELPER_EXE,
  DEFAULT_POWER_HELPER_SRC,
  MAX_CONTROL_LINE_BYTES_V3,
  MAX_HELLO_RTT_MS_V3,
  POWER_HELPER_SOURCE_SHA,
  Win32JobBrokerClientV3,
  verifyFrozenStageBBinariesR2,
} from './timing-r2-win32-broker-client-v3.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const isFiniteNumber = (n) => typeof n === 'number' && Number.isFinite(n);

export const BROKER_V4_SOURCE_SHA = '636018e8440bd3e2d447da3454361528beb8db8b04d55fda5150926c86865ac8';
export const DEFAULT_BROKER_V4_EXE = path.resolve(here, '../native/timing-r2-win32-job-broker-v4.exe');
export const DEFAULT_BROKER_V4_SRC = path.resolve(here, '../native/timing-r2-win32-job-broker-v4.cs');
export const MAX_CONTROL_LINE_BYTES_V4 = MAX_CONTROL_LINE_BYTES_V3;

/**
 * Exact checked conservative conversion from milliseconds to Stopwatch ticks:
 * floor((ms * frequency) / 1000.0) with finite, positive-frequency, and overflow guards.
 * Mirrors timing-r2-win32-job-broker-v4.cs TryConvertMsToTicksConservative.
 */
export function convertMsToStopwatchTicksConservativeR2(ms, frequency) {
  if (!Number.isFinite(ms) || !Number.isSafeInteger(frequency) || frequency <= 0) {
    return { ok: false, ticks: null, reason: 'ARITHMETIC_UNREPRESENTABLE' };
  }
  const raw = Math.floor((ms * frequency) / 1000.0);
  if (!Number.isFinite(raw) || raw < -1e15 || raw > 1e15 || !Number.isSafeInteger(raw)) {
    return { ok: false, ticks: null, reason: 'ARITHMETIC_UNREPRESENTABLE' };
  }
  return { ok: true, ticks: raw, reason: null };
}

export function verifyFrozenStageBBinariesV4R2({
  brokerBinaryPath = DEFAULT_BROKER_V4_EXE,
  brokerSourcePath = DEFAULT_BROKER_V4_SRC,
  helperBinaryPath = DEFAULT_POWER_HELPER_EXE,
  helperSourcePath = DEFAULT_POWER_HELPER_SRC,
  expectedBrokerBinarySha256,
  expectedHelperBinarySha256,
  expectedBrokerSourceSha256 = BROKER_V4_SOURCE_SHA,
  expectedHelperSourceSha256 = POWER_HELPER_SOURCE_SHA,
  hashFn = fileHash,
  existsFn = fs.existsSync,
} = {}) {
  return verifyFrozenStageBBinariesR2({
    brokerBinaryPath,
    brokerSourcePath,
    helperBinaryPath,
    helperSourcePath,
    expectedBrokerBinarySha256,
    expectedHelperBinarySha256,
    expectedBrokerSourceSha256,
    expectedHelperSourceSha256,
    hashFn,
    existsFn,
  });
}

function deepFreezeSnapshot(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return Object.freeze(obj.map((item) => deepFreezeSnapshot(item)));
  }
  const copy = {};
  for (const key of Object.keys(obj)) {
    copy[key] = deepFreezeSnapshot(obj[key]);
  }
  return Object.freeze(copy);
}

/**
 * Versioned Stage B V5 parent-owned Win32 Job Object broker V4 transport client.
 * Preserves accepted R1/R1a V3 transport untouched in timing-r2-win32-broker-client-v3.mjs
 * and adds:
 * - Exact protocolVersion===5, brokerVersion===4, emergencyCleanupProofSupported===true hello check
 * - Tracked affirmative broker acknowledgment of set-cleanup-cutoff (cutoffAcknowledged + brokerCutoffTicks)
 * - Write-once immutable capture of emergency-cleanup-proof BEFORE fatal:true (rejecting post-fatal & replayed frames)
 * - Strict complete wire/identity/schema/parent-cutoff/exit-code validation via getVerifiedEmergencyJobProof()
 */
export class Win32JobBrokerClientV4 extends Win32JobBrokerClientV3 {
  constructor(opts = {}) {
    const syntheticTransport = opts.syntheticTransport === true;
    const brokerBinaryPath = opts.brokerBinaryPath ?? DEFAULT_BROKER_V4_EXE;
    const brokerSourcePath = opts.brokerSourcePath ?? DEFAULT_BROKER_V4_SRC;
    const helperBinaryPath = opts.helperBinaryPath ?? DEFAULT_POWER_HELPER_EXE;
    const helperSourcePath = opts.helperSourcePath ?? DEFAULT_POWER_HELPER_SRC;

    if (syntheticTransport) {
      super({
        ...opts,
        brokerBinaryPath,
        brokerSourcePath,
        helperBinaryPath,
        helperSourcePath,
        syntheticTransport: true,
      });
    } else {
      // Verify V4 source hash before delegating to super with synthetic bypass disabled cleanly via V4 binary check.
      authorizationR2(opts.receipt, { stage: 'stageB' });
      const v4Prov = verifyFrozenStageBBinariesV4R2({
        brokerBinaryPath,
        brokerSourcePath,
        helperBinaryPath,
        helperSourcePath,
        expectedBrokerBinarySha256: opts.expectedBrokerBinarySha256,
        expectedHelperBinarySha256: opts.expectedHelperBinarySha256,
      });
      super({
        ...opts,
        brokerBinaryPath,
        brokerSourcePath,
        helperBinaryPath,
        helperSourcePath,
        syntheticTransport: true,
        transportFactory: () => {
          throw new Error('TIMING_R2_UNREACHABLE_SYNTHETIC_FACTORY');
        },
      });
      this.syntheticTransport = false;
      this.transportFactory = null;
      this.provenance = v4Prov;
    }

    this.cutoffAcknowledged = false;
    this.brokerCutoffTicks = null;
    this.emergencyCleanupProofSnapshot = null;
    this.emergencyProofReceivedAtParentMs = null;
    this.emergencyProofReplayFault = false;
  }

  async hello(sessionId) {
    ensureR2(typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 80, 'INVALID_SESSION_ID');
    const helloSentParentMs = this.now();
    const reply = await this.sendRpc({ type: 'hello', sessionId }, { capMs: MAX_HELLO_RTT_MS_V3 });
    const helloRecvParentMs = this.now();
    const rtt = helloRecvParentMs - helloSentParentMs;
    ensureR2(
      reply &&
        reply.ok === true &&
        reply.type === 'hello-ack' &&
        reply.protocolVersion === 5 &&
        reply.brokerVersion === 4 &&
        reply.emergencyCleanupProofSupported === true &&
        reply.mode === this.mode &&
        reply.pinnedHelperSha256 === this.expectedHelperBinarySha256 &&
        reply.sessionId === sessionId &&
        Number.isSafeInteger(reply.brokerHelloTick) &&
        Number.isSafeInteger(reply.brokerTickFrequency) &&
        reply.brokerTickFrequency > 0 &&
        rtt >= 0 &&
        rtt <= MAX_HELLO_RTT_MS_V3,
      'BROKER_HELLO_INVALID',
    );
    this.helloAnchor = {
      sessionId,
      brokerPid: reply.brokerPid,
      brokerHelloTick: reply.brokerHelloTick,
      brokerTickFrequency: reply.brokerTickFrequency,
      helloSentParentMs,
      helloRecvParentMs,
      rttMs: rtt,
      protocolVersion: 5,
      brokerVersion: 4,
      emergencyCleanupProofSupported: true,
    };
    return this.helloAnchor;
  }

  async setCleanupCutoff({ cleanupDeadlineEpochMs }) {
    ensureR2(this.helloAnchor !== null, 'HELLO_REQUIRED');
    ensureR2(isFiniteNumber(cleanupDeadlineEpochMs), 'CLEANUP_DEADLINE_INVALID');
    if (this.cutoffLocked) {
      return {
        ok: this.cutoffAcknowledged,
        alreadyLocked: true,
        cutoffAcknowledged: this.cutoffAcknowledged,
        brokerCutoffTicks: this.brokerCutoffTicks,
        lockedCleanupDeadlineParentMs: this.lockedCleanupDeadlineParentMs,
        lockedCleanupDeadlineEpochMs: this.lockedCleanupDeadlineEpochMs,
      };
    }

    const nowAt = this.now();
    const cleanupDeadlineParentMs = Math.min(nowAt + 5000, cleanupDeadlineEpochMs - this.timeOrigin);
    const cutoffDeltaFromHelloRecvMs = cleanupDeadlineParentMs - this.helloAnchor.helloRecvParentMs;
    const convCheck = convertMsToStopwatchTicksConservativeR2(
      cutoffDeltaFromHelloRecvMs,
      this.helloAnchor.brokerTickFrequency,
    );
    ensureR2(convCheck.ok, 'ARITHMETIC_UNREPRESENTABLE');

    this.cutoffLocked = true;
    this.lockedCleanupDeadlineParentMs = cleanupDeadlineParentMs;
    this.lockedCleanupDeadlineEpochMs = Math.min(cleanupDeadlineEpochMs, this.timeOrigin + cleanupDeadlineParentMs);

    const reply = await this.sendRpc(
      {
        type: 'set-cleanup-cutoff',
        sessionId: this.helloAnchor.sessionId,
        brokerHelloTick: this.helloAnchor.brokerHelloTick,
        brokerTickFrequency: this.helloAnchor.brokerTickFrequency,
        helloSentParentMs: this.helloAnchor.helloSentParentMs,
        helloRecvParentMs: this.helloAnchor.helloRecvParentMs,
        cleanupDeadlineParentMs,
        cutoffDeltaFromHelloRecvMs,
      },
      { capMs: Math.max(100, Math.min(5000, Math.max(1, cleanupDeadlineParentMs - nowAt))) },
    );

    const ackOk = Boolean(
      reply &&
        reply.ok === true &&
        reply.expiredBeforeReceipt === false &&
        reply.cutoffBoundByParent === true &&
        Number.isSafeInteger(reply.brokerCutoffTicks),
    );
    if (ackOk) {
      this.cutoffAcknowledged = true;
      this.brokerCutoffTicks = reply.brokerCutoffTicks;
    }
    return {
      ...reply,
      cutoffAcknowledged: this.cutoffAcknowledged,
      brokerCutoffTicks: this.brokerCutoffTicks,
      lockedCleanupDeadlineParentMs: this.lockedCleanupDeadlineParentMs,
      lockedCleanupDeadlineEpochMs: this.lockedCleanupDeadlineEpochMs,
    };
  }

  handleBrokerMessage(msg) {
    // Capture emergency-cleanup-proof ONLY while !this.protocolFault (proof after fatal:true is dropped by onStdoutData).
    // Capture write-once; a duplicate/replayed emergency-cleanup-proof marks a replay fault.
    if (msg.type === 'emergency-cleanup-proof') {
      if (this.emergencyCleanupProofSnapshot !== null) {
        this.emergencyProofReplayFault = true;
        return;
      }
      this.emergencyCleanupProofSnapshot = deepFreezeSnapshot(msg);
      this.emergencyProofReceivedAtParentMs = this.now();
      return;
    }
    super.handleBrokerMessage(msg);
  }

  /**
   * Strict complete validation of a broker-emitted emergency-cleanup-proof frame against:
   * - Exact OS broker exit + expected exit code (1 for CONTROL_LINE_TOO_LARGE, 0 for STDIN_EOF)
   * - Prior acknowledged parent cutoff binding (cutoffAcknowledged + cutoffBoundByParent + matching brokerCutoffTicks)
   * - Write-once non-replayed emergency-cleanup-proof snapshot received before fatal:true
   * - Exact sessionId & trigger match + top-level affirmative flags + zero unresolvedCount
   * - Parent-side monotonic cutoff checks at both receipt time and verification time
   * - Complete 1:1 jobs[] identity coverage (zero duplicates, zero missing, zero unseen/extra jobs)
   * - Strict R1a raw-array remainingPids check + safe non-negative assignedCount===0 + root/descendant exit flags
   */
  getVerifiedEmergencyJobProof({
    jobId,
    expectedTrigger,
    expectedPid,
    expectedIdentityToken,
    expectedExitCode,
    expectedJobIds = [],
    deadlineAt = null,
    cleanupDeadlineEpochMs = null,
  } = {}) {
    const fail = (reason, extra = {}) => ({
      ok: false,
      exited: false,
      verified: false,
      rootExited: false,
      descendantsChecked: false,
      assignedCount: null,
      inBudget: false,
      remainingPids: null,
      containerId: jobId ?? null,
      pid: expectedPid ?? null,
      identityToken: expectedIdentityToken ?? null,
      verifiedAt: this.now(),
      trigger: expectedTrigger ?? null,
      reason,
      ...extra,
    });

    if (!this.exited) {
      return fail('BROKER_NOT_EXITED');
    }
    if (Number.isSafeInteger(expectedExitCode) && this.exitCode !== expectedExitCode) {
      return fail(`BROKER_UNEXPECTED_EXIT_CODE:${this.exitCode}`);
    }
    if (
      !this.cutoffAcknowledged ||
      !Number.isSafeInteger(this.brokerCutoffTicks) ||
      !isFiniteNumber(this.lockedCleanupDeadlineParentMs) ||
      !isFiniteNumber(this.lockedCleanupDeadlineEpochMs)
    ) {
      return fail('EMERGENCY_CUTOFF_NOT_ACKNOWLEDGED');
    }
    if (
      (deadlineAt !== null && deadlineAt !== undefined && !isFiniteNumber(deadlineAt)) ||
      (cleanupDeadlineEpochMs !== null && cleanupDeadlineEpochMs !== undefined && !isFiniteNumber(cleanupDeadlineEpochMs))
    ) {
      return fail('EMERGENCY_CUTOFF_INVALID_CALLER_BOUND');
    }

    // Clamp receipt and verification bounds to the EARLIEST of the acknowledged stored monotonic cutoff,
    // its stored epoch mapping, and any finite caller-supplied bounds (caller may shorten, NEVER extend).
    const storedDeadlineAt = this.lockedCleanupDeadlineParentMs;
    const storedCutoffEpoch = this.lockedCleanupDeadlineEpochMs;
    const effDeadlineAt = Math.min(
      storedDeadlineAt,
      storedCutoffEpoch - this.timeOrigin,
      ...(isFiniteNumber(deadlineAt) ? [deadlineAt] : []),
      ...(isFiniteNumber(cleanupDeadlineEpochMs) ? [cleanupDeadlineEpochMs - this.timeOrigin] : []),
    );
    const effCutoffEpoch = Math.min(
      storedCutoffEpoch,
      this.timeOrigin + storedDeadlineAt,
      ...(isFiniteNumber(cleanupDeadlineEpochMs) ? [cleanupDeadlineEpochMs] : []),
      ...(isFiniteNumber(deadlineAt) ? [this.timeOrigin + deadlineAt] : []),
    );
    if (this.emergencyProofReplayFault) {
      return fail('EMERGENCY_PROOF_REPLAY_DETECTED');
    }
    const snap = this.emergencyCleanupProofSnapshot;
    if (!snap || typeof snap !== 'object' || snap.type !== 'emergency-cleanup-proof') {
      return fail('EMERGENCY_PROOF_FRAME_MISSING');
    }
    if (snap.cutoffBoundByParent !== true || snap.brokerCutoffTicks !== this.brokerCutoffTicks) {
      return fail('EMERGENCY_PROOF_CUTOFF_NOT_BOUND_BY_PARENT');
    }
    if (!this.helloAnchor || snap.sessionId !== this.helloAnchor.sessionId) {
      return fail('EMERGENCY_PROOF_SESSION_MISMATCH');
    }
    if (typeof expectedTrigger === 'string' && snap.trigger !== expectedTrigger) {
      return fail(`EMERGENCY_PROOF_TRIGGER_MISMATCH:${snap.trigger}`);
    }

    // Parent-side monotonic cutoff checks at BOTH receipt time and now (never trust broker clock alone).
    const recvAt = this.emergencyProofReceivedAtParentMs;
    const receivedLate =
      !finiteR2(recvAt) ||
      (isFiniteNumber(effDeadlineAt) && recvAt >= effDeadlineAt) ||
      (isFiniteNumber(effCutoffEpoch) && this.timeOrigin + recvAt >= effCutoffEpoch);
    const expiredNow = isCleanupCutoffExpiredR2({
      now: () => this.now(),
      deadlineAt: effDeadlineAt,
      cleanupDeadlineEpochMs: effCutoffEpoch,
      timeOrigin: this.timeOrigin,
    });
    if (receivedLate || expiredNow) {
      return fail('STALE_EMERGENCY_EXIT_PROOF');
    }

    if (
      snap.expiredBeforeOrDuringCleanup !== false ||
      snap.inBudgetVerified !== true ||
      snap.allVerifiedEmpty !== true ||
      !Number.isSafeInteger(snap.unresolvedCount) ||
      snap.unresolvedCount !== 0
    ) {
      return fail(typeof snap.reason === 'string' && snap.reason.length > 0 ? snap.reason : 'EMERGENCY_PROOF_NEGATIVE_SUMMARY');
    }

    if (!Array.isArray(snap.jobs) || snap.jobs.length === 0) {
      return fail('EMERGENCY_PROOF_JOBS_MISSING');
    }

    const expectedSet = new Set([
      ...(Array.isArray(expectedJobIds) ? expectedJobIds : []),
      ...this.activeJobIds,
      ...(typeof jobId === 'string' && jobId.length > 0 ? [jobId] : []),
    ]);

    const seenJobIds = new Set();
    let targetEntry = null;

    for (const j of snap.jobs) {
      if (!j || typeof j !== 'object' || Array.isArray(j) || typeof j.jobId !== 'string' || j.jobId.length === 0) {
        return fail('EMERGENCY_PROOF_JOB_ENTRY_MALFORMED');
      }
      if (seenJobIds.has(j.jobId)) {
        return fail(`EMERGENCY_PROOF_DUPLICATE_JOB_ID:${j.jobId}`);
      }
      seenJobIds.add(j.jobId);

      if (!expectedSet.has(j.jobId)) {
        return fail(`EMERGENCY_PROOF_UNSEEN_JOB_ID:${j.jobId}`);
      }

      const hasRemaining = Object.prototype.hasOwnProperty.call(j, 'remainingPids');
      const remainingIsArray = hasRemaining && Array.isArray(j.remainingPids);
      if (!remainingIsArray) {
        return fail('VERIFY_REMAINING_PIDS_INVALID_SCHEMA');
      }
      if (!Number.isSafeInteger(j.assignedCount) || j.assignedCount < 0) {
        return fail('EMERGENCY_PROOF_INVALID_ASSIGNED_COUNT');
      }
      const entryComplete = Boolean(
        j.exited === true &&
          j.verified === true &&
          j.rootExited === true &&
          j.descendantsChecked === true &&
          j.lateAfterCutoff === false &&
          j.assignedCount === 0 &&
          j.remainingPids.length === 0 &&
          j.reason === null,
      );
      if (!entryComplete) {
        return fail(typeof j.reason === 'string' && j.reason.length > 0 ? j.reason : 'EMERGENCY_PROOF_JOB_NOT_VERIFIED');
      }
      if (j.jobId === jobId) {
        targetEntry = j;
      }
    }

    for (const reqId of expectedSet) {
      if (!seenJobIds.has(reqId)) {
        return fail(`EMERGENCY_PROOF_MISSING_OWNED_JOB:${reqId}`);
      }
    }

    if (
      !targetEntry ||
      targetEntry.jobId !== jobId ||
      targetEntry.pid !== expectedPid ||
      targetEntry.identityToken !== expectedIdentityToken
    ) {
      return fail('EMERGENCY_CLEANUP_PROOF_IDENTITY_MISMATCH');
    }

    // All complete wire, schema, identity, cutoff, and exit-code checks passed -> release target jobId ownership.
    this.activeJobIds.delete(jobId);
    return {
      ok: true,
      exited: true,
      verified: true,
      rootExited: true,
      descendantsChecked: true,
      assignedCount: 0,
      inBudget: true,
      remainingPids: [],
      containerId: jobId,
      pid: expectedPid,
      identityToken: expectedIdentityToken,
      verifiedAt: recvAt,
      trigger: expectedTrigger,
      cutoffBoundByParent: true,
      brokerCutoffTicks: this.brokerCutoffTicks,
      reason: null,
    };
  }
}

/**
 * Real production Stage B CLI emergency owned-tree exit verifier for Broker V4.
 * Strictly validates broker-emitted emergency-cleanup-proof via Win32JobBrokerClientV4
 * with zero synthetic fallback and zero broker-exit-only shortcuts.
 */
export function createBrokerV4EmergencyExitVerifierR2() {
  return async function verifyBrokerV4OwnedEmergencyExit({
    handle,
    broker,
    trigger,
    expectedJobIds = [],
    deadlineAt,
    cleanupDeadlineEpochMs,
  }) {
    if (!broker || typeof broker.getVerifiedEmergencyJobProof !== 'function') {
      return {
        ok: false,
        exited: false,
        verified: false,
        rootExited: false,
        descendantsChecked: false,
        inBudget: false,
        remainingPids: null,
        containerId: handle?.containerId ?? null,
        pid: handle?.pid ?? null,
        identityToken: handle?.identityToken ?? null,
        reason: 'BROKER_V4_EMERGENCY_VERIFIER_UNSUPPORTED',
      };
    }
    const expectedExitCode = trigger === 'CONTROL_LINE_TOO_LARGE' ? 1 : trigger === 'STDIN_EOF' ? 0 : null;
    return broker.getVerifiedEmergencyJobProof({
      jobId: handle?.containerId,
      expectedTrigger: trigger,
      expectedPid: handle?.pid,
      expectedIdentityToken: handle?.identityToken,
      expectedExitCode,
      expectedJobIds,
      deadlineAt,
      cleanupDeadlineEpochMs,
    });
  };
}

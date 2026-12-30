import { performance } from 'node:perf_hooks';
import {
  authorizationR2,
  ensureR2,
  finiteR2,
  packetR2,
  parsePowerStatusOutputV2,
  resourceGateR2,
} from './timing-r2-core.mjs';
import { DeadlineTimers, TraceLedger } from './timing-r1-timers.mjs';

const SHA64 = /^[a-f0-9]{64}$/;
const isFiniteNumber = (n) => typeof n === 'number' && Number.isFinite(n);

export const STAGE_B_PHASE1_TICK_OFFSETS_MS = Object.freeze(
  Array.from({ length: 30 }, (_, i) => i * 1000),
);

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

export function powerStatusQuerySpecR2({ helperBinarySha256 } = {}) {
  ensureR2(typeof helperBinarySha256 === 'string' && SHA64.test(helperBinarySha256), 'HELPER_SHA256_REQUIRED');
  const limits = packetR2().limits;
  return Object.freeze({
    profile: 'power_status_v2_exact',
    args: Object.freeze([]),
    helperBinarySha256,
    windowsHide: true,
    timeoutMs: limits.powerQueryTimeoutMs,
    maxOutputBytes: limits.powerQueryOutputBytes,
  });
}

export const SUBPHASE_SEMANTICS_R2 = Object.freeze({
  clockDomain: 'sampler_monotonic_ms',
  callStart: 'Sampler monotonic clock at perform() entry before memory read',
  memoryCapturedAt: 'Sampler monotonic clock immediately before readMemory()',
  queryLaunchRequestedAt: 'Sampler monotonic clock immediately before startOwnedQuery() launch request',
  brokerResumeAckAt:
    'Sampler monotonic clock when startOwnedQuery() returns after parent pre-resume registration and broker resume-ack (NOT a child API-start timestamp)',
  queryCompletedAt: 'Sampler monotonic clock when child completion or timeout/stop promise settles',
  cleanupCompletedAt: 'Sampler monotonic clock after cleanupScope() exit verification settles',
  callEnd: 'Sampler monotonic clock at perform() exit before returning sample',
});

export function checkSubPhaseMonotonicityR2(sample) {
  const ordered = [
    sample.callStart,
    sample.memoryCapturedAt,
    sample.queryLaunchRequestedAt,
    sample.brokerResumeAckAt,
    sample.queryCompletedAt,
    sample.cleanupCompletedAt,
    sample.callEnd,
  ].filter((v) => v !== null && v !== undefined);
  for (let i = 0; i < ordered.length; i++) {
    if (!finiteR2(ordered[i])) return false;
    if (i > 0 && ordered[i] < ordered[i - 1]) return false;
  }
  return ordered.length >= 2;
}

export function isCleanupCutoffExpiredR2({
  cleanupDeadlineEpochMs = null,
  deadlineAt = null,
  now = null,
  timeOrigin = null,
} = {}) {
  if (now === null || now === undefined) return false;
  const current = typeof now === 'function' ? now() : now;
  if (!finiteR2(current)) return true;
  if (isFiniteNumber(deadlineAt) && current >= deadlineAt) return true;
  if (isFiniteNumber(cleanupDeadlineEpochMs) && isFiniteNumber(timeOrigin) && timeOrigin + current >= cleanupDeadlineEpochMs) {
    return true;
  }
  return false;
}

/**
 * Strong complete exit-proof validator (R1):
 * Requires affirmative ok, exited, verified, rootExited, descendantsChecked, inBudget,
 * empty remainingPids, and non-expired cutoff evidence. Missing or negative fields fail closed.
 */
export function isVerifiedExitProofR2(
  proof,
  { now = null, deadlineAt = null, cleanupDeadlineEpochMs = null, timeOrigin = null } = {},
) {
  if (!proof || typeof proof !== 'object') return false;
  if (proof.ok !== true) return false;
  if (proof.exited !== true) return false;
  if (proof.verified !== true) return false;
  if (proof.rootExited !== true) return false;
  if (proof.descendantsChecked !== true) return false;
  if (proof.inBudget !== true) return false;
  if (!Array.isArray(proof.remainingPids) || proof.remainingPids.length !== 0) return false;
  if (proof.verifiedAt !== undefined) {
    if (!finiteR2(proof.verifiedAt)) return false;
    if (isFiniteNumber(deadlineAt) && proof.verifiedAt >= deadlineAt) return false;
  }
  if (
    now !== null &&
    now !== undefined &&
    isCleanupCutoffExpiredR2({ now, deadlineAt, cleanupDeadlineEpochMs, timeOrigin })
  ) {
    return false;
  }
  return true;
}

/**
 * R2 owned host sampler adapter (Stage A injectable / zero-native-import).
 * - Replaces PowerShell + System.Windows.Forms with strict GetSystemPowerStatus child contract.
 * - Enforces atomic pre-execution handle guarantees (treeBounded, preExecutionBound,
 *   survivesWorkerTermination, coherent identity) and quarantines/rolls back invalid handles.
 * - Bounds launch + completion under one immutable sample deadline (no reset on resume/completion).
 * - Locks and propagates one immutable monotonic shared cleanup cutoff across close, rollback,
 *   terminateOwnedTree, verifyExited, and late-launch quarantine work.
 */
export class OwnedHostSamplerR2 {
  constructor({
    kind = 'synthetic',
    receipt,
    helperBinarySha256,
    dependencies,
    platform = 'win32',
    now,
    timeOrigin = performance.timeOrigin,
    setTimer,
    clearTimer,
    role = 'common',
    generation = 'r2-resource-1',
    ledger = new TraceLedger(),
    stageBScheduleOffsetsMs = null,
  }) {
    const authStage = kind === 'synthetic' ? 'stageA' : kind === 'stageB' ? 'stageB' : 'stageC';
    authorizationR2(receipt, { stage: authStage });
    ensureR2(
      (kind === 'synthetic' && dependencies?.synthetic === true) || kind === 'stageB' || kind === 'physical',
      'SAMPLER_MODE',
    );
    if (stageBScheduleOffsetsMs !== null) {
      ensureR2(kind !== 'physical', 'STAGE_B_SCHEDULE_FORBIDDEN_IN_PHYSICAL');
      ensureR2(
        role === 'common' &&
          Array.isArray(stageBScheduleOffsetsMs) &&
          stageBScheduleOffsetsMs.length === STAGE_B_PHASE1_TICK_OFFSETS_MS.length &&
          stageBScheduleOffsetsMs.every((t, i) => t === STAGE_B_PHASE1_TICK_OFFSETS_MS[i]),
        'STAGE_B_SCHEDULE_INVALID',
      );
    }
    this.allowedTickOffsets = stageBScheduleOffsetsMs !== null ? new Set(stageBScheduleOffsetsMs) : null;
    ensureR2(
      typeof dependencies?.readMemory === 'function' &&
        typeof dependencies?.startOwnedQuery === 'function' &&
        typeof now === 'function' &&
        isFiniteNumber(timeOrigin) &&
        typeof setTimer === 'function' &&
        typeof clearTimer === 'function' &&
        ['common', 'parent'].includes(role) &&
        typeof generation === 'string' &&
        generation.length > 0,
      'SAMPLER_CONFIG',
    );
    this.spec = powerStatusQuerySpecR2({ helperBinarySha256 });
    Object.assign(this, {
      kind,
      dependencies,
      platform,
      now,
      timeOrigin,
      setTimer,
      clearTimer,
      role,
      generation,
      ledger,
    });
    this.last = 0;
    this.closed = false;
    this.closeDeadline = null;
    this.closeDeadlineEpochMs = null;
    this.closeExpiredBeforeReceipt = false;
    this.closeTimedOut = false;
    this.active = null;
    this.activeSample = null;
    this.seenTicks = new Set();
    this.scopes = new Map();
    this.scopeBindings = new Map();
    this.quarantinedScopes = new Map();
    this.quarantineSeq = 0;
    this.lateCleanupPromises = new Set();
    this.results = [];
    this.faults = new Set();
    this.initialPower = undefined;
    this.unverifiedQueries = 0;
  }

  clock() {
    const at = this.now();
    ensureR2(finiteR2(at) && at >= this.last, 'HOST_CLOCK');
    this.last = at;
    return at;
  }

  record(entry) {
    this.ledger.append({ ...entry, role: this.role, generation: this.generation });
  }

  getUnresolvedScopeIds() {
    return [...this.scopes.keys(), ...this.quarantinedScopes.keys()];
  }

  /**
   * Returns a read-only snapshot of any currently in-flight sample so overlap or early-abort
   * records retain actual start/progress timestamps and clock domain without waiting for completion.
   */
  getInFlightSnapshot() {
    if (!this.activeSample) return null;
    const s = this.activeSample;
    return {
      role: s.role,
      generation: s.generation,
      tickOffsetMs: s.tickOffsetMs,
      preflight: s.preflight,
      clockDomain: s.clockDomain,
      callStart: s.callStart,
      memoryCapturedAt: s.memoryCapturedAt,
      queryLaunchRequestedAt: s.queryLaunchRequestedAt,
      brokerResumeAckAt: s.brokerResumeAckAt,
      queryCompletedAt: s.queryCompletedAt,
      scopeId: s.scopeId,
      pid: s.pid,
    };
  }

  /**
   * Locks ONE write-once immutable monotonic cleanup cutoff for close/cleanup propagation.
   * Subsequent close() calls NEVER extend or renew the window.
   */
  lockCleanupCutoff({ deadlineAt = null, cleanupDeadlineEpochMs = null } = {}) {
    if (this.closeDeadline !== null) {
      return {
        deadlineAt: this.closeDeadline,
        cleanupDeadlineEpochMs: this.closeDeadlineEpochMs,
        alreadyLocked: true,
      };
    }
    const nowAt = this.clock();
    let eff = nowAt + packetR2().limits.ownedCleanupMs;
    if (isFiniteNumber(cleanupDeadlineEpochMs)) {
      eff = Math.min(eff, cleanupDeadlineEpochMs - this.timeOrigin);
    }
    if (isFiniteNumber(deadlineAt)) {
      eff = Math.min(eff, deadlineAt);
    }
    this.closeDeadline = eff;
    this.closeDeadlineEpochMs = isFiniteNumber(cleanupDeadlineEpochMs)
      ? Math.min(cleanupDeadlineEpochMs, this.timeOrigin + eff)
      : this.timeOrigin + eff;
    return {
      deadlineAt: this.closeDeadline,
      cleanupDeadlineEpochMs: this.closeDeadlineEpochMs,
      alreadyLocked: false,
    };
  }

  resolveEffectiveCleanupCutoff({ deadlineAt = null, cleanupDeadlineEpochMs = null } = {}) {
    const nowAt = this.clock();
    let eff = this.closeDeadline !== null ? this.closeDeadline : nowAt + packetR2().limits.ownedCleanupMs;
    if (isFiniteNumber(deadlineAt)) {
      eff = Math.min(eff, deadlineAt);
    }
    if (isFiniteNumber(cleanupDeadlineEpochMs)) {
      eff = Math.min(eff, cleanupDeadlineEpochMs - this.timeOrigin);
    }
    if (this.closeDeadline !== null) {
      eff = Math.min(eff, this.closeDeadline);
    }
    const epochCandidates = [this.timeOrigin + eff];
    if (isFiniteNumber(cleanupDeadlineEpochMs)) epochCandidates.push(cleanupDeadlineEpochMs);
    if (isFiniteNumber(this.closeDeadlineEpochMs)) epochCandidates.push(this.closeDeadlineEpochMs);
    return {
      deadlineAt: eff,
      cleanupDeadlineEpochMs: Math.min(...epochCandidates),
    };
  }

  makeCutoffCallOpts(deadlineAt, cleanupDeadlineEpochMs) {
    const nowAt = this.clock();
    const remLocal = deadlineAt - nowAt;
    const remEpoch = isFiniteNumber(cleanupDeadlineEpochMs)
      ? cleanupDeadlineEpochMs - (this.timeOrigin + nowAt)
      : remLocal;
    return {
      deadlineAt,
      cleanupDeadlineEpochMs,
      remainingMs: Math.max(0, Math.min(remLocal, remEpoch)),
      timeOrigin: this.timeOrigin,
      now: () => this.clock(),
    };
  }

  sample({ tickOffsetMs, preflight = false }) {
    ensureR2(!this.closed, 'SAMPLER_CLOSED');
    if (this.allowedTickOffsets !== null) {
      ensureR2(Number.isInteger(tickOffsetMs) && this.allowedTickOffsets.has(tickOffsetMs), 'HOST_TICK');
    } else {
      ensureR2(
        Number.isInteger(tickOffsetMs) && tickOffsetMs >= 0 && tickOffsetMs <= 14000 && tickOffsetMs % 1000 === 0,
        'HOST_TICK',
      );
    }
    ensureR2(preflight ? this.initialPower === undefined && tickOffsetMs === 0 : this.initialPower !== undefined, 'PREFLIGHT_REQUIRED');
    if (this.seenTicks.has(tickOffsetMs)) {
      this.faults.add('DUPLICATE_TICK');
      ensureR2(false, 'DUPLICATE_TICK');
    }
    this.seenTicks.add(tickOffsetMs);
    if (this.active) {
      this.faults.add('SAMPLER_OVERLAP');
      this.record({
        type: 'skipped-tick',
        tickOffsetMs,
        at: this.clock(),
        inFlightSnapshot: this.getInFlightSnapshot(),
      });
      ensureR2(false, 'SAMPLER_OVERLAP');
    }
    const op = { stop: deferred(), finished: null };
    this.active = op;
    op.finished = this.perform(op, { tickOffsetMs, preflight }).finally(() => {
      if (this.active === op) {
        this.active = null;
        this.activeSample = null;
      }
    });
    return op.finished;
  }

  async boundedUntil(promise, deadlineAt, code, cleanupDeadlineEpochMs = null) {
    if (
      isCleanupCutoffExpiredR2({
        now: () => this.clock(),
        deadlineAt,
        cleanupDeadlineEpochMs,
        timeOrigin: this.timeOrigin,
      })
    ) {
      return { failure: code };
    }
    const timeout = deferred();
    const timers = new DeadlineTimers({
      now: () => this.clock(),
      setTimer: this.setTimer,
      clearTimer: this.clearTimer,
      ledger: this.ledger,
      onError: (error) => timeout.resolve({ failure: error.message }),
    });
    const effectiveTarget = isFiniteNumber(cleanupDeadlineEpochMs)
      ? Math.min(deadlineAt, cleanupDeadlineEpochMs - this.timeOrigin)
      : deadlineAt;
    timers.arm('r2-host-bound-' + code, 'expiry', effectiveTarget, () => timeout.resolve({ failure: code }));
    try {
      return await Promise.race([
        Promise.resolve(promise).then(
          (value) => ({ value }),
          (error) => ({ failure: error?.message ?? code }),
        ),
        timeout.promise,
      ]);
    } finally {
      timers.close();
    }
  }

  /**
   * Affirmative atomic pre-execution handle validation (R2).
   * Returns { ok, reason } so invalid/unbound handles can be quarantined and rolled back
   * instead of dropped on throw.
   */
  inspectHandle(scope) {
    if (!scope || typeof scope !== 'object') return { ok: false, reason: 'OWNED_QUERY_CONTRACT' };
    if (!Number.isSafeInteger(scope.pid) || scope.pid <= 0) return { ok: false, reason: 'OWNED_QUERY_CONTRACT' };
    if (typeof scope.scopeId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(scope.scopeId)) {
      return { ok: false, reason: 'OWNED_QUERY_CONTRACT' };
    }
    if (scope.treeBounded !== true) return { ok: false, reason: 'OWNED_QUERY_NOT_TREE_BOUNDED' };
    if (scope.preExecutionBound !== true) return { ok: false, reason: 'OWNED_QUERY_NOT_PRE_EXECUTION_BOUND' };
    if (scope.survivesWorkerTermination !== true) {
      return { ok: false, reason: 'OWNED_QUERY_NOT_WORKER_SURVIVING' };
    }
    if (
      typeof scope.completion?.then !== 'function' ||
      typeof scope.terminateOwnedTree !== 'function' ||
      typeof scope.verifyExited !== 'function'
    ) {
      return { ok: false, reason: 'OWNED_QUERY_CONTRACT' };
    }
    if (typeof scope.role !== 'string' || scope.role !== this.role) {
      return { ok: false, reason: 'OWNED_QUERY_IDENTITY_MISMATCH' };
    }
    if (typeof scope.generation !== 'string' || scope.generation !== this.generation) {
      return { ok: false, reason: 'OWNED_QUERY_IDENTITY_MISMATCH' };
    }
    if (typeof scope.containerId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,120}$/.test(scope.containerId)) {
      return { ok: false, reason: 'OWNED_QUERY_IDENTITY_MISMATCH' };
    }
    if (typeof scope.identityToken !== 'string' || scope.identityToken.trim().length === 0 || scope.identityToken.length > 256) {
      return { ok: false, reason: 'OWNED_QUERY_IDENTITY_MISMATCH' };
    }
    if (this.scopes.has(scope.scopeId)) {
      return { ok: false, reason: 'OWNED_QUERY_DUPLICATE_SCOPE' };
    }
    return { ok: true, reason: null };
  }

  quarantineScope(rawScope, reason) {
    const base =
      typeof rawScope?.scopeId === 'string' && rawScope.scopeId.length > 0 ? rawScope.scopeId : 'unknown-scope';
    const quarantineKey = `${base}#quarantine-${++this.quarantineSeq}`;
    this.quarantinedScopes.set(quarantineKey, rawScope);
    this.record({
      type: 'query-quarantined',
      quarantineKey,
      scopeId: rawScope?.scopeId ?? null,
      pid: rawScope?.pid ?? null,
      reason,
      at: this.clock(),
    });
    return quarantineKey;
  }

  handleLateLaunch(lateScope) {
    this.faults.add('LATE_LAUNCH_RESOLVED');
    const quarantineKey = this.quarantineScope(lateScope, 'LATE_LAUNCH_RESOLVED');
    const cutoff = this.resolveEffectiveCleanupCutoff({
      deadlineAt: this.closeDeadline,
      cleanupDeadlineEpochMs: this.closeDeadlineEpochMs,
    });
    const cleanupPromise = this.cleanupScope(lateScope, true, {
      deadlineAt: cutoff.deadlineAt,
      cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,
      quarantineKey,
    })
      .then((res) => {
        if (res.exited && this.unverifiedQueries > 0) {
          this.unverifiedQueries--;
        }
        return res;
      })
      .catch(() => ({ exited: false, forced: true, failure: 'LATE_LAUNCH_CLEANUP_ERROR' }));
    this.lateCleanupPromises.add(cleanupPromise);
    cleanupPromise.finally(() => this.lateCleanupPromises.delete(cleanupPromise));
    return cleanupPromise;
  }

  handleLateLaunchFailure(error) {
    this.faults.add('LATE_LAUNCH_REJECTED');
    this.record({
      type: 'late-launch-rejected',
      reason: error?.message ?? 'LATE_LAUNCH_REJECTED',
      at: this.clock(),
    });
  }

  async cleanupScope(scope, force, { deadlineAt = null, cleanupDeadlineEpochMs = null, quarantineKey = null } = {}) {
    const { deadlineAt: effDeadline, cleanupDeadlineEpochMs: effEpoch } = this.resolveEffectiveCleanupCutoff({
      deadlineAt,
      cleanupDeadlineEpochMs,
    });
    const scopeLabel = quarantineKey ?? scope?.scopeId ?? 'unknown-scope';

    if (
      !scope ||
      typeof scope.terminateOwnedTree !== 'function' ||
      typeof scope.verifyExited !== 'function'
    ) {
      this.record({
        type: 'query-cleanup',
        scopeId: scopeLabel,
        pid: scope?.pid ?? null,
        forced: force,
        exited: false,
        at: this.clock(),
        failure: 'OWNED_QUERY_UNCONTROLLABLE',
      });
      return { exited: false, forced: force, failure: 'OWNED_QUERY_UNCONTROLLABLE' };
    }

    if (
      isCleanupCutoffExpiredR2({
        now: () => this.clock(),
        deadlineAt: effDeadline,
        cleanupDeadlineEpochMs: effEpoch,
        timeOrigin: this.timeOrigin,
      })
    ) {
      this.record({
        type: 'query-cleanup',
        scopeId: scopeLabel,
        pid: scope.pid ?? null,
        forced: force,
        exited: false,
        at: this.clock(),
        failure: 'CLEANUP_ALREADY_EXPIRED',
      });
      return { exited: false, forced: force, failure: 'CLEANUP_ALREADY_EXPIRED' };
    }

    let forced = force;
    let expired = false;
    const within = () =>
      ensureR2(
        !expired &&
          !isCleanupCutoffExpiredR2({
            now: () => this.clock(),
            deadlineAt: effDeadline,
            cleanupDeadlineEpochMs: effEpoch,
            timeOrigin: this.timeOrigin,
          }),
        'CLEANUP_ALREADY_EXPIRED',
      );
    const proofShapeValid = (p) =>
      Boolean(
        p &&
          typeof p === 'object' &&
          typeof p.exited === 'boolean' &&
          Array.isArray(p.remainingPids) &&
          p.remainingPids.every((x) => Number.isSafeInteger(x) && x > 0),
      );

    const callOpts = () => this.makeCutoffCallOpts(effDeadline, effEpoch);
    const proofOpts = () => ({
      now: () => this.clock(),
      deadlineAt: effDeadline,
      cleanupDeadlineEpochMs: effEpoch,
      timeOrigin: this.timeOrigin,
    });

    const result = await this.boundedUntil(
      (async () => {
        within();
        if (forced) await scope.terminateOwnedTree(callOpts());
        within();
        let proof = await scope.verifyExited(callOpts());
        if (
          isCleanupCutoffExpiredR2(proofOpts()) ||
          (proof && isFiniteNumber(proof.verifiedAt) && proof.verifiedAt >= effDeadline)
        ) {
          this.faults.add('STALE_EXIT_PROOF');
        }
        within();
        ensureR2(proofShapeValid(proof), 'EXIT_PROOF');
        if (!isVerifiedExitProofR2(proof, proofOpts())) {
          if (!forced) {
            within();
            forced = true;
            await scope.terminateOwnedTree(callOpts());
            within();
            proof = await scope.verifyExited(callOpts());
            if (
              isCleanupCutoffExpiredR2(proofOpts()) ||
              (proof && isFiniteNumber(proof.verifiedAt) && proof.verifiedAt >= effDeadline)
            ) {
              this.faults.add('STALE_EXIT_PROOF');
            }
            within();
            ensureR2(proofShapeValid(proof), 'EXIT_PROOF');
          }
        }
        return proof;
      })(),
      effDeadline,
      'OWNED_CLEANUP_TIMEOUT',
      effEpoch,
    );
    expired = true;

    const proofInTime =
      !result.failure &&
      !isCleanupCutoffExpiredR2({
        now: () => this.clock(),
        deadlineAt: effDeadline,
        cleanupDeadlineEpochMs: effEpoch,
        timeOrigin: this.timeOrigin,
      });
    let bindingValid = true;
    if (quarantineKey === null) {
      const binding = this.scopeBindings.get(scope.scopeId);
      const proof = result.value;
      const proofMatchesBinding =
        !proof ||
        ((proof.pid === undefined || proof.pid === binding?.pid) &&
          (proof.containerId === undefined || proof.containerId === binding?.containerId) &&
          (proof.identityToken === undefined || proof.identityToken === binding?.identityToken));
      bindingValid = Boolean(
        binding &&
          binding.scope === scope &&
          scope.pid === binding.pid &&
          scope.containerId === binding.containerId &&
          scope.identityToken === binding.identityToken &&
          scope.role === binding.role &&
          scope.generation === binding.generation &&
          proofMatchesBinding,
      );
      if (!bindingValid) this.faults.add('OWNED_QUERY_IDENTITY_MISMATCH');
    }

    const exited = proofInTime && bindingValid && isVerifiedExitProofR2(result.value, proofOpts());
    if (!result.failure && !proofInTime) {
      this.faults.add('STALE_EXIT_PROOF');
    }
    if (exited) {
      if (quarantineKey !== null) {
        if (this.quarantinedScopes.get(quarantineKey) === scope) {
          this.quarantinedScopes.delete(quarantineKey);
        }
      } else if (this.scopes.get(scope.scopeId) === scope) {
        this.scopes.delete(scope.scopeId);
        this.scopeBindings.delete(scope.scopeId);
      }
    }
    const failure =
      result.failure ??
      (!bindingValid
        ? 'OWNED_QUERY_IDENTITY_MISMATCH'
        : !proofInTime
          ? 'STALE_EXIT_PROOF'
          : exited
            ? null
            : result.value?.reason ?? 'OWNED_TREE_REMAINS');
    this.record({
      type: 'query-cleanup',
      scopeId: scopeLabel,
      pid: scope.pid ?? null,
      forced,
      exited,
      at: this.clock(),
      failure,
    });
    return { exited, forced, failure };
  }

  async perform(op, { tickOffsetMs, preflight }) {
    const limits = packetR2().limits;
    const sample = {
      role: this.role,
      generation: this.generation,
      tickOffsetMs,
      preflight,
      clockDomain: this.role === 'parent' ? 'parent_monotonic_ms' : 'worker_monotonic_ms',
      callStart: this.clock(),
      memoryCapturedAt: null,
      queryLaunchRequestedAt: null,
      brokerResumeAckAt: null,
      queryCompletedAt: null,
      cleanupCompletedAt: null,
      callEnd: null,
      availableMiB: null,
      logicalCpus: null,
      acPower: null,
      valid: false,
      reasons: [],
      cleanupComplete: true,
      scopeId: null,
      pid: null,
    };
    this.activeSample = sample;
    this.record({
      type: 'sample-start',
      tickOffsetMs,
      preflight,
      clockDomain: sample.clockDomain,
      at: sample.callStart,
    });

    // ONE immutable sample host deadline covering BOTH launch and completion (never reset on resume)
    const sampleHostDeadline = sample.callStart + limits.hostCallDeadlineMs;
    const currentOpDeadline = () =>
      this.closeDeadline !== null ? Math.min(sampleHostDeadline, this.closeDeadline) : sampleHostDeadline;

    let scope = null;
    let quarantineKey = null;
    let cleaned = false;
    let terminal = false;
    let stdout = '';
    let stderr = '';
    let bytes = 0;
    let outputBudgetExceeded = false;
    let queryFailure = null;
    const fail = (reason) => {
      if (!sample.reasons.includes(reason)) sample.reasons.push(reason);
    };

    try {
      sample.memoryCapturedAt = this.clock();
      const memory = this.dependencies.readMemory();
      ensureR2(
        memory && finiteR2(memory.availableMiB) && Number.isSafeInteger(memory.logicalCpus) && memory.logicalCpus > 0,
        'HOST_MEMORY',
      );
      sample.availableMiB = memory.availableMiB;
      sample.logicalCpus = memory.logicalCpus;
      this.record({
        type: 'memory-capture',
        tickOffsetMs,
        at: sample.memoryCapturedAt,
        availableMiB: sample.availableMiB,
        logicalCpus: sample.logicalCpus,
      });

      const initialGate = resourceGateR2({ ...memory, acPower: null }, { during: !preflight });
      for (const reason of initialGate.reasons) {
        if (reason !== 'power') fail(reason);
      }

      if (!sample.reasons.length && this.platform === 'win32') {
        const rejectQuery = (reason) => {
          queryFailure ??= reason;
          op.stop.resolve({ failure: reason });
        };
        const onChunk = (stream, chunk) => {
          if (terminal) {
            this.faults.add('LATE_QUERY_OUTPUT');
            return;
          }
          if (!['stdout', 'stderr'].includes(stream)) {
            rejectQuery('QUERY_STREAM');
            return;
          }
          if (!Buffer.isBuffer(chunk) && typeof chunk !== 'string') {
            rejectQuery('QUERY_CHUNK');
            return;
          }
          const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
          bytes += data.length;
          if (bytes > limits.powerQueryOutputBytes) {
            outputBudgetExceeded = true;
            rejectQuery('QUERY_OUTPUT_BUDGET');
            return;
          }
          if (stream === 'stdout') stdout += data.toString('utf8');
          else stderr += data.toString('utf8');
        };

        sample.cleanupComplete = false;
        sample.queryLaunchRequestedAt = this.clock();
        const launchDeadline = currentOpDeadline();
        if (
          isCleanupCutoffExpiredR2({
            now: () => this.clock(),
            deadlineAt: launchDeadline,
            cleanupDeadlineEpochMs: this.closeDeadlineEpochMs,
            timeOrigin: this.timeOrigin,
          })
        ) {
          fail(this.closed ? 'CLEANUP_ALREADY_EXPIRED' : 'HOST_LAUNCH_TIMEOUT');
        } else {
          this.unverifiedQueries++;
          const launchCallOpts = this.makeCutoffCallOpts(launchDeadline, this.closeDeadlineEpochMs);
          let launchSettledNormally = false;
          const launchPromise = Promise.resolve().then(() =>
            this.dependencies.startOwnedQuery(this.spec, onChunk, launchCallOpts),
          );
          const launchOutcome = await this.boundedUntil(
            Promise.race([
              launchPromise.then(
                (value) => ({ launched: value }),
                (error) => ({ launchError: error }),
              ),
              op.stop.promise,
            ]),
            launchDeadline,
            'HOST_LAUNCH_TIMEOUT',
            this.closeDeadlineEpochMs,
          );

          if (launchOutcome.failure) {
            fail(launchOutcome.failure);
          } else if (launchOutcome.value?.failure) {
            fail(launchOutcome.value.failure);
          } else if (launchOutcome.value?.launchError) {
            launchSettledNormally = true;
            this.unverifiedQueries--;
            fail(launchOutcome.value.launchError?.message ?? 'HOST_LAUNCH_FAILED');
          } else {
            launchSettledNormally = true;
            const rawScope = launchOutcome.value?.launched;
            const check = this.inspectHandle(rawScope);
            if (!check.ok) {
              this.faults.add('OWNED_QUERY_CONTRACT_QUARANTINED');
              fail(check.reason);
              quarantineKey = this.quarantineScope(rawScope, check.reason);
              this.unverifiedQueries--;
              scope = rawScope;
              terminal = true;
              const cleanup = await this.cleanupScope(rawScope, true, {
                deadlineAt: this.closeDeadline,
                cleanupDeadlineEpochMs: this.closeDeadlineEpochMs,
                quarantineKey,
              });
              cleaned = true;
              sample.cleanupCompletedAt = this.clock();
              sample.cleanupComplete = cleanup.exited;
              if (cleanup.failure) fail(cleanup.failure);
            } else {
              scope = rawScope;
              this.unverifiedQueries--;
              this.scopes.set(scope.scopeId, scope);
              this.scopeBindings.set(scope.scopeId, {
                scope,
                pid: scope.pid,
                containerId: scope.containerId,
                identityToken: scope.identityToken,
                role: scope.role,
                generation: scope.generation,
              });
              sample.scopeId = scope.scopeId;
              sample.pid = scope.pid;
              sample.brokerResumeAckAt = this.clock();
              this.record({
                type: 'query-broker-resume-ack',
                tickOffsetMs,
                clockDomain: sample.clockDomain,
                at: sample.brokerResumeAckAt,
                scopeId: scope.scopeId,
                pid: scope.pid,
              });

              const completionDeadline = currentOpDeadline();
              const outcome = await this.boundedUntil(
                Promise.race([scope.completion.then((value) => ({ completion: value })), op.stop.promise]),
                completionDeadline,
                'HOST_QUERY_TIMEOUT',
                this.closeDeadlineEpochMs,
              );
              sample.queryCompletedAt = this.clock();

              if (outcome.failure) {
                fail(outcome.failure);
              } else if (outcome.value?.failure) {
                fail(outcome.value.failure);
              } else {
                const parsed = parsePowerStatusOutputV2({
                  exitCode: outcome.value?.completion?.exitCode,
                  stdout,
                  stderr,
                  outputBudgetExceeded: outputBudgetExceeded || outcome.value?.completion?.outputBudgetExceeded === true,
                  maxOutputBytes: limits.powerQueryOutputBytes,
                });
                if (!parsed.ok) fail(parsed.reason);
                else sample.acPower = parsed.acPower;
              }

              if (queryFailure) fail(queryFailure);
              terminal = true;
              const cleanup = await this.cleanupScope(scope, sample.reasons.length > 0, {
                deadlineAt: this.closeDeadline,
                cleanupDeadlineEpochMs: this.closeDeadlineEpochMs,
              });
              cleaned = true;
              sample.cleanupCompletedAt = this.clock();
              sample.cleanupComplete = cleanup.exited;
              if (cleanup.failure) fail(cleanup.failure);
              if (cleanup.forced) fail('OWNED_QUERY_TERMINATED');
            }
          }

          if (!launchSettledNormally) {
            terminal = true;
            sample.cleanupComplete = false;
            // Attach late-launch quarantine handler: late resolution becomes owned quarantined work
            // under the shared immutable cutoff and NEVER clears fault/debt.
            launchPromise.then(
              (lateScope) => this.handleLateLaunch(lateScope),
              (lateErr) => this.handleLateLaunchFailure(lateErr),
            );
          }
        }
      }
    } catch (error) {
      fail(error.message);
      terminal = true;
      if (scope && !cleaned) {
        const trackedLive = quarantineKey === null && this.scopes.get(scope.scopeId) === scope;
        const trackedQuarantine = quarantineKey !== null && this.quarantinedScopes.get(quarantineKey) === scope;
        if (trackedLive || trackedQuarantine) {
          const cleanup = await this.cleanupScope(scope, true, {
            deadlineAt: this.closeDeadline,
            cleanupDeadlineEpochMs: this.closeDeadlineEpochMs,
            quarantineKey,
          }).catch(() => ({ exited: false }));
          sample.cleanupCompletedAt = this.clock();
          sample.cleanupComplete = cleanup.exited;
          cleaned = true;
        }
      }
    }

    sample.callEnd = this.clock();
    if (!checkSubPhaseMonotonicityR2(sample)) fail('SUBPHASE_CLOCK_MONOTONICITY');
    if (sample.callEnd - sample.memoryCapturedAt > packetR2().commonMonitoring.freshnessLimitMs) fail('STALE_MEMORY');
    if (this.closed) fail('SAMPLER_CLOSED');

    const gate = resourceGateR2(
      { availableMiB: sample.availableMiB, logicalCpus: sample.logicalCpus, acPower: sample.acPower },
      { during: !preflight, preflightPower: preflight ? null : this.initialPower },
    );
    for (const reason of gate.reasons) fail(reason);
    for (const reason of this.faults) fail(reason);
    if (!sample.cleanupComplete) fail('CLEANUP_INCOMPLETE');

    sample.powerUnverified = gate.powerUnverified;
    if (preflight) this.initialPower = sample.acPower;
    sample.valid = sample.reasons.length === 0;
    this.results.push(structuredClone(sample));
    this.record({ type: 'sample-terminal', tickOffsetMs, at: sample.callEnd, valid: sample.valid, reasons: sample.reasons });
    return sample;
  }

  async close({ deadlineAt = null, cleanupDeadlineEpochMs = null } = {}) {
    this.closed = true;
    const locked = this.lockCleanupCutoff({ deadlineAt, cleanupDeadlineEpochMs });
    const effDeadline = locked.deadlineAt;
    const effEpoch = locked.cleanupDeadlineEpochMs;

    if (
      isCleanupCutoffExpiredR2({
        now: () => this.clock(),
        deadlineAt: effDeadline,
        cleanupDeadlineEpochMs: effEpoch,
        timeOrigin: this.timeOrigin,
      })
    ) {
      if (!locked.alreadyLocked) this.closeExpiredBeforeReceipt = true;
      this.closeTimedOut = true;
      if (this.active) this.active.stop.resolve({ failure: 'CLEANUP_ALREADY_EXPIRED' });
      return {
        closed: true,
        cleanupComplete: false,
        timedOut: true,
        expiredBeforeReceipt: this.closeExpiredBeforeReceipt,
        effectiveDeadline: effDeadline,
        cleanupDeadlineEpochMs: effEpoch,
        unverifiedQueries: this.unverifiedQueries,
        unresolvedScopeIds: this.getUnresolvedScopeIds(),
        faults: [...this.faults],
      };
    }

    const active = this.active;
    if (active) {
      active.stop.resolve({ failure: 'SAMPLER_CLOSED' });
      const res = await this.boundedUntil(active.finished, effDeadline, 'SAMPLER_CLOSE_TIMEOUT', effEpoch);
      if (res.failure === 'SAMPLER_CLOSE_TIMEOUT') this.closeTimedOut = true;
    }

    for (const scope of [...this.scopes.values()]) {
      if (
        isCleanupCutoffExpiredR2({
          now: () => this.clock(),
          deadlineAt: effDeadline,
          cleanupDeadlineEpochMs: effEpoch,
          timeOrigin: this.timeOrigin,
        })
      ) {
        this.closeTimedOut = true;
        break;
      }
      const res = await this.cleanupScope(scope, true, {
        deadlineAt: effDeadline,
        cleanupDeadlineEpochMs: effEpoch,
      });
      if (!res.exited) this.closeTimedOut = true;
    }

    for (const [qKey, qScope] of [...this.quarantinedScopes.entries()]) {
      if (
        isCleanupCutoffExpiredR2({
          now: () => this.clock(),
          deadlineAt: effDeadline,
          cleanupDeadlineEpochMs: effEpoch,
          timeOrigin: this.timeOrigin,
        })
      ) {
        this.closeTimedOut = true;
        break;
      }
      const res = await this.cleanupScope(qScope, true, {
        deadlineAt: effDeadline,
        cleanupDeadlineEpochMs: effEpoch,
        quarantineKey: qKey,
      });
      if (!res.exited) this.closeTimedOut = true;
    }

    if (this.lateCleanupPromises.size > 0) {
      const lateWait = await this.boundedUntil(
        Promise.all([...this.lateCleanupPromises]),
        effDeadline,
        'SAMPLER_CLOSE_TIMEOUT',
        effEpoch,
      );
      if (lateWait.failure === 'SAMPLER_CLOSE_TIMEOUT') this.closeTimedOut = true;
    }

    const cleanupComplete =
      !this.closeTimedOut &&
      !this.closeExpiredBeforeReceipt &&
      this.scopes.size === 0 &&
      this.quarantinedScopes.size === 0 &&
      this.active === null &&
      this.unverifiedQueries === 0 &&
      this.faults.size === 0;

    return {
      closed: true,
      cleanupComplete,
      timedOut: this.closeTimedOut,
      expiredBeforeReceipt: this.closeExpiredBeforeReceipt,
      effectiveDeadline: effDeadline,
      cleanupDeadlineEpochMs: effEpoch,
      unverifiedQueries: this.unverifiedQueries,
      unresolvedScopeIds: this.getUnresolvedScopeIds(),
      faults: [...this.faults],
    };
  }
}

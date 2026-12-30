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
  brokerResumeAckAt: 'Sampler monotonic clock when startOwnedQuery() returns after parent pre-resume registration and broker resume-ack (NOT a child API-start timestamp)',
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

export function isVerifiedExitProofR2(proof) {
  return Boolean(
    proof &&
      proof.exited === true &&
      Array.isArray(proof.remainingPids) &&
      proof.remainingPids.length === 0 &&
      proof.inBudget !== false,
  );
}

/**
 * R2 owned host sampler adapter (Stage A injectable / zero-native-import).
 * Replaces PowerShell + System.Windows.Forms with strict GetSystemPowerStatus child contract
 * and records monotonic sub-phase timestamps for lifecycle partitioning.
 */
export class OwnedHostSamplerR2 {
  constructor({
    kind = 'synthetic',
    receipt,
    helperBinarySha256,
    dependencies,
    platform = 'win32',
    now,
    setTimer,
    clearTimer,
    role = 'common',
    generation = 'r2-resource-1',
    ledger = new TraceLedger(),
  }) {
    authorizationR2(receipt, { stage: kind === 'synthetic' ? 'stageA' : 'stageC' });
    ensureR2(
      (kind === 'synthetic' && dependencies?.synthetic === true) || kind === 'physical',
      'SAMPLER_MODE',
    );
    ensureR2(
      typeof dependencies?.readMemory === 'function' &&
        typeof dependencies?.startOwnedQuery === 'function' &&
        typeof now === 'function' &&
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
      setTimer,
      clearTimer,
      role,
      generation,
      ledger,
    });
    this.last = 0;
    this.closed = false;
    this.active = null;
    this.activeSample = null;
    this.seenTicks = new Set();
    this.scopes = new Map();
    this.results = [];
    this.faults = new Set();
    this.initialPower = undefined;
    this.unverifiedQueries = 0;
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

  clock() {
    const at = this.now();
    ensureR2(finiteR2(at) && at >= this.last, 'HOST_CLOCK');
    this.last = at;
    return at;
  }

  record(entry) {
    this.ledger.append({ ...entry, role: this.role, generation: this.generation });
  }

  sample({ tickOffsetMs, preflight = false }) {
    ensureR2(!this.closed, 'SAMPLER_CLOSED');
    ensureR2(
      Number.isInteger(tickOffsetMs) && tickOffsetMs >= 0 && tickOffsetMs <= 14000 && tickOffsetMs % 1000 === 0,
      'HOST_TICK',
    );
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

  async bounded(promise, deadlineMs, code) {
    const timeout = deferred();
    const timers = new DeadlineTimers({
      now: () => this.clock(),
      setTimer: this.setTimer,
      clearTimer: this.clearTimer,
      ledger: this.ledger,
      onError: (error) => timeout.resolve({ failure: error.message }),
    });
    timers.arm('r2-host-bound-' + code, 'expiry', this.clock() + Math.max(0, deadlineMs), () =>
      timeout.resolve({ failure: code }),
    );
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

  verifyHandle(scope) {
    ensureR2(
      scope &&
        Number.isSafeInteger(scope.pid) &&
        scope.pid > 0 &&
        typeof scope.scopeId === 'string' &&
        /^[a-zA-Z0-9_-]{1,80}$/.test(scope.scopeId) &&
        scope.treeBounded === true &&
        typeof scope.completion?.then === 'function' &&
        typeof scope.terminateOwnedTree === 'function' &&
        typeof scope.verifyExited === 'function' &&
        !this.scopes.has(scope.scopeId),
      'OWNED_QUERY_CONTRACT',
    );
  }

  async cleanupScope(scope, force) {
    let forced = force;
    let expired = false;
    const limits = packetR2().limits;
    const deadline = this.clock() + limits.ownedCleanupMs;
    const within = () => ensureR2(!expired && this.clock() < deadline, 'CLEANUP_ALREADY_EXPIRED');
    const proofValid = (p) =>
      Boolean(
        p &&
          typeof p.exited === 'boolean' &&
          Array.isArray(p.remainingPids) &&
          p.remainingPids.every((x) => Number.isSafeInteger(x) && x > 0),
      );
    const result = await this.bounded(
      (async () => {
        within();
        if (forced) await scope.terminateOwnedTree();
        within();
        let proof = await scope.verifyExited();
        within();
        ensureR2(proofValid(proof), 'EXIT_PROOF');
        if (!isVerifiedExitProofR2(proof)) {
          if (!forced) {
            within();
            forced = true;
            await scope.terminateOwnedTree();
            within();
            proof = await scope.verifyExited();
            within();
            ensureR2(proofValid(proof), 'EXIT_PROOF');
          }
        }
        return proof;
      })(),
      limits.ownedCleanupMs,
      'OWNED_CLEANUP_TIMEOUT',
    );
    expired = true;
    const exited = !result.failure && isVerifiedExitProofR2(result.value);
    if (exited && this.scopes.get(scope.scopeId) === scope) {
      this.scopes.delete(scope.scopeId);
    }
    this.record({
      type: 'query-cleanup',
      scopeId: scope.scopeId,
      pid: scope.pid,
      forced,
      exited,
      at: this.clock(),
      failure: result.failure ?? null,
    });
    return { exited, forced, failure: result.failure ?? (exited ? null : 'OWNED_TREE_REMAINS') };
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
    let scope = null;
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
        this.unverifiedQueries++;
        scope = await this.dependencies.startOwnedQuery(this.spec, onChunk);
        this.verifyHandle(scope);
        this.unverifiedQueries--;
        this.scopes.set(scope.scopeId, scope);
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

        const outcome = await this.bounded(
          Promise.race([scope.completion.then((value) => ({ completion: value })), op.stop.promise]),
          Math.max(0, limits.hostCallDeadlineMs - (this.clock() - sample.callStart)),
          'HOST_QUERY_TIMEOUT',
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
        const cleanup = await this.cleanupScope(scope, sample.reasons.length > 0);
        cleaned = true;
        sample.cleanupCompletedAt = this.clock();
        sample.cleanupComplete = cleanup.exited;
        if (cleanup.failure) fail(cleanup.failure);
        if (cleanup.forced) fail('OWNED_QUERY_TERMINATED');
      }
    } catch (error) {
      fail(error.message);
      terminal = true;
      if (scope && !cleaned && this.scopes.get(scope.scopeId) === scope) {
        const cleanup = await this.cleanupScope(scope, true).catch(() => ({ exited: false }));
        sample.cleanupCompletedAt = this.clock();
        sample.cleanupComplete = cleanup.exited;
        cleaned = true;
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

  async close() {
    this.closed = true;
    const active = this.active;
    if (active) {
      active.stop.resolve({ failure: 'SAMPLER_CLOSED' });
      await this.bounded(active.finished, packetR2().limits.ownedCleanupMs, 'SAMPLER_CLOSE_TIMEOUT');
    }
    return {
      closed: true,
      cleanupComplete: this.scopes.size === 0 && this.active === null && this.unverifiedQueries === 0,
      unverifiedQueries: this.unverifiedQueries,
      unresolvedScopeIds: [...this.scopes.keys()],
      faults: [...this.faults],
    };
  }
}

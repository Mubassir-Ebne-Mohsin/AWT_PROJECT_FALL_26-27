// V3 (additive) derived from frozen lib/timing-r2-m3-session-v2.mjs; binds to M3 V3 private context.
/** One parent-owned V5 broker per session. Worker requests never create a broker. */
import { performance } from 'node:perf_hooks';
import { OwnedHostSamplerR2, isVerifiedExitProofR2, powerStatusQuerySpecR2 } from './timing-r2-host-sampler.mjs';
import { ensureR2 as ensure, finiteR2 as finite, hashR2 as hash } from './timing-r2-core.mjs';
import { getM3ContextV3 } from './timing-r2-m3-binding-v3.mjs';

const bytes = (m) => {
  try {
    return Buffer.byteLength(JSON.stringify(m));
  } catch {
    return Infinity;
  }
};
const post = (p, m) => {
  try {
    p.postMessage(m);
    return true;
  } catch {
    return false;
  }
};

export class M3BrokerSessionV3 {
  constructor(
    binding,
    { generation, resourceGeneration = null, now = () => performance.now(), timeOrigin = performance.timeOrigin, setTimer = setTimeout, clearTimer = clearTimeout } = {},
  ) {
    const c = getM3ContextV3(binding);
    ensure(typeof generation === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(generation), 'M3_SESSION_GENERATION');
    Object.assign(this, { binding, receipt: c.receipt, generation, resourceGeneration, now, timeOrigin, setTimer, clearTimer, context: c });
    this.broker = c.createBroker({ now, timeOrigin, setTimer, clearTimer });
    this.context.registerSession?.(this);
    this.scopes = new Map();
    this.pending = new Set();
    this.ports = new Set();
    this.faults = [];
    this.started = false;
    this.startPromise = null;
    this.cutoff = null;
    this.lockPromise = null;
    this.closePromise = null;
    this.closing = false;
    this.scopeSequence = 0;
    this.unresolvedLaunches = 0;
    this.coordinator = {
      sessionM3: this,
      attachPort: (port) => this.attachPort(port),
      hasActiveContainers: () => this.scopes.size > 0 || this.unresolvedLaunches > 0,
      unresolvedCount: () => this.scopes.size + this.unresolvedLaunches,
      unresolvedScopeIds: () => [...this.scopes.keys()],
      quarantined: [],
      terminateAndVerifyAll: (opts) => this.terminateAll(opts),
      closePorts: () => this.closePorts(),
    };
    Object.defineProperty(this.coordinator, 'closing', {
      get: () => this.closing,
      set: (v) => {
        if (v) this.closing = true;
      },
    });
    Object.defineProperty(this.coordinator, 'cleanupDeadlineEpochMs', {
      get: () => this.cutoff,
      set: (v) => {
        if (v !== null) void this.beginCleanup(v).catch((e) => this.recordFault(e.message));
      },
    });
  }
  trackEndpoints(endpoints, kinds) {
    ensure(!this.endpointOwnership, 'M3_ENDPOINTS_ALREADY_REGISTERED');
    ensure(
      endpoints.length === kinds.length &&
        new Set(endpoints).size === endpoints.length &&
        kinds.every((k) => ['sampler', 'resource-thread', 'echo-thread'].includes(k)),
      'M3_ENDPOINT_KIND',
    );
    this.endpoints = endpoints;
    this.endpointOwnership = endpoints.map((endpoint, i) => {
      const record = { endpoint, kind: kinds[i], proof: null, error: null, promise: null };
      const original = endpoint.close;
      endpoint.close = (opts) => {
        if (!record.promise) {
          record.promise = Promise.resolve()
            .then(() => original.call(endpoint, opts))
            .then(
              (proof) => {
                record.proof = proof;
                return proof;
              },
              (error) => {
                record.error = error.message;
                throw error;
              },
            );
        }
        return record.promise;
      };
      return record;
    });
  }
  endpointComplete(record) {
    const p = record.proof;
    const e = record.endpoint;
    if (record.error || !p || p.timedOut === true) return false;
    if (record.kind === 'sampler') return p.cleanupComplete === true && (p.unverifiedQueries ?? 0) === 0 && (p.unresolvedScopeIds?.length ?? 0) === 0;
    if (p.closed !== true || p.exited !== true || (p.unresolvedRpc ?? 0) !== 0 || p.failure) return false;
    const neverStarted = Object.hasOwn(e, 'worker') && e.worker === null && e.closed === true;
    if (!neverStarted && e.exited !== true) return false;
    return record.kind !== 'resource-thread' || neverStarted || p.reply?.cleanup?.cleanupComplete === true;
  }
  recordFault(reason) {
    if (this.faults.length < 64 && !this.faults.includes(reason)) this.faults.push(reason);
  }
  async start() {
    if (!this.startPromise) {
      this.startPromise = (async () => {
        ensure(!this.closing, 'M3_START_AFTER_CLOSE');
        this.context.assertStart();
        try {
          this.broker.start();
          this.started = true;
          this.broker.child?.on('error', () => {
            this.recordFault('M3_BROKER_CHILD_ERROR');
            this.closing = true;
            this.broker.triggerProtocolFault('M3_BROKER_CHILD_ERROR');
          });
          return await this.broker.hello(this.generation);
        } catch (e) {
          this.started ||= Boolean(this.broker.child);
          this.broker.child?.on('error', () => {});
          this.broker.destroyStdinForEof?.();
          this.recordFault(e.message);
          throw e;
        }
      })();
    }
    return this.startPromise;
  }
  epoch(deadlineAt, origin, requested) {
    const list = [requested, finite(deadlineAt) ? origin + deadlineAt : null, this.cutoff, this.timeOrigin + this.now() + 5000].filter(finite);
    return Math.min(...list);
  }
  async beginCleanup(epoch) {
    ensure(finite(epoch), 'M3_CLEANUP_EPOCH');
    if (this.cutoff !== null) {
      ensure(epoch === this.cutoff, 'M3_CLEANUP_IMMUTABLE');
      return this.lockPromise;
    }
    ensure(epoch <= this.timeOrigin + this.now() + 5000, 'M3_CLEANUP_TOO_FAR');
    this.cutoff = epoch;
    this.closing = true;
    this.lockPromise = (async () => {
      if (!this.started) return;
      await this.broker.setCleanupCutoff({ cleanupDeadlineEpochMs: epoch, cleanupDeadlineParentMs: epoch - this.timeOrigin });
    })();
    void this.lockPromise.catch((e) => this.recordFault(e.message));
    return this.lockPromise;
  }
  async launch({ role, generation, spec, onChunk, deadlineEpoch }) {
    ensure(this.started && !this.closing && deadlineEpoch > this.timeOrigin + this.now(), 'M3_LAUNCH_FENCED');
    ensure(['parent', 'common'].includes(role), 'M3_ROLE');
    ensure(hash(spec) === hash(powerStatusQuerySpecR2({ helperBinarySha256: this.context.helperSha })), 'M3_FIXED_SPEC');
    const scopeId = `${generation}-q${++this.scopeSequence}`;
    ensure(scopeId.length <= 80, 'M3_SCOPE_LENGTH');
    let entry = null;
    const token = {};
    this.pending.add(token);
    try {
      const handle = await this.broker.launchContainedQuery({
        scopeId,
        profile: spec.profile,
        role,
        generation,
        onChunk,
        deadlineAt: deadlineEpoch - this.timeOrigin,
        cleanupDeadlineEpochMs: this.cutoff,
        onPreResume: (b) => {
          ensure(!this.closing && this.timeOrigin + this.now() < deadlineEpoch, 'M3_LATE_PRE_RESUME');
          ensure(b.role === role && b.generation === generation && b.scopeId === scopeId && !this.scopes.has(scopeId), 'M3_PRE_RESUME_IDENTITY');
          entry = { ...b };
          this.scopes.set(scopeId, entry);
        },
      });
      ensure(entry && handle.containerId === entry.containerId && handle.pid === entry.pid && handle.identityToken === entry.identityToken, 'M3_RETURNED_IDENTITY');
      if (this.closing || this.timeOrigin + this.now() >= deadlineEpoch) throw new Error('M3_LATE_LAUNCH');
      entry.handle = handle;
      const verify = async (opts) => {
        const cut = this.epoch(opts?.deadlineAt, this.timeOrigin, opts?.cleanupDeadlineEpochMs);
        const proof = await this.broker.verifyJob(entry.containerId, { deadlineAt: cut - this.timeOrigin, cleanupDeadlineEpochMs: this.cutoff ?? cut });
        if (isVerifiedExitProofR2(proof, { now: this.now, deadlineAt: cut - this.timeOrigin, cleanupDeadlineEpochMs: cut, timeOrigin: this.timeOrigin })) {
          this.scopes.delete(scopeId);
        }
        return { ...proof, pid: entry.pid, containerId: entry.containerId, identityToken: entry.identityToken };
      };
      return {
        ...handle,
        scopeId,
        role,
        generation,
        verifyExited: verify,
        terminateOwnedTree: (opts) => {
          const cut = this.epoch(opts?.deadlineAt, this.timeOrigin, opts?.cleanupDeadlineEpochMs);
          return this.broker.terminateJob(entry.containerId, { deadlineAt: cut - this.timeOrigin, cleanupDeadlineEpochMs: this.cutoff ?? cut });
        },
      };
    } catch (e) {
      if (entry && e.rolledBack && e.verified && isVerifiedExitProofR2(e.proof)) this.scopes.delete(scopeId);
      else if (!entry && this.broker.activeJobIds.size > this.scopes.size) this.unresolvedLaunches++;
      throw e;
    } finally {
      this.pending.delete(token);
    }
  }
  sampler({ role, generation, readMemory, now = this.now, timeOrigin = this.timeOrigin, setTimer = this.setTimer, clearTimer = this.clearTimer } = {}) {
    return new OwnedHostSamplerR2({
      kind: this.context.testOnly ? 'synthetic' : 'physical',
      receipt: this.receipt,
      helperBinarySha256: this.context.helperSha,
      role,
      generation,
      now,
      timeOrigin,
      setTimer,
      clearTimer,
      dependencies: {
        synthetic: this.context.testOnly,
        readMemory,
        startOwnedQuery: (spec, onChunk, opts) => this.launch({ role, generation, spec, onChunk, deadlineEpoch: this.epoch(opts?.deadlineAt, timeOrigin, opts?.cleanupDeadlineEpochMs) }),
      },
    });
  }
  attachPort(port) {
    ensure(this.resourceGeneration && this.ports.size === 0 && !this.closing, 'M3_ONE_RESOURCE_PORT');
    this.ports.add(port);
    const owned = new Map();
    let busy = false;
    let terminal = false;
    const seen = new Set();
    port.on('message', (m) => {
      if (terminal) return;
      const reply = (value) => post(port, { type: 'm3-response', reqId: m?.reqId, ...value });
      const stop = (reason) => {
        terminal = true;
        this.closing = true;
        this.recordFault(reason);
        reply({ ok: false, reason });
        try {
          port.close();
        } catch {}
      };
      if (seen.size >= 1024 || this.pending.size >= 64) {
        stop('M3_PORT_RECORD_LIMIT');
        return;
      }
      if (!m || !Number.isSafeInteger(m.reqId) || m.reqId <= 0 || seen.has(m.reqId) || bytes(m) > 8192) {
        stop('M3_PORT_PROTOCOL');
        return;
      }
      seen.add(m.reqId);
      const task = (async () => {
        try {
          ensure(m.generation === this.resourceGeneration, 'M3_FOREIGN_GENERATION');
          if (m.type === 'm3-launch') {
            ensure(!busy && !this.closing, 'M3_RESOURCE_BUSY_OR_CLOSED');
            ensure(typeof m.scopeKey === 'string' && /^q[1-9][0-9]{0,3}$/.test(m.scopeKey) && !owned.has(m.scopeKey), 'M3_WORKER_SCOPE');
            busy = true;
            const cut = this.epoch(null, this.timeOrigin, m.deadlineEpoch);
            ensure(cut > this.timeOrigin + this.now(), 'M3_RPC_EXPIRED');
            const handle = await this.launch({
              role: 'common',
              generation: this.resourceGeneration,
              spec: m.spec,
              deadlineEpoch: cut,
              onChunk: (stream, data) => post(port, { type: 'm3-chunk', scopeKey: m.scopeKey, stream, data: Buffer.from(data).toString('base64') }),
            });
            owned.set(m.scopeKey, handle);
            reply({
              ok: true,
              binding: {
                scopeId: handle.scopeId,
                pid: handle.pid,
                containerId: handle.containerId,
                identityToken: handle.identityToken,
                role: handle.role,
                generation: handle.generation,
                treeBounded: handle.treeBounded,
                preExecutionBound: handle.preExecutionBound,
                survivesWorkerTermination: handle.survivesWorkerTermination,
              },
            });
            void handle.completion.then(
              (value) => post(port, { type: 'm3-complete', scopeKey: m.scopeKey, value }),
              (e) => post(port, { type: 'm3-complete', scopeKey: m.scopeKey, value: { exitCode: null, signal: e.message, protocolFault: true } }),
            );
          } else if (m.type === 'm3-terminate' || m.type === 'm3-verify') {
            const h = owned.get(m.scopeKey);
            ensure(h && h.containerId === m.containerId && h.identityToken === m.identityToken && h.pid === m.pid, 'M3_NOT_OWNER');
            const cut = this.epoch(null, this.timeOrigin, m.deadlineEpoch);
            ensure(cut > this.timeOrigin + this.now(), 'M3_RPC_EXPIRED');
            if (this.lockPromise) await this.lockPromise;
            const opts = { deadlineAt: cut - this.timeOrigin, cleanupDeadlineEpochMs: cut };
            const value = await (m.type === 'm3-verify' ? h.verifyExited(opts) : h.terminateOwnedTree(opts));
            if (m.type === 'm3-verify' && isVerifiedExitProofR2(value, { now: this.now, deadlineAt: cut - this.timeOrigin, cleanupDeadlineEpochMs: cut, timeOrigin: this.timeOrigin })) {
              owned.delete(m.scopeKey);
              busy = false;
            }
            reply({ ok: true, value: m.type === 'm3-verify' ? { ...value, verifiedAtEpochMs: this.timeOrigin + value.verifiedAt } : value });
          } else throw new Error('M3_PORT_COMMAND');
        } catch (e) {
          reply({ ok: false, reason: e.message });
        }
      })();
      this.pending.add(task);
      void task.finally(() => this.pending.delete(task));
    });
    port.on('close', () => {
      if (owned.size || busy) this.recordFault('M3_RESOURCE_PORT_CLOSED_WITH_OWNERSHIP');
    });
    port.start?.();
    return port;
  }
  async terminateAll({ cleanupDeadlineEpochMs } = {}) {
    await this.beginCleanup(cleanupDeadlineEpochMs);
    for (const [scope, e] of this.scopes) {
      if (this.timeOrigin + this.now() >= this.cutoff) break;
      try {
        await this.broker.terminateJob(e.containerId, { cleanupDeadlineEpochMs: this.cutoff });
        const proof = await this.broker.verifyJob(e.containerId, { cleanupDeadlineEpochMs: this.cutoff });
        if (isVerifiedExitProofR2(proof, { now: this.now, deadlineAt: this.cutoff - this.timeOrigin, cleanupDeadlineEpochMs: this.cutoff, timeOrigin: this.timeOrigin })) {
          this.scopes.delete(scope);
        }
      } catch (error) {
        this.recordFault(error.message);
      }
    }
    return {
      cleanupComplete: !this.scopes.size && !this.unresolvedLaunches && !this.pending.size,
      timedOut: this.timeOrigin + this.now() >= this.cutoff,
      unresolvedScopeIds: [...this.scopes.keys()],
      unresolvedContainers: this.scopes.size + this.unresolvedLaunches,
    };
  }
  closePorts() {
    for (const p of this.ports) {
      try {
        p.close();
      } catch {}
    }
    this.ports.clear();
  }
  async close(epoch = this.cutoff ?? this.timeOrigin + this.now() + 5000) {
    if (!this.closePromise) {
      this.closePromise = (async () => {
        let result;
        try {
          await this.beginCleanup(epoch);
        } catch (e) {
          this.recordFault(e.message);
        }
        const endpointEpoch = this.cutoff ?? epoch;
        await Promise.allSettled(
          (this.endpointOwnership ?? []).map((r) =>
            r.endpoint.close({ deadlineAt: endpointEpoch - this.timeOrigin, cleanupDeadlineEpochMs: endpointEpoch, parentTimeOrigin: this.timeOrigin, now: this.now }),
          ),
        );
        try {
          await this.terminateAll({ cleanupDeadlineEpochMs: this.cutoff ?? epoch });
        } catch (e) {
          this.recordFault(e.message);
        }
        try {
          result = this.started
            ? await this.broker.shutdown({ cleanupDeadlineEpochMs: this.cutoff ?? epoch })
            : { cleanupComplete: true, inBudgetVerified: true, exited: true, exitCode: 0, unresolvedJobIds: [] };
        } catch (e) {
          this.recordFault(e.message);
          this.broker.destroyStdinForEof?.();
          result = { cleanupComplete: false, inBudgetVerified: false };
        }
        this.closePorts();
        const endpointFailures = (this.endpointOwnership ?? []).filter((r) => !this.endpointComplete(r));
        const complete =
          endpointFailures.length === 0 &&
          result.cleanupComplete === true &&
          result.inBudgetVerified === true &&
          !this.scopes.size &&
          !this.unresolvedLaunches &&
          !this.pending.size &&
          !this.faults.length &&
          this.timeOrigin + this.now() < (this.cutoff ?? epoch);
        if (complete) this.context.unregisterSession?.(this);
        return {
          cleanupComplete: complete,
          cutoffEpoch: this.cutoff ?? epoch,
          shutdown: result,
          unresolvedContainers: this.scopes.size + this.unresolvedLaunches + endpointFailures.length,
          endpointCleanup: (this.endpointOwnership ?? []).map((r) => ({ kind: r.kind, cleanupComplete: this.endpointComplete(r), proof: r.proof, error: r.error })),
          pendingRequests: this.pending.size,
          faults: [...this.faults],
          processInventory: { parentOwnedBrokerCount: this.started ? 1 : 0, resourceWorkerBrokerCount: 0, brokerPid: this.broker.pid ?? null },
        };
      })();
    }
    return this.closePromise;
  }
}

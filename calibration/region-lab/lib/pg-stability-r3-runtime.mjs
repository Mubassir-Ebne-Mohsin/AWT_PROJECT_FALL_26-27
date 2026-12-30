/**
 * Additive postgres-stability-r2 runtime & cell validator.
 * - Wraps frozen HighResPipeTimerV3 with a strict non-early deadline adapter so unmodified collectPgCell
 *   never records sentParent < scheduledParent while achieving ~2–3 ms p99 send lateness.
 * - Uses one parent-owned frozen Broker V5 + Helper V2 session per preflight/cell instead of slow PowerShell AC queries.
 * - Reconciles both r1 validity/statistics AND V3-grade highResPacer & hostBroker cleanup/exit0/unchanged-res proofs.
 */
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { ensure, finite, loadPacket, summarizeCell } from './pg-stability-core.mjs';
import { collectPgCell, PgWorkerEndpoint } from './pg-stability-collector-v2.mjs';
import { isVerifiedExitProofR2, powerStatusQuerySpecR2 } from './timing-r2-host-sampler.mjs';
import { hashR2, parsePowerStatusOutputV2 } from './timing-r2-core.mjs';
import { getPgR2Context } from './pg-stability-r3-binding.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const emptyArray = (v) => Array.isArray(v) && v.length === 0;
const MAX_REARMS = 6;
export function enforcePgR2HostSample(sample) {
  if(sample?.valid!==true||sample?.cleanupComplete!==true||sample?.acPower!==true) {
    const error=new Error('PG_R2_PERIODIC_HOST_INVALID:'+JSON.stringify(sample?.reasons??['unverified host sample']));error.hostSample=sample;throw error;
  }
  return sample;
}

export const hostMemoryPgR2 = () => ({
  availableMiB: os.freemem() / 1048576,
  logicalCpus: os.availableParallelism?.() ?? os.cpus().length,
});

/**
 * Non-early deadline wrapper around HighResPipeTimerV3 for unmodified collectPgCell.
 * Guarantees now() >= targetMs before invoking fn() by rearming through the same high-res pacer if early.
 */
export class PgR2NonEarlyTimerAdapter {
  constructor({ pacer, now = () => performance.now(), onFault = () => {} }) {
    ensure(pacer && typeof pacer.setTimer === 'function' && typeof pacer.clearTimer === 'function', 'R2_ADAPTER_PACER');
    this.pacer = pacer;
    this.onFault = onFault;
    this.fault = null;
    this.now = now;
    this.active = new Map();
    this.nextHandleId = 0;
    this.rearmCount = 0;
    this.setTimer = this.setTimer.bind(this);
    this.clearTimer = this.clearTimer.bind(this);
  }

  setTimer(fn, delayMs) {
    ensure(typeof fn === 'function', 'R2_ADAPTER_FN');
    ensure(!this.fault,'R2_ADAPTER_FENCED');
    const id = ++this.nextHandleId;
    const clamped = finite(delayMs) ? delayMs : 0;
    const targetMs = this.now() + clamped;
    const entry = { id, targetMs, rearms: 0, innerHandle: null, cancelled: false };
    this.active.set(id, entry);

    const schedule = (waitMs) => {
      entry.innerHandle = this.pacer.setTimer(() => {
        if (entry.cancelled || !this.active.has(id)) return;
        const remaining = entry.targetMs - this.now();
        if (remaining > 0 && entry.rearms < MAX_REARMS) {
          entry.rearms++;
          this.rearmCount++;
          schedule(Math.max(0.5, remaining));
          return;
        }
        this.active.delete(id);
        if (remaining > 0) {
          this.fault ??= 'PG_R2_EARLY_REARM_EXHAUSTED';
          for(const [key,item]of this.active){item.cancelled=true;if(item.innerHandle!==null)this.pacer.clearTimer(item.innerHandle);this.active.delete(key);}
          this.onFault(this.fault);
          return;
        }
        fn();
      }, waitMs);
    };
    schedule(clamped);
    return { __pgR2AdapterId: id };
  }

  clearTimer(handle) {
    const id = handle?.__pgR2AdapterId;
    if (!Number.isSafeInteger(id) || id <= 0) return;
    const entry = this.active.get(id);
    if (!entry) return;
    entry.cancelled = true;
    this.active.delete(id);
    if (entry.innerHandle !== null) {
      this.pacer.clearTimer(entry.innerHandle);
      entry.innerHandle = null;
    }
  }
}

/** Parent-owned frozen Broker V5 + Helper V2 host sampler session (replaces slow PowerShell AC polling). */
export class PgR2BrokerHostSampler {
  constructor(
    binding,
    { generation, readMemory = hostMemoryPgR2, now = () => performance.now(), timeOrigin = performance.timeOrigin, setTimer = setTimeout, clearTimer = clearTimeout } = {},
  ) {
    const c = getPgR2Context(binding);
    ensure(typeof generation === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(generation), 'R2_BROKER_GEN');
    this.context = c;
    this.generation = generation;
    this.readMemory = readMemory;
    this.now = now;
    this.timeOrigin = timeOrigin;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.spec = powerStatusQuerySpecR2({ helperBinarySha256: c.helperSha });
    this.broker = c.createBroker({ now, timeOrigin, setTimer, clearTimer });
    this.scopes = new Map();
    this.faults = [];
    this.started = false;
    this.closing = false;
    this.cutoff = null;
    this.scopeSeq = 0;
    this.sampleCount = 0;
    this.unverifiedQueries = 0;
    this.closePromise = null;
    c.registerSession?.(this);
  }

  _recordFault(msg) {
    if (this.faults.length < 64 && !this.faults.includes(msg)) this.faults.push(msg);
  }

  _epoch(deadlineAt, requested) {
    const list = [requested, finite(deadlineAt) ? this.timeOrigin + deadlineAt : null, this.cutoff, this.timeOrigin + this.now() + 5000].filter(finite);
    return Math.min(...list);
  }

  async start() {
    ensure(!this.closing, 'R2_BROKER_START_AFTER_CLOSE');
    this.context.assertStart();
    try {
      this.broker.start();
      this.started = true;
      this.broker.child?.on('error', () => {
        this._recordFault('R2_BROKER_CHILD_ERROR');
        this.closing = true;
        this.broker.triggerProtocolFault('R2_BROKER_CHILD_ERROR');
      });
      return await this.broker.hello(this.generation);
    } catch (e) {
      this.started ||= Boolean(this.broker.child);
      this.broker.child?.on('error', () => {});
      this.broker.destroyStdinForEof?.();
      this._recordFault(e.message);
      throw e;
    }
  }

  async _launch(spec, onChunk, opts) {
    const deadlineEpoch = this._epoch(opts?.deadlineAt, opts?.cleanupDeadlineEpochMs);
    ensure(this.started && !this.closing && deadlineEpoch > this.timeOrigin + this.now(), 'R2_LAUNCH_FENCED');
    ensure(hashR2(spec) === hashR2(powerStatusQuerySpecR2({ helperBinarySha256: this.context.helperSha })), 'R2_FIXED_SPEC');
    const scopeId = `${this.generation}-q${++this.scopeSeq}`;
    let entry = null;
    try {
      const handle = await this.broker.launchContainedQuery({
        scopeId,
        profile: spec.profile,
        role: 'parent',
        generation: this.generation + '-host',
        onChunk,
        deadlineAt: deadlineEpoch - this.timeOrigin,
        cleanupDeadlineEpochMs: this.cutoff,
        onPreResume: (b) => {
          ensure(!this.closing && this.timeOrigin + this.now() < deadlineEpoch, 'R2_LATE_PRE_RESUME');
          entry = { ...b };
          this.scopes.set(scopeId, entry);
        },
      });
      const verify = async (vOpts) => {
        const cut = this._epoch(vOpts?.deadlineAt, vOpts?.cleanupDeadlineEpochMs);
        const proof = await this.broker.verifyJob(entry.containerId, { deadlineAt: cut - this.timeOrigin, cleanupDeadlineEpochMs: this.cutoff ?? cut });
        if (isVerifiedExitProofR2(proof, { now: this.now, deadlineAt: cut - this.timeOrigin, cleanupDeadlineEpochMs: cut, timeOrigin: this.timeOrigin })) {
          this.scopes.delete(scopeId);
        }
        return { ...proof, pid: entry.pid, containerId: entry.containerId, identityToken: entry.identityToken };
      };
      return {
        ...handle,
        scopeId,
        role: 'parent',
        generation: this.generation + '-host',
        verifyExited: verify,
        terminateOwnedTree: (tOpts) => {
          const cut = this._epoch(tOpts?.deadlineAt, tOpts?.cleanupDeadlineEpochMs);
          return this.broker.terminateJob(entry.containerId, { deadlineAt: cut - this.timeOrigin, cleanupDeadlineEpochMs: this.cutoff ?? cut });
        },
      };
    } catch (e) {
      if (entry && e.rolledBack && e.verified && isVerifiedExitProofR2(e.proof)) this.scopes.delete(scopeId);
      throw e;
    }
  }

  async sampleHost({ preflight = false } = {}) {
    ensure(this.started && !this.closing, 'R2_SAMPLER_UNAVAILABLE');
    const mem = this.readMemory();
    const reasons = [];
    let acPower = null;
    let cleanupComplete = false;
    let scopeId = null;
    let pid = null;
    const stdoutChunks = [];
    const stderrChunks = [];
    const deadlineEpoch = this._epoch(null, this.timeOrigin + this.now() + 2000);
    const handle = await this._launch(
      this.spec,
      (stream, data) => {
        if (stream === 'stdout') stdoutChunks.push(Buffer.from(data));
        else if (stream === 'stderr') stderrChunks.push(Buffer.from(data));
      },
      { cleanupDeadlineEpochMs: deadlineEpoch },
    );
    scopeId = handle.scopeId;
    pid = handle.pid;
    const completion = await handle.completion;
    const proof = await handle.verifyExited({ cleanupDeadlineEpochMs: this._epoch(null, this.timeOrigin + this.now() + 2000) });
    const verifiedExit = isVerifiedExitProofR2(proof, { now: this.now, cleanupDeadlineEpochMs: this.cutoff, timeOrigin: this.timeOrigin });
    if (!verifiedExit) {
      this.unverifiedQueries++;
      reasons.push('OWNED_QUERY_NOT_VERIFIED');
      try {
        await handle.terminateOwnedTree({ cleanupDeadlineEpochMs: this._epoch(null, this.timeOrigin + this.now() + 2000) });
        const post = await handle.verifyExited({ cleanupDeadlineEpochMs: this._epoch(null, this.timeOrigin + this.now() + 2000) });
        if (isVerifiedExitProofR2(post, { now: this.now, cleanupDeadlineEpochMs: this.cutoff, timeOrigin: this.timeOrigin })) {
          cleanupComplete = true;
        }
      } catch (e) {
        this._recordFault(e.message);
      }
    } else {
      cleanupComplete = true;
    }
    const stdoutText = Buffer.concat(stdoutChunks).toString('utf8');
    const stderrText = Buffer.concat(stderrChunks).toString('utf8');
    const parsedPower = parsePowerStatusOutputV2({ exitCode: completion?.exitCode, stdout: stdoutText, stderr: stderrText });
    if (parsedPower?.ok === true && parsedPower.acPower === true) acPower = true;
    else if (parsedPower?.ok === true && parsedPower.acPower === false) acPower = false;
    else reasons.push(parsedPower?.reason ?? 'POWER_STATUS_UNVERIFIED');
    if (!finite(mem?.availableMiB) || !Number.isSafeInteger(mem?.logicalCpus)) reasons.push('HOST_MEMORY_INVALID');
    if (completion?.exitCode !== 0) reasons.push('HELPER_NONZERO_EXIT');
    this.sampleCount++;
    return {
      preflight,
      availableMiB: mem.availableMiB,
      logicalCpus: mem.logicalCpus,
      acPower,
      valid: reasons.length === 0 && verifiedExit && cleanupComplete && acPower === true,
      cleanupComplete,
      scopeId,
      pid,
      reasons,
      platform: process.platform,
      node: process.version,
      osRelease: os.release(),
    };
  }

  async close({ cleanupDeadlineEpochMs = this.timeOrigin + this.now() + 5000 } = {}) {
    if (!this.closePromise) {
      this.closePromise = (async () => {
        const cutoff = finite(cleanupDeadlineEpochMs) ? cleanupDeadlineEpochMs : this.timeOrigin + this.now() + 5000;
        this.cutoff = this.cutoff === null ? cutoff : Math.min(this.cutoff, cutoff);
        this.closing = true;
        let shutdown = null;
        if (this.started) {
          try {
            await this.broker.setCleanupCutoff({ cleanupDeadlineEpochMs: this.cutoff, cleanupDeadlineParentMs: this.cutoff - this.timeOrigin });
          } catch (e) {
            this._recordFault(e.message);
          }
        }
        for (const [scope, entry] of this.scopes) {
          if (this.timeOrigin + this.now() >= this.cutoff) break;
          try {
            await this.broker.terminateJob(entry.containerId, { cleanupDeadlineEpochMs: this.cutoff });
            const proof = await this.broker.verifyJob(entry.containerId, { cleanupDeadlineEpochMs: this.cutoff });
            if (isVerifiedExitProofR2(proof, { now: this.now, deadlineAt: this.cutoff - this.timeOrigin, cleanupDeadlineEpochMs: this.cutoff, timeOrigin: this.timeOrigin })) {
              this.scopes.delete(scope);
            }
          } catch (e) {
            this._recordFault(e.message);
          }
        }
        try {
          shutdown = this.started
            ? await this.broker.shutdown({ cleanupDeadlineEpochMs: this.cutoff })
            : { cleanupComplete: true, inBudgetVerified: true, exited: true, exitCode: 0, unresolvedJobIds: [] };
        } catch (e) {
          this._recordFault(e.message);
          this.broker.destroyStdinForEof?.();
          shutdown = { cleanupComplete: false, inBudgetVerified: false, exited: false, exitCode: null };
        }
        const complete = Boolean(
          this.unverifiedQueries === 0 &&
            shutdown?.cleanupComplete === true &&
            shutdown?.inBudgetVerified === true &&
            shutdown?.exited === true &&
            shutdown?.exitCode === 0 &&
            this.scopes.size === 0 &&
            this.faults.length === 0 &&
            this.timeOrigin + this.now() < this.cutoff,
        );
        if (complete) this.context.unregisterSession?.(this);
        return {
          cleanupComplete: complete,
          cutoffEpoch: this.cutoff,
          sampleCount: this.sampleCount,
          unverifiedQueries: this.unverifiedQueries,
          shutdown,
          unresolvedContainers: this.scopes.size,
          faults: [...this.faults],
          brokerPid: this.broker.pid ?? null,
        };
      })();
    }
    return this.closePromise;
  }
}

export async function preflightPgR2(binding, { signal, sharedCleanupDeadlineEpochMs = () => null } = {}) {
  const hostSampler = new PgR2BrokerHostSampler(binding, { generation: 'pg-r2-preflight' });
  let sample = null;
  let hostBroker = null;
  try {
    ensure(!signal?.aborted, 'R2_ABORT_BEFORE_PREFLIGHT');
    await hostSampler.start();
    ensure(!signal?.aborted, 'R2_PREFLIGHT_ABORTED');
    sample = await hostSampler.sampleHost({ preflight: true });
  } finally {
    const cutoff = Math.min(sharedCleanupDeadlineEpochMs() ?? Infinity, performance.timeOrigin + performance.now() + 5000);
    hostBroker = await hostSampler.close({ cleanupDeadlineEpochMs: cutoff });
  }
  return {
    ...sample,
    cleanupComplete: Boolean(sample?.cleanupComplete && hostBroker?.cleanupComplete),
    hostBroker,
  };
}

export async function collectPgR2Cell(binding, plan, { runId, database, signal, sharedCleanupDeadlineEpochMs = () => null, packet = loadPacket() } = {}) {
  const c = getPgR2Context(binding);
  ensure(!c.testOnly, 'R2_PRODUCTION_RUNTIME_ONLY');
  const cellAbort = new AbortController();
  const onOuterAbort = () => {
    if (!cellAbort.signal.aborted) cellAbort.abort(signal.reason);
  };
  if (signal) {
    if (signal.aborted) cellAbort.abort(signal.reason);
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }

  const hostSampler = new PgR2BrokerHostSampler(binding, { generation: `pg-r2-cell-${plan.cell.repetition}-${plan.cell.position}` });
  let pacer = null;
  let adapter = null;
  let raw = null;
  let hostBrokerProof = null;
  let pacerProof = null;
  let endpoint = null;
  const hostSampleFailures = [];

  try {
    ensure(!cellAbort.signal.aborted, 'R2_CELL_ABORTED_BEFORE_START');
    await hostSampler.start();
    const initialHost = await hostSampler.sampleHost({ preflight: true });
    ensure(initialHost.valid === true && initialHost.acPower === true, 'R2_CELL_HOST_INVALID');

    pacer = c.createPacer({
      now: () => performance.now(),
      timeOrigin: performance.timeOrigin,
      onFault: (reason) => {
        if (!cellAbort.signal.aborted) cellAbort.abort(new Error('PG_R2_PACER_FAULT:' + reason));
      },
    });
    c.registerPacer?.(pacer);
    await pacer.start({ timeoutMs: 5000 });
    adapter = new PgR2NonEarlyTimerAdapter({ pacer, now: () => performance.now(), onFault: reason => cellAbort.abort(new Error(reason)) });

    endpoint = new PgWorkerEndpoint({ cell: plan.cell, runId, database, authorization: c.receipt });
    c.workers.add(endpoint);
    raw = await collectPgCell(plan, {
      endpoint,
      receipt: c.receipt,
      host: initialHost,
      sampleHost: async () => {
        const sample=await hostSampler.sampleHost({ preflight: false });
        try { return enforcePgR2HostSample(sample); } catch(error) {
          hostSampleFailures.push(sample);
          if(!cellAbort.signal.aborted)cellAbort.abort(error);
          throw error;
        }
      },
      kind: 'physical',
      packet,
      signal: cellAbort.signal,
      now: () => performance.now(),
      setTimer: adapter.setTimer,
      clearTimer: adapter.clearTimer,
    });
  } finally {
    signal?.removeEventListener('abort', onOuterAbort);
    const cutoff = Math.min(sharedCleanupDeadlineEpochMs() ?? Infinity, performance.timeOrigin + performance.now() + 5000);
    const [bRes, pRes] = await Promise.all([
      hostSampler.close({ cleanupDeadlineEpochMs: cutoff }),
      pacer ? pacer.close({ cleanupDeadlineEpochMs: cutoff }) : Promise.resolve(null),
    ]);
    if(endpoint?.exited===true)c.workers.delete(endpoint);
    hostBrokerProof = bRes;
    pacerProof = pRes;
    if (pacer && pacerProof?.cleanupComplete) c.unregisterPacer?.(pacer);
  }

  raw.hostSampleFailures = hostSampleFailures;
  raw.timerAdapterFault = adapter?.fault ?? null;
  if(hostSampleFailures.length||adapter?.fault) {raw.cleanupComplete=false;raw.collectorFailure??=adapter?.fault??'PG_R2_PERIODIC_HOST_INVALID';}
  raw.highResPacer = pacerProof;
  raw.hostBroker = hostBrokerProof;
  raw.pacerRearms = adapter?.rearmCount ?? 0;
  raw.cleanupComplete = Boolean(raw.cleanupComplete && pacerProof?.cleanupComplete && hostBrokerProof?.cleanupComplete);
  if (!raw.cleanupComplete) raw.collectorFailure ??= 'PG_R2_PACER_OR_BROKER_CLEANUP';
  return raw;
}

export async function abortPgR2Resources(binding, { cleanupDeadlineEpochMs }) {
  const c = getPgR2Context(binding);
  c.abortFence();
  const [sessionProofs, pacerProofs, workerProofs] = await Promise.all([
    Promise.all([...c.sessions].map((s) => s.close({ cleanupDeadlineEpochMs }))),
    Promise.all(
      [...c.pacers].map(async (p) => {
        const proof = await p.close({ cleanupDeadlineEpochMs });
        if (proof?.cleanupComplete) c.unregisterPacer?.(p);
        return proof;
      }),
    ),
    Promise.all([...c.workers].map(async w=>{try{await w.terminate();const exited=w.exited===true;if(exited)c.workers.delete(w);return {exited};}catch(error){return{exited:false,error:error.message};}})),
  ]);
  return {
    cleanupComplete: sessionProofs.every((p) => p.cleanupComplete) && pacerProofs.every((p) => p.cleanupComplete) && workerProofs.every(p=>p.exited),
    workers: workerProofs,
    sessions: sessionProofs,
    pacers: pacerProofs,
    noOwnedResources: sessionProofs.length === 0 && pacerProofs.length === 0 && workerProofs.length === 0,
  };
}

/** Reconciles highResPacer and hostBroker runtime proofs on top of frozen r1 summarizeCell. */
export function pgR2RuntimeProofReasons(raw, { expectedPacerBinarySha256 = null } = {}) {
  const reasons = [];
  const fail = (r) => {
    if (!reasons.includes(r)) reasons.push(r);
  };
  if (!isObj(raw)) return ['r2 proof: raw missing'];
  if(raw.timerAdapterFault)fail('r2 timer adapter fault');
  if(Array.isArray(raw.hostSampleFailures)&&raw.hostSampleFailures.length)fail('r2 periodic host sample failure');
  const physical = raw.kind === 'physical-pg-stability-r1';

  const p = raw.highResPacer;
  if (!isObj(p)) fail('r2 pacer proof missing');
  else {
    if (p.mode !== 'high-res-waitable-timer-pipe-v1') fail('r2 pacer mode invalid');
    if (p.started !== true || p.closed !== true || p.exited !== true || p.exitCode !== 0 || p.signal !== null || p.timedOut !== false) {
      fail('r2 pacer did not exit cleanly');
    }
    if (p.cleanupComplete !== true) fail('r2 pacer cleanup incomplete');
    if (!emptyArray(p.faults)) fail('r2 pacer faults');
    if (p.pendingCount !== 0 || p.helperActiveRemaining !== 0) fail('r2 pacer active timers remain');
    if (
      !Number.isSafeInteger(p.beforeCurRes100ns) ||
      p.beforeCurRes100ns <= 0 ||
      p.afterCurRes100ns !== p.beforeCurRes100ns ||
      p.globalTimerResUnchanged !== true
    ) {
      fail('r2 pacer global timer resolution not proven unchanged');
    }
    if (!Number.isSafeInteger(p.armedCount) || p.armedCount <= 0 || !Number.isSafeInteger(p.firedCount) || p.firedCount <= 0) {
      fail('r2 pacer fire count invalid');
    }
    if (physical) {
      if (!Number.isSafeInteger(p.pid) || p.pid <= 0) fail('r2 pacer pid missing');
      if (typeof p.binarySha256 !== 'string' || !/^[a-f0-9]{64}$/.test(p.binarySha256)) fail('r2 pacer binary sha missing');
    }
    if (expectedPacerBinarySha256 && p.binarySha256 !== expectedPacerBinarySha256) fail('r2 pacer binary sha mismatch');
  }

  const b = raw.hostBroker;
  if (!isObj(b)) fail('r2 hostBroker proof missing');
  else {
    if (b.cleanupComplete !== true) fail('r2 hostBroker cleanup incomplete');
    if (!isObj(b.shutdown) || b.shutdown.exited !== true || b.shutdown.exitCode !== 0 || b.shutdown.cleanupComplete !== true || b.shutdown.inBudgetVerified !== true) {
      fail('r2 hostBroker did not exit cleanly');
    }
    if (b.unresolvedContainers !== 0) fail('r2 hostBroker unresolved containers');
    if (!emptyArray(b.faults)) fail('r2 hostBroker faults');
  }

  return reasons;
}

export function summarizePgCellR2(raw, plan, packet = loadPacket(), { expectedPacerBinarySha256 = null } = {}) {
  const base = summarizeCell(raw, plan, packet);
  const extra = pgR2RuntimeProofReasons(raw, { expectedPacerBinarySha256 });
  if (extra.length === 0) {
    return { ...base, r2RuntimeProof: { valid: true, reasons: [] } };
  }
  return {
    ...base,
    validity: {
      valid: false,
      reasons: [...new Set([...(base.validity?.reasons ?? []), ...extra])],
    },
    r2RuntimeProof: { valid: false, reasons: extra },
  };
}

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { authorizationR2, ensureR2, finiteR2 } from './timing-r2-core.mjs';
import { fileHash, scrubEnv } from './timing-r1-native-v3.mjs';
import { isCleanupCutoffExpiredR2, isVerifiedExitProofR2 } from './timing-r2-host-sampler.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHA64 = /^[a-f0-9]{64}$/;
const isFiniteNumber = (n) => typeof n === 'number' && Number.isFinite(n);
const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

export const MAX_CONTROL_LINE_BYTES_V3 = 4096;
export const MAX_HELLO_RTT_MS_V3 = 1000;
export const BROKER_V3_SOURCE_SHA = 'cfbade5b7d7448ecf7436a15b14c0b33654dece0bbd840c9249ffedefc7f4723';
export const POWER_HELPER_SOURCE_SHA = 'c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36';
export const DEFAULT_BROKER_V3_EXE = path.resolve(here, '../native/timing-r2-win32-job-broker-v3.exe');
export const DEFAULT_BROKER_V3_SRC = path.resolve(here, '../native/timing-r2-win32-job-broker-v3.cs');
export const DEFAULT_POWER_HELPER_EXE = path.resolve(here, '../native/timing-r2-win32-power-status.exe');
export const DEFAULT_POWER_HELPER_SRC = path.resolve(here, '../native/timing-r2-win32-power-status.cs');

export function verifyFrozenStageBBinariesR2({
  brokerBinaryPath = DEFAULT_BROKER_V3_EXE,
  brokerSourcePath = DEFAULT_BROKER_V3_SRC,
  helperBinaryPath = DEFAULT_POWER_HELPER_EXE,
  helperSourcePath = DEFAULT_POWER_HELPER_SRC,
  expectedBrokerBinarySha256,
  expectedHelperBinarySha256,
  expectedBrokerSourceSha256 = BROKER_V3_SOURCE_SHA,
  expectedHelperSourceSha256 = POWER_HELPER_SOURCE_SHA,
  hashFn = fileHash,
  existsFn = fs.existsSync,
} = {}) {
  ensureR2(typeof expectedBrokerBinarySha256 === 'string' && SHA64.test(expectedBrokerBinarySha256), 'BROKER_V3_BINARY_SHA_REQUIRED');
  ensureR2(typeof expectedHelperBinarySha256 === 'string' && SHA64.test(expectedHelperBinarySha256), 'POWER_HELPER_BINARY_SHA_REQUIRED');
  ensureR2(existsFn(brokerBinaryPath), 'BROKER_V3_BINARY_MISSING');
  ensureR2(existsFn(brokerSourcePath), 'BROKER_V3_SOURCE_MISSING');
  ensureR2(existsFn(helperBinaryPath), 'POWER_HELPER_BINARY_MISSING');
  ensureR2(existsFn(helperSourcePath), 'POWER_HELPER_SOURCE_MISSING');
  const actualBrokerBin = hashFn(brokerBinaryPath);
  const actualBrokerSrc = hashFn(brokerSourcePath);
  const actualHelperBin = hashFn(helperBinaryPath);
  const actualHelperSrc = hashFn(helperSourcePath);
  ensureR2(actualBrokerBin === expectedBrokerBinarySha256, 'BROKER_V3_BINARY_HASH_MISMATCH');
  ensureR2(actualBrokerSrc === expectedBrokerSourceSha256, 'BROKER_V3_SOURCE_HASH_MISMATCH');
  ensureR2(actualHelperBin === expectedHelperBinarySha256, 'POWER_HELPER_BINARY_HASH_MISMATCH');
  ensureR2(actualHelperSrc === expectedHelperSourceSha256, 'POWER_HELPER_SOURCE_HASH_MISMATCH');
  return {
    brokerBinarySha256: actualBrokerBin,
    brokerSourceSha256: actualBrokerSrc,
    helperBinarySha256: actualHelperBin,
    helperSourceSha256: actualHelperSrc,
  };
}

/**
 * Minimal parent-owned Win32 Job Object broker V3 transport client for Stage B isolated
 * native validation. Enforces:
 * - Exact CLI args: [--mode=<power-status-v2|controlled-self-test-v2>, --helper-sha256=<64hex>]
 * - hello-ack verification (protocolVersion===4, brokerVersion===3, mode, pinnedHelperSha256, RTT<=1000ms)
 * - Symmetric raw-Buffer 4096-byte UTF-8 control framing (immediate rejection on byte 4097)
 * - 2-phase launch (suspended) -> onPreResume -> explicit resume with verified rollback on rejection
 * - Write-once immutable hello-anchored set-cleanup-cutoff & remaining-budget clamping on all RPCs
 * - Full 4-field handle identity (role, generation, containerId, identityToken) & affirmative exit proof
 */
export class Win32JobBrokerClientV3 {
  constructor({
    receipt,
    mode = 'power-status-v2',
    expectedBrokerBinarySha256 = null,
    expectedHelperBinarySha256,
    brokerBinaryPath = DEFAULT_BROKER_V3_EXE,
    brokerSourcePath = DEFAULT_BROKER_V3_SRC,
    helperBinaryPath = DEFAULT_POWER_HELPER_EXE,
    helperSourcePath = DEFAULT_POWER_HELPER_SRC,
    env = process.env,
    now = () => performance.now(),
    timeOrigin = performance.timeOrigin,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
    onProtocolFault = null,
    syntheticTransport = false,
    transportFactory = null,
    spawnFn = spawn,
  } = {}) {
    ensureR2(mode === 'power-status-v2' || mode === 'controlled-self-test-v2', 'BROKER_V3_MODE');
    ensureR2(typeof expectedHelperBinarySha256 === 'string' && SHA64.test(expectedHelperBinarySha256), 'BROKER_V3_HELPER_SHA');
    ensureR2(
      typeof now === 'function' && isFiniteNumber(timeOrigin) && typeof setTimer === 'function' && typeof clearTimer === 'function',
      'BROKER_CLIENT_CONFIG',
    );
    if (syntheticTransport) {
      ensureR2(typeof transportFactory === 'function', 'SYNTHETIC_TRANSPORT_FACTORY_REQUIRED');
      authorizationR2(receipt, { stage: 'stageA' });
      this.provenance = { synthetic: true, helperBinarySha256: expectedHelperBinarySha256 };
    } else {
      authorizationR2(receipt, { stage: 'stageB' });
      this.provenance = verifyFrozenStageBBinariesR2({
        brokerBinaryPath,
        brokerSourcePath,
        helperBinaryPath,
        helperSourcePath,
        expectedBrokerBinarySha256,
        expectedHelperBinarySha256,
      });
    }

    this.receipt = receipt;
    this.mode = mode;
    this.expectedHelperBinarySha256 = expectedHelperBinarySha256;
    this.brokerBinaryPath = brokerBinaryPath;
    this.env = env;
    this.now = now;
    this.timeOrigin = timeOrigin;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.onProtocolFault = typeof onProtocolFault === 'function' ? onProtocolFault : null;
    this.syntheticTransport = syntheticTransport === true;
    this.transportFactory = transportFactory;
    this.spawnFn = spawnFn;

    this.child = null;
    this.pid = null;
    this.exited = false;
    this.exitCode = null;
    this.exitSignal = null;
    this.exitPromise = null;
    this.nextReqId = 0;
    this.pending = new Map();
    this.jobWaiters = new Map();
    this.jobEvents = new Map();
    this.helloAnchor = null;
    this.cutoffLocked = false;
    this.lockedCleanupDeadlineParentMs = null;
    this.lockedCleanupDeadlineEpochMs = null;
    this.rxBuf = Buffer.alloc(0);
    this.stderrLog = '';
    this.protocolFault = null;
    this.lastShutdownReply = null;
    this.activeJobIds = new Set();
  }

  get rxBufferedBytes() {
    return this.rxBuf.length;
  }

  cliArgs() {
    return [`--mode=${this.mode}`, `--helper-sha256=${this.expectedHelperBinarySha256}`];
  }

  start() {
    ensureR2(!this.child, 'BROKER_ALREADY_STARTED');
    const exitDef = deferred();
    this.exitPromise = exitDef.promise;
    const args = this.cliArgs();
    if (this.syntheticTransport) {
      this.child = this.transportFactory({ mode: this.mode, args, env: scrubEnv(this.env) });
    } else {
      this.child = this.spawnFn(this.brokerBinaryPath, args, {
        env: scrubEnv(this.env),
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }
    ensureR2(this.child && Number.isSafeInteger(this.child.pid) && this.child.pid > 0, 'BROKER_SPAWN_FAILED');
    this.pid = this.child.pid;
    this.child.stdout.on('data', (chunk) => this.onStdoutData(chunk));
    if (this.child.stderr && typeof this.child.stderr.on === 'function') {
      this.child.stderr.on('data', (chunk) => {
        const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
        if (this.stderrLog.length < 4096) this.stderrLog += text.slice(0, 4096 - this.stderrLog.length);
      });
    }
    this.child.on('close', (code, signal) => {
      this.exited = true;
      this.exitCode = code;
      this.exitSignal = signal ?? null;
      const errMsg = this.protocolFault ? `TIMING_R2_${this.protocolFault.reason}` : 'TIMING_R2_BROKER_EXITED';
      for (const w of this.pending.values()) w.reject(new Error(errMsg));
      this.pending.clear();
      for (const jw of this.jobWaiters.values()) {
        jw.resolve({
          exitCode: null,
          signal: this.protocolFault ? this.protocolFault.reason : 'BROKER_EXITED',
          stdout: '',
          stderr: '',
          outputBytes: 0,
          outputBudgetExceeded: false,
          protocolFault: Boolean(this.protocolFault),
        });
      }
      this.jobWaiters.clear();
      exitDef.resolve({ exitCode: code, signal: signal ?? null });
    });
    return { pid: this.pid, args };
  }

  destroyStdinForEof() {
    try {
      this.child?.stdin?.end?.();
      this.child?.stdin?.destroy?.();
    } catch {
      // ignore destroy errors
    }
  }

  triggerProtocolFault(reason) {
    if (this.protocolFault) return;
    this.protocolFault = { reason, atParentMs: this.now() };
    this.rxBuf = Buffer.alloc(0);
    const err = new Error(`TIMING_R2_${reason}`);
    for (const w of this.pending.values()) w.reject(err);
    this.pending.clear();
    for (const jw of this.jobWaiters.values()) {
      jw.resolve({
        exitCode: null,
        signal: reason,
        stdout: '',
        stderr: '',
        outputBytes: 0,
        outputBudgetExceeded: false,
        protocolFault: true,
      });
    }
    this.jobWaiters.clear();
    if (this.onProtocolFault) {
      try {
        this.onProtocolFault(this.protocolFault);
      } catch {
        // ignore callback fault
      }
    }
    this.destroyStdinForEof();
  }

  onStdoutData(chunk) {
    if (this.protocolFault) return;
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    let offset = 0;
    while (offset < data.length) {
      const nlIdx = data.indexOf(0x0a, offset);
      if (nlIdx === -1) {
        const rem = data.subarray(offset);
        if (this.rxBuf.length + rem.length > MAX_CONTROL_LINE_BYTES_V3) {
          this.triggerProtocolFault('CONTROL_LINE_TOO_LARGE');
          return;
        }
        this.rxBuf = this.rxBuf.length ? Buffer.concat([this.rxBuf, rem]) : Buffer.from(rem);
        return;
      }
      const part = data.subarray(offset, nlIdx);
      const rawLine = this.rxBuf.length ? Buffer.concat([this.rxBuf, part]) : part;
      this.rxBuf = Buffer.alloc(0);
      offset = nlIdx + 1;
      const trimmed = rawLine.length > 0 && rawLine[rawLine.length - 1] === 0x0d ? rawLine.subarray(0, -1) : rawLine;
      if (trimmed.length > MAX_CONTROL_LINE_BYTES_V3) {
        this.triggerProtocolFault('CONTROL_LINE_TOO_LARGE');
        return;
      }
      if (trimmed.length === 0) continue;
      let text;
      try {
        text = utf8FatalDecoder.decode(trimmed);
      } catch {
        this.triggerProtocolFault('INVALID_UTF8_CONTROL_FRAME');
        return;
      }
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        this.triggerProtocolFault('MALFORMED_JSON_CONTROL_FRAME');
        return;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        this.triggerProtocolFault('MALFORMED_JSON_CONTROL_FRAME');
        return;
      }
      this.handleBrokerMessage(msg);
      if (this.protocolFault) return;
    }
  }

  handleBrokerMessage(msg) {
    // Matches exact C# StartJobMonitor emission at timing-r2-win32-job-broker-v3.cs:1638 ("type":"job-exited").
    // Do NOT remove jobId from activeJobIds until HandleVerify confirms empty tree + root exit in-budget.
    if (msg.type === 'job-exited' && typeof msg.jobId === 'string') {
      const waiter = this.jobWaiters.get(msg.jobId);
      if (waiter) {
        this.jobWaiters.delete(msg.jobId);
        waiter.resolve(msg);
      } else {
        this.jobEvents.set(msg.jobId, msg);
      }
      return;
    }
    if (msg.fatal === true) {
      this.triggerProtocolFault(typeof msg.reason === 'string' ? msg.reason : 'BROKER_FATAL_ERROR');
      return;
    }
    if (Number.isSafeInteger(msg.reqId) && this.pending.has(msg.reqId)) {
      const waiter = this.pending.get(msg.reqId);
      this.pending.delete(msg.reqId);
      waiter.resolve(msg);
    }
  }

  remainingBudgetMs({ deadlineAt = null, cleanupDeadlineEpochMs = null, capMs = 5000 } = {}) {
    const nowAt = this.now();
    let rem = capMs;
    if (isFiniteNumber(deadlineAt)) rem = Math.min(rem, deadlineAt - nowAt);
    if (isFiniteNumber(cleanupDeadlineEpochMs)) rem = Math.min(rem, cleanupDeadlineEpochMs - (this.timeOrigin + nowAt));
    if (this.lockedCleanupDeadlineParentMs !== null) rem = Math.min(rem, this.lockedCleanupDeadlineParentMs - nowAt);
    if (this.lockedCleanupDeadlineEpochMs !== null) {
      rem = Math.min(rem, this.lockedCleanupDeadlineEpochMs - (this.timeOrigin + nowAt));
    }
    return rem;
  }

  sendRpc(payload, { deadlineAt = null, cleanupDeadlineEpochMs = null, capMs = 5000 } = {}) {
    if (this.protocolFault) return Promise.reject(new Error(`TIMING_R2_${this.protocolFault.reason}`));
    if (!this.child || this.exited) return Promise.reject(new Error('TIMING_R2_BROKER_NOT_RUNNING'));
    const remMs = this.remainingBudgetMs({ deadlineAt, cleanupDeadlineEpochMs, capMs });
    if (remMs <= 0) return Promise.reject(new Error('TIMING_R2_CLEANUP_ALREADY_EXPIRED'));

    const reqId = ++this.nextReqId;
    const wire = JSON.stringify({ reqId, ...payload });
    if (Buffer.byteLength(wire, 'utf8') > MAX_CONTROL_LINE_BYTES_V3) {
      return Promise.reject(new Error('TIMING_R2_CONTROL_LINE_TOO_LARGE'));
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = this.setTimer(() => {
        if (settled) return;
        settled = true;
        this.pending.delete(reqId);
        reject(new Error('TIMING_R2_BROKER_RPC_TIMEOUT'));
      }, Math.max(1, Math.ceil(remMs)));
      this.pending.set(reqId, {
        resolve: (val) => {
          if (settled) return;
          settled = true;
          this.clearTimer(timer);
          resolve(val);
        },
        reject: (err) => {
          if (settled) return;
          settled = true;
          this.clearTimer(timer);
          reject(err);
        },
      });
      try {
        this.child.stdin.write(wire + '\n');
      } catch (err) {
        if (!settled) {
          settled = true;
          this.clearTimer(timer);
          this.pending.delete(reqId);
          reject(err);
        }
      }
    });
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
        reply.protocolVersion === 4 &&
        reply.brokerVersion === 3 &&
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
    };
    return this.helloAnchor;
  }

  async setCleanupCutoff({ cleanupDeadlineEpochMs }) {
    ensureR2(this.helloAnchor !== null, 'HELLO_REQUIRED');
    ensureR2(isFiniteNumber(cleanupDeadlineEpochMs), 'CLEANUP_DEADLINE_INVALID');
    if (this.cutoffLocked) {
      return {
        ok: true,
        alreadyLocked: true,
        lockedCleanupDeadlineParentMs: this.lockedCleanupDeadlineParentMs,
        lockedCleanupDeadlineEpochMs: this.lockedCleanupDeadlineEpochMs,
      };
    }
    const nowAt = this.now();
    const cleanupDeadlineParentMs = Math.min(nowAt + 5000, cleanupDeadlineEpochMs - this.timeOrigin);
    const cutoffDeltaFromHelloRecvMs = cleanupDeadlineParentMs - this.helloAnchor.helloRecvParentMs;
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
    return reply;
  }

  async terminateJob(jobId, opts = {}) {
    const cutoffOpts = {
      now: () => this.now(),
      deadlineAt: opts.deadlineAt ?? this.lockedCleanupDeadlineParentMs,
      cleanupDeadlineEpochMs: opts.cleanupDeadlineEpochMs ?? this.lockedCleanupDeadlineEpochMs,
      timeOrigin: this.timeOrigin,
    };
    if (isCleanupCutoffExpiredR2(cutoffOpts)) {
      return { ok: false, jobId, terminated: false, inBudget: false, reason: 'CLEANUP_ALREADY_EXPIRED' };
    }
    const reply = await this.sendRpc({ type: 'terminate', jobId }, opts);
    const expiredAfter = isCleanupCutoffExpiredR2(cutoffOpts);
    const inBudget = Boolean(reply?.ok === true && reply?.inBudget !== false && !expiredAfter);
    if (!inBudget) {
      return {
        ...reply,
        ok: false,
        inBudget: false,
        reason: expiredAfter ? 'STALE_TERMINATE_REPLY' : reply?.reason ?? 'TERMINATE_JOB_FAILED',
      };
    }
    return { ...reply, ok: true, inBudget: true };
  }

  /**
   * Matches exact C# HandleVerify wire format (timing-r2-win32-job-broker-v3.cs:1785-1851):
   * C# emits { ok, jobId, exited, verified, descendantsChecked, rootExited, assignedCount, remainingPids, reason }
   * (plus lateAfterCutoff:true on broker-side expiry) without a redundant inBudget key on success.
   * Derives affirmative inBudget strictly from before/after local cutoff checks AND authoritative
   * broker semantics (ok===true, lateAfterCutoff!==true, inBudget!==false, reason!=='CLEANUP_ALREADY_EXPIRED',
   * matching jobId, assignedCount===0, remainingPids.length===0, exited/verified/rootExited/descendantsChecked===true).
   */
  async verifyJob(jobId, opts = {}) {
    const cutoffOpts = {
      now: () => this.now(),
      deadlineAt: opts.deadlineAt ?? this.lockedCleanupDeadlineParentMs,
      cleanupDeadlineEpochMs: opts.cleanupDeadlineEpochMs ?? this.lockedCleanupDeadlineEpochMs,
      timeOrigin: this.timeOrigin,
    };
    const expiredBefore = isCleanupCutoffExpiredR2(cutoffOpts);
    if (expiredBefore) {
      return {
        ok: false,
        exited: false,
        verified: false,
        rootExited: false,
        descendantsChecked: false,
        assignedCount: null,
        inBudget: false,
        remainingPids: [],
        containerId: jobId,
        verifiedAt: this.now(),
        reason: 'CLEANUP_ALREADY_EXPIRED',
      };
    }

    const reply = await this.sendRpc({ type: 'verify', jobId }, opts);
    const expiredAfter = isCleanupCutoffExpiredR2(cutoffOpts);
    const brokerInBudget = Boolean(
      reply &&
        reply.ok === true &&
        reply.lateAfterCutoff !== true &&
        reply.inBudget !== false &&
        reply.reason !== 'CLEANUP_ALREADY_EXPIRED',
    );
    const inBudget = Boolean(!expiredBefore && !expiredAfter && brokerInBudget);
    const jobMatches = reply?.jobId === jobId;
    const assignedZero = Number.isSafeInteger(reply?.assignedCount) && reply.assignedCount === 0;
    const hasRemainingPidsProp = Boolean(reply && Object.prototype.hasOwnProperty.call(reply, 'remainingPids'));
    const remainingPidsIsArray = Boolean(hasRemainingPidsProp && Array.isArray(reply.remainingPids));
    const rawRemainingPidsType = !hasRemainingPidsProp
      ? 'missing'
      : reply.remainingPids === null
        ? 'null'
        : remainingPidsIsArray
          ? 'array'
          : typeof reply.remainingPids;
    const remainingPids = remainingPidsIsArray ? reply.remainingPids : null;
    const remainingEmpty = remainingPidsIsArray && reply.remainingPids.length === 0;
    const completeExit = Boolean(
      inBudget &&
        jobMatches &&
        assignedZero &&
        remainingPidsIsArray &&
        remainingEmpty &&
        reply?.exited === true &&
        reply?.verified === true &&
        reply?.rootExited === true &&
        reply?.descendantsChecked === true &&
        reply?.reason === null,
    );
    if (completeExit) {
      this.activeJobIds.delete(jobId);
    }
    return {
      ok: completeExit,
      exited: Boolean(reply?.exited === true && assignedZero && remainingPidsIsArray && remainingEmpty),
      verified: completeExit,
      rootExited: Boolean(reply?.rootExited === true),
      descendantsChecked: Boolean(reply?.descendantsChecked === true),
      assignedCount: Number.isSafeInteger(reply?.assignedCount) ? reply.assignedCount : null,
      inBudget,
      remainingPids,
      remainingPidsValid: remainingPidsIsArray,
      rawRemainingPidsType,
      containerId: jobId,
      verifiedAt: this.now(),
      reason: expiredAfter
        ? 'STALE_EXIT_PROOF'
        : !remainingPidsIsArray
          ? 'VERIFY_REMAINING_PIDS_INVALID_SCHEMA'
          : reply?.reason ?? (completeExit ? null : 'VERIFY_CONTRACT_INCOMPLETE'),
    };
  }

  /**
   * 2-phase launch (suspended) -> optional onPreResume -> explicit resume.
   * Returns a fully bound Stage A V3-compliant owned handle (all 4 identity fields +
   * affirmative containment flags + bounded terminateOwnedTree & verifyExited).
   */
  async launchContainedQuery({
    scopeId,
    profile = 'power_status_v2_exact',
    role,
    generation,
    onPreResume = null,
    onChunk = null,
    simulateAssignFailure = false,
    deadlineAt = null,
    cleanupDeadlineEpochMs = null,
  }) {
    ensureR2(this.helloAnchor !== null, 'HELLO_REQUIRED');
    const launchReq = { type: 'launch', scopeId, profile };
    if (simulateAssignFailure) launchReq.simulateAssignFailure = true;

    const launched = await this.sendRpc(launchReq, { deadlineAt, cleanupDeadlineEpochMs, capMs: 5000 });
    if (!launched || launched.ok !== true) {
      const err = new Error(`TIMING_R2_${launched?.reason ?? 'BROKER_LAUNCH_FAILED'}`);
      err.brokerReply = launched;
      throw err;
    }
    ensureR2(
      launched.state === 'suspended' &&
        typeof launched.jobId === 'string' &&
        launched.jobId.length > 0 &&
        Number.isSafeInteger(launched.pid) &&
        launched.pid > 0 &&
        typeof launched.identityToken === 'string' &&
        launched.identityToken.length > 0 &&
        launched.preExecutionBound === true &&
        launched.survivesWorkerTermination === true,
      'BROKER_LAUNCH_CONTRACT_INVALID',
    );

    const jobId = launched.jobId;
    const pid = launched.pid;
    const identityToken = launched.identityToken;
    this.activeJobIds.add(jobId);

    const rollbackSuspended = async (reason) => {
      try {
        await this.terminateJob(jobId, { deadlineAt, cleanupDeadlineEpochMs });
        const proof = await this.verifyJob(jobId, { deadlineAt, cleanupDeadlineEpochMs });
        const verified = isVerifiedExitProofR2(proof, {
          now: () => this.now(),
          deadlineAt: deadlineAt ?? this.lockedCleanupDeadlineParentMs,
          cleanupDeadlineEpochMs: cleanupDeadlineEpochMs ?? this.lockedCleanupDeadlineEpochMs,
          timeOrigin: this.timeOrigin,
        });
        if (verified) this.activeJobIds.delete(jobId);
        const err = new Error(`TIMING_R2_${reason}`);
        err.rolledBack = verified;
        err.verified = verified;
        err.proof = proof;
        throw err;
      } catch (e) {
        if (e.proof !== undefined) throw e;
        const err = new Error(`TIMING_R2_${reason}`);
        err.rolledBack = false;
        err.verified = false;
        throw err;
      }
    };

    if (typeof onPreResume === 'function') {
      try {
        await onPreResume({
          scopeId,
          containerId: jobId,
          pid,
          identityToken,
          role,
          generation,
          state: 'suspended',
        });
      } catch (err) {
        await rollbackSuspended(err?.message?.replace(/^TIMING_R2_/, '') || 'PRE_RESUME_REJECTED');
      }
    }

    if (
      isCleanupCutoffExpiredR2({
        now: () => this.now(),
        deadlineAt: deadlineAt ?? this.lockedCleanupDeadlineParentMs,
        cleanupDeadlineEpochMs: cleanupDeadlineEpochMs ?? this.lockedCleanupDeadlineEpochMs,
        timeOrigin: this.timeOrigin,
      })
    ) {
      await rollbackSuspended('CLEANUP_ALREADY_EXPIRED');
    }

    const resumed = await this.sendRpc({ type: 'resume', jobId }, { deadlineAt, cleanupDeadlineEpochMs, capMs: 5000 });
    if (!resumed || resumed.ok !== true || resumed.state !== 'running') {
      await rollbackSuspended(resumed?.reason ?? 'BROKER_RESUME_FAILED');
    }

    const completionDef = deferred();
    const deliverExit = (ev) => {
      if (typeof onChunk === 'function') {
        if (typeof ev.stdout === 'string' && ev.stdout.length > 0) onChunk('stdout', ev.stdout);
        if (typeof ev.stderr === 'string' && ev.stderr.length > 0) onChunk('stderr', ev.stderr);
      }
      completionDef.resolve({
        exitCode: ev.exitCode,
        outputBytes: ev.outputBytes ?? 0,
        outputBudgetExceeded: ev.outputBudgetExceeded === true,
        protocolFault: ev.protocolFault === true,
      });
    };

    if (this.jobEvents.has(jobId)) {
      const ev = this.jobEvents.get(jobId);
      this.jobEvents.delete(jobId);
      deliverExit(ev);
    } else {
      this.jobWaiters.set(jobId, { resolve: deliverExit });
    }

    return {
      scopeId,
      pid,
      role,
      generation,
      containerId: jobId,
      identityToken,
      treeBounded: true,
      preExecutionBound: true,
      survivesWorkerTermination: true,
      completion: completionDef.promise,
      terminateOwnedTree: (opts = {}) => this.terminateJob(jobId, opts),
      verifyExited: async (opts = {}) => {
        const proof = await this.verifyJob(jobId, opts);
        return { ...proof, pid, containerId: jobId, identityToken };
      },
    };
  }

  async shutdown({ cleanupDeadlineEpochMs = null } = {}) {
    const effEpoch = cleanupDeadlineEpochMs ?? this.lockedCleanupDeadlineEpochMs ?? this.timeOrigin + this.now() + 5000;
    if (!this.cutoffLocked && this.helloAnchor && !this.exited && !this.protocolFault) {
      await this.setCleanupCutoff({ cleanupDeadlineEpochMs: effEpoch }).catch(() => {});
    }
    let reply = null;
    if (this.child && !this.exited && !this.protocolFault) {
      try {
        reply = await this.sendRpc({ type: 'shutdown' }, { cleanupDeadlineEpochMs: effEpoch, capMs: 5000 });
        this.lastShutdownReply = reply;
      } catch {
        this.destroyStdinForEof();
      }
    } else {
      this.destroyStdinForEof();
    }

    if (this.exitPromise && !this.exited) {
      const rem = Math.max(1, this.remainingBudgetMs({ cleanupDeadlineEpochMs: effEpoch, capMs: 5000 }));
      await new Promise((resolve) => {
        let done = false;
        const t = this.setTimer(() => {
          if (done) return;
          done = true;
          this.destroyStdinForEof();
          resolve();
        }, Math.ceil(rem));
        this.exitPromise.then(() => {
          if (done) return;
          done = true;
          this.clearTimer(t);
          resolve();
        });
      });
    }

    const inTime = !isCleanupCutoffExpiredR2({
      now: () => this.now(),
      deadlineAt: this.lockedCleanupDeadlineParentMs,
      cleanupDeadlineEpochMs: effEpoch,
      timeOrigin: this.timeOrigin,
    });
    // Matches exact C# HandleShutdown wire format (timing-r2-win32-job-broker-v3.cs:1924-1929).
    const inBudgetVerified = Boolean(
      reply?.ok === true &&
        reply?.shutdown === true &&
        reply?.expiredBeforeOrDuringShutdown === false &&
        reply?.inBudgetVerified === true &&
        reply?.allVerifiedEmpty === true &&
        reply?.unresolvedCount === 0 &&
        inTime &&
        this.exited &&
        this.exitCode === 0,
    );
    if (inBudgetVerified) {
      this.activeJobIds.clear();
    }
    return {
      exited: this.exited,
      exitCode: this.exitCode,
      inBudgetVerified,
      cleanupComplete: inBudgetVerified && this.activeJobIds.size === 0 && !this.protocolFault,
      unresolvedJobIds: [...this.activeJobIds],
      protocolFault: this.protocolFault,
      reply,
    };
  }
}

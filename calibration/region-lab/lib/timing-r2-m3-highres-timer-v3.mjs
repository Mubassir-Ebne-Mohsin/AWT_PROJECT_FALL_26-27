/**
 * M3 V3 process-scoped high-resolution waitable-timer pipe adapter & one-build-and-freeze compiler helper.
 * - Zero global Windows timer/power mutations (static C# audit + runtime NtQueryTimerResolution check).
 * - Fail-closed: never silently falls back to setTimeout on pacer error, exit, or missing binary.
 * - Injects cleanly into unmodified collectTimingCellV3({ setTimer, clearTimer }).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { ensureR2 as ensure, finiteR2 as finite, hashR2 } from './timing-r2-core.mjs';
import { PINNED_CSC_SHA256 } from './timing-r2-stage-b-runner.mjs';

export const PACER_SOURCE_REL = 'calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.cs';
export const PACER_BINARY_REL = 'calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.exe';
export const PACER_PROVENANCE_FILENAME = 'pacer-v1-build-provenance.json';
export const PACER_COMPILER_DEFAULT = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
export const PACER_BUILD_FLAGS = Object.freeze([
  '/nologo',
  '/target:winexe',
  '/platform:x64',
  '/optimize+',
  '/warnaserror+',
  '/debug-',
]);

const MAX_DELAY_MS = 120000;
const MAX_OFFSET_MS = 300000;
const fileHash = (full) => hashR2(fs.readFileSync(full));

/** Static safety audit of the C# pacer source: forbids global OS timer/power mutation and System.Console. */
export function auditHighResPacerCSharpSafetyV1(sourceText) {
  ensure(typeof sourceText === 'string' && sourceText.length > 0, 'M3_PACER_CS_EMPTY');
  const stripped = sourceText.replace(/\/\/[^\r\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const forbidden = [
    /\btimeBeginPeriod\b/,
    /\btimeEndPeriod\b/,
    /\bNtSetTimerResolution\b/,
    /\bZwSetTimerResolution\b/,
    /\bpowercfg\b/i,
    /\bSetThreadExecutionState\b/,
    /\bProcess\.Start\b/,
    /\bSystem\.Console\b/,
    /\bConsole\./,
  ];
  for (const rx of forbidden) {
    ensure(!rx.test(stripped), 'M3_PACER_CS_FORBIDDEN:' + rx.source);
  }
  const required = [
    /\bCREATE_WAITABLE_TIMER_HIGH_RESOLUTION\b/,
    /\bCreateWaitableTimerExW\b/,
    /\bSetWaitableTimer\b/,
    /\bWaitForMultipleObjects\b/,
    /\bNtQueryTimerResolution\b/,
    /\bGetStdHandle\b/,
    /\bReadFile\b/,
    /\bWriteFile\b/,
  ];
  for (const rx of required) {
    ensure(rx.test(stripped), 'M3_PACER_CS_MISSING:' + rx.source);
  }
  return { safe: true };
}

/** Parses PE headers to prove x64 IMAGE_SUBSYSTEM_WINDOWS_GUI (/target:winexe, zero conhost.exe). */
export function verifyPeWinExeHeaderV3(buffer) {
  ensure(Buffer.isBuffer(buffer) && buffer.length >= 256, 'M3_PACER_PE_TOO_SMALL');
  ensure(buffer[0] === 0x4d && buffer[1] === 0x5a, 'M3_PACER_PE_MZ');
  const peOffset = buffer.readUInt32LE(0x3c);
  ensure(peOffset + 24 + 96 <= buffer.length, 'M3_PACER_PE_OFFSET');
  ensure(
    buffer[peOffset] === 0x50 &&
      buffer[peOffset + 1] === 0x45 &&
      buffer[peOffset + 2] === 0 &&
      buffer[peOffset + 3] === 0,
    'M3_PACER_PE_SIG',
  );
  const machine = buffer.readUInt16LE(peOffset + 4);
  ensure(machine === 0x8664, 'M3_PACER_PE_NOT_X64');
  const optOffset = peOffset + 24;
  const magic = buffer.readUInt16LE(optOffset);
  ensure(magic === 0x020b, 'M3_PACER_PE_NOT_PE32PLUS');
  const subsystem = buffer.readUInt16LE(optOffset + 68);
  ensure(subsystem === 2, 'M3_PACER_PE_NOT_WINEXE_GUI');
  return { machine, magic, subsystem };
}

/** One-build-and-freeze compiler helper for timing-r2-win32-highres-pacer-v1.exe. Refuses overwriting existing binary/provenance. */
export function buildHighResPacerBinaryV3({
  root,
  provenancePath,
  compilerExecutable = PACER_COMPILER_DEFAULT,
  compilerSha256 = PINNED_CSC_SHA256,
  sourceSha256,
  flags = PACER_BUILD_FLAGS,
  runId,
  packageSha256,
  spawnSyncFn = spawnSync,
  checkPeHeader = true,
} = {}) {
  ensure(typeof root === 'string' && root.length > 0, 'M3_PACER_BUILD_ROOT');
  ensure(typeof provenancePath === 'string' && provenancePath.length > 0, 'M3_PACER_BUILD_PROVENANCE_PATH');
  ensure(compilerSha256 === PINNED_CSC_SHA256, 'M3_PACER_COMPILER_PIN');
  ensure(Array.isArray(flags) && hashR2(flags) === hashR2([...PACER_BUILD_FLAGS]), 'M3_PACER_BUILD_FLAGS');
  ensure(!flags.some((f) => String(f).toLowerCase().includes('deterministic')), 'M3_PACER_NO_DETERMINISTIC');

  const sourceFull = path.resolve(root, PACER_SOURCE_REL);
  const binaryFull = path.resolve(root, PACER_BINARY_REL);
  ensure(fs.existsSync(sourceFull), 'M3_PACER_SOURCE_MISSING');
  ensure(!fs.existsSync(binaryFull), 'M3_PACER_BINARY_ALREADY_EXISTS');
  ensure(!fs.existsSync(provenancePath), 'M3_PACER_PROVENANCE_ALREADY_EXISTS');
  ensure(fs.existsSync(compilerExecutable), 'M3_PACER_COMPILER_MISSING');

  const liveCompilerSha = fileHash(compilerExecutable);
  ensure(liveCompilerSha === PINNED_CSC_SHA256, 'M3_PACER_COMPILER_SHA_MISMATCH');

  const sourceText = fs.readFileSync(sourceFull, 'utf8');
  auditHighResPacerCSharpSafetyV1(sourceText);
  const liveSourceSha = fileHash(sourceFull);
  ensure(typeof sourceSha256 === 'string' && liveSourceSha === sourceSha256, 'M3_PACER_SOURCE_SHA_MISMATCH');

  const args = [...flags, `/out:${binaryFull}`, sourceFull];
  const res = spawnSyncFn(compilerExecutable, args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  ensure(!res.error, 'M3_PACER_BUILD_SPAWN_ERROR:' + (res.error?.message ?? ''));
  ensure(res.status === 0, 'M3_PACER_BUILD_EXIT:' + String(res.status));
  ensure((res.stdout ?? '').trim() === '' && (res.stderr ?? '').trim() === '', 'M3_PACER_BUILD_OUTPUT_NONEMPTY');
  ensure(fs.existsSync(binaryFull), 'M3_PACER_BUILD_NO_OUTPUT');

  const binaryBuf = fs.readFileSync(binaryFull);
  const pe = checkPeHeader ? verifyPeWinExeHeaderV3(binaryBuf) : { machine: 0x8664, magic: 0x020b, subsystem: 2 };
  const binarySha256 = hashR2(binaryBuf);

  const provenance = {
    format: 'stressforge-m3-highres-pacer-build-provenance-v1',
    builtAtUtc: new Date().toISOString(),
    runId,
    packageSha256,
    compilerExecutable,
    compilerSha256: liveCompilerSha,
    flags: [...flags],
    sourceFile: PACER_SOURCE_REL,
    sourceSha256: liveSourceSha,
    binaryFile: PACER_BINARY_REL,
    binarySha256,
    binaryBytes: binaryBuf.length,
    peMachine: pe.machine,
    peSubsystem: pe.subsystem,
    exitCode: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    noGlobalTimerMutation: true,
  };
  fs.writeFileSync(provenancePath, JSON.stringify(provenance, null, 2) + '\n', { flag: 'wx' });
  return {
    provenance,
    binaryRel: PACER_BINARY_REL,
    binarySha256,
    provenanceSha256: fileHash(provenancePath),
  };
}

/**
 * Per-cell process-scoped high-resolution pipe timer adapter.
 * Exposes bound setTimer/clearTimer compatible with DeadlineTimers and collectTimingCellV3.
 */
export class HighResPipeTimerV3 {
  constructor({
    binaryPath = null,
    expectedBinarySha256 = null,
    now = () => performance.now(),
    timeOrigin = performance.timeOrigin,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    transportFactory = null,
    onFault = null,
  } = {}) {
    ensure(typeof now === 'function' && finite(timeOrigin), 'M3_PACER_CLOCK_INVALID');
    ensure(typeof setTimer === 'function' && typeof clearTimer === 'function', 'M3_PACER_HOST_TIMERS_INVALID');
    if (transportFactory === null) {
      ensure(typeof binaryPath === 'string' && binaryPath.length > 0, 'M3_PACER_BINARY_PATH_REQUIRED');
      ensure(typeof expectedBinarySha256 === 'string' && /^[a-f0-9]{64}$/.test(expectedBinarySha256), 'M3_PACER_BINARY_SHA_REQUIRED');
    } else {
      ensure(typeof transportFactory === 'function', 'M3_PACER_TRANSPORT_INVALID');
    }
    this.binaryPath = binaryPath;
    this.expectedBinarySha256 = expectedBinarySha256;
    this.now = now;
    this.timeOrigin = timeOrigin;
    this.hostSetTimer = setTimer;
    this.hostClearTimer = clearTimer;
    this.transportFactory = transportFactory;
    this.onFault = typeof onFault === 'function' ? onFault : null;

    this.child = null;
    this.pid = null;
    this.started = false;
    this.closing = false;
    this.closed = false;
    this.exited = false;
    this.exitCode = null;
    this.exitSignal = null;
    this.timedOut = false;
    this.startPromise = null;
    this.closePromise = null;

    this.anchorNodeMs = null;
    this.pingSentAtMs = null;
    this.pingRttMs = null;
    this.beforeCurRes100ns = null;
    this.minRes100ns = null;
    this.maxRes100ns = null;
    this.doneProof = null;

    this.nextId = 0;
    this.callbacks = new Map();
    this.writeQueue = [];
    this.flushScheduled = false;
    this.stdoutRemainder = '';
    this.armedCount = 0;
    this.firedCount = 0;
    this.cancelledCount = 0;
    this.pendingBeforeClose = 0;
    this.faults = [];

    this._readyResolve = null;
    this._readyReject = null;
    this._pongResolve = null;
    this._pongReject = null;
    this._exitWaiters = [];

    this.setTimer = this.setTimer.bind(this);
    this.clearTimer = this.clearTimer.bind(this);
  }

  _recordFault(reason) {
    if (this.faults.length < 64 && !this.faults.includes(reason)) {
      this.faults.push(reason);
    }
    if (this.onFault && !this.closing) {
      try {
        this.onFault(reason);
      } catch {}
    }
  }

  _flushWrites() {
    this.flushScheduled = false;
    if (!this.writeQueue.length || !this.child?.stdin || this.child.stdin.destroyed || this.child.stdin.writableEnded) {
      this.writeQueue.length = 0;
      return;
    }
    const payload = this.writeQueue.join('');
    this.writeQueue.length = 0;
    try {
      this.child.stdin.write(payload);
    } catch (error) {
      this._recordFault('PACER_STDIN_WRITE_ERROR:' + (error?.message ?? ''));
    }
  }

  _enqueueLine(line) {
    this.writeQueue.push(line);
    if (!this.flushScheduled) {
      this.flushScheduled = true;
      queueMicrotask(() => this._flushWrites());
    }
  }

  _handleStdoutChunk(chunk) {
    const text = this.stdoutRemainder + (typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    const parts = text.split('\n');
    this.stdoutRemainder = parts.pop() ?? '';
    for (const rawLine of parts) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (!line) continue;
      this._handleLine(line);
    }
  }

  _handleLine(line) {
    if (line.startsWith('F,')) {
      const id = Number(line.slice(2));
      if (!Number.isSafeInteger(id) || id <= 0) {
        this._recordFault('PACER_BAD_FIRE_ID');
        return;
      }
      const fn = this.callbacks.get(id);
      if (!fn) {
        // Timer may have been cancelled locally just as the helper fired it.
        return;
      }
      this.callbacks.delete(id);
      this.firedCount++;
      try {
        fn();
      } catch (error) {
        this._recordFault('PACER_CALLBACK_THROW:' + (error?.message ?? ''));
      }
      return;
    }
    if (line === 'P') {
      const t1 = this.now();
      if (this.pingSentAtMs !== null) {
        this.pingRttMs = Math.max(0, t1 - this.pingSentAtMs);
        this.anchorNodeMs = (this.pingSentAtMs + t1) / 2;
      } else {
        this.anchorNodeMs = t1;
      }
      if (this._pongResolve) {
        const res = this._pongResolve;
        this._pongResolve = null;
        this._pongReject = null;
        res();
      }
      return;
    }
    if (line.startsWith('READY,')) {
      const parts = line.split(',');
      if (parts.length !== 4) {
        this._recordFault('PACER_BAD_READY');
        if (this._readyReject) {
          const rej = this._readyReject;
          this._readyResolve = null;
          this._readyReject = null;
          rej(new Error('M3_PACER_BAD_READY'));
        }
        return;
      }
      const cur = Number(parts[1]);
      const minR = Number(parts[2]);
      const maxR = Number(parts[3]);
      if (!Number.isSafeInteger(cur) || cur <= 0 || !Number.isSafeInteger(minR) || !Number.isSafeInteger(maxR)) {
        this._recordFault('PACER_BAD_READY_VALUES');
        if (this._readyReject) {
          const rej = this._readyReject;
          this._readyResolve = null;
          this._readyReject = null;
          rej(new Error('M3_PACER_BAD_READY_VALUES'));
        }
        return;
      }
      this.beforeCurRes100ns = cur;
      this.minRes100ns = minR;
      this.maxRes100ns = maxR;
      this.anchorNodeMs = this.now();
      if (this._readyResolve) {
        const res = this._readyResolve;
        this._readyResolve = null;
        this._readyReject = null;
        res();
      }
      return;
    }
    if (line.startsWith('DONE,')) {
      const parts = line.split(',');
      if (parts.length !== 7) {
        this._recordFault('PACER_BAD_DONE');
        return;
      }
      const before = Number(parts[1]);
      const after = Number(parts[2]);
      const unchangedFlag = Number(parts[3]);
      const helperFired = Number(parts[4]);
      const helperCancelled = Number(parts[5]);
      const helperActive = Number(parts[6]);
      if (
        !Number.isSafeInteger(before) ||
        !Number.isSafeInteger(after) ||
        (unchangedFlag !== 0 && unchangedFlag !== 1) ||
        !Number.isSafeInteger(helperFired) ||
        !Number.isSafeInteger(helperCancelled) ||
        !Number.isSafeInteger(helperActive)
      ) {
        this._recordFault('PACER_BAD_DONE_VALUES');
        return;
      }
      const unchanged = unchangedFlag === 1 && before === after && before === this.beforeCurRes100ns;
      if (!unchanged) {
        this._recordFault('PACER_GLOBAL_TIMER_RES_CHANGED');
      }
      this.doneProof = {
        beforeCurRes100ns: before,
        afterCurRes100ns: after,
        globalTimerResUnchanged: unchanged,
        helperFiredCount: helperFired,
        helperCancelledCount: helperCancelled,
        helperActiveRemaining: helperActive,
      };
      return;
    }
    this._recordFault('PACER_UNEXPECTED_STDOUT:' + line.slice(0, 48));
  }

  async start({ timeoutMs = 5000 } = {}) {
    if (!this.startPromise) {
      this.startPromise = (async () => {
        ensure(!this.closing && !this.closed, 'M3_PACER_START_AFTER_CLOSE');
        if (this.transportFactory === null) {
          ensure(fs.existsSync(this.binaryPath), 'M3_PACER_BINARY_MISSING');
          const actualSha = fileHash(this.binaryPath);
          ensure(actualSha === this.expectedBinarySha256, 'M3_PACER_BINARY_SHA_MISMATCH');
          this.child = spawn(this.binaryPath, ['--pacer-v1'], {
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
            shell: false,
          });
        } else {
          this.child = this.transportFactory({ args: ['--pacer-v1'] });
        }
        ensure(this.child && this.child.stdin && this.child.stdout && this.child.stderr, 'M3_PACER_CHILD_PIPES');
        this.pid = Number.isSafeInteger(this.child.pid) ? this.child.pid : null;

        const onPipeError = (pipeName) => (error) => {
          const code = error?.code ?? error?.message ?? 'UNKNOWN';
          // During intentional teardown after exit, ignore benign EPIPE; otherwise record fault and fail handshakes.
          if (!(this.closing && this.exited && (code === 'EPIPE' || code === 'EOF'))) {
            this._recordFault(`PACER_${pipeName}_ERROR:${String(code).slice(0, 64)}`);
          }
          if (this._readyReject) {
            const rej = this._readyReject;
            this._readyResolve = null;
            this._readyReject = null;
            rej(error);
          }
          if (this._pongReject) {
            const rej = this._pongReject;
            this._pongResolve = null;
            this._pongReject = null;
            rej(error);
          }
        };
        this.child.stdin.on('error', onPipeError('STDIN'));
        this.child.stdout.on('error', onPipeError('STDOUT'));
        this.child.stderr.on('error', onPipeError('STDERR'));

        this.child.stdout.on('data', (chunk) => this._handleStdoutChunk(chunk));
        this.child.stderr.on('data', (chunk) => {
          const msg = Buffer.from(chunk).toString('utf8').trim();
          if (msg) this._recordFault('PACER_STDERR:' + msg.slice(0, 80));
        });
        this.child.on('error', (error) => {
          this._recordFault('PACER_CHILD_ERROR:' + (error?.message ?? ''));
          if (this._readyReject) {
            const rej = this._readyReject;
            this._readyResolve = null;
            this._readyReject = null;
            rej(error);
          }
          if (this._pongReject) {
            const rej = this._pongReject;
            this._pongResolve = null;
            this._pongReject = null;
            rej(error);
          }
        });
        this.child.on('close', (code, signal) => {
          this.exited = true;
          this.exitCode = code;
          this.exitSignal = signal ?? null;
          if (!this.closing) {
            this._recordFault('PACER_UNEXPECTED_EXIT:' + String(code));
          }
          if (this._readyReject) {
            const rej = this._readyReject;
            this._readyResolve = null;
            this._readyReject = null;
            rej(new Error('M3_PACER_EXITED_BEFORE_READY:' + String(code)));
          }
          if (this._pongReject) {
            const rej = this._pongReject;
            this._pongResolve = null;
            this._pongReject = null;
            rej(new Error('M3_PACER_EXITED_BEFORE_PONG:' + String(code)));
          }
          for (const resolve of this._exitWaiters.splice(0)) resolve();
        });

        try {
          let readyTimer = null;
          try {
            await new Promise((resolve, reject) => {
              this._readyResolve = resolve;
              this._readyReject = reject;
              readyTimer = this.hostSetTimer(() => {
                this._readyResolve = null;
                this._readyReject = null;
                reject(new Error('M3_PACER_READY_TIMEOUT'));
              }, timeoutMs);
            });
          } finally {
            if (readyTimer !== null) this.hostClearTimer(readyTimer);
          }

          // Midpoint PING/PONG clock synchronization (eliminates cold-start pipe anchor skew).
          let pongTimer = null;
          try {
            await new Promise((resolve, reject) => {
              this._pongResolve = resolve;
              this._pongReject = reject;
              pongTimer = this.hostSetTimer(() => {
                this._pongResolve = null;
                this._pongReject = null;
                reject(new Error('M3_PACER_PONG_TIMEOUT'));
              }, timeoutMs);
              this.pingSentAtMs = this.now();
              this.child.stdin.write('P\n');
            });
          } finally {
            if (pongTimer !== null) this.hostClearTimer(pongTimer);
          }
        } catch (err) {
          this.closing = true;
          try {
            this.child.stdin?.end();
          } catch {}
          if (!this.exited) {
            try {
              this.child.kill();
            } catch {}
          }
          throw err;
        }

        this.started = true;
        return {
          pid: this.pid,
          beforeCurRes100ns: this.beforeCurRes100ns,
          pingRttMs: this.pingRttMs,
        };
      })();
    }
    return this.startPromise;
  }

  setTimer(fn, delayMs) {
    ensure(typeof fn === 'function', 'M3_PACER_CALLBACK_REQUIRED');
    if (!this.started || this.closing || this.closed || this.exited || this.faults.length > 0) {
      this._recordFault('PACER_SET_TIMER_WHEN_UNAVAILABLE');
      throw new Error('M3_PACER_UNAVAILABLE');
    }
    const clampedDelay = finite(delayMs) ? Math.min(MAX_DELAY_MS, Math.max(0, delayMs)) : 0;
    const elapsedSinceAnchor = Math.max(0, this.now() - this.anchorNodeMs);
    const targetOffsetMs = Math.min(MAX_OFFSET_MS, elapsedSinceAnchor + clampedDelay);
    const id = ++this.nextId;
    this.callbacks.set(id, fn);
    this.armedCount++;
    this._enqueueLine(`D,${id},${targetOffsetMs.toFixed(3)}\n`);
    return { __highResTimerId: id };
  }

  clearTimer(handle) {
    const id = handle?.__highResTimerId;
    if (!Number.isSafeInteger(id) || id <= 0) return;
    if (!this.callbacks.delete(id)) return;
    this.cancelledCount++;
    if (this.started && !this.exited) {
      this._enqueueLine(`C,${id}\n`);
    }
  }

  async close({ cleanupDeadlineEpochMs = this.timeOrigin + this.now() + 5000 } = {}) {
    if (!this.closePromise) {
      this.closePromise = (async () => {
        const cutoff = finite(cleanupDeadlineEpochMs) ? cleanupDeadlineEpochMs : this.timeOrigin + this.now() + 5000;
        this.closing = true;
        this.pendingBeforeClose = this.callbacks.size;
        for (const id of [...this.callbacks.keys()]) {
          this.callbacks.delete(id);
          this.cancelledCount++;
          if (this.started && !this.exited) {
            this.writeQueue.push(`C,${id}\n`);
          }
        }
        if (this.child && !this.exited) {
          this.writeQueue.push('Q\n');
          this._flushWrites();
          try {
            this.child.stdin?.end();
          } catch {}
          const remainingMs = Math.max(0, cutoff - (this.timeOrigin + this.now()));
          let closeTimer = null;
          const exitPromise = new Promise((resolve) => {
            if (this.exited) {
              resolve(true);
              return;
            }
            this._exitWaiters.push(() => resolve(true));
          });
          const timeoutPromise = new Promise((resolve) => {
            closeTimer = this.hostSetTimer(() => resolve(false), remainingMs);
          });
          const exitedInTime = await Promise.race([exitPromise, timeoutPromise]);
          if (closeTimer !== null) this.hostClearTimer(closeTimer);
          if (!exitedInTime && !this.exited) {
            this.timedOut = true;
            this._recordFault('PACER_CLOSE_TIMEOUT');
            try {
              this.child.kill();
            } catch {}
            // Brief grace wait so exit state settles if kill succeeds immediately.
            let graceTimer = null;
            try {
              await Promise.race([
                exitPromise,
                new Promise((resolve) => {
                  graceTimer = this.hostSetTimer(resolve, 50);
                  graceTimer?.unref?.();
                }),
              ]);
            } finally {
              if (graceTimer !== null) this.hostClearTimer(graceTimer);
            }
          }
        }
        this.closed = true;
        const globalUnchanged = Boolean(
          this.doneProof?.globalTimerResUnchanged === true &&
            this.beforeCurRes100ns !== null &&
            this.doneProof.afterCurRes100ns === this.beforeCurRes100ns,
        );
        const nowEpoch = this.timeOrigin + this.now();
        const cleanupComplete = Boolean(
          this.started &&
            this.exited &&
            this.exitCode === 0 &&
            this.exitSignal === null &&
            !this.timedOut &&
            this.callbacks.size === 0 &&
            this.faults.length === 0 &&
            globalUnchanged &&
            this.doneProof !== null &&
            nowEpoch < cutoff,
        );
        return {
          mode: 'high-res-waitable-timer-pipe-v1',
          binarySha256: this.expectedBinarySha256,
          pid: this.pid,
          started: this.started,
          closed: this.closed,
          exited: this.exited,
          exitCode: this.exitCode,
          signal: this.exitSignal,
          timedOut: this.timedOut,
          cutoffEpoch: cutoff,
          pingRttMs: this.pingRttMs !== null ? Math.round(this.pingRttMs * 1000) / 1000 : null,
          beforeCurRes100ns: this.beforeCurRes100ns,
          afterCurRes100ns: this.doneProof?.afterCurRes100ns ?? null,
          minRes100ns: this.minRes100ns,
          maxRes100ns: this.maxRes100ns,
          globalTimerResUnchanged: globalUnchanged,
          armedCount: this.armedCount,
          firedCount: this.firedCount,
          cancelledCount: this.cancelledCount,
          pendingBeforeClose: this.pendingBeforeClose,
          pendingCount: this.callbacks.size,
          helperFiredCount: this.doneProof?.helperFiredCount ?? null,
          helperCancelledCount: this.doneProof?.helperCancelledCount ?? null,
          helperActiveRemaining: this.doneProof?.helperActiveRemaining ?? null,
          faults: [...this.faults],
          cleanupComplete,
        };
      })();
    }
    return this.closePromise;
  }
}

// Real child_process NDJSON transport over compiled V6WatchdogBroker.exe
// plus real monotonic clock (performance.now) and real setTimeout scheduler.
import { execFileSync, spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import readline from 'node:readline';
import {
  encodeBrokerCommand,
  parseBrokerEventLine,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/windows-v6-broker-port.mjs';
import { assertWindowsBackslashPath } from './lib-host-gate.mjs';
import { isProcessAlive, waitForPidExitSync } from './live-pin-sync-transport.mjs';

export function createRealMonotonicClock(slotDurationMs = 300000) {
  const origin = performance.now();
  const baseEpochMs = Date.now();
  const end = origin + slotDurationMs;
  return {
    nowMs: () => performance.now(),
    end,
    isoNow: () => new Date(baseEpochMs + Math.round(performance.now() - origin)).toISOString(),
  };
}

export function createRealScheduler(clock) {
  return {
    syntheticOnly: true, // Required only by legacy observeOwnedRole; observeWindowsBrokerRole ignores it.
    at(deadline, cb) {
      const delay = Math.max(0, Math.ceil(deadline - clock.nowMs()));
      const handle = setTimeout(cb, delay);
      return () => clearTimeout(handle);
    },
  };
}

export function createLiveBrokerTransport({
  brokerExePath,
  v6DllPath,
  nodeExePath,
  powerHelperPath,
}) {
  assertWindowsBackslashPath(brokerExePath, 'brokerExePath');
  assertWindowsBackslashPath(v6DllPath, 'v6DllPath');
  assertWindowsBackslashPath(nodeExePath, 'nodeExePath');
  assertWindowsBackslashPath(powerHelperPath, 'powerHelperPath');

  const proc = spawn(brokerExePath, [v6DllPath, nodeExePath, powerHelperPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let exited = false;
  let exitCode = null;
  let exitSignal = null;
  let stderrText = '';
  let eventHandler = null;
  const bufferedEvents = [];
  const rawEvents = [];
  const pendingWaiters = [];

  const exitPromise = new Promise(resolve => {
    proc.on('exit', (code, signal) => {
      exited = true;
      exitCode = code;
      exitSignal = signal;
      while (pendingWaiters.length > 0) {
        const w = pendingWaiters.shift();
        w.reject(new Error(`BROKER_EXITED:code=${code}:signal=${signal ?? 'none'}`));
      }
      resolve({ code, signal });
    });
  });

  proc.on('error', err => {
    exited = true;
    while (pendingWaiters.length > 0) {
      const w = pendingWaiters.shift();
      w.reject(err);
    }
  });

  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', chunk => {
    if (stderrText.length < 16384) stderrText += chunk;
  });

  proc.stdin.on('error', () => {
    // Surfaced via pendingWaiters rejection on exit.
  });

  const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
  rl.on('line', line => {
    if (!line || !line.trim()) return;
    let obj;
    try {
      obj = parseBrokerEventLine(line);
    } catch (err) {
      const bad = { event: 'broker_error', token: '', code: `PARSE_ERROR:${String(err?.message ?? err)}`, rawLine: line.slice(0, 256) };
      rawEvents.push(bad);
      if (eventHandler) eventHandler(bad);
      return;
    }
    rawEvents.push(obj);

    const matchIdx = pendingWaiters.findIndex(
      w => (obj.event === w.expectedEvent && obj.token === w.token) ||
           (obj.event === 'broker_error' && obj.token === w.token)
    );
    if (matchIdx >= 0) {
      const w = pendingWaiters.splice(matchIdx, 1)[0];
      if (obj.event === 'broker_error') {
        w.reject(new Error(`BROKER_ERROR:${obj.code ?? 'UNKNOWN'}`));
      } else {
        w.resolve(obj);
      }
      return;
    }

    if (eventHandler) {
      eventHandler(obj);
    } else {
      bufferedEvents.push(obj);
    }
  });

  function send(payload) {
    const wire = encodeBrokerCommand(payload);
    proc.stdin.write(wire, 'utf8');
  }

  function sendAndAwait(payload, expectedEvent, timeoutMs = 15000) {
    if (exited) {
      return Promise.reject(new Error(`BROKER_EXITED:code=${exitCode}`));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = pendingWaiters.indexOf(entry);
        if (idx >= 0) pendingWaiters.splice(idx, 1);
        reject(new Error(`BROKER_CMD_TIMEOUT:${payload.cmd}`));
      }, timeoutMs);
      const entry = {
        token: payload.token,
        expectedEvent,
        resolve: val => { clearTimeout(timer); resolve(val); },
        reject: err => { clearTimeout(timer); reject(err); },
      };
      pendingWaiters.push(entry);
      try {
        send(payload);
      } catch (err) {
        clearTimeout(timer);
        const idx = pendingWaiters.indexOf(entry);
        if (idx >= 0) pendingWaiters.splice(idx, 1);
        reject(err);
      }
    });
  }

  function isBrokerAlive() {
    if (exited || !proc.pid) return false;
    const alive = isProcessAlive(proc.pid);
    if (!alive) exited = true;
    return alive;
  }

  function killBroker() {
    if (!isBrokerAlive()) return false;
    try {
      proc.kill('SIGKILL');
    } catch { /* fallback below */ }
    if (waitForPidExitSync(proc.pid, 2000)) {
      exited = true;
      return true;
    }
    try {
      execFileSync('taskkill.exe', ['/F', '/PID', String(proc.pid)], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 3000,
      });
    } catch { /* recheck below */ }
    if (waitForPidExitSync(proc.pid, 2000)) {
      exited = true;
      return true;
    }
    return false;
  }

  return {
    pid: proc.pid,
    send,
    verifyBindings: ({ token }) => sendAndAwait({ cmd: 'verify_bindings', token }, 'verify_bindings_result', 15000),
    openSuspended: ({ token, request }) => {
      const spec = request?.launchSpec;
      if (!spec) throw new Error('LAUNCH_SPEC_REQUIRED');
      return sendAndAwait(
        {
          cmd: 'open_suspended',
          token,
          cwd: spec.cwd,
          ownedDirectory: spec.ownedDirectory,
          stdoutPath: spec.stdoutPath,
          stderrPath: spec.stderrPath,
          args: [...spec.args],
          env: [...spec.env],
        },
        'suspended_ready',
        15000
      );
    },
    resume: (token, recv) => {
      eventHandler = recv;
      while (bufferedEvents.length > 0) {
        const ev = bufferedEvents.shift();
        setImmediate(() => { if (eventHandler) eventHandler(ev); });
      }
      return sendAndAwait({ cmd: 'resume', token }, 'resume_ack', 15000);
    },
    terminateTree: token => sendAndAwait({ cmd: 'terminate_tree', token }, 'terminate_ack', 15000),
    snapshot: token => sendAndAwait({ cmd: 'snapshot', token }, 'snapshot_result', 15000),
    release: token => sendAndAwait({ cmd: 'release', token }, 'release_ack', 15000),
    shutdown: token => sendAndAwait({ cmd: 'shutdown', token }, 'shutdown_ack', 10000),
    isBrokerAlive,
    killBroker,
    waitForExit: () => exitPromise,
    getExitInfo: () => ({ exited, exitCode, exitSignal, stderrText }),
    getRawEvents: () => [...rawEvents],
  };
}

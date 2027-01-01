// Design R10 CONTRACT-2 synchronous Atomics.wait/worker_threads transport (Attempt #2)
// wrapping compiled Win32CollectionPinHelper.exe for frozen R1.3.5 createWindowsPinBridge().
// Adds getLastReply() (raw helper reply inspection for P-Q5) and non-blocking waitForPidExitAsync().
import { Worker } from 'node:worker_threads';
import { execFileSync } from 'node:child_process';
import { assertWindowsBackslashPath } from './stage4-qualification-pins.mjs';

const WORKER_URL = new URL('./pin-sync-worker.mjs', import.meta.url);

const STATE_IDX = 0;
const REQ_LEN_IDX = 1;
const REPLY_LEN_IDX = 2;
const HELPER_PID_IDX = 3;
const EXIT_COUNT_IDX = 4;
const LAST_EXIT_CODE_IDX = 5;

const STATE_IDLE = 0;
const STATE_REQUEST = 1;
const STATE_REPLY_OK = 2;
const STATE_REPLY_ERR = 3;
const STATE_SHUTDOWN = 4;

const HEADER_BYTES = 32;
const DATA_BYTES = 65536;

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function waitForPidExitSync(pid, maxWaitMs = 3000) {
  const dummy = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    Atomics.wait(dummy, 0, 0, 25);
  }
  return !isProcessAlive(pid);
}

export async function waitForPidExitAsync(pid, maxWaitMs = 5000) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await new Promise(r => setTimeout(r, 25));
  }
  return !isProcessAlive(pid);
}

export function createLivePinSyncTransport({ helperExePath }) {
  assertWindowsBackslashPath(helperExePath, 'helperExePath');

  const sab = new SharedArrayBuffer(HEADER_BYTES + DATA_BYTES);
  const ctrl = new Int32Array(sab, 0, 8);
  const data = new Uint8Array(sab, HEADER_BYTES);
  const sleepArr = new Int32Array(new SharedArrayBuffer(4));
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: false });

  let worker = new Worker(WORKER_URL, { workerData: { sab, helperExePath } });
  let disposed = false;
  let lastSeenPid = 0;
  let forceKilledFlag = false;
  let workerError = null;
  let lastReply = null;

  worker.on('error', err => {
    workerError = err;
    Atomics.store(ctrl, STATE_IDX, STATE_REPLY_ERR);
    Atomics.notify(ctrl, STATE_IDX, 1);
  });

  worker.on('exit', code => {
    if (!disposed) {
      workerError = new Error(`WORKER_EXITED_UNEXPECTEDLY:${code}`);
      Atomics.store(ctrl, STATE_IDX, STATE_REPLY_ERR);
      Atomics.notify(ctrl, STATE_IDX, 1);
    }
  });

  function sendSync(msg, timeoutMs = 5000) {
    if (disposed) throw new Error('PIN_HELPER_UNAVAILABLE:TRANSPORT_DISPOSED');
    if (workerError) throw new Error(`PIN_HELPER_UNAVAILABLE:WORKER_ERROR:${String(workerError?.message ?? workerError)}`);
    if (forceKilledFlag && msg?.cmd !== 'acquire') {
      throw new Error('PIN_HELPER_UNAVAILABLE:HELPER_DEAD');
    }
    if (msg?.cmd === 'acquire') {
      forceKilledFlag = false;
    }

    const reqBytes = encoder.encode(JSON.stringify(msg));
    if (reqBytes.length > DATA_BYTES) {
      throw new Error('PIN_HELPER_UNAVAILABLE:REQUEST_TOO_LARGE');
    }
    Atomics.store(ctrl, STATE_IDX, STATE_IDLE);
    data.set(reqBytes, 0);
    Atomics.store(ctrl, REQ_LEN_IDX, reqBytes.length);
    Atomics.store(ctrl, STATE_IDX, STATE_REQUEST);
    Atomics.notify(ctrl, STATE_IDX, 1);

    const waitRes = Atomics.wait(ctrl, STATE_IDX, STATE_REQUEST, timeoutMs);
    const livePid = Atomics.load(ctrl, HELPER_PID_IDX);
    if (livePid > 0) lastSeenPid = livePid;

    if (waitRes === 'timed-out') {
      Atomics.store(ctrl, STATE_IDX, STATE_IDLE);
      lastReply = { timedOut: true };
      return lastReply;
    }

    const state = Atomics.load(ctrl, STATE_IDX);
    const replyLen = Atomics.load(ctrl, REPLY_LEN_IDX);
    const replyText = decoder.decode(data.subarray(0, replyLen));
    Atomics.store(ctrl, STATE_IDX, STATE_IDLE);

    if (state === STATE_REPLY_ERR) {
      lastReply = null;
      throw new Error(replyText || 'HELPER_DEAD');
    }
    if (state !== STATE_REPLY_OK) {
      lastReply = null;
      throw new Error('PIN_HELPER_UNAVAILABLE:BAD_BRIDGE_STATE');
    }
    const parsed = JSON.parse(replyText);
    lastReply = parsed;
    return parsed;
  }

  function forceKill() {
    forceKilledFlag = true;
    const pid = Atomics.load(ctrl, HELPER_PID_IDX) || lastSeenPid;
    if (pid > 0 && isProcessAlive(pid)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        try {
          execFileSync('taskkill.exe', ['/F', '/PID', String(pid)], {
            stdio: 'ignore',
            windowsHide: true,
            timeout: 3000,
          });
        } catch { /* ignore */ }
      }
      waitForPidExitSync(pid, 3000);
    }
    const deadline = Date.now() + 500;
    while (Date.now() < deadline && Atomics.load(ctrl, HELPER_PID_IDX) !== 0) {
      Atomics.wait(sleepArr, 0, 0, 15);
    }
    return pid > 0 ? !isProcessAlive(pid) : true;
  }

  function getHelperPid() {
    return Atomics.load(ctrl, HELPER_PID_IDX) || lastSeenPid;
  }

  function getLastReply() {
    return lastReply;
  }

  function waitForHelperExitSync(maxWaitMs = 3000) {
    const pid = getHelperPid();
    if (!pid) return { exited: true, exitCode: Atomics.load(ctrl, LAST_EXIT_CODE_IDX), exitCount: Atomics.load(ctrl, EXIT_COUNT_IDX) };
    const exited = waitForPidExitSync(pid, maxWaitMs);
    const settleDeadline = Date.now() + 500;
    while (Date.now() < settleDeadline && Atomics.load(ctrl, HELPER_PID_IDX) !== 0) {
      Atomics.wait(sleepArr, 0, 0, 15);
    }
    return {
      exited,
      pid,
      exitCode: Atomics.load(ctrl, LAST_EXIT_CODE_IDX),
      exitCount: Atomics.load(ctrl, EXIT_COUNT_IDX),
    };
  }

  async function waitForHelperExitAsync(maxWaitMs = 3000) {
    const pid = getHelperPid();
    if (!pid) return { exited: true, exitCode: Atomics.load(ctrl, LAST_EXIT_CODE_IDX), exitCount: Atomics.load(ctrl, EXIT_COUNT_IDX) };
    const exited = await waitForPidExitAsync(pid, maxWaitMs);
    const settleDeadline = Date.now() + 500;
    while (Date.now() < settleDeadline && Atomics.load(ctrl, HELPER_PID_IDX) !== 0) {
      await new Promise(r => setTimeout(r, 15));
    }
    return {
      exited,
      pid,
      exitCode: Atomics.load(ctrl, LAST_EXIT_CODE_IDX),
      exitCount: Atomics.load(ctrl, EXIT_COUNT_IDX),
    };
  }

  async function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      Atomics.store(ctrl, STATE_IDX, STATE_SHUTDOWN);
      Atomics.notify(ctrl, STATE_IDX, 1);
    } catch { /* ignore */ }
    const pid = Atomics.load(ctrl, HELPER_PID_IDX);
    if (pid > 0 && isProcessAlive(pid)) {
      try { process.kill(pid, 'SIGKILL'); } catch { /* ignore */ }
      await waitForPidExitAsync(pid, 2000);
    }
    try { await worker.terminate(); } catch { /* ignore */ }
  }

  return {
    sendSync,
    forceKill,
    getHelperPid,
    getLastReply,
    waitForHelperExitSync,
    waitForHelperExitAsync,
    dispose,
  };
}

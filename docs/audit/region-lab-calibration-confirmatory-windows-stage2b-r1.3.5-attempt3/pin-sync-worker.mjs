// Persistent worker_threads side of the Design R10 CONTRACT-2 Atomics.wait synchronous pin bridge.
// Uses non-blocking Atomics.waitAsync so child 'close' events fire immediately without stalling.
import { spawn } from 'node:child_process';
import { workerData } from 'node:worker_threads';

const { sab, helperExePath } = workerData;
const ctrl = new Int32Array(sab, 0, 8);
const data = new Uint8Array(sab, 32);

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

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

let child = null;
let stdoutBuf = '';
let pendingLineResolve = null;
let pendingLineReject = null;

function setReply(state, text) {
  const bytes = encoder.encode(text);
  const len = Math.min(bytes.length, data.length);
  data.set(bytes.subarray(0, len), 0);
  Atomics.store(ctrl, REPLY_LEN_IDX, len);
  Atomics.store(ctrl, STATE_IDX, state);
  Atomics.notify(ctrl, STATE_IDX, 1);
}

function failPending(errMsg) {
  const rej = pendingLineReject;
  pendingLineResolve = null;
  pendingLineReject = null;
  if (rej) rej(new Error(errMsg));
}

function spawnHelper() {
  stdoutBuf = '';
  const proc = spawn(helperExePath, [], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child = proc;
  Atomics.store(ctrl, HELPER_PID_IDX, proc.pid ?? 0);

  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', chunk => {
    stdoutBuf += chunk;
    const nl = stdoutBuf.indexOf('\n');
    if (nl >= 0) {
      const line = stdoutBuf.slice(0, nl).replace(/\r$/, '');
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (pendingLineResolve) {
        const res = pendingLineResolve;
        pendingLineResolve = null;
        pendingLineReject = null;
        res(line);
      }
    }
  });

  proc.stderr.on('data', () => {
    // Drain stderr so child never blocks on a full pipe.
  });

  proc.stdin.on('error', () => {
    // Handled by close/exit below.
  });

  proc.on('error', err => {
    if (child === proc) {
      child = null;
      Atomics.store(ctrl, HELPER_PID_IDX, 0);
    }
    failPending(`HELPER_SPAWN_ERROR:${String(err?.message ?? err)}`);
  });

  proc.on('close', (code, signal) => {
    if (child === proc) {
      child = null;
      Atomics.store(ctrl, HELPER_PID_IDX, 0);
    }
    Atomics.store(ctrl, LAST_EXIT_CODE_IDX, typeof code === 'number' ? code : -1);
    Atomics.add(ctrl, EXIT_COUNT_IDX, 1);
    failPending(`HELPER_DEAD:code=${code}:signal=${signal ?? 'none'}`);
  });
}

function sendLineAndWait(jsonText) {
  return new Promise((resolve, reject) => {
    if (!child || child.exitCode !== null || child.killed) {
      reject(new Error('HELPER_DEAD:NO_ACTIVE_PROCESS'));
      return;
    }
    pendingLineResolve = resolve;
    pendingLineReject = reject;
    try {
      child.stdin.write(`${jsonText}\n`, 'utf8', err => {
        if (err) failPending(`HELPER_STDIN_ERROR:${String(err?.message ?? err)}`);
      });
    } catch (err) {
      failPending(`HELPER_STDIN_THROW:${String(err?.message ?? err)}`);
    }
  });
}

// Keep Worker libuv event loop alive while awaiting Atomics.waitAsync before any child is spawned.
const keepAlive = setInterval(() => {}, 60000);

async function loop() {
  while (true) {
    let state = Atomics.load(ctrl, STATE_IDX);
    if (state === STATE_IDLE) {
      const wait = Atomics.waitAsync(ctrl, STATE_IDX, STATE_IDLE);
      if (wait.async) {
        await wait.value;
      }
      state = Atomics.load(ctrl, STATE_IDX);
    }
    if (state === STATE_SHUTDOWN) {
      clearInterval(keepAlive);
      if (child && child.exitCode === null) {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }
      Atomics.store(ctrl, STATE_IDX, STATE_IDLE);
      Atomics.notify(ctrl, STATE_IDX, 1);
      return;
    }
    if (state !== STATE_REQUEST) {
      continue;
    }
    const reqLen = Atomics.load(ctrl, REQ_LEN_IDX);
    const reqText = decoder.decode(data.subarray(0, reqLen));
    let parsed = null;
    try {
      parsed = JSON.parse(reqText);
    } catch {
      setReply(STATE_REPLY_ERR, 'WORKER_BAD_REQUEST_JSON');
      continue;
    }
    try {
      if (parsed.cmd === 'acquire' && (!child || child.exitCode !== null || child.killed)) {
        spawnHelper();
      }
      const replyLine = await sendLineAndWait(reqText);
      setReply(STATE_REPLY_OK, replyLine);
    } catch (err) {
      setReply(STATE_REPLY_ERR, String(err?.message ?? err));
    }
  }
}

loop().catch(() => {
  clearInterval(keepAlive);
  if (child && child.exitCode === null) {
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
  }
  process.exit(1);
});

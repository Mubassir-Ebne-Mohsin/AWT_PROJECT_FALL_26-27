/** Additive V21 process spawner bridge reusing V8 wire frames & V20 streaming SHA-256 verification. */
import {spawn as nodeSpawn} from 'node:child_process';
import {createFrameDecoder, parseStrictJson} from '../stage9-qualification/managed-wire-frame-v8.mjs';
import {assertPrivateProfileV8} from '../stage9-qualification/windows-private-profile-v8.mjs';
import {assertAcceptancePermitV21, claimAcceptanceCellV21, verifyPinnedFileV20, hashV21} from './authority.mjs';
import {acceptanceLimitsV21} from './contract.mjs';

const privateSpawners = new WeakMap();
const allowedMethods = new Set([
  'createJob', 'configure', 'arm', 'createSuspended', 'assign', 'resume',
  'markAcquired', 'requestStop', 'fence', 'terminate', 'snapshot', 'closeChannels', 'release',
]);

function validateWrite(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 16385) throw Error('WRITE_FRAME_LIMIT');
  const text = bytes.toString('utf8');
  if (text.indexOf('\n') !== text.length - 1) throw Error('WRITE_FRAME_SHAPE');
  const f = parseStrictJson(text.slice(0, -1));
  if (f.v !== 8 || !Number.isSafeInteger(f.seq) || f.seq < 0) throw Error('WRITE_FRAME_SHAPE');
  if (f.ch === 'shim' && ['hello', 'bind', 'clock'].includes(f.kind)) return;
  if (f.ch === 'control' && f.kind === 'emergency') return;
  if (f.ch !== 'control' || f.kind !== 'request' || !allowedMethods.has(f.request?.method)) {
    throw Error('WORKLOAD_WIRE_METHOD_FORBIDDEN');
  }
}

export function assertPrivateSpawnerV21(s, profile) {
  if (privateSpawners.get(s) !== profile) throw Error('PRIVATE_SPAWNER_BRAND');
}

export function createPhysicalSpawnerV21({permit, index, clock, publishOwned, assertLaunch}) {
  const s = assertAcceptancePermitV21(permit);
  if (typeof assertLaunch !== 'function') throw Error('LAUNCH_GUARD_REQUIRED');
  assertLaunch();
  if (process.platform !== 'win32' || process.arch !== 'x64' || process.execPath !== s.packet.node.path) {
    throw Error('PRIVATE_WINDOWS_RUNTIME_REQUIRED');
  }
  verifyPinnedFileV20(s.packet.node);
  const profile = claimAcceptanceCellV21(permit, index);
  return buildSpawner({
    profile,
    clock,
    publishOwned,
    spawn: nodeSpawn,
    assertLaunch,
    fragmentWrites: 0,
    mode: 'PHYSICAL_CAPTURE_NOT_QUALIFIED',
  });
}

export function createInjectedSpawnerV21({profile, clock, publishOwned, spawn, fragmentWrites = 0, assertLaunch = () => {}}) {
  return buildSpawner({
    profile,
    clock,
    publishOwned,
    spawn,
    assertLaunch,
    fragmentWrites,
    mode: 'INJECTED_TEST_NOT_PHYSICAL',
  });
}

function buildSpawner({profile, clock, publishOwned, spawn, mode, fragmentWrites = 0, assertLaunch}) {
  assertPrivateProfileV8(profile);
  if (!profile.exactBinding || typeof spawn !== 'function' || typeof publishOwned !== 'function' || !['at', 'now'].every(k => typeof clock?.[k] === 'function')) {
    throw Error('SPAWNER_BINDING');
  }
  let used = false;
  let port = null;
  const spawner = Object.freeze({
    scope: 'PRIVATE_PROCESS_PORT_V21',
    profile,
    mode,
    diagnostics: () => port?.diagnostics() ?? {spawned: false, mode},
    reconcile: () => port?.reconcile() ?? Promise.resolve({joined: true, spawned: false}),
    spawn(q) {
      if (used || q?.scope !== 'PRIVATE_PROCESS_PORT_V21' || q.profileSha256 !== profile.profileSha256 || q.shim?.path !== profile.shim.path || q.shim?.sha256 !== profile.shim.sha256) {
        throw Error('SPAWNER_REQUEST');
      }
      used = true;
      if (mode === 'PHYSICAL_CAPTURE_NOT_QUALIFIED') verifyPinnedFileV20(profile.shim);
      const acquisition = createProcessPort({profile, clock, spawn, mode, fragmentWrites, assertLaunch});
      port = acquisition;
      publishOwned(Object.freeze({profileSha256: profile.profileSha256, reconcile: () => port.reconcile(), diagnostics: () => port.diagnostics()}));
      return acquisition.acquire();
    },
  });
  privateSpawners.set(spawner, profile);
  return spawner;
}

function createProcessPort({profile, clock, spawn, mode, fragmentWrites, assertLaunch}) {
  const sets = Object.fromEntries(['Stdout', 'StdoutEnd', 'Stderr', 'StderrEnd', 'Exit', 'Error', 'Drain'].map(k => [k, new Set()]));
  const transcript = [];
  let captureOverflow = false;
  let stdinBytes = 0;
  let lastWriteParentMs = null;
  let lastStdoutParentMs = null;
  const record = (kind, fields = {}) => {
    if (transcript.length >= 32768) {
      captureOverflow = true;
      return null;
    }
    const row = {seq: transcript.length, kind, parentMs: clock.now(), ...fields};
    transcript.push(row);
    return row;
  };
  const writeOne = b => {
    stdinBytes += b.length;
    if (stdinBytes > 131072) throw Error('STDIN_CAPTURE_LIMIT');
    const row = record('stdin', {b64: b.toString('base64')});
    if (!row) throw Error('TRANSCRIPT_LIMIT');
    lastWriteParentMs = row.parentMs;
    const accepted = child.stdin.write(b);
    row.accepted = accepted;
    return accepted;
  };
  const backlog = [];
  const faults = [];
  const raw = [];
  let rawBytes = 0;
  let outBytes = 0;
  let errBytes = 0;
  let child = null;
  let identity = null;
  let settled = false;
  let released = false;
  let replaying = false;
  let cancelReady = null;
  let cancelJoin = null;
  let exit = null;
  let stdoutEnd = false;
  let stderrEnd = false;
  let closed = false;
  let requestedKill = false;
  let readyDeadline = null;
  let resolveReady;
  let rejectReady;
  let joinResolve;
  const ready = new Promise((r, j) => { resolveReady = r; rejectReady = j; });
  const joined = new Promise(r => { joinResolve = r; });
  const subscriptions = [];
  const emit = (name, value) => {
    if (!released) {
      if (backlog.length >= 256) return fail('BOOTSTRAP_BACKLOG_LIMIT');
      backlog.push([name, value]);
    } else {
      for (const f of [...sets[name]]) f(value);
    }
  };
  const finish = () => {
    if (closed && stdoutEnd && stderrEnd) {
      cancelReady?.();
      cancelJoin?.();
      for (const off of subscriptions.splice(0)) off();
      joinResolve({joined: true, exit, stdoutEnd, stderrEnd, closed, requestedKill, faults: [...faults]});
    }
  };
  const terminate = () => {
    if (requestedKill) return {requested: true, alreadyRequested: true};
    if (exit || closed) return {requested: false, alreadyExited: true};
    requestedKill = true;
    record('terminateRequested');
    const ok = child?.kill('SIGKILL');
    if (ok !== true) faults.push('HELD_TERMINATION_UNCONFIRMED');
    return {requested: ok === true};
  };
  function fail(code) {
    if (!faults.includes(code)) faults.push(code);
    if (!settled) {
      settled = true;
      cancelReady?.();
      rejectReady(Error(code));
    }
    try { child?.stdin.end(); } catch {}
    try { terminate(); } catch (e) { faults.push('HELD_TERMINATION_FAILED:' + e.message); }
    if (!cancelJoin) {
      cancelJoin = clock.at(clock.now() + acceptanceLimitsV21.cleanupMs, () => {
        cancelJoin = null;
        faults.push('PROCESS_JOIN_UNCONFIRMED');
        joinResolve({joined: false, exit, stdoutEnd, stderrEnd, closed, requestedKill, faults: [...faults]});
      });
    }
    finish();
  }
  const decoder = createFrameDecoder({
    onFrame: f => {
      if (identity) return;
      if (
        clock.now() > readyDeadline ||
        Object.keys(f).sort().join('|') !== ['v', 'ch', 'seq', 'nativeMs', 'kind', 'pid', 'creationFileTime', 'protocolVersion', 'imageSha256', 'clockDomain'].sort().join('|') ||
        f.v !== 8 || f.ch !== 'shim' || f.seq !== 0 || f.kind !== 'ready' || f.protocolVersion !== 8 ||
        f.pid !== child?.pid || f.imageSha256 !== profile.shim.sha256 ||
        f.clockDomain !== 'NATIVE_STOPWATCH_ELAPSED_MS' || !Number.isFinite(f.nativeMs) || f.nativeMs < 0 ||
        !/^\d{1,20}$/.test(f.creationFileTime ?? '') || BigInt(f.creationFileTime) <= 0n
      ) {
        return fail('BOOTSTRAP_ATTESTATION');
      }
      identity = Object.freeze({pid: f.pid, creationFileTime: f.creationFileTime});
      if (!settled) {
        settled = true;
        cancelReady?.();
        resolveReady(api);
      }
    },
    onFault: c => fail(c),
  });
  const on = (emitter, name, fn) => {
    emitter.on(name, fn);
    subscriptions.push(() => emitter.off(name, fn));
  };
  const api = {
    identity: () => identity && {...identity},
    observations: () => Object.freeze({lastWriteParentMs, lastStdoutParentMs}),
    write: b => {
      if (!identity || exit || faults.length) throw Error('PROCESS_PORT_UNAVAILABLE');
      validateWrite(b);
      if (!fragmentWrites) return writeOne(b);
      let accepted = true;
      for (let i = 0; i < b.length; i += fragmentWrites) accepted = writeOne(b.subarray(i, i + fragmentWrites)) && accepted;
      return accepted;
    },
    endInput: () => { record('stdinEnd'); return child.stdin.end(); },
    terminateHeld: async () => terminate(),
    releaseBuffered() {
      if (released || replaying) throw Error('BOOTSTRAP_REPLAY_SINGLE_USE');
      replaying = true;
      released = true;
      for (const [k, v] of backlog.splice(0)) for (const cb of [...sets[k]]) cb(v);
      replaying = false;
    },
    reconcile() { if (!closed) fail('PARENT_RECONCILE'); return joined; },
    joined: () => joined,
    diagnostics: () => ({
      mode,
      spawned: !!child,
      identity: identity && {...identity},
      identityProvenance: 'PINNED_SHIM_SELF_ATTESTATION_OVER_PRIVATE_STDOUT_MATCHED_TO_HELD_CHILD_PID',
      exit,
      stdoutEnd,
      stderrEnd,
      closed,
      requestedKill,
      faults: [...faults],
      subscriptions: subscriptions.length,
      raw: raw.map(x => ({...x})),
      rawBytes,
      capture: {
        format: 'S9_M4_WORKLOAD_V18_TRANSCRIPT',
        mode,
        overflow: captureOverflow,
        events: structuredClone(transcript),
        sha256: hashV21(JSON.stringify(transcript)),
      },
      physicalQualified: false,
    }),
  };
  for (const name of Object.keys(sets)) api['on' + name] = fn => { sets[name].add(fn); return () => sets[name].delete(fn); };
  return Object.freeze({
    ...api,
    acquire() {
      readyDeadline = clock.now() + acceptanceLimitsV21.readyMs;
      cancelReady = clock.at(readyDeadline, () => fail('BOOTSTRAP_READY_TIMEOUT'));
      try {
        assertLaunch();
        child = spawn(profile.shim.path, ['--qualification-wire-v8'], {
          shell: false,
          windowsHide: true,
          detached: false,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: {...profile.environment},
        });
        if (!child?.stdout || !child.stderr || !child.stdin || typeof child.kill !== 'function') throw Error('PROCESS_PORT_SHAPE');
        record('spawn', {pid: child.pid});
        on(child.stdout, 'data', b => {
          lastStdoutParentMs = record('stdout', {b64: b.toString('base64')})?.parentMs ?? null;
          outBytes += b.length;
          if (raw.length >= 16384) return fail('RAW_CHUNK_LIMIT');
          if (outBytes > acceptanceLimitsV21.stdoutBytes) return fail('STDOUT_LIMIT');
          rawBytes += b.length;
          raw.push({channel: 'stdout', receivedParentMs: clock.now(), b64: b.toString('base64')});
          emit('Stdout', Buffer.from(b));
          if (!identity) decoder.push(b);
        });
        on(child.stderr, 'data', b => {
          record('stderr', {b64: b.toString('base64')});
          errBytes += b.length;
          if (raw.length >= 16384) return fail('RAW_CHUNK_LIMIT');
          if (errBytes > acceptanceLimitsV21.stderrBytes) return fail('STDERR_LIMIT');
          rawBytes += b.length;
          raw.push({channel: 'stderr', receivedParentMs: clock.now(), b64: b.toString('base64')});
          emit('Stderr', Buffer.from(b));
          fail('SHIM_RAW_STDERR');
        });
        on(child.stdout, 'end', () => { record('stdoutEnd'); stdoutEnd = true; emit('StdoutEnd'); if (!identity) fail('EOF_BEFORE_READY'); finish(); });
        on(child.stderr, 'end', () => { record('stderrEnd'); stderrEnd = true; emit('StderrEnd'); finish(); });
        on(child, 'exit', (code, signal) => { record('exit', {code, signal}); exit = {code, signal}; emit('Exit', exit); if (!identity) fail('EXIT_BEFORE_READY'); finish(); });
        on(child, 'close', () => { record('close'); closed = true; finish(); });
        for (const e of [child, child.stdout, child.stderr, child.stdin]) on(e, 'error', error => { emit('Error', error); fail('CHILD_IO:' + error.message); });
        on(child.stdin, 'drain', () => emit('Drain'));
      } catch (error) {
        fail('SPAWN_FAILED:' + error.message);
        if (!child) {
          closed = stdoutEnd = stderrEnd = true;
          finish();
        }
      }
      return ready;
    },
  });
}

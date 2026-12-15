/** Additive private V21 wire session branded to acceptance-v21 spawner. Preserves V8 wire protocol exactly. */
import {createHash} from 'node:crypto';
import {assertPrivateSpawnerV21} from './spawner.mjs';
import {createFrameDecoder, encodeFrame, parseStrictJson, wireV8} from '../stage9-qualification/managed-wire-frame-v8.mjs';
import {deriveClockMapping, summarizeMapping, NATIVE_CLOCK_DOMAIN, PARENT_CLOCK_DOMAIN} from '../stage9-qualification/windows-clock-binding-v8.mjs';
import {verifyBindAck, assertPrivateProfileV8} from '../stage9-qualification/windows-private-profile-v8.mjs';

export const sessionLimitsV21 = Object.freeze({
  handshakeBudgetMs: 2000,
  probes: 5,
  inflight: 16,
  stallMs: 250,
  emergencyGraceMs: 250,
  eventBytes: 1048576,
  stderrBytes: 65536,
  rawStderrBytes: 4096,
  faults: 64,
});
const exact = (x, keys) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).sort().join('|') === [...keys].sort().join('|');
const requestKeys = ['v', 'kind', 'runId', 'nonce', 'jobKey', 'profileSha256', 'requestId', 'method', 'requestedMs', 'deadlineMs', 'jobId', 'root', 'payload'];
const replyKeys = ['v', 'kind', 'runId', 'nonce', 'jobKey', 'profileSha256', 'requestId', 'method', 'observedMs', 'clockDomain', 'ok', 'body'];
const methods = new Set(['createJob', 'configure', 'arm', 'createSuspended', 'assign', 'resume', 'markAcquired', 'requestStop', 'fence', 'terminate', 'snapshot', 'closeChannels', 'release']);

export function createPrivateManagedWireSessionV21({spawner, clock, profile, publishOwned, limits = sessionLimitsV21, clockSource = 'MEASURED_PROBES'}) {
  if (spawner?.scope !== 'PRIVATE_PROCESS_PORT_V21' || typeof spawner.spawn !== 'function' || !['now', 'at'].every(k => typeof clock?.[k] === 'function') || typeof publishOwned !== 'function') {
    throw Error('WIRE_SESSION_BINDING');
  }
  if (profile?.scope !== 'PRIVATE_PROFILE_V8_SOURCE_NOT_ACTIVATED' || profile.exactBinding !== true || profile.activation.receiptActivated !== false) {
    throw Error('WIRE_SESSION_PROFILE_NOT_EXACT');
  }
  assertPrivateProfileV8(profile);
  assertPrivateSpawnerV21(spawner, profile);
  const jobKey = profile.runId + ':' + profile.nonce;
  const listeners = {data: new Set(), close: new Set(), error: new Set(), event: new Set(), stderr: new Set()};
  const faults = [], rawFailures = [], nativeFailures = [], replyIntervals = [], rawStderr = [], inflight = new Map(), queue = [];
  const digests = {event: createHash('sha256'), stderr: createHash('sha256')};
  const offsets = {event: 0, stderr: 0};
  const joined = {stdout: false, stderr: false, exit: null};
  let clockSamples = [];
  let arrivalParentMs = null;
  const frameArrivals = new WeakMap();
  let fatal = false, state = 'INIT', child = null, unsubs = [], awaiting = null, inSeq = 0, outSeq = 0, lastNative = -1, mapping = null, abandoned = false, lateChild = false, stalled = false, stallCancel = null, graceCancel = null, handshakeCancel = null;
  const exitHooks = [];
  let bye = false, releaseReplied = false, releaseDeadline = null, closing = false, closeWaiter = null, emergencySent = false, errorEmitted = false, identityChecked = null, lastRequestId = 0, closeTimer = null, lateJoin = null;
  const emit = (name, v) => { for (const f of [...listeners[name]]) try { f(v); } catch (e) { note('LISTENER:' + String(e?.message ?? e)); } };
  function note(code, raw) { if (faults.length < limits.faults) faults.push(code); if (raw !== undefined && rawFailures.length < limits.faults) rawFailures.push(String(raw).slice(0, 512)); }
  function fault(code, raw) {
    fatal = true; note(code, raw);
    if (awaiting) { const a = awaiting; awaiting = null; a.rej(Error(code)); }
    for (const [id, p] of inflight) { inflight.delete(id); p.failed = true; }
    if (!errorEmitted) { errorEmitted = true; emit('error', Error(code)); }
    emergency(); checkClosed();
  }
  function rawWrite(buffer, force = false) {
    if (!child || joined.exit || (stalled && !force)) return false;
    let ok; try { ok = child.write(buffer); } catch (e) { note('WRITE_FAILED', e?.message); return false; }
    if (ok !== true && !stalled) { stalled = true; stallCancel = clock.at(clock.now() + limits.stallMs, () => { stallCancel = null; if (stalled) fault('WIRE_WRITE_STALLED'); }); }
    return ok === true;
  }
  const shimSend = (kind, extra = {}) => rawWrite(encodeFrame({v: 8, ch: 'shim', seq: outSeq++, kind, ...extra}));
  function emergency() {
    if (emergencySent) return; emergencySent = true; fatal = true;
    if (!child) { abandoned = true; return; }
    if (!joined.exit) {
      try { rawWrite(encodeFrame({v: 8, ch: 'control', seq: outSeq++, kind: 'emergency'}), true); } catch (e) { note('EMERGENCY_WRITE', e?.message); }
      try { child.endInput(); } catch (e) { note('END_INPUT', e?.message); }
      graceCancel = clock.at(clock.now() + limits.emergencyGraceMs, () => {
        graceCancel = null;
        if (!joined.exit) Promise.resolve().then(() => child.terminateHeld()).then(r => { if (r?.requested !== true) note('SHIM_TERMINATE_UNCONFIRMED'); }, e => note('SHIM_TERMINATE_FAILED', e?.message));
      });
    }
  }
  function releaseSubscriptions() { for (let i = unsubs.length - 1; i >= 0; i--) try { unsubs[i](); unsubs.splice(i, 1); } catch (e) { note('UNSUBSCRIBE_FAILED', e.message); } }
  const complete = () => bye && releaseReplied && joined.stdout && joined.stderr && joined.exit?.code === 0 && joined.exit?.signal === null && !stalled && !inflight.size && !faults.length;
  function checkClosed() {
    if (closeWaiter && (faults.length || (joined.stdout && joined.stderr && joined.exit))) {
      const w = closeWaiter; closeWaiter = null;
      if (closeTimer) { closeTimer(); closeTimer = null; }
      if (complete()) releaseSubscriptions();
      complete() && unsubs.length === 0 ? w.res({closed: true, pendingWrites: 0}) : w.rej(Error('WIRE_SESSION_NOT_CLOSED'));
    }
  }
  function translateReply(f, p) {
    const r = f.reply;
    if (!exact(r, replyKeys) || r.v !== 6 || r.kind !== 'reply' || r.runId !== profile.runId || r.nonce !== profile.nonce || r.jobKey !== jobKey || r.profileSha256 !== profile.profileSha256 || r.requestId !== p.id || r.method !== p.method || r.clockDomain !== NATIVE_CLOCK_DOMAIN || r.ok !== true || !r.body || typeof r.body !== 'object' || Array.isArray(r.body) || !Number.isFinite(r.observedMs)) throw Error('WIRE_REPLY_BINDING');
    if (r.observedMs < p.nativeRequested || r.observedMs > p.nativeDeadline) throw Error('WIRE_REPLY_NATIVE_WINDOW');
    const received = observedParentMs(); mapping.fresh(received);
    const span = mapping.parentInterval(r.observedMs);
    if (span.hi < p.requestedMs || span.lo > received) throw Error('WIRE_REPLY_CLOCK_CONTRADICTION');
    if (replyIntervals.length < 10000) replyIntervals.push({requestId: p.id, nativeMs: r.observedMs, parentInterval: {...span}, receivedParentMs: received});
    const observedMs = received; let body = r.body;
    if (p.method === 'arm') {
      if (!body.cutoffs || Object.keys(body.cutoffs).length !== 4 || Object.keys(p.nativeCutoffs).some(k => body.cutoffs[k] !== p.nativeCutoffs[k])) throw Error('WIRE_ARM_ECHO');
      body = {...body, cutoffs: {...p.cutoffs}};
    }
    return {...r, body, observedMs, clockDomain: 'PARENT_MONOTONIC_MS_MAPPED'};
  }
  function observedParentMs() { if (!Number.isFinite(arrivalParentMs)) throw Error('WIRE_OBSERVATION_REQUIRED'); return arrivalParentMs; }
  function onFrame(f) {
    frameArrivals.set(f, observedParentMs());
    if (f.v !== 8 || !wireV8.channels.includes(f.ch) || f.seq !== inSeq++ || !Number.isFinite(f.nativeMs) || f.nativeMs < lastNative) return fault('WIRE_FRAME_HEADER');
    lastNative = f.nativeMs;
    if (f.ch === 'shim') {
      if (f.kind === 'fault') { note('SHIM_FAULT:' + String(f.code).slice(0, 64), f.raw); return; }
      if (f.kind === 'bye') { if (state !== 'BOUND' || !releaseReplied || bye || !exact(f, ['v', 'ch', 'seq', 'nativeMs', 'kind', 'faults']) || f.faults !== 0) return fault('WIRE_BYE'); bye = true; return checkClosed(); }
      if (state !== 'HANDSHAKE') return fault('WIRE_SHIM_FRAME_STATE');
      if (awaiting && awaiting.kind === f.kind) { const a = awaiting; awaiting = null; return a.res(f); }
      if (awaiting || queue.length) return fault('WIRE_UNEXPECTED_SHIM_FRAME');
      queue.push(f); return;
    }
    if (state !== 'BOUND') return fault('WIRE_CHANNEL_STATE');
    if (f.ch === 'control') {
      if (f.kind !== 'reply') return fault('WIRE_CONTROL_KIND');
      const id = f.reply?.requestId ?? f.requestId, p = inflight.get(id);
      if (!p) return fault('WIRE_UNEXPECTED_REPLY');
      inflight.delete(id);
      if (f.reply === null) {
        if (!exact(f, ['v', 'ch', 'seq', 'nativeMs', 'kind', 'requestId', 'method', 'reply', 'error']) || f.method !== p.method) return fault('WIRE_ERROR_REPLY');
        note('NATIVE_REJECT:' + p.method, f.error?.raw);
        if (nativeFailures.length < limits.faults) nativeFailures.push(structuredClone(f.error));
        emit('data', Buffer.from(JSON.stringify({v: 6, kind: 'reply', runId: profile.runId, nonce: profile.nonce, jobKey, profileSha256: profile.profileSha256, requestId: p.id, method: p.method, observedMs: clock.now(), clockDomain: 'PARENT_MONOTONIC_MS_MAPPED', ok: false, body: {}}) + '\n'));
        return checkClosed();
      }
      if (!exact(f, ['v', 'ch', 'seq', 'nativeMs', 'kind', 'reply'])) return fault('WIRE_REPLY_SHAPE');
      let reply; try { reply = translateReply(f, p); } catch (e) { return fault(e.message); }
      if (p.method === 'release') releaseReplied = true;
      emit('data', Buffer.from(JSON.stringify(reply) + '\n')); return checkClosed();
    }
    if (!exact(f, ['v', 'ch', 'seq', 'nativeMs', 'kind', 'offset', 'bytes', 'b64']) || f.kind !== 'data' || !Number.isSafeInteger(f.bytes) || f.bytes < 1 || f.bytes > wireV8.payloadBytes || f.offset !== offsets[f.ch] || typeof f.b64 !== 'string') return fault('WIRE_DATA_FRAME');
    const data = Buffer.from(f.b64, 'base64');
    if (data.length !== f.bytes || data.toString('base64') !== f.b64) return fault('WIRE_DATA_PAYLOAD');
    offsets[f.ch] += data.length;
    if (offsets[f.ch] > (f.ch === 'event' ? limits.eventBytes : limits.stderrBytes)) return fault('WIRE_' + f.ch.toUpperCase() + '_BUDGET');
    digests[f.ch].update(data); emit(f.ch, data);
  }
  const decoder = createFrameDecoder({onFrame, onFault: code => fault(code)});
  function attach(c) {
    child = c;
    const sub = (name, fn) => { const u = c[name](fn); if (typeof u !== 'function') throw Error('WIRE_SESSION_SUBSCRIPTION'); unsubs.push(u); };
    sub('onStdout', b => { arrivalParentMs = c.observations().lastStdoutParentMs; try { decoder.push(b); } finally { arrivalParentMs = null; } });
    sub('onStdoutEnd', () => { joined.stdout = true; if (decoder.pendingBytes()) fault('WIRE_PARTIAL_AT_EOF'); else if (!bye) fault('SHIM_STDOUT_EOF_EARLY'); checkClosed(); });
    sub('onStderr', b => { if (rawStderr.length < limits.rawStderrBytes) rawStderr.push(...b.subarray(0, limits.rawStderrBytes - rawStderr.length)); fault('SHIM_RAW_STDERR'); });
    sub('onStderrEnd', () => { joined.stderr = true; checkClosed(); });
    sub('onExit', x => { joined.exit = {code: x?.code ?? null, signal: x?.signal ?? null}; if (graceCancel) { graceCancel(); graceCancel = null; } if (!(bye && releaseReplied && joined.exit.code === 0 && joined.exit.signal === null)) fault('SHIM_EXIT_UNEXPECTED', JSON.stringify(joined.exit)); for (const h of exitHooks.splice(0)) h(); checkClosed(); });
    sub('onError', e => fault('CHILD_IO', e?.message));
    sub('onDrain', () => { if (stalled) { stalled = false; if (stallCancel) { stallCancel(); stallCancel = null; } } checkClosed(); });
  }
  function awaitFrame(kind) { if (queue.length) { const f = queue.shift(); if (f.kind !== kind) throw Error('WIRE_UNEXPECTED_SHIM_FRAME'); return Promise.resolve(f); } return new Promise((res, rej) => { awaiting = {kind, res, rej}; }); }
  async function handshake(c) {
    const id = c.identity(); if (!Number.isSafeInteger(id?.pid) || id.pid < 1 || !/^\d{1,20}$/.test(id?.creationFileTime ?? '')) throw Error('BOOTSTRAP_CHILD_IDENTITY');
    identityChecked = id;
    const ready = await awaitFrame('ready');
    if (!exact(ready, ['v', 'ch', 'seq', 'nativeMs', 'kind', 'pid', 'creationFileTime', 'protocolVersion', 'imageSha256', 'clockDomain']) || ready.pid !== id.pid || ready.creationFileTime !== id.creationFileTime || ready.protocolVersion !== wireV8.version || ready.imageSha256 !== profile.shim.sha256 || ready.clockDomain !== NATIVE_CLOCK_DOMAIN) throw Error('BOOTSTRAP_IDENTITY_MISMATCH');
    if (!shimSend('hello', {runId: profile.runId, nonce: profile.nonce, profileSha256: profile.profileSha256})) throw Error('WIRE_WRITE_REFUSED');
    const hello = await awaitFrame('hello');
    if (!exact(hello, ['v', 'ch', 'seq', 'nativeMs', 'kind', 'runId', 'nonce', 'profileSha256']) || hello.runId !== profile.runId || hello.nonce !== profile.nonce || hello.profileSha256 !== profile.profileSha256) throw Error('BOOTSTRAP_HELLO_MISMATCH');
    if (!shimSend('bind', {bind: profile.bindFrame})) throw Error('WIRE_WRITE_REFUSED');
    const bound = await awaitFrame('bound'); const {v, ch, seq, nativeMs, kind, ...ack} = bound; verifyBindAck(profile, ack);
    const samples = [];
    for (let i = 1; i <= limits.probes; i++) {
      if (!shimSend('clock', {probeId: i})) throw Error('WIRE_WRITE_REFUSED');
      const sendParentMs = c.observations().lastWriteParentMs;
      const p = await awaitFrame('clock'), recvParentMs = frameArrivals.get(p);
      if (!exact(p, ['v', 'ch', 'seq', 'nativeMs', 'kind', 'probeId']) || p.probeId !== i) throw Error('BOOTSTRAP_CLOCK_PROBE');
      samples.push({probeId: i, sendParentMs, recvParentMs, nativeMs: p.nativeMs});
    }
    clockSamples = structuredClone(samples);
    mapping = deriveClockMapping({samples, nativeDomain: NATIVE_CLOCK_DOMAIN, parentDomain: PARENT_CLOCK_DOMAIN, source: clockSource});
  }
  const owned = Object.freeze({
    runId: profile.runId, nonce: profile.nonce, profileSha256: profile.profileSha256,
    state: () => state,
    reconcile: () => { note('RECONCILE_REQUESTED'); emergency(); abandoned = true; return lateJoin ?? Promise.resolve({childPresent: !!child}); },
    diagnostics: () => diagnostics(),
  });
  function diagnostics() {
    return {
      scope: spawner.mode, state, faults: [...faults], rawFailures: [...rawFailures], nativeFailures: structuredClone(nativeFailures),
      replyIntervals: structuredClone(replyIntervals), rawStderrBytes: rawStderr.length, pending: inflight.size, joined: {...joined},
      subscriptions: unsubs.length, bye, releaseReplied, stalled, pendingWrites: stalled ? 1 : 0, lateChild, abandoned,
      identity: identityChecked && {...identityChecked}, clockSamples: structuredClone(clockSamples),
      mapping: mapping && summarizeMapping(mapping),
      digests: {event: digests.event.copy().digest('hex'), stderr: digests.stderr.copy().digest('hex')},
      offsets: {...offsets}, decoder: decoder.stats(), acceptance: false, physicalProvenanceVerified: false,
    };
  }
  const sub = name => f => { listeners[name].add(f); return () => listeners[name].delete(f); };
  const transport = Object.freeze({
    scope: 'PRIVATE_ACCEPTANCE_CAPTURE_V21_NOT_QUALIFIED',
    onData: sub('data'), onClose: sub('close'), onError: sub('error'),
    write(bytes) {
      if (state !== 'BOUND' || closing || emergencySent || fatal) throw Error('WIRE_SESSION_NOT_BOUND');
      if (!Buffer.isBuffer(bytes) || bytes.length > wireV8.frameBytes + 1) throw Error('WIRE_SESSION_FRAME');
      const text = bytes.toString('utf8'); if (text.indexOf('\n') !== text.length - 1) throw Error('WIRE_SESSION_FRAME');
      const q = parseStrictJson(text.slice(0, -1));
      if (!exact(q, requestKeys) || q.v !== 6 || q.kind !== 'request' || q.runId !== profile.runId || q.nonce !== profile.nonce || q.jobKey !== jobKey || q.profileSha256 !== profile.profileSha256 || !methods.has(q.method) || !Number.isSafeInteger(q.requestId) || q.requestId <= lastRequestId || !q.payload || typeof q.payload !== 'object' || Array.isArray(q.payload)) throw Error('WIRE_SESSION_REQUEST');
      if (inflight.size >= limits.inflight || stalled) return false;
      const now = clock.now(); if (!Number.isFinite(q.requestedMs) || q.requestedMs > now || !Number.isFinite(q.deadlineMs) || q.deadlineMs <= now) throw Error('WIRE_SESSION_REQUEST_TIME');
      let nativeRequested, nativeDeadline, payload = q.payload, cutoffs = null, nativeCutoffs = null;
      try {
        mapping.fresh(now); nativeRequested = mapping.nativeEarly(q.requestedMs, now); nativeDeadline = mapping.nativeEarly(q.deadlineMs, now);
        if (q.method === 'arm') { if (!exact(payload, ['cutoffs'])) throw Error('WIRE_SESSION_REQUEST'); cutoffs = payload.cutoffs; nativeCutoffs = mapping.translateCutoffs(now, cutoffs); payload = {cutoffs: nativeCutoffs}; }
      } catch (e) { note(String(e.message)); emergency(); throw e; }
      if (!(nativeDeadline > nativeRequested)) throw Error('WIRE_SESSION_REQUEST_TIME');
      lastRequestId = q.requestId;
      inflight.set(q.requestId, {id: q.requestId, method: q.method, requestedMs: q.requestedMs, deadlineMs: q.deadlineMs, nativeRequested, nativeDeadline, cutoffs, nativeCutoffs});
      if (q.method === 'release') releaseDeadline = q.deadlineMs;
      return rawWrite(encodeFrame({v: 8, ch: 'control', seq: outSeq++, kind: 'request', request: {...q, requestedMs: nativeRequested, deadlineMs: nativeDeadline, payload}}));
    },
    emergency() { note('EMERGENCY_REQUESTED'); emergency(); return true; },
    async parentLost() {
      note('PARENT_LOST'); emergency();
      if (!joined.exit) await new Promise(res => { const t = clock.at(clock.now() + limits.emergencyGraceMs * 4, res); exitHooks.push(() => { t(); res(); }); });
      if (!joined.exit) note('SHIM_EXIT_UNCONFIRMED'); emit('close'); return {exitJoined: !!joined.exit};
    },
    close() {
      if (!releaseReplied || releaseDeadline === null) return Promise.reject(Error('WIRE_SESSION_CLOSE_BEFORE_RELEASE'));
      closing = true;
      return new Promise((res, rej) => {
        closeWaiter = {res: v => { emit('close'); res(v); }, rej};
        closeTimer = clock.at(Math.max(releaseDeadline, clock.now()), () => {
          closeTimer = null;
          if (closeWaiter) { const w = closeWaiter; closeWaiter = null; note('SESSION_CLOSE_TIMEOUT'); emergency(); w.rej(Error('SESSION_CLOSE_TIMEOUT')); }
        });
        checkClosed();
      });
    },
  });
  async function start() {
    if (state !== 'INIT') throw Error('WIRE_SESSION_SINGLE_USE');
    state = 'STARTING'; const deadline = clock.now() + limits.handshakeBudgetMs;
    publishOwned(owned);
    let resolveLate; lateJoin = new Promise(r => { resolveLate = r; });
    const spawned = Promise.resolve().then(() => spawner.spawn({scope: 'PRIVATE_PROCESS_PORT_V21', profileSha256: profile.profileSha256, shim: profile.shim}));
    const timeout = new Promise((_, rej) => { handshakeCancel = clock.at(deadline, () => { handshakeCancel = null; state = state === 'BOUND' ? state : 'FAILED'; rej(Error('BOOTSTRAP_TIMEOUT')); }); });
    spawned.then(c => { if (abandoned || state === 'FAILED') { lateChild = true; attachLate(c); } exitHooks.push(() => resolveLate({childPresent: true, late: lateChild, exit: {...joined.exit}})); if (joined.exit) exitHooks.splice(0).forEach(h => h()); }, e => { note('SPAWN_FAILED', e?.message); resolveLate({childPresent: false}); });
    try {
      const c = await Promise.race([spawned, timeout]); state = 'HANDSHAKE'; attach(c); c.releaseBuffered();
      await Promise.race([handshake(c), timeout]); state = 'BOUND';
      if (handshakeCancel) { handshakeCancel(); handshakeCancel = null; }
      return Object.freeze({identity: {...identityChecked}, mapping: summarizeMapping(mapping), profileSha256: profile.profileSha256});
    } catch (e) {
      state = 'FAILED'; if (handshakeCancel) { handshakeCancel(); handshakeCancel = null; }
      note(String(e.message)); abandoned = true; if (child) emergency(); throw e;
    }
  }
  function attachLate(c) { try { attach(c); } catch (e) { note('LATE_ATTACH', e?.message); } emergencySent = false; emergency(); }
  return Object.freeze({
    transport, start, owned, diagnostics, observedParentMs,
    events: Object.freeze({onEvent: sub('event'), onStderr: sub('stderr')}),
    mappingFor: () => mapping && summarizeMapping(mapping),
    assertClean() {
      const d = diagnostics();
      if (d.faults.length || d.pending || d.stalled || !d.bye || !d.releaseReplied || !d.joined.stdout || !d.joined.stderr || d.joined.exit?.code !== 0 || d.joined.exit?.signal !== null || d.decoder.pendingBytes || unsubs.length) {
        throw Error('WIRE_SESSION_NOT_CLOSED');
      }
      return true;
    },
  });
}

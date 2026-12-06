/** Additive V4 private typed observer RPC speaking pgcpu1-observer-rpc-v4 / pgcpu1-tdh-catalog-v3 / pgcpu1-tdh-unbound-frame-v4.
 * Preserves V3 untouched; supports real Windows Kernel-Process manifests, NT device path normalization, and metadata dedup verification. */
import {encodeAcquisitionDto as enc, decodeAcquisitionDto as dec, acquisitionHash as sha, fields, demand, validateContext, sameContext, qpc, pathKey} from './pgcpu1-acquisition-plan-v1.mjs';
import {compileObserverCatalogV2, inspectObserverCatalogV2, compileTdhCatalogV3, decodeTdhFrameV4} from './pgcpu1-tdh-schema-v3.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';

function create({context, nonce, ownerPid, hostSha256, catalogBytes, catalogSha256, io, clock, authority, testOnly}) {
 validateContext(context);
 context = Object.freeze({...context});
 demand(/^[a-f0-9]{64}$/.test(nonce), 'OBSERVER_NONCE');
 const prepared = compileObserverCatalogV2({catalogBytes, catalogSha256});
 const catalogData = inspectObserverCatalogV2(prepared).catalog;

 let started = false, closed = false, closing = null, cutoff = null, serial = 0, bytes = 0;
 let buffer = Buffer.alloc(0), hello = null, mapping = null, assembly = null, policy = null, catalog = null;
 let armed = null, binding = false, sourceArmed = null, exit = null, processExit = null, proof = null;
 const pending = new Map(), faults = [], raw = [], wire = [], exitWaiters = [], decoded = [];
 const metadataCache = new Map();
 let helloResolve, helloReject;
 const helloPromise = new Promise((a, b) => { helloResolve = a; helloReject = b; });
 helloPromise.catch(() => {});

 function fault(e) {
  if (faults.length < 1024) faults.push(String(e?.message ?? e));
  helloReject(e);
  for (const p of pending.values()) { clock.clearTimer(p.timer); p.reject(e); }
  pending.clear();
 }
 const meter = b => { demand(Buffer.isBuffer(b) && bytes + b.length <= 16777216, 'OBSERVER_WIRE_BUDGET'); bytes += b.length; wire.push(Buffer.from(b)); };
 const send = (m, cap = 16384) => { const b = enc(m); demand(b.length <= cap, 'OBSERVER_FRAME_BUDGET'); meter(b); io.send(b); };
 const bounded = (promise, deadline) => new Promise((resolve, reject) => {
  let done = false, timer;
  const end = (e, v) => { if (done) return; done = true; clock.clearTimer(timer); e ? reject(e) : resolve(v); };
  if (!(deadline > clock.now())) { Promise.resolve(promise).catch(() => {}); return end(Error('PGCPU1_OBSERVER_TIMEOUT')); }
  timer = clock.setTimer(() => end(Error('PGCPU1_OBSERVER_TIMEOUT')), deadline - clock.now());
  Promise.resolve(promise).then(v => end(clock.now() < deadline ? null : Error('PGCPU1_OBSERVER_LATE'), v), e => end(e));
 });

 function decodeNew() {
  if (!policy) return;
  const p = inspectCoveragePolicyV2(policy);
  for (let i = decoded.length; i < raw.length; i++) {
   const f = dec(raw[i]);
   const d = decodeTdhFrameV4({policy, catalog, frame: f, metadataCache});
   decoded.push(d);
   if (d.pid === p.base.broker.pid) {
    demand(d.creationFileTime === p.base.broker.creationFileTime, 'OBSERVER_BROKER_EPOCH');
    if (d.kind === 'start') {
     demand(d.parentPid === ownerPid && pathKey(d.normalizedImagePath) === pathKey(armed), 'OBSERVER_BROKER_START');
    }
    continue;
   }
   if (d.pid === ownerPid) {
    demand(d.creationFileTime === hello.ownerBirth, 'OBSERVER_OWNER_EPOCH');
   }
  }
 }

 const api = Object.freeze({
  testOnly,
  receive(chunk) {
   try {
    meter(chunk);
    buffer = Buffer.concat([buffer, chunk]);
    let n;
    while ((n = buffer.indexOf(10)) >= 0) {
     demand(n < 16384, 'OBSERVER_FRAME_BUDGET');
     const frame = buffer.subarray(0, n + 1);
     buffer = buffer.subarray(n + 1);
     const m = dec(frame);
     fields(m, ['format', 'context', 'nonce', 'id', 'op', 'type', 'data']);
     demand(m.format === 'pgcpu1-observer-rpc-v4' && sameContext(m.context, context) && m.nonce === nonce, 'OBSERVER_SCOPE');
     if (m.type === 'hello') {
      demand(started && !hello && m.id === 0 && m.op === 'hello', 'OBSERVER_HELLO_ONCE');
      const h = m.data;
      fields(h, ['pid', 'ownerPid', 'ownerBirth', 'birth', 'qpc', 'frequency', 'job']);
      demand(
       h.pid === io.pid && h.ownerPid === ownerPid
        && /^[1-9][0-9]{0,19}$/.test(h.ownerBirth) && /^[1-9][0-9]{0,19}$/.test(h.birth)
        && h.job?.pid === io.pid
        && h.job.name === 'sf-pgcpu1-observer-' + context.sessionId.replaceAll('-', '')
        && h.job.assignedCount === 1 && h.job.activeProcessLimit === 1 && h.job.killOnClose === true,
       'OBSERVER_HELLO_IDENTITY'
      );
      qpc(h.qpc);
      demand(/^[1-9][0-9]{0,10}$/.test(h.frequency) && Number(h.frequency) <= 1e10, 'OBSERVER_FREQUENCY');
      hello = structuredClone(h);
      helloResolve(h);
      continue;
     }
     const p = pending.get(m.id);
     demand(p && p.op === m.op && clock.now() < p.deadline, 'OBSERVER_RESPONSE');
     if (m.type === 'module-path') {
      demand(p.op === 'baseline' && p.paths.length < 2048, 'OBSERVER_BASELINE_PART');
      fields(m.data, ['path']);
      demand(typeof m.data.path === 'string' && m.data.path.length > 0 && m.data.path.length <= 2048 && !p.paths.includes(m.data.path), 'OBSERVER_BASELINE_PATH');
      p.paths.push(m.data.path);
      continue;
     }
     if (m.type === 'frame-part') {
      demand(['drain', 'seal'].includes(p.op), 'OBSERVER_PART_OP');
      const v = m.data;
      fields(v, ['sequence', 'part', 'parts', 'chunk']);
      demand(v.sequence === raw.length + 1 && Number.isInteger(v.parts) && v.parts > 0 && v.parts <= 12 && Number.isInteger(v.part) && typeof v.chunk === 'string' && v.chunk.length > 0 && v.chunk.length <= 2048 && /^[A-Za-z0-9+/]*={0,2}$/.test(v.chunk), 'OBSERVER_PART');
      if (!assembly) assembly = {id: m.id, sequence: v.sequence, parts: v.parts, chunks: []};
      demand(assembly.id === m.id && assembly.sequence === v.sequence && assembly.parts === v.parts && v.part === assembly.chunks.length, 'OBSERVER_PART_ORDER');
      assembly.chunks.push(v.chunk);
      if (assembly.chunks.length === v.parts) {
       const text = assembly.chunks.join('');
       const b = Buffer.from(text, 'base64');
       demand(b.toString('base64') === text && b.length <= 16384 && raw.length < 16384, 'OBSERVER_RAW_BUDGET');
       const f = dec(b);
       demand(f.format === 'pgcpu1-tdh-unbound-frame-v4' && f.catalogSha256 === catalogSha256 && f.sequence === raw.length + 1, 'OBSERVER_RAW_SCOPE');
       raw.push(Buffer.from(b));
       assembly = null;
       p.delivered++;
       decodeNew();
      }
      continue;
     }
     demand(m.type === 'response' && !assembly, 'OBSERVER_RESPONSE_TYPE');
     if (p.op === 'drain') {
      if (m.data.sourceInvalid !== false || m.data.sourceFault !== null) {
       throw Error('PGCPU1_ACQUISITION_OBSERVER_DRAIN_STATUS:' + String(m.data.sourceFault ?? 'invalid'));
      }
      demand(m.data.delivered === p.delivered && Number.isSafeInteger(m.data.latestSequence) && m.data.latestSequence >= raw.length, 'OBSERVER_DRAIN_STATUS');
     }
     if (p.op === 'baseline') demand(m.data.pathCount === p.paths.length && m.data.pathsSha256 === sha(Buffer.concat(p.paths.map(path => enc({path})))), 'OBSERVER_BASELINE_DIGEST');
     pending.delete(m.id);
     clock.clearTimer(p.timer);
     p.resolve(structuredClone({...m.data, ...(p.op === 'baseline' ? {paths: p.paths} : {})}));
    }
    demand(buffer.length < 16384, 'OBSERVER_PARTIAL_BUDGET');
   } catch (e) { fault(e); }
  },
  failed: fault,
  processExited(code, signal) { processExit = {code, signal, atMs: clock.now()}; },
  streamsClosed(code, signal) {
   exit = {code, signal, atMs: clock.now()};
   if (buffer.length || assembly || pending.size || !processExit) fault(Error('PGCPU1_OBSERVER_EARLY_EOF'));
   for (const r of exitWaiters) r(exit);
  },
  toQpc(ms) {
   demand(mapping && Number.isFinite(ms), 'OBSERVER_CLOCK');
   const ticks = Math.floor((ms - mapping.parentOriginMs - mapping.uncertaintyMs) * mapping.frequency / 1000);
   demand(Number.isSafeInteger(ticks), 'OBSERVER_CLOCK_RANGE');
   const n = qpc(mapping.qpcOrigin) + BigInt(ticks);
   qpc(n.toString());
   return n.toString();
  },
  invoke(op, payload, {deadlineParentMs, cleanup = false} = {}) {
   authority(cleanup);
   demand(started && !exit && (!closed || cleanup) && (!faults.length || cleanup) && serial < 4096 && pending.size < 4 && ['clock', 'configure', 'arm', 'bind', 'drain', 'seal', 'shutdown', 'baseline', 'thread-check'].includes(op) && deadlineParentMs > clock.now() && deadlineParentMs - clock.now() <= 5000, 'OBSERVER_REQUEST');
   const id = ++serial;
   return new Promise((resolve, reject) => {
    const p = {op, resolve, reject, deadline: deadlineParentMs, delivered: 0, paths: [], timer: null};
    pending.set(id, p);
    p.timer = clock.setTimer(() => { pending.delete(id); reject(Error('PGCPU1_OBSERVER_RPC_TIMEOUT')); fault(Error('PGCPU1_OBSERVER_RPC_TIMEOUT')); }, deadlineParentMs - clock.now());
    try { send({format: 'pgcpu1-observer-rpc-v4', context, nonce, id, op, payload}, op === 'configure' ? 65536 : 16384); }
    catch (e) { fault(e); }
   });
  },
  async open({deadlineParentMs, hardStopMs}) {
   demand(!started, 'OBSERVER_START_ONCE');
   authority(false);
   started = true;
   try {
    const before = clock.now();
    send({format: 'pgcpu1-observer-bootstrap-v4', context, nonce, ownerPid: String(ownerPid), binarySha256: hostSha256});
    await bounded(helloPromise, deadlineParentMs);
    const origin = qpc(hello.qpc), frequency = Number(hello.frequency);
    let low = before, high = clock.now();
    for (let i = 0; i < 3; i++) {
     const a = clock.now(), r = await api.invoke('clock', {}, {deadlineParentMs}), b = clock.now();
     demand(r.frequency === hello.frequency, 'OBSERVER_CLOCK_FREQUENCY');
     const delta = qpc(r.qpc) - origin;
     demand(delta >= 0n && delta <= BigInt(Number.MAX_SAFE_INTEGER), 'OBSERVER_CLOCK_RANGE');
     low = Math.max(low, a - Number(delta) * 1000 / frequency);
     high = Math.min(high, b - Number(delta) * 1000 / frequency);
    }
    demand(low <= high, 'OBSERVER_CLOCK_INTERSECTION');
    mapping = {qpcOrigin: hello.qpc, frequency, parentOriginMs: (low + high) / 2, uncertaintyMs: (high - low) / 2};
    const r = await api.invoke('configure', {deadlineQpc: api.toQpc(deadlineParentMs), hardStopQpc: api.toQpc(hardStopMs), catalog: catalogData, catalogSha256, systemScopeApproved: true}, {deadlineParentMs});
    demand(r.catalogSha256 === catalogSha256 && r.sessionId === context.sessionId, 'OBSERVER_CONFIGURE_ACK');
    sourceArmed = r.armedQpc;
    qpc(sourceArmed);
    return {armed: true, armedQpc: sourceArmed, hello: structuredClone(hello), mapping: structuredClone(mapping), complete: false, physicalQualified: false};
   } catch (e) { fault(e); try { io.closeWrite(); } catch {} throw e; }
  },
  async armBroker({nativeImagePath, deadlineParentMs}) {
   try {
    demand(!armed, 'OBSERVER_ARM_ONCE');
    armed = nativeImagePath;
    demand(typeof armed === 'string' && armed.length > 0 && armed.length <= 2048 && !/[\0\r\n]/.test(armed), 'OBSERVER_ARM_PATH');
    const r = await api.invoke('arm', {deadlineQpc: api.toQpc(deadlineParentMs), nativeImagePath: armed}, {deadlineParentMs});
    demand(r.registered === true, 'OBSERVER_ARM_ACK');
    return r;
   } catch (e) { fault(e); throw e; }
  },
  async bindPolicy(value, {deadlineParentMs}) {
   try {
    demand(!policy && !binding && armed, 'OBSERVER_BIND_ONCE');
    binding = true;
    const p = inspectCoveragePolicyV2(value);
    demand(sameContext(p.base.context, context) && p.catalogSha256 === catalogSha256, 'OBSERVER_POLICY_SCOPE');
    catalog = compileTdhCatalogV3({policy: value, catalogBytes, catalogSha256});
    const r = await api.invoke('bind', {deadlineQpc: api.toQpc(deadlineParentMs), brokerPid: String(p.base.broker.pid), brokerBirth: p.base.broker.creationFileTime, policySha256: p.policySha256, planSha256: p.basePlanSha256}, {deadlineParentMs});
    demand(r.bound === true && r.policySha256 === p.policySha256, 'OBSERVER_BIND_ACK');
    policy = value;
    decodeNew();
    return r;
   } catch (e) { fault(e); throw e; }
  },
  async drain({deadlineParentMs, max = 256}) {
   return api.invoke('drain', {deadlineQpc: api.toQpc(deadlineParentMs), after: raw.length, max}, {deadlineParentMs});
  },
  runtimeBaseline({pid, creationToken, deadlineParentMs}) {
   return api.invoke('baseline', {deadlineQpc: api.toQpc(deadlineParentMs), pid: String(pid), creationToken}, {deadlineParentMs});
  },
  runtimeThread({proof: tp, deadlineParentMs}) {
   return api.invoke('thread-check', {deadlineQpc: api.toQpc(deadlineParentMs), pid: String(tp.pid), creationToken: tp.creationToken, osThreadId: String(tp.osThreadId), threadCreationToken: tp.threadCreationToken, challenge: tp.challenge}, {deadlineParentMs});
  },
  close({deadlineParentMs}) {
   if (closing) { demand(cutoff === deadlineParentMs, 'OBSERVER_CUTOFF_RESET'); return closing; }
   cutoff = deadlineParentMs;
   closed = true;
   closing = Promise.resolve().then(async () => {
    try { proof = await api.invoke('seal', {deadlineQpc: api.toQpc(cutoff), after: raw.length}, {deadlineParentMs: cutoff, cleanup: true}); } catch (e) { fault(e); }
    try { await api.invoke('shutdown', {deadlineQpc: api.toQpc(cutoff)}, {deadlineParentMs: cutoff, cleanup: true}); } catch (e) { fault(e); }
    finally { try { io.closeWrite(); } catch (e) { fault(e); } }
    try { await bounded(exit ? Promise.resolve(exit) : new Promise(r => exitWaiters.push(r)), cutoff); } catch (e) { fault(e); }
    const valid = !faults.length
     && proof?.sourceComplete === true && proof.sourceInvalid === false
     && Array.isArray(proof.sourceFaults) && proof.sourceFaults.length === 0
     && ['controllerStopped', 'consumerEof', 'consumerClosed'].every(k => proof[k] === true)
     && ['eventsLost', 'logBuffersLost', 'realtimeBuffersLost', 'bufferEventsLost', 'consumerStatus'].every(k => proof[k] === 0)
     && ['pendingStartup', 'pendingStop', 'pendingConsumer'].every(k => proof[k] === false)
     && proof.frameCount === raw.length
     && proof.rawFramesSha256 === sha(Buffer.concat(raw))
     && qpc(proof.completedQpc) < qpc(api.toQpc(cutoff))
     && processExit?.code === 0 && processExit.signal === null && processExit.atMs < cutoff
     && exit?.code === 0 && exit.signal === null && exit.atMs < cutoff;
    return Object.freeze({evidenceConsistent: valid, complete: false, nativePending: true, physicalQualified: false});
   });
   return closing;
  },
  records() { return structuredClone(decoded); },
  snapshot() {
   return {
    started, closed, bound: !!policy, sourceArmed, faults: [...faults],
    frames: raw.length, decoded: decoded.length, wireBytes: bytes,
    cachedSchemas: [...metadataCache.keys()],
    ownerBirth: hello?.ownerBirth ?? null, pending: pending.size,
    proof: structuredClone(proof), processExit: structuredClone(processExit), exit: structuredClone(exit),
    rawSha256: sha(Buffer.concat(raw)), complete: false, physicalQualified: false
   };
  },
  raw() { return {frames: raw.map(b => Buffer.from(b)), wire: wire.map(b => Buffer.from(b))}; }
 });
 return api;
}

export function createObserverRpcForTestV4(options) {
 demand(options.io?.kind === 'offline-test', 'OBSERVER_TEST_IO');
 return create({...options, testOnly: true, authority: () => {}});
}

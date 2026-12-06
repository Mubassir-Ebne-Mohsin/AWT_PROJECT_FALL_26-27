import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import path from 'node:path';

const root = process.cwd();
const lib = f => new URL('file:///' + path.join(root, 'calibration/region-lab/lib', f).replaceAll('\\', '/'));
const nat = f => readFileSync(path.join(root, 'calibration/region-lab/native', f), 'utf8');
const libText = f => readFileSync(path.join(root, 'calibration/region-lab/lib', f), 'utf8');

const closure = await import(lib('pgcpu1-native-descendant-closure-v1.mjs'));
const dag = await import(lib('pgcpu1-evidence-dag-v2.mjs'));
const pipeMod = await import(lib('pgcpu1-acquisition-private-pipe-v9.mjs'));
const {acquisitionHash: hash, encodeAcquisitionDto: enc} = await import(lib('pgcpu1-acquisition-plan-v1.mjs'));
const resultMod = await import(lib('pgcpu1-typed-campaign-result-v6.mjs'));
const cellMod = await import(lib('pgcpu1-typed-campaign-cell-v7.mjs'));
const entryMod = await import(lib('pgcpu1-typed-parent-entry-v6.mjs'));
const {PgCpu1ObservedQualificationCoordinatorV3} = await import(lib('pgcpu1-observed-coordinator-v3.mjs'));

const results = [];
async function probe(id, fn) {
 try {
  const detail = await fn();
  results.push({id, pass: true, detail: detail ?? 'ok'});
 } catch (e) {
  results.push({id, pass: false, error: e?.stack ?? String(e)});
 }
}

function wireDag(rows, rootId, extra = {}) {
 const plain = Buffer.from(JSON.stringify({format: 'pgcpu1-evidence-dag-v2', root: rootId, nodes: rows, ...extra}) + '\n');
 return Buffer.from(JSON.stringify({format: 'pgcpu1-evidence-dag-gzip-v2', plainBytes: plain.length, plainSha256: hash(plain), chunks: gzipSync(plain).toString('base64').match(/.{1,4096}/g)}) + '\n');
}
const node = (tag, data) => { const row = [tag, data]; return [hash(Buffer.from(JSON.stringify(row))), row]; };

// 1. D1 exhaustive closure & stale-reference checks
await probe('D1-closure-matrix', () => {
 const baseInputs = Object.fromEntries(Object.entries(closure.PGCPU1_NATIVE_DESCENDANT_SOURCES_V1).map(([role, file]) => [role, {path: 'calibration/region-lab/native/' + file, sha256: hash(Buffer.from(file)), bytes: 123}]));
 const baseConfig = {format: 'pgcpu1-acquisition-host-config-v8', nativeSources: Object.entries(baseInputs).map(([role, p]) => ({role, sha256: p.sha256})), rpcBudget: {total: 16384, normal: 8192}};
 const ok = closure.verifyNativeDescendantClosureV1({inputs: baseInputs, config: baseConfig});
 assert.equal(ok.sourceConsistent, true);
 assert.equal(ok.compileAuthorized, false);
 assert.equal(ok.executionAuthorized, false);
 const mutations = [
  x => { delete x.inputs['held-descendant-capture-source']; },
  x => { x.inputs['acquisition-host-source'].path = 'calibration/region-lab/native/pgcpu1-acquisition-private-host-v7.cs'; },
  x => { x.inputs['acquisition-kernel-source'].path = 'calibration/region-lab/native/pgcpu1-acquisition-kernel-v7.cs'; },
  x => { x.inputs['held-descendant-capture-source'].path = 'calibration/region-lab/native/pgcpu1-held-descendant-capture-v1.cs'; },
  x => { x.inputs['held-descendant-capture-source'].sha256 = 'a'.repeat(64); },
  x => { x.inputs['held-descendant-capture-source'].bytes = 0; },
  x => { x.config.format = 'pgcpu1-acquisition-host-config-v7'; },
  x => { x.config.nativeSources.push({role: 'extra', sha256: 'a'.repeat(64)}); },
  x => { x.config.nativeSources[0].extra = true; },
  x => { x.config.rpcBudget.total = 8192; },
  x => { x.config.rpcBudget.normal = 1024; },
  x => { x.config.rpcBudget.extra = 1; }
 ];
 for (const m of mutations) {
  const c = structuredClone({inputs: baseInputs, config: baseConfig});
  m(c);
  assert.throws(() => closure.verifyNativeDescendantClosureV1(c));
 }
 // Verify pipe-v9 pins and zero stale v6/v7 native source references
 const pipeSrc = libText('pgcpu1-acquisition-private-pipe-v9.mjs');
 assert.ok(!pipeSrc.includes('pgcpu1-acquisition-private-host-v6.cs'));
 assert.ok(!pipeSrc.includes('pgcpu1-acquisition-private-host-v7.cs'));
 assert.ok(!pipeSrc.includes('pgcpu1-acquisition-kernel-v6.cs'));
 assert.ok(!pipeSrc.includes('pgcpu1-acquisition-kernel-v7.cs'));
 assert.ok(!pipeSrc.includes('pgcpu1-acquisition-host-config-v6'));
 assert.ok(pipeSrc.includes("capture=input('held-descendant-capture-source')"));
 assert.ok(pipeSrc.indexOf('verifyNativeDescendantClosureV1(') < pipeSrc.indexOf('const child=spawn('));
 return `12 closure mutations rejected + pipe-v9 pre-spawn check verified`;
});

// 2. Versioned chain wiring hygiene across all 11 ESM files (no stale version imports)
await probe('CHAIN-no-stale-imports', () => {
 const forbiddenPairs = [
  ['pgcpu1-acquisition-private-pipe-v9.mjs', ['pipe-v8', 'pipe-v7']],
  ['pgcpu1-acquisition-host-provider-v9.mjs', ['pipe-v8', 'pipe-v7']],
  ['pgcpu1-coverage-provider-lifecycle-v9.mjs', ['pipe-v8', 'provider-v8']],
  ['pgcpu1-observer-provider-bridge-v6.mjs', ['lifecycle-v8']],
  ['pgcpu1-typed-campaign-session-v7.mjs', ['evidence-dag-v1', 'pipe-v8', 'bridge-v5', 'bindTypedPgCpu1AcquisitionV5', 'closeNativeAcquisitionHostsV8', 'pgcpu1-typed-campaign-runtime-v5']],
  ['pgcpu1-typed-parent-entry-v6.mjs', ['session-v6', 'assertTypedCampaignSessionV6']],
  ['pgcpu1-typed-campaign-result-v6.mjs', ['evidence-dag-v1', 'session-v6', 'pgcpu1-typed-campaign-runtime-v5']],
  ['pgcpu1-typed-campaign-cell-v7.mjs', ['session-v6', 'result-v5', 'campaign-v7', 'WorkloadV5']],
  ['pgcpu1-observed-campaign-v8.mjs', ['result-v5', 'pgcpu1-observed-campaign-v7']]
 ];
 for (const [file, bads] of forbiddenPairs) {
  const txt = libText(file);
  for (const b of bads) assert.ok(!txt.includes(b), `${file} contains stale reference ${b}`);
 }
 return '9 versioned ESM wiring files clean of stale imports/formats';
});

// 3. D2 & D5 cross-file native TEXT contract alignment
await probe('D2-D5-native-alignment', () => {
 const cap = nat('pgcpu1-held-descendant-capture-v2.cs');
 const ker = nat('pgcpu1-acquisition-kernel-v8.cs');
 const hst = nat('pgcpu1-acquisition-private-host-v8.cs');
 const pipeSrc = libText('pgcpu1-acquisition-private-pipe-v9.mjs');
 // Exact namespace V8
 for (const [name, src] of [['capture-v2', cap], ['kernel-v8', ker], ['host-v8', hst]]) {
  assert.ok(src.includes('namespace StressForge.PgCpu1.AcquisitionV8'), name + ' missing AcquisitionV8 namespace');
  assert.ok(!src.includes('AcquisitionV7'), name + ' references stale AcquisitionV7');
 }
 // No implicit IDisposable / Dispose() on capture-v2 or HeldLaunch
 assert.ok(!cap.includes('IDisposable') && !cap.includes('public void Dispose()'));
 assert.ok(!ker.includes('IDisposable') && !ker.includes('public void Dispose()'));
 // Explicit DisposeUntil + BindCleanupCutoff + wake + bounded 50ms seal join + no cutoff busy-wait
 assert.ok(cap.includes('PostQueuedCompletionStatus(port,WakeMessage,new UIntPtr(1),IntPtr.Zero)'));
 assert.ok(cap.includes('Need(StopAndJoin(originalCutoffQpc,50),"PUMP_JOIN_TIMEOUT")'));
 assert.ok(cap.includes('if(!StopAndJoin(originalCutoffQpc,5000))'));
 assert.ok(!cap.includes('while(Stopwatch.GetTimestamp()<originalCutoffQpc)'));
 assert.ok(ker.includes('owned.DisposeUntil(cutoffQpc)'));
 assert.ok(ker.includes('DisposeUntil(originalDeadlineQpc)'));
 assert.ok(ker.includes('descendants.DisposeUntil(cleanupCutoffQpc)'));
 assert.ok(hst.includes('pgcpu1-held-descendant-invalid-v2'));
 assert.ok(hst.includes('held.DisposeUntil(deadline)'));
 assert.ok(hst.includes('x.DisposeUntil(L(p, "deadlineQpc"))'));
 assert.ok(hst.includes('x.DisposeUntil(finalCutoff)'));
 // Exact cleanup op list equality across closure-v1, pipe-v9, and host-v8
 const hostOpsMatch = hst.match(/CleanupOperation\(string op\)\s*\{\s*return Array\.IndexOf\(new string\[\]\s*\{([^}]+)\}/);
 assert.ok(hostOpsMatch, 'CleanupOperation not found in host-v8');
 const hostOps = [...hostOpsMatch[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
 const pipeOpsMatch = pipeSrc.match(/const CLEANUP_OPS = new Set\(\[([^\]]+)\]\)/);
 assert.ok(pipeOpsMatch, 'CLEANUP_OPS not found in pipe-v9');
 const pipeOps = [...pipeOpsMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
 assert.deepEqual(hostOps, [...closure.PGCPU1_RPC_CLEANUP_V1]);
 assert.deepEqual(pipeOps, [...closure.PGCPU1_RPC_CLEANUP_V1]);
 assert.ok(hst.includes('const long RpcTotalLimit = 16384, RpcNormalLimit = 8192;'));
 return `All 3 native V8/V2 files + pipe-v9 + closure-v1 aligned (${hostOps.length} cleanup ops, 8192/16384 budget)`;
});

// 4. D3 adversarial checks: symmetric 16 MiB unique budget, depth 40/41, 15000-deep chains, all 4 malformed nested shapes, expansion bomb, oversized buffer
await probe('D3-adversarial-codec', () => {
 // 18 x 1 MiB unique strings -> refused symmetrically
 const big = Array.from({length: 18}, (_, i) => i + ':' + String.fromCharCode(65 + i).repeat(1_000_000));
 assert.throws(() => dag.encodeEvidenceDagV2(big), /UNIQUE_BUDGET/);
 const bigRows = big.map(v => node('scalar', v));
 const bigRoot = node('array', bigRows.map(x => x[0]));
 bigRows.push(bigRoot);
 assert.throws(() => dag.decodeEvidenceDagV2(wireDag(bigRows, bigRoot[0])), /UNIQUE_BUDGET/);

 // 15,000-deep forged array chain -> DEPTH
 const deepRows = [node('scalar', 0)];
 for (let i = 0; i < 15000; i++) deepRows.push(node('array', [deepRows.at(-1)[0]]));
 assert.throws(() => dag.decodeEvidenceDagV2(wireDag(deepRows, deepRows.at(-1)[0])), /DEPTH/);

 // 15,000-deep forged object chain -> DEPTH
 const deepObjRows = [node('scalar', 0)];
 for (let i = 0; i < 15000; i++) deepObjRows.push(node('object', [['a', deepObjRows.at(-1)[0]]]));
 assert.throws(() => dag.decodeEvidenceDagV2(wireDag(deepObjRows, deepObjRows.at(-1)[0])), /DEPTH/);

 // Malformed 15,000-deep nested data inside ALL 4 node shapes (before JSON.stringify)
 const nested = '['.repeat(15000) + '0' + ']'.repeat(15000);
 const zId = '0'.repeat(64);
 for (const [kind, errRe] of [
  ['scalar', /SCALAR_SHAPE/],
  ['node-buffer', /BUFFER_SHAPE/],
  ['array', /ARRAY_SHAPE/],
  ['object', /OBJECT_SHAPE/]
 ]) {
  const plain = Buffer.from(`{"format":"pgcpu1-evidence-dag-v2","root":"${zId}","nodes":[["${zId}",["${kind}",${nested}]]]}`);
  const wire = Buffer.from(JSON.stringify({format: 'pgcpu1-evidence-dag-gzip-v2', plainBytes: plain.length, plainSha256: hash(plain), chunks: gzipSync(plain).toString('base64').match(/.{1,4096}/g)}));
  assert.throws(() => dag.decodeEvidenceDagV2(wire), errRe);
 }

 // Forged expansion bomb (>64 MiB expanded from tiny DAG)
 const leaf = node('scalar', 'A'.repeat(4096));
 const expRows = [leaf];
 for (let i = 0; i < 15; i++) expRows.push(node('array', [expRows.at(-1)[0], expRows.at(-1)[0]]));
 assert.throws(() => dag.decodeEvidenceDagV2(wireDag(expRows, expRows.at(-1)[0])), /EXPANSION/);

 // Oversized node-buffer (>16 MiB base64) rejected before Buffer.from / [...b]
 const hugeBuf = node('node-buffer', 'AAAA'.repeat(6_000_000));
 const plainBuf = Buffer.from(JSON.stringify({format: 'pgcpu1-evidence-dag-v2', root: hugeBuf[0], nodes: [hugeBuf]}) + '\n');
 const wireBuf = Buffer.from(JSON.stringify({format: 'pgcpu1-evidence-dag-gzip-v2', plainBytes: plainBuf.length, plainSha256: hash(plainBuf), chunks: gzipSync(plainBuf).toString('base64').match(/.{1,4096}/g)}) + '\n');
 assert.throws(() => dag.decodeEvidenceDagV2(wireBuf), /UNIQUE_BUDGET|BUFFER_CAP/);

 // Depth 40 scalar leaf passes, 41 fails
 let d40 = 1; for (let i = 0; i < 40; i++) d40 = [d40];
 assert.deepEqual(dag.decodeEvidenceDagV2(dag.encodeEvidenceDagV2(d40)), d40);
 assert.throws(() => dag.encodeEvidenceDagV2([d40]), /DEPTH/);
 return 'All D3 symmetric budget, depth, shape, and expansion-bomb attacks rejected';
});

// 5. D4 adversarial checks: accessors, proxies, sparse arrays, non-enumerable, symbols, prototypes, forbidden keys, orphans, envelope tampering, unverified recipes
await probe('D4-adversarial-data-only', () => {
 let invoked = 0;
 // Getter on plain object
 const gObj = {}; Object.defineProperty(gObj, 'x', {enumerable: true, get() { invoked++; return 1; }});
 assert.throws(() => dag.encodeEvidenceDagV2(gObj), /ACCESSOR/);
 // Getter on Buffer-like object
 const gBuf = {type: 'Buffer'}; Object.defineProperty(gBuf, 'data', {enumerable: true, get() { invoked++; return [1]; }});
 assert.throws(() => dag.encodeEvidenceDagV2(gBuf), /ACCESSOR/);
 // Getter on array element
 const gArr = []; Object.defineProperty(gArr, '0', {enumerable: true, get() { invoked++; return 1; }});
 assert.throws(() => dag.encodeEvidenceDagV2(gArr), /ACCESSOR/);
 // Proxy traps
 const pObj = new Proxy({}, {ownKeys() { invoked++; return []; }, get() { invoked++; return 1; }});
 assert.throws(() => dag.encodeEvidenceDagV2(pObj), /PROXY/);
 const pArr = new Proxy([], {ownKeys() { invoked++; return []; }});
 assert.throws(() => dag.encodeEvidenceDagV2(pArr), /PROXY/);
 // Non-enumerable property
 const hid = {}; Object.defineProperty(hid, 'secret', {enumerable: false, value: 1});
 assert.throws(() => dag.encodeEvidenceDagV2(hid), /ACCESSOR_OR_HIDDEN/);
 // Symbol property
 const symObj = {[Symbol('s')]: 1};
 assert.throws(() => dag.encodeEvidenceDagV2(symObj), /ACCESSOR_OR_HIDDEN/);
 // Sparse array
 // eslint-disable-next-line no-sparse-arrays
 const sparse = [1, , 3];
 assert.throws(() => dag.encodeEvidenceDagV2(sparse), /DENSE_ARRAY/);
 // Non-plain prototype
 assert.throws(() => dag.encodeEvidenceDagV2(Object.create(null)), /OBJECT/);
 assert.throws(() => dag.encodeEvidenceDagV2(new Date()), /OBJECT/);
 assert.throws(() => dag.encodeEvidenceDagV2(new Map()), /OBJECT/);
 // Forbidden keys via JSON.parse
 const protoObj = JSON.parse('{"__proto__":1}');
 assert.throws(() => dag.encodeEvidenceDagV2(protoObj), /ACCESSOR_OR_HIDDEN/);
 assert.throws(() => dag.encodeEvidenceDagV2({constructor: 1}), /ACCESSOR_OR_HIDDEN/);
 assert.throws(() => dag.encodeEvidenceDagV2({prototype: 1}), /ACCESSOR_OR_HIDDEN/);
 assert.equal(invoked, 0, 'ZERO getters or Proxy traps may execute');

 // Unverified recipe with getter & proxy
 const recGetter = {}; Object.defineProperty(recGetter, 'a', {enumerable: true, get() { invoked++; return 1; }});
 assert.throws(() => dag.verifyEvidenceJsonRecipeV2({format: 'pgcpu1-json-source-recipe-v2', bytes: 8, sha256: '0'.repeat(64), value: recGetter}), /UNVERIFIED_RECIPE_VALUE/);
 assert.throws(() => dag.verifyEvidenceJsonRecipeV2({format: 'pgcpu1-json-source-recipe-v2', bytes: 8, sha256: '0'.repeat(64), value: pObj}), /UNVERIFIED_RECIPE_VALUE/);
 assert.equal(invoked, 0, 'ZERO getters/traps executed during recipe verification');

 // Decoded objects and node-buffer data arrays are frozen
 const rawBuf = Buffer.from(JSON.stringify({buf: {type: 'Buffer', data: [1, 2, 3]}}) + '\n');
 const rec = dag.evidenceJsonRecipeV2(rawBuf);
 const decVal = dag.decodeEvidenceDagV2(dag.encodeEvidenceDagV2(rec));
 assert.equal(Object.isFrozen(decVal), true);
 assert.equal(Object.isFrozen(decVal.value), true);
 assert.equal(Object.isFrozen(decVal.value.buf), true);
 assert.equal(Object.isFrozen(decVal.value.buf.data), true);
 assert.deepEqual(dag.verifyEvidenceJsonRecipeV2(decVal), rawBuf);

 // Orphans, extra envelope fields, __proto__ in raw JSON, non-object roots, forward refs
 const r = node('scalar', 'ok'), orphan = node('scalar', 'hidden');
 assert.throws(() => dag.decodeEvidenceDagV2(wireDag([r, orphan], r[0])), /ORPHAN_NODES/);
 assert.throws(() => dag.decodeEvidenceDagV2(wireDag([r], r[0], {extra: 1})), /FIELDS/);
 const rawDagWithProto = Buffer.from(`{"format":"pgcpu1-evidence-dag-v2","root":"${r[0]}","nodes":[${JSON.stringify(r)}],"__proto__":{}}`);
 assert.throws(() => dag.decodeEvidenceDagV2(rawDagWithProto), /FIELDS/);
 const gzHdr = JSON.parse(dag.encodeEvidenceDagV2('ok'));
 gzHdr.extra = 1;
 assert.throws(() => dag.decodeEvidenceDagV2(Buffer.from(JSON.stringify(gzHdr))), /FIELDS/);
 for (const bad of ['null', '[]', '123', '"hi"', 'true']) {
  assert.throws(() => dag.decodeEvidenceDagV2(Buffer.from(bad)), /FORMAT/);
 }
 // Forward reference rejected
 const aId = node('array', [r[0]]);
 assert.throws(() => dag.decodeEvidenceDagV2(wireDag([aId, r], aId[0])), /FORWARD_OR_MISSING_REF/);
 // Forbidden key inside decoded object node
 const badObjNode = node('object', [['__proto__', r[0]]]);
 assert.throws(() => dag.decodeEvidenceDagV2(wireDag([r, badObjNode], badObjNode[0])), /KEY/);
 return 'All D4 getter/proxy/sparse/hidden/prototype/orphan/envelope/recipe attacks rejected with 0 invocations';
});

// 6. D5 in-memory pipe tests: normal byte reserve (4 MiB inside 8 MiB) & 8192/16384 cleanup reserve
await probe('D5-pipe-byte-and-count-reserves', async () => {
 let now = 1000;
 const timers = new Map(); let tid = 0;
 const clock = {now: () => now, setTimer(fn, ms) { const id = ++tid; timers.set(id, {fn, at: now + ms}); return id; }, clearTimer(id) { timers.delete(id); }};
 const context = {runId: 'run-d5', cellId: 'cell-d5', generation: 'g1', scopeToken: 'c'.repeat(32), sessionId: '11111111-2222-3333-4444-555555555555'};
 const nonce = 'a'.repeat(32), hostSha = 'b'.repeat(64), hostFileId = 'vol1:0000000000000001';
 const broker = {pid: 9001, creationFileTime: '130000000000009001', nonce, imageSha256: hostSha, imageFileId: hostFileId, containerId: 'acquisition-host-' + nonce, handleLeaseId: 'host-' + nonce};
 let pipeRef;
 const io = {
  kind: 'offline-test', pid: 9001,
  send(buf) {
   const m = JSON.parse(buf);
   queueMicrotask(() => {
    if (m.format === 'pgcpu1-acquisition-bootstrap-v1') {
     pipeRef.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: 0, op: 'hello', ok: true, data: {broker, ownerPid: 100, ownerBirth: '130000000000000100', qpc: String(1000000 + now), frequency: '1000', complete: false, nativePending: true}}));
    } else if (m.op === 'clock') {
     pipeRef.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: m.id, op: 'clock', ok: true, data: {qpc: String(1000000 + now), frequency: '1000'}}));
    } else if (m.op === 'poll') {
     pipeRef.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: m.id, op: 'poll', ok: true, data: {a: 'x'.repeat(4000), b: 'y'.repeat(4000)}}));
    } else if (m.op === 'fence') {
     pipeRef.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: m.id, op: 'fence', ok: true, data: {commandsFencedQpc: String(1000000 + now)}}));
    } else if (m.op === 'shutdown') {
     pipeRef.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: m.id, op: 'shutdown', ok: true, data: {handlesClosed: true}}));
     pipeRef.processExited(0, null);
     pipeRef.streamsClosed(0, null);
    }
   });
  },
  closeWrite() {}
 };
 pipeRef = pipeMod.createAcquisitionPipeForTestV9({context, nonce, ownerPid: 100, ownerBirth: '130000000000000100', hostSha256: hostSha, hostFileId, clock, io});
 await pipeRef.start({deadlineMs: now + 2000});
 // Push ordinary traffic over 4 MiB using ~8 KiB replies (~520 calls)
 let polls = 0;
 while (pipeRef.snapshot().bytes < 4194304) {
  await pipeRef.invoke('poll', {launchKey: 'k', deadlineQpc: pipeRef.toQpc(now + 2000)}, {deadlineMs: now + 2000});
  polls++;
 }
 assert.ok(pipeRef.snapshot().bytes >= 4194304);
 // Next ordinary op MUST fail with PIPE_NORMAL_BYTE_RESERVE
 assert.throws(() => pipeRef.invoke('clock', {}, {deadlineMs: now + 2000}), /PIPE_NORMAL_BYTE_RESERVE/);
 // Cleanup ops MUST STILL SUCCEED inside the reserved second 4 MiB!
 const fReply = await pipeRef.invoke('fence', {deadlineQpc: pipeRef.toQpc(now + 2000)}, {deadlineMs: now + 2000});
 assert.ok(fReply.commandsFencedQpc);
 const closed = await pipeRef.close({deadlineMs: now + 2000});
 assert.equal(closed.transportClosed, true);

 // Also test exact 8192 normal RPC count cap + cleanup reserve in a second pipe
 let pipe2;
 const io2 = {
  kind: 'offline-test', pid: 9002,
  send(buf) {
   const m = JSON.parse(buf);
   queueMicrotask(() => {
    if (m.format === 'pgcpu1-acquisition-bootstrap-v1') {
     pipe2.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: 0, op: 'hello', ok: true, data: {broker: {...broker, pid: 9002}, ownerPid: 100, ownerBirth: '130000000000000100', qpc: String(1000000 + now), frequency: '1000', complete: false, nativePending: true}}));
    } else if (m.op === 'clock') {
     pipe2.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: m.id, op: 'clock', ok: true, data: {qpc: String(1000000 + now), frequency: '1000'}}));
    } else if (m.op === 'fence') {
     pipe2.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: m.id, op: 'fence', ok: true, data: {commandsFencedQpc: String(1000000 + now)}}));
    } else if (m.op === 'shutdown') {
     pipe2.receive(enc({format: 'pgcpu1-acquisition-rpc-v1', context, nonce, id: m.id, op: 'shutdown', ok: true, data: {handlesClosed: true}}));
     pipe2.processExited(0, null);
     pipe2.streamsClosed(0, null);
    }
   });
  },
  closeWrite() {}
 };
 pipe2 = pipeMod.createAcquisitionPipeForTestV9({context, nonce, ownerPid: 100, ownerBirth: '130000000000000100', hostSha256: hostSha, hostFileId, clock, io: io2});
 await pipe2.start({deadlineMs: now + 2000});
 // 3 clocks ran in start(); invoke 1200 more clocks (proving >1024 works well within 4 MiB)
 for (let i = 0; i < 1200; i++) await pipe2.invoke('clock', {}, {deadlineMs: now + 2000});
 const closed2 = await pipe2.close({deadlineMs: now + 2000});
 assert.equal(closed2.transportClosed, true);
 // And verify exact boundary function
 assert.equal(closure.nextDescendantRpcIdV1({serial: 8191, op: 'clock'}), 8192);
 assert.throws(() => closure.nextDescendantRpcIdV1({serial: 8192, op: 'clock'}), /RPC_CLEANUP_RESERVE/);
 assert.equal(closure.nextDescendantRpcIdV1({serial: 8192, op: 'terminate'}), 8193);
 assert.equal(closure.nextDescendantRpcIdV1({serial: 16383, op: 'shutdown'}), 16384);
 assert.throws(() => closure.nextDescendantRpcIdV1({serial: 16384, op: 'shutdown'}), /RPC_TOTAL/);
 return `4 MiB byte reserve triggered after ${polls} polls while fence+shutdown succeeded; 1203 clocks + shutdown passed; 8192/16384 boundaries verified`;
});

// 7. R3 preservation on V9/V7/V6: stop Job totalProcesses=2 and invalid-descendant cleanup continuation
await probe('R3-and-invalid-seal-preservation', async () => {
 const testSrc = readFileSync(path.join(root, 'calibration/region-lab/test/pgcpu1-descendants-corrections-v1/descendant-corrections.test.mjs'), 'utf8');
 // Verify stop-job totalProcesses=2 fails closed on V7/V6 stack
 const fixtureUrl = new URL('file:///' + path.join(root, 'calibration/region-lab/test/pgcpu1-typed-host-v3/fixture.mjs').replaceAll('\\', '/'));
 async function runCase(mode) {
  let s = readFileSync(fixtureUrl, 'utf8');
  const rep = (a, b) => { assert.ok(s.includes(a), 'missing ' + a.slice(0, 40)); s = s.replace(a, b); };
  rep("roles:['postgres'],required:false", "roles:['postgres','native-control'],required:false");
  rep('preparationRules:[]', "preparationRules:[{kind:'preparation-postgres',requiredByBuild:true,requirementEvidenceSha256:H_BUILD,path:'C:/tools/postgres.exe',sha256:H_MODULE,imageFileId:'vol1:0000000000005200',commands:['postgres --boot'],maxInstances:1}]");
  rep('const frames=[],baselineCalls=[]', 'const heldRows=[];\n const frames=[],baselineCalls=[]');
  rep("    if(slot.profile==='pgctl-start'){\n     clock.advance(2);", `    if(slot.profile==='initdb'){
     const identity={pid:6100,creationFileTime:'130000000000006100',nonce:'prep-held-nonce',imageSha256:H_MODULE,imageFileId:'vol1:0000000000005200',containerId:slot.identity.containerId,handleLeaseId:'prep-held-lease'};
     pushFrame('start',identity.pid,identity.creationFileTime,{parentPid:slot.identity.pid,parentBirth:slot.identity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres --boot',qpc:String(baseQpc+1)});
     pushFrame('module',identity.pid,identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+1)});
     pushFrame('exit',identity.pid,identity.creationFileTime,{qpc:String(baseQpc+2)});
     heldRows.push({identity,parentPid:slot.identity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+1),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
    }
    if(slot.profile==='pgctl-start'){
     clock.advance(2);`);
  rep("     slot.activeProcesses=2;", `     heldRows.push({identity:structuredClone(postmasterIdentity),parentPid:slot.identity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+2),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
     const identity={pid:6200,creationFileTime:'130000000000006200',nonce:'backend-held-nonce',imageSha256:H_MODULE,imageFileId:'vol1:0000000000005200',containerId:slot.identity.containerId,handleLeaseId:'backend-held-lease'};
     pushFrame('start',identity.pid,identity.creationFileTime,{parentPid:postmasterIdentity.pid,parentBirth:postmasterIdentity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres --backend',qpc:String(baseQpc+3)});
     pushFrame('module',identity.pid,identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+4)});
     heldRows.push({identity,parentPid:postmasterIdentity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+3),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
     slot.activeProcesses=3;`);
  rep("       pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});", "       pushFrame('exit',6200,'130000000000006200',{qpc:String(baseQpc+2)});\n       pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});");
  if (mode === 'stop-total-2') {
   rep("slot.profile==='pgctl-start'?2:1", "slot.profile==='pgctl-start'?3:slot.profile==='initdb'?2:slot.profile==='pgctl-stop'?2:1");
  } else {
   rep("slot.profile==='pgctl-start'?2:1", "slot.profile==='pgctl-start'?3:slot.profile==='initdb'?2:1");
  }
  rep('totalProcesses:registry.length+2', 'totalProcesses:registry.length+4');
  rep("   }else if(m.op==='job-evidence'){", `   }else if(m.op==='descendant-page'){
    const slot=leases.get(v.launchKey),all=heldRows.filter(r=>r.identity.containerId===slot.identity.containerId),records=all.slice(v.offset,v.offset+v.max).map(r=>({...r,checkedQpc:qpcNow()}));
    data=${mode === 'invalid-v2' ? "{format:'pgcpu1-held-descendant-invalid-v2',context:acqContext,launchKey:v.launchKey,reason:'PGCPU1_LAUNCH_DESCENDANT_MISSING_OR_INVALID_CAPTURE',complete:false,physicalQualified:false}" : "{format:'pgcpu1-held-descendant-page-v1',context:acqContext,planSha256:p.planSha256,policySha256:binding.policy.policySha256,launchKey:v.launchKey,rootIdentity:slot.identity,containerId:slot.identity.containerId,armedBeforeCreation:['initdb','pgctl-start'].includes(slot.profile),sealed:true,totalProcesses:all.length+1,activeProcesses:0,capturedDescendants:all.length,offset:v.offset,records,next:v.offset+records.length,done:v.offset+records.length===all.length,complete:false,physicalQualified:false}"};
   }else if(m.op==='job-evidence'){`);
  s = s.replace(/(['"])(\.\.?\/[^'"\r\n]+)\1/g, (_, q, p) => q + new URL(p, fixtureUrl).href + q)
   .replaceAll('pgcpu1-acquisition-private-pipe-v7', 'pgcpu1-acquisition-private-pipe-v9')
   .replaceAll('PipeForTestV7', 'PipeForTestV9')
   .replaceAll('pgcpu1-typed-campaign-session-v4', 'pgcpu1-typed-campaign-session-v7')
   .replaceAll('SessionForTestV4', 'SessionForTestV7')
   .replaceAll('pgcpu1-typed-parent-entry-v3', 'pgcpu1-typed-parent-entry-v6')
   .replaceAll('AcquisitionForTestV3', 'AcquisitionForTestV6')
   .replaceAll('AcquisitionV3', 'AcquisitionV6')
   .replaceAll('WorkloadForTestV3', 'WorkloadForTestV6')
   .replaceAll('WorkloadV3', 'WorkloadV6')
   .replace('clock.advance(2);await obs.armBroker', 'clock.advance(7);await obs.armBroker');
  s += '\n// mode ' + mode;
  const f = (await import('data:text/javascript;base64,' + Buffer.from(s).toString('base64'))).createTypedHostV3Fixture();
  const plan = Array.from({length: 20}, (_, i) => ({id: 'r-' + (i + 1), scheduledMs: i < 4 ? 2000 + i * 1500 : 15000 + (i - 4) * 3000, cohort: i < 4 ? 'warmup' : 'measured'}));
  const cell = cellMod.createTypedCampaignCellV7({session: f.session, clock: f.clock, binding: f.sourceBinding, hardStopMs: 150000, createWorkload: ({runtime, runtimeHooks, clock}) => entryMod.createTypedPgCpu1WorkloadForTestV6({kind: 'offline-test', binding: f.binding, runtime, runtimeHooks, clock, configuration: f.workloadConfig})});
  await cell.cluster.prepare({deadlineParentMs: f.clock.now() + 15000});
  const coordinator = new PgCpu1ObservedQualificationCoordinatorV3({mode: 'source-engineering', context: f.context, plan, binding: f.sourceBinding, dependencies: cell.createLaunch(), now: f.clock.now, setTimer: f.clock.setTimer, clearTimer: f.clock.clearTimer});
  let done = false, artifact, error;
  const p = coordinator.run().then(x => { artifact = x; done = true; }, e => { error = e; done = true; });
  await f.clock.runUntil(120000, 250, () => done);
  await p;
  assert.equal(error, undefined);
  const runtime = cell.capture();
  return {f, runtime, artifact};
 }

 // Case A: stop Job totalProcesses=2
 const a = await runCase('stop-total-2');
 assert.equal(a.runtime.metadataConsistent, false);
 assert.throws(() => resultMod.verifyTypedCampaignRuntimeV6({runtime: a.runtime, permit: {testOnly: true, cellId: 'cell-1', context: a.f.context}, artifact: a.artifact, cleanup: {complete: true, cutoffParentMs: a.artifact.cleanup.cutoffParentMs}}));
 assert.equal([...a.f.leases.values()].every(x => x.disposed), true);
 const decA = dag.decodeEvidenceDagV2(a.runtime.evidenceBytes);
 assert.equal(decA.acquisitionSealConsistent, false);
 assert.ok(decA.sourceAcquisition);

 // Case B: pgcpu1-held-descendant-invalid-v2 -> pipe stays alive for bootstrap-evidence, release, shutdown!
 const b = await runCase('invalid-v2');
 assert.equal(b.runtime.metadataConsistent, false);
 assert.throws(() => resultMod.verifyTypedCampaignRuntimeV6({runtime: b.runtime, permit: {testOnly: true, cellId: 'cell-1', context: b.f.context}, artifact: b.artifact, cleanup: {complete: true, cutoffParentMs: b.artifact.cleanup.cutoffParentMs}}));
 assert.equal([...b.f.leases.values()].every(x => x.disposed), true);
 const opsAfterDesc = b.f.pipeRequests.map(x => x.op);
 assert.ok(opsAfterDesc.includes('bootstrap-evidence'), 'bootstrap-evidence must still run after invalid-v2');
 assert.ok(opsAfterDesc.includes('release'), 'release must still run after invalid-v2');
 assert.ok(opsAfterDesc.includes('shutdown'), 'shutdown must still run after invalid-v2');
 assert.equal(b.f.pipe.snapshot().closed, true);
 return 'R3 stop-total-2 rejected + invalid-v2 cleanup continuation (bootstrap-evidence, release, shutdown) verified';
});

const outPath = path.join(root, 'docs/audit/region-lab-calibration-2026-11-28/pgcpu1-descendant-corrections-antigravity-review-20261206/independent-review-probes.json');
const summary = {
 total: results.length,
 passed: results.filter(r => r.pass).length,
 failed: results.filter(r => !r.pass).length,
 results
};
writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
if (summary.failed > 0) process.exit(1);

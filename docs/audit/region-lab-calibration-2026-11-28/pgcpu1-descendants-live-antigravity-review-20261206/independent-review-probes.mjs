/** Independent read-only adversarial probes for Antigravity's narrow source-only review
 * of Codex's PG17 held-descendant integration & evidence deduplication 18-file inventory (82d67c9c...).
 * Zero edits to implementation/test files; zero native compile/load/run, real Worker, PG/SQL, ETW. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const outDir = path.dirname(fileURLToPath(import.meta.url));
const fixtureUrl = new URL('../../../../calibration/region-lab/test/pgcpu1-typed-host-v3/fixture.mjs', import.meta.url);

import {
  encodeEvidenceDagV1,
  decodeEvidenceDagV1,
  evidenceJsonRecipeV1,
  verifyEvidenceJsonRecipeV1
} from '../../../../calibration/region-lab/lib/pgcpu1-evidence-dag-v1.mjs';
import { createTypedCampaignCellV6 } from '../../../../calibration/region-lab/lib/pgcpu1-typed-campaign-cell-v6.mjs';
import { createTypedPgCpu1WorkloadForTestV5 } from '../../../../calibration/region-lab/lib/pgcpu1-typed-parent-entry-v5.mjs';
import { verifyTypedCampaignRuntimeV5, captureTypedCampaignRuntimeV5 } from '../../../../calibration/region-lab/lib/pgcpu1-typed-campaign-result-v5.mjs';
import { captureTypedCampaignRuntimeV4 } from '../../../../calibration/region-lab/lib/pgcpu1-typed-campaign-result-v4.mjs';
import { runPgCpu1ObservedCampaignV7 } from '../../../../calibration/region-lab/lib/pgcpu1-observed-campaign-v7.mjs';
import { PgCpu1ObservedQualificationCoordinatorV3 } from '../../../../calibration/region-lab/lib/pgcpu1-observed-coordinator-v3.mjs';
import { verifyPgCpu1SavedCellV2 } from '../../../../calibration/region-lab/lib/pgcpu1-saved-cell-verifier-v2.mjs';
import { acquisitionHash as hash } from '../../../../calibration/region-lab/lib/pgcpu1-acquisition-plan-v1.mjs';
import { campaignFixture } from '../../../../calibration/region-lab/test/pgcpu1-live-campaign-fixture-v1.mjs';

let serial = 0;
async function makeDescFixture(options = {}, customMutator = null) {
  let s = fs.readFileSync(fixtureUrl, 'utf8');
  const replace = (a, b) => { assert.ok(s.includes(a), 'anchor: ' + a.slice(0, 60)); s = s.replace(a, b); };
  replace("roles:['postgres'],required:false", "roles:['postgres','native-control'],required:false");
  replace('preparationRules:[]', "preparationRules:[{kind:'preparation-postgres',requiredByBuild:true,requirementEvidenceSha256:H_BUILD,path:'C:/tools/postgres.exe',sha256:H_MODULE,imageFileId:'vol1:0000000000005200',commands:['postgres --boot'],maxInstances:1}]");
  replace('const frames=[],baselineCalls=[]', 'const heldRows=[];\n const frames=[],baselineCalls=[]');
  replace("    if(slot.profile==='pgctl-start'){\n     clock.advance(2);", `    if(slot.profile==='initdb'){
     const identity={pid:6100,creationFileTime:'130000000000006100',nonce:'prep-held-nonce',imageSha256:H_MODULE,imageFileId:'vol1:0000000000005200',containerId:slot.identity.containerId,handleLeaseId:'prep-held-lease'};
     pushFrame('start',identity.pid,identity.creationFileTime,{parentPid:slot.identity.pid,parentBirth:slot.identity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres --boot',qpc:String(baseQpc+1)});
     pushFrame('module',identity.pid,identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+1)});
     pushFrame('exit',identity.pid,identity.creationFileTime,{qpc:String(baseQpc+2)});
     heldRows.push({identity,parentPid:slot.identity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+1),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
    }
    if(slot.profile==='pgctl-start'){
     clock.advance(2);`);
  replace("     slot.activeProcesses=2;", `     heldRows.push({identity:{...structuredClone(postmasterIdentity),nonce:'capture-distinct-pg-nonce-000001',handleLeaseId:'desc-capture-pg-lease-0001'},parentPid:slot.identity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+2),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
     const identity={pid:6200,creationFileTime:'130000000000006200',nonce:'backend-held-nonce',imageSha256:H_MODULE,imageFileId:'vol1:0000000000005200',containerId:slot.identity.containerId,handleLeaseId:'backend-held-lease'};
     pushFrame('start',identity.pid,identity.creationFileTime,{parentPid:postmasterIdentity.pid,parentBirth:postmasterIdentity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres --backend',qpc:String(baseQpc+3)});
     pushFrame('module',identity.pid,identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+4)});
     heldRows.push({identity,parentPid:postmasterIdentity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+3),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
     slot.activeProcesses=3;`);
  replace("       pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});", "       pushFrame('exit',6200,'130000000000006200',{qpc:String(baseQpc+2)});\n       pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});");
  replace("slot.profile==='pgctl-start'?2:1", "slot.profile==='pgctl-start'?3:slot.profile==='initdb'?2:1");
  replace('totalProcesses:registry.length+2', 'totalProcesses:registry.length+4');
  replace("   }else if(m.op==='job-evidence'){", `   }else if(m.op==='descendant-page'){
    const slot=leases.get(v.launchKey),all=heldRows.filter(r=>r.identity.containerId===slot.identity.containerId),records=all.slice(v.offset,v.offset+v.max).map(r=>({...r,checkedQpc:qpcNow()}));
    data={format:'pgcpu1-held-descendant-page-v1',context:acqContext,planSha256:p.planSha256,policySha256:binding.policy.policySha256,launchKey:v.launchKey,rootIdentity:slot.identity,containerId:slot.identity.containerId,armedBeforeCreation:['initdb','pgctl-start'].includes(slot.profile),sealed:true,totalProcesses:all.length+1,activeProcesses:0,capturedDescendants:all.length,offset:v.offset,records,next:v.offset+records.length,done:v.offset+records.length===all.length,complete:false,physicalQualified:false};
   }else if(m.op==='job-evidence'){`);
  if (customMutator) {
    const before = s;
    s = customMutator(s);
    assert.notEqual(s, before, 'customMutator must change fixture');
  }
  s = s
    .replace(/(['"])(\.\.?\/[^'"\r\n]+)\1/g, (_, q, p) => q + new URL(p, fixtureUrl).href + q)
    .replaceAll('pgcpu1-acquisition-private-pipe-v7', 'pgcpu1-acquisition-private-pipe-v8')
    .replaceAll('PipeForTestV7', 'PipeForTestV8')
    .replaceAll('pgcpu1-typed-campaign-session-v4', 'pgcpu1-typed-campaign-session-v6')
    .replaceAll('SessionForTestV4', 'SessionForTestV6')
    .replaceAll('pgcpu1-typed-parent-entry-v3', 'pgcpu1-typed-parent-entry-v5')
    .replaceAll('AcquisitionForTestV3', 'AcquisitionForTestV5')
    .replaceAll('AcquisitionV3', 'AcquisitionV5')
    .replaceAll('WorkloadForTestV3', 'WorkloadForTestV5')
    .replaceAll('WorkloadV3', 'WorkloadV5')
    .replace('clock.advance(2);await obs.armBroker', 'clock.advance(7);await obs.armBroker');
  s += `\n// review probe ${++serial}`;
  return (await import('data:text/javascript;base64,' + Buffer.from(s).toString('base64'))).createTypedHostV3Fixture(options);
}

async function runReplay(options = {}, customMutator = null) {
  const f = await makeDescFixture(options, customMutator);
  const plan = Array.from({ length: 20 }, (_, i) => ({
    id: `r-${i + 1}`,
    scheduledMs: i < 4 ? 2000 + i * 1500 : 15000 + (i - 4) * 3000,
    cohort: i < 4 ? 'warmup' : 'measured'
  }));
  const cell = createTypedCampaignCellV6({
    session: f.session,
    clock: f.clock,
    binding: f.sourceBinding,
    hardStopMs: 150000,
    createWorkload: ({ runtime, runtimeHooks, clock }) =>
      createTypedPgCpu1WorkloadForTestV5({
        kind: 'offline-test',
        binding: f.binding,
        runtime,
        runtimeHooks,
        clock,
        configuration: f.workloadConfig
      })
  });
  await cell.cluster.prepare({ deadlineParentMs: f.clock.now() + 15000 });
  const coordinator = new PgCpu1ObservedQualificationCoordinatorV3({
    mode: 'source-engineering',
    context: f.context,
    plan,
    binding: f.sourceBinding,
    dependencies: cell.createLaunch(),
    now: f.clock.now,
    setTimer: f.clock.setTimer,
    clearTimer: f.clock.clearTimer
  });
  let done = false, artifact, error;
  const p = coordinator.run().then((v) => { artifact = v; done = true; }, (e) => { error = e; done = true; });
  await f.clock.runUntil(120000, 250, () => done);
  await p;
  const runtime = cell.capture();
  const input = {
    runtime,
    permit: { testOnly: true, cellId: 'cell-1', context: f.context },
    artifact,
    cleanup: { complete: true, cutoffParentMs: artifact.cleanup.cutoffParentMs }
  };
  return { f, cell, artifact, error, runtime, input, plan };
}

const results = [];
async function probe(id, fn) {
  try {
    const detail = await fn();
    results.push({ id, ok: true, detail });
    console.log('PASS:', id, JSON.stringify(detail));
  } catch (err) {
    results.push({ id, ok: false, error: err?.message ?? String(err) });
    console.error('FAIL:', id, err?.message ?? String(err));
  }
}

// Probe 1: Distinct native capture nonce/lease on postmaster alias + exact RPC count vs native serial < 1024 + retained-native-held-proof check
await probe('P01-distinct-postmaster-alias-rpc-count-and-held-proof-labels', async () => {
  const r = await runReplay();
  assert.equal(r.error, undefined);
  assert.equal(r.runtime.metadataConsistent, true);
  assert.equal(verifyTypedCampaignRuntimeV5(r.input).savedEvidenceConsistent, true);
  assert.throws(() => captureTypedCampaignRuntimeV4(r.f.session), /PRIVATE_SESSION/);
  assert.throws(() => r.f.session.sealBridgeEvidence({}), /AUTOMATIC_SEAL_ONLY/);
  const decoded = decodeEvidenceDagV1(r.runtime.evidenceBytes);
  const rt = JSON.parse(verifyEvidenceJsonRecipeV1(decoded.sourceRuntime));
  const prepImg = rt.images.find((x) => x.identity.pid === 6100);
  const backendImg = rt.images.find((x) => x.identity.pid === 6200);
  const pgImg = rt.images.find((x) => x.identity.role === 'postgres');
  assert.ok(prepImg && backendImg && pgImg);
  // Verify retained-native-held-proof observations cannot masquerade as live pre-exposure checkpoints
  for (const img of [prepImg, backendImg]) {
    assert.deepEqual(img.observations.map((o) => o.stage), ['retained-open', 'retained-exit-check']);
    assert.ok(img.observations.every((o) => o.origin === 'retained-native-held-proof'));
  }
  assert.deepEqual(pgImg.observations.map((o) => o.stage), ['before-exposure', 'after-drain']);
  return {
    pipeRpcCount: r.f.pipeRequests.length,
    descendantPageRpcCount: r.f.pipeRequests.filter((x) => x.op === 'descendant-page').length,
    nativeHostSerialLimit: 1024,
    storedSidecarBytes: r.runtime.evidenceBytes.length,
    distinctPostmasterAliasPassed: true
  };
});

// Probe 2: Verify P1 counterexample — decodeEvidenceDagV1 bypasses 16 MiB UNIQUE_BUDGET on decode!
await probe('P02-COUNTEREXAMPLE-dag-decode-bypasses-16MiB-unique-node-budget', async () => {
  const nodes = [];
  const refs = [];
  // Build 18 unique strings of 1,000,000 bytes each (~18 MiB unique node content > 16 MiB STORED,
  // < 32 MiB plainBytes, compresses to ~25 KiB gzipped!)
  for (let i = 0; i < 18; i++) {
    const ch = String.fromCharCode(65 + i);
    const s = ch.repeat(1000000);
    const row = ['scalar', s];
    const id = hash(Buffer.from(JSON.stringify(row)));
    nodes.push([id, row]);
    refs.push(id);
  }
  const rootRow = ['array', refs];
  const rootId = hash(Buffer.from(JSON.stringify(rootRow)));
  nodes.push([rootId, rootRow]);
  const plain = Buffer.from(JSON.stringify({ format: 'pgcpu1-evidence-dag-v1', root: rootId, nodes }) + '\n');
  const uniqueContentBytes = nodes.reduce((n, [, row]) => n + Buffer.byteLength(JSON.stringify(row)), 0);
  const gz = gzipSync(plain, { level: 6 });
  const env = Buffer.from(JSON.stringify({
    format: 'pgcpu1-evidence-dag-gzip-v1',
    plainBytes: plain.length,
    plainSha256: hash(plain),
    chunks: gz.toString('base64').match(/.{1,4096}/g)
  }) + '\n');
  assert.ok(uniqueContentBytes > 16777216, 'uniqueContentBytes > 16 MiB');
  assert.ok(plain.length <= 33554432, 'plain <= 32 MiB');
  assert.ok(env.length <= 16777216, 'stored <= 16 MiB');
  const decoded = decodeEvidenceDagV1(env);
  assert.equal(decoded.length, 18);
  // Prove encodeEvidenceDagV1 rejects the exact same value with UNIQUE_BUDGET, while decodeEvidenceDagV1 accepts it!
  assert.throws(() => encodeEvidenceDagV1(decoded), /PGCPU1_EVIDENCE_DAG_UNIQUE_BUDGET/);
  return {
    bugConfirmed: true,
    storedBytes: env.length,
    plainBytes: plain.length,
    uniqueContentBytes,
    encodeRejected: true,
    decodeAccepted: true
  };
});

// Probe 3: Verify P1 counterexample — decodeEvidenceDagV1 has NO depth limit and returns stack-overflowing tree!
await probe('P03-COUNTEREXAMPLE-dag-decode-unbounded-depth-crashes-stringify', async () => {
  const depth = 15000;
  const nodes = [];
  let prevId = hash(Buffer.from(JSON.stringify(['scalar', 1])));
  nodes.push([prevId, ['scalar', 1]]);
  for (let i = 0; i < depth; i++) {
    const row = ['array', [prevId]];
    const id = hash(Buffer.from(JSON.stringify(row)));
    nodes.push([id, row]);
    prevId = id;
  }
  const plain = Buffer.from(JSON.stringify({ format: 'pgcpu1-evidence-dag-v1', root: prevId, nodes }) + '\n');
  const gz = gzipSync(plain, { level: 6 });
  const env = Buffer.from(JSON.stringify({
    format: 'pgcpu1-evidence-dag-gzip-v1',
    plainBytes: plain.length,
    plainSha256: hash(plain),
    chunks: gz.toString('base64').match(/.{1,4096}/g)
  }) + '\n');
  const decoded = decodeEvidenceDagV1(env);
  let stackOverflow = false;
  try {
    JSON.stringify(decoded);
  } catch (e) {
    stackOverflow = e instanceof RangeError && /Maximum call stack size exceeded/.test(e.message);
  }
  assert.equal(stackOverflow, true, 'expected RangeError stack overflow on JSON.stringify(decoded)');
  return {
    bugConfirmed: true,
    depth,
    storedBytes: env.length,
    plainBytes: plain.length,
    decodeAccepted: true,
    stringifyCrashedWithRangeError: true
  };
});

// Probe 4: Verify P2 counterexamples — encodeEvidenceDagV1 invokes accessor getters + decodeEvidenceDagV1 accepts orphan unreferenced nodes
await probe('P04-COUNTEREXAMPLE-dag-accessor-invocation-and-orphan-nodes', async () => {
  // 4a: getter invocation in encodeEvidenceDagV1
  let getterCalled = false;
  const obj = {};
  Object.defineProperty(obj, 'trap', {
    enumerable: true,
    get() { getterCalled = true; return 'val'; }
  });
  encodeEvidenceDagV1(obj);
  assert.equal(getterCalled, true, 'encodeEvidenceDagV1 invoked getter instead of rejecting accessor');

  // 4b: orphan unreferenced nodes accepted by decodeEvidenceDagV1
  const rootRow = ['scalar', 'ok'];
  const rootId = hash(Buffer.from(JSON.stringify(rootRow)));
  const orphanRow = ['scalar', 'O'.repeat(500000)];
  const orphanId = hash(Buffer.from(JSON.stringify(orphanRow)));
  const plain = Buffer.from(JSON.stringify({ format: 'pgcpu1-evidence-dag-v1', root: rootId, nodes: [[rootId, rootRow], [orphanId, orphanRow]] }) + '\n');
  const gz = gzipSync(plain, { level: 6 });
  const env = Buffer.from(JSON.stringify({
    format: 'pgcpu1-evidence-dag-gzip-v1',
    plainBytes: plain.length,
    plainSha256: hash(plain),
    chunks: gz.toString('base64').match(/.{1,4096}/g)
  }) + '\n');
  const decoded = decodeEvidenceDagV1(env);
  assert.equal(decoded, 'ok');
  return { getterInvokedOnEncode: true, orphanNodesAcceptedOnDecode: true };
});

// Probe 5: Verify P1 counterexample — createNativeAcquisitionPipeV8 source pins demand -v6.cs instead of -v7.cs + capture-v1.cs!
await probe('P05-COUNTEREXAMPLE-pipe-v8-pins-stale-v6-native-sources', async () => {
  const pipeV8Src = fs.readFileSync(new URL('../../../../calibration/region-lab/lib/pgcpu1-acquisition-private-pipe-v8.mjs', import.meta.url), 'utf8');
  const pinsV6Host = pipeV8Src.includes("'/pgcpu1-acquisition-private-host-v6.cs'");
  const pinsV6Kernel = pipeV8Src.includes("'/pgcpu1-acquisition-kernel-v6.cs'");
  const pinsV6Config = pipeV8Src.includes("'pgcpu1-acquisition-host-config-v6'");
  const pinsV7Host = pipeV8Src.includes("pgcpu1-acquisition-private-host-v7.cs");
  const pinsV7Kernel = pipeV8Src.includes("pgcpu1-acquisition-kernel-v7.cs");
  const pinsCaptureV1 = pipeV8Src.includes("pgcpu1-held-descendant-capture-v1.cs");
  assert.equal(pinsV6Host, true);
  assert.equal(pinsV6Kernel, true);
  assert.equal(pinsV6Config, true);
  assert.equal(pinsV7Host, false);
  assert.equal(pinsV7Kernel, false);
  assert.equal(pinsCaptureV1, false);
  return { bugConfirmed: true, pinsV6Host, pinsV6Kernel, pinsV6Config, pinsV7Host, pinsV7Kernel, pinsCaptureV1 };
});

// Probe 6: Verify DAG security checks that DO work (prototype keys, forward refs, malformed buffers, gzip corruption, >64 MiB logical expansion)
await probe('P06-dag-positive-defenses', async () => {
  // Prototype key rejected on encode and decode
  const protoObj = JSON.parse('{"__proto__":{"polluted":1}}');
  assert.throws(() => encodeEvidenceDagV1(protoObj), /KEY/);
  const ctorObj = { constructor: 1 };
  assert.throws(() => encodeEvidenceDagV1(ctorObj), /KEY/);
  // Forward reference rejected on decode
  const n1 = ['array', ['a'.repeat(64)]];
  const id1 = hash(Buffer.from(JSON.stringify(n1)));
  const badPlain = Buffer.from(JSON.stringify({ format: 'pgcpu1-evidence-dag-v1', root: id1, nodes: [[id1, n1]] }) + '\n');
  assert.throws(() => decodeEvidenceDagV1(badPlain), /FORWARD_OR_MISSING_REF/);
  // Malformed buffer rejected on encode
  assert.throws(() => encodeEvidenceDagV1({ type: 'Buffer', data: [256] }), /BUFFER/);
  assert.throws(() => encodeEvidenceDagV1({ type: 'Buffer', data: [-1] }), /BUFFER/);
  assert.throws(() => encodeEvidenceDagV1({ type: 'Buffer', data: [1.5] }), /BUFFER/);
  // Non-canonical base64 node-buffer rejected on decode
  const nb = ['node-buffer', 'not-valid-base64!!!'];
  const nbId = hash(Buffer.from(JSON.stringify(nb)));
  const nbPlain = Buffer.from(JSON.stringify({ format: 'pgcpu1-evidence-dag-v1', root: nbId, nodes: [[nbId, nb]] }) + '\n');
  assert.throws(() => decodeEvidenceDagV1(nbPlain), /BASE64/);
  // >64 MiB logical expansion rejected on decode
  const leaf = ['scalar', 'Z'.repeat(1024)];
  const leafId = hash(Buffer.from(JSON.stringify(leaf)));
  const nodes = [[leafId, leaf]];
  let cur = leafId;
  for (let i = 0; i < 17; i++) {
    const r = ['array', [cur, cur]];
    cur = hash(Buffer.from(JSON.stringify(r)));
    nodes.push([cur, r]);
  }
  const bombPlain = Buffer.from(JSON.stringify({ format: 'pgcpu1-evidence-dag-v1', root: cur, nodes }) + '\n');
  assert.throws(() => decodeEvidenceDagV1(bombPlain), /EXPANSION/);
  return { protoRejected: true, forwardRefRejected: true, malformedBufferRejected: true, expansionBombRejected: true };
});

// Probe 7: Ledger & alias negative tests (wrong postmaster imageSha256, duplicate descendant epoch, R3 count=2 & cap=2048, F1/F3/F5/R1/R2 preservation)
await probe('P07-ledger-alias-and-R1-R2-R3-F1-F3-F5-preservation', async () => {
  // 7a: Adopted postmaster alias with mismatched imageSha256 in ledger
  {
    const r = await runReplay({}, (s) =>
      s.replace(
        "nonce:'capture-distinct-pg-nonce-000001'",
        "nonce:'capture-distinct-pg-nonce-000001',imageSha256:'9'.repeat(64)"
      )
    );
    assert.equal(r.runtime.savedEvidenceConsistent, false);
    assert.ok(r.f.session.snapshot().faults.some((x) => /POSTMASTER_HELD_ALIAS/.test(x)), JSON.stringify(r.f.session.snapshot().faults));
  }
  // 7b: Duplicate descendant epoch in page
  {
    const r = await runReplay({}, (s) =>
      s.replace(
        "heldRows.push({identity,parentPid:postmasterIdentity.pid",
        "heldRows.push({identity,parentPid:postmasterIdentity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+3),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});\n     heldRows.push({identity,parentPid:postmasterIdentity.pid"
      )
    );
    assert.equal(r.runtime.savedEvidenceConsistent, false);
    assert.ok(
      r.f.session.snapshot().bridge.lifecycle.faults.some((x) => /DUPLICATE_EPOCH/.test(x)),
      JSON.stringify(r.f.session.snapshot().bridge.lifecycle.faults)
    );
  }
  // 7c: R3 count=2 on pgctl-stop still rejected on V6/V5/V7
  {
    const r = await runReplay({}, (s) =>
      s.replace(
        "slot.profile==='pgctl-start'?3:slot.profile==='initdb'?2:1",
        "slot.profile==='pgctl-start'?3:slot.profile==='initdb'?2:slot.profile==='pgctl-stop'?2:1"
      )
    );
    assert.equal(r.runtime.savedEvidenceConsistent, false);
    assert.throws(() => verifyTypedCampaignRuntimeV5(r.input), /BYTES/);
  }
  // 7d: R2 exitCode=7 rejected, F1 sourceBinding preserved
  {
    const r = await runReplay({ workerExitCode: 7 });
    assert.equal(r.f.session.typedWorkloadDescriptor().sourceBinding, r.f.sourceBinding);
    assert.equal(r.artifact.cleanup.cleanupComplete, false);
    assert.throws(() => verifyTypedCampaignRuntimeV5({
      ...r.input,
      cleanup: { complete: r.artifact.cleanup.cleanupComplete, cutoffParentMs: r.artifact.cleanup.cutoffParentMs }
    }), /CLEANUP_REQUIRED/);
  }
  return { postmasterAliasChecked: true, duplicateEpochChecked: true, R3Count2Rejected: true, F1R2Preserved: true };
});

const summary = {
  total: results.length,
  passed: results.filter((x) => x.ok).length,
  failed: results.filter((x) => !x.ok).length,
  results
};
fs.writeFileSync(path.join(outDir, 'independent-probes.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(`\nSUMMARY: ${summary.passed}/${summary.total} probes passed`);
if (summary.failed > 0) process.exitCode = 1;

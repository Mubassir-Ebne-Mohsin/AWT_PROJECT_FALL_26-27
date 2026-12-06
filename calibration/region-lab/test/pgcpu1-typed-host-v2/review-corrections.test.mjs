/** Focused offline regressions for Codex review findings F1-F5.
 * Never weakens existing tests; executes zero native binaries, Workers, PostgreSQL, or ETW. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isPgCpu1SourceClosure} from '../../lib/pgcpu1-source-closure-v1.mjs';
import {reconcileAcquisitionDescendants} from '../../lib/pgcpu1-descendants-v1.mjs';
import {encodeAcquisitionDto as enc,acquisitionHash as sha} from '../../lib/pgcpu1-acquisition-plan-v1.mjs';
import {createTypedHostFixture,entryMod,sessionMod,ownerMod} from './fixture.mjs';

const KERNEL_CS_PATH=process.env.TYPED_HOST_KERNEL_CS_PATH??new URL('../../native/pgcpu1-acquisition-kernel-v5.cs',import.meta.url);
const HOST_CS_PATH=process.env.TYPED_HOST_PRIVATE_CS_PATH??new URL('../../native/pgcpu1-acquisition-private-host-v5.cs',import.meta.url);

// === F1: Genuine private source-closure binding preserved through typedWorkloadDescriptor ===
test('F1: typedWorkloadDescriptor preserves the genuine WeakSet-branded source-closure binding without cloning',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const desc=f.session.typedWorkloadDescriptor();
 assert.equal(isPgCpu1SourceClosure(f.sourceBinding),true);
 assert.equal(isPgCpu1SourceClosure(desc.sourceBinding),true);
 assert.equal(desc.sourceBinding,f.sourceBinding);
 // Descriptor-to-workload configuration boundary: genuine descriptor binding succeeds
 const w=entryMod.createTypedPgCpu1WorkloadForTestV2({
  kind:'offline-test',binding:f.binding,runtime:f.session,runtimeHooks:f.runtimeHooks,clock:f.clock,
  configuration:{...f.workloadConfig,binding:desc.sourceBinding,manifestSha256:desc.sourceBinding.manifestSha256}
 });
 assert.equal(w.snapshot().phase,'new');
 // Cloned (unbranded) sourceBinding MUST be rejected by workload factory and verifyWorkloadBinding
 const cloned=structuredClone(f.sourceBinding);
 assert.equal(isPgCpu1SourceClosure(cloned),false);
 assert.throws(()=>entryMod.createTypedPgCpu1WorkloadForTestV2({
  kind:'offline-test',binding:f.binding,runtime:f.session,runtimeHooks:f.runtimeHooks,clock:f.clock,
  configuration:{...f.workloadConfig,binding:cloned,manifestSha256:cloned.manifestSha256}
 }),/WORKLOAD_CONFIGURATION/);
 assert.throws(()=>f.session.verifyWorkloadBinding(cloned),/SOURCE_BINDING/);
});

// === F2: Bounded normal PostgreSQL shutdown (never Job-termination-only or manual PID deletion) ===
test('F2: normal stop-postgres rejects skipped normal shutdown, nonzero pg_ctl exit, Job-termination fallback, or remaining listener even if host claims stopped=true',async()=>{
 for(const [label,opts] of [
  ['skipped normal shutdown',{skipNormalShutdown:true,forceStoppedTrue:true}],
  ['nonzero normal pg_ctl exit',{normalStopExitCode:1,forceStoppedTrue:true}],
  ['fallback TerminateJobObject used',{fallbackJobTerminated:true,forceStoppedTrue:true}],
  ['listener remains with forced stopped=true',{listenerRemains:true,forceStoppedTrue:true}]
 ]){
  const f=createTypedHostFixture(opts);
  await f.startSession();
  const w=f.createWorkload();
  await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
  const cutoff=f.clock.now()+4000;
  const res=await w.cleanup({cutoffParentMs:cutoff});
  assert.equal(res.cleanupComplete,false,`expected ${label} to fail cleanup`);
  assert.ok(res.faults.some(x=>/STOP_PROOF/.test(x)),`expected STOP_PROOF fault for ${label}`);
 }
});

test('F2: native C# 5 kernel-v5 and private-host-v5 run bounded normal pg_ctl stop with safe fallback and zero postmaster.pid deletion',()=>{
 const kernel=readFileSync(KERNEL_CS_PATH,'utf8');
 const host=readFileSync(HOST_CS_PATH,'utf8');
 assert.match(kernel,/DeriveNormalShutdownProfile\(/);
 assert.match(kernel,/-m fast -t /);
 assert.match(kernel,/RunBoundedNormalShutdown\(/);
 assert.match(host,/HeldLaunch\.RunBoundedNormalShutdown\(/);
 assert.match(host,/if \(!pgExitedBeforeFallback \|\| !jobEmptyBeforeFallback\)/);
 assert.match(host,/fallbackJobTerminated = true;/);
 assert.match(host,/normalShutdownInvoked", normalShutdownInvoked/);
 assert.doesNotMatch(host,/File\.Delete\([^;]*postmaster\.pid/);
 assert.doesNotMatch(kernel,/File\.Delete\([^;]*postmaster\.pid/);
});

// === F3: Non-self-referential ownership-marker hashing and file-identity checks across prepare/adopt/stop ===
test('F3: ownership-marker bytes are non-self-referential and mismatched/tampered/swapped markers fail at prepare, adopt, and stop',async()=>{
 // Mismatched planned markerSha256 rejected before directory creation
 const fPlan=createTypedHostFixture({planBadMarkerSha:true});
 await fPlan.startSession();
 const wPlan=fPlan.createWorkload();
 await assert.rejects(()=>wPlan.cluster.prepare({deadlineParentMs:fPlan.clock.now()+10000}),/MARKER_PIN/);

 // Tampered marker bytes at prepare rejected
 const fPrep=createTypedHostFixture({tamperMarkerAt:'prepare'});
 await fPrep.startSession();
 await assert.rejects(()=>fPrep.createWorkload().cluster.prepare({deadlineParentMs:fPrep.clock.now()+10000}),/DIR_PROOF/);

 // Tampered marker bytes or swapped fileId at adopt rejected
 for(const [label,opts] of [['tampered bytes at adopt',{tamperMarkerAt:'adopt'}],['swapped fileId at adopt',{swapMarkerFileIdAt:'adopt'}]]){
  const f=createTypedHostFixture(opts);
  await f.startSession();
  await assert.rejects(()=>f.createWorkload().cluster.prepare({deadlineParentMs:f.clock.now()+10000}),/PG_PROOF/,`expected ${label} to fail`);
 }

 // Tampered marker bytes or swapped fileId before destructive stop rejected
 for(const [label,opts] of [['tampered bytes at stop',{tamperMarkerAt:'stop'}],['swapped fileId at stop',{swapMarkerFileIdAt:'stop'}]]){
  const f=createTypedHostFixture(opts);
  await f.startSession();
  const w=f.createWorkload();
  await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
  const res=await w.cleanup({cutoffParentMs:f.clock.now()+4000});
  assert.equal(res.cleanupComplete,false,`expected ${label} to fail cleanup`);
  assert.ok(res.faults.some(x=>/STOP_PROOF/.test(x)),`expected STOP_PROOF fault for ${label}`);
 }
});

test('F3: native C# 5 private-host-v5 builds non-self-referential marker bytes and hashes + checks FileId at prepare, adopt, and stop',()=>{
 const host=readFileSync(HOST_CS_PATH,'utf8');
 assert.match(host,/BuildCanonicalOwnershipMarkerBytes\(/);
 assert.match(host,/"pgcpu1-owned-cluster-marker-v1"/);
 assert.match(host,/VerifyOwnedMarkerOnDisk\(out /);
 assert.match(host,/MARKER_FILE_ID_CHANGED/);
 assert.match(host,/MARKER_BYTES_TAMPERED/);
 assert.match(host,/MARKER_SHA256_MISMATCH/);
 assert.match(host,/MARKER_CONTENT_HASH_MISMATCH/);
 // Ensure marker builder never embeds markerSha256 inside the marker bytes
 const builderMatch=host.match(/BuildCanonicalOwnershipMarkerBytes[\s\S]*?\n  \}/);
 assert.ok(builderMatch,'BuildCanonicalOwnershipMarkerBytes body missing');
 const builderNoComments=builderMatch[0].replace(/\/\/[^\n]*/g,'');
 assert.doesNotMatch(builderNoComments,/markerSha256|OwnedMarkerSha256/);
});

// === F4: Propagate actual Worker nested exit record and real transport pending-RPC state (never default to 0) ===
test('F4: actual nested exit.code=7, missing exit record, wrong exit threadId, pending/unconfirmed RPC, and missing transport snapshot are never defaulted to 0 or accepted',async()=>{
 // Exact Codex counterexample: native-shaped { threadExited: true, exit: { threadId, code: 7, observedParentMs } }
 const f7=createTypedHostFixture({workerExitCode:7,samplerExitCode:7});
 await f7.startSession();
 const w7=f7.createWorkload();
 await w7.cluster.prepare({deadlineParentMs:f7.clock.now()+10000});
 await w7.createLaunch().launch({context:f7.context,ownershipProtocol:'typed-acquisition-v1'});
 const r7=await w7.cleanup({cutoffParentMs:f7.clock.now()+4000});
 assert.equal(r7.cleanupComplete,false);
 assert.equal(r7.scope.heldWorkloadEvidenceConsistent,false);
 assert.equal(r7.scope.unresolvedContainers,1);
 assert.deepEqual(r7.scope.threads.map(t=>t.exitCode),[7,7]);

 // Missing exit record -> exitObserved=false, exitCode=null (NOT 0)
 const fMiss=createTypedHostFixture({missingWorkerExitRecord:true});
 await fMiss.startSession();
 const wMiss=fMiss.createWorkload();
 await wMiss.cluster.prepare({deadlineParentMs:fMiss.clock.now()+10000});
 await wMiss.createLaunch().launch({context:fMiss.context,ownershipProtocol:'typed-acquisition-v1'});
 const rMiss=await wMiss.cleanup({cutoffParentMs:fMiss.clock.now()+4000});
 assert.equal(rMiss.cleanupComplete,false);
 assert.ok(rMiss.scope.threads.every(t=>t.exitObserved===false&&t.exitCode===null));

 // Wrong threadId in exit record -> rejected
 const fTid=createTypedHostFixture({wrongExitThreadId:true});
 await fTid.startSession();
 const wTid=fTid.createWorkload();
 await wTid.cluster.prepare({deadlineParentMs:fTid.clock.now()+10000});
 await wTid.createLaunch().launch({context:fTid.context,ownershipProtocol:'typed-acquisition-v1'});
 const rTid=await wTid.cleanup({cutoffParentMs:fTid.clock.now()+4000});
 assert.equal(rTid.cleanupComplete,false);
 assert.equal(rTid.scope.threads.find(t=>t.role==='sql-worker').exitObserved,false);

 // Pending RPC IDs -> unresolvedRpc=2, rejected
 const fPend=createTypedHostFixture({workerPendingRpcs:[10,11]});
 await fPend.startSession();
 const wPend=fPend.createWorkload();
 await wPend.cluster.prepare({deadlineParentMs:fPend.clock.now()+10000});
 await wPend.createLaunch().launch({context:fPend.context,ownershipProtocol:'typed-acquisition-v1'});
 const rPend=await wPend.cleanup({cutoffParentMs:fPend.clock.now()+4000});
 assert.equal(rPend.cleanupComplete,false);
 assert.equal(rPend.scope.threads.find(t=>t.role==='sql-worker').unresolvedRpc,2);

 // Unconfirmed RPC record -> unresolvedRpc=1, rejected
 const fUnc=createTypedHostFixture({workerUnconfirmedRpc:true});
 await fUnc.startSession();
 const wUnc=fUnc.createWorkload();
 await wUnc.cluster.prepare({deadlineParentMs:fUnc.clock.now()+10000});
 await wUnc.createLaunch().launch({context:fUnc.context,ownershipProtocol:'typed-acquisition-v1'});
 const rUnc=await wUnc.cleanup({cutoffParentMs:fUnc.clock.now()+4000});
 assert.equal(rUnc.cleanupComplete,false);
 assert.equal(rUnc.scope.threads.find(t=>t.role==='sql-worker').unresolvedRpc,1);

 // Missing transport snapshot -> unresolvedRpc=null (NOT 0), rejected
 const fNoSnap=createTypedHostFixture({missingTransportSnapshot:true});
 await fNoSnap.startSession();
 const wNoSnap=fNoSnap.createWorkload();
 await wNoSnap.cluster.prepare({deadlineParentMs:fNoSnap.clock.now()+10000});
 await wNoSnap.createLaunch().launch({context:fNoSnap.context,ownershipProtocol:'typed-acquisition-v1'});
 const rNoSnap=await wNoSnap.cleanup({cutoffParentMs:fNoSnap.clock.now()+4000});
 assert.equal(rNoSnap.cleanupComplete,false);
 assert.ok(rNoSnap.scope.threads.every(t=>t.unresolvedRpc===null&&t.transportEvidenceVerified===false));
});

// === F5: Missing or dirty emergency evidence is NEVER accepted as verified ===
test('F5: plannedEmergency cleanup without required descendant/window/accounting evidence remains unverified and fails cleanup',async()=>{
 // Exact Codex F5 counterexample: cleanup({ plannedEmergency: true }) with no emergency evidence
 const f=createTypedHostFixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const launch=w.createLaunch();
 const owner=new ownerMod.PgCpu1TypedOwnershipV2({context:f.context,now:f.clock.now,ownerPid:42});
 await launch.launch({context:f.context,ownershipProtocol:'typed-acquisition-v1',registerPersistent:(r,b)=>owner.registerPersistent(r,b)});
 const cutoffMs=f.clock.now()+4000;
 owner.freeze(cutoffMs);
 await launch.lockCutoff({cutoffParentMs:cutoffMs});
 const res=await w.cleanup({cutoffParentMs:cutoffMs,plannedEmergency:true});
 assert.equal(res.cleanupComplete,false);
 assert.equal(res.scope.heldWorkloadEvidenceConsistent,false);
 assert.equal(res.scope.unresolvedContainers,1);
 assert.equal(res.scope.emergency.verified,false);
 assert.equal(res.scope.emergency.pending,true);
 assert.equal(res.scope.emergency.proofSha256,null);
 assert.throws(()=>owner.verifyScope(res.scope),/PROOF_CONTEXT|EMERGENCY_PROOF/);
});

test('F5: plannedEmergency joins actual Job accounting (rejects dirty accounting rather than synthesizing zeros) and validates unmodified source frames',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const launch=w.createLaunch();
 await launch.launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
 const trafficStartMs=f.clock.now();
 f.clock.advance(100);
 const fixedDrainMs=f.clock.now();
 f.clock.advance(5);
 const cleanupLockedMs=f.clock.now();
 const cutoffMs=cleanupLockedMs+4000;
 await launch.lockCutoff({cutoffParentMs:cutoffMs});
 f.clock.advance(5);

 // Supply dirty accounting (activeProcesses: 1) — must fail validateAcquisitionEmergencyProof
 const dirtyRes=await w.cleanup({
  cutoffParentMs:cutoffMs,
  plannedEmergency:true,
  emergency:{
   resolveEvidence({emergencyRun,journal}){
    const jSnap=journal.snapshot();
    const pgStartRoot=jSnap.roots.find(r=>r.profile==='pgctl-start');
    const emRoot=emergencyRun.root;
    const descEvidence={
     format:'pgcpu1-descendant-evidence-v1',context:f.acqContext,planSha256:f.p.planSha256,schemaSha256:f.p.schemaSha256,
     traceSha256:'2'.repeat(64),sealQpc:String(BigInt(emRoot.exit.exitQpc)+100n),completedMs:emergencyRun.completedMs+1,
     source:{controllerStopped:true,consumerEof:true,consumerClosed:true,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,consumerStatus:0,unresolvedEvents:0,unknownEvents:0},
     rootLifetimes:jSnap.roots.map(r=>({launchKey:r.launchKey,identity:r.identity,birthQpc:r.createdQpc,exitQpc:r.exitQpc})),
     events:[
      {kind:'start',identity:f.postmasterIdentity,parent:pgStartRoot.identity,qpc:String(BigInt(pgStartRoot.resumeQpc)+1n),uncertaintyQpc:'0'},
      {kind:'exit',identity:f.postmasterIdentity,qpc:f.postmasterExitQpc,uncertaintyQpc:'0'}
     ],
     accounting:jSnap.roots.map(r=>({containerId:r.identity.containerId,totalProcesses:r.profile==='pgctl-start'?2:1,activeProcesses:0,limitViolations:0}))
    };
    const descBytes=enc(descEvidence);
    const descendants=reconcileAcquisitionDescendants({plan:f.binding.plan,journal,evidenceBytes:descBytes,evidenceSha256:sha(descBytes)});
    return {
     descendants,
     window:{trafficStartMs,fixedDrainMs,cleanupLockedMs,cutoffMs},
     traceSha256:descEvidence.traceSha256,
     preparedMs:trafficStartMs-1,
     accounting:{containerId:emRoot.identity.containerId,totalProcesses:1,activeProcesses:1,limitViolations:0}
    };
   }
  }
 });
 assert.equal(dirtyRes.cleanupComplete,false);
 assert.equal(dirtyRes.scope.emergency.verified,false);
 assert.ok(dirtyRes.faults.some(x=>/EXERCISE_ACCOUNTING/.test(x)));
});

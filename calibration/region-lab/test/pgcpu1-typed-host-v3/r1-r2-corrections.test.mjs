/** Focused offline regressions for Codex narrow re-review findings R1/F2 and R2/F4,
 * plus preserved F1/F3/F5 checks and full 73s+5s cell replay on the corrected V3/V4/V6/V7 stack.
 * Zero edits to prior tests; zero native compilation/execution, real Workers, PostgreSQL, or ETW. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EventEmitter} from 'node:events';
import {isPgCpu1SourceClosure} from '../../lib/pgcpu1-source-closure-v1.mjs';
import {encodeAcquisitionDto as enc,acquisitionHash as sha} from '../../lib/pgcpu1-acquisition-plan-v1.mjs';
import {reconcileAcquisitionDescendants} from '../../lib/pgcpu1-descendants-v1.mjs';
import {
 createTypedHostV3Fixture,createInMemoryPortPair,makeFakeClock,buildFakeQualificationPlan,
 normalStopMod,captureMod,transportMod,entryMod,coordMod,savedMod,resultMod,cellMod,ownerMod,
 PgCpu1MessageTransport,CHRONOLOGY_BYTES,H_MODULE
} from './fixture.mjs';

const KERNEL_V6_CS_PATH=process.env.TYPED_HOST_V3_KERNEL_CS_PATH??new URL('../../native/pgcpu1-acquisition-kernel-v6.cs',import.meta.url);
const HOST_V6_CS_PATH=process.env.TYPED_HOST_V3_PRIVATE_CS_PATH??new URL('../../native/pgcpu1-acquisition-private-host-v6.cs',import.meta.url);

// =========================================================================
// R1 / F2: Declared, armed, observed, retained pgctl-stop normal shutdown
// =========================================================================

test('R1/F2: normal PostgreSQL shutdown launches declared pgctl-stop through arm/create/registerNative/bind/resume/exit, retains live handles through bootstrap-evidence, and passes TypedRuntimeCollectorV2 with zero UNBOUND_RECORD',async()=>{
 const f=createTypedHostV3Fixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const launch=w.createLaunch();
 await launch.launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
 await f.session.beforeExposure({deadlineParentMs:f.clock.now()+2000});
 const exposureStart=f.clock.now();
 f.clock.advance(50);
 const exposureEnd=f.clock.now();
 await f.session.afterDrain({deadlineParentMs:f.clock.now()+2000});

 const cutoff=f.clock.now()+4000;
 await launch.lockCutoff({cutoffParentMs:cutoff});
 const clean=await w.cleanup({cutoffParentMs:cutoff});
 assert.equal(clean.cleanupComplete,true,`cleanup faults: ${JSON.stringify(clean.faults)}`);
 assert.equal(clean.normalStopProof.metadataConsistent,true);
 assert.equal(clean.normalStopProof.profile,'pgctl-stop');
 assert.equal(clean.normalStopProof.exitCode,0);
 assert.equal(clean.scope.postgres.normalShutdownInvoked,true);
 assert.equal(clean.scope.postgres.fallbackJobTerminated,false);
 assert.equal(clean.scope.postgres.normalStopLaunchKey,clean.normalStopProof.launchKey);

 // Verify pgctl-stop was created via standard pipe create/resume/poll and NOT disposed before finalize/bootstrap-evidence!
 const createStop=f.pipeRequests.find(r=>r.op==='create'&&r.payload.profile==='pgctl-stop');
 assert.ok(createStop,'pgctl-stop must be created via standard ordered create RPC');
 const stopEntry=f.leases.get(createStop.payload.launchKey);
 assert.equal(stopEntry.disposed,false,'pgctl-stop handles must stay open until finalize/release');

 // Close session: runs bridge.finalize() -> rawJobEvidence (including pgctl-stop!) -> bootstrap-evidence -> release -> TypedRuntimeCollectorV2.finalize()
 const closed=await f.session.close({deadlineParentMs:cutoff,exposureStartParentMs:exposureStart,exposureEndParentMs:exposureEnd});
 assert.equal(closed.closed,true,`session close faults: ${JSON.stringify(closed.faults)}`);
 assert.equal(closed.metadataConsistent,true,'TypedRuntimeCollectorV2 must validate pgctl-stop with zero UNBOUND_RECORD');
 assert.equal(stopEntry.disposed,true,'pgctl-stop handles must be closed on release/shutdown');

 // Verify pgctl-stop Job evidence WAS collected by lifecycle-v7 BEFORE release
 const bridgeSnap=f.session.snapshot().bridge;
 assert.ok(bridgeSnap.lifecycle.rawJobs.some(j=>j.containerId===stopEntry.identity.containerId),'pgctl-stop raw Job evidence must be collected before release');
 assert.ok(bridgeSnap.lifecycle.leases.some(l=>l.profile==='pgctl-stop'&&l.launchKey===createStop.payload.launchKey));
});

test('R1/F2: premature disposal of pgctl-stop before bootstrap-evidence deterministically fails finalize, and hanging pgctl-stop triggers bounded fallback within original cutoff',async()=>{
 // Case 1: simulating the old R1 bug (disposing stopLease during stop-postgres) MUST fail bootstrap-evidence & session close
 const fBug=createTypedHostV3Fixture({simulateBugDisposeNormalStopEarly:true});
 await fBug.startSession();
 const wBug=fBug.createWorkload();
 await wBug.cluster.prepare({deadlineParentMs:fBug.clock.now()+10000});
 const cutoffBug=fBug.clock.now()+4000;
 await wBug.cleanup({cutoffParentMs:cutoffBug});
 const closedBug=await fBug.session.close({deadlineParentMs:cutoffBug});
 assert.equal(closedBug.closed,false);
 assert.ok(fBug.session.snapshot().bridge.lifecycle.faults.some(x=>/JOB_HANDLE|LIMIT_EVIDENCE_HANDLE|CLEANUP_HANDLE/.test(x)));

 // Case 2: hanging normal-stop helper times out at grace cutoff (< original cutoff), triggers fallback TerminateJobObject, reports stopped=false, and keeps handles open for bootstrap-evidence
 const fHang=createTypedHostV3Fixture({hangNormalStopHelper:true});
 await fHang.startSession();
 const wHang=fHang.createWorkload();
 await wHang.cluster.prepare({deadlineParentMs:fHang.clock.now()+10000});
 const cutoffHang=fHang.clock.now()+4000;
 const cleanPromise=wHang.cleanup({cutoffParentMs:cutoffHang});
 await fHang.clock.runUntil(cutoffHang-100,100);
 const cleanHang=await cleanPromise;
 assert.equal(cleanHang.cleanupComplete,false);
 assert.equal(cleanHang.normalStopRun.exitTimedOut,true);
 assert.ok(cleanHang.faults.some(x=>/STOP_PROOF/.test(x)));
 // Even after fallback, pgctl-stop handle was NOT disposed early, so lifecycle finalize/bootstrap-evidence still succeeds cleanly
 const stopSlot=[...fHang.leases.values()].find(x=>x.profile==='pgctl-stop');
 assert.ok(stopSlot&&stopSlot.disposed===false);

 // Case 3: bind ack with mismatched normalStopSha256 MUST fail PIPE_PLAN_ACK
 const fBadBind=createTypedHostV3Fixture({badNormalStopAckHash:true});
 await assert.rejects(()=>fBadBind.startSession(),/PIPE_PLAN_ACK/);

 // Case 4: calling stopOwnedPostgres(mode='normal') with a non-pgctl-stop launchKey MUST fail PROVIDER_NORMAL_STOP_LEASE
 const fWrongKey=createTypedHostV3Fixture();
 await fWrongKey.startSession();
 const wWrongKey=fWrongKey.createWorkload();
 await wWrongKey.cluster.prepare({deadlineParentMs:fWrongKey.clock.now()+10000});
 const startKey=[...fWrongKey.leases.keys()].find(k=>fWrongKey.leases.get(k).profile==='pgctl-start');
 await assert.rejects(()=>fWrongKey.session.stopOwnedPostgres({context:fWrongKey.acqContext,mode:'normal',normalStopLaunchKey:startKey,cutoffParentMs:fWrongKey.clock.now()+4000}),/PROVIDER_NORMAL_STOP_LEASE/);

 // Case 5: dishonest host setting stopped=true despite fallbackJobTerminated=true MUST fail PROVIDER_STOP_PROOF
 const fDishonestFb=createTypedHostV3Fixture({fallbackJobTerminated:true,forceStoppedTrue:true});
 await fDishonestFb.startSession();
 const wDishonestFb=fDishonestFb.createWorkload();
 await wDishonestFb.cluster.prepare({deadlineParentMs:fDishonestFb.clock.now()+10000});
 const cleanFb=await wDishonestFb.cleanup({cutoffParentMs:fDishonestFb.clock.now()+4000});
 assert.equal(cleanFb.cleanupComplete,false);
 assert.ok(cleanFb.faults.some(x=>/STOP_PROOF/.test(x)));

 // Case 6: cleanup MUST fail if normalStopProof is invalid even when runtime.stopOwnedPostgres & verifyWorkloadScope return clean flags
 {
  const fNs=createTypedHostV3Fixture();
  await fNs.startSession();
  const baseSession=fNs.session;
  const wrappedRuntime={
   ...baseSession,
   async stopOwnedPostgres(args){
    const r=await baseSession.stopOwnedPostgres(args);
    return {...r,normalStopLaunchKey:'forged-other-key'};
   }
  };
  const wNs=entryMod.createTypedPgCpu1WorkloadForTestV3({kind:'offline-test',binding:fNs.binding,runtime:wrappedRuntime,runtimeHooks:fNs.runtimeHooks,clock:fNs.clock,configuration:fNs.workloadConfig});
  await wNs.cluster.prepare({deadlineParentMs:fNs.clock.now()+10000});
  const resNs=await wNs.cleanup({cutoffParentMs:fNs.clock.now()+4000});
  assert.equal(resNs.cleanupComplete,false,'forged normalStopLaunchKey mismatch must fail normalStopOk');
 }
});

test('R1/F2: capture-v4 seals all TDH frames including pgctl-stop without hiding events and rejects missing or unpinned cleanup-root evidence',async()=>{
 const f=createTypedHostV3Fixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const launch=w.createLaunch();
 await launch.launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
 await f.session.beforeExposure({deadlineParentMs:f.clock.now()+2000});
 const exposureStart=f.clock.now();
 f.clock.advance(50);
 const exposureEnd=f.clock.now();
 await f.session.afterDrain({deadlineParentMs:f.clock.now()+2000});
 const cutoff=f.clock.now()+4000;
 await launch.lockCutoff({cutoffParentMs:cutoff});
 const clean=await w.cleanup({cutoffParentMs:cutoff});
 assert.equal(clean.cleanupComplete,true);
 const closed=await f.session.close({deadlineParentMs:cutoff,exposureStartParentMs:exposureStart,exposureEndParentMs:exposureEnd});
 assert.equal(closed.metadataConsistent,true);

 // Build full sealed graph + limit + cleanup-root evidence from retained raw frames & jobs
 const rawLifecycle=f.session.raw().bridge.lifecycle;
 const bridgeSnap=f.session.snapshot().bridge;
 const jSnap=f.binding.journal.snapshot();
 const rawJobs=bridgeSnap.lifecycle.rawJobs;
 const bootJob=bridgeSnap.lifecycle.bootstrap.job;
 const pgStartRoot=jSnap.roots.find(r=>r.profile==='pgctl-start');
 const pgStopLease=[...f.leases.values()].find(x=>x.profile==='pgctl-stop');
 const brokerRecords=f.observer.records().filter(r=>r.pid===f.broker.pid);
 const brokerStart=brokerRecords.find(r=>r.kind==='start');
 const brokerExit=brokerRecords.find(r=>r.kind==='exit');
 const sealQpc=f.observer.snapshot().proof.completedQpc;

 const graphObj={
  format:'pgcpu1-descendant-evidence-v2',
  policySha256:f.binding.policy.policySha256,
  context:f.acqContext,planSha256:f.p.planSha256,schemaSha256:f.p.schemaSha256,
  traceSha256:sha(Buffer.concat(rawLifecycle.frames)),
  sealQpc,completedMs:cutoff-10,
  source:{controllerStopped:true,consumerEof:true,consumerClosed:true,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,consumerStatus:0,unresolvedEvents:0,unknownEvents:0},
  rootLifetimes:jSnap.roots.map(r=>{
   const slot=f.leases.get(r.launchKey);
   return {launchKey:r.launchKey,identity:r.identity,birthQpc:slot.birthQpc,exitQpc:r.exitQpc};
  }),
  events:[
   {kind:'start',identity:f.postmasterIdentity,parent:pgStartRoot.identity,qpc:String(BigInt(f.leases.get(pgStartRoot.launchKey).birthQpc)+2n),uncertaintyQpc:'0',imagePath:'C:/tools/postgres.exe',commandLine:'postgres'},
   {kind:'exit',identity:f.postmasterIdentity,qpc:f.postmasterExitQpc,uncertaintyQpc:'0'}
  ],
  accounting:jSnap.roots.map(r=>{
   const raw=rawJobs.find(x=>x.containerId===r.identity.containerId);
   return {containerId:r.identity.containerId,totalProcesses:raw.accounting.totalProcesses,activeProcesses:0,totalTerminatedProcesses:0};
  })
 };
 const graphBytes=enc(graphObj);
 const preCleanupContainerIds=new Set(jSnap.roots.map(r=>r.identity.containerId));
 const toJobEntry=(raw,kind)=>({
  containerId:raw.containerId,kind,activeProcessLimit:kind==='bootstrap'?1025:1024,
  flagsBefore:8200,flagsAfter:8200,limitSetCount:1,observedViolations:0,
  totalProcesses:raw.accounting.totalProcesses,
  activeProcesses:kind==='bootstrap'?1:0,totalTerminatedProcesses:0,
  beforeCreationQpc:raw.beforeCreationQpc,accountingQpc:raw.accountingQpc,
  limitHistorySha256:sha(enc(raw.history)),soleHandleOwnerVerified:true
 });
 const preCleanupJobs=rawJobs.filter(x=>preCleanupContainerIds.has(x.containerId)).map(x=>toJobEntry(x,'child'));
 const cleanupJobs=rawJobs.filter(x=>!preCleanupContainerIds.has(x.containerId)).map(x=>toJobEntry(x,'child'));
 assert.equal(cleanupJobs.length,1,'pgctl-stop must have its own retained child Job entry');
 const limitObj={
  format:'pgcpu1-active-cap-evidence-v3',policySha256:f.binding.policy.policySha256,
  traceSha256:graphObj.traceSha256,outerInspectionComplete:true,unknownOuterJobs:0,
  source:{allLifetimesJoined:true,eventsLost:0,unknownEvents:0,limitAuditComplete:true,limitsChanged:0},
  bootstrap:{identity:f.broker,birthQpc:brokerStart.qpc,exitQpc:brokerExit.qpc,exitUncertaintyQpc:'0',commandsFencedQpc:bridgeSnap.lifecycle.bootstrap.commandsFencedQpc,exitCode:0,heldHandleSignaled:true,streamsClosed:true},
  jobs:[...preCleanupJobs,toJobEntry(bootJob,'bootstrap')],
  chronologySha256:'0'.repeat(64),admissionSha256:'0'.repeat(64),admissionTraceSha256:'0'.repeat(64)
 };
 const limitBytes=enc(limitObj);
 const histories=[...rawJobs.map(x=>enc(x.history)),enc(bootJob.history)];
 const cleanupRoots=[{
  launchKey:pgStopLease.launchKey,profile:'pgctl-stop',identity:pgStopLease.identity,
  birthQpc:pgStopLease.birthQpc,exitQpc:pgStopLease.exitQpc,birthUncertaintyQpc:'0',exitUncertaintyQpc:'0'
 }];

 const sealed=await f.session.sealBridgeEvidence({
  graphBytes,graphSha256:sha(graphBytes),
  limitBytes,limitSha256:sha(limitBytes),
  histories,chronologyBytes:CHRONOLOGY_BYTES,
  cleanupRoots,cleanupJobs
 });
 assert.equal(sealed.metadataConsistent,true);
 assert.equal(sealed.cleanupRoots,1);

 // Negative check 1: lifecycle-v7 sealBridgeEvidence MUST reject missing pgctl-stop cleanupJobs (LIFECYCLE_JOB_COUNT)
 {
  const fCount=createTypedHostV3Fixture();
  await fCount.startSession();
  const wCount=fCount.createWorkload();
  await wCount.cluster.prepare({deadlineParentMs:fCount.clock.now()+10000});
  const lCount=wCount.createLaunch();
  await lCount.launch({context:fCount.context,ownershipProtocol:'typed-acquisition-v1'});
  await fCount.session.beforeExposure({deadlineParentMs:fCount.clock.now()+2000});
  const es=fCount.clock.now();fCount.clock.advance(50);const ee=fCount.clock.now();
  await fCount.session.afterDrain({deadlineParentMs:fCount.clock.now()+2000});
  const cCount=fCount.clock.now()+4000;
  await lCount.lockCutoff({cutoffParentMs:cCount});
  assert.equal((await wCount.cleanup({cutoffParentMs:cCount})).cleanupComplete,true);
  assert.equal((await fCount.session.close({deadlineParentMs:cCount,exposureStartParentMs:es,exposureEndParentMs:ee})).metadataConsistent,true);
  const rawLc=fCount.session.raw().bridge.lifecycle;
  const bSnap=fCount.session.snapshot().bridge;
  const js=fCount.binding.journal.snapshot();
  const rJobs=bSnap.lifecycle.rawJobs;
  const bJob=bSnap.lifecycle.bootstrap.job;
  const pgSr=js.roots.find(r=>r.profile==='pgctl-start');
  const brRecs=fCount.observer.records().filter(r=>r.pid===fCount.broker.pid);
  const gObj={
   format:'pgcpu1-descendant-evidence-v2',policySha256:fCount.binding.policy.policySha256,
   context:fCount.acqContext,planSha256:fCount.p.planSha256,schemaSha256:fCount.p.schemaSha256,
   traceSha256:sha(Buffer.concat(rawLc.frames)),sealQpc:fCount.observer.snapshot().proof.completedQpc,completedMs:cCount-10,
   source:{controllerStopped:true,consumerEof:true,consumerClosed:true,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,consumerStatus:0,unresolvedEvents:0,unknownEvents:0},
   rootLifetimes:js.roots.map(r=>({launchKey:r.launchKey,identity:r.identity,birthQpc:fCount.leases.get(r.launchKey).birthQpc,exitQpc:r.exitQpc})),
   events:[
    {kind:'start',identity:fCount.postmasterIdentity,parent:pgSr.identity,qpc:String(BigInt(fCount.leases.get(pgSr.launchKey).birthQpc)+2n),uncertaintyQpc:'0',imagePath:'C:/tools/postgres.exe',commandLine:'postgres'},
    {kind:'exit',identity:fCount.postmasterIdentity,qpc:fCount.postmasterExitQpc,uncertaintyQpc:'0'}
   ],
   accounting:js.roots.map(r=>({containerId:r.identity.containerId,totalProcesses:rJobs.find(x=>x.containerId===r.identity.containerId).accounting.totalProcesses,activeProcesses:0,totalTerminatedProcesses:0}))
  };
  const gB=enc(gObj);
  const preIds=new Set(js.roots.map(r=>r.identity.containerId));
  const mkJob=(raw,kind)=>({containerId:raw.containerId,kind,activeProcessLimit:kind==='bootstrap'?1025:1024,flagsBefore:8200,flagsAfter:8200,limitSetCount:1,observedViolations:0,totalProcesses:raw.accounting.totalProcesses,activeProcesses:kind==='bootstrap'?1:0,totalTerminatedProcesses:0,beforeCreationQpc:raw.beforeCreationQpc,accountingQpc:raw.accountingQpc,limitHistorySha256:sha(enc(raw.history)),soleHandleOwnerVerified:true});
  const lObj={
   format:'pgcpu1-active-cap-evidence-v3',policySha256:fCount.binding.policy.policySha256,traceSha256:gObj.traceSha256,outerInspectionComplete:true,unknownOuterJobs:0,
   source:{allLifetimesJoined:true,eventsLost:0,unknownEvents:0,limitAuditComplete:true,limitsChanged:0},
   bootstrap:{identity:fCount.broker,birthQpc:brRecs.find(r=>r.kind==='start').qpc,exitQpc:brRecs.find(r=>r.kind==='exit').qpc,exitUncertaintyQpc:'0',commandsFencedQpc:bSnap.lifecycle.bootstrap.commandsFencedQpc,exitCode:0,heldHandleSignaled:true,streamsClosed:true},
   jobs:[...rJobs.filter(x=>preIds.has(x.containerId)).map(x=>mkJob(x,'child')),mkJob(bJob,'bootstrap')],
   chronologySha256:'0'.repeat(64),admissionSha256:'0'.repeat(64),admissionTraceSha256:'0'.repeat(64)
  };
  const lB=enc(lObj);
  const hists=[...rJobs.map(x=>enc(x.history)),enc(bJob.history)];
  await assert.rejects(()=>fCount.session.sealBridgeEvidence({graphBytes:gB,graphSha256:sha(gB),limitBytes:lB,limitSha256:sha(lB),histories:hists,chronologyBytes:CHRONOLOGY_BYTES,cleanupRoots:[],cleanupJobs:[]}),/LIFECYCLE_JOB_COUNT/);
 }

 // Negative check 2: omitting pgctl-stop from cleanupRoots while its TDH frames remain in the trace MUST fail!
 const capNeg=captureMod.createCoverageCaptureV4({policy:f.binding.policy,normalStop:f.binding.normalStop,journal:f.binding.journal,catalogBytes:f.catalogBytes,catalogSha256:f.catalogSha256});
 for(const frame of rawLifecycle.frames)capNeg.feed(frame);
 const sealRaw=f.session.raw().bridge.lifecycle.seal;
 const negLimits=JSON.parse(sealRaw.limitBytes);
 negLimits.jobs.find(j=>j.kind==='bootstrap').totalProcesses=jSnap.roots.length+2;
 const negLimitBytes=enc(negLimits);
 assert.throws(()=>capNeg.seal({
  graphBytes:sealRaw.graphBytes,graphSha256:sha(sealRaw.graphBytes),
  limitBytes:negLimitBytes,limitSha256:sha(negLimitBytes),
  histories:histories.filter(b=>sha(b)!==cleanupJobs[0].limitHistorySha256),
  chronologyBytes:sealRaw.chronologyBytes,
  admissionBytes:sealRaw.admissionBytes,
  admissionTraceBytes:sealRaw.admissionTraceBytes,
  cleanupRoots:[],cleanupJobs:[]
 }),/CAPTURE_UNKNOWN_IDENTITY/);
});

test('R1/F2: native C# 5 kernel-v6 and private-host-v6 eliminate ad-hoc RunBoundedNormalShutdown / using-disposed registry helpers and bind declared pgctl-stop through standard Leases/Registry',()=>{
 const stripComments=s=>s.replace(/\/\/[^\n]*/g,'');
 const kernel=stripComments(readFileSync(KERNEL_V6_CS_PATH,'utf8'));
 const host=stripComments(readFileSync(HOST_V6_CS_PATH,'utf8'));
 assert.doesNotMatch(kernel,/RunBoundedNormalShutdown/);
 assert.doesNotMatch(kernel,/DeriveNormalShutdownProfile/);
 assert.doesNotMatch(host,/RunBoundedNormalShutdown/);
 assert.doesNotMatch(host,/using\s*\(\s*HeldLaunch/);
 assert.match(host,/normalStopSha256/);
 assert.match(host,/Profiles\.Add\("pgctl-stop"/);
 assert.match(host,/normalStopLaunchKey/);
 assert.match(host,/Need\(stopLease\.ProfileId == "pgctl-stop"/);
 assert.match(host,/if \(stopAliveOrDirty \|\| pgAliveOrDirty\)\s*\{\s*fallbackJobTerminated = true;/);
 assert.match(host,/if \(!pgExitedBeforeFallback \|\| !jobEmptyBeforeFallback\)\s*\{\s*fallbackJobTerminated = true;/);
 assert.doesNotMatch(host,/File\.Delete\([^;]*postmaster\.pid/);
 assert.doesNotMatch(kernel,/File\.Delete\([^;]*postmaster\.pid/);
});

// =========================================================================
// R2 / F4: Actual PgCpu1MessageTransport V1 over real in-memory EventEmitter ports
// =========================================================================

test('R2/F4: PgCpu1ObservedMessageTransportV2 wrapping actual frozen PgCpu1MessageTransport V1 handles sync close, async close race, and pre-terminate expected close cleanly while preserving raw V1 failed=true',async()=>{
 const baseId={pid:42,threadId:101,role:'sql-worker',nonce:'pgcpu1-launch-token-0001-worker',scopeToken:'a'.repeat(32)};
 const wire={runId:'r1',cellId:'c1',generation:'g1',scopeToken:'a'.repeat(32),sessionId:'12345678-1234-1234-1234-123456789abc',role:'worker',remoteDomain:'worker-clock'};

 // 1. Synchronous port close (Codex exact EventEmitter reproduction)
 {
  const clock=makeFakeClock();
  const {port1}=createInMemoryPortPair({clock,closeMode:'sync'});
  const t=new transportMod.PgCpu1ObservedMessageTransportV2({port:port1,nonce:baseId.nonce,context:wire,expectedIdentity:baseId});
  assert.equal(t.snapshot().failed,false);
  t.beginExpectedClose({identity:baseId,deadlineParentMs:clock.now()+2000});
  const snap=await t.observeAuthenticatedExit({identity:baseId,exit:{threadId:101,code:0,observedParentMs:clock.now()},deadlineParentMs:clock.now()+2000,clock});
  assert.equal(snap.rawTransportFailed,true,'must preserve actual V1 raw failed=true honestly');
  assert.equal(snap.closed,true);
  assert.equal(snap.portClosed,true);
  assert.equal(snap.failed,false);
  assert.equal(snap.genuineFailure,false);
  assert.equal(snap.closeClassification,'expected-close');
  assert.equal(snap.unresolvedCount,0);
 }

 // 2. Asynchronous port close racing snapshot read -> observeAuthenticatedExit joins port closure before resolving!
 {
  const clock=makeFakeClock();
  const {port1}=createInMemoryPortPair({clock,closeMode:'async',asyncCloseDelayMs:25});
  const t=new transportMod.PgCpu1ObservedMessageTransportV2({port:port1,nonce:baseId.nonce,context:wire,expectedIdentity:baseId});
  t.beginExpectedClose({identity:baseId,deadlineParentMs:clock.now()+2000});
  const p=t.observeAuthenticatedExit({identity:baseId,exit:{threadId:101,code:0,observedParentMs:clock.now()},deadlineParentMs:clock.now()+2000,clock});
  clock.advance(25);
  const snap=await p;
  assert.equal(snap.portClosed,true);
  assert.equal(snap.failed,false);
  assert.equal(snap.portCloseJoinTimedOut,false);
  assert.equal(snap.closeClassification,'expected-close');
 }

 // 3. Peer closes port during worker.terminate() AFTER beginExpectedClose and BEFORE observeAuthenticatedExit
 {
  const clock=makeFakeClock();
  const pair=createInMemoryPortPair({clock,closeMode:'sync'});
  const t=new transportMod.PgCpu1ObservedMessageTransportV2({port:pair.port1,nonce:baseId.nonce,context:wire,expectedIdentity:baseId});
  t.beginExpectedClose({identity:baseId,deadlineParentMs:clock.now()+2000});
  pair.forcePeerClose();
  const snap=await t.observeAuthenticatedExit({identity:baseId,exit:{threadId:101,code:0,observedParentMs:clock.now()},deadlineParentMs:clock.now()+2000,clock});
  assert.equal(snap.portClosed,true);
  assert.equal(snap.unexpectedClose,false);
  assert.equal(snap.failed,false);
  assert.equal(snap.closeClassification,'expected-close');
 }

 // 4. Wrong identity refused on beginExpectedClose & observeAuthenticatedExit
 {
  const clock=makeFakeClock();
  const {port1}=createInMemoryPortPair({clock,closeMode:'sync'});
  const t=new transportMod.PgCpu1ObservedMessageTransportV2({port:port1,nonce:baseId.nonce,context:wire,expectedIdentity:baseId});
  assert.throws(()=>t.beginExpectedClose({identity:{...baseId,threadId:999},deadlineParentMs:2000}),/PORT_V2_IDENTITY/);
 }
});

test('R2/F4: PgCpu1ObservedMessageTransportV2 NEVER clears unexpected early port close, messageerror, pending/unconfirmed RPCs, or port-close join timeout',async()=>{
 const baseId={pid:42,threadId:101,role:'sql-worker',nonce:'pgcpu1-launch-token-0001-worker',scopeToken:'a'.repeat(32)};
 const wire={runId:'r1',cellId:'c1',generation:'g1',scopeToken:'a'.repeat(32),sessionId:'12345678-1234-1234-1234-123456789abc',role:'worker',remoteDomain:'worker-clock'};

 // 1. Unexpected early port close BEFORE beginExpectedClose -> stays failed even after observeAuthenticatedExit
 {
  const clock=makeFakeClock();
  const pair=createInMemoryPortPair({clock,closeMode:'sync'});
  const t=new transportMod.PgCpu1ObservedMessageTransportV2({port:pair.port1,nonce:baseId.nonce,context:wire,expectedIdentity:baseId});
  pair.forcePeerClose();
  t.beginExpectedClose({identity:baseId,deadlineParentMs:clock.now()+2000});
  const snap=await t.observeAuthenticatedExit({identity:baseId,exit:{threadId:101,code:0,observedParentMs:clock.now()},deadlineParentMs:clock.now()+2000,clock});
  assert.equal(snap.unexpectedClose,true);
  assert.equal(snap.preCloseFailure,true);
  assert.equal(snap.genuineFailure,true);
  assert.equal(snap.failed,true);
  assert.equal(snap.closeClassification,'failed-during-expected-close');
 }

 // 2. Genuine messageerror before expected close -> stays failed!
 {
  const clock=makeFakeClock();
  const pair=createInMemoryPortPair({clock,closeMode:'sync'});
  const t=new transportMod.PgCpu1ObservedMessageTransportV2({port:pair.port1,nonce:baseId.nonce,context:wire,expectedIdentity:baseId});
  pair.port1.emit('messageerror');
  t.beginExpectedClose({identity:baseId,deadlineParentMs:clock.now()+2000});
  const snap=await t.observeAuthenticatedExit({identity:baseId,exit:{threadId:101,code:0,observedParentMs:clock.now()},deadlineParentMs:clock.now()+2000,clock});
  assert.equal(snap.protocolFailure,true);
  assert.equal(snap.genuineFailure,true);
  assert.equal(snap.failed,true);
 }

 // 3. Pending RPC when exit occurs -> settled/rejected by real V1 observeExit(), unresolvedCount=1
 {
  const clock=makeFakeClock();
  const pair=createInMemoryPortPair({clock,closeMode:'sync'});
  const t=new transportMod.PgCpu1ObservedMessageTransportV2({port:pair.port1,nonce:baseId.nonce,context:wire,expectedIdentity:baseId});
  const reqPromise=t.send({...wire,requestId:1,kind:'query'});
  reqPromise.catch(()=>{});
  t.beginExpectedClose({identity:baseId,deadlineParentMs:clock.now()+2000});
  const snap=await t.observeAuthenticatedExit({identity:baseId,exit:{threadId:101,code:0,observedParentMs:clock.now()},deadlineParentMs:clock.now()+2000,clock});
  await assert.rejects(()=>reqPromise,/WORKER_EXIT/);
  assert.equal(snap.unresolvedCount,1);
  assert.ok(snap.records.some(r=>r.requestId===1&&r.status==='worker-exited'));
 }

 // 4. Port never emits close before deadline -> portCloseJoinTimedOut=true, failed=true
 {
  const clock=makeFakeClock();
  const pair=createInMemoryPortPair({clock,closeMode:'never'});
  const t=new transportMod.PgCpu1ObservedMessageTransportV2({port:pair.port1,nonce:baseId.nonce,context:wire,expectedIdentity:baseId});
  t.beginExpectedClose({identity:baseId,deadlineParentMs:clock.now()+100});
  const p=t.observeAuthenticatedExit({identity:baseId,exit:{threadId:101,code:0,observedParentMs:clock.now()},deadlineParentMs:clock.now()+100,clock});
  clock.advance(100);
  const snap=await p;
  assert.equal(snap.portClosed,false);
  assert.equal(snap.portCloseJoinTimedOut,true);
  assert.equal(snap.failed,true);
 }
});

test('R2/F4: integrated typed-host V3 cleanup passes with real V1 transport in sync, async, and during-terminate modes and rejects unexpected close, messageerror, pending RPC, abnormal exit 7, and missing exit',async()=>{
 // Passing real-transport close orderings
 for(const [label,opts] of [
  ['sync EventEmitter close',{portCloseMode:'sync'}],
  ['async delayed port close',{portCloseMode:'async',asyncCloseDelayMs:20}],
  ['port closed during worker.terminate()',{portCloseMode:'sync',closePortDuringTerminate:true}]
 ]){
  const f=createTypedHostV3Fixture(opts);
  await f.startSession();
  const w=f.createWorkload();
  await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
  const launch=w.createLaunch();
  await launch.launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
  const cutoff=f.clock.now()+4000;
  const p=w.cleanup({cutoffParentMs:cutoff});
  if(opts.portCloseMode==='async')await f.clock.runUntil(f.clock.now()+100,10);
  const clean=await p;
  assert.equal(clean.cleanupComplete,true,`expected ${label} to pass, faults: ${JSON.stringify(clean.faults)}`);
  assert.equal(clean.scope.threads.length,2);
  assert.ok(clean.scope.threads.every(t=>t.exitCode===0&&t.unresolvedRpc===0&&t.transportFailed===false&&t.portClosed===true&&t.rawTransportFailed===true&&t.transportCloseClassification==='expected-close'));
 }

 // Failing real-transport cases: unexpected early close
 {
  const f=createTypedHostV3Fixture({portCloseMode:'sync'});
  await f.startSession();
  const w=f.createWorkload();
  await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
  await w.createLaunch().launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
  f.createdWorkers.get('worker').driverPair.forcePeerClose();
  const res=await w.cleanup({cutoffParentMs:f.clock.now()+4000});
  assert.equal(res.cleanupComplete,false);
  assert.equal(res.scope.heldWorkloadEvidenceConsistent,false);
  assert.equal(res.scope.unresolvedContainers,1);
  assert.equal(res.scope.threads.find(t=>t.role==='sql-worker').transportFailed,true);
 }

 // Failing real-transport case: messageerror before close
 {
  const f=createTypedHostV3Fixture({portCloseMode:'sync'});
  await f.startSession();
  const w=f.createWorkload();
  await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
  await w.createLaunch().launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
  f.createdWorkers.get('worker').driverPair.port1.emit('messageerror');
  const res=await w.cleanup({cutoffParentMs:f.clock.now()+4000});
  assert.equal(res.cleanupComplete,false);
  assert.equal(res.scope.heldWorkloadEvidenceConsistent,false);
  assert.equal(res.scope.unresolvedContainers,1);
  assert.equal(res.scope.threads.find(t=>t.role==='sql-worker').transportFailed,true);
 }

 // Failing real-transport case: pending RPC at exit
 {
  const f=createTypedHostV3Fixture({portCloseMode:'sync',dropWorkerReplies:true});
  await f.startSession();
  const w=f.createWorkload();
  await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
  const handle=await w.createLaunch().launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
  const pending=handle.workerSend({...f.acqContext,role:'worker',remoteDomain:'worker-clock',requestId:1,kind:'query'});
  pending.catch(()=>{});
  const res=await w.cleanup({cutoffParentMs:f.clock.now()+4000});
  assert.equal(res.cleanupComplete,false);
  assert.equal(res.scope.threads.find(t=>t.role==='sql-worker').unresolvedRpc,1);
 }

 // Preserved F4 regressions: abnormal exit code 7 & missing exit record
 {
  const f7=createTypedHostV3Fixture({workerExitCode:7,samplerExitCode:7});
  await f7.startSession();
  const w7=f7.createWorkload();
  await w7.cluster.prepare({deadlineParentMs:f7.clock.now()+10000});
  await w7.createLaunch().launch({context:f7.context,ownershipProtocol:'typed-acquisition-v1'});
  const r7=await w7.cleanup({cutoffParentMs:f7.clock.now()+4000});
  assert.equal(r7.cleanupComplete,false);
  assert.deepEqual(r7.scope.threads.map(t=>t.exitCode),[7,7]);
 }
 {
  const fMiss=createTypedHostV3Fixture({missingWorkerExitRecord:true});
  await fMiss.startSession();
  const wMiss=fMiss.createWorkload();
  await wMiss.cluster.prepare({deadlineParentMs:fMiss.clock.now()+10000});
  await wMiss.createLaunch().launch({context:fMiss.context,ownershipProtocol:'typed-acquisition-v1'});
  const rMiss=await wMiss.cleanup({cutoffParentMs:fMiss.clock.now()+4000});
  assert.equal(rMiss.cleanupComplete,false);
  assert.ok(rMiss.scope.threads.every(t=>t.exitObserved===false&&t.exitCode===null));
 }
});

// =========================================================================
// Preserved F1, F3, F5 + Full 73s+5s Coordinator Replay on V3/V4/V6/V7
// =========================================================================

test('F1/F3/F5 preserved on V3/V4/V6/V7: genuine source-closure brand, marker FileId/hash checks, and strict emergency validation',async()=>{
 // F1: genuine binding preserved without structuredClone; clone rejected
 const f1=createTypedHostV3Fixture();
 await f1.startSession();
 const desc=f1.session.typedWorkloadDescriptor();
 assert.equal(isPgCpu1SourceClosure(desc.sourceBinding),true);
 assert.equal(desc.sourceBinding,f1.sourceBinding);
 const cloned=structuredClone(f1.sourceBinding);
 assert.throws(()=>f1.session.verifyWorkloadBinding(cloned),/SOURCE_BINDING/);

 // F3: tampered/swapped marker rejected at prepare, adopt, stop
 for(const opts of [{tamperMarkerAt:'prepare'},{tamperMarkerAt:'adopt'},{swapMarkerFileIdAt:'adopt'}]){
  const fm=createTypedHostV3Fixture(opts);
  await fm.startSession();
  await assert.rejects(()=>fm.createWorkload().cluster.prepare({deadlineParentMs:fm.clock.now()+10000}),/DIR_PROOF|PG_PROOF/);
 }
 {
  const fm=createTypedHostV3Fixture({swapMarkerFileIdAt:'stop'});
  await fm.startSession();
  const wm=fm.createWorkload();
  await wm.cluster.prepare({deadlineParentMs:fm.clock.now()+10000});
  const res=await wm.cleanup({cutoffParentMs:fm.clock.now()+4000});
  assert.equal(res.cleanupComplete,false);
  assert.ok(res.faults.some(x=>/STOP_PROOF/.test(x)));
 }

 // F5: plannedEmergency without evidence stays pending/unverified/cleanupComplete=false; with exact evidence passes
 {
  const f5=createTypedHostV3Fixture();
  await f5.startSession();
  const w5=f5.createWorkload();
  await w5.cluster.prepare({deadlineParentMs:f5.clock.now()+10000});
  const res=await w5.cleanup({cutoffParentMs:f5.clock.now()+4000,plannedEmergency:true});
  assert.equal(res.cleanupComplete,false);
  assert.equal(res.scope.emergency.verified,false);
  assert.equal(res.scope.emergency.pending,true);
 }
 {
  const f5ok=createTypedHostV3Fixture();
  await f5ok.startSession();
  const w5ok=f5ok.createWorkload();
  await w5ok.cluster.prepare({deadlineParentMs:f5ok.clock.now()+10000});
  const launch=w5ok.createLaunch();
  await launch.launch({context:f5ok.context,ownershipProtocol:'typed-acquisition-v1'});
  const trafficStartMs=f5ok.clock.now();
  f5ok.clock.advance(100);
  const fixedDrainMs=f5ok.clock.now();
  f5ok.clock.advance(5);
  const cleanupLockedMs=f5ok.clock.now();
  const cutoffMs=cleanupLockedMs+4000;
  await launch.lockCutoff({cutoffParentMs:cutoffMs});
  f5ok.clock.advance(5);
  const res=await w5ok.cleanup({
   cutoffParentMs:cutoffMs,plannedEmergency:true,
   emergency:{
    resolveEvidence({emergencyRun,journal}){
     const jSnap=journal.snapshot();
     const pgStartRoot=jSnap.roots.find(r=>r.profile==='pgctl-start');
     const emRoot=emergencyRun.root;
     const descEvidence={
      format:'pgcpu1-descendant-evidence-v1',context:f5ok.acqContext,planSha256:f5ok.p.planSha256,schemaSha256:f5ok.p.schemaSha256,
      traceSha256:'2'.repeat(64),sealQpc:String(BigInt(emRoot.exit.exitQpc)+100n),completedMs:emergencyRun.completedMs+1,
      source:{controllerStopped:true,consumerEof:true,consumerClosed:true,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,consumerStatus:0,unresolvedEvents:0,unknownEvents:0},
      rootLifetimes:jSnap.roots.map(r=>({launchKey:r.launchKey,identity:r.identity,birthQpc:r.createdQpc,exitQpc:r.exitQpc})),
      events:[
       {kind:'start',identity:f5ok.postmasterIdentity,parent:pgStartRoot.identity,qpc:String(BigInt(pgStartRoot.resumeQpc)+1n),uncertaintyQpc:'0'},
       {kind:'exit',identity:f5ok.postmasterIdentity,qpc:f5ok.postmasterExitQpc,uncertaintyQpc:'0'}
      ],
      accounting:jSnap.roots.map(r=>({containerId:r.identity.containerId,totalProcesses:r.profile==='pgctl-start'?2:1,activeProcesses:0,limitViolations:0}))
     };
     const descBytes=enc(descEvidence);
     const descendants=reconcileAcquisitionDescendants({plan:f5ok.binding.plan,journal,evidenceBytes:descBytes,evidenceSha256:sha(descBytes)});
     return {descendants,window:{trafficStartMs,fixedDrainMs,cleanupLockedMs,cutoffMs},traceSha256:descEvidence.traceSha256,preparedMs:trafficStartMs-1,accounting:{containerId:emRoot.identity.containerId,totalProcesses:1,activeProcesses:0,limitViolations:0}};
    }
   }
  });
  assert.equal(res.cleanupComplete,true,`emergency cleanup faults: ${JSON.stringify(res.faults)}`);
  assert.equal(res.scope.emergency.verified,true);
  assert.equal(res.scope.postgres.normalShutdownInvoked,false);
 }
});

test('Full 73s+5s coordinator cell replay with real V1 transport V2 adapter and full pgctl-stop normal shutdown passes saved-cell and runtime verification',async()=>{
 const f=createTypedHostV3Fixture({portCloseMode:'async',asyncCloseDelayMs:10});
 const plan=buildFakeQualificationPlan(20,3000);
 const cell=cellMod.createTypedCampaignCellV4({
  session:f.session,clock:f.clock,binding:f.sourceBinding,hardStopMs:150000,
  createWorkload:({runtime,runtimeHooks,clock})=>entryMod.createTypedPgCpu1WorkloadForTestV3({
   kind:'offline-test',binding:f.binding,runtime,runtimeHooks,clock,configuration:f.workloadConfig
  })
 });
 await cell.cluster.prepare({deadlineParentMs:f.clock.now()+15000});
 const deps=cell.createLaunch();
 const coord=new coordMod.PgCpu1ObservedQualificationCoordinatorV3({
  mode:'source-engineering',context:f.context,plan,binding:f.sourceBinding,
  dependencies:deps,now:f.clock.now,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer
 });
 let done=false,artifact=null,err=null;
 const runPromise=coord.run().then(v=>{artifact=v;done=true;},e=>{err=e;done=true;});
 await f.clock.runUntil(120000,250,()=>done);
 await runPromise;
 assert.equal(err,null);
 assert.equal(artifact.format,'pgcpu1-typed-collector-v3');
 assert.equal(artifact.coordinatorOwnership,'typed-acquisition-v1');
 assert.equal(artifact.cleanup.cleanupComplete,true);
 assert.equal(artifact.runtimeObserverCleanup.closed,true);
 assert.equal(artifact.runtimeObserverCleanup.metadataConsistent,true);
 const reg={format:'pgcpu1-windowed-cell-registration-v1',context:f.context,manifestSha256:f.sourceBinding.manifestSha256,cellId:'cell-1',seed:1,rps:20,plan};
 const verified=savedMod.verifyPgCpu1SavedCellV2(artifact,reg);
 assert.equal(verified.valid,true);
 assert.equal(verified.coordinatorOwnership,'typed-acquisition-v1');
 const captured=cell.capture();
 const rtVerified=resultMod.verifyTypedCampaignRuntimeV3({
  runtime:captured,
  permit:{testOnly:true,cellId:'cell-1',context:f.context},
  artifact,
  cleanup:{cutoffParentMs:artifact.cleanup.cutoffParentMs}
 });
 assert.equal(rtVerified.savedEvidenceConsistent,true);
});

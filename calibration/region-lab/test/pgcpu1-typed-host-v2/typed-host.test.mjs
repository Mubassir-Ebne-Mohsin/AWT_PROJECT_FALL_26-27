import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectTypedParentHostReadinessV1} from '../../lib/pgcpu1-typed-parent-entry-v1.mjs';
import {reconcileAcquisitionDescendants} from '../../lib/pgcpu1-descendants-v1.mjs';
import {encodeAcquisitionDto as enc,acquisitionHash as sha} from '../../lib/pgcpu1-acquisition-plan-v1.mjs';
import {
 createTypedHostFixture,H_MODULE,H_MANIFEST,H_MARKER,
 entryMod,ownerMod,coordMod,savedMod,resultMod,cellMod,campaignMod
} from './fixture.mjs';

const KERNEL_CS_PATH=process.env.TYPED_HOST_KERNEL_CS_PATH??new URL('../../native/pgcpu1-acquisition-kernel-v5.cs',import.meta.url);
const HOST_CS_PATH=process.env.TYPED_HOST_PRIVATE_CS_PATH??new URL('../../native/pgcpu1-acquisition-private-host-v5.cs',import.meta.url);

// === Capability 1: Private acquisition facade & observation/QPC bindings ===
test('sessionV3 satisfies frozen inspectTypedParentHostReadinessV1 and V2 with zero missing capabilities',async()=>{
 const f1=createTypedHostFixture({useV1Binding:true});
 await f1.startSession();
 const r1=inspectTypedParentHostReadinessV1(f1.session,f1.binding,f1.clock);
 assert.deepEqual(r1,{sourceReady:true,missing:[],complete:false,physicalQualified:false});
 const f2=createTypedHostFixture();
 await f2.startSession();
 const r2=entryMod.inspectTypedParentHostReadinessV2(f2.session,f2.binding,f2.clock);
 assert.deepEqual(r2,{sourceReady:true,missing:[],complete:false,physicalQualified:false});
 const desc=f2.session.typedWorkloadDescriptor();
 assert.equal(desc.format,'pgcpu1-typed-parent-host-v1');
 assert.equal(desc.parentOwnedBrokerCount,1);
 assert.equal(desc.resourceWorkerBrokerCount,0);
 assert.equal(desc.coordinatorOwnership,'typed-acquisition-v1');
 assert.equal(desc.plan,f2.binding.plan);
});

test('acquisitionClockSample is monotonic and acquisitionArm/Bind ordering is enforced',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const s1=f.session.acquisitionClockSample();
 f.clock.advance(10);
 const s2=f.session.acquisitionClockSample();
 assert.ok(BigInt(s2.qpc)>=BigInt(s1.qpc));
 assert.equal(s2.observedMs-s1.observedMs,10);
 const req={context:f.acqContext,planSha256:f.p.planSha256,launchKey:'initdb-99',profile:'initdb',deadlineMs:f.clock.now()+1000};
 assert.throws(()=>f.session.beginCreate(req),/UNARMED_CREATE/);
 const armed=await f.session.acquisitionArm(req);
 assert.equal(armed.acquisitionArmed,true);
 assert.equal(armed.complete,false);
 assert.equal(armed.nativePending,true);
 await assert.rejects(()=>f.session.acquisitionArm(req),/ARM_ONCE/);
 // Separate session verifies acquisitionBind before acquisitionArm fails and fences cleanly
 const f2=createTypedHostFixture();
 await f2.startSession();
 const req2={context:f2.acqContext,planSha256:f2.p.planSha256,launchKey:'initdb-98',profile:'initdb',deadlineMs:f2.clock.now()+1000};
 await assert.rejects(()=>f2.session.acquisitionBind({...req2,identity:f2.broker}),/BIND_ORDER/);
});

// === Capability 2: Owned directory & held PostgreSQL descendant adoption ===
test('prepareOwnedDirectory rejects bad marker, occupied port, or wrong dataDir',async()=>{
 for(const [label,opts,pattern] of [
  ['bad marker',{badMarker:true},/DIR_PROOF/],
  ['port occupied',{portBusy:true},/DIR_PROOF/],
  ['wrong dataDir',{badDataDir:true},/DIR_PROOF/]
 ]){
  const f=createTypedHostFixture(opts);
  await f.startSession();
  const w=f.createWorkload();
  await assert.rejects(()=>w.cluster.prepare({deadlineParentMs:f.clock.now()+10000}),pattern,`expected ${label} to fail`);
 }
});

test('inspectOwnedPostgres verifies held postmaster descendant and rejects wrong image/fileId/container/flag',async()=>{
 for(const [label,opts] of [
  ['unverified held descendant',{badPostgres:true}],
  ['wrong image sha256',{badPostgresSha:true}],
  ['wrong image fileId',{badPostgresFileId:true}],
  ['foreign Job containerId',{wrongPgContainer:true}]
 ]){
  const f=createTypedHostFixture(opts);
  await f.startSession();
  const w=f.createWorkload();
  await assert.rejects(()=>w.cluster.prepare({deadlineParentMs:f.clock.now()+10000}),/PG_PROOF/,`expected ${label} to fail`);
 }
});

test('stopOwnedPostgres rejects remaining listener, remaining postmaster.pid, or surviving postmaster',async()=>{
 for(const [label,opts] of [
  ['listener remains',{listenerRemains:true}],
  ['pid file remains',{pidFileRemains:true}],
  ['postmaster alive',{postmasterAlive:true}]
 ]){
  const f=createTypedHostFixture(opts);
  await f.startSession();
  const w=f.createWorkload();
  await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
  const cutoff=f.clock.now()+4000;
  const res=await w.cleanup({cutoffParentMs:cutoff});
  assert.equal(res.cleanupComplete,false,`expected ${label} cleanup to be incomplete`);
  assert.ok(res.faults.some(x=>/STOP_PROOF/.test(x)),`expected STOP_PROOF fault for ${label}`);
 }
});

// === Capability 3: Bounded power-output capture & per-helper Job evidence ===
test('power-helper captures bounded <=1024B Online output and verifies empty helper Job',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const launch=w.createLaunch();
 await launch.launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
 const res=await w.runPowerForTest({requestId:1,deadlineParentMs:f.clock.now()+1000});
 assert.equal(res.acPower,'Online');
 assert.equal(res.stdout,'Online\r\n');
 assert.equal(res.stderr,'');
 assert.equal(res.proof.verified,true);
 assert.equal(res.proof.activeProcesses,0);
 assert.equal(res.complete,false);
 assert.equal(res.physicalQualified,false);
 assert.ok(f.pipeRequests.some(r=>r.op==='power-output'&&r.payload.maxBytes===1024));
 assert.ok(f.pipeRequests.some(r=>r.op==='verify-helper-job'));
});

test('power-helper rejects Offline stdout, non-empty stderr, oversize/truncated output, and dirty helper Job',async()=>{
 for(const [label,opts,pattern] of [
  ['Offline stdout',{powerStdout:'Offline\r\n'},/POWER_OUTPUT/],
  ['non-empty stderr',{powerStderr:'warn'},/POWER_OUTPUT/],
  ['oversize >1024B',{powerStdout:'O'.repeat(1025)},/POWER_OUTPUT/],
  ['truncated flag',{powerTruncated:true},/POWER_OUTPUT/],
  ['helper activeProcesses>0',{helperActiveProcesses:1},/HELPER_JOB/],
  ['helper remainingPids',{helperRemainingPids:[9999]},/HELPER_JOB/],
  ['helper limitViolations>0',{helperLimitViolations:1},/HELPER_JOB/],
  ['helper unverified',{badHelperJob:true},/HELPER_JOB/]
 ]){
  const f=createTypedHostFixture(opts);
  await f.startSession();
  const w=f.createWorkload();
  await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
  await w.createLaunch().launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
  await assert.rejects(()=>w.runPowerForTest({requestId:1,deadlineParentMs:f.clock.now()+1000}),pattern,`expected ${label} to fail`);
 }
});

test('readHeldPowerOutput refuses >1024 maxBytes and non-power-helper leases',async()=>{
 const f1=createTypedHostFixture();
 await f1.startSession();
 const w1=f1.createWorkload();
 await w1.cluster.prepare({deadlineParentMs:f1.clock.now()+10000});
 const initdbSlot1=[...f1.leases.entries()].find(([,v])=>v.profile==='initdb');
 await assert.rejects(()=>f1.session.readHeldPowerOutput({launchKey:initdbSlot1[0],identity:initdbSlot1[1].identity,maxBytes:1024,deadlineParentMs:f1.clock.now()+1000}),/POWER_LEASE/);

 const f2=createTypedHostFixture();
 await f2.startSession();
 const w2=f2.createWorkload();
 await w2.cluster.prepare({deadlineParentMs:f2.clock.now()+10000});
 const initdbSlot2=[...f2.leases.entries()].find(([,v])=>v.profile==='initdb');
 await assert.rejects(()=>f2.session.readHeldPowerOutput({launchKey:initdbSlot2[0],identity:initdbSlot2[1].identity,maxBytes:2048,deadlineParentMs:f2.clock.now()+1000}),/POWER_CAP/);
});

// === Capability 4: Correct preparation & emergency evidence ===
test('ephemeral roots use held-executable-plus-prearmed-lifetime-trace without calling live runtimeBaseline on suspended processes',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 // Verify baselineCalls ONLY contain persistent processes (parent, native-observer, broker, postgres), NEVER initdb/pgctl-start/createdb
 const ephemeralPids=new Set([...f.leases.values()].map(x=>x.identity.pid));
 for(const call of f.baselineCalls){
  assert.equal(ephemeralPids.has(call.pid),false,`ephemeral pid ${call.pid} must not request live suspended runtimeBaseline`);
 }
 assert.ok(f.baselineCalls.some(c=>c.pid===f.postmasterIdentity.pid),'live postgres must still call runtimeBaseline');
 const snap=f.session.snapshot();
 const initdbImg=snap.collector.images.find(i=>i.identity.imageId==='initdb-1');
 assert.equal(initdbImg.baselineKind,'held-executable-plus-prearmed-lifetime-trace');
});

test('collector-v2 still rejects an unpinned DLL loaded during an ephemeral process lifetime at finalize',async()=>{
 const f=createTypedHostFixture({injectUnpinnedDll:'initdb'});
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const launch=w.createLaunch();
 await launch.launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
 f.clock.advance(5);
 await f.session.beforeExposure({deadlineParentMs:f.clock.now()+1000});
 const expStart=f.clock.now();
 f.clock.advance(10);
 const expEnd=f.clock.now();
 const cutoff=f.clock.now()+4000;
 await launch.lockCutoff({cutoffParentMs:cutoff});
 await f.session.afterDrain({deadlineParentMs:f.clock.now()+1000});
 await w.cleanup({cutoffParentMs:cutoff});
 const closed=await f.session.close({deadlineParentMs:cutoff,exposureStartParentMs:expStart,exposureEndParentMs:expEnd});
 assert.equal(closed.metadataConsistent,false);
 assert.ok(closed.runtime.faults.some(x=>/UNPINNED_PATH/.test(x)));
});

test('truthful planned emergency stop fences normal control (keeping original pg_ctl present), refuses normal stop, runs emergency-stop, and validates with validateAcquisitionEmergencyProof',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const launch=w.createLaunch();
 // emergency-stop before fence must be refused
 const preReq={context:f.acqContext,planSha256:f.p.planSha256,launchKey:'emergency-early-1',profile:'emergency-stop',deadlineMs:f.clock.now()+1000};
 await f.session.acquisitionArm(preReq);
 assert.throws(()=>f.session.beginCreate(preReq),/EMERGENCY_UNFENCED/);

 await launch.launch({context:f.context,ownershipProtocol:'typed-acquisition-v1'});
 const trafficStartMs=f.clock.now();
 f.clock.advance(100);
 const fixedDrainMs=f.clock.now();
 f.clock.advance(5);
 const cleanupLockedMs=f.clock.now();
 const cutoffMs=cleanupLockedMs+4000;
 await launch.lockCutoff({cutoffParentMs:cutoffMs});
 f.clock.advance(5);

 // Run planned emergency cleanup with exact unmodified source evidence (zero retiming)
 const cleanRes=await w.cleanup({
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
     accounting:{containerId:emRoot.identity.containerId,totalProcesses:1,activeProcesses:0,limitViolations:0}
    };
   }
  }
 });
 assert.equal(cleanRes.cleanupComplete,true);
 assert.equal(cleanRes.scope.postgres.mode,'emergency');
 assert.equal(cleanRes.scope.emergency.verified,true);
 assert.equal(cleanRes.scope.emergency.pending,false);
 assert.equal(cleanRes.scope.emergency.originalFileUnavailable,false);
 assert.equal(cleanRes.scope.emergency.normalCapabilityRevoked,true);
 // Normal stop after fence must be refused on the same host
 await assert.rejects(()=>f.session.stopOwnedPostgres({context:f.acqContext,mode:'normal',cutoffParentMs:cutoffMs}),/NORMAL_STOP_FENCED/);
});

test('fenceNormalControl rejects fake originalFileUnavailable=true',async()=>{
 const f=createTypedHostFixture({fakeOriginalUnavailable:true});
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const cutoff=f.clock.now()+4000;
 await w.createLaunch().lockCutoff({cutoffParentMs:cutoff});
 await assert.rejects(()=>f.session.fenceNormalControl({deadlineParentMs:cutoff}),/FENCE_PROOF/);
});

// === Capability 5: Typed coordinator ownership (refusing legacy V5 broker labels) & full end-to-end cell ===
test('PgCpu1TypedOwnershipV2 explicitly refuses legacy win32-broker-custodian / protocolVersion:6 / brokerVersion:5',()=>{
 const ctx={runId:'r-1',generation:'g-1',scopeToken:'a'.repeat(32),parentDomain:'parent-1'};
 const owner=new ownerMod.PgCpu1TypedOwnershipV2({context:ctx,now:()=>10,ownerPid:42});
 assert.throws(()=>owner.registerPersistent('broker',{
  kind:'win32-broker-custodian',generation:'g-1',scopeToken:'a'.repeat(32),
  pid:5000,launchToken:'tok-1',sessionId:'sess-1',binarySha256:H_MODULE,protocolVersion:6,brokerVersion:5
 }),/LEGACY_BROKER_REFUSED/);
 assert.throws(()=>owner.registerPersistent('typed-host',{
  kind:'typed-acquisition-host-v1',ownershipProtocol:'typed-acquisition-v1',
  generation:'g-1',scopeToken:'a'.repeat(32),pid:5000,creationFileTime:'123',
  nonce:'a'.repeat(32),imageSha256:H_MODULE,imageFileId:'f1',containerId:'c1',
  handleLeaseId:'l1',planSha256:H_MODULE,launchToken:'tok-1',brokerVersion:5
 }),/LEGACY_BROKER_REFUSED/);
});

test('PgCpu1ObservedQualificationCoordinatorV3 rejects dependencies lacking ownershipProtocol=typed-acquisition-v1',()=>{
 const f=createTypedHostFixture();
 assert.throws(()=>new coordMod.PgCpu1ObservedQualificationCoordinatorV3({
  mode:'source-engineering',context:f.context,plan:f.rootPlan,binding:f.sourceBinding,
  dependencies:{ownerPid:42,runtimeHooks:f.runtimeHooks,launch:()=>{},lockCutoff:()=>{},stopScope:()=>{},verifyScope:()=>{},verifyBinding:()=>{}},
  now:f.clock.now,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer
 }),/DEPENDENCIES/);
});

test('full end-to-end offline qualification cell succeeds across sessionV3 + entryV2 + coordinatorV3 + savedCellV2 + resultV2 with zero legacy broker coercion',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const deps=w.createLaunch();
 assert.equal(deps.ownershipProtocol,'typed-acquisition-v1');
 const coordinator=new coordMod.PgCpu1ObservedQualificationCoordinatorV3({
  mode:'source-engineering',context:f.context,plan:f.rootPlan,binding:f.sourceBinding,
  dependencies:deps,now:f.clock.now,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer
 });
 let done=false;
 const runPromise=coordinator.run().finally(()=>{done=true;});
 await f.clock.runUntil(90000,250,()=>done);
 const artifact=await runPromise;

 assert.equal(artifact.format,'pgcpu1-typed-collector-v3');
 assert.equal(artifact.coordinatorOwnership,'typed-acquisition-v1');
 assert.equal(artifact.state,'DONE',`unexpected issues: ${JSON.stringify(artifact.issues)}`);
 assert.deepEqual(artifact.issues,[]);
 assert.equal(artifact.cleanup.cleanupComplete,true);
 assert.equal(artifact.ownership.ownershipProtocol,'typed-acquisition-v1');
 assert.ok(artifact.ownership.persistent.some(m=>m.role==='typed-host'&&m.kind==='typed-acquisition-host-v1'));
 assert.ok(!artifact.ownership.persistent.some(m=>m.role==='broker'||m.kind==='win32-broker-custodian'));
 assert.equal(artifact.physicalExecutionAuthorized,false);
 assert.equal(artifact.qualificationAccepted,false);

 // Replay through verifyPgCpu1SavedCellV2
 const registration={format:'pgcpu1-windowed-cell-registration-v1',context:f.context,manifestSha256:f.sourceBinding.manifestSha256,cellId:f.context.cellId,seed:1,rps:1,plan:f.rootPlan};
 const savedCheck=savedMod.verifyPgCpu1SavedCellV2(artifact,registration);
 assert.equal(savedCheck.valid,true);
 assert.equal(savedCheck.coordinatorOwnership,'typed-acquisition-v1');
 assert.equal(savedCheck.physicalEvidenceAccepted,false);

 // Verify runtime capture & result V2
 const runtime=resultMod.captureTypedCampaignRuntimeV2(f.session);
 const permitStub={testOnly:true,cellId:f.context.cellId,context:f.context};
 const rtCheck=resultMod.verifyTypedCampaignRuntimeV2({runtime,permit:permitStub,artifact,cleanup:artifact.cleanup});
 assert.equal(rtCheck.savedEvidenceConsistent,true);
 assert.equal(rtCheck.physicalQualificationAccepted,false);
 assert.equal(rtCheck.stage8Complete,false);
});

test('cutoff immutability is enforced across workload lock and session close',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const launch=w.createLaunch();
 const c1=f.clock.now()+4000;
 await launch.lockCutoff({cutoffParentMs:c1});
 assert.throws(()=>launch.lockCutoff({cutoffParentMs:c1+500}),/CUTOFF_RESET/);
 assert.throws(()=>f.session.close({deadlineParentMs:c1+500}),/CLOSE_CUTOFF_MISMATCH/);
});

test('runPgCpu1ObservedCampaignV4 rejects bad config and preserves non-acceptance flags',async()=>{
 assert.equal(typeof campaignMod.runPgCpu1ObservedCampaignV4,'function');
 assert.equal(typeof cellMod.createTypedCampaignCellV3,'function');
 assert.equal(typeof cellMod.runPgCpu1TypedObservedCampaignV3,'function');
 await assert.rejects(()=>campaignMod.runPgCpu1ObservedCampaignV4({}),/CONFIG/);
});

test('PgCpu1TypedOwnershipV2.verifyScope refuses legacy broker proofs and missing emergency proof on emergency stop',()=>{
 const ctx={runId:'r-1',generation:'g-1',scopeToken:'a'.repeat(32),parentDomain:'parent-1'};
 const owner=new ownerMod.PgCpu1TypedOwnershipV2({context:ctx,now:()=>10,ownerPid:42});
 owner.registerPersistent('typed-host',{kind:'typed-acquisition-host-v1',ownershipProtocol:'typed-acquisition-v1',generation:'g-1',scopeToken:'a'.repeat(32),pid:5000,creationFileTime:'123',nonce:'a'.repeat(32),imageSha256:H_MODULE,imageFileId:'f1',containerId:'c1',handleLeaseId:'l1',planSha256:H_MODULE,launchToken:'tok-1'});
 owner.registerPersistent('postgres',{kind:'typed-managed-postgres-v1',generation:'g-1',scopeToken:'a'.repeat(32),runId:'r-1',launchToken:'tok-1',postmasterPid:5200,creationFileTime:'124',imageSha256:H_MODULE,imageFileId:'f2',containerId:'c2',heldDescendantVerified:true,ownerSha256:H_MARKER,dataDir:'C:/owned/data',database:{host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1'}});
 owner.registerPersistent('sql-worker',{kind:'node-thread',generation:'g-1',scopeToken:'a'.repeat(32),ownerPid:42,threadId:1,launchToken:'tok-1',entrySha256:H_MANIFEST});
 owner.registerPersistent('resource-worker',{kind:'node-thread',generation:'g-1',scopeToken:'a'.repeat(32),ownerPid:42,threadId:2,launchToken:'tok-1',entrySha256:H_MANIFEST});
 owner.freeze(5000);
 const baseProof={
  coordinatorOwnership:'typed-acquisition-v1',heldWorkloadEvidenceConsistent:true,
  ...ctx,cutoffParentMs:5000,observedParentMs:100,unresolvedContainers:0,
  host:{kind:'typed-acquisition-host-v1',ownershipProtocol:'typed-acquisition-v1',pid:5000,creationFileTime:'123',nonce:'a'.repeat(32),imageSha256:H_MODULE,imageFileId:'f1',containerId:'c1',handleLeaseId:'l1',planSha256:H_MODULE},
  postgres:{kind:'typed-pg-stop-v1',runId:'r-1',launchToken:'tok-1',ownerSha256:H_MARKER,dataDir:'C:/owned/data',postmasterPid:5200,ownerMarkerVerified:true,startupConfirmed:true,stopped:true,pidFileAbsent:true,listenerAbsent:true,postmasterExited:true,normalShutdownInvoked:true,fallbackJobTerminated:false,mode:'normal'},
  threads:[
   {kind:'node-thread-exit',role:'sql-worker',threadId:1,ownerPid:42,launchToken:'tok-1',exitObserved:true,exitCode:0,unresolvedRpc:0},
   {kind:'node-thread-exit',role:'resource-worker',threadId:2,ownerPid:42,launchToken:'tok-1',exitObserved:true,exitCode:0,unresolvedRpc:0}
  ]
 };
 assert.equal(owner.verifyScope(baseProof).typedHostVerified,true);
 assert.throws(()=>owner.verifyScope({...baseProof,broker:{pid:5000}}),/LEGACY_BROKER_PROOF_REFUSED/);
 assert.throws(()=>owner.verifyScope({...baseProof,coordinatorOwnership:'win32-broker-v5'}),/PROOF_CONTEXT/);
 assert.throws(()=>owner.verifyScope({...baseProof,postgres:{...baseProof.postgres,mode:'emergency',normalShutdownInvoked:false},emergency:null}),/EMERGENCY_PROOF/);
 assert.throws(()=>owner.verifyScope({...baseProof,postgres:{...baseProof.postgres,mode:'emergency',normalShutdownInvoked:false},emergency:{verified:true,originalFileUnavailable:true,normalCapabilityRevoked:true,proofSha256:H_MODULE}}),/EMERGENCY_PROOF/);
});

test('createTypedCampaignCellV3 wires sessionV3 prepare, launch, cleanup, and runtime capture',async()=>{
 const f=createTypedHostFixture();
 const cell=cellMod.createTypedCampaignCellV3({
  session:f.session,clock:f.clock,binding:f.sourceBinding,hardStopMs:200000,
  createWorkload:({runtime,runtimeHooks,clock})=>entryMod.createTypedPgCpu1WorkloadForTestV2({kind:'offline-test',binding:f.binding,runtime,runtimeHooks,clock,configuration:f.workloadConfig})
 });
 const cluster=await cell.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 assert.equal(cluster.heldDescendantVerified,true);
 const deps=cell.createLaunch();
 assert.equal(deps.ownershipProtocol,'typed-acquisition-v1');
 const c=new coordMod.PgCpu1ObservedQualificationCoordinatorV3({
  mode:'source-engineering',context:f.context,plan:f.rootPlan,binding:f.sourceBinding,
  dependencies:deps,now:f.clock.now,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer
 });
 let done=false;
 const p=c.run().finally(()=>{done=true;});
 await f.clock.runUntil(90000,250,()=>done);
 const artifact=await p;
 assert.equal(artifact.state,'DONE');
 const rt=cell.capture();
 assert.equal(rt.savedEvidenceConsistent,true);
 assert.equal(rt.physicalQualified,false);
 assert.equal(rt.complete,false);
});

test('verifyTypedCampaignRuntimeV2 rejects forged non-private runtime DTOs',()=>{
 assert.throws(()=>resultMod.verifyTypedCampaignRuntimeV2({
  runtime:{savedEvidenceConsistent:true,metadataConsistent:true,complete:false,physicalQualified:false,evidenceBytes:Buffer.from('{}'),evidenceSha256:H_MODULE},
  permit:{testOnly:true,cellId:'cell-1',context:{}},artifact:{},cleanup:{}
 }),/PRIVATE_RESULT/);
});

test('verifyPgCpu1SavedCellV2 rejects tampered coordinatorOwnership or missing typed host',async()=>{
 const f=createTypedHostFixture();
 await f.startSession();
 const w=f.createWorkload();
 await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
 const c=new coordMod.PgCpu1ObservedQualificationCoordinatorV3({
  mode:'source-engineering',context:f.context,plan:f.rootPlan,binding:f.sourceBinding,
  dependencies:w.createLaunch(),now:f.clock.now,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer
 });
 let done=false;const p=c.run().finally(()=>{done=true;});
 await f.clock.runUntil(90000,250,()=>done);
 const artifact=await p;
 const reg={format:'pgcpu1-windowed-cell-registration-v1',context:f.context,manifestSha256:f.sourceBinding.manifestSha256,cellId:f.context.cellId,seed:1,rps:1,plan:f.rootPlan};
 assert.throws(()=>savedMod.verifyPgCpu1SavedCellV2({...artifact,coordinatorOwnership:'legacy-v5'},reg),/FORMAT/);
 const tampered=structuredClone(artifact);
 tampered.ownership.persistent[0].role='broker';
 assert.throws(()=>savedMod.verifyPgCpu1SavedCellV2(tampered,reg),/LEGACY_BROKER_REFUSED/);
});

test('runPgCpu1ObservedCampaignV4 fences on cell prepare failure, closes runtime hooks, saves sidecar, and refuses retry',async()=>{
 const {campaignFixture}=await import('../pgcpu1-live-campaign-fixture-v1.mjs');
 const {inspectPgCpu1Authority}=await import('../../lib/pgcpu1-execution-authority-v1.mjs');
 const cf=await campaignFixture({runner:campaignMod.runPgCpu1ObservedCampaignV4,prepareReject:true});
 const base=cf.options.createCell;
 let closed=0;
 cf.options.createCell=o=>({...base(o),runtimeHooks:{close:async()=>{closed++;return {closed:true};}}});
 const r=await cf.run();
 assert.equal(r.format,'pgcpu1-observed-campaign-v4');
 assert.equal(closed,1);
 assert.equal(r.stopped,true);
 assert.equal(inspectPgCpu1Authority(cf.parent).attemptConsumed,true);
 assert.equal(r.physicalQualificationAccepted,false);
 assert.equal(r.fittingAuthorized,false);
 assert.equal(r.stage8Complete,false);
 await assert.rejects(()=>campaignMod.runPgCpu1ObservedCampaignV4(cf.options),/ONCE/);
});

// === Native C# 5 Source TEXT structural checks (no compilation, no execution) ===
test('native C# 5 kernel-v5 and private-host-v5 sources implement all same-host primitives with zero legacy broker labels',()=>{
 const kernel=readFileSync(KERNEL_CS_PATH,'utf8');
 const host=readFileSync(HOST_CS_PATH,'utf8');

 // Self-contained AcquisitionV5 namespace & JobEvidenceEmitterV4 (no v4 cross-namespace dependency)
 assert.match(kernel,/namespace StressForge\.PgCpu1\.AcquisitionV5/);
 assert.match(kernel,/internal sealed class JobEvidenceEmitterV4/);
 assert.doesNotMatch(kernel,/AcquisitionV4/);
 assert.doesNotMatch(host,/AcquisitionV4/);

 // Bounded 2-handle explicit inheritance ONLY for power-helper (spec.CaptureOutput)
 assert.match(kernel,/HandleListAttribute = new IntPtr\(0x00020002\)/);
 assert.match(kernel,/int attrCount = spec\.CaptureOutput \? 2 : 1;/);
 assert.match(kernel,/if \(spec\.CaptureOutput\)/);
 assert.match(kernel,/Marshal\.WriteIntPtr\(handleArray, 0, stdoutWrite\)/);
 assert.match(kernel,/Marshal\.WriteIntPtr\(handleArray, IntPtr\.Size, stderrWrite\)/);
 assert.match(kernel,/CreateProcessW\([^;]+spec\.CaptureOutput/);
 assert.match(kernel,/Need\(maxBytes > 0 && maxBytes <= 1024, "OUTPUT_MAX_BYTES"\)/);

 // Per-helper Job verification & held PostgreSQL descendant adoption
 assert.match(kernel,/QueryJobProcessIds\(\)/);
 assert.match(kernel,/VerifyHelperJob\(long deadlineQpc\)/);
 assert.match(kernel,/AdoptHeldPostgres\(/);
 assert.match(kernel,/IsProcessInJob\(h, job, out inJob\)/);
 assert.match(kernel,/NtQueryInformationProcess\(h, 0, out bi/);
 assert.match(kernel,/QueryFullProcessImageNameW\(h, 0, name, ref len\)/);
 assert.match(kernel,/GetFileInformationByHandle\(fs\.SafeFileHandle, out fi\)/);
 assert.match(kernel,/ADOPT_AMBIGUOUS_POSTMASTER/);
 assert.match(kernel,/AdoptedPostgresExited\(\)/);

 // Private host v5: all 6 profiles, prepare-dir, adopt-postgres, power-output, verify-helper-job, lock-cutoff, fence-normal, stop-postgres
 for(const op of ['prepare-dir','adopt-postgres','power-output','verify-helper-job','lock-cutoff','fence-normal','stop-postgres']){
  assert.ok(host.includes(`"${op}"`),`host-v5 missing op ${op}`);
 }
 assert.match(host,/FileMode\.CreateNew/);
 assert.match(host,/AssertNoReparsePoint/);
 assert.match(host,/IsPortFree\(/);
 assert.match(host,/originalFileUnavailable", false/);
 assert.match(host,/NORMAL_CONTROL_FENCED/);
 assert.match(host,/EMERGENCY_NOT_FENCED/);
 assert.match(host,/id == "power-helper"/);

 // Zero legacy broker relabeling
 assert.doesNotMatch(host,/win32-broker-custodian/);
 assert.doesNotMatch(host,/brokerVersion/);
 assert.doesNotMatch(kernel,/win32-broker-custodian/);
});

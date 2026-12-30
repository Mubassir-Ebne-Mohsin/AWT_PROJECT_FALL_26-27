"use strict";
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');

const repoRoot=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../../../..');
const outFile=process.argv[3]?path.resolve(process.argv[3]):path.join(__dirname,'containment-proposal-v3-checks.json');
const p=rel=>path.join(repoRoot,rel);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
const readJson=rel=>JSON.parse(fs.readFileSync(p(rel),'utf8'));
const finite=n=>typeof n==='number'&&Number.isFinite(n);

if(fs.existsSync(outFile)){
 throw new Error('EXCLUSIVE_OUTPUT_EXISTS: pass a fresh non-existent output path: '+outFile);
}

const proposalRel='calibration/region-lab/timing-feasibility-r1-win32-containment-v3.proposed.json';
const proposalBytes=fs.readFileSync(p(proposalRel));
const proposalSha256=sha(proposalBytes);
const proposal=JSON.parse(proposalBytes.toString('utf8'));
const parentPacket=readJson('calibration/region-lab/timing-feasibility-r1.proposed.json');
const parentSha256=sha(fs.readFileSync(p('calibration/region-lab/timing-feasibility-r1.proposed.json')));

function validateProposalV3(doc){
 assert.equal(doc.format,'stressforge-timing-feasibility-containment-addendum-v3');
 assert.equal(doc.id,'timing-feasibility-r1-win32-containment-v3');
 assert.equal(doc.status,'proposed-not-approved-not-executable');
 assert.equal(doc.parent.sha256,parentSha256);
 assert.equal(doc.supersedesProposals.length,2);
 assert.equal(doc.supersedesProposals[0].sha256,'7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739');
 assert.equal(doc.supersedesProposals[1].sha256,'8da2c6c92d9ab318eb062d2f5416f61524589474b8ec24963be3e0de2b2b337b');

 assert.equal(doc.authorization.exactOwnerApprovalBeforeImplementationOrCompilation,true);
 assert.equal(doc.authorization.physicalTimingCampaignAuthorized,false);
 assert.equal(doc.authorization.requiresSeparateMeasurementAuthorizationAfterNativeReview,true);
 assert.equal(doc.authorization.attemptsAuthorized,0);
 assert.equal(doc.authorization.dependencyInstall,false);
 assert.equal(doc.authorization.modelOrThresholdChange,false);
 assert.equal(doc.authorization.commitPushDeploy,false);

 // Compiler & provenance fixes preserved from V2.
 const c=doc.toolchain.selectedCompiler;
 assert.equal(c.executable,'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 assert.equal(c.sha256,sha(fs.readFileSync(c.executable)),'selected compiler SHA-256 mismatch');
 assert.ok(Array.isArray(c.supportedFlags)&&c.supportedFlags.length>=5);
 assert.equal(c.supportedFlags.includes('/deterministic'),false,'Framework csc.exe must NOT include /deterministic');
 assert.ok(c.forbiddenFlags.includes('/deterministic'));
 assert.equal(doc.toolchain.provenanceAndBuildDeterminism.reproducibleSourceAndCommandProvenance,true);
 assert.equal(doc.toolchain.provenanceAndBuildDeterminism.deterministicBinaryRebuilds,false);

 // Broker bounds & closed workload profiles preserved.
 assert.equal(doc.processInventoryDelta.addedProcessCount,1);
 assert.equal(doc.brokerContract.arbitraryCommandEscapeHatch,false);
 assert.equal(doc.brokerContract.transport.maxControlRequestLineBytes,4096);
 assert.equal(doc.brokerContract.transport.maxControlResponseLineBytes,4096);
 assert.equal(doc.brokerContract.transport.maxChildOutputBytesPerJob,parentPacket.limits.powerQueryOutputBytes);
 assert.equal(doc.brokerContract.transport.maxConcurrentInFlightJobs,2);
 assert.equal(doc.brokerContract.workloadProfiles.powerQueryMode.rejectsAllTestProfilesAndFaultHooks,true);
 assert.equal(doc.brokerContract.workloadProfiles.controlledSelfTestMode.forbiddenInPreflightAndMeasure,true);
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.jobFlags.includes('JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE'));
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.explicitlyOmittedJobFlags.includes('JOB_OBJECT_LIMIT_BREAKAWAY_OK'));
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.explicitlyOmittedJobFlags.includes('JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK'));
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.createProcessFlags.includes('CREATE_SUSPENDED'));
 assert.ok(doc.brokerContract.kernelContainmentGuarantees.createProcessFlags.includes('EXTENDED_STARTUPINFO_PRESENT'));

 // Immutable absolute monotonic cleanup deadline contract (NO relative remaining-at-receipt permitted).
 const mc=doc.brokerContract.monotonicCleanupCutoffEnforcement;
 assert.equal(mc.allowRelativeRemainingAtReceipt,false,'relative remaining-at-receipt must be forbidden');
 assert.ok(mc.forbiddenFields.includes('remainingMsFromCutoffLock'));
 assert.ok(mc.forbiddenFields.includes('remainingMs'));
 assert.equal(mc.clocks.zeroTransportDelayAssumed,false);
 assert.equal(mc.clocks.wallClockEqualityAssumed,false);
 assert.equal(mc.helloCoordinateHandshake.maxHelloRoundTripMs,1000);
 assert.equal(mc.absoluteCutoffMappingRule.formula.includes('remainingMs'),false);
 assert.ok(mc.absoluteCutoffMappingRule.formula.includes('cleanupDeadlineParentMs - helloRecvParentMs'));
 assert.ok(mc.absoluteCutoffMappingRule.parentPayloadFields.includes('sessionId'));
 assert.ok(mc.absoluteCutoffMappingRule.parentPayloadFields.includes('brokerHelloTick'));
 assert.ok(mc.absoluteCutoffMappingRule.parentPayloadFields.includes('brokerTickFrequency'));
 assert.ok(mc.absoluteCutoffMappingRule.parentPayloadFields.includes('helloSentParentMs'));
 assert.ok(mc.absoluteCutoffMappingRule.parentPayloadFields.includes('helloRecvParentMs'));
 assert.ok(mc.absoluteCutoffMappingRule.parentPayloadFields.includes('cleanupDeadlineParentMs'));
 assert.ok(mc.absoluteCutoffMappingRule.parentPayloadFields.includes('cutoffDeltaFromHelloRecvMs'));

 for(const [k,v] of Object.entries(doc.unchangedParentLimits)){
  if(k==='rearmLimit')assert.equal(v,parentPacket.scheduler.rearmLimit,k);
  else assert.equal(v,parentPacket.limits[k],k);
 }
 return true;
}

/**
 * Pure deterministic reference implementation of the V3 broker monotonic deadline
 * state machine (no processes, no native broker execution). Used to verify the exact
 * mathematical protocol properties against delayed first lock, expired delivery,
 * duplicate/replayed locks, and mismatched clock coordinates.
 */
function createBrokerDeadlineModel({maxHelloRttMs=1000,maxCleanupMs=5000}={}){
 let helloState=null;
 let cutoffLocked=false;
 let brokerCutoffTicks=null;
 const actionsExecuted=[];

 return {
  getState(){return {helloState,cutoffLocked,brokerCutoffTicks,actionsExecuted:[...actionsExecuted]};},
  hello({sessionId,brokerHelloTick,brokerTickFrequency}){
   if(helloState!==null)return {ok:false,reason:'HELLO_ALREADY_COMPLETED'};
   if(typeof sessionId!=='string'||!sessionId||!Number.isSafeInteger(brokerHelloTick)||brokerHelloTick<0||!Number.isSafeInteger(brokerTickFrequency)||brokerTickFrequency<=0){
    return {ok:false,reason:'HELLO_INVALID_COORDINATES'};
   }
   helloState={sessionId,brokerHelloTick,brokerTickFrequency};
   return {ok:true,...helloState};
  },
  setCleanupCutoff(msg,{brokerNowTicks}){
   if(helloState===null)return {ok:false,reason:'HELLO_REQUIRED'};
   if(!Number.isSafeInteger(brokerNowTicks)||brokerNowTicks<helloState.brokerHelloTick)return {ok:false,reason:'BROKER_CLOCK_INVALID'};
   if(cutoffLocked)return {ok:false,reason:'CUTOFF_ALREADY_LOCKED',brokerCutoffTicks};
   // Strictly forbid any relative remaining duration fields.
   if('remainingMs' in msg||'remainingMsFromCutoffLock' in msg||'timeoutMs' in msg){
    return {ok:false,reason:'RELATIVE_REMAINING_FORBIDDEN'};
   }
   if(msg.sessionId!==helloState.sessionId)return {ok:false,reason:'SESSION_MISMATCH'};
   if(msg.brokerHelloTick!==helloState.brokerHelloTick||msg.brokerTickFrequency!==helloState.brokerTickFrequency){
    return {ok:false,reason:'CLOCK_MAPPING_INVALID'};
   }
   const {helloSentParentMs,helloRecvParentMs,cleanupDeadlineParentMs,cutoffDeltaFromHelloRecvMs}=msg;
   if(!finite(helloSentParentMs)||!finite(helloRecvParentMs)||!finite(cleanupDeadlineParentMs)||!finite(cutoffDeltaFromHelloRecvMs)){
    return {ok:false,reason:'CLOCK_MAPPING_INVALID'};
   }
   const rtt=helloRecvParentMs-helloSentParentMs;
   if(rtt<0||rtt>maxHelloRttMs)return {ok:false,reason:'CLOCK_MAPPING_INVALID'};
   const deltaConservativeMs=cleanupDeadlineParentMs-helloRecvParentMs;
   if(Math.abs(cutoffDeltaFromHelloRecvMs-deltaConservativeMs)>1e-9)return {ok:false,reason:'CLOCK_MAPPING_INVALID'};

   const freq=helloState.brokerTickFrequency;
   const mappedTicks=helloState.brokerHelloTick+Math.floor((deltaConservativeMs*freq)/1000);
   const maxAllowedTicks=brokerNowTicks+Math.floor((maxCleanupMs*freq)/1000);
   const candidateTicks=Math.min(mappedTicks,maxAllowedTicks);

   cutoffLocked=true;
   brokerCutoffTicks=candidateTicks;
   if(deltaConservativeMs<=0||brokerNowTicks>=brokerCutoffTicks){
    return {ok:false,expiredBeforeReceipt:true,reason:'CLEANUP_ALREADY_EXPIRED',brokerCutoffTicks};
   }
   return {ok:true,expiredBeforeReceipt:false,brokerCutoffTicks};
  },
  runAction(kind,{brokerNowTicks}){
   if(!['launch','terminate','verify'].includes(kind))return {ok:false,reason:'UNKNOWN_ACTION'};
   if(cutoffLocked&&brokerNowTicks>=brokerCutoffTicks){
    return {ok:false,reason:'CLEANUP_ALREADY_EXPIRED'};
   }
   actionsExecuted.push({kind,brokerNowTicks});
   return {ok:true};
  },
 };
}

// 1. Proposal contract validation.
assert.equal(validateProposalV3(proposal),true);

// 2. Numeric protocol regression checks (pure math, zero broker execution).
const freq=10000; // 10,000 ticks per second = 10 ticks per ms
const ticksPerMs=freq/1000;
const protocolRegressions=[];

// 2A. Delayed FIRST lock (exact Codex counterexample: cutoff=5000, sendAt=2000, deliveryAt=3000 -> locks 5000, NOT 6000).
{
 const m=createBrokerDeadlineModel();
 assert.equal(m.hello({sessionId:'sess-1',brokerHelloTick:0,brokerTickFrequency:freq}).ok,true);
 const lockRes=m.setCleanupCutoff({
  sessionId:'sess-1',
  brokerHelloTick:0,
  brokerTickFrequency:freq,
  helloSentParentMs:0,
  helloRecvParentMs:0,
  cleanupDeadlineParentMs:5000,
  cutoffDeltaFromHelloRecvMs:5000,
 },{brokerNowTicks:3000*ticksPerMs});
 assert.equal(lockRes.ok,true);
 assert.equal(lockRes.brokerCutoffTicks,5000*ticksPerMs,'delayed first lock must yield exact 5000ms, never 6000ms');
 assert.equal(m.runAction('terminate',{brokerNowTicks:4999*ticksPerMs}).ok,true);
 assert.equal(m.runAction('verify',{brokerNowTicks:5000*ticksPerMs}).reason,'CLEANUP_ALREADY_EXPIRED');
 assert.equal(m.getState().actionsExecuted.length,1);
 protocolRegressions.push({id:'delayed-first-lock-codex-counterexample',passed:true,lockedCutoffMs:lockRes.brokerCutoffTicks/ticksPerMs});
}

// 2B. Conservative hello-RTT uncertainty check (asymmetric transport delay never allows broker cutoff > true parent cutoff).
{
 const m=createBrokerDeadlineModel();
 // helloSent=100, true broker read at parent=102 (brokerHelloMs=5000), helloRecv=110 (RTT=10ms).
 // Parent cutoff=6000 => true instant on broker clock is 5000 + (6000-102) = 10898ms.
 // Conservative formula gives 5000 + (6000-110) = 10890ms <= 10898ms!
 assert.equal(m.hello({sessionId:'sess-rtt',brokerHelloTick:5000*ticksPerMs,brokerTickFrequency:freq}).ok,true);
 const lockRes=m.setCleanupCutoff({
  sessionId:'sess-rtt',
  brokerHelloTick:5000*ticksPerMs,
  brokerTickFrequency:freq,
  helloSentParentMs:100,
  helloRecvParentMs:110,
  cleanupDeadlineParentMs:6000,
  cutoffDeltaFromHelloRecvMs:5890,
 },{brokerNowTicks:7500*ticksPerMs});
 assert.equal(lockRes.ok,true);
 assert.equal(lockRes.brokerCutoffTicks,10890*ticksPerMs);
 assert.ok(lockRes.brokerCutoffTicks<=10898*ticksPerMs);
 protocolRegressions.push({id:'conservative-hello-rtt-uncertainty',passed:true,lockedCutoffMs:10890,trueMaxBrokerCutoffMs:10898});
}

// 2C. Expired FIRST lock delivery (at cutoff 5000 and after cutoff 5200 -> rejected BEFORE any launch/terminate/verify).
for(const deliveryMs of [5000,5200]){
 const m=createBrokerDeadlineModel();
 m.hello({sessionId:'sess-exp-'+deliveryMs,brokerHelloTick:0,brokerTickFrequency:freq});
 const lockRes=m.setCleanupCutoff({
  sessionId:'sess-exp-'+deliveryMs,
  brokerHelloTick:0,
  brokerTickFrequency:freq,
  helloSentParentMs:0,
  helloRecvParentMs:0,
  cleanupDeadlineParentMs:5000,
  cutoffDeltaFromHelloRecvMs:5000,
 },{brokerNowTicks:deliveryMs*ticksPerMs});
 assert.equal(lockRes.ok,false);
 assert.equal(lockRes.expiredBeforeReceipt,true);
 assert.equal(lockRes.reason,'CLEANUP_ALREADY_EXPIRED');
 assert.equal(m.runAction('launch',{brokerNowTicks:deliveryMs*ticksPerMs}).reason,'CLEANUP_ALREADY_EXPIRED');
 assert.equal(m.runAction('terminate',{brokerNowTicks:deliveryMs*ticksPerMs}).reason,'CLEANUP_ALREADY_EXPIRED');
 assert.equal(m.runAction('verify',{brokerNowTicks:deliveryMs*ticksPerMs}).reason,'CLEANUP_ALREADY_EXPIRED');
 assert.equal(m.getState().actionsExecuted.length,0);
}
protocolRegressions.push({id:'expired-first-lock-delivery',passed:true,testedDeliveryMs:[5000,5200],actionsStarted:0});

// 2D. Duplicate / replayed lock messages (identical replay AND attempted extension to 9000 -> fail closed, cutoff immutable).
{
 const m=createBrokerDeadlineModel();
 m.hello({sessionId:'sess-dup',brokerHelloTick:0,brokerTickFrequency:freq});
 const first=m.setCleanupCutoff({
  sessionId:'sess-dup',
  brokerHelloTick:0,
  brokerTickFrequency:freq,
  helloSentParentMs:0,
  helloRecvParentMs:0,
  cleanupDeadlineParentMs:5000,
  cutoffDeltaFromHelloRecvMs:5000,
 },{brokerNowTicks:1000*ticksPerMs});
 assert.equal(first.ok,true);
 const replaySame=m.setCleanupCutoff({
  sessionId:'sess-dup',
  brokerHelloTick:0,
  brokerTickFrequency:freq,
  helloSentParentMs:0,
  helloRecvParentMs:0,
  cleanupDeadlineParentMs:5000,
  cutoffDeltaFromHelloRecvMs:5000,
 },{brokerNowTicks:2000*ticksPerMs});
 assert.equal(replaySame.ok,false);
 assert.equal(replaySame.reason,'CUTOFF_ALREADY_LOCKED');
 const replayExtend=m.setCleanupCutoff({
  sessionId:'sess-dup',
  brokerHelloTick:0,
  brokerTickFrequency:freq,
  helloSentParentMs:0,
  helloRecvParentMs:0,
  cleanupDeadlineParentMs:9000,
  cutoffDeltaFromHelloRecvMs:9000,
 },{brokerNowTicks:4500*ticksPerMs});
 assert.equal(replayExtend.ok,false);
 assert.equal(replayExtend.reason,'CUTOFF_ALREADY_LOCKED');
 assert.equal(m.getState().brokerCutoffTicks,5000*ticksPerMs,'replayed lock must never extend cutoff');
 protocolRegressions.push({id:'duplicate-and-replayed-lock-immutability',passed:true,immutableCutoffMs:5000});
}

// 2E. Mismatched clock coordinates, missing hello, forbidden relative field, inverted/excessive RTT, changed coordinates + far-future cap.
{
 // Lock before hello fails closed.
 const noHello=createBrokerDeadlineModel();
 assert.equal(noHello.setCleanupCutoff({sessionId:'x'},{brokerNowTicks:0}).reason,'HELLO_REQUIRED');

 // Mismatched sessionId, brokerHelloTick, brokerTickFrequency, inverted RTT, >1000ms RTT, delta mismatch, relative field.
 const badCases=[
  ['wrong-session',{sessionId:'wrong',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq,helloSentParentMs:1000,helloRecvParentMs:1020,cleanupDeadlineParentMs:6020,cutoffDeltaFromHelloRecvMs:5000},'SESSION_MISMATCH'],
  ['wrong-hello-tick',{sessionId:'sess-c',brokerHelloTick:3999*ticksPerMs,brokerTickFrequency:freq,helloSentParentMs:1000,helloRecvParentMs:1020,cleanupDeadlineParentMs:6020,cutoffDeltaFromHelloRecvMs:5000},'CLOCK_MAPPING_INVALID'],
  ['wrong-frequency',{sessionId:'sess-c',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq+1,helloSentParentMs:1000,helloRecvParentMs:1020,cleanupDeadlineParentMs:6020,cutoffDeltaFromHelloRecvMs:5000},'CLOCK_MAPPING_INVALID'],
  ['inverted-rtt',{sessionId:'sess-c',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq,helloSentParentMs:1020,helloRecvParentMs:1000,cleanupDeadlineParentMs:6000,cutoffDeltaFromHelloRecvMs:5000},'CLOCK_MAPPING_INVALID'],
  ['excessive-rtt',{sessionId:'sess-c',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq,helloSentParentMs:1000,helloRecvParentMs:2500,cleanupDeadlineParentMs:7500,cutoffDeltaFromHelloRecvMs:5000},'CLOCK_MAPPING_INVALID'],
  ['delta-mismatch',{sessionId:'sess-c',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq,helloSentParentMs:1000,helloRecvParentMs:1020,cleanupDeadlineParentMs:6020,cutoffDeltaFromHelloRecvMs:5100},'CLOCK_MAPPING_INVALID'],
  ['relative-field-forbidden',{sessionId:'sess-c',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq,helloSentParentMs:1000,helloRecvParentMs:1020,cleanupDeadlineParentMs:6020,cutoffDeltaFromHelloRecvMs:5000,remainingMsFromCutoffLock:3000},'RELATIVE_REMAINING_FORBIDDEN'],
 ];
 for(const [label,payload,expectedReason] of badCases){
  const m=createBrokerDeadlineModel();
  m.hello({sessionId:'sess-c',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq});
  const res=m.setCleanupCutoff(payload,{brokerNowTicks:5000*ticksPerMs});
  assert.equal(res.ok,false,label);
  assert.equal(res.reason,expectedReason,label);
  assert.equal(m.getState().cutoffLocked,false,label);
 }

 // Valid changed-coordinate mapping (broker starts at 4000ms, parent helloRecv=1020ms, parent cutoff=6020ms -> broker cutoff 9000ms).
 const mChanged=createBrokerDeadlineModel();
 mChanged.hello({sessionId:'sess-c',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq});
 const okChanged=mChanged.setCleanupCutoff({
  sessionId:'sess-c',
  brokerHelloTick:4000*ticksPerMs,
  brokerTickFrequency:freq,
  helloSentParentMs:1000,
  helloRecvParentMs:1020,
  cleanupDeadlineParentMs:6020,
  cutoffDeltaFromHelloRecvMs:5000,
 },{brokerNowTicks:7500*ticksPerMs});
 assert.equal(okChanged.ok,true);
 assert.equal(okChanged.brokerCutoffTicks,9000*ticksPerMs);

 // Corrupted far-future parent cutoff (60s ahead) conservatively capped at brokerNow + 5000ms.
 const mCap=createBrokerDeadlineModel();
 mCap.hello({sessionId:'sess-cap',brokerHelloTick:4000*ticksPerMs,brokerTickFrequency:freq});
 const capped=mCap.setCleanupCutoff({
  sessionId:'sess-cap',
  brokerHelloTick:4000*ticksPerMs,
  brokerTickFrequency:freq,
  helloSentParentMs:1000,
  helloRecvParentMs:1020,
  cleanupDeadlineParentMs:65020,
  cutoffDeltaFromHelloRecvMs:64000,
 },{brokerNowTicks:4500*ticksPerMs});
 assert.equal(capped.ok,true);
 assert.equal(capped.brokerCutoffTicks,9500*ticksPerMs);

 protocolRegressions.push({id:'mismatched-coordinates-and-changed-origin-mapping',passed:true,rejectedBadCases:badCases.length,changedOriginCutoffMs:9000,farFutureCappedMs:9500});
}

// 3. Source-free read-only compiler capability probes (preserved from V2, zero compilation).
const compilerExe=proposal.toolchain.selectedCompiler.executable;
const supportedFlags=proposal.toolchain.selectedCompiler.supportedFlags;
const probe=cp.spawnSync(compilerExe,supportedFlags,{encoding:'utf8',windowsHide:true});
const probeOut=(probe.stdout+probe.stderr).trim();
assert.equal(probeOut.includes('CS2007'),false,'unexpected unrecognized option CS2007: '+probeOut);
assert.ok(probeOut.includes('CS2008'),'expected source-free CS2008 warning: '+probeOut);
const negProbe=cp.spawnSync(compilerExe,['/nologo','/deterministic'],{encoding:'utf8',windowsHide:true});
const negOut=(negProbe.stdout+negProbe.stderr).trim();
assert.ok(negOut.includes('CS2007'),'expected CS2007 for /deterministic: '+negOut);

// 4. Six faulty proposal variants MUST be rejected with AssertionError (in-memory only).
const faultySpecs=[
 {name:'re-allows relative remaining-at-receipt on first lock',mutate:d=>{d.brokerContract.monotonicCleanupCutoffEnforcement.allowRelativeRemainingAtReceipt=true;}},
 {name:'re-adds unsupported /deterministic flag',mutate:d=>{d.toolchain.selectedCompiler.supportedFlags.push('/deterministic');}},
 {name:'wrong compiler SHA-256',mutate:d=>{d.toolchain.selectedCompiler.sha256='0'.repeat(64);}},
 {name:'falsely promises deterministic binary rebuilds on Framework csc.exe',mutate:d=>{d.toolchain.provenanceAndBuildDeterminism.deterministicBinaryRebuilds=true;}},
 {name:'enables arbitrary command escape hatch',mutate:d=>{d.brokerContract.arbitraryCommandEscapeHatch=true;}},
 {name:'relaxes maxSendLatenessP99Ms or ownedCleanupMs',mutate:d=>{d.unchangedParentLimits.maxSendLatenessP99Ms=15;d.unchangedParentLimits.ownedCleanupMs=10000;}},
];
const faultyChecks=[];
for(const f of faultySpecs){
 const clone=structuredClone(proposal);
 f.mutate(clone);
 let caught=false,message=null;
 try{validateProposalV3(clone);}catch(error){caught=error.code==='ERR_ASSERTION';message=error.message;}
 assert.equal(caught,true,'faulty proposal must fail with AssertionError: '+f.name);
 faultyChecks.push({name:f.name,caught,message});
}

// 5. Preservation checks: 10 frozen PG sources, 22 PG artifacts, 19 prior candidates,
//    9 V1 + 9 V2 + 10 V3 harness files, V1 proposal 7126..., V2 proposal 8da2... + V2 proposal audit 0adb....
const pgBase='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
const pgReg=readJson(pgBase+'registration.json');
const pgMan=readJson(pgBase+'manifest.json');
for(const [file,h] of Object.entries(pgReg.sources))assert.equal(sha(fs.readFileSync(p(file))),h,'frozen source drift: '+file);
for(const [file,h] of Object.entries(pgMan))assert.equal(sha(fs.readFileSync(p(pgBase+file))),h,'saved artifact drift: '+file);

const priorAudits=[
 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-correction-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-correction-v2-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-core-engineering-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-host-sampler-checks.json',
];
let priorCandidateFilesVerified=0;
for(const auditRel of priorAudits){
 const data=readJson(auditRel);
 for(const [file,h] of Object.entries(data.candidateHashes)){
  assert.equal(sha(fs.readFileSync(p(file))),h,'prior candidate drift: '+file);
  priorCandidateFilesVerified++;
 }
}
const occV2=readJson('docs/audit/occupied-cpu-review-v2/verification-results.json');
for(const [file,h] of Object.entries(occV2.createdHashes)){
 assert.equal(sha(fs.readFileSync(p(file))),h,'occupied-cpu-v2 drift: '+file);
 priorCandidateFilesVerified++;
}

const checkAuditGroup=(rel,expectedAuditSha,mapKey='candidateHashes')=>{
 assert.equal(sha(fs.readFileSync(p(rel))),expectedAuditSha,'audit drift: '+rel);
 const data=readJson(rel);
 let count=0;
 for(const [file,h] of Object.entries(data[mapKey])){
  assert.equal(sha(fs.readFileSync(p(file))),h,'file drift: '+file);
  count++;
 }
 return count;
};
const v1Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/timing-r1-harness-checks.json','91decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa');
const v2Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/timing-r1-harness-v2-checks.json','bffb545e063d6c1ef48272bc4241e2e744ba468ab293de8d2960f7f86ecaff19');
const v3Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/timing-r1-harness-v3-checks.json','c97f482326be5f0694ca1643b699430e62962115af7be5140e2fa66987e528ab');
const propV2Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v2/containment-proposal-v2-checks.json','0adb8b53deae558a295ef9b64c2a26f82e443d84425c9020f9fca5b2f1c1c177','submittedHashes');

const receipt=readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(receipt.attemptsAuthorized,0);
assert.equal(receipt.attemptConsumed,false);
assert.equal(receipt.measurementExecution,'deferred_pending_separate_authorization');
assert.equal(fs.existsSync(p('calibration/region-lab/native/timing-r1-win32-job-broker.exe')),false,'broker binary must NOT be compiled before approval');

const guideRel='docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL-V3.md';
const runnerRel=path.relative(repoRoot,__filename).replaceAll('\\','/');
const result={
 kind:'timing-r1-win32-containment-proposal-v3-checks',
 generatedAt:new Date().toISOString(),
 parentPacketSha256:parentSha256,
 proposal:{
  file:proposalRel,
  sha256:proposalSha256,
  status:proposal.status,
  supersedesSha256s:proposal.supersedesProposals.map(x=>x.sha256),
 },
 compilerProbe:{
  executable:compilerExe,
  compilerSha256:proposal.toolchain.selectedCompiler.sha256,
  supportedFlags,
  supportedFlagsProbeOutput:probeOut,
  negativeDeterministicProbeOutput:negOut,
  sourceFilesSupplied:false,
  binaryOutputRequested:false,
  compilationPerformed:false,
  brokerCompiled:false,
  brokerExecuted:false,
 },
 contractCheckPassed:true,
 protocolRegressions,
 faultyProposalVariantsRejected:faultyChecks,
 preservation:{
  registeredDiagnosticSourcesVerified:Object.keys(pgReg.sources).length,
  savedMeasuredArtifactsVerified:Object.keys(pgMan).length,
  priorCandidateFilesVerified,
  v1CandidateFilesVerified:v1Count,
  v2CandidateFilesVerified:v2Count,
  v3CandidateFilesVerified:v3Count,
  proposalV2SubmittedFilesVerified:propV2Count,
  originalProposalV1Sha256Preserved:'7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739',
  supersededProposalV2Sha256Preserved:'8da2c6c92d9ab318eb062d2f5416f61524589474b8ec24963be3e0de2b2b337b',
 },
 submittedHashes:{
  [proposalRel]:proposalSha256,
  [guideRel]:sha(fs.readFileSync(p(guideRel))),
  [runnerRel]:sha(fs.readFileSync(__filename)),
 },
 authorization:{
  engineering:receipt.engineering,
  measurementExecution:receipt.measurementExecution,
  attemptsAuthorized:receipt.attemptsAuthorized,
  attemptConsumed:receipt.attemptConsumed,
 },
 physicalProbeExecuted:false,
 stage8Complete:false,
};

fs.mkdirSync(path.dirname(outFile),{recursive:true});
fs.writeFileSync(outFile,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({
 proposal:result.proposal,
 compilerProbePassed:true,
 protocolRegressionsPassed:protocolRegressions.length,
 faultyVariantsCaught:faultyChecks.length,
 preservation:result.preservation,
 outFile,
 brokerCompiled:false,
 physicalProbeExecuted:false,
 stage8Complete:false,
},null,2));

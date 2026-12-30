import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {MessageChannel} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';

import {TimingBrokerSessionV4,ResourceBrokerProxyV4} from '../../../calibration/region-lab/lib/timing-r1-integration-v4.mjs';
import {collectTimingCellV4,TIMING_SOURCE_ALLOWLIST_V4} from '../../../calibration/region-lab/lib/timing-r1-harness-v4.mjs';
import {Win32JobBrokerClientV2} from '../../../calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs';
import {GuardedHostSamplerV3,createOwnedChildScopeV3} from '../../../calibration/region-lab/lib/timing-r1-native-v3.mjs';
import {SyntheticWorkerEndpointV3} from '../../../calibration/region-lab/lib/timing-r1-workers-v3.mjs';
import {powerQuerySpec} from '../../../calibration/region-lab/lib/timing-r1-host-sampler.mjs';
import {makePlans} from '../../../calibration/region-lab/lib/timing-r1-core.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const repoRoot=path.resolve(here,'../../..');
const p=rel=>path.join(repoRoot,rel);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
const fsha=rel=>sha(fs.readFileSync(p(rel)));
const readJson=rel=>JSON.parse(fs.readFileSync(p(rel),'utf8'));

const outFile=path.join(here,'review-evidence.json');
if(fs.existsSync(outFile)){
 throw new Error('EXCLUSIVE_REVIEW_EVIDENCE_EXISTS: '+outFile);
}

const receipt=readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
const containmentReceipt=readJson('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json');
const verFinalRel='docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/verification-final.json';
const verFinal=readJson(verFinalRel);
const proofOk={ok:true,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]};

// 1. Hash verification of V4 integration files, frozen V2 broker, receipts, diagnostic sources & PG artifacts.
const verifiedCandidateHashes={};
for(const [rel,expected] of Object.entries(verFinal.candidateHashes)){
 const actual=fsha(rel);
 assert.equal(actual,expected,`candidate hash mismatch: ${rel}`);
 verifiedCandidateHashes[rel]=actual;
}
const verFinalSha=fsha(verFinalRel);

const pinnedKeyArtifacts={
 'calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json':'4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3',
 'calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json':'c5a8cb1605a04fa6f682b17c99e9d21f32b66776caeb29ae6111f7cebaf24777',
 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs':'145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8',
 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe':'3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json':'ae5ab963ab49461b35532913b132df9cf7899208ed1a7fde44e242b38b0f91c0',
 'calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs':'324ac41dc1625bc7546b327e0e64213020b6b521fbe684ec3353acc7a5fbe233',
};
for(const [rel,expected] of Object.entries(pinnedKeyArtifacts)){
 assert.equal(fsha(rel),expected,`pinned artifact mismatch: ${rel}`);
}

const pgBase='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
const pgReg=readJson(pgBase+'registration.json');
const pgMan=readJson(pgBase+'manifest.json');
let frozenDiagCount=0;
for(const [file,h] of Object.entries(pgReg.sources)){assert.equal(fsha(file),h,`diag source mismatch: ${file}`);frozenDiagCount++;}
let savedPgCount=0;
for(const [file,h] of Object.entries(pgMan)){assert.equal(fsha(pgBase+file),h,`pg artifact mismatch: ${file}`);savedPgCount++;}
assert.equal(receipt.measurementExecution,'deferred_pending_separate_authorization');
assert.equal(receipt.attemptsAuthorized,0);
assert.equal(receipt.attemptConsumed,false);

// 2. Independently replay the 14 synthetic V4 integration tests (zero native processes).
const replay=spawnSync(process.execPath,['--max-old-space-size=192','--test','--test-reporter=tap','calibration/region-lab/test/timing-r1-integration-v4.test.mjs'],{
 cwd:repoRoot,encoding:'utf8',windowsHide:true,timeout:30000,
});
assert.equal(replay.status,0,replay.stdout+replay.stderr);
assert.match(replay.stdout,/# tests 14\r?\n/);
assert.match(replay.stdout,/# pass 14\r?\n/);
assert.match(replay.stdout,/# fail 0\r?\n/);

function makeSyntheticBroker(overrides={}){
 let seq=0;
 const broker=Object.create(Win32JobBrokerClientV2.prototype);
 Object.assign(broker,{
  now:()=>performance.now(),
  timeOrigin:performance.timeOrigin,
  pid:98765,
  start(){},
  async hello(){return {ok:true};},
  async launch(){
   return {ok:true,state:'suspended',jobId:'job-'+(++seq),pid:20000+seq,identityToken:'tok-'+seq,preExecutionBound:true,survivesWorkerTermination:true};
  },
  async resume(jobId){return {ok:true,state:'running',jobId};},
  async waitJobExit(){return {exitCode:0,stdout:'Online\n',stderr:'',outputBytes:7,outputBudgetExceeded:false};},
  async terminate(){return {ok:true,terminated:true,inBudget:true};},
  async verify(){return {...proofOk};},
  computeRemainingBudget(){return {cutoffExpired:false};},
  async setCleanupCutoff(){return {ok:true};},
  async shutdown(){return {ok:true,inBudgetVerified:true,exited:true,exitCode:0};},
  destroyStdinForEof(){},
  ...overrides,
 });
 return broker;
}

// =========================================================================
// REPRO 1 [P1]: collectTimingCellV4 skips worker/sampler close() & terminate()
// when session.beginCleanup() rejects (e.g. broker crashed or refused cutoff).
// =========================================================================
async function repro1WorkerCloseBypass(){
 const broker=makeSyntheticBroker({
  async setCleanupCutoff(){return {ok:false,reason:'CLEANUP_ALREADY_EXPIRED'};},
  async shutdown(){return {ok:false,inBudgetVerified:false,exited:false,reason:'BROKER_EXITED'};},
 });
 const session=new TimingBrokerSessionV4({receipt,containmentReceipt,kind:'synthetic',generation:'repro1',brokerFactory:()=>broker});
 await session.start();

 let resourceCloseCalls=0,echoCloseCalls=0,parentCloseCalls=0;
 const makeEp=role=>{
  const ep=new SyntheticWorkerEndpointV3({
   role,generation:`${role}-repro1`,
   handler:msg=>{if(msg.type==='init')ep.emit({type:'ready',generation:ep.generation,workerTimeOrigin:performance.timeOrigin,atWorker:1,preflightSample:{valid:true,cleanupComplete:true,callStart:0,callEnd:1,memoryCapturedAt:0,availableMiB:4096,logicalCpus:8,acPower:true,reasons:[]}});},
  });
  const origClose=ep.close.bind(ep);
  ep.close=async opts=>{
   if(role==='resource')resourceCloseCalls++;else echoCloseCalls++;
   return origClose(opts);
  };
  return ep;
 };
 const resource=makeEp('resource');
 const echo=makeEp('echo');
 await Promise.all([resource.start(),echo.start()]);
 const parentSampler={
  generation:'parent-repro1',
  mode:'synthetic',
  async close(){parentCloseCalls++;return {closed:true,cleanupComplete:true,timedOut:false,unresolvedScopeIds:[],faults:[],unverifiedQueries:0};},
 };

 const plan=makePlans()[0];
 const raw=await collectTimingCellV4(plan,{
  runId:'timing-r1-repro1',
  receipt,
  kind:'synthetic',
  workers:{resource,echo},
  parentSampler,
  containmentCoordinator:session.coordinator,
 },{
  // Minimal collect mimicking collectTimingCellV3:439,455-460 exact cleanup call sequence.
  collect:async(_p,opts)=>{
   const nowAt=performance.now();
   const deadline=nowAt+5000;
   const epoch=performance.timeOrigin+deadline;
   opts.containmentCoordinator.closing=true;
   opts.containmentCoordinator.cleanupDeadlineEpochMs=epoch;
   const resClose=await opts.workers.resource.close({deadlineAt:deadline,cleanupDeadlineEpochMs:epoch}).catch(e=>({closed:false,exited:false,failure:e.message}));
   const echoClose=await opts.workers.echo.close({deadlineAt:deadline,cleanupDeadlineEpochMs:epoch}).catch(e=>({closed:false,exited:false,failure:e.message}));
   const pClose=await opts.parentSampler.close({deadlineAt:deadline,cleanupDeadlineEpochMs:epoch}).catch(e=>({closed:false,cleanupComplete:false,failure:e.message}));
   return {
    cleanupComplete:false,
    roots:[],
    cleanup:{startedParent:nowAt,deadlineParent:deadline,cleanupDeadlineEpochMs:epoch,resource:resClose,echo:echoClose,parentSampler:pClose},
   };
  },
 });

 const result={
  reproduced:resourceCloseCalls===0&&echoCloseCalls===0&&parentCloseCalls===0&&resource.exited===false&&echo.exited===false,
  resourceCloseCalls,
  echoCloseCalls,
  parentCloseCalls,
  resourceExited:resource.exited,
  echoExited:echo.exited,
  resourceFailure:raw.cleanup.resource.failure,
  echoFailure:raw.cleanup.echo.failure,
  parentFailure:raw.cleanup.parentSampler.failure,
  brokerCleanupComplete:raw.broker.cleanupComplete,
 };
 assert.equal(result.reproduced,true,JSON.stringify(result));
 return result;
}

// =========================================================================
// REPRO 2 [P1]: TimingBrokerSessionV4.attachWorkerPort permanently locks
// inFlight=true if launchContained rejects/rolls back cleanly!
// =========================================================================
async function repro2InFlightDeadlock(){
 let launchAttempt=0;
 const broker=makeSyntheticBroker({
  async launch(){
   launchAttempt++;
   if(launchAttempt===1){
    // First launch fails with verified rollback (0 leaked OS processes).
    return {ok:false,rolledBack:true,verified:true,rootExited:true,remainingPids:[],pid:21001,reason:'ASSIGN_TO_JOB_FAILED_ROLLED_BACK'};
   }
   return {ok:true,state:'suspended',jobId:'job-2',pid:21002,identityToken:'tok-2',preExecutionBound:true,survivesWorkerTermination:true};
  },
 });
 const session=new TimingBrokerSessionV4({receipt,containmentReceipt,kind:'synthetic',generation:'repro2',brokerFactory:()=>broker});
 await session.start();
 const {port1,port2}=new MessageChannel();
 session.attachWorkerPort(port1);
 const proxy=new ResourceBrokerProxyV4({port:port2});
 try{
  const spec=powerQuerySpec(process.env.SystemRoot??'C:/Windows');
  let err1=null,err2=null;
  try{await proxy.launchContained(spec,null,{scopeId:'common-q1'});}catch(e){err1=e.message;}
  try{await proxy.launchContained(spec,null,{scopeId:'common-q2'});}catch(e){err2=e.message;}
  const result={
   reproduced:err1==='ASSIGN_TO_JOB_FAILED_ROLLED_BACK'&&/RESOURCE_LAUNCH_CLOSED_OR_BUSY/.test(err2??'')&&launchAttempt===1,
   firstLaunchError:err1,
   secondLaunchError:err2,
   brokerLaunchAttempts:launchAttempt,
   coordinatorUnresolved:session.coordinator.unresolvedCount(),
   backendUnresolvedRollbacks:session.backend.unresolvedRollbacks.length,
  };
  assert.equal(result.reproduced,true,JSON.stringify(result));
  return result;
 }finally{
  proxy.close();
  await session.close();
 }
}

// =========================================================================
// REPRO 3 [P1]: Normal GuardedHostSamplerV3 per-query verify fails with
// TIMING_R1_RESOURCE_REQUEST_DEADLINE whenever worker timeOrigin is even +2ms
// ahead of parent timeOrigin!
// =========================================================================
async function repro3CrossOriginDeadlineRejection(){
 let nowMs=100;
 const parentOrigin=1_796_000_000_000;
 const workerOrigin=parentOrigin+2; // +2ms worker timeOrigin skew!
 const broker=makeSyntheticBroker({now:()=>nowMs,timeOrigin:parentOrigin});
 const session=new TimingBrokerSessionV4({
  receipt,containmentReceipt,kind:'synthetic',generation:'repro3',
  now:()=>nowMs,timeOrigin:parentOrigin,brokerFactory:()=>broker,
 });
 await session.start();
 const {port1,port2}=new MessageChannel();
 session.attachWorkerPort(port1);
 const proxy=new ResourceBrokerProxyV4({port:port2,now:()=>nowMs,timeOrigin:workerOrigin});
 try{
  const sampler=new GuardedHostSamplerV3({
   kind:'synthetic',
   receipt,
   platform:'win32',
   systemRoot:process.env.SystemRoot??'C:/Windows',
   now:()=>nowMs,
   timeOrigin:workerOrigin,
   role:'common',
   generation:'common-repro3',
   dependencies:{
    synthetic:true,
    readMemory:()=>({availableMiB:4096,logicalCpus:8}),
    startOwnedQuery:(spec,onChunk)=>createOwnedChildScopeV3(spec,onChunk,{
     kind:'synthetic',receipt,synthetic:true,scopeId:'common-repro3-q1',
     systemRoot:process.env.SystemRoot??'C:/Windows',platform:'win32',
     containment:proxy,now:()=>nowMs,timeOrigin:workerOrigin,
    }),
   },
  });
  const sample=await sampler.sample({tickOffsetMs:0,preflight:true});
  const result={
   reproduced:sample.valid===false&&sample.cleanupComplete===false&&sample.reasons.some(r=>r.includes('RESOURCE_REQUEST_DEADLINE'))&&session.coordinator.unresolvedCount()===1,
   workerOriginOffsetMs:workerOrigin-parentOrigin,
   sampleValid:sample.valid,
   sampleCleanupComplete:sample.cleanupComplete,
   sampleReasons:sample.reasons,
   coordinatorUnresolvedAfterFailedVerify:session.coordinator.unresolvedCount(),
  };
  assert.equal(result.reproduced,true,JSON.stringify(result));
  return result;
 }finally{
  proxy.close();
  session.coordinator.containers.clear();
  await session.close();
 }
}

// =========================================================================
// REPRO 4 [P1]: onPreResume registers container in coordinator.containers;
// when broker.resume() fails and rollbackJobStrict verifies exit, the ghost
// entry stays stuck in coordinator.containers forever -> session.close() fails!
// =========================================================================
async function repro4GhostCoordinatorEntryOnResumeRollback(){
 let verifyCalls=0;
 const broker=makeSyntheticBroker({
  async resume(){return {ok:false,reason:'RESUME_REJECTED'};},
  async verify(){
   verifyCalls++;
   // First verify (during rollbackJobStrict) proves job exited & closes broker handle.
   if(verifyCalls===1)return {...proofOk};
   // Any later verify on the already-closed job returns UNKNOWN_OR_CLOSED_JOB (matching real C# broker!).
   return {ok:false,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[],reason:'UNKNOWN_OR_CLOSED_JOB'};
  },
 });
 const session=new TimingBrokerSessionV4({receipt,containmentReceipt,kind:'synthetic',generation:'repro4',brokerFactory:()=>broker});
 await session.start();
 const {port1,port2}=new MessageChannel();
 session.attachWorkerPort(port1);
 const proxy=new ResourceBrokerProxyV4({port:port2});
 try{
  const spec=powerQuerySpec(process.env.SystemRoot??'C:/Windows');
  let launchErr=null;
  try{await proxy.launchContained(spec,null,{scopeId:'common-resume-fail'});}catch(e){launchErr=e.message;}
  const unresolvedAfterVerifiedRollback=session.coordinator.unresolvedCount();
  const quarantineRecord=session.coordinator.quarantined.at(-1)??null;
  const closeRes=await session.close();
  const result={
   reproduced:launchErr==='RESUME_REJECTED'&&quarantineRecord?.rolledBack===true&&unresolvedAfterVerifiedRollback===1&&closeRes.cleanupComplete===false&&closeRes.unresolvedContainers===1,
   launchError:launchErr,
   quarantineRolledBack:quarantineRecord?.rolledBack??null,
   unresolvedAfterVerifiedRollback,
   backendUnresolvedRollbacks:session.backend.unresolvedRollbacks.length,
   sessionCloseCleanupComplete:closeRes.cleanupComplete,
   sessionCloseUnresolvedContainers:closeRes.unresolvedContainers,
  };
  assert.equal(result.reproduced,true,JSON.stringify(result));
  return result;
 }finally{
  proxy.close();
 }
}

// =========================================================================
// REPRO 5 [P2]: outputBudgetExceeded:true is accepted as valid:true when
// broker truncates stdout (7B 'Online\n') + stderr (1017B) to 1024B!
// =========================================================================
async function repro5TruncatedOutputBudgetAccepted(){
 const broker=makeSyntheticBroker({
  async waitJobExit(){
   return {
    exitCode:0,
    stdout:'Online\n',
    stderr:'e'.repeat(1017),
    outputBytes:1024,
    outputBudgetExceeded:true,
   };
  },
 });
 const session=new TimingBrokerSessionV4({receipt,containmentReceipt,kind:'synthetic',generation:'repro5',brokerFactory:()=>broker});
 await session.start();
 const {port1,port2}=new MessageChannel();
 session.attachWorkerPort(port1);
 const proxy=new ResourceBrokerProxyV4({port:port2});
 try{
  const sampler=new GuardedHostSamplerV3({
   kind:'synthetic',
   receipt,
   platform:'win32',
   systemRoot:process.env.SystemRoot??'C:/Windows',
   role:'common',
   generation:'common-repro5',
   dependencies:{
    synthetic:true,
    readMemory:()=>({availableMiB:4096,logicalCpus:8}),
    startOwnedQuery:(spec,onChunk)=>createOwnedChildScopeV3(spec,onChunk,{
     kind:'synthetic',receipt,synthetic:true,scopeId:'common-repro5-q1',
     systemRoot:process.env.SystemRoot??'C:/Windows',platform:'win32',
     containment:proxy,
    }),
   },
  });
  const sample=await sampler.sample({tickOffsetMs:0,preflight:true});
  const result={
   reproduced:sample.valid===true&&sample.acPower===true&&sample.reasons.length===0,
   sampleValid:sample.valid,
   sampleAcPower:sample.acPower,
   sampleReasons:sample.reasons,
   brokerReportedOutputBudgetExceeded:true,
   brokerReportedOutputBytes:1024,
  };
  assert.equal(result.reproduced,true,JSON.stringify(result));
  return result;
 }finally{
  proxy.close();
  await session.close();
 }
}

// =========================================================================
// CHECK 6: Static allowlist & submitted Fault #2 evidence audit.
// =========================================================================
function checkAllowlistAndFault2(){
 const allow=new Set(TIMING_SOURCE_ALLOWLIST_V4);
 const omittedTestAndRunnerDeps=[
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2-native.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs',
  'docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/mutant-loader.mjs',
 ].filter(f=>!allow.has(f)&&fs.existsSync(p(f)));

 const fault2=verFinal.faults.find(f=>f.name==='resource ownership check removed');
 const fault2WasTypeError=Boolean(fault2?.stdout?.includes("Cannot read properties of undefined (reading 'containerId')"));
 return {
  allowlistCount:TIMING_SOURCE_ALLOWLIST_V4.length,
  omittedTestAndRunnerDeps,
  fault2Name:fault2?.name??null,
  fault2CaughtViaTypeErrorNotCrossContainerLeak:fault2WasTypeError,
  verificationFinalReusedPriorRun:verFinal.reusedPassingTestsAndFaultsFrom,
 };
}

const evidence={
 date:'2026-12-01',
 kind:'antigravity-v4-integration-independent-review',
 head:spawnSync('git',['rev-parse','--short','HEAD'],{cwd:repoRoot,encoding:'utf8'}).stdout.trim(),
 nativeWorkloadsExecuted:false,
 physicalPreflightOrCampaignExecuted:false,
 stage8Complete:false,
 verifiedHashes:{
  verificationFinal:{file:verFinalRel,sha256:verFinalSha},
  candidateFiles:verifiedCandidateHashes,
  pinnedKeyArtifacts,
  frozenDiagnosticSourcesVerified:frozenDiagCount,
  savedPgArtifactsVerified:savedPgCount,
  timingReceiptDeferred:{
   measurementExecution:receipt.measurementExecution,
   attemptsAuthorized:receipt.attemptsAuthorized,
   attemptConsumed:receipt.attemptConsumed,
  },
 },
 independentReplay:{
  file:'calibration/region-lab/test/timing-r1-integration-v4.test.mjs',
  status:replay.status,
  tests:14,
  pass:14,
  fail:0,
 },
 reproductions:{
  repro1_workerCloseBypassOnBeginCleanupFailure:await repro1WorkerCloseBypass(),
  repro2_inFlightPermanentDeadlockAfterRolledBackLaunch:await repro2InFlightDeadlock(),
  repro3_crossOriginResourceRequestDeadlineRejection:await repro3CrossOriginDeadlineRejection(),
  repro4_ghostCoordinatorEntryOnResumeRollback:await repro4GhostCoordinatorEntryOnResumeRollback(),
  repro5_truncatedOutputBudgetExceededAccepted:await repro5TruncatedOutputBudgetAccepted(),
 },
 evidenceAndAllowlistChecks:checkAllowlistAndFault2(),
};

fs.writeFileSync(outFile,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({
 head:evidence.head,
 independentReplay:evidence.independentReplay,
 reproductionsSummary:Object.fromEntries(Object.entries(evidence.reproductions).map(([k,v])=>[k,v.reproduced])),
 evidenceAndAllowlistChecks:evidence.evidenceAndAllowlistChecks,
 evidenceSha256:sha(fs.readFileSync(outFile)),
 outFile,
},null,2));

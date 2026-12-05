import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {MessageChannel,Worker} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {
 BROKER_V2_SOURCE_SHA,
 DEFAULT_BROKER_V2_EXE,
 DEFAULT_BROKER_V2_SRC,
 FROZEN_BROKER_V2_BINARY_SHA,
 WIN32_CONTAINMENT_V4_PROPOSAL_SHA,
 Win32JobBrokerClientV2,
 Win32JobContainmentBackendV2,
 assertWin32ContainmentV4Approval,
 verifyFrozenBrokerV2Provenance,
} from '../lib/timing-r1-win32-broker-adapter-v2.mjs';
import {ParentContainmentCoordinatorV3,fileHash} from '../lib/timing-r1-native-v3.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const repoRoot=path.resolve(here,'../../..');
const p=rel=>path.join(repoRoot,rel);

const v4Receipt=JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json'),'utf8'));
const v3Receipt=JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json'),'utf8'));
const timingReceipt=JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1.json'),'utf8'));
const buildProv=JSON.parse(fs.readFileSync(p('docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json'),'utf8'));

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function isPidAlive(pid){
 if(!Number.isSafeInteger(pid)||pid<=0)return false;
 try{
  process.kill(pid,0);
  return true;
 }catch(error){
  return error?.code==='EPERM';
 }
}

async function waitPidDead(pid,maxMs=4000){
 const end=performance.now()+maxMs;
 while(performance.now()<end){
  if(!isPidAlive(pid))return true;
  await sleep(25);
 }
 return !isPidAlive(pid);
}

test('1. V4 provenance freeze, receipt guard, V3 receipt refusal, and binary/source tamper refusal',()=>{
 assert.equal(v4Receipt.proposalSha256,WIN32_CONTAINMENT_V4_PROPOSAL_SHA);
 assert.equal(v4Receipt.brokerV2EngineeringApproved,true);
 assert.equal(v4Receipt.isolatedControlledNativeContainmentTestsApproved,true);
 assert.equal(v4Receipt.physicalTimingCampaignAuthorized,false);
 assert.equal(timingReceipt.measurementExecution,'deferred_pending_separate_authorization');
 assert.equal(timingReceipt.attemptsAuthorized,0);

 assert.equal(buildProv.frozenBinary.sha256,FROZEN_BROKER_V2_BINARY_SHA);
 assert.equal(buildProv.source.sha256,BROKER_V2_SOURCE_SHA);
 assert.equal(fileHash(DEFAULT_BROKER_V2_EXE),FROZEN_BROKER_V2_BINARY_SHA);
 assert.equal(fileHash(DEFAULT_BROKER_V2_SRC),BROKER_V2_SOURCE_SHA);

 assert.throws(()=>assertWin32ContainmentV4Approval(v3Receipt,{mode:'power-query'}),/TIMING_R1_BROKER_V4_NOT_APPROVED/);
 assert.throws(()=>assertWin32ContainmentV4Approval({...v4Receipt,proposalSha256:'0'.repeat(64)},{mode:'power-query'}),/TIMING_R1_BROKER_V4_NOT_APPROVED/);
 assert.throws(()=>assertWin32ContainmentV4Approval({...v4Receipt,brokerV2EngineeringApproved:false}),/TIMING_R1_BROKER_V4_NOT_APPROVED/);
 assert.throws(()=>assertWin32ContainmentV4Approval({...v4Receipt,isolatedControlledNativeContainmentTestsApproved:false},{mode:'controlled-self-test'}),/TIMING_R1_CONTROLLED_NATIVE_TESTS_NOT_APPROVED/);
 assert.throws(()=>verifyFrozenBrokerV2Provenance({expectedBinarySha:'0'.repeat(64)}),/TIMING_R1_FROZEN_BROKER_V2_BINARY_HASH_MISMATCH/);
 assert.throws(()=>verifyFrozenBrokerV2Provenance({expectedSourceSha:'0'.repeat(64)}),/TIMING_R1_FROZEN_BROKER_V2_SOURCE_HASH_MISMATCH/);

 const prov=verifyFrozenBrokerV2Provenance();
 assert.equal(prov.binarySha256,FROZEN_BROKER_V2_BINARY_SHA);
 assert.equal(prov.sourceSha256,BROKER_V2_SOURCE_SHA);
});

test('2. --mode=power-query isolation (rejects test_slow_exit_for_cutoff & all test profiles/hooks) + real approved POWER_COMMAND via 2-phase launch->resume',async()=>{
 const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'power-query'});
 broker.start();
 try{
  const anchor=await broker.hello('v4-pq-1');
  assert.ok(anchor.brokerPid>0);
  assert.ok(anchor.brokerTickFrequency>0);

  // Reject every test profile, fault hook, and arbitrary command in power-query mode!
  assert.equal((await broker.launch({scopeId:'pq-bad-1',profile:'test_slow_exit_for_cutoff'})).reason,'WORKLOAD_NOT_ALLOWED');
  assert.equal((await broker.launch({scopeId:'pq-bad-2',profile:'test_spawn_grandchild_and_exit_root'})).reason,'WORKLOAD_NOT_ALLOWED');
  assert.equal((await broker.launch({scopeId:'pq-bad-3',profile:'test_breakaway_attempt'})).reason,'WORKLOAD_NOT_ALLOWED');
  assert.equal((await broker.launch({scopeId:'pq-bad-4',profile:'test_power_query_exact'})).reason,'WORKLOAD_NOT_ALLOWED');
  assert.equal((await broker.launch({scopeId:'pq-bad-5',profile:'power_query_exact',simulateAssignFailure:true})).reason,'FAULT_HOOK_FORBIDDEN_IN_MODE');
  assert.equal((await broker.sendRequest({type:'launch',scopeId:'pq-bad-6',profile:'power_query_exact',executable:'cmd.exe'})).reason,'ARBITRARY_COMMAND_FORBIDDEN');

  // Real approved POWER_COMMAND via two-phase launch (suspended) -> register -> resume!
  const backend=new Win32JobContainmentBackendV2({brokerClient:broker,defaultProfile:'power_query_exact'});
  let registeredState=null;
  const launched=await backend.launchContained({},null,{
   scopeId:'pq-real-1',
   onPreResume:async binding=>{registeredState=binding.state;},
  });
  assert.equal(registeredState,'suspended');
  assert.equal(launched.preExecutionBound,true);
  assert.equal(launched.survivesWorkerTermination,true);
  const done=await launched.completion;
  assert.equal(done.exitCode,0,JSON.stringify(done));
  assert.match(done.stdout.trim(),/^(Online|Offline|Unknown)$/);
  assert.equal(done.outputBudgetExceeded,false);
  const proof=await broker.verify(launched.containerId);
  assert.equal(proof.exited,true);
  assert.equal(proof.verified,true);
  assert.deepEqual(proof.remainingPids,[]);
 }finally{
  const shut=await broker.shutdown({timeoutMs:3000});
  assert.equal(shut.exited,true);
  assert.equal(shut.inBudgetVerified,true);
 }
});

test('3. Real native Finding 1: delayed & rejected onPreResume prove ZERO child code executes before explicit resume',async()=>{
 const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
 broker.start();
 try{
  await broker.hello('v4-preresume-1');
  const backend=new Win32JobContainmentBackendV2({brokerClient:broker});

  // 3A: Rejected onPreResume after 250ms delay -> suspended process never runs, rolled back with verified exit proof!
  const rollbacks=[];
  const unresolved=[];
  let suspendedPid=null;
  let suspendedJobId=null;
  await assert.rejects(
   ()=>backend.launchContained({},null,{
    scopeId:'pre-rej-1',
    profile:'test_spawn_grandchild_and_exit_root',
    onPreResume:async binding=>{
     suspendedPid=binding.pid;
     suspendedJobId=binding.containerId;
     assert.equal(binding.state,'suspended');
     assert.equal(isPidAlive(binding.pid),true,'process must exist suspended before registration');
     await sleep(250);
     // Still suspended after 250ms: zero job-exited event, zero child stdout/grandchild!
     assert.equal(broker.jobEvents.has(binding.containerId),false);
     assert.equal(isPidAlive(binding.pid),true);
     throw new Error('REGISTRATION_REFUSED');
    },
    onRollback:info=>rollbacks.push(info),
    onUnresolved:info=>unresolved.push(info),
   }),
   /REGISTRATION_REFUSED/,
  );
  assert.equal(rollbacks.length,1);
  assert.equal(rollbacks[0].rolledBack,true);
  assert.equal(rollbacks[0].verified,true);
  assert.equal(unresolved.length,0);
  assert.equal(await waitPidDead(suspendedPid),true,'rejected suspended child must be dead');
  assert.equal(broker.jobEvents.has(suspendedJobId),false,'rejected suspended child must never emit job-exited');

  // 3B: Delayed 250ms onPreResume that succeeds -> child executes ONLY after explicit resume; double-resume rejected!
  const order=[];
  const launched=await backend.launchContained({},null,{
   scopeId:'pre-ok-1',
   profile:'test_power_query_exact',
   onPreResume:async binding=>{
    order.push('onPreResume-start');
    assert.equal(binding.state,'suspended');
    await sleep(250);
    assert.equal(broker.jobEvents.has(binding.containerId),false);
    order.push('onPreResume-done');
   },
  });
  order.push('after-resume');
  const done=await launched.completion;
  assert.equal(done.exitCode,0);
  assert.match(done.stdout.trim(),/^(Online|Offline|Unknown)$/);
  assert.deepEqual(order,['onPreResume-start','onPreResume-done','after-resume']);
  // Double-resume on already-running/completed job fails closed!
  const dupResume=await broker.resume(launched.containerId);
  assert.equal(dupResume.ok,false);
  assert.ok(dupResume.reason==='JOB_NOT_SUSPENDED'||dupResume.reason==='UNKNOWN_OR_CLOSED_JOB',JSON.stringify(dupResume));
  const ver=await broker.verify(launched.containerId);
  assert.equal(ver.exited,true);
  assert.equal(ver.verified,true);
 }finally{
  await broker.shutdown({timeoutMs:3000});
 }
});

test('4. Real native Finding 2: simulateAssignFailure verified rollback AND broker-crash negative rollback fail-closed',async()=>{
 // 4A: Real CREATE_SUSPENDED assign failure rollback -> verified exit with 0 live processes.
 {
  const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
  broker.start();
  try{
   await broker.hello('v4-assign-fail-1');
   const backend=new Win32JobContainmentBackendV2({brokerClient:broker});
   const rollbacks=[];
   const unresolved=[];
   await assert.rejects(
    ()=>backend.launchContained({},null,{
     scopeId:'assign-rb-1',
     profile:'test_power_query_exact',
     simulateAssignFailure:true,
     onRollback:info=>rollbacks.push(info),
     onUnresolved:info=>unresolved.push(info),
    }),
    /ASSIGN_TO_JOB_FAILED_ROLLED_BACK/,
   );
   assert.equal(rollbacks.length,1);
   assert.equal(rollbacks[0].rolledBack,true);
   assert.equal(rollbacks[0].verified,true);
   assert.equal(unresolved.length,0);
   assert.equal(await waitPidDead(rollbacks[0].pid),true);
  }finally{
   await broker.shutdown({timeoutMs:3000});
  }
 }

 // 4B: Real broker crash during onPreResume -> terminate/verify cannot prove exit -> rolledBack:false + unresolved preserved!
 {
  const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
  broker.start();
  await broker.hello('v4-crash-rb-1');
  const backend=new Win32JobContainmentBackendV2({brokerClient:broker});
  const rollbacks=[];
  const unresolved=[];
  let childPid=null;

  await assert.rejects(
   ()=>backend.launchContained({},null,{
    scopeId:'crash-rb-1',
    profile:'test_slow_exit_for_cutoff',
    onPreResume:async binding=>{
     childPid=binding.pid;
     broker.destroyStdinForEof();
     await broker.exitPromise;
     throw new Error('REGISTRATION_REFUSED_AFTER_BROKER_DEATH');
    },
    onRollback:info=>rollbacks.push(info),
    onUnresolved:info=>unresolved.push(info),
   }),
   /REGISTRATION_REFUSED_AFTER_BROKER_DEATH/,
  );

  // Adapter MUST fail closed (never fabricate rolledBack:true when broker exited without proof!).
  assert.equal(rollbacks.length,1);
  assert.equal(rollbacks[0].rolledBack,false);
  assert.equal(rollbacks[0].verified,false);
  assert.equal(unresolved.length,1);
  assert.equal(backend.unresolvedRollbacks.length,1);
  // Kernel KILL_ON_JOB_CLOSE still guarantees 0 OS process leaks!
  assert.equal(await waitPidDead(childPid),true);
  // Calling shutdown() after crash MUST NOT claim inBudgetVerified:true!
  const postShut=await broker.shutdown({timeoutMs:2000});
  assert.equal(postShut.ok,false);
  assert.equal(postShut.alreadyExited,true);
  assert.equal(postShut.inBudgetVerified,false);
  assert.equal(postShut.historicalInBudgetVerified,false);
 }
});

test('5. Real native Finding 3: near-cutoff & in-budget multi-job (cap=2) slow-exit shutdown clamping + repeat historical proof',async()=>{
 // 5A: Two concurrent real 10s slow-exit jobs shut down cleanly IN BUDGET, then repeat shutdown returns historical proof!
 {
  const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
  broker.start();
  await broker.hello('v4-slow-inbudget-1');
  const backend=new Win32JobContainmentBackendV2({brokerClient:broker});
  const j1=await backend.launchContained({},null,{scopeId:'slow-1',profile:'test_slow_exit_for_cutoff'});
  const j2=await backend.launchContained({},null,{scopeId:'slow-2',profile:'test_slow_exit_for_cutoff'});
  // MaxConcurrentJobs = 2 enforced on 3rd concurrent launch!
  const j3=await broker.launch({scopeId:'slow-3',profile:'test_slow_exit_for_cutoff'});
  assert.equal(j3.ok,false);
  assert.equal(j3.reason,'BROKER_INFLIGHT_JOB_CAP');
  assert.equal(isPidAlive(j1.pid),true);
  assert.equal(isPidAlive(j2.pid),true);

  const lockRes=await broker.setCleanupCutoff({cleanupDeadlineParentMs:performance.now()+4500});
  assert.equal(lockRes.ok,true);

  const shut1=await broker.shutdown({timeoutMs:4500});
  assert.equal(shut1.ok,true,JSON.stringify(shut1));
  assert.equal(shut1.inBudgetVerified,true);
  assert.equal(shut1.freshVerification,true);
  assert.equal(shut1.exited,true);
  assert.equal(shut1.exitCode,0);
  assert.equal(await waitPidDead(j1.pid),true);
  assert.equal(await waitPidDead(j2.pid),true);

  const shut2=await broker.shutdown({timeoutMs:4500});
  assert.equal(shut2.ok,true);
  assert.equal(shut2.alreadyExited,true);
  assert.equal(shut2.inBudgetVerified,false);
  assert.equal(shut2.freshVerification,false);
  assert.equal(shut2.historicalInBudgetVerified,true);
  assert.equal(shut2.reason,'PRIOR_VERIFIED_SHUTDOWN_CACHED');
 }

 // 5B: Near-cutoff / expired multi-job shutdown clamps tightly (never 2x2000ms=4000ms), kills both jobs, and reports expired!
 {
  const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
  broker.start();
  await broker.hello('v4-slow-nearcut-1');
  const backend=new Win32JobContainmentBackendV2({brokerClient:broker});
  const j1=await backend.launchContained({},null,{scopeId:'near-1',profile:'test_slow_exit_for_cutoff'});
  const j2=await backend.launchContained({},null,{scopeId:'near-2',profile:'test_slow_exit_for_cutoff'});
  assert.equal(isPidAlive(j1.pid),true);
  assert.equal(isPidAlive(j2.pid),true);

  // Lock tight cutoff 120ms from now, wait 140ms so cutoff is crossed, then call shutdown!
  const lockRes=await broker.setCleanupCutoff({cleanupDeadlineParentMs:performance.now()+120});
  assert.equal(lockRes.ok,true);
  await sleep(140);

  const t0=performance.now();
  const shut=await broker.shutdown({timeoutMs:4000});
  const elapsed=performance.now()-t0;
  assert.ok(elapsed<1500,`expired shutdown must not stall for 2x2000ms; took ${elapsed}ms`);
  assert.equal(shut.ok,false);
  assert.equal(shut.inBudgetVerified,false);
  assert.equal(shut.expiredBeforeShutdown,true);
  // Emergency KILL_ON_JOB_CLOSE still kills BOTH real 10s PowerShell processes cleanly!
  await Promise.race([broker.exitPromise,sleep(3000)]);
  assert.equal(broker.exited,true);
  assert.equal(await waitPidDead(j1.pid),true);
  assert.equal(await waitPidDead(j2.pid),true);
 }
});

test('6. Real native Finding 4: broker immediately rejects byte 4097 without newline/EOF, emits fatal JSON, exits, and kills live grandchild',async()=>{
 const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
 broker.start();
 await broker.hello('v4-oversize-1');
 const backend=new Win32JobContainmentBackendV2({brokerClient:broker});

 // Launch real grandchild-spawning job so we prove fatal oversize frame ALSO cleans up active jobs!
 const launched=await backend.launchContained({},null,{scopeId:'ov-gc-1',profile:'test_spawn_grandchild_and_exit_root'});
 const done=await launched.completion;
 const m=done.stdout.match(/GRANDCHILD_PID=(\d+)/);
 assert.ok(m,`expected GRANDCHILD_PID in stdout: ${JSON.stringify(done)}`);
 const gcPid=Number(m[1]);
 assert.equal(isPidAlive(gcPid),true);

 // Capture raw stdout frames directly to verify immediate fatal JSON without waiting for newline/EOF.
 const rawChunks=[];
 broker.child.stdout.on('data',c=>rawChunks.push(Buffer.isBuffer(c)?c:Buffer.from(c,'utf8')));

 const t0=performance.now();
 // Write 4097 bytes with NO newline and WITHOUT closing stdin!
 broker.child.stdin.write(Buffer.alloc(4097,0x61));
 const exitInfo=await Promise.race([broker.exitPromise,sleep(3000).then(()=>({timedOut:true}))]);
 const elapsed=performance.now()-t0;

 assert.equal(exitInfo.timedOut,undefined,`broker must reject byte 4097 immediately without waiting for newline/EOF (elapsed=${elapsed}ms)`);
 assert.equal(exitInfo.exitCode,1);
 const rawOut=Buffer.concat(rawChunks).toString('utf8');
 assert.match(rawOut,/"reason":"CONTROL_LINE_TOO_LARGE","fatal":true/);
 assert.equal(await waitPidDead(gcPid),true,'surviving grandchild must be killed on fatal oversize rejection');
});

test('7. Real native grandchild survival + QueryInformationJobObject + TerminateJobObject + Win32 no-breakaway (ERROR_ACCESS_DENIED=5)',async()=>{
 const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
 broker.start();
 try{
  await broker.hello('v4-gc-ba-1');
  const backend=new Win32JobContainmentBackendV2({brokerClient:broker});

  // 7A: Grandchild survives root exit, observed in QueryInformationJobObject, killed by TerminateJobObject!
  const gcJob=await backend.launchContained({},null,{scopeId:'gc-v2-1',profile:'test_spawn_grandchild_and_exit_root'});
  const gcDone=await gcJob.completion;
  const m=gcDone.stdout.match(/GRANDCHILD_PID=(\d+)/);
  assert.ok(m,JSON.stringify(gcDone));
  const gcPid=Number(m[1]);
  assert.equal(await waitPidDead(gcJob.pid),true);
  assert.equal(isPidAlive(gcPid),true);

  const preVer=await broker.verify(gcJob.containerId);
  assert.equal(preVer.exited,false);
  assert.equal(preVer.verified,true);
  assert.equal(preVer.descendantsChecked,true);
  assert.ok(preVer.remainingPids.includes(gcPid),JSON.stringify(preVer));

  const term=await broker.terminate(gcJob.containerId);
  assert.equal(term.ok,true);
  const postVer=await broker.verify(gcJob.containerId);
  assert.equal(postVer.exited,true);
  assert.equal(postVer.verified,true);
  assert.deepEqual(postVer.remainingPids,[]);
  assert.equal(await waitPidDead(gcPid),true);

  // 7B: Real Win32 no-breakaway enforcement (CREATE_BREAKAWAY_FROM_JOB fails with Win32 error 5).
  const baJob=await backend.launchContained({},null,{scopeId:'ba-v2-1',profile:'test_breakaway_attempt'});
  const baDone=await baJob.completion;
  assert.equal(baDone.exitCode,0,JSON.stringify(baDone));
  assert.match(baDone.stdout,/BREAKAWAY_OK=0;BREAKAWAY_ERR=5;CONTAINED_PID=(\d+)/);
  const containedPid=Number(baDone.stdout.match(/CONTAINED_PID=(\d+)/)[1]);
  assert.ok(containedPid>0);
  assert.equal(isPidAlive(containedPid),true);
  await broker.terminate(baJob.containerId);
  const baVer=await broker.verify(baJob.containerId);
  assert.equal(baVer.exited,true);
  assert.deepEqual(baVer.remainingPids,[]);
  assert.equal(await waitPidDead(containedPid),true);
 }finally{
  const shut=await broker.shutdown({timeoutMs:3000});
  assert.equal(shut.inBudgetVerified,true);
 }
});

test('8. Real forced Node worker.terminate() survival, real stdin EOF KILL_ON_JOB_CLOSE + handle isolation, and immutable hello-anchored Stopwatch deadline',async()=>{
 // 8A: Real Node Worker -> MessageChannel -> ParentContainmentCoordinatorV3 -> Win32JobContainmentBackendV2 -> forced worker.terminate()!
 {
  const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
  broker.start();
  try{
   await broker.hello('v4-worker-term-1');
   const backend=new Win32JobContainmentBackendV2({brokerClient:broker});
   const coordinator=new ParentContainmentCoordinatorV3({backend,receipt:timingReceipt,kind:'synthetic'});
   const {port1,port2}=new MessageChannel();
   let launchedGcPid=null;

   // Parent handles worker launch request via two-phase launch -> registerContainer (pre-resume!) -> resume.
   port1.on('message',async msg=>{
    if(msg?.type==='worker-launch-gc'){
     const launched=await backend.launchContained({},null,{
      scopeId:'wk-gc-1',
      profile:'test_spawn_grandchild_and_exit_root',
      onPreResume:async binding=>{
       const reg=coordinator.registerContainer({...binding,role:'resource-worker'});
       assert.equal(reg.ok,true);
      },
     });
     const done=await launched.completion;
     const m=done.stdout.match(/GRANDCHILD_PID=(\d+)/);
     launchedGcPid=m?Number(m[1]):null;
     port1.postMessage({type:'launched',gcPid:launchedGcPid});
    }
   });

   const workerCode=`
    const {parentPort,workerData}=require('node:worker_threads');
    const port=workerData.port;
    port.on('message',msg=>{
     if(msg.type==='launched'){
      parentPort.postMessage({type:'ready-to-kill',gcPid:msg.gcPid});
     }
    });
    port.postMessage({type:'worker-launch-gc'});
    setInterval(()=>{},1000);
   `;
   const worker=new Worker(workerCode,{eval:true,workerData:{port:port2},transferList:[port2]});
   const readyMsg=await new Promise((resolve,reject)=>{
    worker.once('message',resolve);
    worker.once('error',reject);
   });
   assert.ok(readyMsg.gcPid>0);
   assert.equal(isPidAlive(readyMsg.gcPid),true);

   // Forcibly terminate the live Node worker while grandchild is alive!
   await worker.terminate();
   port1.close();
   assert.equal(isPidAlive(readyMsg.gcPid),true,'grandchild survives worker.terminate() until parent coordinator kills Job');

   const t0=performance.now();
   const cleanupEpoch=performance.timeOrigin+performance.now()+4000;
   await broker.setCleanupCutoff({cleanupDeadlineParentMs:performance.now()+4000});
   const clean=await coordinator.terminateAndVerifyAll({
    cleanupDeadlineEpochMs:cleanupEpoch,
    setTimer:(fn,ms)=>setTimeout(fn,ms),
    clearTimer:id=>clearTimeout(id),
   });
   const elapsed=performance.now()-t0;
   assert.ok(elapsed<5000,`cleanup must finish <5000ms, took ${elapsed}ms`);
   assert.equal(clean.cleanupComplete,true,JSON.stringify(clean));
   assert.equal(clean.timedOut,false);
   assert.equal(coordinator.unresolvedCount(),0);
   assert.equal(await waitPidDead(readyMsg.gcPid),true);
  }finally{
   await broker.shutdown({timeoutMs:3000});
  }
 }

 // 8B: Real broker stdin EOF -> immediate KILL_ON_JOB_CLOSE + child handle-inheritance isolation + shutdown returns ok:false/inBudgetVerified:false.
 {
  const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
  broker.start();
  await broker.hello('v4-eof-1');
  const backend=new Win32JobContainmentBackendV2({brokerClient:broker});
  const launched=await backend.launchContained({},null,{scopeId:'eof-gc-1',profile:'test_spawn_grandchild_and_exit_root'});
  const done=await launched.completion;
  const gcPid=Number(done.stdout.match(/GRANDCHILD_PID=(\d+)/)[1]);
  assert.equal(isPidAlive(gcPid),true);

  const t0=performance.now();
  broker.destroyStdinForEof();
  await Promise.race([broker.exitPromise,sleep(4000)]);
  assert.equal(broker.exited,true,'if child inherited broker stdin, broker would not see EOF while grandchild slept');
  assert.equal(await waitPidDead(gcPid),true);
  assert.ok(performance.now()-t0<5000);

  const postEofShut=await broker.shutdown({timeoutMs:2000});
  assert.equal(postEofShut.ok,false);
  assert.equal(postEofShut.inBudgetVerified,false);
  assert.equal(postEofShut.historicalInBudgetVerified,false);
 }

 // 8C: Immutable hello-anchored Stopwatch deadline (delayed first lock, replay rejected, expired first lock, post-cutoff launch/resume/terminate/verify refused).
 {
  const broker=new Win32JobBrokerClientV2({receipt:v4Receipt,mode:'controlled-self-test'});
  broker.start();
  try{
   const anchor=await broker.hello('v4-deadline-1');
   await sleep(180);
   const targetParent=anchor.helloRecvParentMs+450;
   const locked=await broker.setCleanupCutoff({cleanupDeadlineParentMs:targetParent});
   assert.equal(locked.ok,true);
   const exactDelta=targetParent-anchor.helloRecvParentMs;
   const expectedTicks=anchor.brokerHelloTick+Math.floor((exactDelta*anchor.brokerTickFrequency)/1000);
   assert.equal(locked.brokerCutoffTicks,expectedTicks);
   assert.ok(locked.brokerCutoffTicks<locked.brokerNowTicks+Math.floor((350*anchor.brokerTickFrequency)/1000));

   const replay=await broker.setCleanupCutoff({cleanupDeadlineParentMs:targetParent+2000});
   assert.equal(replay.ok,false);
   assert.equal(replay.reason,'CUTOFF_ALREADY_LOCKED');
   assert.equal(replay.brokerCutoffTicks,expectedTicks);

   await sleep(360);
   // Direct raw send bypasses client cutoff pre-check to prove broker ITSELF refuses post-cutoff launch/resume/terminate/verify!
   broker.lockedCleanupDeadlineParentMs=null;
   assert.equal((await broker.sendRequest({type:'launch',scopeId:'late',profile:'test_power_query_exact'})).reason,'CLEANUP_ALREADY_EXPIRED');
   assert.equal((await broker.sendRequest({type:'resume',jobId:'job-1'})).reason,'CLEANUP_ALREADY_EXPIRED');
   assert.equal((await broker.sendRequest({type:'terminate',jobId:'job-1'})).reason,'CLEANUP_ALREADY_EXPIRED');
   assert.equal((await broker.sendRequest({type:'verify',jobId:'job-1'})).reason,'CLEANUP_ALREADY_EXPIRED');
  }finally{
   await broker.shutdown({timeoutMs:2000});
  }
 }
});

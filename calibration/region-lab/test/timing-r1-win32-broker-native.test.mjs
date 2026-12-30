import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {MessageChannel,Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {powerQuerySpec} from '../lib/timing-r1-host-sampler.mjs';
import {createOwnedChildScopeV3,ParentContainmentCoordinatorV3} from '../lib/timing-r1-native-v3.mjs';

const adapterMod=await import(process.env.TIMING_WIN32_ADAPTER_MODULE||new URL('../lib/timing-r1-win32-broker-adapter.mjs',import.meta.url).href);
const {
 FROZEN_BROKER_BINARY_SHA,
 FROZEN_BROKER_SOURCE_SHA,
 verifyFrozenBrokerProvenance,
 Win32JobBrokerClient,
 Win32JobContainmentBackend,
}=adapterMod;

const here=path.dirname(fileURLToPath(import.meta.url));
const repoRoot=path.resolve(here,'../../..');
const containmentReceipt=JSON.parse(fs.readFileSync(path.join(repoRoot,'calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json'),'utf8'));
const timingDeferredReceipt=JSON.parse(fs.readFileSync(path.join(repoRoot,'calibration/region-lab/approval.timing-feasibility-r1.json'),'utf8'));
const provenance=JSON.parse(fs.readFileSync(path.join(repoRoot,'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/broker-build-provenance.json'),'utf8'));

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function isPidAlive(pid){
 try{
  process.kill(pid,0);
  return true;
 }catch(error){
  return error?.code==='EPERM';
 }
}

async function waitPidDead(pid,timeoutMs=4000){
 const end=Date.now()+timeoutMs;
 while(Date.now()<end){
  if(!isPidAlive(pid))return true;
  await sleep(40);
 }
 return !isPidAlive(pid);
}

test('1. provenance freeze, receipt guard, and binary hash tamper refusal',()=>{
 assert.equal(provenance.frozenBinary.sha256,FROZEN_BROKER_BINARY_SHA);
 assert.equal(provenance.source.sha256,FROZEN_BROKER_SOURCE_SHA);
 const verified=verifyFrozenBrokerProvenance();
 assert.equal(verified.binarySha256,FROZEN_BROKER_BINARY_SHA);
 assert.equal(verified.sourceSha256,FROZEN_BROKER_SOURCE_SHA);

 // Missing or unapproved receipt refuses BEFORE spawning broker.
 assert.throws(()=>new Win32JobBrokerClient({receipt:null,mode:'power-query'}),/TIMING_R1_BROKER_ENGINEERING_NOT_APPROVED/);
 assert.throws(()=>new Win32JobBrokerClient({receipt:{...containmentReceipt,isolatedControlledNativeContainmentTestsApproved:false},mode:'controlled-self-test'}),/TIMING_R1_CONTROLLED_NATIVE_TESTS_NOT_APPROVED/);

 // Wrong frozen binary hash refuses BEFORE spawning broker.
 assert.throws(()=>new Win32JobBrokerClient({receipt:containmentReceipt,mode:'power-query',expectedBinarySha:'0'.repeat(64)}),/TIMING_R1_FROZEN_BROKER_BINARY_HASH_MISMATCH/);
 assert.throws(()=>new Win32JobBrokerClient({receipt:containmentReceipt,mode:'power-query',expectedSourceSha:'0'.repeat(64)}),/TIMING_R1_FROZEN_BROKER_SOURCE_HASH_MISMATCH/);
});

test('2. power-query mode isolation, bounded control framing, and real approved POWER_COMMAND execution',async()=>{
 const broker=new Win32JobBrokerClient({receipt:containmentReceipt,mode:'power-query'});
 broker.start();
 try{
  const anchor=await broker.hello('sess-pq-1');
  assert.equal(anchor.sessionId,'sess-pq-1');
  assert.ok(anchor.brokerPid>0);
  assert.ok(anchor.brokerTickFrequency>0);

  // Duplicate hello rejected.
  const dupHello=await broker.sendRequest({type:'hello',sessionId:'sess-pq-2'});
  assert.equal(dupHello.ok,false);
  assert.equal(dupHello.reason,'HELLO_ALREADY_COMPLETED');

  // Test profiles, fault hooks, and arbitrary command fields are forbidden in --mode=power-query.
  assert.equal((await broker.launch({scopeId:'s1',profile:'test_spawn_grandchild_and_exit_root'})).reason,'WORKLOAD_NOT_ALLOWED');
  assert.equal((await broker.launch({scopeId:'s2',profile:'test_breakaway_attempt'})).reason,'WORKLOAD_NOT_ALLOWED');
  assert.equal((await broker.launch({scopeId:'s3',profile:'test_power_query_exact'})).reason,'WORKLOAD_NOT_ALLOWED');
  assert.equal((await broker.launch({scopeId:'s4',profile:'power_query_exact',simulateAssignFailure:true})).reason,'FAULT_HOOK_FORBIDDEN_IN_MODE');
  assert.equal((await broker.sendRequest({type:'launch',scopeId:'s5',profile:'power_query_exact',executable:'cmd.exe'})).reason,'ARBITRARY_COMMAND_FORBIDDEN');

  // Unknown command, malformed JSON, and oversized >4096B control line fail closed without crashing broker.
  assert.equal((await broker.sendRequest({type:'bogus'})).reason,'UNKNOWN_COMMAND');
  assert.equal((await broker.sendRawLine('{bad json')).reason,'MALFORMED_JSON');
  assert.equal((await broker.sendRawLine('{"type":"bogus","pad":"'+'a'.repeat(4200)+'"}')).reason,'CONTROL_LINE_TOO_LARGE');

  // Execute real approved POWER_COMMAND inside Win32 Job Object and prove clean exit!
  const launched=await broker.launch({scopeId:'pq-real-1',profile:'power_query_exact'});
  assert.equal(launched.ok,true,JSON.stringify(launched));
  assert.equal(launched.preExecutionBound,true);
  assert.equal(launched.survivesWorkerTermination,true);
  const done=await broker.waitJobExit(launched.jobId);
  assert.equal(done.exitCode,0);
  assert.equal(done.outputBudgetExceeded,false);
  assert.ok(done.outputBytes<=1024);
  assert.match(done.stdout.trim(),/^(Online|Offline|Unknown)$/i);

  const proof=await broker.verify(launched.jobId);
  assert.equal(proof.exited,true,JSON.stringify(proof));
  assert.equal(proof.verified,true);
  assert.equal(proof.descendantsChecked,true);
  assert.equal(proof.rootExited,true);
  assert.deepEqual(proof.remainingPids,[]);
 }finally{
  const down=await broker.shutdown();
  assert.equal(down.exited,true);
 }
});

test('3. real CREATE_SUSPENDED pre-resume rollback leaves 0 live processes and quarantines',async()=>{
 const broker=new Win32JobBrokerClient({receipt:containmentReceipt,mode:'controlled-self-test'});
 broker.start();
 try{
  await broker.hello('sess-rollback-1');
  const backend=new Win32JobContainmentBackend({brokerClient:broker,defaultProfile:'test_power_query_exact'});
  const coordinator=new ParentContainmentCoordinatorV3({backend,receipt:timingDeferredReceipt,kind:'synthetic'});

  // Direct broker rollback check.
  const rawFail=await broker.launch({scopeId:'rb-direct',profile:'test_power_query_exact',simulateAssignFailure:true});
  assert.equal(rawFail.ok,false);
  assert.equal(rawFail.rolledBack,true);
  assert.equal(rawFail.reason,'ASSIGN_TO_JOB_FAILED_ROLLED_BACK');
  assert.ok(rawFail.pid>0);
  assert.equal(await waitPidDead(rawFail.pid,3000),true,'rolled-back suspended process must be dead');

  // End-to-end through createOwnedChildScopeV3 + ParentContainmentCoordinatorV3.
  await assert.rejects(()=>createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
   kind:'synthetic',
   receipt:timingDeferredReceipt,
   synthetic:true,
   scopeId:'rb-scope-1',
   containment:{
    treeBounded:true,
    preExecutionBound:true,
    survivesWorkerTermination:true,
    kind:backend.kind,
    launchContained:(spec,onChunk,opts)=>backend.launchContained(spec,onChunk,{...opts,simulateAssignFailure:true}),
    terminateContainer:(e,o)=>backend.terminateContainer(e,o),
    verifyContainerExited:(e,o)=>backend.verifyContainerExited(e,o),
   },
   coordinator,
  }),/TIMING_R1_CONTAINED_LAUNCH_ROLLBACK/);
  assert.equal(coordinator.unresolvedCount(),0);
  assert.equal(coordinator.quarantined.length,1);
  assert.equal(coordinator.quarantined[0].rolledBack,true);
 }finally{
  await broker.shutdown();
 }
});

test('4. real grandchild survives root exit, QueryInformationJobObject observes it, cap=2 enforced, TerminateJobObject kills it',async()=>{
 const broker=new Win32JobBrokerClient({receipt:containmentReceipt,mode:'controlled-self-test'});
 broker.start();
 let gpid1=null,gpid2=null;
 try{
  await broker.hello('sess-grandchild-1');
  const j1=await broker.launch({scopeId:'gc-1',profile:'test_spawn_grandchild_and_exit_root'});
  assert.equal(j1.ok,true);
  const done1=await broker.waitJobExit(j1.jobId);
  assert.equal(done1.exitCode,0,JSON.stringify(done1));
  const m1=/GRANDCHILD_PID=(\d+)/.exec(done1.stdout);
  assert.ok(m1,'expected GRANDCHILD_PID in stdout: '+done1.stdout);
  gpid1=Number(m1[1]);
  assert.ok(gpid1>0);

  // Root exited, but grandchild MUST still be alive in OS AND observed by QueryInformationJobObject!
  assert.equal(isPidAlive(gpid1),true,'grandchild should still be alive after root exit');
  const midProof=await broker.verify(j1.jobId);
  assert.equal(midProof.exited,false);
  assert.equal(midProof.verified,true);
  assert.equal(midProof.descendantsChecked,true);
  assert.equal(midProof.rootExited,true);
  assert.ok(midProof.remainingPids.includes(gpid1),JSON.stringify(midProof));

  // Launch 2nd concurrent job -> allowed; 3rd concurrent job -> rejected by BROKER_INFLIGHT_JOB_CAP!
  const j2=await broker.launch({scopeId:'gc-2',profile:'test_spawn_grandchild_and_exit_root'});
  assert.equal(j2.ok,true);
  const j3=await broker.launch({scopeId:'gc-3',profile:'test_power_query_exact'});
  assert.equal(j3.ok,false);
  assert.equal(j3.reason,'BROKER_INFLIGHT_JOB_CAP');
  const done2=await broker.waitJobExit(j2.jobId);
  const m2=/GRANDCHILD_PID=(\d+)/.exec(done2.stdout);
  if(m2)gpid2=Number(m2[1]);

  // Terminate Job 1 -> QueryInformationJobObject proves 0 live PIDs AND OS confirms grandchild dead!
  const term1=await broker.terminate(j1.jobId);
  assert.equal(term1.ok,true);
  const endProof1=await broker.verify(j1.jobId);
  assert.equal(endProof1.exited,true,JSON.stringify(endProof1));
  assert.equal(endProof1.verified,true);
  assert.deepEqual(endProof1.remainingPids,[]);
  assert.equal(await waitPidDead(gpid1,3000),true,'grandchild 1 must be dead after TerminateJobObject');

  // Terminate & verify Job 2 cleanly.
  assert.equal((await broker.terminate(j2.jobId)).ok,true);
  const endProof2=await broker.verify(j2.jobId);
  assert.equal(endProof2.exited,true,JSON.stringify(endProof2));
  if(gpid2)assert.equal(await waitPidDead(gpid2,3000),true,'grandchild 2 must be dead');
 }finally{
  await broker.shutdown();
 }
});

test('5. real Win32 no-breakaway enforcement blocks CREATE_BREAKAWAY_FROM_JOB and kills contained child',async()=>{
 const broker=new Win32JobBrokerClient({receipt:containmentReceipt,mode:'controlled-self-test'});
 broker.start();
 try{
  await broker.hello('sess-breakaway-1');
  const launched=await broker.launch({scopeId:'ba-1',profile:'test_breakaway_attempt'});
  assert.equal(launched.ok,true);
  const done=await broker.waitJobExit(launched.jobId);
  assert.equal(done.exitCode,0,JSON.stringify(done));
  assert.match(done.stdout,/BREAKAWAY_OK=0/,done.stdout);
  assert.match(done.stdout,/BREAKAWAY_ERR=5/,done.stdout);
  const cm=/CONTAINED_PID=(\d+)/.exec(done.stdout);
  assert.ok(cm,'expected CONTAINED_PID in stdout: '+done.stdout);
  const cpid=Number(cm[1]);
  assert.ok(cpid>0);
  assert.equal(isPidAlive(cpid),true);

  const mid=await broker.verify(launched.jobId);
  assert.equal(mid.exited,false);
  assert.ok(mid.remainingPids.includes(cpid),JSON.stringify(mid));

  assert.equal((await broker.terminate(launched.jobId)).ok,true);
  const after=await broker.verify(launched.jobId);
  assert.equal(after.exited,true,JSON.stringify(after));
  assert.deepEqual(after.remainingPids,[]);
  assert.equal(await waitPidDead(cpid,3000),true,'contained child must be dead');
 }finally{
  await broker.shutdown();
 }
});

test('6. real forced Node worker.terminate() survival: parent coordinator kills orphaned grandchild within 5s',async()=>{
 const broker=new Win32JobBrokerClient({receipt:containmentReceipt,mode:'controlled-self-test'});
 broker.start();
 const backend=new Win32JobContainmentBackend({brokerClient:broker,defaultProfile:'test_spawn_grandchild_and_exit_root'});
 const coordinator=new ParentContainmentCoordinatorV3({backend,receipt:timingDeferredReceipt,kind:'synthetic'});
 let worker=null;
 try{
  await broker.hello('sess-worker-term-1');
  const channel=new MessageChannel();
  let launchedScope=null;
  let grandchildPid=null;

  // Parent-side MessageChannel listener relays worker's launch request through parent-owned broker + coordinator.
  channel.port1.on('message',async msg=>{
   if(msg?.type==='launch-test-grandchild'){
    launchedScope=await createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
     kind:'synthetic',
     receipt:timingDeferredReceipt,
     synthetic:true,
     scopeId:'worker-orphan-1',
     containment:backend,
     coordinator,
     role:'common',
     generation:'real-worker-1',
    });
    const done=await launchedScope.completion;
    const m=/GRANDCHILD_PID=(\d+)/.exec(done.stdout);
    grandchildPid=m?Number(m[1]):null;
    channel.port1.postMessage({type:'launched',jobId:launchedScope.containerId,grandchildPid});
   }
  });
  channel.port1.start();

  // Real Node worker_threads thread launches contained grandchild then hangs forever.
  const workerCode=`
   const { parentPort, workerData } = require('node:worker_threads');
   const port = workerData.port;
   port.on('message', msg => {
    if (msg.type === 'launched') {
     parentPort.postMessage({ type: 'worker-launched-and-hung', grandchildPid: msg.grandchildPid });
     // Intentionally hang forever until violently terminated by parent!
     setInterval(() => {}, 60000);
    }
   });
   port.postMessage({ type: 'launch-test-grandchild' });
  `;
  worker=new Worker(workerCode,{eval:true,workerData:{port:channel.port2},transferList:[channel.port2]});
  const workerMsg=await new Promise((resolve,reject)=>{
   worker.once('message',resolve);
   worker.once('error',reject);
  });
  assert.equal(workerMsg.type,'worker-launched-and-hung');
  assert.ok(grandchildPid>0);
  assert.equal(isPidAlive(grandchildPid),true);
  assert.equal(coordinator.unresolvedCount(),1);

  // Violently kill the real Node worker thread!
  const tStart=performance.now();
  await worker.terminate();
  worker=null;
  channel.port1.close();

  // Grandchild is STILL tracked by parent coordinator and alive; parent cleans it up within shared 5000ms cutoff!
  assert.equal(coordinator.unresolvedCount(),1);
  assert.equal(isPidAlive(grandchildPid),true);

  const cutoffParent=performance.now()+5000;
  const cutoffEpoch=performance.timeOrigin+cutoffParent;
  const lock=await broker.setCleanupCutoff({cleanupDeadlineParentMs:cutoffParent});
  assert.equal(lock.ok,true);
  const cleanup=await coordinator.terminateAndVerifyAll({
   cleanupDeadlineEpochMs:cutoffEpoch,
   parentTimeOrigin:performance.timeOrigin,
   now:()=>performance.now(),
   setTimer:setTimeout,
   clearTimer:clearTimeout,
  });
  const elapsed=performance.now()-tStart;
  assert.equal(cleanup.cleanupComplete,true,JSON.stringify(cleanup));
  assert.equal(coordinator.unresolvedCount(),0);
  assert.ok(elapsed<=5000,'cleanup exceeded 5000ms: '+elapsed);
  assert.equal(await waitPidDead(grandchildPid,3000),true,'orphaned grandchild must be dead after parent cleanup');
 }finally{
  if(worker)await worker.terminate().catch(()=>{});
  coordinator.closePorts();
  await broker.shutdown();
 }
});

test('7. real broker stdin EOF triggers immediate KILL_ON_JOB_CLOSE and proves child handle-inheritance isolation',async()=>{
 const broker=new Win32JobBrokerClient({receipt:containmentReceipt,mode:'controlled-self-test'});
 const brokerPid=broker.start();
 const anchor=await broker.hello('sess-eof-1');
 assert.equal(anchor.brokerPid,brokerPid);

 const launched=await broker.launch({scopeId:'eof-gc',profile:'test_spawn_grandchild_and_exit_root'});
 assert.equal(launched.ok,true);
 const done=await broker.waitJobExit(launched.jobId);
 const m=/GRANDCHILD_PID=(\d+)/.exec(done.stdout);
 assert.ok(m,'expected GRANDCHILD_PID: '+done.stdout);
 const gpid=Number(m[1]);
 assert.equal(isPidAlive(brokerPid),true);
 assert.equal(isPidAlive(gpid),true);

 // Simulate abrupt parent crash/pipe close: destroy stdin without sending shutdown.
 const t0=performance.now();
 broker.destroyStdinForEof();
 const exitInfo=await Promise.race([
  broker.exitPromise,
  sleep(5000).then(()=>({timedOut:true})),
 ]);
 const elapsed=performance.now()-t0;
 assert.equal(exitInfo.timedOut,undefined,'broker failed to exit on stdin EOF (possible leaked control handle inheritance)');
 assert.equal(broker.exited,true);
 assert.ok(elapsed<=5000,'EOF cleanup exceeded 5000ms: '+elapsed);
 assert.equal(await waitPidDead(brokerPid,2000),true,'broker PID must be dead');
 assert.equal(await waitPidDead(gpid,3000),true,'grandchild PID must be killed by EOF + KILL_ON_JOB_CLOSE');
});

test('8. real compiled broker enforces immutable absolute monotonic deadline, rejects bad/replayed/expired locks, and reports missing proof invalid',async()=>{
 // 8A: Validation rejections before valid lock, then delayed FIRST lock, replay rejection, and post-cutoff refusal.
 const broker=new Win32JobBrokerClient({receipt:containmentReceipt,mode:'controlled-self-test'});
 broker.start();
 try{
  // Lock before hello fails closed.
  const preHello=await broker.sendRequest({type:'set-cleanup-cutoff',sessionId:'nope'});
  assert.equal(preHello.ok,false);
  assert.equal(preHello.reason,'HELLO_REQUIRED');

  const anchor=await broker.hello('sess-deadline-1');

  // Forbidden relative fields rejected.
  const rel=await broker.sendRequest({
   type:'set-cleanup-cutoff',
   sessionId:anchor.sessionId,
   brokerHelloTick:anchor.brokerHelloTick,
   brokerTickFrequency:anchor.brokerTickFrequency,
   helloSentParentMs:anchor.helloSentParentMs,
   helloRecvParentMs:anchor.helloRecvParentMs,
   cleanupDeadlineParentMs:anchor.helloRecvParentMs+2000,
   cutoffDeltaFromHelloRecvMs:2000,
   remainingMsFromCutoffLock:2000,
  });
  assert.equal(rel.ok,false);
  assert.equal(rel.reason,'RELATIVE_REMAINING_FORBIDDEN');

  // Mismatched session, tick, frequency, inverted RTT, delta mismatch, and unrepresentable overflow arithmetic all fail closed.
  assert.equal((await broker.sendRequest({type:'set-cleanup-cutoff',sessionId:'wrong',brokerHelloTick:anchor.brokerHelloTick,brokerTickFrequency:anchor.brokerTickFrequency,helloSentParentMs:anchor.helloSentParentMs,helloRecvParentMs:anchor.helloRecvParentMs,cleanupDeadlineParentMs:anchor.helloRecvParentMs+1000,cutoffDeltaFromHelloRecvMs:1000})).reason,'SESSION_MISMATCH');
  assert.equal((await broker.sendRequest({type:'set-cleanup-cutoff',sessionId:anchor.sessionId,brokerHelloTick:anchor.brokerHelloTick+1,brokerTickFrequency:anchor.brokerTickFrequency,helloSentParentMs:anchor.helloSentParentMs,helloRecvParentMs:anchor.helloRecvParentMs,cleanupDeadlineParentMs:anchor.helloRecvParentMs+1000,cutoffDeltaFromHelloRecvMs:1000})).reason,'CLOCK_MAPPING_INVALID');
  assert.equal((await broker.sendRequest({type:'set-cleanup-cutoff',sessionId:anchor.sessionId,brokerHelloTick:anchor.brokerHelloTick,brokerTickFrequency:anchor.brokerTickFrequency+1,helloSentParentMs:anchor.helloSentParentMs,helloRecvParentMs:anchor.helloRecvParentMs,cleanupDeadlineParentMs:anchor.helloRecvParentMs+1000,cutoffDeltaFromHelloRecvMs:1000})).reason,'CLOCK_MAPPING_INVALID');
  assert.equal((await broker.sendRequest({type:'set-cleanup-cutoff',sessionId:anchor.sessionId,brokerHelloTick:anchor.brokerHelloTick,brokerTickFrequency:anchor.brokerTickFrequency,helloSentParentMs:anchor.helloRecvParentMs+5,helloRecvParentMs:anchor.helloRecvParentMs,cleanupDeadlineParentMs:anchor.helloRecvParentMs+1000,cutoffDeltaFromHelloRecvMs:1000})).reason,'CLOCK_MAPPING_INVALID');
  assert.equal((await broker.sendRequest({type:'set-cleanup-cutoff',sessionId:anchor.sessionId,brokerHelloTick:anchor.brokerHelloTick,brokerTickFrequency:anchor.brokerTickFrequency,helloSentParentMs:anchor.helloSentParentMs,helloRecvParentMs:anchor.helloRecvParentMs,cleanupDeadlineParentMs:anchor.helloRecvParentMs+1000,cutoffDeltaFromHelloRecvMs:1050})).reason,'CLOCK_MAPPING_INVALID');
  assert.equal((await broker.sendRequest({type:'set-cleanup-cutoff',sessionId:anchor.sessionId,brokerHelloTick:anchor.brokerHelloTick,brokerTickFrequency:anchor.brokerTickFrequency,helloSentParentMs:anchor.helloSentParentMs,helloRecvParentMs:anchor.helloRecvParentMs,cleanupDeadlineParentMs:anchor.helloRecvParentMs+1e18,cutoffDeltaFromHelloRecvMs:1e18})).reason,'ARITHMETIC_UNREPRESENTABLE');

  // Missing proof on unknown job reports invalid (exited:false, verified:false), never success.
  const missingProof=await broker.verify('job-does-not-exist');
  assert.equal(missingProof.exited,false);
  assert.equal(missingProof.verified,false);

  // Delayed FIRST lock: sleep 200ms after hello, lock cutoff at helloRecv + 500ms -> exact helloTick + floor((targetParent - helloRecv) * freq / 1000).
  await sleep(200);
  const targetParent=anchor.helloRecvParentMs+500;
  const locked=await broker.setCleanupCutoff({cleanupDeadlineParentMs:targetParent});
  assert.equal(locked.ok,true,JSON.stringify(locked));
  const exactDeltaMs=targetParent-anchor.helloRecvParentMs;
  const expectedTicks=anchor.brokerHelloTick+Math.floor((exactDeltaMs*anchor.brokerTickFrequency)/1000);
  assert.equal(locked.brokerCutoffTicks,expectedTicks);
  assert.ok(locked.brokerCutoffTicks<=anchor.brokerHelloTick+Math.floor((500*anchor.brokerTickFrequency)/1000));
  assert.ok(locked.brokerCutoffTicks<locked.brokerNowTicks+Math.floor((400*anchor.brokerTickFrequency)/1000));

  // Duplicate/replayed lock AND extension attempt BOTH rejected with CUTOFF_ALREADY_LOCKED and unchanged cutoffTicks.
  const replay=await broker.setCleanupCutoff({cleanupDeadlineParentMs:targetParent});
  assert.equal(replay.ok,false);
  assert.equal(replay.reason,'CUTOFF_ALREADY_LOCKED');
  assert.equal(replay.brokerCutoffTicks,expectedTicks);
  const extend=await broker.setCleanupCutoff({cleanupDeadlineParentMs:targetParent+4000});
  assert.equal(extend.ok,false);
  assert.equal(extend.reason,'CUTOFF_ALREADY_LOCKED');
  assert.equal(extend.brokerCutoffTicks,expectedTicks);

  // Wait past cutoff -> launch, terminate, verify ALL refused with CLEANUP_ALREADY_EXPIRED!
  await sleep(450);
  assert.equal((await broker.launch({scopeId:'post-cut',profile:'test_power_query_exact'})).reason,'CLEANUP_ALREADY_EXPIRED');
  assert.equal((await broker.terminate('job-1')).reason,'CLEANUP_ALREADY_EXPIRED');
  const postVer=await broker.verify('job-1');
  assert.equal(postVer.exited,false);
  assert.equal(postVer.reason,'CLEANUP_ALREADY_EXPIRED');
 }finally{
  await broker.shutdown();
 }

 // After broker exit, verify() MUST report missing proof invalid (never success).
 const exitedProof=await broker.verify('job-1');
 assert.equal(exitedProof.exited,false);
 assert.equal(exitedProof.verified,false);
 assert.equal(exitedProof.reason,'BROKER_EXITED_PROOF_UNAVAILABLE');

 // 8B: Expired FIRST lock delivery fails closed BEFORE any launch/terminate/verify action.
 const broker2=new Win32JobBrokerClient({receipt:containmentReceipt,mode:'controlled-self-test'});
 broker2.start();
 try{
  const a2=await broker2.hello('sess-expired-first-1');
  await sleep(80);
  const expFirst=await broker2.setCleanupCutoff({cleanupDeadlineParentMs:a2.helloRecvParentMs+10});
  assert.equal(expFirst.ok,false);
  assert.equal(expFirst.expiredBeforeReceipt,true);
  assert.equal(expFirst.reason,'CLEANUP_ALREADY_EXPIRED');
  assert.equal((await broker2.launch({scopeId:'after-exp',profile:'test_power_query_exact'})).reason,'CLEANUP_ALREADY_EXPIRED');
 }finally{
  await broker2.shutdown();
 }
});

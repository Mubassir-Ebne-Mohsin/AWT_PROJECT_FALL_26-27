import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {fileURLToPath} from 'node:url';
import {
 BROKER_V2_SOURCE_SHA,
 DEFAULT_BROKER_V2_EXE,
 DEFAULT_BROKER_V2_SRC,
 FROZEN_BROKER_V2_BINARY_SHA,
 MAX_CONTROL_LINE_BYTES,
 WIN32_CONTAINMENT_V4_PROPOSAL_SHA,
 Win32JobBrokerClientV2,
 Win32JobContainmentBackendV2,
 assertWin32ContainmentV4Approval,
 verifyFrozenBrokerV2Provenance,
} from '../lib/timing-r1-win32-broker-adapter-v2.mjs';
import {fileHash} from '../lib/timing-r1-native-v3.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const repoRoot=path.resolve(here,'../../..');
const p=rel=>path.join(repoRoot,rel);

class VirtualClock {
 constructor(start=1000){
  this.t=start;
  this.nextId=1;
  this.timers=new Map();
  this.armedDelays=[];
 }
 now=()=>{return this.t;};
 setTimer=(fn,ms)=>{
  const id=this.nextId++;
  this.armedDelays.push(ms);
  this.timers.set(id,{at:this.t+ms,fn});
  return id;
 };
 clearTimer=id=>{this.timers.delete(id);};
 advance(deltaMs){
  this.t+=deltaMs;
  for(const [id,entry] of [...this.timers.entries()]){
   if(entry.at<=this.t){
    this.timers.delete(id);
    entry.fn();
   }
  }
 }
}

function createFakeTransport({onMessage}={}){
 const child=new EventEmitter();
 child.pid=42424;
 child.stdout=new EventEmitter();
 child.stderr=new EventEmitter();
 const writtenLines=[];
 let inBuf='';
 child.stdin={
  destroyed:false,
  ended:false,
  write(chunk){
   if(this.destroyed)throw new Error('STDIN_DESTROYED');
   inBuf+=String(chunk);
   let nl;
   while((nl=inBuf.indexOf('\n'))!==-1){
    const line=inBuf.slice(0,nl);
    inBuf=inBuf.slice(nl+1);
    writtenLines.push(line);
    const msg=JSON.parse(line);
    onMessage?.(msg,child);
   }
   return true;
  },
  end(){this.ended=true;},
  destroy(){this.destroyed=true;},
 };
 child.emitStdout=buf=>child.stdout.emit('data',buf);
 child.emitJson=obj=>child.stdout.emit('data',Buffer.from(JSON.stringify(obj)+'\n','utf8'));
 child.emitClose=(code=0,signal=null)=>child.emit('close',code,signal);
 child.writtenLines=writtenLines;
 return child;
}

test('1. V4 proposal contract, V3 receipt rejection, and uncompiled binary fail-closed guard',()=>{
 const proposalPath=p('calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json');
 assert.equal(fileHash(proposalPath),WIN32_CONTAINMENT_V4_PROPOSAL_SHA);
 const proposal=JSON.parse(fs.readFileSync(proposalPath,'utf8'));
 assert.equal(proposal.status,'proposed-not-approved-not-executable');
 assert.equal(proposal.authorization.physicalTimingCampaignAuthorized,false);
 assert.equal(proposal.authorization.attemptsAuthorized,0);
 assert.deepEqual(proposal.brokerContract.allowedControlCommands,[
  'hello',
  'set-cleanup-cutoff',
  'launch',
  'resume',
  'terminate',
  'verify',
  'shutdown',
 ]);
 assert.equal(proposal.brokerContract.twoPhasePreResumeContract.launchReturnsState,'suspended');
 assert.equal(proposal.brokerContract.twoPhasePreResumeContract.resumeThreadOnlyOnResumeCommand,true);
 assert.equal(proposal.brokerContract.transport.immediateOversizeRejection,true);
 assert.equal(proposal.toolchain.selectedCompiler.sha256,'46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00');
 assert.equal(proposal.unchangedParentLimits.maxSendLatenessP99Ms,5);
 assert.equal(proposal.unchangedParentLimits.maxSendLatenessMs,50);

 // V3 receipt AND wrong-proposal-hash receipt MUST be rejected for V2/V4 broker activation.
 const v3Receipt=JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json'),'utf8'));
 assert.throws(()=>assertWin32ContainmentV4Approval(v3Receipt,{mode:'power-query'}),/TIMING_R1_BROKER_V4_NOT_APPROVED/);
 assert.throws(()=>new Win32JobBrokerClientV2({receipt:v3Receipt,mode:'power-query'}),/TIMING_R1_BROKER_V4_NOT_APPROVED/);
 assert.throws(()=>assertWin32ContainmentV4Approval({proposalSha256:'0'.repeat(64),brokerV2EngineeringApproved:true},{mode:'power-query'}),/TIMING_R1_BROKER_V4_NOT_APPROVED/);

 // With V4 approval receipt + frozen binary compiled, verify exact hash matches and null/tampered hashes fail closed.
 const v4Receipt=JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json'),'utf8'));
 assert.equal(assertWin32ContainmentV4Approval(v4Receipt,{mode:'controlled-self-test'}),true);
 assert.equal(typeof FROZEN_BROKER_V2_BINARY_SHA,'string');
 assert.match(FROZEN_BROKER_V2_BINARY_SHA,/^[a-f0-9]{64}$/);
 const prov=verifyFrozenBrokerV2Provenance();
 assert.equal(prov.binarySha256,FROZEN_BROKER_V2_BINARY_SHA);
 assert.equal(prov.sourceSha256,BROKER_V2_SOURCE_SHA);
 assert.throws(()=>verifyFrozenBrokerV2Provenance({expectedBinarySha:null}),/TIMING_R1_FROZEN_BROKER_V2_NOT_COMPILED/);
 assert.throws(()=>verifyFrozenBrokerV2Provenance({expectedBinarySha:'0'.repeat(64)}),/TIMING_R1_FROZEN_BROKER_V2_BINARY_HASH_MISMATCH/);
 assert.throws(()=>verifyFrozenBrokerV2Provenance({expectedSourceSha:'0'.repeat(64)}),/TIMING_R1_FROZEN_BROKER_V2_SOURCE_HASH_MISMATCH/);
});

test('2. Finding 1: delayed onPreResume executes strictly before resume; zero child code runs prior to resume',async()=>{
 const events=[];
 let resumeCalls=0;
 let childExecuted=false;
 const transport=createFakeTransport({
  onMessage(msg,child){
   if(msg.type==='launch'){
    events.push('broker-launch-suspended');
    queueMicrotask(()=>child.emitJson({
     reqId:msg.reqId,
     ok:true,
     state:'suspended',
     jobId:'job-1',
     scopeId:msg.scopeId,
     pid:7771,
     identityToken:'sess:job-1:7771',
     preExecutionBound:true,
     survivesWorkerTermination:true,
    }));
   }else if(msg.type==='resume'){
    resumeCalls++;
    events.push('broker-resume-received');
    childExecuted=true;
    queueMicrotask(()=>{
     child.emitJson({reqId:msg.reqId,ok:true,state:'running',jobId:msg.jobId,pid:7771});
     events.push('child-executes');
     child.emitJson({type:'job-exited',jobId:msg.jobId,scopeId:'s1',pid:7771,exitCode:0,stdout:'Online',stderr:'',outputBytes:6,outputBudgetExceeded:false});
    });
   }
  },
 });

 const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
 client.start();
 const backend=new Win32JobContainmentBackendV2({brokerClient:client});

 const launched=await backend.launchContained({},null,{
  scopeId:'s1',
  onPreResume:async binding=>{
   events.push('parent-onPreResume-start');
   assert.equal(binding.state,'suspended');
   assert.equal(resumeCalls,0);
   assert.equal(childExecuted,false);
   await new Promise(r=>setTimeout(r,30));
   // Still zero child execution throughout delayed registration!
   assert.equal(resumeCalls,0);
   assert.equal(childExecuted,false);
   events.push('parent-onPreResume-done');
  },
 });
 const done=await launched.completion;
 assert.equal(done.stdout,'Online');
 assert.equal(resumeCalls,1);
 assert.equal(childExecuted,true);
 assert.deepEqual(events,[
  'broker-launch-suspended',
  'parent-onPreResume-start',
  'parent-onPreResume-done',
  'broker-resume-received',
  'child-executes',
 ]);
});

test('3. Finding 1: rejected onPreResume rolls back suspended child with zero resume calls and zero child execution',async()=>{
 let resumeCalls=0;
 let terminateCalls=0;
 let verifyCalls=0;
 let childExecuted=false;
 const rollbacks=[];
 const unresolved=[];

 const transport=createFakeTransport({
  onMessage(msg,child){
   if(msg.type==='launch'){
    queueMicrotask(()=>child.emitJson({
     reqId:msg.reqId,ok:true,state:'suspended',jobId:'job-2',scopeId:msg.scopeId,pid:7772,
     identityToken:'sess:job-2:7772',preExecutionBound:true,survivesWorkerTermination:true,
    }));
   }else if(msg.type==='resume'){
    resumeCalls++;
    childExecuted=true;
   }else if(msg.type==='terminate'){
    terminateCalls++;
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,terminated:true,inBudget:true}));
   }else if(msg.type==='verify'){
    verifyCalls++;
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]}));
   }
  },
 });

 const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
 client.start();
 const backend=new Win32JobContainmentBackendV2({brokerClient:client});

 await assert.rejects(
  ()=>backend.launchContained({},{},{
   scopeId:'s2',
   onPreResume:async()=>{throw new Error('REGISTRATION_REFUSED');},
   onRollback:info=>rollbacks.push(info),
   onUnresolved:info=>unresolved.push(info),
  }),
  /REGISTRATION_REFUSED/,
 );

 assert.equal(resumeCalls,0);
 assert.equal(childExecuted,false);
 assert.equal(terminateCalls,1);
 assert.equal(verifyCalls,1);
 assert.equal(rollbacks.length,1);
 assert.equal(rollbacks[0].rolledBack,true);
 assert.equal(rollbacks[0].verified,true);
 assert.equal(unresolved.length,0);
});

test('4. Finding 1: non-suspended broker launch reply fails closed before onPreResume and never calls resume',async()=>{
 let preResumeCalls=0;
 let resumeCalls=0;
 let terminateCalls=0;
 const rollbacks=[];

 const transport=createFakeTransport({
  onMessage(msg,child){
   if(msg.type==='launch'){
    // Legacy/misbehaving broker omitting state:'suspended'
    queueMicrotask(()=>child.emitJson({
     reqId:msg.reqId,ok:true,state:'running',jobId:'job-bad',scopeId:msg.scopeId,pid:7773,
     identityToken:'sess:job-bad:7773',preExecutionBound:true,survivesWorkerTermination:true,
    }));
   }else if(msg.type==='resume'){
    resumeCalls++;
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,state:'running',jobId:msg.jobId,pid:7773}));
   }else if(msg.type==='terminate'){
    terminateCalls++;
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,terminated:true,inBudget:true}));
   }else if(msg.type==='verify'){
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]}));
   }
  },
 });

 const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
 client.start();
 const backend=new Win32JobContainmentBackendV2({brokerClient:client});

 await assert.rejects(
  ()=>backend.launchContained({},{},{
   scopeId:'s-bad',
   onPreResume:async()=>{preResumeCalls++;},
   onRollback:info=>rollbacks.push(info),
  }),
  /TIMING_R1_BROKER_NOT_SUSPENDED_BEFORE_REGISTER/,
 );
 assert.equal(preResumeCalls,0);
 assert.equal(resumeCalls,0);
 assert.equal(terminateCalls,1);
 assert.equal(rollbacks[0].rolledBack,true);
});

test('5. Finding 1: cutoff expiring during delayed onPreResume aborts before resume and preserves unresolved ownership',async()=>{
 const clock=new VirtualClock(1000);
 let resumeCalls=0;
 const rollbacks=[];
 const unresolved=[];

 const transport=createFakeTransport({
  onMessage(msg,child){
   if(msg.type==='launch'){
    queueMicrotask(()=>child.emitJson({
     reqId:msg.reqId,ok:true,state:'suspended',jobId:'job-exp',scopeId:msg.scopeId,pid:7774,
     identityToken:'sess:job-exp:7774',preExecutionBound:true,survivesWorkerTermination:true,
    }));
   }else if(msg.type==='resume'){
    resumeCalls++;
   }
  },
 });

 const client=new Win32JobBrokerClientV2({
  syntheticTransport:true,
  transportFactory:()=>transport,
  now:clock.now,
  timeOrigin:10_000,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
 });
 client.start();
 const backend=new Win32JobContainmentBackendV2({brokerClient:client});

 await assert.rejects(
  ()=>backend.launchContained({},{},{
   scopeId:'s-exp',
   cleanupDeadlineEpochMs:11_100, // expires at t=1100
   now:clock.now,
   timeOrigin:10_000,
   onPreResume:async()=>{clock.advance(150);}, // advances to t=1150 (past 1100!)
   onRollback:info=>rollbacks.push(info),
   onUnresolved:info=>unresolved.push(info),
  }),
  /TIMING_R1_CLEANUP_ALREADY_EXPIRED/,
 );
 assert.equal(resumeCalls,0);
 assert.equal(rollbacks.length,1);
 assert.equal(rollbacks[0].rolledBack,false);
 assert.equal(rollbacks[0].reason,'CLEANUP_ALREADY_EXPIRED');
 assert.equal(unresolved.length,1);
 assert.equal(backend.unresolvedRollbacks.length,1);
});

test('6. Finding 2: failed terminate NEVER reports rolledBack:true and preserves unresolved ownership',async()=>{
 const rollbacks=[];
 const unresolved=[];
 const transport=createFakeTransport({
  onMessage(msg,child){
   if(msg.type==='launch'){
    queueMicrotask(()=>child.emitJson({
     reqId:msg.reqId,ok:true,state:'suspended',jobId:'job-tf',scopeId:msg.scopeId,pid:8801,
     identityToken:'sess:job-tf:8801',preExecutionBound:true,survivesWorkerTermination:true,
    }));
   }else if(msg.type==='terminate'){
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:false,jobId:msg.jobId,reason:'TERMINATE_JOB_FAILED'}));
   }else if(msg.type==='verify'){
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]}));
   }
  },
 });

 const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
 client.start();
 const backend=new Win32JobContainmentBackendV2({brokerClient:client});

 await assert.rejects(
  ()=>backend.launchContained({},{},{
   scopeId:'s-tf',
   onPreResume:async()=>{throw new Error('REGISTRATION_REFUSED');},
   onRollback:info=>rollbacks.push(info),
   onUnresolved:info=>unresolved.push(info),
  }),
  /REGISTRATION_REFUSED/,
 );
 assert.equal(rollbacks[0].rolledBack,false);
 assert.equal(rollbacks[0].verified,false);
 assert.equal(unresolved.length,1);
 assert.equal(unresolved[0].containerId,'job-tf');
});

test('7. Finding 2: negative/missing exit proof variants NEVER report rolledBack:true (Codex Counterexample #2)',async()=>{
 const negativeProofs=[
  {ok:false,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[8802],reason:'OWNED_TREE_REMAINS'},
  {ok:true,exited:true,verified:false,descendantsChecked:true,rootExited:true,remainingPids:[]},
  {ok:true,exited:true,verified:true,descendantsChecked:false,rootExited:true,remainingPids:[]},
  {ok:true,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[9999]},
 ];

 for(let i=0;i<negativeProofs.length;i++){
  const proofReply=negativeProofs[i];
  const rollbacks=[];
  const unresolved=[];
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='launch'){
     queueMicrotask(()=>child.emitJson({
      reqId:msg.reqId,ok:true,state:'suspended',jobId:`job-np-${i}`,scopeId:msg.scopeId,pid:8802+i,
      identityToken:`sess:job-np-${i}`,preExecutionBound:true,survivesWorkerTermination:true,
     }));
    }else if(msg.type==='terminate'){
     queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,terminated:true,inBudget:true}));
    }else if(msg.type==='verify'){
     queueMicrotask(()=>child.emitJson({reqId:msg.reqId,...proofReply}));
    }
   },
  });
  const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
  client.start();
  const backend=new Win32JobContainmentBackendV2({brokerClient:client});
  await assert.rejects(
   ()=>backend.launchContained({},{},{
    scopeId:`s-np-${i}`,
    onPreResume:async()=>{throw new Error('REGISTRATION_REFUSED');},
    onRollback:info=>rollbacks.push(info),
    onUnresolved:info=>unresolved.push(info),
   }),
   /REGISTRATION_REFUSED/,
  );
  assert.equal(rollbacks[0].rolledBack,false,`variant ${i} must fail closed`);
  assert.equal(rollbacks[0].verified,false);
  assert.equal(unresolved.length,1);
 }
});

test('8. Finding 2: thrown terminate RPC and thrown verify RPC independently report rolledBack:false and preserve unresolved ownership',async()=>{
 // Case A: terminate RPC throws (broker closes before reply)
 {
  const rollbacks=[];
  const unresolved=[];
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='launch'){
     queueMicrotask(()=>child.emitJson({
      reqId:msg.reqId,ok:true,state:'suspended',jobId:'job-th-t',scopeId:msg.scopeId,pid:8810,
      identityToken:'sess:job-th-t',preExecutionBound:true,survivesWorkerTermination:true,
     }));
    }else if(msg.type==='terminate'){
     queueMicrotask(()=>child.emitClose(1));
    }
   },
  });
  const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
  client.start();
  const backend=new Win32JobContainmentBackendV2({brokerClient:client});
  await assert.rejects(
   ()=>backend.launchContained({},{},{
    scopeId:'s-th-t',
    onPreResume:async()=>{throw new Error('REGISTRATION_REFUSED');},
    onRollback:info=>rollbacks.push(info),
    onUnresolved:info=>unresolved.push(info),
   }),
   /REGISTRATION_REFUSED/,
  );
  assert.equal(rollbacks[0].rolledBack,false);
  assert.equal(unresolved.length,1);
 }

 // Case B: terminate succeeds, verify RPC throws
 {
  const rollbacks=[];
  const unresolved=[];
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='launch'){
     queueMicrotask(()=>child.emitJson({
      reqId:msg.reqId,ok:true,state:'suspended',jobId:'job-th-v',scopeId:msg.scopeId,pid:8811,
      identityToken:'sess:job-th-v',preExecutionBound:true,survivesWorkerTermination:true,
     }));
    }else if(msg.type==='terminate'){
     queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,terminated:true,inBudget:true}));
    }else if(msg.type==='verify'){
     queueMicrotask(()=>child.emitClose(1));
    }
   },
  });
  const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
  client.start();
  const backend=new Win32JobContainmentBackendV2({brokerClient:client});
  await assert.rejects(
   ()=>backend.launchContained({},{},{
    scopeId:'s-th-v',
    onPreResume:async()=>{throw new Error('REGISTRATION_REFUSED');},
    onRollback:info=>rollbacks.push(info),
    onUnresolved:info=>unresolved.push(info),
   }),
   /REGISTRATION_REFUSED/,
  );
  assert.equal(rollbacks[0].rolledBack,false);
  assert.equal(unresolved.length,1);
 }
});

test('9. Finding 2: failed launch only reports rolledBack:true when broker proves verified exit with empty remainingPids',async()=>{
 for(const tc of [
  {reply:{ok:false,rolledBack:true,verified:true,rootExited:true,remainingPids:[],pid:8820,reason:'ASSIGN_FAILED'},expectRolledBack:true,expectUnresolved:0},
  {reply:{ok:false,rolledBack:true,verified:false,rootExited:false,remainingPids:[8821],pid:8821,reason:'ASSIGN_FAILED'},expectRolledBack:false,expectUnresolved:1},
 ]){
  const rollbacks=[];
  const unresolved=[];
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='launch')queueMicrotask(()=>child.emitJson({reqId:msg.reqId,...tc.reply}));
   },
  });
  const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
  client.start();
  const backend=new Win32JobContainmentBackendV2({brokerClient:client});
  await assert.rejects(()=>backend.launchContained({},{},{
   scopeId:'s-lf',
   onRollback:info=>rollbacks.push(info),
   onUnresolved:info=>unresolved.push(info),
  }),/ASSIGN_FAILED/);
  assert.equal(rollbacks[0].rolledBack,tc.expectRolledBack);
  assert.equal(unresolved.length,tc.expectUnresolved);
 }
});

test('10. Finding 3: near-cutoff terminate/verify clamp RPC timeout to remaining budget and reject late proof as invalid',async()=>{
 // 10A: Clamped timer fires at <=100ms remaining budget (never 4000ms) when broker stalls past cutoff.
 {
  const clock=new VirtualClock(4900);
  const transport=createFakeTransport({});
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>transport,
   now:clock.now,
   timeOrigin:10_000,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  client.start();
  client.lockedCleanupDeadlineParentMs=5000;
  const p=client.verify('job-stall',{cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(clock.armedDelays.length,1);
  assert.ok(clock.armedDelays[0]<=100,`expected clamped timer <=100ms, got ${clock.armedDelays[0]}`);
  clock.advance(100);
  await assert.rejects(()=>p,/TIMING_R1_CLEANUP_ALREADY_EXPIRED/);
 }

 // 10B: Proof reply arriving on the same turn after clock crosses cutoff MUST be invalidated!
 {
  const clock=new VirtualClock(4900);
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='verify'){
     // Clock crosses cutoff right as reply arrives before timer callback runs.
     clock.t=5005;
     queueMicrotask(()=>child.emitJson({
      reqId:msg.reqId,ok:true,jobId:msg.jobId,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[],
     }));
    }
   },
  });
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>transport,
   now:clock.now,
   timeOrigin:10_000,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  client.start();
  client.lockedCleanupDeadlineParentMs=5000;
  const proof=await client.verify('job-late',{cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(clock.armedDelays.length,1);
  assert.ok(clock.armedDelays[0]<=100,`expected clamped timer <=100ms, got ${clock.armedDelays[0]}`);
  assert.equal(proof.ok,false);
  assert.equal(proof.exited,false);
  assert.equal(proof.verified,false);
  assert.equal(proof.lateAfterCutoff,true);
  assert.equal(proof.reason,'CLEANUP_PROOF_LATE_AFTER_CUTOFF');
 }
});

test('11. Finding 3: multi-job cleanup under shared deadline refuses subsequent job with zero RPCs once budget expires',async()=>{
 const clock=new VirtualClock(4800);
 const sentJobs=[];
 const transport=createFakeTransport({
  onMessage(msg,child){
   sentJobs.push(`${msg.type}:${msg.jobId}`);
   if(msg.type==='terminate'&&msg.jobId==='job-1'){
    clock.t=4920;
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,terminated:true,inBudget:true}));
   }else if(msg.type==='verify'&&msg.jobId==='job-1'){
    clock.t=5010; // crosses 5000ms cutoff as Job 1 proof arrives
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,jobId:msg.jobId,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]}));
   }
  },
 });

 const client=new Win32JobBrokerClientV2({
  syntheticTransport:true,
  transportFactory:()=>transport,
  now:clock.now,
  timeOrigin:10_000,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
 });
 client.start();
 const backend=new Win32JobContainmentBackendV2({brokerClient:client});
 const opts={cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000};

 await backend.terminateContainer({containerId:'job-1',pid:101},opts);
 const p1=await backend.verifyContainerExited({containerId:'job-1',pid:101},opts);
 assert.equal(p1.exited,false);
 assert.equal(p1.lateAfterCutoff,true);

 // Job 2 MUST be refused BEFORE any broker write!
 const t2=await backend.terminateContainer({containerId:'job-2',pid:102},opts);
 const p2=await backend.verifyContainerExited({containerId:'job-2',pid:102},opts);
 assert.equal(t2.ok,false);
 assert.equal(t2.reason,'CLEANUP_ALREADY_EXPIRED');
 assert.equal(p2.exited,false);
 assert.equal(p2.reason,'CLEANUP_ALREADY_EXPIRED');
 assert.deepEqual(sentJobs,['terminate:job-1','verify:job-1']);
});

test('12. Finding 3: slow-exit shutdown shares ONE deadline across RPC and exit wait (never 2x timeoutMs)',async()=>{
 // Case A: RPC consumes 350ms of 500ms budget -> exit wait clamped to 150ms (NOT 500ms!)
 const clock=new VirtualClock(1000);
 const transport=createFakeTransport({
  onMessage(msg,child){
   if(msg.type==='shutdown'){
    // Reply after 350ms, process hangs (does not emit close)
    clock.advance(350);
    queueMicrotask(()=>child.emitJson({reqId:msg.reqId,ok:true,shutdown:true,allVerifiedEmpty:true,inBudgetVerified:true,unresolvedCount:0}));
   }
  },
 });

 const client=new Win32JobBrokerClientV2({
  syntheticTransport:true,
  transportFactory:()=>transport,
  now:clock.now,
  timeOrigin:10_000,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
 });
 client.start();
 const shutPromise=client.shutdown({timeoutMs:500,now:clock.now,timeOrigin:10_000});
 await new Promise(r=>setImmediate(r));
 // First timer was 500ms for RPC; second timer for exit wait MUST be <= 150ms!
 assert.equal(clock.armedDelays.length,2);
 assert.equal(clock.armedDelays[0],500);
 assert.ok(clock.armedDelays[1]<=150,`exit wait must share remaining budget (<=150ms), got ${clock.armedDelays[1]}`);
 clock.advance(150);
 const res=await shutPromise;
 assert.equal(res.inBudgetVerified,false);
 assert.equal(transport.stdin.destroyed,true);

 // Case B: pre-expired shutdown skips RPC completely and destroys stdin for emergency KILL_ON_JOB_CLOSE
 const clock2=new VirtualClock(6000);
 let rpcSent=false;
 const transport2=createFakeTransport({onMessage(){rpcSent=true;}});
 const client2=new Win32JobBrokerClientV2({
  syntheticTransport:true,
  transportFactory:()=>transport2,
  now:clock2.now,
  timeOrigin:10_000,
  setTimer:clock2.setTimer,
  clearTimer:clock2.clearTimer,
 });
 client2.start();
 client2.lockedCleanupDeadlineParentMs=5000;
 const res2=await client2.shutdown({timeoutMs:4000,now:clock2.now,timeOrigin:10_000});
 assert.equal(rpcSent,false);
 assert.equal(res2.expiredBeforeShutdown,true);
 assert.equal(res2.inBudgetVerified,false);
 assert.equal(transport2.stdin.destroyed,true);
});

test('13. Finding 4: fragmented chunks, split multibyte UTF-8, exact 4096B pass, and 4097B UTF-8 reject',async()=>{
 const transport=createFakeTransport({});
 const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport});
 client.start();

 // 13A: Fragmented multi-byte UTF-8 frame split mid-codepoint (1 byte at a time)
 const reqP=client.sendRequest({type:'hello',sessionId:'mb'});
 const full=Buffer.from(JSON.stringify({reqId:1,ok:true,note:'café-€-🚀'})+'\r\n','utf8');
 for(let i=0;i<full.length;i++){
  transport.emitStdout(full.subarray(i,i+1));
 }
 const reply=await reqP;
 assert.equal(reply.ok,true);
 assert.equal(reply.note,'café-€-🚀');
 assert.equal(client.rxBufferedBytes,0);

 // 13B: Exact 4096-byte UTF-8 frame with split \r and \n succeeds!
 const reqExact=client.sendRequest({type:'hello',sessionId:'exact'});
 const prefix='{"reqId":2,"ok":true,"pad":"';
 const suffix='"}';
 const padBytes=MAX_CONTROL_LINE_BYTES-Buffer.byteLength(prefix,'utf8')-Buffer.byteLength(suffix,'utf8');
 const exactJson=prefix+'x'.repeat(padBytes)+suffix;
 assert.equal(Buffer.byteLength(exactJson,'utf8'),4096);
 transport.emitStdout(Buffer.from(exactJson+'\r','utf8'));
 assert.equal(client.rxBufferedBytes,4097); // 4096 payload + 1 pending CR waiting for LF
 transport.emitStdout(Buffer.from('\n','utf8'));
 const exactReply=await reqExact;
 assert.equal(exactReply.ok,true);
 assert.equal(client.rxBufferedBytes,0);

 // 13C: Multibyte 4097 UTF-8 bytes whose JS string .length < 4096 MUST be rejected!
 const faults=[];
 const transportMb=createFakeTransport({});
 const clientMb=new Win32JobBrokerClientV2({
  syntheticTransport:true,
  transportFactory:()=>transportMb,
  onProtocolFault:f=>faults.push(f),
 });
 clientMb.start();
 const reqMb=clientMb.sendRequest({type:'hello',sessionId:'mb-over'});
 // '€' is 1 UTF-16 char, 3 UTF-8 bytes. 1360 * 3 = 4080 bytes + 22 ASCII bytes = 4102 UTF-8 bytes (len=1382 < 4096!).
 const mbOver=`{"reqId":1,"ok":true,"m":"${'€'.repeat(1360)}"}`;
 assert.ok(mbOver.length<4096,'JS string length intentionally < 4096');
 assert.ok(Buffer.byteLength(mbOver,'utf8')>4096,'UTF-8 byte length > 4096');
 transportMb.emitStdout(Buffer.from(mbOver+'\n','utf8'));
 await assert.rejects(()=>reqMb,/TIMING_R1_BROKER_RESPONSE_TOO_LARGE/);
 assert.equal(clientMb.rxBufferedBytes,0);
 assert.equal(faults.length,1);
 assert.equal(transportMb.stdin.destroyed,true);
});

test('14. Finding 4: 8192-byte unterminated stream fails closed immediately with 0 retained bytes and cleanup (Codex Counterexample #3A)',async()=>{
 const faults=[];
 const transport=createFakeTransport({});
 const client=new Win32JobBrokerClientV2({
  syntheticTransport:true,
  transportFactory:()=>transport,
  onProtocolFault:f=>faults.push(f),
 });
 client.start();

 const pendingRpc=client.sendRequest({type:'verify',jobId:'job-1'});
 const pendingJob=client.waitJobExit('job-1');

 // Stream 8192 bytes with NO newline!
 transport.emitStdout(Buffer.alloc(8192,0x61));

 await assert.rejects(()=>pendingRpc,/TIMING_R1_BROKER_RESPONSE_TOO_LARGE/);
 const jobEv=await pendingJob;
 assert.equal(jobEv.protocolFault,true);
 assert.equal(jobEv.signal,'BROKER_RESPONSE_TOO_LARGE');
 assert.equal(client.rxBufferedBytes,0);
 assert.equal(faults.length,1);
 assert.equal(faults[0].reason,'BROKER_RESPONSE_TOO_LARGE');
 assert.equal(transport.stdin.destroyed,true);
 // Subsequent RPCs fail closed immediately.
 await assert.rejects(()=>client.sendRequest({type:'verify',jobId:'job-1'}),/TIMING_R1_BROKER_RESPONSE_TOO_LARGE/);
});

test('15. Finding 4: 8226-byte complete frame (Codex Counterexample #3B), invalid UTF-8, and malformed JSON fail closed with 0 retained bytes',async()=>{
 // 15A: 8226-byte complete JSON line
 {
  const faults=[];
  const transport=createFakeTransport({});
  const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport,onProtocolFault:f=>faults.push(f)});
  client.start();
  const req=client.sendRequest({type:'verify',jobId:'j1'});
  const oversizedPayload=`{"reqId":1,"ok":true,"pad":"${'z'.repeat(8196)}"}`;
  assert.equal(Buffer.byteLength(oversizedPayload,'utf8'),8226);
  transport.emitStdout(Buffer.from(oversizedPayload+'\n','utf8'));
  await assert.rejects(()=>req,/TIMING_R1_BROKER_RESPONSE_TOO_LARGE/);
  assert.equal(client.rxBufferedBytes,0);
  assert.equal(faults[0].reason,'BROKER_RESPONSE_TOO_LARGE');
  assert.equal(transport.stdin.destroyed,true);
 }

 // 15B: Invalid UTF-8 bytes
 {
  const faults=[];
  const transport=createFakeTransport({});
  const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport,onProtocolFault:f=>faults.push(f)});
  client.start();
  const req=client.sendRequest({type:'verify',jobId:'j2'});
  transport.emitStdout(Buffer.from([0x7b,0xff,0xfe,0x7d,0x0a]));
  await assert.rejects(()=>req,/TIMING_R1_BROKER_RESPONSE_INVALID_UTF8/);
  assert.equal(client.rxBufferedBytes,0);
  assert.equal(faults[0].reason,'BROKER_RESPONSE_INVALID_UTF8');
  assert.equal(transport.stdin.destroyed,true);
 }

 // 15C: Malformed JSON line
 {
  const faults=[];
  const transport=createFakeTransport({});
  const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>transport,onProtocolFault:f=>faults.push(f)});
  client.start();
  const req=client.sendRequest({type:'verify',jobId:'j3'});
  transport.emitStdout(Buffer.from('{not-valid-json\n','utf8'));
  await assert.rejects(()=>req,/TIMING_R1_BROKER_RESPONSE_MALFORMED_JSON/);
  assert.equal(client.rxBufferedBytes,0);
  assert.equal(faults[0].reason,'BROKER_RESPONSE_MALFORMED_JSON');
  assert.equal(transport.stdin.destroyed,true);
 }
});

test('16. Native C# 5 corrective source & frozen binary provenance contract check',()=>{
 assert.equal(fs.existsSync(DEFAULT_BROKER_V2_EXE),true,'frozen V2 broker exe must exist after owner-approved build');
 assert.equal(fileHash(DEFAULT_BROKER_V2_EXE),FROZEN_BROKER_V2_BINARY_SHA);
 assert.equal(fileHash(DEFAULT_BROKER_V2_SRC),BROKER_V2_SOURCE_SHA);
 const src=fs.readFileSync(DEFAULT_BROKER_V2_SRC,'utf8');

 // Finding 1: suspended launch + separate HandleResume calling ResumeThread.
 assert.match(src,/cmdType == "resume"/);
 assert.match(src,/private static void HandleResume\(/);
 assert.match(src,/\\"state\\":\\"suspended\\"/);
 assert.match(src,/\\"state\\":\\"running\\"/);
 const launchBlock=src.slice(src.indexOf('private static void HandleLaunch('),src.indexOf('private static void HandleResume('));
 assert.equal(launchBlock.includes('ResumeThread('),false,'HandleLaunch must NOT call ResumeThread');

 // Finding 3: GetRemainingWaitMsLocked clamps HandleTerminate & HandleShutdown waits + pre/post proof cutoff checks.
 assert.match(src,/private static uint GetRemainingWaitMsLocked\(uint capMs\)/);
 const termBlock=src.slice(src.indexOf('private static void HandleTerminate('),src.indexOf('private static bool QueryJobPids('));
 assert.match(termBlock,/GetRemainingWaitMsLocked\(MaxSingleWaitMs\)/);
 assert.equal(termBlock.includes('WaitForSingleObject(job.ProcessHandle, 2000)'),false);
 const shutBlock=src.slice(src.indexOf('private static void HandleShutdown('),src.indexOf('private static void EmergencyCleanupAllJobs('));
 assert.match(shutBlock,/GetRemainingWaitMsLocked\(MaxSingleWaitMs\)/);
 assert.equal(shutBlock.includes('WaitForSingleObject(job.ProcessHandle, 2000)'),false);
 assert.match(shutBlock,/inBudgetVerified/);

 // Finding 4: immediate byte-4097 rejection in ReadBoundedLineImmediate without waiting for newline/EOF.
 assert.match(src,/private static string ReadBoundedLineImmediate\(/);
 assert.match(src,/\\"reason\\":\\"CONTROL_LINE_TOO_LARGE\\",\\"fatal\\":true/);

 // Mode isolation: test_slow_exit_for_cutoff only in controlled-self-test.
 const resolveBlock=src.slice(src.indexOf('private static string ResolveCommandForProfile('),src.indexOf('private static IntPtr BuildScrubbedEnvBlock('));
 const pqIdx=resolveBlock.indexOf('_mode == "power-query"');
 const stIdx=resolveBlock.indexOf('_mode == "controlled-self-test"');
 assert.equal(resolveBlock.slice(pqIdx,stIdx).includes('test_slow_exit_for_cutoff'),false);
 assert.equal(resolveBlock.slice(stIdx).includes('test_slow_exit_for_cutoff'),true);

 // Strict C# 5 compatibility guard (no C# 6+ null-conditional, string interpolation, nameof).
 assert.equal(src.includes('?.'),false);
 assert.equal(src.includes('$"'),false);
 assert.equal(src.includes('nameof('),false);
});

test('17. Shutdown early-return fail-closed: crashed broker (Codex counterexample), unverified exitCode 0, and never-started client never claim inBudgetVerified',async()=>{
 // 17A: Exact Codex counterexample: broker exited code 1; now=6000ms; deadline=5000ms; no framing fault.
 {
  const clock=new VirtualClock(6000);
  const transport=createFakeTransport({});
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>transport,
   now:clock.now,
   timeOrigin:10_000,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  client.start();
  client.lockedCleanupDeadlineParentMs=5000;
  transport.emitClose(1,null);

  const ver=await client.verify('job-1');
  assert.equal(ver.exited,false);
  assert.equal(ver.verified,false);
  assert.equal(ver.reason,'BROKER_EXITED_PROOF_UNAVAILABLE');

  const shut=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(shut.ok,false);
  assert.equal(shut.alreadyExited,true);
  assert.equal(shut.neverStarted,false);
  assert.equal(shut.exitCode,1);
  assert.equal(shut.inBudgetVerified,false);
  assert.equal(shut.freshVerification,false);
  assert.equal(shut.historicalInBudgetVerified,false);
  assert.equal(shut.historicalShutdownProof,null);
  assert.equal(shut.expiredBeforeShutdown,true);
  assert.equal(shut.reason,'BROKER_EXITED_PROOF_UNAVAILABLE_AFTER_CUTOFF');
 }

 // 17B: Unexpected exitCode 0 before cutoff WITHOUT prior verified shutdown proof MUST NOT claim inBudgetVerified.
 {
  const clock=new VirtualClock(2000);
  const transport=createFakeTransport({});
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>transport,
   now:clock.now,
   timeOrigin:10_000,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  client.start();
  client.lockedCleanupDeadlineParentMs=5000;
  transport.emitClose(0,null);

  const shut=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(shut.ok,false);
  assert.equal(shut.alreadyExited,true);
  assert.equal(shut.exitCode,0);
  assert.equal(shut.inBudgetVerified,false);
  assert.equal(shut.historicalInBudgetVerified,false);
  assert.equal(shut.historicalShutdownProof,null);
  assert.equal(shut.expiredBeforeShutdown,false);
  assert.equal(shut.reason,'BROKER_EXITED_PROOF_UNAVAILABLE');
 }

 // 17C: Never-started client returns neverStarted:true and inBudgetVerified:false.
 {
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>createFakeTransport({}),
  });
  const shut=await client.shutdown();
  assert.equal(shut.ok,true);
  assert.equal(shut.neverStarted,true);
  assert.equal(shut.alreadyExited,false);
  assert.equal(shut.inBudgetVerified,false);
  assert.equal(shut.freshVerification,false);
  assert.equal(shut.historicalInBudgetVerified,false);
  assert.equal(shut.historicalShutdownProof,null);
  assert.equal(shut.reason,'BROKER_NEVER_STARTED');
 }
});

test('18. Repeated shutdown caches immutable historical proof ONLY after verified in-budget clean shutdown, never after late/unresolved/abnormal shutdown',async()=>{
 // 18A: Valid in-budget verified shutdown -> repeat call returns historical proof without claiming fresh inBudgetVerified.
 {
  const clock=new VirtualClock(1000);
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='shutdown'){
     clock.t=1200;
     queueMicrotask(()=>{
      child.emitJson({reqId:msg.reqId,ok:true,shutdown:true,allVerifiedEmpty:true,inBudgetVerified:true,unresolvedCount:0});
      child.emitClose(0,null);
     });
    }
   },
  });
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>transport,
   now:clock.now,
   timeOrigin:10_000,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  client.start();
  client.lockedCleanupDeadlineParentMs=5000;

  const first=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(first.ok,true);
  assert.equal(first.inBudgetVerified,true);
  assert.equal(first.freshVerification,true);
  assert.equal(first.historicalShutdownProof.verifiedWithinOriginalDeadline,true);
  assert.equal(first.historicalShutdownProof.completedAtMs,1200);
  assert.equal(first.historicalShutdownProof.sharedDeadlineAtMs,5000);
  assert.equal(Object.isFrozen(first.historicalShutdownProof),true);

  // Repeat call even after cutoff passes returns explicitly identified historical proof, NOT fresh verification.
  clock.t=6000;
  const repeat=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(repeat.ok,true);
  assert.equal(repeat.alreadyExited,true);
  assert.equal(repeat.inBudgetVerified,false);
  assert.equal(repeat.freshVerification,false);
  assert.equal(repeat.historicalInBudgetVerified,true);
  assert.equal(repeat.historicalShutdownProof.completedAtMs,1200);
  assert.equal(repeat.reason,'PRIOR_VERIFIED_SHUTDOWN_CACHED');
 }

 // 18B: Late shutdown (completed past cutoff) is NEVER cached as verified historical proof.
 {
  const clock=new VirtualClock(4900);
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='shutdown'){
     clock.t=5005;
     queueMicrotask(()=>{
      child.emitJson({reqId:msg.reqId,ok:true,shutdown:true,allVerifiedEmpty:true,inBudgetVerified:true,unresolvedCount:0});
      child.emitClose(0,null);
     });
    }
   },
  });
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>transport,
   now:clock.now,
   timeOrigin:10_000,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  client.start();
  client.lockedCleanupDeadlineParentMs=5000;

  const first=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(first.ok,false);
  assert.equal(first.inBudgetVerified,false);
  assert.equal(first.expiredDuringShutdown,true);
  assert.equal(first.historicalShutdownProof,null);

  const repeat=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(repeat.ok,false);
  assert.equal(repeat.inBudgetVerified,false);
  assert.equal(repeat.historicalInBudgetVerified,false);
  assert.equal(repeat.historicalShutdownProof,null);
 }

 // 18C: Unresolved ownership during shutdown (unresolvedCount:1 / allVerifiedEmpty:false) is NEVER silently converted to success on repeat.
 {
  const clock=new VirtualClock(1000);
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='shutdown'){
     queueMicrotask(()=>{
      child.emitJson({reqId:msg.reqId,ok:true,shutdown:true,allVerifiedEmpty:false,inBudgetVerified:false,unresolvedCount:1});
      child.emitClose(0,null);
     });
    }
   },
  });
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>transport,
   now:clock.now,
   timeOrigin:10_000,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  client.start();
  client.lockedCleanupDeadlineParentMs=5000;

  const first=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(first.ok,false);
  assert.equal(first.inBudgetVerified,false);
  const repeat=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(repeat.ok,false);
  assert.equal(repeat.inBudgetVerified,false);
  assert.equal(repeat.historicalInBudgetVerified,false);
  assert.equal(repeat.historicalShutdownProof,null);
 }

 // 18D: Abnormal non-zero exitCode during live shutdown NEVER claims inBudgetVerified or caches proof.
 {
  const clock=new VirtualClock(1000);
  const transport=createFakeTransport({
   onMessage(msg,child){
    if(msg.type==='shutdown'){
     queueMicrotask(()=>{
      child.emitJson({reqId:msg.reqId,ok:true,shutdown:true,allVerifiedEmpty:true,inBudgetVerified:true,unresolvedCount:0});
      child.emitClose(1,null);
     });
    }
   },
  });
  const client=new Win32JobBrokerClientV2({
   syntheticTransport:true,
   transportFactory:()=>transport,
   now:clock.now,
   timeOrigin:10_000,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  client.start();
  client.lockedCleanupDeadlineParentMs=5000;

  const first=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(first.ok,false);
  assert.equal(first.inBudgetVerified,false);
  const repeat=await client.shutdown({cleanupDeadlineEpochMs:15_000,now:clock.now,timeOrigin:10_000});
  assert.equal(repeat.ok,false);
  assert.equal(repeat.inBudgetVerified,false);
  assert.equal(repeat.historicalInBudgetVerified,false);
 }
});

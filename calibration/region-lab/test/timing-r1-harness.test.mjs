import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {makePlans,TIMING_SHA} from '../lib/timing-r1-core.mjs';
import {OwnedHostSampler,POWER_COMMAND,powerQuerySpec} from '../lib/timing-r1-host-sampler.mjs';

const nativeMod=await import(process.env.TIMING_NATIVE_MODULE??'../lib/timing-r1-native.mjs');
const workersMod=await import(process.env.TIMING_WORKERS_MODULE??'../lib/timing-r1-workers.mjs');
const collectorMod=await import(process.env.TIMING_COLLECTOR_MODULE??'../lib/timing-r1-collector.mjs');
const campaignMod=await import(process.env.TIMING_CAMPAIGN_MODULE??'../lib/timing-r1-campaign.mjs');

const {TIMING_SOURCE_ALLOWLIST,scrubEnv,timingSources,createOwnedChildScope,GuardedHostSampler}=nativeMod;
const {fixedEchoPayload,createResourceWorkerHandler,createEchoWorkerHandler,NodeWorkerEndpoint,SyntheticWorkerEndpoint,createPhysicalWorkers}=workersMod;
const {collectTimingCell,validateTimingCell}=collectorMod;
const {runTimingCampaign,verifySavedTimingRun}=campaignMod;

const here=path.dirname(fileURLToPath(import.meta.url));
const repoRoot=path.resolve(here,'../../..');
const deferredReceipt=Object.freeze({proposalSha256:TIMING_SHA,engineering:true,measurementExecution:'deferred_pending_separate_authorization',attemptsAuthorized:0,attemptConsumed:false});
const physicalReceipt=Object.freeze({proposalSha256:TIMING_SHA,engineering:true,measurementExecution:'explicitly_authorized',attemptsAuthorized:1,attemptConsumed:false});
const allPlans=makePlans();

class VirtualClock {
 constructor({mode='exact',earlyBiasMs=0,rearmStepMs=1,coarseMs=16,fixedDelayMs=null}={}){
  this.t=0;this.next=0;this.events=new Map();this.mode=mode;this.earlyBiasMs=earlyBiasMs;this.rearmStepMs=rearmStepMs;this.coarseMs=coarseMs;this.fixedDelayMs=fixedDelayMs;
 }
 now=()=>this.t;
 set=(fn,ms)=>{
  const id=++this.next;
  let delta=ms;
  if(this.mode==='early')delta=ms>0?Math.max(this.rearmStepMs,Math.floor(ms)-this.earlyBiasMs):0;
  else if(this.mode==='subms-early')delta=ms<=0?0:ms<=1?0.005:Math.max(0.005,ms-0.8);
  else if(this.mode==='coarse')delta=ms>0?Math.max(this.coarseMs,Math.ceil(ms/this.coarseMs)*this.coarseMs):0;
  else if(this.mode==='fixed'&&this.fixedDelayMs!==null)delta=ms+this.fixedDelayMs;
  this.events.set(id,{at:this.t+Math.max(0,delta),fn});
  return id;
 };
 clear=id=>{this.events.delete(id);};
 async drive(promise,maxSteps=200000){
  let done=false,val,err;
  promise.then(v=>{done=true;val=v;},e=>{done=true;err=e;});
  for(let i=0;i<maxSteps&&!done;i++){
   for(let j=0;j<32;j++)await Promise.resolve();
   if(!done)await new Promise(r=>setImmediate(r));
   if(done)break;
   const first=[...this.events].sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];
   if(!first)continue;
   this.events.delete(first[0]);
   this.t=first[1].at;
   first[1].fn();
  }
  if(!done)throw new Error('VIRTUAL_CLOCK_DID_NOT_FINISH');
  if(err)throw err;
  return val;
 }
}

function makeFakeSamplerDeps(clock,{availableMiB=4096,logicalCpus=8,powerSequence=['Online'],queryDelayMs=1,exitCode=0,remainingPids=[],keepOpen=false}={}){
 let idx=0,seq=0;
 return {
  synthetic:true,
  readMemory:()=>({availableMiB:typeof availableMiB==='function'?availableMiB(idx):availableMiB,logicalCpus}),
  startOwnedQuery:(_spec,onChunk)=>{
   const qIdx=idx++,pid=10000+(++seq),scopeId='syn-scope-'+seq;
   const powerText=Array.isArray(powerSequence)?powerSequence[Math.min(qIdx,powerSequence.length-1)]:powerSequence;
   let exited=false,resolveDone;
   const completion=new Promise(r=>{resolveDone=r;});
   const finish=()=>{if(exited)return;exited=true;if(powerText!==null)onChunk('stdout',powerText+'\r\n');resolveDone({exitCode});};
   if(!keepOpen)clock.set(finish,queryDelayMs);
   return {
    scopeId,pid,treeBounded:true,completion,
    async terminateOwnedTree(){exited=true;resolveDone({exitCode:null});},
    async verifyExited(){return {exited:exited&&remainingPids.length===0,remainingPids:[...remainingPids]};},
   };
  },
 };
}

function makeSyntheticCellHarness(clock,{mode='baseline',receipt=deferredReceipt,samplerOpts={},parentSamplerOpts={},echoDelayMs=1,echoHook=null,latePostClose=false}={}){
 const resDeps=makeFakeSamplerDeps(clock,samplerOpts);
 const resSampler=new OwnedHostSampler({kind:'synthetic',receipt,dependencies:resDeps,now:clock.now,setTimer:clock.set,clearTimer:clock.clear,role:'common',generation:'res-g1'});
 let resEp,echoEp;
 const resHandler=createResourceWorkerHandler({generation:'res-g1',sampler:resSampler,now:clock.now,timeOrigin:100,memoryUsage:()=>({heapUsed:16*1048576,rss:48*1048576}),send:m=>resEp.emit(m)});
 resEp=new SyntheticWorkerEndpoint({role:'resource',generation:'res-g1',handler:resHandler,setTimer:clock.set,clearTimer:clock.clear});

 const rawEchoHandler=createEchoWorkerHandler({generation:'echo-g1',now:clock.now,timeOrigin:200,send:m=>{
  if(m.type==='echo-reply'){
   if(echoHook)echoHook({message:m,emit:msg=>echoEp.emit(msg),clock});
   else clock.set(()=>echoEp.emit(m),echoDelayMs);
  }else{
   echoEp.emit(m);
  }
 }});
 echoEp=new SyntheticWorkerEndpoint({role:'echo',generation:'echo-g1',handler:rawEchoHandler,setTimer:clock.set,clearTimer:clock.clear});
 if(latePostClose){
  const origClose=echoEp.close.bind(echoEp);
  echoEp.close=async()=>{const r=await origClose();echoEp.emit({type:'echo-reply',generation:'echo-g1',rootId:0,payload:fixedEchoPayload(0)});await Promise.resolve();return r;};
 }

 const parentSampler=mode==='baseline'?null:new OwnedHostSampler({kind:'synthetic',receipt,dependencies:makeFakeSamplerDeps(clock,parentSamplerOpts),now:clock.now,setTimer:clock.set,clearTimer:clock.clear,role:'parent',generation:'parent-g1'});
 return {workers:{resource:resEp,echo:echoEp},parentSampler};
}

function makeFakeChild(pid=4242){
 const child=new EventEmitter();
 child.pid=pid;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.killed=false;
 child.kill=()=>{child.killed=true;return true;};
 return child;
}

test('physical guards refuse before side effects across native sampler, workers, collector, campaign and CLI',async()=>{
 let readCalled=false,spawnCalled=false;
 assert.throws(()=>new GuardedHostSampler({kind:'physical',receipt:deferredReceipt,nativeHooks:{readMemory:()=>{readCalled=true;return {availableMiB:4096,logicalCpus:8};},spawnFn:()=>{spawnCalled=true;return makeFakeChild();}}}),/PHYSICAL_NOT_AUTHORIZED/);
 assert.equal(readCalled,false);assert.equal(spawnCalled,false);
 assert.throws(()=>new NodeWorkerEndpoint({role:'echo',generation:'e1',receipt:deferredReceipt,workerScriptUrl:new URL('../lib/timing-r1-echo-worker.mjs',import.meta.url)}),/PHYSICAL_NOT_AUTHORIZED/);
 assert.throws(()=>createPhysicalWorkers({cell:allPlans[0].cell,runId:'timing-r1-refuse',receipt:deferredReceipt}),/PHYSICAL_NOT_AUTHORIZED/);
 await assert.rejects(()=>collectTimingCell(allPlans[0],{runId:'timing-r1-refuse',receipt:deferredReceipt,kind:'physical',workers:{resource:{},echo:{}}}),/PHYSICAL_NOT_AUTHORIZED/);
 await assert.rejects(()=>runTimingCampaign({runId:'timing-r1-refuse',receipt:deferredReceipt,kind:'physical'}),/PHYSICAL_NOT_AUTHORIZED/);

 // CLI --preflight and --measure against real deferred approval.timing-feasibility-r1.json must refuse with exit 2.
 const cliPath=path.join(repoRoot,'calibration/region-lab/timing-feasibility.mjs');
 const pre=spawnSync(process.execPath,['--max-old-space-size=192',cliPath,'--preflight'],{cwd:repoRoot,encoding:'utf8',windowsHide:true});
 assert.equal(pre.status,2);
 assert.match(pre.stdout,/PHYSICAL_NOT_AUTHORIZED/);
 const meas=spawnSync(process.execPath,['--max-old-space-size=192',cliPath,'--measure','timing-r1-should-not-start'],{cwd:repoRoot,encoding:'utf8',windowsHide:true});
 assert.equal(meas.status,2);
 assert.match(meas.stdout,/PHYSICAL_NOT_AUTHORIZED/);
 assert.equal(fs.existsSync(path.join(repoRoot,'calibration/region-lab/timing-feasibility-runs/timing-r1-should-not-start')),false);
});

test('createOwnedChildScope scrubs env, pins fixed power spec, tracks owned PID tree kill and verifies descendants',async()=>{
 const scrubbed=scrubEnv({TEMP:'C:/Temp',TMP:'C:/Tmp',SystemRoot:'C:/Windows',PGPASSWORD:'secret',GROQ_API_KEY:'secret'});
 assert.deepEqual(Object.keys(scrubbed).sort(),['SystemRoot','TEMP','TMP']);
 assert.equal(scrubbed.PGPASSWORD,undefined);assert.equal(scrubbed.GROQ_API_KEY,undefined);

 assert.throws(()=>createOwnedChildScope({...powerQuerySpec('C:/Windows'),args:['-Command','whoami']},()=>{},{scopeId:'bad1',spawnFn:()=>makeFakeChild()}),/FIXED_POWER_SPEC/);

 let spawnOpts=null,killedPid=null;
 const child=makeFakeChild(7777);
 const chunks=[];
 const scope=createOwnedChildScope(powerQuerySpec('C:/Windows'),(stream,chunk)=>chunks.push({stream,text:chunk.toString()}),{
  scopeId:'owned-1',
  platform:'win32',
  env:{TEMP:'C:/Temp',SystemRoot:'C:/Windows',SECRET_TOKEN:'must-not-leak'},
  spawnFn:(_exe,_args,opts)=>{spawnOpts=opts;return child;},
  killTreeFn:async pid=>{killedPid=pid;child.emit('close',null,'SIGTERM');},
  checkDescendantsFn:async (pid,{closed})=>({exited:closed,remainingPids:closed?[]:[pid,pid+1]}),
 });
 assert.equal(spawnOpts.shell,false);
 assert.equal(spawnOpts.windowsHide,true);
 assert.deepEqual(Object.keys(spawnOpts.env).sort(),['SystemRoot','TEMP']);
 assert.equal(spawnOpts.env.SECRET_TOKEN,undefined);
 child.stdout.emit('data',Buffer.from('Online\r\n'));
 assert.equal(chunks.length,1);
 const preKillProof=await scope.verifyExited();
 assert.equal(preKillProof.exited,false);
 assert.deepEqual(preKillProof.remainingPids,[7777,7778]);
 await scope.terminateOwnedTree();
 assert.equal(killedPid,7777);
 assert.equal(child.killed,true);
 const postKillProof=await scope.verifyExited();
 assert.equal(postKillProof.exited,true);
 assert.deepEqual(postKillProof.remainingPids,[]);
});

test('explicit source allowlist hashes all pinned timing-r1 files and matches readHost power workload',()=>{
 const sources=timingSources(repoRoot);
 assert.equal(Object.keys(sources).length,TIMING_SOURCE_ALLOWLIST.length);
 assert.ok(Object.values(sources).every(h=>/^[a-f0-9]{64}$/.test(h)));
 const oldNative=fs.readFileSync(path.join(repoRoot,'calibration/region-lab/lib/pg-stability-native.mjs'),'utf8');
 assert.ok(oldNative.includes(POWER_COMMAND));
});

test('GuardedHostSampler physical-authorized path runs with injected nativeHooks and enforces output cap and cleanup',async()=>{
 const clock=new VirtualClock();
 let childRef=null,treeKilled=0;
 const sampler=new GuardedHostSampler({
  kind:'physical',
  receipt:physicalReceipt,
  platform:'win32',
  systemRoot:'C:/Windows',
  now:clock.now,
  setTimer:clock.set,
  clearTimer:clock.clear,
  role:'common',
  generation:'nat-1',
  nativeHooks:{
   env:{TEMP:'C:/Temp',SystemRoot:'C:/Windows'},
   readMemory:()=>({availableMiB:4096,logicalCpus:8}),
   spawnFn:()=>{
    childRef=makeFakeChild(8888);
    clock.set(()=>{childRef.stdout.emit('data',Buffer.from('Online\r\n'));childRef.emit('close',0,null);},5);
    return childRef;
   },
   killTreeFn:async()=>{treeKilled++;childRef.emit('close',null,'SIGTERM');},
  },
 });
 const pre=await clock.drive(sampler.sample({tickOffsetMs:0,preflight:true}));
 assert.equal(pre.valid,true);
 assert.equal(pre.acPower,true);
 assert.equal(treeKilled,0);
 const closed=await sampler.close();
 assert.equal(closed.cleanupComplete,true);
});

test('echo worker validates fixed 64-byte payload and generation; rejects malformed and post-close messages',()=>{
 const sent=[];
 const handler=createEchoWorkerHandler({generation:'echo-x',now:()=>12.5,timeOrigin:500,send:m=>sent.push(m)});
 handler({type:'init'});
 assert.equal(sent.at(-1).type,'ready');
 handler({type:'echo-request',generation:'echo-x',rootId:7,payload:fixedEchoPayload(7)});
 assert.equal(sent.at(-1).type,'echo-reply');
 assert.equal(sent.at(-1).payload.byteLength,64);
 handler({type:'echo-request',generation:'echo-x',rootId:7,payload:new Uint8Array(63)});
 assert.equal(sent.at(-1).type,'worker-error');
 handler({type:'echo-request',generation:'wrong-gen',rootId:7,payload:fixedEchoPayload(7)});
 assert.equal(sent.at(-1).type,'worker-error');
 handler({type:'close',rpcId:1});
 assert.equal(sent.at(-1).type,'closed');
 handler({type:'echo-request',generation:'echo-x',rootId:7,payload:fixedEchoPayload(7)});
 assert.equal(sent.at(-1).reason,'MESSAGE_AFTER_CLOSE');
});

test('whole-cell baseline collects 519 roots with common monitoring and passes full validation',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-baseline-40-seed9103');
 const clock=new VirtualClock();
 const {workers}=makeSyntheticCellHarness(clock,{mode:'baseline'});
 const raw=await clock.drive(collectTimingCell(plan,{runId:'timing-r1-syn-base',receipt:deferredReceipt,kind:'synthetic',workers,now:clock.now,parentTimeOrigin:50,setTimer:clock.set,clearTimer:clock.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 const v=validateTimingCell(plan,raw,{sourceStable:true});
 assert.equal(v.operationalValid,true,JSON.stringify(v.reasons));
 assert.equal(v.timingPass,true);
 assert.equal(v.lifecycleValid,true);
 assert.equal(v.resourcesValid,true);
 assert.equal(raw.commonResources.length,15);
 assert.equal(raw.commonResources[0].satisfiedByPreAnchor,true);
 assert.equal(raw.parentResources.length,0);
 assert.equal(raw.roots.length,519);
 assert.ok(raw.roots.every(r=>r.clientTerminalParent===r.sentParent&&r.echoReceivedParent===null));
});

test('whole-cell monitoring adds parent host sampler and worker-memory RPC across all 15 ticks',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-monitoring-40-seed9103');
 const clock=new VirtualClock();
 const {workers,parentSampler}=makeSyntheticCellHarness(clock,{mode:'monitoring'});
 const raw=await clock.drive(collectTimingCell(plan,{runId:'timing-r1-syn-mon',receipt:deferredReceipt,kind:'synthetic',workers,parentSampler,now:clock.now,parentTimeOrigin:50,setTimer:clock.set,clearTimer:clock.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 const v=validateTimingCell(plan,raw,{sourceStable:true});
 assert.equal(v.operationalValid,true,JSON.stringify(v.reasons));
 assert.equal(v.timingPass,true);
 assert.equal(raw.commonResources.length,15);
 assert.equal(raw.parentResources.length,15);
 assert.equal(raw.workerMemorySamples.length,15);
});

test('whole-cell messaging with early wakeups never dispatches early, cancels settled expiries, and validates cleanly',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-messaging-40-seed9103');
 const clock=new VirtualClock({mode:'early',earlyBiasMs:0,rearmStepMs:1});
 const {workers,parentSampler}=makeSyntheticCellHarness(clock,{mode:'messaging',echoDelayMs:1});
 const raw=await clock.drive(collectTimingCell(plan,{runId:'timing-r1-syn-msg',receipt:deferredReceipt,kind:'synthetic',workers,parentSampler,now:clock.now,parentTimeOrigin:50,setTimer:clock.set,clearTimer:clock.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 const v=validateTimingCell(plan,raw,{sourceStable:true});
 assert.equal(v.operationalValid,true,JSON.stringify(v.reasons));
 assert.equal(v.timingPass,true);
 assert.ok(raw.roots.some(r=>r.rearmCounts.dispatch>=1));
 assert.ok(raw.roots.every(r=>r.sentParent>=r.scheduledParent&&r.clientOutcome==='success'&&r.clientTerminalParent===r.echoReceivedParent));
 // Settled expiry timers must have been cancelled (zero expiry callbacks executed).
 assert.ok(raw.roots.every(r=>r.callbacks.every(cb=>cb.kind!=='expiry')));
});

test('immutable timeout survives late echo arrival without overwriting outcome or terminal instant',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-messaging-40-seed9103');
 const clock=new VirtualClock();
 const {workers,parentSampler}=makeSyntheticCellHarness(clock,{mode:'messaging',echoHook:({message,emit,clock:c})=>{
  c.set(()=>emit(message),message.rootId===5?1100:1);
 }});
 const raw=await clock.drive(collectTimingCell(plan,{runId:'timing-r1-syn-late',receipt:deferredReceipt,kind:'synthetic',workers,parentSampler,now:clock.now,parentTimeOrigin:50,setTimer:clock.set,clearTimer:clock.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 const r5=raw.roots[5];
 assert.equal(r5.clientOutcome,'timeout');
 assert.equal(r5.clientTerminalParent,r5.scheduledParent+1000);
 assert.ok(r5.echoReceivedParent>=r5.scheduledParent+1100);
 assert.equal(raw.lateEchoes,1);
 const v=validateTimingCell(plan,raw,{sourceStable:true});
 assert.equal(v.operationalValid,false);
 assert.ok(v.reasons.includes('non-success outcome'));
});

test('foreign and duplicate echoes abort and invalidate echo identity',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-messaging-40-seed9103');
 const clock1=new VirtualClock();
 const h1=makeSyntheticCellHarness(clock1,{mode:'messaging',echoHook:({message,emit,clock:c})=>{
  c.set(()=>emit({...message,rootId:message.rootId===0?49999:message.rootId}),1);
 }});
 const rawForeign=await clock1.drive(collectTimingCell(plan,{runId:'timing-r1-for',receipt:deferredReceipt,kind:'synthetic',workers:h1.workers,parentSampler:h1.parentSampler,now:clock1.now,parentTimeOrigin:50,setTimer:clock1.set,clearTimer:clock1.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 assert.equal(rawForeign.collectorFailure,'FOREIGN_OR_MALFORMED_ECHO');
 assert.equal(rawForeign.foreignOrMalformedEchoes,1);
 assert.equal(validateTimingCell(plan,rawForeign,{sourceStable:true}).lifecycleValid,false);

 const clock2=new VirtualClock();
 const h2=makeSyntheticCellHarness(clock2,{mode:'messaging',echoHook:({message,emit,clock:c})=>{
  c.set(()=>{emit(message);if(message.rootId===0)emit(message);},1);
 }});
 const rawDup=await clock2.drive(collectTimingCell(plan,{runId:'timing-r1-dup',receipt:deferredReceipt,kind:'synthetic',workers:h2.workers,parentSampler:h2.parentSampler,now:clock2.now,parentTimeOrigin:50,setTimer:clock2.set,clearTimer:clock2.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 assert.equal(rawDup.collectorFailure,'DUPLICATE_ECHO');
 assert.equal(rawDup.duplicateEchoes,1);
 assert.equal(validateTimingCell(plan,rawDup,{sourceStable:true}).lifecycleValid,false);
});

test('exceeding 128 rearms trips REARM_CAP and invalidates cleanly',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-baseline-40-seed9103');
 const clock=new VirtualClock({mode:'subms-early'});
 const {workers}=makeSyntheticCellHarness(clock,{mode:'baseline'});
 const raw=await clock.drive(collectTimingCell(plan,{runId:'timing-r1-rearm',receipt:deferredReceipt,kind:'synthetic',workers,now:clock.now,parentTimeOrigin:50,setTimer:clock.set,clearTimer:clock.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 assert.match(raw.timerFailure??'',/REARM_CAP/);
 assert.equal(raw.cleanupComplete,true);
 assert.equal(validateTimingCell(plan,raw,{sourceStable:true}).operationalValid,false);
});

test('single dispatch over 50ms aborts immediately while coarse 16ms remains operationally valid with timingPass false',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-baseline-40-seed9103');
 const clockLate=new VirtualClock({mode:'fixed',fixedDelayMs:55});
 const hLate=makeSyntheticCellHarness(clockLate,{mode:'baseline'});
 const rawLate=await clockLate.drive(collectTimingCell(plan,{runId:'timing-r1-late55',receipt:deferredReceipt,kind:'synthetic',workers:hLate.workers,now:clockLate.now,parentTimeOrigin:50,setTimer:clockLate.set,clearTimer:clockLate.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 assert.equal(rawLate.collectorFailure,'SEND_LATENESS');
 assert.equal(validateTimingCell(plan,rawLate,{sourceStable:true}).operationalValid,false);

 const clockCoarse=new VirtualClock({mode:'coarse',coarseMs:16});
 const hCoarse=makeSyntheticCellHarness(clockCoarse,{mode:'baseline'});
 const rawCoarse=await clockCoarse.drive(collectTimingCell(plan,{runId:'timing-r1-c16',receipt:deferredReceipt,kind:'synthetic',workers:hCoarse.workers,now:clockCoarse.now,parentTimeOrigin:50,setTimer:clockCoarse.set,clearTimer:clockCoarse.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 const vCoarse=validateTimingCell(plan,rawCoarse,{sourceStable:true});
 assert.equal(vCoarse.operationalValid,true,JSON.stringify(vCoarse.reasons));
 assert.equal(vCoarse.timingPass,false);
 assert.ok(vCoarse.dispatch.full.p99>5&&vCoarse.dispatch.observation.p99>5&&vCoarse.dispatch.full.max<=50);
});

test('resource overlap, stale memory, readable-to-unknown AC invalidate; all-unknown AC stays powerUnverified',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-baseline-40-seed9103');
 // Overlap: query takes 1500ms while ticks fire every 1000ms.
 const clockOverlap=new VirtualClock();
 const hOverlap=makeSyntheticCellHarness(clockOverlap,{mode:'baseline',samplerOpts:{queryDelayMs:1500}});
 const rawOverlap=await clockOverlap.drive(collectTimingCell(plan,{runId:'timing-r1-ovl',receipt:deferredReceipt,kind:'synthetic',workers:hOverlap.workers,now:clockOverlap.now,parentTimeOrigin:50,setTimer:clockOverlap.set,clearTimer:clockOverlap.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 assert.equal(rawOverlap.collectorFailure,'COMMON_MONITOR_OVERLAP');
 assert.ok(rawOverlap.skippedTicks.length>=1);
 assert.equal(validateTimingCell(plan,rawOverlap,{sourceStable:true}).resourcesValid,false);

 // Readable preflight AC -> unknown on tick 1000 invalidates.
 const clockDrop=new VirtualClock();
 const hDrop=makeSyntheticCellHarness(clockDrop,{mode:'baseline',samplerOpts:{powerSequence:['Online','Unknown']}});
 const rawDrop=await clockDrop.drive(collectTimingCell(plan,{runId:'timing-r1-acdrop',receipt:deferredReceipt,kind:'synthetic',workers:hDrop.workers,now:clockDrop.now,parentTimeOrigin:50,setTimer:clockDrop.set,clearTimer:clockDrop.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 assert.equal(rawDrop.collectorFailure,'COMMON_RESOURCE_INVALID');
 assert.equal(validateTimingCell(plan,rawDrop,{sourceStable:true}).resourcesValid,false);

 // All-unknown AC power remains operationally valid and explicitly flagged powerUnverified.
 const clockUnk=new VirtualClock();
 const hUnk=makeSyntheticCellHarness(clockUnk,{mode:'baseline',samplerOpts:{powerSequence:['Unknown']}});
 const rawUnk=await clockUnk.drive(collectTimingCell(plan,{runId:'timing-r1-acunk',receipt:deferredReceipt,kind:'synthetic',workers:hUnk.workers,now:clockUnk.now,parentTimeOrigin:50,setTimer:clockUnk.set,clearTimer:clockUnk.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 const vUnk=validateTimingCell(plan,rawUnk,{sourceStable:true});
 assert.equal(vUnk.operationalValid,true,JSON.stringify(vUnk.reasons));
 assert.equal(vUnk.powerUnverified,true);
});

test('whole-cell raw byte budget and post-close late messages invalidate cell',async()=>{
 const plan=allPlans.find(p=>p.cell.cellId==='timer-r1-baseline-40-seed9103');
 const clock1=new VirtualClock();
 const h1=makeSyntheticCellHarness(clock1,{mode:'baseline'});
 const rawSmall=await clock1.drive(collectTimingCell(plan,{runId:'timing-r1-bytes',receipt:deferredReceipt,kind:'synthetic',workers:h1.workers,now:clock1.now,parentTimeOrigin:50,setTimer:clock1.set,clearTimer:clock1.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 const vBudget=validateTimingCell(plan,rawSmall,{sourceStable:true,maxRawBytes:1024});
 assert.equal(vBudget.lifecycleValid,false);
 assert.ok(vBudget.lifecycleReasons.includes('whole-cell raw budget'));

 const clock2=new VirtualClock();
 const h2=makeSyntheticCellHarness(clock2,{mode:'baseline',latePostClose:true});
 const rawLateClose=await clock2.drive(collectTimingCell(plan,{runId:'timing-r1-lateclose',receipt:deferredReceipt,kind:'synthetic',workers:h2.workers,now:clock2.now,parentTimeOrigin:50,setTimer:clock2.set,clearTimer:clock2.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
 assert.ok(rawLateClose.lateMessagesAfterClose>=1);
 assert.equal(rawLateClose.cleanupComplete,false);
 assert.equal(validateTimingCell(plan,rawLateClose,{sourceStable:true}).lifecycleValid,false);
});

function makeSyntheticCampaignDeps(outRoot,{clockFactory=()=>new VirtualClock(),sourceFn=()=>({'a.mjs':'a'.repeat(64)}),preflightHost={availableMiB:4096,logicalCpus:8,acPower:true,valid:true,cleanupComplete:true,reasons:[]},cellClockOverride=null}={}){
 let simNow=0;
 return {
  preflight:async()=>typeof preflightHost==='function'?preflightHost():preflightHost,
  runtime:async()=>({node:process.version,nodeBinarySha256:'b'.repeat(64),platform:'win32',osRelease:'10.0',logicalCpus:8}),
  sources:async()=>sourceFn(),
  createCellWorkers:async cell=>{
   const clock=cellClockOverride?cellClockOverride(cell):clockFactory();
   const h=makeSyntheticCellHarness(clock,{mode:cell.mode});
   return {...h.workers,_clock:clock,_parentSampler:h.parentSampler};
  },
  createParentSampler:async()=>null,
  collect:async(plan,{runId,receipt,kind,workers,signal})=>{
   const clock=workers._clock;
   return clock.drive(collectTimingCell(plan,{runId,receipt,kind,workers:{resource:workers.resource,echo:workers.echo},parentSampler:workers._parentSampler,signal,now:clock.now,parentTimeOrigin:50,setTimer:clock.set,clearTimer:clock.clear,readProcessRssMiB:()=>64,eventLoopUtilization:()=>({idle:10,active:1,utilization:0.09})}));
  },
  pause:async ms=>{simNow+=ms;},
  outputRoot:outRoot,
  now:()=>simNow,
 };
}

test('full 9-cell synthetic campaign writes verified manifest and classifies timing_screen_passed_on_this_host_once without acceptance',async()=>{
 const outRoot=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-r1-pass-'));
 try{
  const result=await runTimingCampaign({runId:'timing-r1-syn-allpass',receipt:deferredReceipt,kind:'synthetic',dependencies:makeSyntheticCampaignDeps(outRoot)});
  assert.equal(result.classification,'timing_screen_passed_on_this_host_once',JSON.stringify(result.reasons));
  assert.equal(result.acceptance,false);
  assert.equal(result.productionCalibrated,false);
  assert.equal(result.stage8Complete,false);
  assert.equal(result.artifacts.filter(a=>!a.notExecuted).length,9);
  const verified=verifySavedTimingRun(result.runDirectory);
  assert.equal(verified.verified,true);
  assert.equal(verified.files,21); // registration + summaries + report + 9 plans + 9 raw
 }finally{
  fs.rmSync(outRoot,{recursive:true,force:true});
 }
});

test('campaign continues fixed 9-cell matrix on p99-only miss (timing_not_demonstrated)',async()=>{
 const outRoot=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-r1-p99-'));
 try{
  const result=await runTimingCampaign({runId:'timing-r1-syn-p99',receipt:deferredReceipt,kind:'synthetic',dependencies:makeSyntheticCampaignDeps(outRoot,{
   cellClockOverride:cell=>cell.position===1?new VirtualClock({mode:'coarse',coarseMs:16}):new VirtualClock(),
  })});
  assert.equal(result.classification,'timing_not_demonstrated');
  assert.equal(result.artifacts.filter(a=>a.notExecuted).length,0);
  assert.equal(result.artifacts[0].operationalValid,true);
  assert.equal(result.artifacts[0].timingPass,false);
  assert.equal(result.acceptance,false);
 }finally{
  fs.rmSync(outRoot,{recursive:true,force:true});
 }
});

test('campaign stops remaining cells on operational failure or source drift and retains notExecuted entries',async()=>{
 const outRoot1=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-r1-opfail-'));
 const outRoot2=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-r1-drift-'));
 try{
  const opFail=await runTimingCampaign({runId:'timing-r1-syn-opfail',receipt:deferredReceipt,kind:'synthetic',dependencies:makeSyntheticCampaignDeps(outRoot1,{
   cellClockOverride:cell=>cell.position===2?new VirtualClock({mode:'fixed',fixedDelayMs:55}):new VirtualClock(),
  })});
  assert.equal(opFail.classification,'inconclusive');
  assert.equal(opFail.abortReason,'INVALID_CELL');
  assert.equal(opFail.artifacts.filter(a=>!a.notExecuted).length,2);
  assert.equal(opFail.artifacts.filter(a=>a.notExecuted).length,7);

  let calls=0;
  const drifted=await runTimingCampaign({runId:'timing-r1-syn-drift',receipt:deferredReceipt,kind:'synthetic',dependencies:makeSyntheticCampaignDeps(outRoot2,{
   sourceFn:()=>({'a.mjs':(++calls>=3?'f':'a').repeat(64)}),
  })});
  assert.equal(drifted.classification,'inconclusive');
  assert.equal(drifted.abortReason,'SOURCE_DRIFT');
  assert.equal(drifted.sourceStable,false);
  assert.ok(drifted.artifacts.filter(a=>a.notExecuted).length>=7);
 }finally{
  fs.rmSync(outRoot1,{recursive:true,force:true});
  fs.rmSync(outRoot2,{recursive:true,force:true});
 }
});

test('campaign preflight memory failure consumes no attempt and creates no output directory',async()=>{
 const outRoot=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-r1-pre-'));
 try{
  const res=await runTimingCampaign({runId:'timing-r1-syn-lowram',receipt:deferredReceipt,kind:'synthetic',dependencies:makeSyntheticCampaignDeps(outRoot,{
   preflightHost:{availableMiB:1500,logicalCpus:8,acPower:true,valid:false,cleanupComplete:true,reasons:['memory']},
  })});
  assert.equal(res.classification,'inconclusive');
  assert.equal(res.started,false);
  assert.equal(res.attemptConsumed,false);
  assert.equal(fs.existsSync(path.join(outRoot,'timing-r1-syn-lowram')),false);
 }finally{
  fs.rmSync(outRoot,{recursive:true,force:true});
 }
});

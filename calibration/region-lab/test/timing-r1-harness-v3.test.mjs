import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {MessageChannel} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {makePlans,packet} from '../lib/timing-r1-core.mjs';
import {powerQuerySpec} from '../lib/timing-r1-host-sampler.mjs';

const nativeMod=await import(process.env.TIMING_V3_NATIVE_MODULE||new URL('../lib/timing-r1-native-v3.mjs',import.meta.url).href);
const workersMod=await import(process.env.TIMING_V3_WORKERS_MODULE||new URL('../lib/timing-r1-workers-v3.mjs',import.meta.url).href);
const collectorMod=await import(process.env.TIMING_V3_COLLECTOR_MODULE||new URL('../lib/timing-r1-collector-v3.mjs',import.meta.url).href);
const campaignMod=await import(process.env.TIMING_V3_CAMPAIGN_MODULE||new URL('../lib/timing-r1-campaign-v3.mjs',import.meta.url).href);

const {
 createOwnedChildScopeV3,
 defaultWin32ContainmentBackendV3,
 GuardedHostSamplerV3,
 ParentContainmentCoordinatorV3,
 scrubEnv,
 TIMING_SOURCE_ALLOWLIST_V3,
 timingSourcesV3,
 WorkerContainmentBridgeV3,
}=nativeMod;
const {
 createEchoWorkerHandlerV3,
 createResourceWorkerHandlerV3,
 fixedEchoPayload,
 NodeWorkerEndpointV3,
 SyntheticWorkerEndpointV3,
}=workersMod;
const {
 collectTimingCellV3,
 countRawRecordsV3,
 validateTimingCellV3,
}=collectorMod;
const {
 LEDGER_FILENAME,
 physicalPreflightV3,
 readAuthoritativeRunState,
 runTimingCampaignV3,
 verifySavedTimingRunV3,
}=campaignMod;

const here=path.dirname(fileURLToPath(import.meta.url));
const repoRoot=path.resolve(here,'../../..');
const deferredReceipt=JSON.parse(fs.readFileSync(path.join(repoRoot,'calibration/region-lab/approval.timing-feasibility-r1.json'),'utf8'));
const physicalAuthReceipt={...deferredReceipt,measurementExecution:'explicitly_authorized',attemptsAuthorized:1,attemptConsumed:false};

class VirtualClock {
 constructor({start=1000,mode='exact'}={}){
  this.t=start;
  this.mode=mode;
  this.nextId=1;
  this.queue=new Map();
 }
 now=()=>this.t;
 setTimer=(fn,ms)=>{
  const id=this.nextId++;
  const req=Math.max(0,Number(ms)||0);
  let fireAt;
  if(this.mode==='exact'){
   fireAt=this.t+req;
  }else if(this.mode==='coarse-16ms'){
   fireAt=Math.ceil((this.t+Math.max(1,req))/16)*16;
  }else if(this.mode==='early-once'){
   fireAt=req>=2?this.t+req-0.4:this.t+req+0.2;
  }else if(this.mode==='subms-early'){
   fireAt=req<=1?this.t+0.005:this.t+Math.max(0.05,req-0.9);
  }else{
   fireAt=this.t+req;
  }
  this.queue.set(id,{id,fireAt,fn});
  return id;
 };
 clearTimer=id=>{this.queue.delete(id);};
 async flush(){
  for(let i=0;i<6;i++)await new Promise(resolve=>setImmediate(resolve));
 }
 async drive(promise,maxSteps=600000){
  let settled=false,result,err,failed=false;
  promise.then(v=>{settled=true;result=v;},e=>{settled=true;err=e;failed=true;});
  for(let step=0;step<maxSteps&&!settled;step++){
   await this.flush();
   if(settled)break;
   if(!this.queue.size)break;
   let best=null;
   for(const item of this.queue.values()){
    if(!best||item.fireAt<best.fireAt||(item.fireAt===best.fireAt&&item.id<best.id))best=item;
   }
   this.queue.delete(best.id);
   if(best.fireAt>this.t)this.t=best.fireAt;
   best.fn();
  }
  await this.flush();
  assert.equal(settled,true,'virtual clock did not settle promise; pending timers='+this.queue.size);
  if(failed)throw err;
  return result;
 }
}

function makeFakeChild(pid=54321){
 const child=new EventEmitter();
 child.pid=pid;
 child.stdout=new EventEmitter();
 child.stderr=new EventEmitter();
 child.alive=true;
 child.kill=()=>{child.alive=false;child.emit('close',null,'SIGTERM');return true;};
 return child;
}

/**
 * Synthetic model of an atomic pre-execution Win32 Job-Object backend
 * (CREATE_SUSPENDED -> AssignProcessToJobObject -> pre-resume parent registration -> ResumeThread;
 * atomic rollback on any failure so liveProcesses stays 0).
 */
function makePreExecutionBackend(clock,{
 queryDelayMs=1,
 powerOutput='Online\r\n',
 hangQuery=false,
 hangVerify=false,
 verifyDelayMs=0,
 failAssign=false,
 descendantsAliveInitially=false,
}={}){
 let seq=0;
 const containers=new Map();
 const events=[];
 return {
  treeBounded:true,
  preExecutionBound:true,
  survivesWorkerTermination:true,
  kind:'synthetic-pre-execution-job-backend',
  events,
  containers,
  liveCount(){
   let n=0;
   for(const c of containers.values())if(c.rootAlive||c.descendantsAlive)n++;
   return n;
  },
  async launchContained(_spec,onChunk,{scopeId,onPreResume,onRollback}={}){
   const id=++seq;
   const pid=70000+id;
   const containerId=`job-${id}`;
   const identityToken=`jobtok-${scopeId}-${pid}`;
   // Step 1: suspended process + job created (NOT resumed yet).
   const state={
    scopeId,
    containerId,
    pid,
    identityToken,
    resumed:false,
    rootAlive:true,
    descendantsAlive:descendantsAliveInitially,
    rolledBack:false,
    resolveCompletion:null,
   };
   const completion=new Promise(resolve=>{state.resolveCompletion=resolve;});
   containers.set(containerId,state);
   events.push({op:'create-suspended',containerId,pid});

   const rollback=reason=>{
    state.rootAlive=false;
    state.descendantsAlive=false;
    state.rolledBack=true;
    containers.delete(containerId);
    events.push({op:'rollback',containerId,pid,reason});
    onRollback?.({scopeId,containerId,pid,rolledBack:true,reason});
   };

   try{
    if(failAssign)throw new Error('ASSIGN_TO_JOB_FAILED');
    if(typeof onPreResume==='function'){
     await onPreResume({scopeId,containerId,pid,identityToken});
    }
   }catch(error){
    rollback(error?.message??'PRE_RESUME_FAILED');
    throw error;
   }

   // Step 2: resume ONLY after job assign + parent registration succeeded.
   state.resumed=true;
   events.push({op:'resume',containerId,pid});
   if(!hangQuery&&clock){
    clock.setTimer(()=>{
     if(state.rootAlive){
      onChunk('stdout',Buffer.from(powerOutput));
      state.rootAlive=false;
      state.resolveCompletion({exitCode:0,signal:null});
     }
    },queryDelayMs);
   }
   return {
    pid,
    containerId,
    identityToken,
    preExecutionBound:true,
    survivesWorkerTermination:true,
    completion,
   };
  },
  async terminateContainer(entry){
   events.push({op:'terminateContainer',containerId:entry.containerId,pid:entry.pid});
   const state=containers.get(entry.containerId);
   if(state){
    state.rootAlive=false;
    state.descendantsAlive=false;
    state.resolveCompletion?.({exitCode:null,signal:'SIGTERM'});
   }
  },
  async verifyContainerExited(entry){
   events.push({op:'verifyContainerExited',containerId:entry.containerId,pid:entry.pid});
   if(hangVerify)return new Promise(()=>{});
   if(verifyDelayMs>0&&clock){
    await new Promise(resolve=>clock.setTimer(resolve,verifyDelayMs));
   }
   const state=containers.get(entry.containerId);
   const remaining=[];
   if(state?.rootAlive)remaining.push(state.pid);
   if(state?.descendantsAlive)remaining.push(state.pid+1000);
   const exited=remaining.length===0;
   if(exited)containers.delete(entry.containerId);
   return {
    exited,
    verified:true,
    descendantsChecked:true,
    rootExited:!state?.rootAlive,
    remainingPids:remaining,
    reason:exited?null:'OWNED_TREE_REMAINS',
   };
  },
 };
}

function makeSyntheticSamplerV3(clock,{
 role='common',
 generation='res-1',
 timeOrigin=1000,
 availableMiB=4096,
 logicalCpus=8,
 backend=null,
 coordinator=null,
 samplerNow=null,
}={}){
 let seq=0;
 const activeBackend=backend??makePreExecutionBackend(clock);
 const nowFn=samplerNow??clock.now;
 const deps={
  synthetic:true,
  readMemory:()=>({availableMiB,logicalCpus}),
  startOwnedQuery:(spec,onChunk)=>createOwnedChildScopeV3(spec,onChunk,{
   kind:'synthetic',
   receipt:deferredReceipt,
   synthetic:true,
   scopeId:`${generation}-s${++seq}`,
   systemRoot:'C:/Windows',
   platform:'win32',
   env:{SystemRoot:'C:/Windows',TEMP:'C:/Temp',TMP:'C:/Temp'},
   containment:activeBackend,
   coordinator,
   role,
   generation,
   now:nowFn,
   timeOrigin,
  }),
 };
 return new GuardedHostSamplerV3({
  kind:'synthetic',
  receipt:deferredReceipt,
  dependencies:deps,
  coordinator,
  platform:'win32',
  systemRoot:'C:/Windows',
  now:nowFn,
  timeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  role,
  generation,
 });
}

function makeSyntheticCellHarnessV3(plan,clock,{
 parentTimeOrigin=1000,
 resourceWorkerTimeOrigin=1000,
 echoWorkerTimeOrigin=1000,
 resourceClockShift=0,
 echoDelayMs=0.5,
 echoReadyDelayMs=0,
 resourceQueryDelayMs=1,
 parentQueryDelayMs=1,
 powerOutput='Online\r\n',
 resourceAvailableMiB=4096,
 onEchoSend=null,
 hangResourceClose=false,
 hangEchoClose=false,
 hangParentClose=false,
 hangResourceTerminate=false,
 hangEchoTerminate=false,
 resourceCloseDelayMs=0,
 resourceTerminateDelayMs=0,
 resourceVerifyDelayMs=0,
 hangResourceQuery=false,
 hangResourceVerify=false,
 resourceDeliveryDelayMs=0,
 closeDeliveryDelayMs=0,
}={}){
 const backend=makePreExecutionBackend(clock,{
  queryDelayMs:resourceQueryDelayMs,
  powerOutput,
  hangQuery:hangResourceQuery,
  hangVerify:hangResourceVerify,
  verifyDelayMs:resourceVerifyDelayMs,
 });
 const coordinator=new ParentContainmentCoordinatorV3({
  backend,
  receipt:deferredReceipt,
  kind:'synthetic',
  now:clock.now,
  timeOrigin:parentTimeOrigin,
 });
 const workerNow=()=>clock.now()+resourceClockShift;
 const resSampler=makeSyntheticSamplerV3(clock,{
  role:'common',
  generation:`resource-${plan.cell.position}`,
  timeOrigin:resourceWorkerTimeOrigin,
  availableMiB:resourceAvailableMiB,
  backend,
  coordinator,
  samplerNow:workerNow,
 });

 let resEndpoint,echoEndpoint;
 const rawResHandler=createResourceWorkerHandlerV3({
  generation:`resource-${plan.cell.position}`,
  sampler:resSampler,
  now:workerNow,
  timeOrigin:resourceWorkerTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  memoryUsage:()=>({heapUsed:16*1048576,rss:64*1048576}),
  send:msg=>{
   if(resourceDeliveryDelayMs>0&&msg.type==='resource-sample'){
    clock.setTimer(()=>resEndpoint.emit(msg),resourceDeliveryDelayMs);
   }else{
    resEndpoint.emit(msg);
   }
  },
 });
 const resHandler=async msg=>{
  if(msg?.type==='close'&&hangResourceClose)return;
  if(msg?.type==='close'&&resourceCloseDelayMs>0){
   await new Promise(resolve=>clock.setTimer(resolve,resourceCloseDelayMs));
  }
  return rawResHandler(msg);
 };

 const rawEchoHandler=createEchoWorkerHandlerV3({
  generation:`echo-${plan.cell.position}`,
  now:clock.now,
  timeOrigin:echoWorkerTimeOrigin,
  send:msg=>{
   if(msg.type==='ready'&&echoReadyDelayMs>0){
    clock.setTimer(()=>echoEndpoint.emit(msg),echoReadyDelayMs);
   }else if(msg.type==='echo-reply'&&echoDelayMs>0){
    clock.setTimer(()=>echoEndpoint.emit(msg),echoDelayMs);
   }else{
    echoEndpoint.emit(msg);
   }
  },
 });
 const echoHandler=msg=>{
  if(msg?.type==='close'&&hangEchoClose)return;
  return rawEchoHandler(msg);
 };

 resEndpoint=new SyntheticWorkerEndpointV3({
  role:'resource',
  generation:`resource-${plan.cell.position}`,
  handler:resHandler,
  now:clock.now,
  parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  closeDeliveryDelayMs,
  onTerminate:hangResourceTerminate
   ?()=>new Promise(()=>{})
   :(resourceTerminateDelayMs>0?()=>new Promise(resolve=>clock.setTimer(resolve,resourceTerminateDelayMs)):null),
 });
 echoEndpoint=new SyntheticWorkerEndpointV3({
  role:'echo',
  generation:`echo-${plan.cell.position}`,
  handler:echoHandler,
  now:clock.now,
  parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  onRawSend:onEchoSend?(msg=>onEchoSend(msg,echoEndpoint,rawEchoHandler)):null,
  onTerminate:hangEchoTerminate?()=>new Promise(()=>{}):null,
 });

 let parentSampler=null;
 if(plan.cell.mode!=='baseline'){
  const parentBackend=makePreExecutionBackend(clock,{queryDelayMs:parentQueryDelayMs,powerOutput});
  parentSampler=makeSyntheticSamplerV3(clock,{
   role:'parent',
   generation:`parent-${plan.cell.position}`,
   timeOrigin:parentTimeOrigin,
   availableMiB:4096,
   backend:parentBackend,
   coordinator,
  });
  if(hangParentClose){
   parentSampler.close=()=>new Promise(()=>{});
  }
 }
 return {
  backend,
  workers:{resource:resEndpoint,echo:echoEndpoint},
  parentSampler,
  containmentCoordinator:coordinator,
  parentTimeOrigin,
 };
}

test('1. V3 physical guards, resource-worker bridge wiring (no containment:null), and fail-closed default backend',async()=>{
 // Resource worker V3 does NOT hardcode containment:null — it connects WorkerContainmentBridgeV3 over containmentPort.
 const rwSrc=fs.readFileSync(path.join(repoRoot,'calibration/region-lab/lib/timing-r1-resource-worker-v3.mjs'),'utf8');
 assert.equal(rwSrc.includes('containment:null'),false);
 assert.ok(rwSrc.includes('WorkerContainmentBridgeV3'));
 assert.ok(rwSrc.includes('containmentPort'));

 // Default Win32 backend honestly fails closed rather than fabricating verification.
 const def=defaultWin32ContainmentBackendV3();
 assert.equal(def.available,false);
 assert.equal(def.treeBounded,false);
 assert.equal(def.preExecutionBound,false);

 let spawned=false,readMemCalled=false;
 await assert.rejects(()=>createOwnedChildScopeV3(powerQuerySpec(),()=>{},{scopeId:'no-receipt',spawnFn:()=>{spawned=true;}}),/TIMING_R1_ENGINEERING_APPROVAL/);
 await assert.rejects(()=>createOwnedChildScopeV3(powerQuerySpec(),()=>{},{kind:'physical',receipt:deferredReceipt,scopeId:'deferred',spawnFn:()=>{spawned=true;}}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);
 await assert.rejects(()=>createOwnedChildScopeV3(powerQuerySpec(),()=>{},{kind:'physical',receipt:physicalAuthReceipt,scopeId:'def-fail',spawnFn:()=>{spawned=true;}}),/TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE/);
 assert.equal(spawned,false);

 assert.throws(()=>new GuardedHostSamplerV3({kind:'physical',receipt:deferredReceipt,nativeHooks:{readMemory:()=>{readMemCalled=true;return {availableMiB:4096,logicalCpus:8};}}}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);
 assert.throws(()=>new GuardedHostSamplerV3({kind:'physical',receipt:physicalAuthReceipt,nativeHooks:{readMemory:()=>{readMemCalled=true;return {availableMiB:4096,logicalCpus:8};}}}),/TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE/);
 await assert.rejects(()=>physicalPreflightV3(physicalAuthReceipt),/TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE/);
 assert.equal(readMemCalled,false);

 assert.throws(()=>new NodeWorkerEndpointV3({role:'echo',generation:'e1',receipt:deferredReceipt,workerScriptUrl:new URL('../lib/timing-r1-echo-worker-v3.mjs',import.meta.url)}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);
 await assert.rejects(()=>collectTimingCellV3(makePlans()[0],{runId:'timing-r1-v3-ref',receipt:deferredReceipt,kind:'physical',workers:{resource:{},echo:{}}}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);
 await assert.rejects(()=>runTimingCampaignV3({runId:'timing-r1-v3-ref',receipt:deferredReceipt,kind:'physical'}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);

 const cliPath=path.join(repoRoot,'calibration/region-lab/timing-feasibility-v3.mjs');
 const pre=spawnSync(process.execPath,['--max-old-space-size=192',cliPath,'--preflight'],{cwd:repoRoot,encoding:'utf8',windowsHide:true});
 assert.equal(pre.status,2);
 const preOut=JSON.parse(pre.stdout);
 assert.equal(preOut.started,false);
 assert.equal(preOut.attemptConsumed,false);
 assert.match(preOut.error,/PHYSICAL_NOT_AUTHORIZED/);
});

test('2. Codex V2 counterexample rejection: delayed close RPC preserves exact immutable cutoff 5000 (not 5500)',async()=>{
 const calls=[],messages=[];
 const parentCleanupDeadline=5000,parentOrigin=50,deliveryAt=2500;
 const cleanupDeadlineEpochMs=parentOrigin+parentCleanupDeadline;
 const handler=createResourceWorkerHandlerV3({
  generation:'review-delayed-rpc-v3',
  sampler:{
   close:async options=>{
    calls.push(options);
    return {closed:true,cleanupComplete:true,timedOut:false,effectiveDeadline:options.deadlineAt,cleanupDeadlineEpochMs:options.cleanupDeadlineEpochMs};
   },
  },
  now:()=>deliveryAt,
  timeOrigin:50,
  setTimer:()=>{throw new Error('No timer expected');},
  clearTimer:()=>{},
  send:m=>messages.push(m),
 });
 await handler({
  type:'close',
  rpcId:1,
  cleanupDeadlineEpochMs,
  senderTimeOrigin:parentOrigin,
  senderDeadlineParent:parentCleanupDeadline,
 });
 assert.equal(calls.length,1);
 assert.equal(calls[0].deadlineAt,parentCleanupDeadline);
 assert.equal(calls[0].cleanupDeadlineEpochMs,cleanupDeadlineEpochMs);
 assert.ok(calls[0].deadlineAt<=parentCleanupDeadline,'worker deadline must NEVER exceed parent cutoff');
 assert.equal(messages.at(-1).type,'closed');
});

test('3. after-cutoff close RPC delivery rejects BEFORE calling sampler.close or any kill/verify action',async()=>{
 for(const deliveryAt of [5000,5200]){
  let closeCalled=false,expiredMarked=false;
  const messages=[];
  const handler=createResourceWorkerHandlerV3({
   generation:'after-cutoff-'+deliveryAt,
   sampler:{
    close:async()=>{closeCalled=true;return {closed:true,cleanupComplete:true};},
    markExpiredClose:()=>{expiredMarked=true;},
    getUnresolvedScopeIds:()=>['orphan-1'],
    getFaults:()=>[],
    unverifiedQueries:0,
   },
   now:()=>deliveryAt,
   timeOrigin:50,
   setTimer:()=>{throw new Error('No timer expected');},
   clearTimer:()=>{},
   send:m=>messages.push(m),
  });
  await handler({
   type:'close',
   rpcId:1,
   cleanupDeadlineEpochMs:5050,
   senderTimeOrigin:50,
   senderDeadlineParent:5000,
  });
  assert.equal(closeCalled,false,`sampler.close must NOT run at deliveryAt=${deliveryAt}`);
  assert.equal(expiredMarked,true);
  const reply=messages.at(-1);
  assert.equal(reply.type,'closed');
  assert.equal(reply.cleanup.expiredBeforeReceipt,true);
  assert.equal(reply.cleanup.timedOut,true);
  assert.equal(reply.cleanup.cleanupComplete,false);
  assert.deepEqual(reply.cleanup.unresolvedScopeIds,['orphan-1']);
 }
});

test('4. changed-origin close RPC translates absolute cutoff accurately and caps far-future corruption',async()=>{
 // Parent origin=1000, cutoff=5000 => epoch 6000. Worker origin=4000, workerNow=1500 (epoch 5500) => workerDeadlineAt=2000 (500ms remaining).
 const calls=[];
 const handlerOk=createResourceWorkerHandlerV3({
  generation:'changed-origin-ok',
  sampler:{close:async opts=>{calls.push(opts);return {closed:true,cleanupComplete:true};}},
  now:()=>1500,
  timeOrigin:4000,
  setTimer:()=>{},
  clearTimer:()=>{},
  send:()=>{},
 });
 await handlerOk({type:'close',rpcId:1,cleanupDeadlineEpochMs:6000,senderTimeOrigin:1000,senderDeadlineParent:5000});
 assert.equal(calls.length,1);
 assert.equal(calls[0].deadlineAt,2000);
 assert.equal(calls[0].cleanupDeadlineEpochMs,6000);

 // Same cutoff epoch 6000, worker origin=4000, workerNow=2100 (epoch 6100 > 6000) => expired BEFORE receipt!
 let expiredCloseCalled=false;
 const expMessages=[];
 const handlerExp=createResourceWorkerHandlerV3({
  generation:'changed-origin-expired',
  sampler:{close:async()=>{expiredCloseCalled=true;return {closed:true,cleanupComplete:true};}},
  now:()=>2100,
  timeOrigin:4000,
  setTimer:()=>{},
  clearTimer:()=>{},
  send:m=>expMessages.push(m),
 });
 await handlerExp({type:'close',rpcId:2,cleanupDeadlineEpochMs:6000,senderTimeOrigin:1000,senderDeadlineParent:5000});
 assert.equal(expiredCloseCalled,false);
 assert.equal(expMessages.at(-1).cleanup.expiredBeforeReceipt,true);

 // Corrupted far-future cutoff (60s ahead) is conservatively capped to workerNow + 5000.
 const capCalls=[];
 const handlerCap=createResourceWorkerHandlerV3({
  generation:'changed-origin-cap',
  sampler:{close:async opts=>{capCalls.push(opts);return {closed:true,cleanupComplete:true};}},
  now:()=>1000,
  timeOrigin:4000,
  setTimer:()=>{},
  clearTimer:()=>{},
  send:()=>{},
 });
 await handlerCap({type:'close',rpcId:3,cleanupDeadlineEpochMs:65000,senderTimeOrigin:1000,senderDeadlineParent:64000});
 assert.equal(capCalls[0].deadlineAt,6000);
});

test('5. end-to-end delayed close RPC delivery in collectTimingCellV3 enforces single immutable cutoff without overrun',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock,{closeDeliveryDelayMs:2000});
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-delayed-close',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(raw.cleanupComplete,true);
 assert.equal(raw.cleanup.cleanupDeadlineEpochMs,harness.parentTimeOrigin+raw.cleanup.deadlineParent);
 assert.equal(raw.cleanup.resource.reply.cleanup.cleanupDeadlineEpochMs,raw.cleanup.cleanupDeadlineEpochMs);
 assert.equal(raw.cleanup.resource.reply.cleanup.effectiveDeadline,raw.cleanup.deadlineParent);
 assert.ok(raw.cleanup.durationMs<=packet().limits.ownedCleanupMs);
});

test('6. atomic pre-execution containment rejects post-spawn-only providers and rolls back launch/assign failures with zero leak',async()=>{
 // Post-spawn-only backend (preExecutionBound:false) is rejected BEFORE spawn.
 const postSpawnOnly={
  treeBounded:true,
  preExecutionBound:false,
  survivesWorkerTermination:true,
  kind:'fake-post-spawn',
  launchContained:async()=>{throw new Error('should never run');},
  terminateContainer:async()=>{},
  verifyContainerExited:async()=>({exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]}),
 };
 await assert.rejects(()=>createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'reject-post-spawn',
  containment:postSpawnOnly,
 }),/TIMING_R1_PRE_EXECUTION_CONTAINMENT_REQUIRED/);

 // Failed Job assignment triggers atomic rollback and quarantine with 0 leaked live processes.
 const clock=new VirtualClock({start:1000});
 const failingBackend=makePreExecutionBackend(clock,{failAssign:true});
 const coordinator=new ParentContainmentCoordinatorV3({backend:failingBackend,receipt:deferredReceipt,kind:'synthetic',now:clock.now,timeOrigin:1000});
 await assert.rejects(()=>createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'rollback-assign',
  containment:failingBackend,
  coordinator,
  now:clock.now,
  timeOrigin:1000,
 }),/TIMING_R1_CONTAINED_LAUNCH_ROLLBACK/);
 assert.equal(failingBackend.liveCount(),0);
 assert.equal(coordinator.unresolvedCount(),0);
 assert.equal(coordinator.quarantined.length,1);
 assert.equal(coordinator.quarantined[0].rolledBack,true);
 assert.ok(failingBackend.events.some(e=>e.op==='rollback'));
});

test('7. real MessageChannel ParentContainmentCoordinatorV3 <-> WorkerContainmentBridgeV3 survives forced worker termination and obeys shared cutoff',async()=>{
 const clock=new VirtualClock({start:2000});
 const backend=makePreExecutionBackend(clock,{hangQuery:true,descendantsAliveInitially:true});
 const coordinator=new ParentContainmentCoordinatorV3({backend,receipt:deferredReceipt,kind:'synthetic',now:clock.now,timeOrigin:1000});
 const channel=new MessageChannel();
 coordinator.attachPort(channel.port1);
 const bridge=new WorkerContainmentBridgeV3({
  port:channel.port2,
  backend,
  receipt:deferredReceipt,
  kind:'synthetic',
  role:'common',
  generation:'resource-bridge-1',
  now:clock.now,
  timeOrigin:1000,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
 });

 try{
  // Launch through WorkerContainmentBridgeV3 -> registers with parent over real MessageChannel BEFORE resume!
  const scope=await createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
   kind:'synthetic',
   receipt:deferredReceipt,
   synthetic:true,
   scopeId:'bridged-child-1',
   containment:bridge,
   now:clock.now,
   timeOrigin:1000,
  });
  assert.equal(scope.preExecutionBound,true);
  assert.equal(scope.survivesWorkerTermination,true);
  assert.equal(coordinator.unresolvedCount(),1);
  assert.equal(backend.liveCount(),1);

  // Simulate violent forced worker.terminate(): worker bridge dies without calling scope.terminateOwnedTree().
  bridge.close();
  assert.equal(coordinator.unresolvedCount(),1);
  assert.equal(backend.liveCount(),1);

  // Parent coordinator terminates & verifies the orphaned container directly within the shared cutoff!
  const cutoffEpoch=1000+clock.now()+5000;
  const cleaned=await coordinator.terminateAndVerifyAll({
   cleanupDeadlineEpochMs:cutoffEpoch,
   parentTimeOrigin:1000,
   now:clock.now,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  assert.equal(cleaned.cleanupComplete,true);
  assert.equal(coordinator.unresolvedCount(),0);
  assert.equal(backend.liveCount(),0);

  // After cleanup started, a late worker launch over a fresh bridge is refused pre-resume and rolled back with 0 leak!
  const ch2=new MessageChannel();
  coordinator.attachPort(ch2.port1);
  const bridge2=new WorkerContainmentBridgeV3({port:ch2.port2,backend,receipt:deferredReceipt,kind:'synthetic',now:clock.now,timeOrigin:1000,setTimer:clock.setTimer,clearTimer:clock.clearTimer});
  await assert.rejects(()=>createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
   kind:'synthetic',
   receipt:deferredReceipt,
   synthetic:true,
   scopeId:'late-after-cleanup',
   containment:bridge2,
   now:clock.now,
   timeOrigin:1000,
  }),/TIMING_R1_CONTAINED_LAUNCH_ROLLBACK/);
  bridge2.close();
  assert.equal(backend.liveCount(),0);

  // Already-expired cutoff in terminateAndVerifyAll starts ZERO kill/verify actions.
  const backendExp=makePreExecutionBackend(clock,{hangQuery:true});
  const coordExp=new ParentContainmentCoordinatorV3({backend:backendExp,receipt:deferredReceipt,kind:'synthetic',now:clock.now,timeOrigin:1000});
  coordExp.registerContainer({scopeId:'exp-s1',containerId:'job-x',pid:77777,identityToken:'tok-x'});
  const expRes=await coordExp.terminateAndVerifyAll({
   cleanupDeadlineEpochMs:1000+clock.now(),
   parentTimeOrigin:1000,
   now:clock.now,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
  });
  assert.equal(expRes.cleanupComplete,false);
  assert.equal(expRes.timedOut,true);
  assert.equal(backendExp.events.length,0,'no kill/verify may start after expired cutoff');
 }finally{
  coordinator.closePorts();
 }
});

test('8. counterexample 1 rejection: default native proof path fails closed when root closes with live descendant',async()=>{
 const child=makeFakeChild(54321);
 let descendantsAlive=true;
 const scope=await createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'review-default-proof-v3',
  platform:'win32',
  env:{},
  spawnFn:()=>child,
  killTreeFn:async()=>{descendantsAlive=false;},
 });
 assert.equal(scope.treeBounded,false);
 child.alive=false;
 child.emit('close',0,null);
 await scope.completion;
 const proof=await scope.verifyExited();
 assert.equal(descendantsAlive,true);
 assert.equal(proof.exited,false);
 assert.equal(proof.verified,false);
 assert.equal(proof.descendantsChecked,false);
 assert.deepEqual(proof.remainingPids,[54321]);
 assert.equal(proof.reason,'DESCENDANT_PROOF_UNAVAILABLE');
});

test('9. counterexample 2 rejection: error event alone never infers root exit',async()=>{
 const errorChild=makeFakeChild(54322);
 const errorScope=await createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'review-error-proof-v3',
  platform:'win32',
  env:{},
  spawnFn:()=>errorChild,
  killTreeFn:async()=>{},
 });
 errorChild.emit('error',Object.assign(new Error('synthetic kill error'),{code:'EPERM'}));
 const done=await errorScope.completion;
 assert.equal(done.error,'EPERM');
 const errorProof=await errorScope.verifyExited();
 assert.equal(errorChild.alive,true);
 assert.equal(errorProof.exited,false);
 assert.equal(errorProof.rootClosed,false);
 assert.equal(errorProof.rootExited,false);
 assert.equal(errorProof.reason,'ERROR_NOT_EXIT');
});

test('10. terminateOwnedTree kills tree BEFORE root, still runs after root close, and scrubs env',async()=>{
 const scrubbed=scrubEnv({TEMP:'C:/Temp',TMP:'C:/Temp',SystemRoot:'C:/Windows',GROQ_API_KEY:'secret',PGPASSWORD:'secret'});
 assert.deepEqual(Object.keys(scrubbed).sort(),['SystemRoot','TEMP','TMP']);

 const order=[];
 const childA=makeFakeChild(60001);
 childA.kill=()=>{order.push('root-kill');childA.alive=false;childA.emit('close',null,'SIGTERM');return true;};
 const scopeA=await createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'order-check-v3',
  platform:'win32',
  env:{SystemRoot:'C:/Windows',GROQ_API_KEY:'secret'},
  spawnFn:(_exe,_args,opts)=>{
   assert.equal(opts.shell,false);
   assert.equal(opts.windowsHide,true);
   assert.equal('GROQ_API_KEY' in opts.env,false);
   return childA;
  },
  killTreeFn:async()=>{order.push('tree-kill');},
 });
 await scopeA.terminateOwnedTree();
 assert.deepEqual(order,['tree-kill','root-kill']);

 let treeKillRanAfterClose=false;
 const childB=makeFakeChild(60002);
 const scopeB=await createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'after-close-tree-kill-v3',
  platform:'win32',
  env:{},
  spawnFn:()=>childB,
  killTreeFn:async()=>{treeKillRanAfterClose=true;},
 });
 childB.alive=false;
 childB.emit('close',0,null);
 await scopeB.completion;
 await scopeB.terminateOwnedTree();
 assert.equal(treeKillRanAfterClose,true);
});

test('11. worker-owned common monitoring runs across baseline/monitoring/messaging with zero parent sample RPCs',async()=>{
 const plans=makePlans();
 const baselinePlan=plans.find(p=>p.cell.mode==='baseline'&&p.cell.rps===40);
 const monitoringPlan=plans.find(p=>p.cell.mode==='monitoring'&&p.cell.rps===40);
 const messagingPlan=plans.find(p=>p.cell.mode==='messaging'&&p.cell.rps===40);

 for(const plan of [baselinePlan,monitoringPlan,messagingPlan]){
  const clock=new VirtualClock({start:2000,mode:'exact'});
  const harness=makeSyntheticCellHarnessV3(plan,clock);
  const raw=await clock.drive(collectTimingCellV3(plan,{
   runId:'timing-r1-v3-worker-sched',
   receipt:deferredReceipt,
   kind:'synthetic',
   workers:harness.workers,
   parentSampler:harness.parentSampler,
   containmentCoordinator:harness.containmentCoordinator,
   now:clock.now,
   parentTimeOrigin:harness.parentTimeOrigin,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
   readProcessRssMiB:()=>64,
   eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
  }));
  const val=validateTimingCellV3(plan,raw,{sourceStable:true});
  assert.equal(val.operationalValid,true,`${plan.cell.mode}: ${JSON.stringify(val.reasons)}`);
  assert.equal(val.timingPass,true);
  assert.equal(raw.commonResources.length,15);
  assert.equal(harness.workers.resource.rpcCalls.filter(c=>c.type==='sample').length,0);
  assert.equal(harness.workers.resource.rpcCalls.filter(c=>c.type==='anchor').length,1);
 }

 const sent=[];
 const clock=new VirtualClock({start:1000});
 const sampler=makeSyntheticSamplerV3(clock);
 const handler=createResourceWorkerHandlerV3({generation:'res-legacy',sampler,now:clock.now,timeOrigin:1000,setTimer:clock.setTimer,clearTimer:clock.clearTimer,send:m=>sent.push(m)});
 await handler({type:'sample',rpcId:1,tickOffsetMs:1000});
 assert.equal(sent.at(-1).reason,'UNKNOWN_MESSAGE_TYPE');
});

test('12. counterexample 3 rejection: stale/delayed resource delivery with equal origins fails validation',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:5000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock,{parentTimeOrigin:50,resourceWorkerTimeOrigin:50});
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-stale-ce3',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:50,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const base=validateTimingCellV3(plan,raw,{sourceStable:true});
 assert.equal(base.operationalValid,true,JSON.stringify(base.reasons));

 const stale=structuredClone(raw);
 for(const s of stale.commonResources){
  s.sampleStartParentOrWorker-=3000;
  s.sampleEndParentOrWorker-=3000;
  s.memoryCapturedAt-=3000;
  if(s.workerSentAt!==null)s.workerSentAt-=3000;
 }
 const staleRes=validateTimingCellV3(plan,stale,{sourceStable:true});
 assert.equal(staleRes.resourcesValid,false);
 assert.ok(staleRes.resourceReasons.includes('common: stale memory at delivery'));
 assert.ok(staleRes.resourceReasons.includes('common: final capture freshness gap'));
});

test('13. cross-origin freshness, mismatched origin/generation, and queued delivery checks',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:10000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock,{parentTimeOrigin:1000,resourceWorkerTimeOrigin:6000,resourceClockShift:-5000});
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-cross-origin',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:1000,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(validateTimingCellV3(plan,raw,{sourceStable:true}).operationalValid,true);

 const badOrigin=structuredClone(raw);
 badOrigin.commonResources[2].sampleOrigin=1000;
 assert.equal(validateTimingCellV3(plan,badOrigin,{sourceStable:true}).resourcesValid,false);

 const badGen=structuredClone(raw);
 badGen.commonResources[2].generation='foreign-99';
 assert.equal(validateTimingCellV3(plan,badGen,{sourceStable:true}).resourcesValid,false);

 const clockQ=new VirtualClock({start:10000,mode:'exact'});
 const harnessQ=makeSyntheticCellHarnessV3(plan,clockQ,{resourceDeliveryDelayMs:2500});
 const rawQ=await clockQ.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-queued',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessQ.workers,
  containmentCoordinator:harnessQ.containmentCoordinator,
  now:clockQ.now,
  parentTimeOrigin:harnessQ.parentTimeOrigin,
  setTimer:clockQ.setTimer,
  clearTimer:clockQ.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawQ.collectorFailure,'COMMON_RESOURCE_STALE_DELIVERY');
});

test('14. pre-anchor stale capture rejected when echo readiness delays anchor',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:5000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock,{echoReadyDelayMs:2500});
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-preanchor-stale',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(raw.collectorFailure,'PREFLIGHT_STALE_AT_ANCHOR');
 assert.equal(validateTimingCellV3(plan,raw,{sourceStable:true}).resourcesValid,false);
});

test('15. counterexample 4 rejection & complete timer-chain lineage + whole-record budget validation',async()=>{
 const plan=makePlans().find(p=>p.cell.mode==='messaging'&&p.cell.rps===40);
 const clock=new VirtualClock({start:3000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock);
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-lineage',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  parentSampler:harness.parentSampler,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const base=validateTimingCellV3(plan,raw,{sourceStable:true});
 assert.equal(base.lifecycleValid,true,JSON.stringify(base.lifecycleReasons));
 assert.equal(base.recordCount,countRawRecordsV3(raw));
 assert.ok(base.recordCount>raw.roots.length*3);

 const ce4=structuredClone(raw);
 ce4.roots[0].arms=[{}];
 ce4.roots[0].callbacks=[{}];
 const ce4Res=validateTimingCellV3(plan,ce4,{sourceStable:true});
 assert.equal(ce4Res.lifecycleValid,false);
 assert.ok(ce4Res.lifecycleReasons.includes('foreign timer kind')||ce4Res.lifecycleReasons.includes('dispatch trace: invalid timer arm record'),JSON.stringify(ce4Res.lifecycleReasons));

 const noEnd=structuredClone(raw);
 noEnd.cellEndTrace=null;
 assert.equal(validateTimingCellV3(plan,noEnd,{sourceStable:true}).lifecycleValid,false);

 const noCancel=structuredClone(raw);
 noCancel.roots[0].cancels=[];
 assert.equal(validateTimingCellV3(plan,noCancel,{sourceStable:true}).lifecycleValid,false);

 const overBytes=validateTimingCellV3(plan,raw,{sourceStable:true,maxRawBytes:1024});
 assert.equal(overBytes.lifecycleValid,false);
 const overRecs=validateTimingCellV3(plan,raw,{sourceStable:true,maxRecords:raw.roots.length+10});
 assert.equal(overRecs.lifecycleValid,false);
});

test('16. shared 5s cleanup deadline bounds stalled parent close',async()=>{
 const plan=makePlans().find(p=>p.cell.mode==='monitoring'&&p.cell.rps===40);
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock,{hangParentClose:true});
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-hang-parent',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  parentSampler:harness.parentSampler,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(raw.cleanupComplete,false);
 assert.equal(raw.cleanup.deadlineExceeded,true);
 assert.ok(raw.cleanup.durationMs<=packet().limits.ownedCleanupMs);
});

test('17. shared 5s cleanup: hung resource worker forced terminate + coordinator cleans up orphaned container',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock,{hangResourceClose:true,hangResourceQuery:true});
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-worker-term',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(harness.containmentCoordinator.unresolvedCount(),0);
 assert.equal(harness.backend.liveCount(),0);
 assert.equal(raw.cleanup.containment.cleanupComplete,true);
 assert.ok(raw.cleanup.durationMs<=packet().limits.ownedCleanupMs);
 assert.equal(raw.cleanupComplete,false);
});

test('18. shared 5s cleanup: stalled echo close + stalled terminate bounded to 5000ms without faking exit',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock,{hangEchoClose:true,hangEchoTerminate:true});
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-hang-echo',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(raw.cleanupComplete,false);
 assert.equal(raw.cleanup.deadlineExceeded,true);
 assert.equal(raw.cleanup.echo.exited,false);
 assert.ok(raw.cleanup.durationMs<=packet().limits.ownedCleanupMs);
});

test('19. shared 5s cleanup: cumulative delays across close + terminate + descendant proof hit single 5000ms cap',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarnessV3(plan,clock,{
  resourceCloseDelayMs:2500,
  resourceTerminateDelayMs:1500,
  resourceVerifyDelayMs:2000,
 });
 // Register a live orphaned container in the shared backend/coordinator whose verify takes 2000ms.
 await createOwnedChildScopeV3(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'cum-delay-orphan',
  containment:harness.backend,
  coordinator:harness.containmentCoordinator,
  now:clock.now,
  timeOrigin:harness.parentTimeOrigin,
 });
 const raw=await clock.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-cum-delay',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentCoordinator:harness.containmentCoordinator,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(raw.cleanupComplete,false);
 assert.equal(raw.cleanup.deadlineExceeded,true);
 assert.ok(raw.cleanup.durationMs<=packet().limits.ownedCleanupMs);
 assert.ok(harness.containmentCoordinator.unresolvedCount()>=1);
});

test('20. early wakeup rearming passes lineage; 128-rearm cap faults; coarse 16ms fails 5ms p99',async()=>{
 const plan=makePlans()[0];
 const clockEarly=new VirtualClock({start:1000,mode:'early-once'});
 const harnessEarly=makeSyntheticCellHarnessV3(plan,clockEarly);
 const rawEarly=await clockEarly.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-early',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessEarly.workers,
  containmentCoordinator:harnessEarly.containmentCoordinator,
  now:clockEarly.now,
  parentTimeOrigin:harnessEarly.parentTimeOrigin,
  setTimer:clockEarly.setTimer,
  clearTimer:clockEarly.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.ok(rawEarly.roots.some(r=>r.rearmCounts.dispatch>=1));
 assert.equal(validateTimingCellV3(plan,rawEarly,{sourceStable:true}).timingPass,true);

 const clockCap=new VirtualClock({start:1000,mode:'subms-early'});
 const harnessCap=makeSyntheticCellHarnessV3(plan,clockCap);
 const rawCap=await clockCap.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-cap',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessCap.workers,
  containmentCoordinator:harnessCap.containmentCoordinator,
  now:clockCap.now,
  parentTimeOrigin:harnessCap.parentTimeOrigin,
  setTimer:clockCap.setTimer,
  clearTimer:clockCap.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawCap.timerFailure,'TIMING_R1_REARM_CAP');

 const clock16=new VirtualClock({start:1000,mode:'coarse-16ms'});
 const harness16=makeSyntheticCellHarnessV3(plan,clock16);
 const raw16=await clock16.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-coarse16',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness16.workers,
  containmentCoordinator:harness16.containmentCoordinator,
  now:clock16.now,
  parentTimeOrigin:harness16.parentTimeOrigin,
  setTimer:clock16.setTimer,
  clearTimer:clock16.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const val16=validateTimingCellV3(plan,raw16,{sourceStable:true});
 assert.equal(val16.operationalValid,true);
 assert.equal(val16.timingPass,false);
 assert.ok(val16.dispatch.observation.p99>5);
});

test('21. messaging duplicate echoes invalidate and immutable timeout survives late echo',async()=>{
 const plan=makePlans().find(p=>p.cell.mode==='messaging'&&p.cell.rps===40);
 const clockDup=new VirtualClock({start:1000,mode:'exact'});
 const harnessDup=makeSyntheticCellHarnessV3(plan,clockDup,{
  onEchoSend:(msg,ep)=>{
   const reply={type:'echo-reply',generation:ep.generation,rootId:msg.rootId,payload:fixedEchoPayload(msg.rootId),workerReceivedAt:clockDup.now(),workerSentAt:clockDup.now(),workerTimeOrigin:1000};
   ep.emit(reply);
   if(msg.rootId===0)ep.emit(reply);
  },
 });
 const rawDup=await clockDup.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-dup',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessDup.workers,
  parentSampler:harnessDup.parentSampler,
  containmentCoordinator:harnessDup.containmentCoordinator,
  now:clockDup.now,
  parentTimeOrigin:harnessDup.parentTimeOrigin,
  setTimer:clockDup.setTimer,
  clearTimer:clockDup.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawDup.collectorFailure,'DUPLICATE_ECHO');

 const clockLate=new VirtualClock({start:1000,mode:'exact'});
 const harnessLate=makeSyntheticCellHarnessV3(plan,clockLate,{
  onEchoSend:(msg,ep)=>{
   const delay=msg.rootId===0?1200:0.5;
   clockLate.setTimer(()=>{
    if(!ep.closed)ep.emit({type:'echo-reply',generation:ep.generation,rootId:msg.rootId,payload:fixedEchoPayload(msg.rootId),workerReceivedAt:clockLate.now(),workerSentAt:clockLate.now(),workerTimeOrigin:1000});
   },delay);
  },
 });
 const rawLate=await clockLate.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-late',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessLate.workers,
  parentSampler:harnessLate.parentSampler,
  containmentCoordinator:harnessLate.containmentCoordinator,
  now:clockLate.now,
  parentTimeOrigin:harnessLate.parentTimeOrigin,
  setTimer:clockLate.setTimer,
  clearTimer:clockLate.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawLate.roots[0].clientOutcome,'timeout');
 assert.ok(rawLate.lateEchoes>=1);
});

test('22. worker-owned overlap pushes skipped tick and unknown AC marks powerUnverified',async()=>{
 const plan=makePlans()[0];
 const clockOv=new VirtualClock({start:1000,mode:'exact'});
 const harnessOv=makeSyntheticCellHarnessV3(plan,clockOv,{resourceQueryDelayMs:1500});
 const rawOv=await clockOv.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-overlap',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessOv.workers,
  containmentCoordinator:harnessOv.containmentCoordinator,
  now:clockOv.now,
  parentTimeOrigin:harnessOv.parentTimeOrigin,
  setTimer:clockOv.setTimer,
  clearTimer:clockOv.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawOv.collectorFailure,'COMMON_MONITOR_OVERLAP');

 const clockUnk=new VirtualClock({start:1000,mode:'exact'});
 const harnessUnk=makeSyntheticCellHarnessV3(plan,clockUnk,{powerOutput:'Unknown\r\n'});
 const rawUnk=await clockUnk.drive(collectTimingCellV3(plan,{
  runId:'timing-r1-v3-unk-ac',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessUnk.workers,
  containmentCoordinator:harnessUnk.containmentCoordinator,
  now:clockUnk.now,
  parentTimeOrigin:harnessUnk.parentTimeOrigin,
  setTimer:clockUnk.setTimer,
  clearTimer:clockUnk.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const valUnk=validateTimingCellV3(plan,rawUnk,{sourceStable:true});
 assert.equal(valUnk.operationalValid,true);
 assert.equal(valUnk.powerUnverified,true);
});

test('23. campaign V3: 17-file allowlist, failPolicy, drift, verifySavedTimingRunV3 tamper rejection',async()=>{
 const hashes=timingSourcesV3(repoRoot);
 assert.equal(Object.keys(hashes).length,17);
 for(const rel of TIMING_SOURCE_ALLOWLIST_V3)assert.match(hashes[rel],/^[0-9a-f]{64}$/,rel);

 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-v3-'));
 try{
  const makeCellRunner=(modeFn)=>async(plan,{runId,receipt,kind,signal})=>{
   const clock=new VirtualClock({start:1000,mode:modeFn(plan)});
   const h=makeSyntheticCellHarnessV3(plan,clock);
   return clock.drive(collectTimingCellV3(plan,{
    runId,receipt,kind,workers:h.workers,parentSampler:h.parentSampler,containmentCoordinator:h.containmentCoordinator,signal,
    now:clock.now,parentTimeOrigin:h.parentTimeOrigin,setTimer:clock.setTimer,clearTimer:clock.clearTimer,
    readProcessRssMiB:()=>64,eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
   }));
  };
  const baseDeps=()=>({
   preflight:async()=>({availableMiB:4096,logicalCpus:8,acPower:true,valid:true,cleanupComplete:true,reasons:[]}),
   runtime:async()=>({node:process.version,nodeBinarySha256:'0'.repeat(64),platform:'win32',osRelease:'10.0',logicalCpus:8}),
   sources:async()=>({'a.mjs':'1'.repeat(64)}),
   createCellWorkers:async()=>({resource:{synthetic:true},echo:{synthetic:true}}),
   createParentSampler:async()=>({mode:'synthetic'}),
   pause:async()=>{},
   outputRoot:tmp,
   now:()=>100,
  });

  const passRes=await runTimingCampaignV3({runId:'timing-r1-v3-pass',receipt:deferredReceipt,kind:'synthetic',dependencies:{...baseDeps(),collect:makeCellRunner(()=>'exact')}});
  assert.equal(passRes.classification,'timing_screen_passed_on_this_host_once',JSON.stringify(passRes.reasons));
  assert.equal(verifySavedTimingRunV3(passRes.runDirectory).files,21);

  const timingMiss=await runTimingCampaignV3({runId:'timing-r1-v3-miss',receipt:deferredReceipt,kind:'synthetic',dependencies:{...baseDeps(),collect:makeCellRunner(p=>p.cell.position===1?'coarse-16ms':'exact')}});
  assert.equal(timingMiss.classification,'timing_not_demonstrated');
  assert.equal(timingMiss.artifacts.filter(a=>a.notExecuted).length,0);

  const opFail=await runTimingCampaignV3({runId:'timing-r1-v3-opfail',receipt:deferredReceipt,kind:'synthetic',dependencies:{...baseDeps(),collect:makeCellRunner(p=>p.cell.position===1?'subms-early':'exact')}});
  assert.equal(opFail.classification,'inconclusive');
  assert.equal(opFail.abortReason,'INVALID_CELL');
  assert.equal(opFail.artifacts.filter(a=>a.notExecuted).length,8);

  // Tampering a saved artifact fails verifySavedTimingRunV3.
  const reportPath=path.join(passRes.runDirectory,'report.json');
  fs.writeFileSync(reportPath,fs.readFileSync(reportPath,'utf8')+' ');
  assert.throws(()=>verifySavedTimingRunV3(passRes.runDirectory),/TIMING_R1_SAVED_HASH_OR_PATH/);
 }finally{
  fs.rmSync(tmp,{recursive:true,force:true});
 }
});

test('24. authoritative post-ledger exception state preserves partial evidence and reports started/attemptConsumed',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-v3-ledger-'));
 try{
  const runId='timing-r1-v3-post-ledger-err';
  let caught=null;
  try{
   await runTimingCampaignV3({
    runId,
    receipt:physicalAuthReceipt,
    kind:'physical',
    dependencies:{
     preflight:async()=>({availableMiB:4096,logicalCpus:8,acPower:true,valid:true,cleanupComplete:true,reasons:[]}),
     runtime:async()=>({node:process.version,nodeBinarySha256:'0'.repeat(64),platform:'win32',osRelease:'10.0',logicalCpus:8}),
     sources:async()=>({'a.mjs':'1'.repeat(64)}),
     createCellWorkers:async()=>({resource:{synthetic:true},echo:{synthetic:true}}),
     createParentSampler:async()=>({mode:'synthetic'}),
     collect:async()=>{throw new Error('SYNTHETIC_MID_RUN_ABORT');},
     pause:async()=>{},
     outputRoot:tmp,
     workspaceRoot:tmp,
     now:()=>100,
     writeArtifact:(file,value)=>{
      if(file.endsWith('report.json'))throw new Error('DISK_FULL_ON_REPORT');
      fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
     },
    },
   });
  }catch(error){
   caught=error;
  }
  assert.ok(caught);
  assert.ok(caught.authoritativeState,'expected authoritativeState on post-ledger error');
  assert.equal(caught.authoritativeState.started,true);
  assert.equal(caught.authoritativeState.attemptConsumed,true);
  assert.equal(caught.authoritativeState.partialEvidencePreserved,true);
  const disk=readAuthoritativeRunState({outputRoot:tmp,runId});
  assert.equal(disk.started,true);
  assert.equal(disk.attemptConsumed,true);
  assert.equal(fs.existsSync(path.join(tmp,LEDGER_FILENAME)),true);
 }finally{
  fs.rmSync(tmp,{recursive:true,force:true});
 }
});

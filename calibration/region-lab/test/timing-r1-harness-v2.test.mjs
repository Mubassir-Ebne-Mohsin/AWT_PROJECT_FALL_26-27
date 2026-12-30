import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {makePlans,packet} from '../lib/timing-r1-core.mjs';
import {powerQuerySpec} from '../lib/timing-r1-host-sampler.mjs';

const nativeMod=await import(process.env.TIMING_V2_NATIVE_MODULE||new URL('../lib/timing-r1-native-v2.mjs',import.meta.url).href);
const workersMod=await import(process.env.TIMING_V2_WORKERS_MODULE||new URL('../lib/timing-r1-workers-v2.mjs',import.meta.url).href);
const collectorMod=await import(process.env.TIMING_V2_COLLECTOR_MODULE||new URL('../lib/timing-r1-collector-v2.mjs',import.meta.url).href);
const campaignMod=await import(process.env.TIMING_V2_CAMPAIGN_MODULE||new URL('../lib/timing-r1-campaign-v2.mjs',import.meta.url).href);

const {
 createOwnedChildScopeV2,
 GuardedHostSamplerV2,
 OwnedContainmentRegistry,
 scrubEnv,
 TIMING_SOURCE_ALLOWLIST_V2,
 timingSourcesV2,
}=nativeMod;
const {
 createEchoWorkerHandlerV2,
 createResourceWorkerHandlerV2,
 fixedEchoPayload,
 NodeWorkerEndpointV2,
 SyntheticWorkerEndpointV2,
}=workersMod;
const {
 collectTimingCellV2,
 countRawRecordsV2,
 validateTimingCellV2,
}=collectorMod;
const {
 LEDGER_FILENAME,
 readAuthoritativeRunState,
 runTimingCampaignV2,
 verifySavedTimingRunV2,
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

function makeVerifiedContainment({descendantsAliveInitially=false,verifyDelayMs=0,clock=null,hangVerify=false}={}){
 let descendantsAlive=descendantsAliveInitially;
 const calls=[];
 return {
  calls,
  setDescendantsAlive(v){descendantsAlive=v;},
  isDescendantsAlive(){return descendantsAlive;},
  treeBounded:true,
  survivesWorkerTermination:true,
  kind:'synthetic-verified-job-container',
  bindRoot(child,{scopeId,pid}){
   return {scopeId,pid,child,identityToken:`tok-${scopeId}-${pid}`};
  },
  async terminateTree(binding){
   calls.push({op:'terminateTree',pid:binding.pid,token:binding.identityToken});
   descendantsAlive=false;
   if(binding.child.alive)binding.child.kill();
  },
  async verifyTreeExited(binding,{rootClosed,rootExited}){
   calls.push({op:'verifyTreeExited',pid:binding.pid,token:binding.identityToken});
   if(hangVerify)return new Promise(()=>{});
   if(verifyDelayMs>0&&clock){
    await new Promise(resolve=>clock.setTimer(resolve,verifyDelayMs));
   }
   const rExited=rootExited||rootClosed||!binding.child.alive;
   const remaining=[];
   if(!rExited)remaining.push(binding.pid);
   if(descendantsAlive)remaining.push(binding.pid+1000);
   return {
    exited:rExited&&!descendantsAlive,
    verified:true,
    descendantsChecked:true,
    rootExited:rExited,
    verifiedByContainmentHandle:rExited,
    remainingPids:remaining,
    reason:remaining.length?'OWNED_TREE_REMAINS':null,
   };
  },
 };
}

function makeSyntheticSampler(clock,{
 role='common',
 generation='res-1',
 availableMiB=4096,
 logicalCpus=8,
 powerOutput='Online\r\n',
 queryDelayMs=1,
 registry=null,
 containment=null,
 hangQuery=false,
 hangVerify=false,
 verifyDelayMs=0,
}={}){
 let seq=0;
 const activeContainment=containment??makeVerifiedContainment({clock,hangVerify,verifyDelayMs});
 const deps={
  synthetic:true,
  readMemory:()=>({availableMiB,logicalCpus}),
  startOwnedQuery:(spec,onChunk)=>{
   const pid=70000+(++seq);
   const scope=createOwnedChildScopeV2(spec,onChunk,{
    kind:'synthetic',
    receipt:deferredReceipt,
    synthetic:true,
    scopeId:`${generation}-s${seq}`,
    platform:'win32',
    env:{SystemRoot:'C:/Windows',TEMP:'C:/Temp',TMP:'C:/Temp'},
    spawnFn:()=>{
     const child=makeFakeChild(pid);
     if(!hangQuery){
      clock.setTimer(()=>{
       if(child.alive){
        child.stdout.emit('data',Buffer.from(powerOutput));
        child.alive=false;
        child.emit('exit',0,null);
        child.emit('close',0,null);
       }
      },queryDelayMs);
     }
     return child;
    },
    containment:activeContainment,
    registry,
   });
   return scope;
  },
 };
 return new GuardedHostSamplerV2({
  kind:'synthetic',
  receipt:deferredReceipt,
  dependencies:deps,
  registry,
  platform:'win32',
  systemRoot:'C:/Windows',
  now:clock.now,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  role,
  generation,
 });
}

function makeSyntheticCellHarness(plan,clock,{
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
}={}){
 const registry=new OwnedContainmentRegistry();
 const workerNow=()=>clock.now()+resourceClockShift;
 const resSampler=makeSyntheticSampler(clock,{
  role:'common',
  generation:`resource-${plan.cell.position}`,
  availableMiB:resourceAvailableMiB,
  powerOutput,
  queryDelayMs:resourceQueryDelayMs,
  registry,
  hangQuery:hangResourceQuery,
  hangVerify:hangResourceVerify,
  verifyDelayMs:resourceVerifyDelayMs,
 });
 // Wrap sampler clock when resourceClockShift !== 0 so worker clock is offset cleanly.
 if(resourceClockShift!==0){
  resSampler.now=workerNow;
 }
 let resEndpoint,echoEndpoint;
 const rawResHandler=createResourceWorkerHandlerV2({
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

 const rawEchoHandler=createEchoWorkerHandlerV2({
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

 resEndpoint=new SyntheticWorkerEndpointV2({
  role:'resource',
  generation:`resource-${plan.cell.position}`,
  handler:resHandler,
  now:clock.now,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  onTerminate:hangResourceTerminate
   ?()=>new Promise(()=>{})
   :(resourceTerminateDelayMs>0?()=>new Promise(resolve=>clock.setTimer(resolve,resourceTerminateDelayMs)):null),
 });
 echoEndpoint=new SyntheticWorkerEndpointV2({
  role:'echo',
  generation:`echo-${plan.cell.position}`,
  handler:echoHandler,
  now:clock.now,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  onRawSend:onEchoSend?(msg=>onEchoSend(msg,echoEndpoint,rawEchoHandler)):null,
  onTerminate:hangEchoTerminate?()=>new Promise(()=>{}):null,
 });

 let parentSampler=null;
 if(plan.cell.mode!=='baseline'){
  parentSampler=makeSyntheticSampler(clock,{
   role:'parent',
   generation:`parent-${plan.cell.position}`,
   availableMiB:4096,
   powerOutput,
   queryDelayMs:parentQueryDelayMs,
   registry,
  });
  if(hangParentClose){
   parentSampler.close=()=>new Promise(()=>{});
  }
 }
 return {
  workers:{resource:resEndpoint,echo:echoEndpoint},
  parentSampler,
  containmentRegistry:registry,
  parentTimeOrigin,
 };
}

test('1. physical guards refuse before side effects across scope, sampler, worker, collector, campaign, CLI',async()=>{
 let spawned=false,readMemCalled=false;
 // createOwnedChildScopeV2 without receipt or with deferred receipt refuses BEFORE spawnFn.
 assert.throws(()=>createOwnedChildScopeV2(powerQuerySpec(),()=>{},{scopeId:'no-receipt',spawnFn:()=>{spawned=true;}}),/TIMING_R1_ENGINEERING_APPROVAL/);
 assert.throws(()=>createOwnedChildScopeV2(powerQuerySpec(),()=>{},{kind:'physical',receipt:deferredReceipt,scopeId:'deferred-phys',spawnFn:()=>{spawned=true;}}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);
 // Even with physical auth receipt, physical mode without verified containment fails closed BEFORE spawn.
 assert.throws(()=>createOwnedChildScopeV2(powerQuerySpec(),()=>{},{kind:'physical',receipt:physicalAuthReceipt,scopeId:'no-containment',spawnFn:()=>{spawned=true;}}),/TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE/);
 assert.equal(spawned,false);

 // GuardedHostSamplerV2 refuses deferred receipt and refuses physical mode without verified containment.
 assert.throws(()=>new GuardedHostSamplerV2({kind:'physical',receipt:deferredReceipt,nativeHooks:{readMemory:()=>{readMemCalled=true;return {availableMiB:4096,logicalCpus:8};}}}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);
 assert.throws(()=>new GuardedHostSamplerV2({kind:'physical',receipt:physicalAuthReceipt,containment:null,nativeHooks:{readMemory:()=>{readMemCalled=true;return {availableMiB:4096,logicalCpus:8};}}}),/TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE/);
 assert.equal(readMemCalled,false);

 // NodeWorkerEndpointV2 refuses deferred receipt.
 assert.throws(()=>new NodeWorkerEndpointV2({role:'echo',generation:'e1',receipt:deferredReceipt,workerScriptUrl:new URL('../lib/timing-r1-echo-worker-v2.mjs',import.meta.url)}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);

 // collectTimingCellV2 & runTimingCampaignV2 refuse deferred receipt in physical mode.
 const plan=makePlans()[0];
 await assert.rejects(()=>collectTimingCellV2(plan,{runId:'timing-r1-refuse',receipt:deferredReceipt,kind:'physical',workers:{resource:{},echo:{}}}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);
 await assert.rejects(()=>runTimingCampaignV2({runId:'timing-r1-refuse',receipt:deferredReceipt,kind:'physical'}),/TIMING_R1_PHYSICAL_NOT_AUTHORIZED/);

 // Guarded V2 CLI refuses --preflight and --measure with exit code 2.
 const cliPath=path.join(repoRoot,'calibration/region-lab/timing-feasibility-v2.mjs');
 const pre=spawnSync(process.execPath,['--max-old-space-size=192',cliPath,'--preflight'],{cwd:repoRoot,encoding:'utf8',windowsHide:true});
 assert.equal(pre.status,2);
 const preOut=JSON.parse(pre.stdout);
 assert.equal(preOut.started,false);
 assert.equal(preOut.attemptConsumed,false);
 assert.match(preOut.error,/PHYSICAL_NOT_AUTHORIZED/);

 const meas=spawnSync(process.execPath,['--max-old-space-size=192',cliPath,'--measure','timing-r1-refuse-cli'],{cwd:repoRoot,encoding:'utf8',windowsHide:true});
 assert.equal(meas.status,2);
 const measOut=JSON.parse(meas.stdout);
 assert.equal(measOut.started,false);
 assert.equal(measOut.attemptConsumed,false);
 assert.match(measOut.error,/PHYSICAL_NOT_AUTHORIZED/);
});

test('2. counterexample 1 rejection: default native proof path fails closed when root closes with live descendant',async()=>{
 const child=makeFakeChild(54321);
 let descendantsAlive=true;
 const scope=createOwnedChildScopeV2(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'review-default-proof-v2',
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

test('3. counterexample 2 rejection: error event alone never infers root exit',async()=>{
 const errorChild=makeFakeChild(54322);
 const errorScope=createOwnedChildScopeV2(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'review-error-proof-v2',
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

test('4. terminateOwnedTree kills tree BEFORE root, still runs tree kill after root close, and scrubs env',async()=>{
 const scrubbed=scrubEnv({TEMP:'C:/Temp',TMP:'C:/Temp',SystemRoot:'C:/Windows',GROQ_API_KEY:'secret',PGPASSWORD:'secret'});
 assert.deepEqual(Object.keys(scrubbed).sort(),['SystemRoot','TEMP','TMP']);

 // Case A: root still alive -> tree kill MUST run before child.kill().
 const order=[];
 const childA=makeFakeChild(60001);
 childA.kill=()=>{order.push('root-kill');childA.alive=false;childA.emit('close',null,'SIGTERM');return true;};
 const scopeA=createOwnedChildScopeV2(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'order-check',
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

 // Case B: root ALREADY closed -> tree kill STILL runs so surviving descendants are cleaned up.
 let treeKillRanAfterClose=false;
 const childB=makeFakeChild(60002);
 const scopeB=createOwnedChildScopeV2(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'after-close-tree-kill',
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

test('5. worker-owned common monitoring runs across baseline/monitoring/messaging with zero parent sample RPCs',async()=>{
 const plans=makePlans();
 const baselinePlan=plans.find(p=>p.cell.mode==='baseline'&&p.cell.rps===40);
 const monitoringPlan=plans.find(p=>p.cell.mode==='monitoring'&&p.cell.rps===40);
 const messagingPlan=plans.find(p=>p.cell.mode==='messaging'&&p.cell.rps===40);

 for(const plan of [baselinePlan,monitoringPlan,messagingPlan]){
  const clock=new VirtualClock({start:2000,mode:'exact'});
  const harness=makeSyntheticCellHarness(plan,clock);
  const raw=await clock.drive(collectTimingCellV2(plan,{
   runId:'timing-r1-worker-sched',
   receipt:deferredReceipt,
   kind:'synthetic',
   workers:harness.workers,
   parentSampler:harness.parentSampler,
   containmentRegistry:harness.containmentRegistry,
   now:clock.now,
   parentTimeOrigin:harness.parentTimeOrigin,
   setTimer:clock.setTimer,
   clearTimer:clock.clearTimer,
   readProcessRssMiB:()=>64,
   eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
  }));
  const val=validateTimingCellV2(plan,raw,{sourceStable:true});
  assert.equal(val.operationalValid,true,`${plan.cell.mode}: ${JSON.stringify(val.reasons)}`);
  assert.equal(val.timingPass,true,`${plan.cell.mode}: timingPass`);
  assert.equal(raw.commonResources.length,15);
  assert.equal(raw.cleanupComplete,true);
  assert.equal(raw.cellEndTrace.arms.length,1);
  assert.equal(raw.cellEndTrace.callbacks.length,1);
  assert.equal(raw.unmappedTimerRecords.length,0);
  // Zero parent-commanded 'sample' RPCs in ANY mode!
  const sampleRpcs=harness.workers.resource.rpcCalls.filter(c=>c.type==='sample');
  assert.equal(sampleRpcs.length,0,`expected 0 parent sample RPCs in ${plan.cell.mode}`);
  const anchorRpcs=harness.workers.resource.rpcCalls.filter(c=>c.type==='anchor');
  assert.equal(anchorRpcs.length,1);
  if(plan.cell.mode==='baseline'){
   assert.equal(harness.workers.resource.rpcCalls.filter(c=>c.type==='memory').length,0);
  }else{
   assert.equal(raw.parentResources.length,15);
   assert.equal(raw.workerMemorySamples.length,15);
  }
  if(plan.cell.mode==='messaging'){
   assert.ok(raw.roots.every(r=>r.cancels.some(c=>c.kind==='expiry')));
  }
 }

 // Legacy parent-commanded 'sample' message is rejected by resource worker V2.
 const sent=[];
 const clock=new VirtualClock({start:1000});
 const sampler=makeSyntheticSampler(clock);
 const handler=createResourceWorkerHandlerV2({generation:'res-legacy',sampler,now:clock.now,timeOrigin:1000,setTimer:clock.setTimer,clearTimer:clock.clearTimer,send:m=>sent.push(m)});
 await handler({type:'sample',rpcId:1,tickOffsetMs:1000});
 assert.equal(sent.at(-1).type,'worker-error');
 assert.equal(sent.at(-1).reason,'UNKNOWN_MESSAGE_TYPE');
});

test('6. counterexample 3 rejection: stale/delayed resource delivery with equal origins fails validation',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:5000,mode:'exact'});
 const harness=makeSyntheticCellHarness(plan,clock,{parentTimeOrigin:50,resourceWorkerTimeOrigin:50});
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-stale-ce3',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentRegistry:harness.containmentRegistry,
  now:clock.now,
  parentTimeOrigin:50,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const base=validateTimingCellV2(plan,raw,{sourceStable:true});
 assert.equal(base.operationalValid,true,JSON.stringify(base.reasons));

 // Exact Codex counterexample #3: shift capture/start/end 3000ms earlier while keeping parentReceivedAt.
 const stale=structuredClone(raw);
 for(const s of stale.commonResources){
  s.sampleStartParentOrWorker-=3000;
  s.sampleEndParentOrWorker-=3000;
  s.memoryCapturedAt-=3000;
  if(s.workerSentAt!==null)s.workerSentAt-=3000;
 }
 const staleRes=validateTimingCellV2(plan,stale,{sourceStable:true});
 assert.equal(staleRes.resourcesValid,false);
 assert.equal(staleRes.operationalValid,false);
 assert.ok(staleRes.resourceReasons.includes('common: stale memory at delivery'),JSON.stringify(staleRes.resourceReasons));
 assert.ok(staleRes.resourceReasons.includes('common: final capture freshness gap'),JSON.stringify(staleRes.resourceReasons));
});

test('7. cross-origin freshness, mismatched origin/generation, and queued delivery checks',async()=>{
 const plan=makePlans()[0];
 // Valid distinct origins: parentTimeOrigin=1000, resourceWorkerTimeOrigin=6000, worker clock shifted -5000ms.
 const clock=new VirtualClock({start:10000,mode:'exact'});
 const harness=makeSyntheticCellHarness(plan,clock,{parentTimeOrigin:1000,resourceWorkerTimeOrigin:6000,resourceClockShift:-5000});
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-cross-origin',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentRegistry:harness.containmentRegistry,
  now:clock.now,
  parentTimeOrigin:1000,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const ok=validateTimingCellV2(plan,raw,{sourceStable:true});
 assert.equal(ok.resourcesValid,true,JSON.stringify(ok.resourceReasons));
 assert.equal(ok.operationalValid,true,JSON.stringify(ok.reasons));

 // Mismatched sampleOrigin fails validation.
 const badOrigin=structuredClone(raw);
 badOrigin.commonResources[2].sampleOrigin=1000;
 const badOriginRes=validateTimingCellV2(plan,badOrigin,{sourceStable:true});
 assert.equal(badOriginRes.resourcesValid,false);
 assert.ok(badOriginRes.resourceReasons.includes('common: resource clock origin'));

 // Mismatched generation fails validation.
 const badGen=structuredClone(raw);
 badGen.commonResources[2].generation='foreign-worker-99';
 const badGenRes=validateTimingCellV2(plan,badGen,{sourceStable:true});
 assert.equal(badGenRes.resourcesValid,false);
 assert.ok(badGenRes.resourceReasons.includes('common: resource generation'));

 // Queued delivery delay (>2000ms in IPC queue) fails in collector AND validator.
 const clockQ=new VirtualClock({start:10000,mode:'exact'});
 const harnessQ=makeSyntheticCellHarness(plan,clockQ,{resourceDeliveryDelayMs:2500});
 const rawQ=await clockQ.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-queued-delivery',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessQ.workers,
  containmentRegistry:harnessQ.containmentRegistry,
  now:clockQ.now,
  parentTimeOrigin:harnessQ.parentTimeOrigin,
  setTimer:clockQ.setTimer,
  clearTimer:clockQ.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawQ.collectorFailure,'COMMON_RESOURCE_STALE_DELIVERY');
 const valQ=validateTimingCellV2(plan,rawQ,{sourceStable:true});
 assert.equal(valQ.resourcesValid,false);
 assert.ok(valQ.resourceReasons.includes('common: stale memory at delivery'));
});

test('8. pre-anchor stale capture rejected when echo readiness delays anchor',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:5000,mode:'exact'});
 const harness=makeSyntheticCellHarness(plan,clock,{echoReadyDelayMs:2500});
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-preanchor-stale',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentRegistry:harness.containmentRegistry,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(raw.collectorFailure,'PREFLIGHT_STALE_AT_ANCHOR');
 const val=validateTimingCellV2(plan,raw,{sourceStable:true});
 assert.equal(val.resourcesValid,false);
 assert.ok(val.resourceReasons.includes('common: pre-anchor capture stale at anchor'));
});

test('9. counterexample 4 rejection & complete timer-chain lineage + whole-record budget validation',async()=>{
 const plan=makePlans().find(p=>p.cell.mode==='messaging'&&p.cell.rps===40);
 const clock=new VirtualClock({start:3000,mode:'exact'});
 const harness=makeSyntheticCellHarness(plan,clock);
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-lineage',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  parentSampler:harness.parentSampler,
  containmentRegistry:harness.containmentRegistry,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const base=validateTimingCellV2(plan,raw,{sourceStable:true});
 assert.equal(base.lifecycleValid,true,JSON.stringify(base.lifecycleReasons));
 // Exact whole-record accounting includes arms/callbacks/cancels/cell-end, far exceeding roots.length.
 assert.ok(base.recordCount>raw.roots.length*3,'expected recordCount to include timer entries');
 assert.equal(base.recordCount,countRawRecordsV2(raw));

 // Exact Codex Counterexample #4: replace first root arms/callbacks with [{}].
 const ce4=structuredClone(raw);
 ce4.roots[0].arms=[{}];
 ce4.roots[0].callbacks=[{}];
 const ce4Res=validateTimingCellV2(plan,ce4,{sourceStable:true});
 assert.equal(ce4Res.lifecycleValid,false);
 assert.ok(ce4Res.lifecycleReasons.includes('foreign timer kind')||ce4Res.lifecycleReasons.includes('dispatch trace: invalid timer arm record'));

 // Missing cellEndTrace fails.
 const noEnd=structuredClone(raw);
 noEnd.cellEndTrace=null;
 assert.equal(validateTimingCellV2(plan,noEnd,{sourceStable:true}).lifecycleValid,false);

 // Missing expiry cancel record on succeeded messaging root fails.
 const noCancel=structuredClone(raw);
 noCancel.roots[0].cancels=[];
 const noCancelRes=validateTimingCellV2(plan,noCancel,{sourceStable:true});
 assert.equal(noCancelRes.lifecycleValid,false);
 assert.ok(noCancelRes.lifecycleReasons.includes('expiry trace: missing timer cancel'));

 // Changed requestedDelayMs fails.
 const badDelay=structuredClone(raw);
 badDelay.roots[0].arms[0].requestedDelayMs+=5;
 const badDelayRes=validateTimingCellV2(plan,badDelay,{sourceStable:true});
 assert.equal(badDelayRes.lifecycleValid,false);
 assert.ok(badDelayRes.lifecycleReasons.includes('dispatch trace: invalid requested delay'));

 // Foreign/unmapped timer record fails.
 const foreignRec=structuredClone(raw);
 foreignRec.unmappedTimerRecords=[{type:'arm',key:'foreign-9',kind:'dispatch'}];
 const foreignRes=validateTimingCellV2(plan,foreignRec,{sourceStable:true});
 assert.equal(foreignRes.lifecycleValid,false);
 assert.ok(foreignRes.lifecycleReasons.includes('unmapped timer records'));

 // Duplicate callback fails.
 const dupCb=structuredClone(raw);
 dupCb.roots[0].callbacks.push({...dupCb.roots[0].callbacks[0]});
 assert.equal(validateTimingCellV2(plan,dupCb,{sourceStable:true}).lifecycleValid,false);

 // Small injected raw byte budget and record budget both reject without mutating raw.
 const overBytes=validateTimingCellV2(plan,raw,{sourceStable:true,maxRawBytes:1024});
 assert.equal(overBytes.lifecycleValid,false);
 assert.ok(overBytes.lifecycleReasons.includes('whole-cell raw budget'));
 const overRecs=validateTimingCellV2(plan,raw,{sourceStable:true,maxRecords:raw.roots.length+10});
 assert.equal(overRecs.lifecycleValid,false);
 assert.ok(overRecs.lifecycleReasons.includes('whole-cell raw budget'));
});

test('10. shared 5s cleanup deadline bounds stalled parent close with no post-deadline action',async()=>{
 const plan=makePlans().find(p=>p.cell.mode==='monitoring'&&p.cell.rps===40);
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarness(plan,clock,{hangParentClose:true});
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-hang-parent',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  parentSampler:harness.parentSampler,
  containmentRegistry:harness.containmentRegistry,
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
 assert.equal(validateTimingCellV2(plan,raw,{sourceStable:true}).lifecycleValid,false);
});

test('11. shared 5s cleanup: hung resource worker forced terminate + parent containment survives and kills child',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarness(plan,clock,{hangResourceClose:true,hangResourceQuery:true});
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-worker-term-containment',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentRegistry:harness.containmentRegistry,
  now:clock.now,
  parentTimeOrigin:harness.parentTimeOrigin,
  setTimer:clock.setTimer,
  clearTimer:clock.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 // Parent forced resource worker termination AND parent containment registry cleaned up orphaned child within 5s!
 assert.equal(harness.containmentRegistry.unresolvedCount(),0);
 assert.equal(raw.cleanup.containment.cleanupComplete,true);
 assert.ok(raw.cleanup.durationMs<=packet().limits.ownedCleanupMs);
 // Forced worker termination MUST still mark cell cleanupComplete=false (inconclusive).
 assert.equal(raw.cleanupComplete,false);
 assert.equal(validateTimingCellV2(plan,raw,{sourceStable:true}).operationalValid,false);
});

test('12. shared 5s cleanup: stalled echo close + stalled terminate bounded to 5000ms without faking exit',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarness(plan,clock,{hangEchoClose:true,hangEchoTerminate:true});
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-hang-echo-term',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentRegistry:harness.containmentRegistry,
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

test('13. shared 5s cleanup: cumulative delays across close + terminate + descendant proof hit single 5000ms cap',async()=>{
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:1000,mode:'exact'});
 // Register an active owned child scope whose verify takes 2000ms; meanwhile worker close takes 2500ms + terminate takes 1500ms -> cumulative 6000ms > 5000ms.
 const harness=makeSyntheticCellHarness(plan,clock,{
  resourceCloseDelayMs:2500,
  resourceTerminateDelayMs:1500,
 });
 // Inject an unclosed child scope directly into the shared parent containment registry with slow 2000ms proof.
 const slowChild=makeFakeChild(88888);
 const slowContainment=makeVerifiedContainment({descendantsAliveInitially:true,verifyDelayMs:2000,clock});
 createOwnedChildScopeV2(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'cum-delay-child',
  platform:'win32',
  env:{},
  spawnFn:()=>slowChild,
  containment:slowContainment,
  registry:harness.containmentRegistry,
 });
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-cum-cleanup',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentRegistry:harness.containmentRegistry,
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
 assert.ok(harness.containmentRegistry.unresolvedCount()>=1);
});

test('14. early wakeup rearming passes lineage validation; 128-rearm cap faults; coarse 16ms fails 5ms p99',async()=>{
 const plan=makePlans()[0];
 // Early wakeup rearming passes strict timer-chain lineage check.
 const clockEarly=new VirtualClock({start:1000,mode:'early-once'});
 const harnessEarly=makeSyntheticCellHarness(plan,clockEarly);
 const rawEarly=await clockEarly.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-early-ok',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessEarly.workers,
  containmentRegistry:harnessEarly.containmentRegistry,
  now:clockEarly.now,
  parentTimeOrigin:harnessEarly.parentTimeOrigin,
  setTimer:clockEarly.setTimer,
  clearTimer:clockEarly.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.ok(rawEarly.roots.some(r=>r.rearmCounts.dispatch>=1));
 const valEarly=validateTimingCellV2(plan,rawEarly,{sourceStable:true});
 assert.equal(valEarly.operationalValid,true,JSON.stringify(valEarly.reasons));
 assert.equal(valEarly.timingPass,true);

 // Sub-ms repeated early wakeups exceed 128 rearms -> TIMING_R1_REARM_CAP.
 const clockCap=new VirtualClock({start:1000,mode:'subms-early'});
 const harnessCap=makeSyntheticCellHarness(plan,clockCap);
 const rawCap=await clockCap.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-rearm-cap',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessCap.workers,
  containmentRegistry:harnessCap.containmentRegistry,
  now:clockCap.now,
  parentTimeOrigin:harnessCap.parentTimeOrigin,
  setTimer:clockCap.setTimer,
  clearTimer:clockCap.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawCap.timerFailure,'TIMING_R1_REARM_CAP');
 assert.equal(validateTimingCellV2(plan,rawCap,{sourceStable:true}).operationalValid,false);

 // Coarse 16ms timer fails unchanged <=5ms p99 gate while staying operationally valid.
 const clock16=new VirtualClock({start:1000,mode:'coarse-16ms'});
 const harness16=makeSyntheticCellHarness(plan,clock16);
 const raw16=await clock16.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-coarse-16',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness16.workers,
  containmentRegistry:harness16.containmentRegistry,
  now:clock16.now,
  parentTimeOrigin:harness16.parentTimeOrigin,
  setTimer:clock16.setTimer,
  clearTimer:clock16.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const val16=validateTimingCellV2(plan,raw16,{sourceStable:true});
 assert.equal(val16.operationalValid,true,JSON.stringify(val16.reasons));
 assert.equal(val16.timingPass,false);
 assert.ok(val16.dispatch.observation.p99>5);
});

test('15. messaging duplicate/foreign echoes invalidate and immutable timeout survives late echo',async()=>{
 const plan=makePlans().find(p=>p.cell.mode==='messaging'&&p.cell.rps===40);
 // Duplicate echo aborts with DUPLICATE_ECHO.
 const clockDup=new VirtualClock({start:1000,mode:'exact'});
 const harnessDup=makeSyntheticCellHarness(plan,clockDup,{
  onEchoSend:(msg,ep)=>{
   const reply={type:'echo-reply',generation:ep.generation,rootId:msg.rootId,payload:fixedEchoPayload(msg.rootId),workerReceivedAt:clockDup.now(),workerSentAt:clockDup.now(),workerTimeOrigin:1000};
   ep.emit(reply);
   if(msg.rootId===0)ep.emit(reply);
  },
 });
 const rawDup=await clockDup.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-dup-echo',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessDup.workers,
  parentSampler:harnessDup.parentSampler,
  containmentRegistry:harnessDup.containmentRegistry,
  now:clockDup.now,
  parentTimeOrigin:harnessDup.parentTimeOrigin,
  setTimer:clockDup.setTimer,
  clearTimer:clockDup.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawDup.collectorFailure,'DUPLICATE_ECHO');
 assert.equal(rawDup.duplicateEchoes,1);

 // Late echo arriving after 1000ms timeout CANNOT overwrite immutable timeout.
 const clockLate=new VirtualClock({start:1000,mode:'exact'});
 const harnessLate=makeSyntheticCellHarness(plan,clockLate,{
  onEchoSend:(msg,ep)=>{
   const delay=msg.rootId===0?1200:0.5;
   clockLate.setTimer(()=>{
    if(!ep.closed)ep.emit({type:'echo-reply',generation:ep.generation,rootId:msg.rootId,payload:fixedEchoPayload(msg.rootId),workerReceivedAt:clockLate.now(),workerSentAt:clockLate.now(),workerTimeOrigin:1000});
   },delay);
  },
 });
 const rawLate=await clockLate.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-late-echo',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessLate.workers,
  parentSampler:harnessLate.parentSampler,
  containmentRegistry:harnessLate.containmentRegistry,
  now:clockLate.now,
  parentTimeOrigin:harnessLate.parentTimeOrigin,
  setTimer:clockLate.setTimer,
  clearTimer:clockLate.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawLate.roots[0].clientOutcome,'timeout');
 assert.ok(rawLate.lateEchoes>=1);
 assert.equal(validateTimingCellV2(plan,rawLate,{sourceStable:true}).operationalValid,false);
});

test('16. worker-owned monitoring overlap pushes skipped tick; unknown AC marks powerUnverified',async()=>{
 const plan=makePlans()[0];
 // Slow common query (>1000ms) overlaps next worker tick -> resource-skipped-tick -> COMMON_MONITOR_OVERLAP.
 const clockOv=new VirtualClock({start:1000,mode:'exact'});
 const harnessOv=makeSyntheticCellHarness(plan,clockOv,{resourceQueryDelayMs:1500});
 const rawOv=await clockOv.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-worker-overlap',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessOv.workers,
  containmentRegistry:harnessOv.containmentRegistry,
  now:clockOv.now,
  parentTimeOrigin:harnessOv.parentTimeOrigin,
  setTimer:clockOv.setTimer,
  clearTimer:clockOv.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 assert.equal(rawOv.collectorFailure,'COMMON_MONITOR_OVERLAP');
 assert.ok(rawOv.skippedTicks.some(s=>s.role==='common'));

 // Unknown AC power output -> operationalValid=true with powerUnverified=true.
 const clockUnk=new VirtualClock({start:1000,mode:'exact'});
 const harnessUnk=makeSyntheticCellHarness(plan,clockUnk,{powerOutput:'Unknown\r\n'});
 const rawUnk=await clockUnk.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-power-unknown',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harnessUnk.workers,
  containmentRegistry:harnessUnk.containmentRegistry,
  now:clockUnk.now,
  parentTimeOrigin:harnessUnk.parentTimeOrigin,
  setTimer:clockUnk.setTimer,
  clearTimer:clockUnk.clearTimer,
  readProcessRssMiB:()=>64,
  eventLoopUtilization:prev=>prev?{idle:10,active:1,utilization:0.09}:{idle:0,active:0,utilization:0},
 }));
 const valUnk=validateTimingCellV2(plan,rawUnk,{sourceStable:true});
 assert.equal(valUnk.operationalValid,true,JSON.stringify(valUnk.reasons));
 assert.equal(valUnk.powerUnverified,true);
});

test('17. campaign V2: allowlist pins tests/runner, failPolicy stops on operational failure, drift invalidates, verifySavedTimingRunV2 verifies',async()=>{
 // Explicit 17-file allowlist includes reviewed tests and verification runner.
 assert.equal(TIMING_SOURCE_ALLOWLIST_V2.length,17);
 assert.ok(TIMING_SOURCE_ALLOWLIST_V2.includes('calibration/region-lab/test/timing-r1-core.test.mjs'));
 assert.ok(TIMING_SOURCE_ALLOWLIST_V2.includes('calibration/region-lab/test/timing-r1-host-sampler.test.mjs'));
 assert.ok(TIMING_SOURCE_ALLOWLIST_V2.includes('calibration/region-lab/test/timing-r1-harness-v2.test.mjs'));
 assert.ok(TIMING_SOURCE_ALLOWLIST_V2.includes('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/run-timing-r1-harness-v2-checks.cjs'));

 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-v2-'));
 try{
  const makeCellRunner=(modeFn)=>async(plan,{runId,receipt,kind,signal})=>{
   const clock=new VirtualClock({start:1000,mode:modeFn(plan)});
   const h=makeSyntheticCellHarness(plan,clock);
   return clock.drive(collectTimingCellV2(plan,{
    runId,receipt,kind,workers:h.workers,parentSampler:h.parentSampler,containmentRegistry:h.containmentRegistry,signal,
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

  // 1) All 9 cells pass -> timing_screen_passed_on_this_host_once, acceptance/stage8Complete remain false.
  const passRes=await runTimingCampaignV2({
   runId:'timing-r1-v2-pass',
   receipt:deferredReceipt,
   kind:'synthetic',
   dependencies:{...baseDeps(),collect:makeCellRunner(()=>'exact')},
  });
  assert.equal(passRes.classification,'timing_screen_passed_on_this_host_once',JSON.stringify(passRes.reasons));
  assert.equal(passRes.acceptance,false);
  assert.equal(passRes.stage8Complete,false);
  const verified=verifySavedTimingRunV2(passRes.runDirectory);
  assert.equal(verified.verified,true);
  assert.equal(verified.files,21);

  // 2) Valid p99-only miss on cell 1 continues all 9 cells -> timing_not_demonstrated.
  const timingMiss=await runTimingCampaignV2({
   runId:'timing-r1-v2-p99-miss',
   receipt:deferredReceipt,
   kind:'synthetic',
   dependencies:{...baseDeps(),collect:makeCellRunner(p=>p.cell.position===1?'coarse-16ms':'exact')},
  });
  assert.equal(timingMiss.classification,'timing_not_demonstrated');
  assert.equal(timingMiss.artifacts.filter(a=>a.notExecuted).length,0);

  // 3) Operational failure on cell 1 stops remaining 8 cells -> inconclusive with 8 notExecuted.
  const opFail=await runTimingCampaignV2({
   runId:'timing-r1-v2-op-fail',
   receipt:deferredReceipt,
   kind:'synthetic',
   dependencies:{...baseDeps(),collect:makeCellRunner(p=>p.cell.position===1?'subms-early':'exact')},
  });
  assert.equal(opFail.classification,'inconclusive');
  assert.equal(opFail.abortReason,'INVALID_CELL');
  assert.equal(opFail.artifacts.filter(a=>a.notExecuted).length,8);

  // 4) Source drift after cell 1 stops campaign -> inconclusive with SOURCE_DRIFT.
  let sourceCalls=0;
  const driftRes=await runTimingCampaignV2({
   runId:'timing-r1-v2-drift',
   receipt:deferredReceipt,
   kind:'synthetic',
   dependencies:{
    ...baseDeps(),
    sources:async()=>({'a.mjs':(++sourceCalls>=3?'2':'1').repeat(64)}),
    collect:makeCellRunner(()=>'exact'),
   },
  });
  assert.equal(driftRes.classification,'inconclusive');
  assert.equal(driftRes.sourceStable,false);
 }finally{
  fs.rmSync(tmp,{recursive:true,force:true});
 }
});

test('18. authoritative post-ledger exception state preserves partial evidence and reports started/attemptConsumed',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-v2-ledger-'));
 try{
  // Simulate physical-like ledger + registration written, then failure during final report.json write.
  const runId='timing-r1-v2-post-ledger-err';
  let caught=null;
  try{
   await runTimingCampaignV2({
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
  assert.ok(caught,'expected report write failure to throw');
  assert.match(caught.message,/DISK_FULL_ON_REPORT/);
  assert.ok(caught.authoritativeState,'expected authoritativeState on post-ledger error');
  assert.equal(caught.authoritativeState.started,true);
  assert.equal(caught.authoritativeState.attemptConsumed,true);
  assert.equal(caught.authoritativeState.partialEvidencePreserved,true);

  const disk=readAuthoritativeRunState({outputRoot:tmp,runId});
  assert.equal(disk.ledgerExists,true);
  assert.equal(disk.ledgerRunId,runId);
  assert.equal(disk.started,true);
  assert.equal(disk.attemptConsumed,true);
  assert.equal(disk.registrationExists,true);
  assert.equal(disk.reportExists,false);
  assert.equal(disk.partialEvidencePreserved,true);
  assert.equal(fs.existsSync(path.join(tmp,LEDGER_FILENAME)),true);
 }finally{
  fs.rmSync(tmp,{recursive:true,force:true});
 }
});

test('19. timingSourcesV2 hashes all 17 pinned files and verifySavedTimingRunV2 rejects tampering',()=>{
 const hashes=timingSourcesV2(repoRoot);
 assert.equal(Object.keys(hashes).length,17);
 for(const rel of TIMING_SOURCE_ALLOWLIST_V2){
  assert.match(hashes[rel],/^[0-9a-f]{64}$/,rel);
 }
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-timing-v2-tamper-'));
 try{
  fs.writeFileSync(path.join(tmp,'report.json'),'{"ok":true}\n');
  fs.writeFileSync(path.join(tmp,'manifest.json'),JSON.stringify({'report.json':'0'.repeat(64)}));
  assert.throws(()=>verifySavedTimingRunV2(tmp),/TIMING_R1_SAVED_HASH_OR_PATH/);
 }finally{
  fs.rmSync(tmp,{recursive:true,force:true});
 }
});

test('20. stalled descendant proof respects shared 5s deadline and unverified containment proof fails closed',async()=>{
 // Part A: verified containment provider that reports verified:false MUST still yield exited:false.
 const child=makeFakeChild(90123);
 const weakContainment={
  treeBounded:true,
  survivesWorkerTermination:true,
  kind:'synthetic-unverified-return',
  bindRoot:(c,{scopeId,pid})=>({scopeId,pid,identityToken:`tok-${scopeId}-${pid}`}),
  async terminateTree(){},
  async verifyTreeExited(){
   return {exited:true,verified:false,descendantsChecked:false,rootExited:true,remainingPids:[]};
  },
 };
 const scope=createOwnedChildScopeV2(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'weak-proof-reject',
  platform:'win32',
  env:{},
  spawnFn:()=>child,
  containment:weakContainment,
 });
 child.alive=false;
 child.emit('close',0,null);
 await scope.completion;
 const weakProof=await scope.verifyExited();
 assert.equal(weakProof.exited,false);
 assert.equal(weakProof.verified,false);
 assert.deepEqual(weakProof.remainingPids,[90123]);

 // Part B: stalled descendant proof inside parent containment registry is bounded to shared 5000ms deadline.
 const plan=makePlans()[0];
 const clock=new VirtualClock({start:1000,mode:'exact'});
 const harness=makeSyntheticCellHarness(plan,clock);
 const stuckChild=makeFakeChild(90124);
 const stuckContainment=makeVerifiedContainment({descendantsAliveInitially:true,hangVerify:true});
 createOwnedChildScopeV2(powerQuerySpec(),()=>{},{
  kind:'synthetic',
  receipt:deferredReceipt,
  synthetic:true,
  scopeId:'stuck-verify-child',
  platform:'win32',
  env:{},
  spawnFn:()=>stuckChild,
  containment:stuckContainment,
  registry:harness.containmentRegistry,
 });
 const raw=await clock.drive(collectTimingCellV2(plan,{
  runId:'timing-r1-stuck-proof',
  receipt:deferredReceipt,
  kind:'synthetic',
  workers:harness.workers,
  containmentRegistry:harness.containmentRegistry,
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
 assert.equal(harness.containmentRegistry.unresolvedCount(),1);
});

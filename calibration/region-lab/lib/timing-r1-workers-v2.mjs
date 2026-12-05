import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization,ensure,finite,packet} from './timing-r1-core.mjs';
import {DeadlineTimers,TraceLedger} from './timing-r1-timers.mjs';
import {scrubEnv} from './timing-r1-native-v2.mjs';

export const ECHO_PAYLOAD_BYTES=64;
export const COMMON_PERIODIC_TICKS=Object.freeze(Array.from({length:14},(_,i)=>(i+1)*1000));

export function fixedEchoPayload(rootId){
 ensure(Number.isSafeInteger(rootId)&&rootId>=0&&rootId<packet().limits.maxRootsPerCell,'ECHO_ROOT_ID');
 const buf=new Uint8Array(ECHO_PAYLOAD_BYTES);
 buf[0]=(rootId>>>24)&255;buf[1]=(rootId>>>16)&255;buf[2]=(rootId>>>8)&255;buf[3]=rootId&255;
 return buf;
}

/**
 * Pure deterministic RPC handler for the common resource worker (V2).
 * Implements approved worker-owned periodic scheduling:
 * - Pre-anchor sample runs during init (tick 0).
 * - Disclosed bounded 'anchor' handshake records workerAnchorAt and arms worker-owned
 *   DeadlineTimers for ticks 1000..14000ms (zero parent timers or parent 'sample' RPCs).
 * - Pushes 'resource-sample' or 'resource-skipped-tick' messages asynchronously to parent.
 * - Close RPC cancels all future worker ticks and bounds sampler.close() to remainingMs.
 */
export function createResourceWorkerHandlerV2({
 generation,
 sampler,
 now,
 timeOrigin,
 setTimer=setTimeout,
 clearTimer=clearTimeout,
 memoryUsage=()=>process.memoryUsage(),
 send,
 ledger=new TraceLedger(),
}){
 ensure(
  typeof generation==='string'&&generation&&sampler&&
  typeof now==='function'&&finite(timeOrigin)&&
  typeof setTimer==='function'&&typeof clearTimer==='function'&&
  typeof send==='function',
  'RESOURCE_HANDLER_CONFIG',
 );
 let closed=false,last=0,anchored=false,preflightSample=null,sampleInFlight=false,workerTimers=null;
 const clock=()=>{const at=now();ensure(finite(at)&&at>=last,'RESOURCE_WORKER_CLOCK');last=at;return at;};

 const runWorkerTick=tickOffsetMs=>{
  if(closed)return;
  if(sampleInFlight){
   send({type:'resource-skipped-tick',generation,tickOffsetMs,workerTimeOrigin:timeOrigin,atWorker:clock()});
   return;
  }
  sampleInFlight=true;
  Promise.resolve()
   .then(()=>sampler.sample({tickOffsetMs,preflight:false}))
   .then(sample=>{
    if(closed)return;
    send({type:'resource-sample',generation,tickOffsetMs,workerTimeOrigin:timeOrigin,workerSentAt:clock(),sample});
   },error=>{
    if(closed)return;
    send({type:'worker-error',generation,tickOffsetMs,reason:error?.message??'RESOURCE_TICK_FAILED'});
   })
   .finally(()=>{sampleInFlight=false;});
 };

 return async function handle(message){
  try{
   if(!message||typeof message!=='object'||typeof message.type!=='string'){send({type:'worker-error',generation,reason:'MALFORMED_MESSAGE'});return;}
   if(closed){send({type:'worker-error',generation,reason:'MESSAGE_AFTER_CLOSE'});return;}
   if(message.type==='init'){
    ensure(preflightSample===null,'RESOURCE_DOUBLE_INIT');
    preflightSample=await sampler.sample({tickOffsetMs:0,preflight:true});
    send({type:'ready',generation,workerTimeOrigin:timeOrigin,atWorker:clock(),preflightSample});
   }else if(message.type==='anchor'){
    ensure(Number.isSafeInteger(message.rpcId)&&message.rpcId>0,'ANCHOR_RPC_ID');
    ensure(preflightSample!==null&&!anchored,'RESOURCE_ANCHOR_STATE');
    const ticks=Array.isArray(message.tickOffsetsMs)?message.tickOffsetsMs:COMMON_PERIODIC_TICKS;
    ensure(ticks.length===COMMON_PERIODIC_TICKS.length&&ticks.every((t,i)=>t===COMMON_PERIODIC_TICKS[i]),'RESOURCE_ANCHOR_TICKS');
    anchored=true;
    const workerAnchorAt=clock();
    const preflightAgeAtAnchorMs=finite(preflightSample.memoryCapturedAt)?workerAnchorAt-preflightSample.memoryCapturedAt:Number.POSITIVE_INFINITY;
    const preflightFreshAtAnchor=preflightAgeAtAnchorMs>=0&&preflightAgeAtAnchorMs<=2000;
    workerTimers=new DeadlineTimers({
     now:clock,
     setTimer,
     clearTimer,
     ledger,
     onError:error=>{
      if(!closed)send({type:'worker-error',generation,reason:error?.message??'RESOURCE_TIMER_FAILED'});
     },
    });
    for(const tickOffsetMs of ticks){
     workerTimers.arm('common-tick-'+tickOffsetMs,'dispatch',workerAnchorAt+tickOffsetMs,()=>runWorkerTick(tickOffsetMs));
    }
    send({type:'anchored',generation,rpcId:message.rpcId,workerTimeOrigin:timeOrigin,workerAnchorAt,preflightAgeAtAnchorMs,preflightFreshAtAnchor});
   }else if(message.type==='memory'){
    ensure(Number.isSafeInteger(message.rpcId)&&message.rpcId>0,'MEMORY_RPC_ID');
    const mem=memoryUsage();
    send({type:'worker-memory',generation,rpcId:message.rpcId,workerTimeOrigin:timeOrigin,atWorker:clock(),heapUsedMiB:mem.heapUsed/1048576,rssMiB:mem.rss/1048576});
   }else if(message.type==='close'){
    ensure(Number.isSafeInteger(message.rpcId)&&message.rpcId>0,'CLOSE_RPC_ID');
    closed=true;
    workerTimers?.close();
    const maxBudget=packet().limits.ownedCleanupMs;
    const rem=finite(message.remainingMs)?Math.min(maxBudget,message.remainingMs):maxBudget;
    const deadlineAt=clock()+rem;
    const cleanup=await sampler.close({deadlineAt});
    send({type:'closed',generation,rpcId:message.rpcId,workerTimeOrigin:timeOrigin,workerClockEnd:clock(),cleanup});
   }else{
    send({type:'worker-error',generation,reason:'UNKNOWN_MESSAGE_TYPE'});
   }
  }catch(error){
   send({type:'worker-error',generation,rpcId:message?.rpcId??null,reason:error?.message??'RESOURCE_WORKER_FAILED'});
  }
 };
}

/** Pure deterministic RPC handler for the echo worker (idle in baseline/monitoring; 64B echo in messaging). */
export function createEchoWorkerHandlerV2({generation,now,timeOrigin,send}){
 ensure(typeof generation==='string'&&generation&&typeof now==='function'&&finite(timeOrigin)&&typeof send==='function','ECHO_HANDLER_CONFIG');
 let closed=false,last=0;
 const clock=()=>{const at=now();ensure(finite(at)&&at>=last,'ECHO_WORKER_CLOCK');last=at;return at;};
 return function handle(message){
  try{
   if(!message||typeof message!=='object'||typeof message.type!=='string'){send({type:'worker-error',generation,reason:'MALFORMED_MESSAGE'});return;}
   if(closed){send({type:'worker-error',generation,reason:'MESSAGE_AFTER_CLOSE'});return;}
   if(message.type==='init'){
    send({type:'ready',generation,workerTimeOrigin:timeOrigin,atWorker:clock()});
   }else if(message.type==='begin'){
    ensure(Number.isSafeInteger(message.rpcId)&&message.rpcId>0,'BEGIN_RPC_ID');
    send({type:'begun',generation,rpcId:message.rpcId,workerTimeOrigin:timeOrigin,atWorker:clock()});
   }else if(message.type==='echo-request'){
    ensure(message.generation===generation,'ECHO_GENERATION');
    ensure(Number.isSafeInteger(message.rootId)&&message.rootId>=0&&message.rootId<packet().limits.maxRootsPerCell,'ECHO_ROOT_ID');
    ensure(message.payload instanceof Uint8Array&&message.payload.byteLength===ECHO_PAYLOAD_BYTES,'ECHO_PAYLOAD_BYTES');
    const workerReceivedAt=clock();
    const reply=new Uint8Array(ECHO_PAYLOAD_BYTES);
    reply.set(message.payload);
    const workerSentAt=clock();
    send({type:'echo-reply',generation,rootId:message.rootId,payload:reply,workerReceivedAt,workerSentAt,workerTimeOrigin:timeOrigin});
   }else if(message.type==='close'){
    ensure(Number.isSafeInteger(message.rpcId)&&message.rpcId>0,'CLOSE_RPC_ID');
    closed=true;
    send({type:'closed',generation,rpcId:message.rpcId,workerTimeOrigin:timeOrigin,workerClockEnd:clock()});
   }else{
    send({type:'worker-error',generation,reason:'UNKNOWN_MESSAGE_TYPE'});
   }
  }catch(error){
   send({type:'worker-error',generation,rpcId:message?.rpcId??null,reason:error?.message??'ECHO_WORKER_FAILED'});
  }
 };
}

function raceBounded(promise,ms,{setTimer,clearTimer,code}){
 if(ms<=0)return Promise.resolve({timedOut:true,failure:code});
 return new Promise(resolve=>{
  let settled=false;
  const timer=setTimer(()=>{if(settled)return;settled=true;resolve({timedOut:true,failure:code});},ms);
  Promise.resolve(promise).then(
   value=>{if(settled)return;settled=true;clearTimer(timer);resolve({timedOut:false,value});},
   error=>{if(settled)return;settled=true;clearTimer(timer);resolve({timedOut:false,failure:error?.message??code});},
  );
 });
}

/**
 * Physical Node worker_threads endpoint (V2) with shared-deadline bounded close + terminate.
 * Refuses physical Worker creation unless receipt grants physical authorization.
 */
export class NodeWorkerEndpointV2 {
 constructor({role,generation,receipt,workerScriptUrl,systemRoot=process.env.SystemRoot??'C:/Windows',platform=process.platform,now=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout}){
  ensure(['resource','echo'].includes(role)&&typeof generation==='string'&&generation&&workerScriptUrl instanceof URL,'NODE_WORKER_CONFIG');
  authorization(receipt,{physical:true});
  this.role=role;this.generation=generation;this.receipt=receipt;this.workerScriptUrl=workerScriptUrl;this.systemRoot=systemRoot;this.platform=platform;
  this.now=now;this.setTimer=setTimer;this.clearTimer=clearTimer;
  this.synthetic=false;this.worker=null;this.waiters=new Map();this.nextRpcId=0;this.closed=false;this.exited=false;this.lateMessages=0;this.onMessage=null;
 }
 waitKey(key,timeoutMs=packet().limits.ownedCleanupMs){
  ensure(!this.waiters.has(key),'DUPLICATE_WORKER_WAITER');
  return new Promise((resolve,reject)=>{
   const timer=this.setTimer(()=>{this.waiters.delete(key);reject(new Error('TIMING_R1_WORKER_RPC_TIMEOUT_'+key));},Math.max(0,timeoutMs));
   this.waiters.set(key,{resolve:v=>{this.clearTimer(timer);resolve(v);},reject:e=>{this.clearTimer(timer);reject(e);}});
  });
 }
 async start(){
  authorization(this.receipt,{physical:true});
  const limits=packet().limits;
  const ready=this.waitKey('ready',15000);
  this.worker=new Worker(this.workerScriptUrl,{
   workerData:{role:this.role,generation:this.generation,receipt:this.receipt,systemRoot:this.systemRoot,platform:this.platform},
   env:scrubEnv(process.env),
   execArgv:[],
   resourceLimits:{maxOldGenerationSizeMb:limits.workerOldSpaceMiB,maxYoungGenerationSizeMb:limits.workerYoungSpaceMiB,stackSizeMb:limits.workerStackMiB},
  });
  this.worker.on('message',message=>{
   if(this.closed&&message?.type!=='closed'){this.lateMessages++;this.onMessage?.({type:'late-after-close',role:this.role,generation:this.generation,originalType:message?.type??null});return;}
   const key=message?.type==='ready'?'ready':message?.rpcId?`${message.type}:${message.rpcId}`:null;
   if(key&&this.waiters.has(key)){const w=this.waiters.get(key);this.waiters.delete(key);w.resolve(message);return;}
   if(message?.type==='worker-error'&&message?.rpcId){
    for(const [wk,w] of [...this.waiters.entries()])if(wk.endsWith(':'+message.rpcId)){this.waiters.delete(wk);w.reject(new Error(message.reason??'WORKER_ERROR'));return;}
   }
   this.onMessage?.(message);
  });
  this.worker.on('error',()=>this.fail(new Error('TIMING_R1_WORKER_ERROR')));
  this.worker.on('exit',()=>{this.exited=true;if(!this.closed||this.waiters.size>0)this.fail(new Error('TIMING_R1_WORKER_EXIT'));});
  this.worker.postMessage({type:'init'});
  return ready;
 }
 fail(error){for(const w of this.waiters.values())w.reject(error);this.waiters.clear();this.onMessage?.({type:'worker-error',role:this.role,generation:this.generation,reason:error.message});}
 rpc(type,expectedReply,payload={},timeoutMs=packet().limits.hostCallDeadlineMs){
  ensure(this.worker&&!this.closed,'WORKER_NOT_OPEN');
  const rpcId=++this.nextRpcId;
  const p=this.waitKey(`${expectedReply}:${rpcId}`,timeoutMs);
  this.worker.postMessage({type,rpcId,...payload});
  return p;
 }
 sendEcho(rootId,payload){
  ensure(this.role==='echo'&&this.worker&&!this.closed,'ECHO_SEND_STATE');
  this.worker.postMessage({type:'echo-request',generation:this.generation,rootId,payload});
 }
 async close({deadlineAt=null,now=this.now}={}){
  if(!this.worker)return {closed:true,exited:true,timedOut:false,unresolvedRpc:0,lateMessages:this.lateMessages,reply:null,failure:null};
  const maxBudget=packet().limits.ownedCleanupMs;
  const effectiveDeadline=finite(deadlineAt)?Math.min(now()+maxBudget,deadlineAt):now()+maxBudget;
  const rem=()=>Math.max(0,effectiveDeadline-now());
  if(rem()<=0){
   this.closed=true;
   return {closed:true,exited:this.exited,timedOut:true,unresolvedRpc:this.waiters.size,lateMessages:this.lateMessages,reply:null,failure:'CLEANUP_ALREADY_EXPIRED'};
  }
  let reply=null,failure=null,timedOut=false;
  const gracefulBudget=Math.max(1,Math.min(rem(),Math.floor(maxBudget*0.6)));
  try{
   const rpcId=++this.nextRpcId;
   const p=this.waitKey(`closed:${rpcId}`,gracefulBudget);
   this.closed=true;
   this.worker.postMessage({type:'close',rpcId,remainingMs:gracefulBudget});
   reply=await p;
  }catch(error){
   failure=error?.message??'WORKER_CLOSE_FAILED';
   if(String(failure).includes('TIMEOUT'))timedOut=true;
  }
  const termRes=await this.terminate({deadlineAt:effectiveDeadline,now});
  if(termRes.timedOut)timedOut=true;
  if(termRes.failure)failure??=termRes.failure;
  return {closed:true,exited:this.exited,timedOut,unresolvedRpc:this.waiters.size,lateMessages:this.lateMessages,reply,failure};
 }
 async terminate({deadlineAt=null,now=this.now}={}){
  this.closed=true;
  for(const w of this.waiters.values())w.reject(new Error('TIMING_R1_WORKER_TERMINATED'));
  this.waiters.clear();
  if(!this.worker||this.exited)return {exited:true,timedOut:false,failure:null};
  const maxBudget=packet().limits.ownedCleanupMs;
  const effectiveDeadline=finite(deadlineAt)?Math.min(now()+maxBudget,deadlineAt):now()+maxBudget;
  const remaining=effectiveDeadline-now();
  if(remaining<=0)return {exited:false,timedOut:true,failure:'CLEANUP_ALREADY_EXPIRED'};
  const res=await raceBounded(this.worker.terminate(),remaining,{setTimer:this.setTimer,clearTimer:this.clearTimer,code:'WORKER_TERMINATE_TIMEOUT'});
  if(res.timedOut||res.failure)return {exited:this.exited,timedOut:res.timedOut,failure:res.failure};
  this.exited=true;
  return {exited:true,timedOut:false,failure:null};
 }
}

/** Deterministic in-process synthetic worker endpoint (V2) with shared-deadline bounded close/terminate. */
export class SyntheticWorkerEndpointV2 {
 constructor({role,generation,handler,now=()=>performance.now(),deliver=fn=>queueMicrotask(fn),setTimer=setTimeout,clearTimer=clearTimeout,onRawSend=null,onTerminate=null}){
  ensure(['resource','echo'].includes(role)&&typeof generation==='string'&&generation&&typeof handler==='function','SYNTHETIC_WORKER_CONFIG');
  this.role=role;this.generation=generation;this.handler=handler;this.now=now;this.deliver=deliver;this.setTimer=setTimer;this.clearTimer=clearTimer;this.onRawSend=onRawSend;this.onTerminate=onTerminate;
  this.synthetic=true;this.started=false;this.closed=false;this.exited=false;this.waiters=new Map();this.nextRpcId=0;this.lateMessages=0;this.onMessage=null;this.rpcCalls=[];
 }
 emit(message){
  this.deliver(()=>{
   if((this.exited||this.closed)&&message?.type!=='closed'){
    this.lateMessages++;
    this.onMessage?.({type:'late-after-close',role:this.role,generation:this.generation,originalType:message?.type??null});
    return;
   }
   const key=message?.type==='ready'?'ready':message?.rpcId?`${message.type}:${message.rpcId}`:null;
   if(key&&this.waiters.has(key)){const w=this.waiters.get(key);this.waiters.delete(key);w.resolve(message);return;}
   if(message?.type==='worker-error'&&message?.rpcId){
    for(const [wk,w] of [...this.waiters.entries()])if(wk.endsWith(':'+message.rpcId)){this.waiters.delete(wk);w.reject(new Error(message.reason??'WORKER_ERROR'));return;}
   }
   this.onMessage?.(message);
  });
 }
 waitKey(key,timeoutMs=packet().limits.ownedCleanupMs){
  ensure(!this.waiters.has(key),'DUPLICATE_WORKER_WAITER');
  return new Promise((resolve,reject)=>{
   const timer=this.setTimer(()=>{this.waiters.delete(key);reject(new Error('TIMING_R1_WORKER_RPC_TIMEOUT_'+key));},Math.max(0,timeoutMs));
   this.waiters.set(key,{resolve:v=>{this.clearTimer(timer);resolve(v);},reject:e=>{this.clearTimer(timer);reject(e);}});
  });
 }
 async start(){
  this.started=true;
  const ready=this.waitKey('ready',15000);
  void this.handler({type:'init'});
  return ready;
 }
 rpc(type,expectedReply,payload={},timeoutMs=packet().limits.hostCallDeadlineMs){
  ensure(this.started&&!this.closed,'WORKER_NOT_OPEN');
  const rpcId=++this.nextRpcId;
  this.rpcCalls.push({type,expectedReply,rpcId,payload});
  const p=this.waitKey(`${expectedReply}:${rpcId}`,timeoutMs);
  void this.handler({type,rpcId,...payload});
  return p;
 }
 sendEcho(rootId,payload){
  ensure(this.role==='echo'&&this.started&&!this.closed,'ECHO_SEND_STATE');
  if(this.onRawSend){this.onRawSend({type:'echo-request',generation:this.generation,rootId,payload});return;}
  void this.handler({type:'echo-request',generation:this.generation,rootId,payload});
 }
 async close({deadlineAt=null,now=this.now}={}){
  if(!this.started)return {closed:true,exited:true,timedOut:false,unresolvedRpc:0,lateMessages:this.lateMessages,reply:null,failure:null};
  const maxBudget=packet().limits.ownedCleanupMs;
  const effectiveDeadline=finite(deadlineAt)?Math.min(now()+maxBudget,deadlineAt):now()+maxBudget;
  const rem=()=>Math.max(0,effectiveDeadline-now());
  if(rem()<=0){
   this.closed=true;
   return {closed:true,exited:this.exited,timedOut:true,unresolvedRpc:this.waiters.size,lateMessages:this.lateMessages,reply:null,failure:'CLEANUP_ALREADY_EXPIRED'};
  }
  let reply=null,failure=null,timedOut=false;
  const gracefulBudget=Math.max(1,Math.min(rem(),Math.floor(maxBudget*0.6)));
  try{
   const rpcId=++this.nextRpcId;
   const p=this.waitKey(`closed:${rpcId}`,gracefulBudget);
   this.closed=true;
   void this.handler({type:'close',rpcId,remainingMs:gracefulBudget});
   reply=await p;
  }catch(error){
   failure=error?.message??'WORKER_CLOSE_FAILED';
   if(String(failure).includes('TIMEOUT'))timedOut=true;
  }
  const termRes=await this.terminate({deadlineAt:effectiveDeadline,now});
  if(termRes.timedOut)timedOut=true;
  if(termRes.failure)failure??=termRes.failure;
  return {closed:true,exited:this.exited,timedOut,unresolvedRpc:this.waiters.size,lateMessages:this.lateMessages,reply,failure};
 }
 async terminate({deadlineAt=null,now=this.now}={}){
  this.closed=true;
  for(const w of this.waiters.values())w.reject(new Error('TIMING_R1_WORKER_TERMINATED'));
  this.waiters.clear();
  if(this.exited)return {exited:true,timedOut:false,failure:null};
  const maxBudget=packet().limits.ownedCleanupMs;
  const effectiveDeadline=finite(deadlineAt)?Math.min(now()+maxBudget,deadlineAt):now()+maxBudget;
  const remaining=effectiveDeadline-now();
  if(remaining<=0)return {exited:false,timedOut:true,failure:'CLEANUP_ALREADY_EXPIRED'};
  if(typeof this.onTerminate==='function'){
   const res=await raceBounded(this.onTerminate({deadlineAt:effectiveDeadline,now}),remaining,{setTimer:this.setTimer,clearTimer:this.clearTimer,code:'WORKER_TERMINATE_TIMEOUT'});
   if(res.timedOut||res.failure)return {exited:this.exited,timedOut:res.timedOut,failure:res.failure};
  }
  this.exited=true;
  return {exited:true,timedOut:false,failure:null};
 }
}

export function createPhysicalWorkersV2({cell,runId,receipt,systemRoot,platform}){
 authorization(receipt,{physical:true});
 const suffix=`${runId}-${cell.position}`;
 const resource=new NodeWorkerEndpointV2({role:'resource',generation:`resource-${suffix}`,receipt,workerScriptUrl:new URL('./timing-r1-resource-worker-v2.mjs',import.meta.url),systemRoot,platform});
 const echo=new NodeWorkerEndpointV2({role:'echo',generation:`echo-${suffix}`,receipt,workerScriptUrl:new URL('./timing-r1-echo-worker-v2.mjs',import.meta.url),systemRoot,platform});
 return {resource,echo,parentTimeOrigin:performance.timeOrigin};
}

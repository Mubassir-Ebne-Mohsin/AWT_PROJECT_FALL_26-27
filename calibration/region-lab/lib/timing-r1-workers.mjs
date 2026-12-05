import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization,ensure,finite,packet} from './timing-r1-core.mjs';
import {scrubEnv} from './timing-r1-native.mjs';

export const ECHO_PAYLOAD_BYTES=64;
export function fixedEchoPayload(rootId){
 ensure(Number.isSafeInteger(rootId)&&rootId>=0&&rootId<packet().limits.maxRootsPerCell,'ECHO_ROOT_ID');
 const buf=new Uint8Array(ECHO_PAYLOAD_BYTES);
 buf[0]=(rootId>>>24)&255;buf[1]=(rootId>>>16)&255;buf[2]=(rootId>>>8)&255;buf[3]=rootId&255;
 return buf;
}

/** Pure deterministic RPC handler for the common resource worker. */
export function createResourceWorkerHandler({generation,sampler,now,timeOrigin,memoryUsage=()=>process.memoryUsage(),send}){
 ensure(typeof generation==='string'&&generation&&sampler&&typeof now==='function'&&finite(timeOrigin)&&typeof send==='function','RESOURCE_HANDLER_CONFIG');
 let closed=false,last=0;
 const clock=()=>{const at=now();ensure(finite(at)&&at>=last,'RESOURCE_WORKER_CLOCK');last=at;return at;};
 return async function handle(message){
  try{
   if(!message||typeof message!=='object'||typeof message.type!=='string'){send({type:'worker-error',generation,reason:'MALFORMED_MESSAGE'});return;}
   if(closed){send({type:'worker-error',generation,reason:'MESSAGE_AFTER_CLOSE'});return;}
   if(message.type==='init'){
    const preflightSample=await sampler.sample({tickOffsetMs:0,preflight:true});
    send({type:'ready',generation,workerTimeOrigin:timeOrigin,atWorker:clock(),preflightSample});
   }else if(message.type==='sample'){
    ensure(Number.isSafeInteger(message.rpcId)&&message.rpcId>0,'RESOURCE_RPC_ID');
    const sample=await sampler.sample({tickOffsetMs:message.tickOffsetMs,preflight:false});
    send({type:'resource-sample',generation,rpcId:message.rpcId,workerTimeOrigin:timeOrigin,atWorker:clock(),sample});
   }else if(message.type==='memory'){
    ensure(Number.isSafeInteger(message.rpcId)&&message.rpcId>0,'MEMORY_RPC_ID');
    const mem=memoryUsage();
    send({type:'worker-memory',generation,rpcId:message.rpcId,workerTimeOrigin:timeOrigin,atWorker:clock(),heapUsedMiB:mem.heapUsed/1048576,rssMiB:mem.rss/1048576});
   }else if(message.type==='close'){
    ensure(Number.isSafeInteger(message.rpcId)&&message.rpcId>0,'CLOSE_RPC_ID');
    closed=true;
    const cleanup=await sampler.close();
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
export function createEchoWorkerHandler({generation,now,timeOrigin,send}){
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

/**
 * Physical Node worker_threads endpoint.
 * Explicitly refuses physical Worker creation unless receipt grants physical authorization.
 */
export class NodeWorkerEndpoint {
 constructor({role,generation,receipt,workerScriptUrl,systemRoot=process.env.SystemRoot??'C:/Windows',platform=process.platform}){
  ensure(['resource','echo'].includes(role)&&typeof generation==='string'&&generation&&workerScriptUrl instanceof URL,'NODE_WORKER_CONFIG');
  authorization(receipt,{physical:true});
  this.role=role;this.generation=generation;this.receipt=receipt;this.workerScriptUrl=workerScriptUrl;this.systemRoot=systemRoot;this.platform=platform;
  this.synthetic=false;this.worker=null;this.waiters=new Map();this.nextRpcId=0;this.closed=false;this.exited=false;this.lateMessages=0;this.onMessage=null;
 }
 waitKey(key,timeoutMs=packet().limits.ownedCleanupMs){
  ensure(!this.waiters.has(key),'DUPLICATE_WORKER_WAITER');
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{this.waiters.delete(key);reject(new Error('TIMING_R1_WORKER_RPC_TIMEOUT_'+key));},timeoutMs);
   this.waiters.set(key,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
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
 async close(){
  if(!this.worker)return {closed:true,exited:true,unresolvedRpc:0,lateMessages:this.lateMessages};
  let reply=null;
  try{
   const rpcId=++this.nextRpcId;
   const p=this.waitKey(`closed:${rpcId}`,packet().limits.ownedCleanupMs);
   this.closed=true;
   this.worker.postMessage({type:'close',rpcId});
   reply=await p;
  }finally{
   await this.terminate();
  }
  return {closed:true,exited:this.exited,unresolvedRpc:this.waiters.size,lateMessages:this.lateMessages,reply};
 }
 async terminate(){
  this.closed=true;
  for(const w of this.waiters.values())w.reject(new Error('TIMING_R1_WORKER_TERMINATED'));
  this.waiters.clear();
  if(this.worker&&!this.exited)await this.worker.terminate();
  this.exited=true;
 }
}

/** Deterministic in-process synthetic worker endpoint for unit/fault testing (never spawns OS threads). */
export class SyntheticWorkerEndpoint {
 constructor({role,generation,handler,deliver=(fn)=>queueMicrotask(fn),setTimer=setTimeout,clearTimer=clearTimeout,onRawSend=null}){
  ensure(['resource','echo'].includes(role)&&typeof generation==='string'&&generation&&typeof handler==='function','SYNTHETIC_WORKER_CONFIG');
  this.role=role;this.generation=generation;this.handler=handler;this.deliver=deliver;this.setTimer=setTimer;this.clearTimer=clearTimer;this.onRawSend=onRawSend;
  this.synthetic=true;this.started=false;this.closed=false;this.terminated=false;this.waiters=new Map();this.nextRpcId=0;this.lateMessages=0;this.onMessage=null;
 }
 emit(message){
  this.deliver(()=>{
   if(this.terminated&&message?.type!=='closed'){this.lateMessages++;this.onMessage?.({type:'late-after-close',role:this.role,generation:this.generation,originalType:message?.type??null});return;}
   if(this.closed&&message?.type!=='closed'){this.lateMessages++;this.onMessage?.({type:'late-after-close',role:this.role,generation:this.generation,originalType:message?.type??null});return;}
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
   const timer=this.setTimer(()=>{this.waiters.delete(key);reject(new Error('TIMING_R1_WORKER_RPC_TIMEOUT_'+key));},timeoutMs);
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
  const p=this.waitKey(`${expectedReply}:${rpcId}`,timeoutMs);
  void this.handler({type,rpcId,...payload});
  return p;
 }
 sendEcho(rootId,payload){
  ensure(this.role==='echo'&&this.started&&!this.closed,'ECHO_SEND_STATE');
  if(this.onRawSend){this.onRawSend({type:'echo-request',generation:this.generation,rootId,payload});return;}
  void this.handler({type:'echo-request',generation:this.generation,rootId,payload});
 }
 async close(){
  if(!this.started)return {closed:true,exited:true,unresolvedRpc:0,lateMessages:this.lateMessages};
  let reply=null;
  try{
   const rpcId=++this.nextRpcId;
   const p=this.waitKey(`closed:${rpcId}`,packet().limits.ownedCleanupMs);
   this.closed=true;
   void this.handler({type:'close',rpcId});
   reply=await p;
  }finally{
   await this.terminate();
  }
  return {closed:true,exited:this.terminated,unresolvedRpc:this.waiters.size,lateMessages:this.lateMessages,reply};
 }
 async terminate(){
  this.closed=true;
  this.terminated=true;
  for(const w of this.waiters.values())w.reject(new Error('TIMING_R1_WORKER_TERMINATED'));
  this.waiters.clear();
 }
}

export function createPhysicalWorkers({cell,runId,receipt,systemRoot,platform}){
 authorization(receipt,{physical:true});
 const suffix=`${runId}-${cell.position}`;
 const resource=new NodeWorkerEndpoint({role:'resource',generation:`resource-${suffix}`,receipt,workerScriptUrl:new URL('./timing-r1-resource-worker.mjs',import.meta.url),systemRoot,platform});
 const echo=new NodeWorkerEndpoint({role:'echo',generation:`echo-${suffix}`,receipt,workerScriptUrl:new URL('./timing-r1-echo-worker.mjs',import.meta.url),systemRoot,platform});
 return {resource,echo,parentTimeOrigin:performance.timeOrigin};
}

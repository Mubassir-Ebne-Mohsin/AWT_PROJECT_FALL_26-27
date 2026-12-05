import {performance} from 'node:perf_hooks';
import {authorization,ensure,finite,packet} from './timing-r1-core.mjs';
import {ParentContainmentCoordinatorV3,isVerifiedExitProof,validateFixedPowerSpec} from './timing-r1-native-v3.mjs';
import {Win32JobBrokerClientV2,Win32JobContainmentBackendV2,assertWin32ContainmentV4Approval} from './timing-r1-win32-broker-adapter-v2.mjs';

const clock=()=>performance.now();
const MAX_PORT_BYTES=8192;
const safePost=(port,message)=>{try{port.postMessage(message);return true;}catch{return false;}};
const size=message=>{try{return Buffer.byteLength(JSON.stringify(message),'utf8');}catch{return Infinity;}};

export function boundedResourceDeadlineV4(requested,{now,timeOrigin,cutoffEpoch=null}){
 ensure(requested===null||finite(requested),'RESOURCE_REQUEST_DEADLINE');
 const at=timeOrigin+now();
 ensure(requested===null||requested>at,'RESOURCE_REQUEST_DEADLINE_EXPIRED');
 const cutoffs=[requested,cutoffEpoch,at+5000].filter(finite);
 return Math.min(...cutoffs);
}

/** One parent-owned broker, reused by both samplers, never spawned in a worker. */
export class TimingBrokerSessionV4 {
 constructor({receipt,containmentReceipt,kind='physical',generation,now=clock,timeOrigin=performance.timeOrigin,brokerFactory=null}={}){
  ensure(['physical','synthetic'].includes(kind),'SESSION_KIND');
  authorization(receipt,{physical:kind==='physical'});
  assertWin32ContainmentV4Approval(containmentReceipt,{mode:'power-query'});
  ensure(typeof generation==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(generation)&&typeof now==='function'&&finite(timeOrigin),'SESSION_CONFIG');
  ensure(!brokerFactory||kind==='synthetic','PHYSICAL_BROKER_FACTORY_FORBIDDEN');
  ensure(kind!=='synthetic'||typeof brokerFactory==='function','SYNTHETIC_BROKER_FACTORY_REQUIRED');
  this.kind=kind;this.generation=generation;this.now=now;this.timeOrigin=timeOrigin;
  this.broker=brokerFactory?brokerFactory():new Win32JobBrokerClientV2({receipt:containmentReceipt,mode:'power-query',now,timeOrigin});
  this.backend=new Win32JobContainmentBackendV2({brokerClient:this.broker});
  this.coordinator=new ParentContainmentCoordinatorV3({backend:this.backend,receipt,kind,now,timeOrigin});
  // V4 boundary adapts proof/output handling without changing the frozen backend.
  const originalLaunch=this.backend.launchContained.bind(this.backend);
  this.backend.launchContained=async(spec,onChunk,opts={})=>{
   let registeredBinding=null;
   const wrappedPreResume=typeof opts.onPreResume==='function'
    ?async binding=>{
     const res=await opts.onPreResume(binding);
     registeredBinding={scopeId:opts.scopeId,containerId:binding?.containerId??null,pid:binding?.pid??null,identityToken:binding?.identityToken??null};
     return res;
    }
    :opts.onPreResume;
   const launched=await originalLaunch(spec,onChunk,{...opts,onPreResume:wrappedPreResume,onRollback:info=>{
    const existing=this.coordinator.containers.get(opts.scopeId);
    if(
     existing&&
     registeredBinding&&
     info?.scopeId===opts.scopeId&&
     typeof info?.containerId==='string'&&
     existing.containerId===info.containerId&&
     existing.containerId===registeredBinding.containerId&&
     existing.pid===info.pid&&
     existing.pid===registeredBinding.pid&&
     existing.identityToken===registeredBinding.identityToken&&
     info?.rolledBack===true&&
     info?.verified===true&&
     isVerifiedExitProof(info.proof)
    ){
     this.coordinator.unregisterVerified(opts.scopeId,info.proof);
    }
    opts.onRollback?.(info);
   }});
   const completion=launched.completion.then(value=>{ensure(value?.outputBudgetExceeded!==true,'QUERY_OUTPUT_BUDGET');return value;});
   void completion.catch(()=>{});
   return {...launched,completion};
  };
  this.started=false;this.startPromise=null;this.cutoffEpoch=null;this.lockPromise=null;this.shutdownPromise=null;
  this.ports=new Set();this.requests=new Set();this.faults=[];this.portSequence=0;
  let coordinatorCutoff=null;
  Object.defineProperty(this.coordinator,'cleanupDeadlineEpochMs',{
   configurable:false,get:()=>coordinatorCutoff,
   set:value=>{if(value===null)return;this.beginCleanup(value);coordinatorCutoff=this.cutoffEpoch;},
  });
  this.coordinator.attachPort=port=>this.attachWorkerPort(port);
  this.coordinator.brokerSessionV4=this;
 }
 async start(){
  if(!this.startPromise)this.startPromise=(async()=>{
   this.broker.start();this.started=true;
   try{return await this.broker.hello(this.generation);}catch(error){this.broker.destroyStdinForEof();throw error;}
  })();
  return this.startPromise;
 }
 beginCleanup(epoch){
  ensure(finite(epoch),'SESSION_CUTOFF');
  if(this.cutoffEpoch!==null){ensure(epoch===this.cutoffEpoch,'IMMUTABLE_SESSION_CUTOFF');return this.lockPromise;}
  ensure(epoch<=this.timeOrigin+this.now()+packet().limits.ownedCleanupMs,'SESSION_CUTOFF_TOO_FAR');
  this.cutoffEpoch=epoch;this.coordinator.closing=true;
  this.lockPromise=(async()=>{
   if(!this.started)return {ok:false,reason:'BROKER_NOT_STARTED'};
   const reply=await this.broker.setCleanupCutoff({cleanupDeadlineParentMs:epoch-this.timeOrigin});
   ensure(reply?.ok===true,'BROKER_CUTOFF_REFUSED');return reply;
  })();
  // Callers await the same promise before cleanup; prevent detached setter rejection.
  void this.lockPromise.catch(error=>{this.faults.push(error.message);});
  return this.lockPromise;
 }
 async close(epoch=this.cutoffEpoch??this.timeOrigin+this.now()+packet().limits.ownedCleanupMs){
  if(this.shutdownPromise)return this.shutdownPromise;
  this.shutdownPromise=(async()=>{
   let lockError=null;
   try{await this.beginCleanup(epoch);}catch(error){lockError=error.message;}
   let shutdown;
   try{shutdown=await this.broker.shutdown({cleanupDeadlineEpochMs:this.cutoffEpoch,now:this.now,timeOrigin:this.timeOrigin,timeoutMs:5000});}
   catch(error){shutdown={ok:false,inBudgetVerified:false,reason:error.message};this.broker.destroyStdinForEof();}
   for(const port of this.ports){try{port.close();}catch{}}this.ports.clear();
   const complete=Boolean(!lockError&&shutdown.inBudgetVerified===true&&this.now()+this.timeOrigin<this.cutoffEpoch&&this.coordinator.unresolvedCount()===0&&this.backend.unresolvedRollbacks.length===0&&this.faults.length===0&&this.requests.size===0);
   return {cleanupComplete:complete,cutoffEpoch:this.cutoffEpoch,lockError,shutdown,
    pendingRequests:this.requests.size,unresolvedContainers:this.coordinator.unresolvedCount(),unresolvedRollbacks:[...this.backend.unresolvedRollbacks],faults:[...this.faults],
    processInventory:{parentOwnedBrokerCount:this.started?1:0,brokerPid:this.broker.pid??null,resourceWorkerBrokerCount:0},finishedParent:this.now()};
  })();return this.shutdownPromise;
 }
 attachWorkerPort(port){
  ensure(port&&typeof port.on==='function'&&typeof port.postMessage==='function','WORKER_BROKER_PORT');
  ensure(this.ports.size===0,'ONE_RESOURCE_PORT_PER_SESSION');
  this.ports.add(port);this.portSequence++;const owned=new Map();let inFlight=false;
  port.on('message',message=>{
   if(!message||!Number.isSafeInteger(message.reqId)||message.reqId<=0||size(message)>MAX_PORT_BYTES){
    this.faults.push('INVALID_WORKER_BROKER_MESSAGE');
    safePost(port,{type:'broker-response',reqId:message?.reqId,ok:false,reason:'INVALID_WORKER_BROKER_MESSAGE'});
    try{port.close();}catch{}return;
   }
   const token={};this.requests.add(token);
   void (async()=>{
    const reply=value=>safePost(port,{type:'broker-response',reqId:message.reqId,...value});
    let launchReserved=false;const unresolvedBefore=this.backend.unresolvedRollbacks.length;
    try{
     if(message.type==='broker-launch'){
      ensure(!this.coordinator.closing&&!inFlight,'RESOURCE_LAUNCH_CLOSED_OR_BUSY');
      ensure(typeof message.scopeId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(message.scopeId)&&!owned.has(message.scopeId)&&!this.coordinator.containers.has(message.scopeId),'RESOURCE_SCOPE');
      validateFixedPowerSpec(message.spec,process.env.SystemRoot??'C:/Windows');
      inFlight=true;launchReserved=true;
      const internalScope=message.scopeId;
      const launch=await this.backend.launchContained(message.spec,null,{scopeId:internalScope,
       onPreResume:binding=>{const reg=this.coordinator.registerContainer({...binding,scopeId:internalScope,role:'common',generation:this.generation});ensure(reg.ok,'PARENT_REGISTRATION_REFUSED');},
       onRollback:info=>this.coordinator.recordQuarantine(info),
      });
      const binding={scopeId:internalScope,containerId:launch.containerId,pid:launch.pid,identityToken:launch.identityToken};
      owned.set(message.scopeId,binding);
      reply({ok:true,binding,preExecutionBound:launch.preExecutionBound,survivesWorkerTermination:launch.survivesWorkerTermination});
      void launch.completion.then(value=>safePost(port,{type:'broker-completion',scopeId:message.scopeId,value}),error=>safePost(port,{type:'broker-completion',scopeId:message.scopeId,value:{exitCode:null,signal:error.message,outputBudgetExceeded:error.message.includes('QUERY_OUTPUT_BUDGET')}}));
     }else if(message.type==='broker-terminate'||message.type==='broker-verify'){
      const entry=owned.get(message.scopeId);ensure(entry&&entry.containerId===message.containerId,'RESOURCE_NOT_OWNER');
      const requested=message.requestDeadlineEpochMs;
      const cutoff=boundedResourceDeadlineV4(requested,{now:this.now,timeOrigin:this.timeOrigin,cutoffEpoch:this.cutoffEpoch});
      const opts={cleanupDeadlineEpochMs:cutoff,now:this.now,timeOrigin:this.timeOrigin};
      if(this.lockPromise)await this.lockPromise;
      if(message.type==='broker-terminate')reply({ok:true,value:await this.backend.terminateContainer(entry,opts)});
      else{
       const proof=await this.backend.verifyContainerExited(entry,opts);
       if(isVerifiedExitProof(proof)){this.coordinator.unregisterVerified(entry.scopeId,proof);owned.delete(message.scopeId);inFlight=false;}
       reply({ok:true,value:proof});
      }
     }else throw new Error('WORKER_BROKER_COMMAND_FORBIDDEN');
    }catch(error){
     if(launchReserved&&!owned.has(message.scopeId)&&!this.coordinator.containers.has(message.scopeId)&&this.backend.unresolvedRollbacks.length===unresolvedBefore)inFlight=false;
     reply({ok:false,reason:error.message});
    }
    finally{this.requests.delete(token);}
   })();
  });
  port.start?.();return port;
 }
}

/** Resource worker proxy: requests the parent's fixed workload; creates no OS broker. */
export class ResourceBrokerProxyV4 {
 constructor({port,now=clock,timeOrigin=performance.timeOrigin}={}){
  ensure(port&&typeof port.postMessage==='function','RESOURCE_PROXY_PORT');
  this.port=port;this.now=now;this.timeOrigin=timeOrigin;this.seq=0;this.pending=new Map();this.completions=new Map();this.closed=false;
  this.treeBounded=true;this.preExecutionBound=true;this.survivesWorkerTermination=true;this.kind='parent-owned-broker-v4-proxy';
  port.on('message',m=>{
   if(m?.type==='broker-response'&&this.pending.has(m.reqId)){const w=this.pending.get(m.reqId);this.pending.delete(m.reqId);w.resolve(m);}
   else if(m?.type==='broker-completion'&&this.completions.has(m.scopeId))this.completions.get(m.scopeId).resolve(m.value);
  });
  port.on('close',()=>this.close());port.start?.();
 }
 request(payload,epoch=null){
  ensure(!this.closed,'RESOURCE_PROXY_CLOSED');
  ensure(size(payload)<=MAX_PORT_BYTES,'RESOURCE_PROXY_BYTES');
  const remaining=epoch===null?5000:Math.min(5000,epoch-this.timeOrigin-this.now());
  ensure(remaining>0,'CLEANUP_ALREADY_EXPIRED');const reqId=++this.seq;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{this.pending.delete(reqId);reject(new Error('WORKER_BROKER_RPC_TIMEOUT'));},Math.max(1,Math.floor(remaining)));
   this.pending.set(reqId,{resolve:m=>{clearTimeout(timer);m.ok?resolve(m):reject(new Error(m.reason));},reject:e=>{clearTimeout(timer);reject(e);}});
   try{this.port.postMessage({...payload,reqId});}catch(error){clearTimeout(timer);this.pending.delete(reqId);reject(error);}
  });
 }
 async launchContained(spec,onChunk,{scopeId}={}){
  ensure(!this.completions.has(scopeId),'DUPLICATE_RESOURCE_SCOPE');
  let resolve;const completion=new Promise(r=>{resolve=r;});this.completions.set(scopeId,{resolve});
  try{
   const reply=await this.request({type:'broker-launch',scopeId,spec});
   return {...reply.binding,preExecutionBound:reply.preExecutionBound,survivesWorkerTermination:reply.survivesWorkerTermination,
    completion:completion.then(value=>{this.completions.delete(scopeId);ensure(value?.outputBudgetExceeded!==true,'QUERY_OUTPUT_BUDGET');if(value.stdout)onChunk?.('stdout',Buffer.from(value.stdout));if(value.stderr)onChunk?.('stderr',Buffer.from(value.stderr));return value;})};
  }catch(error){this.completions.delete(scopeId);throw error;}
 }
 async terminateContainer(entry,{cleanupDeadlineEpochMs=null,deadlineAt=null}={}){
  const cutoffs=[cleanupDeadlineEpochMs,finite(deadlineAt)?this.timeOrigin+deadlineAt:null].filter(finite);
  const epoch=cutoffs.length?Math.min(...cutoffs):null;
  return (await this.request({type:'broker-terminate',scopeId:entry.scopeId,containerId:entry.containerId,requestDeadlineEpochMs:epoch},epoch)).value;
 }
 async verifyContainerExited(entry,{cleanupDeadlineEpochMs=null,deadlineAt=null}={}){
  const cutoffs=[cleanupDeadlineEpochMs,finite(deadlineAt)?this.timeOrigin+deadlineAt:null].filter(finite);
  const epoch=cutoffs.length?Math.min(...cutoffs):null;
  return (await this.request({type:'broker-verify',scopeId:entry.scopeId,containerId:entry.containerId,requestDeadlineEpochMs:epoch},epoch)).value;
 }
 close(){if(this.closed)return;this.closed=true;for(const w of this.pending.values())w.reject(new Error('RESOURCE_PROXY_CLOSED'));this.pending.clear();for(const w of this.completions.values())w.resolve({exitCode:null,signal:'RESOURCE_PROXY_CLOSED'});this.completions.clear();try{this.port.close();}catch{}}
}

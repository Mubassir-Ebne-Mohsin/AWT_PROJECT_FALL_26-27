import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {repository,workspace} from './protocol.mjs';
import {authorization,ensure,finite,packet,resourceGate} from './timing-r1-core.mjs';
import {DeadlineTimers,TraceLedger} from './timing-r1-timers.mjs';
import {POWER_COMMAND,powerQuerySpec} from './timing-r1-host-sampler.mjs';

const execFileAsync=promisify(execFile);
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

/**
 * Explicit static allowlist of V3 timing-r1 sources, transitive local dependencies,
 * pinned readHost comparison reference, reviewed test suites and V3 verification runner.
 * Never globbed at runtime.
 */
export const TIMING_SOURCE_ALLOWLIST_V3=Object.freeze([
 'calibration/region-lab/timing-feasibility-r1.proposed.json',
 'calibration/region-lab/timing-feasibility-v3.mjs',
 'calibration/region-lab/lib/protocol.mjs',
 'calibration/region-lab/lib/pg-stability-native.mjs',
 'calibration/region-lab/lib/timing-r1-core.mjs',
 'calibration/region-lab/lib/timing-r1-timers.mjs',
 'calibration/region-lab/lib/timing-r1-host-sampler.mjs',
 'calibration/region-lab/lib/timing-r1-native-v3.mjs',
 'calibration/region-lab/lib/timing-r1-workers-v3.mjs',
 'calibration/region-lab/lib/timing-r1-resource-worker-v3.mjs',
 'calibration/region-lab/lib/timing-r1-echo-worker-v3.mjs',
 'calibration/region-lab/lib/timing-r1-collector-v3.mjs',
 'calibration/region-lab/lib/timing-r1-campaign-v3.mjs',
 'calibration/region-lab/test/timing-r1-core.test.mjs',
 'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
 'calibration/region-lab/test/timing-r1-harness-v3.test.mjs',
 'docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/run-timing-r1-harness-v3-checks.cjs',
]);

export function fileHash(file){
 return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function scrubEnv(source=process.env){
 const out={};
 for(const k of ['TEMP','TMP','SystemRoot'])if(typeof source?.[k]==='string'&&source[k])out[k]=source[k];
 return out;
}

export function timingSourcesV3(root=repository){
 const result={};
 for(const rel of TIMING_SOURCE_ALLOWLIST_V3){
  const full=path.join(root,rel);
  ensure(fs.existsSync(full),'SOURCE_MISSING_'+rel);
  result[rel]=fileHash(full);
 }
 return result;
}

export function timingRuntimeMetadata({nodeVersion=process.version,execPath=process.execPath,platform=process.platform,osRelease=os.release(),logicalCpus=os.availableParallelism?.()??os.cpus().length,hashFile=fileHash}={}){
 ensure(typeof nodeVersion==='string'&&nodeVersion&&typeof execPath==='string'&&execPath&&Number.isSafeInteger(logicalCpus)&&logicalCpus>0,'RUNTIME_METADATA');
 return {node:nodeVersion,nodeBinarySha256:hashFile(execPath),platform,osRelease,logicalCpus};
}

export function ownedTimingDirectory(root,runId){
 ensure(typeof runId==='string'&&/^timing-r1-[a-z0-9-]{1,50}$/.test(runId),'RUN_ID');
 fs.mkdirSync(root,{recursive:true});
 const realRoot=fs.realpathSync(root),dir=path.resolve(realRoot,runId);
 ensure(dir.startsWith(realRoot+path.sep),'DIRECTORY_ESCAPE');
 return dir;
}

export function assertRunRootInsideWorkspace(outputRoot,ws=workspace){
 fs.mkdirSync(outputRoot,{recursive:true});
 const realWs=fs.realpathSync(ws).toLowerCase(),realOut=fs.realpathSync(outputRoot).toLowerCase();
 ensure(realOut===realWs||realOut.startsWith(realWs+path.sep),'RUN_ROOT_LINK_ESCAPE');
}

export function validateFixedPowerSpec(spec,systemRoot){
 const expected=powerQuerySpec(systemRoot);
 ensure(
  spec&&spec.executable===expected.executable&&Array.isArray(spec.args)&&
  spec.args.length===expected.args.length&&spec.args.every((v,i)=>v===expected.args[i])&&
  spec.windowsHide===true&&spec.timeoutMs===expected.timeoutMs&&spec.maxOutputBytes===expected.maxOutputBytes,
  'FIXED_POWER_SPEC',
 );
 return expected;
}

/**
 * Verifies that a containment backend implements atomic pre-execution containment
 * (e.g. Win32 Job Object + CREATE_SUSPENDED + AssignProcessToJobObject + rollback + ResumeThread)
 * rather than post-spawn token assignment.
 */
export function isVerifiedPreExecutionBackend(backend){
 return Boolean(
  backend&&
  backend.treeBounded===true&&
  backend.preExecutionBound===true&&
  backend.survivesWorkerTermination===true&&
  typeof backend.kind==='string'&&backend.kind.length>0&&
  typeof backend.launchContained==='function'&&
  typeof backend.terminateContainer==='function'&&
  typeof backend.verifyContainerExited==='function',
 );
}

/**
 * Default physical Win32 containment backend descriptor.
 * Stock Node.js on Windows lacks built-in Win32 Job Object / CREATE_SUSPENDED APIs,
 * and adding an OS Job-Object helper process requires owner approval of the prospective
 * containment proposal (timing-feasibility-r1-win32-containment.proposed.json).
 * Therefore this default honestly fails closed rather than faking containment with a Boolean.
 */
export function defaultWin32ContainmentBackendV3(){
 return Object.freeze({
  available:false,
  treeBounded:false,
  preExecutionBound:false,
  survivesWorkerTermination:false,
  kind:'win32-job-backend-unapproved-fail-closed',
  reason:'TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE',
 });
}

export function isCleanupCutoffExpired({cleanupDeadlineEpochMs=null,deadlineAt=null,now=null,timeOrigin=null}={}){
 if(typeof now!=='function')return false;
 const current=now();
 if(!finite(current))return true;
 if(finite(deadlineAt)&&current>=deadlineAt)return true;
 if(finite(cleanupDeadlineEpochMs)&&finite(timeOrigin)&&timeOrigin+current>=cleanupDeadlineEpochMs)return true;
 return false;
}

export function isVerifiedExitProof(proof){
 return Boolean(
  proof&&
  proof.exited===true&&
  proof.verified===true&&
  proof.descendantsChecked===true&&
  proof.rootExited===true&&
  Array.isArray(proof.remainingPids)&&
  proof.remainingPids.length===0,
 );
}

async function defaultWin32TreeKill(pid,{receipt,systemRoot='C:/Windows',env,timeoutMs=2000}={}){
 authorization(receipt,{physical:true});
 const exe=path.win32.join(systemRoot,'System32/taskkill.exe');
 const clamped=Math.max(1,Math.min(2000,Math.floor(timeoutMs)));
 try{
  await execFileAsync(exe,['/PID',String(pid),'/T','/F'],{env:scrubEnv(env),windowsHide:true,timeout:clamped,maxBuffer:4096});
 }catch{
  // Never infer exit from taskkill error; verifyExited establishes final proof.
 }
}

/**
 * Real parent-owned containment coordinator wired to preflight, parent sampler,
 * campaign, and resource worker (via transferred MessageChannel port).
 * - Registers containers BEFORE child process execution resumes (rejecting registration
 *   once cleanup begins or cutoff expires so launcher rolls back without leaking).
 * - Survives forced resource-worker termination and consults the exact same immutable
 *   cleanupDeadlineEpochMs cutoff as worker cleanup.
 */
export class ParentContainmentCoordinatorV3 {
 constructor({
  backend=defaultWin32ContainmentBackendV3(),
  receipt,
  kind='physical',
  now=()=>performance.now(),
  timeOrigin=performance.timeOrigin,
 }={}){
  ensure(kind==='synthetic'||kind==='physical','COORDINATOR_KIND');
  authorization(receipt,{physical:kind==='physical'});
  ensure(typeof now==='function'&&finite(timeOrigin),'COORDINATOR_CONFIG');
  this.backend=backend;
  this.receipt=receipt;
  this.kind=kind;
  this.now=now;
  this.timeOrigin=timeOrigin;
  this.containers=new Map();
  this.quarantined=[];
  this.ports=new Set();
  this.closing=false;
  this.cleanupDeadlineEpochMs=null;
 }
 isCutoffExpired(){
  return this.cleanupDeadlineEpochMs!==null&&this.timeOrigin+this.now()>=this.cleanupDeadlineEpochMs;
 }
 registerContainer(entry){
  if(this.closing||this.isCutoffExpired()){
   return {ok:false,reason:'CLEANUP_ALREADY_STARTED'};
  }
  if(
   !entry||
   typeof entry.scopeId!=='string'||!entry.scopeId||
   typeof entry.containerId!=='string'||!entry.containerId||
   typeof entry.identityToken!=='string'||!entry.identityToken||
   !Number.isSafeInteger(entry.pid)||entry.pid<=0||
   this.containers.has(entry.scopeId)
  ){
   return {ok:false,reason:'INVALID_OR_DUPLICATE_CONTAINER'};
  }
  this.containers.set(entry.scopeId,{
   scopeId:entry.scopeId,
   containerId:entry.containerId,
   pid:entry.pid,
   identityToken:entry.identityToken,
   role:entry.role??'unknown',
   generation:entry.generation??null,
   registeredAtEpochMs:this.timeOrigin+this.now(),
  });
  return {ok:true,reason:null};
 }
 unregisterVerified(scopeId,proof){
  if(!isVerifiedExitProof(proof))return false;
  return this.containers.delete(scopeId);
 }
 recordQuarantine(info){
  this.quarantined.push({
   scopeId:info?.scopeId??null,
   containerId:info?.containerId??null,
   pid:info?.pid??null,
   rolledBack:info?.rolledBack===true,
   reason:info?.reason??'QUARANTINED_LAUNCH',
   atEpochMs:this.timeOrigin+this.now(),
  });
 }
 attachPort(port){
  ensure(port&&typeof port.on==='function'&&typeof port.postMessage==='function','CONTAINMENT_PORT');
  this.ports.add(port);
  port.on('message',msg=>{
   if(!msg||typeof msg!=='object')return;
   if(msg.type==='register-container'){
    const res=this.registerContainer(msg.entry);
    port.postMessage({type:'register-ack',reqId:msg.reqId,ok:res.ok,reason:res.reason});
   }else if(msg.type==='unregister-container'){
    const removed=this.unregisterVerified(msg.scopeId,msg.proof);
    port.postMessage({type:'unregister-ack',reqId:msg.reqId,removed});
   }else if(msg.type==='report-quarantine'){
    this.recordQuarantine(msg.info);
   }
  });
  port.start?.();
  return port;
 }
 closePorts(){
  for(const port of this.ports){
   try{port.close?.();}catch{}
  }
  this.ports.clear();
 }
 hasActiveContainers(){
  return this.containers.size>0;
 }
 unresolvedCount(){
  return this.containers.size;
 }
 unresolvedScopeIds(){
  return [...this.containers.keys()];
 }
 async terminateAndVerifyAll({
  cleanupDeadlineEpochMs,
  parentTimeOrigin=this.timeOrigin,
  now=this.now,
  setTimer,
  clearTimer,
  ledger=new TraceLedger(),
 }={}){
  ensure(finite(cleanupDeadlineEpochMs)&&finite(parentTimeOrigin)&&typeof now==='function'&&typeof setTimer==='function'&&typeof clearTimer==='function','COORDINATOR_CLEANUP_CONFIG');
  this.closing=true;
  this.cleanupDeadlineEpochMs=cleanupDeadlineEpochMs;
  const deadlineAt=Math.min(cleanupDeadlineEpochMs-parentTimeOrigin,now()+packet().limits.ownedCleanupMs);
  const results=[];
  let timedOut=false;

  for(const [scopeId,entry] of [...this.containers.entries()]){
   if(isCleanupCutoffExpired({cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin:parentTimeOrigin})){
    timedOut=true;
    results.push({scopeId,containerId:entry.containerId,pid:entry.pid,exited:false,verified:false,failure:'CLEANUP_ALREADY_EXPIRED'});
    continue;
   }
   if(!isVerifiedPreExecutionBackend(this.backend)){
    results.push({scopeId,containerId:entry.containerId,pid:entry.pid,exited:false,verified:false,failure:'NATIVE_CONTAINMENT_UNAVAILABLE'});
    continue;
   }
   let expired=false;
   const within=()=>ensure(!expired&&!isCleanupCutoffExpired({cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin:parentTimeOrigin}),'CLEANUP_ALREADY_EXPIRED');
   const timeout=deferred();
   const timers=new DeadlineTimers({now,setTimer,clearTimer,ledger,onError:error=>timeout.resolve({failure:error.message})});
   timers.arm('coord-clean-'+scopeId,'expiry',deadlineAt,()=>{expired=true;timeout.resolve({failure:'OWNED_CLEANUP_TIMEOUT'});});
   let outcome;
   try{
    outcome=await Promise.race([
     (async()=>{
      within();
      await this.backend.terminateContainer(entry,{cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin:parentTimeOrigin});
      within();
      const proof=await this.backend.verifyContainerExited(entry,{cleanupDeadlineEpochMs,deadlineAt,now,timeOrigin:parentTimeOrigin});
      within();
      return {value:proof};
     })().catch(error=>({failure:error?.message??'COORDINATOR_CLEANUP_FAILED'})),
     timeout.promise,
    ]);
   }finally{
    expired=true;
    timers.close();
   }
   const proof=outcome?.value;
   const exited=!outcome?.failure&&isVerifiedExitProof(proof);
   if(exited)this.containers.delete(scopeId);
   else if(outcome?.failure==='OWNED_CLEANUP_TIMEOUT'||outcome?.failure==='CLEANUP_ALREADY_EXPIRED')timedOut=true;
   results.push({
    scopeId,
    containerId:entry.containerId,
    pid:entry.pid,
    exited,
    verified:Boolean(proof?.verified),
    remainingPids:proof?.remainingPids??[entry.pid],
    failure:outcome?.failure??proof?.reason??(exited?null:'OWNED_TREE_REMAINS'),
   });
  }

  return {
   cleanupComplete:this.containers.size===0&&!timedOut,
   timedOut,
   cleanupDeadlineEpochMs,
   unresolvedScopeIds:this.unresolvedScopeIds(),
   quarantined:[...this.quarantined],
   results,
  };
 }
}

/**
 * Worker-side containment bridge connected to ParentContainmentCoordinatorV3 over a
 * real transferred MessagePort. Registers every container BEFORE child resume and
 * rolls back atomically if parent registration is refused.
 */
export class WorkerContainmentBridgeV3 {
 constructor({
  port,
  backend=defaultWin32ContainmentBackendV3(),
  receipt,
  kind='physical',
  role='common',
  generation='resource-1',
  now=()=>performance.now(),
  timeOrigin=performance.timeOrigin,
  setTimer=setTimeout,
  clearTimer=clearTimeout,
 }={}){
  ensure(kind==='synthetic'||kind==='physical','BRIDGE_KIND');
  authorization(receipt,{physical:kind==='physical'});
  ensure(port&&typeof port.on==='function'&&typeof port.postMessage==='function','BRIDGE_PORT_REQUIRED');
  this.port=port;
  this.backend=backend;
  this.receipt=receipt;
  this.kind=kind;
  this.role=role;
  this.generation=generation;
  this.now=now;
  this.timeOrigin=timeOrigin;
  this.setTimer=setTimer;
  this.clearTimer=clearTimer;
  this.nextReqId=0;
  this.pending=new Map();
  this.closed=false;

  this.treeBounded=isVerifiedPreExecutionBackend(backend);
  this.preExecutionBound=this.treeBounded;
  this.survivesWorkerTermination=this.treeBounded;
  this.kindName=this.treeBounded?`bridged:${backend.kind}`:backend.kind;

  port.on('message',msg=>{
   if(!msg||typeof msg!=='object'||!msg.reqId)return;
   const waiter=this.pending.get(msg.reqId);
   if(!waiter)return;
   this.pending.delete(msg.reqId);
   waiter.resolve(msg);
  });
  port.start?.();
 }
 get kindLabel(){return this.kindName;}
 requestPort(payload,timeoutMs=2000){
  if(this.closed)return Promise.resolve({ok:false,reason:'BRIDGE_CLOSED'});
  const reqId=++this.nextReqId;
  return new Promise(resolve=>{
   const timer=this.setTimer(()=>{this.pending.delete(reqId);resolve({ok:false,reason:'PORT_ACK_TIMEOUT'});},Math.max(1,timeoutMs));
   this.pending.set(reqId,{resolve:msg=>{this.clearTimer(timer);resolve(msg);}});
   this.port.postMessage({...payload,reqId});
  });
 }
 close(){
  this.closed=true;
  for(const w of this.pending.values())w.resolve({ok:false,reason:'BRIDGE_CLOSED'});
  this.pending.clear();
  try{this.port.close?.();}catch{}
 }
 async launchContained(spec,onChunk,opts){
  ensure(isVerifiedPreExecutionBackend(this.backend),'NATIVE_CONTAINMENT_UNAVAILABLE');
  const launched=await this.backend.launchContained(spec,onChunk,{
   ...opts,
   onPreResume:async binding=>{
    const ack=await this.requestPort({
     type:'register-container',
     entry:{
      scopeId:opts.scopeId,
      containerId:binding.containerId,
      pid:binding.pid,
      identityToken:binding.identityToken,
      role:this.role,
      generation:this.generation,
     },
    });
    if(!ack?.ok){
     throw new Error('TIMING_R1_PARENT_REGISTRATION_REFUSED_'+(ack?.reason??'UNKNOWN'));
    }
   },
   onRollback:info=>{
    try{this.port.postMessage({type:'report-quarantine',info});}catch{}
   },
  });
  return launched;
 }
 terminateContainer(entry,opts){
  ensure(isVerifiedPreExecutionBackend(this.backend),'NATIVE_CONTAINMENT_UNAVAILABLE');
  return this.backend.terminateContainer(entry,opts);
 }
 async verifyContainerExited(entry,opts){
  ensure(isVerifiedPreExecutionBackend(this.backend),'NATIVE_CONTAINMENT_UNAVAILABLE');
  const proof=await this.backend.verifyContainerExited(entry,opts);
  if(isVerifiedExitProof(proof)){
   await this.requestPort({type:'unregister-container',scopeId:entry.scopeId,proof},500);
  }
  return proof;
 }
}

/**
 * Verifiable owned child-process scope (V3).
 * - Requires explicit receipt authorization before every spawn/launch entry.
 * - Rejects post-spawn-only token providers (requires atomic preExecutionBound launchContained).
 * - Rolls back / quarantines bind or registration failures without leaking newly spawned processes.
 * - Consults immutable cleanupDeadlineEpochMs before every kill/verify action.
 * - Real default proof path without verified containment fails closed (never invents exit proof).
 */
export async function createOwnedChildScopeV3(spec,onChunk,{
 kind='physical',
 receipt,
 synthetic=false,
 scopeId,
 systemRoot='C:/Windows',
 platform=process.platform,
 env=process.env,
 spawnFn,
 killTreeFn=null,
 containment=null,
 coordinator=null,
 role='common',
 generation=null,
 cleanupDeadlineEpochMs=null,
 now=()=>performance.now(),
 timeOrigin=performance.timeOrigin,
}={}){
 ensure(kind==='synthetic'||kind==='physical','OWNED_SCOPE_KIND');
 authorization(receipt,{physical:kind==='physical'});
 ensure(typeof scopeId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(scopeId)&&typeof onChunk==='function','OWNED_SCOPE_CONFIG');

 const expected=validateFixedPowerSpec(spec,systemRoot);
 const scrubbed=scrubEnv(env);

 // Reject partial/post-spawn containment backends that try to bind only after ordinary spawn.
 if(containment!==null&&containment!==undefined&&!isVerifiedPreExecutionBackend(containment)){
  if(containment.reason==='TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE'||containment.available===false){
   ensure(false,'NATIVE_CONTAINMENT_UNAVAILABLE');
  }
  ensure(false,'PRE_EXECUTION_CONTAINMENT_REQUIRED');
 }

 const verifiedBackend=isVerifiedPreExecutionBackend(containment);

 if(verifiedBackend){
  if(isCleanupCutoffExpired({cleanupDeadlineEpochMs,now,timeOrigin})){
   ensure(false,'CLEANUP_ALREADY_EXPIRED');
  }
  let rolledBack=false;
  let launched;
  try{
   launched=await containment.launchContained(expected,onChunk,{
    scopeId,
    env:scrubbed,
    systemRoot,
    platform,
    cleanupDeadlineEpochMs,
    now,
    timeOrigin,
    onPreResume:coordinator
     ?async binding=>{
      const reg=coordinator.registerContainer({
       scopeId,
       containerId:binding.containerId,
       pid:binding.pid,
       identityToken:binding.identityToken,
       role,
       generation,
      });
      if(!reg.ok)throw new Error('TIMING_R1_PARENT_REGISTRATION_REFUSED_'+reg.reason);
     }
     :undefined,
    onRollback:info=>{
     rolledBack=info?.rolledBack===true;
     coordinator?.recordQuarantine({...info,scopeId,rolledBack});
    },
   });
  }catch(error){
   if(!rolledBack){
    coordinator?.recordQuarantine({scopeId,rolledBack:false,reason:error?.message??'CONTAINED_LAUNCH_FAILED'});
   }
   throw new Error('TIMING_R1_CONTAINED_LAUNCH_ROLLBACK:'+(error?.message??'FAILED'));
  }

  ensure(
   launched&&
   launched.preExecutionBound===true&&
   launched.survivesWorkerTermination===true&&
   Number.isSafeInteger(launched.pid)&&launched.pid>0&&
   typeof launched.containerId==='string'&&launched.containerId.length>0&&
   typeof launched.identityToken==='string'&&launched.identityToken.length>0&&
   typeof launched.completion?.then==='function',
   'CONTAINED_LAUNCH_CONTRACT',
  );

  const entry={
   scopeId,
   containerId:launched.containerId,
   pid:launched.pid,
   identityToken:launched.identityToken,
   role,
   generation,
  };

  return {
   scopeId,
   pid:launched.pid,
   containerId:launched.containerId,
   identityToken:launched.identityToken,
   treeBounded:true,
   preExecutionBound:true,
   survivesWorkerTermination:true,
   containmentKind:containment.kindLabel??containment.kind,
   completion:launched.completion,
   async terminateOwnedTree({cleanupDeadlineEpochMs:cutoff=null,deadlineAt=null,now:n=now,timeOrigin:orig=timeOrigin}={}){
    if(isCleanupCutoffExpired({cleanupDeadlineEpochMs:cutoff,deadlineAt,now:n,timeOrigin:orig})){
     return {executed:false,reason:'CLEANUP_ALREADY_EXPIRED'};
    }
    await containment.terminateContainer(entry,{cleanupDeadlineEpochMs:cutoff,deadlineAt,now:n,timeOrigin:orig});
    return {executed:true,reason:null};
   },
   async verifyExited({cleanupDeadlineEpochMs:cutoff=null,deadlineAt=null,now:n=now,timeOrigin:orig=timeOrigin}={}){
    if(isCleanupCutoffExpired({cleanupDeadlineEpochMs:cutoff,deadlineAt,now:n,timeOrigin:orig})){
     return {exited:false,verified:false,rootExited:false,descendantsChecked:false,remainingPids:[entry.pid],reason:'CLEANUP_ALREADY_EXPIRED'};
    }
    const proof=await containment.verifyContainerExited(entry,{cleanupDeadlineEpochMs:cutoff,deadlineAt,now:n,timeOrigin:orig});
    ensure(
     proof&&
     typeof proof.exited==='boolean'&&
     typeof proof.verified==='boolean'&&
     typeof proof.descendantsChecked==='boolean'&&
     typeof proof.rootExited==='boolean'&&
     Array.isArray(proof.remainingPids)&&
     proof.remainingPids.every(p=>Number.isSafeInteger(p)&&p>0),
     'OWNED_EXIT_PROOF',
    );
    const confirmed=isVerifiedExitProof(proof);
    const remainingPids=confirmed?[]:(proof.remainingPids.length?proof.remainingPids:[entry.pid]);
    if(confirmed&&coordinator)coordinator.unregisterVerified(scopeId,proof);
    return {
     exited:confirmed,
     verified:proof.verified===true&&proof.descendantsChecked===true,
     rootExited:proof.rootExited===true,
     descendantsChecked:proof.descendantsChecked===true,
     remainingPids,
     reason:confirmed?null:(proof.reason??'DESCENDANT_PROOF_FAILED'),
    };
   },
  };
 }

 // No verified pre-execution backend supplied: physical mode ALWAYS fails closed BEFORE spawning.
 if(kind==='physical'){
  ensure(false,'NATIVE_CONTAINMENT_UNAVAILABLE');
 }
 ensure(synthetic===true&&typeof spawnFn==='function'&&spawnFn!==spawn,'SYNTHETIC_SPAWN_REQUIRED');

 const child=spawnFn(expected.executable,expected.args,{env:scrubbed,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
 ensure(child&&Number.isSafeInteger(child.pid)&&child.pid>0&&typeof child.kill==='function'&&child.stdout&&child.stderr,'OWNED_CHILD_HANDLE');

 let rootClosed=false,rootExited=false,settled=false,lastError=null;
 const done=deferred();
 const settle=payload=>{if(settled)return;settled=true;done.resolve(payload);};

 child.stdout.on('data',chunk=>onChunk('stdout',chunk));
 child.stderr.on('data',chunk=>onChunk('stderr',chunk));
 child.on('error',error=>{
  lastError=error?.code??error?.message??'SPAWN_ERROR';
  settle({exitCode:null,signal:null,error:lastError});
 });
 child.on('exit',(exitCode,signal)=>{
  rootExited=true;
  if(rootClosed)settle({exitCode,signal:signal??null});
 });
 child.on('close',(exitCode,signal)=>{
  rootClosed=true;
  rootExited=true;
  settle({exitCode,signal:signal??null});
 });

 return {
  scopeId,
  pid:child.pid,
  containerId:null,
  identityToken:null,
  treeBounded:false,
  preExecutionBound:false,
  survivesWorkerTermination:false,
  containmentKind:'unverified-default-fail-closed',
  completion:done.promise,
  async terminateOwnedTree({cleanupDeadlineEpochMs:cutoff=null,deadlineAt=null,now:n=now,timeOrigin:orig=timeOrigin}={}){
   if(isCleanupCutoffExpired({cleanupDeadlineEpochMs:cutoff,deadlineAt,now:n,timeOrigin:orig})){
    return {executed:false,reason:'CLEANUP_ALREADY_EXPIRED'};
   }
   if(platform==='win32'&&typeof killTreeFn==='function'){
    const remaining=finite(deadlineAt)&&typeof n==='function'?Math.max(1,deadlineAt-n()):2000;
    await killTreeFn(child.pid,{receipt,systemRoot,env:scrubbed,ownedHandle:child,rootClosed,rootExited,timeoutMs:remaining});
   }else if(kind==='physical'&&platform==='win32'){
    await defaultWin32TreeKill(child.pid,{receipt,systemRoot,env:scrubbed});
   }
   if(isCleanupCutoffExpired({cleanupDeadlineEpochMs:cutoff,deadlineAt,now:n,timeOrigin:orig})){
    return {executed:true,reason:'CLEANUP_ALREADY_EXPIRED'};
   }
   if(!rootExited){
    try{child.kill();}catch{}
   }
   return {executed:true,reason:null};
  },
  async verifyExited({cleanupDeadlineEpochMs:cutoff=null,deadlineAt=null,now:n=now,timeOrigin:orig=timeOrigin}={}){
   if(isCleanupCutoffExpired({cleanupDeadlineEpochMs:cutoff,deadlineAt,now:n,timeOrigin:orig})){
    return {exited:false,verified:false,rootClosed,rootExited,descendantsChecked:false,remainingPids:[child.pid],reason:'CLEANUP_ALREADY_EXPIRED'};
   }
   const reason=lastError&&!rootExited&&!rootClosed?'ERROR_NOT_EXIT':'DESCENDANT_PROOF_UNAVAILABLE';
   return {exited:false,verified:false,rootClosed,rootExited,descendantsChecked:false,remainingPids:[child.pid],reason};
  },
 };
}

/**
 * Guarded host sampler V3 enforcing:
 * - Atomic pre-execution containment via createOwnedChildScopeV3 + ParentContainmentCoordinatorV3 / WorkerContainmentBridgeV3.
 * - Immutable cleanupDeadlineEpochMs propagation across close(), active perform(), and cleanupScope().
 * - Immediate refusal before starting any kill/verify action once cutoff is reached.
 */
export class GuardedHostSamplerV3 {
 constructor({
  kind='physical',
  receipt,
  dependencies=null,
  containment=defaultWin32ContainmentBackendV3(),
  coordinator=null,
  platform=process.platform,
  systemRoot=process.env.SystemRoot??'C:/Windows',
  now=()=>performance.now(),
  timeOrigin=performance.timeOrigin,
  setTimer=setTimeout,
  clearTimer=clearTimeout,
  role='common',
  generation='resource-1',
  ledger=new TraceLedger(),
  nativeHooks={},
 }){
  ensure(kind==='synthetic'||kind==='physical','SAMPLER_KIND');
  authorization(receipt,{physical:kind==='physical'});
  ensure(typeof now==='function'&&finite(timeOrigin)&&typeof setTimer==='function'&&typeof clearTimer==='function'&&['common','parent'].includes(role)&&typeof generation==='string'&&generation,'SAMPLER_CONFIG');

  this.mode=kind;
  this.receipt=receipt;
  this.coordinator=coordinator;
  let seq=0;
  if(kind==='synthetic'){
   ensure(dependencies?.synthetic===true&&typeof dependencies.readMemory==='function'&&typeof dependencies.startOwnedQuery==='function','SAMPLER_SYNTHETIC_ONLY');
   this.readMem=dependencies.readMemory;
   this.startQuery=dependencies.startOwnedQuery;
  }else{
   ensure(isVerifiedPreExecutionBackend(containment),'NATIVE_CONTAINMENT_UNAVAILABLE');
   this.readMem=nativeHooks.readMemory??(()=>({availableMiB:os.freemem()/1048576,logicalCpus:os.availableParallelism?.()??os.cpus().length}));
   this.startQuery=(spec,onChunk)=>createOwnedChildScopeV3(spec,onChunk,{
    kind:'physical',
    receipt,
    scopeId:`${generation}-q${++seq}`,
    systemRoot,
    platform,
    env:nativeHooks.env??process.env,
    containment,
    coordinator,
    role,
    generation,
    cleanupDeadlineEpochMs:this.closeDeadlineEpochMs,
    now:()=>this.clock(),
    timeOrigin,
   });
  }
  Object.assign(this,{platform,systemRoot,now,timeOrigin,setTimer,clearTimer,role,generation,ledger});
  this.last=0;this.closed=false;this.closeDeadline=null;this.closeDeadlineEpochMs=null;this.active=null;this.seenTicks=new Set();this.scopes=new Map();this.results=[];this.faults=new Set();this.initialPower=undefined;this.unverifiedQueries=0;
 }
 clock(){const at=this.now();ensure(finite(at)&&at>=this.last,'HOST_CLOCK');this.last=at;return at;}
 record(record){this.ledger.append({...record,role:this.role,generation:this.generation});}
 getFaults(){return [...this.faults];}
 getUnresolvedScopeIds(){return [...this.scopes.keys()];}
 getResults(){return structuredClone(this.results);}
 sample({tickOffsetMs,preflight=false}){
  ensure(!this.closed,'SAMPLER_CLOSED');ensure(Number.isInteger(tickOffsetMs)&&tickOffsetMs>=0&&tickOffsetMs<=14000&&tickOffsetMs%1000===0,'HOST_TICK');ensure(preflight?this.initialPower===undefined&&tickOffsetMs===0:this.initialPower!==undefined,'PREFLIGHT_REQUIRED');
  if(this.seenTicks.has(tickOffsetMs)){this.faults.add('DUPLICATE_TICK');ensure(false,'DUPLICATE_TICK');}this.seenTicks.add(tickOffsetMs);
  if(this.active){this.faults.add('SAMPLER_OVERLAP');this.record({type:'skipped-tick',tickOffsetMs,at:this.clock()});ensure(false,'SAMPLER_OVERLAP');}
  const op={stop:deferred(),finished:null};this.active=op;op.finished=this.perform(op,{tickOffsetMs,preflight}).finally(()=>{if(this.active===op)this.active=null;});return op.finished;
 }
 async boundedUntil(promise,deadlineAt,code){
  const remaining=deadlineAt-this.clock();
  if(remaining<=0)return {failure:code};
  const timeout=deferred(),timers=new DeadlineTimers({now:()=>this.clock(),setTimer:this.setTimer,clearTimer:this.clearTimer,ledger:this.ledger,onError:error=>timeout.resolve({failure:error.message})});
  timers.arm('host-v3-bound-'+code,'expiry',deadlineAt,()=>timeout.resolve({failure:code}));
  try{return await Promise.race([Promise.resolve(promise).then(value=>({value}),error=>({failure:error?.message??code})),timeout.promise]);}finally{timers.close();}
 }
 verifyHandle(scope){
  ensure(
   scope&&Number.isSafeInteger(scope.pid)&&scope.pid>0&&
   typeof scope.scopeId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(scope.scopeId)&&
   scope.treeBounded===true&&scope.preExecutionBound===true&&scope.survivesWorkerTermination===true&&
   typeof scope.completion?.then==='function'&&
   typeof scope.terminateOwnedTree==='function'&&
   typeof scope.verifyExited==='function'&&
   !this.scopes.has(scope.scopeId),
   'OWNED_QUERY_CONTRACT',
  );
 }
 effectiveCleanupDeadline({deadlineAt=null,cleanupDeadlineEpochMs=null}={}){
  const nowAt=this.clock();
  let limit=nowAt+packet().limits.ownedCleanupMs;
  if(finite(cleanupDeadlineEpochMs)){
   limit=Math.min(limit,cleanupDeadlineEpochMs-this.timeOrigin);
  }
  if(finite(deadlineAt)){
   limit=Math.min(limit,deadlineAt);
  }
  if(finite(this.closeDeadline)){
   limit=Math.min(limit,this.closeDeadline);
  }
  if(finite(this.closeDeadlineEpochMs)){
   limit=Math.min(limit,this.closeDeadlineEpochMs-this.timeOrigin);
  }
  return limit;
 }
 markExpiredClose({deadlineAt=null,cleanupDeadlineEpochMs=null}={}){
  this.closed=true;
  const eff=this.effectiveCleanupDeadline({deadlineAt,cleanupDeadlineEpochMs});
  this.closeDeadline=eff;
  if(finite(cleanupDeadlineEpochMs))this.closeDeadlineEpochMs=cleanupDeadlineEpochMs;
  if(this.active)this.active.stop.resolve({failure:'CLEANUP_ALREADY_EXPIRED'});
 }
 async cleanupScope(scope,force,{deadlineAt=null,cleanupDeadlineEpochMs=null}={}){
  const cutoffEpoch=cleanupDeadlineEpochMs??this.closeDeadlineEpochMs;
  const deadline=this.effectiveCleanupDeadline({deadlineAt,cleanupDeadlineEpochMs:cutoffEpoch});
  if(isCleanupCutoffExpired({cleanupDeadlineEpochMs:cutoffEpoch,deadlineAt:deadline,now:()=>this.clock(),timeOrigin:this.timeOrigin})){
   this.record({type:'query-cleanup',scopeId:scope.scopeId,pid:scope.pid,forced:force,exited:false,at:this.clock(),failure:'CLEANUP_ALREADY_EXPIRED'});
   return {exited:false,forced:force,failure:'CLEANUP_ALREADY_EXPIRED'};
  }
  let forced=force,expired=false;
  const within=()=>ensure(!expired&&!isCleanupCutoffExpired({cleanupDeadlineEpochMs:cutoffEpoch,deadlineAt:deadline,now:()=>this.clock(),timeOrigin:this.timeOrigin}),'CLEANUP_ALREADY_EXPIRED');
  const proofValid=p=>Boolean(p&&typeof p.exited==='boolean'&&Array.isArray(p.remainingPids)&&p.remainingPids.every(x=>Number.isSafeInteger(x)&&x>0));
  const callOpts=()=>({cleanupDeadlineEpochMs:cutoffEpoch,deadlineAt:deadline,now:()=>this.clock(),timeOrigin:this.timeOrigin});
  const result=await this.boundedUntil((async()=>{
   within();
   if(forced)await scope.terminateOwnedTree(callOpts());
   within();
   let proof=await scope.verifyExited(callOpts());
   within();
   ensure(proofValid(proof),'EXIT_PROOF');
   if(!isVerifiedExitProof(proof)){
    if(!forced){
     within();
     forced=true;
     await scope.terminateOwnedTree(callOpts());
     within();
     proof=await scope.verifyExited(callOpts());
     within();
     ensure(proofValid(proof),'EXIT_PROOF');
    }
   }
   return proof;
  })(),deadline,'OWNED_CLEANUP_TIMEOUT');
  expired=true;
  const exited=!result.failure&&isVerifiedExitProof(result.value);
  if(exited){
   this.scopes.delete(scope.scopeId);
   this.coordinator?.unregisterVerified(scope.scopeId,result.value);
  }
  this.record({type:'query-cleanup',scopeId:scope.scopeId,pid:scope.pid,forced,exited,at:this.clock(),failure:result.failure??result.value?.reason??null});
  return {exited,forced,failure:result.failure??(exited?null:(result.value?.reason??'OWNED_TREE_REMAINS'))};
 }
 async perform(op,{tickOffsetMs,preflight}){
  const sample={role:this.role,generation:this.generation,tickOffsetMs,preflight,callStart:this.clock(),callEnd:null,memoryCapturedAt:null,availableMiB:null,logicalCpus:null,acPower:null,valid:false,reasons:[],cleanupComplete:true,scopeId:null,pid:null};let scope=null,cleaned=false,terminal=false,stdout='',bytes=0,queryFailure=null;
  const fail=reason=>{if(!sample.reasons.includes(reason))sample.reasons.push(reason);};
  try{
   sample.memoryCapturedAt=this.clock();const memory=this.readMem();ensure(memory&&finite(memory.availableMiB)&&Number.isSafeInteger(memory.logicalCpus)&&memory.logicalCpus>0,'HOST_MEMORY');sample.availableMiB=memory.availableMiB;sample.logicalCpus=memory.logicalCpus;this.record({type:'memory-capture',tickOffsetMs,at:sample.memoryCapturedAt,availableMiB:sample.availableMiB,logicalCpus:sample.logicalCpus});
   const initialGate=resourceGate({...memory,acPower:null},{during:!preflight});for(const reason of initialGate.reasons)if(reason!=='power')fail(reason);
   if(!sample.reasons.length&&this.platform==='win32'){
    const rejectQuery=reason=>{queryFailure??=reason;op.stop.resolve({failure:reason});};
    const onChunk=(stream,chunk)=>{if(terminal){this.faults.add('LATE_QUERY_OUTPUT');return;}if(!['stdout','stderr'].includes(stream)){rejectQuery('QUERY_STREAM');return;}if(!Buffer.isBuffer(chunk)&&typeof chunk!=='string'){rejectQuery('QUERY_CHUNK');return;}const data=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);bytes+=data.length;if(bytes>packet().limits.powerQueryOutputBytes){rejectQuery('QUERY_OUTPUT_BUDGET');return;}if(stream==='stdout')stdout+=data.toString('utf8');};
    sample.cleanupComplete=false;this.unverifiedQueries++;scope=await this.startQuery(powerQuerySpec(this.systemRoot),onChunk);this.verifyHandle(scope);this.unverifiedQueries--;this.scopes.set(scope.scopeId,scope);sample.scopeId=scope.scopeId;sample.pid=scope.pid;this.record({type:'query-start',tickOffsetMs,at:this.clock(),scopeId:scope.scopeId,pid:scope.pid});
    const hostDeadline=sample.callStart+packet().limits.hostCallDeadlineMs;
    const boundedDeadline=finite(this.closeDeadline)?Math.min(hostDeadline,this.closeDeadline):hostDeadline;
    const outcome=await this.boundedUntil(Promise.race([scope.completion.then(value=>({completion:value})),op.stop.promise]),boundedDeadline,'HOST_QUERY_TIMEOUT');
    if(outcome.failure)fail(outcome.failure);else if(outcome.value?.failure)fail(outcome.value.failure);else if(outcome.value?.completion?.exitCode!==0)fail('HOST_QUERY_FAILED');else{const value=stdout.trim();sample.acPower=/^online$/i.test(value)?true:/^offline$/i.test(value)?false:null;}
    if(queryFailure)fail(queryFailure);terminal=true;const cleanup=await this.cleanupScope(scope,sample.reasons.length>0,{deadlineAt:this.closeDeadline,cleanupDeadlineEpochMs:this.closeDeadlineEpochMs});cleaned=true;sample.cleanupComplete=cleanup.exited;if(cleanup.failure)fail(cleanup.failure);if(cleanup.forced)fail('OWNED_QUERY_TERMINATED');
   }
  }catch(error){fail(error.message);terminal=true;if(scope&&!cleaned&&this.scopes.get(scope.scopeId)===scope){const cleanup=await this.cleanupScope(scope,true,{deadlineAt:this.closeDeadline,cleanupDeadlineEpochMs:this.closeDeadlineEpochMs}).catch(()=>({exited:false}));sample.cleanupComplete=cleanup.exited;cleaned=true;}}
  sample.callEnd=this.clock();if(sample.callEnd-sample.memoryCapturedAt>2000)fail('STALE_MEMORY');if(this.closed)fail('SAMPLER_CLOSED');
  const gate=resourceGate({availableMiB:sample.availableMiB,logicalCpus:sample.logicalCpus,acPower:sample.acPower},{during:!preflight,preflightPower:preflight?null:this.initialPower});for(const reason of gate.reasons)fail(reason);for(const reason of this.faults)fail(reason);if(!sample.cleanupComplete)fail('CLEANUP_INCOMPLETE');sample.powerUnverified=gate.powerUnverified;
  if(preflight)this.initialPower=sample.acPower;sample.valid=sample.reasons.length===0;this.results.push(structuredClone(sample));this.record({type:'sample-terminal',tickOffsetMs,at:sample.callEnd,valid:sample.valid,reasons:sample.reasons});return sample;
 }
 async close({deadlineAt=null,cleanupDeadlineEpochMs=null}={}){
  this.closed=true;
  const effectiveDeadline=this.effectiveCleanupDeadline({deadlineAt,cleanupDeadlineEpochMs});
  this.closeDeadline=effectiveDeadline;
  if(finite(cleanupDeadlineEpochMs))this.closeDeadlineEpochMs=cleanupDeadlineEpochMs;

  if(isCleanupCutoffExpired({cleanupDeadlineEpochMs:this.closeDeadlineEpochMs,deadlineAt:effectiveDeadline,now:()=>this.clock(),timeOrigin:this.timeOrigin})){
   if(this.active)this.active.stop.resolve({failure:'CLEANUP_ALREADY_EXPIRED'});
   return {
    closed:true,
    cleanupComplete:false,
    timedOut:true,
    expiredBeforeReceipt:true,
    effectiveDeadline,
    cleanupDeadlineEpochMs:this.closeDeadlineEpochMs,
    unverifiedQueries:this.unverifiedQueries,
    unresolvedScopeIds:[...this.scopes.keys()],
    faults:[...this.faults],
   };
  }

  let timedOut=false;
  const active=this.active;
  if(active){
   active.stop.resolve({failure:'SAMPLER_CLOSED'});
   const res=await this.boundedUntil(active.finished,effectiveDeadline,'SAMPLER_CLOSE_TIMEOUT');
   if(res.failure==='SAMPLER_CLOSE_TIMEOUT')timedOut=true;
  }
  for(const scope of [...this.scopes.values()]){
   if(isCleanupCutoffExpired({cleanupDeadlineEpochMs:this.closeDeadlineEpochMs,deadlineAt:effectiveDeadline,now:()=>this.clock(),timeOrigin:this.timeOrigin})){
    timedOut=true;
    break;
   }
   const res=await this.cleanupScope(scope,true,{deadlineAt:effectiveDeadline,cleanupDeadlineEpochMs:this.closeDeadlineEpochMs});
   if(res.failure==='OWNED_CLEANUP_TIMEOUT'||res.failure==='CLEANUP_ALREADY_EXPIRED')timedOut=true;
  }
  const cleanupComplete=!timedOut&&this.scopes.size===0&&this.active===null&&this.unverifiedQueries===0;
  return {
   closed:true,
   cleanupComplete,
   timedOut,
   expiredBeforeReceipt:false,
   effectiveDeadline,
   cleanupDeadlineEpochMs:this.closeDeadlineEpochMs,
   unverifiedQueries:this.unverifiedQueries,
   unresolvedScopeIds:[...this.scopes.keys()],
   faults:[...this.faults],
  };
 }
}

export {POWER_COMMAND,powerQuerySpec};

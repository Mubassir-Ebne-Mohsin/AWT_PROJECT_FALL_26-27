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
 * Explicit static allowlist of v2 timing-r1 sources, transitive local dependencies,
 * pinned readHost comparison reference, reviewed test suites and verification runner.
 * Never globbed at runtime.
 */
export const TIMING_SOURCE_ALLOWLIST_V2=Object.freeze([
 'calibration/region-lab/timing-feasibility-r1.proposed.json',
 'calibration/region-lab/timing-feasibility-v2.mjs',
 'calibration/region-lab/lib/protocol.mjs',
 'calibration/region-lab/lib/pg-stability-native.mjs',
 'calibration/region-lab/lib/timing-r1-core.mjs',
 'calibration/region-lab/lib/timing-r1-timers.mjs',
 'calibration/region-lab/lib/timing-r1-host-sampler.mjs',
 'calibration/region-lab/lib/timing-r1-native-v2.mjs',
 'calibration/region-lab/lib/timing-r1-workers-v2.mjs',
 'calibration/region-lab/lib/timing-r1-resource-worker-v2.mjs',
 'calibration/region-lab/lib/timing-r1-echo-worker-v2.mjs',
 'calibration/region-lab/lib/timing-r1-collector-v2.mjs',
 'calibration/region-lab/lib/timing-r1-campaign-v2.mjs',
 'calibration/region-lab/test/timing-r1-core.test.mjs',
 'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
 'calibration/region-lab/test/timing-r1-harness-v2.test.mjs',
 'docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/run-timing-r1-harness-v2-checks.cjs',
]);

export function fileHash(file){
 return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function scrubEnv(source=process.env){
 const out={};
 for(const k of ['TEMP','TMP','SystemRoot'])if(typeof source?.[k]==='string'&&source[k])out[k]=source[k];
 return out;
}

export function timingSourcesV2(root=repository){
 const result={};
 for(const rel of TIMING_SOURCE_ALLOWLIST_V2){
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

function validateFixedSpec(spec,systemRoot){
 const expected=powerQuerySpec(systemRoot);
 ensure(
  spec&&spec.executable===expected.executable&&Array.isArray(spec.args)&&
  spec.args.length===expected.args.length&&spec.args.every((v,i)=>v===expected.args[i])&&
  spec.windowsHide===true&&spec.timeoutMs===expected.timeoutMs&&spec.maxOutputBytes===expected.maxOutputBytes,
  'FIXED_POWER_SPEC',
 );
 return expected;
}

function isVerifiedContainmentProvider(containment){
 return Boolean(
  containment&&
  containment.treeBounded===true&&
  containment.survivesWorkerTermination===true&&
  typeof containment.kind==='string'&&containment.kind.length>0&&
  typeof containment.bindRoot==='function'&&
  typeof containment.terminateTree==='function'&&
  typeof containment.verifyTreeExited==='function',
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
 * Parent-owned registry of active child-process scopes so containment cleanup
 * survives forced worker termination within the single shared 5000ms cleanup deadline.
 */
export class OwnedContainmentRegistry {
 constructor(){
  this.active=new Map();
 }
 register(scope){
  ensure(scope&&typeof scope.scopeId==='string'&&scope.scopeId&&!this.active.has(scope.scopeId),'CONTAINMENT_REGISTER');
  this.active.set(scope.scopeId,scope);
 }
 unregister(scopeId){
  this.active.delete(scopeId);
 }
 hasActiveScopes(){
  return this.active.size>0;
 }
 unresolvedCount(){
  return this.active.size;
 }
 unresolvedScopeIds(){
  return [...this.active.keys()];
 }
 async terminateAndVerifyAll({deadlineAt,now,setTimer,clearTimer,ledger=new TraceLedger()}={}){
  ensure(finite(deadlineAt)&&typeof now==='function'&&typeof setTimer==='function'&&typeof clearTimer==='function','CONTAINMENT_CLEANUP_CONFIG');
  const results=[];
  let timedOut=false;
  for(const [scopeId,scope] of [...this.active.entries()]){
   const remaining=deadlineAt-now();
   if(remaining<=0){
    timedOut=true;
    results.push({scopeId,pid:scope.pid,exited:false,verified:false,failure:'CLEANUP_ALREADY_EXPIRED'});
    continue;
   }
   let expired=false;
   const within=()=>ensure(!expired&&now()<deadlineAt,'CLEANUP_ALREADY_EXPIRED');
   const timeout=deferred();
   const timers=new DeadlineTimers({now,setTimer,clearTimer,ledger,onError:error=>timeout.resolve({failure:error.message})});
   timers.arm('contain-clean-'+scopeId,'expiry',deadlineAt,()=>{expired=true;timeout.resolve({failure:'OWNED_CLEANUP_TIMEOUT'});});
   let outcome;
   try{
    outcome=await Promise.race([
     (async()=>{
      within();
      await scope.terminateOwnedTree({deadlineAt,now});
      within();
      const proof=await scope.verifyExited({deadlineAt,now});
      within();
      return {value:proof};
     })().catch(error=>({failure:error?.message??'CONTAINMENT_CLEANUP_FAILED'})),
     timeout.promise,
    ]);
   }finally{
    expired=true;
    timers.close();
   }
   const proof=outcome?.value;
   const exited=!outcome?.failure&&proof?.exited===true&&proof?.verified===true&&proof?.descendantsChecked===true&&proof?.rootExited===true&&Array.isArray(proof?.remainingPids)&&proof.remainingPids.length===0;
   if(exited)this.active.delete(scopeId);
   else if(outcome?.failure==='OWNED_CLEANUP_TIMEOUT'||outcome?.failure==='CLEANUP_ALREADY_EXPIRED')timedOut=true;
   results.push({scopeId,pid:scope.pid,exited,verified:Boolean(proof?.verified),remainingPids:proof?.remainingPids??[scope.pid],failure:outcome?.failure??proof?.reason??(exited?null:'OWNED_TREE_REMAINS')});
  }
  return {
   cleanupComplete:this.active.size===0&&!timedOut,
   timedOut,
   unresolvedScopeIds:this.unresolvedScopeIds(),
   results,
  };
 }
}

/**
 * Verifiable owned child-process scope for the fixed hidden PowerShell power query.
 * - Requires explicit receipt authorization before every spawn entry.
 * - Never infers exit from error events; tracks root close/exit separately from errors.
 * - Never manufactures {exited:true,remainingPids:[]} when verifiable descendant proof is absent.
 * - Always runs owned-tree termination BEFORE root handle kill and never skips tree kill on root close.
 * - Physical mode fails closed before spawning unless a verifiable OS containment provider
 *   (surviving worker termination) is explicitly supplied.
 */
export function createOwnedChildScopeV2(spec,onChunk,{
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
 registry=null,
}={}){
 ensure(kind==='synthetic'||kind==='physical','OWNED_SCOPE_KIND');
 authorization(receipt,{physical:kind==='physical'});
 ensure(typeof scopeId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(scopeId)&&typeof onChunk==='function','OWNED_SCOPE_CONFIG');

 const verifiedContainment=isVerifiedContainmentProvider(containment);
 let actualSpawn;
 if(kind==='synthetic'){
  ensure(synthetic===true&&typeof spawnFn==='function'&&spawnFn!==spawn,'SYNTHETIC_SPAWN_REQUIRED');
  actualSpawn=spawnFn;
 }else{
  ensure(verifiedContainment,'NATIVE_CONTAINMENT_UNAVAILABLE');
  actualSpawn=spawnFn??spawn;
 }

 const expected=validateFixedSpec(spec,systemRoot);
 const scrubbed=scrubEnv(env);
 const child=actualSpawn(expected.executable,expected.args,{env:scrubbed,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
 ensure(child&&Number.isSafeInteger(child.pid)&&child.pid>0&&typeof child.kill==='function'&&child.stdout&&child.stderr,'OWNED_CHILD_HANDLE');

 let binding=null;
 if(verifiedContainment){
  binding=containment.bindRoot(child,{scopeId,pid:child.pid,spec:expected});
  ensure(binding&&binding.pid===child.pid&&typeof binding.identityToken==='string'&&binding.identityToken.length>0,'CONTAINMENT_BINDING');
 }

 let rootClosed=false,rootExited=false,settled=false,killRequested=false,lastError=null;
 const done=deferred();
 const settle=payload=>{if(settled)return;settled=true;done.resolve(payload);};

 child.stdout.on('data',chunk=>onChunk('stdout',chunk));
 child.stderr.on('data',chunk=>onChunk('stderr',chunk));
 // Error event NEVER implies root exit or descendant exit.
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

 const scope={
  scopeId,
  pid:child.pid,
  identityToken:binding?.identityToken??null,
  treeBounded:verifiedContainment,
  survivesWorkerTermination:verifiedContainment&&containment.survivesWorkerTermination===true,
  containmentKind:verifiedContainment?containment.kind:'unverified-default-fail-closed',
  completion:done.promise,
  async terminateOwnedTree({deadlineAt,now}={}){
   if(finite(deadlineAt)&&typeof now==='function'&&now()>=deadlineAt){
    return {executed:false,reason:'CLEANUP_ALREADY_EXPIRED'};
   }
   killRequested=true;
   // Always terminate the owned tree FIRST (even if rootClosed is already true so surviving
   // descendants are terminated without racing loss of the root process tree identity).
   if(verifiedContainment){
    await containment.terminateTree(binding,{deadlineAt,now,rootClosed,rootExited,lastError});
   }else if(platform==='win32'&&typeof killTreeFn==='function'){
    const remaining=finite(deadlineAt)&&typeof now==='function'?Math.max(1,deadlineAt-now()):2000;
    await killTreeFn(child.pid,{receipt,systemRoot,env:scrubbed,ownedHandle:child,rootClosed,rootExited,timeoutMs:remaining});
   }else if(kind==='physical'&&platform==='win32'){
    const remaining=finite(deadlineAt)&&typeof now==='function'?Math.max(1,deadlineAt-now()):2000;
    await defaultWin32TreeKill(child.pid,{receipt,systemRoot,env:scrubbed,timeoutMs:remaining});
   }
   if(finite(deadlineAt)&&typeof now==='function'&&now()>=deadlineAt){
    return {executed:true,reason:'CLEANUP_ALREADY_EXPIRED'};
   }
   if(!rootExited){
    try{child.kill();}catch{}
   }
   return {executed:true,reason:null};
  },
  async verifyExited({deadlineAt,now}={}){
   if(finite(deadlineAt)&&typeof now==='function'&&now()>=deadlineAt){
    return {exited:false,verified:false,rootClosed,rootExited,descendantsChecked:false,remainingPids:[child.pid],reason:'CLEANUP_ALREADY_EXPIRED'};
   }
   // Real default proof path: fail closed rather than manufacturing empty descendant list.
   if(!verifiedContainment){
    const reason=lastError&&!rootExited&&!rootClosed?'ERROR_NOT_EXIT':'DESCENDANT_PROOF_UNAVAILABLE';
    return {exited:false,verified:false,rootClosed,rootExited,descendantsChecked:false,remainingPids:[child.pid],reason};
   }
   const proof=await containment.verifyTreeExited(binding,{rootClosed,rootExited,lastError,killRequested,deadlineAt,now});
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
   // Never infer exit from error or accept unverified descendant proof.
   const confirmedRootExited=proof.rootExited===true&&(rootExited||rootClosed||proof.verifiedByContainmentHandle===true);
   const confirmedExited=proof.exited===true&&proof.verified===true&&proof.descendantsChecked===true&&confirmedRootExited&&proof.remainingPids.length===0;
   const remainingPids=confirmedExited?[]:(proof.remainingPids.length?proof.remainingPids:[child.pid]);
   if(confirmedExited&&registry)registry.unregister(scopeId);
   return {
    exited:confirmedExited,
    verified:proof.verified===true&&proof.descendantsChecked===true,
    rootClosed,
    rootExited:confirmedRootExited,
    descendantsChecked:proof.descendantsChecked===true,
    remainingPids,
    reason:confirmedExited?null:(proof.reason??(!confirmedRootExited?'ROOT_NOT_EXITED':'DESCENDANT_PROOF_FAILED')),
   };
  },
 };

 if(registry)registry.register(scope);
 return scope;
}

/**
 * Guarded host sampler V2 supporting one immutable shared cleanup deadline across
 * every active sample, child termination, and descendant proof check.
 * - Physical mode enforces authorization(receipt,{physical:true}) AND verified containment
 *   before any OS memory read or child spawn.
 */
export class GuardedHostSamplerV2 {
 constructor({
  kind='physical',
  receipt,
  dependencies=null,
  containment=null,
  registry=null,
  platform=process.platform,
  systemRoot=process.env.SystemRoot??'C:/Windows',
  now=()=>performance.now(),
  setTimer=setTimeout,
  clearTimer=clearTimeout,
  role='common',
  generation='resource-1',
  ledger=new TraceLedger(),
  nativeHooks={},
 }){
  ensure(kind==='synthetic'||kind==='physical','SAMPLER_KIND');
  authorization(receipt,{physical:kind==='physical'});
  ensure(typeof now==='function'&&typeof setTimer==='function'&&typeof clearTimer==='function'&&['common','parent'].includes(role)&&typeof generation==='string'&&generation,'SAMPLER_CONFIG');

  this.mode=kind;
  this.receipt=receipt;
  this.registry=registry;
  let seq=0;
  if(kind==='synthetic'){
   ensure(dependencies?.synthetic===true&&typeof dependencies.readMemory==='function'&&typeof dependencies.startOwnedQuery==='function','SAMPLER_SYNTHETIC_ONLY');
   this.readMem=dependencies.readMemory;
   this.startQuery=dependencies.startOwnedQuery;
  }else{
   ensure(isVerifiedContainmentProvider(containment),'NATIVE_CONTAINMENT_UNAVAILABLE');
   this.readMem=nativeHooks.readMemory??(()=>({availableMiB:os.freemem()/1048576,logicalCpus:os.availableParallelism?.()??os.cpus().length}));
   this.startQuery=(spec,onChunk)=>createOwnedChildScopeV2(spec,onChunk,{
    kind:'physical',
    receipt,
    scopeId:`${generation}-q${++seq}`,
    systemRoot,
    platform,
    env:nativeHooks.env??process.env,
    spawnFn:nativeHooks.spawnFn??spawn,
    containment,
    registry,
   });
  }
  Object.assign(this,{platform,systemRoot,now,setTimer,clearTimer,role,generation,ledger});
  this.last=0;this.closed=false;this.closeDeadline=null;this.active=null;this.seenTicks=new Set();this.scopes=new Map();this.results=[];this.faults=new Set();this.initialPower=undefined;this.unverifiedQueries=0;
 }
 clock(){const at=this.now();ensure(finite(at)&&at>=this.last,'HOST_CLOCK');this.last=at;return at;}
 record(record){this.ledger.append({...record,role:this.role,generation:this.generation});}
 getFaults(){return [...this.faults];}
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
  timers.arm('host-v2-bound-'+code,'expiry',deadlineAt,()=>timeout.resolve({failure:code}));
  try{return await Promise.race([Promise.resolve(promise).then(value=>({value}),error=>({failure:error?.message??code})),timeout.promise]);}finally{timers.close();}
 }
 verifyHandle(scope){
  ensure(
   scope&&Number.isSafeInteger(scope.pid)&&scope.pid>0&&
   typeof scope.scopeId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(scope.scopeId)&&
   scope.treeBounded===true&&
   typeof scope.completion?.then==='function'&&
   typeof scope.terminateOwnedTree==='function'&&
   typeof scope.verifyExited==='function'&&
   !this.scopes.has(scope.scopeId),
   'OWNED_QUERY_CONTRACT',
  );
 }
 effectiveCleanupDeadline(externalDeadline){
  const own=this.clock()+packet().limits.ownedCleanupMs;
  const clampedExt=finite(externalDeadline)?Math.min(own,externalDeadline):own;
  return finite(this.closeDeadline)?Math.min(clampedExt,this.closeDeadline):clampedExt;
 }
 async cleanupScope(scope,force,externalDeadline=null){
  const deadline=this.effectiveCleanupDeadline(externalDeadline);
  if(this.clock()>=deadline){
   this.record({type:'query-cleanup',scopeId:scope.scopeId,pid:scope.pid,forced:force,exited:false,at:this.clock(),failure:'CLEANUP_ALREADY_EXPIRED'});
   return {exited:false,forced:force,failure:'CLEANUP_ALREADY_EXPIRED'};
  }
  let forced=force,expired=false;
  const within=()=>ensure(!expired&&this.clock()<deadline,'CLEANUP_ALREADY_EXPIRED');
  const proofValid=p=>Boolean(p&&typeof p.exited==='boolean'&&Array.isArray(p.remainingPids)&&p.remainingPids.every(x=>Number.isSafeInteger(x)&&x>0));
  const proofPassed=p=>Boolean(proofValid(p)&&p.exited===true&&p.remainingPids.length===0&&p.verified!==false&&p.descendantsChecked!==false&&p.rootExited!==false);
  const result=await this.boundedUntil((async()=>{
   within();
   if(forced)await scope.terminateOwnedTree({deadlineAt:deadline,now:()=>this.clock()});
   within();
   let proof=await scope.verifyExited({deadlineAt:deadline,now:()=>this.clock()});
   within();
   ensure(proofValid(proof),'EXIT_PROOF');
   if(!proofPassed(proof)){
    if(!forced){
     within();
     forced=true;
     await scope.terminateOwnedTree({deadlineAt:deadline,now:()=>this.clock()});
     within();
     proof=await scope.verifyExited({deadlineAt:deadline,now:()=>this.clock()});
     within();
     ensure(proofValid(proof),'EXIT_PROOF');
    }
   }
   return proof;
  })(),deadline,'OWNED_CLEANUP_TIMEOUT');
  expired=true;
  const exited=!result.failure&&proofPassed(result.value);
  if(exited){
   this.scopes.delete(scope.scopeId);
   if(this.registry)this.registry.unregister(scope.scopeId);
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
    sample.cleanupComplete=false;this.unverifiedQueries++;scope=this.startQuery(powerQuerySpec(this.systemRoot),onChunk);this.verifyHandle(scope);this.unverifiedQueries--;this.scopes.set(scope.scopeId,scope);if(this.registry&&!this.registry.active.has(scope.scopeId))this.registry.register(scope);sample.scopeId=scope.scopeId;sample.pid=scope.pid;this.record({type:'query-start',tickOffsetMs,at:this.clock(),scopeId:scope.scopeId,pid:scope.pid});
    const hostDeadline=sample.callStart+packet().limits.hostCallDeadlineMs;
    const boundedDeadline=finite(this.closeDeadline)?Math.min(hostDeadline,this.closeDeadline):hostDeadline;
    const outcome=await this.boundedUntil(Promise.race([scope.completion.then(value=>({completion:value})),op.stop.promise]),boundedDeadline,'HOST_QUERY_TIMEOUT');
    if(outcome.failure)fail(outcome.failure);else if(outcome.value?.failure)fail(outcome.value.failure);else if(outcome.value?.completion?.exitCode!==0)fail('HOST_QUERY_FAILED');else{const value=stdout.trim();sample.acPower=/^online$/i.test(value)?true:/^offline$/i.test(value)?false:null;}
    if(queryFailure)fail(queryFailure);terminal=true;const cleanup=await this.cleanupScope(scope,sample.reasons.length>0,this.closeDeadline);cleaned=true;sample.cleanupComplete=cleanup.exited;if(cleanup.failure)fail(cleanup.failure);if(cleanup.forced)fail('OWNED_QUERY_TERMINATED');
   }
  }catch(error){fail(error.message);terminal=true;if(scope&&!cleaned&&this.scopes.get(scope.scopeId)===scope){const cleanup=await this.cleanupScope(scope,true,this.closeDeadline).catch(()=>({exited:false}));sample.cleanupComplete=cleanup.exited;cleaned=true;}}
  sample.callEnd=this.clock();if(sample.callEnd-sample.memoryCapturedAt>2000)fail('STALE_MEMORY');if(this.closed)fail('SAMPLER_CLOSED');
  const gate=resourceGate({availableMiB:sample.availableMiB,logicalCpus:sample.logicalCpus,acPower:sample.acPower},{during:!preflight,preflightPower:preflight?null:this.initialPower});for(const reason of gate.reasons)fail(reason);for(const reason of this.faults)fail(reason);if(!sample.cleanupComplete)fail('CLEANUP_INCOMPLETE');sample.powerUnverified=gate.powerUnverified;
  if(preflight)this.initialPower=sample.acPower;sample.valid=sample.reasons.length===0;this.results.push(structuredClone(sample));this.record({type:'sample-terminal',tickOffsetMs,at:sample.callEnd,valid:sample.valid,reasons:sample.reasons});return sample;
 }
 async close({deadlineAt=null}={}){
  this.closed=true;
  const effectiveDeadline=this.effectiveCleanupDeadline(deadlineAt);
  this.closeDeadline=effectiveDeadline;
  let timedOut=false;
  const active=this.active;
  if(active){
   active.stop.resolve({failure:'SAMPLER_CLOSED'});
   const res=await this.boundedUntil(active.finished,effectiveDeadline,'SAMPLER_CLOSE_TIMEOUT');
   if(res.failure==='SAMPLER_CLOSE_TIMEOUT')timedOut=true;
  }
  for(const scope of [...this.scopes.values()]){
   if(this.clock()>=effectiveDeadline){timedOut=true;break;}
   const res=await this.cleanupScope(scope,true,effectiveDeadline);
   if(res.failure==='OWNED_CLEANUP_TIMEOUT'||res.failure==='CLEANUP_ALREADY_EXPIRED')timedOut=true;
  }
  const cleanupComplete=!timedOut&&this.scopes.size===0&&this.active===null&&this.unverifiedQueries===0;
  return {closed:true,cleanupComplete,timedOut,unverifiedQueries:this.unverifiedQueries,unresolvedScopeIds:[...this.scopes.keys()],faults:[...this.faults]};
 }
}

export {POWER_COMMAND,powerQuerySpec};

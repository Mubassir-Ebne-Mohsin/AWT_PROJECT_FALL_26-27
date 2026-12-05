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
import {OwnedHostSampler,POWER_COMMAND,powerQuerySpec} from './timing-r1-host-sampler.mjs';

const execFileAsync=promisify(execFile);
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

/** Explicit static allowlist of timing-r1 sources and pinned comparison references; never globbed at runtime. */
export const TIMING_SOURCE_ALLOWLIST=Object.freeze([
 'calibration/region-lab/timing-feasibility-r1.proposed.json',
 'calibration/region-lab/timing-feasibility.mjs',
 'calibration/region-lab/lib/protocol.mjs',
 'calibration/region-lab/lib/pg-stability-native.mjs',
 'calibration/region-lab/lib/timing-r1-core.mjs',
 'calibration/region-lab/lib/timing-r1-timers.mjs',
 'calibration/region-lab/lib/timing-r1-host-sampler.mjs',
 'calibration/region-lab/lib/timing-r1-native.mjs',
 'calibration/region-lab/lib/timing-r1-workers.mjs',
 'calibration/region-lab/lib/timing-r1-resource-worker.mjs',
 'calibration/region-lab/lib/timing-r1-echo-worker.mjs',
 'calibration/region-lab/lib/timing-r1-collector.mjs',
 'calibration/region-lab/lib/timing-r1-campaign.mjs',
]);

export function fileHash(file){
 return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function scrubEnv(source=process.env){
 const out={};
 for(const k of ['TEMP','TMP','SystemRoot'])if(typeof source?.[k]==='string'&&source[k])out[k]=source[k];
 return out;
}

export function timingSources(root=repository){
 const result={};
 for(const rel of TIMING_SOURCE_ALLOWLIST){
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

async function defaultWin32TreeKill(pid,{systemRoot='C:/Windows',env}){
 const exe=path.win32.join(systemRoot,'System32/taskkill.exe');
 try{
  await execFileAsync(exe,['/PID',String(pid),'/T','/F'],{env:scrubEnv(env),windowsHide:true,timeout:2000,maxBuffer:4096});
 }catch{
  // Process may already have exited while handle closed; verifyExited establishes final proof.
 }
}

/**
 * Explicit owned child-process scope for the fixed hidden PowerShell power query.
 * Containment uses the held ChildProcess handle plus Windows /PID /T /F scoped strictly
 * to the tracked owned PID while open (never global process-name kills or arbitrary PIDs).
 * Synthetic tests using injected spawn/tree hooks do NOT prove OS-level containment.
 */
export function createOwnedChildScope(spec,onChunk,{scopeId,systemRoot='C:/Windows',platform=process.platform,env=process.env,spawnFn=spawn,killTreeFn=defaultWin32TreeKill,checkDescendantsFn=null}={}){
 ensure(typeof scopeId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(scopeId)&&typeof onChunk==='function','OWNED_SCOPE_CONFIG');
 const expected=validateFixedSpec(spec,systemRoot);
 const scrubbed=scrubEnv(env);
 const child=spawnFn(expected.executable,expected.args,{env:scrubbed,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
 ensure(child&&Number.isSafeInteger(child.pid)&&child.pid>0&&typeof child.kill==='function'&&child.stdout&&child.stderr,'OWNED_CHILD_HANDLE');
 let closed=false,settled=false,killRequested=false;
 const done=deferred();
 const settle=payload=>{if(settled)return;settled=true;closed=true;done.resolve(payload);};
 child.stdout.on('data',chunk=>onChunk('stdout',chunk));
 child.stderr.on('data',chunk=>onChunk('stderr',chunk));
 child.on('error',error=>settle({exitCode:null,signal:null,error:error?.code??'SPAWN_ERROR'}));
 child.on('close',(exitCode,signal)=>settle({exitCode,signal:signal??null}));
 return {
  scopeId,
  pid:child.pid,
  treeBounded:true,
  containmentKind:'owned-handle-plus-pid-tree-kill',
  completion:done.promise,
  async terminateOwnedTree(){
   killRequested=true;
   if(!closed){
    try{child.kill();}catch{}
    if(platform==='win32'&&typeof killTreeFn==='function')await killTreeFn(child.pid,{systemRoot,env:scrubbed,ownedHandle:child});
   }
  },
  async verifyExited(){
   if(typeof checkDescendantsFn==='function'){
    const proof=await checkDescendantsFn(child.pid,{closed,killRequested,ownedHandle:child});
    ensure(proof&&typeof proof.exited==='boolean'&&Array.isArray(proof.remainingPids),'OWNED_EXIT_PROOF');
    return proof;
   }
   return {exited:closed,remainingPids:closed?[]:[child.pid]};
  },
 };
}

/**
 * Explicitly guarded host sampler preserving OwnedHostSampler's synthetic-only refusal intact.
 * - kind==='synthetic': delegates directly to reviewed OwnedHostSampler.
 * - kind==='physical': enforces authorization(receipt,{physical:true}) BEFORE any OS memory
 *   read, timer registration or child spawn, then runs the same freshness/overlap/output/cleanup
 *   state machine using scrubbed owned child scopes.
 */
export class GuardedHostSampler {
 constructor({kind='physical',receipt,dependencies,platform=process.platform,systemRoot=process.env.SystemRoot??'C:/Windows',now=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout,role='common',generation='resource-1',ledger=new TraceLedger(),nativeHooks={}}){
  ensure(kind==='synthetic'||kind==='physical','SAMPLER_KIND');
  if(kind==='synthetic'){
   this.mode='synthetic';
   this.delegate=new OwnedHostSampler({kind:'synthetic',receipt,dependencies,platform,systemRoot,now,setTimer,clearTimer,role,generation,ledger});
   return;
  }
  // Physical mode: enforce explicit physical authorization BEFORE any OS read or child spawn.
  authorization(receipt,{physical:true});
  ensure(typeof now==='function'&&typeof setTimer==='function'&&typeof clearTimer==='function'&&['common','parent'].includes(role)&&typeof generation==='string'&&generation,'SAMPLER_CONFIG');
  this.mode='physical';
  this.delegate=null;
  let seq=0;
  const readMem=nativeHooks.readMemory??(()=>({availableMiB:os.freemem()/1048576,logicalCpus:os.availableParallelism?.()??os.cpus().length}));
  const startQuery=(spec,onChunk)=>createOwnedChildScope(spec,onChunk,{
   scopeId:`${generation}-q${++seq}`,
   systemRoot,
   platform,
   env:nativeHooks.env??process.env,
   spawnFn:nativeHooks.spawnFn??spawn,
   killTreeFn:nativeHooks.killTreeFn??defaultWin32TreeKill,
   checkDescendantsFn:nativeHooks.checkDescendantsFn??null,
  });
  Object.assign(this,{readMem,startQuery,platform,systemRoot,now,setTimer,clearTimer,role,generation,ledger});
  this.last=0;this.closed=false;this.active=null;this.seenTicks=new Set();this.scopes=new Map();this.results=[];this.faults=new Set();this.initialPower=undefined;this.unverifiedQueries=0;
 }
 clock(){if(this.delegate)return this.delegate.clock();const at=this.now();ensure(finite(at)&&at>=this.last,'HOST_CLOCK');this.last=at;return at;}
 record(record){this.ledger.append({...record,role:this.role,generation:this.generation});}
 getFaults(){return this.delegate?[...this.delegate.faults]:[...this.faults];}
 getResults(){return this.delegate?structuredClone(this.delegate.results):structuredClone(this.results);}
 sample(opts){
  if(this.delegate)return this.delegate.sample(opts);
  const {tickOffsetMs,preflight=false}=opts;
  ensure(!this.closed,'SAMPLER_CLOSED');ensure(Number.isInteger(tickOffsetMs)&&tickOffsetMs>=0&&tickOffsetMs<=14000&&tickOffsetMs%1000===0,'HOST_TICK');ensure(preflight?this.initialPower===undefined&&tickOffsetMs===0:this.initialPower!==undefined,'PREFLIGHT_REQUIRED');
  if(this.seenTicks.has(tickOffsetMs)){this.faults.add('DUPLICATE_TICK');ensure(false,'DUPLICATE_TICK');}this.seenTicks.add(tickOffsetMs);
  if(this.active){this.faults.add('SAMPLER_OVERLAP');this.record({type:'skipped-tick',tickOffsetMs,at:this.clock()});ensure(false,'SAMPLER_OVERLAP');}
  const op={stop:deferred(),finished:null};this.active=op;op.finished=this.perform(op,{tickOffsetMs,preflight}).finally(()=>{if(this.active===op)this.active=null;});return op.finished;
 }
 async bounded(promise,deadlineMs,code){
  const timeout=deferred(),timers=new DeadlineTimers({now:()=>this.clock(),setTimer:this.setTimer,clearTimer:this.clearTimer,ledger:this.ledger,onError:error=>timeout.resolve({failure:error.message})});
  timers.arm('native-host-bound-'+code,'expiry',this.clock()+deadlineMs,()=>timeout.resolve({failure:code}));
  try{return await Promise.race([Promise.resolve(promise).then(value=>({value}),error=>({failure:error?.message??code})),timeout.promise]);}finally{timers.close();}
 }
 verifyHandle(scope){ensure(scope&&Number.isSafeInteger(scope.pid)&&scope.pid>0&&typeof scope.scopeId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(scope.scopeId)&&scope.treeBounded===true&&typeof scope.completion?.then==='function'&&typeof scope.terminateOwnedTree==='function'&&typeof scope.verifyExited==='function'&&!this.scopes.has(scope.scopeId),'OWNED_QUERY_CONTRACT');}
 async cleanupScope(scope,force){
  let forced=force,expired=false;const deadline=this.clock()+packet().limits.ownedCleanupMs;const within=()=>ensure(!expired&&this.clock()<deadline,'CLEANUP_ALREADY_EXPIRED');
  const result=await this.bounded((async()=>{within();if(forced)await scope.terminateOwnedTree();within();let proof=await scope.verifyExited();within();ensure(proof&&typeof proof.exited==='boolean'&&Array.isArray(proof.remainingPids)&&proof.remainingPids.every(p=>Number.isSafeInteger(p)&&p>0),'EXIT_PROOF');if(!proof.exited||proof.remainingPids.length){if(!forced){within();forced=true;await scope.terminateOwnedTree();within();proof=await scope.verifyExited();within();ensure(proof&&typeof proof.exited==='boolean'&&Array.isArray(proof.remainingPids),'EXIT_PROOF');}}return proof;})(),packet().limits.ownedCleanupMs,'OWNED_CLEANUP_TIMEOUT');
  expired=true;const exited=!result.failure&&result.value?.exited===true&&result.value.remainingPids.length===0;if(exited)this.scopes.delete(scope.scopeId);this.record({type:'query-cleanup',scopeId:scope.scopeId,pid:scope.pid,forced,exited,at:this.clock(),failure:result.failure??null});return {exited,forced,failure:result.failure??(exited?null:'OWNED_TREE_REMAINS')};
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
    sample.cleanupComplete=false;this.unverifiedQueries++;scope=this.startQuery(powerQuerySpec(this.systemRoot),onChunk);this.verifyHandle(scope);this.unverifiedQueries--;this.scopes.set(scope.scopeId,scope);sample.scopeId=scope.scopeId;sample.pid=scope.pid;this.record({type:'query-start',tickOffsetMs,at:this.clock(),scopeId:scope.scopeId,pid:scope.pid});
    const outcome=await this.bounded(Promise.race([scope.completion.then(value=>({completion:value})),op.stop.promise]),Math.max(0,packet().limits.hostCallDeadlineMs-(this.clock()-sample.callStart)),'HOST_QUERY_TIMEOUT');
    if(outcome.failure)fail(outcome.failure);else if(outcome.value?.failure)fail(outcome.value.failure);else if(outcome.value?.completion?.exitCode!==0)fail('HOST_QUERY_FAILED');else{const value=stdout.trim();sample.acPower=/^online$/i.test(value)?true:/^offline$/i.test(value)?false:null;}
    if(queryFailure)fail(queryFailure);terminal=true;const cleanup=await this.cleanupScope(scope,sample.reasons.length>0);cleaned=true;sample.cleanupComplete=cleanup.exited;if(cleanup.failure)fail(cleanup.failure);if(cleanup.forced)fail('OWNED_QUERY_TERMINATED');
   }
  }catch(error){fail(error.message);terminal=true;if(scope&&!cleaned&&this.scopes.get(scope.scopeId)===scope){const cleanup=await this.cleanupScope(scope,true).catch(()=>({exited:false}));sample.cleanupComplete=cleanup.exited;cleaned=true;}}
  sample.callEnd=this.clock();if(sample.callEnd-sample.memoryCapturedAt>2000)fail('STALE_MEMORY');if(this.closed)fail('SAMPLER_CLOSED');
  const gate=resourceGate({availableMiB:sample.availableMiB,logicalCpus:sample.logicalCpus,acPower:sample.acPower},{during:!preflight,preflightPower:preflight?null:this.initialPower});for(const reason of gate.reasons)fail(reason);for(const reason of this.faults)fail(reason);if(!sample.cleanupComplete)fail('CLEANUP_INCOMPLETE');sample.powerUnverified=gate.powerUnverified;
  if(preflight)this.initialPower=sample.acPower;sample.valid=sample.reasons.length===0;this.results.push(structuredClone(sample));this.record({type:'sample-terminal',tickOffsetMs,at:sample.callEnd,valid:sample.valid,reasons:sample.reasons});return sample;
 }
 async close(){
  if(this.delegate)return this.delegate.close();
  this.closed=true;const active=this.active;if(active){active.stop.resolve({failure:'SAMPLER_CLOSED'});await this.bounded(active.finished,packet().limits.ownedCleanupMs,'SAMPLER_CLOSE_TIMEOUT');}
  return {closed:true,cleanupComplete:this.scopes.size===0&&this.active===null&&this.unverifiedQueries===0,unverifiedQueries:this.unverifiedQueries,unresolvedScopeIds:[...this.scopes.keys()],faults:[...this.faults]};
 }
}

export {POWER_COMMAND,powerQuerySpec};

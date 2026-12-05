import path from 'node:path';
import {authorization,ensure,finite,packet,resourceGate} from './timing-r1-core.mjs';
import {DeadlineTimers,TraceLedger} from './timing-r1-timers.mjs';
export const POWER_COMMAND='Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()';
export function powerQuerySpec(systemRoot='C:/Windows'){ensure(typeof systemRoot==='string'&&path.win32.isAbsolute(systemRoot)&&!systemRoot.startsWith('\\\\'),'SYSTEM_ROOT');return {executable:path.win32.join(systemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),args:['-NoProfile','-NonInteractive','-Command',POWER_COMMAND],windowsHide:true,timeoutMs:packet().limits.powerQueryTimeoutMs,maxOutputBytes:packet().limits.powerQueryOutputBytes};}
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
/** Injected-only ownership adapter. No native child-process, OS or worker imports. */
export class OwnedHostSampler {
 constructor({kind='physical',receipt,dependencies,platform='win32',systemRoot='C:/Windows',now,setTimer,clearTimer,role='common',generation='synthetic-resource-1',ledger=new TraceLedger()}){
  authorization(receipt);ensure(kind==='synthetic'&&dependencies?.synthetic===true,'SAMPLER_SYNTHETIC_ONLY');ensure(typeof dependencies.readMemory==='function'&&typeof dependencies.startOwnedQuery==='function'&&typeof now==='function'&&typeof setTimer==='function'&&typeof clearTimer==='function'&&['common','parent'].includes(role)&&typeof generation==='string'&&generation,'SAMPLER_CONFIG');
  Object.assign(this,{dependencies,platform,systemRoot,now,setTimer,clearTimer,role,generation,ledger});this.last=0;this.closed=false;this.active=null;this.seenTicks=new Set();this.scopes=new Map();this.results=[];this.faults=new Set();this.initialPower=undefined;this.unverifiedQueries=0;
 }
 clock(){const at=this.now();ensure(finite(at)&&at>=this.last,'HOST_CLOCK');this.last=at;return at;}
 record(record){this.ledger.append({...record,role:this.role,generation:this.generation});}
 sample({tickOffsetMs,preflight=false}){
  ensure(!this.closed,'SAMPLER_CLOSED');ensure(Number.isInteger(tickOffsetMs)&&tickOffsetMs>=0&&tickOffsetMs<=14000&&tickOffsetMs%1000===0,'HOST_TICK');ensure(preflight?this.initialPower===undefined&&tickOffsetMs===0:this.initialPower!==undefined,'PREFLIGHT_REQUIRED');
  if(this.seenTicks.has(tickOffsetMs)){this.faults.add('DUPLICATE_TICK');ensure(false,'DUPLICATE_TICK');}this.seenTicks.add(tickOffsetMs);
  if(this.active){this.faults.add('SAMPLER_OVERLAP');this.record({type:'skipped-tick',tickOffsetMs,at:this.clock()});ensure(false,'SAMPLER_OVERLAP');}
  const op={stop:deferred(),finished:null};this.active=op;op.finished=this.perform(op,{tickOffsetMs,preflight}).finally(()=>{if(this.active===op)this.active=null;});return op.finished;
 }
 async bounded(promise,deadlineMs,code){
  const timeout=deferred(),timers=new DeadlineTimers({now:()=>this.clock(),setTimer:this.setTimer,clearTimer:this.clearTimer,ledger:this.ledger,onError:error=>timeout.resolve({failure:error.message})});
  timers.arm('host-bound-'+code,'expiry',this.clock()+deadlineMs,()=>timeout.resolve({failure:code}));
  try{return await Promise.race([Promise.resolve(promise).then(value=>({value}),error=>({failure:error?.message??code})),timeout.promise]);}finally{timers.close();}
 }
 verifyHandle(scope){ensure(scope&&Number.isSafeInteger(scope.pid)&&scope.pid>0&&typeof scope.scopeId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(scope.scopeId)&&scope.treeBounded===true&&typeof scope.completion?.then==='function'&&typeof scope.terminateOwnedTree==='function'&&typeof scope.verifyExited==='function'&&!this.scopes.has(scope.scopeId),'OWNED_QUERY_CONTRACT');}
 async cleanupScope(scope,force){
  let forced=force,expired=false;const deadline=this.clock()+packet().limits.ownedCleanupMs;const within=()=>ensure(!expired&&this.clock()<deadline,'CLEANUP_ALREADY_EXPIRED');const result=await this.bounded((async()=>{within();if(forced)await scope.terminateOwnedTree();within();let proof=await scope.verifyExited();within();ensure(proof&&typeof proof.exited==='boolean'&&Array.isArray(proof.remainingPids)&&proof.remainingPids.every(p=>Number.isSafeInteger(p)&&p>0),'EXIT_PROOF');if(!proof.exited||proof.remainingPids.length){if(!forced){within();forced=true;await scope.terminateOwnedTree();within();proof=await scope.verifyExited();within();ensure(proof&&typeof proof.exited==='boolean'&&Array.isArray(proof.remainingPids),'EXIT_PROOF');}}return proof;})(),packet().limits.ownedCleanupMs,'OWNED_CLEANUP_TIMEOUT');
  expired=true;const exited=!result.failure&&result.value?.exited===true&&result.value.remainingPids.length===0;if(exited)this.scopes.delete(scope.scopeId);this.record({type:'query-cleanup',scopeId:scope.scopeId,pid:scope.pid,forced,exited,at:this.clock(),failure:result.failure??null});return {exited,forced,failure:result.failure??(exited?null:'OWNED_TREE_REMAINS')};
 }
 async perform(op,{tickOffsetMs,preflight}){
  const sample={role:this.role,generation:this.generation,tickOffsetMs,preflight,callStart:this.clock(),callEnd:null,memoryCapturedAt:null,availableMiB:null,logicalCpus:null,acPower:null,valid:false,reasons:[],cleanupComplete:true,scopeId:null,pid:null};let scope=null,cleaned=false,terminal=false,stdout='',bytes=0,queryFailure=null;
  const fail=reason=>{if(!sample.reasons.includes(reason))sample.reasons.push(reason);};
  try{
   sample.memoryCapturedAt=this.clock();const memory=this.dependencies.readMemory();ensure(memory&&finite(memory.availableMiB)&&Number.isSafeInteger(memory.logicalCpus)&&memory.logicalCpus>0,'HOST_MEMORY');sample.availableMiB=memory.availableMiB;sample.logicalCpus=memory.logicalCpus;this.record({type:'memory-capture',tickOffsetMs,at:sample.memoryCapturedAt,availableMiB:sample.availableMiB,logicalCpus:sample.logicalCpus});
   const initialGate=resourceGate({...memory,acPower:null},{during:!preflight});for(const reason of initialGate.reasons)if(reason!=='power')fail(reason);
   if(!sample.reasons.length&&this.platform==='win32'){
    const rejectQuery=reason=>{queryFailure??=reason;op.stop.resolve({failure:reason});};
    const onChunk=(stream,chunk)=>{if(terminal){this.faults.add('LATE_QUERY_OUTPUT');return;}if(!['stdout','stderr'].includes(stream)){rejectQuery('QUERY_STREAM');return;}if(!Buffer.isBuffer(chunk)&&typeof chunk!=='string'){rejectQuery('QUERY_CHUNK');return;}const data=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);bytes+=data.length;if(bytes>packet().limits.powerQueryOutputBytes){rejectQuery('QUERY_OUTPUT_BUDGET');return;}if(stream==='stdout')stdout+=data.toString('utf8');};
    sample.cleanupComplete=false;this.unverifiedQueries++;scope=this.dependencies.startOwnedQuery(powerQuerySpec(this.systemRoot),onChunk);this.verifyHandle(scope);this.unverifiedQueries--;this.scopes.set(scope.scopeId,scope);sample.scopeId=scope.scopeId;sample.pid=scope.pid;this.record({type:'query-start',tickOffsetMs,at:this.clock(),scopeId:scope.scopeId,pid:scope.pid});
    const outcome=await this.bounded(Promise.race([scope.completion.then(value=>({completion:value})),op.stop.promise]),Math.max(0,packet().limits.hostCallDeadlineMs-(this.clock()-sample.callStart)),'HOST_QUERY_TIMEOUT');
    if(outcome.failure)fail(outcome.failure);else if(outcome.value?.failure)fail(outcome.value.failure);else if(outcome.value?.completion?.exitCode!==0)fail('HOST_QUERY_FAILED');else{const value=stdout.trim();sample.acPower=/^online$/i.test(value)?true:/^offline$/i.test(value)?false:null;}
    if(queryFailure)fail(queryFailure);terminal=true;const cleanup=await this.cleanupScope(scope,sample.reasons.length>0);cleaned=true;sample.cleanupComplete=cleanup.exited;if(cleanup.failure)fail(cleanup.failure);if(cleanup.forced)fail('OWNED_QUERY_TERMINATED');
   }
  }catch(error){fail(error.message);terminal=true;if(scope&&!cleaned&&this.scopes.get(scope.scopeId)===scope){const cleanup=await this.cleanupScope(scope,true).catch(()=>({exited:false}));sample.cleanupComplete=cleanup.exited;cleaned=true;}}
  sample.callEnd=this.clock();if(sample.callEnd-sample.memoryCapturedAt>2000)fail('STALE_MEMORY');if(this.closed)fail('SAMPLER_CLOSED');
  const gate=resourceGate({availableMiB:sample.availableMiB,logicalCpus:sample.logicalCpus,acPower:sample.acPower},{during:!preflight,preflightPower:preflight?null:this.initialPower});for(const reason of gate.reasons)fail(reason);for(const reason of this.faults)fail(reason);if(!sample.cleanupComplete)fail('CLEANUP_INCOMPLETE');sample.powerUnverified=gate.powerUnverified;
  if(preflight)this.initialPower=sample.acPower;sample.valid=sample.reasons.length===0;this.results.push(structuredClone(sample));this.record({type:'sample-terminal',tickOffsetMs,at:sample.callEnd,valid:sample.valid,reasons:sample.reasons});return sample;
 }
 async close(){this.closed=true;const active=this.active;if(active){active.stop.resolve({failure:'SAMPLER_CLOSED'});await this.bounded(active.finished,packet().limits.ownedCleanupMs,'SAMPLER_CLOSE_TIMEOUT');}return {closed:true,cleanupComplete:this.scopes.size===0&&this.active===null&&this.unverifiedQueries===0,unverifiedQueries:this.unverifiedQueries,unresolvedScopeIds:[...this.scopes.keys()],faults:[...this.faults]};}
}

import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
import {pgCpu1LocalDuration} from './pgcpu1-physical-clock-contract-v1.mjs';
const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_BROKER_EVIDENCE_${c}`);};
const id=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>['scopeId','containerId','pid','identityToken','role','generation'].every(k=>a?.[k]===b?.[k]);

/** Receives the frozen V5 client's onPreResume binding, never a bare PID. */
export class PgCpu1NativeLaunchRegistry {
  #scope;#generation;#entries=new Map();#pids=new Set();#sealed=false;
  constructor({scopeToken,generation}){check(id(scopeToken)&&id(generation),'REGISTRY');this.#scope=scopeToken;this.#generation=generation;}
  register(requestId,role,binding){
    check(!this.#sealed&&Number.isSafeInteger(requestId)&&requestId>0&&id(role)&&binding?.state==='suspended'&&binding.generation===this.#generation&&['parent','common'].includes(binding.role)&&
      id(binding.scopeId)&&id(binding.containerId)&&id(binding.identityToken)&&Number.isSafeInteger(binding.pid)&&binding.pid>0&&!this.#entries.has(binding.scopeId)&&!this.#pids.has(binding.pid)&&this.#entries.size<8,'PRE_RESUME');
    const entry=Object.freeze({requestId,role,binding:Object.freeze({...binding})});this.#entries.set(binding.scopeId,entry);this.#pids.add(binding.pid);return entry;
  }
  get(scopeId){const e=this.#entries.get(scopeId);check(e,'UNKNOWN_SCOPE');return structuredClone(e);}
  seal(){this.#sealed=true;return this.snapshot();}
  snapshot(){return {scopeToken:this.#scope,generation:this.#generation,sealed:this.#sealed,entries:[...this.#entries.values()].map(e=>structuredClone(e)),physicalExecutionAuthorized:false};}
}

function exitProof(proof,binding){
  check(proof&&proof.ok===true&&proof.exited===true&&proof.verified===true&&proof.rootExited===true&&proof.descendantsChecked===true&&proof.inBudget===true&&proof.assignedCount===0&&
    Array.isArray(proof.remainingPids)&&proof.remainingPids.length===0&&proof.containerId===binding.containerId&&proof.pid===binding.pid&&proof.identityToken===binding.identityToken&&proof.reason===null,'EXIT_PROOF');
}
function stamp(raw,meta){check(raw?.clockDomain===meta.context.remoteDomain&&raw.requestId===meta.requestId,'RAW_CONTEXT');for(const field of ['memoryCapturedMs','launchRequestedMs','powerObservedMs','proofReceivedMs'])if(Object.hasOwn(raw,field))pgCpu1LocalDuration(meta.remoteReceivedMs,raw[field],raw.clockDomain,raw.clockDomain);}

/** Adapt real V5 launch/handle/verify shapes and the helper's strict stdout.
 * Raw evidence is retained; no missing boolean, array, identity or time is inferred. */
export function translatePgCpu1NativeSample(raw,{registry,helperSha256,tick},meta){
  check(hash(helperSha256),'HELPER_PIN');stamp(raw,meta);const registered=registry.snapshot();check(registered.scopeToken===meta.context.scopeToken&&registered.generation===meta.context.generation,'SAMPLE_REGISTRY_CONTEXT');const entry=registry.get(raw.binding?.scopeId);
  check(entry.requestId===meta.requestId&&same(entry.binding,raw.binding)&&same(entry.binding,raw.handle)&&raw.handle.treeBounded===true&&raw.handle.preExecutionBound===true&&raw.handle.survivesWorkerTermination===true,'HANDLE_BINDING');
  check(raw.helperSha256===helperSha256&&raw.completion?.exitCode===0&&raw.completion.outputBudgetExceeded===false&&raw.completion.protocolFault===false&&typeof raw.stdout==='string'&&typeof raw.stderr==='string'&&raw.stderr===''&&Buffer.byteLength(raw.stdout)<=1024&&/^Online(?:\r?\n)?$/.test(raw.stdout),'HELPER_OUTPUT');
  exitProof(raw.proof,entry.binding);
  check(Number.isFinite(raw.memory?.availableMiB)&&raw.memory.availableMiB>=0&&Number.isSafeInteger(raw.memory.logicalCpus)&&raw.memory.logicalCpus>0,'MEMORY');
  const times=[meta.remoteReceivedMs,raw.memoryCapturedMs,raw.launchRequestedMs,raw.powerObservedMs,raw.proofReceivedMs,meta.now()];check(times.every(Number.isFinite)&&times.every((v,i)=>!i||v>=times[i-1]),'SAMPLE_ORDER');
  check(Buffer.byteLength(JSON.stringify(raw))<=32768,'RAW_BYTES');
  return {sample:{tick,availableMiB:raw.memory.availableMiB,logicalCpus:raw.memory.logicalCpus,capturedRemoteMs:raw.memoryCapturedMs},power:{helperSha256,queryId:meta.requestId,acPower:'Online',rootExited:raw.proof.rootExited,verifiedEmpty:raw.proof.verified,remainingPids:[...raw.proof.remainingPids],capturedRemoteMs:raw.powerObservedMs,
      captureSemantics:'result-observed; native API call enclosed by launchRequestedMs and powerObservedMs',launchRequestedMs:raw.launchRequestedMs},nativeEvidence:structuredClone(raw),nativeEvidenceSha256:pgCpu1Hash(JSON.stringify(raw))};
}

export function translatePgCpu1NativeContainment(raw,{registry,cutoffParentMs},meta){
  stamp(raw,meta);const registered=registry.snapshot();check(registered.sealed&&registered.scopeToken===meta.context.scopeToken&&registered.generation===meta.context.generation&&registered.entries.length>0,'REGISTRY_SEAL');
  check(raw.cutoffParentMs===cutoffParentMs&&cutoffParentMs===meta.cutoffParentMs&&raw.unresolvedLaunches===0&&raw.pendingRequests===0&&raw.listener?.port===55470&&raw.listener.listening===false&&Array.isArray(raw.proofs)&&raw.proofs.length===registered.entries.length,'CLEANUP_CONTEXT');
  const s=raw.shutdown;check(s?.cleanupComplete===true&&s.inBudgetVerified===true&&s.exited===true&&s.exitCode===0&&s.protocolFault===false&&Array.isArray(s.unresolvedJobIds)&&s.unresolvedJobIds.length===0&&
    s.reply?.ok===true&&s.reply.shutdown===true&&s.reply.expiredBeforeOrDuringShutdown===false&&s.reply.inBudgetVerified===true&&s.reply.allVerifiedEmpty===true&&s.reply.unresolvedCount===0,'SHUTDOWN');
  const seen=new Set();const members=raw.proofs.map(p=>{const e=registered.entries.find(e=>e.binding.containerId===p.containerId);check(e&&!seen.has(p.containerId),'PROOF_COVERAGE');seen.add(p.containerId);exitProof(p,e.binding);return {role:e.role,pid:e.binding.pid,creationToken:e.binding.identityToken,proofRequestId:meta.requestId,exited:p.exited,verifiedEmpty:p.verified,remainingPids:[...p.remainingPids]};});
  check(Buffer.byteLength(JSON.stringify(raw))<=32768,'RAW_BYTES');return {scopeToken:registered.scopeToken,cutoffParentMs,brokerExited:s.exited,brokerExitCode:s.exitCode,listenerAbsent:!raw.listener.listening,unresolvedContainers:0,members,nativeEvidence:structuredClone(raw),nativeEvidenceSha256:pgCpu1Hash(JSON.stringify(raw))};
}

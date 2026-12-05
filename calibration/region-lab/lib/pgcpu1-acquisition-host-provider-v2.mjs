/** Bound control provider: held process exit and independently delivered native exit must agree. */
import {inspectAcquisitionPlan,encodeAcquisitionDto as enc,fields,demand} from './pgcpu1-acquisition-plan-v1.mjs';
import {acquisitionPipeBindingV2} from './pgcpu1-acquisition-private-pipe-v2.mjs';
import {assertAcquisitionProcessDecoder} from './pgcpu1-acquisition-process-decoder-v1.mjs';
export function createAcquisitionHostProviderV2({pipe,plan,policy,decoder,clock}){
 const state=acquisitionPipeBindingV2(pipe,plan,policy);inspectAcquisitionPlan(plan);assertAcquisitionProcessDecoder(decoder,plan);const keys=new Set(),leases=[];
 const delay=(deadlineMs)=>new Promise((resolve,reject)=>{const left=deadlineMs-clock.now();if(left<=0){reject(Error('PGCPU1_ACQUISITION_PROVIDER_TIMEOUT'));return;}clock.setTimer(resolve,Math.min(10,left));});
 return Object.freeze({engineeringOnly:state.testOnly,beginCreate(request){acquisitionPipeBindingV2(pipe,plan,policy);demand(request.planSha256===plan.planSha256&&!keys.has(request.launchKey),'PROVIDER_REQUEST');keys.add(request.launchKey);let created=null,identity=null,resumeQpc=null,fenced=false,closed=false;
  const invoke=(op,data,deadlineMs)=>pipe.invoke(op,{launchKey:request.launchKey,deadlineQpc:pipe.toQpc(deadlineMs),...data},{deadlineMs});
  const lease=Object.freeze({created({deadlineMs}){demand(!fenced&&!closed,'PROVIDER_FENCED');if(!created)created=invoke('create',{profile:request.profile},deadlineMs).then(r=>{identity=structuredClone(r.identity);decoder.registerRoot(request.launchKey,identity);return r;});return created;},
   readHeldIdentity({deadlineMs}){demand(identity&&!fenced&&!closed,'PROVIDER_UNCREATED');return invoke('identity',{},deadlineMs);},
   async resume({identity:held,deadlineMs}){demand(identity&&!resumeQpc&&!fenced&&!closed&&enc(held).equals(enc(identity)),'PROVIDER_RESUME_ONCE');resumeQpc='pending';const r=await invoke('resume',{identity,ownershipReady:true},deadlineMs);resumeQpc=r.commitQpc;return r;},
   async exit({deadlineMs}){demand(identity&&resumeQpc&&resumeQpc!=='pending','PROVIDER_UNRESUMED');while(clock.now()<deadlineMs){demand(!fenced&&!closed,'PROVIDER_FENCED');const held=await invoke('poll',{},deadlineMs);fields(held,['identity','heldHandleSignaled','exitCode','exitObservedQpc']);demand(enc(held.identity).equals(enc(identity)),'PROVIDER_EXIT_IDENTITY');const event=decoder.lookupExit(identity,resumeQpc);
     if(held.heldHandleSignaled===true&&event)return {identity:structuredClone(identity),heldHandleSignaled:true,exitCode:held.exitCode,exitQpc:event.exitQpc};await delay(deadlineMs);
    }throw Error('PGCPU1_ACQUISITION_PROVIDER_EXIT_PENDING');},
   rawJobEvidence({cutoffMs}){demand(identity,'PROVIDER_ACCOUNTING_IDENTITY');return invoke('job-evidence',{},cutoffMs);},
   terminateJob({cutoffMs}){fenced=true;return created?invoke('terminate',{},cutoffMs):Promise.resolve();},
   async accounting({cutoffMs}){demand(identity,'PROVIDER_ACCOUNTING_IDENTITY');const a=await invoke('accounting',{},cutoffMs);fields(a,['containerId','totalProcesses','activeProcesses','totalTerminatedProcesses','limitEvidencePending']);demand(a.limitEvidencePending===false,'PROVIDER_LIMIT_EVIDENCE_PENDING');throw Error('PGCPU1_ACQUISITION_PROVIDER_REQUIRES_LIMIT_EVENT_JOIN');},
   close({cutoffMs}){fenced=true;closed=true;return created?invoke('release',{},cutoffMs):Promise.resolve({handlesClosed:true});}
  });leases.push(lease);return lease;
 },snapshot(){return {leases:leases.length,engineeringOnly:state.testOnly,complete:false,nativePending:true};}});
}

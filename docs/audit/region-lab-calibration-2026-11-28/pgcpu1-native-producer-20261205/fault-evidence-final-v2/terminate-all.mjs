/** Injected engineering orchestration only. No native host, authority or implicit OS launch. */
import {inspectAcquisitionPlan,encodeAcquisitionDto,fields,demand,validateIdentity,validateContext,sameContext,qpc,isId,isTime} from './pgcpu1-acquisition-plan-v1.mjs';
import {assertAcquisitionJournalPlan} from './pgcpu1-acquisition-journal-v1.mjs';
const same=(a,b)=>encodeAcquisitionDto(a).equals(encodeAcquisitionDto(b));
export function createAcquisitionEngineeringDriver({plan,journal,clock,provider,observer,window}){
 const p=inspectAcquisitionPlan(plan);assertAcquisitionJournalPlan(journal,plan);
 demand(provider?.engineeringOnly===true&&observer?.engineeringOnly===true,'DRIVER_ENGINEERING_ONLY');
 demand(['now','sample','setTimer','clearTimer'].every(k=>typeof clock?.[k]==='function')&&['arm','bind'].every(k=>typeof observer[k]==='function')&&typeof provider.beginCreate==='function','DRIVER_APIS');
 fields(window,['launchDeadlineMs','fixedDrainMs','cleanupCutoffMs']);demand(Object.values(window).every(isTime)&&window.launchDeadlineMs<=window.fixedDrainMs&&window.fixedDrainMs<window.cleanupCutoffMs&&window.cleanupCutoffMs<=window.fixedDrainMs+5000,'DRIVER_WINDOW');
 const source={beginCreate:provider.beginCreate.bind(provider)},observe={arm:observer.arm.bind(observer),bind:observer.bind.bind(observer)};
 const limits=Object.freeze({...window}),c=Object.fromEntries(['now','sample','setTimer','clearTimer'].map(k=>[k,clock[k].bind(clock)]));let busy=false,invalid=false,reason=null,closing=null,cutoff=null,lastNow=0;const leases=[],launches=new Set();
 const now=()=>{const t=c.now();demand(isTime(t)&&t>=lastNow,'DRIVER_CLOCK');lastNow=t;return t;};
 function bounded(promise,deadline){return new Promise((resolve,reject)=>{let done=false,timer;const finish=(error,value)=>{if(done)return;done=true;if(timer!==undefined){try{c.clearTimer(timer);}catch(e){error??=e;}}error?reject(error):resolve(value);};try{const left=deadline-now();demand(left>0,'DRIVER_DEADLINE');timer=c.setTimer(()=>finish(Error('PGCPU1_ACQUISITION_DRIVER_TIMEOUT')),left);Promise.resolve(promise).then(v=>{try{demand(now()<deadline,'DRIVER_LATE');finish(null,v);}catch(e){finish(e);}},e=>finish(e));}catch(e){Promise.resolve(promise).catch(()=>{});finish(e);}});}
 const acknowledgement=(a,launchKey,identity=null)=>{fields(a,identity?['context','planSha256','launchKey','identity','complete','nativePending']:['context','planSha256','launchKey','complete','nativePending']);validateContext(a.context);demand(sameContext(a.context,p.context)&&a.planSha256===p.planSha256&&a.launchKey===launchKey&&a.complete===false&&a.nativePending===true,'DRIVER_OBSERVER_ACK');if(identity)demand(same(a.identity,identity),'DRIVER_OBSERVER_IDENTITY');};
 const record=(profile,launchKey,state,payload,commitQpc=null)=>{const sample=c.sample();fields(sample,['qpc','observedMs']);qpc(sample.qpc);const before=lastNow,observedNow=now();demand(isTime(sample.observedMs)&&sample.observedMs>=before&&sample.observedMs<=observedNow,'DRIVER_SAMPLE');if(commitQpc!==null)demand(qpc(commitQpc)<=qpc(sample.qpc),'DRIVER_COMMIT_CLOCK');journal.append(encodeAcquisitionDto({context:p.context,planSha256:p.planSha256,sequence:journal.snapshot().sequence+1,qpc:commitQpc??sample.qpc,observedMs:sample.observedMs,launchKey,profile,state,payload}));};
 function close({failure=false}={}){
  if(failure||busy)invalid=true;if(closing)return closing;
  let time;try{time=now();}catch(e){invalid=true;reason??=e.message;time=lastNow;}
  cutoff=Math.min(limits.cleanupCutoffMs,time+5000); // One original cutoff; never a per-lease reset.
  let resolveClosing;closing=new Promise(resolve=>{resolveClosing=resolve;});
  Promise.resolve().then(async()=>{
   const faults=[];const pending=[];
   for(const x of leases.slice(0,1)){try{pending.push({x,promise:Promise.resolve(x.lease.terminateJob({cutoffMs:cutoff})).then(value=>({ok:true,value}),error=>({ok:false,error}))});}catch(e){faults.push(String(e.message));}}
   // Start all termination requests before waiting for any one scope.
   for(const x of pending){try{const r=await bounded(x.promise,cutoff);if(!r.ok)throw r.error;}catch(e){faults.push(String(e.message));}}
   for(const x of leases){try{const a=await bounded(x.lease.accounting({cutoffMs:cutoff}),cutoff);fields(a,['containerId','totalProcesses','activeProcesses','limitViolations']);demand(x.identity&&a.containerId===x.identity.containerId&&Number.isSafeInteger(a.totalProcesses)&&a.totalProcesses>=1&&a.totalProcesses<=1024&&a.activeProcesses===0&&a.limitViolations===0,'DRIVER_ACCOUNTING');}catch(e){faults.push(String(e.message));}
    finally{try{const result=await bounded(x.lease.close({cutoffMs:cutoff}),cutoff);demand(result?.handlesClosed===true,'DRIVER_HANDLES_CLOSED');}catch(e){faults.push(String(e.message));}}
   }
   if(faults.length)invalid=true;return Object.freeze({metadataConsistent:!invalid,invalid,faults:Object.freeze(faults),cutoffMs:cutoff,complete:false,nativePending:true,physicalQualified:false});
  }).then(resolveClosing,error=>{invalid=true;resolveClosing(Object.freeze({metadataConsistent:false,invalid:true,faults:Object.freeze([String(error.message)]),cutoffMs:cutoff,complete:false,nativePending:true,physicalQualified:false}));});return closing;
 }
 const active=()=>{demand(!closing&&!invalid,'DRIVER_FENCED');demand(now()<limits.launchDeadlineMs,'DRIVER_DEADLINE');};
 return Object.freeze({async launch(profile,launchKey){
  demand(!invalid&&!closing&&!busy,'DRIVER_CLOSED_OR_BUSY');busy=true;
  try{
   demand(['initdb','pgctl-start','createdb','power-helper'].includes(profile)&&isId(launchKey)&&!launches.has(launchKey),'DRIVER_FIXED_PROFILE');launches.add(launchKey);const spec=p.profiles.find(x=>x.id===profile);demand(spec,'DRIVER_PROFILE');
   demand(now()<limits.launchDeadlineMs,'DRIVER_DEADLINE');const request=Object.freeze({context:p.context,planSha256:p.planSha256,launchKey,profile,deadlineMs:limits.launchDeadlineMs});
   const armed=await bounded(observe.arm(request),limits.launchDeadlineMs);active();acknowledgement(armed,launchKey);record(profile,launchKey,'PLAN_ARMED',{acquisitionArmed:true,complete:false,nativePending:true});
   active();const lease=source.beginCreate(request); // Must synchronously return the owned scope, before any creation wait.
   demand(lease&&typeof lease==='object'&&typeof lease.then!=='function','DRIVER_SYNCHRONOUS_LEASE');
   leases.push({lease,identity:null});const owned=leases[leases.length-1];
   demand(['created','readHeldIdentity','resume','exit','terminateJob','accounting','close'].every(k=>typeof lease[k]==='function'),'DRIVER_LEASE_APIS');
   owned.lease=Object.freeze(Object.fromEntries(['created','readHeldIdentity','resume','exit','terminateJob','accounting','close'].map(k=>[k,lease[k].bind(lease)])));const ownedLease=owned.lease;
   const created=await bounded(ownedLease.created({deadlineMs:limits.launchDeadlineMs}),limits.launchDeadlineMs);active();record(profile,launchKey,'CREATED_SUSPENDED_CONTAINED',created);owned.identity=JSON.parse(JSON.stringify(created.identity));
   active();const identity=await bounded(ownedLease.readHeldIdentity({deadlineMs:limits.launchDeadlineMs}),limits.launchDeadlineMs);active();validateIdentity(identity);demand(same(identity,owned.identity),'DRIVER_HELD_IDENTITY');record(profile,launchKey,'IDENTITY_BOUND',{identity,heldHandles:true});
   active();const ack=await bounded(observe.bind({...request,identity}),limits.launchDeadlineMs);active();acknowledgement(ack,launchKey,identity);record(profile,launchKey,'OWNERSHIP_READY',{complete:false,nativePending:true,baselineKind:'held-executable-plus-prearmed-lifetime-trace'});
   active();const resumed=await bounded(ownedLease.resume({...request,identity}),limits.launchDeadlineMs);active();fields(resumed,['previousSuspendCount','commitQpc']);demand(resumed.previousSuspendCount===1,'DRIVER_RESUME_COUNT');qpc(resumed.commitQpc);record(profile,launchKey,'RESUME_COMMITTED',{handleLeaseId:identity.handleLeaseId,resumeCount:1},resumed.commitQpc);
   active();const exit=await bounded(ownedLease.exit({deadlineMs:limits.launchDeadlineMs}),limits.launchDeadlineMs);active();fields(exit,['identity','heldHandleSignaled','exitCode','exitQpc']);demand(same(exit.identity,identity),'DRIVER_EXIT_IDENTITY');record(profile,launchKey,'EXIT_OBSERVED',{handleLeaseId:identity.handleLeaseId,heldHandleSignaled:exit.heldHandleSignaled,exitCode:exit.exitCode,exitQpc:exit.exitQpc});demand(exit.exitCode===0,'DRIVER_CONTROL_FAILED');
   return Object.freeze({recorded:true,complete:false,nativePending:true,physicalQualified:false});
  }catch(e){invalid=true;reason=String(e.message);await close({failure:true});throw e;}finally{busy=false;}
 },close,snapshot(){return Object.freeze({busy,invalid,reason,cutoffMs:cutoff,ownedScopes:leases.length,launchCount:launches.size,complete:false,nativePending:true,physicalQualified:false,engineeringOnly:true});}});
}

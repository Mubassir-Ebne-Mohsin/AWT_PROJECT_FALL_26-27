/** Source-only private composition v4: wires observer + provider lifecycle v7 with
 * prospectively declared pgctl-stop normal-stop launch support through acquisitionArm/Bind/beginCreate.
 * Native authority remains in the pinned factories. */
import {encodeAcquisitionDto as enc,decodeAcquisitionDto as dec,acquisitionHash as sha,demand,sameContext,validateIdentity} from './pgcpu1-acquisition-plan-v1.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';
import {inspectNormalStopContractV1} from './pgcpu1-normal-stop-profile-v1.mjs';
import {assertPrivateObserverRpcV3} from './pgcpu1-private-observer-rpc-v3.mjs';
import {createCoverageProviderLifecycleV8} from './pgcpu1-coverage-provider-lifecycle-v8.mjs';
import {BOOTSTRAP_CHRONOLOGY_V3_SHA256} from './pgcpu1-bootstrap-admission-v3.mjs';

export async function createObserverProviderBridgeV5({observer,grant=null,pipe,plan,policy,normalStop,journal,catalogBytes,catalogSha256,clock,deadlineParentMs}){
 assertPrivateObserverRpcV3(observer,grant);
 const p=inspectCoveragePolicyV2(policy);
 inspectNormalStopContractV1(normalStop,plan);
 const lifecycle=createCoverageProviderLifecycleV8({pipe,plan,policy,normalStop,journal,catalogBytes,catalogSha256,clock});
 try{await observer.bindPolicy(policy,{deadlineParentMs});}
 catch(e){try{await lifecycle.finalize({cutoffMs:deadlineParentMs});}finally{await observer.close({deadlineParentMs}).catch(()=>{});}throw e;}
 let closing=null,cutoff=null,fenced=false,finished=null;
 const faults=[],waiters=new Set(),armed=new Map(),bound=new Map();
 const failed=e=>{faults.push(String(e.message??e));throw e;};
 const guard=()=>demand(!fenced&&!faults.length,'OBSERVER_BRIDGE_FENCED');
 const checkReq=request=>{
  demand(request&&sameContext(request.context,p.base.context)&&request.planSha256===p.base.planSha256&&typeof request.launchKey==='string'&&/^[a-z0-9-]{1,96}$/.test(request.launchKey)&&typeof request.profile==='string'&&(request.profile==='pgctl-stop'||p.base.profiles.some(x=>x.id===request.profile)),'OBSERVER_BRIDGE_REQUEST');
 };
 return Object.freeze({
  acquisitionClockSample(){guard();return lifecycle.clockSample();},
  async acquisitionArm(request){
   guard();
   try{
    checkReq(request);
    demand(!armed.has(request.launchKey),'OBSERVER_BRIDGE_ARM_ONCE');
    await observer.pump(lifecycle,{deadlineParentMs:request.deadlineMs});
    const entry={launchKey:request.launchKey,profile:request.profile};
    armed.set(request.launchKey,entry);
    return {context:structuredClone(p.base.context),planSha256:p.base.planSha256,launchKey:request.launchKey,profile:request.profile,acquisitionArmed:true,complete:false,nativePending:true};
   }catch(e){return failed(e);}
  },
  async acquisitionBind(request){
   guard();
   try{
    checkReq(request);
    validateIdentity(request.identity);
    const arm=armed.get(request.launchKey);
    demand(arm&&arm.profile===request.profile&&!bound.has(request.launchKey),'OBSERVER_BRIDGE_BIND_ORDER');
    await observer.pump(lifecycle,{deadlineParentMs:request.deadlineMs});
    bound.set(request.launchKey,{...arm,identity:structuredClone(request.identity)});
    return {context:structuredClone(p.base.context),planSha256:p.base.planSha256,launchKey:request.launchKey,profile:request.profile,identity:structuredClone(request.identity),ownershipReady:true,complete:false,nativePending:true};
   }catch(e){return failed(e);}
  },
  beginCreate(request){
   guard();
   checkReq(request);
   demand(armed.has(request.launchKey)&&armed.get(request.launchKey).profile===request.profile,'OBSERVER_BRIDGE_UNARMED_CREATE');
   const lease=lifecycle.beginCreate(request);
   return Object.freeze({
    ...lease,
    async exit(args){
     guard();
     await observer.pump(lifecycle,{deadlineParentMs:args.deadlineMs});
     let done=false,result,error;
     const pending=lease.exit(args).then(v=>{result=v;done=true;},e=>{error=e;done=true;});
     try{
      while(!done){
       demand(!fenced,'OBSERVER_BRIDGE_FENCED');
       const left=args.deadlineMs-clock.now();
       if(left<=0){
        if(args.allowGraceTimeout&&request.profile==='pgctl-stop'){
         await pending;
         if(error)throw error;
         return result;
        }
        demand(false,'OBSERVER_BRIDGE_TIMEOUT');
       }
       await observer.pump(lifecycle,{deadlineParentMs:args.deadlineMs});
       if(!done){
        const rem=args.deadlineMs-clock.now();
        if(rem<=0){
         if(args.allowGraceTimeout&&request.profile==='pgctl-stop'){
          await pending;
          if(error)throw error;
          return result;
         }
         demand(false,'OBSERVER_BRIDGE_TIMEOUT');
        }
        let waiter;
        const delay=new Promise(resolve=>{waiter={resolve,timer:clock.setTimer(resolve,Math.min(10,rem))};waiters.add(waiter);});
        try{await Promise.race([pending,delay]);}finally{clock.clearTimer(waiter.timer);waiters.delete(waiter);}
       }
      }
      await pending;
      if(error)throw error;
      return result;
     }catch(e){return failed(e);}
    }
   });
  },
  async prepareOwnedDirectory(args){guard();try{return await lifecycle.prepareOwnedDirectory(args);}catch(e){return failed(e);}},
  async inspectOwnedPostgres(args){guard();try{await observer.pump(lifecycle,{deadlineParentMs:args.deadlineParentMs});return await lifecycle.inspectOwnedPostgres(args);}catch(e){return failed(e);}},
  async readHeldPowerOutput(args){guard();try{return await lifecycle.readHeldPowerOutput(args);}catch(e){return failed(e);}},
  async verifyHelperJob(args){guard();try{await observer.pump(lifecycle,{deadlineParentMs:args.deadlineParentMs});return await lifecycle.verifyHelperJob(args);}catch(e){return failed(e);}},
  async lockWorkloadCutoff(args){guard();try{return await lifecycle.lockWorkloadCutoff(args);}catch(e){return failed(e);}},
  async fenceNormalControl(args){guard();try{return await lifecycle.fenceNormalControl(args);}catch(e){return failed(e);}},
  async stopOwnedPostgres(args){guard();try{await observer.pump(lifecycle,{deadlineParentMs:args.cutoffParentMs});return await lifecycle.stopOwnedPostgres(args);}catch(e){return failed(e);}},
  async pump({deadlineParentMs}){guard();try{await observer.pump(lifecycle,{deadlineParentMs});}catch(e){return failed(e);}},
  finalize({cutoffMs}){
   if(closing){demand(cutoffMs===cutoff,'OBSERVER_BRIDGE_CUTOFF_RESET');return closing;}
   cutoff=cutoffMs;fenced=true;
   for(const w of waiters){clock.clearTimer(w.timer);w.resolve();}
   closing=Promise.resolve().then(async()=>{
    let control=null,trace=null;
    try{control=await lifecycle.finalize({cutoffMs});faults.push(...control.faults);}catch(e){faults.push(String(e.message));}
    try{trace=await observer.close({deadlineParentMs:cutoffMs});if(!trace.evidenceConsistent)faults.push('PGCPU1_OBSERVER_TRACE_INCOMPLETE');}catch(e){faults.push(String(e.message));}
    try{observer.flush(lifecycle);}catch(e){faults.push(String(e.message));}
    finished={evidenceConsistent:!faults.length&&control?.transportClosed===true&&trace?.evidenceConsistent===true,complete:false,nativePending:true,physicalQualified:false,faults:[...faults]};
    return structuredClone(finished);
   });
   return closing;
  },
  async sealEvidence(input){
   try{
    demand(finished?.evidenceConsistent&&!faults.length,'OBSERVER_BRIDGE_INCOMPLETE');
    const state=lifecycle.snapshot(),admission=state.bootstrap.admission,admissionBytes=enc(admission),admissionTraceBytes=await observer.admissionTrace(admission,{graphBytes:input.graphBytes}),e=dec(input.limitBytes,262144),records=observer.records(),starts=records.filter(x=>x.pid===p.base.broker.pid&&x.kind==='start'),ends=records.filter(x=>x.pid===p.base.broker.pid&&x.kind==='exit');
    demand(starts.length===1&&ends.length===1&&starts[0].qpc===e.bootstrap.birthQpc&&ends[0].qpc===e.bootstrap.exitQpc&&ends[0].uncertaintyQpc===e.bootstrap.exitUncertaintyQpc,'OBSERVER_BRIDGE_BROKER_LIFETIME');
    e.chronologySha256=BOOTSTRAP_CHRONOLOGY_V3_SHA256;e.admissionSha256=sha(admissionBytes);e.admissionTraceSha256=sha(admissionTraceBytes);
    const limitBytes=enc(e);
    const result=lifecycle.sealEvidence({...input,admissionBytes,admissionTraceBytes,limitBytes,limitSha256:sha(limitBytes)});
    return {...result,projection:{unboundRawSha256:observer.snapshot().rawSha256,sourceProofSha256:sha(enc(observer.snapshot().proof)),admissionTraceSha256:sha(admissionTraceBytes),boundFramesSha256:sha(Buffer.concat(observer.raw().boundFrames))},complete:false,physicalQualified:false};
   }catch(e){return failed(e);}
  },
  heldDescendants(){demand(finished?.evidenceConsistent&&!faults.length,'OBSERVER_BRIDGE_INCOMPLETE');return lifecycle.heldDescendants();},
  accounting(containerId){demand(finished?.evidenceConsistent&&!faults.length,'OBSERVER_BRIDGE_INCOMPLETE');return lifecycle.accounting(containerId);},
  snapshot(){return {fenced,cutoff,armed:armed.size,bound:bound.size,faults:[...faults],observer:observer.snapshot(),lifecycle:lifecycle.snapshot(),finished:structuredClone(finished),complete:false,nativePending:true,physicalQualified:false};},
  raw(){return {observer:observer.raw(),lifecycle:lifecycle.raw()};}
 });
}

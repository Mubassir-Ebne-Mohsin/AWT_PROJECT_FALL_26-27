/** Eligibility checks, not OS enforcement. Sample/clock dependencies are explicit. */
export const hostLimits=Object.freeze({minimumAvailableMiB:2048,minimumLogicalCpus:4,maxCollectorRssMiB:256,sampleIntervalMs:1000,sampleTimeoutMs:1500,maxSampleGapMs:2500});
export function validateHostSample(sample,expectedPid){
 const reasons=[];if(!sample||!Number.isFinite(sample.availableMiB)||sample.availableMiB<hostLimits.minimumAvailableMiB)reasons.push('memory');
 if(!Number.isSafeInteger(sample?.logicalCpus)||sample.logicalCpus<hostLimits.minimumLogicalCpus)reasons.push('cpu');
 if(sample?.acOnline!==true)reasons.push('power');
 if(sample?.pid!==expectedPid||!Number.isFinite(sample?.rssMiB)||sample.rssMiB<0||sample.rssMiB>hostLimits.maxCollectorRssMiB)reasons.push('collector-rss-or-identity');
 if(sample?.provenance!=='HOST_SAMPLE_V1')reasons.push('provenance');return{valid:reasons.length===0,reasons};
}
export function createHostResourceMonitor({clock,probe,expectedPid}){
 if(!Number.isSafeInteger(expectedPid)||expectedPid<1||!['now','at'].every(k=>typeof clock?.[k]==='function')||!['sample','stop','accounting'].every(k=>typeof probe?.[k]==='function'))throw Error('INVALID_HOST_MONITOR_BINDING');
 let inFlight=null,closed=false,started=false,cancelTick=null,lastCompletion=null,failed=false,notify=()=>{};const samples=[],pendingTimers=new Set(),problems=[];
 const reject=reason=>{failed=true;problems.push(reason);notify(reason);};
 const at=(t,fn)=>{let cancel;cancel=clock.at(t,()=>{pendingTimers.delete(cancel);fn();},0);pendingTimers.add(cancel);return()=>{if(pendingTimers.has(cancel)){cancel();pendingTimers.delete(cancel);}};};
 const check=async()=>{
  if(closed)throw Error('HOST_MONITOR_CLOSED');if(inFlight)return inFlight;const began=clock.now();let timeout,resolveJoin,outcome;const joined=new Promise(r=>resolveJoin=r);inFlight=joined;
  try{
   const value=await new Promise((resolve,rejectPromise)=>{let settled=false;const finish=(error,value)=>{if(settled)return;settled=true;timeout?.();error?rejectPromise(error):resolve(value);};timeout=at(began+hostLimits.sampleTimeoutMs,()=>finish(Error('HOST_SAMPLE_TIMEOUT')));Promise.resolve().then(()=>probe.sample()).then(value=>finish(null,value),error=>finish(error));});
   const ended=clock.now(),validation=validateHostSample(value,expectedPid);if(failed)validation.reasons.push('prior-host-invalidity');if(!Number.isFinite(ended)||ended<began||ended-began>hostLimits.sampleTimeoutMs)validation.reasons.push('sample-clock');
   if(lastCompletion!==null&&ended-lastCompletion>hostLimits.maxSampleGapMs)validation.reasons.push('sample-gap');validation.valid=validation.reasons.length===0;lastCompletion=ended;
   if(samples.length>=10000)throw Error('HOST_SAMPLE_BUDGET');samples.push({...structuredClone(value),beganMs:began,endedMs:ended,validation});if(!validation.valid)reject(validation.reasons.join(','));outcome=validation;return validation;
  }catch(error){reject(error.message);outcome={valid:false,reasons:[error.message]};return outcome;}finally{inFlight=null;resolveJoin(outcome);}
 };
 const tick=()=>{if(closed)return;void check().then(()=>{if(!closed&&!failed)cancelTick=at(clock.now()+hostLimits.sampleIntervalMs,tick);}).catch(error=>reject(error.message));};
 return Object.freeze({check,start(onInvalid){if(started||closed||typeof onInvalid!=='function')throw Error('HOST_MONITOR_ALREADY_STARTED');started=true;notify=onInvalid;if(failed)notify('PREVIOUS_HOST_FAILURE');else cancelTick=at(clock.now()+hostLimits.sampleIntervalMs,tick);},async stop(options){closed=true;const errors=[];for(const cancel of [...pendingTimers])try{cancel();pendingTimers.delete(cancel);}catch(error){errors.push(error);}try{await probe.stop(options);}catch(error){errors.push(error);}if(inFlight)await inFlight;if(errors.length)throw new AggregateError(errors,'HOST_MONITOR_STOP_FAILED');},accounting(){const p=probe.accounting();return{verified:p?.verified===true&&closed&&!inFlight&&pendingTimers.size===0,processes:p?.processes??null,timers:pendingTimers.size,pending:inFlight?1:0,failed,samples:structuredClone(samples),problems:[...problems]};}});
}

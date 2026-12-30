const check=(ok,code)=>{if(!ok)throw new Error(`PGCPU1_CAUSAL_CLOCK_${code}`);};
const time=n=>Number.isFinite(n)&&n>=0&&n<=1e9;
export function pgCpu1LocalNanoseconds(origin,now,domain){
  check(typeof origin==='bigint'&&typeof now==='bigint'&&origin>=0n&&now>=origin&&now-origin<=1000000000000000n&&typeof domain==='string'&&domain.length>0,'COUNTER');
  return {clockDomain:domain,localMs:Number(now-origin)/1e6};
}
export function pgCpu1LocalDuration(start,end,startDomain,endDomain){
  check(typeof startDomain==='string'&&startDomain.length>0&&startDomain===endDomain&&time(start)&&time(end)&&end>=start,'LOCAL_DOMAIN');return end-start;
}
/** Parent interval contains the remote event by message causality only.
 * No offset, equal clock rate, wall-clock epoch or point translation is used. */
export function pgCpu1CausalCapture(frame,eventRemoteMs){
  check(frame&&typeof frame.parentDomain==='string'&&typeof frame.remoteDomain==='string'&&frame.parentDomain&&frame.remoteDomain&&frame.parentDomain!==frame.remoteDomain&&
    [frame.parentSentMs,frame.parentReceivedMs,frame.remoteReceivedMs,frame.remoteSentMs,eventRemoteMs].every(time)&&
    frame.parentReceivedMs>=frame.parentSentMs&&frame.remoteSentMs>=frame.remoteReceivedMs&&eventRemoteMs>=frame.remoteReceivedMs&&eventRemoteMs<=frame.remoteSentMs,'BRACKET');
  return Object.freeze({parentDomain:frame.parentDomain,parentLowerMs:frame.parentSentMs,parentUpperMs:frame.parentReceivedMs,
    remoteDomain:frame.remoteDomain,eventRemoteMs,noOffsetEstimate:true,physicalClockVerified:false});
}
export function validatePgCpu1CausalMonitoring(samples,startParentMs,endParentMs){
  check(Array.isArray(samples)&&samples.length>=2&&samples.length<=10000&&time(startParentMs)&&time(endParentMs)&&endParentMs>=startParentMs,'MONITOR_CONFIG');
  const domain=samples[0]?.parentDomain;check(typeof domain==='string'&&domain.length>0,'MONITOR_DOMAIN');
  for(let i=0;i<samples.length;i++){const s=samples[i];check(s&&s.parentDomain===domain&&time(s.parentLowerMs)&&time(s.parentUpperMs)&&s.parentUpperMs>=s.parentLowerMs&&
    s.parentUpperMs-s.parentLowerMs<=2000&&(i===0||s.parentLowerMs>=samples[i-1].parentUpperMs&&s.parentUpperMs-samples[i-1].parentLowerMs<=2000),'MONITOR_GAP');}
  check(samples[0].parentUpperMs<=startParentMs&&startParentMs-samples[0].parentLowerMs<=2000&&samples.at(-1).parentLowerMs>=endParentMs&&samples.at(-1).parentUpperMs-endParentMs<=2000,'MONITOR_COVERAGE');
  return {valid:true,pointClockTranslation:false,physicalClockVerified:false};
}

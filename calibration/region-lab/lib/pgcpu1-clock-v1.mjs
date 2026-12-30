const check=(ok,code)=>{if(!ok)throw new Error(`PGCPU1_CLOCK_${code}`);};
const finite=x=>Number.isFinite(x)&&Math.abs(x)<=1e9;
/** Engineering interval arithmetic only. Constant clock rate/offset is an
 * explicit synthetic assumption, not an established physical drift bound. */
export function pgCpu1ClockBounds(proof,startWorkerMs,endWorkerMs) {
  check(proof?.origin==='synthetic-engineering'&&typeof proof.parentDomain==='string'&&proof.parentDomain.length>0&&
    typeof proof.workerDomain==='string'&&proof.workerDomain.length>0&&proof.parentDomain!==proof.workerDomain&&
    proof.assumption==='constant-offset-equal-rate'&&Array.isArray(proof.samples)&&proof.samples.length>=2&&proof.samples.length<=10000,'CONFIG');
  check(finite(startWorkerMs)&&finite(endWorkerMs)&&endWorkerMs>=startWorkerMs,'RANGE');
  let lower=-Infinity,upper=Infinity,lastParent=-Infinity,lastWorker=-Infinity;
  for(const s of proof.samples){check(s&&[s.parentSendMs,s.workerReceiveMs,s.workerSendMs,s.parentReceiveMs].every(finite)&&
      s.parentReceiveMs>=s.parentSendMs&&s.workerSendMs>=s.workerReceiveMs&&s.parentSendMs>=lastParent&&s.workerReceiveMs>=lastWorker,'SAMPLE_ORDER');
    if(lastParent!==-Infinity)check(s.parentSendMs-lastParent<=2000,'SAMPLE_GAP');
    lower=Math.max(lower,s.parentSendMs-s.workerReceiveMs);upper=Math.min(upper,s.parentReceiveMs-s.workerSendMs);
    lastParent=s.parentSendMs;lastWorker=s.workerSendMs;
  }
  check(Number.isFinite(lower)&&Number.isFinite(upper)&&lower<=upper&&upper-lower<=1,'OFFSET_INTERSECTION');
  check(proof.samples[0].workerReceiveMs<=startWorkerMs&&proof.samples.at(-1).workerSendMs>=endWorkerMs,'COVERAGE');
  return {parentDomain:proof.parentDomain,workerDomain:proof.workerDomain,offsetLowerMs:lower,offsetUpperMs:upper,
    uncertaintyWidthMs:upper-lower,intervalOnly:true,physicalClockVerified:false,
    assumption:'constant-offset-equal-rate',startWorkerMs,endWorkerMs};
}
export function pgCpu1WorkerToParentInterval(workerMs,bounds){
  check(finite(workerMs)&&workerMs>=bounds?.startWorkerMs&&workerMs<=bounds?.endWorkerMs&&bounds.intervalOnly===true&&
    finite(bounds.offsetLowerMs)&&finite(bounds.offsetUpperMs)&&bounds.offsetLowerMs<=bounds.offsetUpperMs,'TRANSLATION');
  return {lowerMs:workerMs+bounds.offsetLowerMs,upperMs:workerMs+bounds.offsetUpperMs};
}

/**
 * Parent-monotonic <-> native-Stopwatch mapping from measured request/response probe exchanges.
 * Output is DIAGNOSTIC only: a mapping never equals physical qualification or numerical acceptance. SOURCE ONLY.
 */
export const NATIVE_CLOCK_DOMAIN='NATIVE_STOPWATCH_ELAPSED_MS';
export const PARENT_CLOCK_DOMAIN='PARENT_MONOTONIC_MS';
export const clockLimitsV8=Object.freeze({minProbes:3,maxProbes:8,maxRttMs:20,maxBaseUncertaintyMs:25,maxDriftPpm:500,validityMs:70000,maxTotalUncertaintyMs:60});
const bad=code=>{throw Error('CLOCK_'+code);};
const finite=(...v)=>v.every(Number.isFinite);
export function deriveClockMapping({samples,nativeDomain,parentDomain,source,limits=clockLimitsV8}){
  const limitKeys=['minProbes','maxProbes','maxRttMs','maxBaseUncertaintyMs','maxDriftPpm','validityMs','maxTotalUncertaintyMs'];if(!limits||limitKeys.some(k=>!Number.isFinite(limits[k])||limits[k]<0)||!Number.isInteger(limits.minProbes)||!Number.isInteger(limits.maxProbes)||limits.minProbes<3||limits.maxProbes<limits.minProbes||limits.maxProbes>8||limits.maxDriftPpm>=1000000)bad('LIMITS');
  if(nativeDomain!==NATIVE_CLOCK_DOMAIN||parentDomain!==PARENT_CLOCK_DOMAIN)bad('DOMAIN_INCOMPATIBLE');
  if(!['MEASURED_PROBES','INJECTED_TEST'].includes(source))bad('SOURCE');
  if(!Array.isArray(samples)||samples.length<limits.minProbes||samples.length>limits.maxProbes)bad('PROBE_COUNT');
  let previous=null;const rows=samples.map(s=>{
    if(!s||!finite(s.sendParentMs,s.recvParentMs,s.nativeMs)||!Number.isSafeInteger(s.probeId))bad('SAMPLE');
    const rtt=s.recvParentMs-s.sendParentMs;if(rtt<0)bad('BACKWARD_PARENT');if(rtt>limits.maxRttMs)bad('RTT_EXCESSIVE');
    if(previous&&(s.probeId<=previous.probeId||s.sendParentMs<previous.recvParentMs))bad('PROBE_ORDER');
    if(previous&&s.nativeMs<=previous.nativeMs)bad('BACKWARD_NATIVE');
    previous=s;return{lo:s.nativeMs-s.recvParentMs,hi:s.nativeMs-s.sendParentMs,send:s.sendParentMs,mid:(s.sendParentMs+s.recvParentMs)/2,rtt};
  });
  const ref=samples[samples.length-1].recvParentMs,ppm=limits.maxDriftPpm*1e-6;let L=-Infinity,H=Infinity;
  for(const r of rows){const e=ppm*(ref-r.send);L=Math.max(L,r.lo-e);H=Math.min(H,r.hi+e);}
  if(L>H)bad('INCONSISTENT_OR_DRIFT');
  const offsetMs=(L+H)/2,baseUncertaintyMs=(H-L)/2;if(baseUncertaintyMs>limits.maxBaseUncertaintyMs)bad('UNCERTAINTY');
  const validFromParentMs=samples[0].sendParentMs,validUntilParentMs=ref+limits.validityMs;
  const uncertaintyAt=p=>baseUncertaintyMs+ppm*Math.abs(p-ref);
  if(uncertaintyAt(validUntilParentMs)>limits.maxTotalUncertaintyMs)bad('UNCERTAINTY_GROWTH');
  const fresh=now=>{if(!finite(now)||now<validFromParentMs)bad('PARENT_BEFORE_MAPPING');if(now>validUntilParentMs)bad('STALE');};
  const inWindow=p=>{if(!finite(p)||p>validUntilParentMs||uncertaintyAt(p)>limits.maxTotalUncertaintyMs)bad('OUTSIDE_VALIDITY');};
  const mapping={
    nativeDomain,parentDomain,offsetMs,baseUncertaintyMs,driftBoundPpm:limits.maxDriftPpm,referenceParentMs:ref,validFromParentMs,validUntilParentMs,probes:samples.length,
    uncertaintyAt,fresh,
    /** Earlier-than-true native coordinate: safe for kill/cutoff deadlines. */
    nativeEarly:(p,now)=>{fresh(now);inWindow(p);return p+offsetMs-uncertaintyAt(p);},
    nativeLate:(p,now)=>{fresh(now);inWindow(p);return p+offsetMs+uncertaintyAt(p);},
    parentInterval:n=>{if(!Number.isFinite(n))bad('NATIVE_TIME');const est=n-offsetMs,u=uncertaintyAt(est)/(1-ppm);return{lo:est-u,hi:est+u,estimate:est};},
    translateCutoffs(now,c){
      fresh(now);const keys=['start','setupCutoffMs','runCutoffMs','absoluteCutoffMs'];
      if(!c||Object.keys(c).sort().join('|')!==[...keys].sort().join('|')||!keys.every(k=>finite(c[k])))bad('CUTOFF_SHAPE');
      const out={};for(const k of keys)out[k]=mapping.nativeEarly(c[k],now);
      const nowLate=mapping.nativeLate(now,now);
      if(!(out.setupCutoffMs>nowLate))bad('CUTOFF_BOUNDARY');
      if(!(out.start<=nowLate)||out.runCutoffMs<out.setupCutoffMs||out.absoluteCutoffMs<out.runCutoffMs)bad('CUTOFF_ORDER');
      return out;
    },
  };
  return Object.freeze({...mapping,diagnostic:Object.freeze({
    source,measuredProbeExchange:source==='MEASURED_PROBES',kind:'DIAGNOSTIC_CLOCK_MAPPING_NOT_NUMERICAL_ACCEPTANCE',
    numericalAcceptance:false,physicalQualified:false,acceptance:false,
  })});
}
export function summarizeMapping(m){return{offsetMs:m.offsetMs,baseUncertaintyMs:m.baseUncertaintyMs,driftBoundPpm:m.driftBoundPpm,referenceParentMs:m.referenceParentMs,validFromParentMs:m.validFromParentMs,validUntilParentMs:m.validUntilParentMs,probes:m.probes,...m.diagnostic};}
export function createPhysicalClockMapping(){throw Error('CLOCK_MAPPING_PHYSICAL_QUALIFICATION_NOT_AUTHORIZED');}

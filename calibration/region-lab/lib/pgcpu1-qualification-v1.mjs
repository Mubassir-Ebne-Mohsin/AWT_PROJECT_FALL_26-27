import { inspectPgCpu1Evidence } from './pgcpu1-allocator-v1.mjs';
import { verifyPgCpu1SyntheticSetup } from './pgcpu1-spec-v1.mjs';
import { pgCpu1ClockBounds,pgCpu1WorkerToParentInterval } from './pgcpu1-clock-v1.mjs';
import { verifyPgCpu1SyntheticBundle } from './pgcpu1-provenance-v1.mjs';
import { percentile } from './analysis.mjs';
const check=(ok,code)=>{if(!ok)throw new Error(`PGCPU1_QUAL_${code}`);};
const finite=x=>Number.isFinite(x)&&x>=0&&x<=1e9;
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
export function pgCpu1Correlation(x,y,minimum){
  check(Array.isArray(x)&&Array.isArray(y)&&x.length===y.length&&x.every(Number.isFinite)&&y.every(Number.isFinite)&&Number.isSafeInteger(minimum)&&minimum>=2,'CORRELATION_INPUT');
  if(x.length<minimum)return {status:'unavailable',r:null,count:x.length};
  const mx=mean(x),my=mean(y);let xx=0,yy=0,xy=0;
  for(let i=0;i<x.length;i++){const a=x[i]-mx,b=y[i]-my;xx+=a*a;yy+=b*b;xy+=a*b;}
  if(xx===0||yy===0)return {status:'constant',r:0,count:x.length};
  const r=xy/Math.sqrt(xx*yy);check(Number.isFinite(r),'CORRELATION_RESULT');return {status:'available',r:Math.max(-1,Math.min(1,r)),count:x.length};
}
function verifyResources(cell,parentRange){
  const h=cell.hostSamples;check(Array.isArray(h)&&h.length>=2&&h.length<=10000,'HOST_SAMPLES');
  check(h[0].parentMs<=parentRange.lowerMs&&h[0].parentMs>=parentRange.lowerMs-2000&&h[0].availableMiB>=2048&&h.at(-1).parentMs>=parentRange.upperMs&&h.at(-1).parentMs<=parentRange.upperMs+3000,'HOST_COVERAGE');
  for(let i=0;i<h.length;i++){const s=h[i];check(s&&Number.isFinite(s.parentMs)&&Math.abs(s.parentMs)<=1e9&&finite(s.availableMiB)&&s.availableMiB>=1536&&
    Number.isSafeInteger(s.logicalCpus)&&s.logicalCpus>=4&&s.acPower==='Online'&&
    (i===0||s.parentMs>h[i-1].parentMs&&s.parentMs-h[i-1].parentMs<=2000),'HOST_GATE');}
  const c=cell.cleanup;check(c&&c.workerStopped===true&&c.clusterStopped===true&&c.listenerAbsent===true&&c.unresolvedContainers===0&&
    c.unresolvedJobs===0&&finite(c.elapsedMs)&&c.elapsedMs<=5000,'CLEANUP');
}
export function summarizePgCpu1SyntheticCell(cell,qualification){
  const issues=[],flags=[],statistics={},correlations=[];let rows=[];
  try{
    const state=cell.state,checked=inspectPgCpu1Evidence(state);check(state.accepting===false,'COLLECTION_OPEN');
    issues.push(...checked.reasons);verifyPgCpu1SyntheticSetup(cell.setup);
    const end=qualification.warmupMs+qualification.durationMs;
    const bounds=pgCpu1ClockBounds(cell.clockProof,0,state.lastClockMs);check(bounds.workerDomain===state.clockDomain,'CLOCK_DOMAIN');
    verifyResources(cell,{lowerMs:pgCpu1WorkerToParentInterval(0,bounds).lowerMs,upperMs:pgCpu1WorkerToParentInterval(state.lastClockMs,bounds).upperMs});
    check(state.plan.every(r=>r.scheduledMs<end)&&state.lastClockMs>=end&&state.lastClockMs<=end+qualification.drainMs,'OBSERVATION_WINDOW');
    const lateness=state.roots.map(r=>r.offeredMs-r.scheduledMs);
    check(lateness.length>0&&percentile(lateness,.99,1)<=5&&Math.max(...lateness)<=50,'GENERATOR_LATENESS');
    const roots=new Map(state.roots.map(r=>[r.id,r]));
    rows=state.leases.filter(l=>l.outcome!=='pending'&&roots.get(l.rootId).scheduledMs>=qualification.warmupMs&&roots.get(l.rootId).scheduledMs<end);
    const groups={pooled:rows,c0:rows.filter(l=>l.clientId==='c0'),c1:rows.filter(l=>l.clientId==='c1')};
    for(const [name,group]of Object.entries(groups)){
      const minimum=name==='pooled'?400:200;if(group.length<minimum)issues.push(`SAMPLE_MINIMUM:${name}`);
      statistics[name]={};
      for(const metric of ['queryElapsed','leaseLower','leaseUpper']){
        const xs=group.map(l=>metric==='queryElapsed'?l.queryEndMs-l.queryBeginMs:metric==='leaseLower'?Math.max(0,l.releaseBeginMs-l.reserveEndMs):l.releaseEndMs-l.reserveBeginMs);
        check(xs.every(finite),'METRIC');statistics[name][metric]={count:xs.length,mean:xs.length?mean(xs):null,p95:percentile(xs,.95,200)};
      }
      const xs=group.map(l=>l.queryEndMs-l.queryBeginMs);
      const r=pgCpu1Correlation(xs.slice(0,-1),xs.slice(1),name==='pooled'?399:199);
      correlations.push({sequence:name,lag:1,...r});
    }
    const a=groups.c0.map(l=>l.queryEndMs-l.queryBeginMs),b=groups.c1.map(l=>l.queryEndMs-l.queryBeginMs);
    for(const lag of [-1,0,1]){const x=lag===-1?a.slice(1):a,y=lag===1?b.slice(1):b,n=Math.min(x.length,y.length);
      correlations.push({sequence:'c0/c1-index',lag,...pgCpu1Correlation(x.slice(0,n),y.slice(0,n),200)});}
  }catch(error){issues.push(error.message);}
  for(const r of correlations){if(r.status==='unavailable')issues.push(`DEPENDENCE_UNAVAILABLE:${r.sequence}:${r.lag}`);else if(Math.abs(r.r)>.2)flags.push({kind:'dependence',cellId:cell.cellId,...r});}
  return {cellId:cell.cellId,seed:cell.seed,rps:cell.rps,valid:issues.length===0,issues,flags,statistics,correlations,
    completeMeasuredSpans:rows.length,synthetic:true,acceptance:false,canFit:false};
}
export function analyzePgCpu1SyntheticQualification(bundle,trust){
  const verified=verifyPgCpu1SyntheticBundle(bundle,trust),q=verified.proposal.qualification;
  const summaries=verified.cells.map(c=>summarizePgCpu1SyntheticCell(c,q)),byId=new Map(summaries.map(s=>[s.cellId,s]));
  const issues=summaries.flatMap(s=>s.issues.map(reason=>({cellId:s.cellId,reason}))),flags=summaries.flatMap(s=>s.flags),contrasts=[];
  for(const seed of [...new Set(q.cells.map(c=>c.seed))])for(const rps of [64,256])for(const group of ['pooled','c0','c1'])
    for(const metric of q.requiredStabilityMetrics)for(const statistic of ['mean','p95']){
      const low=byId.get(`pgcpu1-qual-8-seed${seed}`)?.statistics[group]?.[metric]?.[statistic],high=byId.get(`pgcpu1-qual-${rps}-seed${seed}`)?.statistics[group]?.[metric]?.[statistic];
      if(!finite(low)||!finite(high)){issues.push({seed,rps,group,metric,statistic,reason:'MISSING_CONTRAST'});continue;}
      const rule=q.stabilityRules,tolerance=Math.max(statistic==='mean'?rule.meanAbsoluteFloorMs:rule.p95AbsoluteFloorMs,(statistic==='mean'?rule.meanRelative:rule.p95Relative)*Math.abs(low));
      const difference=high-low,row={seed,rps,group,metric,statistic,baseline:low,value:high,difference,tolerance,pass:Math.abs(difference)<=tolerance};
      contrasts.push(row);if(!row.pass)flags.push({kind:'stability',...row});
    }
  return {format:'pgcpu1-synthetic-qualification-analysis-v1',origin:'synthetic-engineering',
    classification:issues.length?'inconclusive':flags.length?'candidate_unsupported':'candidate_for_fresh_fitting_only',
    summaries,contrasts,issues,flags,provenance:verified.provenance,acceptance:false,canFit:false,physicalExecutionAuthorized:false,productionCalibrated:false,stage8Complete:false,
    limitations:['Synthetic integration only; no measured qualification or physical clock/source/cleanup authenticity',
      'Clock brackets assume constant offset/equal rate and cannot establish drift between probes',
      'Exact physical source/binary/plan manifests, complete exposure registry and owner execution approval remain absent']};
}

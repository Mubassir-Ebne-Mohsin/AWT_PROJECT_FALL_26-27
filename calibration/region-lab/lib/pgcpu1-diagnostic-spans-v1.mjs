import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
const check=(v,c)=>{if(!v)throw Error(`PGCPU1_DIAGNOSTIC_${c}`);};
const stats=xs=>{const sorted=[...xs].sort((a,b)=>a-b);return {count:xs.length,mean:xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null,p95:xs.length>=200?sorted[Math.ceil(.95*xs.length)-1]:null};};
/** Untrusted/provisional numerical diagnostics only. This does not repair or
 * replace invalid cleanup, resource, SQL, deadline or provenance evidence.
 * No malformed or missing span is silently filtered out. */
export function diagnosticPgCpu1Spans(a,r){
 check(Array.isArray(a.worker?.traces)&&Array.isArray(a.roots)&&Array.isArray(r.plan)&&a.roots.length===r.plan.length,'SHAPE');
 check(['runId','generation','scopeToken','parentDomain','binarySha256'].every(k=>a.context?.[k]===r.context?.[k]),'CONTEXT');const roots=new Map();for(let i=0;i<r.plan.length;i++){const x=a.roots[i],p=r.plan[i];check(x.id===p.id&&x.scheduledMs===p.scheduledMs&&x.cohort===p.cohort&&!roots.has(x.id),'ROOTS');roots.set(x.id,x);}
 const raw=new Map();for(const x of a.raw.filter(x=>x.request?.op==='query')){check(!raw.has(x.request.payload.rootId),'DUPLICATE_RAW');raw.set(x.request.payload.rootId,x);}
 const seen=new Set(),all=[];
 for(const t of a.worker.traces){const root=roots.get(t.rootId),x=raw.get(t.rootId);check(root&&root.admitted===true&&!seen.has(t.rootId)&&['c0','c1'].includes(t.clientId)&&root.clientId===t.clientId&&root.jobId===t.jobId&&x&&x.request.payload.jobId===t.jobId&&x.reply?.payload?.trace&&pgCpu1Hash(JSON.stringify(x.reply.payload.trace))===pgCpu1Hash(JSON.stringify(t))&&t.clockDomain===x.reply.remoteDomain&&['runId','generation','scopeToken','parentDomain','binarySha256'].every(k=>x.request[k]===r.context[k]&&x.reply[k]===r.context[k])&&x.request.role==='worker'&&x.reply.role==='worker'&&x.request.payload.clientId===t.clientId&&x.request.payload.backendPid===t.backendPid&&x.reply.payload.backendPid===t.backendPid&&t.clockCaptureComplete===true&&t.querySettled===true,'LINEAGE');seen.add(t.rootId);
  const keys=['enqueuedMs','reserveBeginMs','reserveEndMs','queryBeginMs','queryEndMs','releaseBeginMs','releaseEndMs'];check(keys.every((k,i)=>Number.isFinite(t[k])&&t[k]>=0&&t[k]<=1e9&&(!i||t[k]>=t[keys[i-1]])),'NUMERIC_ORDER');check(t.releaseEndMs<=x.reply.remoteSentMs,'FRAME_ORDER');
  all.push({rootId:t.rootId,clientId:t.clientId,clockDomain:t.clockDomain,sequence:t.sequence,requestId:x.request.requestId,reserveBeginMs:t.reserveBeginMs,cohort:root.cohort,queryElapsed:t.queryEndMs-t.queryBeginMs,leaseLower:t.releaseBeginMs-t.reserveEndMs,leaseUpper:t.releaseEndMs-t.reserveBeginMs});
 }
 check(raw.size===all.length&&all.length===a.roots.filter(r=>r.admitted).length,'COMPLETE_POPULATION');const rows=all.filter(r=>r.cohort==='measured'),statistics={},issues=[];
 for(const [name,group]of Object.entries({pooled:rows,c0:rows.filter(x=>x.clientId==='c0'),c1:rows.filter(x=>x.clientId==='c1')})){statistics[name]=Object.fromEntries(['queryElapsed','leaseLower','leaseUpper'].map(k=>[k,stats(group.map(x=>x[k]))]));if(group.length<(name==='pooled'?400:200))issues.push(`SAMPLE_MINIMUM:${name}`);}
 return {rows,statistics,issues,retainedWarmupSpans:all.length-rows.length,diagnosticOnly:true};
}

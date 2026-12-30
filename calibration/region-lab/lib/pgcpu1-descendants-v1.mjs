/** Data-only sealed descendant reconciliation. No OS-origin or DLL-completeness grant. */
import {inspectAcquisitionPlan,decodeAcquisitionDto,encodeAcquisitionDto,acquisitionHash,fields,demand,validateIdentity,validateContext,sameContext,qpc,isHash,isTime} from './pgcpu1-acquisition-plan-v1.mjs';
import {assertAcquisitionJournalPlan} from './pgcpu1-acquisition-journal-v1.mjs';
const results=new WeakMap();
const key=i=>i.pid+':'+i.creationFileTime;
const same=(a,b)=>encodeAcquisitionDto(a).equals(encodeAcquisitionDto(b));
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
export function reconcileAcquisitionDescendants({plan,journal,evidenceBytes,evidenceSha256}) {
 const p=inspectAcquisitionPlan(plan),j=assertAcquisitionJournalPlan(journal,plan);
 demand(!j.invalid&&j.cutoff!==null,'GRAPH_JOURNAL');
 demand(isHash(evidenceSha256)&&acquisitionHash(evidenceBytes)===evidenceSha256,'GRAPH_BYTES');
 const e=decodeAcquisitionDto(evidenceBytes,8388608);
 fields(e,['format','context','planSha256','schemaSha256','traceSha256','sealQpc','completedMs','source','rootLifetimes','events','accounting']);validateContext(e.context);
 demand(e.format==='pgcpu1-descendant-evidence-v1'&&sameContext(e.context,p.context)&&e.planSha256===p.planSha256&&e.schemaSha256===p.schemaSha256&&isHash(e.traceSha256),'GRAPH_SCOPE');
 demand(isTime(e.completedMs)&&e.completedMs<j.cutoff&&e.completedMs>=Math.max(...j.roots.map(r=>r.lastObservedMs)),'GRAPH_DEADLINE');const seal=qpc(e.sealQpc);
 fields(e.source,['controllerStopped','consumerEof','consumerClosed','eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus','unresolvedEvents','unknownEvents']);
 demand(['controllerStopped','consumerEof','consumerClosed'].every(k=>e.source[k]===true)&&['eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus','unresolvedEvents','unknownEvents'].every(k=>e.source[k]===0),'GRAPH_SOURCE');
 demand(Array.isArray(e.rootLifetimes)&&e.rootLifetimes.length===j.roots.length&&Array.isArray(e.events)&&e.events.length+j.sequence<=8192&&Array.isArray(e.accounting),'GRAPH_CAP');
 const roots=new Map(),all=new Map(),nonces=new Set(),leases=new Set();
 for(const r of j.roots){demand(r.index===5&&r.identity,'GRAPH_ROOT_EXIT');const matches=e.rootLifetimes.filter(x=>x.launchKey===r.launchKey);demand(matches.length===1,'GRAPH_ROOT_JOIN');const x=matches[0];fields(x,['launchKey','identity','birthQpc','exitQpc']);validateIdentity(x.identity);
  demand(same(x.identity,r.identity)&&x.exitQpc===r.exitQpc&&qpc(x.birthQpc)<=qpc(r.createdQpc)&&qpc(x.exitQpc)>=qpc(r.resumeQpc)&&qpc(x.exitQpc)<=seal,'GRAPH_ROOT_IDENTITY');
  const k=key(x.identity);demand(!all.has(k),'GRAPH_ROOT_DUPLICATE');const n={...x,role:r.profile,containerId:x.identity.containerId};roots.set(r.launchKey,n);all.set(k,n);nonces.add(x.identity.nonce);leases.add(x.identity.handleLeaseId);
 }
 const starts=new Map(),exits=new Map();
 for(const event of e.events){
  fields(event,event.kind==='start'?['kind','identity','parent','qpc','uncertaintyQpc']:['kind','identity','qpc','uncertaintyQpc']);
  demand(['start','exit'].includes(event.kind),'GRAPH_EVENT');validateIdentity(event.identity);const k=key(event.identity),tick=qpc(event.qpc),u=qpc(event.uncertaintyQpc);
  demand(u<=tick&&tick+u<=seal,'GRAPH_EVENT_TIME');
  const map=event.kind==='start'?starts:exits;demand(!map.has(k)&&!all.has(k),'GRAPH_EVENT_DUPLICATE');
  if(event.kind==='start'){validateIdentity(event.parent);demand(event.identity.imageSha256===p.postgresImage.sha256&&event.identity.imageFileId===p.postgresImage.imageFileId,'GRAPH_IMAGE');}
  map.set(k,event);
 }
 demand(starts.size>0&&starts.size===exits.size&&starts.size+roots.size<=1024,'GRAPH_LIFETIMES');
 const pending=new Map(starts);let principal=null;
 while(pending.size){let progress=false;
  for(const [k,start] of pending){const parent=all.get(key(start.parent));if(!parent)continue;
   demand(same(parent.identity,start.parent),'GRAPH_PARENT_IDENTITY');const exit=exits.get(k);demand(exit&&same(exit.identity,start.identity),'GRAPH_EXIT_IDENTITY');
   const birth=qpc(start.qpc),bu=qpc(start.uncertaintyQpc),death=qpc(exit.qpc),du=qpc(exit.uncertaintyQpc);
   demand(birth+bu<=death-du,'GRAPH_LIFETIME_ORDER');
   const parentBirth=qpc(parent.birthQpc)+qpc(parent.birthUncertaintyQpc??'0'),parentDeath=qpc(parent.exitQpc)-qpc(parent.exitUncertaintyQpc??'0');
   demand(birth-bu>=parentBirth&&birth+bu<parentDeath,'GRAPH_PARENT_ALIVE');
   demand(start.identity.containerId===parent.identity.containerId,'GRAPH_CONTAINMENT');
   let role;if(parent.role==='pgctl-start'){demand(principal===null,'GRAPH_SINGLE_POSTMASTER');role='postgres';principal=k;demand(birth-bu>=qpc(j.roots.find(r=>r.launchKey===parent.launchKey).resumeQpc),'GRAPH_PRE_RESUME');}
   else{demand(['postgres','postgres-descendant'].includes(parent.role),'GRAPH_EDGE');role='postgres-descendant';}
   demand(!nonces.has(start.identity.nonce)&&!leases.has(start.identity.handleLeaseId),'GRAPH_IDENTITY_REUSE');nonces.add(start.identity.nonce);leases.add(start.identity.handleLeaseId);
   all.set(k,{identity:start.identity,parent:start.parent,birthQpc:start.qpc,birthUncertaintyQpc:start.uncertaintyQpc,exitQpc:exit.qpc,exitUncertaintyQpc:exit.uncertaintyQpc,role});pending.delete(k);progress=true;
  }
  demand(progress,'GRAPH_UNRESOLVED');
 }
 demand(principal!==null,'GRAPH_NO_POSTMASTER');
 const lifetimes=[...all.values()];
 for(let a=0;a<lifetimes.length;a++)for(let b=a+1;b<lifetimes.length;b++){const x=lifetimes[a],y=lifetimes[b];if(x.identity.pid===y.identity.pid){const xEnd=qpc(x.exitQpc)+qpc(x.exitUncertaintyQpc??'0'),yEnd=qpc(y.exitQpc)+qpc(y.exitUncertaintyQpc??'0');demand(xEnd<qpc(y.birthQpc)-qpc(y.birthUncertaintyQpc??'0')||yEnd<qpc(x.birthQpc)-qpc(x.birthUncertaintyQpc??'0'),'GRAPH_PID_OVERLAP');}}
 const jobs=new Map();for(const n of lifetimes)jobs.set(n.identity.containerId,(jobs.get(n.identity.containerId)??0)+1);
 demand(e.accounting.length===jobs.size,'GRAPH_ACCOUNTING_COUNT');const seen=new Set();for(const a of e.accounting){fields(a,['containerId','totalProcesses','activeProcesses','limitViolations']);demand(jobs.has(a.containerId)&&!seen.has(a.containerId)&&a.totalProcesses===jobs.get(a.containerId)&&a.activeProcesses===0&&a.limitViolations===0,'GRAPH_ACCOUNTING');seen.add(a.containerId);}
 const data=freeze({planSha256:p.planSha256,evidenceSha256,traceSha256:e.traceSha256,schemaSha256:e.schemaSha256,completedMs:e.completedMs,sealQpc:e.sealQpc,postmaster:all.get(principal),lifetimes,accounting:e.accounting});
 const result=Object.freeze({format:'pgcpu1-descendant-contract-v1',metadataConsistent:true,nativePending:true,complete:false,physicalQualified:false});results.set(result,{plan,data});return result;
}
export function inspectAcquisitionDescendants(result,plan){const s=results.get(result);demand(s&&s.plan===plan,'PRIVATE_GRAPH');return s.data;}

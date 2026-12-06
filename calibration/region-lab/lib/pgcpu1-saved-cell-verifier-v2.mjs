/** Independent replay of recorded wire/setup/checksum/helper/cleanup data for typed coordinator v3.
 * Verifies internal evidence consistency with PgCpu1TypedOwnershipV2 (no legacy broker coercion). */
import {PGCPU1_SETTINGS,isPgCpu1QueryResult,pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
import {PgCpu1TypedOwnershipV2,TYPED_OWNERSHIP_PROTOCOL} from './pgcpu1-typed-ownership-v2.mjs';
import {validatePgCpu1SamplerReply} from './pgcpu1-resource-bridges-v1.mjs';

const check=(v,c)=>{if(!v)throw Error(`PGCPU1_SAVED_V2_${c}`);};
const finite=n=>Number.isFinite(n)&&n>=0&&n<=1e9;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function verifyPgCpu1SavedCellV2(a,r){
 check(a.format==='pgcpu1-typed-collector-v3'&&a.coordinatorOwnership===TYPED_OWNERSHIP_PROTOCOL,'FORMAT');
 check(a.state==='DONE'&&a.context.binarySha256===r.context.binarySha256&&a.sourceBinding.runtime.nodeSha256===a.context.binarySha256&&a.cleanup.pendingSources===0&&a.cleanup.activeHelpers===0&&Array.isArray(a.sources)&&a.sources.every(s=>s.source==='fulfilled'&&s.wrapper==='success'),'SETTLED');
 check(a.lifecycle?.pendingSources===0&&a.lifecycle.busyClients?.length===0&&a.lifecycle.cleanup?.cleanupComplete===true&&Array.isArray(a.worker.wire.records)&&a.worker.wire.pending===0&&a.worker.wire.faults.length===0,'PENDING');
 const roles={worker:[],sampler:[]},seq={worker:0,sampler:0},last={worker:0,sampler:0};
 for(const item of a.raw){
  const q=item.request,w=item.reply;
  check(q&&w&&Object.hasOwn(roles,q.role)&&q.protocol==='pgcpu1-bridge-v1'&&['runId','generation','scopeToken','role','parentDomain','remoteDomain','binarySha256','requestId','op','protocol'].every(k=>q[k]===w[k])&&['runId','generation','scopeToken','parentDomain','binarySha256'].every(k=>q[k]===a.context[k])&&q.remoteDomain===`${q.role}-clock`&&Number.isSafeInteger(q.requestId)&&q.requestId>0&&w.remoteSequence===++seq[q.role]&&[q.parentSentMs,q.deadlineParentMs,w.remoteReceivedMs,w.remoteSentMs].every(finite)&&q.deadlineParentMs>q.parentSentMs&&q.deadlineParentMs-q.parentSentMs<=5000&&w.remoteReceivedMs<=w.remoteSentMs&&w.remoteSentMs>=last[q.role],'WIRE_IDENTITY');
  last[q.role]=w.remoteSentMs;roles[q.role].push(item);
 }
 for(const list of Object.values(roles)){const ids=list.map(x=>x.request.requestId).sort((a,b)=>a-b);check(ids.every((n,i)=>n===i+1),'WIRE_COVERAGE');}
 const records=new Map(a.worker.wire.records.map(x=>[x.requestId,x]));
 check(records.size===roles.worker.length&&a.worker.wire.records.length===records.size,'RECORD_COVERAGE');
 const clients=new Map(),roots=new Map(a.roots.map(x=>[x.id,x]));
 for(const {request:q,reply:w} of [...roles.worker].sort((a,b)=>a.request.requestId-b.request.requestId)){
  const rec=records.get(q.requestId),p=q.payload,out=w.payload;
  check(rec&&rec.op===q.op&&rec.requestSha256===pgCpu1Hash(JSON.stringify(q))&&rec.responseSha256===pgCpu1Hash(JSON.stringify(w))&&rec.status==='complete'&&rec.parentSentMs===q.parentSentMs&&rec.deadlineParentMs===q.deadlineParentMs&&finite(rec.parentReceivedMs)&&rec.parentReceivedMs>=q.parentSentMs&&rec.parentReceivedMs<q.deadlineParentMs,'RAW_HASH');
  if(['open','set','settings','oracle'].includes(q.op))check(rec.parentReceivedMs<=a.exposureStartParentMs,'SETUP_AFTER_EXPOSURE');
  check(p&&['c0','c1'].includes(p.clientId)&&out?.clientId===p.clientId,'CLIENT');
  let c=clients.get(p.clientId);
  if(q.op==='open'){check(!c&&Number.isSafeInteger(out.backendPid)&&out.backendPid>0&&![...clients.values()].some(c=>c.pid===out.backendPid),'OPEN');clients.set(p.clientId,{pid:out.backendPid,sets:new Set(),settings:false,oracle:false,ended:false});continue;}
  check(c&&!c.ended&&p.backendPid===c.pid&&out.backendPid===c.pid,'BACKEND');
  if(q.op==='set'){check(!c.oracle&&Object.hasOwn(PGCPU1_SETTINGS,p.name)&&p.value===PGCPU1_SETTINGS[p.name]&&!c.sets.has(p.name)&&out.applied===true&&out.name===p.name&&out.value===p.value,'SET');c.sets.add(p.name);}
  else if(q.op==='settings'){check(c.sets.size===4&&!c.settings&&!c.oracle&&out.settings&&Object.keys(out.settings).length===4&&Object.entries(PGCPU1_SETTINGS).every(([k,v])=>out.settings[k]===v||k==='statement_timeout'&&out.settings[k]==='2s'),'SETTINGS');c.settings=true;}
  else if(q.op==='oracle'){check(c.settings&&!c.oracle&&isPgCpu1QueryResult(out.result),'ORACLE');c.oracle=true;}
  else if(q.op==='query'){const root=roots.get(p.rootId);check(c.oracle&&root?.admitted===true&&root.clientId===p.clientId&&root.jobId===p.jobId&&root.rawSettledParentMs>=rec.parentReceivedMs,'QUERY');check(out.trace?.outcome==='success'?isPgCpu1QueryResult(out.result)&&!out.errorCode:out.trace?.outcome==='error'&&out.errorCode==='QUERY_FAILED'&&!out.result,'CHECKSUM');}
  else if(q.op==='end'){check(c.oracle&&out.closed===true&&out.remainingJobs===0&&q.deadlineParentMs===a.cleanup.cutoffParentMs&&q.parentSentMs>=a.qualificationWindow.drainEndParentMs&&rec.parentReceivedMs<=a.cleanup.completedParentMs,'END');c.ended=true;}
  else check(false,'UNKNOWN_SQL_OP');
 }
 check(clients.size===2&&[...clients.values()].every(c=>c.ended),'CLIENT_COVERAGE');
 check(roles.sampler.length===a.samples.length,'SAMPLE_COVERAGE');
 for(let i=0;i<roles.sampler.length;i++){
  const {request:q,reply:w}=roles.sampler[i],s=a.samples[i];
  check(q.op==='sample'&&q.payload.tick===i&&q.payload.preflight===(i===0),'SAMPLE_ORDER');
  const checked=validatePgCpu1SamplerReply({payload:w.payload,requestId:q.requestId,bracket:{parentDomain:q.parentDomain,remoteDomain:q.remoteDomain,parentSentMs:q.parentSentMs,parentReceivedMs:s.parentUpperMs,remoteReceivedMs:w.remoteReceivedMs,remoteSentMs:w.remoteSentMs}},{preflight:i===0,expectedTick:i,expectedHelperSha256:a.sourceBinding.runtime.helperSha256});
  check(equal(checked,s),'SAMPLE_RAW');
 }
 const o=a.ownership;
 check(o&&o.ownershipProtocol===TYPED_OWNERSHIP_PROTOCOL&&o.context&&['runId','generation','scopeToken','parentDomain'].every(k=>o.context[k]===a.context[k])&&o.activeHelpers===0&&Array.isArray(o.helpers)&&Array.isArray(o.faults)&&o.faults.length===0,'OWNERSHIP');
 let now=0;
 const ledger=new PgCpu1TypedOwnershipV2({context:a.context,ownerPid:o.ownerPid,now:()=>now});
 for(const member of o.persistent)ledger.registerPersistent(member.role,member);
 const cutoff=a.cleanup.cutoffParentMs,start=cutoff-5000;
 check(finite(start)&&a.cleanup.completedParentMs>=start&&a.cleanup.completedParentMs<cutoff,'CLEANUP_BUDGET');
 const events=[{at:start,kind:'freeze'}];
 for(const h of o.helpers){
  check(finite(h.registeredParentMs)&&finite(h.closedParentMs)&&h.closedParentMs>=h.registeredParentMs&&h.registeredParentMs<=start&&h.closedParentMs<cutoff&&h.closedParentMs<=a.cleanup.completedParentMs&&h.proofSha256===pgCpu1Hash(JSON.stringify(h.proof)),'HELPER_PROOF');
  events.push({at:h.registeredParentMs,kind:'register',h},{at:h.closedParentMs,kind:'close',h});
 }
 const priority={register:0,close:1,freeze:2};
 events.sort((a,b)=>a.at-b.at||priority[a.kind]-priority[b.kind]);
 for(const e of events){
  now=e.at;
  if(e.kind==='register')ledger.registerHelper(e.h.requestId,e.h.binding);
  else if(e.kind==='close')ledger.finishHelper(e.h.requestId,e.h.binding.scopeId,e.h.proof);
  else ledger.freeze(cutoff);
 }
 check(finite(a.typedCleanupProof?.observedParentMs)&&a.typedCleanupProof.observedParentMs<=a.cleanup.completedParentMs,'CLEANUP_COMPLETION');
 now=a.cleanup.completedParentMs;
 ledger.verifyScope(a.typedCleanupProof);
 check(roles.sampler.length===o.helpers.length,'HELPER_COVERAGE');
 const byRequest=new Map(o.helpers.map(h=>[h.requestId,h]));
 check(byRequest.size===o.helpers.length,'HELPER_IDENTITY');
 for(const [i,{request:q,reply:w}] of roles.sampler.entries()){
  const h=byRequest.get(q.requestId),native=w.payload.nativeEvidence;
  check(h&&h.registeredParentMs>=q.parentSentMs&&h.closedParentMs<=a.samples[i].parentUpperMs&&native&&equal(native.binding,h.binding)&&equal(native.proof,h.proof),'HELPER_RAW');
 }
 return {valid:true,coordinatorOwnership:TYPED_OWNERSHIP_PROTOCOL,workerRequests:roles.worker.length,samplerRequests:roles.sampler.length,physicalEvidenceAccepted:false};
}

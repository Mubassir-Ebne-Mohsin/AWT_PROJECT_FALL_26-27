/** Versioned independent DNS: fallback only for an unavailable cached endpoint. */
/** Independent explicit-route DNS reference with selected cohorts and constant lookup delay. */
import {boundedNumber as num,boundedInteger as int,exactFields,bestEffort,referenceIo} from './reference-io.mjs';
export function createReferenceDns(config,io){
 exactFields(config,['healthCheckMs','unhealthyThreshold','healthyThreshold','answerTtlMs','lookupMs','endMs','stopMs','operations','candidates','cohorts']);const p=structuredClone(config);
 int(p.healthCheckMs,500,60000,'DNS_HEALTH_INTERVAL');for(const k of ['unhealthyThreshold','healthyThreshold'])int(p[k],1,10,k);int(p.answerTtlMs,1000,300000,'DNS_TTL');int(p.lookupMs,0,10000,'DNS_LOOKUP');num(p.endMs,1,3720000,'END');num(p.stopMs,p.endMs,3780000,'STOP');
 const validNames=(values,max)=>Array.isArray(values)&&values.length>0&&values.length<=max&&new Set(values).size===values.length&&values.every(s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(s));
 if(!validNames(p.operations,8)||!validNames(p.candidates,3)||!Array.isArray(p.cohorts)||!p.cohorts.length||p.cohorts.length>6||typeof io.available!=='function')throw Error('INVALID_DNS_REFERENCE');
 const cohorts=new Map();for(const co of p.cohorts){exactFields(co,['id','initialState','remainingTtlMs','minTtlMs','maxTtlMs','respectsFallback']);if(!validNames([co.id],1)||cohorts.has(co.id)||!['warm','cold'].includes(co.initialState)||typeof co.respectsFallback!=='boolean')throw Error('INVALID_DNS_COHORT');int(co.remainingTtlMs,0,p.answerTtlMs,'INITIAL_TTL');int(co.minTtlMs,1000,300000,'MIN_TTL');int(co.maxTtlMs,co.minTtlMs,300000,'MAX_TTL');if(co.initialState==='cold'&&co.remainingTtlMs!==0)throw Error('COLD_TTL');if(co.respectsFallback&&typeof io.applicationRoute!=='function')throw Error('FALLBACK_ROUTE_REQUIRED');cohorts.set(co.id,co);}
 const c=referenceIo(io),health=new Map(),cache=new Map(),pending=new Map(),ids=new Set();let closing=false,cancelHealth=null;
 const available=id=>{const b=io.available(id,c.now());if(typeof b!=='boolean')throw Error('DNS_AVAILABILITY_UNVERIFIED');return b;};
 for(const id of p.candidates)health.set(id,{healthy:available(id),bad:0,good:0});
 const choose=()=>p.candidates.find(id=>health.get(id).healthy)??null;let published=choose();
 const counts={resolutions:0,hits:0,misses:0,coalesced:0,lookupsStarted:0,lookupsCompleted:0,lookupDeadlineExpiries:0,cancelled:0,staleSent:0,staleAnswers:0,authoritativeChanges:0};
 for(const co of cohorts.values())for(const op of p.operations)cache.set(co.id+'|'+op,{answer:co.initialState==='warm'?published:null,expires:co.initialState==='warm'?co.remainingTtlMs:0,flight:null});
 const snapshot=()=>({published,pending:pending.size,inFlight:[...cache.values()].filter(v=>v.flight&&!v.flight.done).length,liveTimers:c.size(),closing,...counts});
 const finish=(w,error,answer)=>{if(w.done)return false;w.done=true;w.cancelDeadline?.();pending.delete(w.id);w.cell.flight?.waiters.delete(w.id);if(error==='DEADLINE')counts.lookupDeadlineExpiries++;if(error==='CANCELLED')counts.cancelled++;c.emit('dns-root-terminal',{id:w.id,error,answer});w.callback({error,entry:answer});return true;};
 const dispatch=(w,answer)=>{if(w.done)return false;if(c.now()>=w.deadline)return finish(w,'DEADLINE',null);let chosen=answer;const cachedUnavailable=answer!==null&&!available(answer);if(cachedUnavailable)counts.staleAnswers++;if(w.cohort.respectsFallback&&cachedUnavailable){chosen=io.applicationRoute(answer,c.now());if(chosen!==null&&!p.candidates.includes(chosen))throw Error('INVALID_APPLICATION_FALLBACK');}const stale=chosen!==null&&!available(chosen);if(stale)counts.staleSent++;c.emit('dns-dispatch',{id:w.id,cachedAnswer:answer,entry:chosen,stale,fallbackEnabled:w.cohort.respectsFallback});return finish(w,chosen===null||stale?'UNAVAILABLE':null,chosen);};
 const healthTick=()=>{if(closing||c.now()>=p.endMs)return;for(const [id,h]of health){if(available(id)){h.good++;h.bad=0;if(h.good>=p.healthyThreshold)h.healthy=true;}else{h.bad++;h.good=0;if(h.bad>=p.unhealthyThreshold)h.healthy=false;}}const next=choose();if(next!==published){published=next;counts.authoritativeChanges++;c.emit('dns-authoritative-answer',{entry:published});}if(c.now()+p.healthCheckMs<p.endMs)cancelHealth=c.at(c.now()+p.healthCheckMs,healthTick);};
 if(p.healthCheckMs<p.endMs)cancelHealth=c.at(p.healthCheckMs,healthTick);
 return Object.freeze({
  resolve({id,cohortId,operationId,deadlineMs},callback){if(typeof id!=='string'||!id||id.length>96||ids.has(id)||typeof callback!=='function')throw Error('INVALID_DNS_REQUEST');if(ids.size>=100000)throw Error('DNS_REQUEST_BUDGET');num(deadlineMs,0,p.stopMs,'DNS_DEADLINE');const cohort=cohorts.get(cohortId),cell=cache.get(cohortId+'|'+operationId);if(!cohort||!cell)throw Error('UNKNOWN_DNS_SCOPE');ids.add(id);if(closing||deadlineMs<=c.now()){callback({error:closing?'CLOSED':'DEADLINE',entry:null});return Object.freeze({cancel:()=>false});}counts.resolutions++;
   const w={id,deadline:deadlineMs,cohort,cell,callback,done:false,cancelDeadline:null};
   if(c.now()<cell.expires){counts.hits++;dispatch(w,cell.answer);return Object.freeze({cancel:()=>false});}
   counts.misses++;pending.set(id,w);w.cancelDeadline=c.at(deadlineMs,()=>finish(w,'DEADLINE',null),0);
   if(cell.flight&&!cell.flight.done){counts.coalesced++;cell.flight.waiters.set(id,w);}else{
    const flight={done:false,waiters:new Map([[id,w]])};cell.flight=flight;counts.lookupsStarted++;c.emit('dns-lookup-start',{cohortId,operationId});const completeAt=c.now()+p.lookupMs;
    if(completeAt<=p.stopMs)c.at(completeAt,()=>{if(flight.done)return;flight.done=true;cell.answer=published;cell.expires=c.now()+Math.max(cohort.minTtlMs,Math.min(cohort.maxTtlMs,p.answerTtlMs));counts.lookupsCompleted++;const waiters=[...flight.waiters.values()];flight.waiters.clear();cell.flight=null;c.emit('dns-cache-answer',{cohortId,operationId,entry:cell.answer,expires:cell.expires});bestEffort(waiters.map(row=>()=>dispatch(row,cell.answer)));});
   }
   return Object.freeze({cancel:()=>finish(w,'CANCELLED',null)});
  },snapshot,
  stop(){closing=true;bestEffort([()=>cancelHealth?.(),...[...pending.values()].map(w=>()=>finish(w,'CANCELLED',null))]);},
  force(){closing=true;bestEffort([()=>c.clear(),...[...pending.values()].map(w=>()=>finish(w,'CANCELLED',null)),()=>{for(const cell of cache.values()){if(cell.flight){cell.flight.done=true;cell.flight.waiters.clear();cell.flight=null;}}}]);},
 });
}

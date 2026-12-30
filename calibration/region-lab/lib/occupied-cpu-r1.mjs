import { createHash } from "node:crypto";
export const CPU_RESOURCES = Object.freeze({ single:["app"], replicas:["app-1","app-2"], cache:["backend"], queue:["worker"], external:["external"], failover:["primary","fallback"] });
export const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const check=(ok,code)=>{if(!ok)throw new Error("OCCUPIED_CPU_"+code);};
const finite=n=>Number.isFinite(n)&&n>=0;
const identity=s=>typeof s==="string"&&s.length>0&&s.length<=128;
const key=x=>JSON.stringify([x.sessionId,x.rootId,x.jobId,x.resourceId]);
export function validateOccupiedSpan(s,context){
 check(s&&s.sessionId===context.sessionId&&s.clockId===context.clockId,"CLOCK_SESSION");
 check(Number.isSafeInteger(s.rootId)&&s.rootId>=0&&s.rootId<=50000&&identity(s.jobId)&&context.resources.includes(s.resourceId)&&identity(s.slotId),"IDENTITY");
 check(s.outcome==="success"&&[s.q,s.s,s.b,s.e,s.f,context.fixtureEndMs].every(finite)&&s.q<=s.s&&s.s<=s.b&&s.b<=s.e&&s.e<=s.f&&s.f<=context.fixtureEndMs,"SPAN_ORDER_OR_OUTCOME");
 check(s.f-s.s<=60000,"SPAN_BOUND");
 return {occupiedMs:s.f-s.s,processingMs:s.e-s.b,overheadMs:(s.b-s.s)+(s.f-s.e),queueWaitMs:s.s-s.q};
}
/** Clock-injected fixture hook; never opens sockets, starts workers or measures hardware. */
export class OccupiedCpuTrace {
 constructor({family,sessionId,clockId,clock,workerClockId}){
  check(CPU_RESOURCES[family]&&identity(sessionId)&&identity(clockId)&&clockId===workerClockId&&typeof clock==="function","TRACE_CONFIG");
  this.family=family;this.sessionId=sessionId;this.clockId=clockId;this.clock=clock;this.jobs=new Map();this.spans=[];this.slots=new Map();this.lastClock=0;
 }
 now(){const t=this.clock();check(finite(t)&&t>=this.lastClock,"CLOCK_REGRESSION");this.lastClock=t;return t;}
 enqueue(rootId,jobId,resourceId){
  check(Number.isSafeInteger(rootId)&&rootId>=0&&rootId<=50000&&identity(jobId)&&CPU_RESOURCES[this.family].includes(resourceId),"ENQUEUE_IDENTITY");
  const job={sessionId:this.sessionId,clockId:this.clockId,rootId,jobId,resourceId,q:this.now(),state:"queued"};const id=key(job);
  check(!this.jobs.has(id)&&this.jobs.size<50000,"DUPLICATE_OR_JOB_LIMIT");this.jobs.set(id,job);return id;
 }
 reserve(id,slotId){const j=this.jobs.get(id);check(j?.state==="queued"&&identity(slotId),"RESERVATION");const slot=j.resourceId+":"+slotId;check(!this.slots.has(slot),"SLOT_BUSY");j.s=this.now();j.slotId=slotId;j.state="running";this.slots.set(slot,id);}
 processed(id,b,e,clockId){const j=this.jobs.get(id);check(j?.state==="running"&&j.b===undefined&&clockId===this.clockId&&finite(b)&&finite(e)&&j.s<=b&&b<=e&&e<=this.now(),"PROCESSING_CLOCK_OR_ORDER");j.b=b;j.e=e;}
 release(id,outcome="success"){
  const j=this.jobs.get(id);check(j?.state==="running"&&["success","failed","interrupted"].includes(outcome),"RELEASE_OWNERSHIP");
  const f=this.now();if(outcome==="success")check(finite(j.b)&&finite(j.e)&&j.e<=f,"INCOMPLETE_PROCESSING");
  const slot=j.resourceId+":"+j.slotId;check(this.slots.get(slot)===id,"SLOT_OWNER");this.slots.delete(slot);j.state=outcome;
  const s={sessionId:j.sessionId,clockId:j.clockId,rootId:j.rootId,jobId:j.jobId,resourceId:j.resourceId,slotId:j.slotId,q:j.q,s:j.s,b:j.b??null,e:j.e??null,f,outcome};this.spans.push(s);return structuredClone(s);
 }
 reject(id){const j=this.jobs.get(id);check(j?.state==="queued","REJECT_AFTER_ADMISSION");j.state="rejected";}
 snapshot(){return {kind:"synthetic-engineering",phase:"engineering",family:this.family,sessionId:this.sessionId,clockId:this.clockId,fixtureEndMs:this.now(),admitted:[...this.jobs.values()].filter(j=>j.s!==undefined).map(j=>({sessionId:j.sessionId,rootId:j.rootId,jobId:j.jobId,resourceId:j.resourceId})),spans:structuredClone(this.spans),openJobs:[...this.jobs.values()].filter(j=>["queued","running"].includes(j.state)).length};}
}
/** Synthetic engineering mapping ONLY. A future full protocol must separately activate fresh physical fitting. */
export function mapOccupiedCpuSynthetic(evidence){
 check(evidence?.kind==="synthetic-engineering"&&evidence.phase==="engineering","NO_PHYSICAL_OR_OLD_DATA_FITTING");
 const resources=CPU_RESOURCES[evidence.family];check(resources&&identity(evidence.sessionId)&&identity(evidence.clockId)&&finite(evidence.fixtureEndMs),"EVIDENCE_CONTEXT");
 check(evidence.openJobs===0&&Array.isArray(evidence.spans)&&Array.isArray(evidence.admitted)&&evidence.spans.length<=50000&&evidence.spans.length===evidence.admitted.length,"COMPLETE_ADMISSION_MANIFEST");
 check(Buffer.byteLength(JSON.stringify(evidence))<=6*1024*1024,"EVIDENCE_BYTES");
 const admitted=new Set(evidence.admitted.map(key));check(admitted.size===evidence.admitted.length,"DUPLICATE_ADMISSION");const seen=new Set(),byResource=Object.fromEntries(resources.map(r=>[r,[]]));
 for(const s of evidence.spans){check(admitted.has(key(s))&&!seen.has(key(s)),"FOREIGN_OR_DUPLICATE_SPAN");seen.add(key(s));byResource[s.resourceId]?.push(validateOccupiedSpan(s,{...evidence,resources}).occupiedMs);check(resources.includes(s.resourceId),"FOREIGN_RESOURCE");}
 const occupiedSlots=new Map();for(const span of [...evidence.spans].sort((a,b)=>a.s-b.s)){const slot=span.resourceId+":"+span.slotId;check(!occupiedSlots.has(slot)||span.s>=occupiedSlots.get(slot),"OVERLAPPING_SLOT");occupiedSlots.set(slot,span.f);}
 const sourceHash=digest(evidence),bindings={};
 for(const resourceId of resources){const chronological=byResource[resourceId];check(chronological.length>=200&&chronological.length<=10000&&chronological.some(v=>v>0),"SAMPLE_COUNT_OR_ZERO");const demand={kind:"empirical",samplesMs:[...chronological].sort((a,b)=>a-b)};
 const body={family:evidence.family,resourceId,sourceKind:"synthetic-engineering",sourceHash,rawOrderHash:digest(chronological),demand,releaseMode:"before_children"};bindings[resourceId]={...body,profileHash:digest(body)};}
 return {family:evidence.family,sourceKind:"synthetic-engineering",bindings,fitHash:digest(bindings)};
}
export function clientComplement({scheduledMs,completedMs,handlerEntryMs,serverPreEndMs}){
 check([scheduledMs,completedMs,handlerEntryMs,serverPreEndMs].every(finite)&&scheduledMs<=handlerEntryMs&&handlerEntryMs<=serverPreEndMs&&serverPreEndMs<=completedMs,"CLIENT_BOUNDARY");return(completedMs-scheduledMs)-(serverPreEndMs-handlerEntryMs);
}

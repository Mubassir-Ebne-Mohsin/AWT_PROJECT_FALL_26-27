import fs from 'node:fs';
import {createHash} from 'node:crypto';
export const PG_STABILITY_SHA='1cec056df593e8dbd200391251bb274abb4e9f195ea59055ba815c1c0496974d';
export const hash=v=>createHash('sha256').update(typeof v==='string'?v:JSON.stringify(v)).digest('hex');
export const ensure=(ok,code)=>{if(!ok)throw new Error('PG_STABILITY_'+code);};
export const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
export function loadPacket(file=new URL('../postgres-stability-r1.proposed.json',import.meta.url)){
 const bytes=fs.readFileSync(file);ensure(createHash('sha256').update(bytes).digest('hex')===PG_STABILITY_SHA,'PACKET_HASH');return JSON.parse(bytes);
}
export function plans(packet=loadPacket()){
 return packet.workload.order.map(cell=>{let t=0;const roots=[];for(let id=0;;id++){const u=(createHash('sha256').update(`pg-stability-r1:${cell.seed}:${cell.rps}:${id}`).digest().readUInt32BE(0)+.5)/4294967296;t+=-Math.log1p(-u)*1000/cell.rps;if(t>=packet.workload.warmupMs+packet.workload.durationMs)break;ensure(id<packet.transport.maxRootsPerCell,'ROOT_BUDGET');roots.push({id,scheduledMs:t});}const body={cell,roots};return{...body,sha256:hash(body)};});
}
export function requirePlan(plan,packet=loadPacket()){
 const expected=plans(packet).find(p=>p.cell.cellId===plan?.cell?.cellId);ensure(expected&&hash(plan)===hash(expected),'PLAN_LINEAGE');return expected;
}
export function gate(receipt,host,{during=false,packet=loadPacket()}={}){
 const reasons=[];
 if(receipt?.proposalSha256!==PG_STABILITY_SHA||receipt.measurementExecution!=='explicitly_authorized'||receipt.attemptsAuthorized!==1||receipt.attemptConsumed)reasons.push('Measured diagnostic is not authorized');
 if(!finite(host?.availableMiB)||host.availableMiB<(during?packet.validity.minAvailableDuringRunMiB:packet.validity.minFreeMemoryMiB))reasons.push('Insufficient or unavailable memory');
 if(!Number.isSafeInteger(host?.logicalCpus)||host.logicalCpus<packet.validity.minLogicalCpus)reasons.push('Insufficient CPU count');
 if(host?.acPower===false)reasons.push('AC power required');
 return{allowed:reasons.length===0,reasons};
}
export function stats(values){
 ensure(Array.isArray(values)&&values.every(finite),'STAT_VALUES');if(!values.length)return{count:0,mean:null,p50:null,p95:null,p99:null};
 const a=[...values].sort((x,y)=>x-y),q=p=>a[Math.ceil(a.length*p)-1];return{count:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:q(.5),p95:a.length>=200?q(.95):null,p99:q(.99)};
}
export function lag1(values,minimum=200){
 ensure(Array.isArray(values)&&values.every(finite),'CORRELATION_VALUES');if(values.length<minimum)return{status:'unavailable',count:values.length,r:null};
 const x=values.slice(0,-1),y=values.slice(1),mx=x.reduce((s,v)=>s+v,0)/x.length,my=y.reduce((s,v)=>s+v,0)/y.length;
 let xx=0,yy=0,xy=0;for(let i=0;i<x.length;i++){xx+=(x[i]-mx)**2;yy+=(y[i]-my)**2;xy+=(x[i]-mx)*(y[i]-my);}
 if(xx===0||yy===0)return{status:'constant',count:values.length,r:0};
 const r=xy/Math.sqrt(xx*yy);ensure(Number.isFinite(r)&&Math.abs(r)<=1+1e-12,'CORRELATION_RANGE');return{status:'available',count:values.length,r};
}
const workerFields=['receivedWorker','acquireBeginWorker','poolAcquireEventWorker','acquireEndWorker','queryBeginWorker','queryEndWorker','releaseBeginWorker','releaseEndWorker'];
export function validateCell(raw,plan,packet=loadPacket()){
 const reasons=[];const fail=code=>{if(!reasons.includes(code))reasons.push(code);};
 try{requirePlan(plan,packet);}catch{fail('plan lineage');}
 if(!raw||!['physical-pg-stability-r1','synthetic-pg-stability-r1'].includes(raw.kind)||raw.cellId!==plan.cell.cellId||raw.planSha256!==plan.sha256||raw.proposalSha256!==PG_STABILITY_SHA)fail('raw lineage');
 if(!Array.isArray(raw?.clients)||!Array.isArray(raw?.queries)||!Array.isArray(raw?.memory)||!Array.isArray(raw?.events))return{valid:false,reasons:[...reasons,'missing raw collections']};
 if(Buffer.byteLength(JSON.stringify(raw))>packet.transport.maxRawBytesPerCell||raw.events.length+raw.queries.length+raw.clients.length>packet.transport.maxRecordsPerCell)fail('raw budget');
 if(!Number.isSafeInteger(raw.outstandingPeak)||!Number.isSafeInteger(raw.admittedPeak)||raw.outstandingPeak<0||raw.admittedPeak<0)fail('missing peak counters');
 if(raw.collectorFailure||raw.poolErrors?.length||raw.openJobs!==0||raw.cleanupComplete!==true||raw.outstandingPeak>1000||raw.admittedPeak>130)fail('collection or cleanup failed');
 if(!finite(raw.parentTimeOrigin)||!finite(raw.workerTimeOrigin)||typeof raw.workerGeneration!=='string')fail('clock origins/generation');
 if(!finite(raw.anchorParent)||!finite(raw.endParent)||raw.endParent<raw.anchorParent||!finite(raw.workerClockEnd)||!finite(raw.beginRoundTripMs)||raw.beginRoundTripMs>packet.validity.maxFixtureBeginRoundTripMs)fail('clock/handshake');
 if(!raw.prewarm||raw.prewarm.queryCount!==2||new Set(raw.prewarm.connectionIds).size!==2)fail('two-client prewarm');
 if(raw.clients.length!==plan.roots.length)fail('scheduled root count');const clientMap=new Map(),late=[];
 for(const c of raw.clients){const expected=plan.roots[c.id];if(!expected||clientMap.has(c.id)||c.scheduledParent!==raw.anchorParent+expected.scheduledMs||!finite(c.clientTerminalParent)||c.clientTerminalParent<c.scheduledParent||c.clientTerminalParent>raw.endParent||!['success','timeout','queue_full','error','not_sent'].includes(c.status))fail('client identity/terminal');clientMap.set(c.id,c);
  if(!finite(c.sentParent)||c.sentParent<c.scheduledParent||c.sentParent>c.scheduledParent+1000||c.status==='not_sent')fail('unsent/expired root');else late.push(c.sentParent-c.scheduledParent);
  if(c.status==='success'&&c.clientTerminalParent>=c.scheduledParent+1000)fail('late client success');if(c.status==='timeout'&&c.clientTerminalParent<c.scheduledParent+1000)fail('early timeout');
 }
 if(late.length){if([...late].sort((a,b)=>a-b)[Math.ceil(.99*late.length)-1]>packet.validity.maxSendLatenessP99Ms||Math.max(...late)>packet.validity.maxSendLatenessMs)fail('send lateness');}
 if(!raw.memory.length||raw.memory[0].elapsedMs>1000||raw.endParent-raw.anchorParent-raw.memory.at(-1)?.elapsedMs>2000)fail('missing memory monitoring');
 for(let i=0;i<raw.memory.length;i++){const m=raw.memory[i];if(!finite(m.elapsedMs)||!finite(m.availableMiB)||m.availableMiB<1536||m.acPower===false||!finite(m.parentRssMiB)||!finite(m.workerRssMiB)||(i&&m.elapsedMs-raw.memory[i-1].elapsedMs>2000)||(i&&m.elapsedMs<=raw.memory[i-1].elapsedMs))fail('resource gate');}
 const seen=new Set(),admitted=Array.isArray(raw.admitted)?raw.admitted:[];if(!Array.isArray(raw.admitted))fail('admitted manifest');if(!Array.isArray(admitted)||new Set(admitted).size!==admitted.length||admitted.length!==raw.queries.length)fail('admitted manifest');const admittedSet=new Set(admitted),eventIndex=new Map();for(const e of raw.events){const key=e.type+':'+e.workerGeneration+':'+e.connectionId+':'+e.acquisitionSequence;if(!eventIndex.has(key))eventIndex.set(key,[]);eventIndex.get(key).push(e);}
 const slots=new Map(),samples=[];
 for(const q of raw.queries){const c=clientMap.get(q.rootId);if(!c||seen.has(q.rootId)||!admittedSet.has(q.rootId)||q.runId!==raw.runId||q.cellId!==raw.cellId||q.jobId!==`r${q.rootId}`||q.workerGeneration!==raw.workerGeneration||!q.workerGeneration||typeof q.connectionId!=='string'||!q.connectionId)fail('query identity');seen.add(q.rootId);
  const acquireEvent=eventIndex.get('acquire:'+q.workerGeneration+':'+q.connectionId+':'+q.acquisitionSequence)??[];const releaseEvent=eventIndex.get('release:'+q.workerGeneration+':'+q.connectionId+':'+q.acquisitionSequence)??[];if(acquireEvent.length!==1||acquireEvent[0]?.atWorker!==q.poolAcquireEventWorker||releaseEvent.length!==1||releaseEvent[0]?.atWorker<q.releaseBeginWorker||releaseEvent[0]?.atWorker>q.releaseEndWorker)fail('pool event lineage');
  if(q.outcome!=='success'||!workerFields.every(k=>finite(q[k]))||workerFields.some((k,i)=>i>0&&q[k]<q[workerFields[i-1]])||q.releaseEndWorker>raw.workerClockEnd)fail('query outcome/clock');
  if(c&&c.status==='queue_full')fail('rejected root executed');if(c&&(!finite(q.doneParent)||q.doneParent<c.sentParent||q.doneParent>raw.endParent||q.doneParent>raw.anchorParent+18000))fail('parent completion');
  const slot=q.workerGeneration+':'+q.connectionId;if(!slots.has(slot))slots.set(slot,[]);slots.get(slot).push(q);
  const offset=plan.roots[q.rootId]?.scheduledMs;if(offset>=5000&&offset<15000&&q.outcome==='success')samples.push(q);
 }
 for(const c of raw.clients){if(c.status==='success'&&!seen.has(c.id))fail('success without query');if(admittedSet.has(c.id)&&!seen.has(c.id))fail('missing admitted query');}
 for(const group of slots.values()){group.sort((a,b)=>a.poolAcquireEventWorker-b.poolAcquireEventWorker);for(let i=1;i<group.length;i++)if(group[i].poolAcquireEventWorker<group[i-1].releaseBeginWorker)fail('overlapping exclusive ownership');}
 if(samples.length&&samples.every(q=>q.queryEndWorker===q.queryBeginWorker))fail('zero-resolution query spans');
 if(samples.length<200)fail('insufficient measured query spans');
 return{valid:reasons.length===0,reasons,samples};
}
export function summarizeCell(raw,plan,packet=loadPacket()){
 const clients=Array.isArray(raw?.clients)?raw.clients:[],events=Array.isArray(raw?.events)?raw.events:[],clientsById=new Map(clients.map(c=>[c.id,c]));
 const validity=validateCell(raw,plan,packet),rows=[...validity.samples??[]].sort((a,b)=>a.queryBeginWorker-b.queryBeginWorker);
 const values={queryElapsed:rows.map(q=>q.queryEndWorker-q.queryBeginWorker),checkoutWait:rows.map(q=>q.acquireEndWorker-q.acquireBeginWorker),connectionHeldLower:rows.map(q=>q.releaseBeginWorker-q.poolAcquireEventWorker),connectionHeldUpper:rows.map(q=>q.releaseEndWorker-q.poolAcquireEventWorker),release:rows.map(q=>q.releaseEndWorker-q.releaseBeginWorker),workerRoundtrip:rows.map(q=>q.doneParent-clientsById.get(q.rootId)?.sentParent)};
 const safe=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.every(finite)?stats(v):{count:v.length,mean:null,p50:null,p95:null,p99:null}]));
 const byConnection={};for(const q of rows){const k=q.workerGeneration+':'+q.connectionId;(byConnection[k]??=[]).push(q.queryEndWorker-q.queryBeginWorker);}
 const correlations={global:values.queryElapsed.every(finite)?lag1(values.queryElapsed):{status:'unavailable',r:null},connections:Object.fromEntries(Object.entries(byConnection).map(([k,v])=>[k,v.every(finite)?lag1(v,100):{status:'unavailable',r:null}]))};
 return{cell:plan.cell,validity:{valid:validity.valid,reasons:validity.reasons},statistics:safe,correlations,clientOutcomes:Object.fromEntries(['success','timeout','queue_full','error','not_sent'].map(s=>[s,clients.filter(c=>c.status===s).length])),connectionEvents:{connected:events.filter(e=>e.type==='connect').length,removed:events.filter(e=>e.type==='remove').length},acceptance:false,productionCalibrated:false};
}
export function analyze(summaries,packet=loadPacket()){
 const issues=[],flags=[],contrasts=[],byId=new Map();
 for(const s of summaries){if(byId.has(s?.cell?.cellId))issues.push('duplicate cell');byId.set(s?.cell?.cellId,s);}
 if(summaries.length!==18)issues.push('required cell count');
 for(const c of packet.workload.order){const s=byId.get(c.cellId);if(!s||!s.validity?.valid||s.correlations?.global?.status==='unavailable')issues.push('missing/invalid '+c.cellId);if(s&&JSON.stringify(s.cell)!==JSON.stringify(c))issues.push('cell identity '+c.cellId);
  for(const [name,r]of Object.entries({global:s?.correlations?.global,...s?.correlations?.connections}))if(r&&typeof r.r==='number'&&Math.abs(r.r)>.2)flags.push({cellId:c.cellId,reason:'dependence',sequence:name,r:r.r});
 }
 for(const seed of packet.workload.seeds)for(const query of['sleep','control'])for(const rps of[80,220]){
  const low=byId.get(`pg-stability-r1-${query}-40-seed${seed}`),high=byId.get(`pg-stability-r1-${query}-${rps}-seed${seed}`);
  for(const metric of['queryElapsed','connectionHeldLower','connectionHeldUpper'])for(const stat of['mean','p95']){const a=low?.statistics?.[metric]?.[stat],b=high?.statistics?.[metric]?.[stat],rule=packet.analysis.descriptiveStabilityRules;
   if(!finite(a)||!finite(b)){issues.push('missing contrast');continue;}const relative=stat==='mean'?rule.meanRelative:rule.p95Relative,floor=stat==='mean'?rule.meanAbsoluteFloorMs:rule.p95AbsoluteFloorMs,tolerance=Math.max(floor,relative*Math.abs(a)),difference=b-a,pass=Math.abs(difference)<=tolerance;
   const row={query,seed,rps,metric,stat,baseline:a,value:b,difference,absoluteDifference:Math.abs(difference),relativeDifference:a===0?null:difference/a,tolerance,pass};contrasts.push(row);if(!pass)flags.push(row);
  }
 }
 return{classification:issues.length?'inconclusive':flags.length?'stationary_distribution_not_supported':'stationary_candidate_only',issues,flags,contrasts,acceptance:false,productionCalibrated:false,stage8Complete:false};
}

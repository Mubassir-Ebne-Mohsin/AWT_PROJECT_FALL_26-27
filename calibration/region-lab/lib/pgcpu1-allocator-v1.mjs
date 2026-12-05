import { PGCPU1_PROPOSAL_SHA256, PGCPU1_CHECKSUM, pgCpu1QueryCommand, isPgCpu1QueryResult } from './pgcpu1-spec-v1.mjs';
const ok=(condition,code)=>{if(!condition)throw new Error(`PGCPU1_${code}`);};
const identity=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const time=x=>Number.isFinite(x)&&x>=0&&x<=1e9;
const clone=x=>structuredClone(x);

/** Pure synthetic command/state machine. It never constructs a pg client,
 * opens a connection, runs SQL, schedules timers or activates a physical run.
 * A future physical adapter and monotonic clock bridge require separate review. */
export class PgCpu1SyntheticAllocator {
  #now;#last=0;#event=0;#clock;#run;#plan;#next=0;#deadlineCursor=0;#offered=[];
  #roots=new Map();#leaseByRoot=new Map();#queue=[];#nextClient=0;#clients;#admissions=[];#leases=[];#issues=[];#accepting=true;
  constructor({mode,runId,clockDomain,plan,now}) {
    ok(mode==='synthetic-engineering'&&identity(runId)&&identity(clockDomain)&&typeof now==='function','SYNTHETIC_CONFIG');
    ok(Array.isArray(plan)&&plan.length<=50000,'PLAN_BUDGET');
    const ids=new Set();let previous=-1;
    for(const r of plan){ok(r&&identity(r.id)&&!ids.has(r.id)&&time(r.scheduledMs)&&r.scheduledMs>=previous&&time(r.scheduledMs+1000),'PLAN');ids.add(r.id);previous=r.scheduledMs;}
    this.#plan=clone(plan);this.#now=now;this.#clock=clockDomain;this.#run=runId;
    this.#clients=[{id:'c0',sequence:0,active:null},{id:'c1',sequence:0,active:null}];
  }
  #issue(code){if(!this.#issues.includes(code))this.#issues.push(code);this.#accepting=false;}
  #sample(){const t=this.#now();if(!time(t)||t<this.#last){this.#issue('CLOCK');throw new Error('PGCPU1_CLOCK');}this.#last=t;return t;}
  #expire(t){while(this.#deadlineCursor<this.#offered.length){const r=this.#roots.get(this.#offered[this.#deadlineCursor]);if(r.deadlineAtMs>t)break;
    if(r.status==='pending'){r.status='timeout';r.terminalMs=r.deadlineAtMs;}this.#deadlineCursor++;}}
  #at(){const t=this.#sample();this.#expire(t);return t;}
  #dispatch(){const commands=[];
    while(this.#queue.length){let index=-1;for(let n=0;n<2;n++){const i=(this.#nextClient+n)%2;if(!this.#clients[i].active){index=i;break;}}if(index<0)break;
      const root=this.#queue.shift(),client=this.#clients[index];
      const reserveBeginMs=this.#sample();client.sequence++;
      const lease={rootId:root.id,jobId:`job-${root.id}`,clientId:client.id,sequence:client.sequence,clockDomain:this.#clock,
        enqueuedMs:root.enqueuedMs,reservationSequence:++this.#event,releaseSequence:null,reserveBeginMs,reserveEndMs:null,queryBeginMs:null,queryEndMs:null,releaseBeginMs:null,releaseEndMs:null,outcome:'pending',checksum:null};
      client.active=lease;this.#nextClient=(index+1)%2;lease.reserveEndMs=this.#sample();
      if(lease.reserveEndMs-lease.reserveBeginMs>.25)this.#issue('RESERVATION_BRACKET');
      lease.queryBeginMs=this.#sample();this.#leases.push(lease);this.#leaseByRoot.set(root.id,lease);
      commands.push({rootId:root.id,jobId:lease.jobId,clientId:client.id,sequence:lease.sequence,...pgCpu1QueryCommand()});
    }
    this.#expire(this.#last);return commands;
  }
  offer(id){ok(this.#accepting,'NOT_ACCEPTING');const at=this.#at(),planned=this.#plan[this.#next];
    ok(planned&&id===planned.id&&at>=planned.scheduledMs,'OFFER_ORDER');this.#next++;
    const root={id,offerSequence:++this.#event,scheduledMs:planned.scheduledMs,offeredMs:at,deadlineAtMs:planned.scheduledMs+1000,
      status:'pending',terminalMs:null,enqueuedMs:null,admitted:false,responseObserved:false};
    this.#roots.set(id,root);this.#offered.push(id);
    if(at>=root.deadlineAtMs){root.status='not_sent';root.terminalMs=root.deadlineAtMs;this.#issue('EXPIRED_SCHEDULE');return {admitted:false,commands:[]};}
    if(this.#queue.length>=128){root.status='rejected';root.terminalMs=at;return {admitted:false,commands:[]};}
    root.admitted=true;root.enqueuedMs=at;this.#queue.push(root);this.#admissions.push({rootId:id,jobId:`job-${id}`,enqueuedMs:at});
    return {admitted:true,commands:this.#dispatch()};
  }
  complete({clientId,jobId,result}) {
    const at=this.#at(),client=this.#clients.find(c=>c.id===clientId),lease=client?.active;
    ok(lease&&lease.jobId===jobId&&lease.outcome==='pending','COMPLETION_IDENTITY');
    lease.queryEndMs=at;
    const good=isPgCpu1QueryResult(result);
    lease.outcome=good?'success':'error';lease.checksum=good?PGCPU1_CHECKSUM:null;
    if(!good)this.#issue('SQL_OR_CHECKSUM_ERROR');
    // Completion/checksum bookkeeping precedes the bracket. No client terminal
    // response is generated here: observation can be delayed independently.
    lease.releaseBeginMs=this.#sample();lease.releaseSequence=++this.#event;client.active=null;lease.releaseEndMs=this.#sample();
    if(lease.releaseEndMs-lease.releaseBeginMs>.25)this.#issue('RELEASE_BRACKET');
    const commands=this.#dispatch();this.#expire(this.#last);return commands;
  }
  observeClient(id){const at=this.#at(),root=this.#roots.get(id);ok(root&&root.admitted&&!root.responseObserved,'OBSERVATION_IDENTITY');
    const lease=this.#leaseByRoot.get(id);ok(lease&&lease.outcome!=='pending','RESPONSE_BEFORE_WORK');root.responseObserved=true;
    if(root.status==='pending'){root.status=lease.outcome;root.terminalMs=at;}
    return clone(root);
  }
  advance(){this.#at();return this.snapshot();}
  stopAccepting(){this.#accepting=false;return this.snapshot();}
  snapshot(){const body={format:'pgcpu1-synthetic-state-v1',origin:'synthetic-engineering',proposalSha256:PGCPU1_PROPOSAL_SHA256,
      runId:this.#run,clockDomain:this.#clock,lastClockMs:this.#last,eventCount:this.#event,plan:clone(this.#plan),roots:clone([...this.#roots.values()]),
      admissions:clone(this.#admissions),leases:clone(this.#leases),issues:[...this.#issues],
      waiting:this.#queue.length,active:this.#clients.filter(c=>c.active).length,accepting:this.#accepting,
      physicalExecutionAuthorized:false,fittingAuthorized:false};
    ok(Buffer.byteLength(JSON.stringify(body))<=64*1024*1024,'SERIALIZED_BUDGET');return body;}
}

/** Recompute synthetic snapshot validity; never returns calibration acceptance.
 * External artifact hashes/manifests/registry/clock authenticity remain required
 * before any future physical integration. */
export function inspectPgCpu1Evidence(body) {
  ok(body?.format==='pgcpu1-synthetic-state-v1'&&body.origin==='synthetic-engineering'&&body.proposalSha256===PGCPU1_PROPOSAL_SHA256&&
    identity(body.runId)&&identity(body.clockDomain)&&time(body.lastClockMs)&&
    body.physicalExecutionAuthorized===false&&body.fittingAuthorized===false,'EVIDENCE_CONTEXT');
  ok(Buffer.byteLength(JSON.stringify(body))<=64*1024*1024,'EVIDENCE_BYTES');
  for(const k of ['plan','roots','admissions','leases'])ok(Array.isArray(body[k])&&body[k].length<=50000,'EVIDENCE_ARRAY');
  ok(Array.isArray(body.issues)&&body.issues.every(identity),'ISSUES');const reasons=[...body.issues];
  const rootById=new Map(),planIds=new Set();let previous=-1;
  for(const p of body.plan){ok(p&&identity(p.id)&&!planIds.has(p.id)&&time(p.scheduledMs)&&p.scheduledMs>=previous,'EVIDENCE_PLAN');planIds.add(p.id);previous=p.scheduledMs;}
  ok(body.roots.length<=body.plan.length,'ROOT_COUNT');
  for(let i=0;i<body.roots.length;i++){const r=body.roots[i],p=body.plan[i];ok(r&&r.id===p.id&&r.scheduledMs===p.scheduledMs&&!rootById.has(r.id)&&
      r.deadlineAtMs===r.scheduledMs+1000&&time(r.offeredMs)&&r.offeredMs>=r.scheduledMs&&r.offeredMs<=body.lastClockMs&&typeof r.admitted==='boolean'&&typeof r.responseObserved==='boolean','ROOT_LINEAGE');
    ok(['pending','success','error','timeout','rejected','not_sent'].includes(r.status),'TERMINAL_STATUS');
    ok(r.admitted===!['rejected','not_sent'].includes(r.status),'ADMISSION_STATUS');
    if(r.status==='pending'){ok(r.terminalMs===null,'PENDING_TERMINAL');reasons.push('PENDING_CLIENT');}
    else{ok(time(r.terminalMs)&&r.terminalMs>=r.scheduledMs&&r.terminalMs<=body.lastClockMs,'TERMINAL_TIME');
      if(['timeout','not_sent'].includes(r.status))ok(r.terminalMs===r.deadlineAtMs,'IMMUTABLE_DEADLINE');
      else ok(r.terminalMs<r.deadlineAtMs&&r.terminalMs>=r.offeredMs,'LATE_TERMINAL');}
    if(r.status==='not_sent'){ok(r.offeredMs>=r.deadlineAtMs,'NOT_SENT_SCHEDULE');reasons.push('EXPIRED_SCHEDULE');}
    rootById.set(r.id,r);
  }
  if(body.roots.length!==body.plan.length)reasons.push('MISSING_OFFERED_ROOTS');
  const admissions=new Map();for(const a of body.admissions){const r=rootById.get(a.rootId);ok(r&&r.admitted&&a.jobId===`job-${r.id}`&&!admissions.has(a.jobId)&&time(a.enqueuedMs)&&a.enqueuedMs===r.enqueuedMs&&a.enqueuedMs===r.offeredMs,'ADMISSION_LINEAGE');admissions.set(a.jobId,a);}
  ok([...rootById.values()].filter(r=>r.admitted).length===admissions.size,'ADMISSION_COUNT');
  const jobs=new Set(),clients=new Map([['c0',[]],['c1',[]]]);
  for(const [index,l] of body.leases.entries()){const a=admissions.get(l.jobId),r=rootById.get(l.rootId);ok(a&&r&&a.rootId===l.rootId&&a.enqueuedMs===l.enqueuedMs&&!jobs.has(l.jobId)&&clients.has(l.clientId)&&l.clockDomain===body.clockDomain&&l.jobId===body.admissions[index]?.jobId,'LEASE_LINEAGE');jobs.add(l.jobId);
    ok(time(l.reserveBeginMs)&&time(l.reserveEndMs)&&time(l.queryBeginMs)&&l.reserveBeginMs>=l.enqueuedMs&&l.reserveEndMs>=l.reserveBeginMs&&l.queryBeginMs>=l.reserveEndMs&&l.queryBeginMs<=body.lastClockMs,'RESERVATION_INTERVAL');
    if(l.reserveEndMs-l.reserveBeginMs>.25)reasons.push('RESERVATION_BRACKET');
    if(l.outcome==='pending'){ok(l.queryEndMs===null&&l.releaseBeginMs===null&&l.releaseEndMs===null,'PENDING_LEASE');reasons.push('INCOMPLETE_LEASE');}
    else{ok(['success','error'].includes(l.outcome)&&time(l.queryEndMs)&&time(l.releaseBeginMs)&&time(l.releaseEndMs)&&l.queryEndMs>=l.queryBeginMs&&l.releaseBeginMs>=l.queryEndMs&&l.releaseEndMs>=l.releaseBeginMs,'RELEASE_INTERVAL');
      ok(l.releaseEndMs<=body.lastClockMs,'FUTURE_RELEASE');
      if(l.releaseEndMs-l.releaseBeginMs>.25)reasons.push('RELEASE_BRACKET');
      if(l.outcome==='success')ok(l.checksum===PGCPU1_CHECKSUM,'CHECKSUM');else reasons.push('SQL_OR_CHECKSUM_ERROR');
      if(['success','error'].includes(r.status))ok(r.responseObserved&&r.terminalMs>=l.releaseEndMs&&r.status===l.outcome,'RESPONSE_LINEAGE');}
    clients.get(l.clientId).push(l);
  }
  for(const group of clients.values())for(let i=0;i<group.length;i++){ok(group[i].sequence===i+1,'ACQUISITION_SEQUENCE');if(i)ok(group[i-1].releaseEndMs!==null&&group[i].reserveBeginMs>=group[i-1].releaseEndMs,'LEASE_OVERLAP');}
  // Reconstruct admission, saturation, FIFO and free-client round robin from
  // ordinal transitions, not supplied issue flags or timestamp ties.
  const events=[];let priorOffer=0,priorReservation=0;
  for(const r of body.roots){ok(Number.isSafeInteger(r.offerSequence)&&r.offerSequence>priorOffer,'OFFER_SEQUENCE');priorOffer=r.offerSequence;events.push({n:r.offerSequence,t:r.offeredMs,type:'offer',r});}
  for(const l of body.leases){ok(Number.isSafeInteger(l.reservationSequence)&&l.reservationSequence>priorReservation,'RESERVATION_SEQUENCE');priorReservation=l.reservationSequence;events.push({n:l.reservationSequence,t:l.reserveBeginMs,type:'reserve',l});
    if(l.outcome!=='pending'){ok(Number.isSafeInteger(l.releaseSequence),'RELEASE_SEQUENCE');events.push({n:l.releaseSequence,t:l.releaseBeginMs,type:'release',l});}
    else ok(l.releaseSequence===null,'PENDING_RELEASE_SEQUENCE');}
  ok(Number.isSafeInteger(body.eventCount)&&body.eventCount===events.length,'EVENT_COUNT');events.sort((a,b)=>a.n-b.n);
  const pending=[],active=[null,null];let next=0,lastEventTime=-1;
  const ready=()=>{for(let j=0;j<2;j++){const i=(next+j)%2;if(active[i]===null)return i;}return -1;};
  for(let i=0;i<events.length;i++){const e=events[i];ok(e.n===i+1&&e.t>=lastEventTime,'EVENT_ORDER');lastEventTime=e.t;
    if(e.type!=='reserve')ok(!(pending.length&&ready()>=0),'DISPATCH_GAP');
    if(e.type==='offer'){const r=e.r;
      if(r.offeredMs>=r.deadlineAtMs)ok(r.status==='not_sent'&&!r.admitted,'EXPIRED_ADMISSION');
      else if(pending.length>=128)ok(r.status==='rejected'&&!r.admitted,'SATURATED_ADMISSION');
      else{ok(r.admitted&&r.status!=='rejected'&&r.status!=='not_sent','UNSUPPORTED_REJECTION');pending.push(r.id);}}
    else if(e.type==='reserve'){const index=ready();ok(index>=0&&pending.shift()===e.l.rootId&&e.l.clientId===`c${index}`,'DISPATCH_DISCIPLINE');active[index]=e.l.jobId;next=(index+1)%2;}
    else{const index=e.l.clientId==='c0'?0:1;ok(active[index]===e.l.jobId,'RELEASE_OWNERSHIP');active[index]=null;}}
  ok(body.admissions.every((a,i)=>i===0||rootById.get(a.rootId).offerSequence>rootById.get(body.admissions[i-1].rootId).offerSequence),'ADMISSION_ORDER');
  ok(pending.length===body.waiting&&active.filter(x=>x!==null).length===body.active,'REPLAY_COUNTERS');
  const unfinished=body.leases.filter(l=>l.outcome==='pending').length;
  ok(Number.isSafeInteger(body.active)&&body.active===unfinished&&body.active<=2&&Number.isSafeInteger(body.waiting)&&body.waiting>=0&&body.waiting<=128&&body.waiting===admissions.size-jobs.size,'DRAIN_COUNTERS');
  if(body.active||body.waiting)reasons.push('INCOMPLETE_DRAIN');
  const invalidity=[...new Set(reasons)];return {format:'pgcpu1-synthetic-evidence-verification-v1',valid:invalidity.length===0,
    reasons:invalidity,offered:body.roots.length,admitted:admissions.size,completedLeases:body.leases.length-unfinished,
    lateCompletedLeases:body.leases.filter(l=>l.outcome!=='pending'&&rootById.get(l.rootId).status==='timeout').length,
    leaseBounds:body.leases.filter(l=>l.outcome!=='pending').map(l=>({jobId:l.jobId,clientId:l.clientId,
      lowerMs:Math.max(0,l.releaseBeginMs-l.reserveEndMs),upperMs:l.releaseEndMs-l.reserveBeginMs,queryMs:l.queryEndMs-l.queryBeginMs})),
    activationEligible:false,physicalExecutionAuthorized:false,fittingAuthorized:false};
}

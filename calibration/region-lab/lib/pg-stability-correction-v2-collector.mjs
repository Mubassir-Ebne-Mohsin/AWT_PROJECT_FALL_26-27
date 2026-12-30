/** Synthetic engineering candidate; physical execution is explicitly refused. */
import {performance} from 'node:perf_hooks';
import {ensure,loadPacket,PG_STABILITY_SHA,requirePlan,finite} from './pg-stability-core.mjs';
/** No physical endpoint can run under engineering approval or synthetic mode. */
export async function collectPgCell(plan,{endpoint,sampleHost,kind='physical',signal,packet=loadPacket(),now=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout}){
 ensure(kind==='synthetic'&&endpoint?.synthetic===true,'CORRECTION_ENGINEERING_ONLY');
 requirePlan(plan,packet);ensure(!signal?.aborted,'ABORTED_BEFORE_START');
 const expirations=new Map(),timers=new Set();const later=(fn,ms)=>{const id=setTimer(()=>{timers.delete(id);fn();},Math.max(0,ms));timers.add(id);return id;};
 const raw={parentTimeOrigin:performance.timeOrigin,kind:'synthetic-pg-stability-r1',proposalSha256:PG_STABILITY_SHA,runId:endpoint.options?.runId??'synthetic',workerGeneration:endpoint.options?.generation??'g1',cellId:plan.cell.cellId,planSha256:plan.sha256,clients:[],queries:[],admitted:[],events:[],memory:[],poolErrors:[],openJobs:null,cleanupComplete:false,outstandingPeak:0,admittedPeak:0,collectorFailure:null};
 let outstanding=0,active=0,done,aborted=false,bytes=0,monitoring=true,anchor;
 const finish=()=>done?.();const abort=reason=>{raw.collectorFailure??=reason;aborted=true;finish();};
 const bounded=message=>{bytes+=Buffer.byteLength(JSON.stringify(message));if(bytes>packet.transport.maxRawBytesPerCell||raw.events.length+raw.queries.length+raw.clients.length>=400000){abort('RAW_BUDGET');return false;}return true;};
 const terminal=(c,status,at=now())=>{if(c.status!=='pending')return;const timer=expirations.get(c.id);if(timer!==undefined){clearTimer(timer);timers.delete(timer);expirations.delete(c.id);}c.status=status;c.clientTerminalParent=at;outstanding=Math.max(0,outstanding-1);};
 endpoint.onMessage=message=>{
  if(!bounded(message))return;const c=raw.clients[message.rootId??message.record?.rootId];
  if(message.type==='admitted'){if(!c||raw.admitted.includes(c.id)){abort('ADMISSION_IDENTITY');return;}raw.admitted.push(c.id);active++;raw.admittedPeak=Math.max(raw.admittedPeak,active);}
  else if(message.type==='query-terminal'){if(!c){abort('FOREIGN_QUERY');return;}const at=now();raw.queries.push({...message.record,doneParent:at});active--;terminal(c,at>=c.scheduledParent+1000?'timeout':message.record.outcome==='success'?'success':'error',at);}
  else if(message.type==='rejected'){if(!c)abort('FOREIGN_REJECTION');else terminal(c,message.reason==='queue_full'?'queue_full':'error');}
  else if(['pool-error','worker-error','recording-failure','startup-failure','cleanup-failure'].includes(message.type)){raw.poolErrors.push(message.type);abort(message.type);}
  else raw.events.push(message);
 };
 const onAbort=()=>{abort('CAMPAIGN_WATCHDOG');void endpoint.terminate();};signal?.addEventListener('abort',onAbort,{once:true});
 let closeResult;later(()=>{abort('CELL_WATCHDOG');void endpoint.terminate();},60000);
 try{
  const started=await endpoint.start();raw.prewarm=started.prewarm;raw.workerTimeOrigin=started.timeOrigin;
  const sent=now();await endpoint.begin();anchor=now();raw.anchorParent=anchor;raw.beginRoundTripMs=anchor-sent;if(raw.beginRoundTripMs>10)abort('BEGIN_CLOCK');
  raw.clients=plan.roots.map(r=>({id:r.id,scheduledParent:anchor+r.scheduledMs,sentParent:null,clientTerminalParent:null,status:'pending'}));
  const monitor=async()=>{if(!monitoring)return;try{const h=await sampleHost(),m=await endpoint.memory(),elapsedMs=now()-anchor;if(!monitoring)return;
   if(!finite(h.availableMiB)||h.availableMiB<1536||h.acPower===false||!finite(m.rssMiB))abort('RESOURCE_GATE');
   if(raw.memory.length&&elapsedMs-raw.memory.at(-1).elapsedMs>2000)abort('MEMORY_SAMPLE_GAP');
   raw.memory.push({elapsedMs,availableMiB:h.availableMiB,acPower:h.acPower,parentRssMiB:process.memoryUsage().rss/1048576,workerRssMiB:m.rssMiB});
  }catch{if(monitoring)abort('RESOURCE_SAMPLE_FAILED');}if(monitoring&&!aborted)later(()=>void monitor(),1000);};
  const waitCollection=new Promise(resolve=>{done=resolve;});
  void monitor();
  if(!aborted)for(const c of raw.clients){const dispatch=()=>{
   // Timers are wake-up hints. Recheck the immutable monotonic deadline.
   const at=now(),remaining=c.scheduledParent-at;
   if(!aborted&&remaining>0){later(dispatch,Math.max(1,Math.ceil(remaining)));return;}
   if(aborted){terminal(c,'not_sent',at);return;}if(outstanding>=1000||at>c.scheduledParent+1000){terminal(c,'not_sent',at);abort('OUTSTANDING_OR_EXPIRED');return;}
   c.sentParent=at;outstanding++;raw.outstandingPeak=Math.max(raw.outstandingPeak,outstanding);
   if(c.sentParent-c.scheduledParent>50)abort('SEND_LATENESS');
   if(!aborted){const expire=()=>{expirations.delete(c.id);if(aborted||c.status!=='pending')return;const at=now(),remaining=c.scheduledParent+1000-at;if(remaining>0){expirations.set(c.id,later(expire,Math.max(1,Math.ceil(remaining))));return;}terminal(c,'timeout',at);};
    // Arm before sending: injected endpoints may synchronously finish a job.
    expirations.set(c.id,later(expire,Math.max(0,c.scheduledParent+1000-at)));endpoint.send({rootId:c.id,jobId:`r${c.id}`});}
  };later(dispatch,c.scheduledParent-now());}
  const finishAtDeadline=()=>{if(aborted)return;const remaining=anchor+18000-now();if(remaining>0){later(finishAtDeadline,Math.max(1,Math.ceil(remaining)));return;}finish();};
  if(aborted)finish();else later(finishAtDeadline,18000-(now()-anchor));
  await waitCollection;
 }catch{abort('START_OR_COLLECTION_FAILED');}
 finally{
  monitoring=false;signal?.removeEventListener('abort',onAbort);for(const timer of timers)clearTimer(timer);timers.clear();expirations.clear();
  for(const c of raw.clients)if(c.status==='pending')terminal(c,c.sentParent===null?'not_sent':'error');
  let timeout;try{closeResult=await Promise.race([endpoint.close(),new Promise((_,reject)=>{timeout=setTimer(()=>reject(new Error('CLEANUP_TIMEOUT')),5000);})]);raw.cleanupComplete=true;}catch{raw.collectorFailure??='CLEANUP_FAILED';}finally{if(timeout)clearTimer(timeout);await endpoint.terminate().catch(()=>{});}
  raw.endParent=now();raw.workerClockEnd=closeResult?.workerClockEnd??null;raw.openJobs=closeResult?.openJobs??null;raw.poolErrors.push(...closeResult?.poolErrors??[]);raw.admittedPeak=Math.max(raw.admittedPeak,closeResult?.admittedPeak??0);
 }
 return raw;
}

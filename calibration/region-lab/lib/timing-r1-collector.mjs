import {performance} from 'node:perf_hooks';
import {authorization,ensure,finite,packet,requirePlan,resourceGate,summarizeDispatch,TIMING_SHA} from './timing-r1-core.mjs';
import {DeadlineTimers,TraceLedger} from './timing-r1-timers.mjs';
import {fixedEchoPayload,ECHO_PAYLOAD_BYTES} from './timing-r1-workers.mjs';

const EXPECTED_TICKS=Object.freeze(Array.from({length:15},(_,i)=>i*1000));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

function payloadMatchesRoot(payload,rootId){
 if(!(payload instanceof Uint8Array)||payload.byteLength!==ECHO_PAYLOAD_BYTES)return false;
 const id=((payload[0]<<24)|(payload[1]<<16)|(payload[2]<<8)|payload[3])>>>0;
 if(id!==rootId)return false;
 for(let i=4;i<ECHO_PAYLOAD_BYTES;i++)if(payload[i]!==0)return false;
 return true;
}

/**
 * Whole-cell timing feasibility collector.
 * Enforces explicit physical authorization BEFORE starting workers, samplers or timers.
 */
export async function collectTimingCell(plan,{
 runId,
 receipt,
 kind='physical',
 workers,
 parentSampler=null,
 signal,
 now=()=>performance.now(),
 parentTimeOrigin=performance.timeOrigin,
 setTimer=setTimeout,
 clearTimer=clearTimeout,
 readProcessRssMiB=()=>process.memoryUsage().rss/1048576,
 eventLoopUtilization=prev=>performance.eventLoopUtilization(prev),
 maxRawBytes=packet().limits.maxRawBytesPerCell,
 maxRecords=packet().limits.maxRecordsPerCell,
}={}){
 const spec=packet(),limits=spec.limits;
 ensure(kind==='synthetic'||kind==='physical','COLLECTION_KIND');
 authorization(receipt,{physical:kind==='physical'});
 requirePlan(plan);
 ensure(typeof runId==='string'&&runId.length>0&&runId.length<=64,'RUN_ID');
 ensure(!signal?.aborted,'ABORTED_BEFORE_START');
 ensure(workers?.resource&&workers?.echo,'TWO_WORKERS_REQUIRED');
 if(kind==='synthetic'){
  ensure(workers.resource.synthetic===true&&workers.echo.synthetic===true,'SYNTHETIC_WORKERS_REQUIRED');
  if(plan.cell.mode!=='baseline')ensure(parentSampler&&parentSampler.mode!=='physical','SYNTHETIC_PARENT_SAMPLER_REQUIRED');
 }
 ensure(Number.isSafeInteger(maxRawBytes)&&maxRawBytes>0&&maxRawBytes<=limits.maxRawBytesPerCell,'RAW_BYTE_LIMIT');
 ensure(Number.isSafeInteger(maxRecords)&&maxRecords>0&&maxRecords<=limits.maxRecordsPerCell,'RAW_RECORD_LIMIT');

 let lastClock=0;
 const clock=()=>{const at=now();ensure(finite(at)&&at>=lastClock,'PARENT_CLOCK');lastClock=at;return at;};
 const timerLedger=new TraceLedger({maxRecords,maxBytes:maxRawBytes});
 const auxTimers=new Set();
 const later=(fn,ms)=>{const id=setTimer(()=>{auxTimers.delete(id);fn();},Math.max(0,ms));auxTimers.add(id);return id;};
 const done=deferred();

 const raw={
  kind:kind==='synthetic'?'synthetic-timing-feasibility-r1':'physical-timing-feasibility-r1',
  proposalSha256:TIMING_SHA,
  runId,
  cellId:plan.cell.cellId,
  mode:plan.cell.mode,
  planSha256:plan.sha256,
  parentTimeOrigin,
  resourceWorkerGeneration:workers.resource.generation,
  echoWorkerGeneration:workers.echo.generation,
  resourceWorkerTimeOrigin:null,
  echoWorkerTimeOrigin:null,
  anchorParent:null,
  endParent:null,
  beginRoundTripMs:null,
  eluStart:null,
  eluDelta:null,
  outstandingPeak:0,
  roots:[],
  commonResources:[],
  parentResources:[],
  workerMemorySamples:[],
  skippedTicks:[],
  workerErrors:[],
  duplicateEchoes:0,
  foreignOrMalformedEchoes:0,
  lateEchoes:0,
  lateMessagesAfterClose:0,
  unresolvedRpcCount:0,
  timerFailure:null,
  collectorFailure:null,
  cleanupComplete:false,
  cleanup:{resource:null,echo:null,parentSampler:null},
 };

 let aborted=false,closing=false,outstanding=0,anchor=null;
 let commonInFlight=false,parentInFlight=false;
 const pendingTasks=new Set();
 const trackTask=promise=>{pendingTasks.add(promise);promise.finally(()=>pendingTasks.delete(promise));return promise;};
 const abort=reason=>{raw.collectorFailure??=reason;aborted=true;done.resolve();};

 const timers=new DeadlineTimers({
  now:clock,
  setTimer,
  clearTimer,
  ledger:timerLedger,
  onError:error=>{raw.timerFailure??=error.message;abort(error.message);},
 });

 const settleRoot=(root,outcome,at)=>{
  if(root.clientOutcome!=='pending')return false;
  root.clientOutcome=outcome;
  root.clientTerminalParent=at;
  if(plan.cell.mode==='messaging'&&root.sentParent!==null){
   timers.cancel('exp-'+root.id);
   outstanding=Math.max(0,outstanding-1);
  }
  return true;
 };

 workers.resource.onMessage=message=>{
  if(message?.type==='late-after-close'){raw.lateMessagesAfterClose++;return;}
  raw.workerErrors.push({role:'resource',message});
  abort(message?.reason??'RESOURCE_WORKER_UNEXPECTED');
 };
 workers.echo.onMessage=message=>{
  if(message?.type==='late-after-close'){raw.lateMessagesAfterClose++;return;}
  if(message?.type==='echo-reply'){
   const recvAt=clock();
   if(closing){raw.lateMessagesAfterClose++;return;}
   const validId=Number.isSafeInteger(message.rootId)&&message.rootId>=0&&message.rootId<raw.roots.length;
   const root=validId?raw.roots[message.rootId]:null;
   if(message.generation!==workers.echo.generation||!root||root.sentParent===null||!payloadMatchesRoot(message.payload,message.rootId)){
    raw.foreignOrMalformedEchoes++;
    abort('FOREIGN_OR_MALFORMED_ECHO');
    return;
   }
   if(root.echoReceivedParent!==null){
    raw.duplicateEchoes++;
    abort('DUPLICATE_ECHO');
    return;
   }
   root.echoReceivedParent=recvAt;
   root.echoWorkerReceivedAt=finite(message.workerReceivedAt)?message.workerReceivedAt:null;
   root.echoWorkerSentAt=finite(message.workerSentAt)?message.workerSentAt:null;
   if(root.clientOutcome==='pending'){
    settleRoot(root,recvAt>=root.scheduledParent+1000?'timeout':'success',recvAt);
   }else{
    raw.lateEchoes++;
   }
   return;
  }
  raw.workerErrors.push({role:'echo',message});
  abort(message?.reason??'ECHO_WORKER_UNEXPECTED');
 };

 const onAbort=()=>{abort('CAMPAIGN_WATCHDOG');void workers.resource.terminate();void workers.echo.terminate();};
 signal?.addEventListener('abort',onAbort,{once:true});
 later(()=>{abort('CELL_WATCHDOG');void workers.resource.terminate();void workers.echo.terminate();},limits.cellWatchdogMs);

 try{
  const [resReady,echoReady]=await Promise.all([workers.resource.start(),workers.echo.start()]);
  raw.resourceWorkerTimeOrigin=resReady.workerTimeOrigin;
  raw.echoWorkerTimeOrigin=echoReady.workerTimeOrigin;
  const pre=resReady.preflightSample;
  const preReceivedAt=clock();
  raw.commonResources.push({
   plannedTickOffsetMs:0,
   satisfiedByPreAnchor:true,
   sampleStartParentOrWorker:pre.callStart,
   sampleEndParentOrWorker:pre.callEnd,
   memoryCapturedAt:pre.memoryCapturedAt,
   sampleOrigin:resReady.workerTimeOrigin,
   parentReceivedAt:preReceivedAt,
   availableMiB:pre.availableMiB,
   logicalCpus:pre.logicalCpus,
   acPower:pre.acPower,
   powerUnverified:pre.powerUnverified,
   valid:pre.valid,
   reasons:pre.reasons,
   cleanupComplete:pre.cleanupComplete,
   parentProcessRssMiB:readProcessRssMiB(),
  });
  if(!pre.valid)abort('PREFLIGHT_RESOURCE_INVALID');

  const beginSent=clock();
  await workers.echo.rpc('begin','begun',{},limits.hostCallDeadlineMs);
  anchor=clock();
  raw.anchorParent=anchor;
  raw.beginRoundTripMs=anchor-beginSent;
  if(raw.beginRoundTripMs>limits.maxBeginHandshakeMs)abort('BEGIN_CLOCK');

  raw.eluStart=eventLoopUtilization();
  raw.roots=plan.roots.map(r=>({
   runId,
   cellId:plan.cell.cellId,
   id:r.id,
   rootId:r.id,
   scheduledOffsetMs:r.scheduledMs,
   scheduledParent:anchor+r.scheduledMs,
   arms:[],
   callbacks:[],
   rearmCounts:{dispatch:0,expiry:0},
   finalDispatchCallbackParent:null,
   sentParent:null,
   callbackToSendMs:null,
   clientOutcome:'pending',
   clientTerminalParent:null,
   echoReceivedParent:null,
   echoWorkerReceivedAt:null,
   echoWorkerSentAt:null,
  }));

  const scheduleCheckedTick=(targetParent,onDue)=>{
   const run=()=>{
    if(aborted||closing)return;
    const at=clock(),rem=targetParent-at;
    if(rem>0){later(run,Math.max(1,Math.ceil(rem)));return;}
    onDue(at);
   };
   later(run,Math.max(0,targetParent-clock()));
  };

  const triggerCommonTick=tickOffsetMs=>{
   if(aborted||closing)return;
   if(commonInFlight){
    raw.skippedTicks.push({role:'common',tickOffsetMs,atParent:clock()});
    abort('COMMON_MONITOR_OVERLAP');
    return;
   }
   commonInFlight=true;
   trackTask(workers.resource.rpc('sample','resource-sample',{tickOffsetMs},limits.hostCallDeadlineMs).then(reply=>{
    if(closing){raw.lateMessagesAfterClose++;return;}
    const s=reply.sample;
    raw.commonResources.push({
     plannedTickOffsetMs:tickOffsetMs,
     satisfiedByPreAnchor:false,
     sampleStartParentOrWorker:s.callStart,
     sampleEndParentOrWorker:s.callEnd,
     memoryCapturedAt:s.memoryCapturedAt,
     sampleOrigin:reply.workerTimeOrigin,
     parentReceivedAt:clock(),
     availableMiB:s.availableMiB,
     logicalCpus:s.logicalCpus,
     acPower:s.acPower,
     powerUnverified:s.powerUnverified,
     valid:s.valid,
     reasons:s.reasons,
     cleanupComplete:s.cleanupComplete,
     parentProcessRssMiB:readProcessRssMiB(),
    });
    if(!s.valid)abort('COMMON_RESOURCE_INVALID');
   },error=>{
    if(!closing)abort(error?.message??'COMMON_RESOURCE_RPC_FAILED');
   }).finally(()=>{commonInFlight=false;}));
  };

  const triggerParentTick=tickOffsetMs=>{
   if(aborted||closing)return;
   if(parentInFlight){
    raw.skippedTicks.push({role:'parent',tickOffsetMs,atParent:clock()});
    abort('PARENT_MONITOR_OVERLAP');
    return;
   }
   parentInFlight=true;
   trackTask((async()=>{
    const s=await parentSampler.sample({tickOffsetMs,preflight:tickOffsetMs===0});
    if(closing)return;
    raw.parentResources.push({
     plannedTickOffsetMs:tickOffsetMs,
     sampleStartParentOrWorker:s.callStart,
     sampleEndParentOrWorker:s.callEnd,
     memoryCapturedAt:s.memoryCapturedAt,
     sampleOrigin:parentTimeOrigin,
     parentReceivedAt:clock(),
     availableMiB:s.availableMiB,
     logicalCpus:s.logicalCpus,
     acPower:s.acPower,
     powerUnverified:s.powerUnverified,
     valid:s.valid,
     reasons:s.reasons,
     cleanupComplete:s.cleanupComplete,
     parentProcessRssMiB:readProcessRssMiB(),
    });
    if(!s.valid){abort('PARENT_RESOURCE_INVALID');return;}
    const mem=await workers.resource.rpc('memory','worker-memory',{},limits.hostCallDeadlineMs);
    if(closing){raw.lateMessagesAfterClose++;return;}
    raw.workerMemorySamples.push({plannedTickOffsetMs:tickOffsetMs,atWorker:mem.atWorker,workerTimeOrigin:mem.workerTimeOrigin,parentReceivedAt:clock(),heapUsedMiB:mem.heapUsedMiB,rssMiB:mem.rssMiB});
   })().catch(error=>{
    if(!closing)abort(error?.message??'PARENT_MONITOR_FAILED');
   }).finally(()=>{parentInFlight=false;}));
  };

  if(!aborted){
   for(const tickOffsetMs of EXPECTED_TICKS){
    if(tickOffsetMs>0)scheduleCheckedTick(anchor+tickOffsetMs,()=>triggerCommonTick(tickOffsetMs));
    if(plan.cell.mode!=='baseline')scheduleCheckedTick(anchor+tickOffsetMs,()=>triggerParentTick(tickOffsetMs));
   }
   for(const root of raw.roots){
    timers.arm('disp-'+root.id,'dispatch',root.scheduledParent,({entryParent,rearmCount})=>{
     root.finalDispatchCallbackParent=entryParent;
     root.rearmCounts.dispatch=rearmCount;
     if(aborted){settleRoot(root,'not_sent',clock());return;}
     const sendAt=clock();
     if(outstanding>=limits.maxOutstandingRequests||sendAt>root.scheduledParent+1000){
      settleRoot(root,'not_sent',sendAt);
      abort('OUTSTANDING_OR_EXPIRED');
      return;
     }
     root.sentParent=sendAt;
     root.callbackToSendMs=sendAt-entryParent;
     if(sendAt-root.scheduledParent>limits.maxSendLatenessMs){
      settleRoot(root,'error',sendAt);
      abort('SEND_LATENESS');
      return;
     }
     if(plan.cell.mode==='messaging'){
      outstanding++;
      raw.outstandingPeak=Math.max(raw.outstandingPeak,outstanding);
      // Arm immutable expiry before sending so synchronous test endpoints can cancel cleanly.
      timers.arm('exp-'+root.id,'expiry',root.scheduledParent+1000,({entryParent:expAt,rearmCount:expRearms})=>{
       root.rearmCounts.expiry=expRearms;
       settleRoot(root,'timeout',expAt);
      });
      workers.echo.sendEcho(root.id,fixedEchoPayload(root.id));
     }else{
      settleRoot(root,'success',sendAt);
     }
    });
   }
   timers.arm('cell-end','end',anchor+15000,()=>{done.resolve();});
  }else{
   done.resolve();
  }
  await done.promise;
 }catch(error){
  abort(error?.message??'COLLECTION_FAILED');
 }finally{
  closing=true;
  signal?.removeEventListener('abort',onAbort);
  timers.close();
  for(const id of auxTimers)clearTimer(id);
  auxTimers.clear();
  for(const root of raw.roots)if(root.clientOutcome==='pending')settleRoot(root,root.sentParent===null?'not_sent':'error',clock());
  if(raw.eluStart)raw.eluDelta=eventLoopUtilization(raw.eluStart);
  raw.endParent=clock();

  // Attach traced arms/callbacks onto each root record for auditable inspection.
  for(const rec of timerLedger.records){
   if(typeof rec.key!=='string')continue;
   const match=/^(disp|exp)-(\d+)$/.exec(rec.key);
   if(!match)continue;
   const root=raw.roots[Number(match[2])];
   if(!root)continue;
   if(rec.type==='arm')root.arms.push({kind:rec.kind,sequence:rec.sequence,armedAtParent:rec.armedAtParent,requestedDelayMs:rec.requestedDelayMs});
   else if(rec.type==='callback')root.callbacks.push({kind:rec.kind,sequence:rec.sequence,entryParent:rec.entryParent});
  }

  let parentClose={closed:true,cleanupComplete:true,unresolvedScopeIds:[],faults:[],unverifiedQueries:0};
  if(parentSampler){
   try{parentClose=await parentSampler.close();}catch(error){parentClose={closed:false,cleanupComplete:false,error:error?.message??'PARENT_SAMPLER_CLOSE_FAILED'};}
  }
  let resClose,echoClose;
  try{resClose=await workers.resource.close();}catch(error){resClose={closed:false,exited:false,unresolvedRpc:workers.resource.waiters?.size??1,error:error?.message??'RESOURCE_CLOSE_FAILED'};await workers.resource.terminate().catch(()=>{});}
  try{echoClose=await workers.echo.close();}catch(error){echoClose={closed:false,exited:false,unresolvedRpc:workers.echo.waiters?.size??1,error:error?.message??'ECHO_CLOSE_FAILED'};await workers.echo.terminate().catch(()=>{});}

  raw.cleanup={resource:resClose,echo:echoClose,parentSampler:parentClose};
  raw.unresolvedRpcCount=(resClose?.unresolvedRpc??0)+(echoClose?.unresolvedRpc??0)+pendingTasks.size;
  const resourceSamplerOk=resClose?.reply?.cleanup?.cleanupComplete===true&&(resClose?.reply?.cleanup?.faults?.length??0)===0;
  const parentSamplerOk=parentClose?.cleanupComplete===true&&(parentClose?.faults?.length??0)===0&&(parentClose?.unverifiedQueries??0)===0;
  raw.cleanupComplete=resClose?.closed===true&&resClose?.exited===true&&echoClose?.closed===true&&echoClose?.exited===true&&resourceSamplerOk&&parentSamplerOk&&raw.unresolvedRpcCount===0&&raw.lateMessagesAfterClose===0;
  if(!raw.cleanupComplete)raw.collectorFailure??='CLEANUP_INCOMPLETE';

  // Enforce final whole-cell raw byte and record limits.
  const totalRecords=raw.roots.length+raw.commonResources.length+raw.parentResources.length+raw.workerMemorySamples.length+timerLedger.records.length;
  const serializedBytes=Buffer.byteLength(JSON.stringify(raw));
  if(totalRecords>maxRecords||serializedBytes>maxRawBytes)raw.collectorFailure??='WHOLE_CELL_RAW_BUDGET';
 }
 return raw;
}

function validateResourceSeries(series,{requireAllTicks,anchorParent,endParent,expectedParentOrigin=null,allowPreAnchorZero=false}){
 const reasons=[],fail=r=>{if(!reasons.includes(r))reasons.push(r);};
 if(!Array.isArray(series)||series.length===0)return {valid:false,reasons:['missing resource series'],powerUnverified:true};
 const byTick=new Map();
 for(const s of series){
  if(!Number.isInteger(s?.plannedTickOffsetMs)||!EXPECTED_TICKS.includes(s.plannedTickOffsetMs))fail('invalid tick');
  else if(byTick.has(s.plannedTickOffsetMs))fail('duplicate tick');
  else byTick.set(s.plannedTickOffsetMs,s);
 }
 if(requireAllTicks&&EXPECTED_TICKS.some(t=>!byTick.has(t)))fail('missing planned tick');
 const ordered=[...series].sort((a,b)=>a.plannedTickOffsetMs-b.plannedTickOffsetMs);
 const preflightPower=ordered[0]?.acPower??null;
 let allNullPower=true;
 for(let i=0;i<ordered.length;i++){
  const s=ordered[i],isPreflight=s.plannedTickOffsetMs===0;
  if(s.valid!==true||s.cleanupComplete!==true)fail('invalid resource sample');
  if(!finite(s.sampleStartParentOrWorker)||!finite(s.sampleEndParentOrWorker)||!finite(s.memoryCapturedAt)||!finite(s.parentReceivedAt)||!finite(s.sampleOrigin)||!finite(s.parentProcessRssMiB))fail('nonfinite resource timestamp');
  if(s.sampleEndParentOrWorker<s.sampleStartParentOrWorker||s.memoryCapturedAt<s.sampleStartParentOrWorker||s.sampleEndParentOrWorker<s.memoryCapturedAt)fail('resource timestamp order');
  if(s.sampleEndParentOrWorker-s.memoryCapturedAt>2000)fail('stale memory sample');
  if(expectedParentOrigin!==null&&s.sampleOrigin!==expectedParentOrigin)fail('resource clock origin');
  const gate=resourceGate({availableMiB:s.availableMiB,logicalCpus:s.logicalCpus,acPower:s.acPower},{during:!isPreflight,preflightPower:isPreflight?null:preflightPower});
  if(!gate.allowed)fail('resource gate: '+gate.reasons.join(','));
  if(s.acPower!==null)allNullPower=false;
  if(i===0&&allowPreAnchorZero&&s.parentReceivedAt>anchorParent)fail('first sample after anchor');
  if(i>0){
   const prev=ordered[i-1];
   if(s.sampleStartParentOrWorker<=prev.sampleStartParentOrWorker)fail('non-increasing resource sample');
   if(s.sampleStartParentOrWorker-prev.sampleStartParentOrWorker>2000)fail('resource sample gap');
  }
 }
 const last=ordered.at(-1);
 if(last&&finite(endParent)&&endParent-last.parentReceivedAt>2000)fail('final sample freshness gap');
 return {valid:reasons.length===0,reasons,powerUnverified:allNullPower};
}

/**
 * Full whole-cell operational, lifecycle, resource, timer, and source validator.
 * Produces the explicit flags required by classifyCells().
 */
export function validateTimingCell(plan,raw,{sourceStable=false,maxRawBytes=packet().limits.maxRawBytesPerCell,maxRecords=packet().limits.maxRecordsPerCell}={}){
 const spec=packet(),limits=spec.limits;
 const dispatch=summarizeDispatch(plan,raw);
 const lifecycleReasons=[],resourceReasons=[];
 const failLife=r=>{if(!lifecycleReasons.includes(r))lifecycleReasons.push(r);};
 const failRes=r=>{if(!resourceReasons.includes(r))resourceReasons.push(r);};

 if(!raw||!['synthetic-timing-feasibility-r1','physical-timing-feasibility-r1'].includes(raw.kind))failLife('raw kind');
 const rawBytes=Buffer.byteLength(JSON.stringify(raw??null));
 const recordCount=(raw?.roots?.length??0)+(raw?.commonResources?.length??0)+(raw?.parentResources?.length??0)+(raw?.workerMemorySamples?.length??0);
 if(rawBytes>maxRawBytes||recordCount>maxRecords)failLife('whole-cell raw budget');
 if(raw?.mode!==plan.cell.mode)failLife('mode mismatch');
 if(raw?.collectorFailure)failLife('collector failure: '+raw.collectorFailure);
 if(raw?.timerFailure)failLife('timer failure: '+raw.timerFailure);
 if(raw?.cleanupComplete!==true)failLife('cleanup incomplete');
 if((raw?.workerErrors?.length??0)>0)failLife('worker errors');
 if((raw?.duplicateEchoes??0)>0||(raw?.foreignOrMalformedEchoes??0)>0)failLife('echo identity');
 if((raw?.lateMessagesAfterClose??0)>0||(raw?.unresolvedRpcCount??0)>0)failLife('late/unresolved rpc');
 if((raw?.skippedTicks?.length??0)>0)failRes('skipped monitoring tick');
 if(!Number.isSafeInteger(raw?.outstandingPeak)||raw.outstandingPeak<0||raw.outstandingPeak>limits.maxOutstandingRequests)failLife('outstanding cap');
 if(!finite(raw?.beginRoundTripMs)||raw.beginRoundTripMs>limits.maxBeginHandshakeMs)failLife('begin handshake');
 if(!finite(raw?.parentTimeOrigin)||!finite(raw?.resourceWorkerTimeOrigin)||!finite(raw?.echoWorkerTimeOrigin))failLife('clock origins');
 if(typeof raw?.resourceWorkerGeneration!=='string'||!raw.resourceWorkerGeneration||typeof raw?.echoWorkerGeneration!=='string'||!raw.echoWorkerGeneration||raw.resourceWorkerGeneration===raw.echoWorkerGeneration)failLife('worker generations');
 if(!finite(raw?.endParent)||!finite(raw?.anchorParent)||raw.endParent<raw.anchorParent+15000)failLife('end deadline');
 if(!raw?.eluStart||!raw?.eluDelta||!finite(raw.eluDelta.utilization))failLife('event loop utilization');

 for(const r of raw?.roots??[]){
  if(!Array.isArray(r?.arms)||r.arms.length===0||!Array.isArray(r?.callbacks)||r.callbacks.length===0)failLife('missing timer trace');
  if(!Number.isSafeInteger(r?.rearmCounts?.dispatch)||r.rearmCounts.dispatch<0||r.rearmCounts.dispatch>spec.scheduler.rearmLimit)failLife('dispatch rearm cap');
  if(!Number.isSafeInteger(r?.rearmCounts?.expiry)||r.rearmCounts.expiry<0||r.rearmCounts.expiry>spec.scheduler.rearmLimit)failLife('expiry rearm cap');
 }

 const commonRes=validateResourceSeries(raw?.commonResources,{requireAllTicks:true,anchorParent:raw?.anchorParent,endParent:raw?.endParent,allowPreAnchorZero:true});
 for(const r of commonRes.reasons)failRes('common: '+r);

 let powerUnverified=commonRes.powerUnverified;
 if(plan.cell.mode!=='baseline'){
  const parentRes=validateResourceSeries(raw?.parentResources,{requireAllTicks:true,anchorParent:raw?.anchorParent,endParent:raw?.endParent,expectedParentOrigin:raw?.parentTimeOrigin,allowPreAnchorZero:false});
  for(const r of parentRes.reasons)failRes('parent: '+r);
  powerUnverified=powerUnverified||parentRes.powerUnverified;
  if(!Array.isArray(raw?.workerMemorySamples)||raw.workerMemorySamples.length!==EXPECTED_TICKS.length)failRes('missing worker memory RPC samples');
  else for(let i=0;i<EXPECTED_TICKS.length;i++){
   const m=raw.workerMemorySamples[i];
   if(m?.plannedTickOffsetMs!==EXPECTED_TICKS[i]||!finite(m?.heapUsedMiB)||!finite(m?.rssMiB)||!finite(m?.atWorker))failRes('malformed worker memory RPC');
  }
 }

 const lifecycleValid=lifecycleReasons.length===0;
 const resourcesValid=resourceReasons.length===0;
 const operationalValid=dispatch.operationalValid&&lifecycleValid&&resourcesValid&&sourceStable===true;
 const reasons=[...new Set([...dispatch.reasons,...lifecycleReasons,...resourceReasons,...(sourceStable?[]:['source drift'])])];
 return {
  cell:plan.cell,
  dispatch,
  lifecycleValid,
  lifecycleReasons,
  resourcesValid,
  resourceReasons,
  sourceStable:sourceStable===true,
  operationalValid,
  timingPass:operationalValid&&dispatch.timingPass,
  reasons,
  powerUnverified,
  rawBytes,
  recordCount,
  acceptance:false,
  productionCalibrated:false,
  stage8Complete:false,
 };
}

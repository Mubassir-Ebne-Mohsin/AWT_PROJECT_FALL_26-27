import {performance} from 'node:perf_hooks';
import {authorization,ensure,finite,packet,requirePlan,resourceGate,summarizeDispatch,TIMING_SHA} from './timing-r2-m3-core.mjs';
import {DeadlineTimers,TraceLedger} from './timing-r1-timers.mjs';
import {COMMON_PERIODIC_TICKS,ECHO_PAYLOAD_BYTES,fixedEchoPayload} from './timing-r2-m3-workers.mjs';

const EXPECTED_TICKS=Object.freeze(Array.from({length:15},(_,i)=>i*1000));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

function payloadMatchesRoot(payload,rootId){
 if(!(payload instanceof Uint8Array)||payload.byteLength!==ECHO_PAYLOAD_BYTES)return false;
 const id=((payload[0]<<24)|(payload[1]<<16)|(payload[2]<<8)|payload[3])>>>0;
 if(id!==rootId)return false;
 for(let i=4;i<ECHO_PAYLOAD_BYTES;i++)if(payload[i]!==0)return false;
 return true;
}

export function countRawRecordsV3(raw){
 if(!raw||typeof raw!=='object')return 0;
 let count=0;
 for(const r of raw.roots??[]){
  count+=1;
  count+=Array.isArray(r?.arms)?r.arms.length:0;
  count+=Array.isArray(r?.callbacks)?r.callbacks.length:0;
  count+=Array.isArray(r?.cancels)?r.cancels.length:0;
 }
 count+=Array.isArray(raw.cellEndTrace?.arms)?raw.cellEndTrace.arms.length:0;
 count+=Array.isArray(raw.cellEndTrace?.callbacks)?raw.cellEndTrace.callbacks.length:0;
 count+=Array.isArray(raw.cellEndTrace?.cancels)?raw.cellEndTrace.cancels.length:0;
 count+=Array.isArray(raw.unmappedTimerRecords)?raw.unmappedTimerRecords.length:0;
 count+=Array.isArray(raw.commonResources)?raw.commonResources.length:0;
 count+=Array.isArray(raw.parentResources)?raw.parentResources.length:0;
 count+=Array.isArray(raw.workerMemorySamples)?raw.workerMemorySamples.length:0;
 count+=Array.isArray(raw.skippedTicks)?raw.skippedTicks.length:0;
 count+=Array.isArray(raw.workerErrors)?raw.workerErrors.length:0;
 return count;
}

/**
 * Whole-cell timing feasibility collector (V3).
 * - Enforces explicit physical authorization BEFORE starting workers, samplers or timers.
 * - Uses approved worker-owned periodic common monitoring via disclosed bounded 'anchor' handshake.
 * - Propagates ONE immutable absolute cleanupDeadlineEpochMs across parent sampler, both workers,
 *   worker termination, and ParentContainmentCoordinatorV3 (never resetting budget on delayed RPC).
 * - Preserves complete timer-chain evidence (arms, callbacks, cancels, cell-end, unmapped).
 */
export async function collectTimingCellV3(plan,{
 runId,
 receipt,
 kind='physical',
 workers,
 parentSampler=null,
 containmentCoordinator=null,
 signal,
 now=()=>performance.now(),
 parentTimeOrigin=performance.timeOrigin,
 setTimer=setTimeout,
 clearTimer=clearTimeout,
 readProcessRssMiB=()=>process.memoryUsage().rss/1048576,
 eventLoopUtilization=prev=>performance.eventLoopUtilization(prev),
 maxRawBytes=packet().limits.maxRawBytesPerCell,
 sharedCleanupDeadlineEpochMs=null,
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
  kind:kind==='synthetic'?'synthetic-timing-feasibility-r2':'physical-timing-feasibility-r2',
  proposalSha256:TIMING_SHA,
  runId,
  cellId:plan.cell.cellId,
  mode:plan.cell.mode,
  planSha256:plan.sha256,
  parentTimeOrigin,
  resourceWorkerGeneration:workers.resource.generation,
  echoWorkerGeneration:workers.echo.generation,
  parentSamplerGeneration:parentSampler?.generation??null,
  resourceWorkerTimeOrigin:null,
  echoWorkerTimeOrigin:null,
  resourceWorkerAnchorAt:null,
  anchorParent:null,
  endParent:null,
  beginRoundTripMs:null,
  eluStart:null,
  eluDelta:null,
  outstandingPeak:0,
  roots:[],
  cellEndTrace:{key:'cell-end',targetParent:null,arms:[],callbacks:[],cancels:[]},
  unmappedTimerRecords:[],
  timerLedgerSummary:{totalRecords:0,serializedBytes:2},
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
  cleanup:null,
 };

 let aborted=false,closing=false,outstanding=0,anchor=null,parentInFlight=false;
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
   const activeExp=timers.active.get('exp-'+root.id);
   if(activeExp)root.rearmCounts.expiry=activeExp.rearms;
   timers.cancel('exp-'+root.id);
   outstanding=Math.max(0,outstanding-1);
  }
  return true;
 };

 workers.resource.onMessage=message=>{
  if(message?.type==='late-after-close'){raw.lateMessagesAfterClose++;return;}
  if(closing){raw.lateMessagesAfterClose++;return;}
  if(message?.type==='resource-sample'){
   const recvAt=clock();
   if(message.generation!==workers.resource.generation||message.workerTimeOrigin!==raw.resourceWorkerTimeOrigin||!message.sample){
    raw.workerErrors.push({role:'resource',reason:'FOREIGN_OR_ORIGIN_MISMATCH_SAMPLE',message});
    abort('COMMON_RESOURCE_IDENTITY');
    return;
   }
   const s=message.sample;
   raw.commonResources.push({
    plannedTickOffsetMs:message.tickOffsetMs,
    satisfiedByPreAnchor:false,
    role:'common',
    generation:message.generation,
    sampleStartParentOrWorker:s.callStart,
    queryLaunchRequestedAt:s.queryLaunchRequestedAt,brokerResumeAckAt:s.brokerResumeAckAt,queryCompletedAt:s.queryCompletedAt,cleanupCompletedAt:s.cleanupCompletedAt,scopeId:s.scopeId,pid:s.pid,
    sampleEndParentOrWorker:s.callEnd,
    memoryCapturedAt:s.memoryCapturedAt,
    workerSentAt:finite(message.workerSentAt)?message.workerSentAt:null,
    sampleOrigin:message.workerTimeOrigin,
    parentReceivedAt:recvAt,
    availableMiB:s.availableMiB,
    logicalCpus:s.logicalCpus,
    acPower:s.acPower,
    powerUnverified:s.powerUnverified,
    valid:s.valid,
    reasons:s.reasons,
    cleanupComplete:s.cleanupComplete,
    parentProcessRssMiB:readProcessRssMiB(),
   });
   const captureAge=(parentTimeOrigin+recvAt)-(message.workerTimeOrigin+s.memoryCapturedAt);
   if(!s.valid||s.acPower!==true)abort('COMMON_RESOURCE_INVALID');
   else if(!Number.isFinite(captureAge)||captureAge<0||captureAge>2000)abort('COMMON_RESOURCE_STALE_DELIVERY');
   return;
  }
  if(message?.type==='resource-skipped-tick'){
   raw.skippedTicks.push({role:'common',tickOffsetMs:message.tickOffsetMs,atWorker:message.atWorker??null,atParent:clock()});
   abort('COMMON_MONITOR_OVERLAP');
   return;
  }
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

 const onAbort=()=>{abort('CAMPAIGN_WATCHDOG');};
 signal?.addEventListener('abort',onAbort,{once:true});
 later(()=>{abort('CELL_WATCHDOG');},limits.cellWatchdogMs);

 try{
  const [resReady,echoReady]=await Promise.all([workers.resource.start(),workers.echo.start()]);
  ensure(resReady?.generation===workers.resource.generation&&finite(resReady?.workerTimeOrigin),'RESOURCE_READY_IDENTITY');
  ensure(echoReady?.generation===workers.echo.generation&&finite(echoReady?.workerTimeOrigin),'ECHO_READY_IDENTITY');
  raw.resourceWorkerTimeOrigin=resReady.workerTimeOrigin;
  raw.echoWorkerTimeOrigin=echoReady.workerTimeOrigin;
  const pre=resReady.preflightSample;
  const preReceivedAt=clock();
  raw.commonResources.push({
   plannedTickOffsetMs:0,
   satisfiedByPreAnchor:true,
   role:'common',
   generation:resReady.generation,
   sampleStartParentOrWorker:pre.callStart,
   queryLaunchRequestedAt:pre.queryLaunchRequestedAt,brokerResumeAckAt:pre.brokerResumeAckAt,queryCompletedAt:pre.queryCompletedAt,cleanupCompletedAt:pre.cleanupCompletedAt,scopeId:pre.scopeId,pid:pre.pid,
   sampleEndParentOrWorker:pre.callEnd,
   memoryCapturedAt:pre.memoryCapturedAt,
   workerSentAt:finite(resReady.atWorker)?resReady.atWorker:null,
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
  if(!pre.valid||pre.acPower!==true)abort('PREFLIGHT_RESOURCE_INVALID');

  const beginSent=clock();
  const [,anchored]=await Promise.all([
   workers.echo.rpc('begin','begun',{},limits.hostCallDeadlineMs),
   workers.resource.rpc('anchor','anchored',{tickOffsetsMs:[...COMMON_PERIODIC_TICKS]},limits.hostCallDeadlineMs),
  ]);
  anchor=clock();
  raw.anchorParent=anchor;
  raw.cellEndTrace.targetParent=anchor+15000;
  raw.resourceWorkerAnchorAt=finite(anchored?.workerAnchorAt)?anchored.workerAnchorAt:null;
  raw.beginRoundTripMs=anchor-beginSent;
  if(raw.beginRoundTripMs>limits.maxBeginHandshakeMs)abort('BEGIN_CLOCK');

  const preAgeAtAnchorEpoch=(parentTimeOrigin+anchor)-(resReady.workerTimeOrigin+pre.memoryCapturedAt);
  if(anchored?.preflightFreshAtAnchor!==true||!Number.isFinite(preAgeAtAnchorEpoch)||preAgeAtAnchorEpoch<0||preAgeAtAnchorEpoch>2000){
   abort('PREFLIGHT_STALE_AT_ANCHOR');
  }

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
   cancels:[],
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
    const recvAt=clock();
    raw.parentResources.push({
     plannedTickOffsetMs:tickOffsetMs,
     satisfiedByPreAnchor:false,
     role:'parent',
     generation:parentSampler.generation,
     sampleStartParentOrWorker:s.callStart,
    queryLaunchRequestedAt:s.queryLaunchRequestedAt,brokerResumeAckAt:s.brokerResumeAckAt,queryCompletedAt:s.queryCompletedAt,cleanupCompletedAt:s.cleanupCompletedAt,scopeId:s.scopeId,pid:s.pid,
     sampleEndParentOrWorker:s.callEnd,
     memoryCapturedAt:s.memoryCapturedAt,
     sampleOrigin:parentTimeOrigin,
     parentReceivedAt:recvAt,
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
    if(recvAt-s.memoryCapturedAt>2000){abort('PARENT_RESOURCE_STALE_DELIVERY');return;}
    const mem=await workers.resource.rpc('memory','worker-memory',{},limits.hostCallDeadlineMs);
    if(closing){raw.lateMessagesAfterClose++;return;}
    raw.workerMemorySamples.push({
     plannedTickOffsetMs:tickOffsetMs,
     generation:mem.generation,
     atWorker:mem.atWorker,
     workerTimeOrigin:mem.workerTimeOrigin,
     parentReceivedAt:clock(),
     heapUsedMiB:mem.heapUsedMiB,
     rssMiB:mem.rssMiB,
    });
   })().catch(error=>{
    if(!closing)abort(error?.message??'PARENT_MONITOR_FAILED');
   }).finally(()=>{parentInFlight=false;}));
  };

  if(!aborted){
   if(plan.cell.mode!=='baseline'){
    for(const tickOffsetMs of EXPECTED_TICKS){
     scheduleCheckedTick(anchor+tickOffsetMs,()=>triggerParentTick(tickOffsetMs));
    }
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

  for(const rec of timerLedger.records){
   if(rec.key==='cell-end'){
    if(rec.type==='arm')raw.cellEndTrace.arms.push({kind:rec.kind,sequence:rec.sequence,armedAtParent:rec.armedAtParent,requestedDelayMs:rec.requestedDelayMs,targetParent:rec.targetParent});
    else if(rec.type==='callback')raw.cellEndTrace.callbacks.push({kind:rec.kind,sequence:rec.sequence,entryParent:rec.entryParent});
    else if(rec.type==='cancel')raw.cellEndTrace.cancels.push({kind:rec.kind,atParent:rec.atParent});
    else raw.unmappedTimerRecords.push(rec);
    continue;
   }
   const match=typeof rec.key==='string'?/^(disp|exp)-(\d+)$/.exec(rec.key):null;
   const root=match?raw.roots[Number(match[2])]:null;
   if(!root){
    raw.unmappedTimerRecords.push(rec);
    continue;
   }
   if(rec.type==='arm')root.arms.push({kind:rec.kind,sequence:rec.sequence,armedAtParent:rec.armedAtParent,requestedDelayMs:rec.requestedDelayMs,targetParent:rec.targetParent});
   else if(rec.type==='callback')root.callbacks.push({kind:rec.kind,sequence:rec.sequence,entryParent:rec.entryParent});
   else if(rec.type==='cancel')root.cancels.push({kind:rec.kind,atParent:rec.atParent});
   else raw.unmappedTimerRecords.push(rec);
  }
  raw.timerLedgerSummary={totalRecords:timerLedger.records.length,serializedBytes:timerLedger.bytes};

  // ONE immutable shared 5000ms cleanup cutoff propagated in absolute epoch coordinates.
  const cleanupStartParent=clock();
  const sharedEpoch=typeof sharedCleanupDeadlineEpochMs==='function'?sharedCleanupDeadlineEpochMs():sharedCleanupDeadlineEpochMs;
  const cleanupDeadlineParent=Math.min(cleanupStartParent+limits.ownedCleanupMs,finite(sharedEpoch)?sharedEpoch-parentTimeOrigin:Infinity);
  const cleanupDeadlineEpochMs=parentTimeOrigin+cleanupDeadlineParent;
  if(containmentCoordinator){
   containmentCoordinator.closing=true;
   containmentCoordinator.cleanupDeadlineEpochMs=cleanupDeadlineEpochMs;
  }
  let cleanupTimedOut=false;
  const cleanupDeadlineHit=deferred();
  const cleanupTimers=new DeadlineTimers({
   now:clock,
   setTimer,
   clearTimer,
   ledger:new TraceLedger({maxRecords:1024,maxBytes:262144}),
   onError:()=>{cleanupTimedOut=true;cleanupDeadlineHit.resolve({timedOut:true});},
  });
  cleanupTimers.arm('shared-cleanup-deadline','expiry',cleanupDeadlineParent,()=>{
   cleanupTimedOut=true;
   cleanupDeadlineHit.resolve({timedOut:true});
  });

  const parentCloseP=parentSampler
   ?Promise.resolve().then(()=>parentSampler.close({deadlineAt:cleanupDeadlineParent,cleanupDeadlineEpochMs})).catch(error=>({closed:false,cleanupComplete:false,timedOut:false,unresolvedScopeIds:[],faults:[],unverifiedQueries:0,error:error?.message??'PARENT_SAMPLER_CLOSE_FAILED'}))
   :Promise.resolve({closed:true,cleanupComplete:true,timedOut:false,unresolvedScopeIds:[],faults:[],unverifiedQueries:0});
  const resCloseP=Promise.resolve().then(()=>workers.resource.close({deadlineAt:cleanupDeadlineParent,cleanupDeadlineEpochMs,parentTimeOrigin,now:clock})).catch(error=>({closed:false,exited:false,timedOut:false,unresolvedRpc:workers.resource.waiters?.size??1,lateMessages:workers.resource.lateMessages??0,reply:null,failure:error?.message??'RESOURCE_CLOSE_FAILED'}));
  const echoCloseP=Promise.resolve().then(()=>workers.echo.close({deadlineAt:cleanupDeadlineParent,cleanupDeadlineEpochMs,parentTimeOrigin,now:clock})).catch(error=>({closed:false,exited:false,timedOut:false,unresolvedRpc:workers.echo.waiters?.size??1,lateMessages:workers.echo.lateMessages??0,reply:null,failure:error?.message??'ECHO_CLOSE_FAILED'}));

  let parentClose=null,resClose=null,echoClose=null;
  const stage1=await Promise.race([
   Promise.all([parentCloseP,resCloseP,echoCloseP]).then(values=>({values})),
   cleanupDeadlineHit.promise,
  ]);
  if(stage1?.values){
   [parentClose,resClose,echoClose]=stage1.values;
  }else{
   cleanupTimedOut=true;
   parentClose={closed:true,cleanupComplete:false,timedOut:true,unresolvedScopeIds:[],faults:[],unverifiedQueries:0,failure:'CLEANUP_DEADLINE_EXCEEDED'};
   resClose={closed:true,exited:workers.resource.exited===true,timedOut:true,unresolvedRpc:workers.resource.waiters?.size??0,lateMessages:workers.resource.lateMessages??0,reply:null,failure:'CLEANUP_DEADLINE_EXCEEDED'};
   echoClose={closed:true,exited:workers.echo.exited===true,timedOut:true,unresolvedRpc:workers.echo.waiters?.size??0,lateMessages:workers.echo.lateMessages??0,reply:null,failure:'CLEANUP_DEADLINE_EXCEEDED'};
  }

  // Parent containment coordinator cleans up any surviving containers under the EXACT same cleanupDeadlineEpochMs.
  let containmentClose={cleanupComplete:true,timedOut:false,cleanupDeadlineEpochMs,unresolvedScopeIds:[],quarantined:[],results:[]};
  if(containmentCoordinator&&containmentCoordinator.hasActiveContainers()){
   if(!cleanupTimedOut&&clock()<cleanupDeadlineParent){
    const stage2=await Promise.race([
     containmentCoordinator.terminateAndVerifyAll({cleanupDeadlineEpochMs,parentTimeOrigin,now:clock,setTimer,clearTimer}).then(value=>({value})),
     cleanupDeadlineHit.promise,
    ]);
    if(stage2?.value){
     containmentClose=stage2.value;
     if(containmentClose.timedOut)cleanupTimedOut=true;
    }else{
     cleanupTimedOut=true;
     containmentClose={cleanupComplete:false,timedOut:true,cleanupDeadlineEpochMs,unresolvedScopeIds:containmentCoordinator.unresolvedScopeIds(),quarantined:[...containmentCoordinator.quarantined],results:[]};
    }
   }else{
    cleanupTimedOut=true;
    containmentClose={cleanupComplete:false,timedOut:true,cleanupDeadlineEpochMs,unresolvedScopeIds:containmentCoordinator.unresolvedScopeIds(),quarantined:[...containmentCoordinator.quarantined],results:[]};
   }
  }
  containmentCoordinator?.closePorts();

  cleanupTimers.close();
  const cleanupFinishedParent=clock();
  const cleanupDurationMs=cleanupFinishedParent-cleanupStartParent;
  if(cleanupDurationMs>limits.ownedCleanupMs)cleanupTimedOut=true;

  raw.cleanup={
   startedParent:cleanupStartParent,
   deadlineParent:cleanupDeadlineParent,
   cleanupDeadlineEpochMs,
   finishedParent:cleanupFinishedParent,
   durationMs:cleanupDurationMs,
   deadlineExceeded:cleanupTimedOut,
   resource:resClose,
   echo:echoClose,
   parentSampler:parentClose,
   containment:containmentClose,
  };
  raw.unresolvedRpcCount=(resClose?.unresolvedRpc??0)+(echoClose?.unresolvedRpc??0)+pendingTasks.size;
  const resourceSamplerCleanup=resClose?.reply?.cleanup;
  const resourceSamplerOk=Boolean(
   resourceSamplerCleanup?.cleanupComplete===true&&
   resourceSamplerCleanup?.timedOut!==true&&
   resourceSamplerCleanup?.expiredBeforeReceipt!==true&&
   (resourceSamplerCleanup?.faults?.length??0)===0&&
   (resourceSamplerCleanup?.unverifiedQueries??0)===0&&
   (resourceSamplerCleanup?.unresolvedScopeIds?.length??0)===0,
  );
  const parentSamplerOk=Boolean(
   parentClose?.cleanupComplete===true&&
   parentClose?.timedOut!==true&&
   parentClose?.expiredBeforeReceipt!==true&&
   (parentClose?.faults?.length??0)===0&&
   (parentClose?.unverifiedQueries??0)===0&&
   (parentClose?.unresolvedScopeIds?.length??0)===0,
  );
  const containmentOk=Boolean(
   containmentClose?.cleanupComplete===true&&
   containmentClose?.timedOut!==true&&
   (!containmentCoordinator||containmentCoordinator.unresolvedCount()===0),
  );
  raw.cleanupComplete=Boolean(
   !cleanupTimedOut&&
   cleanupDurationMs<=limits.ownedCleanupMs&&
   resClose?.closed===true&&resClose?.exited===true&&!resClose?.timedOut&&!resClose?.failure&&
   echoClose?.closed===true&&echoClose?.exited===true&&!echoClose?.timedOut&&!echoClose?.failure&&
   resourceSamplerOk&&parentSamplerOk&&containmentOk&&
   raw.unresolvedRpcCount===0&&raw.lateMessagesAfterClose===0,
  );
  if(!raw.cleanupComplete)raw.collectorFailure??=(cleanupTimedOut?'CLEANUP_DEADLINE_EXCEEDED':'CLEANUP_INCOMPLETE');

  const totalRecords=countRawRecordsV3(raw);
  const serializedBytes=Buffer.byteLength(JSON.stringify(raw));
  if(totalRecords>maxRecords||serializedBytes>maxRawBytes)raw.collectorFailure??='WHOLE_CELL_RAW_BUDGET';
 }
 return raw;
}

function validateTimerChain({kind,targetParent,arms,callbacks,cancels,expectedRearms,expectDue,expectedFinalCallbackParent,expectCancelled,maxRearms,minFirstArmAt=null,minCancelAt=null,maxFinalCallbackAt=null}){
 const reasons=[];
 const fail=r=>{if(!reasons.includes(r))reasons.push(r);};
 if(!Array.isArray(arms)||!Array.isArray(callbacks)||!Array.isArray(cancels))return ['malformed timer arrays'];
 if(arms.length===0){fail('missing timer arm');return reasons;}
 if(arms.length-1>maxRearms)fail('rearm cap exceeded');

 for(let i=0;i<arms.length;i++){
  const a=arms[i];
  if(!a||a.kind!==kind||a.sequence!==i||!finite(a.armedAtParent)||!finite(a.requestedDelayMs)||a.targetParent!==targetParent){
   fail('invalid timer arm record');
   return reasons;
  }
  const expectedDelay=i===0?Math.max(0,targetParent-a.armedAtParent):Math.max(1,Math.ceil(targetParent-a.armedAtParent));
  if(a.requestedDelayMs!==expectedDelay)fail('invalid requested delay');
  if(i>0&&a.armedAtParent<arms[i-1].armedAtParent)fail('non-monotonic arm instant');
 }
 if(minFirstArmAt!==null&&arms[0].armedAtParent<minFirstArmAt)fail('timer armed before causal event');

 for(let i=0;i<callbacks.length;i++){
  const c=callbacks[i];
  if(!c||c.kind!==kind||c.sequence!==i||!finite(c.entryParent)){
   fail('invalid timer callback record');
   return reasons;
  }
  if(i>=arms.length||c.entryParent<arms[i].armedAtParent)fail('callback before arm');
  if(i>0&&c.entryParent<callbacks[i-1].entryParent)fail('non-monotonic callback instant');
  if(i<callbacks.length-1){
   if(c.entryParent>=targetParent)fail('non-final callback past target');
   if(i+1<arms.length&&arms[i+1].armedAtParent<c.entryParent)fail('rearm before early callback');
  }
 }

 for(const x of cancels){
  if(!x||x.kind!==kind||!finite(x.atParent)){fail('invalid timer cancel record');return reasons;}
 }

 if(expectDue){
  if(callbacks.length!==arms.length)fail('missing due callback');
  if(cancels.length!==0)fail('unexpected cancel on due timer');
  if(expectedRearms!==null&&expectedRearms!==arms.length-1)fail('rearm count mismatch');
  const finalCb=callbacks.at(-1);
  if(finalCb){
   if(finalCb.entryParent<targetParent)fail('final callback before target');
   if(expectedFinalCallbackParent!==null&&finalCb.entryParent!==expectedFinalCallbackParent)fail('final callback mismatch');
   if(maxFinalCallbackAt!==null&&finalCb.entryParent>maxFinalCallbackAt)fail('final callback after cell end');
  }
 }else if(expectCancelled){
  if(cancels.length!==1)fail('missing timer cancel');
  if(callbacks.length!==arms.length-1)fail('cancelled timer callback count mismatch');
  if(expectedRearms!==null&&expectedRearms!==callbacks.length)fail('cancelled rearm count mismatch');
  for(const c of callbacks)if(c.entryParent>=targetParent)fail('cancelled timer callback past target');
  if(cancels.length===1){
   const lastArm=arms.at(-1);
   if(lastArm&&cancels[0].atParent<lastArm.armedAtParent)fail('cancel before arm');
   if(minCancelAt!==null&&cancels[0].atParent<minCancelAt)fail('cancel before terminal event');
  }
 }
 return reasons;
}

function validateResourceSeriesV3(series,{
 requireAllTicks,
 anchorParent,
 endParent,
 parentTimeOrigin,
 expectedOrigin,
 expectedGeneration,
 expectedRole,
 workerAnchorAt=null,
 allowPreAnchorZero=false,
}){
 const reasons=[],fail=r=>{if(!reasons.includes(r))reasons.push(r);};
 if(!Array.isArray(series)||series.length===0)return {valid:false,reasons:['missing resource series'],powerUnverified:true};
 if(!finite(parentTimeOrigin)||!finite(expectedOrigin))return {valid:false,reasons:['missing clock origin'],powerUnverified:true};

 const byTick=new Map();
 for(const s of series){
  if(!Number.isInteger(s?.plannedTickOffsetMs)||!EXPECTED_TICKS.includes(s.plannedTickOffsetMs))fail('invalid tick');
  else if(byTick.has(s.plannedTickOffsetMs))fail('duplicate tick');
  else byTick.set(s.plannedTickOffsetMs,s);
 }
 if(requireAllTicks&&EXPECTED_TICKS.some(t=>!byTick.has(t)))fail('missing planned tick');

 const ordered=[...series].sort((a,b)=>a.plannedTickOffsetMs-b.plannedTickOffsetMs);
 const preflightPower=ordered[0]?.acPower??null;
 const anchorEpoch=finite(anchorParent)?parentTimeOrigin+anchorParent:null;
 const cellEndEpoch=finite(endParent)?parentTimeOrigin+endParent:null;
 let allNullPower=true;

 for(let i=0;i<ordered.length;i++){
  const s=ordered[i],isPreflight=s.plannedTickOffsetMs===0;
  if(s.valid!==true||s.cleanupComplete!==true)fail('invalid resource sample');
  const phases=[s.sampleStartParentOrWorker,s.memoryCapturedAt,s.queryLaunchRequestedAt,s.brokerResumeAckAt,s.queryCompletedAt,s.cleanupCompletedAt,s.sampleEndParentOrWorker];
  if(!phases.every(finite)||phases.some((v,i)=>i>0&&v<phases[i-1])||typeof s.scopeId!=='string'||!Number.isSafeInteger(s.pid)||s.pid<=0)fail('R2 query subphase identity or chronology');
  if(s.sampleOrigin!==expectedOrigin)fail('resource clock origin');
  if(expectedGeneration!==null&&s.generation!==expectedGeneration)fail('resource generation');
  if(expectedRole!==null&&s.role!==expectedRole)fail('resource role');
  if(!finite(s.sampleStartParentOrWorker)||!finite(s.sampleEndParentOrWorker)||!finite(s.memoryCapturedAt)||!finite(s.parentReceivedAt)||!finite(s.sampleOrigin)||!finite(s.parentProcessRssMiB)){
   fail('nonfinite resource timestamp');
   continue;
  }
  if(s.sampleEndParentOrWorker<s.sampleStartParentOrWorker||s.memoryCapturedAt<s.sampleStartParentOrWorker||s.sampleEndParentOrWorker<s.memoryCapturedAt){
   fail('resource timestamp order');
  }
  if(s.sampleEndParentOrWorker-s.memoryCapturedAt>2000)fail('stale memory sample');
  if(s.workerSentAt!==undefined&&s.workerSentAt!==null){
   if(!finite(s.workerSentAt)||s.workerSentAt<s.sampleEndParentOrWorker)fail('worker send timestamp order');
   else if(s.workerSentAt-s.memoryCapturedAt>2000)fail('stale memory before worker send');
  }

  const startEpoch=s.sampleOrigin+s.sampleStartParentOrWorker;
  const captureEpoch=s.sampleOrigin+s.memoryCapturedAt;
  const endEpoch=s.sampleOrigin+s.sampleEndParentOrWorker;
  const recvEpoch=parentTimeOrigin+s.parentReceivedAt;

  if(recvEpoch<endEpoch||recvEpoch<captureEpoch)fail('resource clock inversion');
  if(recvEpoch-captureEpoch>2000)fail('stale memory at delivery');

  const gate=resourceGate({availableMiB:s.availableMiB,logicalCpus:s.logicalCpus,acPower:s.acPower},{during:!isPreflight,preflightPower:isPreflight?null:preflightPower});
  if(!gate.allowed)fail('resource gate: '+gate.reasons.join(','));
  if(s.acPower!==null)allNullPower=false;

  if(i===0&&allowPreAnchorZero){
   if(s.satisfiedByPreAnchor!==true)fail('pre-anchor flag missing');
   if(finite(anchorParent)&&s.parentReceivedAt>anchorParent)fail('first sample after anchor');
   if(anchorEpoch!==null){
    if(startEpoch>anchorEpoch)fail('first sample start after anchor');
    if(anchorEpoch-captureEpoch>2000)fail('pre-anchor capture stale at anchor');
   }
   if(finite(workerAnchorAt)){
    if(workerAnchorAt<s.memoryCapturedAt)fail('worker anchor before pre-anchor capture');
    else if(workerAnchorAt-s.memoryCapturedAt>2000)fail('pre-anchor capture stale at worker anchor');
   }
  }
  if(i>0){
   const prev=ordered[i-1];
   if(s.sampleStartParentOrWorker<=prev.sampleStartParentOrWorker)fail('non-increasing resource sample');
   if(s.sampleStartParentOrWorker-prev.sampleStartParentOrWorker>2000)fail('resource sample gap');
   if(finite(workerAnchorAt)&&s.sampleStartParentOrWorker<workerAnchorAt+s.plannedTickOffsetMs){
    fail('early worker periodic tick');
   }
  }
 }

 const last=ordered.at(-1);
 if(last&&finite(endParent)&&finite(last.parentReceivedAt)&&finite(last.memoryCapturedAt)&&finite(last.sampleOrigin)){
  const lastCaptureEpoch=last.sampleOrigin+last.memoryCapturedAt;
  if(endParent<last.parentReceivedAt||endParent-last.parentReceivedAt>2000)fail('final delivery freshness gap');
  if(cellEndEpoch!==null&&(cellEndEpoch<lastCaptureEpoch||cellEndEpoch-lastCaptureEpoch>2000)){
   fail('final capture freshness gap');
  }
 }
 return {valid:reasons.length===0,reasons,powerUnverified:allNullPower};
}

/**
 * Full whole-cell operational, lifecycle, timer-lineage, resource-freshness, cleanup and source validator (V3).
 * Never mutates or repairs raw records.
 */
export function validateTimingCellV3(plan,raw,{sourceStable=false,maxRawBytes=packet().limits.maxRawBytesPerCell,maxRecords=packet().limits.maxRecordsPerCell}={}){
 const spec=packet(),limits=spec.limits;
 const dispatch=summarizeDispatch(plan,raw);
 const lifecycleReasons=[],resourceReasons=[];
 const failLife=r=>{if(!lifecycleReasons.includes(r))lifecycleReasons.push(r);};
 const failRes=r=>{if(!resourceReasons.includes(r))resourceReasons.push(r);};

 if(!raw||!['synthetic-timing-feasibility-r2','physical-timing-feasibility-r2'].includes(raw.kind))failLife('raw kind');
 const rawBytes=Buffer.byteLength(JSON.stringify(raw??null));
 const recordCount=countRawRecordsV3(raw);
 if(rawBytes>maxRawBytes||recordCount>maxRecords)failLife('whole-cell raw budget');
 if(raw?.mode!==plan.cell.mode)failLife('mode mismatch');
 if(raw?.collectorFailure)failLife('collector failure: '+raw.collectorFailure);
 if(raw?.timerFailure)failLife('timer failure: '+raw.timerFailure);
 if(raw?.cleanupComplete!==true)failLife('cleanup incomplete');
 if(
  !raw?.cleanup||
  !finite(raw.cleanup.startedParent)||
  !finite(raw.cleanup.deadlineParent)||
  !finite(raw.cleanup.cleanupDeadlineEpochMs)||
  !finite(raw.cleanup.finishedParent)||
  !finite(raw.cleanup.durationMs)||
  raw.cleanup.deadlineParent>raw.cleanup.startedParent+limits.ownedCleanupMs||
  Math.abs((raw.parentTimeOrigin+raw.cleanup.deadlineParent)-raw.cleanup.cleanupDeadlineEpochMs)>1e-6||
  raw.cleanup.durationMs>limits.ownedCleanupMs||
  raw.cleanup.deadlineExceeded===true
 ){
  failLife('cleanup deadline evidence');
 }
 if((raw?.workerErrors?.length??0)>0)failLife('worker errors');
 if((raw?.duplicateEchoes??0)>0||(raw?.foreignOrMalformedEchoes??0)>0)failLife('echo identity');
 if((raw?.lateMessagesAfterClose??0)>0||(raw?.unresolvedRpcCount??0)>0)failLife('late/unresolved rpc');
 if((raw?.skippedTicks?.length??0)>0)failRes('skipped monitoring tick');
 if(!Number.isSafeInteger(raw?.outstandingPeak)||raw.outstandingPeak<0||raw.outstandingPeak>limits.maxOutstandingRequests)failLife('outstanding cap');
 if(!finite(raw?.beginRoundTripMs)||raw.beginRoundTripMs>limits.maxBeginHandshakeMs)failLife('begin handshake');
 if(!finite(raw?.parentTimeOrigin)||!finite(raw?.resourceWorkerTimeOrigin)||!finite(raw?.echoWorkerTimeOrigin))failLife('clock origins');
 if(typeof raw?.resourceWorkerGeneration!=='string'||!raw.resourceWorkerGeneration||typeof raw?.echoWorkerGeneration!=='string'||!raw.echoWorkerGeneration||raw.resourceWorkerGeneration===raw.echoWorkerGeneration)failLife('worker generations');
 if(plan.cell.mode!=='baseline'&&(typeof raw?.parentSamplerGeneration!=='string'||!raw.parentSamplerGeneration))failLife('parent sampler generation');
 if(!finite(raw?.endParent)||!finite(raw?.anchorParent)||raw.endParent<raw.anchorParent+15000)failLife('end deadline');
 if(!raw?.eluStart||!raw?.eluDelta||!finite(raw.eluDelta.utilization))failLife('event loop utilization');

 if(!Array.isArray(raw?.unmappedTimerRecords)||raw.unmappedTimerRecords.length>0)failLife('unmapped timer records');
 let countedTimerRecords=Array.isArray(raw?.unmappedTimerRecords)?raw.unmappedTimerRecords.length:0;
 const allowedKinds=plan.cell.mode==='messaging'?['dispatch','expiry']:['dispatch'];

 for(const r of raw?.roots??[]){
  const planRoot=plan.roots[r?.id];
  if(!planRoot){failLife('root trace identity');continue;}
  if(!Array.isArray(r?.arms)||!Array.isArray(r?.callbacks)||!Array.isArray(r?.cancels)){
   failLife('missing timer trace arrays');
   continue;
  }
  countedTimerRecords+=r.arms.length+r.callbacks.length+r.cancels.length;
  if(r.arms.some(a=>!allowedKinds.includes(a?.kind))||r.callbacks.some(c=>!allowedKinds.includes(c?.kind))||r.cancels.some(x=>!allowedKinds.includes(x?.kind))){
   failLife('foreign timer kind');
  }
  if(!Number.isSafeInteger(r?.rearmCounts?.dispatch)||r.rearmCounts.dispatch<0||r.rearmCounts.dispatch>spec.scheduler.rearmLimit)failLife('dispatch rearm cap');
  if(!Number.isSafeInteger(r?.rearmCounts?.expiry)||r.rearmCounts.expiry<0||r.rearmCounts.expiry>spec.scheduler.rearmLimit)failLife('expiry rearm cap');

  const expectedTarget=finite(raw?.anchorParent)?raw.anchorParent+planRoot.scheduledMs:NaN;
  const dispErrors=validateTimerChain({
   kind:'dispatch',
   targetParent:expectedTarget,
   arms:r.arms.filter(a=>a?.kind==='dispatch'),
   callbacks:r.callbacks.filter(c=>c?.kind==='dispatch'),
   cancels:r.cancels.filter(x=>x?.kind==='dispatch'),
   expectedRearms:r.rearmCounts?.dispatch??null,
   expectDue:r.sentParent!==null,
   expectedFinalCallbackParent:r.finalDispatchCallbackParent,
   expectCancelled:false,
   maxRearms:spec.scheduler.rearmLimit,
   maxFinalCallbackAt:raw?.endParent??null,
  });
  for(const e of dispErrors)failLife('dispatch trace: '+e);

  if(plan.cell.mode==='messaging'&&r.sentParent!==null){
   const expErrors=validateTimerChain({
    kind:'expiry',
    targetParent:expectedTarget+1000,
    arms:r.arms.filter(a=>a?.kind==='expiry'),
    callbacks:r.callbacks.filter(c=>c?.kind==='expiry'),
    cancels:r.cancels.filter(x=>x?.kind==='expiry'),
    expectedRearms:r.rearmCounts?.expiry??null,
    expectDue:r.clientOutcome==='timeout'&&r.echoReceivedParent===null,
    expectedFinalCallbackParent:r.clientOutcome==='timeout'?r.clientTerminalParent:null,
    expectCancelled:r.clientOutcome==='success',
    maxRearms:spec.scheduler.rearmLimit,
    minFirstArmAt:r.sentParent,
    minCancelAt:r.clientOutcome==='success'?r.clientTerminalParent:null,
    maxFinalCallbackAt:raw?.endParent??null,
   });
   for(const e of expErrors)failLife('expiry trace: '+e);
  }
 }

 if(!raw?.cellEndTrace||raw.cellEndTrace.key!=='cell-end'||!finite(raw?.anchorParent)||raw.cellEndTrace.targetParent!==raw.anchorParent+15000){
  failLife('missing cell-end trace');
 }else{
  countedTimerRecords+=(raw.cellEndTrace.arms?.length??0)+(raw.cellEndTrace.callbacks?.length??0)+(raw.cellEndTrace.cancels?.length??0);
  const endErrors=validateTimerChain({
   kind:'end',
   targetParent:raw.anchorParent+15000,
   arms:raw.cellEndTrace.arms,
   callbacks:raw.cellEndTrace.callbacks,
   cancels:raw.cellEndTrace.cancels,
   expectedRearms:null,
   expectDue:true,
   expectedFinalCallbackParent:null,
   expectCancelled:false,
   maxRearms:spec.scheduler.rearmLimit,
   maxFinalCallbackAt:raw.endParent,
  });
  for(const e of endErrors)failLife('cell-end trace: '+e);
 }
 if(!raw?.timerLedgerSummary||raw.timerLedgerSummary.totalRecords!==countedTimerRecords){
  failLife('timer ledger count mismatch');
 }

 const commonRes=validateResourceSeriesV3(raw?.commonResources,{
  requireAllTicks:true,
  anchorParent:raw?.anchorParent,
  endParent:raw?.endParent,
  parentTimeOrigin:raw?.parentTimeOrigin,
  expectedOrigin:raw?.resourceWorkerTimeOrigin,
  expectedGeneration:raw?.resourceWorkerGeneration,
  expectedRole:'common',
  workerAnchorAt:raw?.resourceWorkerAnchorAt,
  allowPreAnchorZero:true,
 });
 for(const r of commonRes.reasons)failRes('common: '+r);

 let powerUnverified=commonRes.powerUnverified;
 if(plan.cell.mode!=='baseline'){
  const parentRes=validateResourceSeriesV3(raw?.parentResources,{
   requireAllTicks:true,
   anchorParent:raw?.anchorParent,
   endParent:raw?.endParent,
   parentTimeOrigin:raw?.parentTimeOrigin,
   expectedOrigin:raw?.parentTimeOrigin,
   expectedGeneration:raw?.parentSamplerGeneration,
   expectedRole:'parent',
   workerAnchorAt:null,
   allowPreAnchorZero:false,
  });
  for(const r of parentRes.reasons)failRes('parent: '+r);
  powerUnverified=powerUnverified||parentRes.powerUnverified;
  if(!Array.isArray(raw?.workerMemorySamples)||raw.workerMemorySamples.length!==EXPECTED_TICKS.length)failRes('missing worker memory RPC samples');
  else for(let i=0;i<EXPECTED_TICKS.length;i++){
   const m=raw.workerMemorySamples[i];
   if(
    m?.plannedTickOffsetMs!==EXPECTED_TICKS[i]||
    m?.generation!==raw?.resourceWorkerGeneration||
    m?.workerTimeOrigin!==raw?.resourceWorkerTimeOrigin||
    !finite(m?.heapUsedMiB)||!finite(m?.rssMiB)||!finite(m?.atWorker)||!finite(m?.parentReceivedAt)
   )failRes('malformed worker memory RPC');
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

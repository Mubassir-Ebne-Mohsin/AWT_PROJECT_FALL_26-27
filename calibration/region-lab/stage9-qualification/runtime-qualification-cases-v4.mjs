/** V4 runtime-qualification case table, pure evaluators and sequential suite orchestration. SOURCE ONLY; no I/O. Thresholds marked PROPOSED are not approved. */
import {watchdogLimits} from './external-watchdog-v4.mjs';
export const qualificationPlan=Object.freeze({cellId:'runtime-qualification-v4',family:'pool-healthy',seed:1,warmupMs:0,measurementMs:10000,drainMs:1000,arrivals:Object.freeze([Object.freeze({id:'q0',scheduledMs:0,deadlineMs:100})])});
export const proposedSlack=Object.freeze({physicalTimerSlackMs:250,status:'PROPOSED_NOT_APPROVED'});
const stallMax=watchdogLimits.heartbeatStaleMs+watchdogLimits.heartbeatIntervalMs+proposedSlack.physicalTimerSlackMs;
const closed={closureVerified:true,capacityMayBeReleased:true,contradictions:0};
export const qualificationCases=Object.freeze([
 {id:'W1-healthy-exit',kind:'containment',mode:'healthy',expect:{...closed,endReason:'DONE',forced:false,minDescendantsSeen:0}},
 {id:'W2-event-loop-stall',kind:'containment',mode:'stall',expect:{...closed,endReason:'EVENT_LOOP_STALL',forced:true,maxDetectionMs:stallMax,minDescendantsSeen:1}},
 {id:'W3-crash-with-live-descendant',kind:'containment',mode:'crash-descendant',expect:{...closed,endReason:'CHILD_EXIT_EARLY',forced:true,minDescendantsSeen:1}},
 {id:'W4-hang-before-hello',kind:'containment',mode:'hang-before-hello',expect:{...closed,endReason:'ACQUISITION_CUTOFF',forced:true,maxCutoffOvershootMs:proposedSlack.physicalTimerSlackMs,minDescendantsSeen:0}},
 {id:'W5-descendant-leaked-after-done',kind:'containment',mode:'leak-after-done',expect:{...closed,endReason:'DONE',forced:true,minDescendantsSeen:1}},
 {id:'W6-marked-orphan-after-intermediate-exit',kind:'containment',mode:'orphan-chain',expect:{...closed,endReason:'DONE',forced:true,minDescendantsSeen:1}},
 {id:'P1-windows-power-probe',kind:'measurement',mode:'power-probe',samples:30,proposed:{maxSampleMs:1200,maxFailures:0,residualProcesses:0},expect:{...closed,endReason:'DONE',forced:false}},
 {id:'H1-http-timer-baseline',kind:'measurement',mode:'http-timer',requests:2000,rps:100,proposed:{timerLatenessP99MaxMs:20,requestP99MaxMs:25},thresholdsApproved:false,expect:{...closed,endReason:'DONE',forced:false}},
 {id:'O1-observer-overhead',kind:'measurement',mode:'http-timer',requests:2000,rps:100,order:['A','B','B','A','A','B'],variants:{A:'BASELINE_NO_WATCHDOG_DIRECT_SPAWN_HARD_TIMEOUT_ONLY',B:'WATCHDOG_DECLARED_POLLING'},proposed:{timerLatenessP99DeltaMaxMs:2,requestP50DeltaMaxMs:1},thresholdsApproved:false,expect:{...closed,endReason:'DONE',forced:false}},
]);
export function evaluateRuntimeCase(def,result){
  const failures=[],x=def.expect;if(!result||result.scope!=='EXTERNAL_WATCHDOG_V4_NOT_ACCEPTANCE'||result.acceptance!==false||result.physicalProvenanceVerified!==false||result.productionCalibrated!==false)failures.push('RESULT_SCOPE');
  if(result){
   if(result.closureVerified!==x.closureVerified)failures.push('CLOSURE');if(result.capacityMayBeReleased!==x.capacityMayBeReleased)failures.push('CAPACITY');
   if(result.endReason!==x.endReason)failures.push('END_REASON:'+result.endReason);if(result.forced!==x.forced)failures.push('FORCED');
   if((result.contradictions?.length??0)!==x.contradictions)failures.push('CONTRADICTIONS');
   if(x.minDescendantsSeen!==undefined&&(result.descendantsSeen?.filter(d=>!d.root).length??0)<x.minDescendantsSeen)failures.push('DESCENDANTS_NOT_OBSERVED');
   if(x.maxDetectionMs!==undefined&&!(result.endObservedMs-result.lastBeatMs<=x.maxDetectionMs))failures.push('DETECTION_LATENCY');
   if(x.maxCutoffOvershootMs!==undefined&&!(result.endObservedMs>=result.cutoffs?.setupCutoffMs&&result.endObservedMs-result.cutoffs.setupCutoffMs<=x.maxCutoffOvershootMs))failures.push('CUTOFF_TIMING');
   if(!(result.persisted===true))failures.push('NOT_PERSISTED');
   if(result.cutoffs&&!(result.cutoffs.cleanupCutoffMs<=result.cutoffs.absoluteCutoffMs))failures.push('CUTOFF_RESET');
  }
  const measured=def.kind==='measurement';return{id:def.id,pass:failures.length===0,failures,thresholdDecision:measured&&def.thresholdsApproved!==true?'PENDING_OWNER_DECISION':'NOT_APPLICABLE'};
}
export const stopConditions=Object.freeze(['closureVerified:false','any contradiction','terminal persistence not durable','unexpected end reason','cutoff exceeded or reset','host precondition invalid','control clock invalid','unexpected surviving process after cleanup','any case evaluation failure (hard stop; no retry)']);
export async function runQualificationSuite({cases=qualificationCases,runCase,persistCase}){
  if(cases!==qualificationCases||typeof runCase!=='function'||typeof persistCase!=='function')throw Error('INVALID_QUALIFICATION_SUITE');
  const rows=[];let stopped=null;
  for(const def of cases){
    if(stopped){rows.push({id:def.id,status:'not-run'});continue;}
    let result=null,evaluation;try{result=await runCase(def);evaluation=evaluateRuntimeCase(def,result);}catch(error){evaluation={id:def.id,pass:false,failures:['CASE_THREW:'+String(error?.message??error)],thresholdDecision:'NOT_APPLICABLE'};}
    try{await persistCase({id:def.id,evaluation,result});}catch(error){evaluation={...evaluation,pass:false,failures:[...evaluation.failures,'CASE_PERSIST:'+error.message]};}
    rows.push({id:def.id,status:evaluation.pass?'evaluated':'failed',evaluation});if(!evaluation.pass)stopped=def.id;
  }
  const pending=rows.some(r=>r.evaluation?.thresholdDecision==='PENDING_OWNER_DECISION');
  return{scope:'RUNTIME_QUALIFICATION_SUITE_NOT_ACCEPTANCE',rows,stoppedAt:stopped,verdict:stopped?'STOPPED_FAILED':pending?'CONTAINMENT_PASSED_MEASUREMENTS_PENDING_OWNER_THRESHOLDS':'ALL_PASSED',acceptance:false,physicalProvenanceVerified:false,productionCalibrated:false};
}

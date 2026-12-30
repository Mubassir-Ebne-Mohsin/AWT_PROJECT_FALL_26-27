/** Pure review preparation. No execution entry, receipt, native import or claim of physical qualification. */
import {createHash} from 'node:crypto';
import {percentile,proposedRules} from './analysis.mjs';
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
export const proposedQualificationRules=freeze({status:'DRAFT_NOT_OWNER_APPROVED',host:{availableMiB:2048,logicalCpus:4,acRequired:true},generator:{p99Ms:proposedRules.generatorP99Ms,maxMs:proposedRules.generatorMaxMs},power:{count:30,maxSampleMs:1200},overhead:{pairs:3,timerP99DeltaMaxMs:2,responseP50DeltaMaxMs:1},retry:false});
const controls=[['healthy','DONE',false],['stall','WORKLOAD_LOOP_STALL',true],['crash-descendant','CHILD_CRASH',true],['no-hello','ACQUISITION_CUTOFF',true],['leak-after-done','DONE',true],['orphan-after-intermediate-exit','DONE',true]];
const http=(id,variant)=>({id,kind:'http',variant,requests:2000,rps:100,measurementMs:22000,setupMs:5000,drainMs:1000,cleanupMs:5000,normalMs:1000});
export const qualificationCells=freeze([
 ...controls.map(([id,reason,forceUsed])=>({id:'control-'+id,kind:'control',reason,forceUsed,measurementMs:10000,setupMs:5000,drainMs:1000,cleanupMs:5000,normalMs:1000})),
 {id:'power-30',kind:'power',samples:30,measurementMs:40000,setupMs:5000,drainMs:1000,cleanupMs:5000,normalMs:1000},
 http('http-2000','B'),...['A','B','B','A','A','B'].map((v,i)=>http('overhead-'+(i+1)+'-'+v,v)),
]);
export const preparation=freeze({scope:'SOURCE_REVIEW_ONLY_NOT_EXECUTABLE',readyForExecutionReview:false,acceptance:false,physicalProvenanceVerified:false,productionCalibrated:false,cellCount:qualificationCells.length,maximumSerialBudgetMs:qualificationCells.reduce((n,c)=>n+c.setupMs+c.measurementMs+c.drainMs+c.cleanupMs,0),overheadOrder:['A','B','B','A','A','B'],variantSafety:'BOTH_VARIANTS_REQUIRE_IDENTICAL_HELD_JOB_CONTAINMENT',variantDifference:'OBSERVER_INSTRUMENTATION_ONLY',unresolved:['Native opaque-held-job Node launch adapter not implemented or physically qualified','External parent/control-host survival and independent native cutoff enforcement not qualified','Exact node-profile binary build/freeze and live IPC/provider binding pending','Windows power/HTTP observer raw clocks and overhead not qualified','Owner decisions and exact source/binary/run/receipt binding pending','Controlled extension acceptance requires a separate sufficient-sample packet and authorization']});
export const digestRaw=bytes=>createHash('sha256').update(bytes).digest('hex');
const finite=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
export function evaluatePreparedCell(cell,{rawBytes,sha256,watchdog}={}){
 if(!qualificationCells.includes(cell))throw Error('UNKNOWN_PREPARED_CELL');
 const failures=[],metrics={};let raw=null;
 if(!Buffer.isBuffer(rawBytes)||rawBytes.length>2*1024*1024||digestRaw(rawBytes)!==sha256)failures.push('RAW_DIGEST_OR_BYTES');
 else try{raw=JSON.parse(rawBytes.toString('utf8'));}catch{failures.push('RAW_JSON');}
 if(!raw||raw.scope!=='INJECTED_QUALIFICATION_FIXTURE_V5'||raw.cellId!==cell.id||raw.variant!==(cell.variant??null)||raw.runId!==watchdog?.context?.runId||raw.nonce!==watchdog?.context?.nonce||typeof raw.runId!=='string'||!/^[a-f0-9]{32}$/.test(raw.nonce??''))failures.push('RAW_BINDING');
 if(!watchdog||watchdog.scope!=='INJECTED_CONTAINED_WATCHDOG_V5_NOT_ACCEPTANCE'||watchdog.acceptance!==false||watchdog.physicalProvenanceVerified!==false||watchdog.productionCalibrated!==false||(cell.kind!=='control'&&watchdog.done?.digest!==sha256)||(watchdog.done&&watchdog.done.digest!==sha256)||watchdog.closureVerified!==true||watchdog.capacityMayBeReleased!==true||watchdog.persisted!==true||!Array.isArray(watchdog.faults)||watchdog.faults.length)failures.push('WATCHDOG_BINDING_OR_CLOSURE');
 if(!watchdog?.cutoffs||!finite(watchdog.cutoffs.cleanupCutoffMs)||watchdog.cutoffs.cleanupCutoffMs>watchdog.cutoffs.absoluteCutoffMs)failures.push('CLEANUP_CUTOFF');
 if(cell.kind==='control'){
  // Failure-injection fixtures can have no DONE message. Their independently saved raw bytes remain mandatory.
  if(watchdog?.reason!==cell.reason||watchdog.forceUsed!==cell.forceUsed)failures.push('CONTROL_OUTCOME');
  if(raw?.kernelProcessesAfter!==0||raw?.pendingLaunches!==0||raw?.pendingCommands!==0||raw?.channelsClosed!==true)failures.push('CONTROL_RAW_CLOSURE');
  if(['control-crash-descendant','control-leak-after-done','control-orphan-after-intermediate-exit'].includes(cell.id)&&!(raw?.kernelProcessesBefore>=2))failures.push('DESCENDANT_NOT_EXERCISED');
 }else if(cell.kind==='power'){
  const rows=raw?.samples;if(!Array.isArray(rows)||rows.length!==cell.samples)failures.push('POWER_SAMPLE_COUNT');
  else{let previous=-1;for(const [i,row]of rows.entries()){if(!row||typeof row!=='object'){failures.push('POWER_SAMPLE:'+i);continue;}if(row.index!==i||!finite(row.startMs)||!finite(row.endMs)||row.startMs<previous||row.endMs<row.startMs||row.endMs-row.startMs>proposedQualificationRules.power.maxSampleMs||row.endMs>cell.measurementMs||row.ac!==true||row.exitCode!==0||row.helperClosed!==true)failures.push('POWER_SAMPLE:'+i);previous=row.endMs;}metrics.maxPowerSampleMs=Math.max(...rows.filter(r=>r&&finite(r.startMs)&&finite(r.endMs)).map(r=>r.endMs-r.startMs));}
 }else{
  const rows=raw?.roots;if(!Array.isArray(rows)||rows.length!==cell.requests)failures.push('HTTP_SAMPLE_COUNT');
  else{const lag=[],latency=[];for(const [i,row]of rows.entries()){
   if(!row||typeof row!=='object'){failures.push('HTTP_SAMPLE:'+i);continue;}if(row.id!=='q'+i||row.scheduledMs!==i*1000/cell.rps||!finite(row.sentMs)||!finite(row.endMs)||row.sentMs<row.scheduledMs||row.endMs<row.sentMs||row.endMs>cell.measurementMs||row.status!==200||row.bodyVerified!==true)failures.push('HTTP_SAMPLE:'+i);
   else{lag.push(row.sentMs-row.scheduledMs);latency.push(row.endMs-row.sentMs);}
  }if(lag.length===cell.requests){metrics.timerP99Ms=percentile(lag,.99);metrics.timerMaxMs=Math.max(...lag);metrics.responseP50Ms=percentile(latency,.5);if(metrics.timerP99Ms>proposedQualificationRules.generator.p99Ms||metrics.timerMaxMs>proposedQualificationRules.generator.maxMs)failures.push('GENERATOR_LAG');}}
 }
 return{cellId:cell.id,variant:cell.variant??null,scope:'OFFLINE_PREPARATION_EVALUATION_NOT_PHYSICAL',sourceChecksPass:failures.length===0,thresholdDecision:'PENDING_OWNER_APPROVAL',failures,metrics,acceptance:false,physicalProvenanceVerified:false,productionCalibrated:false};
}
export function evaluatePreparedSuite(rows){
 if(!Array.isArray(rows)||rows.length!==qualificationCells.length)throw Error('EXACT_CELL_COUNT_REQUIRED');
 const failures=[];rows.forEach((r,i)=>{if(r?.cellId!==qualificationCells[i].id||r.scope!=='OFFLINE_PREPARATION_EVALUATION_NOT_PHYSICAL'||r.sourceChecksPass!==true||r.acceptance!==false||r.physicalProvenanceVerified!==false)failures.push('CELL:'+i);});
 const overhead=rows.slice(8),pairs=[];
 for(const [a,b]of [[0,1],[3,2],[4,5]]){const A=overhead[a],B=overhead[b];const timerDelta=B?.metrics?.timerP99Ms-A?.metrics?.timerP99Ms,responseDelta=B?.metrics?.responseP50Ms-A?.metrics?.responseP50Ms;const valid=A?.variant==='A'&&B?.variant==='B'&&Number.isFinite(timerDelta)&&Number.isFinite(responseDelta)&&timerDelta<=proposedQualificationRules.overhead.timerP99DeltaMaxMs&&responseDelta<=proposedQualificationRules.overhead.responseP50DeltaMaxMs;pairs.push({a:A?.cellId,b:B?.cellId,timerDelta,responseDelta,sourceChecksPass:valid});if(!valid)failures.push('OVERHEAD_PAIR:'+a+':'+b);}
 return{scope:'OFFLINE_PREPARATION_SUITE_NOT_ACCEPTANCE',sourceChecksPass:failures.length===0,failures,pairs,thresholdDecision:'PENDING_OWNER_APPROVAL',readyForExecutionReview:false,acceptance:false,physicalProvenanceVerified:false,productionCalibrated:false};
}

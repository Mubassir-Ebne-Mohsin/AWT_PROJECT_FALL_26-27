/** Independent journal projection. Omitted telemetry is never silently qualified. */
import {validatePlan} from './analysis.mjs';
const eventKinds=new Set('pool-wait pool-acquired pool-rejected pool-wait-terminal pool-setup-start pool-setup-ready pool-release pool-normal-stop pool-force-stop service-complete service-force-stop service-force-terminal service-normal-stop service-queue-terminal service-rejected service-start service-wait breaker-state breaker-admitted breaker-rejected breaker-stale breaker-completed breaker-abandoned breaker-stop breaker-force-stop retry-first retry-granted retry-suppressed retry-stop replica-call-start replica-call-end replica-ready replica-starting replica-terminated scaling-evaluation fleet-stop dns-authoritative-answer dns-cache-answer dns-dispatch dns-lookup-start dns-root-terminal reference-app-enter reference-app-route-observed reference-app-route-switch reference-app-wait reference-attempt reference-orphan-aborted reference-outage-start reference-outage-end reference-root-terminal'.split(' '));
const vector=()=>({});
export function projectReferenceLifecycle(mapping,evidence){
 const plan=mapping.plan,planSha256=validatePlan(plan),config=mapping.reference;
 if(evidence?.mappingSha256!==mapping.mappingSha256||evidence.planSha256!==planSha256||!Array.isArray(evidence.journal)||evidence.journal.length>100000)throw Error('LIFECYCLE_BINDING_MISMATCH');
 const warm=plan.warmupMs,end=warm+plan.measurementMs,stop=end+plan.drainMs,roots=new Map(plan.arrivals.map(a=>[a.id,a])),measured=id=>{const base=roots.has(id)?id:String(id).replace(/_a\d+(?:-\d+)?$/,'');const row=roots.get(base);if(!row)throw Error('UNKNOWN_LIFECYCLE_ROOT');return row.scheduledMs>=warm;},inside=t=>t>=warm&&t<end;
 const metrics=vector(),add=(key,n=1)=>{metrics[key]=(metrics[key]??0)+n;},set=(key,v)=>metrics[key]=v;
 const poolKeys=['calls','acquiredImmediate','acquiredAfterWait','acquireTimeouts','queueRejections','cancelledWhileWaiting','setupsStarted','setupsCompleted'];for(const k of poolKeys)set('pool.'+k,0);
 if(config.breaker)for(const k of ['admittedCalls','rejectedOpenCalls','probesAdmitted','probesSucceeded','probesFailed','staleEpochCompletions','transitionsToOpen','transitionsToHalfOpen','transitionsToClosed','timeOpenMs','timeHalfOpenMs'])set('breaker.'+k,0);
 if(config.retry)for(const k of ['firstAttempts','retriesRequested','retriesGranted','retriesSuppressedByBudget','retriesSuppressedByDeadline','retriesSuppressedByPolicy'])set('retry.'+k,0);
 if(config.primary.enabled)for(const k of ['evaluations','scaleUpDecisions','scaleDownDecisions','replicasStarted','replicasReady','replicasDrainedClean','replicasForceTerminated','callsAbortedOnForceDrain'])set('scaling.'+k,0);
 if(config.dns)for(const k of ['totalResolutions','cacheHits','cacheMisses','coalescedWaiters','lookupDeadlineExpiries','requestsSentToStaleAnswer','authoritativeAnswerChanges'])set('dns.'+k,0);
 const calls=new Set(),waiting=new Set(),probes=new Map();let previous=-1,state='CLOSED',stateAt=0,dnsExpiry=config.dns?.cohorts[0].remainingTtlMs??0,dnsFlight=false,scaleUp=0,scaleDown=0,aborted=0;
 const integrate=until=>{const dt=Math.max(0,Math.min(until,end)-Math.max(stateAt,warm));if(state==='OPEN')add('breaker.timeOpenMs',dt);if(state==='HALF_OPEN')add('breaker.timeHalfOpenMs',dt);stateAt=until;};
 for(const row of evidence.journal){const d=row?.detail,t=d?.atMs,k=row?.kind;if(!d||d.kind!==k||typeof k!=='string'||!Number.isFinite(t)||t<previous||t<0||t>stop+5000)throw Error('INVALID_LIFECYCLE_JOURNAL');previous=t;if(!eventKinds.has(k))throw Error('UNKNOWN_LIFECYCLE_EVENT');if(d.id!==undefined)measured(d.id);if(t>stop)continue;
  if(['pool-wait','pool-acquired','pool-rejected'].includes(k)&&!calls.has(d.id)){calls.add(d.id);if(measured(d.id))add('pool.calls');}
  if(k==='pool-wait')waiting.add(d.id);
  if(k==='pool-acquired'){if(measured(d.id))add(waiting.has(d.id)?'pool.acquiredAfterWait':'pool.acquiredImmediate');waiting.delete(d.id);}
  if(k==='pool-rejected'&&measured(d.id)){if(d.reason==='POOL_QUEUE_FULL')add('pool.queueRejections');else throw Error('UNPROJECTED_POOL_REJECTION');}
  if(k==='pool-wait-terminal'){waiting.delete(d.id);if(measured(d.id))add(d.reason==='POOL_TIMEOUT'?'pool.acquireTimeouts':'pool.cancelledWhileWaiting');}
  if(k==='pool-setup-start')add('pool.setupsStarted');if(k==='pool-setup-ready')add('pool.setupsCompleted');
  if(config.breaker){if(k==='breaker-state'){if(!['OPEN','HALF_OPEN','CLOSED'].includes(d.state))throw Error('INVALID_BREAKER_STATE');integrate(t);state=d.state;if(inside(t))add('breaker.transitionsTo'+({OPEN:'Open',HALF_OPEN:'HalfOpen',CLOSED:'Closed'}[state]));}
   if(k==='breaker-admitted'){probes.set(d.id,d.probe);if(measured(d.id)){add('breaker.admittedCalls');if(d.probe)add('breaker.probesAdmitted');}}
   if(k==='breaker-rejected'&&measured(d.id))add('breaker.rejectedOpenCalls');
   if(k==='breaker-stale'&&measured(d.id))add('breaker.staleEpochCompletions');
   if(k==='breaker-completed'&&probes.get(d.id)&&measured(d.id)){if(d.error===null)add('breaker.probesSucceeded');else if(config.breaker.countedFailures.includes(d.error))add('breaker.probesFailed');}}
  if(config.retry){if(k==='retry-first'&&measured(d.id))add('retry.firstAttempts');if(k==='retry-granted'&&measured(d.id)){add('retry.retriesRequested');add('retry.retriesGranted');}if(k==='retry-suppressed'&&measured(d.id)){if(!['POLICY','DEADLINE','BUDGET'].includes(d.reason))throw Error('UNKNOWN_RETRY_SUPPRESSION');if(d.reason!=='POLICY')add('retry.retriesRequested');add('retry.retriesSuppressedBy'+({POLICY:'Policy',DEADLINE:'Deadline',BUDGET:'Budget'}[d.reason]));}if(k==='reference-root-terminal'&&d.error==='DEADLINE'&&measured(d.id))add('retry.retriesSuppressedByPolicy');}
  if(config.primary.enabled&&d.entry==='primary'){
   if(inside(t)){if(k==='scaling-evaluation')add('scaling.evaluations');if(k==='replica-starting')add('scaling.replicasStarted');if(k==='replica-ready')add('scaling.replicasReady');if(k==='replica-terminated')add(d.forced?'scaling.replicasForceTerminated':'scaling.replicasDrainedClean');if(Number.isSafeInteger(d.up)&&d.up>scaleUp)add('scaling.scaleUpDecisions',d.up-scaleUp);if(Number.isSafeInteger(d.down)&&d.down>scaleDown)add('scaling.scaleDownDecisions',d.down-scaleDown);if(Number.isSafeInteger(d.abortedCalls)&&d.abortedCalls>aborted)add('scaling.callsAbortedOnForceDrain',d.abortedCalls-aborted);}
   if(Number.isSafeInteger(d.up))scaleUp=d.up;if(Number.isSafeInteger(d.down))scaleDown=d.down;if(Number.isSafeInteger(d.abortedCalls))aborted=d.abortedCalls;
  }
  if(config.dns){if(k==='reference-attempt'){if(measured(d.id)){add('dns.totalResolutions');if(t<dnsExpiry)add('dns.cacheHits');else{add('dns.cacheMisses');if(dnsFlight)add('dns.coalescedWaiters');}}}
   if(k==='dns-lookup-start')dnsFlight=true;if(k==='dns-cache-answer'){dnsFlight=false;dnsExpiry=d.expires;}
   if(k==='dns-dispatch'&&measured(d.id)&&d.cachedAnswer==='primary'&&config.outage&&t>=config.outage.startMs&&t<config.outage.endMs)add('dns.requestsSentToStaleAnswer');
   if(k==='dns-root-terminal'&&d.error==='DEADLINE'&&measured(d.id))add('dns.lookupDeadlineExpiries');if(k==='dns-authoritative-answer'&&inside(t))add('dns.authoritativeAnswerChanges');
  }
 }
 if(config.breaker)integrate(end);
 const uncovered=['pool.occupancy/wait/lease distributions, peaks, eviction and end/post-drain states'];
 if(config.breaker)uncovered.push('breaker exact bounded timeline');if(config.retry)uncovered.push('retry token extrema and end-window balance');if(config.primary.enabled)uncovered.push('scaling READY extrema, boundary populations and bounded timeline');if(config.dns)uncovered.push('DNS per-cohort lookup means, answer changes and bounded timeline');
 return{scope:'LIFECYCLE_COUNTER_PROJECTION_NOT_ACCEPTANCE',planSha256,mappingSha256:mapping.mappingSha256,metrics,uncovered,coverageComplete:false,acceptance:false,physicalProvenanceVerified:false};
}
export function projectModelLifecycle(raw,mapping){
 const e=raw?.extensions;if(!e)throw Error('MODEL_EXTENSION_EVIDENCE_MISSING');const groups={pool:e.connectionPools?.find(v=>v.poolId==='pool'),breaker:e.circuitBreakers?.find(v=>v.breakerId==='breaker'),retry:e.retryBudgets?.find(v=>v.budgetId==='retry_budget'),scaling:e.autoscaleControllers?.find(v=>v.controllerId==='autoscaler'),dns:e.dnsFailover};
 const expected=['pool',...(mapping.reference.breaker?['breaker']:[]),...(mapping.reference.retry?['retry']:[]),...(mapping.reference.primary.enabled?['scaling']:[]),...(mapping.reference.dns?['dns']:[])];for(const g of expected)if(!groups[g])throw Error('MISSING_MODEL_LIFECYCLE:'+g);return groups;
}
export function compareLifecycleCounters(projected,raw,mapping){
 if(projected.mappingSha256!==mapping.mappingSha256||projected.planSha256!==validatePlan(mapping.plan))throw Error('LIFECYCLE_COMPARISON_BINDING');const model=projectModelLifecycle(raw,mapping),checks=[];
 for(const [key,observed]of Object.entries(projected.metrics)){const [group,field]=key.split('.'),predicted=model[group]?.[field];if(!Number.isFinite(observed)||observed<0||!Number.isFinite(predicted)||predicted<0)throw Error('MISSING_OR_INVALID_COUNTER:'+key);checks.push({metric:key,observed,predicted,status:Math.abs(observed-predicted)<=1e-8?'pass':'fail'});}
 return{scope:'IDEAL_COUNTER_DIAGNOSTIC_ONLY',status:checks.some(c=>c.status==='fail')?'fail':'inconclusive',checks,uncovered:[...projected.uncovered],coverageComplete:false,acceptance:false,physicalProvenanceVerified:false};
}

/** OFFLINE family composition only. Live runtimes are explicitly rejected. */
import {validatePlan} from './analysis.mjs';import {createReferencePool,createReferenceService} from './reference-resources.mjs';import {createReferenceBreaker,createReferenceRetryBudget} from './reference-policies.mjs';import {createReferenceFleet} from './reference-scaling.mjs';import {createReferenceDns} from './reference-dns.mjs';import {referenceIo,bestEffort} from './reference-io.mjs';
export function referenceFamilyConfig(plan){
 validatePlan(plan);const family=plan.family,endMs=plan.warmupMs+plan.measurementMs,stopMs=endMs+plan.drainMs,scaling=['autoscale-ramp','all-five'].includes(family),dnsFamily=['dns-no-fallback','dns-fallback','all-five'].includes(family),policies=['breaker-retry','all-five'].includes(family),pressure=['pool-pressure','breaker-retry','all-five'].includes(family);
 const fleet={enabled:scaling,initialReplicas:scaling?1:2,minReplicas:1,maxReplicas:scaling?4:2,slotsPerReplica:scaling?2:16,targetUtilization:.5,toleranceBand:.05,evaluationIntervalMs:1000,metricWindowMs:1000,scaleUpStepMax:1,scaleDownStepMax:1,scaleUpStabilizationMs:1000,scaleDownStabilizationMs:2000,startupMs:500,drainGraceMs:100,endMs,stopMs};
 const secondary={...fleet,enabled:false,initialReplicas:2,maxReplicas:2,slotsPerReplica:16};
 return {format:'s9-m4-offline-reference-families-v1',family,endMs,stopMs,appMs:scaling?20:1,appQueue:64,primary:fleet,secondary,
  pool:{maxConnections:pressure?1:4,initialReadyConnections:pressure?1:4,maxWaitingRequests:16,acquireTimeoutMs:100,connectionSetupMs:1},db:{slots:8,maxWaiting:32,serviceMs:pressure?40:5},
  breaker:policies?{windowMs:1000,minimumSamples:2,failureRateThreshold:.5,countedFailures:['POOL_QUEUE_FULL','POOL_TIMEOUT','UNAVAILABLE','DEADLINE','QUEUE_FULL'],openDurationMs:500,halfOpenMaxProbes:1,halfOpenSuccessesToClose:1,stopMs}:null,
  retry:policies?{maxRetryRatio:.2,burstAllowance:10,initialTokens:10,minRetriesPerSecond:0}:null,maxAttempts:policies?2:1,backoffMs:10,
  outage:dnsFamily?{startMs:plan.warmupMs+plan.measurementMs*.2,endMs:plan.warmupMs+plan.measurementMs*.4}:null,
  route:{detectionMs:500,switchMs:100,failbackMs:200,returnOnRecovery:true},
  dns:dnsFamily?{healthCheckMs:500,unhealthyThreshold:1,healthyThreshold:1,answerTtlMs:4000,lookupMs:10,endMs,stopMs,operations:['read'],candidates:['primary','secondary'],cohorts:[{id:'cohort',initialState:'warm',remainingTtlMs:4000,minTtlMs:1000,maxTtlMs:300000,respectsFallback:family!=='dns-no-fallback'}]}:null,
 };
}
export function createOfflineReferenceWorkload(plan,runtime){
 validatePlan(plan);plan=structuredClone(plan);if(runtime?.scope!=='OFFLINE_FAKE'||runtime.physicalProvenanceVerified!==false)throw Error('OFFLINE_REFERENCE_RUNTIME_REQUIRED');const config=referenceFamilyConfig(plan);let finalSnapshot=null;
 return Object.freeze({config:structuredClone(config),scope:'OFFLINE_REFERENCE_ONLY',physicalProvenanceVerified:false,
  prepare({publishOwned,record,now}){
   let closing=false,pool=null,db=null,dns=null,breaker=null,retry=null,routeEntry='primary',routeEpoch=0;const fleets={},roots=new Map(),seenRoots=new Set(),expectedRoots=new Map(plan.arrivals.map(a=>[a.id,a])),orphans=new Set(),appQueues={primary:[],secondary:[]},pumpQueued={primary:false,secondary:false},totals={roots:0,attempts:0,terminal:0,success:0,failed:0};
   const c=referenceIo({now,at:(at,fn,priority)=>runtime.at(at,fn,priority),emit:event=>record(event.kind,{detail:event})});
   const available=(id,t)=>id!=='primary'||!config.outage||t<config.outage.startMs||t>=config.outage.endMs;
   const port=(entry,defaultPriority)=>({now,at:(at,fn,priority=defaultPriority)=>runtime.at(at,fn,priority),emit:event=>{record(event.kind,{detail:{...event,entry}});if(!closing&&fleets[entry]&&['replica-ready','replica-call-end'].includes(event.kind))queuePump(entry);}});
   const cancelHandles=(attempt,preserveProcessing=false)=>{attempt?.waitHandle?.cancel();attempt?.dbHandle?.cancel();if(!preserveProcessing)attempt?.cancelApp?.();attempt?.dnsHandle?.cancel();};
   const removeQueued=attempt=>{if(!attempt?.entry)return;const q=appQueues[attempt.entry],i=q.indexOf(attempt);if(i>=0)q.splice(i,1);};
   const finishRoot=(root,error)=>{if(root.done)return;root.done=true;root.cancelDeadline?.();const attempt=root.active;if(attempt){attempt.done=true;removeQueued(attempt);const processing=attempt.phase==='processing';cancelHandles(attempt,processing);if(error==='DEADLINE')attempt.breakerHandle?.complete('DEADLINE');else attempt.breakerHandle?.abandon();if(!processing)attempt.appLease?.release();else orphans.add(attempt);}roots.delete(root.id);totals.terminal++;if(error)totals.failed++;else totals.success++;c.emit('reference-root-terminal',{id:root.id,error,attempts:root.attempt});root.callback({outcome:error?'error':'success',reason:error});};
   const finishAttempt=(attempt,error)=>{
    if(attempt.done||attempt.root.done)return;attempt.done=true;removeQueued(attempt);cancelHandles(attempt);attempt.appLease?.release();if(attempt.breakerHandle){attempt.breakerHandle.complete(error);attempt.breakerHandle=null;}const root=attempt.root;
    if(error&&retry&&!closing&&now()<root.deadline){const decision=retry.retry({id:root.id,attempt:root.attempt,deadlineMs:root.deadline,delayMs:config.backoffMs,idempotent:true,maxAttempts:config.maxAttempts,error});if(decision.granted){root.active=null;c.at(decision.atMs,()=>begin(root),3);return;}}
    finishRoot(root,error);
   };
   const downstream=attempt=>{
    if(attempt.done||attempt.root.done)return;
    if(breaker&&attempt.entry==='primary'){attempt.breakerHandle=breaker.admit(attempt.id);if(!attempt.breakerHandle){finishAttempt(attempt,'CIRCUIT_OPEN');return;}}
    attempt.waitHandle=pool.acquire({id:attempt.id,deadlineMs:attempt.root.deadline},result=>{if(result.error){finishAttempt(attempt,result.error);return;}const lease=result.lease;
     if(attempt.done||attempt.root.done){lease.release();return;}
     attempt.dbHandle=db.submit({id:attempt.id,deadlineMs:attempt.root.deadline},outcome=>{lease.release();finishAttempt(attempt,outcome.error);});
    });
   };
   const admitApp=attempt=>{
    if(attempt.done||attempt.root.done)return true;if(!available(attempt.entry,now())){finishAttempt(attempt,'UNAVAILABLE');return true;}
    const lease=fleets[attempt.entry].enter({id:attempt.id+'-'+attempt.admission++,onAbort:reason=>finishAttempt(attempt,reason)});if(!lease)return false;attempt.appLease=lease;attempt.phase='processing';c.emit('reference-app-enter',{id:attempt.id,entry:attempt.entry,replica:lease.replica});attempt.cancelApp=c.at(now()+config.appMs,()=>{orphans.delete(attempt);attempt.phase='children';if(attempt.done||attempt.root.done){attempt.appLease?.release();return;}downstream(attempt);},1);return true;
   };
   function queuePump(entry){if(closing||pumpQueued[entry]||!appQueues[entry].length)return;pumpQueued[entry]=true;c.at(now(),()=>{pumpQueued[entry]=false;const q=appQueues[entry];while(q.length){const attempt=q[0];if(attempt.done||attempt.root.done){q.shift();continue;}if(!admitApp(attempt))break;if(q[0]===attempt)q.shift();}},2);}
   const selected=(attempt,result)=>{if(attempt.done||attempt.root.done)return;if(result.error){finishAttempt(attempt,result.error);return;}attempt.entry=result.entry;if(!fleets[attempt.entry])throw Error('INVALID_REFERENCE_ENTRY');if(!available(attempt.entry,now())){finishAttempt(attempt,'UNAVAILABLE');return;}const q=appQueues[attempt.entry];if(!q.length&&admitApp(attempt))return;if(q.length>=config.appQueue){finishAttempt(attempt,'QUEUE_FULL');return;}q.push(attempt);queuePump(attempt.entry);c.emit('reference-app-wait',{id:attempt.id,entry:attempt.entry});};
   function begin(root){if(root.done||closing)return;if(now()>=root.deadline){finishRoot(root,'DEADLINE');return;}root.attempt++;totals.attempts++;const attempt={id:root.id+'_a'+root.attempt,root,entry:null,done:false,admission:0,appLease:null,waitHandle:null,dbHandle:null,dnsHandle:null,breakerHandle:null,cancelApp:null};root.active=attempt;c.emit('reference-attempt',{id:root.id,attempt:root.attempt});if(dns)attempt.dnsHandle=dns.resolve({id:attempt.id,cohortId:'cohort',operationId:'read',deadlineMs:root.deadline},answer=>selected(attempt,answer));else selected(attempt,{entry:routeEntry,error:null});}
   const snapshot=()=>{const ps=pool?.snapshot(),ds=db?.snapshot(),bs=breaker?.snapshot(),ns=dns?.snapshot(),fs=Object.fromEntries(Object.entries(fleets).map(([id,f])=>[id,f.snapshot()]));return{scope:'OFFLINE_REFERENCE_ONLY',physicalProvenanceVerified:false,config:structuredClone(config),totals:{...totals},roots:roots.size,orphanProcessing:orphans.size,pool:ps,db:ds,breaker:bs,retry:retry?.snapshot(),dns:ns,fleets:fs,driverTimers:c.size(),appWaiting:appQueues.primary.length+appQueues.secondary.length};};
   const session={scope:'OFFLINE_REFERENCE_ONLY',physicalProvenanceVerified:false,
    send(arrival,callback){const expected=expectedRoots.get(arrival?.id);if(closing||!expected||seenRoots.has(arrival.id)||typeof callback!=='function'||Object.keys(arrival).sort().join('|')!=='deadlineMs|id|scheduledMs'||arrival.scheduledMs!==expected.scheduledMs||arrival.deadlineMs!==expected.deadlineMs)throw Error('INVALID_REFERENCE_ROOT');if(now()<expected.scheduledMs||now()>=expected.scheduledMs+expected.deadlineMs)throw Error('REFERENCE_SEND_OUTSIDE_WINDOW');seenRoots.add(arrival.id);if(totals.roots>=100000)throw Error('REFERENCE_ROOT_BUDGET');const root={id:arrival.id,arrived:arrival.scheduledMs,deadline:arrival.scheduledMs+arrival.deadlineMs,attempt:0,done:false,callback,active:null,cancelDeadline:null};roots.set(root.id,root);totals.roots++;root.cancelDeadline=c.at(root.deadline,()=>finishRoot(root,'DEADLINE'),0);retry?.first({id:root.id,arrivedMs:root.arrived});begin(root);},
    stop(){closing=true;bestEffort([()=>c.clear(),...[...roots.values()].map(root=>()=>finishRoot(root,'CANCELLED')),()=>dns?.stop(),()=>breaker?.stop(),()=>retry?.stop(),...Object.values(fleets).map(f=>()=>f.stop()),()=>pool?.stop(),()=>db?.stop()]);finalSnapshot=snapshot();},
    force(){closing=true;bestEffort([()=>c.clear(),...[...roots.values()].map(root=>()=>finishRoot(root,'CANCELLED')),()=>dns?.force(),()=>breaker?.force(),()=>retry?.stop(),()=>pool?.force(),()=>db?.force(),...Object.values(fleets).map(f=>()=>f.force()),()=>orphans.clear()]);finalSnapshot=snapshot();},
    accounting(){const s=snapshot(),p=s.pool,d=s.db,n=s.dns,b=s.breaker,replicas=Object.values(s.fleets);const requests=s.roots+s.orphanProcessing+s.appWaiting+(p?p.inUse+p.waiting+p.connecting:0)+(d?d.busy+d.waiting:0)+(n?n.pending+n.inFlight:0)+(b?b.inFlight:0)+replicas.reduce((sum,f)=>sum+f.activeCalls+f.starting+f.draining,0);const timers=s.driverTimers+(p?.liveTimers??0)+(d?.liveTimers??0)+(n?.liveTimers??0)+(b?.liveTimers??0)+replicas.reduce((sum,f)=>sum+f.liveTimers,0);return{verified:true,scope:'OFFLINE_INTERNAL_ACCOUNTING',processes:0,requests,sockets:0,timers};},snapshot,
   };
   publishOwned(session);
   pool=createReferencePool(config.pool,port('pool',1));db=createReferenceService(config.db,port('db',1));if(config.breaker)breaker=createReferenceBreaker(config.breaker,port('breaker',2));if(config.retry)retry=createReferenceRetryBudget(config.retry,port('retry',2),{warmupMs:plan.warmupMs,endMs:config.endMs});
   for(const entry of ['primary','secondary'])fleets[entry]=createReferenceFleet(config[entry],{...port(entry,2),available:t=>available(entry,t)});
   if(config.dns)dns=createReferenceDns(config.dns,{...port('dns',2),available,applicationRoute:()=>routeEntry});
   if(config.outage){const {startMs,endMs}=config.outage;const applicationClocks=!config.dns||config.dns.cohorts.some(co=>co.respectsFallback);
    const observe=recovered=>{const epoch=++routeEpoch;if(!applicationClocks)return;c.at(now()+config.route.detectionMs,()=>{if(epoch!==routeEpoch||closing)return;c.emit('reference-app-route-observed',{recovered});const at=now()+(recovered?config.route.failbackMs:config.route.switchMs);if(at<=config.stopMs)c.at(at,()=>{if(epoch!==routeEpoch||closing)return;if(!recovered||config.route.returnOnRecovery)routeEntry=recovered?'primary':'secondary';c.emit('reference-app-route-switch',{entry:routeEntry});},2);},2);};
    c.at(startMs,()=>{observe(false);for(const root of [...roots.values()])if(root.active?.entry==='primary'&&!root.active.done)finishAttempt(root.active,'UNAVAILABLE');for(const attempt of [...orphans])if(attempt.entry==='primary'){orphans.delete(attempt);attempt.cancelApp?.();attempt.appLease?.release();c.emit('reference-orphan-aborted',{id:attempt.id});}c.emit('reference-outage-start');},0);c.at(endMs,()=>{observe(true);c.emit('reference-outage-end');queuePump('primary');},0);
   }
   return session;
  },snapshot:()=>structuredClone(finalSnapshot),
 });
}

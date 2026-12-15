/** Independent controlled breaker/global-retry reference; no production-engine imports. */
const reasons=['QUEUE_FULL','RATE_LIMITED','DEADLINE','UNAVAILABLE','POOL_TIMEOUT','POOL_QUEUE_FULL'];
function int(n,min,max){if(!Number.isInteger(n)||n<min||n>max)throw Error('INVALID_REFERENCE_POLICY');}
function number(n,min,max){if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('INVALID_REFERENCE_POLICY');}
function shape(o,keys){if(!o||Object.keys(o).sort().join('|')!==keys.sort().join('|'))throw Error('INVALID_REFERENCE_POLICY');}
function port(io){if(typeof io?.now!=='function'||typeof io?.emit!=='function'||typeof io?.at!=='function')throw Error('POLICY_IO_REQUIRED');let prior=0;const timers=new Set();return{now(){const t=io.now();number(t,prior,Number.MAX_SAFE_INTEGER);prior=t;return t;},emit(kind,data={}){io.emit({...data,kind,atMs:this.now()});},at(time,fn){let cancel;cancel=io.at(time,()=>{timers.delete(cancel);fn();});if(typeof cancel!=='function')throw Error('POLICY_CANCEL_REQUIRED');timers.add(cancel);return()=>{if(timers.delete(cancel))cancel();};},clear(){for(const fn of timers)fn();timers.clear();},timers:()=>timers.size};}
export function createReferenceBreaker(config,io){
 shape(config,['windowMs','minimumSamples','failureRateThreshold','countedFailures','openDurationMs','halfOpenMaxProbes','halfOpenSuccessesToClose','stopMs']);const p=structuredClone(config);int(p.windowMs,1000,60000);int(p.minimumSamples,1,10000);number(p.failureRateThreshold,.01,1);int(p.openDurationMs,500,60000);int(p.halfOpenMaxProbes,1,20);int(p.halfOpenSuccessesToClose,1,p.halfOpenMaxProbes);number(p.stopMs,0,3780000);if(!Array.isArray(p.countedFailures)||!p.countedFailures.length||new Set(p.countedFailures).size!==p.countedFailures.length||p.countedFailures.some(r=>!reasons.includes(r)))throw Error('INVALID_COUNTED_FAILURE');
 const c=port(io),active=new Set(),ids=new Set();let state='CLOSED',epoch=0,history=[],issued=0,successes=0,stopped=false;
 const counts={admitted:0,rejected:0,probesAdmitted:0,probesSucceeded:0,probesFailed:0,stale:0,abandoned:0,forced:0};
 const transition=next=>{if(stopped)return;state=next;epoch++;issued=0;successes=0;if(next==='CLOSED')history=[];c.emit('breaker-state',{state,epoch});if(next==='OPEN'&&c.now()+p.openDurationMs<=p.stopMs){const expected=epoch;c.at(c.now()+p.openDurationMs,()=>{if(epoch===expected&&state==='OPEN')transition('HALF_OPEN');});}};
 const snapshot=()=>({state,epoch,inFlight:active.size,liveTimers:c.timers(),issued,successes,stopped,...counts});
 return Object.freeze({
  admit(id){if(typeof id!=='string'||!id||id.length>96||ids.has(id))throw Error('INVALID_BREAKER_ID');if(ids.size>=300000)throw Error('BREAKER_REQUEST_BUDGET');ids.add(id);
   if(stopped||state==='OPEN'||state==='HALF_OPEN'&&issued>=p.halfOpenMaxProbes){counts.rejected++;c.emit('breaker-rejected',{id,state});return null;}
   const call={id,epoch,probe:state==='HALF_OPEN',done:false};active.add(call);counts.admitted++;if(call.probe){issued++;counts.probesAdmitted++;}c.emit('breaker-admitted',{id,epoch:call.epoch,probe:call.probe});
   const finish=(error,abandon)=>{if(call.done)return false;call.done=true;active.delete(call);if(abandon){counts.abandoned++;if(call.epoch===epoch&&call.probe&&state==='HALF_OPEN')issued--;c.emit('breaker-abandoned',{id});return true;}
    if(error!==null&&(typeof error!=='string'||!error))throw Error('INVALID_BREAKER_RESULT');
    if(call.epoch!==epoch){counts.stale++;c.emit('breaker-stale',{id});return true;}
    if(stopped)return true;
    if(call.probe){if(error===null){successes++;counts.probesSucceeded++;if(successes>=p.halfOpenSuccessesToClose)transition('CLOSED');}else if(p.countedFailures.includes(error)){counts.probesFailed++;transition('OPEN');}else{const pending=[...active].filter(a=>a.probe&&a.epoch===epoch).length;if(successes+pending+(p.halfOpenMaxProbes-issued)<p.halfOpenSuccessesToClose)transition('OPEN');}}
    else if(error===null||p.countedFailures.includes(error)){history=history.filter(h=>h.time>=c.now()-p.windowMs);if(history.length>=100000)throw Error('BREAKER_HISTORY_BUDGET');history.push({time:c.now(),failed:error!==null});if(history.length>=p.minimumSamples&&history.filter(h=>h.failed).length/history.length>=p.failureRateThreshold)transition('OPEN');}
    c.emit('breaker-completed',{id,error,state});return true;
   };
   return Object.freeze({complete:error=>finish(error,false),abandon:()=>finish(null,true)});
  },snapshot,
  stop(){stopped=true;c.clear();c.emit('breaker-stop',{inFlight:active.size});},
  force(){stopped=true;c.clear();for(const call of active){call.done=true;counts.forced++;}active.clear();c.emit('breaker-force-stop');},
 });
}
export function createReferenceRetryBudget(config,io,{warmupMs=0,endMs}={}){
 shape(config,['maxRetryRatio','burstAllowance','initialTokens','minRetriesPerSecond']);const p=structuredClone(config);number(p.maxRetryRatio,0,1);int(p.burstAllowance,0,10000);number(p.initialTokens,0,p.burstAllowance);number(p.minRetriesPerSecond,0,100);number(warmupMs,0,120000);number(endMs,warmupMs+1,3720000);
 const c=port(io),roots=new Map();let tokens=p.initialTokens,last=0,warm=false,ended=false,min=tokens,endTokens=null,stopped=false;
 const counts={firstAttempts:0,retriesRequested:0,retriesGranted:0,suppressedBudget:0,suppressedDeadline:0,suppressedPolicy:0};
 const refill=t=>{tokens=Math.min(p.burstAllowance,tokens+(t-last)*p.minRetriesPerSecond/1000);last=t;};
 const advance=()=>{const t=c.now();if(!warm&&t>=warmupMs){refill(warmupMs);warm=true;min=Math.min(min,tokens);}if(!ended&&t>=endMs){refill(endMs);ended=true;endTokens=tokens;min=Math.min(min,tokens);}refill(t);};
 const observe=()=>{if(warm&&!ended)min=Math.min(min,tokens);};
 return Object.freeze({
  first({id,arrivedMs}){if(stopped||typeof id!=='string'||!id||id.length>96||roots.has(id))throw Error('INVALID_RETRY_ROOT');if(roots.size>=100000)throw Error('RETRY_ROOT_BUDGET');number(arrivedMs,0,c.now());advance();const measured=arrivedMs>=warmupMs&&arrivedMs<endMs;roots.set(id,{attempt:1,measured,finished:false});tokens=Math.min(p.burstAllowance,tokens+p.maxRetryRatio);if(measured)counts.firstAttempts++;observe();c.emit('retry-first',{id,tokens});},
  retry({id,attempt,deadlineMs,delayMs,idempotent,maxAttempts,error}){advance();const root=roots.get(id);if(stopped||!root||root.finished||attempt!==root.attempt)throw Error('INVALID_RETRY_SEQUENCE');int(attempt,1,3);int(maxAttempts,1,3);number(deadlineMs,0,Number.MAX_SAFE_INTEGER);number(delayMs,0,60000);if(typeof idempotent!=='boolean'||typeof error!=='string'||!error||(!reasons.includes(error)&&error!=='CIRCUIT_OPEN'))throw Error('INVALID_RETRY_POLICY');if(root.measured)counts.retriesRequested++;
   let reason=null;if(!idempotent||attempt>=maxAttempts||error==='CIRCUIT_OPEN')reason='POLICY';else if(c.now()+delayMs>=deadlineMs)reason='DEADLINE';else if(tokens<1-1e-12)reason='BUDGET';
   if(reason){root.finished=true;if(root.measured)counts['suppressed'+reason[0]+reason.slice(1).toLowerCase()]++;c.emit('retry-suppressed',{id,reason,tokens});return{granted:false,reason};}
   tokens=Math.max(0,tokens-1);root.attempt++;if(root.measured)counts.retriesGranted++;observe();c.emit('retry-granted',{id,attempt:root.attempt,tokens});return{granted:true,atMs:c.now()+delayMs};
  },snapshot(){advance();return{tokens,minTokensObserved:min,endTokens,...counts,liveTimers:0,stopped};},
  stop(){stopped=true;c.emit('retry-stop');},
 });
}

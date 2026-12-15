/** V3: one-ahead open-loop publication; original scheduled times remain immutable. */
/** Bounded root capture. Cleanup and physical qualification are deliberately not inferred. */
import {validatePlan} from './analysis.mjs';
import {assertPhysicalLivePermit} from './live-permit.mjs';
import {assertPhysicalRealtimeRuntime} from './live-timer-runtime.mjs';
function capture(plan,session,clock,signal){
 plan=structuredClone(plan);const planSha256=validatePlan(plan),stopMs=plan.warmupMs+plan.measurementMs+plan.drainMs;
 if(typeof session?.send!=='function'||typeof clock?.at!=='function'||typeof clock?.now!=='function')throw Error('INVALID_ASYNC_CAPTURE_BINDING');
 const wall=()=>clock.wallNow?.()??clock.now(),rows=new Map(plan.arrivals.map(a=>[a.id,{id:a.id,sentMs:null,observedMs:null,outcome:'unsent'}])),timers=new Set(),raw=[],problems=[];let closed=false,resolveDone;
 const done=new Promise(resolve=>resolveDone=resolve),note=s=>{if(problems.length<1024)problems.push(s);else if(problems.at(-1)!=='PROBLEM_BUDGET')problems.push('PROBLEM_BUDGET');};
 const at=(time,fn,priority)=>{let cancel;cancel=clock.at(time,()=>{timers.delete(cancel);fn();},priority);timers.add(cancel);return()=>{if(timers.has(cancel)){cancel();timers.delete(cancel);}};};
 const append=row=>{if(raw.length>=plan.arrivals.length*2){note('RAW_RESPONSE_BUDGET');return;}raw.push(structuredClone(row));};
 const terminalTime=()=>{try{const value=wall();if(!Number.isFinite(value)||value<0)throw Error('INVALID_CAPTURE_CLOCK');return value;}catch(error){note('TERMINAL_CLOCK:'+error.message);return null;}};
 const complete=()=>{if(closed)return;closed=true;for(const cancel of [...timers])try{cancel();timers.delete(cancel);}catch(error){note('CAPTURE_TIMER_CANCEL:'+error.message);}try{signal?.removeEventListener('abort',abort);unsubscribe?.();}catch(error){note('CAPTURE_OBSERVER_RELEASE:'+error.message);}const stopped=terminalTime();resolveDone(Object.freeze({scope:'ASYNC_ROOT_CAPTURE_NOT_QUALIFICATION',acceptance:false,physicalProvenanceVerified:false,cleanupComplete:false,planSha256,roots:[...rows.values()].map(r=>({...r})),rawResponses:structuredClone(raw),problems:[...problems],captureStoppedMs:stopped,pendingCaptureTimers:timers.size}));};
 const abort=()=>{note('CAPTURE_CANCELLED');const now=terminalTime();for(const row of rows.values())if(row.outcome==='pending'){row.outcome='error';row.observedMs=now;}complete();};
 let unsubscribe;
 if(signal?.aborted){abort();return done;}
 signal?.addEventListener('abort',abort,{once:true});unsubscribe=clock.onFatal?.(error=>{note('CLOCK_FATAL:'+error.message);abort();});
 try{
  const publish=index=>{if(closed||index>=plan.arrivals.length)return;const arrival=plan.arrivals[index],row=rows.get(arrival.id),deadline=arrival.scheduledMs+arrival.deadlineMs;at(Math.max(arrival.scheduledMs,wall()),()=>{
   if(closed)return;const now=wall();if(now>=deadline){note('MISSED_PUBLICATION:'+arrival.id);publish(index+1);return;}row.sentMs=now;row.outcome='pending';
   const cancelDeadline=at(deadline,()=>{if(row.outcome==='pending'){row.outcome='timeout';row.observedMs=wall();}},0);
   try{session.send(arrival,response=>{
    if(closed)return;const observed=wall(),published=response?.transportPublishedMs,reported=response?.transportObservedMs;
    const valid=response&&['success','error'].includes(response.outcome)&&Number.isFinite(published)&&Number.isFinite(reported)&&published>=arrival.scheduledMs&&published<=reported&&reported<=observed;
    const late=row.outcome!=='pending'||observed>deadline;
    append({id:arrival.id,observedWallMs:observed,publishedMs:published??null,reportedObservedMs:reported??null,outcome:response?.outcome??null,late,valid});
    if(!valid){note('INVALID_TRANSPORT_EVIDENCE:'+arrival.id);if(row.outcome==='pending'){row.outcome='error';row.observedMs=observed;cancelDeadline();}return;}
    if(row.outcome!=='pending'){if(row.outcome!=='timeout')note('DUPLICATE_RESPONSE:'+arrival.id);return;}
    row.sentMs=published;row.observedMs=observed;row.outcome=observed>deadline?'timeout':response.outcome;cancelDeadline();
   });}catch(error){cancelDeadline();note('PUBLICATION_UNCONFIRMED:'+arrival.id+':'+error.message);row.sentMs=null;row.observedMs=null;row.outcome='unsent';}
   publish(index+1);
  },3);};publish(0);
  at(stopMs,()=>{for(const row of rows.values())if(row.outcome==='pending'){row.outcome='timeout';row.observedMs=wall();note('DEADLINE_CALLBACK_MISSING:'+row.id);}complete();},3);
 }catch(error){note('CAPTURE_SETUP:'+error.message);abort();}
 return done;
}
export function collectInjectedAsyncRoots(plan,session,clock,{signal}={}){if(!['OFFLINE_FAKE','OFFLINE_INJECTED_REALTIME_CLOCK'].includes(clock?.scope))throw Error('OFFLINE_ASYNC_CAPTURE_REQUIRED');return capture(plan,session,clock,signal);}
export function collectPhysicalAsyncRoots(plan,session,clock,{permit,signal}={}){assertPhysicalLivePermit(permit);assertPhysicalRealtimeRuntime(clock);return capture(plan,session,clock,signal);}

import {validatePlan} from './analysis.mjs';
/** Injected collection lifecycle. No listener/process/native binding and no authorization authority. */
export function collectWithInjectedRuntime(plan,runtime,driver,{cleanupMs=5000,maxEvents=100000}={}){
  const planSha256=validatePlan(plan),stop=plan.warmupMs+plan.measurementMs+plan.drainMs;
  if(!Number.isInteger(cleanupMs)||cleanupMs<1||cleanupMs>5000||!Number.isInteger(maxEvents)||maxEvents<1||maxEvents>500000)throw Error('INVALID_COLLECTOR_LIMIT');
  if(typeof runtime?.now!=='function'||typeof runtime?.at!=='function'||typeof runtime?.runUntil!=='function')throw Error('RUNTIME_REQUIRED');
  const epoch=runtime.now();if(!Number.isFinite(epoch))throw Error('INVALID_CLOCK');let last=0;
  const now=()=>{const t=runtime.now()-epoch;if(!Number.isFinite(t)||t<last)throw Error('CLOCK_REVERSED');last=t;return t;};
  const roots=new Map(),events=[],problems=[],scheduled=new Set();let session=null,completed=false,cleanupComplete=false,forced=false;
  const record=(kind,data={})=>{if(events.length>=maxEvents)throw Error('EVENT_BUDGET');events.push({...structuredClone(data),atMs:now(),kind});};
  const at=(time,fn)=>{let cancel;cancel=runtime.at(epoch+time,()=>{scheduled.delete(cancel);fn();});if(typeof cancel!=='function')throw Error('CANCELLATION_HANDLE_REQUIRED');scheduled.add(cancel);};
  const accountingEmpty=e=>e&&e.verified===true&&e.processes===0&&e.requests===0&&e.sockets===0&&e.timers===0;
  try{
    // prepare must publish ownership before acquiring resources, including partially failed acquisition.
    const prepared=driver.prepare({publishOwned:owned=>{if(session)throw Error('OWNERSHIP_ALREADY_PUBLISHED');session=owned;},record,now});
    if(prepared!==session)throw Error('OWNERSHIP_RETURN_MISMATCH');
    if(!session||typeof session.send!=='function'||typeof session.stop!=='function'||typeof session.force!=='function'||typeof session.accounting!=='function')throw Error('INVALID_OWNED_SESSION');
    for(const a of plan.arrivals){const row={id:a.id,sentMs:null,observedMs:null,outcome:'unsent'};roots.set(a.id,row);at(a.scheduledMs,()=>{
      if(completed)return;const sent=now();if(sent>=a.scheduledMs+a.deadlineMs){record('unsent-deadline',{id:a.id});return;}
      row.sentMs=sent;row.outcome='pending';
      // Deadline is registered before transport dispatch and never reset by retries/lookup/pool waits.
      at(a.scheduledMs+a.deadlineMs,()=>{if(row.outcome==='pending'){row.outcome='timeout';row.observedMs=now();record('root-timeout',{id:a.id});}});
      session.send(structuredClone(a),response=>{
        const t=now();if(!response||!['success','error'].includes(response.outcome))throw Error('INVALID_TRANSPORT_OUTCOME');
        if(row.outcome!=='pending'||t>a.scheduledMs+a.deadlineMs){record('late-or-duplicate-response',{id:a.id,outcome:response.outcome});return;}
        row.outcome=response.outcome;row.observedMs=t;record('root-terminal',{id:a.id,outcome:row.outcome});
      });record('root-sent',{id:a.id});
    });}
    runtime.runUntil(epoch+stop);completed=true;
    if(now()<stop)throw Error('RUNTIME_DID_NOT_REACH_STOP');
    for(const row of roots.values())if(row.outcome==='pending')throw Error('UNRESOLVED_ROOT');
  }catch(error){completed=true;problems.push(String(error?.message??error));}
  finally{
    completed=true;for(const cancel of scheduled){try{cancel();}catch(error){problems.push('TIMER_CANCEL:'+error.message);}}scheduled.clear();
    if(session){
      // One original cutoff for normal stop and force; no fresh budget for fallback.
      let cutoff=stop+cleanupMs;try{cutoff=Math.min(cutoff,now()+cleanupMs);}catch(error){problems.push('CLEANUP_CLOCK:'+error.message);}
      let pendingStop=false;try{const result=session.stop(cutoff);if(result&&typeof result.then==='function'){pendingStop=true;problems.push('ASYNC_STOP_UNSUPPORTED');}}catch(error){problems.push('NORMAL_STOP:'+error.message);}
      try{cleanupComplete=!pendingStop&&accountingEmpty(session.accounting());}catch(error){problems.push('ACCOUNTING:'+error.message);}
      if(!cleanupComplete){forced=true;try{const result=session.force(cutoff);if(result&&typeof result.then==='function')throw Error('ASYNC_FORCE_UNSUPPORTED');cleanupComplete=accountingEmpty(session.accounting());}catch(error){cleanupComplete=false;problems.push('FORCE:'+error.message);}}
      try{if(now()>cutoff){cleanupComplete=false;problems.push('CLEANUP_CUTOFF');}}catch(error){cleanupComplete=false;problems.push('CLEANUP_CLOCK:'+error.message);}
    }else problems.push('NO_OWNERSHIP_PROOF');
  }
  if(!cleanupComplete)problems.push('CLEANUP_UNVERIFIED');
  // Failed acquisition/execution remains structurally incomplete; never pad missing rows into success.
  return {scope:'INJECTED_RUNTIME_ONLY',physicalProvenanceVerified:false,acceptance:false,planSha256,trace:{planSha256,cleanupComplete,roots:[...roots.values()]},events,problems,forced,cleanupComplete};
}

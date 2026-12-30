/** Source-only integration; injected clocks in tests. Never grants campaign acceptance. */
import {validatePlan,summarizeTrace} from './analysis.mjs';
const limits=Object.freeze({setupMs:5000,cleanupMs:5000,normalStopMs:1000});
export const supervisorLimits=limits;
export async function superviseCampaignCell({plan,provider,controlClock,host,capture,evidence,persist,signal}){
 const planSha256=validatePlan(plan);
 if(typeof provider?.prepare!=='function'||typeof controlClock?.now!=='function'||typeof controlClock?.at!=='function'||!['check','start','stop','accounting'].every(k=>typeof host?.[k]==='function')||![capture,evidence,persist].every(f=>typeof f==='function'))throw Error('INVALID_CAMPAIGN_BINDING');
 const problems=[],controller=new AbortController(),timers=new Set();let owner=null,violation=false,accepting=true,prepared=false,forced=false,captured=null,reference=null,rawAccounting=null,hostProof=null,cleanupComplete=false,persisted=null,started=false;
 let previous=-1;const now=()=>{const t=controlClock.now();if(!Number.isFinite(t)||t<previous)throw Error('CONTROL_CLOCK_INVALID');previous=t;return t;};
 const start=now(),runCutoffMs=start+limits.setupMs+plan.warmupMs+plan.measurementMs+plan.drainMs,absoluteCutoffMs=runCutoffMs+limits.cleanupMs,setupCutoffMs=start+limits.setupMs;
 const abort=()=>controller.abort();if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
 const until=(fn,cutoff,ignoreAbort=false)=>new Promise((resolve,reject)=>{let settled=false,cancel;const finish=(error,value)=>{if(settled)return;settled=true;if(cancel){try{cancel();timers.delete(cancel);}catch(e){problems.push('WATCHDOG_CANCEL:'+e.message);}}controller.signal.removeEventListener('abort',aborted);error?reject(error):resolve(value);};const aborted=()=>finish(Error('CAMPAIGN_CANCELLED'));try{if(!ignoreAbort&&controller.signal.aborted)throw Error('CAMPAIGN_CANCELLED');if(now()>=cutoff)throw Error('CAMPAIGN_CUTOFF');cancel=controlClock.at(cutoff,()=>{timers.delete(cancel);finish(Error('CAMPAIGN_CUTOFF'));},0);timers.add(cancel);if(!ignoreAbort)controller.signal.addEventListener('abort',aborted,{once:true});Promise.resolve().then(fn).then(v=>finish(null,v),e=>finish(e));}catch(error){finish(error);}});
 const empty=p=>p?.verified===true&&p.acquisitionClosed===true&&['processes','requests','sockets','timers'].every(k=>Number.isSafeInteger(p[k])&&p[k]===0);
 let normalCutoffMs=null,cleanupCutoffMs=null,controlValid=true;
 try{
  if(controller.signal.aborted)throw Error('CANCELLED_BEFORE_ACQUIRE');
  const initial=await until(()=>host.check(),setupCutoffMs);if(initial?.valid!==true)throw Error('HOST_PREFLIGHT_INVALID');
  host.start(reason=>{problems.push('HOST_INVALID:'+reason);controller.abort();});
  started=true;const returned=await until(()=>provider.prepare({signal:controller.signal,publishOwned:resource=>{if(!accepting||owner!==null){violation=true;throw Error('DUPLICATE_OR_LATE_CAMPAIGN_OWNERSHIP');}if(!resource||!['stop','force','accounting','send'].every(k=>typeof resource[k]==='function'))throw Error('INVALID_CAMPAIGN_OWNER');owner=resource;}}),setupCutoffMs);
  if(returned!==owner||owner===null){violation=true;throw Error('CAMPAIGN_OWNER_MISMATCH');}prepared=true;
  captured=await until(()=>capture(owner,controller.signal),runCutoffMs);
  if(captured?.planSha256!==planSha256||captured.pendingCaptureTimers!==0||!Array.isArray(captured.roots)||!Array.isArray(captured.problems))throw Error('CAPTURE_BINDING_INVALID');
  summarizeTrace(plan,{planSha256,cleanupComplete:false,roots:captured.roots});for(const problem of captured.problems)problems.push('CAPTURE:'+problem);
  const terminal=await until(()=>host.check(),runCutoffMs);if(terminal?.valid!==true)throw Error('HOST_TERMINAL_INVALID');
 }catch(error){problems.push('EXECUTION:'+String(error?.message??error));controller.abort();}
 finally{
  accepting=false;let observed=runCutoffMs;try{observed=now();}catch(error){controlValid=false;problems.push(error.message);}
  cleanupCutoffMs=Math.min(absoluteCutoffMs,observed+limits.cleanupMs);normalCutoffMs=Math.min(cleanupCutoffMs,observed+limits.normalStopMs);
  if(owner){
   if(!controller.signal.aborted&&controlValid)try{await until(()=>owner.stop({deadlineMs:normalCutoffMs}),normalCutoffMs,true);}catch(error){problems.push('NORMAL_STOP:'+error.message);}
   try{rawAccounting=await until(()=>owner.accounting(),normalCutoffMs,true);}catch(error){problems.push('ACCOUNTING:'+error.message);}
   cleanupComplete=empty(rawAccounting);
   if(!cleanupComplete){forced=true;let emergency;try{emergency=Promise.resolve(owner.force({deadlineMs:cleanupCutoffMs}));emergency.catch(()=>{});await until(()=>emergency,cleanupCutoffMs,true);}catch(error){problems.push('FORCE:'+error.message);}try{rawAccounting=await until(()=>owner.accounting(),cleanupCutoffMs,true);cleanupComplete=empty(rawAccounting);}catch(error){problems.push('FINAL_ACCOUNTING:'+error.message);}}
   try{reference=await until(()=>evidence(),cleanupCutoffMs,true);}catch(error){problems.push('EVIDENCE:'+error.message);}
   if(typeof owner.faults==='function')try{for(const fault of owner.faults())problems.push('TRANSPORT:'+fault);}catch(error){problems.push('TRANSPORT_FAULTS:'+error.message);}
  }else cleanupComplete=!started;
  try{const stopping=Promise.resolve(host.stop({deadlineMs:cleanupCutoffMs}));stopping.catch(()=>{});await until(()=>stopping,cleanupCutoffMs,true);hostProof=host.accounting();}catch(error){problems.push('HOST_STOP:'+error.message);}
  if(hostProof?.verified!==true||hostProof.pending!==0||hostProof.processes!==0||hostProof.timers!==0)cleanupComplete=false;
  try{if(now()>cleanupCutoffMs)cleanupComplete=false;}catch(error){controlValid=false;problems.push('FINAL_CLOCK:'+error.message);}
  for(const cancel of [...timers])try{cancel();timers.delete(cancel);}catch(error){problems.push('FINAL_WATCHDOG:'+error.message);}
  signal?.removeEventListener('abort',abort);if(!controlValid||violation||timers.size)cleanupComplete=false;
 }
 const result={scope:'SUPERVISED_CELL_NOT_ACCEPTANCE',acceptance:false,physicalProvenanceVerified:false,productionCalibrated:false,planSha256,prepared,forced,ownershipViolation:violation,cleanupComplete,capacityMayBeReleased:cleanupComplete&&!violation,captured,reference,rawAccounting,hostProof,cutoffs:{start,setupCutoffMs,runCutoffMs,normalCutoffMs,cleanupCutoffMs,absoluteCutoffMs},problems,remainingWatchdogs:timers.size};
 if(!cleanupComplete)problems.push('CLEANUP_UNVERIFIED');
 result.status=problems.length?'invalid':'collected-not-qualified';
 try{persisted=await until(()=>persist(structuredClone(result)),absoluteCutoffMs,true);}catch(error){problems.push('PERSIST:'+error.message);}
 result.persisted=persisted;result.status=problems.length?'invalid':'collected-not-qualified';return result;
}

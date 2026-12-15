/** Bounded asynchronous provider lifecycle test bed. It never certifies physical provenance. */
import {referenceIo,boundedInteger,boundedNumber} from './reference-io.mjs';
export async function qualifyInjectedDriver(provider,io,{runCutoffMs,cleanupMs=5000,normalStopMs=1000,signal,execute=async()=>{}}){
 if(io?.scope!=='OFFLINE_FAKE'||io.physicalProvenanceVerified!==false)throw Error('OFFLINE_DRIVER_QUALIFICATION_REQUIRED');boundedNumber(runCutoffMs,0,Number.MAX_SAFE_INTEGER,'RUN_CUTOFF');boundedInteger(cleanupMs,1,5000,'CLEANUP_BUDGET');boundedInteger(normalStopMs,1,cleanupMs,'NORMAL_STOP_BUDGET');if(typeof provider?.prepare!=='function'||typeof execute!=='function')throw Error('INVALID_DRIVER_PROVIDER');
 const c=referenceIo(io),problems=[],controller=new AbortController();let owned=null,prepareReturned=null,prepared=false,forced=false,cleanupComplete=false,cleanupCutoffMs=null,normalCutoffMs=null,rawAccounting=null,clockValid=true,acquisitionStarted=false,ownershipViolation=false,acceptingOwnership=true;
 const inheritedAbort=()=>controller.abort();if(signal?.aborted)controller.abort();else signal?.addEventListener('abort',inheritedAbort,{once:true});
 const until=(fn,cutoff,ignoreAbort=false)=>new Promise((resolve,reject)=>{
  let settled=false,cancelTimer=null;const done=(error,value)=>{if(settled)return;settled=true;try{cancelTimer?.();}catch(e){problems.push('WATCHDOG_CANCEL:'+e.message);}controller.signal.removeEventListener('abort',aborted);error?reject(error):resolve(value);};
  const aborted=()=>done(Error('DRIVER_CANCELLED'));
  try{if(!ignoreAbort&&controller.signal.aborted){done(Error('DRIVER_CANCELLED'));return;}if(c.now()>=cutoff){done(Error('DRIVER_CUTOFF'));return;}cancelTimer=c.at(cutoff,()=>done(Error('DRIVER_CUTOFF')),0);if(!ignoreAbort)controller.signal.addEventListener('abort',aborted,{once:true});Promise.resolve().then(fn).then(value=>done(null,value),error=>done(error));}catch(error){clockValid=false;done(error);}
 });
 const empty=e=>e&&e.verified===true&&e.acquisitionClosed===true&&['processes','requests','sockets','timers'].every(k=>Number.isSafeInteger(e[k])&&e[k]===0);
 try{
  if(controller.signal.aborted){problems.push('CANCELLED_BEFORE_ACQUIRE');cleanupComplete=true;}
  else{
   acquisitionStarted=true;prepareReturned=await until(()=>provider.prepare({signal:controller.signal,publishOwned:value=>{if(!acceptingOwnership||owned!==null){ownershipViolation=true;throw Error('DUPLICATE_OR_LATE_OWNERSHIP');}if(!value||typeof value.stop!=='function'||typeof value.force!=='function'||typeof value.accounting!=='function')throw Error('INVALID_OWNED_DRIVER');owned=value;}}),runCutoffMs);
   if(prepareReturned!==owned||owned===null){ownershipViolation=true;throw Error('DRIVER_OWNERSHIP_MISMATCH');}prepared=true;await until(()=>execute(owned,controller.signal),runCutoffMs);
  }
 }catch(error){controller.abort();problems.push('EXECUTION:'+String(error?.message??error));}
 finally{
  acceptingOwnership=false;
  if(acquisitionStarted){
   let observedNow=runCutoffMs;try{observedNow=c.now();}catch(error){clockValid=false;problems.push('CLOCK:'+error.message);}cleanupCutoffMs=Math.min(runCutoffMs+cleanupMs,observedNow+cleanupMs);normalCutoffMs=Math.min(cleanupCutoffMs,observedNow+normalStopMs);
   if(owned){
    if(!controller.signal.aborted&&clockValid){try{await until(()=>owned.stop({deadlineMs:normalCutoffMs}),normalCutoffMs,true);}catch(error){problems.push('NORMAL_STOP:'+error.message);}}
    try{rawAccounting=await until(()=>owned.accounting(),normalCutoffMs,true);cleanupComplete=empty(rawAccounting);}catch(error){problems.push('ACCOUNTING:'+error.message);}
    if(!cleanupComplete){forced=true;
     // Invoke emergency control even when the local clock is invalid; proof remains invalid.
     let emergency;try{emergency=Promise.resolve(owned.force({deadlineMs:c.now()+cleanupMs}));emergency.catch(()=>{});await until(()=>emergency,cleanupCutoffMs,true);}catch(error){problems.push('FORCE:'+error.message);}
     try{rawAccounting=await until(()=>owned.accounting(),cleanupCutoffMs,true);cleanupComplete=empty(rawAccounting);}catch(error){problems.push('FINAL_ACCOUNTING:'+error.message);}
    }
   }else problems.push('OWNERSHIP_UNVERIFIED');
   try{if(c.now()>cleanupCutoffMs)cleanupComplete=false;}catch(error){clockValid=false;problems.push('FINAL_CLOCK:'+error.message);}
  }
  try{c.clear();}catch(error){problems.push('WATCHDOG_CLEANUP:'+error.message);cleanupComplete=false;}
  signal?.removeEventListener('abort',inheritedAbort);if(!clockValid)cleanupComplete=false;
 }
 if(!cleanupComplete)problems.push('CLEANUP_UNVERIFIED');
 return{scope:'INJECTED_DRIVER_QUALIFICATION_ONLY',physicalProvenanceVerified:false,acceptance:false,status:problems.length?'fail':'pass',prepared,forced,cleanupComplete,capacityMayBeReleased:cleanupComplete&&!ownershipViolation,acquisitionStarted,cleanupCutoffMs,normalCutoffMs,rawAccounting,ownershipViolation,problems,remainingWatchdogs:c.size()};
}

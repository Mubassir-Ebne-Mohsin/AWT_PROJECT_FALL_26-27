/** Versioned reference resource adapter: explicit expiry0/completion1 phases. */
/** Independent controlled reference primitives. No production-engine imports or live I/O. */
function bestEffort(tasks){const errors=[];for(const task of tasks)try{task();}catch(error){errors.push(error);}if(errors.length)throw new AggregateError(errors,'REFERENCE_CLEANUP_FAILED');}
function integer(n,min,max,key){if(!Number.isInteger(n)||n<min||n>max)throw Error('INVALID_'+key);}
function finite(n,key){if(typeof n!=='number'||!Number.isFinite(n)||n<0)throw Error('INVALID_'+key);}
function shape(v,keys){if(!v||Object.keys(v).sort().join('|')!==[...keys].sort().join('|'))throw Error('INVALID_REFERENCE_CONFIG');}
function request(id,deadline,done){if(typeof id!=='string'||!id||id.length>96||typeof done!=='function')throw Error('INVALID_REQUEST');finite(deadline,'DEADLINE');}
function ownedClock(io){
 if(typeof io?.now!=='function'||typeof io?.at!=='function'||typeof io?.emit!=='function')throw Error('REFERENCE_IO_REQUIRED');
 const timers=new Set();let prior=-1;
 const now=()=>{const n=io.now();finite(n,'CLOCK');if(n<prior)throw Error('REFERENCE_CLOCK_REVERSED');prior=n;return n;};
 return{now,emit:(kind,data={})=>io.emit({kind,...data,atMs:now()}),at(t,fn,priority=1){finite(t,'TIMER');if(t<now())throw Error('REFERENCE_TIMER_IN_PAST');let cancel;cancel=io.at(t,()=>{timers.delete(cancel);fn();},priority);if(typeof cancel!=='function')throw Error('REFERENCE_CANCEL_REQUIRED');timers.add(cancel);return()=>{if(timers.delete(cancel))cancel();};},clear(){bestEffort([...timers].map(cancel=>()=>{cancel();timers.delete(cancel);}));},size:()=>timers.size};
}
export function createReferencePool(config,io){
 shape(config,['maxConnections','initialReadyConnections','maxWaitingRequests','acquireTimeoutMs','connectionSetupMs']);
 const p=structuredClone(config);integer(p.maxConnections,1,512,'CONNECTION_CAP');integer(p.initialReadyConnections,0,p.maxConnections,'INITIAL_READY');integer(p.maxWaitingRequests,0,5000,'WAIT_CAP');integer(p.acquireTimeoutMs,1,60000,'ACQUIRE_TIMEOUT');integer(p.connectionSetupMs,0,60000,'SETUP');
 const c=ownedClock(io),idle=[],leases=new Map(),setups=new Map(),waiters=[],ids=new Set();let serial=0,closing=false,forcing=false;
 const counts={calls:0,acquired:0,rejected:0,timedOut:0,cancelled:0,setupsStarted:0,setupsCompleted:0,released:0,forcedLeases:0,forcedSetups:0,retired:0};
 for(let i=0;i<p.initialReadyConnections;i++)idle.push(++serial);
 const state=()=>({ready:idle.length,inUse:leases.size,connecting:setups.size,waiting:waiters.filter(w=>!w.done).length,liveTimers:c.size(),closing,...counts});
 const emit=(kind,details={})=>{const s=state();if(s.ready+s.inUse+s.connecting>p.maxConnections||s.waiting>p.maxWaitingRequests||p.initialReadyConnections+counts.setupsCompleted!==s.ready+s.inUse+counts.retired||counts.setupsStarted!==counts.setupsCompleted+s.connecting+counts.forcedSetups)throw Error('POOL_CONSERVATION');c.emit(kind,{...details,state:s});};
 const finishWait=(w,reason)=>{if(w.done)return false;w.done=true;w.cancelTimer?.();const i=waiters.indexOf(w);if(i>=0)waiters.splice(i,1);if(reason==='CANCELLED')counts.cancelled++;else counts.timedOut++;emit('pool-wait-terminal',{id:w.id,reason});w.doneFn({error:reason,lease:null});return true;};
 const grant=(w,connection)=>{
  if(w.done)return;w.done=true;w.cancelTimer?.();const i=waiters.indexOf(w);if(i>=0)waiters.splice(i,1);counts.acquired++;
  const entry={id:w.id,connection,released:false};leases.set(connection,entry);emit('pool-acquired',{id:w.id,connection,waitMs:c.now()-w.arrived});
  const lease=Object.freeze({connection,release(){if(entry.released)return false;entry.released=true;leases.delete(connection);counts.released++;if(!closing)idle.push(connection);else counts.retired++;emit('pool-release',{id:w.id,connection});pump();return true;}});
  w.doneFn({error:null,lease});
 };
 const pump=()=>{
  for(const w of [...waiters])if(!w.done&&c.now()>=w.expires)finishWait(w,w.expires===w.deadline?'DEADLINE':'POOL_TIMEOUT');
  while(!closing&&idle.length&&waiters.length)grant(waiters[0],idle.shift());
  if(closing)return;
  while(waiters.length>setups.size&&idle.length+leases.size+setups.size<p.maxConnections){
   const connection=++serial;counts.setupsStarted++;const entry={cancel:null};setups.set(connection,entry);emit('pool-setup-start',{connection});
   entry.cancel=c.at(c.now()+p.connectionSetupMs,()=>{if(!setups.has(connection))return;setups.delete(connection);counts.setupsCompleted++;if(!closing)idle.push(connection);else counts.retired++;emit('pool-setup-ready',{connection});pump();});
  }
 };
 return Object.freeze({
  acquire({id,deadlineMs},done){request(id,deadlineMs,done);if(ids.has(id))throw Error('DUPLICATE_POOL_REQUEST');if(ids.size>=300000)throw Error('POOL_REQUEST_BUDGET');ids.add(id);counts.calls++;const arrived=c.now(),cancelled=()=>false;
   const reject=reason=>{counts.rejected++;emit('pool-rejected',{id,reason});done({error:reason,lease:null});return Object.freeze({cancel:cancelled});};
   if(closing)return reject('CLOSED');if(deadlineMs<=arrived)return reject('DEADLINE');
   const w={id,deadline:deadlineMs,expires:Math.min(deadlineMs,arrived+p.acquireTimeoutMs),arrived,done:false,doneFn:done,cancelTimer:null};
   if(idle.length&&waiters.length===0){grant(w,idle.shift());return Object.freeze({cancel:cancelled});}
   if(waiters.length>=p.maxWaitingRequests)return reject('POOL_QUEUE_FULL');
   waiters.push(w);emit('pool-wait',{id});w.cancelTimer=c.at(w.expires,()=>{finishWait(w,w.expires===deadlineMs?'DEADLINE':'POOL_TIMEOUT');pump();},0);pump();
   return Object.freeze({cancel:()=>finishWait(w,'CANCELLED')});
  },snapshot:state,
  stop(){closing=true;for(const w of [...waiters])finishWait(w,'CANCELLED');counts.retired+=idle.length;idle.length=0;emit('pool-normal-stop');},
  force(){if(forcing)return;forcing=true;closing=true;bestEffort([...waiters.map(w=>()=>finishWait(w,'CANCELLED')),()=>c.clear(),()=>{counts.forcedSetups+=setups.size;setups.clear();for(const entry of leases.values()){entry.released=true;counts.forcedLeases++;counts.retired++;}leases.clear();counts.retired+=idle.length;idle.length=0;},()=>emit('pool-force-stop')]);},
 });
}
export function createReferenceService(config,io){
 shape(config,['slots','maxWaiting','serviceMs']);const p=structuredClone(config);integer(p.slots,1,4096,'SERVICE_SLOTS');integer(p.maxWaiting,0,5000,'SERVICE_WAITING');integer(p.serviceMs,0,60000,'SERVICE_TIME');
 const c=ownedClock(io),active=new Set(),waiting=[],ids=new Set();let closing=false;
 const counts={submitted:0,started:0,completed:0,rejected:0,cancelled:0,forced:0};
 const state=()=>({busy:active.size,waiting:waiting.length,liveTimers:c.size(),closing,...counts});
 const emit=(kind,data={})=>{if(active.size>p.slots||waiting.length>p.maxWaiting)throw Error('SERVICE_CONSERVATION');c.emit(kind,{...data,state:state()});};
 const finishWaiting=(job,reason)=>{if(job.state!=='waiting')return false;job.state='done';job.cancelTimer?.();const i=waiting.indexOf(job);if(i>=0)waiting.splice(i,1);counts.cancelled++;emit('service-queue-terminal',{id:job.id,reason});job.done({error:reason});return true;};
 const pump=()=>{while(!closing&&active.size<p.slots&&waiting.length){const job=waiting[0];if(c.now()>=job.deadline){finishWaiting(job,'DEADLINE');continue;}waiting.shift();start(job);}};
 const start=job=>{job.cancelTimer?.();job.state='active';active.add(job);counts.started++;emit('service-start',{id:job.id});job.cancelTimer=c.at(c.now()+p.serviceMs,()=>{if(job.state!=='active')return;job.state='done';active.delete(job);counts.completed++;emit('service-complete',{id:job.id});pump();job.done({error:null});});};
 return Object.freeze({submit({id,deadlineMs},done){request(id,deadlineMs,done);if(ids.has(id))throw Error('DUPLICATE_SERVICE_REQUEST');if(ids.size>=300000)throw Error('SERVICE_REQUEST_BUDGET');ids.add(id);counts.submitted++;const job={id,deadline:deadlineMs,state:'new',done,cancelTimer:null};
   if(closing||deadlineMs<=c.now()){counts.rejected++;emit('service-rejected',{id});done({error:closing?'CLOSED':'DEADLINE'});return Object.freeze({cancel:()=>false});}
   if(active.size<p.slots)start(job);else if(waiting.length>=p.maxWaiting){counts.rejected++;emit('service-rejected',{id});done({error:'QUEUE_FULL'});}else{job.state='waiting';waiting.push(job);emit('service-wait',{id});job.cancelTimer=c.at(deadlineMs,()=>finishWaiting(job,'DEADLINE'),0);}
   return Object.freeze({cancel:()=>finishWaiting(job,'CANCELLED')});
  },snapshot:state,
  stop(){closing=true;for(const job of [...waiting])finishWaiting(job,'CANCELLED');emit('service-normal-stop');},
  force(){closing=true;bestEffort([...waiting.map(job=>()=>finishWaiting(job,'CANCELLED')),()=>c.clear(),...[...active].map(job=>()=>{active.delete(job);job.state='done';counts.forced++;emit('service-force-terminal',{id:job.id});job.done({error:'FORCED'});}),()=>emit('service-force-stop')]);},
 });
}

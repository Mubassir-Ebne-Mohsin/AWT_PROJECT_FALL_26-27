/** Source-only reference I/O contract. All timers are supplied by the caller. */
export function boundedNumber(value,min,max,name){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error('INVALID_'+name);}
export function boundedInteger(value,min,max,name){boundedNumber(value,min,max,name);if(!Number.isInteger(value))throw Error('INVALID_'+name);}
export function exactFields(value,keys){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join('|')!==[...keys].sort().join('|'))throw Error('INVALID_REFERENCE_FIELDS');}
export function bestEffort(tasks){const errors=[];for(const task of tasks)try{task();}catch(error){errors.push(error);}if(errors.length)throw new AggregateError(errors,'REFERENCE_CLEANUP_FAILED');}
export function referenceIo(io){
 if(typeof io?.now!=='function'||typeof io?.at!=='function'||typeof io?.emit!=='function')throw Error('REFERENCE_IO_REQUIRED');let prior=0;const handles=new Set();
 const now=()=>{const t=io.now();boundedNumber(t,prior,Number.MAX_SAFE_INTEGER,'REFERENCE_CLOCK');prior=t;return t;};
 return{now,emit:(kind,data={})=>io.emit({...structuredClone(data),kind,atMs:now()}),
 at(time,fn,priority=2){boundedNumber(time,now(),Number.MAX_SAFE_INTEGER,'TIMER');boundedInteger(priority,0,3,'PRIORITY');if(handles.size>=200000)throw Error('REFERENCE_TIMER_BUDGET');let cancel,armed=false;
  cancel=io.at(time,()=>{if(!armed)throw Error('REFERENCE_TIMER_MUST_DEFER');handles.delete(cancel);fn();},priority);if(typeof cancel!=='function')throw Error('REFERENCE_CANCEL_REQUIRED');armed=true;handles.add(cancel);
  return()=>{if(handles.has(cancel)){cancel();handles.delete(cancel);}};
 },clear(){bestEffort([...handles].map(cancel=>()=>{cancel();handles.delete(cancel);}));},size:()=>handles.size};
}

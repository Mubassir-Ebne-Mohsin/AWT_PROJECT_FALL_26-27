import {performance} from 'node:perf_hooks';import {assertPhysicalLivePermit} from './live-permit.mjs';
const physical=new WeakSet();
function build(api,scope){
 let origin=api.now(),epochStarted=false,turnTime=null;let previous=0,nextId=0,executed=0,alarm=null,alarmAt=Infinity,fatal=null,closed=false;const jobs=new Map(),fatalListeners=new Set();
 const wallNow=()=>{const t=api.now()-origin;if(!Number.isFinite(t)||t<previous)throw Error('LIVE_CLOCK_REVERSED');previous=t;return t;};const now=()=>turnTime??wallNow();const runTurn=fn=>{if(turnTime!==null)return fn();turnTime=wallNow();try{return fn();}finally{turnTime=null;}};
 const ordered=()=>[...jobs.values()].sort((a,b)=>a.at-b.at||a.priority-b.priority||a.id-b.id);
 const fail=error=>{if(fatal)return;fatal=error;if(alarm!==null)api.clearTimeout(alarm);alarm=null;alarmAt=Infinity;for(const fn of [...fatalListeners])try{fn(error);}catch{}};
 function arm(){if(closed||fatal)return;const first=ordered()[0];if(!first){if(alarm!==null)api.clearTimeout(alarm);alarm=null;alarmAt=Infinity;return;}if(alarm!==null&&alarmAt===first.at)return;if(alarm!==null)api.clearTimeout(alarm);alarmAt=first.at;alarm=api.setTimeout(pump,Math.max(0,first.at-wallNow()));}
 function pump(){alarm=null;alarmAt=Infinity;try{while(!closed){const first=ordered()[0];if(!first||first.at>wallNow())break;jobs.delete(first.id);if(++executed>500000)throw Error('LIVE_EXECUTION_BUDGET');const result=runTurn(first.fn);if(result&&typeof result.then==='function')result.catch(fail);}}catch(error){fail(error);}finally{arm();}}
 const runtime={scope,physicalProvenanceVerified:false,now,wallNow,runTurn,startWorkloadEpoch(){if(epochStarted||jobs.size||executed||closed)throw Error('LIVE_EPOCH_ALREADY_ACTIVE');origin=api.now();previous=0;epochStarted=true;},
  at(at,fn,priority=3){if(closed||fatal||!Number.isFinite(at)||at<0||typeof fn!=='function'||!Number.isInteger(priority)||priority<0||priority>3)throw Error('INVALID_LIVE_TIMER');if(jobs.size>=200000)throw Error('LIVE_PENDING_BUDGET');const id=nextId++;jobs.set(id,{id,at,fn,priority});arm();return()=>{jobs.delete(id);arm();};},
  onFatal(fn){if(typeof fn!=='function')throw Error('INVALID_FATAL_OBSERVER');fatalListeners.add(fn);return()=>fatalListeners.delete(fn);},pending:()=>jobs.size,assertHealthy(){if(fatal)throw fatal;},
  close(){closed=true;if(alarm!==null)api.clearTimeout(alarm);alarm=null;alarmAt=Infinity;jobs.clear();fatalListeners.clear();},
  accounting:()=>({pending:jobs.size,alarmActive:alarm!==null,closed,executed,fatal:fatal?.message??null}),
 };
 return Object.freeze(runtime);
}
export function createPhysicalRealtimeRuntime(permit){assertPhysicalLivePermit(permit);const runtime=build({now:()=>performance.now(),setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:handle=>clearTimeout(handle)},'LIVE_REFERENCE_CLOCK');physical.add(runtime);return runtime;}
export function assertPhysicalRealtimeRuntime(runtime){if(!physical.has(runtime))throw Error('PRIVATE_PHYSICAL_CLOCK_REQUIRED');runtime.assertHealthy();}
export function createInjectedRealtimeRuntime(api){if(typeof api?.now!=='function'||typeof api?.setTimeout!=='function'||typeof api?.clearTimeout!=='function')throw Error('INVALID_INJECTED_TIMER_API');return build(api,'OFFLINE_INJECTED_REALTIME_CLOCK');}
